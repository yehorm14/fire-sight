"""The 3D city's ward text: the committed files, the builder's rules and the shared coastal switch."""

import importlib
import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
CITY3D = ROOT / "data-pipeline" / "city3d"
sys.path.insert(0, str(CITY3D))

import flood_settings  # noqa: E402
import sepa_statements  # noqa: E402
import streets  # noqa: E402
import vector_tile as vt  # noqa: E402

OUT = ROOT / "frontend/fire_website/public/data/city3d"


def load(name):
    return json.loads((OUT / name).read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def wards():
    return {path.stem: json.loads(path.read_text(encoding="utf-8")) for path in (OUT / "wards").glob("*.json")}


@pytest.fixture(scope="module")
def drawn():
    """uid to properties of every block: the z14 building tiles, and z12 and z11 for those crossing their edges."""
    blocks = {}
    for path in [path for zoom in ("14", "12", "11") for path in (OUT / "buildings" / zoom).rglob("*.pbf")]:
        if data := path.read_bytes():
            for feature in vt.decode_tile(data)["buildings"]["features"]:
                blocks[feature["properties"]["uid"]] = feature["properties"]
    return blocks


def test_every_ward_has_a_file_whose_blocks_are_the_drawn_ones(wards, drawn):
    counts = load("buildings-index.json")["counts"]["wards"]
    assert sorted(wards) == sorted(counts)
    for ward_id, ward in wards.items():
        assert ward["ward_id"] == ward_id and ward["ward_name"]
        assert ward["blocks"]["count"] == counts[ward_id]
        assert len(ward["blocks"]["tallest"]) == 10
        for uid, block in ward["block_details"].items():
            assert (drawn[uid]["ward_id"], drawn[uid]["height"]) == (ward_id, block["height"]), uid


def test_flood_lists_are_complete_up_to_the_cap_and_described(wards):
    scenarios = [s["id"] for s in load("floods.json")["scenarios"]]
    totals = load("sources/wards_text.json")["counts"]["blocks_touched"]
    for ward in wards.values():
        assert list(ward["floods"]) == scenarios
        listed = set(ward["blocks"]["tallest"])
        for flood in ward["floods"].values():
            assert len(flood["blocks"]) == min(flood["blocks_touched"], 200)
            listed.update(flood["blocks"])
        assert set(ward["block_details"]) == listed
    assert totals == {key: sum(w["floods"][key]["blocks_touched"] for w in wards.values()) for key in scenarios}


def test_streets_follow_the_setting_and_are_never_silently_empty(wards):
    included = bool(streets.STREETS_INPUT)
    for ward in wards.values():
        assert ward["streets"]["included"] is included
        if included:
            assert ward["streets"]["reason"] is None and ward["streets"]["max_distance_m"] == 50.0
            assert all(f["streets_touched"] == len(f["streets"]) for f in ward["floods"].values())
            assert all(f["streets"] == sorted(set(f["streets"])) for f in ward["floods"].values())
            assert all(block["street"] is None or block["street"].strip() for block in ward["block_details"].values())
        else:
            assert "OS Open Roads" in ward["streets"]["reason"]
            assert all(block["street"] is None for block in ward["block_details"].values())
            assert all(f["streets"] is None and f["streets_touched"] is None for f in ward["floods"].values())
    limits = load("sources/wards_text.json")["limits"]
    assert (streets.MISSING_REASON in limits) is not included


def test_street_names_are_stated_as_the_nearest_named_street_and_never_an_address():
    record = load("sources/wards_text.json")
    text = " ".join(record["limits"])
    for words in ("nearest named street", "edge of its footprint", "It is not the block's address",
                  "have no name in OS Open Roads", "No link near the wards has one"):
        assert words in text, words
    assert "at risk" not in text and "will flood" not in text
    assert record["counts"]["roads"]["unnamed"] > 0 and record["counts"]["roads"]["second_name"] == 0
    pinned = [item for item in record["inputs"] if item["name"].startswith("oproad_essh_gb.zip")]
    assert [item["sha256"] for item in pinned] == [streets.STREETS_INPUT["sha256"]]


def test_unnamed_links_are_said_to_be_mostly_access_and_minor_roads():
    [sentence] = [line for line in load("sources/wards_text.json")["limits"] if "have no name in OS Open Roads" in line]
    assert "most of them access roads and other minor roads" in sentence
    assert "for example slip roads" not in sentence


def test_the_retrieval_date_is_not_before_any_download_the_record_lists():
    downloads = [streets.STREETS_INPUT["retrieved_on"], sepa_statements.ZIP["retrieved_on"]]
    assert downloads == ["2026-12-23", "2026-12-23"]
    assert load("sources/wards_text.json")["retrieved_on"] >= max(downloads)
    assert load("sources/floods.json")["retrieved_on"] >= sepa_statements.ZIP["retrieved_on"]


def test_the_os_licence_and_credit_are_recorded_as_the_licence_file_states_them():
    record = load("sources/wards_text.json")
    assert "OS OpenData licence at http://os.uk/opendata/licence" in record["licence"]
    assert ("Streets: OS Open Roads, release 2026-10. Contains Ordnance Survey data \u00a9 Crown copyright and "
            "database right 2026. Licence terms: http://os.uk/opendata/licence.") in record["attribution"]
    assert "Open Government Licence" not in record["attribution"].split("Streets:")[1]


def test_every_sources_licence_can_be_linked():
    record = json.loads((OUT / "sources/wards_text.json").read_text(encoding="utf-8"))
    flood = json.loads((OUT / "sources/floods.json").read_text(encoding="utf-8"))
    links = {item["for"]: item["url"] for item in record["licences"]}
    assert links == {"Building blocks": record["licence_url"], "Flood extents": flood["licence_url"],
                     "Streets": "http://os.uk/opendata/licence"}
    [os_item] = [item for item in record["licences"] if item["for"] == "Streets"]
    assert os_item["credit"] == "Contains Ordnance Survey data \u00a9 Crown copyright and database right 2026"
    assert "Ordnance Survey" in record["publisher"]


def test_each_date_and_licence_belongs_to_the_source_it_is_shown_with():
    ours, blocks, flood = (load(f"sources/{name}.json") for name in ("wards_text", "buildings", "floods"))
    for key in ("source_url", "source_date", "licence_url"):
        assert ours[key] == blocks[key], key
    building_credit, flood_credit = ours["attribution"].split("Flood extents:")
    for value in (blocks["source_url"], blocks["source_date"], blocks["licence_url"]):
        assert value in building_credit
    assert f"SEPA issue date {flood['source_date']}, licence {flood['licence_url']}." in flood_credit


def test_the_record_uses_the_flood_layers_of_the_tiles():
    ours = {item["url"]: item["sha256"] for item in load("sources/wards_text.json")["inputs"]}
    theirs = {item["url"]: item["sha256"] for item in load("sources/floods.json")["inputs"]
              if item["name"].startswith("Layer ")}
    assert theirs.items() <= ours.items()


def test_wording_is_what_sepas_map_shows():
    text = " ".join(load("sources/wards_text.json")["limits"])
    assert "SEPA's map shows" in text
    for banned in ("will flood", "at risk"):
        assert banned not in text


@pytest.fixture
def builders():
    for name in ("numpy", "pyogrio", "pyproj", "shapely"):
        pytest.importorskip(name)
    import floods
    import wards_text

    return floods, wards_text


def test_the_coastal_switch_reaches_floods_and_ward_text(builders, monkeypatch):
    floods, wards_text = builders
    try:
        monkeypatch.setattr(flood_settings, "INCLUDE_COASTAL", True)
        importlib.reload(floods)
        assert len(floods.LAYERS) == 9 and "Coastal Flood Maps (SEPA's" in floods.ATTRIBUTION_FULL
        assert "Coastal Flood Maps (SEPA's" in wards_text.attribution("2025-02-25")
        monkeypatch.setattr(flood_settings, "INCLUDE_COASTAL", False)
        importlib.reload(floods)
        assert floods.SOURCES == ("river", "surface-water")
        assert sorted({spec[0] for spec in floods.LAYERS.values()}) == ["river", "surface-water"]
        assert len(floods.LAYERS) == 6
        for credit in (floods.ATTRIBUTION_FULL, wards_text.attribution("2025-02-25")):
            assert "Coastal Flood Maps" not in credit and "Tide gauge data" not in credit
            assert "Flood Map Version 3.0 - Coastal Dataset" not in credit
        assert floods.DOCUMENTS == ["Flood Map v3.0 - Data Attribution Statements (All Sources).pdf"]
        assert "Coastal flood maps are left out" in floods.statements_sentence()
        assert any("Coastal flooding is left out" in line for line in wards_text.limits())
    finally:
        monkeypatch.undo()
        importlib.reload(floods)


def test_builder_keeps_the_full_count_and_lists_the_tallest(builders):
    _, wards_text = builders
    details = {f"u{i:03}": {"height": float(i % 50), "street": None} for i in range(260)}
    ward = wards_text.ward_text("W", "Name", details, {"river-high": list(details), "river-low": []}, None)
    high = ward["floods"]["river-high"]
    assert high["blocks_touched"] == 260 and len(high["blocks"]) == 200
    assert high["blocks"][:2] == ["u049", "u099"]
    assert ward["floods"]["river-low"] == {
        "blocks_touched": 0, "blocks": [], "streets_touched": None, "streets": None}
    assert ward["blocks"]["tallest"][0] == "u049" and set(ward["block_details"]) == set(high["blocks"])


def test_ward_text_names_streets_once_they_are_included(builders):
    _, wards_text = builders
    data = wards_text.ward_text("W", "N", {"u": {"height": 1.0, "street": "A Street"}}, {"river-high": ["u"]},
                                {"river-high": ["B Street"]})
    assert data["streets"] == {"included": True, "reason": None, "max_distance_m": 50.0}
    assert data["floods"]["river-high"]["streets_touched"] == 1 and data["floods"]["river-high"]["streets"] == ["B Street"]
