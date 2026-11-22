"""References in exports match the editor (frontend/tests/citations.test.mjs)."""
from app import citations as c

REF = {"key": "smith2021", "type": "article", "title": "Autonomous mobile robots in warehouses",
       "authors": [{"family": "Smith", "given": "John Andrew"}, {"family": "Lee", "given": "Mina"}],
       "year": "2021", "container": "Journal of Logistics", "volume": "12", "issue": "3", "pages": "45–67", "doi": "10.1000/jl.2021.3"}
BOOK = {"key": "kumar2019", "type": "book", "title": "Industrial Automation", "authors": [{"family": "Kumar", "given": "Ravi"}],
        "year": "2019", "publisher": "Springer", "place": "Cham"}


def test_same_entries_as_the_editor():
    assert c.reference(REF, "apa") == ("Smith, J. A., & Lee, M. (2021). Autonomous mobile robots in warehouses. "
                                      "Journal of Logistics, 12(3), 45–67. https://doi.org/10.1000/jl.2021.3")
    assert c.reference(REF, "ieee", 1) == ('[1] J. A. Smith and M. Lee, "Autonomous mobile robots in warehouses," '
                                          "Journal of Logistics, vol. 12, no. 3, pp. 45–67, 2021, doi: 10.1000/jl.2021.3.")
    assert c.reference(REF, "vancouver", 1) == ("1. Smith JA, Lee M. Autonomous mobile robots in warehouses. "
                                               "Journal of Logistics. 2021;12(3):45–67. doi:10.1000/jl.2021.3")
    assert c.reference(BOOK, "apa") == "Kumar, R. (2019). Industrial Automation. Springer."


def test_citations_and_order():
    text = "AMRs are flexible [@smith2021]. Automation grows [@kumar2019; @smith2021]."
    assert c.render(text, [REF, BOOK], "apa") == ("AMRs are flexible (Smith & Lee, 2021). "
                                                  "Automation grows (Kumar, 2019; Smith & Lee, 2021).")
    assert c.render(text, [REF, BOOK], "ieee") == "AMRs are flexible [1]. Automation grows [1], [2]."
    assert [e[:3] for e in c.entries(text, [BOOK, REF], "ieee")] == ["[1]", "[2]"]


def test_word_export_with_layout_and_references(tmp_path, monkeypatch):
    import io, re, zipfile
    from app import pages
    from app.config import settings
    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    c.save(7, [REF, BOOK])
    md = "[[toc]]\n# Introduction\nAMRs are flexible [@smith2021].\n## Method\nWe used [@kumar2019].\n[[pagebreak]]\n[[bibliography]]\n"
    style = {"columns": 2, "orientation": "landscape", "header": "Journal of Logistics", "page_numbers": "bottom-center",
             "heading_numbers": True, "citation_style": "ieee", "page_size": "a4", "margins": "normal"}
    z = zipfile.ZipFile(io.BytesIO(pages.to_docx("Paper", md, 7, pages.clean_doc_style(style))))
    doc = z.read("word/document.xml").decode()
    text = re.sub(r"<[^>]+>", "", doc)
    assert 'w:num="2"' in doc and 'w:orient="landscape"' in doc
    assert r"TOC \o" in doc and 'w:type="page"' in doc
    assert "1. Introduction" in text and "1.1 Method" in text
    assert "AMRs are flexible [1]." in text and "We used [2]." in text
    assert "[1] J. A. Smith and M. Lee" in text and "[@" not in text
    head = "".join(z.read(n).decode() for n in z.namelist() if "header" in n)
    foot = "".join(z.read(n).decode() for n in z.namelist() if "footer" in n)
    assert "Journal of Logistics" in head and "PAGE" in foot
