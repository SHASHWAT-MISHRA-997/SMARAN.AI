"""E4: two general-purpose instruction-tuned LLMs as routers, with exactly the
prompt, label mapping and 12 examples used for Qwen2.5-Coder in e1/e2:
zero-shot on sets A and B, 12-shot on set B. Temperature 0, seed 0, served by
the local Ollama. Writes results/e4_llms.json and results/e4_items_{a,b}.csv.
"""
import csv
import json
import statistics
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE / "scripts"))
sys.path.insert(0, str(ROOT / "backend"))
import e2_cascade as e2  # noqa: E402  (PROMPT, fewshot_block, summary)

MODELS = sys.argv[1:] or ["qwen2.5:7b", "llama3.1:8b"]
commit = subprocess.run(["git", "-C", str(ROOT), "rev-parse", "--short", "HEAD"], capture_output=True, text=True).stdout.strip()


def ask(model, text, shots=""):
    body = json.dumps({"model": model, "prompt": e2.PROMPT + shots + "Message: " + text, "stream": False,
                       "options": {"temperature": 0, "num_predict": 5, "seed": 0}}).encode()
    req = urllib.request.Request("http://127.0.0.1:11434/api/generate", data=body, headers={"Content-Type": "application/json"})
    for attempt in range(4):  # Ollama answers 500 while it swaps models in; the request is repeated, not guessed
        try:
            with urllib.request.urlopen(req, timeout=300) as resp:
                raw = json.load(resp)["response"]
            break
        except urllib.error.HTTPError:
            if attempt == 3:
                raise
            time.sleep(10)
    out = raw.strip().lower()
    for lab in e2.LABELS:
        if lab in out:
            return lab, raw
    return "none", raw


def version():
    with urllib.request.urlopen("http://127.0.0.1:11434/api/version", timeout=10) as r:
        return json.load(r)["version"]


def main():
    a, b = e2.load("intent_benchmark.csv"), e2.load("intent_testset_b.csv")
    shots, k = e2.fewshot_block(a)
    # Models can be run one at a time; earlier results for other models are kept.
    prev = HERE / "results" / "e4_llms.json"
    out = json.loads(prev.read_text(encoding="utf-8")) if prev.exists() else {"models": {}}
    out.update({"commit": commit, "ollama": version(), "prompt": "identical to e1/e2", "fewshot_k": k})
    items = {"a": [dict(r) for r in a], "b": [dict(r) for r in b]}
    for tag in "ab":
        f = HERE / "results" / ("e4_items_%s.csv" % tag)
        if f.exists():
            old = list(csv.DictReader(open(f, encoding="utf-8")))
            for i, row in enumerate(old):
                assert row["text"] == items[tag][i]["text"]
                items[tag][i].update({c: v for c, v in row.items() if c.startswith("pred_") and not any(
                    c.startswith("pred_" + m + "_") for m in MODELS)})
    for m in MODELS:
        ask(m, "hello")  # load the model before timing
        res = {}
        for tag, rows, sh, name in (("a", a, "", "zero"), ("b", b, "", "zero"), ("b", b, shots, "few")):
            preds, lat, unparsed = [], [], 0
            for r in rows:
                t0 = time.perf_counter()
                p, raw = ask(m, r["text"], sh)
                lat.append((time.perf_counter() - t0) * 1000)
                preds.append(p)
                unparsed += not any(l in raw.lower() for l in e2.LABELS)
            gold = [r["label"] for r in rows]
            res["%s_%s" % (name, tag)] = {**e2.summary(gold, preds), "latency_ms_median": statistics.median(lat),
                                          "replies_without_a_label": unparsed}
            for i, p in enumerate(preds):
                items[tag][i]["pred_%s_%s" % (m, name)] = p
            s = res["%s_%s" % (name, tag)]
            print(m, name, tag, "acc=%.3f fa=%d ma=%d wa=%d lat=%.0fms unparsed=%d" % (
                s["accuracy"], s["fa"], s["ma"], s["wa"], s["latency_ms_median"], unparsed), flush=True)
        out["models"][m] = res
    (HERE / "results" / "e4_llms.json").write_text(json.dumps(out, indent=2, ensure_ascii=False), encoding="utf-8")
    for tag in "ab":
        with open(HERE / "results" / ("e4_items_%s.csv" % tag), "w", newline="", encoding="utf-8") as fh:
            w = csv.DictWriter(fh, fieldnames=list(items[tag][0].keys()))
            w.writeheader()
            w.writerows(items[tag])


if __name__ == "__main__":
    main()
