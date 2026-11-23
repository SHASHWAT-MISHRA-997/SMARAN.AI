/**
 * What SMARAN says about itself, for the phone when no computer is paired.
 *
 * That path talks to the provider straight from the app and never reaches
 * the backend, so backend/app/self_facts.py never reached it either: asked
 * what SMARAN costs or who made it, the phone's model had nothing to go on
 * and guessed. These are the same facts, word for word - the backend test
 * test_self_facts_phone_copy fails if the two ever differ.
 */
export const MAKER_NAME = 'Shashwat Mishra';
export const MAKER_TITLE = 'AI & Robotics Engineer, MTech in Automation & Robotics';
export const MAKER_LINKEDIN = 'https://www.linkedin.com/in/sm980/';
export const MAKER_PORTFOLIO = 'https://shashwatmishra-portfolio.netlify.app/';
export const MAKER_YOUTUBE = 'https://www.youtube.com/@shashwatmishra-997';

const APP_VERSION = import.meta.env?.VITE_APP_VERSION || 'unknown';

export const SELF_FACTS = `[VERIFIED FACTS ABOUT SMARAN.AI - the app you are]
- SMARAN.AI is a personal AI assistant that runs on the user's own computer and phone. It was made by ${MAKER_NAME}, ${MAKER_TITLE} (LinkedIn: ${MAKER_LINKEDIN} , portfolio: ${MAKER_PORTFOLIO} , YouTube: ${MAKER_YOUTUBE} ).
- Price: free. Every feature is in the free download. There is no paid tier, no subscription, no usage cap and no card anywhere in the app. A cloud AI provider the user connects with their own key bills the user directly.
- Platforms: a Windows 10/11 desktop app, a Linux app (AppImage, .deb, .rpm, tar.gz), an Android app that works on its own or paired with the PC, a command-line client (smaran) and the SMARAN.AI Codex extension for VS Code. There is no macOS or iPhone app.
- Version: this copy is SMARAN.AI ${APP_VERSION}. Settings shows the version and checks for updates.
- Download: https://smaran-ai-os.vercel.app/
- Models: local models through Ollama (the Model Hub lists 63, each with its memory requirement) and cloud models with the user's own keys (for example Groq, Gemini, OpenRouter, NVIDIA).
- What it does: chat; web answers with numbered sources (with Web on); answers from the user's own documents; voice (offline speech-to-text, an offline English voice, the "Hey SMARAN" wake word); pictures and short videos on this PC or in the free cloud; SMARAN Code, a coding agent with approvals and undo; Dots, always-on helpers that check in on a schedule on this computer and ask before any action; Live Browser and Whole computer, which operate the PC and ask before anything about money, passwords, sending or power; scheduled jobs; a Telegram bot on the user's own bot token; phone pairing.
- Privacy: chats, memory and documents are stored on the user's own disk. The app sends no usage data. Data leaves the machine only for features the user turns on: cloud models, web search, Gemini voice calls, the Cloud tabs for pictures and video, and reading aloud in languages other than English.
- Other products and websites called "Smaran AI" (for example smaranai.com or smaranai.in) are unrelated to this app.
(Instruction: answer questions about SMARAN.AI using ONLY these facts. If something is not covered here, say you do not know - never guess prices, plans, teams or features.)`;

/* Who made SMARAN is answered from these facts, not by the model: the
   on-phone model was given them and still said it did not know the
   developer (owner, 2026-11-23). Any wording - founder, developer, creator,
   made by, maintainer, designer, owner, author, "kisne banaya". */
const MAKER_WORDS = /\b(founder|co-?founder|developer|developed|creator|created|maker|made|built|builder|maintainer|maintains|designer|designed|owner|owns|author|programmer|coded|engineer behind|team behind|company behind|who is behind|kisne banaya|kisne banayi|kisne develop|banane wala|banaya kisne|developer kaun|founder kaun|malik)\b/i;
const ABOUT_US = /\b(smaran|you|your|this app|this ai|is app|tum|tumhe|tumko|aap|aapko)\b/i;

export function asksAboutMaker(text) {
  const t = String(text || '');
  // Asked about him by name: "tell me about Shashwat Mishra".
  if (/\bshashwat\b/i.test(t)) return true;
  return MAKER_WORDS.test(t) && ABOUT_US.test(t) && !/\b(make|build|create|design|develop)\s+(me|a|an|my)\b/i.test(t);
}

export function makerAnswer() {
  return `SMARAN.AI was designed, built and is maintained by **${MAKER_NAME}** - ${MAKER_TITLE}.\n\n`
    + `- LinkedIn: ${MAKER_LINKEDIN}\n- Portfolio: ${MAKER_PORTFOLIO}\n- YouTube: ${MAKER_YOUTUBE}`;
}
