# Microsoft Store edition (`v1.1.83.0`)

Product: SMARAN.AI (`9P5GW587VP6G`). Partner Center submission:
`1.1.83.0` (hotfix fixing Python 3.14 / Tcl 9 `pyi_rth__tkinter` startup crash + security hardening).
Official Website: `https://smaran-ai-os.vercel.app/`
Privacy Policy: `https://smaran-ai-os.vercel.app/privacy`

This packages the existing native Windows build as an x64 desktop MSIX for
Windows 10 build 19041 or later. The manifest uses the identity and publisher
assigned by Partner Center. The native process requires `runFullTrust`; Microsoft
must approve that capability during certification.

## Build

1. Build the ordinary native distribution with the repository's `build_exe.py`.
2. From `frontend`, set `VITE_STORE_BUILD=1`, then run
   `npm exec vite -- build --outDir ../build/microsoft-store/frontend --emptyOutDir`.
3. From the repository root, run `python packaging/store/build_store.py`.

The script needs Pillow and the Windows SDK MakeAppx tool at the path specified
in the script. It creates a fresh staging directory and writes the MSIX, verbose
MakeAppx log, and SHA-256 report under `build/microsoft-store`.

The package is unsigned locally. Do not weaken Windows protection settings to
install it. Store ingestion and certification are separate from local package
construction.

## Edition differences

- Excludes `hey_smaran.onnx` and `hey_jarvis_v0.1.onnx` because of their
  non-commercial licensing. Voice starts manually.
- Includes Energy Core, Myra and Amarya under the owner's confirmed
  redistribution permission. The non-commercial wake-word models remain
  excluded and voice starts manually.
- Provides a Settings link for reporting inappropriate AI content to the public
  `SMARAN.AI-downloads` issue tracker. No chat or credentials are automatically
  placed into the public report.
- Preserves the actual `python-docx` default.docx template, while excluding its
  expanded source directory containing a filename invalid in MSIX part URIs.
- Rejects packaged environment files, databases, private certificates and logs.
  Public CA trust bundles are allowed.

## Verification and limits

MakeAppx packaging, ZIP CRC, exclusion checks, presence of the document template,
and the reporting link were verified. The Store frontend built successfully;
changed components passed oxlint. Earlier voice-related Node tests passed 24/24.
An isolated source backend plus Store frontend accepted a disposable local
account and displayed the settings/reporting interface. That is not an installed
MSIX end-to-end test. Installation and launch of the Store-signed package, clean
machine testing, and certification remain separate checks.

IARC answers reflect unrestricted local AI models and web access. The preview
was 18+ globally and ESRB Adults Only. The user approved IARC Terms and their
age-of-majority declaration, and the ratings were saved. A high rating does not
prove Store content-policy compliance: image/video requests now have Store
prompt checks, but local image generation still disables the model safety
checker and arbitrary local chat models do not establish a uniform output
moderation guarantee. Microsoft Store policy 11.16 also requires live
AI content to comply with applicable content policies and a reporting mechanism:
https://learn.microsoft.com/en-us/windows/apps/publish/store-policies

Do not describe this app as fully tested, certified or published until those
states have actually been verified in Partner Center.

## Submission status — 19 November 2026 (`v1.1.82.0`)

- `1.1.81.0` (Submission 34) passed certification and published to Microsoft Store (`9P5GW587VP6G`).
- `1.1.82.0` (Submission 35, `1152921505702442793`) has been submitted for certification with the All Agents & Studio UI/UX overhaul (`OfficeExporterStudio`, `CrmWorkspace`, `MediaToolsStudio`, deduplicated navigation), updated `en-us` Store listing notes, and `runFullTrust` declaration.
- Official Website: `https://smaran-ai-os.vercel.app/`
- Privacy Policy: `https://smaran-ai-os.vercel.app/privacy`
- Support & Downloads: `https://smaran-ai-os.vercel.app/` and `https://github.com/SHASHWAT-MISHRA-997/SMARAN.AI-downloads/releases/latest`

## 1.1.17 — rating and listing

The published 1.1.16 listing shows IARC 18+ with "Sex" and "Unrestricted
Internet". The Sex descriptor came from answering Yes to sexual content,
because chat had no content line of its own. 1.1.17 adds one in this edition:

- `content_policy.chat_refusal` refuses requests for explicit sexual content
  before anything runs (web search included), and `STORE_CHAT_RULE` tells
  every model the same line. Health, sex-education and relationship questions
  still pass (tests/test_content_policy.py).
- The Stable Diffusion 1.5 safety checker is on in this edition; a flagged
  picture is refused with a message, never saved. SDXL ships no checker; the
  prompt check is its line.

These are floors on requests and instructions, not a guarantee about every
word an arbitrary local model can write. The questionnaire must be answered
truthfully in Partner Center by the account owner. "Unrestricted Internet" is
an interactive element, not an age descriptor; it stays while the app offers
web search.

Screenshots for 1.1.17 are in build/microsoft-store/listing/screenshots-1117/
framed (captioned, 1920x1080), replacing the 1.1.16 set, whose Images shot
showed a package error and whose Dots shot was an empty page.
