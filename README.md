<div align="center">

<img src="website/assets/logo.png" alt="SMARAN.AI" width="88" height="88" />

# SMARAN.AI

**Your Free, Local-First Autonomous AI Workspace — Windows, Android, Linux & VS Code**

[![Latest Release](https://img.shields.io/badge/release-v1.1.52-7c3aed?style=for-the-badge)](https://github.com/SHASHWAT-MISHRA-997/SMARAN.AI-downloads/releases/latest)
[![Models Catalog](https://img.shields.io/badge/catalog-63_models-10b981?style=for-the-badge)](#model-hub--zero-key-fallbacks)
[![Platforms](https://img.shields.io/badge/platforms-Windows_%7C_Android_%7C_Linux_%7C_VS_Code-0ea5e9?style=for-the-badge)](#install--download)
[![Privacy](https://img.shields.io/badge/telemetry-zero_tracking-f59e0b?style=for-the-badge)](#data-and-privacy)
[![License](https://img.shields.io/badge/license-MIT-64748b?style=for-the-badge)](LICENSE)

[**Download Website**](https://smaran-ai.netlify.app) · [**VS Code Marketplace**](https://marketplace.visualstudio.com/items?itemName=ShashwatMishra.smaran-ai-codex) · [**Microsoft Store & Google Play**](#install--download) · [**Docker Quickstart**](#docker-quickstart)

</div>

---

## Interface & Highlights (`v1.1.52`)

<p align="center">
  <img src="docs/images/workspace.jpg" alt="SMARAN.AI v1.1.52 Desktop Workspace" width="960" />
</p>

<details>
<summary><strong>Explore more v1.1.52 screenshots — Workspace Modules, Settings, Model Hub, Voice, Pairing & Mobile</strong></summary>

<br />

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

</details>

---

## Why SMARAN.AI?

SMARAN.AI brings **100% free**, local-first AI capabilities across desktop, mobile, and VS Code — with **zero paywalls, zero credit cards, and zero usage telemetry**:

- **Dual Engine (Local + Cloud Auto-Router)**: Run private local models via **Ollama** or external **vLLM**, search & pull quantized models directly from the built-in **HuggingFace GGUF Hub** (`GGUF Hub` tab in Model Hub), or route seamlessly across free/saved cloud provider keys with automatic failover and zero-key **Pollinations** fallback.
- **Strict File-Grounded RAG (`Answer from my files`)**: Session- and user-scoped document intelligence across PDFs, Word docs, spreadsheets, and codebases. Strict RAG mode refuses to hallucinate from general knowledge when uploaded file evidence is missing.
- **SMARAN Code & VS Code Codex Extension**: Full autonomous coding agent with `repo_map`, `multi_edit`, `run_python`, terminal execution, and unified task history synced between the desktop app and the **SMARAN.AI Codex** VS Code extension (`Plan`, `Manual`, `Edit automatically`, and `Auto` modes).
- **Multi-Source Deep Research & Sparkpages**: Ranked web search across web, academic papers, news, and forums with live citation verification (`[n]`), follow-up suggestions, and rich **Pages** / **Design** studio outputs.
- **Creative Studio (Images & Video)**: Generate images locally on your GPU or free in the cloud (NVIDIA FLUX / Pollinations, with Speed/Standard/Quality modes and multi-image batches), plus local LTX-Video & free cloud Wan 2.2 / LTX-Video generation.
- **Live Browser & Whole-Computer Use**: Vision + Windows UI Automation agent that inspects live screenshots, reads control names, verifies typed text, and stops safely on destructive dialogs.
- **All-in-One Workspace Modules**: **Dots** (smart notes & canvas), **Drive**, **Mail**, **Team** / **Dispatch**, **Scheduled** background jobs, **Plugins** & **Terminal**, **Telegram Bot** pairing, **NemoClaw** sandboxed workspace, and **Hey SMARAN** hands-free voice companions.
- **Live Hardware & AI Performance Telemetry**: Real-time host CPU, GPU (VRAM/load), RAM, disk, network, tokens/sec, first-token latency, and session token tracking from 320 px mobile screens up to 4K desktops.

---

## What's New in `v1.1.52`

- **15-Platform Free Parity Upgrades**: Added **HuggingFace GGUF Hub** (`GET /api/ollama/hf-gguf` + Model Hub UI tab), zero-key **Pollinations** cloud fallback, `repo_map` + `multi_edit` + `run_python` coding tools, multi-source Deep Research + Sparkpages, and expanded **Dots**, **Drive**, **Mail**, and **Team** workflows.
- **Strict RAG Device & Session Fixes**: Fixed `"Answer from my files"` gating on both standalone Android/device mode and desktop backend so strict document queries only use verified uploaded context.
- **PyMuPDF ONNX Packaging Fix**: Fixed `layout_rf2.4.1+imf1.onnx` (`%2B` URL-encoding mismatch) during PyInstaller bundling in `build_exe.py` so the Microsoft Store MSIX and Windows builds launch cleanly without ONNX startup errors.
- **Cleaner Hero & Mobile Composer**: Removed the legacy hero badge/tagline clutter and tuned mobile input placeholder and font sizing across Android and small viewports.

---

## Install & Download

### Native Apps & Extensions

| Platform | Package / Channel | Notes |
| --- | --- | --- |
| **Windows 10/11 (64-bit)** | [GitHub Releases (`SMARAN.AI-Setup.exe`)](https://github.com/SHASHWAT-MISHRA-997/SMARAN.AI-downloads/releases/latest) · Microsoft Store (`v1.1.52`) | Full desktop app + host telemetry bridge + CUDA speech option |
| **Android 7.0+** | [GitHub Releases (`SMARAN-AI.apk`)](https://github.com/SHASHWAT-MISHRA-997/SMARAN.AI-downloads/releases/latest) · Google Play Closed Testing (`v1.1.52`) | Standalone mobile AI + encrypted LAN pairing with your PC |
| **Linux (x86-64)** | `.deb`, `.rpm`, `.tar.gz` (glibc 2.28+) | Works on Ubuntu 20.04+, Debian 10+, Fedora, Mint, RHEL |
| **VS Code** | [SMARAN.AI Codex Extension](https://marketplace.visualstudio.com/items?itemName=ShashwatMishra.smaran-ai-codex) | Autonomous sidebar coding agent sharing local keys & history |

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
- Free cloud image/video providers (NVIDIA, Pollinations, Hugging Face Spaces) have upstream rate limits or queue times; prompts sent to cloud providers leave your machine.
- Large local media models (e.g., Wan 2.2 14B, HunyuanVideo) require more VRAM than a 6 GB GPU; use cloud mode for those.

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
- **Website**: <https://smaran-ai.netlify.app>
- **LinkedIn**: <https://www.linkedin.com/in/sm980/>
- **Portfolio**: <https://shashwatmishra-portfolio.netlify.app/>
