# SMARAN.AI parity gap analysis: OpenDots, Clicky, Genspark, Wispr Flow, Granola

Researched 1 November 2026. Status is judged from the code in this folder
(`backend/app`, `frontend/src/components`, `vscode-extension/src`). "Have"
means code exists for it; it does not mean it was run end to end for this
report.

Effort sizes: **S** about a day · **M** up to a week · **L** 2–3 weeks ·
**XL** a month or more.

## Licensing: what may be reused

| Product | License | What we may do |
|---|---|---|
| OpenDots (CopilotKit/OpenDots) | MIT | We may port its code with the MIT notice added to `THIRD-PARTY-NOTICES.md`. It needs CopilotKit Intelligence (hosted, or self-hosted under a commercial license) for threads, so its UI and logic can be ported but that service cannot be shipped. |
| Clicky (farzaa/clicky) | MIT | We may port its ideas and its Swift logic. It is macOS-only (ScreenCaptureKit, NSPanel), so on Windows it has to be rewritten, not copied. The author says new development is private, and HeyClicky itself is a closed product. |
| Genspark | Proprietary | We may only build our own versions of its features. Its code, UI, names ("Super Agent", "Sparkpages", "AI Pods", …), branding and assets may not be copied. Feature names in SMARAN must be our own. |
| Wispr Flow | Proprietary | Same as Genspark: our own versions of what it lets people do, under our own names. Nothing of its code or UI is used. |
| Granola | Proprietary | Same: our own meeting notes built on SMARAN's own Pages and speech recognition. |

"Exactly the same as Genspark" is therefore not something we can ship
legally. "Can do everything Genspark lets people do" is a valid goal.

---

## 1. OpenDots

| Feature | SMARAN status | Where / note | Effort |
|---|---|---|---|
| Named agents with role, instructions and allowed tools | **Have (1.1.25)** | `dots.py`: specialist roles (Researcher, Monitor, Writer, Developer, Connected apps) and a per-dot tool allowlist, enforced in `agent/loop.py` before any approval is asked. | — |
| Spaces and Pages: a document library with an editor, slash commands, subpages and autosave | **Have (1.1.22)** | `pages.py` and `PagesView.jsx`: block editor with / menu and Markdown shortcuts, sub-pages, search, trash, autosave with version check, Ask AI, export to PDF/Word/Markdown. No Spaces (shared libraries) - SMARAN has one owner. | — |
| A conversation per page and per specialist | **Missing** | Depends on Pages. | M |
| Text and voice calls with an avatar, captions, mute and minimise | **Have** | `HackerVoiceAssistant.jsx`, `voice_local/`, the Gemini Live websocket in `main.py`, and `PipCompanion.jsx`. | — |
| A computer per dot (browser profile, files, terminal, human takeover) | **Have (1.1.35)** | `dot_computer.py`: each dot has its own browser with a kept profile of its own (sign in once, that dot stays signed in; other dots and your own browser are out of reach), its folder and commands as before, and Take over / Hand back in Dots - the dot pauses at its next step and the paused time does not count against the check-in. Browser rules as in Live browsing: no local addresses, no passwords or card numbers, nothing irreversible pressed. Runs on this PC, not in a cloud. | - |
| Public-web research with saved sources | **Have** | `web_search.py` and `answer_engine.py`. | — |
| Approval card before a draft is saved | **Have** | Dots queue requests; the Code agent has approvals (`agent/safety.py`). | — |
| MCP tools, with per-tool approve and run | **Have** | `mcp/` and `ExtensionsHub.jsx`. | — |
| Composio app connections (email, calendar, …) | **Partial** | `office/messaging.py` handles Gmail through the desktop; `mcp/oauth.py` exists. There is no Composio. | M |
| Slack: mention a dot to start a thread | **Have (1.1.28)** | `gateway/slack_bot.py`: Socket Mode (no public URL), owner pairing, DMs and @mentions answered in threads, dot commands and approvals, dots report to Slack. Shares its command handling with Telegram (`gateway/__init__.py`). | — |
| Recurring schedules with pause, retry and "Interrupted" state | **Have** | `agent/scheduler.py` and `ScheduledTasksView.jsx`. | — |
| User-managed memory | **Have** | `MemoryPreferences.jsx`, `conversation_memory.py`, `agent/memory.py`. | — |
| Automatic learning: skills reviewed, then published | **Have (1.1.26)** | `agent/skill_creator.py`: skills an agent writes are drafts; Plugins & Skills -> Skills your agents learned to edit, publish or discard (`LearnedSkills.jsx`). Only published skills reach an agent's prompt. | — |
| Light, dark and system themes | **Have** | `AppearancePreferences.jsx`. | — |

