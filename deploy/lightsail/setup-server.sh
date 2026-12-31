#!/usr/bin/env bash
# One-time (and safe to re-run) setup of a fresh Lightsail Ubuntu 24.04 instance for DIY Forests.
# Run as the ubuntu user, from a copy of deploy/lightsail on the server (deploy.sh setup does both for you):
#
#   bash ~/diyforests-setup/setup-server.sh
#
# Optional, to pre-fill /opt/diyforests/.env the first time:
#   SITE_ADDRESS=diyforests.com EXTRA_ADDRESSES="www.diyforests.com" APP_IMAGE=<ACCOUNT_ID>.dkr.ecr.ap-south-1.amazonaws.com/diy-forests \
#   BACKUP_S3_URI=s3://<bucket>/db bash ~/diyforests-setup/setup-server.sh
#
# Installs Docker Engine + Compose (Docker's apt repository), AWS CLI v2, a 2 GB swap file, automatic security
# updates (reboot at 03:30 IST when needed), ufw (22, 80, 443 only), fail2ban for SSH, UTC time; then creates
# /opt/diyforests with the Compose file, Caddyfile, scripts, app.env (chmod 600) and the nightly backup timer.
# Never overwrites app.env or .env once they exist. Prints no secrets.
set -euo pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR=/opt/diyforests
APP_USER="$(id -un)"

step() { printf '\n==> %s\n' "$*"; }
die() {
  printf 'setup-server: %s\n' "$*" >&2
  exit 1
}

[ "$(id -u)" -ne 0 ] || die "run this as the ubuntu user (it uses sudo itself), not as root."
[ -f "$SRC/docker-compose.yml" ] || die "docker-compose.yml not found next to this script ($SRC)."
# shellcheck source=/dev/null
. /etc/os-release
[ "${ID:-}" = ubuntu ] || die "this script is for Ubuntu (found ${ID:-unknown})."
sudo -n true 2>/dev/null || sudo -v || die "sudo is needed."

export DEBIAN_FRONTEND=noninteractive
APT="sudo DEBIAN_FRONTEND=noninteractive apt-get -y -q -o Dpkg::Options::=--force-confold"

step "Time zone: UTC (the app shows Indian times itself)"
sudo timedatectl set-timezone Etc/UTC

step "Base packages"
$APT update
$APT install ca-certificates curl gnupg unzip jq ufw fail2ban python3-systemd unattended-upgrades

step "Docker Engine and the Compose plugin (Docker's official repository)"
if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
  sudo install -m 0755 -d /etc/apt/keyrings
  sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  sudo chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" |
    sudo tee /etc/apt/sources.list.d/docker.list >/dev/null
  $APT update
  $APT install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
# Default log rotation for every container (the Compose file also sets it per service).
if [ ! -f /etc/docker/daemon.json ]; then
  printf '{\n  "log-driver": "json-file",\n  "log-opts": { "max-size": "10m", "max-file": "5" }\n}\n' |
    sudo tee /etc/docker/daemon.json >/dev/null
  sudo systemctl restart docker
fi
# Docker starts at boot; the containers come back by themselves (restart: unless-stopped).
sudo systemctl enable --now containerd docker >/dev/null
if ! grep -qx docker <<<"$(id -nG "$APP_USER" | tr ' ' '\n')"; then
  sudo usermod -aG docker "$APP_USER"
  NEED_RELOGIN=1
fi
docker_cmd() { if [ "${NEED_RELOGIN:-0}" = 1 ]; then sudo docker "$@"; else docker "$@"; fi; }

step "AWS CLI v2"
if ! grep -q '^aws-cli/2' <<<"$(aws --version 2>/dev/null || true)"; then
  tmp="$(mktemp -d)"
  curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-$(uname -m).zip" -o "$tmp/awscliv2.zip"
  unzip -q "$tmp/awscliv2.zip" -d "$tmp"
  sudo "$tmp/aws/install" --update
  rm -rf "$tmp"
fi
aws --version

step "Swap: 2 GB at /swapfile"
if ! grep -qx /swapfile <<<"$(swapon --show=NAME --noheadings)"; then
  if [ ! -f /swapfile ]; then
    sudo fallocate -l 2G /swapfile
    sudo chmod 600 /swapfile
    sudo mkswap /swapfile >/dev/null
  fi
  sudo swapon /swapfile
fi
grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
echo 'vm.swappiness=10' | sudo tee /etc/sysctl.d/99-diyforests-swap.conf >/dev/null
sudo sysctl -q -p /etc/sysctl.d/99-diyforests-swap.conf

