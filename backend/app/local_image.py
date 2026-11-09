"""Reading what was asked for when chat is told to make a picture or a video.

The on-device generator that lived here (Stable Diffusion through diffusers)
was removed with the rest of the local media engine (owner's decision,
2026-11-09): pictures and videos are made in the cloud (app/media_router.py,
app/cloud_media.py). What stays is recognising the request and reading its
shape, length and size out of the words."""
import difflib
import logging
import re

logger = logging.getLogger(__name__)

# The Hindi entries here were "????? ????" and "?????? ????" - Devanagari that
# had been through a lossy encoding somewhere and come out as question marks.
# They matched nothing anybody would ever say, so asking for an image in Hindi
# never worked. Written back in Devanagari, and the file is UTF-8.
#
# A verb and a thing, not a fixed phrase.
#
# This was a list of exact strings - "create a video", "make a video". Real
# requests put words in between: "Craete a full ultrarealistic + cyber and neon
# effect video" contains neither phrase, so it was not recognised as a video
# request at all. With web search on it went to the search path instead, and
# came back as a summary of somebody else's YouTube videos. The person had
# asked for a video to be made.
#
# So: any of these verbs, then the noun, with room between them - and the verb
# is matched a token at a time, allowing for a typo, because "craete" is what
# people type and refusing it is not principled.

MAKE_VERBS = (
    "generate", "create", "make", "draw", "render", "animate",
    "banao", "bana", "banaa", "banado", "banaye", "banaiye",
    "बनाओ", "बनाना", "बनाइए",
)

IMAGE_NOUNS = (
    "image", "picture", "photo", "photograph", "poster", "logo", "wallpaper",
    "illustration", "artwork", "tasveer", "tasvir", "chitra", "photu",
    "छवि", "तस्वीर", "फोटो", "चित्र",
)

VIDEO_NOUNS = (
    "video", "vidio", "clip", "animation", "movie", "reel", "footage",
    "चलचित्र", "वीडियो",
)

# Kept because they are unambiguous on their own, and shorter than the pattern
# above would allow: "/image", "image banao".
IMAGE_COMMANDS = (
    # Drawing and painting are picture-making whatever the object is: "draw a
    # red car" names no image noun at all.
    "draw a", "draw me", "draw an", "sketch a", "sketch me", "paint a",
    "image banao", "image bana", "photo banao", "picture banao",
    "tasveer banao", "tasvir banao", "chitra banao",
    "छवि बनाओ", "तस्वीर बनाओ", "फोटो बनाओ", "चित्र बनाओ",
)

# "draw" is also an ordinary English verb. These are the ways it gets used that
# have nothing to do with pictures.
NOT_DRAWING = (
    "draw a conclusion", "draw a comparison", "draw a parallel",
    "draw a distinction", "draw a line under", "draw attention",
    "draw the line", "draw a blank", "draw a salary",
)

VIDEO_COMMANDS = (
    "video banao", "video bana", "vidio banao",
    "वीडियो बनाओ", "चलचित्र बनाओ",
)

# A question about how to do something is not a request to do it.
QUESTION_MARKERS = ("how to", "how do i", "kaise", "कैसे")

# How far apart the verb and the noun may sit. Eight words covers "create a
# full ultrarealistic cyber and neon effect video" with room to spare, and
# stops "make a coffee while I watch a video" from counting.
_MAX_WORDS_BETWEEN = 8


def _looks_like(token: str, verb: str) -> bool:
    """One typo away is still the word. "craete" is "create"."""
    if token == verb:
        return True
    if abs(len(token) - len(verb)) > 1 or len(verb) < 4:
        return False
    return difflib.SequenceMatcher(None, token, verb).ratio() >= 0.8


