#!/usr/bin/env bash
set -euo pipefail

dnf update -y -q expat >/dev/null
dnf install -y -q python3.12 python3.12-pip python3.12-devel gcc make >/dev/null

PY=/usr/bin/python3.12
test -x "$PY" || { echo "[freeze] python3.12 did not install" >&2; exit 1; }
"$PY" -m pip --version >/dev/null 2>&1 || "$PY" -m ensurepip --upgrade
echo "[freeze] Python executable: $PY"

"$PY" -m pip install --upgrade pip -q
"$PY" -m pip install -q -r requirements-build.txt
"$PY" -m pip install -q pysqlite3-binary
# Only what is missing: nltk.download() fetches the index from GitHub even
# when the data is already here, and hung a local rebuild for 20 minutes when
# raw.githubusercontent.com would not answer. A fresh CI container has none,
# so it downloads all three as before.
"$PY" -c '
import nltk
for pkg, path in (("cmudict", "corpora/cmudict"),
                  ("averaged_perceptron_tagger", "taggers/averaged_perceptron_tagger"),
                  ("averaged_perceptron_tagger_eng", "taggers/averaged_perceptron_tagger_eng")):
    try:
        nltk.data.find(path)
    except LookupError:
        nltk.download(pkg, quiet=True)
'

OUTPUT_ROOT="/src${SMARAN_BUILD_SUBDIR:-}"
export PYTHONPATH="/src/packaging/linux/build-support${PYTHONPATH:+:$PYTHONPATH}"
"$PY" build_exe.py --output-root "$OUTPUT_ROOT"

# The command line tool, frozen here too and against the same glibc 2.28.
# It used to be built afterwards on the runner's own Ubuntu, so it needed
# glibc 2.38: "smaran" failed at once on Ubuntu 22.04, Debian 12, Mint 21 and
# RHEL 9 with "GLIBC_2.38 not found (required by libpython3.12.so)".
cd /src/cli
"$PY" -m PyInstaller --noconfirm --clean --distpath dist --workpath build smaran.spec
test -x /src/cli/dist/smaran || { echo "[freeze] the CLI was not built" >&2; exit 1; }
echo "[freeze] CLI: /src/cli/dist/smaran"
