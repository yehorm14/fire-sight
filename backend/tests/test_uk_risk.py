"""The UK risk model: its rules on small made-up data, and the committed release."""

import csv
import hashlib
import json
import sys
import zipfile
from pathlib import Path

import pytest

np = pytest.importorskip("numpy")
for package in ("scipy", "sklearn", "shapely"):
    pytest.importorskip(package)

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "data-pipeline"))

from uk_risk import (borrowed, council_outlines, counts, england, fetch, history, london, model, near_outlines, outlook, record,  # noqa: E402
                     release, release_london, scotland)

OUT = ROOT / "frontend/fire_website/public/data/uk-risk"
TOTAL_BYTES, FILE_BYTES = 60_000_000, 3_000_000


def made_up(areas=600, years=7, seed=0):
    rng = np.random.default_rng(seed)
    X = rng.normal(size=(areas, 3))
    groups = [np.arange(areas) // 200, np.arange(areas) // 50]
    fires = rng.poisson(np.exp(.8 * X[:, [0]] + .3), (areas, years)).astype(float)
    return X, fires, groups


def test_prediction_adds_up_to_the_last_year_and_ranks_by_the_real_cause():
    X, fires, groups = made_up()
    p, fitted = model.predict(X, fires[:, :6], groups)
    assert p.min() > 0
    assert p.sum() == pytest.approx(fires[:, 5].sum())
    assert model.top_share(p, fires[:, 6]) > .2
    effect = fitted.effects(X).std(0)
    assert effect[0] > 10 * max(effect[1:])


def test_order_of_areas_does_not_matter():
    X, fires, groups = made_up()
    mix = np.random.default_rng(1).permutation(len(X))
    p, _ = model.predict(X, fires, groups)
    q, _ = model.predict(X[mix], fires[mix], [g[mix] for g in groups])
    assert np.allclose(q, p[mix], atol=1e-6)


def test_blend_stays_between_the_model_and_the_record():
    expected, record = np.full(200, 2.), np.random.default_rng(2).poisson(2 * np.random.default_rng(3).gamma(2, .5, 200))
    H = record[:, None].astype(float)
    p = model.blend(expected, H, [np.zeros(200)])
    scaled = record.mean()
    assert ((p >= np.minimum(scaled, record) - 1e-9) & (p <= np.maximum(scaled, record) + 1e-9)).all()


def test_score_runs_from_0_to_100_and_follows_the_forecast():
    s = release.score(np.array([3., 1., 2., 9., 5.]))
    assert s.tolist() == [50, 0, 25, 100, 75]


def england_data(rng, areas=300):
    d = {"service": np.arange(areas) // 150, "council": np.arange(areas) // 30,
         "neighbours": rng.integers(0, areas, (areas, 8)), "km2": rng.gamma(2, 1, areas)}
    d |= {k: rng.uniform(500, 3000, areas) for k in ("people", "people_2019", "dwellings")}
    d |= {k: rng.normal(size=(areas, 7)) for k in ("deprivation", "deprivation_2019")}
    d |= {"house_types": rng.random((areas, 4)), "census": rng.random((areas, 14))}
    d |= {f"premises_{y}": rng.random((areas, 10)) for y in range(2018, 2027)}
    d |= {f"jobs_{y}": rng.random((areas, 12)) for y in range(2018, 2025)}
    d |= {k: rng.poisson(1.5, (areas, 9)).astype(float) for k in ("homes", "buildings")}
    return d | {"incidents": rng.poisson(2, (areas, 9, 23))}


@pytest.mark.parametrize("kind", ["homes", "buildings"])
def test_a_forecast_never_reads_the_year_it_predicts(kind):
    from uk_risk.checks import scrambled
    d = england_data(np.random.default_rng(4))
    assert (england.forecast(d, kind, 5) == england.forecast(scrambled(d, kind, 5, np.random.default_rng(5)), kind, 5)).all()
    changed = {**d, kind: d[kind] + (np.arange(9) == 4) * np.arange(300)[:, None] % 7}
    assert (england.forecast(d, kind, 5) != england.forecast(changed, kind, 5)).any()


def test_repeated_rows_in_a_spreadsheet_are_all_counted(tmp_path):
    def row(cells, repeats=1):
        return (f'<table:table-row table:number-rows-repeated="{repeats}">'
                + "".join(f"<table:table-cell><text:p>{c}</text:p></table:table-cell>" for c in cells) + "</table:table-row>")
    head = ["LSOA_CODE", "FINANCIAL_YEAR", "INCIDENT_TYPE", "E_CODE_TERRITORY"]
    fire = ["E01000001", "2025/26", "Primary fire - dwelling", "E31000046"]
    body = row(["A title"]) + row(head) + row(fire, 3) + row(fire) + row([""], 1000)
    path = tmp_path / "fires.ods"
    with zipfile.ZipFile(path, "w") as archive:
        archive.writestr("content.xml", '<d xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" '
                         f'xmlns:text="t"><table:table table:name="2025">{body}</table:table></d>')
    assert fetch.count_fires(path) == {tuple(fire): 4}


def test_hidden_small_counts_read_as_two():
    import pandas as pd
    assert england.numbers(pd.Series(["10", "[c]", None])).tolist() == [10, 2, 0]


def test_a_release_is_written_whole_and_never_changed(tmp_path):
    def fill(folder):
        release.write_json(folder / "a.json", 1)
        return {}

    def broken(folder):
        release.write_json(folder / "a.json", 2)
        raise RuntimeError
    release.publish(tmp_path, "r1", fill, {})
    before = (tmp_path / "current.json").read_text()
    with pytest.raises(RuntimeError):
        release.publish(tmp_path, "r2", broken, {})
    with pytest.raises(SystemExit):
        release.publish(tmp_path, "r1", fill, {})
    assert (tmp_path / "current.json").read_text() == before
    assert sorted(p.name for p in tmp_path.iterdir()) == ["current.json", "r1"]


@pytest.fixture(scope="module")
def released():
    folder = OUT / json.loads((OUT / "current.json").read_text())["release"]
    return folder, json.loads((folder / "manifest.json").read_text())


def test_committed_release_matches_its_manifest(released):
    folder, manifest = released
    current = json.loads((OUT / "current.json").read_text())
    assert current["manifest_sha256"] == hashlib.sha256((folder / "manifest.json").read_bytes()).hexdigest()
    found = {p.relative_to(folder).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
             for p in folder.rglob("*") if p.is_file() and p.name != "manifest.json"}
    assert found == manifest["files"]
    assert manifest["sources"] == release.sources()
    sizes = [p.stat().st_size for p in OUT.rglob("*") if p.is_file()]
    assert sum(sizes) < TOTAL_BYTES and max(sizes) < FILE_BYTES


@pytest.mark.parametrize("nation, areas", [("england", 33755), ("scotland", 6972), ("wales", 1917),
                                           ("northern_ireland", 850)])
def test_council_files_hold_every_area_once_with_a_shape(released, nation, areas):
    folder, manifest = released
    with (folder / nation / "areas.csv").open(newline="", encoding="utf-8") as handle:
        rows = list(csv.reader(handle))
    columns, everything = rows[0], {row[0]: row for row in rows[1:]}
    assert columns == list(release.COLUMNS)
    assert len(everything) == len(rows) - 1 == manifest["nations"][nation]["areas"] == areas
    seen, councils = {}, json.loads((folder / nation / "councils.json").read_text(encoding="utf-8"))
    for council in councils:
        part = json.loads((folder / nation / f"{council['code']}.json").read_text(encoding="utf-8"))
        shapes = json.loads((OUT / release.SHAPES / nation / f"{council['code']}.json").read_text())["features"]
        assert part["columns"] == columns
        assert [row[0] for row in part["rows"]] == [shape["id"] for shape in shapes]
        assert len(part["rows"]) == council["areas"]
        west, south, east, north = council["box"]
        assert -9 < west < east < 2 and 49 < south < north < 61
        seen |= {row[0]: [str(v) for v in row] for row in part["rows"]}
    assert seen == everything
    for kind in england.KINDS:
        i = columns.index(f"{kind}_score")
        for row in everything.values():
            score, expected, low, high = (float(v) for v in row[i:i + 4])
            assert 0 <= score <= 100 and expected > 0 and low <= high
        total = sum(council[f"{kind}_expected"] for council in councils)
        assert total == pytest.approx(manifest["nations"][nation]["expected"][kind], rel=.001)


def test_scotland_never_reads_the_two_years_not_yet_known():
    rng = np.random.default_rng(6)
    d = {"council": np.arange(300) // 30, "km2": rng.gamma(2, 1, 300), "census": rng.random((300, 14)),
         "deprivation": rng.random((300, 8)), "people": rng.uniform(300, 900, 300),
         "households": rng.uniform(100, 400, 300), "homes": rng.poisson(1.5, (300, 16)).astype(float),
         **{f"jobs_{y}": rng.random((300, 12)) for y in range(2018, 2025)}}
    later = {**d, "homes": d["homes"].copy()}
    later["homes"][:, 14:] = 99
    assert (scotland.forecast(d, "homes", 15) == scotland.forecast(later, "homes", 15)).all()
    later["homes"][:, 13] += np.arange(300) % 7
    assert (scotland.forecast(d, "homes", 15) != scotland.forecast(later, "homes", 15)).any()


def test_borrowed_curves_follow_size_and_stop_at_the_edge_of_what_they_saw():
    rng = np.random.default_rng(7)
    X, size = rng.normal(size=(2000, 1)), rng.uniform(100, 500, 2000)
    fires = rng.poisson(size / 300 * np.exp(.5 * X[:, 0]))
    there = np.array([[0.], [0.], [50.], [90.]])
    p = borrowed.lend(X, fires, size, there, np.array([100., 200., 300., 300.]))
    assert p[1] == pytest.approx(2 * p[0])
    assert p[2] == p[3] < 6


def test_snapshots_open():
    for path in fetch.SNAPSHOTS.glob("*.csv*"):
        with fetch.open_snapshot(path.name) as handle:
            assert len(next(csv.reader(handle))) > 1


@pytest.fixture(scope="module")
def london_files():
    out = release_london.OUT
    current = json.loads((out / "current.json").read_text(encoding="utf-8"))
    folder = out / current["release"]
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    assert current["manifest_sha256"] == fetch.sha256(folder / "manifest.json")
    return folder, manifest


def test_london_files_match_their_manifest_and_list_each_building_once(london_files):
    folder, manifest = london_files
    on_disk = {p.relative_to(folder).as_posix() for p in folder.rglob("*") if p.is_file()} - {"manifest.json"}
    assert on_disk == set(manifest["files"])
    assert all(fetch.sha256(folder / name) == pin for name, pin in manifest["files"].items())
    councils = json.loads((folder / "london/councils.json").read_text(encoding="utf-8"))
    assert len(councils) == 33
    seen = {}
    for council in councils:
        for shape in json.loads((folder / f"london/{council['code']}.json").read_text())["features"]:
            only_what_names_nobody = {"level", "height"}
            assert {"level"} <= set(shape["properties"]) <= only_what_names_nobody
            assert shape["geometry"]["type"] in ("Polygon", "MultiPolygon")
            assert shape["id"] not in seen
            seen[shape["id"]] = shape["properties"]["level"]
    total = manifest["nations"]["london"]["buildings"]
    assert sum(council["buildings"] for council in councils) == total
    for level, (_, share) in london.LEVELS.items():
        assert sum(v >= level for v in seen.values()) == int(total * share)
        assert sum(council[f"level_{level}"] for council in councils) == sum(v == level for v in seen.values())
    often = [manifest["levels"][str(k)]["one_in_this_many_has_a_fire_in_a_year"] for k in (3, 2, 1)]
    assert often == sorted(often) and often[-1] < manifest["unlisted"]["one_in_this_many_has_a_fire_in_a_year"]


def small_city(rng, size=4000, incidents=6000):
    return {"footprint": rng.gamma(2, 80, size) + 10, "edge": rng.uniform(60, 90, size), "height": rng.uniform(3, 20, size),
            "x": rng.uniform(0, 3000, size), "y": rng.uniform(0, 3000, size), "area": np.arange(size) // 100,
            "subtype": rng.choice(["", "commercial"], size), "class": rng.choice(["", "shop"], size),
            "place_building": rng.integers(0, size, 800), "place_kind": rng.choice(["bar", "shop"], 800),
            "incident_building": rng.integers(0, size, incidents), "incident_year": rng.integers(2010, 2025, incidents),
            "incident_kind": rng.integers(0, 3, incidents).astype(np.int8), "fire": rng.random(incidents) < .3,
            **{f"rate_{y}": rng.random(size) for y in range(2019, 2025)}}


def test_building_forecast_never_reads_the_predicted_year(monkeypatch):
    monkeypatch.setattr(london, "SAMPLE", .5)
    rng = np.random.default_rng(8)
    d = small_city(rng)
    later = d["incident_year"] >= 2024
    fake = {**d, "incident_building": np.where(later, 7, d["incident_building"]), "fire": d["fire"] | later}
    honest = london.forecast(d, 2024)
    assert (honest == london.forecast(fake, 2024)).all()
    assert ((honest > 0) & (honest < 1)).all()
    assert (honest != london.forecast({**d, "fire": d["fire"] | (d["incident_year"] == 2023)}, 2024)).any()


def test_levels_go_to_the_highest_chances():
    chance = np.random.default_rng(9).random(10_000)
    level = london.levels(chance)
    assert np.bincount(level).tolist() == [9500, 400, 90, 10]
    assert all(chance[level == k].min() > chance[level == k - 1].max() for k in (3, 2, 1))


def test_people_belong_to_known_areas(released):
    folder, _ = released
    for nation in release.NATIONS:
        for council in json.loads((folder / nation / "councils.json").read_text(encoding="utf-8")):
            name = f"{nation}/{council['code']}.json"
            areas = {row[0] for row in json.loads((folder / name).read_text(encoding="utf-8"))["rows"]}
            people = json.loads((OUT / counts.FOLDER / name).read_text(encoding="utf-8"))
            assert set(people) == areas and all(p >= 0 and h > 0 for p, h in people.values())
            assert abs(sum(p for p, _ in people.values()) - council["people"]) <= len(areas)


def test_a_council_outline_closes_slits_and_drops_islets():
    import shapely
    left, right = shapely.box(0, 51, .1, 51.1), shapely.box(.1005, 51, .2, 51.1)
    islet, island = shapely.box(.3, 51, .301, 51.001), shapely.box(.4, 51, .45, 51.05)
    outline = council_outlines.outline([left, right, islet, island])
    assert [part.bounds for part in sorted(shapely.get_parts(outline), key=lambda part: part.bounds)] == [
        pytest.approx((0, 51, .2, 51.1), abs=.002), pytest.approx((.4, 51, .45, 51.05), abs=.002)]


def test_committed_council_outlines_are_those_of_the_areas():
    import shapely
    shapes = OUT / "shapes-1"
    committed = {f["id"]: f["geometry"] for f in json.loads((shapes / council_outlines.FILE).read_text())["features"]}
    assert set(committed) == {path.stem for path in shapes.glob("*/*.json")}
    enough_to_notice_changed_shapes = ("wales", "northern_ireland")
    for made in council_outlines.council_outlines(shapes, enough_to_notice_changed_shapes)["features"]:
        a, b = (shapely.make_valid(shapely.from_geojson(json.dumps(g))) for g in (made["geometry"], committed[made["id"]]))
        assert a.symmetric_difference(b).area < .01 * a.area, made["id"]


def unpacked(polygons, steps):
    """The shape of an area in a near file, in degrees."""
    import shapely
    rings = [[np.cumsum(np.reshape(ring, (-1, 2)), axis=0) / steps for ring in polygon] for polygon in polygons]
    return shapely.union_all(shapely.make_valid([shapely.Polygon(outer, holes) for outer, *holes in rings]))


def test_near_outlines_keep_one_line_between_neighbours_and_their_holes():
    import shapely
    metre = near_outlines.TOLERANCE_M
    left = shapely.Polygon([(4e5, 4e5), (4e5, 401e3), (401e3, 401e3), (401e3 + metre / 4, 400_500), (401e3, 4e5)],
                           [[(400_200, 400_200), (400_200, 400_600), (400_600, 400_600), (400_600, 400_200)]])
    right = shapely.Polygon([(401e3, 4e5), (401e3 + metre / 4, 400_500), (401e3, 401e3), (402e3, 401e3), (402e3, 4e5)])
    packed = near_outlines.simple({"left": left, "right": right})
    a, b = (unpacked(packed[name], near_outlines.STEPS) for name in ("left", "right"))
    assert a.intersection(b).area == 0
    assert shapely.union_all([a, b]).geom_type == "Polygon"
    assert [len(polygons) for polygons in packed.values()] == [1, 1] and len(packed["left"][0]) == 2
    assert all(isinstance(step, int) for polygons in packed.values() for polygon in polygons for ring in polygon for step in ring)


def test_a_ring_without_three_corners_is_left_out():
    import shapely
    speck, field = shapely.box(-1, 51, -.99999, 51.00001), shapely.box(-1, 52, -.9, 52.1)
    assert near_outlines.packed(shapely.MultiPolygon([speck, field])) == [[[-18000, 1040000, 0, 2000, -2000, 0, 0, -2000]]]


@pytest.mark.parametrize("nation", ["england", "wales", "scotland", "northern_ireland"])
def test_committed_near_outlines_are_of_the_same_areas(nation):
    import shapely
    far, near = (sorted((OUT / folder / nation).glob("*.json")) for folder in ("shapes-1", near_outlines.FOLDER))
    assert [path.name for path in near] == [path.name for path in far]
    for one, other in zip(far, near):
        drawn, file = json.loads(one.read_text())["features"], json.loads(other.read_text())
        assert list(file["areas"]) == [area["id"] for area in drawn]
        assert all(file["areas"].values()), other.name
    simple = shapely.make_valid(shapely.from_geojson([json.dumps(area["geometry"]) for area in drawn]))
    exact = [unpacked(polygons, file["steps"]) for polygons in file["areas"].values()]
    together, before = shapely.union_all(exact), shapely.union_all(simple)
    assert together.symmetric_difference(before).area < .05 * before.area, other.name
    assert sum(shapely.area(exact)) == pytest.approx(together.area, rel=.001)


@pytest.mark.parametrize("council, most", [("E08000035", .025), ("W06000015", .02), ("S12000049", .03)])
def test_near_outlines_hold_the_postcodes_of_their_area(council, most):
    """Leeds, Cardiff and Glasgow. In the outlines of the release it is 14, 14 and 7 in every 100 that lie outside."""
    import shapely
    nation = {"E": "england", "W": "wales", "S": "scotland"}[council[0]]
    file = json.loads((OUT / near_outlines.FOLDER / nation / f"{council}.json").read_text())
    shapes = {area: unpacked(polygons, file["steps"]) for area, polygons in file["areas"].items()}
    inside = []
    for path in (OUT.parent / "find/postcodes").glob("*.json"):
        for part in json.loads(path.read_text()).values():
            for area, text in part["in"].get(council, {}).items():
                steps = [[int(text[at + 3 + k:at + 6 + k], 36) / 1e4 for k in (0, 3)] for at in range(0, len(text), 9)]
                inside.extend(shapely.intersects_xy(shapes[area], np.add(part["at"], steps)))
    assert len(inside) > 5000 and 1 - np.mean(inside) < most


def test_a_history_counts_only_the_kinds_the_forecast_is_about():
    rows = [("E1", "2017/18", "Primary fire - dwelling", 3), ("E1", "2025/26", "Primary fire - dwelling", 1),
            ("E1", "2018/19", "Primary fire - other buildings - Retail", 2), ("E1", "2018/19", "Primary fire - other buildings - Prison", 5),
            ("E1", "2018/19", "Primary fire - road vehicle", 7), ("E9", "2018/19", "Primary fire - dwelling", 4)]
    homes, buildings = history.england_years(["E1", "E2"], rows)
    assert homes.tolist() == [[3, *[0] * 7, 1], [0] * 9]
    assert buildings.tolist() == [[0, 2, *[0] * 7], [0] * 9]


def test_the_history_has_every_area_of_the_release_and_the_official_totals():
    current = json.loads((OUT / "current.json").read_text(encoding="utf-8"))["release"]
    totals = {}
    for nation, years in (("england", england.YEARS), ("scotland", scotland.YEARS)):
        files = sorted((OUT / history.FOLDER / nation).glob("*.json"))
        assert [path.name for path in files] == [f"{council['code']}.json" for council in sorted(
            json.loads((OUT / current / nation / "councils.json").read_text(encoding="utf-8")), key=lambda council: council["code"])]
        for path in files:
            found = json.loads(path.read_text(encoding="utf-8"))
            table = json.loads((OUT / current / nation / path.name).read_text(encoding="utf-8"))
            assert found["years"] == years and list(found["areas"]) == [row[0] for row in table["rows"]]
            for homes, buildings in found["areas"].values():
                assert len(homes) == len(buildings) == len(years)
                totals[nation] = totals.get(nation, 0) + homes[-1]
    manifest = json.loads((OUT / current / "manifest.json").read_text(encoding="utf-8"))["nations"]
    assert totals == {nation: manifest[nation]["accuracy"]["homes"]["fires"] for nation in totals}


def test_a_national_total_follows_its_trend_less_each_year():
    falling = 100 * .95 ** np.arange(12)
    ahead = [outlook.level(falling, lead) for lead in (5, 10, 15, 20)]
    assert falling[-1] > ahead[0] > ahead[1] > ahead[2] > ahead[3] > falling[-1] * .95 ** 20
    assert outlook.level(np.full(12, 7.), 20) == pytest.approx(7)


def test_a_past_forecast_never_reads_the_years_after_it():
    X, fires, groups = made_up()
    scrambled = fires.copy()
    scrambled[:, 4:] = 99
    assert (outlook.forecast_then(X, fires, 3, groups) == outlook.forecast_then(X, scrambled, 3, groups)).all()


def test_the_chance_to_be_in_the_riskiest_tenth_fades_and_always_adds_up_to_a_tenth():
    expected = np.random.default_rng(4).gamma(2, .5, 2000)
    distance, highest = outlook.distance_from_top(expected), []
    for width in (.2, .5, 1.):
        chance = outlook.chance_of_top(distance, width)
        assert chance.mean() == pytest.approx(.1, abs=1e-6)
        assert (np.diff(chance[np.argsort(expected)]) >= 0).all()
        highest.append(np.sort(chance)[-20:].mean())
    assert highest == sorted(highest, reverse=True)


def test_committed_years_ahead_belong_to_the_release_and_hold_every_area(released):
    folder, manifest = released
    ahead = OUT / outlook.FOLDER
    about = json.loads((ahead / "manifest.json").read_text())
    assert about["release"] == manifest["release"] and about["ahead"] == [5, 10, 15, 20]
    assert {p.relative_to(ahead).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in ahead.rglob("*.json") if p.name != "manifest.json"} == about["files"]
    councils, seen = json.loads((ahead / "councils.json").read_text()), 0
    for nation, told in about["nations"].items():
        chances, sums = [], {"homes": np.zeros(4), "buildings": np.zeros(4)}
        for council in json.loads((folder / nation / "councils.json").read_text()):
            code = council["code"]
            areas = json.loads((ahead / nation / f"{code}.json").read_text())["areas"]
            assert list(areas) == [row[0] for row in json.loads((folder / nation / f"{code}.json").read_text())["rows"]]
            numbers = np.array(list(areas.values()))
            assert (numbers >= 0).all() and (numbers[..., 1] <= numbers[..., 2]).all() and (numbers[..., 3] <= 100).all()
            chances.append(numbers[..., 3])
            for kind in sums:
                expected, low, high, _ = np.array(councils[code][kind]).T
                assert (low < expected).all() and (expected < high).all()
                assert (np.diff(high / low) > 0).all() or low.min() < 5
                sums[kind] += expected
            seen += len(areas)
        assert np.concatenate(chances).mean((0,)) == pytest.approx(np.full((2, 4), 10), abs=.2)
        for kind, total in sums.items():
            national = np.array(told[kind]["totals"])
            assert total == pytest.approx(national[:, 0], rel=.003)
            assert (np.diff(national[:, 2] / national[:, 1]) > 0).all()
    assert seen == 43_494


@pytest.mark.parametrize("nation", ["england", "scotland"])
def test_the_track_record_shows_the_fires_that_were_counted(released, nation):
    _, manifest = released
    found = json.loads((OUT / record.FOLDER / f"{nation}.json").read_text(encoding="utf-8"))
    assert found["locked"]["sha256"] == manifest["files"][f"{nation}/areas.csv"]
    assert found["locked"]["expected"] == manifest["nations"][nation]["expected"]
    assert sum(council["areas"] for council in found["councils"]) == found["areas"] == manifest["nations"][nation]["areas"]
    real = {kind: np.zeros((len(found["councils"]), len(found["years"]))) for kind in england.KINDS}
    for i, council in enumerate(found["councils"]):
        counted = json.loads((OUT / history.FOLDER / nation / f"{council['code']}.json").read_text(encoding="utf-8"))
        at = [counted["years"].index(year) for year in found["years"]]
        for k, kind in enumerate(england.KINDS):
            real[kind][i] = np.array([area[k] for area in counted["areas"].values()])[:, at].sum(0)
            assert [row[3] for row in council[kind]] == real[kind][i].tolist()
            assert all(row[1] <= row[2] and 0 <= row[4] <= row[3] for row in council[kind])
    for kind in england.KINDS:
        for at, line in enumerate(found["kinds"][kind]["years"]):
            rows = [council[kind][at] for council in found["councils"]]
            assert line["fires"] == sum(line["tenths_fires"]) == real[kind][:, at].sum()
            assert line["top_tenth"] == pytest.approx(line["tenths_fires"][-1] / line["fires"], abs=1e-4)
            assert line["councils_in_range"] == sum(low <= fires <= high for _, low, high, fires, _ in rows)
            assert line["forecast"] == pytest.approx(sum(row[0] for row in rows), abs=len(rows) * .05 + 1)


@pytest.mark.parametrize("nation, ahead", [("england", 1), ("scotland", 2)])
def test_the_simplest_rival_knows_no_more_years_than_the_model(nation, ahead):
    fires = 10 ** np.arange(9)[None, :]
    assert record.past_record(nation, fires, 8)[0] == fires[0, :9 - ahead].sum()


def test_fires_in_a_councils_own_riskiest_tenth():
    council = np.repeat([0, 1], [20, 5])
    expected, fires = np.arange(25.), np.arange(25.) * 2
    top, held = record.in_own_top_tenth(expected, fires, council)
    assert top.tolist() == [2, 1]
    assert held.tolist() == [18 * 2 + 19 * 2, 48]
