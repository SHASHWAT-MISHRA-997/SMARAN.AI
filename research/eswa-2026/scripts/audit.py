"""Audit: recompute every number the paper states from the raw data and the
per-item prediction files, independently of e6/tables.py, and check that the
text says exactly that. Re-runs the router to confirm its stored predictions,
checks Proposition 1, and lists numbers in paper.txt no check covered.
Run: python scripts/audit.py   (must end with FAILURES: 0)"""
import csv
import json
import math
import random
import re
import sys
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
ROOT = HERE.parents[1]
RES = HERE / "results"
sys.path.insert(0, str(ROOT / "backend"))
sys.path.insert(0, str(HERE / "scripts"))
from app.act import classify, _classify  # noqa: E402
from app.act_translit import variants  # noqa: E402

TEXT = (HERE / "paper" / "paper.txt").read_text(encoding="utf-8")
TABLES = json.loads((HERE / "paper" / "tables.json").read_text(encoding="utf-8"))
fails, covered = [], set()
SEEDS = (11, 22, 33, 44, 55)


def r(x, nd=1):
    return str(Decimal(repr(x)).quantize(Decimal(1).scaleb(-nd), rounding=ROUND_HALF_UP))


def say(ok, msg):
    print(("PASS " if ok else "FAIL ") + msg)
    if not ok:
        fails.append(msg)


def check(name, *needles):
    for n in needles:
        covered.add(n)
        say(n in TEXT, name + ": text says '" + n + "'")


def eq(name, a, b):
    say(a == b, "%s: %s %s %s" % (name, a, "==" if a == b else "!=", b))


def load(p):
    return list(csv.DictReader(open(p, encoding="utf-8")))


def counts(gold, pred):
    k = dict(c=0, fa=0, ma=0, wa=0, nn=sum(g == "none" for g in gold), na=sum(g != "none" for g in gold), n=len(gold))
    for g, p in zip(gold, pred):
        if g == p:
            k["c"] += 1
        elif g == "none":
            k["fa"] += 1
        elif p == "none":
            k["ma"] += 1
        else:
            k["wa"] += 1
    return k


def acc(k):
    return r(100 * k["c"] / k["n"])


def far(k):
    return r(100 * k["fa"] / k["nn"])


def wilson(k, n, z=1.96):
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return c - h, c + h


def mcnemar(gold, a, b):
    x = sum(1 for g, p, q in zip(gold, a, b) if p == g and q != g)
    y = sum(1 for g, p, q in zip(gold, a, b) if p != g and q == g)
    n, k = x + y, min(x, y)
    return x, y, min(1.0, 2 * sum(math.comb(n, j) for j in range(k + 1)) / 2 ** n) if n else 1.0


def boot_far_p(gold, a, b, reps=10000, seed=7):
    rng = random.Random(seed)
    v = []
    for _ in range(reps):
        idx = [rng.randrange(len(gold)) for _ in gold]
        g = [gold[i] for i in idx]
        ca, cb = counts(g, [a[i] for i in idx]), counts(g, [b[i] for i in idx])
        v.append(cb["fa"] / max(cb["nn"], 1) - ca["fa"] / max(ca["nn"], 1))
    v.sort()
    return (v[250], v[9749]), min(1.0, 2 * min(sum(x <= 0 for x in v), sum(x >= 0 for x in v)) / reps)


def route(fn, t):
    got = fn(t)
    return got["kind"] if got else "none"


print("== 1. Data and reproducibility")
A, B = load(HERE / "data" / "intent_benchmark.csv"), load(HERE / "data" / "intent_testset_b.csv")
eq("set sizes", (len(A), len(B)), (240, 240))
e1 = {"a": load(RES / "e1_items_a_head.csv"), "b": load(RES / "e1_items_b.csv")}
e4 = {"a": load(RES / "e4_items_a.csv"), "b": load(RES / "e4_items_b.csv")}
e2b, e3b = load(RES / "e2_items_b.csv"), load(RES / "e3_items_b.csv")
for t, rows in (("a", A), ("b", B)):
    eq("router re-run reproduces stored predictions, set " + t, [route(classify, x["text"]) for x in rows], [x["pred_smaran"] for x in e1[t]])
    eq("ablation re-run reproduces stored predictions, set " + t, [route(_classify, x["text"]) for x in rows], [x["pred_smaran_rules"] for x in e1[t]])
    for f in (e1[t], e4[t]) + ((e2b, e3b) if t == "b" else ()):
        eq("item order matches data, set " + t, [x["text"] for x in f], [x["text"] for x in rows])

