"""Translate the app's screen text into every Display Language.

    python scripts/i18n-translate.py            # all languages
    python scripts/i18n-translate.py hi ta      # some

Reads scripts/i18n/strings.json (from i18n-extract.mjs) and writes
src/i18n-data/<code>.json: {"English text": "translation", ...}. Machine
translations are cached in scripts/i18n/cache-<code>.json so a re-run only
sends new text. Short, common labels come from scripts/i18n/overrides.json
instead, because one word on its own ("Save", "Open") is often mistranslated.
Hinglish is Hindi written in Latin letters (Google's romanisation).

Only the app's own interface text is sent to Google Translate; nothing a
person types or receives in the app.
"""
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
I18N = HERE / "i18n"
OUT = HERE.parent / "src" / "i18n-data"

LANGS = {
    "hi": "Hindi", "hi-Latn": "Hinglish", "bn": "Bengali", "ta": "Tamil", "te": "Telugu",
    "mr": "Marathi", "gu": "Gujarati", "kn": "Kannada", "ml": "Malayalam", "pa": "Punjabi",
    "es": "Spanish", "fr": "French", "de": "German", "ja": "Japanese",
}
UA = {"User-Agent": "Mozilla/5.0"}
PH = re.compile(r"\{\d+\}")

# Names stay as they are in every language: Google turned "SMARAN" into
# "स्मरण" (the Hindi word it comes from) and "AI" into "एआई". They are sent
# as {50}, {51}... and put back afterwards.
NAMES = sorted([
    "SMARAN.AI", "SMARAN", "Myra", "Amarya", "Energy Core", "Jarvis", "Codex", "Gemini Live", "Gemini",
    "Ollama", "LM Studio", "WhatsApp", "Telegram", "Slack", "Discord", "GitHub", "Google", "Microsoft",
    "Groq", "OpenRouter", "OpenAI", "Anthropic", "Claude", "Cerebras", "Mistral", "DeepSeek",
    "Hugging Face", "HuggingFace", "FLUX", "Kokoro", "VS Code", "Android", "Windows", "Linux", "Docker",
    "Tailscale", "YouTube", "Chrome", "Notepad", "Excel", "PowerPoint", "Wikipedia",
    "AI", "API", "GGUF", "PDF", "CPU", "GPU", "RAM", "URL", "PIN", "OTP", "QR", "CLI", "MCP",
], key=len, reverse=True)
NAME_RE = re.compile(r"(?<![\w.])(" + "|".join(re.escape(n) for n in NAMES) + r")(?![\w])")


def protect(s):
    found = []
    def sub(m):
        if m.group(1) not in found:
            found.append(m.group(1))
        return "{%d}" % (50 + found.index(m.group(1)))
    return NAME_RE.sub(sub, s), found


def unprotect(out, found):
    if not isinstance(out, str):
        return out
    for i, name in enumerate(found):
        out = re.sub(r"\{\s*%d\s*\}" % (50 + i), lambda _m, n=name: n, out)
    return out


def post_batch(texts, tl):
    body = urllib.parse.urlencode([("q", t) for t in texts]).encode()
    url = f"https://translate.googleapis.com/translate_a/t?client=gtx&sl=en&tl={tl}&dt=t"
    for attempt in range(5):
        try:
            req = urllib.request.Request(url, data=body, headers={**UA, "Content-Type": "application/x-www-form-urlencoded"})
            with urllib.request.urlopen(req, timeout=60) as r:
                data = json.loads(r.read().decode("utf-8"))
            if len(texts) == 1 and isinstance(data, str):
                data = [data]
            out = [d[0] if isinstance(d, list) else d for d in data]
            if len(out) == len(texts):
                return out
        except Exception as e:  # noqa: BLE001
            print(f"  retry {tl} ({e})", flush=True)
        time.sleep(2 + attempt * 3)
    raise RuntimeError(f"batch failed for {tl}")


