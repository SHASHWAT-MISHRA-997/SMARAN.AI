# Microsoft Store listing — 1.1.34

Paste these into Partner Center → SMARAN.AI → the new submission.

## Order matters: publisher name first (Developed by and Published by: SHASHWAT MISHRA)

`AppxManifest.xml` now says `<PublisherDisplayName>SHASHWAT MISHRA</PublisherDisplayName>`.
The Store rejects a package whose publisher display name differs from the
account's, so change the account first:

1. Partner Center → ⚙ Settings → Account settings → Legal info → Contact info /
   **Publisher display name** → `SHASHWAT MISHRA` → Save. (The name must be unused
   by any other publisher. Microsoft may ask for verification.)
2. Only then upload the 1.1.34 MSIX.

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

## What's new in this version (replaces the old text completely)

```
• New look for voice: the Energy Core is now a full arc reactor - glowing coils, turning rings and shockwaves when SMARAN speaks, in a neon hex-grid room.
• Speak hears you again: it no longer mistakes the room's hum for speech, so it stops waiting on "Speech detected" and stops answering "I did not catch that".
• The offline voice speaks again (it was falling back to the online voice).
• Dictation: a different style per app - casual in chats, formal in email.
• Meeting notes: your own templates; Pages: saved Ask AI prompts and Send to Slack or Telegram.
• Code mode creates files and folders again, with a Show files button.
• Images and video use your NVIDIA graphics card when you have one.
```
