"""References and citations for documents - the export side of
frontend/src/utils/citations.js (same styles, same rules).

"[@key]" in a page is a citation, "[[bibliography]]" is where the list goes;
the reference library is kept per person (owner, 2026-11-23: Mendeley-style
citing in Word and Docs).
"""
from __future__ import annotations

import json
import os
import re
import urllib.parse
import urllib.request
from typing import Dict, List

from app.config import settings

STYLES = ("apa", "ieee", "harvard", "mla", "vancouver", "chicago")
NUMERIC = {"ieee", "vancouver"}
CITE = re.compile(r"\[@([A-Za-z0-9_:.\-]+(?:\s*;\s*@[A-Za-z0-9_:.\-]+)*)\]")
HEADING = {"apa": "References", "ieee": "References", "harvard": "Reference list", "mla": "Works Cited",
           "vancouver": "References", "chicago": "References"}
FIELDS = ("key", "type", "title", "authors", "year", "container", "volume", "issue", "pages", "publisher", "place",
          "edition", "doi", "url", "accessed")


# --- the library, per person ------------------------------------------------------

def _path(user_id) -> str:
    folder = os.path.join(settings.DATA_DIR, "pages", str(user_id))
    os.makedirs(folder, exist_ok=True)
    return os.path.join(folder, "references.json")


def load(user_id) -> List[Dict]:
    try:
        with open(_path(user_id), encoding="utf-8") as handle:
            data = json.load(handle)
        return data if isinstance(data, list) else []
    except (OSError, ValueError):
        return []


def save(user_id, refs: List[Dict]) -> None:
    tmp = _path(user_id) + ".tmp"
    with open(tmp, "w", encoding="utf-8") as handle:
        json.dump(refs, handle, ensure_ascii=False, indent=1)
    os.replace(tmp, _path(user_id))


def clean(ref: Dict) -> Dict:
    out = {k: ref.get(k) for k in FIELDS if ref.get(k) not in (None, "")}
    out["authors"] = [{"family": str(a.get("family") or "")[:80], "given": str(a.get("given") or "")[:80]}
                      for a in (ref.get("authors") or []) if isinstance(a, dict) and (a.get("family") or a.get("given"))][:60]
    for k in FIELDS:
        if k != "authors" and k in out:
            out[k] = str(out[k])[:400]
    return out


def make_key(ref: Dict, taken) -> str:
    first = (ref.get("authors") or [{}])[0].get("family") or ref.get("title") or "ref"
    base = (re.sub(r"[^a-z0-9]+", "", first.lower())[:16] or "ref") + str(ref.get("year") or "")
    key, n = base, 0
    while key in taken:
        key = base + chr(98 + n)
        n += 1
    return key


def lookup(query: str) -> List[Dict]:
    """Works matching a DOI or a title, from Crossref - the public scholarly
    index Mendeley and Zotero use. Only the DOI or title is sent."""
    query = (query or "").strip()
    doi = re.search(r"10\.\d{4,9}/\S+", query)
    headers = {"User-Agent": "SMARAN.AI references (https://smaran-ai-os.vercel.app)"}
    if doi:
        url = "https://api.crossref.org/works/" + urllib.parse.quote(doi.group(0).rstrip(".,;"))
    else:
        url = "https://api.crossref.org/works?" + urllib.parse.urlencode({"query.bibliographic": query[:200], "rows": "6"})
    with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=15) as response:
        data = json.load(response).get("message") or {}
    items = [data] if doi else data.get("items") or []
    return [from_crossref(w) for w in items if w.get("title")]


def from_crossref(w: Dict) -> Dict:
    kinds = {"journal-article": "article", "book": "book", "book-chapter": "chapter", "proceedings-article": "conference",
             "report": "report", "dissertation": "thesis"}
    date = ((w.get("issued") or {}).get("date-parts") or [[None]])[0]
    return clean({"type": kinds.get(w.get("type"), "article"), "title": (w.get("title") or [""])[0],
                  "authors": [{"family": a.get("family") or a.get("name") or "", "given": a.get("given") or ""} for a in w.get("author") or []],
                  "year": str(date[0]) if date and date[0] else "", "container": (w.get("container-title") or [""])[0],
                  "volume": w.get("volume") or "", "issue": w.get("issue") or "", "pages": (w.get("page") or "").replace("-", "–"),
                  "publisher": w.get("publisher") or "", "doi": w.get("DOI") or "", "url": w.get("URL") or ""})


# --- formatting (as utils/citations.js) ---------------------------------------------

