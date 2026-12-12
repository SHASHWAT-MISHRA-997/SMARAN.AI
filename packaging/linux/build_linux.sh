#!/usr/bin/env bash
#
# Package SMARAN.AI for Linux, for any distribution:
#
#   .AppImage   one file, made executable and run. No package manager, no
#               install, no distribution of its own. This is the one that
#               works everywhere and the one the website leads with.
#   .deb        Debian, Ubuntu, Mint, Pop!_OS - for people who would rather
#               it appeared in their package list.
#   .rpm        Fedora, RHEL, Rocky, Alma, openSUSE, for the same reason.
#   .tar.gz     unpack anywhere and run ./run.sh.
#
# All four hold the same frozen application, built once.
#
# WHY THERE IS NO NATIVE WINDOW HERE
#
# On Windows the app opens in a real window through WebView2, which ships with
# the operating system. The Linux equivalent is WebKit2GTK, reached through
# PyGObject - and that stack cannot be frozen the way the rest of this can.
# PyInstaller freezes Python modules; the GObject introspection stack is
# typelibs, libgirepository and pixbuf loaders living outside the Python
# environment. Worse, WebKit2GTK split its ABI at 4.0 and 4.1 (libsoup2 versus
# libsoup3), so a bundle built against one is not found on a distribution
# carrying the other. One package cannot cover both.
#
# So on Linux the app opens a browser window with no address bar and no tabs -
# the `--app=` window Chrome, Chromium, Brave, Edge and Vivaldi all support.
# The same page, the same backend, drawn by a browser that is already on the
# machine and already up to date. What is lost is that the window belongs to
# the browser process rather than to us.
#
# That is a real difference from the Windows build, and it is written on the
# download page rather than discovered after installing.
#
# Run from the repository root:  packaging/linux/build_linux.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"
source "$ROOT/packaging/linux/paths.sh"

APP_ID="smaran-ai"
APP_NAME="SMARAN.AI"
VERSION="$(python3 - <<'PY'
import io, re
raw = io.open('backend/app/updates.py', encoding='utf-8').read()
print(re.search(r'"SMARAN_APP_VERSION",\s*"([0-9.]+)"', raw).group(1))
PY
)"
echo "[linux] packaging $APP_NAME $VERSION"

