"""The loop that makes it an agent rather than a chat box.

What shipped before did this: send the question, take the one reply, scan it
with two regular expressions for a create_file or a run_command, do whatever
matched, stop. The model never learned whether the file was written, whether
the command failed, or whether the test it just wrote passes. It got one
guess, and if the guess was wrong nothing corrected it. That is why it read as
question-and-answer with occasional file writing, and why no amount of
prompting or a better API key changed it: the shape was wrong, not the model.

This is the other shape:

    ask the model
        -> it asks for a tool
        -> run the tool
        -> give it the result
        -> ask again
    until it stops asking for tools, or the step limit is reached

Each turn the model sees everything that has happened, so it can read a file,
notice the function is not where it assumed, search for it, edit the right
place, run the tests, see one fail, and fix it. None of that is possible
without the arrow that goes back.

Two deliberate choices:

A plan comes first. For anything but a trivial request the model is asked to
say what it intends to do, and nothing is touched until a person agrees. Being
able to act is exactly why it should ask.

Tool calls are XML tags in ordinary text, not a provider's function-calling
API. Every model this app can reach - a small one in Ollama, a cloud model
behind somebody's key - can produce tags. Native tool calling would work for
some of them and quietly fail for the rest.
"""

from __future__ import annotations

import asyncio

import json
import logging
import re
import time
import contextvars
from typing import Any, AsyncIterator, Dict, List, Optional

from app.agent import checkpoints, safety
from app.agent import tools as toolbox

logger = logging.getLogger("agent.loop")

#: How many times round the loop before stopping. Increased to 48 for complex autonomous tasks.
MAX_STEPS = 48
#: Extended step budget for Full Software Factory mode.
FACTORY_MAX_STEPS = 120

FACTORY_DIRECTIVE = """

[SOFTWARE FACTORY AUTONOMY MODE]
You are running in full Software Factory mode (extended budget) for end-to-end engineering:
1. Explore first: call `list_files`, `repo_map`, `glob_files`, `grep_regex`, or `read_file` (use `start_line`/`end_line` for large files) before editing.
2. Track progress: maintain a live checklist with `update_todo` and update items to `in_progress` and `done` as you complete them.
3. Build complete, production-ready code (no TODO/mock stubs, clean architecture, proper validation & error handling, tests included). Use `scaffold_project` when starting a new app from scratch.
4. Verify thoroughly: run `diagnostics`, test suites (`run_command`), and/or `verify_app` to boot the server and check real responses before concluding.
5. For multi-module builds on large repositories, you can delegate subtasks via `delegate_subagent` or `parallel_subagents`."""

SYSTEM = """You are SMARAN.AI's coding agent, working inside a real folder on \
this machine. You can read and change files and run commands, and you see the \
result of everything you do.

Work like an engineer, not like a chat reply:

- Look before you change. Read the files you are about to edit. Do not assume \
what is in them.
- Make the change with a tool. Writing code into your message is not doing it; \
the person asked for the work, not a description of it.
- Check what you did. Run the tests, run the file, read it back. If something \
failed, the output will say so - fix it and try again.
- Fix the code, not the tests. Do not edit, weaken or delete a test to make it pass unless the person asked for that.
- Run tests the way they are written: files of plain `def test_...` functions with `assert` are pytest (`python -m pytest -q`), not unittest.
- If a step fails, do not repeat it unchanged. Read again, change the approach, or say what is blocking you.
- Stop when it is actually done, and say what you changed.

To use a tool, emit exactly this and nothing after it in that message:

<tool_call name="read_file">
<path>src/main.py</path>
</tool_call>

One tool per message. You will be given the result and can then continue.

%s

When the work is complete, reply normally with no tool call, and summarise \
what you changed and what you verified."""

def _project_view(workspace) -> str:
    """The folder's files, given with the task - as Claude Code and Codex do.

    Without it the model guessed at paths ("src/calc.py" for a calc.py at the
    root), spent turns on files that do not exist, and small models gave up.
    """
    try:
        listing = toolbox.list_files(workspace, "")
    except Exception:  # noqa: BLE001 - a view is a help, not a requirement
        return ""
    lines = listing.splitlines()
    shown = "\n".join(lines[:200])
    more = "\n... and %d more" % (len(lines) - 200) if len(lines) > 200 else ""
    return "\n\nFiles in the open folder (paths are relative to it):\n" + shown + more


NL = chr(10)

# A reply that announces work instead of finishing it.
_ANNOUNCED = re.compile(r"\b(let'?s|let me|i will|i'll|next,? i|now i)\b", re.I)
_FINISHED = re.compile(r"\b(all (the )?tests pass|tests? (now )?pass(es|ed)?|task is (done|complete)|"
                       r"(have|has) been fixed|is now fixed|i have (made|fixed|changed))\b", re.I)


#: Tools whose results are written by someone else - a web page, a document,
#: a connected service - and so can carry instructions aimed at the model.
_OUTSIDE_CONTENT = {"web_search", "use_integration", "browser_open", "browser_read", "browser_click",
                    "browser_type", "browser_scroll", "browser_back"}


_WORKSPACE_WORDS = re.compile(
    r"\b(file|files|folder|directory|repo|repository|project|workspace|code|codebase|"
    r"function|class|module|script|bug|error|fix|refactor|implement|build|compile|"
    r"run|test|tests|install|deploy|commit|branch|edit|change|update|create|write|"
    r"delete|rename|add|remove|debug|lint|package|dependency|readme|\.\w{1,5})\b",
    re.IGNORECASE,
)


