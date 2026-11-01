# Microsoft Store listing — 1.1.18

Paste these into Partner Center → SMARAN.AI → the new submission.

## Order matters: publisher name first (Developed by and Published by: SHASHWAT MISHRA)

`AppxManifest.xml` now says `<PublisherDisplayName>SHASHWAT MISHRA</PublisherDisplayName>`.
The Store rejects a package whose publisher display name differs from the
account's, so change the account first:

1. Partner Center → ⚙ Settings → Account settings → Legal info → Contact info /
   **Publisher display name** → `SHASHWAT MISHRA` → Save. (The name must be unused
   by any other publisher. Microsoft may ask for verification.)
2. Only then upload the 1.1.18 MSIX.

If you cannot change the account name, set the manifest line back to
`SMARAN.AI` (the current account name) before building, or the upload fails validation.

## Store listing → Properties

| Field | Value |
|---|---|
| Developed by | `SHASHWAT MISHRA` |
| Copyright and trademark info | `Copyright © 2026 SHASHWAT MISHRA. All rights reserved.` |
| Additional license terms | leave as is |

"Published by" is not a listing field: it shows the account's publisher
display name from step 1.

## What's new in this version (replaces the 1.1.17 text completely)

```
1.1.18
• Voice calls no longer hang up when Ollama is not installed - they answer with the model you picked in chat, or any cloud key you saved.
• New Natural human voice for Gemini Live calls (Settings → Voice): the same native-audio voice as the Gemini app, talking like a real person.
• The model you pick stays picked. If a fallback model answers, the header says so instead of replacing your choice. Design remembers its own model.
• VS Code extension: click the folder name to choose any folder to work in - no need to open one first. Dropped connections (ECONNRESET) are retried automatically.
```
