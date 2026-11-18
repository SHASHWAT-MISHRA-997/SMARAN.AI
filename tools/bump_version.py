"""Bump SMARAN's version everywhere it is written - and nowhere else.

    python tools/bump_version.py 1.1.3

A blanket search-and-replace of "1.1.1" also turned the dependency
"uuid": "^11.1.1" into "^11.1.2", a version that does not exist, and every
release build failed (v1.1.2, 2026-10-11). It had also been rewriting a
README line that names the release a feature arrived in. Here only a
version that stands alone - not inside 11.1.1 or 1.1.10 - in the files that
carry SMARAN's own version is changed, the Android versionCode is derived
from the version, and the count per file is shown so a surprise is seen.
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FILES = ["README.md", "backend/app/updates.py", "cli/smaran_cli/__init__.py", "frontend/package.json",
         "installer/SMARAN.AI.iss", "snap/snapcraft.yaml", "website/llms.txt"] + sorted(
    str(p.relative_to(ROOT)).replace("\\", "/") for p in (ROOT / "website").glob("*.html"))
#: Lines that record history (the release a feature arrived in) are never bumped.
HISTORY = re.compile(r"^- .*\(\d+\.\d+\.\d+\):")
#: SVG path data (d="..."); kept whole by split() as the odd-numbered parts.
_SVG_PATH = re.compile(r'(\sd="[^"]*")')


def _write(path: Path, data: bytes) -> None:
    """Windows sometimes holds a file a moment (antivirus, an editor): try again."""
    import time
    for attempt in range(10):
        try:
            path.write_bytes(data)
            return
        except OSError:
            if attempt == 9:
                raise
            time.sleep(0.5)


def current() -> str:
    return json.loads((ROOT / "frontend/package.json").read_text(encoding="utf-8"))["version"]


def version_code(version: str) -> int:
    major, minor, patch = (int(x) for x in version.split("."))
    # 1.0.91 -> 21151, 1.1.0 -> 21160: 21060 + 100*minor + patch, as before.
    return 21060 + 100 * minor + patch if major == 1 else sys.exit("Only 1.x versions are mapped.")


def main(new: str) -> None:
    if not re.fullmatch(r"\d+\.\d+\.\d+", new):
        sys.exit("Give a version like 1.1.3")
    old = current()
    pattern = re.compile(r"(?<![\d.])%s(?![\d.])" % re.escape(old))
    for name in FILES:
        path = ROOT / name
        lines = path.read_bytes().decode("utf-8").split("\n")      # line endings kept as they are
        count = 0
        for i, line in enumerate(lines):
            if HISTORY.search(line) or ('"' in line and re.search(r'"[\^~]?' + re.escape(old), line)
                                        and name.endswith("package.json") and '"version"' not in line):
                continue
            # Never inside SVG path data: the Linux icon's path holds the
            # numbers "1.1.9", and the bump to 1.1.10 rewrote them - a bent
            # icon on the live site (2026-10-11).
            parts = _SVG_PATH.split(line)
            for j in range(0, len(parts), 2):
                parts[j], n = pattern.subn(new, parts[j])
                count += n
            lines[i] = "".join(parts)
        path.write_bytes("\n".join(lines).encode("utf-8"))
        print("%-32s %d" % (name, count))
    lock = ROOT / "frontend/package-lock.json"
    text = lock.read_bytes().decode("utf-8")
    text, n = re.subn(r'("name": "frontend",\s*\n\s*"version": ")%s"' % re.escape(old), r'\g<1>%s"' % new, text)
    if n == 0:
        data = json.loads(text)
        n = int(data.get("version") == old) + int(data.get("packages", {}).get("", {}).get("version") == old)
        text = text.replace('"version": "%s"' % old, '"version": "%s"' % new, n)
    _write(lock, text.encode("utf-8"))
    print("%-32s %d" % ("frontend/package-lock.json", n))
    gradle = ROOT / "frontend/android/app/build.gradle"
    g = gradle.read_bytes().decode("utf-8")
    g = re.sub(r"versionCode \d+", "versionCode %d" % version_code(new), g, count=1)
    g = re.sub(r'versionName "[^"]+"', 'versionName "%s"' % new, g, count=1)
    _write(gradle, g.encode("utf-8"))
    print("%-32s versionCode %d, versionName %s" % ("frontend/android/app/build.gradle", version_code(new), new))
    appx = ROOT / "packaging/store/AppxManifest.xml"
    ax = appx.read_bytes().decode("utf-8")
    ax, ax_n = re.subn(r'(Version=")\d+\.\d+\.\d+(\.0")', rf'\g<1>{new}\g<2>', ax, count=1)
    _write(appx, ax.encode("utf-8"))
    print("%-32s %d (%s.0)" % ("packaging/store/AppxManifest.xml", ax_n, new))
    subprocess.run([sys.executable, str(ROOT / "website/stamp.py")], check=True)
    print("%s -> %s" % (old, new))
    print("Note: after publishing Linux tar.gz to SMARAN.AI-downloads, update sha256 in snap/snapcraft.yaml.")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "")
