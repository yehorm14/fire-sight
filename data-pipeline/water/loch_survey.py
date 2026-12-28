"""Volumes of Scottish lochs: the 1897 to 1909 survey's tables, and an estimate for lochs that nobody sounded.

Murray and Pullar's "Bathymetrical Survey of the Scottish Fresh-Water Lochs" (1910, out of copyright) lists 562
lochs by volume, by mean depth and by greatest depth. The tables are read from the Internet Archive's text of
volume II, which a machine read from the page, so no figure is trusted alone: each table runs from the largest to the
smallest, and a figure that breaks the order is dropped.

A row carries a name and no position. A loch on today's map is given the row only when the name fits, the area that
follows from the tables (volume / mean depth, or as printed) is within AREA_FIT of today's, and nothing else on the
map fits. So a loch that a dam has raised since does not get its old volume.

Only numpy is needed here, so the tests run without the geo stack.
"""

import difflib
import math
import re
import unicodedata

import numpy as np

CUBIC_FOOT_M3 = 0.3048 ** 3
FOOT_M = 0.3048
SQUARE_MILE_M2 = 1609.344 ** 2
SMALLEST_PRINTED_AREA = 0.1
TABLES = {"volume": ("V", "VI"), "mean": ("IV", "V"), "deepest": ("III", "IV"), "area": ("II", "III")}
ROW = re.compile(r"(?<![\d.,])(\d{1,3})[.,] ([A-Za-z]\D*?) (\d[\d,.\-]*)(?= |$)")
NEIGHBOURS = 5
AREA_FIT = 1.25
CLOSE_AREA_FIT = 1.12
ALIKE = 0.8
MOST_NAMESAKES = 3


def read_number(text: str) -> float | None:
    """The scan prints a decimal point as a hyphen or a middle dot: 433-02 is 433.02."""
    try:
        return float(text.replace(",", "").replace("-", ".").strip("."))
    except ValueError:
        return None


def read_table(text: str, first: str, following: str) -> dict[str, float]:
    """{name: figure} of one table, without the figures that break its order.

    A figure is compared with NEIGHBOURS rows on each side. Two rows of one name cannot be told apart in the next
    table, so neither is used.
    """
    start = re.search(rf"TABLE\s+{first}\s+Fresh", text)
    end = re.search(rf"TABLE\s+{following}\s+Fresh", text)
    if not start or not end or end.start() < start.start():
        raise ValueError(f"table {first} was not found")
    flat = re.sub(r"\s+", " ", text[start.start():end.start()]).replace("’", "'").replace("^", "'")
    rows = {}
    for rank, name, figure in ROW.findall(flat):
        rows.setdefault(int(rank), (re.sub(r"[ .,:;•_*-]+$", "", name).strip(" ."), read_number(figure)))
    ordered = [rows[rank] for rank in sorted(rows) if rows[rank][1] is not None]
    values = [value for _, value in ordered]
    kept, seen = {}, set()
    for index, (name, value) in enumerate(ordered):
        before, after = values[max(0, index - NEIGHBOURS):index], values[index + 1:index + 1 + NEIGHBOURS]
        fits = not (before and value > np.median(before) * 1.001) and not (after and value < np.median(after) * 0.999)
        if name in seen:
            kept.pop(name, None)
        elif fits:
            kept[name] = value
        seen.add(name)
    return kept


def read_survey(text: str) -> list[dict]:
    """The lochs with a volume and an area, in metres: [{name, volume, area}]. The area is what the row is matched by.

    A volume below a million cubic feet is printed with one digit, and an area below SMALLEST_PRINTED_AREA with one or
    two: too coarse to use.
    """
    tables = {key: read_table(text, *marks) for key, marks in TABLES.items()}
    lochs = []
    for name, millions in tables["volume"].items():
        mean, deepest, miles = (tables[key].get(name) for key in ("mean", "deepest", "area"))
        if millions < 1:
            continue
        volume = millions * 1e6 * CUBIC_FOOT_M3
        if mean and not (deepest and mean > deepest):
            area = volume / (mean * FOOT_M)
        elif miles and miles >= SMALLEST_PRINTED_AREA:
            area = miles * SQUARE_MILE_M2
        else:
            continue
        if deepest and volume / area > deepest * FOOT_M:
            continue
        lochs.append({"name": name, "volume": volume, "area": area})
    return lochs


