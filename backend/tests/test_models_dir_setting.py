"""Where downloaded models are kept: chosen in Settings, models moved there."""
import os

from app import desktop_prefs


def test_choosing_a_folder_moves_the_downloaded_models(tmp_path, monkeypatch):
    data = tmp_path / "data"
    old_hub = data / "models" / "hub"
    (old_hub / "models--x--small").mkdir(parents=True)
    (old_hub / "models--x--small" / "weights.bin").write_bytes(b"12345")
    (old_hub / "CACHEDIR.TAG").write_text("tag")
    monkeypatch.setattr(desktop_prefs.settings, "DATA_DIR", str(data))
    monkeypatch.setenv("HF_HOME", str(data / "models"))
    target = tmp_path / "d-drive" / "smaran-models"

    out = desktop_prefs.save({"models_dir": str(target), "move_existing": True})
    assert out["errors"] == []
    for t in [t for t in __import__("threading").enumerate() if t.name == "models-move"]:
        t.join(10)
    assert (target / "hub" / "models--x--small" / "weights.bin").read_bytes() == b"12345"
    assert not (old_hub / "models--x--small").exists()
    status = desktop_prefs.status()
    assert status["models_dir"] == str(target) and status["models_dir_restart_needed"] is True
    assert status["models_move"]["state"] == "done" and status["models_move"]["moved"] == 1


def test_a_folder_that_cannot_be_made_is_refused(tmp_path, monkeypatch):
    monkeypatch.setattr(desktop_prefs.settings, "DATA_DIR", str(tmp_path))
    blocker = tmp_path / "file.txt"
    blocker.write_text("x")
    out = desktop_prefs.save({"models_dir": str(blocker / "inside")})
    assert out["errors"] and "cannot be used" in out["errors"][0]
    assert desktop_prefs.load()["models_dir"] == ""


def test_desktop_app_reads_the_folder_at_start(tmp_path, monkeypatch):
    import json
    import sys
    from pathlib import Path
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
    import desktop_app
    target = tmp_path / "models-elsewhere"
    target.mkdir()
    (tmp_path / "desktop_prefs.json").write_text(json.dumps({"models_dir": str(target)}))
    monkeypatch.setattr(desktop_app, "_user_data_dir", lambda: str(tmp_path))
    for key in ("DATA_DIR", "HF_HOME", "HUGGINGFACE_HUB_CACHE"):
        monkeypatch.delenv(key, raising=False)
    try:
        desktop_app._prepare_environment()
    except Exception:  # noqa: BLE001 - later steps need the frozen bundle; the folders are set first
        pass
    assert os.environ["HF_HOME"] == str(target)
    assert os.environ["HUGGINGFACE_HUB_CACHE"] == os.path.join(str(target), "hub")


def test_speech_and_voice_models_follow_the_models_folder(tmp_path, monkeypatch):
    from app import desktop_prefs
    chosen = tmp_path / "D-models"
    legacy = tmp_path / "data" / "kokoro"
    monkeypatch.setenv("HF_HOME", str(chosen))
    # Nothing downloaded yet: it goes to the chosen folder.
    assert desktop_prefs.model_folder("kokoro", str(legacy)) == str(chosen / "kokoro")
    # Already downloaded in the old place: used from there, not fetched again.
    legacy.mkdir(parents=True)
    (legacy / "model.onnx").write_bytes(b"x")
    assert desktop_prefs.model_folder("kokoro", str(legacy)) == str(legacy)
    # Once moved, the chosen folder wins.
    (chosen / "kokoro").mkdir(parents=True)
    (chosen / "kokoro" / "model.onnx").write_bytes(b"x")
    assert desktop_prefs.model_folder("kokoro", str(legacy)) == str(chosen / "kokoro")


def test_moving_models_carries_speech_and_voice_too(tmp_path, monkeypatch):
    from app import desktop_prefs
    old_root = tmp_path / "old"
    (old_root / "hub" / "models--a--b").mkdir(parents=True)
    (old_root / "faster-whisper" / "x").mkdir(parents=True)
    data = tmp_path / "data"
    (data / "kokoro").mkdir(parents=True)
    (data / "kokoro" / "voice.bin").write_bytes(b"v")
    monkeypatch.setattr(desktop_prefs.settings, "DATA_DIR", str(data))
    new_root = tmp_path / "new"
    desktop_prefs._move_models(str(old_root / "hub"), str(new_root / "hub"))
    assert desktop_prefs.move_state["state"] == "done", desktop_prefs.move_state
    assert (new_root / "hub" / "models--a--b").is_dir()
    assert (new_root / "faster-whisper" / "x").is_dir()
    assert (new_root / "kokoro" / "voice.bin").is_file()
