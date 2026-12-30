# UK fire risk by small area

`data-pipeline/uk_risk/` predicts next year's fires for every small area and writes them as static files. The reasons are in [ADR-009](decisions/ADR-009-uk-area-risk-model.md). It covers all four nations:

| Nation | Areas | Learned from | Trust |
|---|---|---|---|
| England | 33,755 LSOAs (2021) | Its own fires, to 2025/26 | Tested on six years of its own fires |
| Scotland | 6,972 data zones (2011) | Its own fires, to 2024/25 | Tested on five years of its own fires, two years ahead |
| Wales | 1,917 LSOAs (2021) | England's fires | Tested on English fire services it had not seen; yearly totals of home fires agree with the real ones |
| Northern Ireland | 850 super data zones (2021) | England's fires | As Wales for homes. Commercial buildings are the weakest numbers here: the only business data is food premises |

Wales and Northern Ireland publish no fires by small area, so a mistake inside a council there would not be noticed. The page says so (`rests_on` in the manifest).

## What the numbers mean
- **Expected:** fires a year in that area. 0.8 home fires means about four in five years.
- **Low, high:** nine years in ten should fall within.
- **Score:** 0 to 100, the area's rank in its nation by expected fires. 90 and over is the riskiest tenth. It counts fires, not fires for each home: an area with many homes can rank high while each home there is safer than average (94 of England's 3,376 areas in the top tenth).
- **Commercial building fires** are fires in buildings other than homes. In England, Wales and Northern Ireland that is without sheds and garages, farms, prisons, hospitals, hostels, halls and other places where people live. Scotland's figures do not separate those, so its numbers include them (`what` in the manifest).

A score says where fires are more likely. It never says that a building will burn, and says nothing about a household.

## How it works
In England:
1. For each area the model knows: people, homes, seven kinds of deprivation, how built up it is, kinds of house, and the number and value of business premises. For homes it adds the census (who lives there, flats, shared homes, heating); for commercial buildings, jobs by kind of business.
2. It learns one curve per input from all fires so far: how much more often places like this one burn.
3. It moves the result towards the record of the fire service, the council and the area itself, further the more fires that record holds.
4. The home score is then corrected by what other incidents (false alarms, rubbish fires, calls to get into a home) in the area and its eight neighbours said about the misses of earlier forecasts.

Scotland works the same way on its own inputs, without step 4. For Wales and Northern Ireland, steps 1 and 2 use only inputs that exist on both sides, per household or per person, and there is no local record for step 3. An input beyond the range of 98% of English areas is read at the edge of that range.

## How good it is
**England.** Each year predicted from earlier years only. The share of all fires that fell in the riskiest tenth of areas:

| | 2021/22 | 2022/23 | 2023/24 | 2024/25 | 2025/26 | Past fires alone, 2025/26 |
|---|---|---|---|---|---|---|
| Home fires, inputs published before the year | 23.9% | 24.0% | 23.7% | 23.5% | 22.9% | 21.7% |
| Commercial building fires, inputs published before the year | 45.0% | 44.4% | 45.6% | 45.5% | 45.7% | 43.6% |

A tenth of areas picked at random would hold 10%. With made-up fires, knowing the true risk of every area caught 30% of home fires and the model 29%, so most of the rest is chance.

**Scotland.** Two years ahead, because the newest figures are a year behind:

| | 2020/21 | 2021/22 | 2022/23 | 2023/24 | 2024/25 | Past fires alone, 2024/25 |
|---|---|---|---|---|---|---|
| Home fires | 29.6% | 27.7% | 28.1% | 29.1% | 30.3% | 29.0% |
| Fires in other buildings | 39.9% | 42.5% | 45.1% | 45.5% | 44.2% | 43.7% |

For other buildings, past fires alone were level with the model in 2020/21 (40.0%).

**Wales and Northern Ireland.** Tested by hiding whole English fire services from the model, a fifth of them at a time, and predicting them for 2025/26:

| | Model | Those services' own past fires |
|---|---|---|
| Wales, home fires | 22.1% | 21.7% |
| Wales, commercial building fires | 44.1% | 43.6% |
| Northern Ireland, home fires | 21.7% | 21.7% |
| Northern Ireland, commercial building fires | 41.2% | 43.6% |

Expected home fires against the real count: Wales 1,380 against 1,420 (2025/26); Northern Ireland 819 against 807 (August 2024 to July 2025). The widest miss for one place is Mid and East Antrim, 53 against 78.