P = {}
for t, rows in (("a", A), ("b", B)):
    p = {"keyword": [x["pred_keyword"] for x in e1[t]], "no_norm": [x["pred_smaran_rules"] for x in e1[t]],
         "rules": [x["pred_smaran"] for x in e1[t]], "coder": [x["pred_llm_qwen2.5-coder-7b"] for x in e1[t]],
         "qwen": [x["pred_qwen2.5:7b_zero"] for x in e4[t]], "llama": [x["pred_llama3.1:8b_zero"] for x in e4[t]]}
    if t == "b":
        p.update(coder_few=[x["pred_llm_fewshot"] for x in e2b], qwen_few=[x["pred_qwen2.5:7b_few"] for x in e4[t]],
                 llama_few=[x["pred_llama3.1:8b_few"] for x in e4[t]], tfidf=[x["pred_tfidf_lr"] for x in e3b],
                 **{"muril%d" % s: [x["pred_muril_s%d" % s] for x in e3b] for s in SEEDS})
    p["fallback"] = [a if a != "none" else q for a, q in zip(p["rules"], p["qwen"])]
    p["agree"] = [a if a != "none" and q != "none" else "none" for a, q in zip(p["rules"], p["qwen"])]
    P[t] = p
gb, ga = [x["label"] for x in B], [x["label"] for x in A]
K = {k: counts(gb, v) for k, v in P["b"].items()}
KA = {k: counts(ga, v) for k, v in P["a"].items()}

print("\n== 2. Table 4 (set B) against recomputation")
names = {"keyword": "Keyword", "no_norm": "Rules, no", "rules": "Rules +", "tfidf": "TF-IDF", "coder": "Qwen2.5-Coder-7B, zero",
         "coder_few": "Qwen2.5-Coder-7B, 12", "qwen": "Qwen2.5-7B-Instruct, zero", "qwen_few": "Qwen2.5-7B-Instruct, 12",
         "llama": "Llama-3.1-8B, zero", "llama_few": "Llama-3.1-8B, 12", "fallback": "Fallback", "agree": "Agreement"}
for k, nm in names.items():
    row = next(x for x in TABLES["t_main"] if x[0].startswith(nm))
    v = K[k]
    lo, hi = wilson(v["c"], 240)
    eq("T4 %s accuracy" % k, row[1], "%s (%s–%s)" % (acc(v), r(100 * lo), r(100 * hi)))
    eq("T4 %s FA/MA/WA" % k, (row[3], row[4], row[5]), ("%d (%s)" % (v["fa"], far(v)), "%d (%s)" % (v["ma"], r(100 * v["ma"] / v["na"])), str(v["wa"])))
M = [K["muril%d" % s] for s in SEEDS]
macc = [m["c"] / 240 for m in M]
mean = sum(macc) / 5
sd = math.sqrt(sum((x - mean) ** 2 for x in macc) / 4)
row = next(x for x in TABLES["t_main"] if x[0].startswith("MuRIL"))
eq("T4 MuRIL mean ± sd", row[1], "%s ± %s" % (r(100 * mean), r(100 * sd)))

print("\n== 3. Section 6.1 text")
check("accuracies", "reached 89.6% accuracy (95% CI 85.1–92.8%)", "reached 90.4% zero-shot and 89.6% 12-shot",
      "Qwen2.5-Coder-7B reached 86.3% and 88.3%", "Llama-3.1-8B 85.0% and 62.5%", "86.3% (TF-IDF) and 77.8 ± 1.0%",
      "macro-F1 of 0.409", "highest accuracy, 92.5%", "the lowest, 66.3%")
eq("accuracies B", [acc(K[k]) for k in ("rules", "qwen", "qwen_few", "coder", "coder_few", "llama", "llama_few", "tfidf", "fallback", "keyword")],
   ["89.6", "90.4", "89.6", "86.3", "88.3", "85.0", "62.5", "86.3", "92.5", "66.3"])
