# SMARAN.AI — Private 24/7 Hostinger KVM 4 Workstation

Isolated personal SMARAN instance (Chat, Coding Agent, Terminal, Gateway `/v1`, and Ollama) running alongside the public edge stack without exposing port `3003` to the internet.

## Architecture
- `smaran-workstation` listens strictly on `127.0.0.1:3003` (reachable only via Tailscale or SSH tunnel).
- `smaran-workstation-ollama` runs `qwen2.5:1.5b` internally (`workstation_net`) for 24/7 Cloud→Local fallback.
- Git repositories and coding workspaces live under `/opt/smaran-workstation/workspace` (mounted at `/workspace` inside the container).

## Quick Connect with Tailscale
1. Authenticate the VPS once:
   ```bash
   sudo tailscale up --hostname=smaran-kvm4
   ```
   Open the printed `https://login.tailscale.com/a/...` link and sign in with your Google or GitHub account.

2. Expose HTTPS privately inside your Tailnet (port `3003` avoids conflicting with public edge Caddy on port `443`; never enable public Funnel):
   ```bash
   sudo tailscale serve --bg --https=3003 http://127.0.0.1:3003
   ```
   Optionally expose your private monitoring dashboards cleanly over Tailscale too:
   ```bash
   sudo tailscale serve --bg --https=8443 http://127.0.0.1:3001  # Uptime Kuma
   sudo tailscale serve --bg --https=8444 http://127.0.0.1:3000  # Umami
   ```

3. Use **SMARAN Gateway** anywhere on your Tailnet (even when your PC is off):
   - Open `https://<your-node>.ts.net:3003` in your browser/phone to create a `smk_...` Gateway key and save your cloud keys.
   - Point Cursor / VS Code / Cline / scripts to `https://<your-node>.ts.net:3003/v1` with that `smk_...` key.
