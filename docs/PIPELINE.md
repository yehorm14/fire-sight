# Data pipeline

`data-pipeline/run_model.py` scores each Glasgow DataZone from five SIMD 2020 indicators (area deprivation decile, overcrowding, comparative illness factor, no central heating, crime rate) with fixed weights. It also fits a recency-weighted linear trend to yearly SFRS dwelling-fire counts for the 23 wards in `backend/data/glasgow_wards.geojson` and projects each of the first three financial years after the last observation. Each projection estimates one financial year's dwelling-fire count. The [current release](#glasgow-ward-forecast-release) covers FY2026/27–FY2028/29. `notebook.ipynb` contains exploratory sample half-year logic and writes only to `build/exploratory/`.

The processed output is committed in `data-pipeline/output/`, so the API runs without the raw data. The full raw downloads stay outside git. A compact official ward observation snapshot supports offline regeneration and evaluation.

## Regenerate the output

Install the pinned pipeline dependencies, then fetch the raw inputs and run the pipeline. The downloader reuses SIMD files in `data-pipeline/raw/` if their SHA-256 digests match the pins below. It verifies new downloads before installing them atomically and exits non-zero if a required download fails. The model checks the same digests before reading the inputs.

```bash
python -m pip install -r data-pipeline/requirements.txt
python data-pipeline/download_datasets.py
python data-pipeline/run_model.py
python backend/data_contract.py --write-manifest
```