eq("MuRIL never predicts app or build", sorted({p for s in SEEDS for p in P["b"]["muril%d" % s]}), ["computer", "none"])
tr = Counter = __import__("collections").Counter
eq("training app/build counts in set A", (Counter(x["label"] for x in A)["app"], Counter(x["label"] for x in A)["build"]), (22, 11))
check("training counts sentence", "with 18 assistant controls and 9 build requests in its training data")
check("errors", "executed 2 of 127 non-action utterances (FAR 1.6%)", "missed 19 of 113 actions (MAR 16.8%)",
      "Qwen2.5-7B-Instruct executed 12 (9.4%)", "TF-IDF 13 (10.2%)", "MuRIL between 12 and 19", "26 (20.5%) in both prompting regimes",
      "Llama-3.1-8B 26 (20.5%) zero-shot and 79 (62.2%) 12-shot", "missed few actions (1 to 8)")
eq("FA B", [K[k]["fa"] for k in ("rules", "qwen", "tfidf", "coder", "coder_few", "llama", "llama_few")], [2, 12, 13, 26, 26, 26, 79])
eq("MuRIL FA range", (min(m["fa"] for m in M), max(m["fa"] for m in M)), (12, 19))
eq("LLM MA range", (min(K[k]["ma"] for k in ("coder", "coder_few", "qwen", "qwen_few", "llama", "llama_few")), max(K[k]["ma"] for k in ("coder", "coder_few", "qwen", "qwen_few", "llama", "llama_few"))), (1, 8))
eq("few-shot never reduced FA", all(K[k + "_few"]["fa"] >= K[k]["fa"] for k in ("coder", "qwen", "llama")), True)
eq("telephone item is set B and Llama 12-shot routes it to an action", [p for x, p in zip(B, P["b"]["llama_few"]) if x["text"] == "who invented the telephone"], ["computer"])
eq("set A numbers", [(acc(KA[k]), far(KA[k])) for k in ("rules", "qwen", "llama", "coder", "fallback", "agree")],
   [("89.6", "5.3"), ("90.8", "10.5"), ("88.3", "16.7"), ("85.8", "19.3"), ("92.1", "13.2"), ("90.0", "2.6")])
check("set A text", "89.6% accuracy with a FAR of 5.3%", "90.8% and 10.5% for Qwen2.5-7B-Instruct", "88.3% and 16.7% for Llama-3.1-8B",
      "85.8% and 19.3% for Qwen2.5-Coder-7B", "92.1% and 90.0% with FARs of 13.2% and 2.6%")

print("\n== 4. Significance (6.2)")
others = ["coder", "coder_few", "qwen", "qwen_few", "llama", "llama_few"]
for k in others:
    x, y, p = mcnemar(gb, P["b"]["rules"], P["b"][k])
    eq("McNemar rules vs %s significant?" % k, p < 0.05, k == "llama_few")
x, y, p = mcnemar(gb, P["b"]["rules"], P["b"]["qwen"])
eq("Qwen-I McNemar", (x, y, r(p, 2)), (18, 20, "0.87"))
eq("TF-IDF McNemar p", r(mcnemar(gb, P["b"]["rules"], P["b"]["tfidf"])[2], 2), "0.30")
eq("MuRIL McNemar all < 0.001", all(mcnemar(gb, P["b"]["rules"], P["b"]["muril%d" % s])[2] < 0.001 for s in SEEDS), True)
ps = []
for k in others + ["tfidf", "fallback"] + ["muril%d" % s for s in SEEDS]:
    (lo, hi), pv = boot_far_p(gb, P["b"]["rules"], P["b"][k])
    ps.append(pv)
    say(lo > 0, "bootstrap FAR(%s) > FAR(router): CI [%s, %s], p=%s" % (k, r(100 * lo), r(100 * hi), pv))
eq("max bootstrap p <= 0.006", max(ps) <= 0.006, True)
(lo, hi), _ = boot_far_p(gb, P["b"]["rules"], P["b"]["qwen"])
eq("Qwen-I dFAR and CI", (r(100 * (K["qwen"]["fa"] - K["rules"]["fa"]) / 127), r(100 * lo), r(100 * hi)), ("7.9", "3.4", "12.9"))
eq("normalisation McNemar", mcnemar(gb, P["b"]["rules"], P["b"]["no_norm"])[:2], (18, 1))
eq("keyword McNemar p<0.001", mcnemar(gb, P["b"]["rules"], P["b"]["keyword"])[2] < 0.001, True)
check("6.2 text", "(McNemar p = 0.87)", "TF-IDF did not differ significantly either (p = 0.30)", "all five seeds (p < 0.001)",
      "(paired bootstrap, p ≤ 0.006", "7.9 percentage points (95% CI 3.4 to 12.9)", "(18 items against 1, p < 0.001)")

