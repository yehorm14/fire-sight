"""SEPA's attribution statements in the 3D city's flood files: carried word for word, shown where required, and
checked against SEPA's own PDFs whenever they are in the cache."""

import hashlib
import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
CITY3D = ROOT / "data-pipeline" / "city3d"
sys.path.insert(0, str(CITY3D))

import flood_settings  # noqa: E402
import pdf_words  # noqa: E402
import sepa_statements as statements  # noqa: E402

OUT = ROOT / "frontend/fire_website/public/data/city3d"
GUIDANCE = Path.home() / "Library/Caches/firesight-3d-src/sepa-coastal-guidance"
REQUIRED = "©SEPA 2025; this SEPA product is licenced under the Open Government Licence 3.0."


def load(name):
    return json.loads((OUT / name).read_text(encoding="utf-8"))


def test_every_source_on_the_map_has_its_statements_in_the_flood_files():
    index, record = load("floods.json"), load("sources/floods.json")
    drawn = flood_settings.sources()
    assert tuple(index["attribution_statements"]) == drawn
    assert {s["source"] for s in index["scenarios"]} == set(drawn)
    for scenario in index["scenarios"]:
        assert scenario["dataset_statements_carried"] is True
    for source in drawn:
        info = index["attribution_statements"][source]
        assert info == statements.statements(source)
        assert info["required"] == REQUIRED and info["entries"]
        assert statements.flat(source) in record["attribution"]
        for entry in info["entries"]:
            assert all(entry["pages"]) and entry["holder"] in record["attribution"]
            assert " ".join(entry["text"]) in record["attribution"]
    assert record["attribution"].startswith(REQUIRED)
    assert index["attribution"].startswith(REQUIRED) and "Altered from SEPA's data" in index["attribution"]


def test_the_ward_text_credit_carries_the_same_statements():
    credit = load("sources/wards_text.json")["attribution"]
    for source in flood_settings.sources():
        assert statements.flat(source) in credit


def test_the_credit_never_says_it_is_incomplete_while_every_statement_is_carried():
    for name in ("floods.json", "sources/floods.json", "sources/wards_text.json"):
        text = json.dumps(load(name))
        assert "not yet carried" not in text and "is incomplete" not in text
        assert "may be incomplete" not in text


def test_the_documents_and_the_download_are_pinned_in_both_records():
    assert statements.ZIP["bytes"] == 164_170_697
    documents = {statements.DOCUMENTS[statements.SOURCES[source][0]] for source in flood_settings.sources()}
    for name in ("sources/floods.json", "sources/wards_text.json"):
        pinned = {item["sha256"] for item in load(name)["inputs"]}
        assert statements.ZIP["sha256"] in pinned, name
        assert documents <= pinned, name


def test_a_page_range_or_a_page_number_is_given_for_every_entry():
    for source, (document, _, entries) in statements.SOURCES.items():
        assert document in statements.DOCUMENTS
        for holder, page, text in entries:
            pages = [page] if isinstance(page, int) else list(page)
            assert holder and text and all(paragraph.strip() == paragraph and paragraph for paragraph in text)
            assert all(1 <= number <= 9 for number in pages), (source, holder)


def test_flat_text_does_not_reword_or_run_entries_together():
    text = statements.flat("river")
    assert "Aberdeen Harbour Master: ©Aberdeen Harbour Board (2014); Aberdeenshire Lidar:" in text
    assert text.endswith("©Crown Copyright 2021, UKHO and the Keeper of Public Records.")
    assert statements.flat("surface-water").count("Furgo") == 2  # SEPA's spelling is kept


@pytest.fixture(scope="module")
def pdf_pages():
    """The words of each page of SEPA's PDFs, if the cache holds the pinned files."""
    pages = {}
    for name, digest in statements.DOCUMENTS.items():
        path = GUIDANCE / name
        if not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            pytest.skip("SEPA's guidance PDFs are not in the cache")
        pages[name] = [pdf_words.squeeze(text) for text in pdf_words.page_words(path.read_bytes())]
    return pages


