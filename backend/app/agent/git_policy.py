"""The owner's Git preferences, and the rules every agent git command obeys.

Settings -> SMARAN Code -> Git & Version Control offered a branch prefix, a
merge method and "create pull requests as drafts", and showed "Safe Git
Enforcement: Enforced". None of it was true: the values went into the
browser's storage, nothing on the agent's side ever read them, and
`git push --force` ran like any other command. This makes each one real, in
one place that both the git tool and run_command pass through - so the agent
cannot step around it by typing the same command into the shell.

  refused     force pushes (--force, -f, --force-with-lease, +refspec),
              deleting remote branches, history rewriting (filter-branch,
              filter-repo, reflog expire, update-ref -d), reset --hard
  rewritten   a new branch gets the prefix: `checkout -b login` becomes
              `checkout -b feat/login`
              a merge follows the method: squash -> --squash,
              merge -> --no-ff, rebase -> --ff-only (never a merge commit)
              `gh pr create` gains --draft when drafts are on
              `gh pr merge` gains --squash / --merge / --rebase
"""
from __future__ import annotations

import json
import os
import re
import shlex
import threading
from typing import Dict, List, Optional, Tuple

from app.config import settings

DEFAULTS = {"branch_prefix": "feat/", "merge_method": "squash", "draft_prs": False}
MERGE_METHODS = ("squash", "merge", "rebase")
_PREFIX = re.compile(r"^[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*/?$")
_lock = threading.Lock()


class GitRefused(Exception):
    """A git command the owner's rules do not allow."""


def _path() -> str:
    return os.path.join(settings.DATA_DIR, "git_preferences.json")


def load() -> Dict:
    try:
        with open(_path(), encoding="utf-8") as fh:
            saved = json.load(fh)
    except (OSError, ValueError):
        saved = {}
    prefs = dict(DEFAULTS)
    prefs.update({k: v for k, v in saved.items() if k in DEFAULTS})
    return prefs


def validate(update: Dict) -> Dict:
    prefs = load()
    if "branch_prefix" in update:
        prefix = str(update["branch_prefix"] or "").strip()
        if prefix and (len(prefix) > 40 or not _PREFIX.match(prefix) or ".." in prefix):
            raise ValueError("A branch prefix uses letters, numbers, . _ - and /, like feat/ or smaran/.")
        prefs["branch_prefix"] = prefix
    if "merge_method" in update:
        if update["merge_method"] not in MERGE_METHODS:
            raise ValueError("Merge method is squash, merge or rebase.")
        prefs["merge_method"] = update["merge_method"]
    if "draft_prs" in update:
        prefs["draft_prs"] = bool(update["draft_prs"])
    return prefs


def save(update: Dict) -> Dict:
    prefs = validate(update)
    with _lock:
        os.makedirs(os.path.dirname(_path()), exist_ok=True)
        tmp = _path() + ".tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(prefs, fh, indent=2)
        os.replace(tmp, _path())
    return prefs


def describe(prefs: Optional[Dict] = None) -> str:
    """The rules, as the agent is told them."""
    p = prefs or load()
    lines = [
        "Git rules set by the owner (enforced - a command that breaks them is refused):",
        f"- New branches are named {p['branch_prefix'] or ''}<short-topic>." if p["branch_prefix"]
        else "- Name new branches after their topic.",
        {"squash": "- Merge by squashing into one clean commit.",
         "merge": "- Merge with a merge commit (--no-ff), keeping every commit.",
         "rebase": "- Integrate by rebasing; merges must be fast-forward only."}[p["merge_method"]],
        "- Pull requests are opened as drafts." if p["draft_prs"] else "- Pull requests are opened ready for review.",
        "- Never force-push, delete remote branches, rewrite history or reset --hard.",
    ]
    return "\n".join(lines)


_SPLIT = re.compile(r"(\s*(?:&&|\|\||;|\|)\s*)")


def _words(segment: str) -> List[str]:
    try:
        return shlex.split(segment, posix=True)
    except ValueError:
        return segment.split()


def _join(words: List[str]) -> str:
    out = []
    for w in words:
        out.append(w if re.fullmatch(r"[\w./:=@%+,-]+", w) else '"' + w.replace('"', '\\"') + '"')
    return " ".join(out)


def _git_args(words: List[str]) -> Tuple[List[str], List[str]]:
    """Split `git -C dir -c k=v sub ...` into (prefix options, subcommand onwards)."""
    i = 1
    while i < len(words) and words[i].startswith("-"):
        i += 2 if words[i] in ("-C", "-c", "--git-dir", "--work-tree") else 1
    return words[:i], words[i:]


