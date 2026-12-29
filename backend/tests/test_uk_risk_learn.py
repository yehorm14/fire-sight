"""The learning loop and the release writer against the rules in uk_risk/rules (checked with TLA+)."""

import json
import sys
from pathlib import Path

import pytest

np = pytest.importorskip("numpy")
for package in ("scipy", "sklearn", "shapely"):
    pytest.importorskip(package)

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "data-pipeline"))

from uk_risk import learn, release  # noqa: E402
from uk_risk.fetch import sha256  # noqa: E402
from uk_risk.rules import compare  # noqa: E402


def test_the_code_takes_exactly_the_steps_of_the_checked_rules():
    assert compare.fingerprint(compare.from_code()) == compare.STEPS_SHA256


def test_the_comparison_notices_a_broken_step(monkeypatch):
    monkeypatch.setattr(learn, "WINS", 2)
    assert compare.fingerprint(compare.from_code()) != compare.STEPS_SHA256


@pytest.fixture
def track(tmp_path, monkeypatch):
    """A made-up city in which the rival is better."""
    rng = np.random.default_rng(4)
    truth, groups = rng.gamma(1, 2, 3000), np.arange(3000) // 100
    forecasts = tmp_path / "forecast.npz"
    np.savez(forecasts, old=truth * np.exp(rng.normal(0, .8, 3000)), new=truth * np.exp(rng.normal(0, .1, 3000)))
    world = {"fires": rng.poisson(truth).astype(float), "past": rng.poisson(truth[:, None], (3000, 5)), "groups": groups}
    monkeypatch.setitem(learn.TRACKS, "london_buildings", lambda period, until: tuple(world.values()))
    ledger = tmp_path / "ledger.json"
    learn.save({"london_buildings": learn.start("2026/27", "old", "new")}, ledger)

    def run(step, *more):
        code = learn.main([step, "london_buildings", *map(str, more)], ledger)
        return code, json.loads(ledger.read_text())["london_buildings"]
    return run, forecasts, world


def test_a_better_rival_goes_live_after_three_periods_and_the_owners_yes(track):
    run, forecasts, _ = track
    for won in range(1, 4):
        assert run("freeze", forecasts)[0] == 0
        assert run("freeze", forecasts)[0] == 1, "only once"
        code, state = run("score", forecasts)
        assert (code, state["wins"], state["live"]) == (0, won, "old")
        if won < 3:
            assert run("switch", "--owner-says", "yes")[0] == 1
            assert run("next")[1]["period"] == f"{2026 + won}/{27 + won}"
    assert run("switch")[0] == 1, "nobody asked the owner"
    code, state = run("switch", "--owner-says", "yes")
    assert (code, state["live"], state["previous"], state["rival"]) == (0, "new", "old", None)
    assert run("undo")[1]["live"] == "old"


def test_a_broken_file_changes_nothing(track):
    run, forecasts, world = track
    run("freeze", forecasts)
    world["fires"][world["groups"] == 3] = 0
    _, state = run("score", forecasts)
    assert (state["file"], state["wins"], state["results"], state["learned_from"]) == ("bad", 0, [], [])


def test_only_the_forecast_that_was_written_down_is_marked(track, tmp_path):
    run, forecasts, _ = track
    run("freeze", forecasts)
    other = tmp_path / "other.npz"
    np.savez(other, old=np.ones(3000), new=np.ones(3000))
    code, state = run("score", other)
    assert code == 1 and state["phase"] == "forecast"


def test_the_ledger_holds_a_valid_state_for_every_track():
    ledger = json.loads(learn.LEDGER.read_text(encoding="utf-8"))
    assert set(ledger) == set(learn.TRACKS)
    for state in ledger.values():
        assert set(learn.start("", "")) <= set(state)
        assert state["live"] in state["approved"] and state["previous"] in state["approved"]
        assert set(state["frozen"]) == {m for m in (state["live"], state["rival"]) if m}


def test_a_release_is_whole_at_every_moment(tmp_path, monkeypatch):
    """Release.tla in the real writer: whatever is on disk between two writes, current.json names a complete release."""
    moments, write = [], release.write_json

    def whole():
        pointer = tmp_path / "current.json"
        if pointer.exists():
            current = json.loads(pointer.read_text())
            manifest = tmp_path / current["release"] / "manifest.json"
            assert sha256(manifest) == current["manifest_sha256"]
            for name, pin in json.loads(manifest.read_text())["files"].items():
                assert sha256(manifest.parent / name) == pin
            moments.append(current["release"])

    def watched(path, value):
        whole()
        write(path, value)
        whole()
    monkeypatch.setattr(release, "write_json", watched)

    def fill(text):
        def files(folder):
            for name in ("a", "b"):
                release.write_json(folder / f"{name}.json", text)
            return {}
        return files
    release.publish(tmp_path, "1", fill("first"), {})
    release.publish(tmp_path, "2", fill("second"), {})
    assert moments == ["1"] * 8 + ["2"]

    def breaks(folder):
        release.write_json(folder / "a.json", "third")
        raise OSError("disk full")
    with pytest.raises(OSError):
        release.publish(tmp_path, "3", breaks, {})
    whole()
    assert moments[-1] == "2" and sorted(p.name for p in tmp_path.iterdir()) == ["1", "2", "current.json"]
    with pytest.raises(SystemExit):
        release.publish(tmp_path, "2", fill("changed"), {})
