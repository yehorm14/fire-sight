# Features

## Run the app

- Start: `.venv/bin/python -m uvicorn main:app --app-dir backend --port 8000` and, in a second terminal in `frontend/fire_website`, `npm run dev`
- Ready when: http://127.0.0.1:8000/api/ready answers with 200 and http://localhost:5173 shows the map
- Stop: Ctrl-C in both terminals
- Test data: the committed release. No keys or accounts are needed. The API has no database and writes nothing. Without internet only the streets, and their names are missing

## What it does

### See fires per ward and year

- Open: http://localhost:5173/?year=2026
- Do: choose a ward in the list, drag the year, then press play
- Expect: the ward framed on the map, its number of fires, and the word forecast for years after the last recorded one
- Also try: 390 px wide, Night mode, keyboard only, reduced motion (play steps one year at a time)
- Code: `frontend/fire_website/src/components/City3D/fires/useFires.js#useFires`, `frontend/fire_website/src/components/City3D/fires/YearStrip.jsx#YearStrip`
- Diagram: [Opening the map](diagrams/open-the-map.md)

### See how past predictions held up

- Open: http://localhost:5173/predictions/?nation=england&fires=homes&year=2021/22
- Do: choose Scotland, another kind of fire and another year, then a council in the list or under "Furthest off"
- Expect: a hundred dots for where the fires happened against where they were forecast, the share in the riskiest tenth beside what past fires alone would find, five years of a council with its likely range, and the locked forecast for 2026/27 with its fingerprint. It says that the past years are replays
- Also try: 384 px wide, a dark system theme, `council=E08000019`, the links to it in the menu under "Where are fires likely?" and "How far to trust the scores"
- Code: `data-pipeline/uk_risk/record.py#main`, `frontend/fire_website/src/components/TrackRecord/TrackRecord.jsx#TrackRecord`
- Diagram: none, because it is one page that reads one file for each nation

### Move from flat to 3D

- Open: http://localhost:5173/?at=55.8606,-4.2508,11.2,0,0
- Do: zoom in on the centre, press a building, then zoom out again
- Expect: the map leans back from zoom 12 to 14.5 and lies flat again when far out, and a card opens for the block
- Also try: tilting by hand first, a browser without WebGL2 (a raised model of the wards)
- Code: `frontend/fire_website/src/components/City3D/tilt.js#tiltFollower`, `frontend/fire_website/src/components/City3D/cityMap.js#createCityMap`
- Diagram: [Opening the map](diagrams/open-the-map.md)

### Learn about a building

- Open: http://localhost:5173/?at=55.8475,-4.2560,16.3,50,0
- Do: press a building, then zoom out, go to another town and press one there
- Expect: a card with its street, height, floors, ground area, what is inside and in Glasgow a likely range of people. Under it the three questions: how likely fires are in the small area around it, which engines come and how fast, and what is near
- Also try: a building whose height nobody has mapped (one line says what is not known), a garage (no estimate), a phone (the building stays in sight above its card), a phone on its side (the card beside the map)
- Code: `frontend/fire_website/src/components/City3D/building/BlockCard.jsx#BlockCard`, `frontend/fire_website/src/components/City3D/place/PlaceCard.jsx#PlaceCard`, `frontend/fire_website/src/components/City3D/building/look.js#lookAt`
- Diagram: none, because it only reads what the map already holds and two small files

### Ask the three questions of any place

- Open: http://localhost:5173/?place=E08000035
- Do: press a small area. Then search for "ls6 2ue", and press "Simulate a fire and watch the engines" on its card
- Expect: one kind of card for an area, a street, a building and a postcode. It is called after what was pressed, says where that is ("Postcode in Headingley & Hyde Park, Leeds"), and answers the three questions of the first screen about it. The small area is outlined, and a pin stands on a street or a postcode
- Also try: "Show care homes, schools and water" on the card (they join what is near), a place without arrival times such as Powys (its nearest fire station in a straight line), an area of Scotland and of Northern Ireland, "+10" with an area open (its chance in that year), Back (the card closes), Night mode
- Code: `frontend/fire_website/src/components/City3D/place/PlaceCard.jsx#PlaceCard`, `frontend/fire_website/src/components/City3D/place/Likely.jsx#Likely`, `frontend/fire_website/src/components/City3D/place/placeLayer.js#placeLayer`
- Diagram: [Opening the map](diagrams/open-the-map.md)

