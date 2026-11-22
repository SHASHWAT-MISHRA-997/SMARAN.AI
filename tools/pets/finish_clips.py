"""Keep asking for the companions' missing clips until free GPU time returns,
then cut each one out into a see-through WebM beside the others.

    python finish_clips.py            # every missing clip, retry every 30 min
Finished WebMs go to D:\\gh\\walkthrough\\pet-webm\\<pet>\\ for review before
they replace anything under frontend/public/pets/video.
"""
import os
import subprocess
import sys
import time

PY = sys.executable
HERE = os.path.dirname(os.path.abspath(__file__))
CLIPS = r"D:\gh\walkthrough\pet-clips"
WEBM = r"D:\gh\walkthrough\pet-webm"
WANTED = {
    "fenn": ["idle", "talking", "thinking", "happy", "sad", "surprised", "wave"],
    "blaze": ["wave"],
    "luna": ["surprised", "wave"],
}


def missing():
    return [(p, a) for p, acts in WANTED.items() for a in acts if not os.path.exists(os.path.join(CLIPS, p, a + ".mp4"))]


for attempt in range(48):
    todo = missing()
    if not todo:
        break
    for pet in WANTED:
        acts = [a for p, a in todo if p == pet]
        if acts:
            r = subprocess.run([PY, os.path.join(HERE, "clips.py"), pet, os.path.join(HERE, "hero", pet + ".png"), *acts],
                               capture_output=True, text=True)
            for line in r.stdout.splitlines():
                if line.startswith(("ok", "fail")):
                    print(time.strftime("%H:%M"), line[:150], flush=True)
    if not missing():
        break
    time.sleep(1800)

for pet, acts in WANTED.items():
    os.makedirs(os.path.join(WEBM, pet), exist_ok=True)
    for a in acts:
        src = os.path.join(CLIPS, pet, a + ".mp4")
        dst = os.path.join(WEBM, pet, a + ".webm")
        if os.path.exists(src) and not os.path.exists(dst):
            r = subprocess.run([PY, os.path.join(HERE, "cutout.py"), src, dst], capture_output=True, text=True)
            print(time.strftime("%H:%M"), "cut", pet, a, (r.stdout or r.stderr).strip()[-80:], flush=True)
print("ALL-DONE", missing(), flush=True)
