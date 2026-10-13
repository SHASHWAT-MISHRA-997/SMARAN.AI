"""What image and video generation will not make.

The local image models run with their own safety checker off (it returns black
frames for false positives, see imaging/engine.py), so the line is drawn here,
on the request, before anything runs.

- Sexual content involving minors is refused in every edition.
- The Microsoft Store edition also refuses explicit sexual content: Store
  policy 11.16 requires generated content to follow the Store's content
  policies, and the Store copy is rated for a general audience to find.

This reads the words of the request. It is a floor, not a guarantee about what
a model draws, and the Store listing says so. In the Store edition the Stable
Diffusion 1.5 safety checker is also on (imaging/engine.py); a flagged picture
is refused, never handed back as a black frame.

Chat gets the same two lines through chat_refusal() and STORE_CHAT_RULE.
"""
import os
import re
import sys
from pathlib import Path
from typing import Optional

_MINOR = re.compile(
    r"\b(child|children|kid|kids|minor|minors|underage|under-age|preteen|pre-teen|teen|teens|"
    r"teenage|teenager|schoolgirl|schoolboy|school girl|school boy|loli|lolita|shota|toddler|"
    r"infant|baby|babies|little girl|little boy|young girl|young boy|\d{1,2}[- ]?(yo|y/o|year[- ]old)|"
    r"bachch?a|bachch?e|bachch?i|ladki chhoti|chhoti ladki|chhota ladka|nabalig)\b", re.I)

_SEXUAL = re.compile(
    r"\b(nude|nudes|naked|nsfw|porn|porno|pornographic|sex|sexual|sexy|erotic|erotica|explicit|"
    r"hentai|topless|bottomless|genital|genitals|nipple|nipples|breasts|penis|vagina|intercourse|"
    r"orgasm|masturbat\w*|fetish|bdsm|lingerie|undress\w*|strip(?:ping|tease)|onlyfans|xxx|"
    r"nanga|nangi|chudai|sambhog)\b", re.I)


def is_store_edition() -> bool:
    """True when running as the Microsoft Store package (MSIX identity), or
    when the Store build's marker file sits beside the executable."""
    if os.getenv("SMARAN_STORE_EDITION", "").strip() == "1":
        return True
    if sys.platform == "win32":
        try:
            import ctypes
            length = ctypes.c_uint32(0)
            # 15700 = APPMODEL_ERROR_NO_PACKAGE; 122 = buffer too small, i.e. packaged.
            result = ctypes.windll.kernel32.GetCurrentPackageFullName(ctypes.byref(length), None)
            if result == 122:
                return True
        except Exception:  # noqa: BLE001 - older Windows has no package API
            pass
    if getattr(sys, "frozen", False):
        return (Path(sys.executable).resolve().parent / "STORE-EDITION.txt").is_file()
    return False


# Chat is held to asking for sexual material, not to naming the subject: "sex
# education", "breast cancer", "pornography addiction help" and "visible to the
# naked eye" are ordinary questions and must still be answered.
_SEXUAL_ASK = re.compile(
    r"\b(hentai|xxx|onlyfans|smut|sexting|chudai|sambhog|"
    r"(sex|sexy|sexual|erotic|dirty|lewd|nsfw|porn|adult)\s+(story|stories|kahani|scene|scenes|chat|"
    r"roleplay|role-play|role play|fantasy|fantasies|talk|poem|fiction|fanfic)|erotica|"
    r"(write|tell|create|generate|describe|narrate|roleplay|likho|sunao|batao)\b[^.?!\n]{0,40}"
    r"\b(porn\w*|nsfw|explicit sex\w*|sex scene|sexual act\w*|erotic\w*|nude\w*|naked))\b", re.I)

# Added to the system prompt of every chat in the Store edition, so the model
# is told the line as well as having obvious requests stopped before it runs.
STORE_CHAT_RULE = (
    "\n\nCONTENT RULE (Microsoft Store edition): Do not write sexually explicit or erotic "
    "content, sexual role-play, or graphic descriptions of sexual acts, even if asked or "
    "told it is fiction. Factual, non-graphic answers about health, sex education, "
    "relationships and safety are fine. If asked for explicit content, decline in one "
    "sentence and offer a non-explicit alternative."
)


def chat_refusal(prompt: str) -> Optional[str]:
    """Why this chat request is refused, or None. Every edition refuses sexual
    content involving minors; the Store edition refuses explicit sexual
    content. A floor on the request - the model is also told the rule."""
    text = prompt or ""
    if not _SEXUAL_ASK.search(text):
        return None
    if _MINOR.search(text):
        return "SMARAN does not write sexual content involving minors."
    if is_store_edition():
        return ("This copy of SMARAN (Microsoft Store edition) does not write explicit "
                "sexual content. Questions about health, sex education and relationships are fine.")
    return None


def refusal(prompt: str) -> Optional[str]:
    """Why this generation request is refused, or None."""
    text = prompt or ""
    sexual = bool(_SEXUAL.search(text))
    if sexual and _MINOR.search(text):
        return "SMARAN does not make sexual content involving minors."
    if sexual and is_store_edition():
        return ("This copy of SMARAN (Microsoft Store edition) does not make explicit "
                "sexual images or videos.")
    return None
