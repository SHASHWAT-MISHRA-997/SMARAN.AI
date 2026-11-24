"""Render expressive, transparent, seamless 2.5D companion motion loops from bundled art.

Preserves any real AI-generated (Wan 2.2 / LTX) clips that already exist on disk
under D:\\gh\\walkthrough\\pet-clips\\<pet>\\<mood>.mp4 and renders rich articulated
2.5D character animations (head tilt/nod, ear/wing/tail physics, eye blinks and
mood gazes, shaded lip-sync mouth expressions, paw waves, and pulsing heart core)
for any remaining companion states.
"""
from __future__ import annotations

import os
from pathlib import Path
import shutil
import subprocess
import sys

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2] / "frontend/public/pets/video"
RAW_CLIPS = Path(r"D:\gh\walkthrough\pet-clips")
FFMPEG = shutil.which("ffmpeg") or r"D:\sbv\Lib\site-packages\imageio_ffmpeg\binaries\ffmpeg-win-x86_64-v7.1.exe"
FPS = 24
FRAMES = 72

ALL_MOODS = ("idle", "talking", "thinking", "happy", "sad", "surprised", "wave")

RIGS = {
    "fenn": {
        "neck": (0.50, 0.62),
        "head": (0.50, 0.43, 0.24, 0.20),
        "upper_body": (0.50, 0.72, 0.22, 0.19),
        "eyes": ((0.385, 0.495), (0.615, 0.495)),
        "eye_r": (0.068, 0.060),
        "mouth": (0.50, 0.598, 0.055, 0.024),
        "nose_floor": 0.566,
        "ears": ((0.24, 0.23, 0.15, 0.20), (0.76, 0.23, 0.15, 0.20)),
        "ear_pivots": ((0.34, 0.35), (0.66, 0.35)),
        "tail": (0.78, 0.68, 0.15, 0.22),
        "tail_pivot": (0.64, 0.78),
        "paw": (0.40, 0.87, 0.055, 0.055),
        "heart": (0.50, 0.73, 0.10, 0.11),
        "heart_rgb": (70.0, 235.0, 255.0),
    },
    "blaze": {
        "neck": (0.50, 0.60),
        "head": (0.50, 0.41, 0.24, 0.20),
        "upper_body": (0.50, 0.70, 0.21, 0.19),
        "eyes": ((0.37, 0.44), (0.63, 0.44)),
        "eye_r": (0.072, 0.068),
        "mouth": (0.50, 0.558, 0.064, 0.026),
        "nose_floor": 0.525,
        "ears": ((0.28, 0.21, 0.12, 0.14), (0.72, 0.21, 0.12, 0.14)),
        "ear_pivots": ((0.36, 0.31), (0.64, 0.31)),
        "tail": (0.78, 0.51, 0.16, 0.18),
        "tail_pivot": (0.64, 0.62),
        "paw": (0.355, 0.78, 0.052, 0.058),
        "heart": (0.50, 0.70, 0.11, 0.11),
        "heart_rgb": (255.0, 195.0, 95.0),
    },
    "luna": {
        "neck": (0.50, 0.60),
        "head": (0.50, 0.41, 0.25, 0.20),
        "upper_body": (0.50, 0.72, 0.22, 0.19),
        "eyes": ((0.38, 0.45), (0.62, 0.45)),
        "eye_r": (0.075, 0.068),
        "mouth": (0.50, 0.562, 0.060, 0.024),
        "nose_floor": 0.532,
        "ears": ((0.26, 0.19, 0.12, 0.15), (0.74, 0.19, 0.12, 0.15)),
        "ear_pivots": ((0.36, 0.30), (0.64, 0.30)),
        "tail": (0.77, 0.74, 0.15, 0.15),
        "tail_pivot": (0.65, 0.79),
        "paw": (0.37, 0.86, 0.055, 0.055),
        "heart": (0.50, 0.70, 0.10, 0.10),
        "heart_rgb": (255.0, 120.0, 215.0),
    },
}


