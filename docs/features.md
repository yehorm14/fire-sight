# Features

## Run the app

- Start: `.venv/bin/python -m uvicorn main:app --app-dir backend --port 8000` and, in a second terminal in `frontend/fire_website`, `npm run dev`
- Ready when: http://127.0.0.1:8000/api/ready answers with 200 and http://localhost:5173 shows the map
- Stop: Ctrl-C in both terminals
- Test data: the committed release. No keys or accounts are needed. The API has no database and writes nothing. Without internet only the streets, their names and live traffic are missing

## What it does

### See fires per ward and year

- Open: http://localhost:5173
- Do: choose a ward in the list, drag the year, then press play
- Expect: the ward framed on the map, its number of fires, and the word forecast for years after the last recorded one
- Also try: 390 px wide, Night mode, keyboard only, reduced motion (play steps one year at a time)
- Code: `frontend/fire_website/src/components/City3D/fires/useFires.js#useFires`, `frontend/fire_website/src/components/City3D/fires/YearStrip.jsx#YearStrip`
- Diagram: [Opening the map](diagrams/open-the-map.md)

### Move from flat to 3D

- Open: http://localhost:5173
- Do: zoom in on the centre, press a building, then zoom out again
- Expect: the map leans back from zoom 12 to 14.5 and lies flat again when far out, and a card opens for the block
- Also try: tilting by hand first, a browser without WebGL2 (a raised model of the wards)
- Code: `frontend/fire_website/src/components/City3D/tilt.js#tiltFollower`, `frontend/fire_website/src/components/City3D/cityMap.js#createCityMap`
- Diagram: [Opening the map](diagrams/open-the-map.md)

### Learn about a building

- Open: http://localhost:5173/?at=55.8475,-4.2560,16.3,50,0
- Do: press a building, then zoom out, go to another town and press one there
- Expect: its street, height, floors, ground area, what is inside, the nearest fire station and the fires of its area; in Glasgow also a likely range of people
- Also try: a building whose height nobody has mapped, a garage (no estimate), a phone (the building stays in sight above its card)
- Code: `frontend/fire_website/src/components/City3D/building/BlockCard.jsx#BlockCard`, `frontend/fire_website/src/components/City3D/building/look.js#lookAt`
- Diagram: none, because it only reads what the map already holds and two small files

### Find the fire stations

- Open: http://localhost:5173/?at=55.86,-4.25,12.5,0,0
- Do: press a blue sign, then the name of the next nearest station
- Expect: its engines and crew in Scotland, and the map moves to the next one
- Also try: `signs=0`, a hospital, a power station
- Code: `frontend/fire_website/src/components/City3D/sites/useSites.js#useSites`
- Diagram: none, because it is one file and its signs

### See the risk across the UK

- Open: http://localhost:5173
- Do: zoom out until the whole UK shows, press a council, then zoom in until its small areas show and press one
- Expect: the councils in four reds, then the areas, with a score as a rank inside the nation, the fires expected in a year and what the numbers rest on
- Also try: "Commercial buildings", a place at sea, `?place=E08000035`, `?place=nonsense`, "Risk by small area" in Glasgow
- Code: `frontend/fire_website/src/components/City3D/uk/useUk.js#useUk`, `data-pipeline/uk_risk/release.py#publish`
- Diagram: [Opening the map](diagrams/open-the-map.md)

### Give areas with certain shops your own points

- Open: http://localhost:5173/?place=E08000035&risk=buildings
- Do: open the menu, then "Shop points", switch it on, move a slider and press an area
- Expect: the colours change, and the area's card says "62 = model 57, your shop points +5" with the shops it has
- Also try: "Homes" (the points do nothing there), an area without such shops, `points=9,9,9,9` in the link (ignored)
- Code: `frontend/fire_website/src/components/City3D/uk/shopPoints.js#withPoints`, `frontend/fire_website/src/components/City3D/uk/ShopPoints.jsx#ShopPoints`
- Diagram: none, because it is one rule and one panel

### See which buildings in London have a raised risk

- Open: http://localhost:5173/?risk=buildings&at=51.5145,-0.0900,15.5,55,0
- Do: press a coloured building, then a pale one
- Expect: the listed buildings in three reds, and a card that says the building's level, or that it has none
- Also try: "Homes" (no levels), a building outside London (the card says nothing about a level), zooming out past 14
- Code: `frontend/fire_website/src/components/City3D/uk/london.js#levelOf`, `data-pipeline/uk_risk/release_london.py#main`
- Diagram: none, because the files are drawn as they are

### Share what is on screen

- Open: http://localhost:5173/?ward=S13002976&year=2020
- Do: choose another ward, press Back, then reload
- Expect: the ward, year and view of the link each time
- Also try: a ward that doesn't exist, an old link with `view=ward`, a year out of range
- Code: `frontend/fire_website/src/components/City3D/useCityLocation.js#useCityLocation`
- Diagram: none, because it only reads and writes the address

### See why a ward stands where it does

- Open: http://localhost:5173, then Menu, then "Why this ward"
- Do: press "Show DataZones", then "Explain this ward"
- Expect: a score out of 100, what it is made of, the DataZones, and a text about the chosen year
- Also try: the API stopped (it says it is waking the server, then offers Retry), another ward while it loads
- Code: `frontend/fire_website/src/components/City3D/ward/WardEvidence.jsx#WardEvidence`, `backend/main.py#explain`
- Diagram: [Why this ward](diagrams/why-this-ward.md)

### See floods

- Open: http://localhost:5173, then Menu
- Do: choose a flood map and a likelihood
- Expect: the water on the map, what the map can't tell you, and lists per ward
- Also try: `?flood=nonsense`, Night mode, a flood file that fails to load
- Code: `frontend/fire_website/src/components/City3D/flood/useFlood.js#useFlood`, `data-pipeline/city3d/floods.py#build_scenario`
- Diagram: [From public data to the site](diagrams/data-release.md)

### See live traffic

- Open: http://localhost:5173, then Menu
- Do: switch traffic on
- Expect: readings with their time, or a plain message that the council's service did not answer
- Also try: switching it off while it loads, no internet
- Code: `frontend/fire_website/src/components/City3D/traffic/useTraffic.js#useTraffic`
- Diagram: none, because it is one request to the council that is tried twice

### Know if the service is healthy

- Open: http://127.0.0.1:8000/api/ready
- Do: read the answer, then change one number in `data-pipeline/output/glasgowzones.csv`, run `.venv/bin/python backend/data_contract.py`, and put the file back with git
- Expect: 200 with a ready release, and a named problem for the changed file
- Also try: `scripts/smoke_check.py` against the live site
- Code: `backend/main.py#readiness_report`, `backend/data_contract.py#check_all`
- Diagram: [From public data to the site](diagrams/data-release.md)