print("\n== 5. Expected cost (6.3) and Proposition 1")
U = lambda k: k["fa"] + k["wa"]  # noqa: E731


def lam(R_, O):
    return (R_["ma"] - O["ma"]) / (U(O) - U(R_)) if U(O) > U(R_) and O["ma"] < R_["ma"] else None


eq("U and MA (router, Qwen-I)", (U(K["rules"]), K["rules"]["ma"], U(K["qwen"]), K["qwen"]["ma"]), (6, 19, 21, 2))
eq("lambda* values B", [r(lam(K["rules"], K[k]), 2) for k in ("qwen", "coder", "llama", "tfidf", "fallback")], ["1.13", "0.68", "0.50", "0.33", "1.58"])
eq("lambda* values A", [r(lam(KA["rules"], KA[k]), 2) for k in ("qwen", "fallback")], ["1.27", "1.60"])
ml = [lam(K["rules"], m) for m in M]
eq("MuRIL lambda*: max and dominated seeds", (r(max(x for x in ml if x), 2), sum(x is None for x in ml)), ("0.24", 2))
dominated = [m for m, x in zip(M, ml) if x is None]
eq("dominated seeds have more errors of both kinds", all(U(m) > U(K["rules"]) and m["ma"] > K["rules"]["ma"] for m in dominated), True)
alls = [lam(K["rules"], K[k]) or 0 for k in ("keyword", "tfidf", "coder", "coder_few", "qwen", "qwen_few", "llama", "llama_few", "fallback", "agree")] + [x or 0 for x in ml]
allsA = [lam(KA["rules"], KA[k]) or 0 for k in ("keyword", "coder", "qwen", "llama", "fallback", "agree")]
eq("highest crossover over all non-ablation systems", (r(max(alls), 2), r(max(allsA), 2)), ("1.58", "1.60"))
nn = K["no_norm"]
eq("ablation U, MA and reverse crossover", (U(nn), nn["ma"], r((nn["ma"] - K["rules"]["ma"]) / (U(K["rules"]) - U(nn)), 1)), (1, 41, "4.4"))
check("6.3 text", "λ^{*} = 17/15 = 1.13 (1.27 on Set A)", "0.68 for Qwen2.5-Coder-7B, 0.50 for Llama-3.1-8B, 0.33 for TF-IDF and at most 0.24 for MuRIL",
      "1.58 on Set B and 1.60 on Set A", "one unwanted action and 41 missed ones", "λ above 4.4", "less than 4.4 missed ones")
for t in "ab":
    k = {kk: counts(gb if t == "b" else ga, v) for kk, v in P[t].items()}
    eq("Prop.1 set " + t, (k["agree"]["fa"] <= min(k["rules"]["fa"], k["qwen"]["fa"]), k["agree"]["ma"] >= max(k["rules"]["ma"], k["qwen"]["ma"])), (True, True))
eq("agreement: same 2 FA, +2 MA", (K["agree"]["fa"], K["agree"]["ma"] - K["rules"]["ma"]), (2, 2))
for l_ in (0.5, 1, 4, 10):
    t_ = l_ / (1 + l_)
    eq("Bayes threshold lambda=%s" % l_, (l_ * (1 - (t_ + 1e-9)) < t_ + 1e-9, l_ * (1 - (t_ - 1e-9)) < t_ - 1e-9), (True, False))

print("\n== 6. Language and script (6.4)")
lang = [x["lang"] for x in B]


def bylang(k, lg):
    return counts([g for g, l in zip(gb, lang) if l == lg], [p for p, l in zip(P["b"][k], lang) if l == lg])


eq("no-norm en/hing/hi", [acc(bylang("no_norm", l)) for l in ("en", "hing", "hi")], ["97.4", "94.1", "55.7"])
eq("rules hi", acc(bylang("rules", "hi")), "77.2")
hi_act = [i for i, x in enumerate(B) if x["lang"] == "hi" and x["label"] != "none"]
eq("hi actions: all missed before, 22 acted / 18 correct after", (len(hi_act), sum(P["b"]["no_norm"][i] == "none" for i in hi_act),
   sum(P["b"]["rules"][i] != "none" for i in hi_act), sum(P["b"]["rules"][i] == gb[i] for i in hi_act)), (35, 35, 22, 18))
