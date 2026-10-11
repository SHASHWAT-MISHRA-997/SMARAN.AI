# Microsoft Store edition

Product: SMARAN.AI (`9P5GW587VP6G`). Partner Center submission:
`1152921505702098502`.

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
- Excludes third-party character models and videos whose distribution rights
  have not been established. The voice UI selects the Energy Core animation.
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
prove Store content-policy compliance: local image generation currently disables
the model safety checker, and arbitrary local chat models do not establish a
uniform moderation guarantee. Microsoft Store policy 11.16 also requires live
AI content to comply with applicable content policies and a reporting mechanism:
https://learn.microsoft.com/en-us/windows/apps/publish/store-policies

Do not describe this app as fully tested, certified or published until those
states have actually been verified in Partner Center.
