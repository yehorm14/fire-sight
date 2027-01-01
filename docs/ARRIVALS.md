# How soon fire engines arrive, and the riskiest hours

Three things on the map: how much of Glasgow an engine usually reaches in 5, 8 or 10 minutes at each hour, who comes to one street, now and after the station changes of June 2026, and at which hours homes burn and people die. The first two are worked out, because the Scottish Fire and Rescue Service publishes no times by street or by hour. The third is counted.

This is for learning and planning. It does not know where engines are, and it must never look like a tool that sends them. Every place that shows a time says so, with "In an emergency call 999".

## What a time means
From the 999 call to the first (or second) engine at the street, if every engine is in its station and free to leave:

`75 s + line(leave[hour] + slower[hour] x (lost + drive))`

- **75 s** from the call to sending an engine: the Scottish service's own median.
- **leave** is the time a crew needs to set off. It is longest at night. **slower** is how much the traffic of that hour slows an engine.
- **lost** (74.8 s) is what every trip loses however short it is. **drive** is the quickest way by road at the speeds below.
- **line** is one of three straight lines: one in ten is quicker than the low one, half are quicker than the usual one, nine in ten are quicker than the high one. The page always shows the usual time with the range.
- **Far from a station** (a guess over 500 s, which hardly a street in London needs) all lines run side by side, with the slope of the first engine's usual line. Drawn on as they were, they crossed, and the usual time fell outside its own range.
- An on-call crew gets 240 s more. That is an assumption.

## Where the numbers come from
`data-pipeline/arrivals/learn.py` writes `speeds.json`, with every result quoted here.

1. **London.** The London Fire Brigade publishes each engine it sends, with station and times. Speeds were fitted to 120,000 trips of 2022 to 2024 (km/h): trunk 65, primary 60, secondary 55, tertiary 56, residential 44. The hour's effect is London's too.
2. **Six more cities.** Greater Manchester, West Midlands, Merseyside, West Yorkshire, South Yorkshire and Tyne and Wear publish averages and one-minute bands. The mean of their corrections is what Glasgow gets: drives 1.05 times as long, crews out in 0.84 of London's time.
3. **Glasgow.** `data-pipeline/city3d/arrivals.py` measures the drive from 20 stations to 24,368 stretches of street, on Overture Maps' roads.