def _apply_git(words: List[str], prefs: Dict) -> List[str]:
    head, args = _git_args(words)
    if not args:
        return words
    sub, rest = args[0], args[1:]
    lowered = [a.lower() for a in rest]

    if sub == "push":
        if any(a in ("--force", "-f", "--force-with-lease", "--force-if-includes", "--mirror")
               or a.startswith("--force-with-lease=") or (a.startswith("-") and not a.startswith("--") and "f" in a[1:])
               for a in lowered):
            raise GitRefused("Force-pushing is blocked by Safe Git. Push normally, or pull and merge first.")
        if "--delete" in lowered or "-d" in lowered or any(a.startswith(":") for a in rest if not a.startswith("-")):
            raise GitRefused("Deleting a remote branch is blocked by Safe Git.")
        if any(a.startswith("+") for a in rest if not a.startswith("-")):
            raise GitRefused("A +refspec is a force-push, blocked by Safe Git.")
    if sub in ("filter-branch", "filter-repo"):
        raise GitRefused(f"git {sub} rewrites history and is blocked by Safe Git.")
    if sub == "reflog" and rest[:1] == ["expire"]:
        raise GitRefused("Expiring the reflog destroys recovery points and is blocked by Safe Git.")
    if sub == "update-ref" and "-d" in rest:
        raise GitRefused("Deleting refs directly is blocked by Safe Git.")
    if sub == "reset" and "--hard" in lowered:
        raise GitRefused("git reset --hard throws away work and is blocked by Safe Git. "
                         "Use git stash, or create a snapshot and restore it.")

    prefix = prefs.get("branch_prefix") or ""
    if prefix and not prefix.endswith("/") and not prefix.endswith("-"):
        prefix += "/"

    def prefixed(name: str) -> str:
        return name if not prefix or name.startswith(prefix) else prefix + name

    if prefix and sub in ("checkout", "switch"):
        flag = next((i for i, a in enumerate(rest) if a in ("-b", "-B", "-c", "-C", "--create")), None)
        if flag is not None and flag + 1 < len(rest):
            rest = rest[:flag + 1] + [prefixed(rest[flag + 1])] + rest[flag + 2:]
    if prefix and sub == "branch":
        positional = [i for i, a in enumerate(rest) if not a.startswith("-")]
        creating = not any(a in ("-d", "-D", "--delete", "-m", "-M", "--move", "-l", "--list", "-a", "-r",
                                 "--show-current", "-v", "-vv", "--contains", "--merged", "-u",
                                 "--set-upstream-to", "--unset-upstream") for a in rest)
        if creating and positional:
            i = positional[0]
            rest = rest[:i] + [prefixed(rest[i])] + rest[i + 1:]

    if sub == "merge" and rest and not any(a in ("--abort", "--continue", "--quit") for a in rest):
        method = prefs.get("merge_method", "squash")
        flags = {"squash": "--squash", "merge": "--no-ff", "rebase": "--ff-only"}
        conflicting = {"--squash", "--no-ff", "--ff-only", "--ff", "--no-squash"}
        rest = [flags[method]] + [a for a in rest if a not in conflicting]

    return head + [sub] + rest


def _apply_gh(words: List[str], prefs: Dict) -> List[str]:
    if len(words) < 3 or words[1] != "pr":
        return words
    action, rest = words[2], words[3:]
    if action == "create" and prefs.get("draft_prs") and "--draft" not in rest and "-d" not in rest:
        rest = rest + ["--draft"]
    if action == "merge":
        chosen = {"squash": "--squash", "merge": "--merge", "rebase": "--rebase"}[prefs.get("merge_method", "squash")]
        rest = [a for a in rest if a not in ("--squash", "--merge", "--rebase", "-s", "-m", "-r")] + [chosen]
        if "--admin" in rest:
            raise GitRefused("Merging past branch protection (--admin) is blocked by Safe Git.")
    return words[:3] + rest


