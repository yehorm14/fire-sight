# Postcodes, towns and wards of the search

What the search at the top can find besides cities, councils and streets, where it comes from, and how far to trust it.

## What can be found
| Kind | How many | What happens |
|---|---|---|
| Postcodes of Great Britain | 1,748,497 | The card of that place opens, with a pin at the middle of the postcode |
| Towns and villages | 8,639 | The map frames the place |
| Wards | 7,928 | The map frames the ward |

All of it is from the ONS Postcode Directory of November 2026, which gives each postcode its point, town, ward and small area. Second names of towns, in Welsh and Gaelic, are from the ONS built-up areas of 2022.

The same file gives the small areas of England and Wales a name that a person knows. They only have numbers of their own ("Leeds 055B"), so each is called after the ward that most of its postcodes are in, and keeps its number beside it. Scotland's have names, and so have Northern Ireland's.

## Known limits
- **Northern Ireland's postcodes are missing.** They need a licence of their own. The search says so when it is given one, and finds Northern Ireland's councils by name.
- A postcode is shown at its middle, which can be a few houses from a door, and further in the country.
- Postcodes that are no longer in use are left out.
- Two small areas of one ward have the same name, so the number under it tells them apart. An area can reach into the next ward.
- The small areas and councils are those of the forecast, which are older than the directory's.
- The outlines of the small areas on the map are simple ones, so about one postcode in seven in Leeds and Cardiff, and one in fifteen in Glasgow, lies across the line of its own area. The card of a postcode goes by the directory and is right, and its pin can then stand just outside the outline. A street or a building that is pressed has no such code, so its card goes by the outline and can be about the area next door.
- Streets are found only in the cities with arrival times ([ARRIVALS.md](ARRIVALS.md)) and while the city is in view.

## What it costs a visitor
Nothing before the search is used. Then `places.json` (652 KB, about 220 KB as it is sent), and for a postcode one file for its first letters, 7 to 407 KB.

## Build it again
```
python data-pipeline/find/build.py --cache DIR
```
The download is 242 MB. It is checked against its SHA-256, and the same input gives the same files. The directory is new every three months: change `DIRECTORY` and `RETRIEVED` in the script.

## Files
Under `frontend/fire_website/public/data/`, 18 MB in all. The head of `data-pipeline/find/build.py` has the format.
- `find/places.json`: towns and wards with the box that frames them.
- `find/postcodes/<letters>.json`: one file for each postcode area, such as `LS`.
- `uk-risk/names-1/<nation>/<council>.json`: which small areas each ward has.
- `find/sources/find.json`: the record for the credits, in the format of [CITY3D.md](CITY3D.md#source-records).
