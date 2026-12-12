"""
SMARAN.AI — Windows EXE builder
===============================
Produces a standalone `SMARAN.AI.exe` that runs without Docker, Python, or a
sign-in. Everything the app needs (backend, prebuilt UI, dependencies) is
bundled into the executable.

Usage:
    python build_exe.py            # build the EXE
    python build_exe.py --onefile  # single-file EXE (slower first start)

Output:
    dist/SMARAN.AI/SMARAN.AI.exe   (default, folder build — fastest startup)
    dist/SMARAN.AI.exe             (--onefile)
"""

from __future__ import annotations

import os
from pathlib import Path
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
APP_NAME = "SMARAN.AI"
ENTRY = os.path.join(ROOT, "desktop_app.py")
ICON = os.path.join(ROOT, "smaran.ico")
PNG_ICON = os.path.join(ROOT, "website", "assets", "logo.png")
FRONTEND_DIST = os.path.join(ROOT, "backend", "frontend_dist")
# Written last into a finished app folder; a tree without it is incomplete.
BUILD_COMPLETE_MARKER = ".build-complete"

# Packages PyInstaller cannot discover through dynamic imports.
HIDDEN_IMPORTS = [
    "app.main",
    # Routers reached only through app.main. They are picked up by following
    # its imports, but naming them means a rename can never silently drop a
    # whole feature out of the build.
    "app.companion",
    "app.tray_icon",       # imported only when the window closes (desktop_app)
    "app.app_lock",
    # Imported inside a try, so a miss here would disable the store check
    # silently in the frozen build - which is the one that matters.
    "app.db_guard",
    # Linux only, and absent on Windows - the import that uses it is guarded.
    "app.web_intents",
    "app.password_policy",
    "app.updates",
    "app.desktop_agent",
    "app.plugin_routes",
    "app.local_engine",
    # MCP is registered inside a try, so a static scan does not follow it.
    # Without these the packaged build silently has no MCP support at all.
    "app.mcp",
    "app.mcp.client",
    "app.mcp.manager",
    "app.mcp.routes",
    # Pictures and video are registered the same way. Both are made in the
    # cloud (the on-device engine was removed on 2026-11-09).
    "app.video",
    "app.video.routes",
    "app.video.continuity",
    "app.capability",
    "app.tts",
    "app.tts.kokoro",
    "app.imaging",
    "app.imaging.routes",
    "app.media",
    "app.media.extract",
    "app.media.routes",
    # QR rendering. The import sits inside the endpoint so the module loads
    # without it, which also meant PyInstaller's static scan never saw it and
    # the packaged build shipped without the library.
    "segno",
    "app.gateway.whatsapp_bot",
    "app.gateway.discord_bot",
    "websockets.sync.client",
    "uvicorn.logging",
    "uvicorn.loops.auto",
    "uvicorn.protocols.http.auto",
    "uvicorn.protocols.websockets.auto",
    "uvicorn.lifespan.on",
    "webview",
    "webview.platforms.winforms",
    "edge_tts",
    "passlib.handlers.bcrypt",
    "sqlalchemy.dialects.sqlite",
    "email_validator",
]

def _ensure_nltk_data() -> str:
    r"""Fetch the corpora g2p-en needs, so the build does not depend on luck.

    --collect-all g2p_en gathers whatever nltk data is already on the machine.
    On the machine these builds were made on, cmudict and the tagger happened
    to be in %APPDATA%\nltk_data because something had downloaded them once.
    On a clean machine - a new laptop, a CI runner - they are not there, the
    build succeeds anyway, and the installer ships an offline voice that
    cannot start. That is the same class of silent gap as the missing
    onnxruntime extension, so it is closed the same way: the build fetches
    what it needs instead of assuming.
    """
    try:
        import nltk
    except ImportError:
        raise RuntimeError("nltk is required to package offline voice data")

    corpus_dir = os.environ.get("SMARAN_BUILD_NLTK_DIR") or os.path.join(ROOT, ".cache", "build-nltk")
    os.makedirs(corpus_dir, exist_ok=True)
    os.environ["NLTK_DATA"] = corpus_dir
    nltk.data.path[:] = [corpus_dir]

    for package, probe in (("cmudict", "corpora/cmudict"),
                           ("averaged_perceptron_tagger", "taggers/averaged_perceptron_tagger"),
                           ("averaged_perceptron_tagger_eng", "taggers/averaged_perceptron_tagger_eng")):
        try:
            nltk.data.find(probe)
        except LookupError:
            print(f"[build] fetching nltk {package}...")
            try:
                nltk.download(package, download_dir=corpus_dir, quiet=True, raise_on_error=True)
            except Exception as exc:
                raise RuntimeError(f"Required voice corpus {package} could not be fetched") from exc
    return corpus_dir


