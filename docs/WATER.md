# Hydrants and open water

What the switch "Key places and water" shows while its filter "Hydrants and open water" is pressed in (the other half is [PLACES.md](PLACES.md)), where it comes from, and how far to trust it. It is for planning and training, not for use at a fire: nobody has checked these places on the ground.

## What is on the map
- **Open water:** 92,089 lakes, lochs, reservoirs and ponds of 1,000 m² and more: 60,507 in England, 25,299 in Scotland, 4,378 in Wales and 1,905 in Northern Ireland. Rivers, canals, docks, marinas, the sea, sewage and basins that are dry between storms are left out.
- **How much each holds:** on the label and the card. A label without a volume gives the surface instead.
- **3D:** closer in, each water with a volume rises as a block as tall as the water is deep on average, so the block holds as much as the loch.
- **Where a road reaches it:** 49,249 places where a road or track comes within 50 m of the shore. A solid dot is a public road, a hollow one a track or private road.
- **Hydrants:** 16,600, only those that volunteers have put on OpenStreetMap.

Nothing is downloaded until the switch is on, except two small source records for the credits.

## Where a volume comes from
In this order:

| Source | Waters | What it is |
|---|---|---|
| Inventory of reservoirs, UK Centre for Ecology & Hydrology | 222 | Published storage of a reservoir when full, the only source outside Scotland |
| Murray and Pullar's survey of the Scottish lochs | 303 | Soundings of 1897 to 1909, printed in 1910 |
| Estimate, Scotland only | about 4,300 | From the surface and how far the land rises within 200 m of the shore |
| None | about 87,300 | Everything else outside Scotland, because the estimate was learned from Scottish lochs only. In Scotland those under 2.6 hectares, as too few that small were ever sounded to learn from, and flooded quarries, which are far deeper than lochs |

`sources/water.json` has the exact counts of the committed build.

**How good the estimate is.** It was learned from 311 surveyed lochs. For lochs it had not seen, half the estimates were within a factor of 1.49, and 75% between half and double the measured volume. The range on the card held 8 in 10 of them. On 26 dammed reservoirs that were in no fit the typical factor was 1.36, and 92% were inside the range. The volumes of HydroLAKES were no better on the lochs that both have, so they are not used.

**A published storage** is what can be drawn from a reservoir, which can be far less than a lake holds that was only raised a little. A figure that would leave less than 2 m of depth on average, as for Ennerdale Water, is therefore not used. Basins of one reservoir that have a figure each are added up.

**The old survey** is read from a scan of the book, so no figure is used alone: one that breaks the order of its table is dropped, and a row counts only when the name and the surface fit one loch of today. A loch that a dam has raised since does not fit, and gets an estimate.

## Known limits
- **Most hydrants are missing.** 3,190 of the 16,600 are in Plymouth and 1,297 in Warwickshire. Scotland has 791, of which 450 are in Aberdeen and 3 in Glasgow, Wales 95 and Northern Ireland 45. No published full list was found; the fire services and water companies would hold it. The councils' "Safety Features - Scotland" on the Spatial Hub includes some hydrants, but downloading it needs a free account, so it is not used and which councils it covers is not known.
- A volume is all the water, not what a pump can reach. Levels fall in dry weather.
- Gates, fences, banks, the depth at the edge and whether a track bears a fire engine are not known.
- Water with a shore below 10 m may be salt or tidal. The card says so.
- About 300 waters are on the open map twice, and only one of the two is kept. Ditches too narrow for the tiles are left out.
- Rivers, docks and foul water are told from lakes by tags and names, so a few may still be shown, and some small park lakes with a name like a river's are missing.
- Suction points and fire ponds are not marked as such.
- The names on the map need the street style. Without it the shapes, dots, cards and lists still work.

## Build it again
```
PINS='-p 3.13 --no-project --with-requirements data-pipeline/water/requirements.txt'
uv run $PINS data-pipeline/water/fetch.py --cache DIR
uv run $PINS data-pipeline/water/build.py --cache DIR
```
`fetch.py` reads one release of Overture Maps, which stays online for about two months. After that, use the kept inputs or move `RELEASE` on and refresh the hashes in `build.py`. `build.py` checks every input against its SHA-256, and the same inputs give the same files.

## Files
Under `frontend/fire_website/public/data/water/`, at most 20 MB in all and 1 MB a file:
- `{z}/{x}/{y}.pbf`, zoom 6 to 10: layer `water` (shapes) and `names` (one point each). Properties: `name`, `area` (m²), `how` (`storage`, `survey` or `estimate`), `volume` (m³), `depth` (mean, m), `low` and `high` (m³, estimates only), `road` and `track` (m from the shore, 50 at most), `dries`, `coast`. A key is absent when nothing is known. Empty tiles are zero-byte files.
- `access/{x}-{y}.json`, one for each map tile of zoom 9, so that the page reads only those around the middle of the map: `waters` with the same properties and their `id` in the tiles, and `places` as `[longitude, latitude, index in waters, 1 for a public road]`. `access/index.json` lists the tiles that have a file.
- `hydrants/{x}-{y}.json`, in the same way: `[longitude, latitude, type, last checked, last edited]`, with an empty text for what nobody noted.
- `index.json` (zooms and bounds), and `sources/water.json` and `sources/hydrants.json` in the format of [CITY3D.md](CITY3D.md#source-records).