eq("no en/hing change", sum(1 for i, x in enumerate(B) if x["lang"] != "hi" and P["b"]["rules"][i] != P["b"]["no_norm"][i]), 0)
eq("hi accuracy TF-IDF, Qwen-I", (acc(bylang("tfidf", "hi")), acc(bylang("qwen", "hi"))), ("86.1", "87.3"))
eq("Qwen-I FA by language", [(bylang("qwen", l)["fa"], bylang("qwen", l)["nn"]) for l in ("en", "hing", "hi")], [(2, 36), (4, 47), (6, 44)])
check("6.4 text", "97.4% and 94.1% accuracy", "only 55.7% on Devanagari, because all 35 action requests were missed", "Devanagari accuracy to 77.2%: 22 of the 35",
      "18 of them to the correct route", "TF-IDF (86.1%) and Qwen2.5-7B-Instruct (87.3%)", "2 of 36 non-action items in English, 4 of 47 in Hinglish and 6 of 44 in Devanagari")

print("\n== 7. Errors by subtype (6.5)")
sub = [x["subtype"] for x in B]


def fa_on(k, st):
    return sum(1 for g, p, s in zip(gb, P["b"][k], sub) if s == st and g == "none" and p != "none")


eq("Qwen-I FA how-to/negation/total", (fa_on("qwen", "howto"), fa_on("qwen", "negation"), K["qwen"]["fa"]), (6, 5, 12))
eq("Coder, Llama FA on how-to+negation", (fa_on("coder", "howto") + fa_on("coder", "negation"), fa_on("llama", "howto") + fa_on("llama", "negation")), (15, 16))
eq("how-to and negation item counts", (sub.count("howto"), sub.count("negation")), (9, 8))
shut = {x["text"]: (P["b"]["qwen"][i]) for i, x in enumerate(B) if x["text"] in ("do not shut down the computer", "computer shut down mat karo", "कंप्यूटर शट डाउन मत करो")}
eq("Qwen-I on 'do not shut down' en/hing/hi", [shut["do not shut down the computer"], shut["computer shut down mat karo"], shut["कंप्यूटर शट डाउन मत करो"]], ["none", "computer", "computer"])
cp = [P["b"][k][[x["text"] for x in B].index("how can i open the control panel")] for k in ("coder", "qwen", "llama")]
eq("all three LLMs act on 'how can i open the control panel'", cp, ["computer"] * 3)
eq("router FA texts", [x["text"] for x, p, g in zip(B, P["b"]["rules"], gb) if g == "none" and p != "none"], ["abhi koi gaana mat bajao", "अभी कोई गाना मत बजाओ"])
eq("router FA on how-to", fa_on("rules", "howto"), 0)
eq("router WA = 4 Devanagari app->computer", [(x["lang"], g, p) for x, p, g in zip(B, P["b"]["rules"], gb) if g != "none" and p != "none" and p != g], [("hi", "app", "computer")] * 4)
check("6.5 text", "made 11 of its 12 there (6 on the nine how-to questions and 5 on the eight negated requests)", "Qwen2.5-Coder-7B 15 of 26 and Llama-3.1-8B 16 of 26")
st = {row[0]: row for row in TABLES["t_subtype"]}
gold_of = {"Action on the computer": ("action", "ma"), "Negated request": ("negation", "fa"), "How-to question": ("howto", "fa"), "General question": ("question", "fa")}
for nm, (s_, kind) in gold_of.items():
    vals = []
    for k in ("rules", "tfidf", "coder", "qwen", "llama"):
        vals.append(str(sum(1 for g, p, ss in zip(gb, P["b"][k], sub) if ss == s_ and (
            (kind == "fa" and g == "none" and p != "none") or (kind == "ma" and g != "none" and p == "none")))))
    eq("Table 6 row " + nm, st[nm][3:], vals)

print("\n== 8. Noise (6.6), router recomputed; LLMs from saved per-item predictions")
import e2_cascade as e2  # noqa: E402
nz = load(RES / "e5_noise_items_b.csv")
for p_, changed, acc_r in ((0.1, 75, "86.7"), (0.2, 142, "80.4"), (0.3, 165, "75.0")):
    rng = random.Random(int(p_ * 1000))
    noisy = [e2.perturb(x["text"], p_, rng) for x in B]
    eq("p=%s same noisy texts as the LLM run" % p_, noisy, [x["noisy_%s" % p_] for x in nz])
    eq("p=%s changed items" % p_, sum(n != x["text"] for n, x in zip(noisy, B)), changed)
    k = counts(gb, [route(classify, t) for t in noisy])
    eq("p=%s router acc, FA" % p_, (acc(k), k["fa"]), (acc_r, 2))
