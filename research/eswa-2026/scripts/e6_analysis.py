"""E6: one table of every system, recomputed from the per-item prediction
files of e1-e5 (no new model calls). Adds, for the strongest LLM, the two
cascades, the crossover ratio against the router for every system, paired
bootstrap and exact McNemar tests against the router, per-language results
and the noise results. Writes results/all_systems.json."""
import csv
import json
import math
import random
import statistics
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
R = HERE / "results"
LABELS = ["computer", "app", "build", "none"]


def load(p):
    return list(csv.DictReader(open(p, encoding="utf-8")))


def summary(gold, pred):
    k = {"n": len(gold), "correct": 0, "fa": 0, "ma": 0, "wa": 0,
         "n_none": sum(g == "none" for g in gold), "n_act": sum(g != "none" for g in gold)}
    for g, p in zip(gold, pred):
        if g == p:
            k["correct"] += 1
        elif g == "none":
            k["fa"] += 1
        elif p == "none":
            k["ma"] += 1
        else:
            k["wa"] += 1
    f1 = []
    for lab in LABELS:
        tp = sum(g == lab and p == lab for g, p in zip(gold, pred))
        fp = sum(g != lab and p == lab for g, p in zip(gold, pred))
        fn = sum(g == lab and p != lab for g, p in zip(gold, pred))
        pr = tp / (tp + fp) if tp + fp else 0.0
        rc = tp / (tp + fn) if tp + fn else 0.0
        f1.append(2 * pr * rc / (pr + rc) if pr + rc else 0.0)
    k.update(accuracy=k["correct"] / k["n"], macro_f1=sum(f1) / 4,
             far=k["fa"] / k["n_none"] if k["n_none"] else None, mar=k["ma"] / k["n_act"] if k["n_act"] else None)
    return k


def mcnemar(gold, a, b):
    x = sum(1 for g, p, q in zip(gold, a, b) if p == g and q != g)
    y = sum(1 for g, p, q in zip(gold, a, b) if p != g and q == g)
    n, k = x + y, min(x, y)
    return {"router_only": x, "other_only": y, "p": min(1.0, 2 * sum(math.comb(n, j) for j in range(k + 1)) / 2 ** n) if n else 1.0}


def bootstrap(gold, a, b, reps=10000, seed=7):
    rng = random.Random(seed)
    n = len(gold)
    d = {"accuracy": [], "far": [], "mar": []}
    for _ in range(reps):
        idx = [rng.randrange(n) for _ in range(n)]
        g = [gold[i] for i in idx]
        sa, sb = summary(g, [a[i] for i in idx]), summary(g, [b[i] for i in idx])
        for m in d:
            d[m].append(sb[m] - sa[m])
    out = {}
    for m, v in d.items():
        v.sort()
        out[m] = {"ci95": [v[int(0.025 * reps)], v[int(0.975 * reps) - 1]],
                  "p": min(1.0, 2 * min(sum(x <= 0 for x in v), sum(x >= 0 for x in v)) / reps)}
    return out


def crossover(r, o):
    """lambda* = (MA_R - MA_o) / (U_o - U_R) when the other system has more
    unwanted actions and fewer missed ones; None when one dominates."""
    ur, uo = r["fa"] + r["wa"], o["fa"] + o["wa"]
    if uo > ur and o["ma"] < r["ma"]:
        return (r["ma"] - o["ma"]) / (uo - ur)
    return None