def _initial(given: str) -> str:
    return " ".join(g[0].upper() + "." for g in re.split(r"[\s.\-]+", given or "") if g)


def _initials_tight(given: str) -> str:
    return "".join(g[0].upper() for g in re.split(r"[\s.\-]+", given or "") if g)


def _names(authors, style: str) -> str:
    people = [a for a in authors or [] if a.get("family")]
    if not people:
        return ""
    if style == "apa":
        f = [("%s, %s" % (a["family"], _initial(a.get("given", "")))).rstrip(", ") for a in people]
        return f[0] if len(f) == 1 else ", ".join(f[:-1]) + ", & " + f[-1] if len(f) <= 20 else ", ".join(f[:19]) + ", … " + f[-1]
    if style == "ieee":
        f = [("%s %s" % (_initial(a.get("given", "")), a["family"])).strip() for a in people]
        if len(f) > 6:
            return f[0] + " et al."
        return " and ".join(f) if len(f) <= 2 else ", ".join(f[:-1]) + ", and " + f[-1]
    if style == "vancouver":
        f = [("%s %s" % (a["family"], _initials_tight(a.get("given", "")))).strip() for a in people]
        return ", ".join(f[:6]) + ", et al" if len(f) > 6 else ", ".join(f)
    if style == "harvard":
        f = [("%s, %s" % (a["family"], _initial(a.get("given", "")))).rstrip(", ") for a in people]
        return f[0] if len(f) == 1 else ", ".join(f[:-1]) + " and " + f[-1]
    first = people[0]["family"] + (", " + people[0]["given"] if people[0].get("given") else "")
    if len(people) == 1:
        return first
    if style == "mla" and len(people) > 2:
        return first + ", et al"
    rest = [((a.get("given") + " ") if a.get("given") else "") + a["family"] for a in people[1:]]
    return first + ", and " + rest[0] if len(people) == 2 else first + ", " + ", ".join(rest[:-1]) + ", and " + rest[-1]


def _end(s: str) -> str:
    return s if re.search(r"[.?!]$", s) else s + "."


