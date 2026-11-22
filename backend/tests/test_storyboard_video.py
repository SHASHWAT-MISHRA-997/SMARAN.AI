"""Free · any PC video: AI Horde pictures animated with the app's own ffmpeg."""
import json
import os
import subprocess

import pytest
from PIL import Image

from app import cloud_media
from app.video import storyboard
from app.video.continuity import ffmpeg_path


def test_a_prompt_with_sentences_becomes_those_scenes():
    scenes = storyboard.scenes_from("A robot wakes up. It walks to the window. The sun rises over the city.", 3)
    assert scenes == ["A robot wakes up.", "It walks to the window.", "The sun rises over the city."]


def test_a_short_prompt_is_seen_from_different_angles():
    scenes = storyboard.scenes_from("warehouse robots", 3)
    assert len(scenes) == 3 and len(set(scenes)) == 3 and all(s.startswith("warehouse robots") for s in scenes)


def _fake_draw(colours):
    def draw(prompt, aspect, out_path, note, should_stop, seed):
        image = Image.new("RGB", (576, 320), colours[seed % len(colours)])
        image.save(out_path)
        return {"path": out_path}
    return draw


@pytest.mark.skipif(not ffmpeg_path(), reason="ffmpeg is bundled with the app")
@pytest.mark.parametrize("aspect,size", [("16:9", (1280, 720)), ("9:16", (720, 1280))])
def test_a_real_video_is_made_at_the_chosen_shape_and_length(tmp_path, aspect, size):
    out = str(tmp_path / "clip.mp4")
    notes = []
    made = storyboard.generate("A robot wakes up. It walks. The sun rises.", aspect, 6, out, notes.append,
                               draw=_fake_draw(["red", "green", "blue"]))
    assert os.path.getsize(out) > 1000 and "Storyboard" in made["model"]
    assert any("Drawing scene 1 of 3" in n for n in notes) and any("Animating" in n for n in notes)
    probe = subprocess.run([ffmpeg_path(), "-hide_banner", "-i", out], capture_output=True, text=True)
    assert f"{size[0]}x{size[1]}" in probe.stderr
    seconds = [line for line in probe.stderr.splitlines() if "Duration:" in line][0]
    hours, minutes, secs = seconds.split("Duration:")[1].split(",")[0].strip().split(":")
    assert abs(float(secs) - 6.0) < 0.5


def test_stop_is_honoured_between_scenes(tmp_path):
    asked = {"n": 0}

    def stop():
        asked["n"] += 1
        return asked["n"] > 2

    with pytest.raises(cloud_media.CloudMediaError):
        storyboard.generate("one. two. three.", "16:9", 6, str(tmp_path / "x.mp4"), lambda _: None,
                            should_stop=stop, draw=_fake_draw(["red"]))
