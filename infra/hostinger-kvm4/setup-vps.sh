#!/usr/bin/env bash
# SMARAN.AI — Hostinger KVM 4 (Ubuntu 22.04/24.04/26.04) Hardening & Bootstrap Script
set -euo pipefail

if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
  echo "Please run as root: sudo bash setup-vps.sh"
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo "[1/6] Installing security & container packages..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq ufw fail2ban unattended-upgrades ca-certificates curl gnupg openssl

if ! command -v docker >/dev/null 2>&1; then
  echo "[2/6] Installing Docker Engine & Compose plugin..."
  curl -fsSL https://get.docker.com | sh || apt-get install -y -qq docker.io docker-compose-v2
fi
if ! docker compose version >/dev/null 2>&1; then
  apt-get install -y -qq docker-compose-v2 || apt-get install -y -qq docker-compose-plugin
fi
docker compose version
systemctl enable --now docker

echo "[3/6] Configuring UFW firewall (22, 80, 443 only)..."
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp comment 'SSH'
ufw allow 80/tcp comment 'HTTP (Caddy ACME/Redirect)'
ufw allow 443/tcp comment 'HTTPS (Caddy)'
ufw --force enable

echo "[4/6] Enabling Fail2Ban & automatic security updates..."
systemctl enable --now fail2ban
dpkg-reconfigure -f noninteractive unattended-upgrades || true

echo "[5/6] Hardening SSH safely..."
SSHD_DROPIN="/etc/ssh/sshd_config.d/99-smaran-hardening.conf"
mkdir -p /etc/ssh/sshd_config.d
{
  echo "PermitRootLogin prohibit-password"
  echo "MaxAuthTries 4"
  echo "X11Forwarding no"
  # Only disable password auth if an SSH key is already authorized, to prevent lockout
  if [[ -s /root/.ssh/authorized_keys ]]; then
    echo "PasswordAuthentication no"
    echo "KbdInteractiveAuthentication no"
  fi
} > "$SSHD_DROPIN"
systemctl reload ssh || systemctl reload sshd || true

echo "[6/6] Preparing .env with generated secrets (never overwriting existing .env)..."
if [[ ! -f .env ]]; then
  cp .env.example .env
  rand_hex() { openssl rand -hex 32; }
  sed -i "s|^SMARAN_DOMAIN=.*|SMARAN_DOMAIN=${SMARAN_DOMAIN:-srv2186499.hstgr.cloud}|" .env
  sed -i "s|^ADMIN_API_KEY=.*|ADMIN_API_KEY=$(rand_hex)|" .env
  sed -i "s|^READER_API_KEY=.*|READER_API_KEY=|" .env
  sed -i "s|^SEARCH_API_KEY=.*|SEARCH_API_KEY=$(rand_hex)|" .env
  sed -i "s|^SEARXNG_SECRET=.*|SEARXNG_SECRET=$(rand_hex)|" .env
  sed -i "s|^UMAMI_APP_SECRET=.*|UMAMI_APP_SECRET=$(rand_hex)|" .env
  sed -i "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(rand_hex)|" .env
  chmod 600 .env
  echo "Created .env for SMARAN_DOMAIN=${SMARAN_DOMAIN:-srv2186499.hstgr.cloud} with 256-bit random secrets."
else
  chmod 600 .env
  echo ".env already exists; leaving secrets untouched."
fi
