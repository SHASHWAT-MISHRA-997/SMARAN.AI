"""Hero picture candidates for the companion, from the best image models we have keys for."""
import json, os, sys
sys.path.insert(0, r"D:\gh\SMARAN.AI\backend")
keys = json.load(open(os.path.join(os.environ["LOCALAPPDATA"], r"SMARAN.AI\data\cloud_keys.json")))
for name, env in (("nvidia", "NVIDIA_API_KEY"), ("gemini", "GEMINI_API_KEY"), ("huggingface", "HUGGINGFACE_API_KEY")):
    v = keys.get(name)
    if isinstance(v, dict):
        v = v.get("key") or v.get("api_key")
    if v:
        os.environ[env] = v
        if name == "gemini":
            os.environ["GOOGLE_API_KEY"] = v
from app import cloud_media

OUT = r"D:\gh\walkthrough\pet-hero"
os.makedirs(OUT, exist_ok=True)
BASE = ("cute chibi {who} mascot character, standing, facing the camera, full figure in frame, "
        "huge glossy expressive eyes with sparkling catchlights, gentle smile, "
        "ultra realistic 3D character, Pixar and Disney quality, subsurface scattering, ultra detailed soft fluffy fur, "
        "futuristic: translucent iridescent holographic armor accents and thin glowing cyan and magenta neon light lines, "
        "a small glowing heart-shaped energy core on its chest, "
        "centered, entire character visible with space around it, plain solid pure black background, "
        "cinematic studio rim lighting, 8k, masterpiece, irresistibly cute and beautiful")
WHO = {"fox": "fennec fox with big fluffy ears", "cat": "fluffy white cat", "dragon": "little dragon with tiny wings",
       "panda": "red panda"}
which = sys.argv[1:] or list(WHO)
for w in which:
    for prov, model in (("nvidia", "black-forest-labs/flux.1-dev"), ("huggingface", "flux-1-schnell")):
        out = os.path.join(OUT, f"{w}-{prov}.png")
        try:
            cloud_media.generate_image(prov, model, BASE.format(who=WHO[w]), "1:1", out, print, quality="high")
            print("ok", out)
        except Exception as e:
            print("fail", w, prov, str(e)[:200])



