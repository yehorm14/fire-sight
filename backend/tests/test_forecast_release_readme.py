import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RELEASE_MANIFEST = ROOT / "data-pipeline/reference/ward_forecast_release.json"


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
    target_list = targets[-1]
    if len(targets) > 1:
        target_list = f"{', '.join(targets[:-1])} and {target_list}"

    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    _, heading, remainder = readme.partition("## Current Glasgow ward forecast\n")
    assert heading, "Keep the current Glasgow ward forecast summary in the README."
    summary = remainder.split("\n## ", 1)[0].splitlines()

    assert (
        f"- SFRS best-fit ward observations cover {observation_count} financial years "
        f"from {format_financial_year(first_year)} through {format_financial_year(last_year)}."
    ) in summary, "Update the README observation years to match the ward forecast release manifest."
    assert (
        f"- Forecast targets are {target_list}."
    ) in summary, "Update the README target years to match the ward forecast release manifest."