step "Automatic security updates (reboot at 03:30 IST = 22:00 UTC when an update needs one)"
sudo tee /etc/apt/apt.conf.d/20auto-upgrades >/dev/null <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF
sudo tee /etc/apt/apt.conf.d/52diyforests-unattended-upgrades >/dev/null <<'EOF'
// DIY Forests: security updates only (Ubuntu's default origins). Docker's own packages are not upgraded
// automatically; upgrade them by hand (monthly checklist in docs/DEPLOYMENT-LIGHTSAIL.md).
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-WithUsers "true";
Unattended-Upgrade::Automatic-Reboot-Time "22:00";
Unattended-Upgrade::Remove-Unused-Dependencies "true";
Unattended-Upgrade::Remove-Unused-Kernel-Packages "true";
EOF
sudo systemctl enable --now unattended-upgrades >/dev/null

step "Firewall (ufw): SSH, http, https only"
sudo ufw default deny incoming >/dev/null
sudo ufw default allow outgoing >/dev/null
sudo ufw allow 22/tcp >/dev/null
sudo ufw allow 80/tcp >/dev/null
sudo ufw allow 443 >/dev/null # tcp, and udp for HTTP/3
sudo ufw --force enable >/dev/null
sudo ufw status | sed -n '1,12p'

step "fail2ban for SSH (5 failures in 10 minutes = 1 hour ban)"
sudo tee /etc/fail2ban/jail.d/diyforests-sshd.local >/dev/null <<'EOF'
[sshd]
enabled = true
backend = systemd
maxretry = 5
findtime = 10m
bantime = 1h
EOF
sudo systemctl enable fail2ban >/dev/null
sudo systemctl restart fail2ban

step "App folder $APP_DIR"
sudo install -d -o "$APP_USER" -g "$APP_USER" -m 755 "$APP_DIR"
install -d -m 750 "$APP_DIR/backups" "$APP_DIR/logs"
install -d -m 755 "$APP_DIR/caddy"
# These come from the repository: always replaced with the copy being installed (deploy.sh does the same).
install -m 644 "$SRC/docker-compose.yml" "$APP_DIR/"
install -m 644 "$SRC/Caddyfile" "$APP_DIR/caddy/"
for f in "$SRC"/server/*.sh; do
  [ -e "$f" ] && install -m 755 "$f" "$APP_DIR/"
done
# These hold the server's own settings: created once, never overwritten.
if [ ! -f "$APP_DIR/app.env" ]; then
  install -m 600 "$SRC/app.env.example" "$APP_DIR/app.env"
  echo "Created $APP_DIR/app.env from the template: fill it in (docs/DEPLOYMENT-LIGHTSAIL.md)."
fi
chmod 600 "$APP_DIR/app.env"
if [ ! -f "$APP_DIR/.env" ]; then
  install -m 644 "$SRC/server.env.example" "$APP_DIR/.env"
  for key in APP_IMAGE SITE_ADDRESS EXTRA_ADDRESSES WWW_ADDRESS BACKUP_S3_URI; do
    value="${!key:-}"
    [ -n "$value" ] || continue
    # Quoted, so a space-separated list stays one value for Compose.
    if grep -q "^$key=" "$APP_DIR/.env"; then
      sed -i "s|^$key=.*|$key=\"$value\"|" "$APP_DIR/.env"
    else
      printf '%s="%s"\n' "$key" "$value" >>"$APP_DIR/.env"
    fi
  done
  echo "Created $APP_DIR/.env (server settings): check APP_IMAGE, SITE_ADDRESS, EXTRA_ADDRESSES and BACKUP_S3_URI."
fi

if compgen -G "$SRC/server/*.service" >/dev/null; then
  step "Nightly database backup timer (02:00 IST)"
  sudo install -m 644 "$SRC"/server/*.service "$SRC"/server/*.timer /etc/systemd/system/
  sudo systemctl daemon-reload
  sudo systemctl enable --now diyforests-backup.timer >/dev/null
  systemctl list-timers diyforests-backup.timer --no-pager | sed -n '1,2p'
fi

step "Done"
docker_cmd --version
docker_cmd compose version
cat <<EOF

Next steps (docs/DEPLOYMENT-LIGHTSAIL.md):
  1. Fill in $APP_DIR/app.env  (nano $APP_DIR/app.env; it stays chmod 600)
  2. Check   $APP_DIR/.env     (APP_IMAGE, SITE_ADDRESS, BACKUP_S3_URI)
  3. From your laptop: deploy/lightsail/deploy.sh
EOF
if [ "${NEED_RELOGIN:-0}" = 1 ]; then
  echo "  (Log out and back in once so the ubuntu user can run docker without sudo.)"
fi
