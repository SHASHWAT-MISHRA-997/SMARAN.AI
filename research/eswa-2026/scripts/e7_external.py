"""E7: external, human-written test data, following external/PROTOCOL.md
(mapping and sample fixed before this script was run).

Corpora: MASSIVE en-US and hi-IN test (crowd-written), Hinglish-TOP human-
annotated test (code-switched, Latin script). Binary act-or-answer.
Router (with and without normalisation) and TF-IDF (retrained on set A as in
e3) on every mapped item; the three LLMs zero-shot, plus the router and TF-IDF,
on a stratified sample of 250 ACT + 250 ANSWER per corpus.
Writes results/e7_external.json and results/e7_items_<corpus>.csv.
"""
import csv
import json
import math
import random
import re
import statistics
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
ROOT = HERE.parents[1]
EXT = HERE / "external"
sys.path.insert(0, str(ROOT / "backend"))
sys.path.insert(0, str(HERE / "scripts"))
from app.act import classify, _classify  # noqa: E402
import e2_cascade as e2  # noqa: E402
import e3_trained as e3  # noqa: E402
import e4_llms as e4  # noqa: E402

MAP = json.loads((EXT / "mapping.json").read_text(encoding="utf-8"))
LLMS = {"coder": "qwen2.5-coder:7b", "qwen": "qwen2.5:7b", "llama": "llama3.1:8b"}


def corpora():
    out = {}
    for loc in ("en-US", "hi-IN"):
        items = []
        for line in open(EXT / "massive" / "1.1" / "data" / ("%s.jsonl" % loc), encoding="utf-8"):
            r = json.loads(line)
            if r["partition"] != "test":
                continue
            m = MAP["massive"]
            gold = "ACT" if r["intent"] in m["ACT"] else "ANSWER" if r["intent"] in m["ANSWER"] else None
            assert gold or r["intent"] in m["EXCLUDED"], r["intent"]
            if gold:
                items.append({"id": r["id"], "text": r["utt"], "intent": r["intent"], "gold": gold})
        out["massive_" + loc] = items
    items = []
    p = EXT / "hinglish_top" / "Hinglish-TOP-Dataset-main" / "Dataset" / "Human Annotated Data" / "test.tsv"
    rows = list(csv.reader(open(p, encoding="utf-8"), delimiter="\t"))
    assert rows[0][:2] == ["en_query", "cs_query"]
    for i, r in enumerate(rows[1:]):
        if len(r) < 4 or not r[1].strip():
            continue
        intent = re.match(r"\[(IN:\w+)", r[3].strip()).group(1)
        m = MAP["hinglish_top"]
        gold = "ACT" if intent in m["ACT"] else "ANSWER" if intent in m["ANSWER"] else None
        assert gold or intent in m["EXCLUDED"], intent
        if gold:
            items.append({"id": str(i), "text": r[1].strip(), "intent": intent, "gold": gold})
    out["hinglish_top"] = items
    return out


def act(route):
    return "ACT" if route in ("app", "computer", "build") else "ANSWER"


def router(fn, t):
    got = fn(t)
    return act(got["kind"] if got else "none")


def metrics(gold, pred):
    n = len(gold)
    c = sum(g == p for g, p in zip(gold, pred))
    na = sum(g == "ANSWER" for g in gold)
    nact = n - na
    fa = sum(g == "ANSWER" and p == "ACT" for g, p in zip(gold, pred))
    ma = sum(g == "ACT" and p == "ANSWER" for g, p in zip(gold, pred))
    return {"n": n, "correct": c, "accuracy": c / n, "n_answer": na, "n_act": nact, "fa": fa, "ma": ma,
            "far": fa / na, "mar": ma / nact}


def mcnemar(gold, a, b):
    x = sum(1 for g, p, q in zip(gold, a, b) if p == g and q != g)
    y = sum(1 for g, p, q in zip(gold, a, b) if p != g and q == g)
    n, k = x + y, min(x, y)
    return {"router_only": x, "other_only": y, "p": min(1.0, 2 * sum(math.comb(n, j) for j in range(k + 1)) / 2 ** n) if n else 1.0}


