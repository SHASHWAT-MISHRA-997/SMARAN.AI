"""Hindi in Devanagari -> Hinglish (Hindi in everyday Latin spelling).

    translit("फ़ाइल सहेजें") == "file sahejen"

Used by i18n-translate.py for the Hinglish display language, from the Hindi
translations: Google's own romanisation answers one request per string and
starts refusing (HTTP 429) after a few hundred. The spelling is the informal
one people type ("karna", "khojen", "setting"), not a scholarly scheme: no
long-vowel marks, the silent final "a" dropped.
"""
import re

CONS = {
    "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "n", "च": "ch", "छ": "chh", "ज": "j", "झ": "jh",
    "ञ": "n", "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n", "त": "t", "थ": "th", "द": "d",
    "ध": "dh", "न": "n", "प": "p", "फ": "ph", "ब": "b", "भ": "bh", "म": "m", "य": "y", "र": "r",
    "ल": "l", "व": "v", "श": "sh", "ष": "sh", "स": "s", "ह": "h", "ळ": "l",
}
NUKTA = {"क": "q", "ख": "kh", "ग": "g", "ज": "z", "फ": "f", "ड": "r", "ढ": "rh", "य": "y"}
PRECOMPOSED = {"क़": "क़", "ख़": "ख़", "ग़": "ग़", "ज़": "ज़", "ड़": "ड़",
               "ढ़": "ढ़", "फ़": "फ़", "य़": "य़"}
VOWELS = {"अ": "a", "आ": "aa", "इ": "i", "ई": "ee", "उ": "u", "ऊ": "oo", "ए": "e", "ऐ": "ai",
          "ओ": "o", "औ": "au", "ऋ": "ri", "ऑ": "o", "ऍ": "e"}
MATRAS = {"ा": "aa", "ि": "i", "ी": "ee", "ु": "u", "ू": "oo", "े": "e",
          "ै": "ai", "ो": "o", "ौ": "au", "ृ": "ri", "ॉ": "o", "ॅ": "e"}
VIRAMA, NUKTA_SIGN, ANUSVARA, CHANDRA, VISARGA = "्", "़", "ं", "ँ", "ः"
DIGITS = str.maketrans("०१२३४५६७८९", "0123456789")
DEVA = re.compile(r"[ऀ-ॿ]+")


def _word(w):
    for k, v in PRECOMPOSED.items():
        w = w.replace(k, v)
    # syllables: [consonant-latin, vowel-latin or None (inherent a) or '' (virama)]
    syl = []
    i = 0
    while i < len(w):
        ch = w[i]
        if ch in CONS:
            c = CONS[ch]
            if i + 1 < len(w) and w[i + 1] == NUKTA_SIGN:
                c = NUKTA.get(ch, c)
                i += 1
            v = None
            if i + 1 < len(w) and w[i + 1] in MATRAS:
                v = MATRAS[w[i + 1]]
                i += 1
            elif i + 1 < len(w) and w[i + 1] == VIRAMA:
                v = ""
                i += 1
            syl.append([c, v])
        elif ch in VOWELS:
            syl.append(["", VOWELS[ch]])
        elif ch in (ANUSVARA, CHANDRA):
            if syl:
                if syl[-1][1] is None:
                    syl[-1][1] = "a"
                syl[-1].append("n")
        elif ch == VISARGA:
            if syl:
                syl[-1].append("h")
        i += 1
    n = len(syl)
    # Schwa: the inherent "a" is silent at the end of a word, and between two
    # sounded vowels (कर-ना -> karna, पास-वर्ड -> paasvard). Decided from the
    # right, the way the rule is usually stated.
    for k in range(n - 1, -1, -1):
        s = syl[k]
        if s[1] is not None or not s[0]:
            continue
        if k == n - 1:
            s[1] = "" if n > 1 else "a"
        elif 0 < k and len(s) == 2 and syl[k - 1][1] != "" and syl[k + 1][1] not in (None, ""):
            s[1] = ""
        else:
            s[1] = "a"
    out = "".join(s[0] + (s[1] or "") + "".join(s[2:]) for s in syl)
    # Everyday spelling: a long vowel at the end is written short.
    out = re.sub(r"aa$", "a", out)
    out = re.sub(r"ee$", "i", out)
    out = re.sub(r"oo$", "u", out)
    return out


