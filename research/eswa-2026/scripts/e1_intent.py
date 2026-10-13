"""E1: routing an utterance to an action (computer / app / build) or to the
chat model (none). Evaluates SMARAN's deterministic router (app.act.classify,
frozen at the commit recorded in results) against a keyword baseline and a
zero-shot local LLM. Writes results/e1_*.json and a per-item CSV."""
import csv
import json
import math
import re
import statistics
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from app.act import classify, _classify  # noqa: E402

LABELS = ["computer", "app", "build", "none"]
DATASET = sys.argv[1] if len(sys.argv) > 1 else "intent_benchmark.csv"
TAG = sys.argv[2] if len(sys.argv) > 2 else "a"
rows = list(csv.DictReader(open(HERE / "data" / DATASET, encoding="utf-8")))
commit = subprocess.run(["git", "-C", str(ROOT), "rev-parse", "--short", "HEAD"], capture_output=True, text=True).stdout.strip()


def smaran(text):
    r = classify(text)
    return r["kind"] if r else "none"


def smaran_rules(text):
    """The router without script normalisation (as evaluated first)."""
    r = _classify(text)
    return r["kind"] if r else "none"


# Baseline 1: an imperative-verb keyword list in English and romanised Hindi,
# the approach of rule-based desktop assistants. Any listed verb -> computer.
_KW = re.compile(r"\b(open|launch|start|close|play|pause|mute|turn|increase|decrease|search|find|take|"
                 r"delete|create|write|set|lock|restart|shut|kholo|khol|band|chalao|bajao|badhao|kam|"
                 r"dhoondo|lo|banao|likho|karo|kar do)\b", re.I)


def keyword(text):
    return "computer" if _KW.search(text) else "none"


# Baseline 2: zero-shot classification by a local LLM through Ollama.
PROMPT = ("You route requests for a desktop assistant. Classify the user's message into exactly one label:\n"
          "computer = the user wants an action performed on their computer (open an app, change a setting, "
          "find a file, control media, read battery/RAM/Wi-Fi of their machine).\n"
          "app = the user wants the assistant's own interface changed (new chat, delete this chat, clear history, "
          "open the assistant's settings, dark mode, web search on/off).\n"
          "build = the user wants a website or web page built.\n"
          "none = anything to be answered in text: questions, how-to questions, writing a poem/story/email, "
          "small talk, or a request NOT to do something.\n"
          "The message may be in English, Hindi (Devanagari) or Hinglish. Reply with only the label.\n\nMessage: ")


def llm(text, model="qwen2.5-coder:7b"):
    body = json.dumps({"model": model, "prompt": PROMPT + text, "stream": False,
                       "options": {"temperature": 0, "num_predict": 5}}).encode()
    req = urllib.request.Request("http://127.0.0.1:11434/api/generate", data=body,
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=120) as resp:
        out = json.load(resp)["response"].strip().lower()
    for lab in LABELS:
        if lab in out:
            return lab
    return "none"


def timed(fn, text, repeat):
    times = []
    for _ in range(repeat):
        t0 = time.perf_counter()
        pred = fn(text)
        times.append((time.perf_counter() - t0) * 1000.0)
    return pred, statistics.median(times)


def wilson(k, n, z=1.96):
    if n == 0:
        return (0.0, 0.0)
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return (c - h, c + h)


