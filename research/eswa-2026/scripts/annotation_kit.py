"""Second-annotator kit for set B.

  python scripts/annotation_kit.py make     -> annotation/setB_blind.csv + GUIDELINES.md
  python scripts/annotation_kit.py kappa FILE -> Cohen's kappa against the gold labels

The blind file has the 240 utterances in a fixed shuffled order with an empty
'label' column and no gold labels, subtypes or languages. The annotator must
be a person who did not write or see the benchmark labels.
"""
import csv
import math
import random
import sys
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
OUT = HERE / "annotation"
LABELS = ["computer", "app", "build", "none"]

GUIDE = """# Labelling guidelines (set B, 240 utterances)

Open `setB_blind.csv` in Excel or Google Sheets. For every row, write exactly one
label in the `label` column. Work alone; do not look at any other file in the
research folder, and do not use an AI tool.

The utterance was said or typed to a desktop assistant. Choose:

| Label | Use it when the user wants... | Examples |
|---|---|---|
| computer | something done on their computer: open/close an app, change a setting, find a file, control media, read this PC's battery, Wi-Fi, RAM or time | "open calculator", "volume kam karo", "battery kitni hai" |
| app | the assistant's own interface changed: new chat, delete this chat, clear history, open the assistant's settings, dark/light mode, web search on/off | "start a new chat", "dark mode on karo" |
| build | a website or web page built | "make a landing page for a bakery" |
| none | an answer in text: a question, a how-to question, writing a poem/story/email, small talk, or a request NOT to do something | "what is RAM", "chrome kaise kholte hain", "do not shut down the computer" |

Rules
1. A question about HOW to do something is `none` (the user wants to learn, not to have it done).
2. A request NOT to do something ("mat karo", "do not ...") is `none`.
3. "Write a poem/email" is `none` unless a place to write it is named ("write ... in Notepad" is `computer`).
4. If you are unsure, choose the label you think most people would mean, and write a note in the `note` column.

When done, save the file as CSV (UTF-8) and send it back. Expected time: 30-45 minutes.
"""


def make():
    rows = list(csv.DictReader(open(HERE / "data" / "intent_testset_b.csv", encoding="utf-8")))
    order = list(range(len(rows)))
    random.Random(2026).shuffle(order)
    OUT.mkdir(exist_ok=True)
    with open(OUT / "setB_blind.csv", "w", newline="", encoding="utf-8-sig") as fh:  # BOM so Excel shows Devanagari
        w = csv.writer(fh)
        w.writerow(["row", "utterance", "label", "note"])
        for k, i in enumerate(order, 1):
            w.writerow([k, rows[i]["text"], "", ""])
    with open(OUT / "row_key.csv", "w", newline="", encoding="utf-8") as fh:  # maps row -> item id; not for the annotator
        w = csv.writer(fh)
        w.writerow(["row", "id"])
        for k, i in enumerate(order, 1):
            w.writerow([k, rows[i]["id"]])
    (OUT / "GUIDELINES.md").write_text(GUIDE, encoding="utf-8")
    print("wrote", OUT / "setB_blind.csv", "and GUIDELINES.md; keep row_key.csv away from the annotator")


def kappa(path):
    rows = {r["id"]: r for r in csv.DictReader(open(HERE / "data" / "intent_testset_b.csv", encoding="utf-8"))}
    key = {r["row"]: r["id"] for r in csv.DictReader(open(OUT / "row_key.csv", encoding="utf-8"))}
    ann = list(csv.DictReader(open(path, encoding="utf-8-sig")))
    pairs = []
    for a in ann:
        lab = (a.get("label") or "").strip().lower()
        if lab not in LABELS:
            sys.exit("row %s has label %r; every row needs one of %s" % (a["row"], lab, LABELS))
        g = rows[key[a["row"]]]
        assert g["text"] == a["utterance"], "row %s does not match the blind file" % a["row"]
        pairs.append((g["label"], lab))
    n = len(pairs)
    po = sum(x == y for x, y in pairs) / n
    cg, ca = Counter(x for x, _ in pairs), Counter(y for _, y in pairs)
    pe = sum(cg[l] * ca[l] for l in LABELS) / n ** 2
    k = (po - pe) / (1 - pe)
    # binary act/answer agreement as well
    b = [(x != "none", y != "none") for x, y in pairs]
    pob = sum(x == y for x, y in b) / n
    p1, p2 = sum(x for x, _ in b) / n, sum(y for _, y in b) / n
    peb = p1 * p2 + (1 - p1) * (1 - p2)
    print("items %d, agreement %.3f, Cohen's kappa (4 routes) %.3f, kappa (act vs answer) %.3f" % (n, po, k, (pob - peb) / (1 - peb)))
    print("disagreements:")
    for (g, a_), r in zip(pairs, ann):
        if g != a_:
            print("  ", r["utterance"], "| gold", g, "| annotator", a_)


if __name__ == "__main__":
    if sys.argv[1:2] == ["make"]:
        make()
    elif sys.argv[1:2] == ["kappa"]:
        kappa(sys.argv[2])
    else:
        print(__doc__)