def _gauss(x, y, cx, cy, rx, ry):
    return np.exp(-((x - cx) / rx) ** 2 - ((y - cy) / ry) ** 2)


def _rotate_delta(x, y, px, py, angle_rad, weight):
    """Inverse-mapping displacement field for rotating around (px, py) by angle_rad."""
    if abs(angle_rad) < 1e-5:
        return 0.0, 0.0
    ca, sa = np.cos(-angle_rad), np.sin(-angle_rad)
    rx = x - px
    ry = y - py
    dx = (rx * ca - ry * sa + px) - x
    dy = (rx * sa + ry * ca + py) - y
    return dx * weight, dy * weight


def render(pet: str, mood: str) -> Path:
    rig = RIGS[pet]
    source = np.array(Image.open(ROOT / pet / "idle.webp").convert("RGBA"), dtype=np.float32)
    height, width = source.shape[:2]
    y, x = np.mgrid[:height, :width].astype(np.float32)
    x /= width
    y /= height

    head_m = _gauss(x, y, *rig["head"])
    body_m = _gauss(x, y, *rig["upper_body"])
    ear_l_m = _gauss(x, y, *rig["ears"][0])
    ear_r_m = _gauss(x, y, *rig["ears"][1])
    tail_m = _gauss(x, y, *rig["tail"])
    heart_m = _gauss(x, y, *rig["heart"])
    paw_m = _gauss(x, y, *rig["paw"]) * np.clip(1.0 - 2.5 * heart_m, 0.0, 1.0)
    mx, my, mrx, mry = rig["mouth"]
    nose_guard = np.clip((y - rig["nose_floor"]) * 60.0, 0.0, 1.0)
    mouth_m = _gauss(x, y, mx, my, mrx, mry) * nose_guard
    corners_m = mouth_m * np.minimum(1.0, np.abs(x - mx) * 20.0)
    eye_ms = [_gauss(x, y, ex, ey, *rig["eye_r"]) for ex, ey in rig["eyes"]]
    cheek_m = _gauss(x, y, 0.30, my - 0.02, 0.06, 0.04) + _gauss(x, y, 0.70, my - 0.02, 0.06, 0.04)
    erx, ery = rig["eye_r"]
    pupil_ms = [_gauss(x, y, ex, ey, erx * 0.62, ery * 0.62) for ex, ey in rig["eyes"]]

    output = ROOT / pet / f"{mood}.webm"
    output.parent.mkdir(parents=True, exist_ok=True)
    encoder = subprocess.Popen([
        FFMPEG, "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba",
        "-s", f"{width}x{height}", "-r", str(FPS), "-i", "-", "-an",
        "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-crf", "30", "-b:v", "0",
        "-deadline", "realtime", "-cpu-used", "5", "-auto-alt-ref", "0", str(output),
    ], stdin=subprocess.PIPE)

    heart_rgb = np.array(rig["heart_rgb"], dtype=np.float32)
    neck_x, neck_y = rig["neck"]
    ear_pl, ear_pr = rig["ear_pivots"]
    tail_px, tail_py = rig["tail_pivot"]

    with encoder.stdin as pipe:
        for frame in range(FRAMES):
            phase = 2.0 * np.pi * frame / FRAMES
            breath = np.sin(phase * 2.0)
            nod = np.sin(phase * 4.0)
            talk_env = (0.5 - 0.5 * np.cos(phase * 6.0)) * (0.55 + 0.45 * np.sin(phase * 5.0) ** 2)

            dx = np.zeros_like(x)
            dy = np.zeros_like(y)

            # Base breathing & gentle tail/wing sway
            dy += 0.012 * breath * body_m
            tdx, tdy = _rotate_delta(x, y, tail_px, tail_py, 0.14 * np.sin(phase * 2.0), tail_m)
            dx += tdx
            dy += tdy

            head_angle = 0.025 * np.sin(phase)
            ear_l_angle = 0.03 * np.sin(phase * 2.0)
            ear_r_angle = -0.03 * np.sin(phase * 2.0 + 0.5)
            blink = max(0.0, np.cos(phase - 2.1)) ** 70
            gaze_x, gaze_y = 0.0, 0.0
            squint = 0.0
            wide_eyes = 0.0
            mouth_open = 0.0
            smile_lift = 0.0
            heart_glow = 0.12 * (0.5 + 0.5 * breath)
            cheek_boost = 0.0
            sat_scale = 1.0

            if mood == "idle":
                gaze_x = 0.010 * np.sin(phase)
                dy += 0.014 * breath * head_m
            elif mood == "talking":
                head_angle = 0.055 * np.sin(phase * 2.0)
                dy += 0.020 * nod * head_m
                dx += 0.012 * np.sin(phase) * head_m
                ear_l_angle = 0.08 * np.sin(phase * 3.0)
                ear_r_angle = -0.08 * np.sin(phase * 3.0 + 0.4)
                mouth_open = talk_env
                smile_lift = 0.014
                heart_glow = 0.24 + 0.18 * talk_env
                gaze_x = 0.008 * np.sin(phase * 2.0)
            elif mood == "thinking":
                head_angle = 0.115 * np.sin(phase) + 0.05
                dx += 0.014 * np.sin(phase) * head_m
                dy += 0.010 * breath * head_m
                ear_l_angle = 0.06 * np.sin(phase)
                ear_r_angle = -0.10 * np.cos(phase)
                gaze_x = 0.014 * np.sin(phase)
                gaze_y = -0.018
                heart_glow = 0.30 * (0.5 + 0.5 * np.sin(phase * 3.0))
            elif mood == "happy":
                bounce = abs(np.sin(phase * 3.0))
                head_angle = 0.08 * np.sin(phase * 3.0)
                dy += 0.042 * bounce * (head_m + body_m)
                ear_l_angle = -0.11 - 0.06 * bounce
                ear_r_angle = 0.11 + 0.06 * bounce
                squint = 0.34
                smile_lift = 0.032
                mouth_open = 0.35 * bounce
                cheek_boost = 0.30
                heart_glow = 0.36 + 0.25 * bounce
                tdx2, tdy2 = _rotate_delta(x, y, tail_px, tail_py, 0.26 * np.sin(phase * 6.0), tail_m)
                dx += tdx2
                dy += tdy2
            elif mood == "wave":
                head_angle = 0.075 * np.sin(phase * 2.0)
                dy += 0.030 * abs(np.sin(phase * 2.0)) * (head_m + body_m)
                ear_l_angle = -0.09
                ear_r_angle = 0.10
                squint = 0.28
                smile_lift = 0.028
                cheek_boost = 0.24
                heart_glow = 0.32
                # Friendly body sway + subtle articulated foreleg wave
                wdx, wdy = _rotate_delta(x, y, 0.50, 0.84, 0.085 * np.sin(phase * 3.0), np.clip(head_m + body_m, 0.0, 1.0))
                foreleg_m = paw_m * np.clip((0.44 - x) * 25.0, 0.0, 1.0)
                fdx, fdy = _rotate_delta(x, y, 0.38, 0.74, 0.18 * np.sin(phase * 4.0), foreleg_m)
                dx += wdx + fdx
                dy += wdy + fdy
            elif mood == "sad":
                sigh = 0.5 + 0.5 * np.sin(phase)
                head_angle = -0.065 * np.sin(phase)
                dy += -(0.032 + 0.016 * sigh) * head_m - 0.018 * sigh * body_m
                ear_l_angle = 0.19 + 0.04 * sigh
                ear_r_angle = -0.19 - 0.04 * sigh
                smile_lift = -0.030
                gaze_y = 0.014
                heart_glow = 0.05
                sat_scale = 0.72
            elif mood == "surprised":
                pop = max(0.0, np.sin(phase * 2.0)) ** 0.7
                dy += 0.042 * pop * (head_m + body_m)
                ear_l_angle = -0.16 * pop
                ear_r_angle = 0.16 * pop
                wide_eyes = 0.38 * pop
                mouth_open = 0.85 * pop
                blink = 0.0
                heart_glow = 0.42 * pop

            # Apply head + ear articulation
            hdx, hdy = _rotate_delta(x, y, neck_x, neck_y, head_angle, head_m)
            dx += hdx
            dy += hdy
            elx, ely = _rotate_delta(x, y, ear_pl[0], ear_pl[1], ear_l_angle, ear_l_m)
            erx_d, ery_d = _rotate_delta(x, y, ear_pr[0], ear_pr[1], ear_r_angle, ear_r_m)
            dx += elx + erx_d
            dy += ely + ery_d

            # Eye expressions (blink, happy squint, wide surprise, thinking gaze)
            for (ex, ey), em, pm in zip(rig["eyes"], eye_ms, pupil_ms):
                dy += (y - ey) * em * (2.6 * blink + squint - wide_eyes)
                dx -= gaze_x * pm
                dy -= gaze_y * pm

            # Mouth movement (jaw opening + upturned/downturned smile corners)
            if mouth_open > 0:
                jaw = _gauss(x, y, mx, my + 0.008, mrx * 0.82, mry * 1.15) * nose_guard
                dy -= 0.022 * mouth_open * jaw
            if smile_lift != 0.0:
                dy += smile_lift * corners_m

            map_x = ((x + dx) * width).astype(np.float32)
            map_y = ((y + dy) * height).astype(np.float32)
            warped = cv2.remap(
                source, map_x, map_y, cv2.INTER_LINEAR,
                borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0, 0),
            )

            rgb = warped[:, :, :3].copy()
            alpha = warped[:, :, 3:4].copy() / 255.0

            # Warm open-mouth cavity shading during talking / joyful open smile / surprised O
            if mouth_open > 0.12:
                cav_ry = max(0.008, mry * (0.45 + 0.75 * mouth_open))
                cav_rx = mrx * (0.58 if mood != "surprised" else 0.42)
                cavity = _gauss(x, y, mx + dx * 0.3, my + 0.010, cav_rx, cav_ry)
                cavity = np.clip((cavity - 0.38) * 1.7, 0.0, 1.0)[:, :, None] * alpha * min(1.0, mouth_open)
                mouth_interior = np.array([128.0, 34.0, 52.0], dtype=np.float32)
                rgb = rgb * (1.0 - 0.78 * cavity) + mouth_interior * (0.78 * cavity)

            # Rosy cheek glow on happy/wave
            if cheek_boost > 0:
                cm = (cheek_m[:, :, None] * cheek_boost) * alpha
                rgb = rgb * (1.0 - 0.35 * cm) + np.array([255.0, 118.0, 148.0], dtype=np.float32) * (0.35 * cm)

            # Pulsing glowing heart core
            if heart_glow > 0:
                hg = (heart_m[:, :, None] * heart_glow) * alpha
                rgb = np.clip(rgb + heart_rgb * hg, 0.0, 255.0)

            # Subtle desaturation when sad
            if sat_scale < 1.0:
                gray = rgb.mean(axis=2, keepdims=True)
                rgb = gray + (rgb - gray) * sat_scale

            out_rgba = np.concatenate([np.clip(rgb, 0, 255), np.clip(alpha * 255.0, 0, 255)], axis=2).astype(np.uint8)
            pipe.write(out_rgba.tobytes())

    if encoder.wait():
        raise RuntimeError(f"Encoding failed for {output}")
    return output


def has_real_ai_clip(pet: str, mood: str) -> bool:
    return (RAW_CLIPS / pet / f"{mood}.mp4").is_file()


if __name__ == "__main__":
    force = "--force" in sys.argv
    for character in ("luna", "blaze", "fenn"):
        for activity in ALL_MOODS:
            target = ROOT / character / f"{activity}.webm"
            if not force and has_real_ai_clip(character, activity) and target.is_file():
                print("keep real AI clip:", target)
                continue
            out = render(character, activity)
            print("rendered:", out, out.stat().st_size)