# ── the frozen application ────────────────────────────────────────────────
#
# Rebuilt when it is missing *or* when what is there was frozen from a
# different release. It used to be only the first, so a frozen app left by the
# previous build was reused whole: 2.10.39's four packages were assembled
# around 2.10.38's application, every one of them correctly labelled 2.10.39
# and none of them containing a single fix from it. Nothing failed, and the
# version stamped on the package is the one thing that cannot reveal it,
# because that comes from the source tree rather than from the payload.
#
# Vite names its bundles with the version in them, so the payload states which
# release it came from and can be asked directly.
frozen_is_current() {
    [ -x "$FROZEN_DIR/$APP_NAME" ] || return 1
    # An interrupted copy once left a frozen app with its binary and web
    # bundle but no Python runtime, and it was packaged as current. The
    # marker is written only after the whole tree is in place.
    [ -f "$FROZEN_DIR/.build-complete" ] || return 1
    [ -f "$FROZEN_DIR/_internal/libpython3.12.so.1.0" ] || ls "$FROZEN_DIR"/_internal/libpython3*.so* >/dev/null 2>&1 || return 1
    # A version-only check is insufficient: Vite can emit several different
    # bundles for the same release. Requiring the exact entrypoint named by
    # the source index prevents a stale build from being packaged silently.
    expected_index="$(sed -n 's#.*src="/assets/\(index-v[^"]*\.js\)".*#\1#p' \
        "$ROOT/backend/frontend_dist/index.html" | head -n 1)"
    [ -n "$expected_index" ] || return 1
    [ -f "$FROZEN_DIR/_internal/frontend_dist/assets/$expected_index" ] || return 1
}

if ! frozen_is_current; then
    if [ -x "$FROZEN_DIR/$APP_NAME" ]; then
        stale="$(ls "$FROZEN_DIR/_internal/frontend_dist/assets/" 2>/dev/null \
            | grep -oE 'v[0-9]+\.[0-9]+\.[0-9]+' | sort -u | tr '\n' ' ')"
        echo "[linux] frozen app holds ${stale:-an unreadable version}, need $VERSION - rebuilding"
    else
        echo "[linux] building the application first"
    fi
    python3 build_exe.py --output-root "$BUILD_ROOT"
fi
test -x "$FROZEN_DIR/$APP_NAME" || {
    echo "[linux] no frozen binary at $FROZEN_DIR/$APP_NAME" >&2
    exit 1
}

OUT="$PACKAGE_DIR"
rm -rf "$OUT"
mkdir -p "$OUT"

# ── the file tree, laid out the way a Debian package expects ──────────────
TREE="$OUT/tree"
mkdir -p "$TREE/opt/$APP_ID" \
         "$TREE/usr/bin" \
         "$TREE/usr/share/applications" \
         "$TREE/usr/share/icons/hicolor/256x256/apps" \
         "$TREE/DEBIAN"

cp -a "$FROZEN_DIR/." "$TREE/opt/$APP_ID/"
chmod 755 "$TREE/opt/$APP_ID/$APP_NAME"

# The launcher. Named in lower case with a dash because that is what a person
# types, and because a command with a dot and capitals in it is a small daily
# annoyance for no reason.
cat > "$TREE/usr/bin/$APP_ID" <<EOF
#!/bin/sh
exec "/opt/$APP_ID/$APP_NAME" "\$@"
EOF
chmod 755 "$TREE/usr/bin/$APP_ID"

# The command line tool, as "smaran". It was a separate download only, so
# after installing the package "smaran" in a terminal was "command not found".
CLI_BIN="$ROOT/cli/dist/smaran"
if [ -x "$CLI_BIN" ]; then
    cp "$CLI_BIN" "$TREE/opt/$APP_ID/smaran"
    chmod 755 "$TREE/opt/$APP_ID/smaran"
    cat > "$TREE/usr/bin/smaran" <<EOF
#!/bin/sh
exec "/opt/$APP_ID/smaran" "\$@"
EOF
    chmod 755 "$TREE/usr/bin/smaran"
else
    echo "[linux] the CLI is missing at $CLI_BIN - build it first (container_build.sh)" >&2
    exit 1
fi

cat > "$TREE/usr/share/applications/$APP_ID.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=$APP_NAME
Comment=A local-first AI assistant
Exec=/usr/bin/$APP_ID
Icon=$APP_ID
Terminal=false
Categories=Development;
StartupWMClass=$APP_NAME
EOF

python3 - "$TREE/usr/share/icons/hicolor/256x256/apps/$APP_ID.png" <<'PY'
import sys
from PIL import Image

# The icon is small and square-ish; a menu entry wants 256x256 exactly, and a
# stretched logo in an application menu looks like a broken package.
source = Image.open('website/assets/logo.png').convert('RGBA')
canvas = Image.new('RGBA', (256, 256), (0, 0, 0, 0))
scaled = source.copy()
scaled.thumbnail((256, 256), Image.LANCZOS)
canvas.paste(scaled, ((256 - scaled.width) // 2, (256 - scaled.height) // 2))
canvas.save(sys.argv[1])
PY

INSTALLED_KB="$(du -sk "$TREE/opt" | cut -f1)"

cat > "$TREE/DEBIAN/control" <<EOF
Package: $APP_ID
Version: $VERSION
Section: utils
Priority: optional
Architecture: amd64
Maintainer: Shashwat Mishra <shashwatmba209@gmail.com>
Installed-Size: $INSTALLED_KB
Depends: libc6 (>= 2.38)
Recommends: chromium | chromium-browser | google-chrome-stable | brave-browser
Description: SMARAN.AI - a local-first AI assistant
 Runs on your own machine. Bring an API key or a model in Ollama; nothing
 else has to be installed and nothing is sent anywhere you did not choose.
 .
 On Linux the interface opens in a browser window with no address bar and no
 tabs, rather than in a native window. The Windows build uses the webview
 that ships with the system; the Linux equivalent, WebKit2GTK, cannot be
 bundled portably because its 4.0 and 4.1 builds are not interchangeable.
 Any of Chromium, Chrome, Brave, Edge or Vivaldi will do; if none is present
 it falls back to the default browser.
EOF

# DrvFS mounts without Unix metadata report 0777 even after chmod. Normalize
# archive permissions inside fakeroot where available; never weaken dpkg's
# control-directory validation or ship world-writable application files.
if command -v fakeroot >/dev/null 2>&1; then
    fakeroot bash "$ROOT/packaging/linux/build_deb.sh" "$TREE" "$OUT/${APP_ID}_${VERSION}_amd64.deb"
else
    bash "$ROOT/packaging/linux/build_deb.sh" "$TREE" "$OUT/${APP_ID}_${VERSION}_amd64.deb"
fi
echo "[linux] built $(basename "$OUT/${APP_ID}_${VERSION}_amd64.deb")"

# ── the portable archive, for everything that is not Debian ───────────────
PORTABLE="$OUT/portable/$APP_ID-$VERSION"
mkdir -p "$PORTABLE"
cp -a "$FROZEN_DIR/." "$PORTABLE/"
cat > "$PORTABLE/run.sh" <<EOF
#!/bin/sh
# Start SMARAN.AI from wherever this folder happens to be.
cd "\$(dirname "\$0")"
exec "./$APP_NAME" "\$@"
EOF
cp "$CLI_BIN" "$PORTABLE/smaran"
chmod 755 "$PORTABLE/run.sh" "$PORTABLE/$APP_NAME" "$PORTABLE/smaran"
tar -C "$OUT/portable" -czf "$OUT/${APP_ID}-${VERSION}-linux-x86_64.tar.gz" "$APP_ID-$VERSION"
rm -rf "$OUT/portable"
echo "[linux] built $(basename "$OUT/${APP_ID}-${VERSION}-linux-x86_64.tar.gz")"

# ── an rpm, for Fedora, RHEL and openSUSE ─────────────────────────────────
# Built from the same tree the .deb was built from, so the two packages can
# never drift apart in what they contain or where they put it.
if command -v rpmbuild >/dev/null 2>&1; then
    # The Debian metadata has to go before rpmbuild sees this tree. rpmbuild
    # treats anything in the buildroot that is not listed in %files as an
    # error - "Installed (but unpackaged) file(s) found: /DEBIAN/control" -
    # rather than ignoring it, which is the safer behaviour and not what I
    # assumed when the two packages were made to share one tree.
    rm -rf "$TREE/DEBIAN"

    RPMROOT="$OUT/rpmbuild"
    mkdir -p "$RPMROOT/BUILD" "$RPMROOT/RPMS" "$RPMROOT/SPECS"
    cat > "$RPMROOT/SPECS/$APP_ID.spec" <<EOF
Name:           $APP_ID
Version:        $VERSION
Release:        1
Summary:        SMARAN.AI - a local-first AI assistant
License:        MIT
BuildArch:      x86_64
AutoReqProv:    no
Recommends:     (chromium or chromium-browser or google-chrome-stable)

%description
Runs on your own machine. Bring an API key or a model in Ollama; nothing else
has to be installed and nothing is sent anywhere you did not choose.

On Linux the interface opens in a browser window with no address bar and no
tabs rather than in a native window, because the Linux equivalent of the
webview Windows ships with cannot be bundled to work across distributions.

%files
/opt/$APP_ID
/usr/bin/$APP_ID
/usr/bin/smaran
/usr/share/applications/$APP_ID.desktop
/usr/share/icons/hicolor/256x256/apps/$APP_ID.png

%post
/usr/bin/update-desktop-database >/dev/null 2>&1 || :
EOF
    # AutoReqProv is off deliberately. Left on, rpmbuild scans every bundled
    # shared object and writes a Requires for each one - including the private
    # copies this bundle carries - and the package then refuses to install on
    # the machine it was built for.
    # Built under fakeroot, with the same permission pass the .deb gets.
    #
    # Without this the rpm shipped every file and directory as 0777 -
    # world-writable, including the application binary in /opt - while the
    # .deb from the very same tree was correct. The reason is the filesystem:
    # this tree lives on /mnt/c, mounted 9p/drvfs without `metadata`, where
    # chmod does not persist and everything reads back as 0777. build_deb.sh
    # runs under fakeroot, which remembers the modes it was asked for, so
    # dpkg-deb saw them. rpmbuild ran outside that session and saw the disk.
    #
    # Normalising and packaging inside one fakeroot session gives rpm the same
    # view dpkg-deb had, which is also what the comment above this section
    # promises: two packages that cannot drift apart.
    # A script rather than an exported shell function: `fakeroot bash -c` did
    # not carry the function through, and the failure was "rpm_build_cmd:
    # command not found" followed by no rpm and, because of set -e, no
    # AppImage either. build_deb.sh is invoked the same way for the same
    # reason.
    if command -v fakeroot >/dev/null 2>&1; then
        fakeroot bash "$ROOT/packaging/linux/build_rpm.sh" \
            "$TREE" "$RPMROOT" "$OUT" "$APP_ID" "$RPMROOT/SPECS/$APP_ID.spec"
    else
        bash "$ROOT/packaging/linux/build_rpm.sh" \
            "$TREE" "$RPMROOT" "$OUT" "$APP_ID" "$RPMROOT/SPECS/$APP_ID.spec"
    fi
    find "$OUT" -name '*.rpm' -exec mv -f {} "$OUT/" ';' 2>/dev/null || true
    rm -rf "$RPMROOT" "$OUT/x86_64"
    echo "[linux] built $(cd "$OUT" && ls *.rpm)"
else
    echo "[linux] rpmbuild is not here, so no .rpm was built"
fi

rm -rf "$TREE"

# ── the AppImage, which is the one that runs anywhere ─────────────────────
"$ROOT/packaging/linux/make_appimage.sh"

ls -la "$OUT"