### Find the fire stations

- Open: http://localhost:5173/?at=55.86,-4.25,12.5,0,0
- Do: press a blue sign, then the name of the next nearest station
- Expect: its engines and crew in Scotland, and the map moves to the next one
- Also try: `signs=0`, a hospital, a power station
- Code: `frontend/fire_website/src/components/City3D/sites/useSites.js#useSites`
- Diagram: none, because it is one file and its signs

### See what is nearest

- Open: http://localhost:5173/?water=1&essentials=1&at=55.86,-4.25,13,0,0
- Do: open the menu, then "Nearest to here", and press an entry
- Expect: one list with fire stations, open water, hydrants, care homes, schools and the rest, with distances from the middle of the map
- Also try: one of the three switches off (its part goes, and a line says how to get it back), all three off (no list), another city
- Code: `frontend/fire_website/src/components/City3D/NearestPlaces.jsx#NearestPlaces`
- Diagram: none, because it lists what the layers have already loaded

### Find water for a fire engine

- Open: http://localhost:5173/?water=1&at=57.3,-4.45,9.5,0,0
- Do: press a loch, then open "Nearest to here" in the menu and press one in the list. Then switch "Key places and water" off and on in the menu, and press "Care homes, schools and other places" under it
- Expect: each loch labelled with how much it holds, a card that says if that was measured or estimated, and where a road reaches the shore. The one switch brings the water and the key places together, and each of the two buttons under it presses one kind away or back
- Also try: `?water=1&at=57.148,-2.105,15,60,0` (hydrants in Aberdeen), a pond without a volume, a building while the switch is on, `?water=1&at=54.36,-2.94,10.5,0,0` (Windermere, which has no published volume), Plymouth (`&at=50.375,-4.14,15,0,0`, hydrants)
- Code: `frontend/fire_website/src/components/City3D/water/useWater.js#useWater`, `data-pipeline/water/build.py#main`
- Diagram: none, because it reads fixed files and draws them

### Find care homes, schools and other key places

- Open: http://localhost:5173/?essentials=1&at=55.865,-4.28,14.2,55,0
- Do: press a white sign, then open "Nearest to here" in the menu and press one in the list
- Expect: white signs with a blue picture, the name of each from closer by, and a card that says what it is, which fire station is nearest and where the entry comes from
- Also try: London (`&at=51.5,-0.12,13,0,0`), where a care home also says its beds and a tall block of flats its floors, the open sea (nothing listed), the switch "Key places and water" off (nothing downloaded), and on again (the water comes with it, until "Hydrants and open water" is pressed away)
- Code: `frontend/fire_website/src/components/City3D/essentials/useEssentials.js#useEssentials`, `data-pipeline/places/build.py#main`
- Diagram: none, because it reads fixed files and draws them

### See the flood zones of Great Britain

