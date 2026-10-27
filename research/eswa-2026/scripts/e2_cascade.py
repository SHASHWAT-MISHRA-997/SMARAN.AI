"""E2-E4 for the ESWA paper, run at one commit on both sets.

E2  cascades of the deterministic router (R) and the zero-shot LLM (L):
    fallback (R, else L when R says none) and agreement (act only when both
    say act; the label is R's). Paired bootstrap for differences against R.
E3  few-shot LLM: 12 examples drawn from set A (one per label x language,
    fixed seed), evaluated on held-out set B only.
E4  robustness to typing noise on set B: each word of >= 3 letters is
    perturbed with probability p (delete / swap / duplicate / keyboard
    neighbour for Latin letters), fixed seed per p.
Writes results/e2_*.json and results/e2_items_b.csv.
"""
import csv
import json
import random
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
MODEL = "qwen2.5-coder:7b"
commit = subprocess.run(["git", "-C", str(ROOT), "rev-parse", "--short", "HEAD"], capture_output=True, text=True).stdout.strip()


def load(name):
    return list(csv.DictReader(open(HERE / "data" / name, encoding="utf-8")))


def rules(text):
    r = classify(text)
    return r["kind"] if r else "none"


def rules_no_norm(text):
    r = _classify(text)
    return r["kind"] if r else "none"


PROMPT = ("You route requests for a desktop assistant. Classify the user's message into exactly one label:\n"
          "computer = the user wants an action performed on their computer (open an app, change a setting, "
          "find a file, control media, read battery/RAM/Wi-Fi of their machine).\n"
          "app = the user wants the assistant's own interface changed (new chat, delete this chat, clear history, "
          "open the assistant's settings, dark mode, web search on/off).\n"
          "build = the user wants a website or web page built.\n"
          "none = anything to be answered in text: questions, how-to questions, writing a poem/story/email, "
          "small talk, or a request NOT to do something.\n"
          "The message may be in English, Hindi (Devanagari) or Hinglish. Reply with only the label.\n\n")


def llm(text, shots=""):
    body = json.dumps({"model": MODEL, "prompt": PROMPT + shots + "Message: " + text, "stream": False,
                       "options": {"temperature": 0, "num_predict": 5, "seed": 0}}).encode()
    req = urllib.request.Request("http://127.0.0.1:11434/api/generate", data=body,
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=120) as resp:
        out = json.load(resp)["response"].strip().lower()
    for lab in LABELS:
        if lab in out:
            return lab
    return "none"


def counts(gold, pred):
    """Correct, false actuations (gold none -> act), missed actions (gold act
    -> none), wrong-action (act -> other act)."""
    c = fa = ma = wa = 0
    for g, p in zip(gold, pred):
        if g == p:
            c += 1
        elif g == "none":
            fa += 1
        elif p == "none":
            ma += 1
        else:
            wa += 1
    return {"n": len(gold), "correct": c, "fa": fa, "ma": ma, "wa": wa,
            "n_none": sum(g == "none" for g in gold), "n_act": sum(g != "none" for g in gold)}


def macro_f1(gold, pred):
    f = []
    for lab in LABELS:
        tp = sum(g == lab and p == lab for g, p in zip(gold, pred))
        fp = sum(g != lab and p == lab for g, p in zip(gold, pred))
        fn = sum(g == lab and p != lab for g, p in zip(gold, pred))
        pr = tp / (tp + fp) if tp + fp else 0.0
        rc = tp / (tp + fn) if tp + fn else 0.0
        f.append(2 * pr * rc / (pr + rc) if pr + rc else 0.0)
    return sum(f) / len(f)


def summary(gold, pred):
    k = counts(gold, pred)
    return {**k, "accuracy": k["correct"] / k["n"], "macro_f1": macro_f1(gold, pred),
            "far": k["fa"] / k["n_none"] if k["n_none"] else None,
            "mar": k["ma"] / k["n_act"] if k["n_act"] else None}