def main():
    e1 = {t: load(R / f) for t, f in (("a", "e1_items_a_head.csv"), ("b", "e1_items_b.csv"))}
    e4 = {t: load(R / ("e4_items_%s.csv" % t)) for t in "ab"}
    e2b, e3b = load(R / "e2_items_b.csv"), load(R / "e3_items_b.csv")
    e3 = json.loads((R / "e3_trained.json").read_text(encoding="utf-8"))
    out = {"sets": {}}
    for t in "ab":
        rows = e1[t]
        for other in (e4[t],) + ((e2b, e3b) if t == "b" else ()):
            assert [x["text"] for x in other] == [x["text"] for x in rows]
        gold = [x["label"] for x in rows]
        P = {"keyword": [x["pred_keyword"] for x in rows],
             "rules_no_norm": [x["pred_smaran_rules"] for x in rows],
             "rules": [x["pred_smaran"] for x in rows],
             "coder_zero": [x["pred_llm_qwen2.5-coder-7b"] for x in rows],
             "qwen_zero": [x["pred_qwen2.5:7b_zero"] for x in e4[t]],
             "llama_zero": [x["pred_llama3.1:8b_zero"] for x in e4[t]]}
        if t == "b":
            P["coder_few"] = [x["pred_llm_fewshot"] for x in e2b]
            P["qwen_few"] = [x["pred_qwen2.5:7b_few"] for x in e4[t]]
            P["llama_few"] = [x["pred_llama3.1:8b_few"] for x in e4[t]]
            P["tfidf_lr"] = [x["pred_tfidf_lr"] for x in e3b]
            for s in e3["muril"]["seeds"]:
                P["muril_s%d" % s] = [x["pred_muril_s%d" % s] for x in e3b]
        P["fallback_qwen"] = [r if r != "none" else q for r, q in zip(P["rules"], P["qwen_zero"])]
        P["agree_qwen"] = [r if r != "none" and q != "none" else "none" for r, q in zip(P["rules"], P["qwen_zero"])]
        P = {k: v for k, v in P.items() if v is not None}
        S = {k: summary(gold, v) for k, v in P.items()}
        res = {"systems": S, "vs_rules": {}, "by_lang": {}}
        for k, v in P.items():
            if k == "rules":
                continue
            res["vs_rules"][k] = {"mcnemar": mcnemar(gold, P["rules"], v), "lambda_star": crossover(S["rules"], S[k])}
            if t == "b":
                res["vs_rules"][k]["bootstrap"] = bootstrap(gold, P["rules"], v)
        langs = [x["lang"] for x in rows]
        for k, v in P.items():
            res["by_lang"][k] = {lg: summary([g for g, l in zip(gold, langs) if l == lg], [p for p, l in zip(v, langs) if l == lg])
                                 for lg in ("en", "hing", "hi")}
        subs = [x["subtype"] for x in rows]
        res["by_subtype"] = {k: {st: summary([g for g, s in zip(gold, subs) if s == st], [p for p, s in zip(v, subs) if s == st])
                                 for st in sorted(set(subs))} for k, v in P.items()}
        if t == "b":
            m = [S["muril_s%d" % s] for s in e3["muril"]["seeds"]]
            res["muril_aggregate"] = {f: {"mean": statistics.mean(x[f] for x in m), "sd": statistics.stdev(x[f] for x in m),
                                          "min": min(x[f] for x in m), "max": max(x[f] for x in m)}
                                      for f in ("accuracy", "macro_f1", "far", "mar", "fa", "ma", "wa", "correct")}
        out["sets"][t] = res
        print(t, {k: (round(v["accuracy"], 3), v["fa"], v["ma"], v["wa"]) for k, v in S.items()})
        print("  lambda*", {k: (round(v["lambda_star"], 2) if v["lambda_star"] else None) for k, v in res["vs_rules"].items()})
    e2 = json.loads((R / "e2_cascade.json").read_text(encoding="utf-8"))
    e5 = json.loads((R / "e5_noise_llms.json").read_text(encoding="utf-8"))
    out["noise"] = {p: {"rules": e2["noise"][p]["rules"], "coder_zero": e2["noise"][p]["llm_zero"],
                        "qwen_zero": e5["qwen2.5:7b"][p], "llama_zero": e5["llama3.1:8b"][p]} for p in ("0.1", "0.2", "0.3")}
    lat = json.loads((R / "e1_intent_b.json").read_text(encoding="utf-8"))["systems"]
    e4j = json.loads((R / "e4_llms.json").read_text(encoding="utf-8"))
    out["latency_ms_median_b"] = {
        "rules": lat["smaran"]["latency_ms"]["median"], "keyword": lat["keyword"]["latency_ms"]["median"],
        "coder_zero": lat["llm_qwen2.5-coder-7b"]["latency_ms"]["median"], "coder_few": e2["fewshot"]["latency_ms"]["median"],
        "qwen_zero": e4j["models"]["qwen2.5:7b"]["zero_b"]["latency_ms_median"], "qwen_few": e4j["models"]["qwen2.5:7b"]["few_b"]["latency_ms_median"],
        "llama_zero": e4j["models"]["llama3.1:8b"]["zero_b"]["latency_ms_median"], "llama_few": e4j["models"]["llama3.1:8b"]["few_b"]["latency_ms_median"],
        "tfidf_lr": e3["tfidf_lr"]["latency_ms_median"],
        "muril": statistics.median(r["latency_ms_median"] for r in e3["muril"]["runs"])}
    out["latency_p95_b"] = {"rules": lat["smaran"]["latency_ms"]["p95"], "coder_zero": lat["llm_qwen2.5-coder-7b"]["latency_ms"]["p95"]}
    (R / "all_systems.json").write_text(json.dumps(out, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
