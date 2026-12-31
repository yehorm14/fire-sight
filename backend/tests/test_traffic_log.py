"""The recorder of Glasgow's traffic readings never loses a reading that it has saved."""
import gzip
import json
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "data-pipeline"))

from traffic_log import record  # noqa: E402

WORKFLOW = (ROOT / ".github/workflows/traffic-recorder.yml").read_text(encoding="utf-8")


def at(clock, day="2026-12-28"):
    return datetime.fromisoformat(f"{day}T{clock}:00").replace(tzinfo=timezone.utc)


def reading(detector="ga0601_t", flow=212, time="2026-12-28T22:55:12", concentration=0):
    return {
        "groupKey": detector,
        "time": time,
        "measurements": {"flow": [{"value": flow}], "concentration": [{"value": concentration}]},
    }


def feed(*readings):
    return json.dumps(readings).encode()


class Shelf:
    """Stands in for the GitHub release. A name in `broken` is listed but cannot be read."""

    def __init__(self):
        self.files, self.broken, self.full = {}, set(), False

    def names(self):
        return sorted(self.files)

    def read(self, name):
        if name in self.broken:
            raise record.Problem(f"{name} cannot be read")
        return self.files[name]

    def add(self, name, content):
        if self.full:
            raise record.Problem("the release takes no more files")
        assert name not in self.files, "a saved file is never written over"
        self.files[name] = content

    def remove(self, name):
        del self.files[name]


def rows_on(shelf):
    return [row for name in shelf.names() if name not in shelf.broken for row in record.unpack(shelf.files[name])]


def test_a_reading_becomes_one_row_with_our_clock_and_the_councils():
    assert record.parse(feed(reading()), at("22:58")) == [
        ("2026-12-28T22:58Z", "2026-12-28T22:55:12", "GA0601_T", "212", "0")
    ]


@pytest.mark.parametrize("bad", [
    {}, None, 7, reading(flow=-1), reading(flow=float("inf")), reading(flow="212"), reading(flow=True), reading(flow=10**7),
    reading(detector="=cmd()"), reading(detector=""), reading(time="yesterday"), reading(time="2026-12-28T22:55:12\n,x"),
])
def test_an_unusable_reading_is_left_out_and_the_others_stay(bad):
    assert [row[2] for row in record.parse(feed(bad, reading()), at("22:58"))] == ["GA0601_T"]


def test_a_missing_concentration_stays_empty():
    odd = reading()
    del odd["measurements"]["concentration"]
    assert record.parse(feed(odd), at("22:58"))[0][-1] == ""


@pytest.mark.parametrize("body", [b"<html>", b"{}", b"[]", b"\xff", feed({}), b"[" * 200_000])
def test_a_feed_without_readings_is_a_problem_and_not_a_crash(body):
    with pytest.raises(record.Problem):
        record.parse(body, at("22:58"))


def test_readings_of_one_day_are_kept_together_in_one_file():
    shelf = Shelf()
    record.save(shelf, feed(reading()), at("22:58"))
    record.save(shelf, feed(reading(time="2026-12-28T23:10:12", flow=106)), at("23:13"))
    assert shelf.names() == ["glasgow-2026-12-28-until-2313-with-02.csv.gz"]
    assert [row[3] for row in rows_on(shelf)] == ["212", "106"]


def test_a_new_day_starts_a_new_file():
    shelf = Shelf()
    record.save(shelf, feed(reading()), at("23:58"))
    record.save(shelf, feed(reading(time="2026-12-29T00:10:12")), at("00:13", "2026-12-29"))
    assert [name[8:18] for name in shelf.names()] == ["2026-12-28", "2026-12-29"]


def test_the_same_reading_is_saved_once_and_changes_nothing():
    shelf = Shelf()
    record.save(shelf, feed(reading()), at("22:58"))
    before = dict(shelf.files)
    assert "nothing new" in record.save(shelf, feed(reading()), at("23:13"))
    assert shelf.files == before


def test_two_runs_in_one_quarter_of_an_hour_count_once():
    shelf = Shelf()
    record.save(shelf, feed(reading()), at("22:46"))
    record.save(shelf, feed(reading(time="2026-12-28T22:59:12")), at("22:59"))
    assert shelf.names() == ["glasgow-2026-12-28-until-2259-with-01.csv.gz"]
    assert len(rows_on(shelf)) == 2


def test_a_failed_upload_leaves_what_was_saved():
    shelf = Shelf()
    record.save(shelf, feed(reading()), at("22:58"))
    before, shelf.full = dict(shelf.files), True
    with pytest.raises(record.Problem):
        record.save(shelf, feed(reading(time="2026-12-28T23:10:12")), at("23:13"))
    assert shelf.files == before


def test_a_file_that_cannot_be_read_is_kept_and_joined_later():
    shelf = Shelf()
    record.save(shelf, feed(reading()), at("22:13"))
    first = shelf.names()[0]
    shelf.broken = {first}
    record.save(shelf, feed(reading(time="2026-12-28T22:25:12", flow=53)), at("22:28"))
    assert first in shelf.names()
    shelf.broken = set()
    record.save(shelf, feed(reading(time="2026-12-28T22:40:12", flow=106)), at("22:43"))
    assert shelf.names() == ["glasgow-2026-12-28-until-2243-with-03.csv.gz"]
    assert [row[3] for row in rows_on(shelf)] == ["212", "53", "106"]


@pytest.mark.parametrize("content", [b"", b"not gzip", gzip.compress(b"a,b\n1,2\n"), record.pack([("a", "b", "c", "d", "e")])[:-9]])
def test_a_damaged_file_is_a_problem(content):
    with pytest.raises(record.Problem):
        record.unpack(content)


