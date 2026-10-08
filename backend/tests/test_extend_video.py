"""Extend a video from its last frame: the join is real (ffmpeg), the free
video service is stood in for."""
import shutil
import subprocess

import pytest

from app import cloud_media
from app.video import continuity

FF = continuity.ffmpeg_path()
pytestmark = pytest.mark.skipif(not FF, reason="no ffmpeg here")


def _clip(path, size, seconds=1, color="red"):
    subprocess.run([FF, "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i",
                    f"color=c={color}:s={size}:d={seconds}:r=16", "-c:v", "libx264", "-pix_fmt", "yuv420p",
                    str(path)], check=True)
    return str(path)


def _seconds(path):
    out = subprocess.run([FF, "-hide_banner", "-i", str(path)], capture_output=True, text=True).stderr
    h, m, s = out.split("Duration: ")[1].split(",")[0].split(":")
    return float(h) * 3600 + float(m) * 60 + float(s)


@pytest.mark.parametrize("next_size", ["832x608", "768x448"])
def test_extending_joins_the_new_part_after_the_old(monkeypatch, tmp_path, next_size):
    source = _clip(tmp_path / "src.mp4", "832x608", 2)
    nxt = _clip(tmp_path / "next.mp4", next_size, 2, "blue")
    frames = []
    monkeypatch.setattr(cloud_media, "_animate",
                        lambda entry, picture, *a, **k: frames.append(picture) or {"url": "https://x/next.mp4"})
    monkeypatch.setattr(cloud_media, "_download", lambda url, out, label: shutil.copyfile(nxt, out))
    out = tmp_path / "joined.mp4"
    notes = []
    cloud_media.extend_video(source, "the kite climbs higher", 4, str(out), notes.append)
    assert frames and frames[0].endswith("-last.png")
    assert 3.5 <= _seconds(out) <= 4.5
    assert continuity.probe_size(str(out)) == (832, 608)
    assert any("Joining" in n for n in notes)


def test_wan_busy_falls_to_ltx(monkeypatch, tmp_path):
    source = _clip(tmp_path / "src.mp4", "832x608", 1)
    nxt = _clip(tmp_path / "next.mp4", "832x608", 1, "blue")
    tried = []

    def animate(entry, *a, **k):
        tried.append(entry["id"])
        if entry["id"] == "wan-2.2":
            raise cloud_media.CloudMediaError("Wan 2.2 busy")
        return {"url": "https://x/next.mp4"}

    monkeypatch.setattr(cloud_media, "_animate", animate)
    monkeypatch.setattr(cloud_media, "_download", lambda url, out, label: shutil.copyfile(nxt, out))
    cloud_media.extend_video(source, "go on", 4, str(tmp_path / "o.mp4"), lambda _m: None)
    assert tried == ["wan-2.2", "ltx-video"]


def test_a_missing_video_is_said_plainly(tmp_path):
    with pytest.raises(cloud_media.CloudMediaError, match="no longer on this computer"):
        cloud_media.extend_video(str(tmp_path / "gone.mp4"), "go on", 4, str(tmp_path / "o.mp4"), lambda _m: None)


def _ends_within(target, seconds=5):
    import threading
    worker = threading.Thread(target=target, daemon=True)
    worker.start()
    worker.join(seconds)
    return not worker.is_alive()


def test_a_failed_cloud_video_ends_as_failed_instead_of_freezing(monkeypatch, tmp_path):
    """Seen with py-spy: a failed continuation took the job lock, then asked
    stopping(), which takes it again - every video job froze until restart."""
    from app.video import routes

    def refuse(*_a, **_k):
        raise cloud_media.CloudMediaError("today's free GPU time is used up")

    monkeypatch.setattr(cloud_media, "extend_video", refuse)
    monkeypatch.setattr(cloud_media, "generate_video", refuse, raising=False)
    for job_id, run in (("aaaaaaaaaaaa", lambda: routes._run_extend(
                             "aaaaaaaaaaaa", routes.ExtendRequest(source="bbbbbbbbbbbb", prompt="carry on"),
                             str(tmp_path / "s.mp4"), str(tmp_path / "o.mp4"))),
                        ("cccccccccccc", lambda: routes._run_cloud(
                             "cccccccccccc", routes.CloudRequest(prompt="a paper boat"), str(tmp_path / "c.mp4")))):
        with routes._jobs_lock:
            routes._jobs[job_id] = {"id": job_id, "status": "running", "messages": [], "result": None,
                                    "error": None, "started": 0, "updated": 0}
        assert _ends_within(run), f"{job_id} froze"
        assert routes._jobs[job_id]["status"] == "failed"
        assert routes._jobs_lock.acquire(timeout=1)
        routes._jobs_lock.release()
