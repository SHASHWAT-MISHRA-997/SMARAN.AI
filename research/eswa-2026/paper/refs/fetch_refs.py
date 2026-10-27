"""Build refs.json from DOI (Crossref) and arXiv (arXiv API) records, so every
reference's authors, title, venue, year and pages come from the registry, not
from memory. Run: python fetch_refs.py"""
import json
import re
import time
import urllib.parse
import urllib.request
from pathlib import Path

UA = {"User-Agent": "eswa-paper-ref-check (mailto:shashwatmba209@gmail.com)"}
HERE = Path(__file__).resolve().parent

DOIS = {
    "larson2019": "10.18653/v1/D19-1131", "liu2021": "10.1007/978-981-15-9323-9_15",
    "casanueva2020": "10.18653/v1/2020.nlp4convai-1.5", "fitzgerald2023": "10.18653/v1/2023.acl-long.235",
    "schuster2019": "10.18653/v1/N19-1380", "weld2023": "10.1145/3547138",
    "khanuja2020": "10.18653/v1/2020.acl-main.329", "bali2014": "10.3115/v1/W14-3914",
    "ji2023": "10.1145/3571730", "greshake2023": "10.1145/3605764.3623985",
    "wang2024": "10.1007/s11704-024-40231-1", "hoy2018": "10.1080/02763869.2018.1404391",
    "pradhan2018": "10.1145/3173574.3174033", "lau2018": "10.1145/3274371",
    "chow1970": "10.1109/TIT.1970.1054406", "viola2001": "10.1109/CVPR.2001.990517",
    "mcnemar1947": "10.1007/BF02295996", "dietterich1998": "10.1162/089976698300017197",
    "wilson1927": "10.1080/01621459.1927.10502953", "efron1979": "10.1214/aos/1176344552",
    "pruthi2019": "10.18653/v1/P19-1561", "kocon2023": "10.1016/j.inffus.2023.101861",
    "chahine2026": "10.1016/j.eswa.2026.133781", "yang2024": "10.1016/j.eswa.2024.124429",
    "madhu2023": "10.1016/j.eswa.2022.119342", "yoo2022": "10.1016/j.eswa.2022.117893",
    "narasimhan2004": "10.1023/b:ijst.0000037075.71599.62", "kirov2024": "10.1162/coli_a_00510",
    "chiticariu2013": "10.18653/v1/d13-1079", "dogruoz2021": "10.18653/v1/2021.acl-long.131",
    # Found through Consensus / Paperguide searches, 2026-10-28.
    "jayarao2018": "10.1109/iceeccot43722.2018.9001577", "firdaus2023": "10.1016/j.inffus.2022.09.029",
    "kuntz2025": "10.52202/085713-1502", "yadav2025": "10.1109/taffc.2025.3553399",
}
# arXiv records; "venue" only where the peer-reviewed venue is certain.
ARXIV = {
    "coucke2018": ("1805.10190", None), "hui2024": ("2409.12186", None),
    "chen2023": ("2305.05176", None),
    "schick2023": ("2302.04761", "Advances in Neural Information Processing Systems 36 (NeurIPS 2023)"),
    "yao2023": ("2210.03629", "International Conference on Learning Representations (ICLR 2023)"),
    "xie2024": ("2404.07972", "Advances in Neural Information Processing Systems 37 (NeurIPS 2024)"),
    "zhang2024": ("2402.07939", None),
    "ruan2024": ("2309.15817", "International Conference on Learning Representations (ICLR 2024)"),
    "belinkov2018": ("1711.02173", "International Conference on Learning Representations (ICLR 2018)"),
    "roark2020": ("2007.01176", "Proceedings of the Twelfth Language Resources and Evaluation Conference (LREC 2020), pp. 2413-2423"),
    "banerjee2018": ("1806.05997", "Proceedings of the 27th International Conference on Computational Linguistics (COLING 2018), pp. 3766-3780"),
    "aguilar2020": ("2005.04322", "Proceedings of the Twelfth Language Resources and Evaluation Conference (LREC 2020)"),
    "brown2020": ("2005.14165", "Advances in Neural Information Processing Systems 33 (NeurIPS 2020)"),
    "zhang2024safety": ("2412.14470", None),
    # Models added as baselines on 2026-10-28.
    "khanuja2021": ("2103.10730", None), "qwen2024": ("2412.15115", None), "grattafiori2024": ("2407.21783", None),
    "agarwal2022": ("2211.07514", None),
}
MANUAL = {
    "elkan2001": {"type": "CONF", "authors": [["Elkan", "Charles"]], "year": 2001,
                  "title": "The foundations of cost-sensitive learning",
                  "container": "Proceedings of the Seventeenth International Joint Conference on Artificial Intelligence (IJCAI 2001)",
                  "pages": "973-978", "doi": None, "url": None},
}


