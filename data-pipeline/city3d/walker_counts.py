"""Fit people_flow.py's SHOPPERS to the city's street cameras, and test the walkers on cameras kept out.

    PINS='-p 3.13 --no-project --with-requirements data-pipeline/city3d/moving-requirements.txt'
    uv run $PINS data-pipeline/city3d/walker_counts.py [--cache DIR] [--fetch]

The University of Glasgow counts the pedestrians in a picture from each camera every half an hour. A camera says who is
in view, not who passes, and how far it sees is not known. So walkers = seen x those the census gives within VIEW_M +
shoppers x the shops there, with one `seen` for all cameras and one number of shoppers for each hour and kind of day.
Cameras within SPOT_M of each other are one spot. The counts are open data without a named licence, so the page and the
repository carry only what is fitted here, never a count.
"""

import argparse
import json
import urllib.request
from collections import defaultdict
from datetime import date, datetime, timedelta
from pathlib import Path

import numpy as np
import pandas as pd
import people_flow as flow
import shapely
from moving_streets import CACHE, metres

API = "https://cctv-api.csgtechnical.com"
COUNTS = "street_camera_counts_2025-11.json"
FIRST, DAYS = date(2025, 11, 10), 14
FEWEST_PICTURES = 300
VIEW_M, SPOT_M = 40, 150
DAYTIME = slice(7, 20)
FOLDS = 5
TINY = 1e-3


def fetch(path):
    """Two ordinary weeks in term time, as [camera, weekend, hour, pedestrians] for each picture from a working camera."""
    def ask(url):
        with urllib.request.urlopen(url, timeout=60) as answer:
            return json.load(answer)

    pictures = []
    for day in (FIRST + timedelta(days=index) for index in range(DAYS)):
        url = f"{API}/yolo/records/?date_after={day}&date_before={day}&page_size=1000"
        while url:
            page = ask(url)
            for row in page["results"]:
                if str(row["camera_ok"]) == "True":
                    taken = datetime.fromisoformat(row["timestamp"])
                    pictures.append([row["camera_pk"], int(taken.weekday() > 4), taken.hour, row["pedestrians"]])
            url = page["next"]
    cameras = {row["id"]: [row["longitude"], row["latitude"]] for row in ask(f"{API}/general/cameras/")}
    path.write_text(json.dumps({"cameras": cameras, "pictures": pictures}), encoding="utf-8")


def read_spots(path):
    """Where each spot is, and its mean count for each kind of day and hour."""
    data = json.loads(path.read_text(encoding="utf-8"))
    found = defaultdict(list)
    for camera, weekend, hour, people in data["pictures"]:
        found[camera, weekend, hour].append(people)
    cameras = [camera for camera in sorted({key[0] for key in found}) if sum(len(found[camera, 0, hour]) for hour in range(24)) > FEWEST_PICTURES]
    seen = np.array([[[np.mean(found[camera, day, hour] or [0]) for hour in range(24)] for day in (0, 1)] for camera in cameras])
    places = metres(np.array([data["cameras"][str(camera)] for camera in cameras]))
    left, spots = list(range(len(cameras))), []
    while left:
        spot = [index for index in left if np.hypot(*(places[index] - places[left[0]])) < SPOT_M]
        spots.append(spot)
        left = [index for index in left if index not in spot]
    return np.array([places[spot].mean(0) for spot in spots]), np.array([seen[spot].mean(0) for spot in spots]), len(cameras)


def fit(census, shops, seen):
    """The share of the census walkers that a camera sees, and the shoppers for each shop in the same measure."""
    shops, best = shops[:, None, None], None
    for share in np.geomspace(0.03, 4, 60):
        shoppers = np.full(seen.shape[1:], 0.01)
        for _ in range(25):
            weight = shops / (share * census + shoppers * shops + TINY)
            shoppers = np.maximum((weight * (seen - share * census)).sum(0) / (weight * shops).sum(0), 0)
        miss = np.sum((np.sqrt(seen) - np.sqrt(share * census + shoppers * shops)) ** 2)
        if best is None or miss < best[0]:
            best = miss, share, shoppers
    return best[1:]


def score(walkers, seen):
    """How well the order of the spots is met, and how many times out the middle spot is, by day on weekdays."""
    ours, theirs = (values[:, 0, DAYTIME].mean(1) for values in (walkers, seen))
    ranks = [pd.Series(values).rank() for values in (ours, theirs)]
    return np.corrcoef(*ranks)[0, 1], np.exp(np.median(np.abs(np.log((ours + 0.1) / (theirs + 0.1)))))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--cache", type=Path, default=CACHE, help="where the pinned inputs are (default: %(default)s)")
    parser.add_argument("--fetch", action="store_true", help="ask the cameras' service for the counts first")
    args = parser.parse_args()
    if args.fetch:
        fetch(args.cache / COUNTS)
    places, seen, cameras = read_spots(args.cache / COUNTS)
    pieces, walking, out, _ = flow.read_city(args.cache)
    lines = np.array([piece["line"] for piece in pieces])
    near = np.array([shapely.length(shapely.intersection(lines, shapely.Point(place).buffer(VIEW_M))) for place in places])
    night, day, shops = (near @ np.array([piece[name] for piece in pieces]) for name in ("night", "day", "shops"))
    rates = [np.array([share[name] for name in ("weekday", "weekend")]) for share in (walking, out)]
    census = rates[0] * (night[:, None, None] * (1 - rates[1]) + day[:, None, None] * rates[1])
    fold = np.random.default_rng(0).permutation(len(places)) % FOLDS
    before, after = np.zeros_like(seen), np.zeros_like(seen)
    for number in range(FOLDS):
        kept, out_of_it = fold != number, fold == number
        share, shoppers = fit(census[kept], shops[kept], seen[kept])
        before[out_of_it] = census[out_of_it] * seen[kept].sum() / census[kept].sum()
        after[out_of_it] = share * census[out_of_it] + shoppers * shops[out_of_it, None, None]
    print(f"{cameras} cameras at {len(places)} spots")
    for name, walkers in (("census alone", before), ("with shoppers, on spots kept out", after)):
        rank, times = score(walkers, seen)
        print(f"{name}: rank correlation {rank:.2f}, the middle spot is {times:.1f} times out")
        for index, kind in enumerate(("weekday", "weekend")):
            hours = walkers[:, index].sum(0)
            print(f"  {kind}: 08:00 is {hours[8] / hours.sum():.1%} of the day ({seen[:, index, 8].sum() / seen[:, index].sum():.1%} on camera)")
        print(f"  a day of the weekend is {walkers[:, 1].sum() / walkers[:, 0].sum():.2f} of a weekday ({seen[:, 1].sum() / seen[:, 0].sum():.2f} on camera)")
    share, shoppers = fit(census, shops, seen)
    ratio = shoppers / share
    ratio = (np.roll(ratio, 1, 1) + 2 * ratio + np.roll(ratio, -1, 1)) / 4
    for name, hours in zip(("weekday", "weekend"), ratio):
        print(f"{name}: {[round(float(value), 2) for value in hours]}")


if __name__ == "__main__":
    main()
