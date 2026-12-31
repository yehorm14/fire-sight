# Moving traffic and people outside Glasgow

Where the cars outside Glasgow come from, and how far to trust them. It is a simulation of a typical day: no car on the map is a real one. Glasgow has its own, finer file ([CITY3D.md](CITY3D.md#moving-traffic-and-people)).

## What is on the map
`frontend/fire_website/public/data/moving/sources/cars.json` has the numbers of the committed build.

- All motorways, A roads and B roads of the UK, 110,000 km, and the smaller through roads (`tertiary` on OpenStreetMap) in the cities of `cities.js`.
- 24,402 junctions and 12,842 crossings with lights, and 148,415 bus stops, where OpenStreetMap has them.
- 609 files, 36 MB in all, the largest 0.7 MB. The page asks for those in view only, 14 at most.

## Where the numbers come from
| What | Source |
|---|---|
| Vehicles a day | The nearest [Department for Transport](https://roadtraffic.dft.gov.uk/downloads) figure on the same road, 2025 (43,850 km with London's). Elsewhere the middle value of the 25 nearest counted roads of its kind, marked as estimated (69,975 km) |
| Vehicles a day and average speed in London | The [London emissions inventory 2022](https://data.london.gov.uk/dataset/london-atmospheric-emissions-inventory-laei-2022-2lg5g), copied onto OpenStreetMap's lines. Its own shapes are not published here |
| Hours of 24 cities and of London's three zones | `data-pipeline/moving_uk/city_hours.json`: Department for Transport counts from 07:00 to 19:00, City of Edinburgh and Lambeth counters, Transport for London |
| Hours of all other places | The 40 nearest roadside counts by day, with the night of the cities on built-up streets and of Great Britain on open roads |
| Hours of motorways | National Highways counters, week of 8 June 2026, near 13 English cities. Far from those, the 12 nearest roadside counts and Great Britain's night |
| Roads, lights, bus stops | OpenStreetMap through Overture Maps |

At 01:00 on a weekday a street has 13% of its midday traffic in Edinburgh, about 14% in the cities that borrow their night, and about 61%, 33% and 15% in central, inner and outer London.

## How far to trust it
- Guessing each counted place from the next one on its road is 26% out in the middle case in Great Britain, 31% in Edinburgh and 23% in London. An estimated road can be wrong by half or more.
- **Only the nights of Edinburgh and London were counted.** Those of all other cities and towns are the mean of Edinburgh's and of Glasgow's, which council detectors measured (`data-pipeline/moving_uk/city_nights.py`). On weekdays from 05:00 to 07:00 they are Edinburgh's alone, because Glasgow's detectors count about half as much there as Edinburgh, Lambeth and Transport for London do. Weekend days lean on Great Britain.
- **How well a borrowed night fits:** guessing Edinburgh's hours from 19:00 to 07:00 from Glasgow's alone misses 4% of a day's vehicles on weekdays, 2% on Saturdays and 5% on Sundays. With the older Glasgow night, which was partly borrowed itself, it was 7%, 11% and 10%. (A day here is 07:00 to 19:00, and each of Edinburgh's 13 to 15 places counts the same.)
- **Northern Ireland has no open counts that could be used.** All its roads carry the middle value of Great Britain, and its days are borrowed.
- Speeds are assumed from the speed limit, but for London. When the lights change is made up, so a queue on the map does not mean that there is one.
- The ground is flat outside Glasgow, so bridges, hills and roads over each other are on one level. Just outside the city border, where the ground still has hills close in, they can hide the cars.
- Small streets have no cars anywhere.

## People walking
In all 33 cities of `cities.js` outside Glasgow, on 75,000 km of streets: the 30 largest cities of the UK, by the residents of their council in mid-2025 ([Nomis, ONS](https://www.nomisweb.co.uk/datasets/pestsyoala)), and Dundee, Peterborough, Portsmouth and York. 651 files, 27 MB; parks and footpaths stay empty. `sources/people.json` has the numbers. The steps are those of Glasgow ([CITY3D.md](CITY3D.md#moving-traffic-and-people)), but for who is in an area by day:

- Scotland's census says it. Elsewhere it is worked out as 0.68 x residents + 0.37 x jobs + 2.2 x jobs in education, fitted to that census in Glasgow and Edinburgh. The middle area there is 20% out. Fitted to one of the two cities and tried on the other, the total is 4 to 5% out.
- Residents and jobs by small area are those of the UK risk map ([UK_RISK.md](UK_RISK.md)). Belfast has no open count of jobs by small area, so its workers and students are missing by day.
- Shoppers for each shop are those of Glasgow's street cameras, not tested in another city. Tourists, stations and stadiums are missing, so the centre of London is busier than the map shows.
- The page reads these files from zoom 12, for they are many.

## The files
`index.json` lists each file with its map tile (zoom 10 for cars and 12 for people, or one more where a file would be too large) and the box of its lines. A file has the form of Glasgow's `traffic.json` or `people.json` with two differences: `axes` is 2, so points have no height, and each line of cars names its list in `hours` with `h`.

## Build it again
```
PINS='-p 3.13 --no-project --with-requirements data-pipeline/city3d/moving-requirements.txt'
uv run $PINS data-pipeline/moving_uk/fetch.py
uv run $PINS data-pipeline/moving_uk/city_nights.py
uv run $PINS data-pipeline/moving_uk/cars.py
uv run $PINS data-pipeline/moving_uk/people.py
```
In this order, about seven minutes. A city is added in `cities.js`: `fetch.py` then reads its streets and shops, and the hashes of `STREETS` and `SHOPS` change. `cars.py` starts `index.json` anew, so run `people.py` after it. `fetch.py` reads the roads from Overture Maps, which takes its releases down after a while. The travel survey is read from Glasgow's cache (`moving/`). The other three inputs are downloaded by hand from the addresses in the source record into `~/Library/Caches/firesight-3d-src/moving-uk/`. The build checks every input against its SHA-256, and the same inputs give the same files.