The downloader fetches the [SIMD 2020v2 population-weighted deciles](https://www.opendata.nhs.scot/dataset/scottish-index-of-multiple-deprivation/resource/acade396-8430-4b34-895a-b3e757fa346e) as `raw/simd2020.csv` and the [SIMD 2020v2 indicators](https://www.gov.scot/publications/scottish-index-of-multiple-deprivation-2020v2-indicator-data/) as `raw/simd2020_indicators.xlsx`. The population-weighted deciles are the ones used for the original score. `--boundaries` also downloads DataZone boundaries and needs GeoPandas. Use `--legacy-fire-csv` to fetch the historical fire-statistics CSV. The model uses the committed ward observation panel.

To rebuild just the DataZone scores and refresh the manifest:

```bash
python data-pipeline/download_datasets.py
python data-pipeline/run_model.py --zones-only
python backend/data_contract.py --write-manifest
```

To regenerate the ward projection CSV and update the output manifest without downloads:

```bash
python data-pipeline/ward_forecasts.py
python backend/data_contract.py --write-manifest
```

Both pipeline commands use the same digest-pinned observation panel and model. `--fire-csv PATH` accepts another copy of that pinned panel. Each ward must cover the same consecutive financial years, with one observation per year.

Run `python data-pipeline/evaluate_candidate_forecasts.py` to reproduce the [release model comparison](CANDIDATE_FORECAST_EVALUATION.md). Run `python data-pipeline/evaluate_ward_forecasts.py` for the historical direct-series comparison against last-value and three-year mean baselines. See the [forecast evaluation](FORECAST_EVALUATION.md) for the source audit, out-of-sample errors and residual range coverage.

## Glasgow ward forecast release

The [26 November 2026 release definition](../data-pipeline/reference/ward_forecast_release.json) pins the observation panel, evaluation and WD24 map boundaries. It refits the recency-weighted linear trend on 17 financial years of SFRS-attended dwelling-fire observations from FY2009/10 through FY2025/26. NumPy applies the recency weights to residuals before squaring, so the final observation has `e²` times the squared-error weight of the first. The [best-fit series](BEST_FIT_WARD_SERIES.md) assigns each whole 2022 DataZone to a published electoral ward. A DataZone that spans wards can contribute fires to a different ward than a location-level assignment would.

The [candidate evaluation](CANDIDATE_FORECAST_EVALUATION.md) retained the weighted trend because the pooled Poisson model's prediction intervals could not pass the coverage gate. Intervals are withheld: lead 1 failed calibration (over-coverage), and leads 2–3 cannot be evaluated until FY2026/27 and FY2028/29 observations exist. The same states apply to the weighted trend. The pooled model's city bias, averaged across all scored origins, stayed within the 10% limit; at the single 2022/23 origin it had exceeded the limit at lead two. The release therefore provides point estimates for FY2026/27, FY2027/28 and FY2028/29 with `withheld_after_evaluation` and paired null bounds. The [housing audit](HOUSING_EXPOSURE_AUDIT.md) supported retaining the counts-only model. The assessment used revised historical data, so its errors describe retrospective performance.

## Review regenerated data

`data-pipeline/output/manifest.json` records the sources, financial-year range and a SHA-256 for each committed CSV. CI runs `python backend/data_contract.py` (and the same checks inside pytest), so no download is needed. It checks required columns, one forecast per ward in `glasgow_wards.geojson`, annual financial-year labels, compatible interval metadata, pinned provenance and CSV hashes. Pytest also regenerates the published ward CSV byte for byte.

When upstream inputs change:

1. Run the regeneration steps above.
2. `python backend/data_contract.py --write-manifest` (refuses to write if the contract fails).
3. Review the `git diff` of both CSVs and the manifest (ward counts, projected years, large forecast moves) and update test expectations that name specific years or counts.

## DataZone score version 2

The Scottish Government defines the Comparative Illness Factor (CIF) as an age- and sex-standardised ratio of observed to expected benefit claims. Version 2 stores the workbook's value on its published scale as `cif_ratio`. It removes the previous division by population. The existing percentile clipping, component weights and rounding still apply. Suppressed or missing measurements are omitted and the available weights are rescaled. `n_score_components` gives the number of inputs used for each zone. [SIMD technical notes, page 31](https://www.gov.scot/publications/simd-2020-technical-notes/)

`score_contributions` records each component's measured share of the score in points out of 100: weight × normalised value ÷ (sum of the available weights) × 100, rounded to 0.1. The contributions add up to the unrounded score. Components with no value or zero points are omitted. `drivers` lists the names of the three largest, using neutral component names (Area deprivation, Housing overcrowding, Comparative illness factor, No central heating, Crime rate). A listed component adds points to the score; it is not a finding that the area is high on that indicator, and the score is not evidence that changing it would change fire risk. `backend/data_contract.py` checks that the drivers match the contributions and that the contributions add up to the score within 1 point.

The exported `crime_rate_norm` is the Glasgow DataZone crime-rate component used in the score, clipped at the 2nd and 98th percentiles and scaled to [0, 1]. Missing or non-finite rates produce a blank component.

The version 2 inputs used for the checked-in CSV had these SHA-256 hashes:

| Input | SHA-256 |
| --- | --- |
| `simd2020.csv` | `686bc9aa38b61891f701e10d8a3970397c7be7f3819798dc43584ae42cb3a391` |
| `simd2020_indicators.xlsx` | `a90b4078e1af13cf48d540f324defaa01effb9043af3ed2cb3d2f11eefc3e365` |

The change preserves all 746 zone IDs, 746 deprivation deciles and all other source components. Three zones have a suppressed CIF value. In total, 738 scores use five components and eight use three or four. Ward forecast values are byte-for-byte identical to the baseline.

Compared with [the version 1 artifact](https://github.com/yehorm14/fire-sight/blob/f33336b2e4c0b0ca6d853d973dd838941ffbb6ad/data-pipeline/output/glasgowzones.csv), 601 of 746 scores and 717 ranks changed. Changes range from −9 to +12 points. Ranks use the same competition ranking for ties. At the cutoff of rank 10 or better, seven zones remain, four leave and three enter.

| Example zone | Score before → after | Rank before → after |
| --- | --- | --- |
| `S01010048` (largest rise) | 51 → 63 | 266 → 99 |
| `S01010130` (largest fall) | 57 → 50 | 147 → 324 |

The 0–100 score is a heuristic vulnerability composite whose weights have yet to be validated against fire incidents. The rank changes describe sensitivity to the corrected CIF input.

## Ward forecast CSV migration

| Legacy column | Annual replacement |
| --- | --- |
| `history_6mo` | `history_annual` (up to six annual counts) |
| `forecast_6mo` | `forecast_1yr` |
| `forecast_12mo` | `forecast_2yr` |
| `forecast_18mo` | `forecast_3yr` |
| `forecast_lower`, `forecast_upper` | `forecast_lower_1yr`, `forecast_upper_1yr` |

The current CSV includes each projected financial year, the first and last observed financial years, and per-year bound columns left blank under the declared interval status. The API can also read the previous CSV with its annual counts and saved first-step bounds. See the [API migration notes](../backend/README.md#ward-projections).

## Ward vulnerability lookup

The committed [Glasgow lookup](../data-pipeline/reference/datazone_ward_lookup.csv) uses the Scottish Government's [SIMD 2020v2 Data Zone Lookup workbook](https://www.gov.scot/publications/scottish-index-of-multiple-deprivation-2020v2-data-zone-look-up/), updated January 2025. The workbook is available under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). Contains public sector information licensed under the Open Government Licence v3.0.

The generator pins the workbook SHA-256 (`0a64937af60fb339a1be85cd2f65b6a3d410a38dc5b6c7f25a72ba2d7060a03e`), extracts `DZ` and `MMWcode` for Glasgow City, and verifies exact coverage of all 746 modeled 2011 DataZones and the codes and names of all 23 [ONS May 2024 ward boundaries](https://www.data.gov.uk/dataset/faf874fd-aee8-4ca0-a4a9-4c8885ba3e82/wards-may-2024-boundaries-uk-bgc) used by the app.

```bash
python data-pipeline/build_ward_lookup.py '/path/to/SIMD 2020v2 - datazone lookup - updated 2025.xlsx'
```

Each DataZone is assigned to one ward by the published lookup. The ward explorer uses the workbook’s `DZname` field with the stable 2011 DataZone code. The ward vulnerability score is the population-weighted mean of its assigned DataZone scores, with an unweighted mean when the ward has no positive population weights. Ward score contributions use the same weights: each component's ward contribution is the weighted mean of its DataZones' contributions, counting a DataZone without that component as zero points. The ward's drivers are its three largest contributions. The API reports unmatched zones and wards without scored zones at startup. The lookup's SHA-256, row count and vintages are pinned in `data-pipeline/output/manifest.json` (`ward_lookup`); after an approved lookup update, refresh them with `python backend/data_contract.py --write-manifest`.

The UI displays an absolute 0–100 ward score with a fixed five-step colour scale clipped to 20–60.
The breakpoints are 28, 36, 44 and 52, and scores outside the displayed range share its end colours.
The model score and the DataZone High threshold of 75/100 are preserved. Ward results also report
how many mapped, scored DataZones meet that threshold. This count treats each scored DataZone
equally, including DataZones with zero population weight.

## Housing evidence

The [housing exposure audit](HOUSING_EXPOSURE_AUDIT.md) matches observed counts to dwelling stock, checks when each release was available, and records why the exploratory findings stay outside production forecasts.

## Reproducible outputs and run checks

Pipeline scripts write UTF-8 CSV with LF line endings on every operating system, and `.gitattributes` keeps CSV, JSON and GeoJSON files LF on checkout, so the manifest hashes hold on Windows as well. Writers replace their output atomically. `run_model.py` refuses to write anything unless the scored output covers 746 DataZones, each with a score, population and housing indicators, and at least three of the five score components. A DataZone without a row in the indicators workbook is an error, not a silent blank. `backend/data_contract.py` enforces the same coverage on the committed CSV.

`trend_pct` is blank in the ward CSV (null in the API) when the latest annual count is zero, because a percentage change from zero is undefined. Downloads stream with size limits and only follow redirects that stay on HTTPS and on the publishers' hosts. Boundary archives are extracted into a fresh temporary directory, with the size limit counted on the bytes actually decompressed and any member path that would leave that directory refused. No SHA-256 is recorded for the boundary archive yet: an unpinned run logs the digest it saw, and setting `DATAZONE_BOUNDARIES_SHA256` (or the constant of the same name in `download_datasets.py`) makes the downloader refuse any other archive. Scripts log progress at INFO; pass `-v` for debug detail.

## Limitations

- The "Mock" source, the premises overlay and the event markers are illustrative sample data.
- The recency-weighted linear trend uses annual dwelling-fire counts. Its inputs omit weather, seasonality and planned development.
- Risk weights are chosen by hand and not validated against incident outcomes.
- If a ward has no scored DataZones available, the API may report a labelled SIMD-decile proxy. In model mode, sample population, planning and incident-history properties are excluded.
- Census 2022 and EPC data were planned but are not used.