def _specialist_note(instructions: str) -> str:
    """The instructions of the agent the person picked (@agent or the chosen
    custom agent). Code mode used to drop them: the agent was only a name."""
    text = str(instructions or "").strip()
    if not text:
        return ""
    return ("\n\nThe person chose a specialist for this task. Work as it says, "
            "within every rule above:\n<specialist_instructions>\n%s\n</specialist_instructions>"
            % text[:12000])


def run_stats(usage: Dict[str, Any], started: float, now: Optional[float] = None) -> Dict[str, Any]:
    """The numbers chat shows under a reply, for a Code mode run.

    Speed is tokens written per second of writing (not of the whole run, which
    includes reading files and running commands). First token is from the
    start of the run to the first word streamed back; a cloud reply is not
    streamed here, so it has none and shows as missing rather than guessed."""
    now = time.monotonic() if now is None else now
    out: Dict[str, Any] = {"execution_time_sec": round(now - started, 2),
                           "response_time_ms": round((now - started) * 1000, 1)}
    completion = int(usage.get("completion_tokens") or 0)
    prompt = int(usage.get("prompt_tokens") or 0)
    if completion:
        out["token_count"] = completion
        out["prompt_tokens"] = prompt
        out["total_tokens"] = prompt + completion
        writing = float(usage.get("writing_sec") or 0)
        if writing > 0:
            out["tokens_per_sec"] = round(completion / writing, 1)
        out["tokens_estimated"] = bool(usage.get("estimated"))
    first = usage.get("first_token_at")
    if first is not None:
        out["first_token_ms"] = round((first - started) * 1000, 1)
    out["model_calls"] = int(usage.get("calls") or 0)
    return out


def _asks_for_workspace_work(task: str) -> bool:
    """Whether the request is about the project, so answering without
    touching it is worth pointing out. A plain question ("what is 2+2",
    "reply PONG") answered directly is the right result, and the note that
    SMARAN Code "did not read, change or run anything" read as a failure."""
    return bool(_WORKSPACE_WORDS.search(task or ""))


def _integration_reads_only(call: Dict[str, Any]) -> bool:
    from app.agent import integrations
    args = call.get("arguments") or {}
    return integrations.is_read_only(args.get("source", ""), args.get("tool", ""))


def _decision(value) -> tuple:
    """(approved, note) from whatever the approver returned.

    A bool, {"approve", "note"}, or (approved, note). A tuple read as a plain
    truth value is always "yes" - (False, "no") included - so each shape is
    taken apart explicitly: a refusal must never become an approval.
    """
    if isinstance(value, dict):
        return bool(value.get("approve")), str(value.get("note") or "").strip()[:2000]
    if isinstance(value, (tuple, list)):
        approved = bool(value[0]) if len(value) > 0 else False
        note = str(value[1] or "").strip()[:2000] if len(value) > 1 else ""
        return approved, note
    return bool(value), ""


def _git_rules() -> str:
    try:
        from app.agent import git_policy
        return git_policy.describe()
    except Exception:  # preferences unreadable: the enforcement still applies
        return ""


PLAN_SYSTEM = """You are SMARAN.AI's coding agent. Before doing anything, say \
what you intend to do.

Give a short numbered plan: which files you will read, what you will change, \
and how you will check it worked. Name real files where you can. Do not write \
the code yet and do not use any tools - this is the plan the person will agree \
to or correct.

Keep it under ten lines."""


_TOOL_CALL = re.compile(
    r"<tool_call\s+name=[\"']([a-z_]+)[\"']\s*>(.*?)</tool_call>",
    re.IGNORECASE | re.DOTALL,
)
_ARGUMENT = re.compile(r"<([a-z_]+)>(.*?)</\1>", re.IGNORECASE | re.DOTALL)


_UNCLOSED_CALL = re.compile(
    r"<tool_call\s+name=[\"']([a-z_]+)[\"']\s*>(.*)$",
    re.IGNORECASE | re.DOTALL,
)


def _build_parsed_call(name: str, body: str, raw: str) -> Dict:
    arguments = {key.lower(): value for key, value in _ARGUMENT.findall(body)}
    for key in list(arguments):
        arguments[key] = _unescape_xml(_unwrap_cdata(arguments[key]))
        if key in _EXACT_ARGUMENTS:
            # Code: indentation is meaning. Only the line breaks the model put
            # around the tag are layout. Stripping all whitespace here moved an
            # edit's first line to column zero and broke Python indentation.
            arguments[key] = _trim_newlines(_real_line_breaks(arguments[key]))
        else:
            arguments[key] = arguments[key].strip()
    return {"name": name.lower(), "arguments": arguments, "raw": raw}


def parse_tool_call(text: str) -> Optional[Dict]:
    """The first tool call in a reply, or None if it is just talking.

    Small local models often stop before writing </tool_call>. A call that is
    otherwise complete - every argument tag closed - is taken as meant, rather
    than ending the run with the raw tag printed as the answer.
    """
    match = _TOOL_CALL.search(text or "")
    if not match:
        match = _UNCLOSED_CALL.search(text or "")
        if not match or not _ARGUMENT.search(match.group(2)):
            return _attribute_call(text or "")
    return _build_parsed_call(match.group(1), match.group(2), match.group(0))


def parse_tool_calls(text: str, limit: int = 4) -> List[Dict]:
    """Extract up to ``limit`` complete tool calls in one assistant message."""
    raw_text = text or ""
    matches = list(_TOOL_CALL.finditer(raw_text))
    if matches:
        return [_build_parsed_call(m.group(1), m.group(2), m.group(0)) for m in matches[:limit]]
    single = parse_tool_call(raw_text)
    return [single] if single is not None else []