E2 = json.loads((RES / "e2_cascade.json").read_text(encoding="utf-8"))
qa = [counts(gb, [x["pred_qwen2.5:7b_p%s" % p] for x in nz]) for p in (0.1, 0.2, 0.3)]
la = [counts(gb, [x["pred_llama3.1:8b_p%s" % p] for x in nz]) for p in (0.1, 0.2, 0.3)]
ca = [E2["noise"][p]["llm_zero"] for p in ("0.1", "0.2", "0.3")]
c_acc = [c["accuracy"] for c in ca]
drops = [K["coder"]["c"] / 240 - min(c_acc), K["qwen"]["c"] / 240 - min(q["c"] / 240 for q in qa), K["llama"]["c"] / 240 - min(l["c"] / 240 for l in la)]
eq("largest LLM drop", r(100 * max(drops)), "5.4")
eq("LLM accuracy at p=0.3", sorted([r(100 * c_acc[2]), acc(qa[2]), acc(la[2])]), ["82.9", "85.0", "85.0"])
eq("Qwen-I FAR range", (min((far(q) for q in qa + [K["qwen"]]), key=float), max((far(q) for q in qa + [K["qwen"]]), key=float)), ("8.7", "11.0"))
other = [r(100 * c["far"]) for c in ca] + [far(l) for l in la]
eq("other LLMs FAR range under noise", (min(other, key=float), max(other, key=float)), ("18.1", "23.6"))
check("6.6 text", "86.7%, 80.4% and 75.0%", "lost at most 5.4 points and ended between 82.9% and 85.0%", "between 8.7% and 11.0%", "between 18.1% and 23.6%", "75, 142 and 165")

print("\n== 9. Latency (6.7)")
L1 = json.loads((RES / "e1_intent_b.json").read_text(encoding="utf-8"))["systems"]
L4 = json.loads((RES / "e4_llms.json").read_text(encoding="utf-8"))["models"]
E3 = json.loads((RES / "e3_trained.json").read_text(encoding="utf-8"))
rl = L1["smaran"]["latency_ms"]["median"]
eq("router median/p95", (r(rl, 3), r(L1["smaran"]["latency_ms"]["p95"], 3)), ("0.044", "0.228"))
eq("TF-IDF, MuRIL median", (r(E3["tfidf_lr"]["latency_ms_median"]), r(sorted(x["latency_ms_median"] for x in E3["muril"]["runs"])[2])), ("2.1", "95.1"))
llm = {"coder": L1["llm_qwen2.5-coder-7b"]["latency_ms"]["median"], "llama": L4["llama3.1:8b"]["zero_b"]["latency_ms_median"]}
eq("LLM min/max", (r(llm["coder"]), r(llm["llama"])), ("195.7", "645.8"))
eq("all LLM latencies within [195.7, 645.8]", all(195.6 < v < 645.9 for v in [llm["coder"], L4["qwen2.5:7b"]["zero_b"]["latency_ms_median"], L4["qwen2.5:7b"]["few_b"]["latency_ms_median"], L4["llama3.1:8b"]["few_b"]["latency_ms_median"]]), True)
print("     ratios %.0f and %.0f" % (llm["coder"] / rl, llm["llama"] / rl))
eq("ratios about 4,400 and 14,600", (4350 < llm["coder"] / rl < 4450, 14500 < llm["llama"] / rl < 14700), (True, True))
check("6.7 text", "0.044 ms per decision on Set B (95th percentile 0.228 ms)", "TF-IDF took 2.1 ms and MuRIL 95.1 ms", "between 195.7 ms (Qwen2.5-Coder-7B) and 645.8 ms (Llama-3.1-8B)", "between about 4,400 and 14,600 times")

print("\n== 10. Abstract, conclusion and environment")
eq("FA ratios: min and max over LLMs and classifiers", (min(K[k]["fa"] for k in ("qwen", "tfidf", "coder", "llama", "llama_few", "qwen_few", "coder_few") ) / 2, min(m["fa"] for m in M) / 2, max(K[k]["fa"] for k in ("llama_few",)) / 2), (6.0, 6.0, 39.5))
check("conclusion", "between six and nearly forty times fewer", "more than about 1.6 missed actions")
eq("other systems FAR range 10.2-62.2 excluding best LLM", (min([far(K[k]) for k in ("tfidf", "coder", "coder_few", "qwen_few", "llama", "llama_few")] + [r(100 * min(m["fa"] for m in M) / 127)], key=float), max([far(K[k]) for k in ("llama_few",)])), ("9.4", "62.2"))
check("abstract", "reached 89.6% accuracy with a false-actuation rate of 1.6% at a median latency of 0.044 ms", "The strongest language model reached 90.4% accuracy",
      "executed between 9.4% and 62.2%",
      "executed 9.4% of non-action utterances", "more than 1.6 missed actions")
