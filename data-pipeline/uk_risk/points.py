"""Shops that a reader can give extra points, counted per small area.

    python -m uk_risk.points

    public/data/uk-risk/shops-1/types.json                  the four types, their words, first points and what was found
    public/data/uk-risk/shops-1/<nation>/<council>.json     {area: [count per type, in the order of types.json]}

The points are an adjustment by the reader and not part of the model: tested at
2 points per type they made its forecasts neither better nor worse. The rule is
proved in rules/Points.lean. The map must follow it, and rules/points-examples.json,
written by Lean, holds the answers it has to give. Only counts are written,
never a name or a place.

PER_TYPE is how many shops of a type count, MOST the cap on all points together,
and FIRST the points a type starts with.
"""

import json
import logging
import sys

import numpy as np
import shapely

from .fetch import configure_logging
from .release import NATIONS, OUT, SHAPES, write_json

log = logging.getLogger(__name__)
FOLDER = "shops-1"
OVERTURE = "overturemaps-us-west-2/release/2026-12-16.0/theme=places/type=place/"
UK = -8.7, 49.8, 1.8, 60.9
PER_TYPE, MOST, FIRST = 3, 15, 2
TYPES = {
    "vape": ("Vape shops", "Areas with one had 43% more fires in shops than similar areas (30 to 57%), but 19% fewer in "
             "all commercial buildings (2 to 25%)"),
    "phone": ("Phone shops and phone repair", "72% more fires in shops than similar areas (55 to 85%), no difference for "
              "all commercial buildings"),
    "centre": ("Shopping centres", "43% more fires in shops than similar areas (32 to 52%), no clear difference for all "
               "commercial buildings"),
    "fireworks": ("Firework sellers", "No clear difference. Few areas have one"),
}


def shown(score: int, points: list[int], counts: list[int]) -> int:
    """The score with the reader's points: whole numbers, each type counts three shops at most, 15 points at most."""
    extra = sum(p * min(n, PER_TYPE) for p, n in zip(points, counts))
    return max(0, min(100, score + max(-MOST, min(MOST, extra))))


def places():
    import pyarrow.compute as pc
    import pyarrow.dataset as dataset
    from pyarrow.fs import S3FileSystem
    x, y, kind = pc.field("bbox", "xmin"), pc.field("bbox", "ymin"), pc.field("taxonomy", "primary")
    name = pc.field("names", "primary")
    wanted = kind.isin(["smoke_and_vape_store", "mobile_phone_store", "mobile_phone_repair", "electronics_repair_shop",
                        "shopping_mall", "fireworks_store"]) | pc.match_substring_regex(name, VAPE, ignore_case=True)
    table = dataset.dataset(OVERTURE, filesystem=S3FileSystem(anonymous=True, region="us-west-2"), format="parquet")
    return table.to_table(filter=(x > UK[0]) & (y > UK[1]) & (x < UK[2]) & (y < UK[3]) & wanted, columns={
        "kind": kind, "name": name, "lon": x, "lat": y}).to_pandas()


VAPE = r"\b(?:vape|vapes|vaping|vapour|vapor|e-?cigs?|e-?cigarettes?)\b"
CENTRE = r"centre|center|arcade|mall|retail park|gallery|galleries|quarter|exchange"


def sort_out(table):
    """Index into TYPES for each place, -1 for a listing whose name does not fit its kind."""
    name, kind = table.name.fillna("").str.lower(), table.kind.fillna("")
    vape = (kind == "smoke_and_vape_store") | name.str.contains(VAPE, regex=True)
    phone = kind.isin(["mobile_phone_store", "mobile_phone_repair", "electronics_repair_shop"])
    centre = (kind == "shopping_mall") & name.str.contains(CENTRE, regex=True)
    return np.select([vape, phone, centre, kind == "fireworks_store"], [0, 1, 2, 3], -1)


def main() -> None:
    """Outlines are simplified, so a shop on a border can lie just outside all of them: it goes to the nearest."""
    configure_logging()
    table = places()
    table["type"] = sort_out(table)
    table = table[table.type >= 0]
    where, shapes = [], []
    for path in sorted(p for nation in NATIONS for p in (OUT / SHAPES / nation).glob("*.json")):
        for shape in json.loads(path.read_text())["features"]:
            where.append((path.parent.name, path.stem, shape["id"]))
            shapes.append(json.dumps(shape["geometry"]))
    points = shapely.points(table.lon, table.lat)
    row, area = shapely.STRtree(shapely.from_geojson(shapes)).query_nearest(points, max_distance=.002, all_matches=False)
    counts = np.zeros((len(where), len(TYPES)), int)
    np.add.at(counts, (area, table.type.to_numpy()[row]), 1)
    files = {}
    for (nation, council, code), n in zip(where, counts.tolist()):
        files.setdefault((nation, council), {}).update({code: n} if any(n) else {})
    for (nation, council), found in files.items():
        write_json(OUT / FOLDER / nation / f"{council}.json", found)
    write_json(OUT / FOLDER / "types.json", {
        "types": [{"id": key, "name": name, "points": FIRST, "found": found} for key, (name, found) in TYPES.items()],
        "least": -5, "most": 5, "shops_counted_per_type": PER_TYPE, "most_together": MOST,
        "about": "Your own adjustment, not part of the model. Links between areas, not proof that a shop causes fires",
        "source": "Overture Maps Foundation, December 2026 (CDLA Permissive 2.0)"})
    for path in (OUT / FOLDER).rglob("*"):
        path.chmod(0o755 if path.is_dir() else 0o644)
    log.info("shops %s, areas with any %s", dict(zip(TYPES, counts.sum(0).tolist())), int(counts.any(1).sum()))
    log.info("areas by type %s", dict(zip(TYPES, (counts > 0).sum(0).tolist())))


if __name__ == "__main__":
    sys.exit(main())
