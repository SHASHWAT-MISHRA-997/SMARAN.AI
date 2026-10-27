"""Figures for the ESWA paper, drawn only from results/*.json.
Writes paper/figures/fig*.tif (300 dpi, LZW) and a PNG preview of each."""
import json
import math
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.patches import FancyBboxPatch  # noqa: E402

HERE = Path(__file__).resolve().parents[1]
OUT = HERE / "paper" / "figures"
OUT.mkdir(parents=True, exist_ok=True)
E2 = json.loads((HERE / "results" / "e2_cascade.json").read_text(encoding="utf-8"))

# Validated categorical order (dataviz reference palette, light mode).
C = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#6250d6"]
INK, MUTED, GRID = "#0b0b0b", "#52514e", "#e3e2de"
plt.rcParams.update({"font.family": "Times New Roman", "font.size": 8, "axes.edgecolor": MUTED,
                     "axes.labelcolor": INK, "xtick.color": MUTED, "ytick.color": MUTED,
                     "axes.spines.top": False, "axes.spines.right": False, "axes.linewidth": 0.6,
                     "legend.frameon": False, "savefig.dpi": 300})
COL1, COL2 = 3.54, 7.48   # Elsevier single / double column widths, inches


def save(fig, name):
    """RGB TIFF at 300 dpi (as asked) and at 1000 dpi (Elsevier's minimum for
    line art), plus a PNG used in the Word file."""
    import io
    from PIL import Image
    (OUT / "1000dpi").mkdir(exist_ok=True)
    for dpi, path in ((300, OUT / (name + ".tif")), (1000, OUT / "1000dpi" / (name + ".tif"))):
        buf = io.BytesIO()
        fig.savefig(buf, dpi=dpi, format="png", bbox_inches="tight", facecolor="white")
        buf.seek(0)
        Image.open(buf).convert("RGB").save(path, format="TIFF", compression="tiff_lzw", dpi=(dpi, dpi))
    fig.savefig(OUT / (name + ".png"), dpi=300, bbox_inches="tight", facecolor="white")
    # Vector copies: sharp at any zoom. SVG text is drawn as outlines so it
    # looks the same without the font; PDF and EPS embed the font.
    (OUT / "vector").mkdir(exist_ok=True)
    with plt.rc_context({"svg.fonttype": "path"}):
        fig.savefig(OUT / "vector" / (name + ".svg"), format="svg", bbox_inches="tight", facecolor="white")
    with plt.rc_context({"pdf.fonttype": 42, "ps.fonttype": 42}):
        fig.savefig(OUT / "vector" / (name + ".pdf"), format="pdf", bbox_inches="tight", facecolor="white")
        fig.savefig(OUT / "vector" / (name + ".eps"), format="eps", bbox_inches="tight", facecolor="white")
    plt.close(fig)


def wilson(k, n, z=1.96):
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return c - h, c + h


def pct(x):
    """Round half up to one decimal, as in the text and tables."""
    from decimal import Decimal, ROUND_HALF_UP
    return str(Decimal(repr(100 * x)).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))