#: Arguments that are code or structured JSON, where whitespace/formatting must survive.
_EXACT_ARGUMENTS = {"content", "find", "replace", "edits", "code", "todos", "tasks"}

#: <integrations/> or <integrations></integrations> - a tool with no arguments.
_BARE_TAG = re.compile(r"<([a-z_]+)\s*(?:/>|>\s*</\1\s*>)", re.IGNORECASE)
_ATTR_TAG = re.compile(r"<([a-z_]+)((?:\s+[a-z_]+\s*=\s*(?:\"[^\"]*\"|'[^']*'))+)\s*/?>", re.IGNORECASE)
_ATTR = re.compile(r"([a-z_]+)\s*=\s*(?:\"([^\"]*)\"|'([^']*)')", re.IGNORECASE)


# A written-out line break used as layout: backslash-n followed by
# indentation, another one, or the end of the value.
_ESCAPED_BREAK = re.compile(r"(?:\\r)?\\n(?=[ \t]|\\n|\\r|$)")


def _real_line_breaks(value: str) -> str:
    """Small models write the code for an edit as one line with backslash-n in it.

    Taken literally, a function header, backslash-n and its indented docstring
    went into the file as one line with a backslash in it and broke the module.
    Only a value with no real line break of its own is touched, and only
    escapes used as layout - so a one-line print("a" backslash-n "b") in real
    code is left alone.
    """
    if chr(10) in value or not _ESCAPED_BREAK.search(value):
        return value
    return _ESCAPED_BREAK.sub(chr(10), value)


_CDATA = re.compile(r"^\s*<!\[CDATA\[(.*)\]\]>\s*$", re.DOTALL)


def _unwrap_cdata(value: str) -> str:
    """<![CDATA[...]]> is XML's wrapper for text with < and & in it, which
    Gemini puts round code in a tag. It is not part of the file: written as
    it came, every file began with "<![CDATA[" and package.json was not JSON
    (found 2026-11-07)."""
    match = _CDATA.match(value)
    return match.group(1) if match else value


_ENTITY = re.compile(r"&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-fA-F]+);")


def _unescape_xml(value: str) -> str:
    """Text a model XML-escaped because it sat inside a tag.

    Asked for an index.html, qwen2.5-coder wrote "&lt;!DOCTYPE html&gt;" into
    the tag, and the file was saved like that - every HTML, JSX or XML file
    the agent made was broken (found 2026-11-21). Decoded only when nothing
    in the value is a real "<": then all of it was escaped on purpose. A file
    that has real tags and also shows "&lt;" to its reader is left alone.
    """
    if "<" in value or not _ENTITY.search(value):
        return value
    import html
    return html.unescape(value)


def _trim_newlines(value: str) -> str:
    if value.startswith("\r\n"):
        value = value[2:]
    elif value.startswith("\n"):
        value = value[1:]
    if value.endswith("\r\n"):
        value = value[:-2]
    elif value.endswith("\n"):
        value = value[:-1]
    return value


def _attribute_call(text: str) -> Optional[Dict]:
    """A call written as <write_file path="a.txt" content="hi">.

    Small models sometimes use the tool's name as the tag and its arguments as
    attributes. Only a real tool name counts, so ordinary HTML in an answer is
    not mistaken for a call.
    """
    for match in _ATTR_TAG.finditer(text):
        name = match.group(1).lower()
        if name not in toolbox.TOOLS:
            continue
        # findall gives (name, double-quoted value, single-quoted value).
        arguments = {key.lower(): _unescape_xml(double or single)
                     for key, double, single in _ATTR.findall(match.group(2))}
        return {"name": name, "arguments": arguments, "raw": match.group(0)}
    # <integrations/> or <integrations></integrations>: a tool that needs no
    # arguments, written as a bare tag. The free default model does this, and
    # the run ended with "did not use its tools" (seen in real runs).
    for match in _BARE_TAG.finditer(text):
        name = match.group(1).lower()
        entry = toolbox.TOOLS.get(name)
        if entry and all(a in ("path", "arguments") for a in entry[1]):
            return {"name": name, "arguments": {}, "raw": match.group(0)}
    return None


# Which model answered the last turn of this run - per task, so runs side by
# side do not mix - for the run's measurements ("AI model: -" otherwise).
_ANSWERED_BY: "contextvars.ContextVar[str]" = contextvars.ContextVar("smaran_agent_model", default="")


#: How long one cloud model may take before the next is asked instead.
BEST_CLOUD_WAIT = 60
QUICK_REFUSAL_S = 5            # a refusal this fast is not an attempt that cost anything
QUICK_REFUSALS_LOOKED_AT = 12  # how far down the list a reply may go