def _sp(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip()


def reference(r: Dict, style: str = "apa", n: int = 0) -> str:
    year = r.get("year") or "n.d."
    title = r.get("title") or "Untitled"
    cont, vol, iss, pages = r.get("container") or "", r.get("volume") or "", r.get("issue") or "", r.get("pages") or ""
    doi = re.sub(r"^https?://(dx\.)?doi\.org/", "", r.get("doi") or "", flags=re.I)
    link = "https://doi.org/" + doi if doi else r.get("url") or ""
    kind = r.get("type") or "article"
    article = kind in ("article", "conference", "chapter") or (cont and kind not in ("book", "web"))
    if style == "ieee":
        who = _names(r.get("authors"), "ieee")
        parts = ["[%d]" % n, who + "," if who else "", '"%s," %s' % (title, cont + "," if cont else "") if article else title + "."]
        if kind == "book":
            parts.append("%s%s%s %s." % (r.get("place", "") + ": " if r.get("place") else "", r.get("publisher") or "", "," if r.get("publisher") else "", year))
        else:
            bits = [b for b in ("vol. " + vol if vol else "", "no. " + iss if iss else "", "pp. " + pages if pages else "", year) if b]
            parts.append(", ".join(bits) + (", doi: %s." % doi if doi else "."))
        return re.sub(r",\s*\.", ".", _sp(" ".join(p for p in parts if p)))
    if style == "vancouver":
        who = _names(r.get("authors"), "vancouver")
        if kind == "book":
            return _sp("%d. %s%s %s%s%s; %s." % (n, who + ". " if who else "", _end(title), r.get("edition") + " ed. " if r.get("edition") else "",
                                                r.get("place") + ": " if r.get("place") else "", r.get("publisher") or "", year))
        return _sp("%d. %s%s %s%s%s%s%s.%s" % (n, who + ". " if who else "", _end(title), cont + ". " if cont else "", year,
                                              ";" + vol if vol else "", "(%s)" % iss if iss else "", ":" + pages if pages else "", " doi:" + doi if doi else ""))
    if style == "harvard":
        who = _names(r.get("authors"), "harvard") or title
        if kind == "book":
            return _sp("%s (%s) %s. %s%s%s." % (who, year, title, r.get("edition") + " edn. " if r.get("edition") else "",
                                                r.get("place") + ": " if r.get("place") else "", r.get("publisher") or ""))
        return _sp("%s (%s) '%s', %s%s%s%s.%s" % (who, year, title, cont, ", " + vol if vol else "", "(%s)" % iss if iss else "",
                                                  ", pp. " + pages if pages else "", " Available at: " + link if link else ""))
    if style == "mla":
        who = _names(r.get("authors"), "mla")
        if kind == "book":
            return _sp("%s%s %s%s." % (_end(who) + " " if who else "", _end(title), r.get("publisher") + ", " if r.get("publisher") else "", year))
        bits = ", ".join(b for b in ("vol. " + vol if vol else "", "no. " + iss if iss else "", year, "pp. " + pages if pages else "") if b)
        return _sp('%s"%s" %s%s.%s' % (_end(who) + " " if who else "", _end(title), cont + ", " if cont else "", bits, " " + link + "." if link else ""))
    if style == "chicago":
        who = _names(r.get("authors"), "chicago")
        if kind == "book":
            return _sp("%s%s. %s %s%s." % (_end(who) + " " if who else "", year, _end(title), r.get("place") + ": " if r.get("place") else "", r.get("publisher") or ""))
        return _sp('%s%s. "%s" %s%s%s%s.%s' % (_end(who) + " " if who else "", year, _end(title), cont, " " + vol if vol else "",
                                               " (%s)" % iss if iss else "", ": " + pages if pages else "", " " + link + "." if link else ""))
    who = _names(r.get("authors"), "apa")
    head = "%s (%s). " % (who, year) if who else "%s (%s). " % (_end(title), year)
    name = _end(title) + " " if who else ""
    if kind == "book":
        return _sp("%s%s%s%s%s" % (head, name, "(%s ed.). " % r.get("edition") if r.get("edition") else "",
                                    r.get("publisher") + "." if r.get("publisher") else "", " " + link if link else ""))
    if kind == "web":
        return _sp("%s%s%s%s" % (head, name, cont + ". " if cont else "", r.get("url") or link))
    where = re.sub(r"^,\s*", "", "%s%s%s%s" % (cont, ", " + vol if vol else "", "(%s)" % iss if iss else "", ", " + pages if pages else ""))
    return _sp("%s%s%s%s" % (head, name, where + "." if where else "", " " + link if link else ""))


def order_of(text: str) -> Dict[str, int]:
    order: Dict[str, int] = {}
    for m in CITE.finditer(text or ""):
        for key in re.split(r"\s*;\s*", m.group(1)):
            key = key.lstrip("@")
            order.setdefault(key, len(order) + 1)
    return order


def citation(keys: List[str], refs: List[Dict], style: str, order: Dict[str, int]) -> str:
    if style in NUMERIC:
        nums = sorted(n for n in (order.get(k) for k in keys) if n)
        return ", ".join("[%d]" % n for n in nums) or "[?]" if style == "ieee" else "(%s)" % (", ".join(map(str, nums)) or "?")
    by_key = {r.get("key"): r for r in refs}

    def one(k: str) -> str:
        r = by_key.get(k)
        if not r:
            return k + "?"
        people = [a for a in r.get("authors") or [] if a.get("family")]
        joiner = "&" if style == "apa" else "and"
        if not people:
            who = " ".join((r.get("title") or k).split()[:3])
        elif len(people) == 1:
            who = people[0]["family"]
        elif len(people) == 2:
            who = "%s %s %s" % (people[0]["family"], joiner if style != "mla" else "and", people[1]["family"])
        else:
            who = people[0]["family"] + " et al."
        if style == "mla":
            return who
        return "%s, %s" % (who, r.get("year") or "n.d.") if style in ("apa", "harvard") else "%s %s" % (who, r.get("year") or "n.d.")
    return "(%s)" % "; ".join(one(k) for k in keys)


def render(text: str, refs: List[Dict], style: str = "apa") -> str:
    order = order_of(text)
    return CITE.sub(lambda m: citation([k.lstrip("@") for k in re.split(r"\s*;\s*", m.group(1))], refs, style, order), text or "")


def entries(text: str, refs: List[Dict], style: str = "apa") -> List[str]:
    order = order_of(text)
    cited = [r for r in refs if r.get("key") in order] or list(refs)
    if style in NUMERIC:
        cited.sort(key=lambda r: order.get(r.get("key"), 999))
        return [reference(r, style, order.get(r.get("key")) or i + 1) for i, r in enumerate(cited)]
    cited.sort(key=lambda r: ((r.get("authors") or [{}])[0].get("family") or r.get("title") or "").lower())
    return [reference(r, style) for r in cited]