# ---- Fig. 1: routing pipeline (as implemented in backend/app/act.py) ----
def fig1():
    fig, ax = plt.subplots(figsize=(COL2, 3.6))
    ax.set_xlim(0, 100)
    ax.set_ylim(0, 50)
    ax.axis("off")

    def box(x, y, w, h, text, fc="#f3f2ef", ec=MUTED, fs=6.5):
        ax.add_patch(FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0.3,rounding_size=0.8",
                                    fc=fc, ec=ec, lw=0.7))
        ax.text(x + w / 2, y + h / 2, text, ha="center", va="center", fontsize=fs, color=INK, linespacing=1.15)

    def arrow(x1, y1, x2, y2, label="", side="top"):
        ax.annotate("", xy=(x2, y2), xytext=(x1, y1),
                    arrowprops=dict(arrowstyle="-|>", lw=0.7, color=MUTED, shrinkA=0, shrinkB=0))
        if label:
            ax.text((x1 + x2) / 2 + (1.2 if side == "right" else 0), (y1 + y2) / 2 + (0.6 if side == "top" else 0),
                    label, ha="left" if side == "right" else "center", va="bottom" if side == "top" else "center",
                    fontsize=6, color=MUTED)

    box(1, 36, 12, 8, "Utterance\n(typed or\ntranscribed)")
    box(18, 36, 13, 8, "Script test:\nDevanagari share\n≥ 0.3 of letters?")
    arrow(13.6, 40, 17.4, 40)
    box(18, 18, 13, 11, "Romanise\n(word-final schwa\ndeletion, VC_CV rule)\n+ vowel-length\nvariants (≤ 8)",
        fc="#e9f1fb", ec=C[0], fs=6)
    arrow(24.5, 35.4, 24.5, 29.6, "yes", side="right")
    stages = ["S1  how-to request or\nreminder → answer",
              "S2  assistant controls (new\nchat, history, theme, web\nsearch, settings) → app",
              "S3  facts about this machine\n(battery, Wi-Fi, RAM)\n→ computer",
              "S4  build a web page\n→ build",
              "S5  creative writing with\nno target app → answer",
              "S6  imperative test (English\nverb first, Hindi verb last;\nnot a question) → computer"]
    x0, y_top, y_bot, w, h, gx = 37, 35.5, 22.5, 19.5, 9, 1.3
    ax.add_patch(FancyBboxPatch((x0 - 1.2, y_bot - 1.2), 3 * w + 2 * gx + 2.4, (y_top + h) - y_bot + 2.4,
                                boxstyle="round,pad=0.2,rounding_size=1", fc="none", ec=C[0], lw=0.8, ls="--"))
    ax.text(x0 - 1, y_top + h + 1.6, "Ordered rule cascade (first match wins; deterministic; no model call)",
            fontsize=6.5, color=C[0], va="bottom")
    for i, s in enumerate(stages):
        r, c = divmod(i, 3)
        box(x0 + c * (w + gx), y_top if r == 0 else y_bot, w, h, s, fs=6)
    arrow(31.6, 40, x0 - 1.4, 40, "no")
    arrow(31.6, 23.5, x0 - 1.4, 26.5)
    ax.text(32.2, 21.5, "each\nvariant", fontsize=6, color=MUTED, va="top")
    outs = [("app\nassistant's own controls", C[2]), ("computer\ndirect task or screen agent*", C[1]),
            ("build\nsite generator", C[4]), ("none (no match)\nchat model answers", MUTED)]
    for i, (t, col) in enumerate(outs):
        box(19 + i * 20, 4, 18, 7, t, fc="white", ec=col)
    ax.annotate("", xy=(62, 11.6), xytext=(66, y_bot - 1.4),
                arrowprops=dict(arrowstyle="-|>", lw=0.7, color=MUTED))
    ax.text(67, 15, "label of the first stage that matches", fontsize=6, color=MUTED)
    ax.text(1, 0.5, "* The screen agent asks the user before payments, passwords, sending messages and power actions.",
            fontsize=6, color=MUTED)
    save(fig, "fig1_pipeline")


# ---- Figs. 2-5 read results/all_systems.json (e6), which holds every system ----
ALL = json.loads((HERE / "results" / "all_systems.json").read_text(encoding="utf-8"))
BS = ALL["sets"]["b"]["systems"]
MAGG = ALL["sets"]["b"]["muril_aggregate"]
# Colour = family (ours, trained classifiers, LLMs, cascades); systems inside a
# family are told apart by their axis label or line style, never by colour alone.
FAM = {"ours": C[1], "trained": C[2], "llm": C[0], "cascade": C[4], "base": "#9a9893"}
SYS2 = [("rules", "Rules (ours)", "ours"), ("tfidf_lr", "TF-IDF+LR", "trained"), ("muril", "MuRIL", "trained"),
        ("coder_zero", "Qwen-Coder", "llm"), ("qwen_zero", "Qwen-Instr.", "llm"), ("llama_zero", "Llama-3.1", "llm"),
        ("fallback_qwen", "Fallback", "cascade"), ("agree_qwen", "Agreement", "cascade")]


