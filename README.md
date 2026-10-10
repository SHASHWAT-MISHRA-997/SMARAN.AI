<div align="center">

<img src="frontend/public/smaran-logo.png" alt="SMARAN.AI" width="110" />

# SMARAN.AI

**A local-first AI workspace.** Chat, voice, vision and your own documents,
running on your own machine.

<!-- These point at the downloads repository, which is where releases actually
     live. They used to point here, and quietly served the 2.8.2 installer
     long after it stopped being the current one. -->
[![Download for Windows](https://img.shields.io/badge/Windows-Download%20installer-ef4444?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/SHASHWAT-MISHRA-997/SMARAN.AI-downloads/releases/latest/download/SMARAN.AI-Setup.exe)
[![Download APK](https://img.shields.io/badge/Android-Download%20APK-ef4444?style=for-the-badge&logo=android&logoColor=white)](https://github.com/SHASHWAT-MISHRA-997/SMARAN.AI-downloads/releases/latest/download/SMARAN.AI.apk)
[![VS Code extension](https://img.shields.io/badge/VS_Code-SMARAN.AI_Codex-00E5FF?style=for-the-badge&logo=visualstudiocode&logoColor=white&labelColor=04060f)](https://marketplace.visualstudio.com/items?itemName=ShashwatMishra.smaran-ai-codex)

![Version](https://img.shields.io/badge/version-1.0.93-b91c1c)
![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011%20x64-b91c1c)
![Android](https://img.shields.io/badge/Android-7.0%2B-b91c1c)
![Models](https://img.shields.io/badge/catalogue-63%20models-b91c1c)

<br>

**Built by Shashwat Mishra**

[![LinkedIn](https://img.shields.io/badge/LinkedIn-0A66C2?style=for-the-badge&logo=linkedin&logoColor=white&labelColor=0A66C2)](https://www.linkedin.com/in/sm980/)
[![YouTube](https://img.shields.io/badge/YouTube-FF0000?style=for-the-badge&logo=youtube&logoColor=white&labelColor=FF0000)](https://www.youtube.com/@ShashwatMishra-997)

</div>

---

SMARAN.AI is a local-first AI workspace with responsive chat, optional live web search, uploaded-file RAG, local speech input/read-aloud, source-labelled performance telemetry, and user-configured local or cloud models.

This document intentionally separates code that exists from services that are currently installed, connected, or active.

## What it looks like

Every image below is a real screenshot of this build, captured by
`frontend/tests/screenshots.spec.js` against a running app. None of them are
mock-ups, and they can be retaken whenever the interface changes.

### The workspace

Chat, with live hardware readings from the actual machine alongside it.

![The SMARAN.AI workspace: chat on the left, live device and model telemetry on the right](docs/images/workspace.png)

### Speak

A voice session laid out like a phone call — answer and hang up, with an
animated character and a live waveform. Interruption is handled, so cutting in
stops the assistant mid-sentence.

![The Speak view: an animated character on stage with mute, screen, camera, call, ambience and wake controls](docs/images/speak.png)

### Model Hub

Sixty-three models, filterable by company and capability. Each card states its
memory and GPU requirement before you download anything, and is explicit about
what is catalogued versus actually installed.

![The Model Hub showing downloadable models with parameter counts, capabilities and hardware requirements](docs/images/model-hub.png)

### Sign in

Email and password, with Google Sign-In appearing only when the installation
has an OAuth client id configured.

![The sign-in panel](docs/images/sign-in.png)

### Pair your phone

Scan once from the Android app. After that conversations sync both ways, and
either device can drive the other.

![The device pairing screen showing a QR code](docs/images/pairing.png)

### Settings

![The settings screen](docs/images/settings.png)

### On a phone

The interface is tested from 320 px upward; the Playwright matrix in
`frontend/tests/visual/responsive.spec.js` covers nine viewports.

<img src="docs/images/mobile.png" alt="SMARAN.AI running on a 390 px wide phone viewport" width="320" />

## Recommended installation — Windows desktop app

Download `SMARAN.AI-Setup.exe`, double-click it, and launch SMARAN.AI from the
Start Menu or the desktop shortcut.

- No Docker, no containers, no Python install
- No account, sign-in, or licence key — the app opens straight into the workspace
- Starts offline; the window opens only after the local engine is ready, so you
  never land on "This site can't be reached"
- Desktop/voice control (open apps, screenshots, system info) works because the
  app runs natively on your machine rather than inside a container

Your data (chats, uploads, models, vector store) is stored in
`%LOCALAPPDATA%\SMARAN.AI\data` and is preserved across upgrades.

To build the app and installer yourself, see
[`installer/BUILD_AND_SIGN.md`](installer/BUILD_AND_SIGN.md):

```bash
cd frontend && npx vite build && cd ..
python build_exe.py
"C:\Program Files (x86)\Inno Setup 6\ISCC.exe" installer\SMARAN.AI.iss
```

## Alternative installation — Docker (server / headless use)

The container build is optional. It suits headless or server deployments, but it
cannot reach the Windows host, so host telemetry and desktop voice control are
unavailable inside it.

The installers show every important step, install/start Docker when possible, pull the latest SMARAN.AI image, create a private Ollama runtime, download the `qwen2.5:1.5b` starter with visible progress, verify port `3003`, start the host telemetry bridge, health-check the app, and only then open the browser.

### Windows PowerShell

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command "$p=Join-Path $env:TEMP 'install-smaran.ps1'; Invoke-WebRequest 'https://raw.githubusercontent.com/SHASHWAT-MISHRA-997/SMARAN.AI/main/install-smaran.ps1' -OutFile $p; & $p"
```

### macOS or Linux terminal

```sh
curl -fL --retry 3 https://raw.githubusercontent.com/SHASHWAT-MISHRA-997/SMARAN.AI/main/install-smaran.sh | sh
```

PowerShell and POSIX shell are different languages, so one identical literal command cannot run natively in all three operating systems unless another cross-platform runtime is already installed. Both commands above execute the same installation workflow.

First-time Docker Desktop setup can still require a licence/terms screen, administrator permission, virtualization/WSL configuration, or a restart. The installer reports that condition and does not claim success or open the browser early.

After a successful launch, Docker must show:

```text
0.0.0.0:3003->3003/tcp
```

Then open <http://localhost:3003>.

To skip the approximately 986 MB local starter-model download:

- PowerShell: set `$env:SMARAN_SKIP_STARTER_MODEL='1'` before running the installer.
- macOS/Linux: prefix the command with `SMARAN_SKIP_STARTER_MODEL=1`.

Without a local model or configured provider, the UI truthfully shows model setup required and does not generate a canned answer.

## Docker Compose (Docker already installed)

```sh
docker compose up -d
```

The compose profile starts the official Ollama image on a private Docker network, persists its model data, pulls `qwen2.5:1.5b`, and starts SMARAN.AI on port `3003`. It is CPU-first and does not assume NVIDIA/AMD GPU passthrough.

A raw `docker pull`/`docker run` can see only container/VM telemetry. Real host CPU, RAM, disk, network, OS, and supported GPU readings require the host bridge started by the recommended installer. When that bridge is absent, the UI explicitly says `Docker/container runtime telemetry`.

## What is implemented

- Local Ollama and external vLLM routing based on live runtime probes.
- Cloud-provider routes only after the user configures a key; configured does not mean provider availability is guaranteed.
- Model Hub states distinguish catalogued, downloaded, installed, configured, and actively served models.
- Web mode searches live sources and enriches accessible results with page text. Failed searches remain visibly unverified.
- Uploaded-file RAG is session/user scoped and does not silently answer from general knowledge when strict RAG evidence is missing.
- Browser speech recognition with recorded-audio fallback to local `faster-whisper`.
- Local speech: Kokoro (English, on the processor) and eSpeak NG, with an online voice for other languages.
- Selected response language is persisted and sent with chat, STT, and TTS requests.
- Host telemetry bridge for Windows, macOS, and Linux; missing readings remain unavailable.
- Responsive performance drawer/bottom sheet tested from 320 px phones through desktop viewports.
- Plugin/skill/connector entries remain `Registered` or `Setup required` until their runtime actually initializes.
- Web answers (1.0.24): Quick, Pro (the question planned into four searches, eight pages read) or Deep (rounds that search for what is still missing), across the whole web, papers, news or forums. Sources are ranked, official ones first; the answer cites them as numbered [n] links, each citation is checked against its source, and three follow-up questions are offered.
- Auto routing (1.0.24) orders cloud models for the task - coder models for code, thinking models for reasoning, small fast ones for quick questions - and moves past a model that is rate-limited or failing.
- Computer use (1.0.24): Live Browser -> Whole computer. A vision model looks at the screen and one step at a time clicks, types, presses keys, scrolls and opens apps, with each step's screenshot shown and Stop always available. It needs Computer use on in Settings, an X11 session with `xdotool` on Linux, and a model that can see (local, or a saved Gemini/OpenAI key).
- Cloud images and video (1.0.24) on your Replicate key - the model list is Replicate's own, read live - and Images can drive a ComfyUI already running on this computer, with its checkpoints or any workflow exported in API format.
- SMARAN Code (1.0.24): runs keep going in the background while you start another task; approvals accept typed instructions; with no folder open it works in `~/SMARAN/Code` (`SMARAN_CODE_HOME` moves it).
- Reminders, clipboard history (memory only, secrets skipped) and a "why is my PC slow" health check, by voice or chat.
- The Telegram bot answers only accounts paired with a one-time code from Settings. (The Discord bot and the webhook gateway were removed in 1.0.73.)
- Optional TypeSafe Jev key: a second, fast safety opinion before computer-use steps and Smart-mode edits. It can only add caution.
- Images and video by hardware (1.0.24): Automatic makes pictures on this computer first on a 12 GB+ graphics card and in the cloud first on a smaller one, and says why. A Model library lists the open image and video models (Wan, HunyuanVideo, LTX, Mochi, CogVideoX, FLUX, SD 3.5, Qwen-Image, SANA...) with the memory each project publishes and whether this PC can run it.
- Change a picture (1.0.24): the picture just made, or your own, restyled or altered by instruction with Stable Diffusion image-to-image on this computer; nothing is uploaded.
- Accounts only at this computer (1.0.25): /api/auth/register and a first provider sign-in answer 403 to any other device on the network; other devices join by pairing from Settings.
- Computer use is careful with your work (1.0.25): it opens a blank document instead of clearing what is there, select-all and save wait for you unless the goal asks for them, "done" is checked on a fresh screenshot, and typing sends each character exactly (Hindi and emoji included). Free NVIDIA and OpenRouter vision models are used before paid ones.
- Temporary chat (1.0.26): the Temporary chat button starts a conversation that is left out of the history, adds nothing to memory and is deleted when you leave it (or at the next start if the app closed first). A web answer now shows only the sources it actually cites.
- Bots stay connected (1.0.27): a connected Telegram or Discord bot is reconnected whenever SMARAN starts; its token is kept sealed for your Windows account (DPAPI; owner-only file elsewhere), and Disconnect forgets it. Settings shows why a bot cannot reach Telegram, links to the bot's chat, and updates when someone pairs.
- Custom instructions (1.0.27): Settings -> Memory -> Custom instructions - what SMARAN should know about you and how to reply - kept on this computer for your account and used in every chat, on every linked device.
- Honest and faster everywhere (1.0.28): SMARAN Code runs its agent with no folder open and uses the best working cloud model on Auto; Design never previews a chart instead of the page and recovers when Gemini is cut off mid-answer; failover tries different providers first and moves out-of-credit ones last; Settings shows each provider as it really behaves; scheduled briefings use ranked top stories and the answer engine.
- Phone keeps its computer (1.0.29): a phone that could not reach its computer at launch asked again every 20 s instead of answering on the phone for the whole session; Design's model list offers only models that write text, from providers that answer, ranked for the job.
- One coding history with VS Code (1.0.31): a task begun in the Code section is listed in the SMARAN.AI Codex extension (2.23.0) and can be carried on there, and the other way round; deleting it in one deletes it in both. The extension was refused by the app on its own computer and never synced before.
- Phone music control goes to your player (1.0.32): "play", "next" and "previous" said to the phone now go to the music app you were using (Spotify, YouTube Music, YouTube...) instead of whichever app Android last gave the media button to; a refused key on the phone names the provider and where to replace it.
- Spotify from the phone (1.0.33): with Notification access on for SMARAN.AI (it reads no notifications), play, pause, next and previous are pressed in the music app's own player - the only way into Spotify, which ignores the media keys other apps send. SMARAN asks for it once, the first time it cannot reach your player.
- Phone commands typed in the chat say what they did (1.0.34): "play", "Spotify kholo" and the rest showed nothing on screen when typed; the result now appears above the box. Opening a music app from the chat also counts as the player "play" should reach.
- "Play" reaches a paused Spotify (1.0.35): newer Android (16) refuses to let an app start sound from the background, so a paused Spotify ignored "play"; the player is now brought to the front for a moment and then pressed, and plays - pressed again until it does, since a player starting from closed takes a few seconds to be ready (1.0.36).
- Cloud images and video that work (1.0.37): the Cloud tab made nothing without a paid Replicate key. Images now come from FLUX on your free NVIDIA key, or Pollinations (free, no key), with Replicate optional; video from a free Pollinations key or Replicate - keys pasted and checked right in the tab. The model library offers "Use on this PC", "Use in ComfyUI" or "Make it in the cloud" instead of links to project pages.
- Honest, tested media (1.0.38): a saved Replicate key works (SMARAN was refused with 403 for its client name); all 12 free Pollinations image models and Nova Reel video were made and checked; the model library offers free cloud only where a free provider really has the model, names Replicate as paid, and ComfyUI appears only when it is running. Re-use is gone from messages.
- VS Code uses the app's free models (1.0.39): the SMARAN.AI Codex extension (2.24.0) can use the free keys saved in this app - the best free cloud model for code that is answering, with failover - through a local-only endpoint; the keys never leave the app.
- Linux that starts every time (1.0.40): opening SMARAN.AI again after closing its window did nothing - the engine was still running and nothing was shown; it now opens a window. A failed start shows a dialog instead of writing to an unseen terminal. The "smaran" command is inside the .deb, .rpm and .tar.gz, and is built for glibc 2.28 - it failed on Ubuntu 22.04, Debian 12, Mint 21 and RHEL 9 with "GLIBC_2.38 not found".
- Whole computer, more done directly (1.0.93): "what is in Downloads" is read from the disk (0.2 s, was 42 s with three failed steps) and Explorer opened there; "search YouTube/Google/Amazon for X" opens the results page by its address (0.1 s, was 44 s). A control a loading page renumbered is pressed by the same name instead of failing; an incomplete step from the fast model is not carried out; File Explorer handing over to the running Explorer is no longer reported as a failure.
- SMARAN answers about itself from its own facts (1.0.90): asked "How much does Smaran AI cost?" with Web on, it searched the web, found other products with the name (smaranai.com, smaranai.in) and gave their pricing as its own. Questions about SMARAN - price, platforms, features, privacy, maker - are now answered from verified facts, in the app and on Telegram, with no web search; anything not covered is "I don't know". A cloud model that has not started answering within 15 s (was 45 s) is given up for the next.
- Whole computer, faster (1.0.89): when the window's controls are known, a fast text model picks the step from them (about 1.5 s) instead of a vision model reading a screenshot (about 6 s); it asks to look whenever it needs to, and a "done" is always checked by looking at the screen. One PowerShell helper now serves every read and press (0.4 s and 0.8 s, from 1.3 s and 1.8 s). Measured: Settings > Accessibility > Text size in 16.6 s, three steps, confirmed.
- Whole computer presses by name (1.0.88): each step gets Windows' own list of the controls in the window being worked on (UI Automation) and presses, selects or fills one by name - no guessed pixel; the name is checked again before anything is pressed, and the safety rules read it. A "done" a fresh look at the screen did not confirm is reported as not confirmed; two steps taking turns is caught as a loop; a goal with more than one step is no longer called done after the first.
- Whole computer, exact where it can be (1.0.87): asked for the Windows version it took nine steps and 42 s and ended on Network & internet. Facts about this PC are now read from Windows (about 3 s) and the right Settings page opened by its address; a sum is worked out exactly and Calculator's display read back to confirm it; a note goes into a new, checked-empty Notepad tab by one paste and is read back. Anything else still uses the screen loop.
- No usage data, at all (1.0.86): signing in posted the person's email, name, an install id and the platform to an analytics collector, with its key in the source; the phone counted launches and the command line counted runs when a build set an address. All of it is removed; the VS Code extension 2.25.0 drops its counter too. Asked who made SMARAN - "who is your developer", "tumhe kisne banaya" - the app and the Telegram bot name Shashwat Mishra with his LinkedIn and portfolio.
- Send works when the computer is away (1.0.84): a phone linked to a PC it could not reach (Wi-Fi off, PC off) waited forever to open a conversation, so Send did nothing and every later message was ignored; after six seconds it now answers on the phone. A message that cannot be sent yet says why.
- No "Pro" in the app (1.0.83): the sidebar said "Pro Workspace" with a PRO badge, but there is no paid tier; it now says whether you are signed in. Pricing was removed from the website.
- One web switch, no usage counts (1.0.82): the chat had Web ON, Quick/Pro/Deep and All web/Papers/News/Forums for one job; now there is only Web on/off, and how deep to search and where (news, papers, forums) is chosen from the question. "Anonymous usage counts" is removed - shipped builds had no reporting address, so its switch did nothing; the app sends no usage data. The Settings tab is now "System Performance".
- Speak never goes silent (1.0.81): the offline voice returned silence for some ordinary sentences (2 to 3 in 40, measured) because its fp16 model produced NaN; such a sentence is now spoken in halves, and if even that fails the online voice takes over. The headroom plugin is removed (its library was not installed, nothing used it, and it saved 0 words in a test). A tooltip read "SMARANCode" for "SMARAN\Code".
- Plugins that tell the truth (1.0.80): code-risk-scan catches os.system/os.popen, shell=True split over lines, yaml.load, mktemp, new Function, innerHTML and child_process, and says so when given no code instead of passing it; the Paperclip and Google agents-cli plugins strip terminal colour codes and Paperclip only runs plain command names. Speech-to-text and the offline voice now follow the models folder setting and move with it.
- Local video as promised (1.0.79): the Video page said "One clip - 736x416" and the clip came out 704x448; it now renders the size it shows. Loading LTX-Video says "from this computer" once it is downloaded. Measured on an RTX 2060 (6 GB): a 1.7 s clip in about 4.5 minutes.
- Downloaded says downloaded (1.0.78): Images showed "about 2.7 GB downloads the first time" under a model already on this computer; it now reads the download folder and says when there is nothing to download.
- Answers without a search (1.0.77): a Telegram question or a scheduled job that needs no web search was told to use "only the search results" and replied that there were none; it now answers from the model's own knowledge.
- Long prompts and Telegram that work (1.0.76): Images and Video accept long prompts (a 4,700-character prompt showed "[object Object]"); a pasted "Negative prompt:" section is used as one instead of being drawn, and a prompt longer than a model reads says how much was used. The Telegram bot pairs with the code sent on its own, answers questions directly (it ran the coding agent, which wrote a file for "what is 17 times 23?"), and /task runs the agent and sends only its result.
- ComfyUI removed (1.0.75): the Images ComfyUI tab, its routes and the unused ComfyUI, HeyGem, OmniVoice and Handy connectors are gone - none of them was installed or used. Voice recordings sent for transcription no longer pile up in the data folder, and a picture model already downloaded says "Loading from this computer" instead of announcing a download.
- Models on another drive take effect (1.0.74): the folder chosen in Settings -> General for downloaded models is now used from the next start; 1.0.73 saved the choice but kept using the old folder.
- Only what is real (1.0.73): the Discord bot and the webhook gateway are removed (Telegram stays), and so are the text-reverse demo skill and the website's ComfyUI claims. Images -> This PC makes pictures only on this computer, at the size the model was trained for (SD 1.5 at 1024x1024 drew doubled pictures in 7 minutes). Local video says up front that its first use downloads about 28 GB once, and shows that download as it happens instead of "Reading the prompt" for 20 minutes. Settings -> General can keep downloaded models on another drive and move the ones already there. Compare uses your saved keys and the models on this computer. The GitHub reader reports a failure instead of inventing a repository.
- Speak starts at once (1.0.72): a reply read aloud was synthesised whole before any sound - a long answer took about 20 s to start on the phone. It is now spoken in pieces, the first a short one, each next piece made while the one before plays.
- Message buttons on the phone (1.0.71): Copy, Speak, Edit and Delete under each message appeared only on mouse hover, so on a touch screen they were never visible (Speak could not be found). They are now shown wherever the screen cannot hover.
- Speak stays on this computer (1.0.70): English read aloud is now spoken by Kokoro on this machine first - it used to go to Microsoft's online voice whenever there was a connection. Other languages (and English text Kokoro cannot read) still use the online voice. Kokoro is loaded shortly after start, so the first reply read aloud takes about 1.8 s instead of 8.6 s.
- Replies answered on the phone (1.0.69): a reply the phone answered alone, then synced to the computer as text, drew a Response stats card of dashes; a saved reply with nothing measured now shows one line - the model, and that no measurements were recorded.
- Feature sweep (1.0.68): offline speech-to-text failed in every build ("open() got an unexpected keyword argument 'metadata_errors'": faster-whisper 1.2.1 against PyAV 19), so SMARAN now decodes the audio itself; a scheduled job with no model could wait 300 s per slow cloud model (a one-word job took 233 s), now 60 s before the next is asked; `smaran models` lists what can answer on this computer (Ollama) apart from downloads that need vLLM; the website says that reading a reply aloud online sends its text to Microsoft's voice. Tested end to end: local Ollama chat, documents (answers from the file, says so when it is not there), memory, PIN lock, cloud picture, coding agent, Design Studio (two different pages), CLI.
- Phone finds the PC on opening (1.0.67): when the computer's address changed, the phone searched for it only when a message was sent, so it opened to "No conversations yet" and stayed unsynced (seen: two days, PC moved from .10 to .5 on the same Wi-Fi). The 20-second check now searches too, at most every two minutes, and only accepts a computer that proves it holds the pairing key.
- Fedora (1.0.66): the .rpm was installed, run and removed on Fedora 44 (dnf, clean). It found that every program the Linux app starts inherited the bundle's LD_LIBRARY_PATH, so the browser that shows the SMARAN window loaded the bundle's older libstdc++ and crashed ("GLIBCXX_3.4.30 not found") - on Fedora the window never opened. Programs it starts now get the system's libraries.
- Video fixes (1.0.65): any failed cloud video (most often a spent free GPU allowance) froze every video job until restart - the job lock was taken twice (found with py-spy); it now ends in seconds with the reason. "Continue this video" is shown under a finished cloud video, after a real run joined a 1.9 s clip and its continuation into a seamless 3.9 s video. The Video page no longer says hosted services charge per video. The scroll-down arrow is centred so it no longer covers the latest message's avatar, and the Tasks app shows its count when reopened.
- Response stats (1.0.64): the card under each reply is renamed from "Backend-reported response measurements" to "Response stats", and its Context and Source fields are removed; it shows the model, speed, first token, response time and total tokens. Apps in chat (Notes, Tasks, Schedule) were tested on the phone: a note and a task list survive a restart, and Schedule pauses and resumes a real job.
- Phone on its side (1.0.63): sideways, the conversation had about 80px of the screen - the SMARAN header, a tall engine bar and a two-row composer took the rest, and an app opened in the chat could not be used. The header now folds into the engine bar (its menu button moves there), the bar is one slim row, and the composer controls are 36px; the conversation area grew from 128 to 227 CSS px at the phone's 792x360. Portrait is unchanged.
- Phone answers keep their sources (1.0.62): a linked phone redrew the conversation every 20 s from its text-only sync copy, so a web answer lost its sources, measurements and follow-ups soon after arriving; it now redraws from the computer's saved record, and never while a reply is arriving. A search result with the next results glued onto its title and snippet is now cut back.
- Typing is checked (1.0.61): after typing, computer use reads the text back from the field (Notepad, WordPad, classic text boxes) and fails the step if the words are not there; it will not type while only the taskbar or desktop is in front; and before saying "done" it reads the file it opened, so a minimised or wrong window can no longer pass as finished. Settings -> Usage & Telemetry now has the switch for anonymous usage counts. The website was checked line by line against the app and every claim that was not true was removed.
- Computer use keeps its place (1.0.60): it can open a given file (open_file - documents only, never programs), it will not type unless the window it opened is in front, what you tell it mid-task stays in force for the whole task, and it is told never to close or touch other apps' windows.
- Computer-use safety (1.0.59): the agent will not click or press a key while a window that can delete, format or change disks is open (Deleting..., Disk Management, uninstall, BitLocker...); it stops and asks. It stops after doing the same thing three times without progress, and remembers the full text it typed.
- Live agent view (1.0.58): Live Browser and computer use show a large live view of what the agent sees, its step and a timer, and you can tell it something while it works - it reads it before its next step, and does not finish until it has.
- Apps inside chat (1.0.57): type /notes, /tasks or /schedule (or use the apps button beside Attach) and the app opens inside the conversation - a notepad and a to-do list that keep what you put in them, and your real scheduled jobs (pause, resume, run now, add). Apps run sandboxed with no network access and can only use the actions they declare.
- One account (1.0.56): once you have signed in on this computer, everything on it - calls, background jobs, the paired phone and what it syncs - belongs to that account; it used to split across three. The phone's "Linked to your computer" now asks the computer, and says so when it no longer recognises the phone.
- Companion relationship and memory (1.0.55): Amarya and Myra each keep how close you are (Stranger to Best friend), grown by real calls and kind words, lowered by rude words and weeks of silence; the level changes how she talks, and each call now knows what SMARAN remembers about you and what you talked about last time.
- Imagine upgrades (1.0.54): Speed / Standard / Quality modes and 1, 2 or 4 pictures per prompt in Images -> Cloud, like Grok Imagine. Once one picture is made the rest go straight to the service that made it, a refused one is tried again, and the free Pollinations limit is waited out instead of failing.
- Phone finds the PC again (1.0.53): when the router gives the computer a new address, the phone looks for it on the same Wi-Fi and reconnects - only to a computer that proves it holds this phone's pairing token (an HMAC of a fresh challenge), so the token is never sent anywhere else.
- PC freeze fixed (1.0.52): "Hey Jarvis" bringing the window forward could freeze the whole app - window and backend, so the phone could not reach it either. Window changes now go straight to Windows and never hold up other requests. On the phone, a reply made without the PC uses the model chosen in the top bar and says which model answered and how long it took, instead of an empty measurements card.
- Model Hub steady (1.0.51): the page no longer jumps while providers load (the last lists are shown at once and refreshed behind them), the key message floats instead of pushing the page down, and the model chosen for each provider is remembered - never an Arabic-only, guard or speech model picked by itself.
- Picture fallbacks (1.0.50): when the Pollinations key's free daily credit is used up, the picture is made keyless instead of failing, and a busy Pollinations server is tried again.
- Replicate removed completely (1.0.49): gone from Images too, and from the key table, so SMARAN no longer has anything that spends money on Replicate. Pictures are FLUX on the free NVIDIA key or Pollinations; video is Wan 2.2 / LTX-Video on Hugging Face.
- Video without Replicate (1.0.48): Replicate is removed from video everywhere - the Video tab, the list of video sources, and chat. When this PC cannot make a video asked for in chat, it now goes to the free cloud video (Wan 2.2 / LTX-Video on Hugging Face) instead of paid Replicate.
- Model Hub (1.0.47): Replicate removed from Model Hub & Cloud APIs.
- Phone model details (1.0.46): "Details of the selected model" on the phone reads models.dev directly instead of asking the paired PC, which showed "Failed to fetch" when the PC could not be reached.
- Phone keys (1.0.45): a key saved in Model Hub on the phone is checked with the provider directly and kept on the phone, then sent to the paired PC when it answers. A phone paired with a PC it could not reach failed every key, and the reason was hidden; it now shows under the Save button.
- Free cloud video (1.0.44): Video -> Cloud makes video free with no key - Wan 2.2 (a FLUX picture brought to life) and LTX-Video on Hugging Face's free GPUs, falling back to LTX when Wan is busy. Pollinations moved all its video to paid, so it is no longer offered for video; Replicate is folded under "Paid, with your own key". The model library and the temporary-chat button are removed, and a key saved in Model Hub on a phone with no PC is checked with the provider itself.
- Phone notifications (1.0.43): SMARAN never asked for permission to post notifications, so on Android 13+ "SMARAN heard you - tap to talk" and "stopped listening" were never seen. Settings -> Voice now shows when they are off, with an Allow button.
- Phone Voice settings (1.0.42): the "Speech Synthesizer Voice" picker is gone from the phone. Android's web view lists no speech voices, so it only ever said "No voices installed" and Test Voice did nothing; the phone speaks in the persona's own voice.
- "Hey SMARAN" from any app (1.0.41): on Android 14 and later the wake was heard but Android blocked SMARAN from coming forward over another app. Settings -> Voice now shows whether it may open by itself and an Allow button for "Display over other apps"; until then a wake shows a "SMARAN heard you - tap to talk" notification instead of nothing.

## Honest limitations

- The starter is a small text model. It is not a vision model and no quality, speed, or latency guarantee is made.
- The first local STT request can download the configured faster-whisper model into the persistent data volume.
- Browser microphone permissions and autoplay rules still apply. eSpeak voices are offline and functional, but they are not neural voice clones.
- A web browser cannot directly read complete host hardware telemetry through standard browser APIs; that is why the installer runs a narrowly scoped host bridge.
- macOS Docker Desktop does not provide GPU passthrough to the Ollama container. Linux/Windows GPU acceleration requires vendor-specific Docker runtime setup.
- Static model-catalog descriptions and historical benchmark metadata are not presented as runtime measurements.
- Saved custom connectors are not active until a real protocol/authentication handshake is implemented and succeeds.
- Docker Desktop has its own licence terms; larger commercial organizations should review them before deployment.
- Computer use is driven by whatever vision model is available; small local models misplace clicks more often than large ones. Typing is read back only where Windows exposes the text (Notepad, WordPad, classic text boxes); in browsers and most modern apps the agent says it cannot check rather than claiming it did. It does not work on Wayland, which blocks other programs from capturing the screen and sending input.
- Cloud images and video are free but not private: prompts go to NVIDIA, Pollinations or Hugging Face, and Hugging Face's free GPUs have a daily allowance per connection, with a queue at busy times. Very large open models (Wan 2.2 14B, HunyuanVideo, FLUX.2) need far more GPU memory than a 6 GB card; use the cloud or ComfyUI for them.

## SMARAN.AI Codex — the VS Code extension

**[Install from the Marketplace](https://marketplace.visualstudio.com/items?itemName=ShashwatMishra.smaran-ai-codex)**, or from
[`vscode-extension/`](vscode-extension) in this repository.

A coding agent in the sidebar: give it a task and it reads the project,
changes files, runs commands, reads what they printed, and keeps going until
the work is done — every step on screen.

**It does not need this app.** The agent runs inside the extension. All it
wants is a model, either in Ollama on your machine or a provider key.

Four modes decide how much it may do without asking — Plan, Manual, Edit
automatically, Auto — and they are enforced where the tool would run rather
than asked of the model: in Plan mode the tools that change things refuse,
whatever the model tries.

Everything is confined to the folder open in VS Code. Paths are resolved and
then checked to still be inside it.

Up to 1.5.0 this was not an agent. It sent one question, scanned the one reply
with two regular expressions, and stopped — the model never learned whether
the file was written or the test passed. 2.x runs the loop.

## Validation

```powershell
python -m py_compile backend/app/main.py backend/app/utils.py backend/app/translator.py backend/bootstrapper.py host_telemetry_bridge.py
cd frontend
npm run build
node node_modules/@playwright/test/cli.js test tests/visual/responsive.spec.js --config=playwright.local.config.js --project=chromium
```

The README screenshots are produced by the same runner, against a live app:

```powershell
cd frontend
npx playwright test tests/screenshots.spec.js --config=playwright.local.config.js
```

Set `SHOT_BASE` if the app is not on `http://127.0.0.1:8805`. Retake them when
the interface changes rather than letting them drift.

The responsive matrix covers `320x568`, `375x667`, `390x844`, `844x390`, `768x1024`, `950x900`, `1024x768`, `1280x720`, and `1440x900`, plus a portrait-to-landscape resize.

## Data and privacy

- Desktop app data: `%LOCALAPPDATA%\SMARAN.AI\data` on Windows, `~/.local/share/SMARAN.AI/data` (or `$XDG_DATA_HOME`) on Linux. Deleting it deletes chats, memory, keys and settings.
- The app sends no usage data: no install id, no launch or usage counts.
- Docker: persistent app data is the volume `smaran_data`.
- Persistent Ollama models: `smaran-ai-ollama-models` (installer) or `ollama_models` (Compose).
- Host telemetry file is mounted read-only into the app container.
- Provider keys are user configuration and should never be committed to source control.

## Project licensing

SMARAN.AI is released under the [MIT License](LICENSE). Bundled and runtime dependencies keep their own upstream licences; see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

## Developer

Created and maintained by Shashwat Mishra.

- LinkedIn: <https://www.linkedin.com/in/sm980/>
- Portfolio: <https://shashwatmishra-portfolio.netlify.app/>