Known limits: deprivation is from the 2025 index for the release (the checks above use the 2019 index); the quietest areas' commercial fires are overestimated; the model follows sudden change slowly; an area where a fire service does not record visits or prevention work looks the same as one without them.

## Checks
```bash
bash data-pipeline/uk_risk/run_checks.sh          # or name the parts to run
```
They need the five `.npz` files of `data-pipeline/raw/uk_risk/`. Behind a proxy, `CA_FILE=<path>` adds its certificate. Thirteen containers without a network, about seven minutes, four of them for London's buildings, which need about 3 GB of memory each, and one for the learning loop. They check that:
- scrambling the predicted year and everything after it changes nothing, and that the same test catches a model that peeks;
- with only data published before each year, England's model beats past fires in all six years, for both kinds;
- Scotland's model explains more than past fires in all five years and never reads the two years not yet known;
- the model lent to Wales and Northern Ireland holds up in English fire services it never saw, and its totals agree with the published ones;
- in made-up fires with a known cause it finds the planted effect, ignores noise, and finds nothing where nothing was planted;
- when risk trebles somewhere, forecasts move towards it every year, and more years of learning always help;
- the published files can be rebuilt from the inputs.

Small versions of these run in CI (`backend/tests/test_uk_risk.py`), with checks of every committed file.

## Make a release
```bash
python -m pip install -r requirements.txt -r data-pipeline/uk_risk/requirements.txt
cd data-pipeline
python -m uk_risk.fetch                                  # public files, pinned by hash (190 MB, a few minutes)
python -m uk_risk.england                                # inputs for each nation
python -m uk_risk.scotland
python -m uk_risk.borrowed                               # Wales and Northern Ireland
python -m uk_risk.release 2026-27.1 --date 2026-12-28    # writes the files, refuses to change an old release
python -m uk_risk.council_outlines                       # only when the area outlines have changed
bash uk_risk/run_checks.sh                               # all must pass before the files are committed
```

The manifest names the hash of the model's code. Release 2026-27.1 was made with the code of commit `210da7b`. Since then only comments have gone from `england.py`, `scotland.py` and `borrowed.py`: the parsed code is the same, the hash is not.

## Files
Under `frontend/fire_website/public/data/uk-risk/`:

| File | Holds |
|---|---|
| `current.json` | The release in use. Written last |
| `<release>/manifest.json` | Per nation: kind of area, what the numbers rest on, accuracy. Also the year and the hash of every source and file |
| `<release>/<nation>/councils.json` | One row per council: name, box, totals. Load this first |
| `<release>/<nation>/<council>.json` | `columns` and `rows` for the council's areas |
| `<release>/<nation>/areas.csv` | Every area. This is the forecast that is marked when the year's fires are published |
| `shapes-1/<nation>/<council>.json` | Outlines (GeoJSON, `id` is the area code), in the same order as the rows |
| `history-1/<nation>/<council>.json` | The fires really counted: `years`, and for each area its home fires and its fires in other buildings, one number a year. England from 2017/18, Scotland from 2009/10, made by `python -m uk_risk.history`. The same counts the model learns from |
| `shapes-1/councils.json` | One simplified outline per council (`id` is its code), for the map from high up |

Nations are `england`, `scotland`, `wales`, `northern_ireland`. Columns are `area`, `name`, then `score`, `expected`, `low` and `high` for `homes_` and `buildings_`.

## Single buildings in London
London is the only place whose fires are published to the metre, so only there can a single building get a level ([ADR-010](decisions/ADR-010-london-building-risk.md)). A small neural network, trained on the last five years, gives each of 1.6 million buildings a chance of a fire. Homes are left out.

| Level | Buildings | Had a fire in a year, 2023/24 to 2025/26 | Share of all fires |
|---|---|---|---|
| 3, highest | 1,585 | about 1 in 13 | 13 to 14% |
| 2, high | 14,274 | about 1 in 45 | 30 to 31% |
| 1, raised | 63,436 | about 1 in 174 | 32 to 37% |
| not listed | 1,506,616 | about 1 in 6,900 | 18 to 23% |

Of the 705 fires from April to 30 October 2026, which came after everything the model learned from, 47% were in the top two levels.

```bash
cd data-pipeline
python -m uk_risk.london                                        # needs england.npz; about four minutes
python -m uk_risk.release_london 2026-27.1 --date 2026-12-28    # about two minutes
bash uk_risk/run_checks.sh london_past london_leak london_made_up london_release
```

