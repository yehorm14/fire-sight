import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RELEASE_MANIFEST = ROOT / "data-pipeline/reference/ward_forecast_release.json"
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