- Open: http://localhost:5173/?at=51.505,-0.09,11.5,0,0
- Do: open the menu and switch on "Flood zones (Great Britain)"
- Expect: dark blue for flood zone 3 and pale blue for zone 2 over the areas, and a key that says what they mean and who made them
- Also try: Cardiff (`?zones=1&at=51.485,-3.18,12.6,0,0`), zooming out past 10 (the key asks to zoom in), Edinburgh, Aberdeen and Dundee (`?zones=1&at=55.975,-3.17,13,0,0`: medium and low likelihood from rivers and the sea), Belfast (the key says there is no such map), Glasgow (SEPA's own flood map is in the menu instead)
- Code: `frontend/fire_website/src/components/City3D/flood/zones.js#useZones`
- Diagram: none, because it draws the pictures of three public map services

### See how many people may live in a building in England or Wales

- Open: http://localhost:5173/?at=53.79513,-1.52726,17,0,0
- Do: press the long block in the middle, then a house
- Expect: the block says "About 275 to 370", with "Estimate from the 2021 census. Not a count of who is inside now." The house says "No estimate for this building"
- Also try: London, Cardiff, Edinburgh and Belfast (no such line at all), a file failing to load (the line is left out)
- Code: `frontend/fire_website/src/components/City3D/building/people.js#usePeople`, `data-pipeline/residents_ew/build.py#main`
- Diagram: none, because it reads one fixed file for each part of the map

### See Scotland's burnt ground since 2018

- Open: http://localhost:5173/?burnt=1&at=57.4,-3.8,10,0,0
- Do: press a dark patch, then open the menu, "Scotland's largest wildfires since 2018", and press one
- Expect: charcoal patches with an orange edge, and a card with the month, the size and who found it. Only those that a person mapped are called wildfires
- Also try: night mode, a phone, the switch off (nothing is downloaded), England (nothing is drawn, and the key says Scotland only)
- Code: `frontend/fire_website/src/components/City3D/burnt/useBurnt.js#useBurnt`, `data-pipeline/burnt_ground/build.py#main`
- Diagram: none, because it reads one fixed file and draws it

### See the risk across the UK

- Open: http://localhost:5173
- Do: read the panel, press a council, then zoom in until its small areas show and press one
- Expect: the page opens on the whole UK with the councils in four reds, and the panel reads "The whole UK" and says what the colours mean. A pressed council shows its numbers. From closer by the areas show. A pressed one is outlined, and its card says how many fires to expect in a year, how that ranks inside the nation and what the numbers rest on, while the panel stays about the council
- Also try: "Commercial buildings", "+10" years, a council from the list in the panel, a place at sea, `?place=E08000035`, `?place=nonsense`, Back to the bare address (the whole UK again), "Glasgow" in the menu and then "Risk by small area", a link of before that names a year, a flood map or a ward of Glasgow and no place (`?year=2020`: it still opens on Glasgow), a phone, Night mode
- Code: `frontend/fire_website/src/components/City3D/uk/useUk.js#useUk`, `data-pipeline/uk_risk/release.py#publish`
- Diagram: [Opening the map](diagrams/open-the-map.md)

### Look up to 20 years ahead

- Open: http://localhost:5173/?at=53.795,-1.76,11,0,0
- Do: press "+5", "+10", "+15" and "+20", press an area, then open the menu and "The next 20 years in Bradford"
- Expect: fewer dark areas with each step, because less is known; a chance, the fires expected and a range that widens; from "+15" the words "A rough guide". In the menu a line with the counted years, the expected ones and the likely range
- Also try: "+20" beside the years of Glasgow's wards and then "Wards", "Commercial buildings", Cardiff, Belfast, a phone, the numbers as a table
- Code: `frontend/fire_website/src/components/City3D/uk/useOutlook.js#useOutlook`, `data-pipeline/uk_risk/outlook.py#release`
- Diagram: none, because it reads fixed files and draws them

### See the fires of past years in England and Scotland

- Open: http://localhost:5173/?place=E08000035
- Do: open the menu, then "Fires by year in Leeds", and move the slider under the bars. Then zoom in and press a small area
- Expect: one bar for each year, the count of the chosen year in words, and the same for the area once one is pressed
- Also try: "Commercial buildings", Edinburgh (`?place=S12000036`, 16 years), Cardiff (`?place=W06000015`, no such line, because Wales publishes no fires by small area)
- Code: `frontend/fire_website/src/components/City3D/uk/FiresByYear.jsx#FiresByYear`, `data-pipeline/uk_risk/history.py#main`
- Diagram: none, because it reads one file and draws it

### See which buildings in London have a raised risk

- Open: http://localhost:5173/?risk=buildings&at=51.5145,-0.0900,15.5,55,0
- Do: press a coloured building, then a pale one
- Expect: the listed buildings in three reds, and a card that says the building's level, or that it has none
- Also try: "Homes" (no levels), a building outside London (the card says nothing about a level), zooming out past 14
- Code: `frontend/fire_website/src/components/City3D/uk/london.js#levelOf`, `data-pipeline/uk_risk/release_london.py#main`
- Diagram: none, because the files are drawn as they are

### Share what is on screen

- Open: http://localhost:5173/?ward=S13002976&year=2020
- Do: choose another ward, press Back, then reload. Then choose a city in the menu and press Back
- Expect: the ward, year and view of the link each time, exactly where the map was
- Also try: a ward that doesn't exist, an old link with `view=ward`, a year out of range
- Code: `frontend/fire_website/src/components/City3D/useCityLocation.js#useCityLocation`
- Diagram: none, because it only reads and writes the address

### See why a ward stands where it does

- Open: http://localhost:5173/?ward=S13002976, then Menu, then "Why this ward"
- Do: press "Show DataZones", then "Explain this ward"
- Expect: a score out of 100, what it is made of, the DataZones, and a text about the chosen year
- Also try: the API stopped (it says it is waking the server, then offers Retry), another ward while it loads
- Code: `frontend/fire_website/src/components/City3D/ward/WardEvidence.jsx#WardEvidence`, `backend/main.py#explain`
- Diagram: [Why this ward](diagrams/why-this-ward.md)

### See floods

- Open: http://localhost:5173/?ward=S13002976, then Menu
- Do: choose a flood map and a likelihood
- Expect: the water on the map, what the map can't tell you, and lists per ward
- Also try: `?flood=nonsense`, Night mode, a flood file that fails to load
- Code: `frontend/fire_website/src/components/City3D/flood/useFlood.js#useFlood`, `data-pipeline/city3d/floods.py#build_scenario`
- Diagram: [From public data to the site](diagrams/data-release.md)

### Watch the traffic and the people move

- Open: http://localhost:5173/?traffic=1&people=1&hour=8&day=weekday&at=55.8609,-4.2518,13,30,0
- Do: zoom in on a main street, then play the day or choose the weekend. In the menu, "Moving traffic and people (simulated)" switches both off and on together
- Expect: violet streaks for traffic, with gaps between them, and dark ones for people (white in Night mode), all with an edge that stands out from any ground, over fire colours that turn pale while something moves, flowing along the streets from high up; from close by cars, vans, lorries and buses that queue at red lights with their brake lights on, and people who walk at their own pace, some in pairs; more at 08:00 than at 03:00, and a line that says it is simulated. Outside the 34 cities of the menu, in Reading for example, there are cars only, and that line says so
- Also try: Bradford, York or another city from "All cities" in the menu, at 01:00 and at 12:00 (http://localhost:5173/?traffic=1&people=1&hour=1&day=weekday&at=55.9505,-3.1905,13,0,0), Night mode (headlights), reduced motion (everything stands still), a phone, a link of before with `traffic=1` alone (the cars alone, until the switch is used)
- Code: `frontend/fire_website/src/components/City3D/moving/useMoving.js#useMoving`, `frontend/fire_website/src/components/City3D/moving/movingLayer.js#addMoving`, `frontend/fire_website/src/components/City3D/moving/drive.js#createDriving`, `frontend/fire_website/src/components/City3D/moving/turns.js#exitsOf`, `frontend/fire_website/src/components/City3D/moving/crossing.js#createCrossing`, `frontend/fire_website/src/components/City3D/hour/useHour.js#useHour`, `data-pipeline/city3d/traffic_flow.py#add_flow`, `data-pipeline/city3d/traffic_lights.py#add_lights`, `data-pipeline/city3d/people_flow.py#walking_share`, `data-pipeline/moving_uk/cars.py#add_flow`, `data-pipeline/moving_uk/people.py#by_day`
- Diagram: [From public data to the site](diagrams/data-release.md)

### Ask one of the three questions

- Open: http://localhost:5173/
- Do: press "Who comes, and how fast?" in the bar under the search, then "Where are fires likely?", then "What is there?"
- Expect: the bar reads "For any place in the UK" and the three questions. The first two each bring their map, and the one in view is underlined. "What is there?" turns on the key places and the water. The menu opens at the question that was pressed, and the keyboard is on its heading
- Also try: a window zoomed to 400% (no bar, the questions are in the menu), a browser without WebGL2 (only the questions that can be answered there), Night mode
- Code: `frontend/fire_website/src/components/City3D/questions.js#questionsFor`, `frontend/fire_website/src/components/City3D/CityLayout.jsx#CityLayout`
- Diagram: [Opening the map](diagrams/open-the-map.md)

### Use the map on a phone

- Open: http://localhost:5173/?place=E08000035 in a window 384 pixels wide and 629 high (or the browser's phone view)
- Do: press "Engines" in the bar along the lower edge, then "Fire risk", then "What's there". On the card choose "Commercial buildings" and "+10 years" from the two short lists beside the name
- Expect: the search runs across the top with the logo inside it. One card over the bar holds the number, the name, the key and the choices; no second strip lies under it. "Engines" shows how soon engines arrive, with the hour of the day at the foot of the card; "Fire risk" brings the risk map back; "What's there" opens the menu at "What is there?". The tab of the map in view is marked. "Menu" is the last tab
- Also try: the phone on its side (the tabs stand at the left edge with the logo above them, and the search and the card keep to the left), a building, a street or an area pressed (its card takes the place of the figures and leaves more than half of the map in sight; on its side the card has the whole height beside the map), Glasgow's wards (the years keep their strip under the card), Night mode, a window wider than 700 pixels (the row of questions under the search again)
- Code: `frontend/fire_website/src/components/glass/useMedia.js#BAR`, `frontend/fire_website/src/components/City3D/CityLayout.jsx#CityLayout`, `frontend/fire_website/src/components/glass/ListPill.jsx#ListPill`, `frontend/fire_website/src/components/glass/bar.css`
- Diagram: [Opening the map](diagrams/open-the-map.md)

### Use the map with the keyboard

- Open: http://localhost:5173/?place=E08000035
- Do: press Tab until the map has the ring of the keyboard, move it with the arrow keys, then press Enter
- Expect: a small ring marks the middle of what is free of the cards, and Enter opens what lies in it, as a press there does
- Also try: Space, plus and minus, Shift with the arrow keys, a street or a building from close by, a phone with a keyboard, "How to use the map" in the menu
- Code: `frontend/fire_website/src/components/City3D/pickByKeyboard.js#pickByKeyboard`, `frontend/fire_website/src/components/City3D/cityMap.js#createCityMap`, `frontend/fire_website/src/components/City3D/MapHelp.jsx#MapHelp`
- Diagram: none, because it is one step

### Find a place by name or postcode

- Open: http://localhost:5173/
- Do: type "leeds" in the search at the top and press Enter, which takes the first place found. Then type "park row" and press the nearest Park Row. Then type "g12 8qq"
- Expect: the map moves to Leeds, and the search lists the streets of West Yorkshire by that name, the nearest first, with their council and distance. The street opens with its card, and the keyboard is on the map. The postcode opens with its card and a pin
- Also try: a town or village ("otley"), a ward ("headingley"), a council ("powys"), a postcode without its space or half typed ("ls62ue", "LS6"), one that is not in use ("LS6 9ZZ") and one of Northern Ireland ("BT1 5GS"), which each say so, a name without its dots, commas and hyphens ("st helens", "kings lynn", "stoke on trent"), Back (the view before the search), a ward of Glasgow ("calton"), Belfast (`?at=54.5968,-5.9301,12,0,0`: no streets are known there), from high up (it says to find the city first for a street), Escape, a phone (the field is short until it is used), Night mode
- Code: `frontend/fire_website/src/components/City3D/find/FindPlace.jsx#FindPlace`, `frontend/fire_website/src/components/City3D/find/find.js#findPlaces`, `frontend/fire_website/src/components/City3D/arrivals/useStreetNames.js#useStreetNames`
- Diagram: [Opening the map](diagrams/open-the-map.md)

### See how soon a fire engine arrives

- Open: http://localhost:5173/?reach=now-first&hour=17&day=weekday&at=55.8606,-4.2508,12.5,0,0
- Do: choose "Second engine", then "After the changes", play the day, then zoom in and press a street
- Expect: streets in dark green (up to 5 minutes), light green (5 to 8), amber (8 to 10) and brown (longer), with the minutes in words from close by, the share of them reached within 8 minutes, and a card that says who comes first and second, with a range
- Also try: the link without its `at` (the whole UK, and the panel says to zoom in to a city), a street by name in the search at the top, in Glasgow and in another city ("church" in Bradford), a street in Yorkhill (its station closes), Night mode, a phone, Cardiff (`at=51.4811,-3.1791,12.5,0,0`: the first engine only, and why), Belfast (`at=54.5968,-5.9301,12.5,0,0`: it says why there are no times), and another city: http://localhost:5173/?reach=now-first&hour=17&day=weekday&at=51.5322,-0.1058,14.5,45,0
- Code: `frontend/fire_website/src/components/City3D/arrivals/useArrivals.js#useArrivals`, `frontend/fire_website/src/components/City3D/arrivals/useCityArrivals.js#useCityArrivals`, `frontend/fire_website/src/components/City3D/arrivals/WhoComes.jsx#WhoComes`, `data-pipeline/city3d/arrivals.py#stretches`
- Diagram: [From public data to the site](diagrams/data-release.md)

### Start a fire and watch the engines come

- Open: http://localhost:5173/?at=55.8606,-4.2508,14,0,0, then Menu, then "Start a fire, and watch the engines come"
- Do: press a street, let it run, change the speed, press "Follow", then change the hour
- Expect: two engines that set off after the call, drive along real streets, slow for bends and junctions, and arrive at the times on the card; at 03:00 they set off later and drive faster than at 17:00
- Also try: London, Birmingham, Manchester, and Crosby in Liverpool at 12:00 and 03:00 (its crew only works by day), a place outside them (it says so), "Simulate a fire and watch the engines" on the card of any place, reduced motion (a button steps from event to event), Night mode, a phone, a road file failing to load (it offers Retry)
- Code: `frontend/fire_website/src/components/City3D/engines/useEngines.js#useEngines`, `frontend/fire_website/src/components/City3D/engines/simulation.js#simulate`, `frontend/fire_website/src/components/City3D/engines/enginesOnMap.js#addEngines`, `data-pipeline/arrivals/road_tiles.py#main`
- Diagram: [From public data to the site](diagrams/data-release.md)

### See the riskiest hours

- Open: http://localhost:5173/?at=55.86,-4.25,11,0,0, then Menu, then "The riskiest hours"
- Do: move the hour, or press a bar
- Expect: most fires from 16:00 to 20:00, most deaths for each fire at night, the counts for the chosen hour, and a table
- Also try: Leeds (`?at=53.8,-1.55,11,0,0`), which shows England's own hours, Cardiff (`?at=51.48,-3.18,11,0,0`), where the panel is not there, and the hours file failing to load (it offers Retry)
- Code: `frontend/fire_website/src/components/City3D/arrivals/RiskyHours.jsx#RiskyHours`, `data-pipeline/city3d/risky_hours.py#rate`
- Diagram: none, because it is one file that is loaded and drawn

### Log the city's traffic

- Open: https://github.com/yehorm14/fire-sight/actions/workflows/traffic-recorder.yml
- Do: open the newest finished run on the branch `traffic-recorder`, then the release [traffic-readings](https://github.com/yehorm14/fire-sight/releases/tag/traffic-readings)
- Expect: a line such as "1000 readings saved", one run that waits, and one file per day whose name says how many quarter-hours it holds
- Also try: `python3 data-pipeline/traffic_log/record.py try`, which asks the council once and saves nothing
- Code: `data-pipeline/traffic_log/record.py#save`, `data-pipeline/traffic_log/record.py#start_next`
- Diagram: none, because it is one request whose answer is added to one file

### Know if the service is healthy

- Open: http://127.0.0.1:8000/api/ready
- Do: read the answer, then change one number in `data-pipeline/output/glasgowzones.csv`, run `.venv/bin/python backend/data_contract.py`, and put the file back with git
- Expect: 200 with a ready release, and a named problem for the changed file
- Also try: `scripts/smoke_check.py` against the live site
- Code: `backend/main.py#readiness_report`, `backend/data_contract.py#check_all`
- Diagram: [From public data to the site](diagrams/data-release.md)

### See how the server is doing

- Start: `docker compose -f monitoring/compose.yaml up --build`, with Docker running and ports 8000, 9090 and 3000 free
- Open: http://localhost:3000
- Do: choose "Last 15 minutes", then send the test traffic from [the guide](MONITORING.md#try-the-servers-dashboard-on-your-own-computer)
- Expect: Awake, Ready, and requests that rise within a minute
- Also try: stopping the API (Asleep within two minutes), sample data only (Not ready, and failed requests)
- Code: `backend/metrics.py#Metrics`, `backend/metrics_push.py#MetricsPusher`
- Diagram: [How it works](MONITORING.md#how-it-works)

### See how smooth the map is for visitors

- Open: the live map, then the "Fire Sight map" dashboard in Grafana Cloud
- Do: move the map for a moment, switch to another tab, and reload the dashboard
- Expect: one more visit, with its loading time and frames per second
- Also try: a phone, and "Why this ward" after the server has slept (a wait of up to a minute)
- Code: `frontend/fire_website/src/smoothness/smoothness.js#createSmoothness`, `frontend/fire_website/api/smoothness.js#POST`
- Diagram: [How it works](MONITORING.md#how-it-works)
