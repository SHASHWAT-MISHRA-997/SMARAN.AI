"""E3: trained classifiers, fitted on set A only and evaluated on held-out set B.

(i)  TF-IDF (character 1-5-grams within word boundaries + word 1-2-grams) with
     logistic regression; C chosen by 5-fold stratified cross-validation on
     set A from {0.1, 1, 10, 100}. Deterministic.
(ii) MuRIL (google/muril-base-cased), a BERT model pretrained on 17 Indian
     languages and their transliterations, fine-tuned on set A with fixed,
     pre-declared hyperparameters (no tuning on B): 10 epochs, lr 3e-5,
     batch 16, max length 64, AdamW, linear decay, 5 seeds. Run on CPU.
Writes results/e3_trained.json and results/e3_items_b.csv.
"""
import csv
import json
import os
import random
import statistics
import subprocess
import sys
import time
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parents[1]
ROOT = HERE.parents[1]
LABELS = ["computer", "app", "build", "none"]
SEEDS = [11, 22, 33, 44, 55]
commit = subprocess.run(["git", "-C", str(ROOT), "rev-parse", "--short", "HEAD"], capture_output=True, text=True).stdout.strip()


def load(name):
    return list(csv.DictReader(open(HERE / "data" / name, encoding="utf-8")))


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
    k.update(accuracy=k["correct"] / k["n"], macro_f1=sum(f1) / 4, far=k["fa"] / k["n_none"], mar=k["ma"] / k["n_act"])
    return k


def tfidf(train, test):
    from sklearn.feature_extraction.text import TfidfVectorizer
    from sklearn.linear_model import LogisticRegression
    from sklearn.model_selection import StratifiedKFold, cross_val_score
    from sklearn.pipeline import FeatureUnion, Pipeline

    def make(c):
        return Pipeline([("f", FeatureUnion([
            ("char", TfidfVectorizer(analyzer="char_wb", ngram_range=(1, 5), sublinear_tf=True, lowercase=True)),
            ("word", TfidfVectorizer(analyzer="word", ngram_range=(1, 2), sublinear_tf=True, lowercase=True,
                                     token_pattern=r"(?u)\b\w+\b"))])),
            ("lr", LogisticRegression(C=c, max_iter=5000))])
    X, y = [r["text"] for r in train], [r["label"] for r in train]
    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=0)
    scores = {c: float(np.mean(cross_val_score(make(c), X, y, cv=cv))) for c in (0.1, 1, 10, 100)}
    best = max(scores, key=lambda c: (scores[c], -c))
    model = make(best).fit(X, y)
    preds, lat = [], []
    for r in test:
        t0 = time.perf_counter()
        preds.append(model.predict([r["text"]])[0])
        lat.append((time.perf_counter() - t0) * 1000)
    return preds, {"cv_accuracy_by_C": scores, "C": best, "latency_ms_median": statistics.median(lat)}


def muril(train, test, seed):
    # The installed torchvision (CUDA build) does not match the CPU torch and
    # breaks transformers' import; it is only used for images, so hide it.
    sys.modules.setdefault("torchvision", None)
    import torch
    from torch.utils.data import DataLoader
    from transformers import AutoModelForSequenceClassification, AutoTokenizer, get_linear_schedule_with_warmup
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    torch.set_num_threads(os.cpu_count() or 8)
    name = "google/muril-base-cased"
    tok = AutoTokenizer.from_pretrained(name)
    model = AutoModelForSequenceClassification.from_pretrained(name, num_labels=4)
    lab = {l: i for i, l in enumerate(LABELS)}
    enc = tok([r["text"] for r in train], truncation=True, max_length=64, padding=True, return_tensors="pt")
    ys = torch.tensor([lab[r["label"]] for r in train])
    idx = list(range(len(train)))
    g = torch.Generator().manual_seed(seed)
    loader = DataLoader(idx, batch_size=16, shuffle=True, generator=g)
    epochs = 10
    opt = torch.optim.AdamW(model.parameters(), lr=3e-5, weight_decay=0.01)
    sched = get_linear_schedule_with_warmup(opt, int(0.1 * epochs * len(loader)), epochs * len(loader))
    model.train()
    t_train = time.perf_counter()
    for _ in range(epochs):
        for b in loader:
            out = model(input_ids=enc["input_ids"][b], attention_mask=enc["attention_mask"][b], labels=ys[b])
            out.loss.backward()
            opt.step()
            sched.step()
            opt.zero_grad()
    train_s = time.perf_counter() - t_train
    model.eval()
    preds, lat = [], []
    with torch.no_grad():
        for r in test:
            t0 = time.perf_counter()
            e = tok([r["text"]], truncation=True, max_length=64, return_tensors="pt")
            preds.append(LABELS[int(model(**e).logits.argmax(-1))])
            lat.append((time.perf_counter() - t0) * 1000)
    return preds, {"seed": seed, "train_seconds": train_s, "latency_ms_median": statistics.median(lat)}


def main():
    a, b = load("intent_benchmark.csv"), load("intent_testset_b.csv")
    gold = [r["label"] for r in b]
    out = {"commit": commit, "train": "set A (240)", "test": "set B (240)"}
    items = [dict(r) for r in b]
    p, info = tfidf(a, b)
    out["tfidf_lr"] = {"b": summary(gold, p), **info}
    for i, x in enumerate(p):
        items[i]["pred_tfidf_lr"] = x
    print("tfidf", info["C"], {k: out["tfidf_lr"]["b"][k] for k in ("accuracy", "fa", "ma", "wa")}, flush=True)
    runs = []
    for s in SEEDS:
        p, info = muril(a, b, s)
        res = {"b": summary(gold, p), **info}
        runs.append(res)
        for i, x in enumerate(p):
            items[i]["pred_muril_s%d" % s] = x
        print("muril seed", s, {k: res["b"][k] for k in ("accuracy", "fa", "ma", "wa")}, "train %.0fs" % info["train_seconds"], flush=True)
    agg = {}
    for m in ("accuracy", "macro_f1", "far", "mar"):
        v = [r["b"][m] for r in runs]
        agg[m] = {"mean": statistics.mean(v), "sd": statistics.stdev(v), "min": min(v), "max": max(v)}
    out["muril"] = {"model": "google/muril-base-cased", "seeds": SEEDS, "runs": runs, "aggregate": agg,
                    "hyperparameters": {"epochs": 10, "lr": 3e-5, "batch": 16, "max_length": 64, "warmup": 0.1,
                                        "weight_decay": 0.01, "device": "cpu"}}
    (HERE / "results" / "e3_trained.json").write_text(json.dumps(out, indent=2, ensure_ascii=False), encoding="utf-8")
    with open(HERE / "results" / "e3_items_b.csv", "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=list(items[0].keys()))
        w.writeheader()
        w.writerows(items)
    print(json.dumps(agg, indent=1))


if __name__ == "__main__":
    main()
