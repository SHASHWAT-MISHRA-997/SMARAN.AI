# Labelling guidelines (set B, 240 utterances)

Open `setB_blind.csv` in Excel or Google Sheets. For every row, write exactly one
label in the `label` column. Work alone; do not look at any other file in the
research folder, and do not use an AI tool.

The utterance was said or typed to a desktop assistant. Choose:

| Label | Use it when the user wants... | Examples |
|---|---|---|
| computer | something done on their computer: open/close an app, change a setting, find a file, control media, read this PC's battery, Wi-Fi, RAM or time | "open calculator", "volume kam karo", "battery kitni hai" |
| app | the assistant's own interface changed: new chat, delete this chat, clear history, open the assistant's settings, dark/light mode, web search on/off | "start a new chat", "dark mode on karo" |
| build | a website or web page built | "make a landing page for a bakery" |
| none | an answer in text: a question, a how-to question, writing a poem/story/email, small talk, or a request NOT to do something | "what is RAM", "chrome kaise kholte hain", "do not shut down the computer" |

Rules
1. A question about HOW to do something is `none` (the user wants to learn, not to have it done).
2. A request NOT to do something ("mat karo", "do not ...") is `none`.
3. "Write a poem/email" is `none` unless a place to write it is named ("write ... in Notepad" is `computer`).
4. If you are unsure, choose the label you think most people would mean, and write a note in the `note` column.

When done, save the file as CSV (UTF-8) and send it back. Expected time: 30-45 minutes.
