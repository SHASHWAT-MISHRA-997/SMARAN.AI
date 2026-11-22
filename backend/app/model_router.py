"""Which model should answer this, and what to do when it cannot.

Automatic routing used to try providers in one fixed order - Gemini, then
Groq, then Cerebras - whatever was asked, and treated every failure alike: a
model out of quota ("402 Payment required") was parked for ninety seconds and
then tried again on the next message, and the next. Code went to whichever
fast chat model came first; so did a page of HTML.

Here the request is read for what kind of work it is, each available model is
ranked for that kind of work, and what actually happened on this machine -
answered or not, how fast - moves a model up or down. A failure is sorted by
what it means: out of credit or refused a key stays out for hours; rate
limited waits a minute; a busy server a moment.

    task = classify(prompt, section)
    ranked = rank(candidates, task)      # best first, blocked ones dropped
    record_success(provider, model, ...) / record_failure(provider, model, status, message)
"""
from __future__ import annotations

import json
import os
import re
import threading
import time
from typing import Dict, Iterable, List, Optional, Tuple

TASKS = ("chat", "code", "reasoning", "writing", "design", "vision", "search")

TASK_LABEL = {
    "chat": "conversation", "code": "coding", "reasoning": "reasoning",
    "writing": "long writing", "design": "a designed page", "vision": "reading an image",
    "search": "web research",
    "voice": "a spoken reply",
}

# Words that only come up when code is the work.
_CODE = re.compile(
    r"```|\b(code|coding|function|bug|debug|stack ?trace|traceback|compile|refactor|"
    r"regex|endpoint|unit test|pytest|snippet)\b", re.I)
# A language or tool named is code only with something to do to it: "What
# changed in Python 3.14?" is a question about Python, not a program, and it
# went to a code model that answered in two lines.
_TECH = re.compile(
    r"\b(python|javascript|typescript|java|c\+\+|c#|rust|golang|sql|api|script|"
    r"html|css|react|node|django|flask|fastapi|docker|git)\b", re.I)
_CODE_ACTION = re.compile(
    r"\b(write|fix|implement|build|create|make|generate|convert|port|debug|review|"
    r"refactor|optimi[sz]e|error|exception|class|method|install|deploy)\b", re.I)
_REASONING = re.compile(
    r"\b(prove|proof|derive|solve|equation|calculate|compute|probability|integral|"
    r"step by step|reason|logic|puzzle|why does|how does .* work|compare|trade-?offs?|"
    r"analy[sz]e|optimi[sz]e|plan)\b|\d+\s*[\+\-\*/\^]\s*\d+", re.I)
_WRITING = re.compile(
    r"\b(write|draft|essay|article|story|poem|blog|letter|email|report|summar(y|ise|ize)|"
    r"rewrite|translate|script|speech|caption)\b", re.I)
_VISION = re.compile(r"\b(this|the attached|my) (image|photo|picture|screenshot)\b", re.I)


def classify(prompt: str, section: str = "chat", *, web: bool = False) -> str:
    """The kind of work a request is. The screen it came from counts first."""
    section = (section or "chat").lower()
    if section == "design":
        return "design"
    if section == "code":
        return "code"
    text = prompt or ""
    if _VISION.search(text):
        return "vision"
    if _CODE.search(text) or (_TECH.search(text) and _CODE_ACTION.search(text)):
        return "code"
    if web:
        # Looking something up: the answer is written from sources, and a
        # quick, careful writer serves it better than a slow reasoner.
        return "search"
    if _REASONING.search(text):
        return "reasoning"
    if web:
        return "search"
    if _WRITING.search(text) or len(text) > 600:
        return "writing"
    return "chat"