def name_key(name: str) -> str:
    """A name without accents, 'Loch', articles, or the basin the survey adds in brackets."""
    plain = "".join(c for c in unicodedata.normalize("NFKD", name) if not unicodedata.combining(c)).lower()
    plain = re.sub(r"\([^)]*\)", "", plain.replace("’", "'"))
    return re.sub(r"[^a-z]", "", re.sub(r"\b(loch|lochan|reservoir|water|of|the)\b", "", plain))


def match(survey: list[dict], bodies: list[dict]) -> dict[int, dict]:
    """{index of the body: its survey row}. `bodies` have `names` (all spellings) and `area` in m2.

    Far smaller waters of the same name are not what the survey sounded, so they do not count as namesakes. With more
    than MOST_NAMESAKES of one name, a fit of the area is luck. A basin in brackets says that the survey itself met the
    name more than once. A name that is only spelled alike needs a closer fit of the area.
    """
    by_key: dict[str, set[int]] = {}
    for index, body in enumerate(bodies):
        for key in filter(None, map(name_key, body["names"])):
            by_key.setdefault(key, set()).add(index)

    def apart(row, index):
        return abs(math.log(bodies[index]["area"] / row["area"]))

    claims: dict[int, list[dict]] = {}
    unnamed = []
    for row in survey:
        namesakes = [i for i in by_key.get(name_key(row["name"]), ()) if bodies[i]["area"] > row["area"] * 0.3]
        if not namesakes:
            unnamed.append(row)
            continue
        fits = [i for i in namesakes if apart(row, i) < math.log(AREA_FIT)]
        if len(fits) == 1 and len(namesakes) <= (MOST_NAMESAKES - 1 if "(" in row["name"] else MOST_NAMESAKES):
            claims.setdefault(fits[0], []).append(row)
    matched = {index: rows[0] for index, rows in claims.items() if len(rows) == 1}
    for row in unnamed:
        key = name_key(row["name"])
        if len(key) < 6:
            continue
        alike = {i for other, indexes in by_key.items() for i in indexes
                 if i not in claims and apart(row, i) < math.log(CLOSE_AREA_FIT)
                 and difflib.SequenceMatcher(None, key, other).ratio() >= ALIKE}
        if len(alike) == 1:
            index = alike.pop()
            claims[index] = [row]
            matched[index] = row
    return matched


def features(area, rise) -> np.ndarray:
    """What the estimate goes by: the area, and how far the land rises 200 m from the shore."""
    area, rise = np.asarray(area, float), np.asarray(rise, float)
    return np.column_stack([np.ones(len(area)), np.log(area), np.log(np.maximum(rise, 0.5) + 2)])


def fit(area, rise, volume) -> np.ndarray:
    return np.linalg.lstsq(features(area, rise), np.log(volume), rcond=None)[0]


def held_out_errors(area, rise, volume, folds: int = 10) -> np.ndarray:
    """log(estimate / measured) for each loch, from a fit that did not see it."""
    x, y = features(area, rise), np.log(volume)
    order = np.random.default_rng(1).permutation(len(y))
    errors = np.empty(len(y))
    for fold in range(folds):
        test = order[fold::folds]
        train = np.setdiff1d(order, test)
        errors[test] = x[test] @ np.linalg.lstsq(x[train], y[train], rcond=None)[0] - y[test]
    return errors


def accuracy(errors) -> dict:
    """Errors as factors. `low` and `high` turn an estimate into the range that held 8 lochs in 10."""
    low, high = np.exp(-np.quantile(errors, [0.9, 0.1]))
    return {"lochs": len(errors), "typical_factor": round(float(np.exp(np.median(np.abs(errors)))), 2),
            "within_double_or_half": round(float(np.mean(np.abs(errors) < math.log(2))), 2),
            "low": round(float(low), 2), "high": round(float(high), 2)}