env = json.loads((RES / "e4_llms.json").read_text(encoding="utf-8"))
eq("Ollama version in e4", env["ollama"], "0.40.3")
check("environment", "Ollama 0.40.3 (0.40.12 for the noise runs", "scikit-learn 1.9.0, PyTorch 2.14.0 and Transformers 5.14.1")
import importlib.metadata as md  # noqa: E402
eq("library versions", (md.version("scikit-learn"), md.version("torch").split("+")[0], md.version("transformers")), ("1.9.0", "2.14.0", "5.14.1"))
eq("MuRIL hyperparameters", (E3["muril"]["hyperparameters"]["epochs"], E3["muril"]["hyperparameters"]["lr"], E3["muril"]["hyperparameters"]["batch"]), (10, 3e-5, 16))

print("\n== 11. Method facts from the code")
src = (ROOT / "backend" / "app" / "act.py").read_text(encoding="utf-8")
eq("re.compile count", src.count("re.compile"), 20)
tsrc = (ROOT / "backend" / "app" / "act_translit.py").read_text(encoding="utf-8")
eq("threshold 0.3 and limit 8", (">= 0.3" in tsrc, "limit: int = 8" in tsrc), (True, True))
eq("schwa examples", (variants("बंद")[0], variants("सकते")[0], variants("ज़ूम")[0][0]), ("band", "sakte", "z"))

print("\n== 12. External human-written data (6.8)")
import hashlib  # noqa: E402
EXT = HERE / "external"
reg = (EXT / "PREREGISTERED.sha256").read_text(encoding="utf-8").split("\n")
for line in reg[:2]:
    h_, name = line.split(" *")
    eq("pre-registered file unchanged: " + name, hashlib.sha256((EXT / name).read_bytes()).hexdigest(), h_)


def bin_m(g, p):
    n, na = len(g), g.count("ANSWER")
    return (sum(a == b for a, b in zip(g, p)) / n, sum(a == "ANSWER" and b == "ACT" for a, b in zip(g, p)) / na,
            sum(a == "ACT" and b == "ANSWER" for a, b in zip(g, p)) / (n - na))


def bin_boot_p(g, a, b, reps=10000, seed=7):
    rng = random.Random(seed)
    v = []
    for _ in range(reps):
        idx = [rng.randrange(len(g)) for _ in g]
        gg = [g[i] for i in idx]
        v.append(bin_m(gg, [b[i] for i in idx])[1] - bin_m(gg, [a[i] for i in idx])[1])
    return min(1.0, 2 * min(sum(x <= 0 for x in v), sum(x >= 0 for x in v)) / reps)


ext = {}
for c in ("massive_en-US", "massive_hi-IN", "hinglish_top"):
    rows = load(RES / ("e7_items_%s.csv" % c))
    smp = [x for x in rows if x["in_sample"] == "1"]
    g = [x["gold"] for x in smp]
    eq(c + " sample is 250 act + 250 answer", (g.count("ACT"), g.count("ANSWER")), (250, 250))
    Pz = {k: [x["pred_" + k] for x in smp] for k in ("rules", "tfidf_lr", "coder", "qwen", "llama")}
    # router predictions in the file must equal a fresh run of the router
    eq(c + " router re-run on sample", [("ACT" if (classify(x["text"]) or {}).get("kind") else "ANSWER") for x in smp], Pz["rules"])
    Pz["fallback"] = [a if a == "ACT" else b for a, b in zip(Pz["rules"], Pz["qwen"])]
    ext[c] = {k: bin_m(g, v) for k, v in Pz.items()}
    ext[c]["full_rules"] = bin_m([x["gold"] for x in rows], [x["pred_rules"] for x in rows])
    ext[c]["n"] = len(rows)
    for k in ("coder", "qwen", "llama"):
        say(mcnemar(g, Pz["rules"], Pz[k])[2] < 0.001 and ext[c][k][0] > ext[c]["rules"][0], "%s: %s significantly more accurate than router" % (c, k))
    for k in ("qwen", "llama"):
        say(bin_boot_p(g, Pz["rules"], Pz[k]) >= 0.05, "%s: FAR difference router vs %s not significant" % (c, k))
    singles = {k: ext[c][k][1] for k in ("rules", "tfidf_lr", "coder", "qwen", "llama")}
    say(min(singles, key=singles.get) == "qwen", "%s: Qwen-I has the lowest FAR of any single system" % c)
    ext[c]["sig_more"] = sorted(k for k in ("tfidf_lr", "coder") if bin_boot_p(g, Pz["rules"], Pz[k]) < 0.05 and ext[c][k][1] > ext[c]["rules"][1])
