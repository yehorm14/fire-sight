# People living in a building in England and Wales

What "People living here" on a building's card says outside Glasgow, how it is worked out, and how far to trust it. It is for planning and training. It never says who is inside now, so it must not be used to decide if everyone is out.

Glasgow has an older estimate from Scotland's 2022 census ([CITY3D.md](CITY3D.md#people-living-in-a-block)). The rest of Scotland and Northern Ireland have none.

## How it is worked out
The 2021 census counts people and homes by postcode, about 40 people at a time. No open data counts them by building. `data-pipeline/residents_ew/build.py` shares each postcode's count over its buildings:

1. The ONS lists every address with its postcode and its place. Each goes to the building it is in, or to the nearest one within 12 m. 91% of 34 million addresses find one.
2. A building gets the postcode's people by its share of the postcode's addresses. An address in a building tagged as a shop, an office or the like counts as a tenth.
3. The answer is a range, because homes differ.

## How far to trust it
A postcode that is all in one building is a true count of one building. There are 59,877 of them. Each was joined with the 1, 2, 4 and 8 postcodes nearest to it, the joined count was shared out as if it were one postcode, and the answer was compared with the true one.

| Share of the postcode's addresses in the building | Half of the estimates are within |
|---|---|
| Under a tenth | 23% |
| A fifth to three tenths | 18% |
| About half | 11% |
| Over 85% | 5% |

The published range is the one that held 80% of the true counts for such a share. In places that the range was not learned from it held 82%. `public/data/residents/sources/residents.json` has all the numbers of the committed build.

The tested buildings are mostly blocks of flats. A row of houses that the map draws as one building was hardly tested.

## What is left out on purpose
261,314 buildings have a range, with 7.0 million people. All others say "No estimate for this building", never "0".
- A building with fewer than 5 homes or 10 people, so that nobody can be picked out.
- Places where the postcode has under 0.8 or over 2.5 addresses for each home of 2021: flats built or pulled down since, or many offices.
- Places where 20 or more people live in halls, care homes, hostels or prisons, by output area.
- Buildings tagged as something other than homes, and those without 60 to 800 cubic metres for each person.
- Buildings that are not on OpenStreetMap, because the map does not draw those outlines.
- Any figure by hour of the day.

## Files
`public/data/residents/` holds 4.1 MB in 1,079 files, one for each map tile of zoom 11. The largest is 263 KB before compression, for central London. A file is asked for when a building in it is pressed. In it are `x, y, low, high` for one building after another: a point inside it, and the range. The card finds the building by the point that lies in the pressed outline.

## Making it again
The top of the script has the commands. The inputs take 3.2 GB, and the build takes about five minutes. Each input is pinned by its SHA-256. Overture Maps takes a release down after about two months: then set `RELEASE` to a newer one and pin its new hash.
