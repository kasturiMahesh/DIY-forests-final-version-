#!/usr/bin/env bash
# Restore a backup made by backup-db.sh into a SEPARATE database on the same Lightsail database server:
#
#   /opt/diyforests/restore-db.sh backups/diyforests-2026-12-31.dump.gz            -> diyforests_restore_check
#   /opt/diyforests/restore-db.sh <file.dump.gz> <database_name>                     -> that database
#   /opt/diyforests/restore-db.sh --drop <database_name>                             delete a scratch database
#
# The target database is dropped and created fresh, so it must never be the one the app uses: the script refuses
# the database named in DATABASE_URL. After the restore it prints row counts of the main tables to compare with
# the live site. To bring the site back from it (disaster recovery), see docs/DEPLOYMENT-LIGHTSAIL.md,
# "Backups and restore": point DATABASE_URL at the restored database and restart the app.
# A dump from S3 must first be copied to the server (the server's IAM user may only upload, not download).
set -euo pipefail

cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"

die() {
  printf 'restore-db: %s\n' "$*" >&2
  exit 1
}
# pgtools [-e NAME]... command...: run a command in a one-off postgres container (same app.env as the app).
pgtools() {
  local opts=()
  while [ "${1:-}" = -e ]; do
    opts+=(-e "$2")
    shift 2
  done
  docker compose --progress quiet run --rm --no-deps -T "${opts[@]}" pgtools "$@"
}

# Inside the container: $url = DATABASE_URL without Prisma's own parameters, $live = its database name,
# $target_url = the same server and options with RESTORE_TARGET as the database.
# shellcheck disable=SC2016 # expanded inside the container
PREP='url=$(printf "%s" "$DATABASE_URL" | sed -E "s/([?&])(schema|connection_limit|pool_timeout|pgbouncer|statement_cache_size|socket_timeout|sslaccept)=[^&]*&?/\1/g; s/[?&]$//"); case "$url" in *connect_timeout=*) ;; *"?"*) url="$url&connect_timeout=15" ;; *) url="$url?connect_timeout=15" ;; esac
live=$(printf "%s" "$url" | sed -E "s#^[a-z]+://[^/]+/([^?]*).*#\1#")
target_url=$(printf "%s" "$url" | sed -E "s#^([a-z]+://[^/]+/)[^?]*#\1$RESTORE_TARGET#")
[ "$RESTORE_TARGET" != "$live" ] || { echo "restore-db: refusing: $RESTORE_TARGET is the database the app uses" >&2; exit 3; }'

valid_name() { [[ "$1" =~ ^[a-z_][a-z0-9_]{0,62}$ ]] || die "database name must be lower-case letters, digits and _ (got '$1')."; }

if [ "${1:-}" = --drop ]; then
  RESTORE_TARGET="${2:-}"
  valid_name "$RESTORE_TARGET"
  export RESTORE_TARGET
  pgtools -e RESTORE_TARGET sh -c "$PREP"'
    psql "$url" -v ON_ERROR_STOP=1 -q -c "DROP DATABASE IF EXISTS \"$RESTORE_TARGET\" WITH (FORCE)"'
  echo "Dropped $RESTORE_TARGET."
  exit 0
fi

FILE="${1:-}"
RESTORE_TARGET="${2:-diyforests_restore_check}"
[ -f "$FILE" ] || die "usage: restore-db.sh <backup.dump.gz> [database_name]   (file not found: '${FILE}')"
valid_name "$RESTORE_TARGET"
gzip -t "$FILE" || die "$FILE is not a complete gzip file."
export RESTORE_TARGET

echo "Restoring $FILE into database $RESTORE_TARGET (dropped and created fresh)..."
gunzip -c "$FILE" | pgtools -e RESTORE_TARGET sh -c "$PREP"'
  set -e
  psql "$url" -v ON_ERROR_STOP=1 -q -c "DROP DATABASE IF EXISTS \"$RESTORE_TARGET\" WITH (FORCE)"
  psql "$url" -v ON_ERROR_STOP=1 -q -c "CREATE DATABASE \"$RESTORE_TARGET\""
  pg_restore --no-owner --no-acl --exit-on-error --dbname "$target_url"
  echo "Restored. Rows in the main tables:"
  psql "$target_url" -v ON_ERROR_STOP=1 -q -x -c "SELECT
    (SELECT count(*) FROM \"_prisma_migrations\") AS migrations,
    (SELECT count(*) FROM \"User\") AS users,
    (SELECT count(*) FROM \"Booking\") AS bookings,
    (SELECT count(*) FROM \"WebinarSession\") AS webinar_sessions,
    (SELECT count(*) FROM \"SupportRequest\") AS support_requests,
    (SELECT count(*) FROM \"AdminAuditLog\") AS admin_audit_entries"'
echo "Compare these with the live site. Delete the copy when done: $0 --drop $RESTORE_TARGET"