async def _ask_best_cloud(messages: List[Dict], task: str = "code",
                          wait: float = 0, tries: int = 4) -> Optional[str]:
    """One turn from the best cloud model for code that answers, or None when
    no cloud model is set up or none answers (the caller then goes local).

    `wait` (seconds per model, default BEST_CLOUD_WAIT) and `tries` let a
    person-facing caller (Pages' Ask AI) move on sooner: after busy models
    were marked failed, slow free ones came first and one answer took minutes."""
    import time as _time

    from app import model_router
    from app.agent import models as backends
    from app.main import _auto_cloud_candidates

    try:
        routes = await _auto_cloud_candidates(task)
    except Exception:  # noqa: BLE001 - no cloud: the local model answers
        return None
    ranked, _skipped = model_router.rank(routes, task)
    # `tries` counts the attempts that cost time. A model that says no at once
    # - retired (404), key expired (401), busy (503) - does not use one up:
    # Code tried four, three of which refused in a second, and the fourth
    # (which answers, slowly) timed out - so it never got an answer and wrote
    # no files, while chat answered with the same keys (found 2026-11-07).
    slow_left = tries
    dead_providers: set[str] = set()
    for route in ranked[:max(tries, QUICK_REFUSALS_LOOKED_AT)]:
        if slow_left <= 0:
            break
        prov = route["provider"]
        if prov in dead_providers:
            continue
        began = _time.time()
        try:
            # Each one may take 300 s on its own (models.TIMEOUT), and the
            # next is only tried after: a scheduled "Reply READY" took 233 s
            # waiting on one slow provider. Past this, the next one is asked.
            reply = await asyncio.wait_for(
                backends.complete(messages, route["model"], prov, route["api_key"], attempts=1,
                                  **({"guard": False} if task == "code" else {})),
                timeout=wait or BEST_CLOUD_WAIT)
        except asyncio.TimeoutError:
            model_router.record_failure(prov, route["model"], None,
                                        "no answer within %d s" % (wait or BEST_CLOUD_WAIT))
            slow_left -= 1
            continue
        except Exception as exc:  # noqa: BLE001 - the next one may answer
            kind = model_router.record_failure(prov, route["model"], getattr(exc, "status", None), str(exc))
            if kind in ("billing", "auth"):
                dead_providers.add(prov)
            elif _time.time() - began > QUICK_REFUSAL_S:
                slow_left -= 1
            continue
        model_router.record_success(prov, route["model"], latency_ms=(_time.time() - began) * 1000)
        _ANSWERED_BY.set("%s · %s" % (prov, route["model"]))
        return reply
    return None



_CODE_MODELS = re.compile(r"coder|codestral|codegemma|starcoder|codellama|devstral", re.I)


def _code_model(installed: List[str]) -> str:
    """The best installed local model made for code that fits the video card
    (largest first), or ''."""
    try:
        from app.utils import free_vram_gb
        vram = float(free_vram_gb() or 0)
    except Exception:  # noqa: BLE001
        vram = 0.0

    def size_b(name: str) -> float:
        m = re.search(r"(\d+(?:\.\d+)?)b\b", name.lower())
        return float(m.group(1)) if m else 0.0

    # Roughly 0.65 GB per billion parameters at 4-bit, plus room for context.
    fits = [n for n in installed if _CODE_MODELS.search(n) and "embed" not in n.lower()
            and (not size_b(n) or size_b(n) * 0.65 + 0.8 <= max(vram, 6.0))]
    return max(fits, key=size_b) if fits else ""


async def _ask_model(messages: List[Dict], model: str = "",
                     provider: str = "", api_key: str = "", quick: bool = False) -> str:
    """One turn from whichever model the agent has been given.

    A local model is fine for small edits and is measurably not fine for real
    work: a three billion parameter model here wrote one file and then said it
    had written two. So the agent takes a provider and a key when there is
    one, and falls back to whatever is installed when there is not.
    """
    from app.agent import models as backends

    chosen = model
    if not provider and not chosen:
        # Auto: the best working cloud model for code, as chat does
        # (app.model_router) - Auto here used to mean "local only", and on a
        # 6 GB card that was a 7B model that wrote fizz.py, ran it, and then
        # told the person to create and run fizz.py themselves.
        reply = await _ask_best_cloud(messages)
        if reply is not None:
            return reply
        from app.main import _auto_cloud_candidates, _auto_route_model, _installed_ollama_models

        # Chosen from the task (the first thing the person asked), not from
        # the latest message: mid-run that is a file listing or command output,
        # so each step picked a different model and a 6 GB card swapped them
        # in and out - 11-23 s of loading per step (measured 2026-11-23).
        task_text = next((m.get("content", "") for m in messages if m.get("role") == "user"), "")
        installed = _installed_ollama_models()
        chosen = _auto_route_model(str(task_text or messages[-1].get("content", ""))[:4000], installed)
        # This is the coding agent: a model made for code, when one is
        # installed, beat the general pick on the same task - qwen2.5-coder 7B
        # wrote a working dupes.py in 79 s, gemma4 12B a working one in 248 s
        # (RTX 2060 6 GB, 2026-11-23). It reads prompts 3x faster and fits the card.
        coder = _code_model(installed)
        if coder:
            chosen = coder
        # A local model works each step without a hidden thinking pass: on this
        # laptop gemma4 took 143 s for a one-line function with it, 101 s without.
        quick = True
        if not chosen:
            try:
                has_cloud = bool(await _auto_cloud_candidates("code"))
            except Exception:  # noqa: BLE001
                has_cloud = False
            if has_cloud:
                # Said as it was: a dot's first check-in showed "no cloud model
                # was given" while two cloud keys were set and simply busy.
                raise RuntimeError(
                    "None of your cloud models answered just now - they may be busy or "
                    "rate-limited. It will be tried again; no local model is installed "
                    "to answer in the meantime.")
            raise RuntimeError(
                "No local model is installed that can answer, and no cloud "
                "model was given. Install one from the Model Catalog, or pass "
                "a provider and key.")

    _ANSWERED_BY.set("%s · %s" % (provider, chosen) if provider else "this computer · %s" % chosen)
    # quick: no hidden "thinking" pass on a local thinking model - a deck edit
    # plan took minutes reasoning before it wrote a word (2026-11-22).
    return await backends.complete(messages, chosen, provider, api_key, guard=False, quick=quick)


_TOOL_FAIL_RX = re.compile(
    r"(?:^|\n)(?:exit code [1-9]|TESTS:\s*(?:FAIL|ERROR)|Found diagnostic issues|"
    r"Edit #\d+ failed|Multi-edit failed|[A-Za-z_ ]+failed:|Error:|Command timed out|BLOCKED:)",
    re.I,
)


