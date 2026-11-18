# SMARAN.AI handoff - everything that is NOT finished (2026-11-18, after 1.1.79)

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
| GitHub main repo release | v1.1.79 | Setup.exe + store .msix + smaran.exe uploaded (includes All Agents Hub, Custom Agents Store + Launch/Publish, Second Brain + Drive upload, AI Audio / Clip Genius / Translation / Word / Excel / PowerPoint studios, Workflows routine templates, Personalization + Auto Research + Custom Dictionary, 5-channel Chat Apps Connect + Gateway Integrations, Display Language + Profile Name, pure-Python Office export via Pages Studio, plus all `1.1.77`/`1.1.78` fixes). Post-release commit also adds `5/21` `luna` `.webm` clips (`idle, talking, thinking, happy, sad`) on `main` for the next build. **No APK yet** (needs Chrome download of Play's signed universal APK). |
| Website (pages-site) | 1.1.79 text | Live. **Android download button still serves 1.1.72** (Play-signed). |
| Downloads repo `SMARAN.AI-downloads` (what the website links to) | v1.1.72 | Latest = 1.1.72 with Play-signed APK, Setup.exe, msix, smaran.exe, vsix. **Download Play's Signed, universal APK in Chrome from Play Console to update `SMARAN.AI-downloads`!** |
| Google Play (closed testing "Alpha") | 1.1.75 live / 1.1.79 in review | **`21235 (1.1.75)` is LIVE (`Available to selected testers`, 18 Nov 01:43)**. Sign-in details (`App access`) updated & **`21239 (1.1.79)` (`SMARAN-1.1.79.aab`, Active, Enhanced, API 24+, Target SDK 36, `100.0%` rollout) sent for review** on 18 Nov (`Changes in review`, `1 change sent for review`). Share/test link: `https://play.google.com/apps/test/ai.smaran.app/21239`. **`Signed, universal APK` (`90.5 MB`) is already generated** in Play Console App bundle explorer (`artifactId=4860252611364685115&tab=downloads`) — embedded browser blocked `.apk` download (`DOWNLOAD_BLOCKED`), so owner clicks Download in Chrome to update `SMARAN.AI-downloads`. |
| Microsoft Store | 1.1.75.0 live / 1.1.79.0 in certification | **`1.1.75.0` (Submission 30) is LIVE in Microsoft Store.** **`SMARAN.AI_1.1.79.0_x64_store.msix` (`1.1.79.0`, 393.8 MB, Submission 31) validated, What's new saved, and submitted for certification** (`Update in certification`, active `Certification` stage per subagent on `partner.microsoft.com`; `Submission 30` remains live until `Submission 31` publishes). |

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

### 3.1 Pet movement clips: 5 of 21 made (16/21 BLOCKED on HF ZeroGPU quota)
- Pets are Luna (default), Blaze, Fenn. Code is done: `frontend/src/components/PetVideo.jsx`
  plays `frontend/public/pets/video/<pet>/<clip>.webm` and picks the clip from the AI's
  real state (talking while words appear / voice plays, thinking while working, happy /
  sad / surprised from `utils/petMood.js`, wave). Until clips exist for remaining states/pets,
  it falls back to `<pet>/idle.webp` (already there) with CSS mood effects.
- **Completed (`5/21`, transparent VP9 `.webm` + `.webp`)**:
  - `luna`: `idle.webm` (`222,171` B), `talking.webm` (`273,528` B), `thinking.webm` (`250,524` B), `happy.webm` (`333,583` B), `sad.webm` (`181,472` B) in `frontend/public/pets/video/luna/` (also synced to `backend/frontend_dist/pets/video/luna/`).
  - Updated `tools/pets/clips.py` to try unauthenticated Wan 2.2 on Hugging Face before token/LTX fallback (which succeeded for `luna/sad.mp4`).
- **Still missing (`16/21`)**: `luna`: `surprised, wave` (2); `blaze`: all 7; `fenn`: all 7.
- Scripts (in repo): `tools/pets/clips_until_done.py` makes all remaining clips, retrying every
  30 min: Wan 2.2 image-to-video on Hugging Face from `tools/pets/hero/<pet>.png`, then
  `tools/pets/cutout.py` cuts out every frame (rembg) into WebM with alpha.
  Run: `D:\sbv\Scripts\python.exe -u tools\pets\clips_until_done.py`
  (raw clips go to `D:\gh\walkthrough\pet-clips\<pet>\`).
- Blocker: remaining requests are refused - Hugging Face free ZeroGPU quota (both saved token
  and unauthenticated/LTX-Video fallback) is used up ("refills within a day"). Gemini's video/image
  quota is also used up. NVIDIA's key has no video model. The PC (RTX 2060 6 GB, no torch) cannot run it locally.
  Fix: wait for the daily refill, or the owner buys Hugging Face PRO (the AI must not pay).
- After the remaining clips exist: watch each one (character must not change shape, no camera
  move, cut-out edges clean), then ship (section 2) so all `.webm` clips bundle into new installers/APK/MSIX.

### 3.2 Website Android download is still 1.1.72
`21239.aab (1.1.79)` is active in Play Console App bundle explorer and its **`Signed, universal APK` (`90.5 MB`)** is already generated and open on the Downloads tab (`https://play.google.com/console/u/0/developers/6157802955678012572/app/4976053108284069320/app-bundle-explorer?artifactId=4860252611364685115&tab=downloads`), but the embedded agent browser blocks `.apk` downloads (`application/vnd.android.package-archive`). Once the owner clicks that Download button (saving `21239.apk`), run step 2.6 (`apksigner` SHA-256 `e8c6d124...` check, upload to `v1.1.79` main release and `SMARAN.AI-downloads`).

### 3.3 Google Play "App access" test login — SUBMITTED FOR REVIEW
`All or some functionality is restricted` -> **Yes** with a **Google Play Reviewer** test account (email, password, and access confirmation) was added and saved in Play Console (`App content -> Sign-in details`), and **`Changes in review`** is active alongside `Closed testing - Alpha / 21239 (1.1.79)` (`1 change sent for review`).

### 3.4 Changes verified on PC & OPPO CPH2573 (`8f807260`, real phone `1.1.79` + `1.1.75`)
Verified live on connected `OPPO CPH2573` (`8f807260`) via side-by-side `ai.smaran.app.review` (`1.1.79` release build, cleanly uninstalled afterwards leaving Play-signed `ai.smaran.app` `versionCode=21235` / `1.1.75` `[9460c7ed]` intact), Play `1.1.75`, and PC Chromium/pytest:
1. **Link Your Phone / Session Expiry**: `DevicePairing.jsx` (`jsonRequest`), `SettingsModal.jsx`, `ModelHubModal.jsx`, and `OllamaManager.jsx` send `fetchWithAuth` Bearer + `companionHeaders()`, `GoogleAuthGate` embeds `session_token` & fires `smaran:signed-in`, and `Link a computer` pairing modal opens cleanly on phone. Verified in Chrome Playwright (`[PAIRING]` + `[UI PAIRING]` real 6-digit code & QR, zero `#smaran-session-ended`).
2. **Unlink & Dispatch Standalone Parity**: `DevicePairing` phone unlink notifies PC `DELETE /api/companion/devices/{id}` before clearing `sm_host_link`; `SettingsModal -> Connectors & Devices` and `DispatchView` cleanly show **Linked** vs **Standalone** phone state.
3. **Android Voice PiP, Swipe-Scroll & Voice Leave/Return (`3.4.1`, `3.4.4`, `3.4.8`) — Verified on `OPPO CPH2573` (`1.1.79`)**:
   - **Real phone account signup & mobile Chat/Settings UI (`1.1.79`)**: Created standalone test account (`verify2@example.com` / `PhoneVerify`), opened Chat, Navigation drawer, and `Settings & Preferences -> General & Theme`; verified swipe-scroll (`3.4.8`, `input swipe 540 1600 540 700 300`) smoothly scrolled `DEFAULT LLM MODEL ENGINE` from `y=2067` to `y=825` and brought `Profile Name` (`PhoneVerify`) into view.
   - **Real phone Voice resume (`3.4.4`, `1.1.79`)**: Tapped `More -> Speak Voice conversation`, granted Android runtime `Allow SMARAN.AI Demo to record audio?` (`While using the app`), verified `SMARAN.AI JARVIS` reached `Listening` (`Button LISTENING`), pressed `KEYCODE_HOME`, relaunched via launcher, and confirmed immediate recovery to `Listening` (not stuck on `"Microphone access granted"`).
   - **Real phone Voice PiP (`3.4.1`, `1.1.79`)**: Tapped `Shrink and pin above other apps, so you can work while it listens`; OS `dumpsys activity activities` confirmed `mWindowingMode=pinned`, `mBounds=Rect(700, 1690 - 1032, 2280)`, `rootPinnedTask=Task=22276`, and `pip_input_consumer` above Launcher.
4. **Android Local Model Background Downloads & Notification Prompt**: Verified live on connected `OPPO CPH2573` (`ai.smaran.app` `1.1.75`): tapping `Resume` on `Gemma 4 E4B` immediately presented the Android 13+ `Allow SMARAN.AI to send you notifications?` permission dialog while non-blockingly starting `LocalModelDownloadService` (`isForeground=true`, `foregroundId=4108`, `types=0x00000001`), resumed `.part` cleanly from `1.7 GB -> 1.9 GB`, and paused cleanly (`76.3 GB` free).
5. **Free Forever Image Generation & Proactive Quota UI**: Added `aihorde` (`AI Horde`, no API key, no credit card, no ZeroGPU limit) as selectable Image provider in `cloud_media.py` / `imaging/routes.py` / `CloudStudio.jsx`, plus `/api/cloud/provider-status` & frontend quota/credit notices + billing links (`SettingsModal`, `CloudStudio`, `standalone.js`).
6. **Collapsed Desktop Sidebar & Chat History Popover**: Compact 2-column grouped collapsed rail (`Sidebar.jsx`, `w-[80px]`) keeps `Dispatch` visible even on `1280x690` DPI-scaled screens, plus floating `Recents` / `Coding Tasks` popover with `+ New` & `Settings`.
7. **Linked Mobile Local Hardware (PC Ollama) Access**: Removed `hidden md:flex` restriction in `ModelHubModal.jsx` when a phone is connected (`!phoneOnly()`), and added `fetchWithAuth` + `companionHeaders()` across `ModelHubModal.jsx` & `OllamaManager.jsx`.

Verified in `1.1.79` suites (all run post-edit with `0` failures):
- Frontend unit & static checks (`node --experimental-vm-modules --test frontend\tests\*.test.mjs`): `422/422` pass (re-verified after adding `5` `luna` `.webm` clips).
- Backend pytest suites run for `1.1.79` (`test_suite_features.py`, `test_custom_instructions.py`, `test_scheduler_jobs.py`, `test_pages.py`, `test_office_writers_refuse_empty.py`, `test_local_guard.py`): `114/114` pass (`test_suite_features.py` covers `/api/personalization`, `/api/personalization/auto-research`, `/api/custom-agents`, `/api/studio/translate`, `/api/studio/audio`, `/api/agent/scheduler/blueprints`, and `/api/drive/upload`).
- Real-Chrome Playwright E2E checks (`verify_fixes_pc.py`, `verify_voice_resume.py`, and `verify_suite_179.py`): all passed against built `backend/frontend_dist`, including Home Suite Dock (`Slides`, `ChatAppsConnectModal`), `All Agents` + `Custom Agents` store (`Create -> Run -> Active Custom Agent bar -> Clear -> Publish`), real `Word .docx` export, Hindi `Translation`, `AI Audio` WAV -> Drive, `Clip Genius` MP4 cut -> Drive, `AI Meeting Notes`, `Second Brain` (`New page`, `.txt` Drive upload, `Ask Brain`, `About Me`, `Brain Map`, `Private Notes`, `SMARAN Project History`), `Workflows` (`Daily brief` scheduling + controls), and `Settings` (`General`, `Personalization`, `Integrations & Gateways`), with `0` uncaught page errors and `0` third-party brand leaks.
- **3.4.1–3.4.8**: verified directly on real `OPPO CPH2573` (`1.1.79` side-by-side & `1.1.75` Play) and automated Chrome/unit suites.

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
- Uploading the 90 MB .aab / 412.9 MB .msix from the browser: in an automation sandbox (`webview_browser`), `setInputFiles` caps uploads at 50 MiB and `page.evaluate()` is disabled, so >50 MiB packages must be drag-and-dropped in desktop Chrome/Edge or uploaded in the user's normal browser (Play's desktop `DataTransfer` approach only works where `eval` is allowed).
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
