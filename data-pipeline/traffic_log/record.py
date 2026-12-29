"""Keep the traffic readings of Glasgow City Council, whose open feed only holds the current ones.

    python data-pipeline/traffic_log/record.py save     add the current readings to today's file
    python data-pipeline/traffic_log/record.py check    say how much was caught, and fail if yesterday is half empty
    python data-pipeline/traffic_log/record.py try      ask the council once and save nothing

GitHub runs it (.github/workflows/traffic-recorder.yml), so it needs only the standard library
and the `gh` command. The files are attached to a GitHub release. See docs/TRAFFIC_LOG.md.
"""

import argparse
import csv
import gzip
import io
import json
import re
import subprocess
import sys
import tempfile
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

FEED = "https://api.glasgow.gov.uk/traffic/v1/movement/now"
RELEASE = "traffic-readings"
COLUMNS = ("read_at", "time", "detector", "flow", "concentration")
MOST_BYTES = 8_000_000
MOST_VEHICLES = 100_000
QUARTERS_A_DAY = 96

DETECTOR = re.compile(r"[A-Z0-9_]{1,20}")
TIME = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z?")
FILE = re.compile(r"glasgow-(?P<day>\d{4}-\d{2}-\d{2})-until-\d{4}-with-(?P<quarters>\d{2})\.csv\.gz")

NOTES = """Readings of Glasgow's traffic detectors, saved about every 15 minutes. One file per day (UTC).

This is raw data. Many detectors are dead and always say 0. What the columns mean and how to use them: docs/TRAFFIC_LOG.md in this repository.

Contains public sector information licensed under the Open Government Licence v3.0. Source: Glasgow City Council."""


class Problem(Exception):
    """Something outside this program went wrong. The next run may well succeed."""