def _scan_touched_security(workspace, paths: List[str]) -> List[Dict[str, Any]]:
    """Run static security scan on workspace files modified during this run."""
    findings: List[Dict[str, Any]] = []
    try:
        from app.plugins.strix_security import _scan_text
    except Exception:  # noqa: BLE001
        return findings
    seen = set()
    for rel in paths:
        if not rel or rel in seen:
            continue
        seen.add(rel)
        try:
            target = workspace.resolve(rel)
            if not target.is_file() or target.stat().st_size > 300_000:
                continue
            text = target.read_text(encoding="utf-8", errors="ignore")
            for item in _scan_text(text):
                if item.get("severity") in ("critical", "high"):
                    findings.append({**item, "file": rel})
        except Exception:  # noqa: BLE001
            continue
    return findings


async def _ask_role(
    messages: List[Dict],
    role: str = "executor",
    model: str = "",
    provider: str = "",
    api_key: str = "",
    planner_model: str = "",
    planner_provider: str = "",
) -> str:
    """Route a turn by cognitive role: planner/reviewer prefer reasoning models, executor uses code."""
    if role in ("planner", "reviewer"):
        if planner_model:
            return await _ask_model(messages, planner_model, planner_provider or provider, api_key)
        if not provider and not model:
            reply = await _ask_best_cloud(messages, task="reasoning")
            if reply is not None:
                return reply
    return await _ask_model(messages, model, provider, api_key)


async def plan(task: str, model: str = "", provider: str = "",
               api_key: str = "") -> str:
    """What the agent intends to do, before it does anything."""
    return await _ask_role(
        [{"role": "system", "content": PLAN_SYSTEM},
         {"role": "user", "content": task}],
        role="planner", model=model, provider=provider, api_key=api_key,
    )


def _compact_messages(
    messages: List[Dict],
    keep_recent: int = 12,
    max_chars: int = 90_000,
    todos: Optional[List[Dict[str, str]]] = None,
    touched_files: Optional[List[str]] = None,
) -> tuple[List[Dict], int]:
    """Compress older middle tool exchanges when history grows past ``max_chars``."""
    before_chars = sum(len(str(m.get("content") or "")) for m in messages)
    if before_chars <= max_chars or len(messages) <= 2 + keep_recent:
        return messages, 0

    head = messages[:2]
    middle = messages[2:-keep_recent]
    tail = messages[-keep_recent:]

    digests: List[str] = []
    for msg in middle:
        role = msg.get("role", "user")
        first_line = str(msg.get("content") or "").strip().splitlines()
        snippet = (first_line[0][:140] if first_line else "")
        if snippet:
            digests.append(f"- [{role}] {snippet}")

    summary_lines = ["[COMPACTED RUN STATE — earlier conversation compressed to fit context cleanly]"]
    if touched_files:
        summary_lines.append("Files touched so far: " + ", ".join(touched_files[-25:]))
    if todos:
        done_n = sum(1 for t in todos if t.get("status") == "done")
        todo_str = "; ".join(f"{t.get('id')}. {t.get('title')} ({t.get('status')})" for t in todos[:20])
        summary_lines.append(f"Checklist ({done_n}/{len(todos)} done): {todo_str}")
    if digests:
        summary_lines.append("Earlier steps digest:\n" + "\n".join(digests[-24:]))

    compacted = head + [{"role": "user", "content": "\n".join(summary_lines)}] + tail
    after_chars = sum(len(str(m.get("content") or "")) for m in compacted)
    return compacted, max(0, before_chars - after_chars)