E7j = json.loads((RES / "e7_external.json").read_text(encoding="utf-8"))["corpora"]
eq("mapped item counts", [E7j[c]["n_mapped"] for c in ("massive_en-US", "massive_hi-IN", "hinglish_top")], [2424, 2424, 4968])
eq("significantly more FA than router", [ext[c]["sig_more"] for c in ("massive_en-US", "massive_hi-IN", "hinglish_top")], [["tfidf_lr"], ["coder"], ["tfidf_lr"]])
eq("router sample MAR", [r(100 * ext[c]["rules"][2]) for c in ext], ["67.2", "83.6", "82.8"])
eq("router sample accuracy", [r(100 * ext[c]["rules"][0]) for c in ext], ["64.0", "55.2", "57.4"])
eq("router sample FAR", [r(100 * ext[c]["rules"][1]) for c in ext], ["4.8", "6.0", "2.4"])
eq("Qwen-I accuracy", [r(100 * ext[c]["qwen"][0]) for c in ext], ["79.0", "74.6", "86.0"])
eq("Qwen-I accuracy gain range", (r(100 * min(ext[c]["qwen"][0] - ext[c]["rules"][0] for c in ext), 0), r(100 * max(ext[c]["qwen"][0] - ext[c]["rules"][0] for c in ext), 0)), ("15", "29"))
eq("Coder FAR on Hindi", r(100 * ext["massive_hi-IN"]["coder"][1]), "15.6")
eq("fallback accuracy en/hinglish and FAR range", (r(100 * ext["massive_en-US"]["fallback"][0]), r(100 * ext["hinglish_top"]["fallback"][0]),
   r(100 * min(ext[c]["fallback"][1] for c in ext)), r(100 * max(ext[c]["fallback"][1] for c in ext))), ("80.0", "86.2", "2.8", "9.2"))
en = load(RES / "e7_items_massive_en-US.csv")
eq("English how-to and negation counts", (sum(bool(re.search(r"^\s*how (do|can|to)\b", x["text"], re.I)) for x in en),
   sum(bool(re.search(r"\b(don't|do not|dont|never)\b", x["text"], re.I)) for x in en)), (15, 14))
eq("washington post item is a news query", [x["intent"] for x in en if x["text"] == "go to the washington post website"], ["news_query"])
check("6.8 text", "67.2% in English, 83.6% in Hindi and 82.8% in Hinglish", "64.0%, 55.2% and 57.4%", "79.0%, 74.6% and 86.0%",
      "(4.8%, 6.0% and 2.4%)", "Qwen2.5-Coder-7B on Hindi (15.6%)", "15 begin with a how-to phrase and 14 contain", "2,424 items in each MASSIVE locale and 4,968 in Hinglish-TOP",
      "between 67% and 84% of the actions", "15 to 29 points more accurate", "(80.0% and 86.2%)", "from 2.8% to 9.2%")
eq("abstract MAR range 67-84", (r(100 * min(ext[c]["rules"][2] for c in ext), 0), r(100 * max(ext[c]["rules"][2] for c in ext), 0)), ("67", "84"))
e7lat = [v for c in E7j.values() for v in c["llm_latency_ms_median"].values()]
eq("LLM latency on external within 0.2-0.9 s", (min(e7lat) > 200, max(e7lat) < 900), (True, True))
check("latency text", "take 0.2–0.9 s per item")

print("\n== 13. Numbers in the text not covered above (review by hand)")
nums = sorted(set(re.findall(r"(?<![\w@.])\d[\d,.]*\d|\b\d\b", TEXT)))
cov = " ".join(covered)
print(" ".join(n for n in nums if n not in cov))
print("\nFAILURES: %d" % len(fails))
for f in fails:
    print("  -", f)
