# Microsoft Store listing — 1.1.33

Paste these into Partner Center → SMARAN.AI → the new submission.

## Order matters: publisher name first (Developed by and Published by: SHASHWAT MISHRA)

`AppxManifest.xml` now says `<PublisherDisplayName>SHASHWAT MISHRA</PublisherDisplayName>`.
The Store rejects a package whose publisher display name differs from the
account's, so change the account first:

1. Partner Center → ⚙ Settings → Account settings → Legal info → Contact info /
   **Publisher display name** → `SHASHWAT MISHRA` → Save. (The name must be unused
   by any other publisher. Microsoft may ask for verification.)
2. Only then upload the 1.1.33 MSIX.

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
1.1.33
• Dictation can write differently in each app - an email in Outlook, a chat message in WhatsApp (Settings > General).
• Meeting notes: make your own templates. Ask AI: save a request as a recipe and run it on any page in one click.
• Send a page to Slack or Telegram from Export.
• SMARAN Code now really makes your files and folders, and a Show files button opens them in File Explorer. (It could find no model that answered, and wrote nothing.)
• Pictures and video on this PC can use your NVIDIA graphics card: one button installs the right build. Before, the processor build was installed by mistake.
• When no model can answer, chat says exactly why - model not running, key expired, out of credit.
• The SMARAN catalogue is removed: its models need vLLM, which does not run on Windows. Downloaded ones can be removed in Settings.
• Fixed: AI answers, dot reports and enhanced notes showed raw ** and * marks; the New dot form no longer stretches Stop all; a busy cloud model is no longer reported as missing.
• Meeting notes without a bot: record a meeting from any page - SMARAN listens to your microphone and your computer's sound on this PC - then Enhance turns your notes and the transcript into meeting notes. Ask a question across all your pages and meetings.
• Dictation now tidies what you say (or polishes it with AI), learns your names and words, expands snippets, and a new Command mode changes selected text by voice.
• Ask about your screen now works with two monitors - Smaru looks at the screen your pointer is on - follows your pointer while you speak, and can glide the pointer to what it points at (Settings > General).
• Slack: talk to SMARAN and your dots from Slack - message it or @mention it in a channel and it answers in the thread. Set up with one pasted manifest; it connects out from your PC, no open port. Dots can report to Slack.
• Telegram: dot reports now still arrive after SMARAN restarts.
• Dots can now be woken by a webhook (a secret URL) or by new email (read-only - nothing is marked read, moved or sent). What arrives is treated as information, never as orders. Security: a few settings that let a dot or a skill act on its own now work only from the signed-in window.
• Skills your agents learn now wait for you: review the steps in Plugins & Skills, edit them, then publish - nothing an agent wrote for itself is used until you do. Learned skills also reach the agent again (they had stopped being passed on).
• Dots can now be specialists - Researcher, Monitor, Writer, Developer or Connected apps - and you choose exactly which tools each one may use. A tool you leave out is refused, even if a web page tells the dot to use it.
• New: Sheets - a spreadsheet inside SMARAN. Formulas (SUM, AVERAGE, IF, ROUND and more), bar, line and pie charts, copy and paste with Excel, undo. Open Excel or CSV files and export to Excel, CSV or PDF - no Office needed. Ask AI to build tables or add formulas. Typing in Hindi works straight into a cell.
• New: Slides - every page is also a deck: each # heading is a slide. Present full screen with four themes, ask AI to write a whole deck, and export to PowerPoint or PDF slides. No Office needed.
• New: Pages - write notes, plans and documents inside SMARAN. Headings, lists, to-dos, quotes and code; type / for blocks; sub-pages, search and trash. Ask AI to draft or rewrite. Export to PDF, Word or Markdown. Pages stay on your PC.
• Speech runs on your NVIDIA graphics card when you have one: spoken words become text in about a second instead of 7-13 (Settings > Voice).
• Ask about your screen: Smaru's bubble now opens in the right place and points at exactly the thing it means, also at 125% display scaling.
• Clipboard history keeps copied text in memory only and forgets it when SMARAN closes; switch it off in Settings > General. Passwords and private copies are never kept.
• Steadier and lighter inside: screen questions, dictation and read-aloud now share one code path each.
• Ask about your screen - press a shortcut, ask out loud, and Smaru answers beside the place it is about.
• Faster everywhere: Settings and model status open in about a second instead of up to 19.
• Voice calls no longer hang up without Ollama - they answer with the model you picked, or any saved cloud key.
• Natural human voice for Gemini Live calls (Settings > Voice).
• Design: pages no longer stop half-way on Gemini, and the model you pick is the one that writes the page.
• Dictate into any app with one shortcut - Hindi, Hinglish and English, understood on this PC.
• Terminal: run commands on your own servers over SSH.
```