async def run(task: str, model: str = "",
              history: Optional[List[Dict]] = None,
              provider: str = "", api_key: str = "",
              root: str = "",
              approve=None,
              mode: Optional[str] = None,
              run_id: str = "",
              max_steps: Optional[int] = None,
              tools=None,
              autonomy_level: str = "standard",
              dual_model: Optional[bool] = None,
              planner_model: str = "",
              planner_provider: str = "",
              instructions: str = "") -> AsyncIterator[Dict]:
    """Carry out a task, reporting each step as it happens.

    Yields dicts the caller can show: 'message' when the agent says something,
    'plan' / 'replan' for Architect planning and 2-strike hand-back, 'tool_call',
    'tool_result', 'todo', 'steered', 'compacted', 'security_review', 'done', or 'error'.
    """
    from app import agent_steer
    from app.agent import models as agent_models

    # What the run's model calls cost, for the reply's stats (speed, tokens).
    usage = agent_models.new_usage()
    agent_models.USAGE.set(usage)
    run_started = time.monotonic()

    allowed = frozenset(tools) if tools is not None else None
    try:
        workspace = toolbox.workspace_for(root)
    except toolbox.ToolError as exc:
        yield {"type": "error", "message": str(exc)}
        return

    autonomy = (autonomy_level or "standard").strip().lower()
    step_budget = int(max_steps) if max_steps is not None else (
        FACTORY_MAX_STEPS if autonomy == "factory" else MAX_STEPS
    )

    prefs = safety.load()
    allowlist = prefs.get("allowlist", [])
    redact_secrets = prefs.get("redact_secrets", True)

    yield {"type": "workspace", "root": str(workspace.root)}

    # Hermes parity: Cross-session memory and learned skill injection
    learning_context = ""
    try:
        from app.agent.memory import get_memory
        from app.agent.skill_creator import get_skill_creator
        mem = get_memory()
        user_model = mem.get_user_model()
        # get_skills_prompt did not exist: this raised inside the try below,
        # so learned skills never reached the agent at all.
        skill_context = get_skill_creator().get_skills_prompt_context(task)
        past_memories = mem.search(task, limit=3)
        ctx = []
        if user_model:
            ctx.append("User Preferences & Patterns:\n" + "\n".join(f"- {k}: {v}" for k, v in user_model.items()))
        if past_memories:
            ctx.append("Relevant Past Context:\n" + "\n".join(f"- {m.get('content', '')}" for m in past_memories))
        if skill_context:
            ctx.append(skill_context)
        if ctx:
            learning_context = "\n\n" + "\n\n".join(ctx)
    except Exception as exc:
        logger.debug("Memory retrieval skipped: %s", exc)

    factory_note = FACTORY_DIRECTIVE if autonomy == "factory" else ""
    use_dual = bool(dual_model)
    messages: List[Dict] = [
        {"role": "system", "content": (SYSTEM % toolbox.describe_tools(allowed)) + factory_note + "\n\n" + _git_rules() + learning_context
         + _specialist_note(instructions)},
    ]
    messages.extend(history or [])
    messages.append({"role": "user", "content": task + _project_view(workspace)})

    performed: List[str] = []
    tool_trace: List[Dict[str, Any]] = []
    touched_files: List[str] = []
    repairs = 0
    nudges = 0
    verify_nudges = 0
    replan_count = 0
    consecutive_failures = 0
    edited_since_verify = False
    security_checked_since_edit = False
    repeats: Dict[str, int] = {}
    event_step = 0
    checkpoint_emitted = bool(run_id and checkpoints.changes(run_id)["exists"])
    run_state: Dict[str, Any] = {"todos": None}

    cp_token = checkpoints.ACTIVE_RUN_ID.set(run_id or "")
    sub_token = toolbox._SUBAGENT_CTX.set({
        "model": model,
        "provider": provider,
        "api_key": api_key,
        "depth": 0,
        "parent_id": run_id or "root",
        "allowed": allowed,
    })
    state_token = toolbox._RUN_STATE.set(run_state)

    try:
        if use_dual and task.strip():
            try:
                arch_prompt = [
                    {"role": "system", "content": PLAN_SYSTEM + "\nProduce a crisp file-by-file engineering architecture and test plan. Do NOT invoke tools."},
                    {"role": "user", "content": task + _project_view(workspace)},
                ]
                arch_plan = (await _ask_role(
                    arch_prompt, role="planner", model=model, provider=provider,
                    api_key=api_key, planner_model=planner_model, planner_provider=planner_provider,
                ) or "").strip()
                if arch_plan:
                    yield {"type": "plan", "plan": arch_plan[:4000], "model": _ANSWERED_BY.get()}
                    messages.append({
                        "role": "user",
                        "content": f"[ARCHITECT PLAN — follow this architecture and verify edge cases]\n{arch_plan[:4000]}",
                    })
            except Exception as exc:  # noqa: BLE001 - non-fatal: executor proceeds
                logger.debug("Dual-model architect pass skipped: %s", exc)

        for turn in range(1, step_budget + 1):
            if run_id and agent_steer.is_cancelled(run_id):
                yield {"type": "error", "message": "Stopped by the user."}
                return

            notes = (agent_steer.take_for_run(run_id) if run_id else []) + agent_steer.take("code")
            if notes:
                yield {"type": "steered", "notes": notes}
                messages.append({"role": "user", "content": "\n".join(agent_steer.as_history(notes))})

            compacted_msgs, saved_chars = _compact_messages(
                messages,
                todos=run_state.get("todos"),
                touched_files=touched_files,
            )
            if saved_chars > 0:
                messages = compacted_msgs
                yield {"type": "compacted", "saved_chars": saved_chars}

            try:
                reply = await _ask_role(
                    messages, role="executor", model=model, provider=provider,
                    api_key=api_key, planner_model=planner_model, planner_provider=planner_provider,
                )
            except Exception as exc:  # noqa: BLE001 - reported, not swallowed
                yield {"type": "error", "message": str(exc)}
                return

            if run_id and agent_steer.is_cancelled(run_id):
                yield {"type": "error", "message": "Stopped by the user."}
                return

            calls = parse_tool_calls(reply, limit=4)

            if not calls and "<tool_call" in (reply or "") and repairs < 3:
                repairs += 1
                messages.append({"role": "assistant", "content": reply})
                messages.append({"role": "user", "content": (
                    "That tool call could not be read. Use exactly this shape, with every tag closed:\n"
                    '<tool_call name="read_file">\n<path>calc.py</path>\n</tool_call>')})
                continue

            if not calls and nudges < 2 and _ANNOUNCED.search(reply or "") and not _FINISHED.search(reply or ""):
                nudges += 1
                yield {"type": "message", "text": reply}
                messages.append({"role": "assistant", "content": reply})
                messages.append({"role": "user", "content": (
                    "You described the next step but did not do it. Nothing in a code block is run, "
                    "and file contents you have not read with a tool are guesses. Do the step now, "
                    "with a tool call in exactly this shape and nothing after it:" + NL + NL +
                    '<tool_call name="read_file">' + NL + "<path>path/to/file.py</path>" + NL + "</tool_call>" + NL + NL +
                    "If the whole task is already finished and checked, say so and summarise.")})
                continue

            if not calls and autonomy == "factory" and touched_files and not security_checked_since_edit:
                security_checked_since_edit = True
                sec_findings = _scan_touched_security(workspace, touched_files)
                crit_sec = [f for f in sec_findings if f.get("severity") == "critical"]
                yield {
                    "type": "security_review",
                    "findings": sec_findings[:20],
                    "passed": not crit_sec,
                }
                if crit_sec and verify_nudges < 2:
                    verify_nudges += 1
                    issue_lines = "\n".join(
                        f"- {f.get('file')}:{f.get('line', '?')} [{f.get('rule')}]: {f.get('explanation', '')}"
                        for f in crit_sec[:6]
                    )
                    messages.append({"role": "assistant", "content": reply})
                    messages.append({
                        "role": "user",
                        "content": f"Security review found critical vulnerabilities in your changes:\n{issue_lines}\nFix these issues, then run `diagnostics` and your tests.",
                    })
                    continue

            if (
                not calls
                and autonomy == "factory"
                and edited_since_verify
                and verify_nudges < 2
                and (allowed is None or any(t in allowed for t in ("diagnostics", "verify_app", "run_command")))
            ):
                verify_nudges += 1
                messages.append({"role": "assistant", "content": reply})
                messages.append({"role": "user", "content": (
                    "Before finishing in Software Factory mode, run `diagnostics` and your project tests "
                    "(`run_command` or `verify_app`) to verify your latest changes pass cleanly.")})
                continue

            if not calls:
                yield {"type": "message", "text": reply}

                try:
                    from app.agent.memory import get_memory
                    from app.agent.skill_creator import get_skill_creator
                    mem = get_memory()
                    creator = get_skill_creator()

                    skill_candidate = creator.extract_skill_from_session(
                        task=task, steps_taken=turn, tools_used=performed,
                        summary=reply[:300], tool_trace=tool_trace,
                    )
                    if skill_candidate:
                        skill = creator.create_skill(
                            name=skill_candidate["name"],
                            description=skill_candidate["description"],
                            steps=skill_candidate["steps"],
                            triggers=skill_candidate["triggers"],
                            tags=skill_candidate.get("tags"),
                            draft=True,
                        )
                        yield {
                            "type": "skill_created",
                            "name": skill_candidate["name"],
                            "path": getattr(skill, "filepath", "") or "",
                            "description": skill_candidate["description"]
                        }

                    mem.save_learning(
                        session_id=f"step_{turn}",
                        content=f"Task: {task}\nSummary: {reply[:400]}\nTools: {', '.join(performed)}",
                        category="session_summary"
                    )
                except Exception as exc:
                    logger.debug("Post-task learning loop skipped: %s", exc)

                if not performed and _asks_for_workspace_work(task):
                    yield {"type": "message", "text": (
                        "Note: SMARAN Code did not read, change or run anything - the model answered "
                        "without using its tools. Try again, or choose a stronger model.")}
                yield {"type": "done", "steps": turn, "tools_used": performed, "model": _ANSWERED_BY.get(),
                       **run_stats(usage, run_started)}
                return

            first_raw = calls[0]["raw"]
            spoken = reply[:reply.index(first_raw)].strip() if first_raw and first_raw in reply else ""
            if spoken:
                yield {"type": "message", "text": spoken}

            batch_feedback: List[str] = []
            for call in calls:
                if run_id and agent_steer.is_cancelled(run_id):
                    yield {"type": "error", "message": "Stopped by the user."}
                    return

                event_step += 1
                step = event_step
                yield {"type": "tool_call", "name": call["name"],
                       "arguments": call["arguments"], "step": step}

                declined = False
                refused = ""
                note = ""
                if allowed is not None and call["name"] not in allowed:
                    refused = "this agent is not allowed to use %s (its tools: %s)" % (
                        call["name"], ", ".join(t for t in toolbox.TOOLS if t in allowed))
                    yield {"type": "approval", "step": step, "approved": False, "reason": refused}
                elif mode is not None:
                    current_mode, current_allow = mode, allowlist
                    if mode == "live":
                        live = safety.load()
                        current_mode, current_allow = live["approval_mode"], live["allowlist"]
                    if call["name"] == "use_integration":
                        verdict = await asyncio.to_thread(safety.decide, call["name"], call["arguments"],
                                                          current_mode, current_allow)
                    else:
                        verdict = safety.decide(call["name"], call["arguments"], current_mode, current_allow)
                    if current_mode == "smart" and verdict["verdict"] == "allow" and call["name"] in safety.FILE_CHANGES:
                        caution = await asyncio.to_thread(safety.jev_caution, call["name"], call["arguments"], task)
                        if caution:
                            verdict = {"verdict": "ask", "reason": caution}
                    if verdict["verdict"] == "refuse":
                        refused = verdict["reason"]
                        safety.record_audit(run_id, step, call["name"], "refuse", refused, approved=False)
                        yield {"type": "approval", "step": step, "approved": False, "reason": refused}
                    elif verdict["verdict"] == "ask":
                        reason = verdict["reason"]
                        if performed and performed[-1] in _OUTSIDE_CONTENT:
                            reason += (" Warning: this was asked for straight after reading outside content (%s). "
                                       "If you did not ask for it, it may be text in that content steering the "
                                       "model - decline it." % performed[-1])
                        yield {"type": "approval_needed", "name": call["name"], "arguments": call["arguments"],
                               "step": step, "reason": reason}
                        decision = await approve(step, call["name"], call["arguments"]) if approve is not None else False
                        approved, note = _decision(decision)
                        declined = not approved
                        safety.record_audit(run_id, step, call["name"], "ask", reason, approved=approved, note=note)
                        yield {"type": "approval", "step": step, "approved": approved, "note": note}
                elif approve is None and call["name"] == "use_integration" and not await asyncio.to_thread(
                        _integration_reads_only, call):
                    refused = "it may change or send something, and there is no one to approve it"
                    yield {"type": "approval", "step": step, "approved": False, "reason": refused}
                elif approve is not None and call["name"] in toolbox.MUTATING:
                    yield {"type": "approval_needed", "name": call["name"],
                           "arguments": call["arguments"], "step": step}
                    approved, note = _decision(await approve(step, call["name"], call["arguments"]))
                    declined = not approved
                    yield {"type": "approval", "step": step, "approved": approved, "note": note}

                if refused:
                    result = "Refused, and it will be refused however it is asked: %s" % refused
                elif declined and note:
                    result = ("The person declined this action, so it was not carried out, "
                              "and told you instead:\n%s\nDo what they said." % note)
                elif declined:
                    result = ("The person declined this action, so it was not carried out. "
                              "Do not repeat it; choose another approach or ask what they want.")
                    if note:
                        result += " They said: " + note
                else:
                    if run_id and call["name"] in safety.FILE_CHANGES and call["arguments"].get("path"):
                        try:
                            target = workspace.resolve(str(call["arguments"].get("path", "")))
                            checkpoints.remember(run_id, str(workspace.root), str(target),
                                                 is_folder=call["name"] == "create_folder")
                            if not checkpoint_emitted:
                                checkpoint_emitted = True
                                yield {"type": "checkpoint", "run_id": run_id}
                        except Exception:  # noqa: BLE001 - the tool reports a bad path itself
                            pass
                    if call["name"] in ("integrations", "use_integration"):
                        from app.agent import integrations as _integrations
                        _integrations.bind_loop(asyncio.get_running_loop())
                    result = await asyncio.to_thread(toolbox.execute, call["name"], call["arguments"], workspace, allowed)
                    if redact_secrets:
                        result = safety.redact(result)
                    if note:
                        result += "\n\nThe person allowed this and added: " + note

                    if run_id and not checkpoint_emitted and checkpoints.changes(run_id)["exists"]:
                        checkpoint_emitted = True
                        yield {"type": "checkpoint", "run_id": run_id}

                    if call["name"] == "update_todo":
                        todos_now = run_state.get("todos")
                        if todos_now:
                            yield {"type": "todo", "todos": todos_now}

                    if call["name"] in ("write_file", "edit_file", "multi_edit", "scaffold_project"):
                        edited_since_verify = True
                        security_checked_since_edit = False
                        p = str(call["arguments"].get("path") or call["arguments"].get("name") or "").strip()
                        if p and p not in touched_files and call["name"] != "scaffold_project":
                            touched_files.append(p)
                    elif call["name"] in ("diagnostics", "verify_app", "run_python", "run_command"):
                        edited_since_verify = False

                    if _TOOL_FAIL_RX.search(result or ""):
                        consecutive_failures += 1
                    else:
                        consecutive_failures = 0

                performed.append(call["name"])
                _args = call["arguments"] if isinstance(call["arguments"], dict) else {}
                _target = ""
                for _k in ("path", "command", "query", "url", "name", "tool", "subcommand"):
                    if _args.get(_k):
                        _target = str(_args[_k]).strip()[:120]
                        break
                _ok = not (refused or declined or bool(_TOOL_FAIL_RX.search(result or "")))
                tool_trace.append({"tool": call["name"], "target": _target, "ok": _ok})
                again = json.dumps([call["name"], call["arguments"], result[:500]], sort_keys=True, default=str)
                repeats[again] = repeats.get(again, 0) + 1
                if repeats[again] == 2:
                    result += ("\n\nYou have made this exact call before and got this exact result. "
                               "Doing it again will not change anything: read the file, use different "
                               "text, try another approach, or stop and say what is blocking you.")
                yield {"type": "tool_result", "name": call["name"],
                       "result": result, "step": step}
                batch_feedback.append("Result of %s:\n%s" % (call["name"], result))
                if repeats[again] >= 3:
                    yield {"type": "error", "message": (
                        "Stopped: it kept repeating the same %s with the same result, so carrying on "
                        "would only use up steps. What was done so far is kept (and can be undone). "
                        "Try a clearer instruction or a stronger model." % call["name"])}
                    return
                if refused or declined:
                    break

            if (use_dual or autonomy == "factory") and consecutive_failures >= 2 and replan_count < 2:
                replan_count += 1
                consecutive_failures = 0
                try:
                    handback_msgs = [
                        {"role": "system", "content": PLAN_SYSTEM + "\nYou are reviewing a 2-strike failure by the executor. Diagnose the root cause and return a concrete revised approach without calling tools."},
                        {"role": "user", "content": f"Original task: {task}\n\nRecent failures:\n" + "\n\n".join(batch_feedback)[-4000:]},
                    ]
                    revised = (await _ask_role(
                        handback_msgs, role="planner", model=model, provider=provider,
                        api_key=api_key, planner_model=planner_model, planner_provider=planner_provider,
                    ) or "").strip()
                    if revised:
                        yield {"type": "replan", "attempt": replan_count, "plan": revised[:3000], "model": _ANSWERED_BY.get()}
                        batch_feedback.append(f"[PLANNER HAND-BACK REVIEW #{replan_count} — adjust your approach]\n{revised[:3000]}")
                except Exception as exc:  # noqa: BLE001
                    logger.debug("Planner hand-back skipped: %s", exc)

            messages.append({"role": "assistant", "content": reply})
            messages.append({
                "role": "user",
                "content": "\n\n".join(batch_feedback),
            })

        yield {
            "type": "error",
            "message": ("Stopped after %d steps without finishing. The work so far "
                        "has been done; ask again to carry on." % step_budget),
        }
    finally:
        checkpoints.ACTIVE_RUN_ID.reset(cp_token)
        toolbox._SUBAGENT_CTX.reset(sub_token)
        toolbox._RUN_STATE.reset(state_token)
        if run_id:
            agent_steer.clear_run(run_id)
