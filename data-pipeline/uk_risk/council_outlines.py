"""One outline per council, for the map seen from high up. Made from the area outlines a release is drawn with."""
import json
import math
from pathlib import Path

import shapely

NATIONS = ("england", "scotland", "wales", "northern_ireland")
FILE = "councils.json"
CLOSE_DEG = 0.0008  # closes the slits that area outlines leave between them, about 70 m
SIMPLIFY_DEG = 0.002
LEAST_KM2 = 1  # smaller islands cannot be seen from this high up
KM2_PER_DEG2 = 111.32 * 110.57


def outline(shapes: list) -> shapely.Geometry:
    whole = shapely.union_all([shapely.make_valid(shape) for shape in shapes])
    whole = shapely.simplify(whole.buffer(CLOSE_DEG).buffer(-CLOSE_DEG), SIMPLIFY_DEG)
    parts = [shapely.Polygon(part.exterior) for part in shapely.get_parts(whole) if part.geom_type == "Polygon"]
    scale = KM2_PER_DEG2 * math.cos(math.radians(whole.centroid.y))
    seen = [part for part in parts if part.area * scale >= LEAST_KM2] or [max(parts, key=lambda part: part.area)]
    return shapely.set_precision(shapely.union_all(seen), 0.001)


def council_outlines(shapes: Path, nations: tuple = NATIONS) -> dict:
    features = []
    for nation in nations:
        for path in sorted((shapes / nation).glob("*.json")):
            areas = [shapely.from_geojson(json.dumps(area["geometry"])) for area in json.loads(path.read_text())["features"]]
            features.append({"type": "Feature", "id": path.stem, "properties": {},
                             "geometry": json.loads(shapely.to_geojson(outline(areas)))})
    return {"type": "FeatureCollection", "features": features}


def main() -> None:
    from uk_risk.release import OUT, SHAPES, write_json
    write_json(OUT / SHAPES / FILE, council_outlines(OUT / SHAPES))
    (OUT / SHAPES / FILE).chmod(0o644)  # the atomic writer makes files only their owner can read


if __name__ == "__main__":
    main()
