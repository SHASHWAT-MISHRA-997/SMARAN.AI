"""Is this something to *do*, or something to answer?

The owner, 2026-10-11: "Chrome kholo", "resume dhoondo", "is chat ko delete
karo" in chat or Speak got instructions back - how to do it yourself - when
they wanted it done. Chat and Speak sent everything that a fixed list of
patterns missed to the chat model, which has no hands; and that list itself
misfired ("mere resume ki file dhoondo" became media play/pause).

Whole computer already does things on the PC: exact tasks directly
(app/pc_direct.py) and the rest by looking at the screen and using the mouse
and keyboard (app/computer_agent.py), asking before money, passwords,
sending and power. This decides which requests go there, which are SMARAN's
own controls (open its settings, delete this chat, clear history - done by
the app itself), which are "build me a website", and which are questions for
the chat model. A question about *how* to do something is still answered.
"""
from __future__ import annotations

import re
from typing import Dict, Optional

# Asking how, not asking for it to be done: "how do I open Chrome",
# "chrome kaise kholte hain", "steps to change wallpaper".
_HOW = re.compile(
    r"\b(how (do|can|should|would) (i|we|you|one)|how to|what is the way|steps? (to|for)|"
    r"tutorial|guide me|explain how|kaise (karte|kare|karu|karun|karein|kholte|khole|kholu|"
    r"hota|hoti|hote|chalate|chalaye|banate|banaye|banau)|kaise\b.*\b(sikhao|batao|samjhao)|"
    r"tarika|tareeka|steps batao)\b", re.I)

# SMARAN's own controls - done by the app, not on Windows.
_SMARAN = r"(smaran|this app|the app|is app|iss app|app ki|app ke|app mein|app me|yahan|yaha)"
# The ids SettingsModal.jsx uses for its tabs.
_SETTINGS_TABS = {
    "voice": r"voice|speech|awaaz|aawaz|bolne",
    "appearance": r"appearance|theme|look|rang",
    "account": r"account|profile|password",
    "computer_use": r"capabilit",
    "git": r"smaran code|coding",
    "cowork": r"cowork",
    "desktop_general": r"desktop settings|startup|keep running|quick entry",
    "shortcuts": r"shortcut",
    "models": r"model matrix|models?\b",
    "analytics": r"performance",
    "updates": r"update",
    "memory": r"memory|yaad",
    "gateway": r"telegram|gateway|bots?",
    "sandbox": r"sandbox|security|suraksha",
    "connections": r"connector|devices|pair",
    "provider": r"provider|api key|keys?\b",
    "developer": r"developer",
    "general": r"general",
}
_WINDOWS_SETTING = re.compile(
    r"\b(windows|system|pc|computer|laptop)\s+(ki\s+|ke\s+)?settings?\b|"
    r"\b(bluetooth|wi-?fi|display|brightness|sound|volume|wallpaper|background|night light|"
    r"battery|power|storage|network|printer|mouse|keyboard|language|date|time zone|update and security|"
    r"windows update|apps and features|default apps|notifications?|focus|accounts?|privacy)\b", re.I)
_SETTINGS = re.compile(r"\bsettings?\b|\bseting\b|\bsetting\s*(page|panel)\b", re.I)
_OPEN = re.compile(r"\b(open|show|go to|kholo|khol do|kholna|dikhao|dikha do|le chalo|jao|chalo)\b", re.I)
# Another program named: its settings, chats and history are not SMARAN's.
_OTHER_APP = re.compile(r"\b(chrome|browser|edge|brave|firefox|opera|whatsapp|telegram|instagram|facebook|"
                        r"messenger|gmail|outlook|phone|android|mobile|spotify|youtube|vs ?code|word|excel|"
                        r"windows|system|pc|computer|laptop|discord|slack|teams|zoom)\b", re.I)
_HISTORY_LAST = re.compile(r"\b(history|chats|conversations)\b.{0,25}"
                           r"\b(clear|delete|erase|wipe|mitao|mita do|hatao|hata do|saaf)\b", re.I)

