"""Pure subject/query matching shared by document and design media searches."""
import re

DESIGN_STOP={"a","an","the","of","with","and","for","in","on","at","to","image","photo","picture","background","hero","banner","img","icon","logo","our","your","my","create","make","write","generate","design","slides","slide","deck","presentation","powerpoint","about","photos","images","gif","video","please","add","want","need","topic","full","professional","beautiful","ultra","ultrarealistic","realistic","quality","high","cinematic","attractive","detailed"}
FILLER={"a","an","the","of","in","on","at","with","and","for","to","showing","shows","vast","large","beautiful","modern","close","up","view","image","photo","picture","professional","realistic","cinematic","detailed","bright","overview","introduction","summary"}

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
