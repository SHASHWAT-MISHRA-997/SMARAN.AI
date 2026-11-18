"""One 5 s clip per action, all from the same hero picture (Wan 2.2 / LTX-Video on Hugging Face)."""
import json, os, sys
sys.path.insert(0, r"D:\gh\SMARAN.AI\backend")
keys = json.load(open(os.path.join(os.environ["LOCALAPPDATA"], r"SMARAN.AI\data\cloud_keys.json")))
v = keys.get("huggingface")
if isinstance(v, dict):
    v = v.get("key") or v.get("api_key")
SAVED_HF_KEY = (v or "").strip()
os.environ.pop("HF_TOKEN", None)
os.environ.pop("HUGGINGFACE_API_KEY", None)
from app import cloud_media

pet, hero = sys.argv[1], sys.argv[2]
only = sys.argv[3:]
OUT = rf"D:\gh\walkthrough\pet-clips\{pet}"
os.makedirs(OUT, exist_ok=True)
STILL = "The camera does not move. Plain black background stays black. Smooth, natural, lifelike motion. "
ACTIONS = {
    "idle": "The cute creature breathes gently, blinks slowly, looks around curiously, ears twitch softly, tail sways. ",
    "talking": "The cute creature talks happily to the viewer, its mouth clearly opening and closing as it speaks, small head nods, expressive eyebrows, paws gesturing while explaining. ",
    "thinking": "The cute creature raises one paw to its chin and looks up thoughtfully, eyes moving as it thinks, head tilting slowly, its heart core pulsing with light. ",
    "happy": "The cute creature smiles widely and bounces with joy, eyes squinting happily, both paws raised in celebration, its heart core glowing brighter. ",
    "sad": "The cute creature looks down sadly, ears drooping, eyes glistening, a small sigh, shoulders sinking. ",
    "surprised": "The cute creature gasps in surprise, eyes widening, mouth opening into an O, ears perking straight up, leaning back a little. ",
    "wave": "The cute creature waves one paw hello at the viewer with a big friendly smile, head tilting. ",
}
neg = "worst quality, inconsistent motion, blurry, jittery, distorted, morphing, extra limbs, camera movement, background change, watermark, text"
for name, act in ACTIONS.items():
    if only and name not in only:
        continue
    out = os.path.join(OUT, f"{name}.mp4")
    if os.path.exists(out):
        print("have", out); continue
    attempts = [
        ("unauthed", "", cloud_media.HF_VIDEO_MODELS[0]),
        ("token", SAVED_HF_KEY, cloud_media.HF_VIDEO_MODELS[0]),
        ("unauthed-ltx", "", cloud_media.HF_VIDEO_MODELS[1]),
        ("token-ltx", SAVED_HF_KEY, cloud_media.HF_VIDEO_MODELS[1]),
    ]
    last_err = ""
    for mode, tok, entry in attempts:
        if mode.startswith("token") and not tok:
            continue
        if tok:
            os.environ["HF_TOKEN"] = tok
            os.environ["HUGGINGFACE_API_KEY"] = tok
        else:
            os.environ.pop("HF_TOKEN", None)
            os.environ.pop("HUGGINGFACE_API_KEY", None)
        try:
            found = cloud_media._animate(entry, hero, act + STILL, 5, neg, lambda: False)
            cloud_media._download(found["url"], out, entry["label"])
            print("ok", mode, out, flush=True)
            last_err = ""
            break
        except Exception as e:
            last_err = f"{mode}: {str(e)[:200]}"
    if last_err:
        print("fail", name, last_err, flush=True)