_DELETE_CHAT = re.compile(
    r"\b(delete|remove|clear|erase|hata|hatao|mita|mitao|saaf)\b.{0,30}\b(this|is|yeh|ye|current|abhi wali|wali)?\s*"
    r"(chat|conversation|baat ?cheet)\b|\b(this|is|yeh|ye)\s+(chat|conversation)\s+(ko\s+)?"
    r"(delete|remove|hatao|mitao|saaf)", re.I)
_CLEAR_HISTORY = re.compile(
    r"\b(clear|delete|erase|remove|wipe|mitao|mita do|hatao|saaf)\b.{0,30}\b(all|saari|sari|sab|poori|puri|entire|"
    r"whole)?\s*(chat\s+)?(history|chats|conversations)\b|\b(saari|sari|sab|all)\s+(chats?|history)\b.{0,20}"
    r"\b(delete|clear|hatao|mitao|saaf)", re.I)
_NEW_CHAT = re.compile(r"\b(new|start|begin|nayi|naya|nai)\s+(a\s+)?(chat|conversation|baat)\b", re.I)
_THEME = re.compile(r"\b(dark|light)\s*(mode|theme)\b.{0,20}\b(on|off|karo|kar do|lagao|enable|disable|use|switch)\b|"
                    r"\b(switch|change|turn on|enable)\b.{0,15}\b(dark|light)\s*(mode|theme)\b", re.I)
_WEB_TOGGLE = re.compile(r"\b(web|internet|online)\s*(search)?\s*(on|off|chalu|band)\s*(karo|kar do)?\b|"
                         r"\b(turn on|turn off|enable|disable)\s+(web|internet)\s*(search)?\b", re.I)

# Build a website or app: the coding agent writes it, in a folder, and it can
# be opened.
_BUILD = re.compile(
    r"\b(make|build|create|design|generate|bana|banao|bana do|banado|banana|taiyaar|tayyar)\b.{0,50}"
    r"\b(website|web ?site|web ?page|landing page|portfolio|home ?page|web app|webapp|html page|site)\b|"
    r"\b(website|web ?site|web ?page|landing page|portfolio|web app)\b.{0,40}\b(bana|banao|bana do|banado|"
    r"build|make|create|design)\b", re.I)

# Doing something on the computer. English puts the verb first ("open
# Chrome", "please search for flights"); a verb in the middle is usually a
# noun or a question ("open source", "what is a search engine"). Hindi puts
# it last, and these forms are always requests.
_LEAD = (r"^\s*(?:(?:hey|ok|okay|hi)\s+)?(?:smaran|jarvis)?[\s,:]*(?:please\s+|pls\s+|now\s+|also\s+|just\s+|"
         r"(?:can|could|would|will) you\s+(?:please\s+)?|i want you to\s+|go ahead and\s+)*")
_EN_DO = re.compile(
    _LEAD + r"(open|launch|start|run|close|quit|exit|minimi[sz]e|maximi[sz]e|play|pause|resume|skip|"
    r"mute|unmute|search(?: for| google| youtube)?|google|look up|find (?:my|the|a|all)|locate|click|"
    r"double[- ]click|right[- ]click|press|scroll|select|copy|paste|save|rename|move|delete|remove|"
    r"install|uninstall|download|upload|turn (?:on|off)|switch (?:on|off)|enable|disable|increase|decrease|"
    r"raise|lower|set (?:the |an? |my )?(?:volume|brightness|alarm|timer|reminder|wallpaper)|change (?:the |my )?"
    r"(?:volume|brightness|wallpaper|background|theme|resolution)|go to|navigate|take a screenshot|screenshot|"
    r"lock|restart|shut ?down|log ?off|empty the recycle bin|create a (?:folder|file|document|note)|"
    r"make a (?:folder|file)|show (?:me )?my|send (?:an? )?(?:email|mail|message|whatsapp)|reply to|"
    r"compose an? (?:email|mail))\b", re.I)