def _extra_binaries() -> list:
    """Native modules PyInstaller's own hooks fail to find.

    onnxruntime's hook asks for onnxruntime.capi.onnxruntime_pybind11_state
    as a hidden import and the build log answers:

        ERROR: Hidden import 'onnxruntime.capi.onnxruntime_pybind11_state'
        not found

    It carries on and produces a build with onnxruntime's DLLs but without
    the .pyd that `import onnxruntime` actually needs, so the import fails at
    runtime in a way nothing at build time complains about.

    That one missing file was both voice failures. Dictation asks
    faster-whisper to run with vad_filter=True, and its voice-activity filter
    needs onnxruntime - so every attempt ended in "Applying the VAD filter
    requires the onnxruntime package" and came back as an empty transcript.
    The offline voice needs it too.

    Located rather than hardcoded: a path written down here would be this
    machine's, and would rot the moment Python moved.
    """
    found = []
    try:
        import onnxruntime

        capi = os.path.join(os.path.dirname(onnxruntime.__file__), "capi")
        # .pyd on Windows, .so on Linux. Looking only for .pyd on Linux found
        # nothing and said nothing, which is the same silent half-built voice
        # this whole function exists to prevent.
        suffix = ".pyd" if os.name == "nt" else ".so"
        for name in os.listdir(capi):
            if name.endswith(suffix):
                found.append((os.path.join(capi, name), os.path.join("onnxruntime", "capi")))
    except Exception as exc:
        print(f"[build] onnxruntime binaries not located ({exc}); "
              "the offline voice and dictation will not work in this build.")
    return found


# Packages that ship data files / metadata they read at runtime.
COLLECT_ALL = [
    "chromadb",
    "faster_whisper",
    "deep_translator",
    "tokenizers",
    "tiktoken_ext",
    # The offline voice. Both are installed in the build environment and
    # neither was being collected, so the packaged app reported
    # "text-to-speech-offline: needs onnxruntime and g2p-en" and Speak fell
    # back to the online voice - which is why speaking worked from source and
    # not from the installer. onnxruntime also carries native libraries that
    # only --collect-all brings along.
    "onnxruntime",
    "g2p_en",
    # ChromaDB imports google.protobuf, and collecting chromadb does not bring
    # it: protobuf is a separate distribution living under the `google`
    # namespace package, and PyInstaller took only its compiled `_upb`
    # extension. `google.protobuf.message` then existed but was empty, so
    # ChromaManager raised "no attribute 'FrozenInstanceError'" on startup and
    # the pipeline set itself to None.
    #
    # Nothing failed after that. add_chunks is guarded by `and
    # self.chroma_manager`, so uploading a document returned a normal 200 with
    # a document record while indexing silently did nothing, and the assistant
    # simply never cited a file the user had given it. Only visible in the
    # frozen app - from source, protobuf is on the path and this works.
    "google.protobuf",
    # Pillow, whole: picture handling across the app (screenshots, vision,
    # the Drive) uses parts a static scan does not always see.
    "PIL",
    # PyMuPDF 2.0 activates its layout analyser on import, and that reads
    # ONNX models and YAML configs from pymupdf/layout/resources. Without
    # them the packaged backend stopped at import - "No such file ...
    # layout_rf2.4.1+imf1.yaml" - and the app opened to nothing. A clean
    # release runner installs 2.0, so every build from 1.1.18 on needs this.
    "pymupdf",
]