## How sure it is
| Tested on | Result |
|---|---|
| London's 8,990 home fires of 2025 and 2026, first engine, never seen by the model | Half of the times within 45 s; 79% inside the range (80% intended) |
| The same, second engine (7,373 fires) | Half within 70 s; 79% inside |
| The usual time in each of the six cities, from London and the other five | Manchester exact, West Midlands 14 s long, Merseyside 19 s short, Tyne and Wear 28 s long, South Yorkshire 35 s long, West Yorkshire 51 s short |
| Govan, whose second engine was withdrawn in 2023 | The model says second engines come 91 s later there. The service [found 57 s](https://external-doc-library.s3.eu-west-2.amazonaws.com/PROD/ServiceDeliveryReviewTemporaryApplianceReview2023.pdf) |

So the sizes of the changes below may be too large. A likely reason is that in truth an engine is often away already, so losing it matters less. Nothing here has been checked against times in Glasgow, because none are published. A freedom of information request for times by station and hour would settle it.

## The station changes
[The board decided them on 22 June 2026](https://www.firescotland.gov.uk/news/sfrs-board-approve-changes-to-more-than-30-fire-stations/), to happen within five years: Yorkhill closes, Cowcaddens is rebuilt next door with a second engine, Maryhill gets its second engine back, Springburn loses one of two, Milngavie is full-time on weekdays from 8 am to 6 pm and on call otherwise. They are `CHANGES` in `arrivals.py`.

At 17:00 on a weekday, by length of street:

| Usually within | 5 min | 8 min | 10 min |
|---|---|---|---|
| First engine, now | 8% | 82% | 99% |
| First engine, after | 8% | 81% | 99% |
| Second engine, now | 0% | 51% | 97% |
| Second engine, after | 0% | 51% | 97% |

The city as a whole hardly changes, single areas do. On the streets that Yorkhill serves first, the first engine comes about 69 s later. The second engine comes about 63 s later round Springburn, 64 s sooner round Maryhill and 39 s sooner round Cowcaddens.

## The riskiest hours
`data-pipeline/city3d/risky_hours.py` adds up the 17 years from 2009-10 to 2025-26 for all of Scotland; no hours are published for Glasgow alone. 29% of home fires are reported between 16:00 and 20:00. From midnight to 08:00 there are 18% of the fires and 35% of the deaths, so a fire then is 2.5 times as likely to kill. Deaths are few, so each hour's rate has a 95% range. The hour is when the service was told, not when the fire began. 

With a council in England in view, the panel shows England instead, from the government's table FIRE0801: the 16 years from 2010-11 to 2025-26, 427,133 accidental home fires and 2,890 deaths in them. 29% are reported between 16:00 and 20:00, and from midnight to 08:00 there are 14% of the fires and 35% of the deaths, 3.3 times as likely to kill. England publishes hours only for accidental home fires and for all fires together, so its numbers cannot be compared with Scotland's. No counts by hour were found for Wales and Northern Ireland, and the panel is hidden there.

The page never turns these numbers into lives lost for each minute of delay: nothing here supports that.

## The other cities
"How soon fire engines arrive" and "who comes to a fire here" also work in Edinburgh, Aberdeen, Dundee and London, and in nine English cities with the whole area of their fire service: Birmingham, Bristol, Leeds, Leicester, Liverpool, Manchester, Newcastle, Nottingham and Sheffield. Bradford, Wakefield, Salford, Coventry, Wolverhampton, Sunderland and Doncaster lie in those areas. Twelve more cities have the city alone: Brighton, Cardiff, Derby, Hull, Milton Keynes, Peterborough, Plymouth, Portsmouth, Southampton, Stoke-on-Trent, Swansea and York. So all 34 cities of the menu have times, but Belfast. The rules are the same, London with its own numbers. `road_tiles.py` works out, for the middle of each street inside the city, which two engines are there soonest and how long they drive, over all the roads and stations up to 5 km around it. The simulation, which looks for the way in the browser, gives the same times to within seconds (`cityArrivals.test.jsx`).

| Usually there within 8 minutes, 17:00 on a weekday | First engine | Second engine |
| --- | --- | --- |
| London | 86% of streets | 48% |
| Dundee | 86% | 55% |
| Edinburgh | 60% | 38% |
| Aberdeen | 44% | 36% |
| Birmingham and the West Midlands | 80% | 18% |
| Newcastle and Tyne and Wear | 74% | 41% |
| Greater Manchester | 68% | 18% |
| Liverpool and Merseyside | 62% (54% at 03:00) | 18% (7%) |
| Sheffield and South Yorkshire | 45% | 12% |
| Nottingham and Nottinghamshire | 25% | 5% |
| Bristol, Bath and around | 20% | 6% |
| Leeds, Bradford and West Yorkshire | 33% | 7% |
| Leicester, Leicestershire and Rutland | 17% | 3% |
| Portsmouth | 83% | not known |
| Southampton | 76% | not known |
| Hull | 74% | 20% |
| Derby | 72% | not known |
| Brighton, Plymouth | 66% | not known |
| Cardiff, Stoke-on-Trent | 59% | not known |
| Swansea | 38% | not known |
| York | 33% | 3% |
| Peterborough | 31% | not known |
| Milton Keynes | 29% | not known |

The shares are of the length of all streets in the area, so countryside counts too, most of all round Bristol, Nottingham, Edinburgh and Aberdeen. No station changes are known there, so there is no choice of plan.

From zoom 12 every street in view shows, from the files of the simulation. From further out the main roads show, from one file for the city (`far.json`).

The search of the first screen finds a street by name in all of them, from `names.json` of the region (`street_names.py`, 0.03 to 0.45 MB compressed, asked for once somebody has typed three letters there). Streets of one name count as two from 600 m apart. The very name comes first, then names that begin with it, the nearest to the middle of the map first.

### The nine English services
There is no open national list of engines by station. `data-pipeline/arrivals/english_services.py` holds what each service has published itself, with the address of each document, and the totals agree with what the services say: 41 engines in the West Midlands, 35 in Avon, 25 in Tyne and Wear, 27 in South Yorkshire, 30 in Nottinghamshire, 46 in West Yorkshire, 29 in Leicestershire and Rutland, 26 with a crew at the station in Merseyside, and 50 of Greater Manchester's 52.

- **Crews that only work by day.** At the hours outside `day` of `index.json` they count as away, or as on call where the service says so. A street whose engines are others then, or slower, is listed once more in its file under `night`.
- **The numbers of the formula** are each service's own. The time from the call to sending an engine is its published average. The crew's factor comes from its published time to leave the station, less the wait for crews on call. The drive's factor is the one that gives home fires in the whole area, at the hours when they happen, the published usual time.
- **How sure it is.** The usual time is fitted, so it agrees. The spread is not: the shares of home fires reached within 5, 8 and 10 minutes come within 8 points of the published ones in all nine.

| Home fires reached within 8 minutes | Published | Worked out |
| --- | --- | --- |
| West Midlands | 83% | 77% |
| Tyne and Wear | 84% | 78% |
| Greater Manchester | 76% | 69% |
| Merseyside | 73% | 66% |
| South Yorkshire | 64% | 58% |
| Nottinghamshire | 53% | 47% |
| Avon | 47% | 40% |
| West Yorkshire | 56% | 50% |
| Leicestershire | 49% | 41% |

- **What is left out.** Engines that are ready only within 30 minutes (Merseyside), small response vehicles, and engines of services next door that are not one of the nine. Near such a border the truth may be sooner, as in the west of Nottingham, where Derbyshire has stations close by. How Bath and Yate split their engines between full-time and on-call crews is not published; one each counts as full-time.
- **What is inferred.** West Yorkshire gives the engines of each district, and says of Bradford, Hunslet and Killingbeck that they have two. Leeds, Dewsbury and Huddersfield count with two as well, since they have as many firefighters, and that places all 46. The hours of the day crews of both new services are taken as 10:00 to 17:00.

### Twelve cities on their own
`data-pipeline/arrivals/city_stations.py` holds the stations in and up to 5 km around each city with their crews, read from the services' own pages and plans, with the addresses.

- **First engine only.** Hull and York also say how many engines each station has. The other ten do not (`first_only` in `index.json`), so only the first engine is shown there, and the page says why.
- **Less sure than the rest.** The averages of these services are for their whole area, so nothing is fitted to them but the time to answer a call. The times rest on London's trips and the mean correction of six other cities, as in Scotland, and were never checked against real times there. The page says that too. Wales publishes no time to answer a call that we found, so it has England's average.
- **Left out.** Stations close by whose crew was not found, by name in `unknown`: near Derby, Milton Keynes, Peterborough, Stoke-on-Trent and Swansea. The truth may be sooner at those edges. Pontardawe's day hours are a guess.
- **Belfast** has no times. The Northern Ireland service publishes neither the crews nor the engines of its stations, and the page says so.

## The simulation
Somebody starts a fire at a place on the map, and the two engines that would be there first drive to it, or one where no more is known. It works in Glasgow and in all the cities above, with the roads and stations up to 5 km around them.

- **The way** is the quickest by road from each station, at the speeds above. It is worked out in the browser (`components/City3D/engines/roads.js`) from small files of roads. Service roads are left out, so a fire is put on the nearest street.
- **The times** are those of the formula above, so they agree with the arrival times: at 118 places in Glasgow half were within 4 s and nine in ten within 20 s, and the first engine came from the same station at 111 of them. London uses its own numbers, and 82 s from the call to sending an engine.
- **The drive** is made to fill the time that the formula gives it. The engine pulls away at 1.3 m/s² and brakes at 1.9 m/s², slows for bends, and loses the rest of the time at junctions with busier roads. The speed on one street is therefore a likely one, not a measured one.
- **The second engine** often sets off later. The records say how much later it arrives, not where it lost the time.

On 700 of London's home fires of 2025 and 2026, which the model had never seen, half of the times for the first engine were within 47 s and 79% were inside the range. They were too quick by 28 s in the middle. The first engine came from the same station in 64% of the fires: in truth the nearest one is often away.

`data-pipeline/arrivals/road_tiles.py` writes `public/data/engines/`: 79 MB in 2,220 files, of which one fire loads 6 to 30. `index.json` holds the places, their stations and the numbers of the formula. London's stations have the engines that were sent out at least 60 times in the last 180 days of the brigade's records. A file is a tile of 0.06 by 0.04 degrees with one entry for each road: `kind` (twice the class, plus one if it is one way), `name`, and `sizes` pairs of `points`, as below. Roads meet where they end at the same point. Outside Glasgow `set` gives for each road the pair of stations in `sets`, counted from 1 and 0 for none, and `times` the two drives in seconds, for those roads that have a pair. `night` lists the streets that differ at night: the steps from one to the next, and a `set` and two `times` for each. A station's `door` is where it meets the streets. `within` of `index.json`, and `within_night`, hold the metres of street for each 10 seconds of driving.

## The files
`arrivals.json` holds columns of whole numbers. For stretch `i`: `name[i]` (0 is no name, otherwise `names[name[i] - 1]`), `set[i]` (which stations, as numbers into `stations`), then one of `times` for each of those stations (drives in units of `unit_s`), and `sizes[i]` pairs of `points`, steps of 0.00001 degrees that go on from the line before. A stretch keeps only the stations that can send one of its first two engines in any plan and shift. The build reads its own file back and stops if any answer is more than 4 s off the full calculation. `model` holds the formula above, and `components/City3D/arrivals/arrivals.js` works out the rest in the browser.

`hours.json` (Scotland) and `hours-england.json` have `fires`, `deaths` and `rate` (per 1,000 fires: rate, low, high) for each hour.

## Rebuild
With `PINS='-p 3.13 --no-project --with-requirements data-pipeline/arrivals/requirements.txt'`:

1. `uv run $PINS data-pipeline/arrivals/learn.py` (about 5 minutes and 1 GB of downloads; London replaces two of its files every month, so their pins need a look)
2. `uv run $PINS data-pipeline/city3d/arrivals.py` (after every run of step 1 or of `sites.py`)
3. `uv run $PINS data-pipeline/city3d/risky_hours.py` (new workbooks each year: Scotland's in autumn, England's in summer)
4. `uv run $PINS data-pipeline/arrivals/road_tiles.py` (after every run of step 1 or of `sites.py`)
