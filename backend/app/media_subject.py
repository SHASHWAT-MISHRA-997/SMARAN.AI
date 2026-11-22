"""Pure subject/query matching shared by document and design media searches."""
import re

DESIGN_STOP={"a","an","the","of","with","and","for","in","on","at","to","image","photo","picture","background","hero","banner","img","icon","logo","our","your","my","create","make","write","generate","design","slides","slide","deck","presentation","powerpoint","about","photos","images","gif","video","please","add","want","need","topic","full","professional","beautiful","ultra","ultrarealistic","realistic","quality","high","cinematic","attractive","detailed"}
FILLER={"a","an","the","of","in","on","at","with","and","for","to","showing","shows","vast","large","beautiful","modern","close","up","view","image","photo","picture","professional","realistic","cinematic","detailed","bright","overview","introduction","summary",
        # How a picture is framed, not what is in it. "side-by-side comparison
        # of a fixed track vs a free-roaming robot" matched a photo of two
        # scorpions titled "Side-by-side top-down comparison" (2026-11-21):
        # these words carried the whole match and the subject never counted.
        "side-by-side","comparison","compare","comparing","versus","vs","top-down","diagram","illustration","concept",
        "conceptual","example","examples","various","using","use","uses","shot","scene","graphic","infographic","chart",
        "different","several","some","many","new","its","their","this","that","from","into","over","between"}

def design_words(text):
    words=[word for word in re.findall(r'[a-zA-Z][a-zA-Z0-9-]{2,}',(text or '').lower()) if word not in DESIGN_STOP]
    identifiers=[word for word in words if any(char.isdigit() for char in word)]
    return ' '.join(words[:4]+[word for word in identifiers[:4] if word not in words[:4]])

def required_words(words):
    identifiers=[word for word in words if any(char.isdigit() for char in word) and any(char.isalpha() for char in word)]
    if not identifiers:return words[:2]
    generic={'bike','superbike','motorbike','motorcycle','car','vehicle','model','product','laptop','phone','camera'}
    at=words.index(identifiers[0])
    preceding=[word for word in words[:at] if word not in identifiers and word.lower() not in generic]
    following=[word for word in words[at+1:] if word not in identifiers and word.lower() not in generic]
    return (preceding[-1:] or following[:1])+identifiers

def relevant(description,query):
    wanted=[word.lower().rstrip('s') for word in re.findall(r"[\w'-]+",query) if word.lower() not in FILLER]
    actual={word.lower().rstrip('s') for word in re.findall(r"[\w'-]+",description)}
    return bool(wanted) and all(word in actual for word in required_words(wanted))

def shorter(query):
    words=[word for word in re.findall(r"[\w'-]+",query) if word.lower() not in FILLER]
    attempts=[query,' '.join(words),' '.join(words[:2])]
    identifiers=[word for word in words if any(char.isdigit() for char in word) and any(char.isalpha() for char in word)]
    if identifiers:attempts.append(' '.join(required_words(words)))
    attempts=[' '.join([attempt]+[word for word in identifiers if word.lower() not in attempt.lower().split()]) for attempt in attempts]
    return list(dict.fromkeys(attempt for attempt in attempts if attempt))

def photo_queries(alt,topic=''):
    topic_words=design_words(topic).split()
    # A product ID takes priority over generic "superbike"/"phone" wording.
    topic_words=required_words(topic_words)
    words=[word for word in design_words(alt).split() if word not in topic_words]
    minimum=1 if len(topic_words+words)==1 else 2
    attempts=[]
    for size in range(len(words),0,-1):
        if len(topic_words)+size<minimum:break
        for start in range(len(words)-size+1):
            if len(attempts)>=6:break
            query=' '.join(topic_words+words[start:start+size])
            if query not in attempts:attempts.append(query)
    if topic_words:
        query=' '.join(topic_words)
        if query not in attempts:attempts.append(query)
    return attempts


# Words of a deck's subject that a picture of it must mention at least one of.
# "Key differences at a glance" on a deck about warehouse robots found photos
# of anything; "real and genuine" (owner, 2026-11-22) means the picture is of
# the subject: robots, AGVs, warehouses - here one of those words must be in
# the file's title or description.
_SUBJECT_STOP = FILLER | DESIGN_STOP | {"future", "guide", "deck", "introduction", "intro", "basics", "overview",
                                         "explained", "complete", "everything", "about", "why", "how", "what", "versus",
                                         "difference", "differences", "between", "key", "top", "best", "part", "chapter"}

ALIASES = {"amr": ["robot", "mobile"], "amrs": ["robot", "mobile"], "agv": ["vehicle", "agv", "guided"],
           "agvs": ["vehicle", "agv", "guided"], "ai": ["artificial", "intelligence", "robot", "computer"],
           "ev": ["electric", "vehicle"], "evs": ["electric", "vehicle"], "iot": ["sensor", "internet", "device"]}


def subject_words(topic):
    """The words a picture must touch to be about `topic` (singular, lower case)."""
    words = []
    for word in re.findall(r"[A-Za-z][A-Za-z0-9-]{1,}", topic or ""):
        low = word.lower().rstrip("s") if len(word) > 3 else word.lower()
        if low in _SUBJECT_STOP or word.lower() in _SUBJECT_STOP:
            continue
        words.append(low)
        words.extend(ALIASES.get(word.lower(), []))
    return list(dict.fromkeys(words))[:12]


def on_subject(description, topic):
    """True when the file mentions the deck's subject, or the subject has no words to check."""
    wanted = subject_words(topic)
    if not wanted:
        return True
    have = {w.lower().rstrip("s") for w in re.findall(r"[\w'-]+", description or "")}
    text = (description or "").lower()
    return any(w in have or (len(w) > 4 and w in text) for w in wanted)
