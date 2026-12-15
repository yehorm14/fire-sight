import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RELEASE_MANIFEST = ROOT / "data-pipeline/reference/ward_forecast_release.json"
EVALUATION = "sfrs_candidate_forecast_evaluation_fy2025_26.json"
FINANCIAL_YEAR = re.compile(r"\bFY\d{4}/\d{2}\b")


def format_financial_year(year):
    start, end = year.split("/")
    return f"FY{start}/{end[-2:]}"


def test_readme_forecast_summary_matches_release_manifest():
    release = json.loads(RELEASE_MANIFEST.read_text(encoding="utf-8"))
    source = release["observation_source"]
    first_year = source["first_financial_year"]
    last_year = source["last_financial_year"]
    observation_count = int(last_year[:4]) - int(first_year[:4]) + 1
    targets = [format_financial_year(year) for year in release["target_financial_years"]]

    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    _, heading, remainder = readme.partition("## Current Glasgow ward forecast\n")
    assert heading, "Keep the current Glasgow ward forecast summary in the README."
    summary = remainder.split("\n## ", 1)[0]
    bullets = [line for line in summary.splitlines() if line.startswith("- ")]
    assert len(bullets) == 2, "Keep separate observation and target bullets in the forecast summary."
    observations, forecast_targets = bullets

    assert FINANCIAL_YEAR.findall(observations) == [
        format_financial_year(first_year),
        format_financial_year(last_year),
    ], "Update the README observation years to match the ward forecast release manifest."
    counts = re.findall(r"\b(\d+)\s+(?:financial\s+)?years?\b", observations)
    assert counts == [str(observation_count)], "Update the README observation count to match the release manifest."
    assert FINANCIAL_YEAR.findall(forecast_targets) == targets, (
        "Update the README target years to match the ward forecast release manifest."
    )


def interval_withholding_sentence():
    """Build the interval wording from the committed evaluation, so the docs cannot drift from it."""
    report = json.loads((ROOT / "data-pipeline/reference" / EVALUATION).read_text(encoding="utf-8"))
    gate = report["promotion_decision"]["interval_gate"]
    by_lead = {model: {lead: item["status"] for lead, item in data["by_lead"].items()} for model, data in gate.items()}
    assert by_lead["weighted_trend"] == by_lead["pooled_poisson"], "Both candidate models must share the interval states."
    states = by_lead["pooled_poisson"]
    failed = [lead for lead, status in states.items() if status == "failed"]
    short = [lead for lead, status in states.items() if status == "insufficient_target_years"]
    assert (failed, short) == (["1"], ["2", "3"]), (
        "The README and PIPELINE wording says lead 1 failed and leads 2-3 cannot be evaluated; rewrite both."
    )
    assert gate["pooled_poisson"]["by_lead"]["1"]["city"]["failure"] == "over_coverage"
    needed = {
        lead: format_financial_year(gate["pooled_poisson"]["by_lead"][lead]["city"]["earliest_evaluable_target"])
        for lead in short
    }
    return (
        "Intervals are withheld: lead 1 failed calibration (over-coverage), and leads 2–3 cannot be evaluated "
        f"until {needed['2']} and {needed['3']} observations exist."
    )


def test_readme_and_pipeline_state_why_intervals_are_withheld():
    sentence = interval_withholding_sentence()
    release = json.loads(RELEASE_MANIFEST.read_text(encoding="utf-8"))
    assert release["interval_status"] == "withheld_after_evaluation"
    for name in ("README.md", "docs/PIPELINE.md"):
        text = (ROOT / name).read_text(encoding="utf-8")
        assert sentence in text, f"Update {name} to say: {sentence}"
    assert "after the empirical coverage check" not in (ROOT / "README.md").read_text(encoding="utf-8")


def test_release_manifest_pins_the_regenerated_evaluation_report():
    evaluation = json.loads(RELEASE_MANIFEST.read_text(encoding="utf-8"))["evaluation"]
    report = ROOT / "data-pipeline/reference" / evaluation["name"]
    assert hashlib.sha256(report.read_bytes()).hexdigest() == evaluation["sha256"]
