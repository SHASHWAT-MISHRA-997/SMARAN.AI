"""What image and video generation will not make.

The local image models run with their own safety checker off (it returns black
frames for false positives, see imaging/engine.py), so the line is drawn here,
on the request, before anything runs.

- Sexual content involving minors is refused in every edition.
- The Microsoft Store edition also refuses explicit sexual content: Store
  policy 11.16 requires generated content to follow the Store's content
  policies, and the Store copy is rated for a general audience to find.

This reads the words of the request. It is a floor, not a guarantee about what
a model draws, and the Store listing says so.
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