def _verb_then_noun(words, nouns) -> bool:
    for index, word in enumerate(words):
        if not any(_looks_like(word, verb) for verb in MAKE_VERBS):
            continue
        # Hinglish and Hindi put the verb last: "beach ki photo bana do".
        window = words[max(0, index - 3):index] + words[index + 1:index + 2 + _MAX_WORDS_BETWEEN]
        if any(w.strip(".,!?:;\"'") in nouns for w in window):
            return True
    return False


def _asks_for(text: str, commands, nouns=()) -> bool:
    text = " ".join(text.lower().split())
    if any(marker in text for marker in QUESTION_MARKERS):
        return False
    if any(phrase in text for phrase in NOT_DRAWING):
        return False
    if any(command in text for command in commands):
        return True
    return bool(nouns) and _verb_then_noun(text.split(), nouns)


def is_image_generation_request(prompt: str) -> bool:
    """Conservative natural-language intent detection for English/Hinglish/Hindi."""
    text = " ".join(prompt.lower().split())
    if text.startswith(("/image", "/txt2img")):
        return True
    # A video request usually also contains image-ish words; it is not this.
    if _asks_for(text, VIDEO_COMMANDS, VIDEO_NOUNS):
        return False
    return _asks_for(text, IMAGE_COMMANDS, IMAGE_NOUNS)


def is_video_generation_request(prompt: str) -> bool:
    """Whether this asks for a video, in the same three languages."""
    text = " ".join(prompt.lower().split())
    if text.startswith("/video"):
        return True
    return _asks_for(text, VIDEO_COMMANDS, VIDEO_NOUNS)


def clean_video_prompt(prompt: str) -> str:
    text = prompt.strip()
    if text.lower().startswith("/video"):
        return text.split(" ", 1)[1].strip() if " " in text else ""
    return text


# The shape and the length, taken from the sentence the user already typed.
#
# A dropdown neither of them can find is not a choice. People ask for "a 5
# second vertical video of a lantern" in one breath, so that is what gets read.
# Whatever is recognised is also removed from the prompt: left in, "9:16" and
# "5 seconds" become part of the scene the model is asked to draw.
def _shape_words(*words):
    """A shape word only counts when it is being used as a shape.

    Matching these bare would be worse than not matching them at all. "A video
    of a mountain landscape" is a subject, not an orientation, and reading it
    as one would both rotate the video and delete the word from the prompt, so
    the model would never hear what to draw. "Portrait" has the same problem -
    a portrait of someone - and "short video" is a length, not a shape.

    So the word has to be qualified: "portrait mode", "in portrait",
    "landscape format", "vertical video".
    """
    joined = "|".join(words)
    # "portrait mode" leaves nothing worth keeping, so both words go. But in
    # "vertical video" the qualifier *is* the sentence - taking it left "make a
    # of a lantern", a prompt with its subject removed - so it is matched by
    # lookahead and stays where it is.
    debris = r"(?:mode|format|orientation|aspect|ratio|size)"
    kept = r"(?:video|clip|screen|shot|film|reel|image|images|photo|photos|picture|pictures|wallpaper)"
    return (
        r"\b(?:in\s+(?:the\s+)?)?(?:%s)\s+%s\b"      # portrait mode
        r"|\b%s\s+(?:%s)\b"                          # format: portrait
        r"|\b(?:in\s+(?:the\s+)?)?(?:%s)(?=\s+%s\b)"  # vertical video
        r"|\bin\s+(?:the\s+)?(?:%s)\b"               # in portrait
    ) % (joined, debris, debris, joined, joined, kept, joined)


_ASPECT_WORDS = (
    # Written as a ratio. Unambiguous, so these need no qualifier.
    (r"\b16\s*[:x/]\s*9\b", "16:9"),
    (r"\b9\s*[:x/]\s*16\b", "9:16"),
    (r"\b4\s*[:x/]\s*3\b", "4:3"),
    (r"\b1\s*[:x/]\s*1\b", "1:1"),
    # Named formats that are vertical by definition, and are not ordinary
    # nouns in the plural. "Shorts" alone is left out: it is clothing at least
    # as often as it is a video format.
    (r"\b(?:instagram\s+reels?|youtube\s+shorts?|reels)\b", "9:16"),
    (_shape_words("portrait", "vertical"), "9:16"),
    (_shape_words("landscape", "horizontal", "widescreen"), "16:9"),
    (_shape_words("square"), "1:1"),
)

