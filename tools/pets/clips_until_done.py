"""Keep asking for the pets' clips until the free GPU time comes back, then cut them out."""
import os, subprocess, sys, time
PY = sys.executable
HERE = os.path.dirname(os.path.abspath(__file__))
PETS = {"luna": os.path.join(HERE, "hero", "luna.png"),
        "blaze": os.path.join(HERE, "hero", "blaze.png"),
        "fenn": os.path.join(HERE, "hero", "fenn.png")}
ACTIONS = ["idle", "talking", "thinking", "happy", "sad", "surprised", "wave"]
for attempt in range(48):
    missing = [(p, a) for p in PETS for a in ACTIONS if not os.path.exists(rf"D:\gh\walkthrough\pet-clips\{p}\{a}.mp4")]
    if not missing:
        break
    for pet in PETS:
        todo = [a for p, a in missing if p == pet]
        if todo:
            r = subprocess.run([PY, os.path.join(HERE, "clips.py"), pet, PETS[pet], *todo], capture_output=True, text=True)
            for line in r.stdout.splitlines():
                if line.startswith(("ok", "fail")):
                    print(time.strftime("%H:%M"), line[:160], flush=True)
    if all(os.path.exists(rf"D:\gh\walkthrough\pet-clips\{p}\{a}.mp4") for p in PETS for a in ACTIONS):
        break
    time.sleep(1800)
# Cut every clip out into see-through WebM for the app.
for pet in PETS:
    out = rf"D:\gh\SMARAN.AI\frontend\public\pets\video\{pet}"
    os.makedirs(out, exist_ok=True)
    for a in ACTIONS:
        src = rf"D:\gh\walkthrough\pet-clips\{pet}\{a}.mp4"
        if os.path.exists(src) and not os.path.exists(os.path.join(out, a + ".webm")):
            r = subprocess.run([PY, os.path.join(HERE, "cutout.py"), src, os.path.join(out, a + ".webm")], capture_output=True, text=True)
            print(time.strftime("%H:%M"), (r.stdout or r.stderr).strip()[-160:], flush=True)
print("ALL-DONE", flush=True)

