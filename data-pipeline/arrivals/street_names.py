"""Where each named street of a region is, for finding one by name (docs/ARRIVALS.md)."""

import math
from collections import defaultdict

DEGREES = 1e5
APART_M = 600


def names_of(files, tile) -> dict:
    """The names in the road files of a region, in order. `sizes` says how many places each has, and `points` holds them as steps from one to the next.

    A place lies between two corners near the middle, so that no other street is nearer. Two streets of one name are apart when APART_M lies between them, as in arrivals.js.
    """
    corners = defaultdict(list)
    for name, data in files.items():
        if name != "far":
            east, north = map(int, name.split("_"))
            read(data, round(east * tile[0] * DEGREES), round(north * tile[1] * DEGREES), corners)
    names, x, y = sorted(corners), 0, 0
    found = {"names": names, "sizes": [], "points": []}
    for name in names:
        groups = grouped(corners[name])
        found["sizes"].append(len(groups))
        for group in groups:
            (lon, lat) = group[len(group) // 2]
            found["points"] += [lon - x, lat - y]
            x, y = lon, lat
    return found


def read(data, x: int, y: int, corners) -> None:
    """Add a place halfway along each street of a file that has a name and a time."""
    at = 0
    for name, told, size in zip(data["name"], data["set"], data["sizes"], strict=True):
        line = []
        for _ in range(size):
            x, y, at = x + data["points"][at], y + data["points"][at + 1], at + 2
            line.append((x, y))
        if name and told:
            (ax, ay), (bx, by) = line[size // 2 - 1], line[size // 2]
            corners[data["names"][name - 1]].append(((ax + bx) // 2, (ay + by) // 2))


def grouped(places) -> list:
    groups = []
    for place in places:
        across = 111_320 * math.cos(math.radians(place[1] / DEGREES)) / DEGREES
        near = [group for group in groups if any(math.hypot((place[0] - x) * across, (place[1] - y) * 111_320 / DEGREES) < APART_M for x, y in group)]
        groups = [group for group in groups if group not in near] + [[*(corner for group in near for corner in group), place]]
    return groups
