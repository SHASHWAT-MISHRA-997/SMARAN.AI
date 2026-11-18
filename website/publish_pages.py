"""Make the copy of this site that GitHub Pages serves.

    python website/publish_pages.py <output folder>

Netlify stopped taking deploys when the account's free credits ran out
(2026-11-09), and the live site stayed three weeks old. GitHub Pages serves
the same static files with nothing to run out. This writes that copy:

- every address of the Netlify site becomes the Pages address (canonical
  links, the sitemap, robots.txt, llms.txt, the structured data);
- the APK is linked from the latest GitHub release instead of kept in the
  site (an 80 MB file in a git repository, again with every release);
- files only Netlify or Vercel read are left out. Pages cannot send the
  security headers in netlify.toml; nothing else changes for a visitor.

The feedback form still posts to the Netlify site's form (main.js picks the
address by host), because Pages has nothing that receives a form.
"""
from __future__ import annotations

import shutil
import sys
from pathlib import Path

SITE = Path(__file__).resolve().parent
OLD = "https://smaran-ai-os.vercel.app"
NEW = "https://smaran-ai-os.vercel.app"
APK = "https://github.com/SHASHWAT-MISHRA-997/SMARAN.AI-downloads/releases/latest/download/SMARAN-AI.apk"
LEFT_OUT = {".netlify", ".vercel", "node_modules", "downloads", "netlify.toml", "_headers",
            "README.md", "SEO-STATUS.md", ".gitignore", "__pycache__"}
TEXT = {".html", ".txt", ".xml"}


def main(out: Path, base_url: str = NEW) -> None:
    base_url = base_url.rstrip("/")
    out.mkdir(parents=True, exist_ok=True)
    # Everything but the repository's own .git goes: a page removed here must
    # not stay live there.
    for old in out.iterdir():
        if old.name == ".git":
            continue
        shutil.rmtree(old) if old.is_dir() else old.unlink()
    count = 0
    for src in SITE.rglob("*"):
        rel = src.relative_to(SITE)
        if src.is_dir() or set(rel.parts) & LEFT_OUT or src.suffix == ".py":
            continue
        dst = out / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        if src.suffix in TEXT:
            text = src.read_text(encoding="utf-8")
            text = text.replace(OLD, base_url).replace('href="/downloads/SMARAN-AI.apk"', 'href="%s"' % APK)
            dst.write_text(text, encoding="utf-8", newline="")
        else:
            shutil.copy2(src, dst)
        count += 1
    (out / ".nojekyll").write_text("", encoding="utf-8")
    left = [p.name for p in out.rglob("*") if p.suffix in TEXT and ".git" not in p.parts
            and OLD in p.read_text(encoding="utf-8")]
    if left:
        raise SystemExit("The old address is still in: %s" % ", ".join(left))
    print("%d files written to %s (%s)" % (count, out, base_url))


if __name__ == "__main__":
    if len(sys.argv) not in (2, 3):
        raise SystemExit(__doc__)
    main(Path(sys.argv[1]).resolve(), sys.argv[2] if len(sys.argv) == 3 else NEW)
