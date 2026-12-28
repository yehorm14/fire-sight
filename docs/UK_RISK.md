# UK fire risk by small area

`data-pipeline/uk_risk/` predicts next year's fires for every small area and writes them as static files. The reasons are in [ADR-009](decisions/ADR-009-uk-area-risk-model.md). So far: England, 33,755 areas (LSOA 2021).

## What the numbers mean
- **Expected:** fires a year in that area. 0.8 home fires means about four in five years.
- **Low, high:** nine years in ten should fall within.
- **Score:** 0 to 100, the area's rank in its nation. 90 and over is the riskiest tenth.
- **Commercial building fires** are fires in buildings other than homes, without sheds and garages, farms, prisons, hospitals, hostels, halls and other places where people live.

A score says where fires are more likely. It never says that a building will burn, and says nothing about a household.

## How it works
1. For each area the model knows: people, homes, seven kinds of deprivation, how built up it is, kinds of house, and the number and value of business premises. For homes it adds the census (who lives there, flats, shared homes, heating); for commercial buildings, jobs by kind of business.
2. It learns one curve per input from all fires so far: how much more often places like this one burn.
3. It moves the result towards the record of the fire service, the council and the area itself, further the more fires that record holds.
4. The home score is then corrected by what other incidents (false alarms, rubbish fires, calls to get into a home) in the area and its eight neighbours said about the misses of earlier forecasts.

## How good it is
Each year predicted from earlier years only. The share of all fires that fell in the riskiest tenth of areas:

| | 2021/22 | 2022/23 | 2023/24 | 2024/25 | 2025/26 | Past fires alone, 2025/26 |
|---|---|---|---|---|---|---|
| Home fires, inputs published before the year | 23.9% | 24.0% | 23.7% | 23.5% | 22.9% | 21.7% |
| Commercial building fires, inputs published before the year | 45.0% | 44.4% | 45.6% | 45.5% | 45.7% | 43.6% |

A tenth of areas picked at random would hold 10%. With made-up fires, knowing the true risk of every area caught 30% of home fires and the model 29%, so most of the rest is chance.

Known limits: deprivation is from the 2025 index for the release (the checks above use the 2019 index); the quietest areas' commercial fires are overestimated; the model follows sudden change slowly; an area where a fire service does not record visits or prevention work looks the same as one without them.

## Checks
```bash
bash data-pipeline/uk_risk/run_checks.sh
```
Six containers without a network. They check that:
- scrambling the predicted year and everything after it changes nothing, and that the same test catches a model that peeks;
- with only data published before each year, the model beats past fires in all six years, for both kinds;
- in made-up fires with a known cause it finds the planted effect, ignores noise, and finds nothing where nothing was planted;
- when risk trebles somewhere, forecasts move towards it every year, and more years of learning always help;
- the published files can be rebuilt from the inputs.

Small versions of these run in CI (`backend/tests/test_uk_risk.py`), with checks of every committed file.

## Make a release
```bash
python -m pip install -r requirements.txt -r data-pipeline/uk_risk/requirements.txt
cd data-pipeline
python -m uk_risk.fetch                                  # public files, pinned by hash (190 MB, a few minutes)
python -m uk_risk.england                                # inputs for the model
python -m uk_risk.release 2026-27.1 --date 2026-12-28    # writes the files, refuses to change an old release
bash uk_risk/run_checks.sh                               # all must pass before the files are committed
```

## Files
Under `frontend/fire_website/public/data/uk-risk/`:

| File | Holds |
|---|---|
| `current.json` | The release in use. Written last |
| `<release>/manifest.json` | Year, accuracy, hash of every source and file |
| `<release>/england/councils.json` | One row per council: name, box, totals. Load this first |
| `<release>/england/<council>.json` | `columns` and `rows` for the council's areas |
| `<release>/england/areas.csv` | Every area. This is the forecast that is marked when the year's fires are published |
| `shapes-2021/england/<council>.json` | Outlines (GeoJSON, `id` is the area code), in the same order as the rows |

## Sources
All under the Open Government Licence v3; the page must credit them.

- Fires: Ministry of Housing, Communities and Local Government, [incident level datasets](https://www.gov.uk/government/statistical-data-sets/fire-statistics-incident-level-datasets)
- [English indices of deprivation 2025](https://www.gov.uk/government/statistics/english-indices-of-deprivation-2025) and [2019](https://www.gov.uk/government/statistics/english-indices-of-deprivation-2019)
- Valuation Office Agency, [council tax stock of properties 2026](https://www.gov.uk/government/statistics/council-tax-stock-of-properties-2026) and [business premises 2026](https://www.gov.uk/government/statistics/non-domestic-rating-stock-of-properties-march-2026)
- Office for National Statistics: outlines, census and jobs (see `data-pipeline/uk_risk/snapshots/README.md`). Contains OS data © Crown copyright and database right 2026
