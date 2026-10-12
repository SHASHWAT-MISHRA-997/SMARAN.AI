Subject: First MSIX submission blocked by package uploader: Status: OK, FaultCode: undefined

Hello Microsoft Store developer support,

I am preparing the first submission for SMARAN.AI, Store product ID 9P5GW587VP6G,
submission ID 1152921505702098502. Pricing, properties, age ratings and English
Store listing are saved. Uploading the replacement package consistently returns
"Status: OK, FaultCode: undefined" and does not add a package, so Submit for
certification remains disabled.

The x64 Windows desktop MSIX was created successfully with Windows SDK MakeAppx
10.0.22621.0. Its identity is SMARAN.AI.SMARAN.AI, publisher
CN=C3A1413F-72CC-464E-8D96-4B190A91878E, version 1.1.16.0, minimum Windows
10.0.19041.0. The native application declares runFullTrust.

Package size: 346,290,258 bytes.
SHA-256: eced438de67c799266a676c746b6e28dd7fd5863711d626dff937ea9caffde52.
ZIP CRC and package contents were verified locally. Non-commercial wake-word
models and third-party character assets are excluded. No provider keys or user
data are included.

Reproduced in Brave and another Chromium browser, after a fresh Microsoft account
sign-out/sign-in, with both a standard MSIX filename and a MakeAppx-created
MSIX bundle. A new package version 1.1.16.0 also returned the same error, so
reusing the old version alone does not explain the failure.
An earlier draft package had been accepted; it was removed from
the submission before uploading this replacement. No version is published yet.

Please investigate the uploader/submission backend state, including any stale
package version record, and advise how to complete this first submission.

This draft has not been sent. Attach only the upload-error screenshot and
the package build report; do not attach auth URLs, credentials or private logs.

Attempt status (12 October 2026): NOT SENT. The official Microsoft MSA support route signs in successfully, but Engage Center's case form remains empty/loading in both Brave and the in-app Chromium browser, including after reload. No case reference was generated. Evidence: build/microsoft-store/evidence/support-portal-blocked.jpg. Existing authorization covers sending this case when the form becomes available.


Resolved upload blocker (12 October 2026): The latest Claude-built package (346,290,258 bytes; SHA-256 eced438de67c799266a676c746b6e28dd7fd5863711d626dff937ea9caffde52) uploaded and validated successfully in Partner Center. Packages is now Complete. No support request was sent; do not send a duplicate investigation request for the historical uploader failure.