_EN_NOT = re.compile(r"^\s*(open source|set theory|play is|run[- ]time|search engine|find (?:the )?(?:derivative|"
                     r"integral|value|area|answer|solution|meaning|roots?|x\b))", re.I)
_HI_DO = re.compile(
    r"\b(kholo|khol do|khol de|kholiye|band karo|band kar do|band kardo|band kar de|chalao|chala do|"
    r"chalu karo|chaalu karo|bajao|baja do|play karo|play kar do|rok do|search karo|search kar do|"
    r"dhoondo|dhundo|dhoondho|dhundho|dhoondh do|dhundh do|khojo|click karo|dabao|daba do|on karo|off karo|"
    r"on kar do|off kar do|badhao|badha do|kam karo|kam kar do|ghatao|set karo|set kar do|badlo|badal do|"
    r"change karo|change kar do|bhejo|bhej do|send karo|send kar do|delete karo|delete kar do|mitao|mita do|"
    r"message karo|message kar do|msg karo|msg kar do|text karo|payment karo|payment kar do|pay karo|pay kar do|"
    r"save karo|save kar do|download karo|download kar do|install karo|screenshot lo|screenshot le lo|"
    r"dikhao|dikha do|copy karo|paste karo|move karo|rename karo|folder banao|file banao|minimize karo|"
    r"maximize karo|open karo|open kar do|close karo|close kar do|start karo|start kar do|"
    r"(?:khol|chala|band kar|dhoondh|dhundh|search kar|bhej|play kar|baja) (?:sakte|sakti|sakta) (?:ho|hain|hai))\b",
    re.I)
# A question is answered, unless it is a polite request ("can you open...",
# "kya aap youtube khol sakte ho?").
_QUESTION = re.compile(
    r"^\s*(what|what's|whats|who|why|when|where|which|whose|is|are|was|were|does|do|did|should|"
    r"shall|has|have|kyun|kyon|kab|kaun|kahan|kaisa|kaisi|kitna|kitne|kitni)\b|\?\s*$|"
    r"\b(kya hai|kya hota hai|kya hote hain|matlab kya|meaning of)\b", re.I)
_POLITE = re.compile(r"^\s*(please\s+)?(can|could|would|will) you\b|\b(sakte|sakti|sakta) (ho|hain|hai)\b|"
                     r"\b(dijiye|kijiye|karoge|karogi)\b", re.I)


def _wants_done(t: str) -> bool:
    if _QUESTION.search(t) and not _POLITE.search(t):
        return False
    if _EN_DO.search(t) and not _EN_NOT.search(t):
        return True
    return bool(_HI_DO.search(t))
# "write" is chat ("write a poem") unless it names where to write it.
_WRITE_SOMEWHERE = re.compile(
    r"\b(write|likho|likh do|type)\b.{0,60}\b(in|into|on|mein|me|par|pe)\s+(the\s+)?"
    r"(notepad|word|excel|document|doc|file|note|email|mail|gmail|whatsapp|chrome|browser|search bar|box)\b|"
    r"\b(notepad|word|excel|document|email|gmail|whatsapp)\b.{0,40}\b(write|likho|likh do|type karo)\b", re.I)
_CHAT_ONLY = re.compile(
    r"^\s*(write|likho|likh do|compose|draft|create|make|generate|bana|banao)\b.{0,40}"
    r"\b(poem|story|essay|joke|song lyrics|summary|letter|paragraph|caption|kavita|kahani|shayari|"
    r"image|picture|photo|drawing|code|function|script|plan|list)\b", re.I)


def _settings_tab(text: str) -> str:
    for tab, pattern in _SETTINGS_TABS.items():
        if re.search(r"\b(" + pattern + r")", text, re.I):
            return tab
    return "general"


def classify(text: str) -> Optional[Dict[str, str]]:
    """{"kind": "app" | "computer" | "build", ...} for something to do, or
    None for something to answer."""
    from app.act_translit import is_devanagari, variants
    if is_devanagari(text or ""):
        # Read in informal Latin spelling (app.act_translit); the task keeps
        # the user's own words for whatever carries it out.
        for spelling in variants(text):
            found = _classify(spelling)
            if found:
                if "task" in found:
                    found["task"] = (text or "").strip()
                return found
        return None
    return _classify(text)