def boot(gold, a, b, reps=10000, seed=7):
    rng = random.Random(seed)
    d = {"accuracy": [], "far": [], "mar": []}
    for _ in range(reps):
        idx = [rng.randrange(len(gold)) for _ in gold]
        g = [gold[i] for i in idx]
        ma_, mb = metrics(g, [a[i] for i in idx]), metrics(g, [b[i] for i in idx])
        for k in d:
            d[k].append(mb[k] - ma_[k])
    out = {}
    for k, v in d.items():
        v.sort()
        out[k] = {"ci95": [v[250], v[9749]], "p": min(1.0, 2 * min(sum(x <= 0 for x in v), sum(x >= 0 for x in v)) / reps)}
    return out


def main():
    C = corpora()
    A = e2.load("intent_benchmark.csv")
    # TF-IDF exactly as in e3: trained on set A with 4 routes, mapped to act/answer.
    from sklearn.feature_extraction.text import TfidfVectorizer  # noqa: F401  (e3.tfidf imports what it needs)
    out = {"protocol_sha256": (EXT / "PREREGISTERED.sha256").read_text(encoding="utf-8"), "corpora": {}}
    prev = HERE / "results" / "e7_external.json"
    only = set(sys.argv[1:])  # resume: run only these corpora, keep the others' saved results
    if only and prev.exists():
        out["corpora"] = json.loads(prev.read_text(encoding="utf-8"))["corpora"]
    rng = random.Random(20261028)
    for name, items in C.items():
        gold = [x["gold"] for x in items]
        if only and name not in only:
            # Draw this corpus's sample anyway so the shared generator reaches
            # the next corpus in exactly the state of an uninterrupted run.
            acts = [i for i, g in enumerate(gold) if g == "ACT"]
            ans = [i for i, g in enumerate(gold) if g == "ANSWER"]
            rng.sample(acts, 250)
            rng.sample(ans, 250)
            continue
        R = [router(classify, x["text"]) for x in items]
        R0 = [router(_classify, x["text"]) for x in items]
        T4, _ = e3.tfidf(A, items)
        T = [act(p) for p in T4]
        res = {"n_mapped": len(items), "n_act": gold.count("ACT"), "n_answer": gold.count("ANSWER"),
               "full": {"rules": metrics(gold, R), "rules_no_norm": metrics(gold, R0), "tfidf_lr": metrics(gold, T)}}
        acts = [i for i, g in enumerate(gold) if g == "ACT"]
        ans = [i for i, g in enumerate(gold) if g == "ANSWER"]
        sample = sorted(rng.sample(acts, 250) + rng.sample(ans, 250))
        gs = [gold[i] for i in sample]
        P = {"rules": [R[i] for i in sample], "tfidf_lr": [T[i] for i in sample]}
        lat = {}
        for key, model in LLMS.items():
            e4.ask(model, "hello")
            preds, ts = [], []
            for i in sample:
                t0 = time.perf_counter()
                preds.append(act(e4.ask(model, items[i]["text"])[0]))
                ts.append((time.perf_counter() - t0) * 1000)
            P[key] = preds
            lat[key] = statistics.median(ts)
            print(name, key, "acc=%.3f" % metrics(gs, preds)["accuracy"], flush=True)
        res["sample"] = {k: metrics(gs, v) for k, v in P.items()}
        res["sample_vs_rules"] = {k: {"mcnemar": mcnemar(gs, P["rules"], v), "bootstrap": boot(gs, P["rules"], v)}
                                  for k, v in P.items() if k != "rules"}
        res["llm_latency_ms_median"] = lat
        out["corpora"][name] = res
        print(name, "full router acc=%.3f far=%.3f mar=%.3f" % (res["full"]["rules"]["accuracy"], res["full"]["rules"]["far"],
                                                               res["full"]["rules"]["mar"]), flush=True)
        with open(HERE / "results" / ("e7_items_%s.csv" % name), "w", newline="", encoding="utf-8") as fh:
            w = csv.DictWriter(fh, fieldnames=["id", "text", "intent", "gold", "in_sample", "pred_rules", "pred_rules_no_norm",
                                               "pred_tfidf_lr"] + ["pred_" + k for k in LLMS])
            w.writeheader()
            pos = {i: j for j, i in enumerate(sample)}
            for i, x in enumerate(items):
                row = {**x, "in_sample": int(i in pos), "pred_rules": R[i], "pred_rules_no_norm": R0[i], "pred_tfidf_lr": T[i]}
                for k in LLMS:
                    row["pred_" + k] = P[k][pos[i]] if i in pos else ""
                w.writerow(row)
        (HERE / "results" / "e7_external.json").write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main()