## 2. Clicky / HeyClicky

| Feature | SMARAN status | Where / note | Effort |
|---|---|---|---|
| Global push-to-talk hotkey | **Have (1.1.20)** | Press-to-start, press-to-stop shortcuts in Settings -> General: one for dictation (`dictation.py`), one for the screen buddy (`screen_buddy.py`). Not hold-to-talk. | — |
| Screenshot taken with every question (screen awareness) | **Have** | `screen_vision.py`, the `ask_screen` endpoint, and Vision in calls. | — |
| Buddy follows the cursor in a transparent full-screen overlay | **Have (1.1.29)** | The bubble follows the pointer while you speak and stays on the monitor it is on (`screen_buddy._follow`, `host_window.monitor_area`). It is a small always-on-top window, not a full-screen click-through layer. | — |
| AI points at UI elements (`[POINT:x,y]`) and the cursor moves there, across monitors | **Have (1.1.29)** | The screenshot is of the monitor the pointer is on (Pillow + `host_window.physical_monitors`, any scaling); the arrow points there, and with Settings > General on the pointer glides there (`host_window.glide_cursor`). Tested live: 3 px from the Start button at 125%. | — |
| Streaming speech-to-text and natural TTS | **Have** | faster-whisper and Kokoro locally; Gemini Live in the cloud. | — |
| Tray or menu-bar app with no main window | **Have (1.1.19)** | Settings -> General -> Start in the notification area. | — |
| Keys kept in a proxy, never in the binary | **Have, done differently** | Keys are the user's own, stored locally (`secret_store.py`). | — |
| HeyClicky: connect Notion, Gmail and Calendar by voice | **Partial** | Gmail is there; Notion and Calendar only through MCP. | M |

## 3. Genspark

Sources: Genspark's own site refused automated reading (HTTP 403), so this
list comes from 2026 reviews and its App Store listing (links at the end).
Check it against genspark.ai before relying on any single row.