def bootstrap(gold, a, b, reps=10000, seed=7):
    """Paired bootstrap 95% CI of (b - a) for accuracy, FAR and MAR."""
    rng = random.Random(seed)
    n = len(gold)
    d = {"accuracy": [], "far": [], "mar": []}
    for _ in range(reps):
        idx = [rng.randrange(n) for _ in range(n)]
        g = [gold[i] for i in idx]
        sa, sb = counts(g, [a[i] for i in idx]), counts(g, [b[i] for i in idx])
        d["accuracy"].append((sb["correct"] - sa["correct"]) / n)
        d["far"].append(sb["fa"] / max(sb["n_none"], 1) - sa["fa"] / max(sa["n_none"], 1))
        d["mar"].append(sb["ma"] / max(sb["n_act"], 1) - sa["ma"] / max(sa["n_act"], 1))
    out = {}
    for k, v in d.items():
        v.sort()
        out[k] = {"ci95": [v[int(0.025 * reps)], v[int(0.975 * reps) - 1]], "p_two_sided": min(1.0, 2 * min(
            sum(x <= 0 for x in v), sum(x >= 0 for x in v)) / reps)}
    return out


def fallback(r, l):
    return [x if x != "none" else y for x, y in zip(r, l)]


def agreement(r, l):
    return [x if (x != "none" and y != "none") else "none" for x, y in zip(r, l)]


# Keyboard neighbours on a QWERTY layout, for substitution typos.
_ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"]
_NB = {}
for ri, row in enumerate(_ROWS):
    for ci, ch in enumerate(row):
        nb = [row[j] for j in (ci - 1, ci + 1) if 0 <= j < len(row)]
        for rj in (ri - 1, ri + 1):
            if 0 <= rj < len(_ROWS):
                nb += [_ROWS[rj][j] for j in (ci - 1, ci, ci + 1) if 0 <= j < len(_ROWS[rj])]
        _NB[ch] = nb


def perturb(text, p, rng):
    words = text.split()
    out = []
    for w in words:
        if len(w) >= 3 and rng.random() < p:
            i = rng.randrange(len(w))
            op = rng.choice(["del", "swap", "dup", "sub"])
            if op == "sub" and w[i].lower() not in _NB:
                op = "del"
            if op == "del":
                w = w[:i] + w[i + 1:]
            elif op == "swap" and i < len(w) - 1:
                w = w[:i] + w[i + 1] + w[i] + w[i + 2:]
            elif op == "dup":
                w = w[:i] + w[i] + w[i:]
            elif op == "sub":
                w = w[:i] + rng.choice(_NB[w[i].lower()]) + w[i + 1:]
        out.append(w)
    return " ".join(out)


def fewshot_block(rows_a, seed=13):
    rng = random.Random(seed)
    lines = ["Examples:"]
    for lab in LABELS:
        for lang in ("en", "hing", "hi"):
            pool = [r for r in rows_a if r["label"] == lab and r["lang"] == lang]
            ex = rng.choice(pool)
            lines.append("Message: %s\nLabel: %s" % (ex["text"], lab))
    return "\n".join(lines) + "\n\n", 12


def timed_list(fn, texts):
    preds, lat = [], []
    for t in texts:
        t0 = time.perf_counter()
        preds.append(fn(t))
        lat.append((time.perf_counter() - t0) * 1000.0)
    return preds, lat