COMMON = {"में": "mein", "नहीं": "nahi", "है": "hai", "हैं": "hain", "मैं": "main", "यहाँ": "yahan",
          "वहाँ": "vahan", "क्यों": "kyon", "कहाँ": "kahan", "हाँ": "haan", "भी": "bhi", "ही": "hi",
          "की": "ki", "को": "ko", "से": "se", "पर": "par", "और": "aur", "या": "ya", "एक": "ek"}


def _skeleton(w):
    """Consonants only, the way a word sounds: password, पासवर्ड -> psvrd."""
    w = w.lower().replace("ph", "f").replace("w", "v").replace("q", "k").replace("x", "ks")
    w = re.sub(r"g(?=[ei])", "j", w)  # generate ~ जेनरेट
    w = re.sub(r"c(?=[ei])", "s", w).replace("c", "k")
    w = re.sub(r"[aeiouyh]", "", w)
    return re.sub(r"(.)\1+", r"\1", w)


def translit(text, english=""):
    """Hindi -> Hinglish. `english` is the text it was translated from: a word
    that is an English word written in Devanagari (सेटिंग्स, चैट, कैमरा) is put
    back as that English word, as Hinglish is written."""
    if not isinstance(text, str):
        return text
    src = {}
    for w in re.findall(r"[A-Za-z]{3,}", english or ""):
        src.setdefault(_skeleton(w), w.lower() if not w.isupper() else w)

    def word(m):
        d = m.group(0)
        if d in COMMON:
            return COMMON[d]
        latin = _word(d)
        sk = _skeleton(latin)
        if len(sk) >= 2 and sk in src:
            return src[sk]
        # Hindi plural -en for an English plural -s: फ़ाइलें ~ files.
        if len(sk) >= 3 and sk.endswith("n") and sk[:-1] + "s" in src:
            return src[sk[:-1] + "s"]
        # Hindi singular for an English plural: अपनी चैट ~ your chats -> chat.
        if len(sk) >= 2 and sk + "s" in src:
            return src[sk + "s"].rstrip("s")
        return latin

    out = DEVA.sub(word, text).translate(DIGITS)
    return out.replace("।", ".").replace("॥", ".")


if __name__ == "__main__":
    import sys
    sys.stdout.reconfigure(encoding="utf-8")
    for t, en in [("फ़ाइल सहेजें", "Save file"), ("सेटिंग्स खोलें", "Open settings"), ("नई चैट", "New chat"),
                  ("पासवर्ड भूल गए?", "Forgot password?"), ("कैमरा चालू करें", "Turn on the camera"),
                  ("SMARAN को अपनी चैट से मेमोरी जेनरेट करने की अनुमति दें।", "Allow SMARAN to generate memory from your chats."),
                  ("{1} में {0} फ़ाइलें मिलीं", "Found {0} files in {1}")]:
        print(t, "->", translit(t, en))
    for t in ["फ़ाइल सहेजें", "सेटिंग्स", "खोलें", "रद्द करें", "नई चैट", "करना", "पासवर्ड भूल गए?",
              "SMARAN को अपनी चैट से मेमोरी जेनरेट करने की अनुमति दें।", "शुरू करें", "{1} में {0} फ़ाइलें मिलीं",
              "आवाज़ और वाणी", "मुझे साफ़ दिखाई नहीं दिया", "हिंदी", "प्रदर्शन भाषा", "कैमरा", "बातचीत"]:
        print(t, "->", translit(t))
