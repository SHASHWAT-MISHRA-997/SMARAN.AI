"""The Google client secret is written into app/oauth_config.py by a build and
must never be committed with it. A local build (2026-10-11, while GitHub
Actions could not run) leaves the real value in the working tree; this fails
until the file is put back, so it cannot slip into a commit unseen."""
from pathlib import Path


def test_the_secret_is_empty_in_the_source_tree():
    text = (Path(__file__).resolve().parents[1] / "app" / "oauth_config.py").read_text(encoding="utf-8")
    assert "GOOGLE_DESKTOP_CLIENT_SECRET = ''" in text, (
        "app/oauth_config.py holds a real secret from a build - restore it with "
        "`git checkout backend/app/oauth_config.py` before committing")
    assert "GOCSPX-" not in text
