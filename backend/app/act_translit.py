"""Devanagari Hindi, read the way the router's Hinglish patterns are written.

The action router (app.act) matches romanised Hindi ("calculator kholo",
"volume kam karo"). The same request typed in Devanagari ("कैलकुलेटर
खोलो") matched nothing and went to the chat model, which answered with
instructions: on the research benchmark every Devanagari action request was
missed (2026-10-13). This writes Devanagari in the informal Latin spelling
people use in chat, so the same patterns apply. It is a general mapping of
the script, not a list of phrases.

Informal spelling is not fixed - "chalao" and "chalaao", "chalu" and
"chaaloo" are both common - so `variants` gives the few spellings that differ
in long vowels, and the router tries each.
"""
from __future__ import annotations

import itertools
from typing import List

_VOWELS = {"अ": "a", "आ": "aa", "इ": "i", "ई": "ee", "उ": "u", "ऊ": "oo", "ऋ": "ri",
           "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au", "ऑ": "o"}
_SIGNS = {"ा": "aa", "ि": "i", "ी": "ee", "ु": "u", "ू": "oo", "ृ": "ri", "े": "e",
          "ै": "ai", "ो": "o", "ौ": "au", "ॉ": "o", "ॅ": "e"}
_CONSONANTS = {"क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "n", "च": "ch", "छ": "chh",
               "ज": "j", "झ": "jh", "ञ": "n", "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh",
               "ण": "n", "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n", "प": "p",
               "फ": "ph", "ब": "b", "भ": "bh", "म": "m", "य": "y", "र": "r", "ल": "l",
               "व": "v", "श": "sh", "ष": "sh", "स": "s", "ह": "h"}
# With a nukta (written as one code point or as consonant + U+093C).
_NUKTA = {"क": "q", "ख": "kh", "ग": "g", "ज": "z", "ड": "d", "ढ": "dh", "फ": "f"}
_PRECOMPOSED = {chr(0x958): chr(0x915) + chr(0x93C), chr(0x959): chr(0x916) + chr(0x93C), chr(0x95A): chr(0x917) + chr(0x93C), chr(0x95B): chr(0x91C) + chr(0x93C),
                chr(0x95C): chr(0x921) + chr(0x93C), chr(0x95D): chr(0x922) + chr(0x93C), chr(0x95E): chr(0x92B) + chr(0x93C), chr(0x95F): chr(0x92F) + chr(0x93C)}
_VIRAMA, _NUKTA_SIGN = "्", "़"
_NASAL = {"ं": "n", "ँ": "n", "ः": "h"}


def is_devanagari(text: str) -> bool:
    letters = [c for c in text or "" if c.isalpha()]
    deva = [c for c in letters if "ऀ" <= c <= "ॿ"]
    return bool(letters) and len(deva) / len(letters) >= 0.3


def _word(word: str) -> str:
    for pre, decomposed in _PRECOMPOSED.items():
        word = word.replace(pre, decomposed)
    # Units: [kind, letters, vowel] - "C" a consonant with its vowel ("" after
    # a virama, None for the inherent one), "V" a vowel, "X" anything else.
    units: List[list] = []
    i = 0
    while i < len(word):
        ch = word[i]
        if ch in _CONSONANTS:
            nukta = i + 1 < len(word) and word[i + 1] == _NUKTA_SIGN
            letters = _NUKTA.get(ch, _CONSONANTS[ch]) if nukta else _CONSONANTS[ch]
            i += 2 if nukta else 1
            nxt = word[i] if i < len(word) else ""
            if nxt in _SIGNS:
                units.append(["C", letters, _SIGNS[nxt]])
                i += 1
            elif nxt == _VIRAMA:
                units.append(["C", letters, ""])
                i += 1
            else:
                units.append(["C", letters, None])
        elif ch in _VOWELS:
            units.append(["V", _VOWELS[ch], ""])
            i += 1
        elif ch in _NASAL:
            units.append(["X", _NASAL[ch], ""])
            i += 1
        elif ch in (_VIRAMA, _NUKTA_SIGN):
            i += 1
        elif ch in "।॥":
            units.append(["X", ".", ""])
            i += 1
        elif "०" <= ch <= "९":
            units.append(["X", str(ord(ch) - 0x966), ""])
            i += 1
        else:
            units.append(["X", ch, ""])
            i += 1
    # The inherent vowel is not spoken at the end of a word ("band"), nor
    # between a vowel and a consonant that has its own vowel (Ohala's
    # VC_CV rule: "sakate" is said "sakte", "badalo" "badlo").
    out: List[str] = []
    for k, (kind, letters, vowel) in enumerate(units):
        out.append(letters)
        if kind != "C" or vowel is not None:
            out.append(vowel or "")
            continue
        last = k == len(units) - 1 or units[k + 1][0] == "X" and units[k + 1][1] != "n"
        if last:
            continue
        prev_vowel = k > 0 and (units[k - 1][0] == "V" or units[k - 1][0] == "C" and units[k - 1][2] != "")
        nxt = units[k + 1]
        if prev_vowel and nxt[0] == "C" and nxt[2] not in ("", None) and k + 1 < len(units):
            continue
        out.append("a")
    return "".join(out)


def romanise(text: str) -> str:
    return " ".join(_word(w) for w in (text or "").split())


def variants(text: str, limit: int = 8) -> List[str]:
    """Informal spellings of `text`: long vowels written doubled or single."""
    base = romanise(text)
    choices = [("aa", "a"), ("oo", "u"), ("ee", "i")]
    seen, out = set(), []
    for picks in itertools.product((0, 1), repeat=len(choices)):
        s = base
        for (long, short), pick in zip(choices, picks):
            if pick:
                s = s.replace(long, short)
        if s not in seen:
            seen.add(s)
            out.append(s)
        if len(out) >= limit:
            break
    return out