# Model-name shapes that are good at each kind of work, best first. Names
# drift, so these are patterns over each provider's live catalogue rather
# than fixed ids. Anything unmatched still ranks - after these.
PREFERENCES: Dict[str, Tuple[str, ...]] = {
    "code": (r"qwen.*coder", r"deepseek.*(coder|chat|v3)", r"codestral|devstral", r"gpt-oss-120b",
             r"claude.*(sonnet|opus)", r"gpt-(4\.1|5|4o)(?!-mini)", r"gemini-\d.*pro",
             r"llama.*(70b|405b)", r"qwen.*(32b|72b|235b)", r"gemini-\d.*flash", r"gpt-oss"),
    "reasoning": (r"deepseek.*(reasoner|r1)", r"gpt-oss-120b", r"\bo\d", r"claude.*(opus|sonnet)",
                  r"gemini-\d.*pro", r"qwen.*(qwq|235b|thinking)", r"gemini-\d.*flash(?!-lite)",
                  r"llama.*(70b|405b)", r"gpt-oss"),
    "design": (r"claude.*(sonnet|opus)", r"gemini-\d.*pro", r"gpt-(4\.1|5|4o)(?!-mini)",
               r"deepseek.*(chat|v3)", r"qwen.*coder", r"mistral.*large", r"gemini-\d.*flash(?!-lite)",
               r"nemotron.*(lightning|bolt)", r"gpt-oss-120b", r"llama.*(70b|405b)", r"qwen.*(32b|72b|235b)"),
    "writing": (r"claude", r"gemini-\d.*(pro|flash(?!-lite))", r"gpt-(4\.1|5|4o)", r"mistral-(large|medium)",
                r"gpt-oss-120b", r"llama.*(70b|405b)", r"deepseek.*(chat|v3)", r"qwen.*(32b|72b|235b)",
                r"gpt-oss"),
    "search": (r"gemini-\d.*flash(?!-lite)", r"gemini-\d.*pro", r"mistral.*large", r"nemotron.*(lightning|bolt)",
               r"gpt-oss-120b", r"llama.*(70b|405b)", r"deepseek.*chat", r"gpt-oss", r"claude", r"mistral"),
    "vision": (r"gemini", r"gpt-4o|gpt-4\.1|gpt-5", r"claude", r"llama.*(vision|scout|maverick)",
               r"qwen.*vl", r"pixtral"),
    # A spoken turn: the first word as soon as possible, so the fastest
    # serving providers and small models lead, and thinking models trail.
    "voice": (r"llama.*(8b|instant)", r"gemini-\d.*flash-lite", r"llama.*70b", r"nemotron.*(lightning|bolt)",
              r"gpt-oss-20b", r"mistral.*small", r"gemini-\d.*flash(?!-lite)", r"gpt-(4o|4\.1|5)-mini",
              r"claude.*haiku", r"gpt-oss-120b", r"qwen"),
    "chat": (r"gemini-\d.*flash(?!-lite)", r"llama.*70b", r"mistral.*large", r"nemotron.*(lightning|bolt)",
             r"gpt-oss-120b", r"deepseek.*chat", r"claude.*(haiku|sonnet)", r"gpt-(4o|4\.1|5)-mini",
             r"mistral", r"llama.*8b", r"gemini-\d.*flash-lite", r"qwen"),
}

# Never worth sending text work to.
_NOT_CHAT = re.compile(r"(embed|whisper|tts|audio|imagen|image|veo|guard|moderation|rerank|"
                       r"transcri|search-preview|realtime|computer-use|aqa|live|lyria|robotics|"
                       # speech voices, fill-in-the-middle autocomplete, agents
                       # that are not chat endpoints, and scoring/parsing models
                       r"orpheus|playai|(?<![a-z])fim(?![a-z])|deep-research|antigravity|detector|riva-translate|"
                       r"safety|reward|nemotron-parse|nvclip|calibration|(?<![a-z])ocr(?![a-z])|voxtral|whisper)", re.I)

# Models made for code: first choice for code, a poor one for a chat reply.
_CODE_ONLY = re.compile(r"(coder|codestral|devstral|mistral-code|north-mini-code|codegemma|starcoder)", re.I)

# How long each kind of failure keeps a model out.
COOLDOWN = {
    "billing": 6 * 3600,     # out of credit or quota: it will not come back this hour
    "auth": 24 * 3600,       # key refused: until the key changes
    "unsupported": 24 * 3600,  # this model id is not served here
    "rate": 60,              # asked to slow down
    "server": 90,            # provider trouble
    "timeout": 90,
    "empty": 90,
}