def get(url):
    for attempt in range(5):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60).read()
        except Exception:
            time.sleep(3 + 3 * attempt)
    raise RuntimeError(url)


def crossref(doi):
    m = json.loads(get("https://api.crossref.org/works/" + urllib.parse.quote(doi)))["message"]
    date = (m.get("published-print") or m.get("published") or m.get("issued"))["date-parts"][0]
    kind = {"journal-article": "JOUR", "proceedings-article": "CONF", "book-chapter": "CHAP"}.get(m["type"], "GEN")
    container = (m.get("container-title") or [""])[0]
    return {"type": kind, "authors": [[a.get("family", ""), a.get("given", "")] for a in m.get("author", [])],
            "year": date[0], "container": container,
            # Crossref keeps a subtitle apart ("Accessibility Came by Accident": Use of ...).
            "title": re.sub(r"\s+", " ", m["title"][0] + (": " + m["subtitle"][0] if m.get("subtitle") else "")).strip(),
            "volume": m.get("volume"), "issue": m.get("issue"), "pages": m.get("page"),
            "article": m.get("article-number"), "doi": m["DOI"], "publisher": m.get("publisher")}


def arxiv_all(ids):
    x = get("https://export.arxiv.org/api/query?max_results=50&id_list=" + ",".join(ids)).decode("utf-8")
    out = {}
    for e in x.split("<entry>")[1:]:
        aid = re.search(r"<id>http://arxiv.org/abs/([\d.]+)v\d+</id>", e).group(1)
        names = [n.strip() for n in re.findall(r"<name>(.*?)</name>", e)]
        authors = []
        for n in names:
            if n in ("Qwen", ":"):
                continue
            parts = n.split()
            authors.append([parts[-1], " ".join(parts[:-1])])
        out[aid] = {"authors": authors, "year": int(re.search(r"<published>(\d{4})", e).group(1)),
                    "title": re.sub(r"\s+", " ", re.search(r"<title>(.*?)</title>", e, re.S).group(1)).strip()}
    return out


def main():
    refs = {}
    for key, doi in DOIS.items():
        refs[key] = crossref(doi)
        time.sleep(0.3)
    ax = arxiv_all([v[0] for v in ARXIV.values()])
    for key, (aid, venue) in ARXIV.items():
        r = ax[aid]
        refs[key] = {"type": "CONF" if venue else "GEN", "authors": r["authors"], "year": r["year"],
                     "title": r["title"], "container": venue, "arxiv": aid,
                     "doi": "10.48550/arXiv." + aid}
    refs.update(MANUAL)
    # Registry gaps, each checked by hand: Crossref has no year for the CVPR
    # 2001 paper and gives 2023 for CL 50(2), published June 2024 (ACL
    # Anthology 2024.cl-2.2). Papers cited at a venue carry the venue's year.
    for key, year in {"viola2001": 2001, "kirov2024": 2024, "yao2023": 2023, "ruan2024": 2024,
                      "belinkov2018": 2018}.items():
        refs[key]["year"] = year
    refs["kirov2024"]["issue"] = "2"
    refs["liu2021"]["container"] = "Increasing Naturalness and Flexibility in Spoken Dialogue Interaction, Lecture Notes in Electrical Engineering"
    refs["viola2001"]["pages"] = "I-511 to I-518"
    (HERE / "refs.json").write_text(json.dumps(refs, indent=1, ensure_ascii=False), encoding="utf-8")
    for k, r in refs.items():
        print(k, r["year"], len(r["authors"]), r["title"][:70], "|", r.get("container"), r.get("volume"), r.get("pages"),
              r.get("article"))


if __name__ == "__main__":
    main()
