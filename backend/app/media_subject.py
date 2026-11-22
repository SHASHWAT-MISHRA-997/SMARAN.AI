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
    # Two words were too few: "autonomous guided" matched a drone (an
    # "autonomous aerial vehicle ... guided by") for an AGV slide (2026-11-22).
    if not identifiers:return words[:2]
    generic={'bike','superbike','motorbike','motorcycle','car','vehicle','model','product','laptop','phone','camera'}
    at=words.index(identifiers[0])
    preceding=[word for word in words[:at] if word not in identifiers and word.lower() not in generic]
    following=[word for word in words[at+1:] if word not in identifiers and word.lower() not in generic]
    return (preceding[-1:] or following[:1])+identifiers

def relevant(description,query):
    """The query's key words, close together: a subject is written as a phrase.
    Scattered words matched a drone for "autonomous guided vehicle" - its
    caption had "aerial vehicle ... autonomous payload ... guided by GPS"
    (2026-11-22). They must sit within a few words of each other."""
    wanted=[word.lower().rstrip('s') for word in re.findall(r"[\w'-]+",query) if word.lower() not in FILLER]
    sequence=[word.lower().rstrip('s') for word in re.findall(r"[\w'-]+",description)]
    need=required_words(wanted)
    if not wanted or not all(word in sequence for word in need):return False
    if len(need)<2:return True
    # Two key words must be side by side ("forklift agv"); three may have one word between.
    window=len(need) if len(need)==2 else len(need)+1
    for start in range(len(sequence)):
        if sequence[start] in need and all(word in sequence[start:start+window] for word in need):
            return True
    return False

SYNONYMS = {"autonomous guided vehicle": "automated guided vehicle",
            "autonomous guided": "automated guided"}


def everyday(query):
    """The query in its everyday wording, when it has one (an AGV is almost
    always written "automated guided vehicle")."""
    for said, usual in SYNONYMS.items():
        if said in (query or "").lower():
            return re.sub(said, usual, query, flags=re.I)
    return ""


# Short names a slide uses and a picture's caption spells out. "an AMR
# navigating around a worker" found nothing: Commons says "autonomous mobile
# robot" (2026-11-22).
ACRONYMS = {"agv": "automated guided vehicle", "amr": "autonomous mobile robot", "ev": "electric vehicle",
            "iot": "internet of things", "cnc": "CNC machine", "plc": "programmable logic controller",
            "uav": "unmanned aerial vehicle", "ugv": "unmanned ground vehicle", "3d": "3D printer",
            "asrs": "automated storage and retrieval system", "cobot": "collaborative robot",
            "lidar": "lidar sensor", "rfid": "RFID tag", "evs": "electric vehicle"}


def spelled_out(query):
    """The query with its short names written in full, or "" when it has none."""
    changed = [False]

    def full(match):
        word = match.group(0)
        name = ACRONYMS.get(word.lower()) or ACRONYMS.get(word.lower().rstrip("s"))
        if not name:
            return word
        changed[0] = True
        return name
    out = re.sub(r"[A-Za-z0-9]+", full, query or "")
    return out if changed[0] else ""


def shorter(query):
    attempts=[]
    for wording in [query, everyday(query), spelled_out(query)]:
        if not wording:
            continue
        words=[word for word in re.findall(r"[\w'-]+",wording) if word.lower() not in FILLER]
        attempts+=[wording,' '.join(words),' '.join(words[:3]),' '.join(words[:2])]
    words=[word for word in re.findall(r"[\w'-]+",query) if word.lower() not in FILLER]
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


def topic_phrases(topic):
    """A deck's subject as the things it names: "AGV vs AMR - Autonomous Guided
    Vehicle and Autonomous Mobile Robot" -> the two full names (everyday
    wording first). The last place to look for a picture or clip that fits."""
    parts = [p.strip() for p in re.split(r"\s+(?:vs\.?|versus|and|&)\s+|\s+-\s+|[:|,]", topic or "") if p.strip()]
    phrases = []
    for part in parts:
        words = [w for w in re.findall(r"[\w'-]+", part) if w.lower() not in FILLER]
        if len(words) >= 2:
            phrases += [p for p in (everyday(part), part) if p]
        elif len(words) == 1 and spelled_out(words[0]):
            phrases.append(spelled_out(words[0]))
    return list(dict.fromkeys(phrases))[:4]
