"""Build unsigned Microsoft Store MSIX from the existing PyInstaller folder.

No credentials, personal data or non-commercial wake models are packaged.
Store signing is performed by Microsoft after certification.
"""
from pathlib import Path
import hashlib
import json
import shutil
import subprocess
import argparse
import xml.etree.ElementTree as ET
from datetime import datetime
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "build" / "microsoft-store"
STAGE = OUT / ("payload-" + datetime.now().strftime("%Y%m%d-%H%M%S"))
SOURCE = ROOT / "dist" / "SMARAN.AI"
EXCLUDED = {"hey_smaran.onnx", "hey_jarvis_v0.1.onnx"}

def ignore(directory, names):
    # python-docx uses default.docx. The expanded source template is a build
    # artifact; its [Content_Types].xml filename is invalid in MSIX part URIs.
    normalized = Path(directory).as_posix()
    skip_template = normalized.endswith("/docx/templates")
    skip_frontend = normalized.endswith("/_internal")
    return [name for name in names if name in EXCLUDED or name == "__pycache__" or (skip_template and name == "default-docx-template") or (skip_frontend and name == "frontend_dist")]

def _makeappx() -> Path:
    """The newest installed SDK's x64 makeappx. One version was hard-coded,
    and a machine with a newer SDK (10.0.26100) could not build at all."""
    kits = Path(r"C:\Program Files (x86)\Windows Kits\10\bin")
    found = sorted(kits.glob(r"10.*\x64\makeappx.exe"),
                   key=lambda p: tuple(int(x) for x in p.parent.parent.name.split(".")))
    if not found:
        raise RuntimeError("makeappx.exe not found: install the Windows 10/11 SDK")
    return found[-1]


def main(source: Path = SOURCE, output: Path = OUT):
    source = source.resolve()
    output = output.resolve()
    if not source.is_relative_to(ROOT.resolve()) or not output.is_relative_to(ROOT.resolve()):
        raise RuntimeError("Store source and output must stay inside the SMARAN.AI folder")
    if not (source / "SMARAN.AI.exe").is_file():
        raise RuntimeError("Run build_exe.py first")
    store_ui = output / "frontend"
    if not (store_ui / "index.html").is_file():
        raise RuntimeError("Build frontend with VITE_STORE_BUILD=1 into build/microsoft-store/frontend first")
    stage = output / ("payload-" + datetime.now().strftime("%Y%m%d-%H%M%S"))
    if stage.exists():
        raise RuntimeError(f"Staging directory already exists: {stage}. Use a fresh staging directory to avoid stale files.")
    output.mkdir(parents=True, exist_ok=True)
    shutil.copytree(source, stage, ignore=ignore)
    def ignore_character_assets(directory, names):
        return [name for name in names if name in {"characters", "avatar-video"}]
    shutil.copytree(store_ui, stage / "_internal" / "frontend_dist")
    shutil.copy2(Path(__file__).with_name("AppxManifest.xml"), stage / "AppxManifest.xml")
    for name in ("LICENSE", "THIRD-PARTY-NOTICES.md"):
        shutil.copy2(ROOT / name, stage / name)
    (stage / "STORE-EDITION.txt").write_text("Microsoft Store edition: offers Energy Core, Myra and Amarya; owner confirmed redistribution permission on 2026-11-10. Non-commercial wake-word models are excluded; activate voice manually.\n", encoding="utf-8")
    assets = stage / "Assets"
    assets.mkdir()
    with Image.open(ROOT / "smaran.ico") as original:
        icon = original.convert("RGBA")
        for name, size in (("StoreLogo", 50), ("Square44x44Logo", 44), ("Square150x150Logo", 150)):
            icon.resize((size, size), Image.Resampling.LANCZOS).save(assets / f"{name}.png")
    files = list(stage.rglob("*"))
    public_ca_files = {"_internal/certifi/cacert.pem", "_internal/grpc/_cython/_credentials/roots.pem"}
    forbidden = [p for p in files if p.is_file() and (p.name in EXCLUDED or p.name.startswith(".env") or p.suffix.lower() in {".db", ".sqlite", ".sqlite3", ".jks", ".pfx", ".log"} or (p.suffix.lower() == ".pem" and p.relative_to(stage).as_posix() not in public_ca_files))]
    if forbidden:
        raise RuntimeError(f"Forbidden package files: {forbidden}")
    internal_dir = stage / "_internal"
    has_tkinter_bin = any((internal_dir / name).exists() for name in ("_tkinter.pyd", "tcl90.dll", "tcl86t.dll"))
    if has_tkinter_bin and not (internal_dir / "_tcl_data").is_dir():
        raise RuntimeError(
            "Broken tkinter runtime detected: _tkinter/tcl DLLs are bundled without _tcl_data "
            "(causes pyi_rth__tkinter FileNotFoundError on startup). Exclude tkinter in build_exe.py."
        )
    sdk = _makeappx()
    identity = ET.parse(stage / "AppxManifest.xml").getroot().find("{http://schemas.microsoft.com/appx/manifest/foundation/windows10}Identity")
    version = identity.attrib["Version"]
    if not version.endswith(".0"):
        raise RuntimeError(f"Microsoft Store requires the 4th (revision) version field to be 0, got {version!r}")
    package = output / f"SMARAN.AI_{version}_x64_store.msix"
    with (output / "makeappx.log").open("w", encoding="utf-8") as log:
        subprocess.run([str(sdk), "pack", "/v", "/o", "/d", str(stage), "/p", str(package)], stdout=log, stderr=subprocess.STDOUT, check=True)
    report = {"package": str(package), "package_version": version, "bytes": package.stat().st_size,
              "sha256": hashlib.file_digest(package.open("rb"), "sha256").hexdigest(),
              "excluded_wake_models": sorted(EXCLUDED), "signed": False,
              "excluded_character_assets": [],
              "runtime_validation": "pending", "store_id": "9P5GW587VP6G"}
    shutil.rmtree(stage, ignore_errors=True)
    (output / "build-report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=SOURCE)
    parser.add_argument("--output", type=Path, default=OUT)
    args = parser.parse_args()
    main(args.source, args.output)
