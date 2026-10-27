"""E5: the typing-noise test of e2 for the two general LLMs (zero-shot), on
exactly the same perturbed texts (same function, same seed per p).
Per-item predictions are saved this time. Writes results/e5_noise_llms.json
and results/e5_noise_items_b.csv.
"""
import csv
import json
import random
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE / "scripts"))
import e2_cascade as e2  # noqa: E402
import e4_llms as e4  # noqa: E402

MODELS = ["qwen2.5:7b", "llama3.1:8b"]


def main():
    b = e2.load("intent_testset_b.csv")
    gold = [r["label"] for r in b]
    items = [dict(r) for r in b]
    out = {}
    for p in (0.1, 0.2, 0.3):
        rng = random.Random(int(p * 1000))
        noisy = [e2.perturb(r["text"], p, rng) for r in b]
        for i, t in enumerate(noisy):
            items[i]["noisy_%s" % p] = t
        for m in MODELS:
            preds = [e4.ask(m, t)[0] for t in noisy]
            out.setdefault(m, {})[str(p)] = e2.summary(gold, preds)
            for i, x in enumerate(preds):
                items[i]["pred_%s_p%s" % (m, p)] = x
            s = out[m][str(p)]
            print(m, p, "acc=%.3f fa=%d ma=%d" % (s["accuracy"], s["fa"], s["ma"]), flush=True)
    (HERE / "results" / "e5_noise_llms.json").write_text(json.dumps(out, indent=2), encoding="utf-8")
    with open(HERE / "results" / "e5_noise_items_b.csv", "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=list(items[0].keys()))
        w.writeheader()
        w.writerows(items)


if __name__ == "__main__":
    main()
