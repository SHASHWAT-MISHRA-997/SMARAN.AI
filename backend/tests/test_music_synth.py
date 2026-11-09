"""Music composed on this computer: a real WAV that follows the description."""
import io
import wave

from app import music_synth


def test_words_decide_the_arrangement():
    lofi = music_synth.guess("calm lo-fi beat with soft piano and rain")
    assert lofi["style"] == "lofi" and lofi["rain"] and "piano" in lofi["instruments"]
    edm = music_synth.guess("fast energetic EDM dance track")
    assert edm["style"] == "electronic" and edm["tempo"] >= 120
    sad = music_synth.guess("sad piano at night")
    assert sad["scale"] == "minor" and sad["tempo"] <= 80 and "drums" not in sad["instruments"]


def test_a_model_plan_is_cleaned_not_trusted():
    plan = music_synth._clean({"tempo": 999, "key": "h", "progression": [1, 9, "x"], "instruments": ["kazoo"]},
                              music_synth.guess("pop song"))
    assert plan["tempo"] == 170 and plan["key"] in music_synth.NOTE and plan["instruments"]


def test_render_makes_stereo_wav_of_the_length_asked():
    audio = music_synth.render(music_synth.guess("upbeat pop"), seconds=8, seed=1)
    with wave.open(io.BytesIO(audio)) as w:
        assert w.getnchannels() == 2 and w.getframerate() == music_synth.RATE
        assert 8 <= w.getnframes() / w.getframerate() <= 10