def ask_council():
    request = urllib.request.Request(FEED, headers={"User-Agent": "open-data-recorder/1.0", "Accept": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=60) as answer:
            body = answer.read(MOST_BYTES + 1)
    except OSError as error:
        raise Problem(f"the council's feed did not answer: {error}") from error
    if len(body) > MOST_BYTES:
        raise Problem("the council's feed sent far more than usual")
    return body


def _number(measurements, kind):
    """The value as text, or None. True counts as a number in Python, and is not one here."""
    try:
        value = measurements[kind][0]["value"]
    except (KeyError, IndexError, TypeError):
        return None
    if type(value) not in (int, float) or not 0 <= value <= MOST_VEHICLES:
        return None
    return f"{value:g}" if isinstance(value, float) else str(value)


def parse(body, now):
    """The usable readings as rows. `now` is our clock, because the feed does not say which clock its times are on."""
    try:
        readings = json.loads(body)
    except (ValueError, RecursionError) as error:
        raise Problem("the council's feed is not JSON") from error
    read_at = f"{now:%Y-%m-%dT%H:%MZ}"
    rows = []
    for reading in readings if isinstance(readings, list) else []:
        if not isinstance(reading, dict):
            continue
        detector, time = str(reading.get("groupKey", "")).upper(), str(reading.get("time", ""))
        flow = _number(reading.get("measurements"), "flow")
        if flow is not None and DETECTOR.fullmatch(detector) and TIME.fullmatch(time):
            rows.append((read_at, time, detector, flow, _number(reading["measurements"], "concentration") or ""))
    if not rows:
        raise Problem("the council's feed has no usable reading")
    return rows


def pack(rows):
    text = io.StringIO()
    writer = csv.writer(text, lineterminator="\n")
    writer.writerow(COLUMNS)
    writer.writerows(rows)
    return gzip.compress(text.getvalue().encode(), mtime=0)


def unpack(content):
    try:
        rows = [tuple(row) for row in csv.reader(io.StringIO(gzip.decompress(content).decode()))]
    except (OSError, EOFError, ValueError) as error:
        raise Problem("a saved file is damaged") from error
    if not rows or rows[0] != COLUMNS:
        raise Problem("a saved file has other columns")
    return rows[1:]


def save(shelf, body, now):
    """Join the new readings to today's. Files go only once all they hold is in the new one, so no failure loses a reading."""
    new = parse(body, now)
    day = f"{now:%Y-%m-%d}"
    joined, saved = [], []
    for name in shelf.names():
        match = FILE.fullmatch(name)
        if match and match["day"] == day:
            try:
                saved += unpack(shelf.read(name))
            except Problem as problem:
                print(f"::warning::{name} stays as it is: {problem}")
            else:
                joined.append(name)
    known = {row[1:3] for row in saved}
    fresh = [row for row in new if row[1:3] not in known]
    if not fresh:
        return "nothing new since the last run"
    rows = sorted(dict.fromkeys(saved + fresh))
    quarters = len({(row[0][:14], int(row[0][14:16]) // 15) for row in rows})
    shelf.add(f"glasgow-{day}-until-{now:%H%M}-with-{quarters:02}.csv.gz", pack(rows))
    for name in joined:
        shelf.remove(name)
    return f"{len(fresh)} readings saved, {len(rows)} today, {quarters} of {QUARTERS_A_DAY} quarter-hours"


def check(names, now):
    """Yesterday's catch and the catch so far, from the names alone."""
    caught = {}
    for match in filter(None, map(FILE.fullmatch, names)):
        caught[match["day"]] = max(caught.get(match["day"], 0), int(match["quarters"]))
    today, yesterday = f"{now:%Y-%m-%d}", f"{now - timedelta(days=1):%Y-%m-%d}"
    first = min(caught, default=None)
    if first is not None and first >= yesterday:
        return f"started on {first}, so there is no whole day to judge yet"
    count = caught.get(yesterday, 0)
    if count < QUARTERS_A_DAY / 2:
        raise Problem(f"only {count} of {QUARTERS_A_DAY} quarter-hours were caught on {yesterday}")
    whole = [quarters for day, quarters in caught.items() if first < day < today]
    days = (datetime.fromisoformat(yesterday) - datetime.fromisoformat(first)).days
    share = sum(whole) / (days * QUARTERS_A_DAY)
    return f"{yesterday}: {count} of {QUARTERS_A_DAY} quarter-hours. All whole days since {first}: {share:.1%}"


def _run(*command):
    called = " ".join(command[:3])
    try:
        done = subprocess.run(command, capture_output=True, timeout=300)
    except (OSError, subprocess.TimeoutExpired) as error:
        raise Problem(f"{called} did not finish: {error}") from error
    if done.returncode:
        raise Problem(f"{called}: {done.stderr.decode(errors='replace').strip()[:300]}")
    return done.stdout


class Release:
    """The files of one GitHub release, through the `gh` command."""

    def __init__(self, tag):
        self.tag = tag

    def _gh(self, action, *arguments):
        return _run("gh", "release", action, self.tag, *arguments)

    def names(self):
        """Asked page by page: a year has more files than one answer is sure to hold."""
        try:
            number = self._gh("view", "--json", "databaseId", "--jq", ".databaseId").decode().strip()
        except Problem as problem:
            if "release not found" not in str(problem):
                raise
            self._gh("create", "--prerelease", "--latest=false", "--title", "Traffic readings of Glasgow", "--notes", NOTES)
            return []
        path = f"repos/{{owner}}/{{repo}}/releases/{number}/assets?per_page=100"
        return _run("gh", "api", "--paginate", path, "--jq", ".[].name").decode().split()

    def read(self, name):
        return self._gh("download", "--pattern", name, "--output", "-")

    def add(self, name, content):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / name
            path.write_bytes(content)
            self._gh("upload", str(path))

    def remove(self, name):
        self._gh("delete-asset", name, "--yes")


def main(arguments=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("action", choices=("save", "check", "try"))
    parser.add_argument("--release", default=RELEASE, help="the tag of the release that holds the files")
    chosen = parser.parse_args(arguments)
    now = datetime.now(timezone.utc)
    try:
        if chosen.action == "save":
            print(save(Release(chosen.release), ask_council(), now))
        elif chosen.action == "check":
            print(check(Release(chosen.release).names(), now))
        else:
            rows = parse(ask_council(), now)
            print(f"{len(rows)} usable readings, {sum(row[3] != '0' for row in rows)} above zero, times {min(row[1] for row in rows)} to {max(row[1] for row in rows)}")
    except Problem as problem:
        if chosen.action == "save":
            print(f"::warning::{problem}")
            return 0
        print(f"::error::{problem}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