def fig2():
    metrics = [("Accuracy", "correct", "n", "accuracy"), ("False-actuation rate", "fa", "n_none", "far"),
               ("Missed-action rate", "ma", "n_act", "mar")]
    fig, axes = plt.subplots(1, 3, figsize=(COL2, 2.6))
    for ax, (title, k, n, agg) in zip(axes, metrics):
        for i, (key, lab, fam) in enumerate(SYS2):
            if key == "muril":
                v, sd = MAGG[agg]["mean"], MAGG[agg]["sd"]
                ax.bar(i, 100 * v, width=0.72, color=FAM[fam], edgecolor="white", linewidth=1)
                ax.errorbar(i, 100 * v, yerr=100 * sd, color=INK, lw=0.7, capsize=2)
                top = 100 * (v + sd)
            else:
                r = BS[key]
                v = r[k] / r[n]
                lo, hi = wilson(r[k], r[n])
                ax.bar(i, 100 * v, width=0.72, color=FAM[fam], edgecolor="white", linewidth=1)
                ax.errorbar(i, 100 * v, yerr=[[100 * (v - lo)], [100 * (hi - v)]], color=INK, lw=0.7, capsize=2)
                top = 100 * hi
            ax.text(i, top + 1.2, pct(v), ha="center", va="bottom", fontsize=5.5, color=INK)
        ax.set_title(title, fontsize=8, color=INK)
        ax.set_xticks(range(len(SYS2)))
        ax.set_xticklabels([lab for _, lab, _ in SYS2], rotation=55, ha="right", fontsize=6)
        ax.set_ylabel("%")
        ax.grid(axis="y", color=GRID, lw=0.5)
        ax.set_axisbelow(True)
        ax.set_ylim(0, 108 if k == "correct" else 40)
    handles = [plt.Rectangle((0, 0), 1, 1, color=FAM[f]) for f in ("ours", "trained", "llm", "cascade")]
    fig.legend(handles, ["Rule router (ours)", "Trained on set A", "LLM, zero-shot", "Cascade with Qwen-Instr."],
               loc="lower center", ncol=4, fontsize=6.5, bbox_to_anchor=(0.5, -0.04))
    fig.tight_layout(rect=(0, 0.05, 1, 1))
    save(fig, "fig2_main_results")


def fig3():
    lam = [10 ** (x / 100) for x in range(-200, 201)]
    fig, ax = plt.subplots(figsize=(COL1, 2.7))
    lines = [("rules", "Rules (ours)", FAM["ours"], "-"), ("qwen_zero", "Qwen2.5-7B-Instruct", FAM["llm"], "-"),
             ("coder_zero", "Qwen2.5-Coder-7B", FAM["llm"], "--"), ("llama_zero", "Llama-3.1-8B", FAM["llm"], ":"),
             ("tfidf_lr", "TF-IDF+LR", FAM["trained"], "-"), ("muril", "MuRIL (mean of 5)", FAM["trained"], "--")]
    for key, lab, col, ls in lines:
        if key == "muril":
            u, ma = MAGG["fa"]["mean"] + MAGG["wa"]["mean"], MAGG["ma"]["mean"]
        else:
            u, ma = BS[key]["fa"] + BS[key]["wa"], BS[key]["ma"]
        ax.plot(lam, [(l * u + ma) / 240 for l in lam], color=col, lw=1.5 if key == "rules" else 1.1, ls=ls, label=lab)
    ls_ = ALL["sets"]["b"]["vs_rules"]["qwen_zero"]["lambda_star"]
    ax.axvline(ls_, color=MUTED, lw=0.6, ls="--")
    ax.text(ls_ * 1.15, 3.0, "λ* = %.2f" % ls_, fontsize=6.5, color=INK)
    ax.set_xscale("log")
    ax.set_yscale("log")
    ax.set_xlabel("Cost ratio λ = c(unwanted action) / c(missed action)")
    ax.set_ylabel("Expected cost per utterance")
    ax.grid(color=GRID, lw=0.4, which="major")
    ax.legend(fontsize=5.8, loc="lower right", handlelength=3.2)
    save(fig, "fig3_cost_curve")
    return ls_


