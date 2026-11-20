"""What SMARAN says about itself: from these facts, never from a web search.

Asked on the phone "How much does Smaran AI cost to use?" with Web on, it
searched the web, found other products that share the name (smaranai.com,
smaranai.in, a vercel app about "project mentors" and "spoken English
training"), and answered from their pages - telling the owner to contact
"the Smaran AI team" for pricing, when SMARAN is free. A question about
SMARAN itself is answered from the facts below, and the web is not asked.

Keep this true: it is what the app tells people about itself.
"""
from __future__ import annotations

import re

from app import maker
from app.updates import APP_VERSION

FACTS = f"""[VERIFIED FACTS ABOUT SMARAN.AI - the app you are]
- SMARAN.AI is a personal AI assistant that runs on the user's own computer and phone. It was made by {maker.NAME}, {maker.TITLE} (LinkedIn: {maker.LINKEDIN} , portfolio: {maker.PORTFOLIO} , YouTube: {maker.YOUTUBE} ).
- Price: free. Every feature is in the free download. There is no paid tier, no subscription, no usage cap and no card anywhere in the app. A cloud AI provider the user connects with their own key bills the user directly.
- Platforms: a Windows 10/11 desktop app, a Linux app (AppImage, .deb, .rpm, tar.gz), an Android app that works on its own or paired with the PC, a command-line client (smaran) and the SMARAN.AI Codex extension for VS Code. There is no macOS or iPhone app.
- Version: this copy is SMARAN.AI {APP_VERSION}. Settings shows the version and checks for updates.
- Download: https://smaran-ai-os.vercel.app/
- Models: local models through Ollama (the Model Hub lists 63, each with its memory requirement) and cloud models with the user's own keys (for example Groq, Gemini, OpenRouter, NVIDIA).
- What it does: chat; web answers with numbered sources (with Web on); answers from the user's own documents; voice (offline speech-to-text, an offline English voice, the "Hey SMARAN" wake word); pictures and short videos on this PC or in the free cloud; SMARAN Code, a coding agent with approvals and undo; Dots, always-on helpers that check in on a schedule on this computer and ask before any action; Live Browser and Whole computer, which operate the PC and ask before anything about money, passwords, sending or power; scheduled jobs; a Telegram bot on the user's own bot token; phone pairing.
- Privacy: chats, memory and documents are stored on the user's own disk. The app sends no usage data. Data leaves the machine only for features the user turns on: cloud models, web search, Gemini voice calls, the Cloud tabs for pictures and video, and reading aloud in languages other than English.
- Other products and websites called "Smaran AI" (for example smaranai.com or smaranai.in) are unrelated to this app.
(Instruction: answer questions about SMARAN.AI using ONLY these facts. If something is not covered here, say you do not know - never guess prices, plans, teams or features.)"""

_TOPIC = (r"(cost|costs|price|pricing|prices|free|paid|plan|plans|subscription|subscribe|charge|charges|fee|fees|"
          r"kitna|kitne|paisa|paise|rupees?|₹|feature|features|platforms?|windows|android|linux|mac|macos|iphone|ios|"
          r"download|install|privacy|private|data|offline|version|open[ -]?source|licen[cs]e|"
          r"who made|developer|creator|owner|company|team|"
          r"dots|telegram bot|whole computer|live browser|wake word)")
_SMARAN = re.compile(r"\bsmaran(\.ai| ai)?\b", re.I)
# "What is SMARAN?" / "SMARAN kya kar sakta hai?" - but not "smaran, what is
# the weather?", which only uses the name to address the assistant.
_WHAT_IS = re.compile(r"\b(what is|what's|what can|tell me about|explain)\s+smaran\b"
                      r"|\bsmaran(\.ai| ai)?\s+(kya hai|kya kar|kya kya|kaise kaam)", re.I)
# A leading "SMARAN," or "Hey SMARAN:" calls the assistant; the rest is the question.
_CALLED = re.compile(r"^\s*(hey|hi|hello|ok|okay)?\s*smaran(\.ai| ai)?\s*[,:!\-]\s*", re.I)
_SELF = re.compile(
    r"\b(are you|is it|is this app|this app|your app|you cost|you free|tum|tumhe|tumko|aap|aapko|use you|using you)\b",
    re.I)
_SELF_TOPIC = re.compile(r"\b(cost|price|pricing|free|paid|subscription|charge|fee|kitna|kitne|paisa|paise|version)\b", re.I)


def asks_about_self(text: str) -> bool:
    """A question about SMARAN itself: its price, platforms, features,
    privacy or maker - named ("how much does Smaran AI cost") or not ("are
    you free?", "tumhe use karne ka kitna paisa lagta hai")."""
    text = text or ""
    if maker.asks_about_maker(text):
        return True
    called = _CALLED.match(text)
    if called:
        return asks_about_self(text[called.end():])
    if _WHAT_IS.search(text):
        return True
    if _SMARAN.search(text) and re.search(r"\b" + _TOPIC + r"\b", text, re.I):
        return True
    return bool(_SELF.search(text) and _SELF_TOPIC.search(text))
