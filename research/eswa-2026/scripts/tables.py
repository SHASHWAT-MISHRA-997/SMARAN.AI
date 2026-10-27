"""Tables for the ESWA paper, computed from results/ and data/ only.
Writes paper/tables.json (rows of strings) for the document builder."""
import csv
import json
import math
import sys
from collections import Counter
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from app.act import classify  # noqa: E402
from app.act_translit import variants  # noqa: E402

E2 = json.loads((HERE / "results" / "e2_cascade.json").read_text(encoding="utf-8"))
E1 = {"a": json.loads((HERE / "results" / "e1_intent_a_head.json").read_text(encoding="utf-8")),
      "b": json.loads((HERE / "results" / "e1_intent_b.json").read_text(encoding="utf-8"))}
ITEMS = {"a": list(csv.DictReader(open(HERE / "results" / "e1_items_a_head.csv", encoding="utf-8"))),
         "b": list(csv.DictReader(open(HERE / "results" / "e1_items_b.csv", encoding="utf-8")))}
LABELS = ["computer", "app", "build", "none"]


def r1(x, nd=1):
    q = Decimal(1).scaleb(-nd)
    return str(Decimal(repr(x)).quantize(q, rounding=ROUND_HALF_UP))


def wilson(k, n, z=1.96):
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return c - h, c + h


def counts(gold, pred):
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
    f = []
    for lab in LABELS:
        tp = sum(g == lab and p == lab for g, p in zip(gold, pred))
        fp = sum(g != lab and p == lab for g, p in zip(gold, pred))
        fn = sum(g == lab and p != lab for g, p in zip(gold, pred))
        pr = tp / (tp + fp) if tp + fp else 0.0
        rc = tp / (tp + fn) if tp + fn else 0.0
        f.append(2 * pr * rc / (pr + rc) if pr + rc else 0.0)
    k["f1"] = sum(f) / 4
    return k


def row(name, k, lat):
    lo, hi = wilson(k["correct"], k["n"])
    return [name, "%s (%s–%s)" % (r1(100 * k["correct"] / k["n"]), r1(100 * lo), r1(100 * hi)), r1(k["f1"], 3),
            "%d (%s)" % (k["fa"], r1(100 * k["fa"] / k["n_none"])), "%d (%s)" % (k["ma"], r1(100 * k["ma"] / k["n_act"])),
            str(k["wa"]), lat]


