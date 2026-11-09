# Google Play — SMARAN.AI

Everything Play Console asks for, ready to paste. Package `ai.smaran.app`.
Upload `SMARAN.AI-<version>-play.aab` (built with `VITE_STORE_BUILD=1`, the
same edition as the Microsoft Store: no Myra/Amarya characters, whose
licences do not allow store distribution - see THIRD-PARTY-NOTICES.md).

Graphics are in `packaging/play/graphics/`: `icon-512.png`, `feature-1024x500.png`
and phone screenshots `phone-*.png` (1080 x 1920 or 1080 x 2400, 9:16 / 9:20).

## Store listing

**App name** (30 max)

```
SMARAN.AI: Private AI Chat
```

**Short description** (80 max)

```
Your own AI assistant: chat, voice and Hindi, with free AI models you choose.
```

**Full description** (4000 max)

```
SMARAN.AI is a personal AI assistant that answers from your phone and, if you like, from your own computer. It is free, it has no ads and no paid tier, and it never sends your chats to us.

CHAT WITH THE AI YOU CHOOSE
Bring a free key from Google Gemini, Groq or OpenRouter - or Cerebras, Mistral, Together, Cohere, SiliconFlow, DeepSeek, OpenAI or Anthropic - and talk to the models they offer. The app shows which models are free. Your messages go straight from the phone to the provider you picked; nothing passes through a server of ours.

SPEAK, HANDS-FREE
Tap Speak and just talk. The Energy Core listens, thinks and answers out loud, and a call remembers what you talked about last time. It understands English, Hindi and Hinglish - and Tamil, Telugu, Marathi, Gujarati, Bengali, Kannada, Malayalam and more - and answers in the language you use.

MAKE PICTURES AND VIDEOS
Describe it - "a cosy café in Mumbai on a rainy evening" - and get four pictures to choose from, or a short video clip, made free in the cloud right from your phone. Ask in chat ("ek photo banao…") or open Images and Video.

IT DOES THINGS ON YOUR PHONE
"Open WhatsApp", "YouTube pe lo-fi music chalao", "play Arijit Singh on Spotify" - spoken or typed, commands are carried out on the phone instead of being answered with instructions.

PAIR IT WITH YOUR PC (OPTIONAL)
Install SMARAN.AI on your Windows computer (Microsoft Store) and pair the phone over your Wi-Fi. Then the phone uses your PC: local models that run offline through Ollama, your documents, web search with sources, pictures and video, meeting notes and more. Your data stays on your own computer.

PRIVATE BY DESIGN
- Your account, chats and memory are kept on this phone (or on your own PC when paired).
- No analytics, no tracking, no ads.
- You can delete your account and everything in it from Settings > Account at any time.
- See something wrong in a reply? Tap Report on it.

Made by Shashwat Mishra in India.
Website: https://smaran-ai.netlify.app
```

**Category**: Productivity. **Tags**: AI assistant, Chatbot, Productivity, Voice assistant.
**Contact email**: the developer's address. **Website**: https://smaran-ai.netlify.app
**Privacy policy**: https://smaran-ai.netlify.app/privacy.html

## App content (Policy > App content)

**Privacy policy**: https://smaran-ai.netlify.app/privacy.html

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
  https://smaran-ai.netlify.app/delete-account.html)

Data types (all *Collected*, none *Shared*, none processed ephemerally):

| Type | Why it leaves the phone | Required? | Purpose |
| --- | --- | --- | --- |
| Messages > Other in-app messages | Chat text goes to the AI provider the user picked, with the user's key; a picture or video description goes to Pollinations or Hugging Face; a reported reply goes to the developer | Required (chat) | App functionality |
| Audio > Voice or sound recordings | Speech recognition and Gemini Live voice calls | Optional | App functionality |
| Personal info > Email address | Only if the user signs in with Google, or types it into a report | Optional | Account management |

Not collected: location, contacts, photos (unless the user attaches one to a
message, which then goes to their AI provider), files, calendar, financial
info, health, web history, device IDs, crash logs, analytics.

**Account deletion URL**: https://smaran-ai.netlify.app/delete-account.html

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