# Optional heavy dependencies that ChromaDB advertises but SMARAN.AI never uses:
# embeddings run through Ollama, and no local model is executed in-process.
# Excluding them removes roughly a gigabyte from the bundle.
EXCLUDES = [
    # The AWS SDK is never imported by this app; PyInstaller only picks it up
    # transitively. It also ships thousands of deeply nested data files whose
    # paths overflow the Windows 260-character limit, which aborted the
    # installer compile part-way through botocore's endpoint rule sets.
    "boto3",
    "botocore",
    "s3transfer",
    "torch",
    "torchvision",
    "torchaudio",
    "transformers",
    "polars",
    "faiss",
    "sklearn",
    "scikit-learn",
    "tensorflow",
    "matplotlib",
    "IPython",
    "notebook",
    "pytest",
    "PyInstaller",
    # Never used by the app (pictures and video are made in the cloud); left
    # in, the build machine's copies drag in scipy, pandas and networkx -
    # 85 MB nothing uses.
    "diffusers",
    "networkx",
    "accelerate",
    "scipy",
    "pandas",
    # SMARAN.AI never uses tkinter (UI runs in WebView2 / browser). Leaving it
    # unexcluded lets `PIL.ImageTk` pull `_tkinter.pyd` and `pyi_rth__tkinter`
    # into the bundle, which crashes at startup on Python 3.14 / Tcl 9 with
    # `FileNotFoundError: Tcl data directory "...\_tcl_data" not found`.
    "tkinter",
    "_tkinter",
    "tcl",
    "tk",
    "PIL.ImageTk",
    "PIL._tkinter_finder",
]


def _ensure_frontend_built() -> None:
    index = os.path.join(FRONTEND_DIST, "index.html")
    if os.path.isfile(index):
        return
    print("[build] frontend_dist missing — building the UI first...")
    subprocess.run(["npx", "vite", "build"], cwd=os.path.join(ROOT, "frontend"),
                   check=True, shell=os.name == "nt")


def _remove_dir(path: Path, attempts: int = 10) -> None:
    """Delete a build folder, waiting out a scanner holding a file in it.

    rmtree(ignore_errors=True) failed silently while Windows Defender still
    held files Vite had just written, and the next step stopped on "Cannot
    create a file when that file already exists" - pointing at the wrong
    thing. Retried here, then said plainly if it still cannot be removed.
    """
    import stat
    import time

    def writable_then_retry(function, failed_path, _exc):
        # A read-only file or folder: rmtree cannot delete it on Windows, and
        # with ignore_errors it said nothing, so the scan wait ran out instead.
        try:
            os.chmod(failed_path, stat.S_IWRITE)
            function(failed_path)
        except OSError:
            pass

    for attempt in range(attempts):
        shutil.rmtree(path, onexc=writable_then_retry)
        if not path.exists():
            return
        time.sleep(0.6 * (attempt + 1))   # about 30 s in all - a scan of a fresh build took over 10
    raise RuntimeError("Could not remove %s - a program is holding a file in it. "
                       "Close it (or wait for the antivirus scan) and build again." % path)


