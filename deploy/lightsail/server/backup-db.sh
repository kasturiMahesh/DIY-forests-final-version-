#!/usr/bin/env bash
# Nightly off-server database backup: /opt/diyforests/backup-db.sh (run by diyforests-backup.timer at 02:00 IST,
# or by hand at any time). Lightsail's own automatic daily backups stay the first way back; this is the extra copy
# outside Lightsail.
#
#   1. pg_dump (custom format) of the app database, in a postgres:<PG_MAJOR> container (the pgtools service), over
#      the same DATABASE_URL and TLS as the app; gzip -> backups/diyforests-YYYY-MM-DD.dump.gz (the IST date)
#   2. checks the file: gzip is intact and pg_restore can read its table of contents
#   3. uploads it to $BACKUP_S3_URI/YYYY-MM-DD.dump.gz (the bucket deletes it after 30 days, a lifecycle rule)
#   4. keeps the newest BACKUP_KEEP_LOCAL files on the server, deletes older ones
#
# Every run appends one line to logs/backup.log (and the journal: journalctl -u diyforests-backup). A failure
# exits non-zero, so `systemctl status diyforests-backup` shows it as failed. Prints no secrets.
# Settings in .env: PG_MAJOR, BACKUP_S3_URI (empty = local copies only), BACKUP_KEEP_LOCAL, and optionally
# BACKUP_S3_ENDPOINT (an S3-compatible endpoint such as MinIO, for testing) and BACKUP_HEARTBEAT_URL (a
# healthchecks.io-style ping URL: requested after a good backup, URL/fail after a failed one, so a missing or
# failed backup sends you an email). AWS keys and region: app.env.
set -euo pipefail

cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"
umask 077 # the dumps hold every account and booking: readable by the ubuntu user only
mkdir -p backups logs
LOG=logs/backup.log

log() {
  local line
  line="$(date -u +%Y-%m-%dT%H:%M:%SZ) $*"
  printf '%s\n' "$line"
  printf '%s\n' "$line" >>"$LOG"
}
file_value() {
  local v
  v="$(sed -n "s/^$1=//p" "$2" | tail -n 1)"
  v="${v%\"}"
  v="${v#\"}"
  printf '%s' "$v"
}

DATE="$(TZ=Asia/Kolkata date +%Y-%m-%d)"
NAME="diyforests-$DATE.dump.gz"
PARTIAL="backups/.partial-$NAME"
HEARTBEAT="$(file_value BACKUP_HEARTBEAT_URL .env)"
ping_heartbeat() { [ -z "$HEARTBEAT" ] || curl -fsS -m 10 --retry 3 -o /dev/null "$HEARTBEAT$1" || log "warning: heartbeat ping failed"; }
trap 'rm -f "$PARTIAL"; log "FAILED backup $DATE (line $LINENO). See: journalctl -u diyforests-backup"; ping_heartbeat /fail' ERR

S3_URI="$(file_value BACKUP_S3_URI .env)"
S3_ENDPOINT="$(file_value BACKUP_S3_ENDPOINT .env)"
KEEP="$(file_value BACKUP_KEEP_LOCAL .env)"
[[ "$KEEP" =~ ^[1-9][0-9]*$ ]] || KEEP=3

# pgtools [-e NAME]... command...: run a command in a one-off postgres container (same app.env as the app).
pgtools() {
  local opts=()
  while [ "${1:-}" = -e ]; do
    opts+=(-e "$2")
    shift 2
  done
  docker compose --progress quiet run --rm --no-deps -T "${opts[@]}" pgtools "$@"
}

# libpq (pg_dump, psql) refuses Prisma's own URL parameters (schema, connection_limit, ...): drop them. And give
# up on an unreachable database after 15 s instead of hanging (unless the URL sets its own connect_timeout).
# shellcheck disable=SC2016 # expanded inside the container, where DATABASE_URL is set from app.env
LIBPQ_URL='url=$(printf "%s" "$DATABASE_URL" | sed -E "s/([?&])(schema|connection_limit|pool_timeout|pgbouncer|statement_cache_size|socket_timeout|sslaccept)=[^&]*&?/\1/g; s/[?&]$//"); case "$url" in *connect_timeout=*) ;; *"?"*) url="$url&connect_timeout=15" ;; *) url="$url?connect_timeout=15" ;; esac'

started=$SECONDS
pgtools sh -c "$LIBPQ_URL"'; exec pg_dump --format=custom --compress=0 --no-owner --no-acl "$url"' |
  gzip -6 >"$PARTIAL"

gzip -t "$PARTIAL"
entries="$(gunzip -c "$PARTIAL" | pgtools pg_restore --list | grep -c ' TABLE DATA ')"
[ "$entries" -gt 0 ] || {
  log "FAILED backup $DATE: the dump has no table data"
  ping_heartbeat /fail
  exit 1
}
mv "$PARTIAL" "backups/$NAME"
size="$(du -h "backups/$NAME" | cut -f1)"

where="kept on the server only (BACKUP_S3_URI is empty)"
if [ -n "$S3_URI" ]; then
  extra=()
  [ -n "$S3_ENDPOINT" ] && extra=(--endpoint-url "$S3_ENDPOINT")
  AWS_ACCESS_KEY_ID="$(file_value AWS_ACCESS_KEY_ID app.env)" \
    AWS_SECRET_ACCESS_KEY="$(file_value AWS_SECRET_ACCESS_KEY app.env)" \
    AWS_DEFAULT_REGION="$(file_value AWS_REGION app.env)" \
    aws s3 cp "backups/$NAME" "${S3_URI%/}/$DATE.dump.gz" --only-show-errors "${extra[@]}"
  where="uploaded to ${S3_URI%/}/$DATE.dump.gz"
fi

# Newest first; delete everything after the first $KEEP.
mapfile -t old < <(find backups -maxdepth 1 -name 'diyforests-*.dump.gz' -printf '%f\n' | sort -r | tail -n +"$((KEEP + 1))")
for f in "${old[@]}"; do rm -f "backups/$f"; done

log "OK backup $DATE: $size, $entries tables with data, $((SECONDS - started))s, $where"
ping_heartbeat ""
