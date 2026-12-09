<div align="center">

<img src="website/assets/logo.png" alt="SMARAN.AI" width="88" height="88" />

# SMARAN.AI

**Your Free, Local-First Autonomous AI Workspace — Windows, Android, Linux & VS Code**

[![Latest Release](https://img.shields.io/badge/version-1.1.95-7c3aed?style=for-the-badge)](https://github.com/SHASHWAT-MISHRA-997/SMARAN.AI-downloads/releases/latest)
[![Models Catalog](https://img.shields.io/badge/catalog-63_models-10b981?style=for-the-badge)](#why-smaranai)
[![Platforms](https://img.shields.io/badge/platforms-Windows_%7C_Android_%7C_Linux_%7C_VS_Code-0ea5e9?style=for-the-badge)](#install--download)
[![Privacy](https://img.shields.io/badge/telemetry-zero_tracking-f59e0b?style=for-the-badge)](#data-and-privacy)
[![License](https://img.shields.io/badge/license-MIT-64748b?style=for-the-badge)](LICENSE)

[**Download Website**](https://smaran-ai-os.vercel.app) · [**VS Code Marketplace**](https://marketplace.visualstudio.com/items?itemName=ShashwatMishra.smaran-ai-codex) · [**Microsoft Store & Google Play**](#install--download) · [**Docker Quickstart**](#docker-quickstart)

</div>

---

## Interface & Highlights (`v1.1.95`)

<p align="center">
  <img src="docs/images/workspace.jpg" alt="SMARAN.AI v1.1.95 Desktop Workspace" width="960" />
</p>

| Workspace Modules & Sidebar | Settings & Preferences |
| :---: | :---: |
| <img src="docs/images/workspace-sidebar.jpg" alt="SMARAN.AI Workspace Sidebar Modules" width="460" /> | <img src="docs/images/settings.jpg" alt="SMARAN.AI Settings & Preferences" width="460" /> |
| *Chat, Code, Design, Pages, Plugins, Terminal, Images, Video, Live Browser, Scheduled, Dots, Drive, Mail, Team, Dispatch* | *General & Theme, SMARAN Code, Cowork, Model Matrix, System Performance, Screen Lock & GPU Speech* |

| Model Hub & Hardware Tiering | Voice & Read Aloud (Kokoro + Online) |
| :---: | :---: |
| <img src="docs/images/model-hub.png" alt="SMARAN.AI Model Hub" width="460" /> | <img src="docs/images/speak.png" alt="SMARAN.AI Read Aloud & Voice" width="460" /> |
| *63 curated local & cloud models + live HuggingFace GGUF Hub search* | *Local Kokoro TTS (CPU/CUDA) with automatic online language fallback* |

| PC-to-Phone Pairing | Responsive Mobile View | Sign-In & Profile |
| :---: | :---: | :---: |
| <img src="docs/images/pairing.png" alt="Device Pairing" width="300" /> | <img src="docs/images/mobile.png" alt="Mobile Telemetry Sheet" width="240" /> | <img src="docs/images/sign-in.png" alt="Sign In" width="300" /> |

---

## Why SMARAN.AI?

SMARAN.AI brings **100% free**, local-first AI capabilities across desktop, mobile, and VS Code — with **zero paywalls, zero credit cards, and zero usage telemetry**:

- **Dual Engine (Local + Your Cloud Keys)**: Run private local models offline via **Ollama** or external **vLLM**, search & pull quantized models directly from the built-in **HuggingFace GGUF Hub** (`GGUF Hub` tab in Model Hub), or connect your own keys for **Gemini, Groq, OpenRouter, Cerebras, Mistral, Together, Cohere, SiliconFlow, DeepSeek, OpenAI, Anthropic, and NVIDIA**. When no model answers, SMARAN tells you honestly — it never turns raw search snippets into a fake AI reply or sends local chats to an unchosen cloud service.
- **Strict File-Grounded RAG (`Answer from my files`)**: Session- and user-scoped document intelligence across PDFs, Word docs, spreadsheets, and codebases. Strict RAG mode refuses to hallucinate from general knowledge when uploaded file evidence is missing.
- **Speak & Voice Companions (`Amarya`, `Myra`, `Energy Core`)**: Real-time hands-free voice sessions with interruption handling, photoreal moving worlds (Myra's moonlit city skyline, Amarya's cherry-blossom garden, Energy Core's reactor room), Amarya's real-time facial expressions (`faceMood.js` in English, Hindi & Hinglish), local **Kokoro** English TTS, natural online voices for Hindi & Indian languages, and **Gemini Live** voice calls with screen/camera vision. Offline wake words (`"Hey SMARAN"`, `"Hey Jarvis"`, plus `"Hey Amarya"` & `"Hey Myra"` on Android).
- **SMARAN Code & VS Code Codex Extension (`v2.33.2`)**: Autonomous coding agent with `repo_map`, `multi_edit`, `run_python`, terminal execution, file checkpoints with one-click undo, shared task history between the desktop app and the **SMARAN.AI Codex** VS Code extension (`Plan`, `Manual`, `Edit automatically`, and `Auto` modes), and a built-in **Browser** tab that opens local dev servers (`localhost:8000` / `3000` / `5173`), reads console & page errors, and tests web apps while blocking the app's own backend port (`3003`) and cross-origin local navigation.
- **Multi-Source Deep Research & Sparkpages**: Ranked web search across web, academic papers, news, and forums with live citation verification (`[n]`), follow-up suggestions, and rich **Research Pages**.
- **Pictures, Video & Music in the Free Cloud**:
  - **Images**: Zero-key **FLUX on Hugging Face**, with the free **AI Horde** queue as backup when Hugging Face is out of free GPU (WebP results saved as PNG; Speed/Standard/Quality; 1-4 pictures per prompt), plus an optional free **NVIDIA FLUX** key.
  - **Video**: Free **Wan 2.2** and **LTX-Video** on Hugging Face's shared GPUs, with 5 / 10 / 15-second **Continue this video** extensions from the last frame, voice-over, and soundtrack.
  - **Music**: Cloud **Lyria** / **MusicGen** on Hugging Face, plus a built-in local PC synthesizer (`music_synth.py`).
- **Live Browser & Whole-Computer Use**: Vision + Windows UI Automation agent that inspects live screenshots, reads control names, verifies typed text in plain text editors, stops when destructive file/disk dialogs appear, never types passwords/OTPs, and leaves final `send / submit / delete / publish / confirm / sign up` actions to you on real websites.
- **Drive, Studio, Dots, Mail & Team**:
  - **Drive & Studio**: Central **Drive** for everything SMARAN creates — **Pages** (rich documents + **Record meeting** transcription & **Enhance notes** without a bot joining your call), **Slides** (presentations with Wikimedia photos/GIFs/clips, transitions & `.pptx` export), **Sheets** (spreadsheets with **Dashboard** summary formulas/charts & styled `.xlsx` export), **Two-Host Podcasts**, **Design Studio** HTML sites, and **Find & Download** agent (ranks 64-bit Windows installers first).
  - **Dots**: Specialist autonomous helpers (**Researcher**, **Monitor**, **Writer**, **Developer**) with per-dot isolated Chrome browser profiles (sign in once, kept across restarts), **Take over / Hand back** live control, `multi_edit` & `run_python`, triggered on a schedule, webhook, matching incoming email, or from Telegram/Slack.
  - **Mail, Team & Dispatch**: Gmail-style IMAP/SMTP **Mail** inbox (drafts & AI replies, sending only when you press Send), Wi-Fi **Team** workspace (`lan_guard.py` isolates teammates with one-time invites, member/viewer roles, shared board & files), and PC-to-phone **Dispatch**.
- **Standalone Phone & PC Pairing**: Android app works standalone — including **Continue without an account** and keyless cloud answers & picture/video generation on the phone, plus Spotify/YouTube/WhatsApp voice & Hinglish commands — or paired with your PC over Wi-Fi.
- **Live Hardware & AI Performance Telemetry**: Real-time host CPU, GPU (VRAM/load), RAM, disk, network, battery/charging state, tokens/sec, first-token latency, and session token tracking from 320 px mobile screens up to 4K desktops.

---

## What's New in `v1.1.95`

- **Vision in voice calls**: the call's Vision button opens the back or front camera; ask about what it sees and get an answer spoken back. Questions like price or maker are checked on the web first.
- **Answers from facts, not guesses**: spoken questions that need facts (weather, prices, scores, news) are looked up quietly before answering; if nothing is found, SMARAN says it could not confirm.
- **Self-hosted search**: the server tries your own SearXNG first (`SMARAN_SEARXNG_URL`).
- **Gemma 4 E2B** on Android, and a soft always-on call ambience.
- **Docker**: `shashwatmishra062/smaran-ai:1.1.95` / `:latest` rebuilt from this release.

## What's New in `v1.1.58` – `v1.1.90` & Extension `v2.31.0`

- **Code's Live Browser & VS Code Extension `v2.31.0` Browser Tab**:
  - Added a real browser inside **SMARAN Code** and a **Browser** tab inside the **SMARAN.AI Codex** VS Code extension (`v2.31.0`) so the coding agent can start a local dev server (`localhost:8000`, `3000`, `5173`, etc.), open the page, read console & page errors, click, type, scroll, and fix UI bugs automatically.
  - Hardened browser safety (`1.1.90`): blocks the SMARAN backend port (`3003`) across `localhost`, `127.0.0.1`, `[::1]`, `0.0.0.0`, decimal/hex/IPv6-mapped loopback, `.localhost` subdomains, and this machine's hostname/LAN IPs; blocks local dev pages from navigating to a different local port; restricts typed keys to safe editing/navigation keys; and stops before clicking `send / submit / delete / publish / confirm / sign up` on real websites.
- **Keyless Hugging Face FLUX Images + Honest No-Answer**:
  - **Images**: The zero-key **FLUX on Hugging Face** provider now works on the desktop (it was refused before), with AI Horde as backup and WebP results saved as genuine PNGs; optional **NVIDIA FLUX**.
  - **Honest No-Answer**: Removed the unrequested desktop free-cloud chat/coding fallback and raw-search-snippet synthesis. When no local or configured cloud model answers on desktop, SMARAN states clearly that no model answered instead of sending local chats to an unchosen service.
- **Smart App Control & Store-Signed Updates (`1.1.90`)**:
  - When Windows Smart App Control is active in Enforcement mode, **Settings → Software Updates** detects it (`smart_app_control_blocks_unsigned_exe`) and directs updates to the Microsoft Store-signed package (`9P5GW587VP6G`) rather than downloading an unsigned `.exe`.
- **Full Feature Restoration (`1.1.58`)**:
  - Restored all capabilities from `1.1.35`–`1.1.51` that were accidentally overwritten in `1.1.54`, including **Speak**'s three characters (**Amarya**, **Myra**, **Energy Core**) and moving worlds, **Amarya**'s live facial expressions (`faceMood.js`), specialist **Dots** with isolated browser profiles and webhook/email triggers, **Drive** (**Pages**, **Slides**, **Sheets**, **Podcasts**, **Music**, **Research Pages**, **Find & Download**), **Mail**, **Team** (`lan_guard.py`), **Report** button on AI replies, and in-app **Delete account**.

---

## Install & Download

### Native Apps & Extensions

| Platform | Package / Channel | Notes |
| --- | --- | --- |
| **Windows 10/11 (64-bit)** | [Microsoft Store (`v1.1.95`)](https://apps.microsoft.com/detail/9P5GW587VP6G) · [GitHub Releases (`SMARAN.AI-Setup.exe`)](https://github.com/SHASHWAT-MISHRA-997/SMARAN.AI-downloads/releases/latest) | Store copy is signed by Microsoft (passes SmartScreen & Smart App Control) and updates automatically |
| **Android 7.0+** | [GitHub Releases (`SMARAN-AI.apk`, `v1.1.95`)](https://github.com/SHASHWAT-MISHRA-997/SMARAN.AI-downloads/releases/latest) · Google Play Closed Testing (`v1.1.95`) | Works standalone (even without an account or API key) or paired with your PC over Wi-Fi |
| **Linux (x86-64)** | [**Ubuntu Snap Store (`sudo snap install smaran-ai`)**](https://snapcraft.io/smaran-ai) · [`.deb`, `.rpm`, `.tar.gz`, `.snap` (`v1.1.95`; packages need glibc 2.38+, the Snap runs anywhere)](https://github.com/SHASHWAT-MISHRA-997/SMARAN.AI-downloads/releases/latest) | Works on Ubuntu 20.04+, Debian 10+, Fedora, Mint, RHEL |
| **VS Code** | [SMARAN.AI Codex Extension (`v2.33.2`)](https://marketplace.visualstudio.com/items?itemName=ShashwatMishra.smaran-ai-codex) | Autonomous sidebar coding agent + live Browser tab sharing local keys & history |
| **Command Line (`smaran`)** | [`smaran.exe` (Windows `v1.1.95`)](https://github.com/SHASHWAT-MISHRA-997/SMARAN.AI-downloads/releases/latest/download/smaran.exe) · [`smaran-linux-x86_64` (`v1.1.95`)](https://github.com/SHASHWAT-MISHRA-997/SMARAN.AI-downloads/releases/latest/download/smaran-linux-x86_64) | Single-binary terminal client talking to the running desktop app |

---

## Docker Quickstart

Run SMARAN.AI locally in Docker with automatic Ollama setup and host telemetry bridge:

### Windows PowerShell

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command "$p=Join-Path $env:TEMP 'install-smaran.ps1'; Invoke-WebRequest 'https://raw.githubusercontent.com/SHASHWAT-MISHRA-997/SMARAN.AI/main/install-smaran.ps1' -OutFile $p; & $p"
```

### macOS or Linux Terminal

```sh
curl -fL --retry 3 https://raw.githubusercontent.com/SHASHWAT-MISHRA-997/SMARAN.AI/main/install-smaran.sh | sh
```

### Docker Compose (Docker already installed)

```sh
docker compose up -d
```

Then open **<http://localhost:3003>** (verify Docker shows `0.0.0.0:3003->3003/tcp`).

> **Tip:** To skip the ~986 MB starter model (`qwen2.5:1.5b`) download, set `$env:SMARAN_SKIP_STARTER_MODEL='1'` (PowerShell) or `SMARAN_SKIP_STARTER_MODEL=1` (macOS/Linux) before running the installer.

---

## Honest Limitations

- The default starter model (`qwen2.5:1.5b`) is a small text model — not a vision model — and no quality or latency guarantee is made for it.
- First-time local STT (`faster-whisper`) or Kokoro CUDA acceleration downloads model weights into the persistent data folder when requested.
- Computer Use relies on whichever vision/UI model is active; typing read-back is verified only where Windows exposes text fields (Notepad, WordPad, classic inputs) and is not supported on Linux Wayland.
- Free cloud image/video/music providers (Hugging Face Spaces, AI Horde, NVIDIA) have upstream daily allowances or queue times at busy hours; prompts sent to cloud providers leave your machine.
- On Windows PCs with Smart App Control in Enforcement mode, unsigned `.exe` installers are blocked by Windows; install or update from the Microsoft Store (`9P5GW587VP6G`), which is signed by Microsoft.

---

## Validation & Local Build

```powershell
# Backend syntax check
python -m py_compile backend/app/main.py backend/app/utils.py backend/app/translator.py backend/bootstrapper.py host_telemetry_bridge.py

# Frontend production build
cd frontend
npm run build

# Responsive visual matrix (320x568 through 1440x900)
node node_modules/@playwright/test/cli.js test tests/visual/responsive.spec.js --config=playwright.local.config.js --project=chromium
```

---

## Data and Privacy

- **Zero Telemetry**: SMARAN.AI sends no install IDs, launch counts, or usage analytics.
- **Local Storage**: Desktop data lives in `%LOCALAPPDATA%\SMARAN.AI\data` (Windows) or `~/.local/share/SMARAN.AI/data` (Linux). Deleting that folder removes all chats, memory, keys, and settings.
- **Secret Safety**: Provider keys are stored locally (Windows DPAPI / owner-only permissions) and are never committed to source control.

---

## License & Developer

Released under the [MIT License](LICENSE). See [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) for bundled dependency licenses.

Created and maintained by **Shashwat Mishra**:
- **Website**: <https://smaran-ai-os.vercel.app>
- **LinkedIn**: <https://www.linkedin.com/in/sm980/>
- **Portfolio**: <https://shashwatmishra-portfolio.netlify.app/>