def romanise(text):
    url = "https://translate.googleapis.com/translate_a/single?" + urllib.parse.urlencode(
        {"client": "gtx", "sl": "en", "tl": "hi", "dt": ["t", "rm"], "q": text}, doseq=True)
    for attempt in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
                data = json.loads(r.read().decode("utf-8"))
            for seg in data[0]:
                if seg and len(seg) > 2 and seg[0] is None and isinstance(seg[2], str):
                    return seg[2]
            return text
        except Exception:  # noqa: BLE001
            time.sleep(2 + attempt * 3)
    return None


QUOTED = re.compile(r'["“”„«「『]\s*([^"“”„»」』]+?)\s*["”“»」』]\s*[.。]?\s*$')


def is_short(s):
    """A button or menu label: alone, one word is often mistranslated
    ("Save" -> "rescue"), so it is sent as 'Button label in an app: "Save"'."""
    return len(s.split()) <= 3 and not PH.search(s) and '"' not in s


def wrap(s):
    return f'Button label in an app: "{s}"' if is_short(s) else s


def unwrap(s, out):
    if not is_short(s) or not isinstance(out, str):
        return out
    m = QUOTED.search(out)
    return m.group(1).strip() if m else None


def good(src, dst):
    """A translation is kept only if it kept every {n} placeholder and name."""
    if not (isinstance(dst, str) and dst.strip()):
        return False
    if sorted(PH.findall(src)) != sorted(PH.findall(dst)):
        return False
    return all(n in dst for n in protect(src)[1])


def run(code, strings, overrides):
    cache_file = I18N / f"cache-{code}.json"
    cache = json.loads(cache_file.read_text("utf-8")) if cache_file.exists() else {}
    todo = [s for s in strings if s not in cache]
    print(f"{code}: {len(strings)} strings, {len(todo)} to translate", flush=True)
    if code == "hi-Latn":
        # From the Hindi translations, spelt in Latin letters here
        # (i18n_hinglish): Google's romanisation is one request per string
        # and is refused (HTTP 429) after a few hundred.
        import importlib.util
        spec = importlib.util.spec_from_file_location("hinglish", HERE / "i18n_hinglish.py")
        hinglish = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(hinglish)
        hindi_file = I18N / "cache-hi.json"
        hindi = json.loads(hindi_file.read_text("utf-8")) if hindi_file.exists() else {}
        def latin(s):
            out = hinglish.translit(hindi[s], s)
            # "Settings" stays a capitalised label, as the English was.
            return out[:1].upper() + out[1:] if out and s[:1].isupper() else out
        cache = {s: latin(s) for s in strings if s in hindi}
    else:
        batch, size = [], 0
        def flush():
            nonlocal batch, size
            if batch:
                for s, r in zip(batch, post_batch([wrap(protect(x)[0]) for x in batch], code)):
                    r = unprotect(unwrap(protect(s)[0], r), protect(s)[1])
                    if r is not None:
                        cache[s] = r
                cache_file.write_text(json.dumps(cache, ensure_ascii=False), "utf-8")
            batch, size = [], 0
        for s in todo:
            enc = len(urllib.parse.quote(s)) + 3
            if size + enc > 12000 or len(batch) >= 120:
                flush()
            batch.append(s)
            size += enc
        flush()
    cache_file.write_text(json.dumps(cache, ensure_ascii=False), "utf-8")
    table = {}
    for s in strings:
        o = overrides.get(s, {}).get(code)
        if protect(s)[0].strip("{}0123456789 .·-|/") == "":
            continue  # only names: "SMARAN", "AI", "Gemini"
        if o:
            table[s] = o
        elif good(s, cache.get(s)) and cache[s] != s:
            table[s] = cache[s]
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / f"{code}.json").write_text(json.dumps(table, ensure_ascii=False, separators=(",", ":")), "utf-8")
    print(f"{code}: wrote {len(table)} entries", flush=True)


def main():
    strings = json.loads((I18N / "strings.json").read_text("utf-8"))
    ov_file = I18N / "overrides.json"
    overrides = json.loads(ov_file.read_text("utf-8")) if ov_file.exists() else {}
    codes = sys.argv[1:] or list(LANGS)
    for code in codes:
        run(code, strings, overrides)


if __name__ == "__main__":
    main()