# "5 second", "5 sec", "5s", "5 seconds ka", "5 sekand" - and minutes, which
# are usually far beyond what a card can decode but must still be *read*, so
# the refusal can name the number the user actually asked for instead of
# silently making two seconds.
_SECONDS_RE = re.compile(
    r"\b(\d+(?:\.\d+)?)\s*(?:-|\s)?\s*"
    r"(seconds?|secs?|sekand|second\s*ka|s)\b(?:\s*ka\b|\s*(?:ki|ka|of)\b)?",
    re.IGNORECASE,
)
_MINUTES_RE = re.compile(
    r"\b(\d+(?:\.\d+)?)\s*(?:-|\s)?\s*(minutes?|mins?|minut|min)\b(?:\s*ka\b)?",
    re.IGNORECASE,
)


def read_video_options(prompt: str):
    """Pull the requested length and shape out of a prompt.

    Returns (prompt without those words, seconds or None, aspect or None).
    None means the user did not say, and the machine's own default is used -
    not a number invented here.
    """
    text = prompt or ""
    seconds = None
    aspect = None

    match = _MINUTES_RE.search(text)
    if match:
        seconds = float(match.group(1)) * 60.0
        text = text[: match.start()] + " " + text[match.end():]
    else:
        match = _SECONDS_RE.search(text)
        if match:
            seconds = float(match.group(1))
            text = text[: match.start()] + " " + text[match.end():]

    for pattern, value in _ASPECT_WORDS:
        found = re.search(pattern, text, re.IGNORECASE)
        if found:
            aspect = value
            text = text[: found.start()] + " " + text[found.end():]
            break

    # Tidy what the removals left behind: doubled spaces, and a dangling
    # connective like "a video of  in a forest".
    text = re.sub(r"\s{2,}", " ", text).strip()
    text = re.sub(r"\b(?:ka|ki|of|in|wala|wali)\s*$", "", text, flags=re.IGNORECASE)
    return text.strip(" ,.-"), seconds, aspect


def clean_image_prompt(prompt: str) -> str:
    text = prompt.strip()
    if text.lower().startswith(("/image", "/txt2img")):
        return text.split(" ", 1)[1].strip() if " " in text else ""
    return text


# "QHD", "4K", "8K" asked for in the sentence. Same reasoning as the video
# options: a control nobody can find is not a choice, and the words have to
# come out of the prompt or the model is asked to draw the text "4K".
_TARGET_RE = re.compile(r"\b(hd|qhd|4\s*k|8\s*k|uhd)\b", re.IGNORECASE)


def read_image_options(prompt: str):
    """Pull the requested shape and output size out of a prompt.

    Returns (prompt without those words, aspect or None, target or None).
    None means the user did not say, and the machine's own choice is used.
    """
    text = prompt or ""
    target = None
    aspect = None

    found = _TARGET_RE.search(text)
    if found:
        word = re.sub(r"\s+", "", found.group(1)).upper()
        # UHD is 4K by every consumer definition; treating it as its own tier
        # would mean two names for one size.
        target = {"UHD": "4K"}.get(word, word)
        text = text[: found.start()] + " " + text[found.end():]

    for pattern, value in _ASPECT_WORDS:
        match = re.search(pattern, text, re.IGNORECASE)
        if match:
            aspect = value
            text = text[: match.start()] + " " + text[match.end():]
            break

    text = re.sub(r"\s{2,}", " ", text).strip()
    text = re.sub(r"\b(?:ka|ki|of|in|wala|wali)\s*$", "", text, flags=re.IGNORECASE)
    return text.strip(" ,.-"), aspect, target