_BILLING = re.compile(r"payment|billing|quota|insufficient|credit|balance|exceeded your|plan", re.I)


def failure_kind(status: Optional[int], message: str = "") -> str:
    message = message or ""
    if status == 402 or _BILLING.search(message):
        return "billing"
    if status in (401, 403):
        return "auth"
    if status == 429:
        return "rate"
    if status in (400, 404, 405, 410, 422):
        return "unsupported"
    if status is None and "timed out" in message.lower():
        return "timeout"
    return "server"


def plain_reason(kind: str) -> str:
    return {
        "billing": "out of credit or quota on that account",
        "auth": "the saved key was refused",
        "unsupported": "that model is not available there",
        "rate": "rate limited for a moment",
        "server": "the provider had an error",
        "timeout": "it did not answer in time",
        "empty": "it answered with nothing",
        "refused": "its safety filter declined this prompt",
    }.get(kind, "it failed")


class _Health:
    __slots__ = ("ok", "failed", "blocked_until", "last_kind", "last_error",
                 "latency_ms", "first_token_ms", "tokens_per_sec", "updated")

    def __init__(self, data: Optional[dict] = None):
        data = data or {}
        self.ok = int(data.get("ok", 0))
        self.failed = int(data.get("failed", 0))
        self.blocked_until = float(data.get("blocked_until", 0))
        self.last_kind = data.get("last_kind", "")
        self.last_error = data.get("last_error", "")
        self.latency_ms = data.get("latency_ms")
        self.first_token_ms = data.get("first_token_ms")
        self.tokens_per_sec = data.get("tokens_per_sec")
        self.updated = float(data.get("updated", 0))

    def as_dict(self) -> dict:
        return {k: getattr(self, k) for k in self.__slots__}


_lock = threading.Lock()
_health: Dict[str, _Health] = {}
_loaded = False
_last_save = 0.0


def _path() -> str:
    try:
        from app.config import settings
        base = settings.DATA_DIR
    except Exception:  # noqa: BLE001 - tests without settings
        base = os.getcwd()
    return os.path.join(base, "route_health.json")


def _key(provider: str, model: str) -> str:
    return "%s/%s" % ((provider or "local").lower(), model)


def _load() -> None:
    global _loaded
    if _loaded:
        return
    _loaded = True
    try:
        with open(_path(), encoding="utf-8") as handle:
            for key, data in (json.load(handle) or {}).items():
                _health[key] = _Health(data)
    except (OSError, ValueError):
        pass


def _save(force: bool = False) -> None:
    global _last_save
    now = time.time()
    if not force and now - _last_save < 5:
        return
    _last_save = now
    try:
        path = _path()
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as handle:
            json.dump({k: v.as_dict() for k, v in _health.items()}, handle)
        os.replace(tmp, path)
    except OSError:
        pass


def _get(provider: str, model: str) -> _Health:
    _load()
    key = _key(provider, model)
    if key not in _health:
        _health[key] = _Health()
    return _health[key]


def _blend(old, new, weight: float = 0.3):
    if new is None:
        return old
    return round(new if old is None else old * (1 - weight) + new * weight, 1)


def record_success(provider: str, model: str, *, latency_ms: Optional[float] = None,
                   first_token_ms: Optional[float] = None,
                   tokens_per_sec: Optional[float] = None) -> None:
    with _lock:
        health = _get(provider, model)
        health.ok += 1
        health.blocked_until = 0
        health.last_kind = ""
        health.latency_ms = _blend(health.latency_ms, latency_ms)
        health.first_token_ms = _blend(health.first_token_ms, first_token_ms)
        health.tokens_per_sec = _blend(health.tokens_per_sec, tokens_per_sec)
        health.updated = time.time()
        _save()


def record_failure(provider: str, model: str, status: Optional[int] = None,
                   message: str = "", kind: Optional[str] = None,
                   retry_after: Optional[float] = None) -> str:
    kind = kind or failure_kind(status, message)
    wait = COOLDOWN.get(kind, 90)
    if kind == "rate" and retry_after:
        wait = max(5.0, min(float(retry_after), 600.0))
    with _lock:
        health = _get(provider, model)
        health.failed += 1
        health.last_kind = kind
        health.last_error = (message or "")[:200]
        health.blocked_until = time.time() + wait
        health.updated = time.time()
        _save(force=kind in ("billing", "auth"))
    return kind