#: Shells whose -c / /c argument is itself a command line to check.
_SHELLS = {"bash", "sh", "zsh", "dash", "ksh", "fish", "cmd", "powershell", "pwsh", "wsl"}
_SHELL_RUN = {"-c", "/c", "/k", "-command", "/command", "-commandwithargs", "-e", "--command"}
#: Words that run the next word as the command.
_PASS_THROUGH = {"env", "command", "sudo", "nohup", "time", "nice", "exec", "builtin", "doas", "stdbuf", "timeout"}
#: Real git subcommands. Anything else is an alias (or a git-foo helper) whose
#: meaning cannot be read from the line, so Safe Git cannot vouch for it.
_GIT_SUBCOMMANDS = set("""
add am annotate apply archive bisect blame branch bundle cat-file check-attr check-ignore check-mailmap
check-ref-format checkout checkout-index cherry cherry-pick citool clean clone column commit commit-graph
commit-tree config count-objects credential describe diff diff-files diff-index diff-tree difftool fetch
fetch-pack for-each-ref format-patch fsck gc get-tar-commit-id grep gui hash-object help init instaweb
interpret-trailers log ls-files ls-remote ls-tree maintenance merge merge-base merge-file merge-tree mergetool
mktag mktree mv name-rev notes pull push range-diff read-tree rebase reflog remote repack replace request-pull
rerere reset restore rev-list rev-parse revert rm send-email shortlog show show-branch show-ref sparse-checkout
stash status submodule switch symbolic-ref tag update-index update-ref var verify-commit verify-pack
verify-tag version whatchanged worktree write-tree lfs
""".split())
#: Destructive git, read from raw text - used only when the line hides its
#: structure ($( ), backticks, eval, encoded PowerShell).
_RAW_DANGER = re.compile(
    r"\bpush\b[^\n]*?(\s--force\b|\s--force-with-lease\b|\s--mirror\b|\s--delete\b|\s-[a-z]*f[a-z]*\b|\s\+\S|\s:\S)"
    r"|\breset\b[^\n]*\s--hard\b|\bfilter-(branch|repo)\b|\breflog\s+expire\b|\bupdate-ref\s+-d\b", re.I)
_HIDDEN = re.compile(r"\$\(|`|\beval\b|\bsource\b|-enc(odedcommand)?\b|\bxargs\b|\bIEX\b|Invoke-Expression", re.I)


def _strip_prefixes(words: List[str]) -> List[str]:
    """`GIT_DIR=x git push -f`, `env A=1 git ...`, `sudo git ...` -> `git ...`."""
    i = 0
    while i < len(words):
        w = words[i]
        name = os.path.basename(w).lower().removesuffix(".exe")
        if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*=.*", w):
            i += 1
        elif name in _PASS_THROUGH:
            i += 1
            while i < len(words) and words[i].startswith("-"):   # sudo -u x, timeout -s
                i += 1
            if name == "timeout" and i < len(words) and re.fullmatch(r"[\d.]+[smhd]?", words[i]):
                i += 1
        else:
            break
    return words[i:]


def _check_shell(words: List[str], prefs: Dict, depth: int) -> None:
    """`bash -c "git push -f"` is checked as `git push -f`; `wsl git ...` too."""
    for j, w in enumerate(words[1:], start=1):
        if w.lower() in _SHELL_RUN and j + 1 < len(words):
            apply(" ".join(words[j + 1:]), prefs, _depth=depth + 1)
            return
    if os.path.basename(words[0]).lower().removesuffix(".exe") == "wsl" and len(words) > 1:
        apply(" ".join(w for w in words[1:] if w not in ("-e", "--exec", "--")), prefs, _depth=depth + 1)


def apply(command: str, prefs: Optional[Dict] = None, _depth: int = 0) -> str:
    """The command as the owner's rules allow it, or GitRefused.

    Every git and gh segment of a shell line is checked - `npm test && git
    push -f` is refused as surely as `git push -f` alone - and so is git
    hidden one level down: inside `bash -c` / `cmd /c` / `powershell -c`,
    after `VAR=x` or `env`/`sudo`, behind an inline alias, or in a line that
    builds its command at run time ($( ), eval), which is refused when its
    text names a destructive git operation.
    """
    if _depth > 4:
        raise GitRefused("This command nests shells too deeply for Safe Git to check.")
    prefs = prefs or load()
    if _HIDDEN.search(command) and _RAW_DANGER.search(command):
        raise GitRefused("This line builds its command at run time and names a destructive git operation, "
                         "so Safe Git refuses it. Run the git command directly.")
    parts = _SPLIT.split(command)
    changed = False
    for i in range(0, len(parts), 2):
        segment = parts[i]
        original = _words(segment)
        words = _strip_prefixes(original)
        if not words:
            continue
        kept = original[:len(original) - len(words)]      # VAR=x / env / sudo, put back after rewriting
        exe = os.path.basename(words[0]).lower().removesuffix(".exe")
        if exe in _SHELLS:
            _check_shell(words, prefs, _depth)
            continue
        if exe == "git":
            head, args = _git_args(words)
            if any(h.lower().startswith("alias.") for h in head) or (
                    args[:1] == ["config"] and any(a.lower().startswith("alias.") for a in args[1:])):
                raise GitRefused("Defining git aliases is blocked by Safe Git - an alias can hide a force-push. "
                                 "Run the full git command instead.")
            if args and args[0] not in _GIT_SUBCOMMANDS and not args[0].startswith("-"):
                raise GitRefused(f"'git {args[0]}' is not a git command Safe Git knows (an alias?), so it cannot "
                                 "be checked. Run the full git command instead.")
            new = _apply_git(words, prefs)
        elif exe == "gh":
            new = _apply_gh(words, prefs)
        else:
            continue
        if new != words:
            parts[i] = _join(kept + new)
            changed = True
    return "".join(parts) if changed else command
