#!/usr/bin/env bash
set -euo pipefail

if ! command -v tailscale >/dev/null 2>&1; then
  echo "[tailscale] Installing Tailscale..."
  curl -fsSL https://tailscale.com/install.sh | sh
else
  echo "[tailscale] Already installed: $(tailscale version | head -n 1)"
fi

systemctl enable --now tailscaled

if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  if ! ufw status | grep -q "tailscale0"; then
    ufw allow in on tailscale0 comment "Tailscale private mesh"
  fi
fi

echo "[tailscale] Ready. Authenticate with: tailscale up --hostname=smaran-kvm4"