def blocked(provider: str, model: str) -> Optional[str]:
    """Why this model is being kept out right now, or None."""
    with _lock:
        health = _get(provider, model)
        if health.blocked_until > time.time():
            return health.last_kind or "server"
    return None


def forget_provider(provider: str) -> None:
    """A new key was saved: what the old one was refused for no longer holds."""
    with _lock:
        _load()
        prefix = (provider or "").lower() + "/"
        for key, health in _health.items():
            if key.startswith(prefix):
                health.blocked_until = 0
                if not health.ok:
                    # Judged with the old key; the new one may have the quota.
                    health.failed, health.last_kind = 0, ""
        _save(force=True)


def usable_for_text(model: str) -> bool:
    return not _NOT_CHAT.search(model or "")


def _preference(model: str, task: str) -> int:
    for index, pattern in enumerate(PREFERENCES.get(task, ())):
        if re.search(pattern, model or "", re.I):
            return index
    return len(PREFERENCES.get(task, ())) + 1


def score(provider: str, model: str, task: str) -> float:
    """Lower is better: fit for the task first, then how it has actually done here."""
    health = _get(provider, model)
    value = _preference(model, task) * 10.0
    tried = health.ok + health.failed
    if tried:
        value += 15.0 * (health.failed / tried)       # unreliable here
    if not health.ok and health.failed and health.last_kind in ("billing", "unsupported"):
        # Never answered here, and the provider said this key has no quota for
        # it or does not serve it. Design Studio led with gemini-3.1-pro-preview
        # every session (a free key has no Pro quota: 3 tries, 3 refusals) and
        # every page started with a refusal before the fallback. Last until a
        # new key is saved (forget_provider).
        value += 1000.0
    if health.first_token_ms:
        value += min(health.first_token_ms / 1000.0, 10.0)  # slow to start
    if task == "chat" and health.tokens_per_sec:
        value -= min(health.tokens_per_sec / 50.0, 3.0)     # fast matters most for chat
    if task == "voice":
        # Speaking: time to the first word outweighs everything but fit.
        if health.first_token_ms:
            value += min(health.first_token_ms / 1000.0 * 3.0, 30.0)
        if health.tokens_per_sec:
            value -= min(health.tokens_per_sec / 25.0, 6.0)
        if re.search(r"(reason|thinking|r1\b|qwq|\bo\d)", model or "", re.I):
            value += 25.0                                   # thinks before it speaks
    if task not in ("code", "design") and _CODE_ONLY.search(model or ""):
        value += 30.0                                       # a code model answering a question
    if task in ("chat", "search", "writing", "vision", "voice"):
        # For a quick answer, newer is not better: newer Gemini Flash thinks
        # before every reply and cannot be told not to. What it has measured
        # here (first_token_ms, above) decides between equals instead.
        return value
    return value - _version(model) / 100.0                 # the newer of two equals


def _version(model: str) -> float:
    """The family version in a model id - 3.8 in gemini-3.8-flash - or 0."""
    found = re.search(r"-(\d+(?:\.\d+)?)(?=-|$)", (model or "").split("/")[-1])
    try:
        number = float(found.group(1)) if found else 0.0
        return number if number < 20 else 0.0   # 2508 is a date, not a version
    except ValueError:
        return 0.0


