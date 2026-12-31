# Care homes, schools and other key places

What the switch "Key places and water" shows while its filter "Care homes, schools and other places" is pressed in (the other half is [WATER.md](WATER.md)), where it comes from, and how far to trust it. It is for planning and training, not for use at a fire: nobody has checked these places on the ground.

## What is on the map
`frontend/fire_website/public/data/places/sources/places.json` has the counts by nation of the committed build.

| Kind | Places | Where from | On the card |
|---|---|---|---|
| Care homes in England | 14,295 | The register of the Care Quality Commission, 1 December 2026: those in use | Name, beds |
| Care homes elsewhere | 1,588 | Food hygiene register, then Overture Maps for those it does not have | Name |
| Schools in Scotland | 2,449 | The Scottish Government's list of publicly funded schools | Name, type, pupils |
| Schools elsewhere | 25,624 | School grounds with a name on OpenStreetMap | Name |
| Ambulance stations | 478 | Overture Maps | Name |
| Fuel stations | 8,178 | The government's fuel price scheme, through a public archive of it | Name, brand, if on a motorway |
| Battery sites | 313 | Renewable Energy Planning Database, October 2026: those that run or are being built | Name, power |
| Tall blocks of flats | 5,958 | Overture Maps, mostly from OpenStreetMap: homes with 7 floors or more, or 18 m or more | Name, floors |

Fire stations, emergency hospitals and large power stations have a switch of their own. Their signs are blue, and these are white.

Nothing is downloaded until the switch is on, except one small source record for the credits.

## What is left out on purpose
- Major hazard sites, water works, substations, pipelines, fuel depots, defence and telecoms. A public map of these would help someone who means harm more than it helps a planner.
- Police stations. Open maps still show many that have closed, and no open list says which.
- Care homes whose address the register keeps back. It lists them at the regulator's own office in Newcastle.
- The names of people. Some homes are registered under the name of the person who runs them, and those show their address instead.
- Anything about a place beyond the table above: no layout, no security, no risk score. For a tall block that also means nothing about its walls, lifts or repairs.

## Known limits
- **Many tall blocks of flats are missing.** Volunteers mapped them, and only a block with its floors or height on the map can be found. 7 floors or 18 m is the line that England's rules for high-rise homes draw. A block with 18 m and fewer floors on the map says "18 m tall or more", and about half of the blocks have no name. Student halls count as flats, and hotels and offices do not.
- **Many care homes outside England are missing.** The Care Inspectorate's register was out of reach when this was built. A home there is only found if its name says that it is one, and some that are shown may have closed.
- A care home in England stands in the middle of its postcode, which is where the register puts it, not at its door. Homes that share a postcode share one sign, so the 14,295 homes have 13,199 signs. Two homes of the register have no position and are left out.
- Beds are the number a home is registered for, not how many people live there. The register says that some closures reach it late.
- A home run by two firms is in the register twice and counts once here, so the number is lower than a count of the register's rows. Elsewhere two entries of one home are joined when their names and places fit, and a home listed under two very different names can still show twice.
- Independent schools in Scotland are not on the government's list, so they are missing.
- A sign stands where the source puts it, often in the middle of the grounds and not at the entrance.
- The list in the menu goes no further than 15 km, because only the files around the middle of the map are read.

## Build it again
```
PINS='-p 3.13 --no-project --with-requirements data-pipeline/places/requirements.txt'
uv run $PINS data-pipeline/places/build.py --fetch --cache DIR            # all inputs, or name some: --fetch england
uv run $PINS data-pipeline/places/build.py --cache DIR
```
The sources change daily, so a new `--fetch` gives new inputs: put their SHA-256, which it prints, into `INPUTS` and move `RETRIEVED` on. The build checks every input against its SHA-256, and the same inputs give the same files.

## Files
Under `frontend/fire_website/public/data/places/`, at most 4 MB in all and 250 KB a file (central London is the largest, by far):
- `cells/{x}-{y}.json`: the places in one map tile of zoom 10, as `[kind, longitude, latitude, name, ...]`. `kind` is a position in `kinds` of the index. After the name come beds and, where several homes share a postcode, how many (care homes in England), type and pupils (school), brand and `true` on a motorway (fuel), `true` if it runs and its power in MW (battery), or the floors (tall flats). Unknown values at the end are left out, others are `null`.
- `index.json`: the zoom, the kinds and the tiles that have a file.
- `sources/places.json`, in the format of [CITY3D.md](CITY3D.md#source-records).