def _classify(text: str) -> Optional[Dict[str, str]]:
    t = (text or "").strip()
    if len(t) < 3 or _HOW.search(t):
        return None
    # Reminders are SMARAN's own and are set by /api/chat itself.
    if re.search(r"\b(remind|reminder|reminders|yaad dila|yaad dilana|yaad dilao)\b", t, re.I):
        return None

    mine = bool(re.search(r"\b" + _SMARAN + r"\b", t, re.I)) or not _OTHER_APP.search(t)
    clears_all = bool(_CLEAR_HISTORY.search(t) or _HISTORY_LAST.search(t))
    if mine and _DELETE_CHAT.search(t) and not clears_all:
        return {"kind": "app", "action": "delete_chat"}
    if mine and clears_all:
        return {"kind": "app", "action": "clear_history"}
    if clears_all or _DELETE_CHAT.search(t):
        return {"kind": "computer", "task": t}   # another program's history or chat
    if _NEW_CHAT.search(t):
        return {"kind": "app", "action": "new_chat"}
    if _WEB_TOGGLE.search(t):
        on = bool(re.search(r"\b(on|chalu|enable|turn on)\b", t, re.I))
        return {"kind": "app", "action": "web_on" if on else "web_off"}
    if _THEME.search(t) and not re.search(r"\b(windows|system|pc|computer|laptop)\b", t, re.I):
        return {"kind": "app", "action": "theme_dark" if re.search(r"\bdark\b", t, re.I) else "theme_light"}
    if _SETTINGS.search(t) and _OPEN.search(t) and (
            re.search(r"\b" + _SMARAN + r"\b", t, re.I)
            or not (_WINDOWS_SETTING.search(t) or _OTHER_APP.search(t))):
        return {"kind": "app", "action": "open_settings", "tab": _settings_tab(t)}

    # "Battery kitni hai", "is wifi connected?", "kitne baje hain": read from
    # this PC (pc_direct), not guessed by the chat model. RAM, CPU, Windows
    # only when it is about this machine - "what is RAM" is a question.
    from app import pc_direct
    # A question about a file or note the person attached is for the chat,
    # never for this PC's clock or settings (2026-11-22).
    if re.search(r"\b(attached|attachment|this (file|note|document|pdf|report|sheet|text)|the (file|note|document|pdf|"
                 r"report)|uploaded|from the (note|file|document|pdf|text))\b", t, re.I):
        return None
    facts = pc_direct.asked_facts(t)
    if facts and (set(facts) <= {"battery", "wifi", "datetime"} or re.search(
            r"\b(my|mine|mera|meri|mere|this (pc|computer|laptop|machine|system)|is (pc|computer|laptop|system)|"
            r"kitni|kitna|kitne|how much|how many|which|kaunsa|kaun sa|kaun si|do i have|i have)\b", t, re.I)):
        return {"kind": "computer", "task": t}

    if _BUILD.search(t):
        return {"kind": "build", "task": t}
    if _CHAT_ONLY.search(t) and not _WRITE_SOMEWHERE.search(t):
        return None
    if _WRITE_SOMEWHERE.search(t) or _wants_done(t):
        return {"kind": "computer", "task": _without_where(t)}
    return None


# "PC par calculator kholo" from the phone: the words that say which device
# are dropped from the task, or the direct path did not recognise "PC par
# calculator kholo" as opening Calculator and the screen loop took 40 s.
_WHERE = re.compile(r"\b(on (my|the|this) (pc|computer|laptop|desktop)|(mere |meri |is )?(pc|computer|laptop|desktop)"
                    r"\s+(par|pe|mein|me|pr)|in (my|the) (pc|computer|laptop))\b[\s,:-]*", re.I)


def _without_where(text: str) -> str:
    stripped = _WHERE.sub(" ", text)
    stripped = " ".join(stripped.split())
    return stripped or text
