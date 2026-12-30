#!/usr/bin/env bash
# Admin accounts on the Lightsail server: /opt/diyforests/admin.sh <command>
#
#   admin.sh admin:list                  every admin (email, name, created, last sign-in, 2FA on/off)
#   admin.sh admin:create                create an admin, or make an existing account admin with a new password
#   admin.sh admin:remove                ADMIN_EMAIL becomes a normal customer; all its sessions are signed out
#   admin.sh admin:reset-2fa             ADMIN_EMAIL sets up two-step sign-in again at its next sign-in
#
# Runs the command in a one-off container of the current app image (same app.env, removed afterwards), which is
# the same `npm run admin:*` as in development. Asks for anything missing: the email (or ADMIN_EMAIL=... before
# the command, which is not secret) and, for admin:create, the name and the password. The password is only ever
# typed at the hidden prompt: it is not an argument, so it is not in shell history or the process list, and it
# is never printed. Do not write ADMIN_PASSWORD=... on the command line.
set -euo pipefail

cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"

die() {
  printf 'admin.sh: %s\n' "$*" >&2
  exit 1
}
usage() { die "usage: admin.sh admin:list | admin:create | admin:remove | admin:reset-2fa"; }

ask() { # ask VAR "Question"
  local answer
  [ -t 0 ] || die "$1 is not set and there is no terminal to ask (set $1=... before the command)."
  read -r -p "$2: " answer
  printf -v "$1" '%s' "$answer"
}

ask_password() {
  [ -t 0 ] || die "admin:create needs a terminal to type the password at."
  local again
  read -r -s -p "Password (at least 12 characters, not shown): " ADMIN_PASSWORD
  echo
  read -r -s -p "Password again: " again
  echo
  [ "$ADMIN_PASSWORD" = "$again" ] || die "the two passwords are different. Nothing was changed."
}

confirm() {
  local yes
  [ -t 0 ] || return 0
  read -r -p "$1 [y/N] " yes
  [[ "$yes" =~ ^[Yy]$ ]] || die "cancelled. Nothing was changed."
}

cmd="${1:-}"
pass=()
case "$cmd" in
admin:list) ;;
admin:create)
  [ -n "${ADMIN_EMAIL:-}" ] || ask ADMIN_EMAIL "Admin email"
  [ -n "${ADMIN_NAME:-}" ] || ask ADMIN_NAME "Name (optional, Enter to skip)"
  [ -n "${ADMIN_PASSWORD:-}" ] || ask_password
  export ADMIN_EMAIL ADMIN_NAME ADMIN_PASSWORD
  pass=(-e ADMIN_EMAIL -e ADMIN_NAME -e ADMIN_PASSWORD)
  ;;
admin:remove | admin:reset-2fa)
  [ -n "${ADMIN_EMAIL:-}" ] || ask ADMIN_EMAIL "Admin email"
  if [ "$cmd" = admin:remove ]; then
    confirm "Remove admin rights from $ADMIN_EMAIL and sign out all its sessions?"
  else
    confirm "Clear two-step sign-in for $ADMIN_EMAIL (it sets it up again at its next sign-in)?"
  fi
  export ADMIN_EMAIL
  pass=(-e ADMIN_EMAIL)
  ;;
*) usage ;;
esac

# -e NAME without a value passes the variable from this script's environment, so the value is never an argument.
# --no-deps: Caddy is not needed. -T: plain output, no terminal inside the container.
docker compose --progress quiet run --rm --no-deps -T "${pass[@]}" app npm run --silent "$cmd"
