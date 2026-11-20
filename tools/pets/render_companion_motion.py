"""Render transparent, seamless companion motion loops from the bundled character art."""
from pathlib import Path
import subprocess

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2] / "frontend/public/pets/video"
FPS = 20
FRAMES = 80


def render(pet, mood):
    source = np.array(Image.open(ROOT / pet / "idle.webp").convert("RGBA"))
    height, width = source.shape[:2]
    y, x = np.mgrid[:height, :width].astype(np.float32)
    x /= width
    y /= height

    def region(cx, cy, rx, ry):
        return np.exp(-((x - cx) / rx) ** 2 - ((y - cy) / ry) ** 2)

    dragon = pet == "blaze"
    eyes = ((.38, .43), (.63, .41)) if dragon else ((.40, .48), (.60, .48))
    mouth_y = .55 if dragon else .58
    head = region(.5, .35, .40, .30)
    mouth = region(.5, mouth_y, .09, .035)
    corners = mouth * np.minimum(1, abs(x - .5) * 22)
    upper_body = region(.5, .65, .30, .23)
    appendage = region(.87, .50, .14, .21) if dragon else region(.81, .67, .13, .23)
    ears = region(.28, .13, .12, .18) + region(.73, .13, .12, .18)
    output = ROOT / pet / f"{mood}.webm"
    encoder = subprocess.Popen([
        "ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba",
        "-s", f"{width}x{height}", "-r", str(FPS), "-i", "-", "-an",
        "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-crf", "32", "-b:v", "0",
        "-deadline", "realtime", "-cpu-used", "6", str(output)
    ], stdin=subprocess.PIPE)
    with encoder.stdin as pipe:
        for frame in range(FRAMES):
            phase = 2 * np.pi * frame / FRAMES
            breath = np.sin(phase * 2)
            dx = .009 * np.sin(phase) * head + .028 * breath * appendage
            dy = .009 * breath * (upper_body + head) + .013 * np.sin(phase * 3) * ears
            blink = max(0, np.cos(phase - 2.1)) ** 85
            for cx, cy in eyes:
                dy += (y - cy) * region(cx, cy, .062, .055) * (2.8 * blink + (.38 if mood == "happy" else 0))
            if mood == "talking":
                dy -= .020 * (1 - np.cos(phase * 8)) * mouth
            elif mood == "happy":
                dy += .029 * corners + .024 * breath * (1 - y)
            elif mood == "sad":
                dy -= .026 * corners + .025 * head
            elif mood == "thinking":
                dy += .080 * (x - .5) * head * np.sin(phase)
                dx += .015 * head * np.sin(phase)
            pixels = cv2.remap(source, ((x + dx) * width).astype("float32"),
                               ((y + dy) * height).astype("float32"), cv2.INTER_LINEAR)
            pipe.write(pixels.tobytes())
    if encoder.wait():
        raise RuntimeError(f"Encoding failed for {output}")


if __name__ == "__main__":
    for character in ("blaze", "fenn"):
        for activity in ("idle", "thinking", "talking", "happy", "sad"):
            render(character, activity)