def build(onefile: bool = False, output_root: str = ROOT, incremental: bool = False) -> int:
    _ensure_frontend_built()
    output = Path(output_root).resolve()
    if not output.is_relative_to(Path(ROOT).resolve()):
        raise ValueError("Build output must stay inside the SMARAN.AI folder")
    scratch = output / "build" / "_dist"
    if not scratch.resolve().is_relative_to(output):
        raise ValueError("Build scratch directory escapes its output root")
    scratch.parent.mkdir(parents=True, exist_ok=True)
    # Freeze the asset set before analysis: Vite replaces hash-named files,
    # which otherwise vanish while a long PyInstaller build is collecting them.
    web_snapshot = output / "build" / "frontend_dist"
    if not web_snapshot.resolve().is_relative_to(output):
        raise ValueError("Frontend snapshot escapes its output root")
    _remove_dir(web_snapshot)
    shutil.copytree(FRONTEND_DIST, web_snapshot)
    # PyInstaller owns this scratch output. Existing dist artifacts remain
    # available until a replacement has built successfully.
    _remove_dir(scratch)
    corpus_dir = _ensure_nltk_data()

    sep = ";" if os.name == "nt" else ":"
    cmd = [
        sys.executable, "-m", "PyInstaller",
        "--noconfirm",
        "--distpath", str(scratch),
        "--workpath", str(output / "build" / "work"),
        "--specpath", str(output / "build"),
        "--windowed",                      # no console window
        "--name", APP_NAME,
        "--onefile" if onefile else "--onedir",
        # Bundle the backend package and the prebuilt UI.
        "--paths", os.path.join(ROOT, "backend"),
        "--add-data", f"{web_snapshot}{sep}frontend_dist",
        "--add-data", f"{corpus_dir}{sep}nltk_data",
        # "Hey Jarvis" (app.pc_wake): openWakeWord's models, beside the code that loads them.
        "--add-data", f"{os.path.join(ROOT, 'backend', 'app', 'wake_models')}{sep}app/wake_models",
    ]
    if not incremental:
        cmd.append("--clean")

    # PyInstaller wants a .ico on Windows and a .png elsewhere; handing it the
    # wrong one is a warning at best and a failed build at worst.
    art = ICON if os.name == "nt" else PNG_ICON
    if os.path.isfile(art):
        cmd += ["--icon", art]

    for source, destination in _extra_binaries():
        cmd += ["--add-binary", f"{source}{sep}{destination}"]

    # The whole standard library, for the packages fetched later - see the
    # hook. A hook rather than 500 --hidden-import flags, which would take the
    # command line close to Windows' 32K limit.
    cmd += ["--additional-hooks-dir", os.path.join(ROOT, "packaging", "pyinstaller_hooks")]
    for module in HIDDEN_IMPORTS:
        if sys.platform.startswith("linux") and module.startswith("webview"):
            continue
        cmd += ["--hidden-import", module]
    for package in COLLECT_ALL:
        if sys.platform.startswith("linux") and package == "tiktoken_ext":
            # Namespace extension modules contain code, not package resources.
            cmd += ["--collect-submodules", package]
            continue
        if sys.platform.startswith("linux") and package == "onnxruntime":
            # Inference needs the runtime and its libraries, not quantization
            # tooling whose optional `onnx` dependency is absent from releases.
            cmd += ["--collect-data", package, "--collect-binaries", package]
            continue
        cmd += ["--collect-all", package]
    for package in EXCLUDES:
        cmd += ["--exclude-module", package]
    if sys.platform.startswith("linux"):
        # desktop_app._open_window intentionally uses an installed browser on
        # Linux. Collecting pywebview anyway drags in GTK/Qt and thousands of
        # system icons, despite none of them being reachable at runtime.
        for package in ("webview", "gi", "PyQt5", "PyQt6", "PySide2", "PySide6"):
            cmd += ["--exclude-module", package]

    cmd.append(ENTRY)

    print("[build] running PyInstaller...")
    result = subprocess.run(cmd, cwd=ROOT)
    if result.returncode == 0:
        # Ensure pymupdf-layout ONNX files with URL-encoded '%2B' also exist with literal '+'
        _onnx_dir = os.path.join(scratch, APP_NAME, "_internal", "pymupdf", "layout", "resources", "onnx")
        if os.path.isdir(_onnx_dir):
            for _fname in os.listdir(_onnx_dir):
                if "%2B" in _fname:
                    _dst_name = _fname.replace("%2B", "+")
                    _src_p = os.path.join(_onnx_dir, _fname)
                    _dst_p = os.path.join(_onnx_dir, _dst_name)
                    if not os.path.exists(_dst_p):
                        shutil.copy2(_src_p, _dst_p)
        # Into the place the installer and everything else expect.
        produced = os.path.join(scratch, APP_NAME)
        final = os.path.join(output, "dist", APP_NAME)
        os.makedirs(os.path.dirname(final), exist_ok=True)
        if os.path.isdir(produced):
            # Replace, rather than merge into what was already there.
            #
            # This copied entry by entry with dirs_exist_ok=True, which adds
            # and overwrites but never removes, so anything the new build no
            # longer produces survived from the last one. Vite names frontend
            # bundles by content hash, so every release leaves a complete set
            # behind: the 2.10.39 payload carried 183 dead asset files from
            # 2.10.37 and 2.10.38, 14 MB of a folder the installer wraps
            # whole, and it would have kept growing with each release.
            #
            # Moved aside, not deleted in place.
            #
            # This first did rmtree(final, ignore_errors=True) followed by
            # copytree. With the app running, Windows holds its files open:
            # rmtree deleted what it could, swallowed the failures because of
            # ignore_errors, and left a partial directory behind. copytree then
            # died on it with FileExistsError - after the previous build had
            # already been gutted. The running app started answering "SPA entry
            # index.html not found in frontend_dist", because its own frontend
            # had been deleted underneath it.
            #
            # os.rename is atomic and fails immediately if anything in the tree
            # is locked, before a single file is lost. Only once the new build
            # is safely in place is the old one removed.
            previous = final + ".previous"
            shutil.rmtree(previous, ignore_errors=True)
            if os.path.isdir(final):
                try:
                    os.rename(final, previous)
                except OSError as exc:
                    raise SystemExit(
                        "Cannot replace %s: %s\n"
                        "SMARAN.AI is most likely still running - close it and "
                        "build again. Nothing has been changed." % (final, exc)
                    ) from exc
            # Copied beside the target, then renamed into place.
            #
            # copytree straight into `final` left a half-copied app there when
            # the build was interrupted: 23 of 183 entries, binary and web
            # bundle included. The Linux packager saw both, took the app as
            # current, and built a .deb with no Python runtime in it. A copy
            # that stops now leaves only `.partial`, which nothing reads, and
            # the marker inside says the tree is whole.
            partial = final + ".partial"
            shutil.rmtree(partial, ignore_errors=True)
            try:
                shutil.copytree(produced, partial)
                with open(os.path.join(partial, BUILD_COMPLETE_MARKER), "w", encoding="utf-8") as mark:
                    mark.write("complete\n")
                os.rename(partial, final)
            except Exception:
                shutil.rmtree(partial, ignore_errors=True)
                # Put back what was there rather than leaving nothing.
                if os.path.isdir(previous) and not os.path.isdir(final):
                    os.rename(previous, final)
                raise
            shutil.rmtree(previous, ignore_errors=True)
        else:
            # --onefile produces a single executable, not a folder, so there
            # is no directory to create here - only dist/ itself, which the
            # makedirs above already ensured.
            tail = ".exe" if os.name == "nt" else ""
            if os.path.isfile(produced + tail):
                shutil.copy2(produced + tail,
                             os.path.join(output, "dist", APP_NAME + tail))
        shutil.rmtree(scratch, ignore_errors=True)

    if result.returncode != 0:
        print("[build] FAILED", file=sys.stderr)
        return result.returncode

    tail = ".exe" if os.name == "nt" else ""
    target = (os.path.join(output, "dist", f"{APP_NAME}{tail}") if onefile
              else os.path.join(output, "dist", APP_NAME, f"{APP_NAME}{tail}"))
    print(f"[build] done -> {target}")
    return 0


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--onefile", action="store_true")
    parser.add_argument("--output-root", default=ROOT)
    parser.add_argument("--incremental", action="store_true", help="Reuse PyInstaller dependency analysis when its inputs are unchanged")
    options = parser.parse_args()
    raise SystemExit(build(onefile=options.onefile, output_root=options.output_root, incremental=options.incremental))
