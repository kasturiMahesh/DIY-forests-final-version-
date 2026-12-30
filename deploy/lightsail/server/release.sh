#!/usr/bin/env bash
# Runs ON THE SERVER (/opt/diyforests/release.sh). deploy.sh calls it over SSH; you can also run it yourself.
#
#   release.sh deploy <tag>   pull <APP_IMAGE>:<tag>, switch the app to it, wait until /api/health/deep is 200
#   release.sh rollback       switch back to PREVIOUS_TAG (one command; the old image is kept on the server)
#   release.sh restart        recreate the app container (after editing app.env) and wait until it is healthy
#   release.sh status         running containers, current and previous tag, database health
#
# The current and previous tags are kept in /opt/diyforests/.env (APP_TAG, PREVIOUS_TAG). Migrations run when the
# app container starts (its entrypoint, under an advisory lock), so there is no separate migration step.
# Images other than the current and previous one are deleted after a successful switch, so the disk never fills.
set -euo pipefail

cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"
APP_DIR="$(pwd)"
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-240}"

log() { printf '[release] %s\n' "$*"; }
die() {
  printf '[release] ERROR: %s\n' "$*" >&2
  exit 1
}

[ -f .env ] || die "$APP_DIR/.env is missing (run setup-server.sh first)."
[ -f app.env ] || die "$APP_DIR/app.env is missing (run setup-server.sh first)."

# Value of KEY in a KEY=value file (last one wins; surrounding quotes removed). Never printed by this script.
file_value() {
  local v
  v="$(sed -n "s/^$1=//p" "$2" | tail -n 1)"
  v="${v%\"}"
  v="${v#\"}"
  v="${v%\'}"
  v="${v#\'}"
  printf '%s' "$v"
}
set_setting() {
  if grep -q "^$1=" .env; then
    sed -i "s|^$1=.*|$1=$2|" .env
  else
    printf '%s=%s\n' "$1" "$2" >>.env
  fi
}

APP_IMAGE="$(file_value APP_IMAGE .env)"
[ -n "$APP_IMAGE" ] && [[ "$APP_IMAGE" != *"<"* ]] || die "set APP_IMAGE in $APP_DIR/.env"
REGISTRY="${APP_IMAGE%%/*}"

compose() { docker compose --project-directory "$APP_DIR" "$@"; }

# ECR (a private registry) needs a login; the token is removed again right after the pull.
registry_login() {
  if [[ "$REGISTRY" =~ ^[0-9]{12}\.dkr\.ecr\.([a-z0-9-]+)\.amazonaws\.com$ ]]; then
    local region="${BASH_REMATCH[1]}"
    AWS_ACCESS_KEY_ID="$(file_value AWS_ACCESS_KEY_ID app.env)" \
      AWS_SECRET_ACCESS_KEY="$(file_value AWS_SECRET_ACCESS_KEY app.env)" \
      aws ecr get-login-password --region "$region" |
      docker login --username AWS --password-stdin "$REGISTRY" >/dev/null ||
      die "could not log in to ECR (check AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY in app.env and the IAM policy)."
  fi
}
registry_logout() { docker logout "$REGISTRY" >/dev/null 2>&1 || true; }

pull() {
  local tag="$1"
  if docker image inspect "$APP_IMAGE:$tag" >/dev/null 2>&1; then
    log "image $tag is already on the server"
    return
  fi
  log "pulling $APP_IMAGE:$tag"
  registry_login
  if ! docker pull -q "$APP_IMAGE:$tag" >/dev/null; then
    registry_logout
    die "could not pull $APP_IMAGE:$tag (was it pushed?). Nothing was changed."
  fi
  registry_logout
}

deep_health() {
  compose exec -T app node -e \
    "fetch('http://127.0.0.1:3000/api/health/deep').then(r=>process.exit(r.status===200?0:1),()=>process.exit(1))" \
    >/dev/null 2>&1
}

wait_healthy() {
  local started=$SECONDS
  log "waiting for /api/health/deep (migrations run first; up to ${HEALTH_TIMEOUT}s)"
  until deep_health; do
    if [ $((SECONDS - started)) -ge "$HEALTH_TIMEOUT" ]; then
      log "the app did not become healthy. Its last log lines:"
      compose logs --no-log-prefix --tail 40 app >&2 || true
      return 1
    fi
    sleep 3
  done
  log "healthy after $((SECONDS - started))s"
}

print_version() {
  local cid
  cid="$(compose ps -q app)"
  docker inspect "$cid" --format \
    '[release] running {{.Config.Image}} (commit {{index .Config.Labels "org.opencontainers.image.revision"}}, built {{index .Config.Labels "org.opencontainers.image.created"}}), started {{.State.StartedAt}}'
}

# Keep only the current and previous app images (and whatever other services use); delete the rest.
prune() {
  local current previous tag
  current="$(file_value APP_TAG .env)"
  previous="$(file_value PREVIOUS_TAG .env)"
  while read -r tag; do
    [ -z "$tag" ] || [ "$tag" = "<none>" ] || [ "$tag" = "$current" ] || [ "$tag" = "$previous" ] && continue
    docker image rm "$APP_IMAGE:$tag" >/dev/null 2>&1 && log "removed old image $tag" || true
  done < <(docker images "$APP_IMAGE" --format '{{.Tag}}')
  docker image prune -f >/dev/null
}

switch_to() {
  local tag="$1" previous="$2"
  set_setting APP_TAG "$tag"
  set_setting PREVIOUS_TAG "$previous"
  log "starting $tag (previous: ${previous:-none})"
  compose up -d --remove-orphans --quiet-pull
  # Pick up a changed Caddyfile without dropping connections (no-op when unchanged).
  compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile >/dev/null 2>&1 ||
    log "warning: caddy reload failed; check: docker compose logs caddy"
  if wait_healthy; then
    print_version
    prune
    log "done"
  else
    die "the new version is NOT healthy. The site may be down. Roll back with: deploy.sh rollback (or $APP_DIR/release.sh rollback)."
  fi
}

cmd="${1:-status}"
case "$cmd" in
deploy)
  tag="${2:-}"
  [[ "$tag" =~ ^[A-Za-z0-9_.-]{1,128}$ ]] || die "usage: release.sh deploy <tag>"
  current="$(file_value APP_TAG .env)"
  pull "$tag"
  if [ "$tag" = "$current" ]; then
    switch_to "$tag" "$(file_value PREVIOUS_TAG .env)"
  else
    switch_to "$tag" "$current"
  fi
  ;;
rollback)
  current="$(file_value APP_TAG .env)"
  previous="$(file_value PREVIOUS_TAG .env)"
  [ -n "$previous" ] || die "there is no previous version to roll back to (PREVIOUS_TAG is empty)."
  log "rolling back from $current to $previous"
  pull "$previous"
  switch_to "$previous" "$current"
  ;;
restart)
  log "recreating the app container (reads app.env again)"
  compose up -d --force-recreate --no-deps app
  if wait_healthy; then
    print_version
  else
    die "the app is NOT healthy after the restart: check app.env (the log lines above name the problem)."
  fi
  ;;
status)
  compose ps
  log "current: $(file_value APP_TAG .env)  previous: $(file_value PREVIOUS_TAG .env)"
  if deep_health; then log "database health: OK"; else log "database health: FAILING"; fi
  [ -z "$(compose ps -q app)" ] || print_version
  ;;
*)
  die "unknown command '$cmd' (deploy <tag> | rollback | restart | status)"
  ;;
esac