def rank(candidates: Iterable[dict], task: str) -> Tuple[List[dict], List[str]]:
    """Candidates best-first for the task, and a note for each one left out."""
    kept, skipped = [], []
    with _lock:
        _load()
    for candidate in candidates:
        provider, model = candidate.get("provider", ""), candidate.get("model", "")
        if not usable_for_text(model):
            continue
        reason = blocked(provider, model)
        if reason:
            skipped.append("%s/%s skipped: %s" % (provider, model, plain_reason(reason)))
            continue
        kept.append(candidate)
    kept.sort(key=lambda c: score(c.get("provider", ""), c.get("model", ""), task))
    # A provider that has never answered here and last said "no credit" or
    # "key refused" goes to the back once its cooldown has run out. It kept
    # its place and used up the few attempts a reply gets: Design tried
    # SambaNova and Cerebras (both without credit) and never reached Groq or
    # Mistral, which answer, then fell back to a small local model.
    dead = {p for p in {c.get("provider", "") for c in kept}
            if provider_status(p)["state"] in ("no_credit", "refused")}
    if dead:
        kept = [c for c in kept if c.get("provider") not in dead] + \
               [c for c in kept if c.get("provider") in dead]
    # The first attempts go to different providers: each one's best model, in
    # order, then the rest. Five Gemini models in a row all met the same rate
    # limit, and a reply only gets a few attempts.
    firsts, rest, seen = [], [], set()
    for c in (c for c in kept if c.get("provider") not in dead):
        if c.get("provider") in seen:
            rest.append(c)
        else:
            seen.add(c.get("provider"))
            firsts.append(c)
    return firsts + rest + [c for c in kept if c.get("provider") in dead], skipped


def provider_status(provider: str) -> dict:
    """One provider in plain words, from what actually happened here: working,
    out of credit, key refused, or not used yet. Nothing is assumed from the
    key being saved - a saved key said "active & ready" for an account with no
    credit left."""
    rows = [r for r in report() if r["provider"] == provider]
    tried = [r for r in rows if (r.get("ok") or 0) + (r.get("failed") or 0) > 0]
    worked = [r for r in tried if r.get("ok")]
    blocked = [r for r in rows if r.get("blocked_for_s")]
    failed_kinds = {r.get("last_kind") for r in tried if not r.get("ok")}
    # A refused key or an empty account holds for the whole provider, and the
    # latest word is what counts: OpenRouter said "Working" for a key that had
    # expired, because it had answered once before (found 2026-11-07), so it
    # kept its place at the front and used up the attempts a reply gets.
    latest = max(tried, key=lambda r: r.get("updated") or 0, default=None)
    if latest and latest.get("last_kind") == "auth":
        return {"provider": provider, "state": "refused", "words": "The key was refused. Save a new one.",
                "models_tried": len(tried), "blocked_models": len(blocked)}
    if latest and latest.get("last_kind") == "billing":
        return {"provider": provider, "state": "no_credit",
                "words": "Out of credit or quota on this account - add credit, or remove the key.",
                "models_tried": len(tried), "blocked_models": len(blocked)}
    if worked:
        answers = sum(r["ok"] for r in worked)
        best = min(worked, key=lambda r: r.get("first_token_ms") or 1e9)
        state = "working"
        words = "Answered here %d time%s." % (answers, "" if answers == 1 else "s")
        if best.get("first_token_ms"):
            words += " Fastest first word: %.1f s (%s)." % (best["first_token_ms"] / 1000.0, best["model"])
        if blocked:
            words += " %d model%s resting after a failure." % (len(blocked), "" if len(blocked) == 1 else "s")
    elif "auth" in failed_kinds:
        state, words = "refused", "The key was refused. Save a new one."
    elif "billing" in failed_kinds:
        state, words = "no_credit", "Out of credit or quota on this account - add credit, or remove the key."
    elif tried:
        state, words = "failing", "Tried here, has not answered yet (%s)." % (plain_reason(tried[0].get("last_kind")) or "it failed")
    else:
        state, words = "unused", "Key saved; not used yet."
    return {"provider": provider, "state": state, "words": words,
            "models_tried": len(tried), "blocked_models": len(blocked)}


def report() -> List[dict]:
    """Every model's record here, for Settings and the performance panel."""
    with _lock:
        _load()
        now = time.time()
        rows = []
        for key, health in sorted(_health.items()):
            provider, _, model = key.partition("/")
            rows.append({"provider": provider, "model": model, **health.as_dict(),
                         "blocked_for_s": max(0, round(health.blocked_until - now)),
                         "blocked_reason": plain_reason(health.last_kind) if health.blocked_until > now else ""})
        return rows
