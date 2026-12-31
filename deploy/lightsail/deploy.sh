#!/usr/bin/env bash
# Deploy DIY Forests to the Lightsail server, from your laptop (macOS, Linux, or Git Bash on Windows).
#
#   deploy/lightsail/deploy.sh            tests -> build linux/amd64 image tagged with the git commit -> push to
#                                         ECR -> copy the server files -> switch the server to the new image and
#                                         wait until /api/health/deep is 200 -> print the running version
#   deploy/lightsail/deploy.sh rollback   switch the server back to the previous image (one command)
#   deploy/lightsail/deploy.sh restart    recreate the app container after editing app.env on the server
#   deploy/lightsail/deploy.sh status     what is running on the server
#   deploy/lightsail/deploy.sh setup      first time only: copy deploy/lightsail to the server, run setup-server.sh
#
# Settings come from the environment or from deploy/lightsail/deploy.env (gitignored; copy deploy.env.example).
# Needs: git, docker (with buildx), ssh, and the AWS CLI v2 logged in to an account that may push to the ECR
# repository. The SSH key and host are never committed. SKIP_TESTS=1 skips the tests (not recommended).
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
# shellcheck source=/dev/null
[ -f "$HERE/deploy.env" ] && . "$HERE/deploy.env"

AWS_REGION="${AWS_REGION:-ap-south-1}"
ECR_REPOSITORY="${ECR_REPOSITORY:-diy-forests}"
LIGHTSAIL_USER="${LIGHTSAIL_USER:-ubuntu}"
REMOTE_DIR=/opt/diyforests

log() { printf '\n==> %s\n' "$*"; }
die() {
  printf 'deploy: %s\n' "$*" >&2
  exit 1
}

need() { [ -n "${!1:-}" ] || die "$1 is not set (environment or deploy/lightsail/deploy.env)."; }

ssh_target() {
  need LIGHTSAIL_HOST
  SSH_OPTS=(-o StrictHostKeyChecking=accept-new -o ServerAliveInterval=20 -p "${LIGHTSAIL_SSH_PORT:-22}")
  if [ -n "${LIGHTSAIL_SSH_KEY:-}" ]; then
    [ -f "$LIGHTSAIL_SSH_KEY" ] || die "LIGHTSAIL_SSH_KEY file not found: $LIGHTSAIL_SSH_KEY"
    SSH_OPTS+=(-i "$LIGHTSAIL_SSH_KEY")
  fi
  TARGET="$LIGHTSAIL_USER@$LIGHTSAIL_HOST"
}
# shellcheck disable=SC2029 # the command is meant to be built here and run there
remote() { ssh "${SSH_OPTS[@]}" "$TARGET" "$@"; }

# Copy the Compose file, the Caddyfile and the server scripts. Never touches app.env or .env.
sync_files() {
  log "Copying the server files to $TARGET:$REMOTE_DIR"
  tar -C "$HERE" -cf - docker-compose.yml Caddyfile server | remote "set -e
    d=\$(mktemp -d); trap 'rm -rf \"\$d\"' EXIT
    tar -C \"\$d\" -xf -
    test -d $REMOTE_DIR || { echo 'deploy: $REMOTE_DIR does not exist: run deploy.sh setup first' >&2; exit 1; }
    mkdir -p $REMOTE_DIR/caddy
    cp \"\$d/docker-compose.yml\" $REMOTE_DIR/docker-compose.yml
    cp \"\$d/Caddyfile\" $REMOTE_DIR/caddy/Caddyfile
    for f in \"\$d\"/server/*.sh; do cp \"\$f\" $REMOTE_DIR/; chmod 755 $REMOTE_DIR/\$(basename \"\$f\"); done"
}

cmd_deploy() {
  need ECR_REGISTRY
  ssh_target
  cd "$ROOT"

  if [ -n "$(git status --porcelain)" ] && [ "${ALLOW_DIRTY:-0}" != 1 ]; then
    die "uncommitted changes: commit them first (the image is tagged with the commit), or ALLOW_DIRTY=1."
  fi
  local sha tag image created
  sha="$(git rev-parse HEAD)"
  tag="${sha:0:12}"
  image="$ECR_REGISTRY/$ECR_REPOSITORY:$tag"
  created="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

  if [ "${SKIP_TESTS:-0}" = 1 ]; then
    log "Skipping the tests (SKIP_TESTS=1)"
  else
    log "Running the tests (npm test)"
    npm test
  fi

  local is_ecr=0
  [[ "$ECR_REGISTRY" == *.dkr.ecr.*.amazonaws.com ]] && is_ecr=1
  if [ "$is_ecr" = 1 ]; then
    log "Logging in to ECR"
    aws ecr get-login-password --region "$AWS_REGION" |
      docker login --username AWS --password-stdin "$ECR_REGISTRY" >/dev/null
  fi

  if [ "$is_ecr" = 1 ] && aws ecr describe-images --region "$AWS_REGION" --repository-name "$ECR_REPOSITORY" \
    --image-ids imageTag="$tag" >/dev/null 2>&1; then
    log "Image $tag is already in ECR: not building it again"
  else
    if [ -f data/GeoLite2-City.mmdb ]; then
      echo "GeoLite2-City.mmdb found: it goes into the image (private ECR only; never publish this image)."
    else
      echo "No data/GeoLite2-City.mmdb: building without visitor locations."
    fi
    log "Building $image (linux/amd64)"
    docker build --platform linux/amd64 \
      --label "org.opencontainers.image.revision=$sha" \
      --label "org.opencontainers.image.created=$created" \
      -t "$image" .
    log "Pushing $image"
    docker push "$image"
  fi

  sync_files
  log "Switching the server to $tag"
  remote "$REMOTE_DIR/release.sh deploy $tag"
}

cmd_setup() {
  ssh_target
  log "Copying deploy/lightsail to $TARGET:~/diyforests-setup"
  tar -C "$HERE" -cf - --exclude deploy.env . | remote 'rm -rf ~/diyforests-setup && mkdir -p ~/diyforests-setup && tar -C ~/diyforests-setup -xf -'
  log "Running setup-server.sh on the server"
  local prefill=""
  [ -n "${SITE_ADDRESS:-}" ] && prefill+="SITE_ADDRESS=$(printf %q "$SITE_ADDRESS") "
  [ -n "${EXTRA_ADDRESSES:-}" ] && prefill+="EXTRA_ADDRESSES=$(printf %q "$EXTRA_ADDRESSES") "
  [ -n "${WWW_ADDRESS:-}" ] && prefill+="WWW_ADDRESS=$(printf %q "$WWW_ADDRESS") "
  [ -n "${BACKUP_S3_URI:-}" ] && prefill+="BACKUP_S3_URI=$(printf %q "$BACKUP_S3_URI") "
  [ -n "${ECR_REGISTRY:-}" ] && prefill+="APP_IMAGE=$(printf %q "$ECR_REGISTRY/$ECR_REPOSITORY") "
  remote "${prefill}bash ~/diyforests-setup/setup-server.sh"
}

case "${1:-deploy}" in
deploy) cmd_deploy ;;
rollback)
  ssh_target
  remote "$REMOTE_DIR/release.sh rollback"
  ;;
restart | status)
  ssh_target
  remote "$REMOTE_DIR/release.sh $1"
  ;;
setup) cmd_setup ;;
*) die "usage: deploy.sh [deploy | rollback | restart | status | setup]" ;;
esac