| Feature (Genspark's name) | SMARAN status | Where / note | Effort |
|---|---|---|---|
| Super Agent: plans steps, uses many tools, finishes in a sandbox | **Partial** | `agent/loop.py`, `orchestrator/` and `agent/sandbox.py` run locally. There is no cloud sandbox, so the PC must stay on. | L |
| Custom Agent: your own agent variant | **Partial** | Dots and custom instructions; no agent builder. | M |
| GenTeam: AI teammates with roles and a task board | **Missing** | `agent/subagent.py` exists; there is no team or board UI. | XL |
| Skills library (100+ verified) | **Partial** | Plugins and skills exist in `ExtensionsHub.jsx`; the library is small. | L |
| AI Slides: a deck on a live canvas, exported to PPTX, PDF or Google Slides | **Have (1.1.23)** | A page is a deck (each # heading a slide): Present mode with themes, Ask AI writes a whole deck, export to PowerPoint and PDF slides without Office. No free-form canvas (shapes placed by hand) and no Google Slides export. | — |
| AI Sheets: conversational spreadsheet with web data and charts | **Have (1.1.24)** | `sheets.py` and `SheetView.jsx`: a grid kept in the Pages tree, own formula engine (no eval), bar/line/pie charts, Excel copy-paste, undo, Ask AI fills cells, Excel/CSV import and Excel/CSV/PDF export. No web-data fetching into cells yet. | — |
| AI Docs | **Have (1.1.22)** | Pages: write in the app, Ask AI to draft or rewrite, export to Word/PDF without Office. | — |
| Genspark Code / AI Developer: apps from a prompt | **Have** | SMARAN Code, `site_builder.py`, and the VS Code extension. | — |
| Genspark Design / AI Designer | **Have** | `SmaranDesignView.jsx`. | — |
| AI Image | **Have, cloud only (1.1.37)** | `ImageStudio.jsx`, `imaging/routes.py`, `media_router.py`: FLUX.1-dev with a free NVIDIA key, else FLUX.1-schnell on Hugging Face (AI Horde as backup) with no key; Pollinations removed 2026-11-16. The on-device engine (Stable Diffusion) was removed on the owner's decision (2026-11-09): Smart App Control blocks its unsigned PyTorch files. | - |
| AI Video | **Have, cloud only (1.1.37)** | `VideoStudio.jsx`, `video/routes.py`, `cloud_media.py`: Wan 2.2 / LTX-Video on Hugging Face, free, no key (a few minutes of shared GPU a day per connection without a token); carry a clip on from its last frame. The on-device engine and the Director were removed (2026-11-09). | - |
| AI Music | **Have (1.1.37)** | `music.py`: Google Lyria through the Gemini key when the plan allows it (the free tier allows none - said plainly), else MusicGen on Hugging Face, free, no key (`cloud_media.generate_music`). Tracks land in the Drive. | - |
| AI Pods: a podcast from a topic or URL, two hosts | **Have (1.1.36)** | `podcast.py`: researched or read material, a two-host script (our own hosts, Asha and Dev), Gemini's two-voice speech (free tier works), the offline voice as fallback; WAV with transcript and sources in the Drive. | - |
| AI Meeting Notes: record, transcribe, summarise, auto-join | **Have, without a bot (1.1.30)** | `meetings.py`: records the microphone and the computer's sound on this PC, no bot joins (see section 5). No auto-join by design. Meetily exports still import (`plugins/meetily.py`). | — |
| Call For Me: AI places real phone calls | **Not built - owner's decision (2026-11-09)** | Skipped: telephony costs and consent law. | - |
| Download For Me + AI Drive | **Have (1.1.36)** | `download_agent.py` + `drive.py`: finds candidate files on the web, the publisher's own site first, downloads only the one chosen; no local addresses at any redirect, size cap, SHA-256, Mark of the Web, never run. Drive holds everything SMARAN makes. | - |
| AI Browser and Chrome extension sidebar | **Partial** | `LiveBrowser.jsx` drives a browser; there is no browser extension. | L |
| Deep Research | **Have** | `answer_engine.py`. | — |
| Fact check / Verify Content | **Have for Design pages (1.1.19)** | `fact_check.py`: Check facts on a Design page against the web, with sources. Slides do not exist yet (Phase 4). | — |
| Sparkpages: shareable research pages | **Have (1.1.36)** | `research_pages.py`: researched with numbered sources, written to the answer engine's rules, one self-contained HTML file with no scripts - shared as a file, not a link that needs this PC on. | - |
| Workflows triggered by schedule or new email | **Have (1.1.27)** | Dots run on a schedule and are also woken by a secret webhook URL or new email (read-only IMAP, filters by sender/subject) - `dot_triggers.py`. Events reach the dot as data, never instructions. | — |
| Realtime Voice | **Have** | Gemini Live and the local call. | — |
| GenMail: an email and calendar client | **Partial (1.1.36)** | `mail_client.py`: any IMAP/SMTP provider with an app password - read as text (no remote images), search, attachments to the Drive, AI-drafted replies, Send only by the button, delete moves to Trash. No calendar. | M |
| SecondBrain: knowledge from Gmail, Slack, Notion, CRMs | **Partial** | RAG over local files and MCP connectors; no connector sync. | L |
| Hub: shared project files with instructions | **Partial (1.1.36)** | Team space shares Drive files and a board with teammates on the Wi-Fi; no per-project instructions. | M |
| AgentBase: dashboards and CRMs from one sentence | **Partial** | Code and Design can build one; it isn't hosted or kept. | L |
| GenTerminal: SSH terminal | **Have (1.1.19)** | SSH profiles in `terminal.py` and `TerminalPanel.jsx`. | — |
| GenClipboard: clipboard history | **Have (1.1.19)** | `everyday.ClipboardHistory`: last 200 copies, memory only, passwords and private copies skipped; list in Settings -> General and by voice. | — |
| Speakly: dictation into any app | **Have (1.1.19, 1.1.30)** | `dictation.py`: a shortcut, Hindi/Hinglish/English on this PC (GPU when present), typed into the window in front; clean-up, dictionary, snippets and command mode in 1.1.30 (section 4). | — |
| Genspark Claw: personal assistant (local or cloud) | **Have, local only** | Dots plus voice; no cloud mode. | — |
| Team plan: org-wide skills and sharing | **Partial (1.1.36)** | `team.py`: a team on this PC over Wi-Fi - one-time invites, member/viewer roles, a board and shared files; a team account reaches the Team space only (enforced in `lan_guard.py`). No online teams and no shared skills (owner's decision: no server). | L |

## 4. Wispr Flow

Researched 2 November 2026 from reviews and Wispr's own help pages (links at
the end).

| Feature | SMARAN status | Where / note | Effort |
|---|---|---|---|
| Dictate into any app with a hotkey | **Have (1.1.19)** | `dictation.py`; Hindi, Hinglish and English on this PC. Press to start and stop, not hold-to-talk. | — |
| Auto-edit: filler words, false starts, punctuation | **Have (1.1.30)** | "Tidy" (the default) on this PC: um/uh, stutters, capital and full stop; "Polished (AI)" fixes grammar through the cloud model, and falls back to Tidy. Hindi reduplication ("धीरे धीरे") is kept. | — |
| Styles: tone per context (formal, casual, email) | **Have (1.1.33)** | One style for everything, and a style per app (Email in Outlook, Casual in WhatsApp) picked from the app in front when dictation starts (`dictation.style_for`). Added from Settings in one click after dictating into the app once. | — |
| Personal dictionary | **Partial (1.1.30)** | Words the recogniser is primed with and written in your spelling, plus "heard => written" fixes. It does not learn by itself from corrections you make afterwards. | M |
| Snippets: a spoken trigger expands into saved text | **Have (1.1.30)** | Said as the whole dictation only, so "my address changed" stays as said. | — |
| Command Mode: select text, say how to change it | **Have (1.1.30)** | A second shortcut: copies the selection, records the instruction, replaces the selection; with nothing selected it writes what was asked. Uses the cloud model. | — |
| Many languages, mixed in one sentence | **Have** | faster-whisper, language detected per recording. | — |
| Phone keyboard (iOS/Android) | **Missing** | The Android app has voice in the app, not a system keyboard. | L |

## 5. Granola

Researched 2 November 2026 from reviews and Granola's press pages (links at
the end).

| Feature | SMARAN status | Where / note | Effort |
|---|---|---|---|
| No bot in the call: records this computer's microphone and sound | **Have (1.1.30)** | `meetings.py`: microphone through winmm, the speakers through WASAPI loopback (ctypes, nothing added to the installer). Windows only. Tested live: speech played on the speakers transcribed word for word. | — |
| Your notes, typed during the meeting, enhanced by AI with the transcript | **Have (1.1.30)** | A page is the notepad; Enhance writes the notes on top and keeps yours below. Audio is deleted once transcribed. | — |
| Templates | **Have (1.1.33)** | Six built in, plus your own (a name and its sections) made from the template menu and kept with your pages. | — |
| Who said what | **Partial (1.1.30)** | You (microphone) and Them (speakers), with the microphone's echo of the speakers dropped. Not separated person by person. | M |
| Ask across all meetings, with citations | **Have (1.1.30)** | Pages search box -> Ask: every page, sheet and transcript, answers cite [n] with links. Matching is by words, not meaning. | — |
| Live transcript while recording | **Missing** | The transcript is written after Stop, on this PC. | M |
| Calendar: pre-meeting briefs, start with the meeting | **Missing** | No calendar connection (also the HeyClicky row above). | M |
| Recipes: saved prompts run over notes | **Have (1.1.33)** | Save an Ask AI request as a recipe; it is a one-click chip in Ask AI on every page. | — |
| Share or send notes (Slack, Notion, email) | **Partial (1.1.33)** | Export -> Send to Slack or Telegram sends the page to whoever paired the bot; export to PDF/Word/Markdown. No Notion or email sending yet. | S |

---

## Roadmap

Status on 2026-11-09 (1.1.36): Phases 1-5 are shipped (Phase 5 finished with a computer per dot, 1.1.35). Phase 6 shipped in 1.1.36: podcasts, music, the Drive with a download agent, and shareable research pages. Phase 7, by the owner's choices: an email client (IMAP/SMTP) and a team on this PC over Wi-Fi shipped in 1.1.36; phone calls and a cloud runner were not built (costs, law, servers). Audit of 2026-11-09 (1.1.37): every Have row exercised against a running copy (41 API checks, 16 screens, chat and Design driven in the UI); fixed pictures attached in chat (they needed a Docker-only service), video frame captions without PyTorch, a 300 s stall in research planning, and download ranking. Not testable here without the owner's accounts: Slack/Telegram bots, a real mailbox, the Android app on a phone; music needs a paid Gemini plan or the video packages.

Each phase ships on its own as a Store update. Phases are ordered by value
to users against effort, and later phases build on earlier ones.

**Phase 1: make what exists reliable (1–2 weeks).** Build a 1.1.18 MSIX from
this tree and test every page against the screenshots the user reported
(voice, Images, Video, Live Browser, Plugins, Dots, Scheduled). Fix the
missing wake-word model in the Store package. Record the demo video. Nothing
new is worth adding on top of features that fail in the Store build.

**Phase 2: quick wins (1–2 weeks).** Clipboard history (S), SSH profiles in the
terminal (S), fact-check on generated content (S), and the tray-first mode
(S). Add push-to-talk on the global hotkey (M), which also gives "dictate into
any app" (M).

**Phase 3: a Clicky-style on-screen buddy for Windows (3–4 weeks).** A
transparent, click-through, always-on-top overlay window. Answers can point
at UI elements using the coordinates `ui_tree.py` already finds, across
multiple monitors. This is SMARAN's own design.

**Phase 4: documents (4–6 weeks).** An in-app Pages editor with slash
commands, subpages and autosave; this is the OpenDots port, MIT. On top of it
come Docs, Slides (a canvas plus `python-pptx` export, so Office is no longer
needed) and Sheets (a grid plus `openpyxl`), each with a chat on the side.

**Phase 5: agents (4–6 weeks).** OpenDots-style specialists: a tool allowlist
per dot, a review-then-publish skill flow, and a computer per dot with a
takeover button. A Slack gateway next to Telegram. Email and webhook triggers
for workflows.

**Phase 6: media and reach (3–4 weeks).** Podcast generator with two hosts
through Gemini multi-speaker TTS. Music generation through a licensed API.
A download agent with a Drive view. Shareable research pages.

**Phase 7: large products, each a separate decision.** Phone calls for you
(telephony costs, consent law), an email client, teams with multiple users
and sharing, and a cloud sandbox so agents keep running while the PC is off
(needs servers, which means hosting costs and a privacy policy update).

## Sources

- [CopilotKit/OpenDots](https://github.com/CopilotKit/OpenDots)
- [farzaa/clicky](https://github.com/farzaa/clicky)
- [HeyClicky listing (neuronfeed)](https://neuronfeed.com/startups/heyclicky)
- [Lindy: I tested Genspark AI's 2026 features](https://www.lindy.ai/blog/genspark-ai-features)
- [Genspark on the App Store](https://apps.apple.com/us/app/genspark-ai-search-browser/id6739554054)
- [88labs Genspark Super Agent review](https://88labs.ai/agents/genspark)
- [aitrendtool Genspark review](https://aitrendtool.com/tools/genspark)
- [Wispr Flow help: the desktop, iOS and Android app](https://docs.wisprflow.ai/articles/5096240724-navigating-the-wispr-flow-app-desktop-ios-and-android)
- [tl;dv: Wispr Flow review](https://tldv.io/blog/wisprflow/)
- [Voicy: Wispr Flow review](https://usevoicy.com/blog/wispr-flow-review/)
- [eesel: Wispr Flow overview](https://eesel.ai/blog/wispr-flow-overview)
- [SkillScouter: Granola review](https://skillscouter.com/granola-review/)
- [AI Productivity: Granola](https://aiproductivity.ai/tools/granola/)
- [Granola press](https://www.granola.ai/blog/category/press)
