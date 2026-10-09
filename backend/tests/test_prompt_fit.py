"""Prompts written for chat models, made fit for picture and video models."""
from app.prompt_fit import fit, split_negative

PASTED = """**Prompt: A city in 2050**

Create a photorealistic city at dusk with flying trams.

**Negative prompt:** cartoon, blurry, extra limbs, watermarks.

**Output:** Cinematic, 16:9."""


def test_the_negative_section_comes_out_and_the_rest_stays():
    positive, negative = split_negative(PASTED)
    assert negative == "cartoon, blurry, extra limbs, watermarks"
    assert "cartoon" not in positive and "**" not in positive
    assert "flying trams" in positive and "Cinematic, 16:9" in positive


def test_a_prompt_without_one_is_only_tidied():
    positive, negative = split_negative("a red kite over green hills")
    assert negative is None and positive.startswith("a red kite")


def test_a_long_prompt_is_cut_at_a_sentence_and_says_so():
    text = "One sentence here. " * 200
    kept, note = fit(text, 500, "Pollinations")
    assert len(kept) <= 500 and kept.endswith(".")
    assert "Pollinations" in note and str(len(text.strip())) in note
    assert fit("short", 500, "x") == ("short", None)


def test_a_long_prompt_is_accepted_and_errors_read_as_a_sentence():
    from fastapi.testclient import TestClient
    from app.main import app, _validation_sentence
    sentence = _validation_sentence([{"type": "string_too_long", "loc": ["body", "prompt"],
                                      "input": "x" * 30000, "ctx": {"max_length": 20000}}])
    assert sentence == "The prompt is too long: 30000 characters, and the most is 20000."


def test_a_downloaded_model_is_known_from_the_folder(tmp_path, monkeypatch):
    from huggingface_hub import constants
    from app.imaging.engine import is_downloaded
    monkeypatch.setattr(constants, "HF_HUB_CACHE", str(tmp_path))
    assert not is_downloaded("org/model")
    (tmp_path / "models--org--model" / "snapshots" / "abc").mkdir(parents=True)
    assert is_downloaded("org/model")