def main():
    out = {}
    # Table 2: composition.
    data = {"a": list(csv.DictReader(open(HERE / "data" / "intent_benchmark.csv", encoding="utf-8"))),
            "b": list(csv.DictReader(open(HERE / "data" / "intent_testset_b.csv", encoding="utf-8")))}
    t = []
    for tag in "ab":
        c = Counter((r["lang"], r["label"]) for r in data[tag])
        for lang, name in (("en", "English"), ("hing", "Hinglish"), ("hi", "Hindi (Devanagari)")):
            v = [c[(lang, l)] for l in LABELS]
            t.append(["Set " + tag.upper() if lang == "en" else "", name] + [str(x) for x in v] + [str(sum(v))])
        v = [sum(c[(lg, l)] for lg in ("en", "hing", "hi")) for l in LABELS]
        t.append(["", "Total"] + [str(x) for x in v] + [str(sum(v))])
    out["t_data"] = t
    sub = {tag: Counter(r["subtype"] for r in data[tag]) for tag in "ab"}
    out["t_data_subtypes"] = {tag: ", ".join("%s %d" % (k, v) for k, v in sorted(sub[tag].items(), key=lambda kv: -kv[1]))
                              for tag in "ab"}

    # SMARAN.AI subsystems (version 1.1.17), from the README release notes, checked against the code.
    out["t_features"] = [["Chat and model routing", "Local models through Ollama or vLLM; cloud providers only with the user's own keys; automatic choice of model by task, with failover when a provider is rate-limited or failing", "none"], ["Web answers", "Live search and page reading; numbered citations, each checked against its source; follow-up questions", "none"], ["Documents", "Answers from uploaded files, scoped to the user; states when the files hold no evidence", "none"], ["Voice", "Browser or offline (faster-whisper) speech recognition; offline speech synthesis (Kokoro, eSpeak NG) with an online voice for other languages; wake word on the desktop and the phone", "input channel"], ["Assistant controls", "New or temporary chat, delete chat, clear history, theme, web search on or off, settings pages", "app"], ["Direct computer tasks", "Opening installed applications, reading facts of this PC (battery, Wi-Fi, memory, Windows version), folder contents, Settings pages by address", "computer"], ["Screen agent", "Step-by-step control through Windows UI Automation and screenshots; stops and asks before payments, passwords, sending messages, power actions and disk-changing windows", "computer"], ["Design Studio", "Generates a web page from a description", "build"], ["Images and video", "Local image generation; free cloud images and video", "none (own pages)"], ["Coding agent", "SMARAN Code with a VS Code extension that shares its task history", "–"], ["Companions", "Android phone app paired with the PC; Telegram bot for paired accounts", "–"], ["Everyday tools", "Reminders, clipboard history (secrets skipped), PC health check, notes, tasks and scheduled jobs inside the chat, custom instructions and memory", "none / computer"], ["Privacy", "Data kept on the user's computer; no usage data sent", "–"]]

    # Main results, from results/all_systems.json (e6), both sets.
    ALL = json.loads((HERE / "results" / "all_systems.json").read_text(encoding="utf-8"))
    LAT = ALL["latency_ms_median_b"]
    NAMES = [("keyword", "Keyword baseline"), ("rules_no_norm", "Rules, no normalisation"),
             ("rules", "Rules + normalisation (ours)"), ("tfidf_lr", "TF-IDF + LR (trained on A)"),
             ("muril", "MuRIL fine-tuned (5 seeds)"),
             ("coder_zero", "Qwen2.5-Coder-7B, zero-shot"), ("coder_few", "Qwen2.5-Coder-7B, 12-shot"),
             ("qwen_zero", "Qwen2.5-7B-Instruct, zero-shot"), ("qwen_few", "Qwen2.5-7B-Instruct, 12-shot"),
             ("llama_zero", "Llama-3.1-8B, zero-shot"), ("llama_few", "Llama-3.1-8B, 12-shot"),
             ("fallback_qwen", "Fallback cascade (rules, then Qwen-I)"), ("agree_qwen", "Agreement cascade (rules and Qwen-I)")]

    def lam(tag, key):
        v = ALL["sets"][tag]["vs_rules"].get(key, {}).get("lambda_star")
        return r1(v, 2) if v is not None else "–"

    def muril_lam():
        v = [lam("b", "muril_s%d" % s) for s in (11, 22, 33, 44, 55)]
        defined = sorted(x for x in v if x != "–")
        dom = len(v) - len(defined)
        return "%s–%s%s" % (defined[0], defined[-1], " (%d dominated)" % dom if dom else "")

    t = []
    for tag in "b":  # set A is reported in the text (Section 6.1)
        S = ALL["sets"][tag]["systems"]
        for key, name in NAMES:
            if key == "muril":
                if tag != "b":
                    continue
                m = ALL["sets"]["b"]["muril_aggregate"]
                t.append([name, "%s ± %s" % (r1(100 * m["accuracy"]["mean"]), r1(100 * m["accuracy"]["sd"])),
                          r1(m["macro_f1"]["mean"], 3), "%s (%s)" % (r1(m["fa"]["mean"]), r1(100 * m["far"]["mean"])),
                          "%s (%s)" % (r1(m["ma"]["mean"]), r1(100 * m["mar"]["mean"])), r1(m["wa"]["mean"]),
                          muril_lam(),
                          r1(LAT["muril"], 1)])
                continue
            if key not in S:
                continue
            k = dict(S[key])
            k["f1"] = k["macro_f1"]
            latc = r1(LAT[key], 3 if LAT.get(key, 99) < 1 else 1) if tag == "b" and key in LAT else (
                "≥ LLM" if key.startswith(("fallback", "agree")) else ("" if tag == "a" else "–"))
            if key == "rules_no_norm" and tag == "b":
                latc = r1(json.loads((HERE / "results" / "e1_intent_b.json").read_text(encoding="utf-8"))["systems"]["smaran_rules"]["latency_ms"]["median"], 3)
            rw = row(name, k, latc)
            t.append(rw[:6] + [lam(tag, key) if key not in ("rules",) else "ref.", rw[6]])
    out["t_main"] = t

    # Paired comparisons with the router on set B.
    t = []
    B = ALL["sets"]["b"]
    for key, name in [("rules_no_norm", "Rules, no normalisation"), ("tfidf_lr", "TF-IDF + LR"),
                      ("coder_zero", "Qwen2.5-Coder-7B, zero-shot"), ("qwen_zero", "Qwen2.5-7B-Instruct, zero-shot"),
                      ("qwen_few", "Qwen2.5-7B-Instruct, 12-shot"), ("llama_zero", "Llama-3.1-8B, zero-shot"),
                      ("fallback_qwen", "Fallback cascade"), ("agree_qwen", "Agreement cascade")]:
        v, S = B["vs_rules"][key], B["systems"]

        def cell(metric):
            d = 100 * (S[key][metric] - S["rules"][metric])
            lo, hi = v["bootstrap"][metric]["ci95"]
            return "%s [%s, %s]" % (("+" if d > 0 else "") + r1(d), r1(100 * lo), r1(100 * hi))
        p = v["mcnemar"]["p"]
        t.append([name, cell("accuracy"), cell("far"), cell("mar"), "%.2f" % p if p >= 0.01 else "< 0.001" if p < 0.001 else "%.3f" % p])
    ps = [B["vs_rules"]["muril_s%d" % s] for s in (11, 22, 33, 44, 55)]
    dacc = [100 * (B["systems"]["muril_s%d" % s]["accuracy"] - B["systems"]["rules"]["accuracy"]) for s in (11, 22, 33, 44, 55)]
    dfar = [100 * (B["systems"]["muril_s%d" % s]["far"] - B["systems"]["rules"]["far"]) for s in (11, 22, 33, 44, 55)]
    dmar = [100 * (B["systems"]["muril_s%d" % s]["mar"] - B["systems"]["rules"]["mar"]) for s in (11, 22, 33, 44, 55)]
    t.insert(2, ["MuRIL (range over 5 seeds)", "%s to %s" % (r1(min(dacc)), r1(max(dacc))), "+%s to +%s" % (r1(min(dfar)), r1(max(dfar))),
                 "%s to %s" % (("+" if min(dmar) > 0 else "") + r1(min(dmar)), ("+" if max(dmar) > 0 else "") + r1(max(dmar))),
                 "< 0.001" if max(x["mcnemar"]["p"] for x in ps) < 0.001 else "≤ %s" % r1(max(x["mcnemar"]["p"] for x in ps), 3)])
    out["t_boot"] = t

    # External human-written corpora (e7), binary act-or-answer.
    E7 = json.loads((HERE / "results" / "e7_external.json").read_text(encoding="utf-8"))["corpora"]
    t = []
    nice = {"massive_en-US": "MASSIVE en-US", "massive_hi-IN": "MASSIVE hi-IN", "hinglish_top": "Hinglish-TOP"}
    for c in ("massive_en-US", "massive_hi-IN", "hinglish_top"):
        v = E7[c]
        t.append(["%s: %d items; sample 500" % (nice[c], v["n_mapped"])])
        f = v["full"]["rules"]
        t.append(["Rules, all items", r1(100 * f["accuracy"]), r1(100 * f["far"]), r1(100 * f["mar"]), "–"])
        items = list(csv.DictReader(open(HERE / "results" / ("e7_items_%s.csv" % c), encoding="utf-8")))
        smp = [x for x in items if x["in_sample"] == "1"]
        g = [x["gold"] for x in smp]
        P = {k: [x["pred_" + k] for x in smp] for k in ("rules", "tfidf_lr", "coder", "qwen", "llama")}
        P["fallback"] = [a if a == "ACT" else b for a, b in zip(P["rules"], P["qwen"])]
        P["agree"] = [a if a == "ACT" and b == "ACT" else "ANSWER" for a, b in zip(P["rules"], P["qwen"])]
        for key, name in (("rules", "Rules, sample"), ("tfidf_lr", "TF-IDF + LR"), ("coder", "Qwen2.5-Coder-7B"),
                          ("qwen", "Qwen2.5-7B-Instruct"), ("llama", "Llama-3.1-8B"), ("fallback", "Fallback cascade"),
                          ("agree", "Agreement cascade")):
            p = P[key]
            n_ans = g.count("ANSWER")
            acc_ = sum(a == b for a, b in zip(g, p)) / len(g)
            fa_ = sum(a == "ANSWER" and b == "ACT" for a, b in zip(g, p)) / n_ans
            ma_ = sum(a == "ACT" and b == "ANSWER" for a, b in zip(g, p)) / (len(g) - n_ans)
            if key in ("rules", "fallback", "agree"):
                pv = "ref." if key == "rules" else "–"
            else:
                st_ = v["sample_vs_rules"][key]["bootstrap"]["far"]["p"]
                pv = "< 0.001" if st_ < 0.001 else "%.3f" % st_ if st_ < 0.01 else "%.2f" % st_
            t.append([name, r1(100 * acc_), r1(100 * fa_), r1(100 * ma_), pv])
    out["t_external"] = t

    # Errors by subtype on B: missed actions for action subtypes, false actuations otherwise.
    t = []
    gold_of = {"action": "computer", "fact": "computer", "app": "app", "build": "build"}
    names = {"action": "Action on the computer", "fact": "Question about this machine", "app": "Assistant control",
             "build": "Build a web page", "question": "General question", "howto": "How-to question",
             "creative": "Creative writing", "chit": "Small talk", "negation": "Negated request"}
    bs = B["by_subtype"]
    for st in ("action", "fact", "app", "build", "question", "howto", "creative", "chit", "negation"):
        err = "fa" if st not in gold_of else "ma"
        t.append([names[st], gold_of.get(st, "none"), str(bs["rules"][st]["n"])] +
                 [str(bs[k][st][err]) for k in ("rules", "tfidf_lr", "coder_zero", "qwen_zero", "llama_zero")])
    out["t_subtype"] = t

    # Table 1: transliteration outputs on held-out Devanagari items.
    pick = ["कंट्रोल पैनल खोलो", "आवाज़ थोड़ी बढ़ा दो", "ब्लूटूथ बंद करो", "ज़ूम चालू करो", "सारी विंडो मिनिमाइज़ करो",
            "नई बातचीत शुरू करो", "लाइट मोड चालू करो", "डेंटल क्लिनिक का लैंडिंग पेज बनाओ",
            "ब्लूटूथ स्पीकर कैसे कनेक्ट करते हैं"]
    gold = {r["text"]: r["label"] for r in data["b"]}
    t = []
    for s in pick:
        v = variants(s)
        c = classify(s)
        route = c["kind"] if c else "none"
        t.append([s, v[0], str(len(v)), gold[s], route + (" ✓" if route == gold[s] else " ✗")])
    out["t_translit"] = t
    (HERE / "paper" / "tables.json").write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding="utf-8")
    for k, v in out.items():
        print(k)
        for x in (v if isinstance(v, list) else [v]):
            print("  ", x)


if __name__ == "__main__":
    main()