def main():
    a, b = load("intent_benchmark.csv"), load("intent_testset_b.csv")
    # Zero-shot LLM predictions were produced by e1_intent.py with the same
    # prompt at temperature 0; they are reused (re-running set A reproduced
    # them exactly: 85.8%).
    prev = {"a": list(csv.DictReader(open(HERE / "results" / "e1_items_a_head.csv", encoding="utf-8"))),
            "b": list(csv.DictReader(open(HERE / "results" / "e1_items_b.csv", encoding="utf-8")))}
    out = {"commit": commit, "model": MODEL, "sets": {}}
    for tag, rows in (("a", a), ("b", b)):
        gold = [r["label"] for r in rows]
        R = [rules(r["text"]) for r in rows]
        R0 = [rules_no_norm(r["text"]) for r in rows]
        L = [p["pred_llm_qwen2.5-coder-7b"] for p in prev[tag]]
        assert [p["text"] for p in prev[tag]] == [r["text"] for r in rows]
        systems = {"rules_no_norm": R0, "rules": R, "llm_zero": L,
                   "cascade_fallback": fallback(R, L), "cascade_agree": agreement(R, L)}
        res = {k: summary(gold, v) for k, v in systems.items()}
        res["bootstrap_vs_rules"] = {k: bootstrap(gold, R, v) for k, v in systems.items() if k != "rules"}
        res["by_lang"] = {k: {lang: summary([g for g, r in zip(gold, rows) if r["lang"] == lang],
                                            [p for p, r in zip(v, rows) if r["lang"] == lang])
                              for lang in ("en", "hing", "hi")} for k, v in systems.items()}
        res["by_subtype"] = {k: {st: summary([g for g, r in zip(gold, rows) if r["subtype"] == st],
                                             [p for p, r in zip(v, rows) if r["subtype"] == st])
                                 for st in sorted({r["subtype"] for r in rows})} for k, v in systems.items()}
        out["sets"][tag] = res
        print(tag, {k: (round(v["accuracy"], 3), v["fa"], v["ma"], v["wa"]) for k, v in res.items()
                    if isinstance(v, dict) and "accuracy" in v}, flush=True)
        if tag == "b":
            items = [{**r, **{"pred_" + k: v[i] for k, v in systems.items()}} for i, r in enumerate(rows)]

    # E3: few-shot LLM on B, examples from A.
    shots, k = fewshot_block(a)
    gold_b = [r["label"] for r in b]
    F, lat_f = timed_list(lambda t: llm(t, shots), [r["text"] for r in b])
    out["fewshot"] = {"k": k, "seed": 13, "examples": shots, "b": summary(gold_b, F),
                      "latency_ms": {"median": statistics.median(lat_f), "mean": statistics.mean(lat_f)},
                      "bootstrap_vs_rules": bootstrap(gold_b, [rules(r["text"]) for r in b], F),
                      "cascade_agree_b": summary(gold_b, agreement([rules(r["text"]) for r in b], F))}
    for i, f in enumerate(F):
        items[i]["pred_llm_fewshot"] = f
    print("fewshot", {k2: out["fewshot"]["b"][k2] for k2 in ("accuracy", "fa", "ma", "wa")}, flush=True)

    # E4: typing noise on B.
    out["noise"] = {}
    for p in (0.1, 0.2, 0.3):
        rng = random.Random(int(p * 1000))
        noisy = [perturb(r["text"], p, rng) for r in b]
        Rn = [rules(t) for t in noisy]
        Ln, _ = timed_list(llm, noisy)
        out["noise"][str(p)] = {"rules": summary(gold_b, Rn), "llm_zero": summary(gold_b, Ln),
                                "cascade_agree": summary(gold_b, agreement(Rn, Ln)),
                                "changed_items": sum(x != r["text"] for x, r in zip(noisy, b)),
                                "examples": [[r["text"], x] for x, r in zip(noisy, b)][:12]}
        print("noise", p, {s: (round(v["accuracy"], 3), v["fa"]) for s, v in out["noise"][str(p)].items()
                           if isinstance(v, dict) and "accuracy" in v}, flush=True)
    (HERE / "results" / "e2_cascade.json").write_text(json.dumps(out, indent=2, ensure_ascii=False), encoding="utf-8")
    with open(HERE / "results" / "e2_items_b.csv", "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=list(items[0].keys()))
        w.writeheader()
        w.writerows(items)


if __name__ == "__main__":
    main()
