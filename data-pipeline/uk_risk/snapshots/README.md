# Snapshots

Rows from public tables that their publishers revise in place, so a download cannot be pinned. Taken 2026-12-28. All are under the [Open Government Licence v3](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). Never edit them by hand.

| File | What | From |
|---|---|---|
| `jobs.csv.gz` | Workplace jobs by small area and year, 2018 to 2024: total and 11 kinds of business. England and Wales on 2021 areas, Scotland on 2011 data zones. Up to 2022 the source used 2011 areas; areas split since then share the jobs by their 2023 shares | Business Register and Employment Survey, ONS, [Nomis](https://www.nomisweb.co.uk/datasets/newbres6pub) |
| `census_homes.csv.gz` | Homes and households: who lives there, tenure, kind of building, heating. England and Wales 2021; Scotland 2022, moved to 2011 data zones by where homes are | [ONS Census 2021](https://www.nomisweb.co.uk/sources/census_2021_bulk), [Scotland's Census 2022](https://www.scotlandscensus.gov.uk/documents/2022-output-area-data/) |
| `lsoa_2011_to_2021.csv.gz` | Which 2021 small areas each 2011 one became | ONS Open Geography, `LSOA11_LSOA21_LAD22_EW_LU_v5` |
