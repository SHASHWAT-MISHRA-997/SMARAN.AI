# SMARAN.AI — 1-Click Hostinger VPS Self-Host Kit

Run your own private, 24/7 **SMARAN.AI** workstation (Chat, Coding Agent, Terminal, Live Browser, Gateway `/v1`, WhatsApp/Telegram/Slack/Discord bots, and local Ollama) on any Hostinger KVM VPS (4 GB+ RAM recommended).

## Option A — Hostinger hPanel Docker Manager (Tailscale / Private Mesh, Recommended)
1. In Hostinger hPanel → **VPS → Docker Manager → Compose**, paste [`docker-compose.yml`](./docker-compose.yml).
2. Set `SMARAN_PORT=127.0.0.1:3003` so port `3003` never touches the public internet.
3. Deploy the stack, install Tailscale on the VPS, and run:
   ```bash
   sudo tailscale serve --bg --https=3003 http://127.0.0.1:3003
   ```

## Option B — Automatic Let's Encrypt HTTPS with Your Domain
1. Point an `A` DNS record for `smaran.yourdomain.com` to your VPS IPv4 address.
2. Copy `.env.example` to `.env`, set `SMARAN_DOMAIN=smaran.yourdomain.com`, and run:
   ```bash
   docker compose --profile https up -d
   ```
3. Open `https://smaran.yourdomain.com`, create your owner account, and save your Cloud API keys or generate `smk_...` Gateway keys.
