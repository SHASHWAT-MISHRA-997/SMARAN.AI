"""Clip -> see-through WebM: every frame cut out with rembg, then VP9 with alpha.

usage: python cutout.py <in.mp4> <out.webm> [size]
"""
import os, shutil, subprocess, sys, tempfile
from PIL import Image
from rembg import new_session, remove

FF = shutil.which("ffmpeg") or r"D:\sbv\Lib\site-packages\imageio_ffmpeg\binaries\ffmpeg-win-x86_64-v7.1.exe"
src, dst = sys.argv[1], sys.argv[2]
size = int(sys.argv[3]) if len(sys.argv) > 3 else 384
work = tempfile.mkdtemp(prefix="cut-")
subprocess.run([FF, "-v", "error", "-i", src, "-vf", f"fps=24,scale={size}:{size}:force_original_aspect_ratio=decrease",
                os.path.join(work, "f%04d.png")], check=True)
session = new_session("isnet-general-use")
frames = sorted(f for f in os.listdir(work) if f.startswith("f"))
for name in frames:
    p = os.path.join(work, name)
    im = Image.open(p).convert("RGB")
    cut = remove(im, session=session, alpha_matting=False, post_process_mask=True)
    cut.save(os.path.join(work, "a" + name[1:]))
subprocess.run([FF, "-v", "error", "-y", "-framerate", "24", "-i", os.path.join(work, "a%04d.png"),
                "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-b:v", "0", "-crf", "34", "-row-mt", "1",
                "-auto-alt-ref", "0", dst], check=True)
# A still for places that do not play video (and the first paint).
Image.open(os.path.join(work, "a0001.png")).save(os.path.splitext(dst)[0] + ".webp", quality=90)
shutil.rmtree(work, ignore_errors=True)
print("ok", dst, os.path.getsize(dst), len(frames), "frames")
