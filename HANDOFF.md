# SMARAN.AI handoff - everything that is NOT finished (2026-11-18, after 1.1.77)

Give this whole file to the next AI as its prompt. Every line below is checked
against the real state; nothing here is a guess. Where something was never
tested on a real device, it says so.

## 0. Ground rules for whoever continues

- Work only in `D:\gh\SMARAN.AI` (git, branch `main`, remote GitHub
  SHASHWAT-MISHRA-997/SMARAN.AI). Never edit `C:\Users\shash\OneDrive\Desktop\SMARAN.AI-main` - it is a stale copy.
- Python venv: `D:\sbv\Scripts\python.exe`. Android SDK/JDK: `D:\android-build`. adb:
  `D:\android-build\sdk\platform-tools\adb.exe` (owner's phone: OPPO CPH2573).
- Never send messages, never pay, never type passwords or PINs, never change the
  phone's system settings. Ask the owner for anything that needs those.
- Owner wants nothing fake: if a feature cannot really work, remove it or say so in the UI.
- After every change, ship everywhere without being asked (section 2).

## 1. Where every channel stands right now

| Channel | Version | State |
|---|---|---|
| GitHub main repo release | v1.1.77 | Setup.exe + store .msix + smaran.exe uploaded (includes local-chat `manual_model_selection` UnboundLocalError fix & 2-col collapsed sidebar `Dispatch` fix). **No APK yet** (needs Chrome download of Play's `21235.apk`). |
| Website (pages-site) | 1.1.77 text | Live. **Android download button still serves 1.1.72** (Play-signed). |
| Downloads repo `SMARAN.AI-downloads` (what the website links to) | v1.1.72 | Latest = 1.1.72 with Play-signed APK, Setup.exe, msix, smaran.exe, vsix. **Download `21235.apk` (`1.1.75`, 90.4 MB) in Chrome from Play Console (`.../releases/19/details`) to update `SMARAN.AI-downloads`!** |
| Google Play (closed testing "Alpha") | 1.1.75 live | **`21235 (1.1.75)` is LIVE (`Available to selected testers`, 18 Nov 01:43)**. Share/test link: `https://play.google.com/apps/test/ai.smaran.app/21235`. |
| Microsoft Store | 1.1.75.0 live | **`1.1.75.0` (Submission 30) is LIVE in Microsoft Store.** `1.1.77.0` MSIX built (`D:\gh\release\SMARAN.AI_1.1.77.0_x64_store.msix`) with `manual_model_selection` & collapsed `Dispatch` fixes. |

## 2. How to ship (the full routine)

1. `python tools/bump_version.py 1.1.NN` and set `Version="1.1.NN.0"` in
   `packaging/store/AppxManifest.xml` (use [IO.File] with an absolute path).
2. `powershell -ExecutionPolicy Bypass -File D:\gh\build_all.ps1` - builds
   `D:\gh\release\SMARAN.AI-Setup.exe`, `smaran.exe`, `SMARAN.AI_1.1.NN.0_x64_store.msix`,
   `SMARAN-AI.apk` (upload-key signed - do NOT publish this one) and `%TEMP%\SMARAN.aab`.
   It restores `backend/app/oauth_config.py` at the end; if a build is killed, run
   `git checkout -- backend/app/oauth_config.py` yourself.
3. Commit + push; `gh release create v1.1.NN` with Setup.exe + msix on the main repo.
4. Website: `python website/publish_pages.py D:\gh\pages-site`, then commit + push in `D:\gh\pages-site`.
5. Play: Play Console -> SMARAN.AI -> Test and release -> Closed testing (track id
   4698499506024952302) -> Create new release -> upload the .aab -> release notes ->
   Next -> Save -> Publishing overview -> "Submit 1 change for review" -> "Send changes for review".
6. After Play has the version: owner downloads Play Console -> Latest releases and
   bundles -> that version -> Downloads -> **"Signed, universal APK"** in Chrome (the
   browser pane cannot download it). Check it: `apksigner verify --print-certs` must show
   SHA-256 starting `e8c6d12484476dd8`. Then put it as `SMARAN-AI.apk` on the main repo
   release (`gh release upload --clobber`) AND create the release on
   `SHASHWAT-MISHRA-997/SMARAN.AI-downloads` with `--latest` (APK, Setup.exe, msix,
   smaran.exe, `D:\gh\release\smaran-ai-codex-2.31.0.vsix`). Verify:
   `curl -sIL https://github.com/SHASHWAT-MISHRA-997/SMARAN.AI-downloads/releases/latest/download/SMARAN-AI.apk`
   shows the new file's size.
   Why: an APK signed with our upload key (`35116f3b...`) makes Play updates fail with
   INSTALL_FAILED_UPDATE_INCOMPATIBLE for anyone who installed from the website.
7. Microsoft Store: Partner Center -> product 9P5GW587VP6G -> Start update (or the draft)
   -> Packages -> upload the msix -> Save -> Store listings -> English (United States) ->
   "What's new in this version" -> Save -> Submit for certification. The
   `runFullTrust` warning is normal (already approved).

## 3. Not finished - do these

### 3.1 Pet movement clips: 0 of 21 made (BLOCKED)
- Pets are Luna (default), Blaze, Fenn. Code is done: `frontend/src/components/PetVideo.jsx`
  plays `frontend/public/pets/video/<pet>/<clip>.webm` and picks the clip from the AI's
  real state (talking while words appear / voice plays, thinking while working, happy /
  sad / surprised from `utils/petMood.js`, wave). Until clips exist it shows
  `<pet>/idle.webp` (already there) with CSS mood effects.
- Missing files: for each of luna, blaze, fenn: `idle, talking, thinking, happy, sad, surprised, wave` `.webm` (see-through VP9 with alpha) = 21 files.
- Scripts (in repo): `tools/pets/clips_until_done.py` makes all of them, retrying every
  30 min: Wan 2.2 image-to-video on Hugging Face from `tools/pets/hero/<pet>.png`, then
  `tools/pets/cutout.py` cuts out every frame (rembg) into WebM with alpha.
  Run: `D:\sbv\Scripts\python.exe -u tools\pets\clips_until_done.py`
  (raw clips go to `D:\gh\walkthrough\pet-clips\<pet>\`).
- Blocker: every request is refused - the owner's Hugging Face token's free ZeroGPU time
  is used up ("refills within a day"). Gemini's video/image quota is also used up.
  NVIDIA's key has no video model. The PC (RTX 2060 6 GB, no torch) cannot run it locally.
  Fix: wait for the refill, or the owner buys Hugging Face PRO (the AI must not pay).
- After the clips exist: watch each one (character must not change shape, no camera
  move, cut-out edges clean), then ship (section 2).

### 3.2 Website Android download is still 1.1.72
Do step 2.6 for 1.1.73 once Play has approved it.

### 3.3 Google Play "App access" now needs a test login (NOT DONE - important)
1.1.69 removed "Continue without an account", so Google's reviewers can no longer get
in without signing in. Play Console -> App content -> App access: set "All or some
functionality is restricted" and give a working test account (email + password + steps).
The owner must create that account and type the password themselves. Without it Play can reject the review.

### 3.4 Changes verified on PC & OPPO CPH2573 (`1.1.75`)
Verified live in `1.1.75`:
1. **Link Your Phone / Session Expiry**: `DevicePairing.jsx` (`jsonRequest`), `SettingsModal.jsx`, `ModelHubModal.jsx`, and `OllamaManager.jsx` now send `fetchWithAuth` Bearer + `companionHeaders()`, `GoogleAuthGate` embeds `session_token` & fires `smaran:signed-in`, and `AuthContext` clears stale Google markers on 401. Verified live in Chrome Playwright (`[PAIRING] Bearer auth OK without cookie` + `[UI PAIRING]` real 6-digit code & QR with zero `#smaran-session-ended` banner).
2. **Unlink & Dispatch Standalone Parity**: `DevicePairing` phone unlink notifies PC `DELETE /api/companion/devices/{id}` before clearing `sm_host_link`; `SettingsModal -> Connectors & Devices` and `DispatchView` clearly distinguish **Linked** vs **Standalone** phone state.
3. **Android Floating / PiP Cleanup & Voice Resume**: `MainActivity.onResume` + `PipCompanion` + `HackerVoiceAssistant` + `App.jsx` unconditionally strip `sm-pip` & `sm-pip-figure` on full-screen return.
4. **Android Local Model Background Downloads & Storage**: Added `LocalModelDownloadService` (`dataSync` foreground service with `PARTIAL_WAKE_LOCK` + `WifiLock`, runtime `POST_NOTIFICATIONS` request, `.part` HTTP `Range` resume & HTTP 416 handling, `android:hasFragileUserData="true"`, internal+external lookup). Verified live on connected `OPPO CPH2573` (`8f807260`): service remained `isForeground=true` for ~3 min across Chrome & Home screen switches while streaming at `4.6-4.9 MB/s`; temporary test package `ai.smaran.app.review` permanently uninstalled while `ai.smaran.app` (`1.1.72`, keys & local models) stayed completely untouched.
5. **Free Forever Image Generation & Proactive Quota UI**: Added `aihorde` (`AI Horde`, no API key, no credit card, no ZeroGPU limit) as selectable Image provider in `cloud_media.py` / `CloudStudio.jsx`, plus `/api/cloud/provider-status` & frontend quota/credit notices + billing links (`SettingsModal`, `CloudStudio`, `standalone.js`). Verified in Chrome Playwright (`[CLOUD_MEDIA]`, `[PROVIDER_STATUS]`, `[UI CLOUD IMAGES]`).
6. **Collapsed Desktop Sidebar & Chat History Popover**: Grouped collapsed rail (`Sidebar.jsx`, `w-[66px]`) with hidden scrollbar, top 4 recent pills directly in rail, floating `Recents` / `Coding Tasks` popover with `+ New`, real avatar initials/photo + `Settings` button. Verified in Chrome Playwright (`[UI COLLAPSED SIDEBAR]`).
7. **Linked Mobile Local Hardware (PC Ollama) Access**: Removed `hidden md:flex` restriction in `ModelHubModal.jsx` when a phone is connected (`!phoneOnly()`), and added `fetchWithAuth` + `companionHeaders()` across `ModelHubModal.jsx` & `OllamaManager.jsx`. Verified on `390x844` Playwright mobile viewport (`[UI MOBILE MODELHUB]`).
8. **Still needs manual check on Play build (`ai.smaran.app`) after Play updates**: voice call leave+return (`3.4.4`) with mic + swipe-scroll (`3.4.8`) and PiP character float on paired PC call (`3.4.1`).

Verified in `1.1.75` / `1.1.76` suites:
- Frontend unit tests: `421/421` pass (`0` fail).
- Full backend pytest (`pytest backend\tests`): `2,396 passed, 4 skipped, 1 failed` (`test_computer_agent.py::test_the_real_window_list_works_here`, fails only when headless Windows session returns `[]` visible desktop windows; all `19/19` cloud media & images tests pass, including live AI Horde `POST /api/image/cloud/generate` -> real PNG download, Companion `GET /api/ollama/installed` `200`, Companion `DELETE` unlink, and Light Mode Design Studio `<pre>` background check).
- **3.4.2**, **3.4.3**, **3.4.5**, **3.4.7**: verified live & automated.

### 3.5 Owner's phone uses DeepSeek with no credit
It answers "402 Insufficient Balance". The owner must add credit or switch the phone to
Gemini / Groq / an on-phone model in Settings -> AI Provider.

### 3.6 Owner-only items still open
- Owner only: sign in once on the PC (per-device sessions), rotate the Google OAuth
  client secret, get 12 testers active for 14 days so Play allows production.

(Done in 1.1.74: 8-sidebar API + UI audit passed for Drive, Mail, Team, Scheduled, Dots, Live Browser, Plugins, Terminal; Design Studio research/fact-check/chat fallback under Gemini 429 verified live via NVIDIA; dead SVG pet code, `RENDERED` list, `frontend/public/pets/render/`, and `frontend/public/pets/smaru/` removed; `pet-drag.test.mjs` updated and 421/421 frontend unit tests pass.)

## 3.7 Practical details the next AI needs
- Play Console: developer id 6157802955678012572, app id 4976053108284069320, package
  `ai.smaran.app`, closed-testing track id 4698499506024952302. Play's app-signing key
  SHA-256 starts `e8c6d12484476dd8`; our upload key starts `35116f3b2c0f7025`.
- Partner Center: product 9P5GW587VP6G (SMARAN.AI, MSIX). Sessions expire often; the
  owner signs in himself (never type his password).
- Provider keys used by the scripts: `%LOCALAPPDATA%\SMARAN.AI\data\cloud_keys.json`
  (nvidia, gemini, huggingface). The backend reads Hugging Face from env
  `HUGGINGFACE_API_KEY` (not HF_TOKEN). Never print or commit these keys.
- Uploading the 90 MB .aab / 415 MB .msix from the browser: run a small local file server
  with CORS on 127.0.0.1:8797 serving `D:\gh\release` (Access-Control-Allow-Origin * and
  Access-Control-Allow-Private-Network true), then in the page:
  `fetch('http://127.0.0.1:8797/<file>') -> blob -> new File -> DataTransfer -> input[type=file].files`,
  and dispatch a `change` event. Stop the server afterwards.
- Phone automation: adb `shell uiautomator dump` for text and positions, `input tap/text/keyevent`,
  `exec-out screencap -p` for screenshots. Release builds have WebView debugging off.
- A side-by-side test install without touching the Play app: build with
  `gradlew assembleRelease -PsmaranReviewDemo` (package `ai.smaran.app.review`, "SMARAN.AI Demo").
  Uninstall it afterwards.
- Desktop app's backend runs on port 3003; a throwaway test backend can run with
  `DATA_DIR=%TEMP%\smaran_e2e` on port 3011 (copy cloud_keys.json there first).
- Memory notes for Claude live in `C:\Users\shash\.claude\projects\C--Users-shash-OneDrive-Desktop-SMARAN-AI-main\memory\`.

## 4. Done and verified today (do not redo)
- Play 1.1.72 published; owner's phone updated itself to 1.1.72 from Play.
- Phone reinstalled from Play (it had the differently signed website APK).
- Website download repo moved from 1.1.61 to 1.1.72 with Play-signed APK (size verified).
- Design Studio: local model that only "thinks" no longer leaves the page empty for 30 min
  (wall-clock first-word limit in `backend/app/main.py`); verified: Technical Document in 25 s.
- Backend tests: 2,404 pass (clipboard test flaky when run with everything).
- Pets' ring removed; Nova 3D robot and puppet pets removed at owner's request.
- "Continue without an account" removed (owner's request); verified not in the APK/AAB.
- Pages workflow `push` trigger removed.
