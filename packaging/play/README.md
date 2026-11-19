# Google Play — SMARAN.AI (`v1.1.83`)

Everything Play Console asks for, ready to paste. Package `ai.smaran.app`.
Upload `SMARAN-<version>.aab` (e.g., `SMARAN-1.1.83.aab`, `versionCode 21243`) after validating it. The Store edition
includes Energy Core, Myra and Amarya under the owner's confirmed redistribution
permission; it excludes the non-commercial wake-word models.

Graphics are in `packaging/play/graphics/`: `icon-512.png`, `feature-1024x500.png`
and phone screenshots `phone-*.png` (1080 x 1920 or 1080 x 2400, 9:16 / 9:20).

## Store listing

**App name** (30 max)

```
SMARAN.AI: Private AI Chat
```

**Short description** (80 max)

```
Private AI assistant: chat, voice, Hindi, agents & PC pairing with your own keys
```

**Full description** (4000 max)

```
SMARAN.AI is a personal, local-first AI assistant that runs directly on your phone and optionally pairs with your Windows or Linux PC. It is completely free, has zero ads, no tracking, and no paid tier — your chats stay on your own device.

CHAT WITH THE AI YOU CHOOSE
Connect your own free or paid API keys from Google Gemini, Groq, OpenRouter, Cerebras, Mistral, DeepSeek, Cohere, OpenAI, Anthropic, or NVIDIA — or run offline models on your paired PC through Ollama and HuggingFace GGUF. Your messages go straight to the provider you select; nothing passes through any third-party ad server.

SPEAK, HANDS-FREE IN ENGLISH, HINDI & HINGLISH
Tap Speak for natural, interruptible voice conversations with Energy Core, Myra, and Amarya. Understands English, Hindi, Hinglish, Tamil, Telugu, Marathi, Gujarati, Bengali, Kannada, Malayalam, and more — and replies in your language.

ALL AGENTS, WORKBENCHES & MEDIA STUDIO
- Live Office Document Exporter Workbenches: preview and export native PowerPoint (.pptx), Excel (.xlsx), and Word (.docx) documents locally.
- Dashboards & CRM: track deals in Pipeline Kanban, All Deals Table, and Follow-Up Tasks.
- Media & Audio Studio: Voiceover Studio, Clip Highlight Studio, Podcast Producer, Polyglot Translator (25+ languages), and Verification Studio fact-checking.
- Generate images, short videos, and music using configured providers or your paired PC.

IT DOES THINGS ON YOUR PHONE
"Open WhatsApp", "YouTube pe lo-fi music chalao", "play Arijit Singh on Spotify" — spoken or typed, commands run directly on your phone.

PAIR WITH YOUR WINDOWS OR LINUX PC (OPTIONAL)
Install SMARAN.AI on Windows (Microsoft Store) or Linux and pair over Wi-Fi to access offline Ollama models, private document RAG, Deep Research with citations, 2-Way WhatsApp/Telegram/Slack gateways, SMARAN Code, meeting notes, and PC-to-phone Dispatch.

PRIVATE & SECURE BY DESIGN
- Accounts, chats, and memory stay on your phone (or your own PC when paired).
- Zero telemetry, zero analytics, zero ads.
- Delete your account and all local data anytime in Settings > Account.
- Report any inappropriate AI reply directly from the chat screen.

Built by Shashwat Mishra in India.
Website: https://smaran-ai-os.vercel.app/
```

**Category**: Productivity. **Tags**: AI assistant, Chatbot, Productivity, Voice assistant.
**Contact email**: the developer's address. **Website**: https://smaran-ai-os.vercel.app/
**Privacy policy**: https://smaran-ai-os.vercel.app/privacy

## App content (Policy > App content)

**Privacy policy**: https://smaran-ai-os.vercel.app/privacy

**Ads**: No, the app does not contain ads.

**App access**: All or some functionality is restricted.
Instructions for reviewers:

```
1. Open the app and tap Create account. Any email address and password work: the account is created and stored only on this device.
2. The app answers through an AI provider of the user's choosing with the user's own key. Open Settings > AI Provider, choose Google Gemini, get a free key at aistudio.google.com/app/apikey, paste it and save.
3. Type a message, or tap Speak for a hands-free voice conversation.
Pairing with a PC is optional and needs SMARAN.AI for Windows on the same Wi-Fi.
```

**Content rating** (IARC questionnaire): category *All Other App Types*.
Violence, sex, language, controlled substances, gambling: No. Users interact with
each other / share content: No. Shares location: No. Digital purchases: No.
Contains generative AI / a chatbot: Yes - text and voice replies from an AI model
the user chooses; people can report a reply in the app (Report under each reply).

**Target audience**: 18 and over. **Appeals to children**: No.

**News app**: No. **COVID-19**: No. **Government app**: No. **Financial features**: None.
**Health**: No health features.

**Data safety** - answer exactly this:

- Does your app collect or share any of the required user data types? **Yes**
- Is all of the user data collected by your app encrypted in transit? **No** -
  pairing with the user's own PC uses plain HTTP on their local network; every
  internet connection (AI providers, report form) uses HTTPS.
- Do you provide a way for users to request that their data is deleted? **Yes**
  (in the app: Settings > Account > Delete account; on the web:
  https://smaran-ai-os.vercel.app/delete-account.html)

Data types (all *Collected*, none *Shared*, none processed ephemerally):

| Type | Why it leaves the phone | Required? | Purpose |
| --- | --- | --- | --- |
| Messages > Other in-app messages | Chat text goes to the AI provider the user picked, with the user's key; a picture or video description goes to Hugging Face or AI Horde; a reported reply goes to the developer | Required (chat) | App functionality |
| Audio > Voice or sound recordings | Speech recognition and Gemini Live voice calls | Optional | App functionality |
| Personal info > Email address | Only if the user signs in with Google, or types it into a report | Optional | Account management |

Not collected: location, contacts, photos (unless the user attaches one to a
message, which then goes to their AI provider), files, calendar, financial
info, health, web history, device IDs, crash logs, analytics.

**Account deletion URL**: https://smaran-ai-os.vercel.app/delete-account.html
**Delete data URL** (some data, account kept): https://smaran-ai-os.vercel.app/delete-account.html#some-data

**Permissions declarations**
- *Foreground service (microphone)*: keeps a Speak voice conversation listening
  while the screen is off or another app is on top; started only when the user
  taps Speak, with a notification while it runs.
- *Display over other apps* (SYSTEM_ALERT_WINDOW): lets "Hey SMARAN" bring a
  voice call forward over other apps (Android 14+); asked for only when the
  user turns that on.
- *Camera*: only when the user turns the camera on during a voice call to
  show the assistant something.

## Testing track

A personal developer account created after 13 November 2023 must run a
**closed test with at least 12 testers for 14 days in a row** before Play
allows production. Add the testers' Google accounts (an email list) to the
closed track, share the opt-in link, and keep them opted in for 14 days; then
apply for production from the Dashboard.
