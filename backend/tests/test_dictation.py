"""Dictation: the recorder writes a valid WAV, a too-short press writes nothing,
and the transcript goes to the paste routine."""

import sys
import time
import wave

import pytest

from app import desktop_prefs, dictation
from app.config import settings

# A second of quiet room, then half a second of a loud voice: the recorder's
# speech check (dictation.has_speech) lets it through.
SPEECH = __import__("array").array("h", [40 * (i % 3 - 1) for i in range(dictation.RATE)]
                                   + [int(6000 * __import__("math").sin(i / 3)) for i in range(dictation.RATE // 2)]).tobytes()


@pytest.fixture(autouse=True)
def own_prefs(monkeypatch, tmp_path):
    """Settings of its own: never the real dictionary or style."""
    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))


def test_wav_is_16k_mono(tmp_path):
    pcm = SPEECH   # one second
    path = dictation._write_wav(pcm)
    try:
        with wave.open(path) as w:
            assert (w.getframerate(), w.getnchannels(), w.getsampwidth()) == (16000, 1, 2)
            assert w.getnframes() == len(SPEECH) // 2
    finally:
        import os
        os.remove(path)


def test_short_press_writes_nothing(monkeypatch):
    pasted = []
    monkeypatch.setattr("app.pc_direct._paste_text", pasted.append, raising=False)
    dictation._finish(b"\x00" * 100)
    assert pasted == []
    assert dictation._state["busy"] is False


def test_words_are_pasted(monkeypatch):
    pasted = []
    monkeypatch.setattr("app.utils._transcribe_local_media", lambda path, lang, live, hint='': " namaste duniya ")
    monkeypatch.setattr("app.pc_direct._paste_text", pasted.append)
    dictation._finish(SPEECH)
    assert pasted == ["Namaste duniya."]          # tidy, the default style
    assert dictation._state["last_chars"] == len("Namaste duniya.")


def test_silence_says_why(monkeypatch):
    monkeypatch.setattr("app.utils._transcribe_local_media", lambda path, lang, live, hint='': "")
    monkeypatch.setattr("app.pc_direct._paste_text", lambda text: pytest.fail("nothing to paste"))
    dictation._finish(SPEECH)
    assert "Nothing was heard" in dictation._state["error"]


@pytest.mark.skipif(sys.platform != "win32", reason="winmm")
def test_microphone_records_or_explains():
    """On a machine with a microphone this records real audio; without one,
    the error names the setting to check instead of a bare code."""
    recorder = dictation._Recorder()
    try:
        recorder.start()
    except RuntimeError as exc:
        assert "Microphone" in str(exc) or "microphone" in str(exc)
        return
    import time
    time.sleep(0.6)
    pcm = recorder.stop()
    assert len(pcm) > dictation.RATE   # over half a second of 16-bit samples


# --- shaping (Wispr Flow's half) ---------------------------------------------------

def test_tidy_drops_fillers_and_stutters_but_not_meant_repeats():
    assert dictation.tidy("um so the the build uh passed") == "So the build passed."
    assert dictation.tidy("I I think, hmm, yes?") == "I think, yes?"
    assert dictation.tidy("jaldi jaldi aao") == "Jaldi jaldi aao."
    assert dictation.tidy("धीरे धीरे चलो") == "धीरे धीरे चलो"          # Devanagari: no capital, no full stop
    assert dictation.tidy("umbrella under the hammock") == "Umbrella under the hammock."


def test_dictionary_spells_words_its_way_and_primes_the_recogniser(monkeypatch):
    prefs = {"dictation_words": ["SMARAN", "smaran ai => SMARAN.AI", "Shashwat"]}
    assert dictation.apply_words("open smaran ai and ask shashwat about smaran", prefs) == (
        "open SMARAN.AI and ask Shashwat about SMARAN")
    hints = []
    desktop_prefs.save({"dictation_words": prefs["dictation_words"], "dictation_style": "as_spoken"})
    monkeypatch.setattr("app.utils._transcribe_local_media",
                        lambda path, lang, live, hint="": hints.append(hint) or "hi shashwat")
    pasted = []
    monkeypatch.setattr("app.pc_direct._paste_text", pasted.append)
    dictation._finish(SPEECH)
    assert hints == ["SMARAN, SMARAN.AI, Shashwat"] and pasted == ["hi Shashwat"]


def test_a_snippet_is_said_whole_or_not_at_all(monkeypatch):
    desktop_prefs.save({"dictation_snippets": [{"say": "my address", "text": "12 MG Road, Pune"}]})
    pasted = []
    monkeypatch.setattr("app.pc_direct._paste_text", pasted.append)
    for heard in ("My address.", "my address changed"):
        monkeypatch.setattr("app.utils._transcribe_local_media", lambda path, lang, live, hint="", h=heard: h)
        dictation._finish(SPEECH)
    assert pasted == ["12 MG Road, Pune", "My address changed."]


def test_ai_style_uses_the_model_and_falls_back_to_tidy(monkeypatch):
    desktop_prefs.save({"dictation_style": "formal"})
    asked = []

    async def model(messages, task="", wait=0, tries=0):
        asked.append(messages[1]["content"])
        return "Could you send the report today?"
    monkeypatch.setattr("app.agent.loop._ask_best_cloud", model)
    monkeypatch.setattr("app.utils._transcribe_local_media", lambda path, lang, live, hint="": "um send report today")
    pasted = []
    monkeypatch.setattr("app.pc_direct._paste_text", pasted.append)
    dictation._finish(SPEECH)
    assert pasted == ["Could you send the report today?"]
    assert "<dictation>\num send report today\n</dictation>" in asked[0]   # marked as material

    async def nobody(messages, task="", wait=0, tries=0):
        return None
    monkeypatch.setattr("app.agent.loop._ask_best_cloud", nobody)
    dictation._finish(SPEECH)
    assert pasted[-1] == "Send report today." and "tidied on this computer" in dictation._state["error"]


def test_command_mode_rewrites_the_selection(monkeypatch):
    monkeypatch.setattr("app.pc_direct._copy_selection", lambda: "we was late")
    monkeypatch.setattr(dictation._recorder, "start", lambda: None)
    monkeypatch.setattr(dictation._recorder, "stop", lambda: SPEECH)
    monkeypatch.setattr(dictation, "_beep", lambda rising: None)
    monkeypatch.setattr("app.utils._transcribe_local_media", lambda path, lang, live, hint="": "fix the grammar")
    asked = []

    async def model(messages, task="", wait=0, tries=0):
        asked.append(messages)
        return "We were late."
    monkeypatch.setattr("app.agent.loop._ask_best_cloud", model)
    pasted = []
    monkeypatch.setattr("app.pc_direct._paste_text", pasted.append)
    dictation.toggle_command()
    assert dictation._state["recording"] and dictation._state["mode"] == "command"
    dictation.toggle()                    # either shortcut stops it, as a command
    for _ in range(100):
        if not dictation._state["busy"]:
            break
        time.sleep(0.02)
    assert pasted == ["We were late."]
    assert "Instruction: fix the grammar" in asked[0][1]["content"]
    assert "<selection>\nwe was late\n</selection>" in asked[0][1]["content"]


def test_settings_keep_words_and_snippets_tidy():
    saved = desktop_prefs.save({"dictation_words": ["SMARAN", " ", "SMARAN", "x" * 500],
                                "dictation_snippets": [{"say": "sig", "text": "Regards"}, {"say": "SIG", "text": "dup"},
                                                       {"say": "", "text": "no trigger"}],
                                "dictation_style": "shouting"})
    assert saved["dictation_words"] == ["SMARAN", "x" * 120]
    assert saved["dictation_snippets"] == [{"say": "sig", "text": "Regards"}]
    assert saved["dictation_style"] == "tidy" and saved["errors"] == ["Unknown dictation style."]


def test_a_style_can_be_set_for_one_app(monkeypatch):
    """Wispr Flow writes an email in Outlook and a chat in WhatsApp."""
    prefs = {"dictation_style": "tidy", "dictation_app_styles": {"outlook.exe": "email"}}
    assert dictation.style_for(prefs, "OUTLOOK.EXE") == "email"
    assert dictation.style_for(prefs, "notepad.exe") == "tidy"
    assert dictation.style_for(prefs) == "tidy"
    saved = desktop_prefs.save({"dictation_app_styles": {"Outlook.exe": "email", "WhatsApp.exe": "casual",
                                                         "evil": "email", "notepad.exe": "shouting"}})
    assert saved["dictation_app_styles"] == {"outlook.exe": "email", "whatsapp.exe": "casual"}


def test_the_app_in_front_when_recording_starts_picks_the_style(monkeypatch):
    desktop_prefs.save({"dictation_style": "as_spoken", "dictation_app_styles": {"notepad.exe": "tidy"}})
    monkeypatch.setattr("app.computer_agent.foreground_app", lambda: "notepad.exe")
    monkeypatch.setattr(dictation._recorder, "start", lambda: None)
    monkeypatch.setattr(dictation._recorder, "stop", lambda: SPEECH)
    monkeypatch.setattr(dictation, "_beep", lambda rising: None)
    monkeypatch.setattr("app.utils._transcribe_local_media", lambda path, lang, live, hint="": "um hello there")
    pasted = []
    monkeypatch.setattr("app.pc_direct._paste_text", pasted.append)
    dictation.toggle()
    assert dictation.status()["dictate_last_app"] == "notepad.exe"
    dictation.toggle()
    for _ in range(100):
        if not dictation._state["busy"]:
            break
        time.sleep(0.02)
    assert pasted == ["Hello there."]                     # tidy for Notepad, not "as spoken"
