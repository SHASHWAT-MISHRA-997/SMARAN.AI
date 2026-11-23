"""Who made SMARAN - asked in the app or on Telegram, answered with the facts.

The owner's instruction (2026-10-09): asked who the developer, creator,
owner or maker is, SMARAN names Shashwat Mishra and gives his LinkedIn and
portfolio. On Telegram this is answered word for word rather than left to a
model, so the name and the links are never paraphrased or invented.
"""
from __future__ import annotations

import re

NAME = "Shashwat Mishra"
#: As his own portfolio states it (checked 2026-10-10): "I have completed my MTech
#: in Automation & Robotics. I am a results-driven AI & Robotics Engineer".
TITLE = "AI & Robotics Engineer, MTech in Automation & Robotics"
LINKEDIN = "https://www.linkedin.com/in/sm980/"
PORTFOLIO = "https://shashwatmishra-portfolio.netlify.app/"
YOUTUBE = "https://www.youtube.com/@shashwatmishra-997"

_ROLE = r"(developer|developers|creator|maker|founder|co-?founder|designer|author|owner|builder|programmer|maintainer|dev)"
_ASKS = re.compile(
    r"\bshashwat\b"
    # English: who made you / who is your developer / made by whom / your owner
    r"|\bwho('?s| is| are)? (made|created|built|developed|designed|coded|programmed|owns|makes|maintains) (you|smaran|this|this bot|the bot|it)\b"
    r"|\bwho (made|created|built|developed|designed|owns) (you|smaran|this|it)\b"
    r"|\b(your|smaran'?s?|this bot'?s?|the bot'?s?) " + _ROLE + r"\b"
    # "who is the owner" - but not "who is the owner of Tesla"
    r"|\bwho('?s| is) (the )?" + _ROLE + r"\b(?! (of|at|for|in) (?!(you|smaran|this|it)\b))"
    r"|\bmade by\b|\bcreated by\b|\bbuilt by\b|\bdeveloped by\b"
    r"|\babout (the |your )?" + _ROLE + r"\b"
    # Hinglish: kisne banaya, developer kaun hai, owner kaun hai
    r"|\bkisne (banaya|bnaya|banai|bnai|create kiya|develop kiya)\b"
    r"|\b(banaya|bnaya) kisne\b"
    r"|\b(developer|creator|owner|maker|malik|banane wala|banane waala) kaun\b"
    r"|\bkaun (hai|h) (tumhara|aapka|tera|iska) (developer|creator|owner|maker|malik)\b",
    re.I)


def asks_about_maker(text: str) -> bool:
    """A question about who made SMARAN - not any mention of "developer"
    ("what do developers say about Rust?" is not one)."""
    return bool(_ASKS.search(text or ""))


def reply(text: str = "") -> str:
    """The answer, in Hinglish when the question was."""
    hinglish = re.search(r"\b(kisne|kaun|banaya|bnaya|hai|kya|tumhe|aapko|iska)\b", text or "", re.I)
    first = (("SMARAN.AI ko %s (%s) ne banaya hai." % (NAME, TITLE)) if hinglish
             else ("SMARAN.AI was made by %s, %s." % (NAME, TITLE)))
    return "%s\n\nLinkedIn: %s\nPortfolio: %s\nYouTube: %s" % (first, LINKEDIN, PORTFOLIO, YOUTUBE)
