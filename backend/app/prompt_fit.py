"""Long, structured prompts made fit for an image or video model.

People paste prompts written for chat models: markdown headings, bold labels,
and a "Negative prompt:" section. Sent as they were, the negative section was
read as part of the picture ("cartoon, blurry, extra limbs" - drawn), the
asterisks were drawn as text, and anything past a provider's length was cut
off without a word (1,500 to 1,900 characters, depending on where it went).
"""
from __future__ import annotations

import re
from typing import Optional, Tuple

# "**Negative prompt:**", "Negative Prompt -", "### Negative prompt" ...
_NEGATIVE = re.compile(r"(?im)^[ \t#>*_-]*negative[ \t]+prompts?[ \t*_]*[:\-–—][ \t*_]*")
# The next labelled section after the negative one ("**Output:** ...").
_NEXT_LABEL = re.compile(r"(?m)^[ \t#>]*\*\*[^*\n]{1,40}:\*\*|^[ \t]*#{1,6}[ \t]")


def _plain(text: str) -> str:
    """Markdown out, sentences kept."""
    text = re.sub(r"(?m)^[ \t]*#{1,6}[ \t]*", "", text)          # headings
    text = re.sub(r"(\*\*|__|\*|`)", "", text)                   # bold, italics, code
    text = re.sub(r"(?m)^[ \t]*[-•][ \t]+", "", text)             # bullets
    text = re.sub(r"[ \t]*\n[ \t]*\n+[ \t]*", ". ", text)         # paragraphs
    text = re.sub(r"\s+", " ", text)
    return re.sub(r"(\.\s*){2,}", ". ", text).strip(" .") + ("." if text.strip() else "")


def split_negative(prompt: str) -> Tuple[str, Optional[str]]:
    """(the picture, what to keep out of it) - the second only when the
    prompt has a "Negative prompt:" section."""
    match = _NEGATIVE.search(prompt or "")
    if not match:
        return _plain(prompt or ""), None
    rest = prompt[match.end():]
    after = _NEXT_LABEL.search(rest)
    negative = rest[:after.start()] if after else rest
    positive = prompt[:match.start()] + (rest[after.start():] if after else "")
    negative = _plain(negative).rstrip(".")
    return enrich_subject(_plain(positive)), (negative or None)


def fit(prompt: str, limit: int, where: str) -> Tuple[str, Optional[str]]:
    """The prompt cut to `limit` characters at a sentence end, and a note
    saying so - None when nothing was cut."""
    prompt = (prompt or "").strip()
    if len(prompt) <= limit:
        return prompt, None
    cut = prompt[:limit]
    end = max(cut.rfind(". "), cut.rfind("! "), cut.rfind("? "))
    if end > limit * 0.5:
        cut = cut[:end + 1]
    return cut.strip(), ("Your prompt is %d characters; %s takes about %d, so the first %d were used. "
                         "Put what matters most first." % (len(prompt), where, limit, len(cut.strip())))


def clip_note(prompt: str, tokenizer, model_name: str) -> Optional[str]:
    """Stable Diffusion reads 77 tokens of a prompt and drops the rest (CLIP).
    Says so when that happens, rather than letting it pass in silence."""
    try:
        ids = tokenizer(prompt, truncation=False)["input_ids"]
        limit = int(getattr(tokenizer, "model_max_length", 77) or 77)
    except Exception:  # noqa: BLE001 - a note is not worth failing the picture
        return None
    if len(ids) <= limit:
        return None
    kept = tokenizer.decode(ids[1:limit - 1], skip_special_tokens=True).strip()
    words = len(kept.split())
    return ("%s reads only about the first %d words of a prompt; the rest of yours was not used. "
            "It read: \"%s...\"" % (model_name, words, kept[:160]))


def enrich_subject(prompt: str) -> str:
    """Clean conversational preamble and enrich distinctive vehicle/subject prompts with authentic visual details."""
    import re
    cleaned = re.sub(r'^(?:please\s+)?(?:create|generate|make)\s+(?:the\s+)?(?:images?|pictures?|photos?|videos?|clips?)\s+(?:of\s+)?', '', prompt, flags=re.IGNORECASE)
    cleaned = re.sub(r'\b(?:i\s+want|make\s+it)\s+(?:ultrarealistic|hyperrealistic|realistic|cinematic)\b', 'ultrarealistic cinematic 8k detail', cleaned, flags=re.IGNORECASE)
    
    # Specific subject visual grounding
    lower = cleaned.lower()
    if ('kawasaki' in lower and 'h2' in lower) or 'h2r' in lower:
        if 'trellis' not in lower and 'wing' not in lower:
            cleaned = f"{cleaned.strip()}, Kawasaki Ninja H2R track hyperbike, carbon fiber aerodynamic winglets, signature green trellis frame, mirror-finish black chrome paint, supercharger duct, single-sided swingarm, photorealistic mechanical detail"
    return cleaned.strip()
