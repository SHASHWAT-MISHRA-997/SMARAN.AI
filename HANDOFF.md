# SMARAN.AI handoff - everything that is NOT finished (2026-11-17, after 1.1.73)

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
| GitHub main repo release | v1.1.73 | Setup.exe + store .msix uploaded. **No APK yet** (needs Play-signed APK, see 3.2). |
| Website (pages-site) | 1.1.73 text | Live. **Android download button still serves 1.1.72** (Play-signed). |
| Downloads repo `SMARAN.AI-downloads` (what the website links to) | v1.1.72 | Latest = 1.1.72 with Play-signed APK, Setup.exe, msix, smaran.exe, vsix. **Needs v1.1.73.** |
| Google Play (closed testing "Alpha") | 1.1.72 live, **1.1.73 in review** | Check Publishing overview; nothing to do until reviewed. |
| Microsoft Store | 1.1.66 live to users, **1.1.73 in certification** (submission 29) | 1.1.72 certification was cancelled at owner's request. Wait 1-3 days. |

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

### 3.4 Changes that were built but NEVER tested on a real device
Test each on the owner's phone (Play 1.1.73 once live) and on the PC app:
1. Floating window: start a voice call (AMARYA / MYRA / Energy Core), make it float
   (picture-in-picture), expand it again -> full app with End / Mute / Ambience must come
   back. Fix in `MainActivity.java onResume` + `PipCompanion.jsx` (resize listener). Only the
   "leave app and come back" path was tested; the real PiP expand was not.
2. Linked phone shows the PC's images and videos (Images / Video library on the phone
   while linked): `utils/authedSrc.js`, `MediaGallery.jsx`, `CloudStudio.jsx`. Not seen working.
3. Voice call: a long reply caption no longer covers "Type a message" (`HackerVoiceAssistant.jsx`). Not seen.
4. Voice call: after leaving the app and coming back, listening restarts by itself (no "Try again"). Not seen.
5. Gemini "503 high demand" -> retries other Gemini models (`utils/standalone.js`
   `GEMINI_OVERLOAD_FALLBACKS`). Not seen live; check those model ids still exist.
6. Pet on the phone: thinking while a reply is made, talking while words arrive, mood at
   the end (`ChatArea.jsx` direct/phone path). Not seen - the phone's DeepSeek key had no credit.
7. PC sidebar: tools two per row, Recents gets room (`Sidebar.jsx`). Not looked at on the PC.
8. Page cannot scroll off on a phone (`index.css` html.is-handheld + `main.jsx`): only
   tested in a demo build with swipes, not in the Play build.

### 3.5 Owner's phone uses DeepSeek with no credit
It answers "402 Insufficient Balance". The owner must add credit or switch the phone to
Gemini / Groq / an on-phone model in Settings -> AI Provider.

### 3.6 Earlier list items still open
- Sidebar "fake features" audit: only Dispatch presets were fixed. Still check Drive,
  Mail, Team, Scheduled, Dots, Live Browser, Plugins, Terminal really work end to end on
  the PC; remove or label anything that does not.
- Design Studio "research" failed when the Gemini quota ran out - make it fall back to
  another provider or say so clearly. (The empty "Technical Document" is fixed in 1.1.68.)
- Dead code: `DesktopPet.jsx` still holds the old SVG pet drawings and the `RENDERED`
  webp list (`frontend/public/pets/render/*.webp`); nothing reaches them now. Remove them.
- Owner only: sign in once on the PC (per-device sessions), rotate the Google OAuth
  client secret, get 12 testers active for 14 days so Play allows production.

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
