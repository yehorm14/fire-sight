# Snapshots

Rows from public tables that their publishers revise in place, so a download cannot be pinned. Taken 2026-12-28. All are under the [Open Government Licence v3](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/), except the deprivation scores, which are [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Never edit them by hand.

| File | What | From |
|---|---|---|
| `jobs.csv.gz` | Workplace jobs by small area and year, 2018 to 2024: total and 11 kinds of business. England and Wales on 2021 areas, Scotland on 2011 data zones. Up to 2022 the source used 2011 areas; areas split since then share the jobs by their 2023 shares | Business Register and Employment Survey, ONS, [Nomis](https://www.nomisweb.co.uk/datasets/newbres6pub) |
| `census_homes.csv.gz` | Homes and households: who lives there, tenure, kind of building, heating. England and Wales 2021; Scotland 2022, moved to 2011 data zones by where homes are | [ONS Census 2021](https://www.nomisweb.co.uk/sources/census_2021_bulk), [Scotland's Census 2022](https://www.scotlandscensus.gov.uk/documents/2022-output-area-data/) |
| `lsoa_2011_to_2021.csv.gz` | Which 2021 small areas each 2011 one became | ONS Open Geography, `LSOA11_LSOA21_LAD22_EW_LU_v5` |
| `scotland_fires.csv.gz` | Fires in homes and in other buildings by data zone (2011) and year, 2009/10 to 2024/25 | Scottish Fire and Rescue Service, [statistics.gov.scot](https://statistics.gov.scot/), downloaded from data.gov.scot |
| `deprivation_england_wales.csv.gz` | Income and employment deprivation on one scale for England and Wales, and the score made of them | [Composite UK index of multiple deprivation](https://pages.mysociety.org/composite_uk_imd/), mySociety, CC BY 4.0 |
| `food_premises.csv.gz` | Food premises by kind and small area, counted from their coordinates. No names or addresses are kept | [Food hygiene ratings](https://ratings.food.gov.uk/open-data), Food Standards Agency |
| `northern_ireland_zones.csv` | People, households, deprivation rank and deliberate fires by super data zone (2021) | [NISRA](https://www.nisra.gov.uk/): Census 2021 and the 2017 deprivation measure |
| `wales_all_fires.csv` | Fires of every kind per 100 people by small area. Used to check the model, never to fit it | Welsh Index of Multiple Deprivation 2025, [Welsh Government](https://stats.gov.wales/) |
| `councils.csv` | Codes and names of the councils of Scotland, Wales and Northern Ireland, December 2024 | ONS Open Geography |
| `known_totals.csv` | Home fires a year by fire service (Wales) and by council (Northern Ireland, August 2024 to July 2025). Used to check the model, never to fit it | [StatsWales](https://stats.gov.wales/); Northern Ireland Fire and Rescue Service, freedom of information answer 72-25-26, [nifrs.org](https://www.nifrs.org/) |