def metrics(gold, pred):
    n = len(gold)
    correct = sum(g == p for g, p in zip(gold, pred))
    cm = {g: {p: 0 for p in LABELS} for g in LABELS}
    for g, p in zip(gold, pred):
        cm[g][p] += 1
    per = {}
    for lab in LABELS:
        tp = cm[lab][lab]
        fp = sum(cm[g][lab] for g in LABELS if g != lab)
        fn = sum(cm[lab][p] for p in LABELS if p != lab)
        prec = tp / (tp + fp) if tp + fp else 0.0
        rec = tp / (tp + fn) if tp + fn else 0.0
        f1 = 2 * prec * rec / (prec + rec) if prec + rec else 0.0
        per[lab] = {"precision": prec, "recall": rec, "f1": f1, "support": tp + fn}
    nonaction = [i for i, g in enumerate(gold) if g == "none"]
    action = [i for i, g in enumerate(gold) if g != "none"]
    false_act = sum(pred[i] != "none" for i in nonaction)
    missed = sum(pred[i] == "none" for i in action)
    return {"n": n, "accuracy": correct / n, "accuracy_ci95": wilson(correct, n),
            "macro_f1": sum(per[l]["f1"] for l in LABELS) / len(LABELS), "per_label": per,
            "confusion": cm,
            "false_actuation_rate": false_act / len(nonaction), "false_actuation": [false_act, len(nonaction)],
            "false_actuation_ci95": wilson(false_act, len(nonaction)),
            "missed_action_rate": missed / len(action), "missed_action": [missed, len(action)]}


def main():
    systems = {"smaran_rules": (smaran_rules, 200), "smaran": (smaran, 200), "keyword": (keyword, 200), "llm_qwen2.5-coder-7b": (llm, 1)}
    out = {"commit": commit, "dataset": DATASET, "n_items": len(rows), "systems": {}}
    per_item = []
    preds = {}
    for name, (fn, repeat) in systems.items():
        ps, lat = [], []
        for r in rows:
            p, ms = timed(fn, r["text"], repeat)
            ps.append(p)
            lat.append(ms)
        preds[name] = ps
        gold = [r["label"] for r in rows]
        res = {"overall": metrics(gold, ps),
               "latency_ms": {"median": statistics.median(lat), "p95": sorted(lat)[int(0.95 * len(lat)) - 1],
                              "mean": statistics.mean(lat)},
               "by_lang": {}}
        for lang in ("en", "hing", "hi"):
            idx = [i for i, r in enumerate(rows) if r["lang"] == lang]
            res["by_lang"][lang] = metrics([gold[i] for i in idx], [ps[i] for i in idx])
        out["systems"][name] = res
        print(name, "acc=%.3f macroF1=%.3f FAR=%.3f MAR=%.3f lat_med=%.3fms" % (
            res["overall"]["accuracy"], res["overall"]["macro_f1"], res["overall"]["false_actuation_rate"],
            res["overall"]["missed_action_rate"], res["latency_ms"]["median"]), flush=True)
    # McNemar (exact binomial) SMARAN vs each baseline, on correctness.
    gold = [r["label"] for r in rows]
    for base in ("smaran_rules", "keyword", "llm_qwen2.5-coder-7b"):
        b = sum(1 for i in range(len(rows)) if preds["smaran"][i] == gold[i] and preds[base][i] != gold[i])
        c = sum(1 for i in range(len(rows)) if preds["smaran"][i] != gold[i] and preds[base][i] == gold[i])
        n = b + c
        k = min(b, c)
        p = min(1.0, 2 * sum(math.comb(n, j) for j in range(0, k + 1)) / (2 ** n)) if n else 1.0
        out["mcnemar_vs_" + base] = {"smaran_only_correct": b, "baseline_only_correct": c, "p_exact": p}
    for i, r in enumerate(rows):
        per_item.append({**r, **{"pred_" + k: v[i] for k, v in preds.items()}})
    res_dir = HERE / "results"
    res_dir.mkdir(exist_ok=True)
    (res_dir / ("e1_intent_%s.json" % TAG)).write_text(json.dumps(out, indent=2, ensure_ascii=False), encoding="utf-8")
    with open(res_dir / ("e1_items_%s.csv" % TAG), "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=list(per_item[0].keys()))
        w.writeheader()
        w.writerows(per_item)
    print(json.dumps({k: v for k, v in out.items() if k.startswith("mcnemar")}, indent=1))


if __name__ == "__main__":
    main()