def test_files_that_are_not_ours_are_left_alone():
    shelf = Shelf()
    shelf.files["notes.txt"] = b"hello"
    record.save(shelf, feed(reading()), at("22:58"))
    assert shelf.files["notes.txt"] == b"hello"


def names(*days):
    return [f"glasgow-{day}-until-2359-with-{count:02}.csv.gz" for day, count in days]


def test_the_check_says_how_old_the_newest_reading_is_and_how_full_yesterday_was():
    said = record.check(names(("2027-01-02", 90), ("2027-01-03", 86)), at("02:58", "2027-01-04"))
    assert "2027-01-03 23:59" in said and "86 of 96" in said


@pytest.mark.parametrize("found", [names(("2027-01-02", 90), ("2027-01-03", 86)), ["notes.txt"], []])
def test_the_check_fails_when_nothing_was_saved_for_hours(found):
    with pytest.raises(record.Problem):
        record.check(found, at("03:01", "2027-01-04"))


class Loop:
    """Stands in for the runs on GitHub. Run 7 is the one that asks."""

    own = "7"

    def __init__(self, created="12:00", others=()):
        self.since, self.others, self.started = at(created), set(others), 0

    def created(self):
        return self.since

    def active(self):
        return {self.own, *self.others}

    def start(self):
        self.started += 1


def test_a_run_that_waited_starts_the_next_one():
    loop = Loop()
    record.start_next(loop, at("12:16"))
    assert loop.started == 1


def test_a_run_that_did_not_wait_is_the_last_one():
    loop = Loop()
    with pytest.raises(record.Problem, match="no timer"):
        record.start_next(loop, at("12:01"))
    assert loop.started == 0


def test_two_chains_become_one():
    loop = Loop(others={"8"})
    assert "already" in record.start_next(loop, at("12:16"))
    assert loop.started == 0


@pytest.mark.parametrize(("active", "started"), [({"8"}, 0), (set(), 1)])
def test_the_schedule_starts_the_runs_only_when_they_stopped(monkeypatch, active, started):
    loop = Loop()
    monkeypatch.setattr(loop, "active", lambda: active)
    record.keep(loop)
    assert loop.started == started


def answers(monkeypatch, *results):
    """GitHub's answers in order: text, or None for a failure. Returns what was asked."""
    asked, left = [], list(results)

    def gh(command, **_):
        asked.append(command)
        said = left.pop(0)
        return subprocess.CompletedProcess(command, int(said is None), (said or "").encode(), b"HTTP 502")

    monkeypatch.setattr(record.subprocess, "run", gh)
    monkeypatch.setattr(record.time, "sleep", lambda _: None)
    return asked


def test_reads_the_runs_from_github(monkeypatch):
    asked = answers(monkeypatch, "2027-01-04T12:00:05Z\n", "7\n8\n")
    loop = record.Loop("7")
    assert loop.created() == datetime(2027, 1, 4, 12, 0, 5, tzinfo=timezone.utc)
    assert loop.active() == {"7", "8"}
    assert asked[0][2].endswith("/actions/runs/7") and "branch=traffic-recorder" in asked[1][2]


def test_the_next_run_is_asked_for_three_times(monkeypatch):
    asked = answers(monkeypatch, None, None, "")
    record.Loop("7").start()
    assert len(asked) == 3 and asked[0][-2:] == ("--ref", "traffic-recorder")
    answers(monkeypatch, None, None, None)
    with pytest.raises(record.Problem):
        record.Loop("7").start()


def test_a_council_that_does_not_answer_is_a_warning_and_not_a_failed_run(monkeypatch, capsys):
    def silent():
        raise record.Problem("the council did not answer")

    monkeypatch.setattr(record, "ask_council", silent)
    assert record.main(["save"]) == 0
    assert "::warning::the council did not answer" in capsys.readouterr().out
    assert record.main(["try"]) == 1


@pytest.mark.parametrize("said, absent", [("release not found", True), ("HTTP 502", False)])
def test_only_a_missing_release_is_made_anew(monkeypatch, said, absent):
    asked = []

    def gh(command, **_):
        asked.append(command[2])
        failed = command[2] == "view"
        return subprocess.CompletedProcess(command, int(failed), b"", said.encode() if failed else b"")

    monkeypatch.setattr(record.subprocess, "run", gh)
    if absent:
        assert record.Release("traffic-readings").names() == []
        assert asked == ["view", "create"]
    else:
        with pytest.raises(record.Problem):
            record.Release("traffic-readings").names()
        assert asked == ["view"]


def test_only_the_saving_job_may_write_and_it_waits_on_its_own_branch():
    jobs = dict(re.findall(r"^  (\w+):\n((?:    .*\n|\n|  #.*\n)+)", WORKFLOW.split("\njobs:\n")[1], re.MULTILINE))
    assert set(jobs) == {"save", "keep", "try"}
    assert [name for name, body in jobs.items() if "contents: write" in body] == ["save"]
    assert [name for name, body in jobs.items() if "actions: write" in body] == ["save", "keep"]
    assert f"github.event_name == 'workflow_dispatch' && github.ref_name == '{record.BRANCH}'" in jobs["save"]
    assert "name: traffic-wait" in jobs["save"] and "cancel-in-progress: false" in jobs["save"]
    assert f"github.event_name != 'pull_request' && github.ref_name != '{record.BRANCH}'" in jobs["keep"]
    assert (ROOT / ".github/workflows" / record.WORKFLOW).is_file()
