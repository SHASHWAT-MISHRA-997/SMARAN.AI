"""One 5 s clip per action, all from the same hero picture (Wan 2.2 on Hugging Face)."""
import json, os, sys
sys.path.insert(0, r"D:\gh\SMARAN.AI\backend")
keys = json.load(open(os.path.join(os.environ["LOCALAPPDATA"], r"SMARAN.AI\data\cloud_keys.json")))
v = keys.get("huggingface")
if isinstance(v, dict):
    v = v.get("key") or v.get("api_key")
if v:
    os.environ["HF_TOKEN"] = v; os.environ["HUGGINGFACE_API_KEY"] = v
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
entry = cloud_media.HF_VIDEO_MODELS[int(os.environ.get("VM","0"))]
neg = "worst quality, inconsistent motion, blurry, jittery, distorted, morphing, extra limbs, camera movement, background change, watermark, text"
for name, act in ACTIONS.items():
    if only and name not in only:
        continue
    out = os.path.join(OUT, f"{name}.mp4")
    if os.path.exists(out):
        print("have", out); continue
    try:
        found = cloud_media._animate(entry, hero, act + STILL, 5, neg, lambda: False)
        cloud_media._download(found["url"], out, entry["label"])
        print("ok", out, flush=True)
    except Exception as e:
        print("fail", name, str(e)[:240], flush=True)


