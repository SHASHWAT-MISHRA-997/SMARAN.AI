"""Git worktree isolation for parallel subagents and experimental edits.

Stores temporary worktrees outside the user's project directory inside
``<DATA_DIR>/agent_worktrees/<repo_hash>/<wt_id>`` on branch ``smaran/wt-<slug>``
so workspace tree listings and hidden-folder filters stay clean.
"""
from __future__ import annotations

import hashlib
import os
import re
import shutil
import subprocess
import sys
import uuid
from pathlib import Path
from typing import Any, Dict, List

from app.config import settings


def _flags() -> int:
    return subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0  # type: ignore[attr-defined]


def _git(cwd: str, args: List[str], timeout: int = 30) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["git", *args],
        cwd=cwd,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
        creationflags=_flags(),
    )


def _repo_bucket(root: str) -> Path:
    abs_root = os.path.abspath(root)
    digest = hashlib.sha256(abs_root.encode("utf-8")).hexdigest()[:12]
    return Path(settings.DATA_DIR) / "agent_worktrees" / digest


def _validate_wt_id(wt_id: str) -> str:
    clean = str(wt_id or "").strip()
    if not re.fullmatch(r"[A-Za-z0-9_-]{3,48}", clean):
        raise ValueError("Invalid worktree identifier.")
    return clean


def is_git_repo(root: str) -> bool:
    """Return True if ``root`` is inside a Git working tree."""
    if not root or not os.path.isdir(root):
        return False
    try:
        res = _git(root, ["rev-parse", "--is-inside-work-tree"], timeout=5)
        return res.returncode == 0 and res.stdout.strip().lower() == "true"
    except (OSError, subprocess.SubprocessError):
        return False


def create_worktree(root: str, name: str = "") -> Dict[str, str]:
    """Create a detached/branched Git worktree for isolated work."""
    if not is_git_repo(root):
        raise RuntimeError("Workspace is not a Git repository; cannot create worktree.")

    head = _git(root, ["rev-parse", "--verify", "HEAD"])
    if head.returncode != 0:
        raise RuntimeError("Repository has no commits yet; commit once before branching worktrees.")

    slug_raw = re.sub(r"[^a-zA-Z0-9_-]+", "-", (name or "task").strip()).strip("-").lower() or "task"
    suffix = uuid.uuid4().hex[:6]
    wt_id = f"{slug_raw[:24]}-{suffix}"
    branch = f"smaran/wt-{wt_id}"
    bucket = _repo_bucket(root)
    bucket.mkdir(parents=True, exist_ok=True)
    wt_path = bucket / wt_id

    res = _git(root, ["worktree", "add", "-b", branch, str(wt_path), "HEAD"])
    if res.returncode != 0:
        raise RuntimeError(f"git worktree add failed: {(res.stderr or res.stdout).strip()[:300]}")

    return {"id": wt_id, "path": str(wt_path), "branch": branch}


def worktree_status(root: str, wt_id: str) -> Dict[str, Any]:
    """Return changed files and diff stats inside worktree ``wt_id``."""
    clean_id = _validate_wt_id(wt_id)
    wt_path = _repo_bucket(root) / clean_id
    if not wt_path.is_dir():
        raise FileNotFoundError(f"Worktree {clean_id} does not exist.")
    status = _git(str(wt_path), ["status", "--porcelain"])
    stat = _git(str(wt_path), ["diff", "--stat", "HEAD"])
    branch = _git(str(wt_path), ["rev-parse", "--abbrev-ref", "HEAD"])
    return {
        "id": clean_id,
        "path": str(wt_path),
        "branch": branch.stdout.strip(),
        "dirty_files": [line for line in status.stdout.splitlines() if line.strip()],
        "diff_stat": stat.stdout.strip(),
    }


def merge_worktree(root: str, wt_id: str, cleanup: bool = True) -> Dict[str, Any]:
    """Commit worktree edits, merge back into parent branch cleanly, and optionally remove it."""
    clean_id = _validate_wt_id(wt_id)
    wt_path = _repo_bucket(root) / clean_id
    if not wt_path.is_dir():
        raise FileNotFoundError(f"Worktree {clean_id} does not exist.")

    branch_res = _git(str(wt_path), ["rev-parse", "--abbrev-ref", "HEAD"])
    if branch_res.returncode != 0:
        raise RuntimeError("Could not determine worktree branch.")
    wt_branch = branch_res.stdout.strip()

    # Commit any uncommitted edits in the worktree first so merge carries everything.
    st = _git(str(wt_path), ["status", "--porcelain"])
    if st.stdout.strip():
        add_res = _git(str(wt_path), ["add", "-A"])
        if add_res.returncode != 0:
            raise RuntimeError(f"git add failed: {add_res.stderr.strip()[:200]}")
        cmt_res = _git(
            str(wt_path),
            [
                "-c", "user.name=SMARAN Agent",
                "-c", "user.email=agent@smaran.local",
                "commit", "-m", f"Apply changes from worktree {clean_id}",
            ],
        )
        if cmt_res.returncode != 0 and "nothing to commit" not in (cmt_res.stdout + cmt_res.stderr).lower():
            raise RuntimeError(f"Worktree commit failed: {(cmt_res.stderr or cmt_res.stdout).strip()[:200]}")

    # Check if there is anything ahead of parent HEAD
    rev_count = _git(root, ["rev-list", "--count", f"HEAD..{wt_branch}"])
    ahead = int(rev_count.stdout.strip() or "0") if rev_count.returncode == 0 else 1
    if ahead == 0:
        if cleanup:
            remove_worktree(root, clean_id)
        return {"merged": True, "branch": wt_branch, "changes": 0, "message": "No new changes to merge."}

    merge_res = _git(
        root,
        [
            "-c", "user.name=SMARAN Agent",
            "-c", "user.email=agent@smaran.local",
            "merge", "--no-ff", "-m", f"Merge {wt_branch}", wt_branch,
        ],
    )
    if merge_res.returncode != 0:
        # Abort conflict rather than leaving repository in conflicted state unless user inspects.
        _git(root, ["merge", "--abort"])
        return {
            "merged": False,
            "branch": wt_branch,
            "conflict": (merge_res.stderr or merge_res.stdout).strip()[:500],
            "worktree_path": str(wt_path),
        }

    if cleanup:
        remove_worktree(root, clean_id)
    return {"merged": True, "branch": wt_branch, "changes": ahead, "message": merge_res.stdout.strip()}


def remove_worktree(root: str, wt_id: str) -> bool:
    """Remove worktree directory and delete its temporary ``smaran/wt-*`` branch."""
    clean_id = _validate_wt_id(wt_id)
    wt_path = _repo_bucket(root) / clean_id
    branch = f"smaran/wt-{clean_id}"
    if is_git_repo(root):
        _git(root, ["worktree", "remove", "--force", str(wt_path)])
        _git(root, ["worktree", "prune"])
        _git(root, ["branch", "-D", branch])
    if wt_path.exists():
        shutil.rmtree(wt_path, ignore_errors=True)
    return True


def list_worktrees(root: str) -> List[Dict[str, str]]:
    """List active SMARAN agent worktrees for ``root``."""
    bucket = _repo_bucket(root)
    if not bucket.is_dir():
        return []
    out: List[Dict[str, str]] = []
    for entry in sorted(bucket.iterdir()):
        if entry.is_dir():
            out.append({"id": entry.name, "path": str(entry), "branch": f"smaran/wt-{entry.name}"})
    return out