def fig4():
    bl = ALL["sets"]["b"]["by_lang"]
    langs = [("en", "English"), ("hing", "Hinglish"), ("hi", "Hindi (Devanagari)")]
    keys = [("rules_no_norm", "Rules, no normalisation", FAM["base"]), ("rules", "Rules + normalisation (ours)", FAM["ours"]),
            ("tfidf_lr", "TF-IDF+LR", FAM["trained"]), ("qwen_zero", "Qwen2.5-7B-Instruct", FAM["llm"])]
    fig, axes = plt.subplots(1, 2, figsize=(COL2, 2.15))
    for ax, (title, k, n) in zip(axes, [("Accuracy", "correct", "n"), ("False-actuation rate", "fa", "n_none")]):
        w = 0.2
        for j, (key, lab, col) in enumerate(keys):
            for i, (lg, _) in enumerate(langs):
                r = bl[key][lg]
                v = 100 * r[k] / r[n]
                ax.bar(i + (j - 1.5) * w, v, width=w * 0.92, color=col, edgecolor="white", lw=0.8, label=lab if i == 0 else None)
                ax.text(i + (j - 1.5) * w, v + 1, "%.0f" % v, ha="center", va="bottom", fontsize=5.5)
        ax.set_xticks(range(3))
        ax.set_xticklabels([l for _, l in langs])
        ax.set_title(title, fontsize=8)
        ax.set_ylabel("%")
        ax.set_ylim(0, 110 if k == "correct" else 30)
        ax.grid(axis="y", color=GRID, lw=0.5)
        ax.set_axisbelow(True)
    h, l = axes[0].get_legend_handles_labels()
    fig.legend(h, l, fontsize=6.5, loc="lower center", ncol=4, bbox_to_anchor=(0.5, -0.05))
    fig.tight_layout(rect=(0, 0.07, 1, 1))
    save(fig, "fig4_by_language")


def fig5():
    ps = [0.0, 0.1, 0.2, 0.3]
    series = [("rules", "Rules (ours)", FAM["ours"], "-"), ("coder_zero", "Qwen2.5-Coder-7B", FAM["llm"], "--"),
              ("qwen_zero", "Qwen2.5-7B-Instruct", FAM["llm"], "-"), ("llama_zero", "Llama-3.1-8B", FAM["llm"], ":")]
    fig, axes = plt.subplots(2, 1, figsize=(COL1, 3.6))
    for ax, (title, k, n) in zip(axes, [("Accuracy", "correct", "n"), ("False-actuation rate", "fa", "n_none")]):
        for key, lab, col, ls in series:
            rows = [BS[key]] + [ALL["noise"][str(p)][key] for p in ps[1:]]
            y = [100 * r[k] / r[n] for r in rows]
            ax.plot([100 * p for p in ps], y, color=col, ls=ls, lw=1.4, marker="o", ms=3.5, markeredgecolor="white", label=lab)
        ax.set_ylabel(title + " (%)")
        ax.set_xticks([0, 10, 20, 30])
        ax.set_xlim(-1, 31)
        ax.set_ylim(60, 100) if k == "correct" else ax.set_ylim(0, 30)
        ax.grid(color=GRID, lw=0.5)
    axes[1].set_xlabel("Words perturbed, p (%)")
    axes[0].legend(fontsize=6, loc="lower left", handlelength=3.2)
    fig.tight_layout()
    save(fig, "fig5_noise")

if __name__ == "__main__":
    fig1()
    fig2()
    print("lambda* (set B) =", fig3())
    fig4()
    fig5()
    print(sorted(p.name for p in OUT.iterdir()))