Both sources replace their files (London monthly, Overture after about two months), so keep `raw/uk_risk/london*.npz` with each release: their hashes are in the manifest. The release was made with the model code of commit `c1b6bc3`. Since then only comments have changed.

Files are under `frontend/fire_website/public/data/uk-risk-buildings/`: `current.json`, `<release>/manifest.json` (what a level means, test results, credit, licence), `<release>/london/councils.json` and `<release>/london/<borough>.json`, GeoJSON outlines with `level` and, where the map knows it, `height` in metres.

Two limits for anyone who shows these files:
- **Heights are rough.** They come from Overture Maps. Against laser heights in Glasgow, blocks of 20 m or more were typically 7 m too low. Use them to draw a building, never to say that it is a high-rise.
- **A level is not a promise of better inspections.** In a randomised trial in [Washington DC](https://thelabprojects.dc.gov/fire-risk-prediction), lists of the riskiest buildings did not lead inspectors to find more violations than usual.

## The learning loop
Every release trains the model again on the newest fires. Changing the model itself takes more ([ADR-011](decisions/ADR-011-learning-loop.md)): a rival has to forecast before the fires are known, win three years in a row, by a clear margin, and get the owner's yes. The forecasts for 2026/27 are written down in `data-pipeline/uk_risk/ledger.json`.

```bash
cd data-pipeline
python -m uk_risk.learn status
python -m uk_risk.learn score london_buildings FORECAST.npz    # when the year's fires are out and the inputs are rebuilt
python -m uk_risk.learn next london_buildings                  # then freeze the next forecasts
python -m uk_risk.learn switch london_buildings --owner-says yes
```

`uk_risk/rules/` holds the rules, checked with TLA+ and Lean, and how the code is compared with them.

## Shop points
A reader can add -5 to +5 points for vape shops, phone shops, shopping centres and firework sellers, starting at +2. It is their adjustment, shown apart from the model's score: "62 = model 57 + your points 5". The rule is in `uk_risk/points.py` and proved in `uk_risk/rules/Points.lean`: at most three shops of a type count, all points together move a score by at most 15, and the result stays in 0 to 100. In tests, 2 points a type made forecasts neither better nor worse, and 5 slightly worse.

Two sets of files beside the releases, made by `python -m uk_risk.points` and `python -m uk_risk.counts`:

| File under `public/data/uk-risk/` | Holds |
|---|---|
| `shops-1/types.json` | The types, first points, limits and what was found about each |
| `shops-1/<nation>/<council>.json` | `{area: [shops per type]}`, only areas that have any |
| `counts-1/<nation>/<council>.json` | `{area: [people, homes]}` |

A program that shows points must give the answers in `uk_risk/rules/points-examples.json`. The map does, and applies them to the commercial score only ([guide](CITY3D.md#the-view)).

## Sources
Under the Open Government Licence v3 unless a line says otherwise; the page must credit them.

- Fires: Ministry of Housing, Communities and Local Government, [incident level datasets](https://www.gov.uk/government/statistical-data-sets/fire-statistics-incident-level-datasets)
- [English indices of deprivation 2025](https://www.gov.uk/government/statistics/english-indices-of-deprivation-2025) and [2019](https://www.gov.uk/government/statistics/english-indices-of-deprivation-2019)
- Valuation Office Agency, [council tax stock of properties 2026](https://www.gov.uk/government/statistics/council-tax-stock-of-properties-2026) and [business premises 2026](https://www.gov.uk/government/statistics/non-domestic-rating-stock-of-properties-march-2026)
- Scotland: [Scottish Index of Multiple Deprivation 2020](https://www.gov.scot/collections/scottish-index-of-multiple-deprivation-2020/) and data zone outlines, Scottish Government; fires, Scottish Fire and Rescue Service
- Northern Ireland: super data zone outlines and census, NISRA
- Deprivation on one scale for England and Wales: mySociety, [composite UK index](https://pages.mysociety.org/composite_uk_imd/), CC BY 4.0
- Food hygiene ratings, Food Standards Agency
- London's buildings: London Fire Brigade, [incident records](https://data.london.gov.uk/dataset/london-fire-brigade-incident-records-em8xy/); outlines and businesses from [Overture Maps](https://overturemaps.org/), December 2026, © OpenStreetMap contributors (Open Database License)
- Office for National Statistics: outlines, census and jobs (see `data-pipeline/uk_risk/snapshots/README.md`). Contains OS data © Crown copyright and database right 2026