def test_every_statement_is_on_the_page_of_sepas_pdf_it_names(pdf_pages):
    for source, (document, _, entries) in statements.SOURCES.items():
        for holder, page, paragraphs in entries:
            span = [page] if isinstance(page, int) else list(page)
            for text in (holder, *paragraphs):
                assert any(pdf_words.squeeze(text) in pdf_pages[document][n - 1] for n in span), (source, holder, text)
    assert pdf_words.squeeze(REQUIRED) in pdf_pages[statements.COASTAL_DOCUMENT][0]


def test_the_hosted_documents_are_sepas_own_bytes_and_every_link_leads_to_one():
    index, record = load("floods.json"), load("sources/floods.json")
    drawn = flood_settings.sources()
    applying = {statements.SOURCES[source][0] for source in drawn}
    hosted = {path.name: path.read_bytes() for path in (OUT / "floods/statements").iterdir()}
    assert set(hosted) == {statements.HOSTED[document] for document in applying}
    for document in applying:
        assert hashlib.sha256(hosted[statements.HOSTED[document]]).hexdigest() == statements.DOCUMENTS[document]
    links = [item["url"] for item in record["documents"]]
    assert sorted(links) == sorted(f"/data/city3d/floods/statements/{name}" for name in hosted)
    for source in drawn:
        assert index["attribution_statements"][source]["url"] in links
    for scenario in index["scenarios"]:
        assert scenario["required_attribution"] == REQUIRED
        assert scenario["statements_url"] == index["attribution_statements"][scenario["source"]]["url"]


def test_the_builder_stops_on_a_missing_or_changed_document(tmp_path):
    floods = pytest.importorskip("floods")
    with pytest.raises(SystemExit, match="is missing"):
        floods.hosted_documents(tmp_path)
    for name in floods.DOCUMENTS:
        (tmp_path / name).write_bytes(b"%PDF-1.7 not SEPA's")
    with pytest.raises(SystemExit, match="changed"):
        floods.hosted_documents(tmp_path)


def test_the_all_sources_coastal_section_differs_in_two_places_only(pdf_pages):
    coastal = pdf_pages[statements.COASTAL_DOCUMENT]
    everything = pdf_pages[statements.ALL_SOURCES_DOCUMENT]
    holder, other = statements.COASTAL_DIFFERENCE
    assert pdf_words.squeeze(other) in everything[2] and pdf_words.squeeze(other) not in coastal[2]
    # The coastal section ends on page 3; the river one starts on page 4.
    section = "".join(everything[:3])
    missing = pdf_words.squeeze(statements.COASTAL_ONLY_HOLDER)
    assert missing in coastal[2] and missing not in section
    for name, _, paragraphs in statements.SOURCES["coastal"][2]:
        if name not in (holder, statements.COASTAL_ONLY_HOLDER):
            for text in (name, *paragraphs):
                assert pdf_words.squeeze(text) in section, text


def test_the_guidance_says_what_the_notes_rely_on(pdf_pages):
    """The terms the source record and docs cite: attribution is required, visible, and the PDF is to be linked."""
    dataset = " ".join(pdf_pages["Coastal Flood Map v3.0 - Dataset Documentation.pdf"])
    for words in ("Any use of this product must fully acknowledge the sources of the data.",
                  "must also be linked to as a locally hosted copy",
                  "An attribution statement should be clearly visible where data from SEPA has been included",
                  "may not be appropriate for use at a more detailed scale, i.e. property level"):
        assert pdf_words.squeeze(words) in pdf_words.squeeze(dataset), words
    assert pdf_words.squeeze("must be included when reusing the SEPA Products") in pdf_words.squeeze(
        " ".join(pdf_pages[statements.COASTAL_DOCUMENT]))
