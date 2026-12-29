# Care homes, schools and other key places

What the switch "Care homes, schools and other key places" shows, where it comes from, and how far to trust it. It is for planning and training, not for use at a fire: nobody has checked these places on the ground.

## What is on the map
`frontend/fire_website/public/data/places/sources/places.json` has the counts by nation of the committed build.

| Kind | Places | Where from | On the card |
|---|---|---|---|
| Care homes | 10,218 | Food hygiene register, then Overture Maps for those it does not have | Name |
| Schools in Scotland | 2,449 | The Scottish Government's list of publicly funded schools | Name, type, pupils |
| Schools elsewhere | 25,624 | School grounds with a name on OpenStreetMap | Name |
| Ambulance stations | 478 | Overture Maps | Name |
| Fuel stations | 8,178 | The government's fuel price scheme, through a public archive of it | Name, brand, if on a motorway |
| Battery sites | 313 | Renewable Energy Planning Database, October 2026: those that run or are being built | Name, power |

Fire stations, emergency hospitals and large power stations have a switch of their own. Their signs are blue, and these are white.

Nothing is downloaded until the switch is on, except one small source record for the credits.

## What is left out on purpose
- Major hazard sites, water works, substations, pipelines, fuel depots, defence and telecoms. A public map of these would help someone who means harm more than it helps a planner.
- Police stations. Open maps still show many that have closed, and no open list says which.
- Anything about a place beyond the table above: no layout, no number of beds, no security, no risk score.

## Known limits
- **Many care homes are missing.** The registers of the Care Quality Commission and the Care Inspectorate were out of reach when this was built. A home is only found if its name says that it is one. Some that are shown may have closed.
- Two entries of one home are joined when their names and places fit. A home listed under two very different names can still show twice.
- Independent schools in Scotland are not on the government's list, so they are missing.
- A sign stands where the source puts it, often in the middle of the grounds and not at the entrance.
- The list in the menu goes no further than 15 km, because only the files around the middle of the map are read.

## Build it again
```
PINS='-p 3.13 --no-project --with-requirements data-pipeline/places/requirements.txt'
uv run $PINS data-pipeline/places/build.py --fetch --cache DIR
uv run $PINS data-pipeline/places/build.py --cache DIR
```
The sources change daily, so a new `--fetch` gives new inputs: put their SHA-256, which it prints, into `INPUTS` and move `RETRIEVED` on. The build checks every input against its SHA-256, and the same inputs give the same files.

## Files
Under `frontend/fire_website/public/data/places/`, at most 4 MB in all and 200 KB a file:
- `cells/{x}-{y}.json`: the places in one map tile of zoom 10, as `[kind, longitude, latitude, name, ...]`. `kind` is a position in `kinds` of the index. After the name come type and pupils (school), brand and `true` on a motorway (fuel), or `true` if it runs and its power in MW (battery). Unknown values at the end are left out, others are `null`.
- `index.json`: the zoom, the kinds and the tiles that have a file.
- `sources/places.json`, in the format of [CITY3D.md](CITY3D.md#source-records).
