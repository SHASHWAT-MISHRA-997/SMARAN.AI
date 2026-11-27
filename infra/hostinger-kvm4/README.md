# SMARAN.AI — Hostinger KVM 4 Self-Hosted Stack

Hardened, privacy-first **5-in-1 Docker stack** designed for **Hostinger KVM 4** (4 vCPU, 16 GB RAM, Ubuntu 22.04/24.04).

## Included Services
1. **`smaran-edge`** (`edge.<SMARAN_DOMAIN>`):
   - `POST /api/feedback` + `GET /api/admin/feedback` — Persistent SQLite feedback DB + honeypot spam filter + optional Telegram notifications (never writes user IPs to disk).
   - `POST /api/hit` + `GET /api/admin/hits` — Zero-cookie anonymous daily aggregate counter (replaces Netlify `/hit`).
   - `GET /api/updates/latest.json` — Cached GitHub release manifest mirror (avoids 60 req/hr GitHub API limits).
   - `POST /api/reader` — SSRF-hardened, zero-log web page reader for Mobile Live Browser (replaces third-party `r.jina.ai`).
   - `WS /ws/relay/{channel_id}` — Zero-knowledge End-to-End Encrypted Phone ↔ PC relay for 4G/5G pairing.
2. **`searxng`** (`search.<SMARAN_DOMAIN>`): Private fallback web search protected by `X-Search-Key` header and zero access logs.
3. **`caddy`**: Automatic Let's Encrypt TLS, HSTS/CSP/no-referrer headers, and zero HTTP access logging (`output discard`).
4. **`uptime-kuma`** (`127.0.0.1:3001`): 24/7 availability monitoring for your website, Edge API, and GitHub Releases (loopback-only).
5. **`umami` + `postgres`** (`127.0.0.1:3000`): Self-hosted cookie-free analytics dashboard (loopback-only).

---

## Quick Deploy on Hostinger KVM 4

1. **DNS Setup (Domain Registrar / Cloudflare):**
   Add two `A` records pointing to your KVM 4 IPv4 address:
   - `edge.<your-domain>`
   - `search.<your-domain>`

2. **Copy `infra/hostinger-kvm4` to the VPS & Run Hardening:**
   ```bash
   scp -r infra/hostinger-kvm4 root@<YOUR_VPS_IP>:/opt/smaran-edge
   ssh root@<YOUR_VPS_IP> "cd /opt/smaran-edge && bash setup-vps.sh"
   ```

3. **Set Your Domain & Start:**
   ```bash
   ssh root@<YOUR_VPS_IP> "nano /opt/smaran-edge/.env"   # set SMARAN_DOMAIN=<your-domain>
   ssh root@<YOUR_VPS_IP> "cd /opt/smaran-edge && docker compose up -d --build"
   ```

4. **Verify Health:**
   ```bash
   curl -fsS https://edge.<your-domain>/health
   ```

5. **Access Admin UIs Safely (No Public Exposure):**
   Open Uptime Kuma (`http://localhost:3001`) and Umami (`http://localhost:3000`) from your PC over an encrypted SSH tunnel:
   ```bash
   ssh -N -L 3001:127.0.0.1:3001 -L 3000:127.0.0.1:3000 root@<YOUR_VPS_IP>
   ```
