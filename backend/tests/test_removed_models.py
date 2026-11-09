"""A removed model stays removed, even when its files survive the delete."""
import os

from app import models_catalog


def test_removed_model_is_never_listed_again(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    monkeypatch.setattr(models_catalog, "find_complete_model_snapshot", lambda model_id: "/still/there")
    assert models_catalog.check_download_status("Qwen/Qwen3-VL-4B-Instruct")
    models_catalog.mark_removed("Qwen/Qwen3-VL-4B-Instruct")
    assert not models_catalog.check_download_status("Qwen/Qwen3-VL-4B-Instruct")
    assert os.path.isfile(os.path.join(tmp_path, "models", "removed_models.json"))


def test_downloading_again_brings_it_back(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    monkeypatch.setattr(models_catalog, "find_complete_model_snapshot", lambda model_id: "/x")
    models_catalog.mark_removed("m")
    models_catalog.unmark_removed("m")
    assert models_catalog.check_download_status("m")


def test_a_damaged_list_counts_as_empty(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    os.makedirs(tmp_path / "models")
    (tmp_path / "models" / "removed_models.json").write_text("{not json", encoding="utf-8")
    assert models_catalog.removed_models() == set()
