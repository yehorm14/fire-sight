# Progress

## Current state
- **As of:** 2027-01-02
- **One map:** the 3D map is the whole site, flat from high up and 3D closer in ([ADR-008](docs/decisions/ADR-008-one-maplibre-map.md), PR #220). The owner approved its release on 2026-12-28. The release before it (PR #218) still had three pages: the overview, the Leaflet ward map and the 3D view. To undo it: [docs/DEPLOY.md](docs/DEPLOY.md#undoing-a-release).
- **Still untested:** a real phone, a screen reader, Safari itself, Firefox.
- **Branch status:** `main` = releases; `dev` = integration.
- **Health:** good; all Python and frontend tests pass in CI, which skips the three that need SEPA's PDFs, and ruff and ESLint are clean.
- **Next up:** try the live map on a real phone, with a screen reader and in Safari and Firefox. Owner decides whether to enable live explanations on Render (`EXPLAIN_LIVE_ENABLED=1` plus `OPENAI_API_KEY`; per-client limits now work, #91); owner confirms the #150 promotion thresholds before FY2026/27 data is published; owner records `DATAZONE_BOUNDARIES_SHA256` on the next pinned boundary download (#127). Drop `LEGACY_FORECAST_COLUMNS` from `glasgowzones.csv` with the next data release (#82).

## Session log (newest first)

### 2027-01-02: Small areas that follow the real streets
- **Why:** the work on the card of any place found that the outlines of the small areas were so simple that in Leeds 14 places in 100 got the numbers of the area next door.
- **Done:** from close by the map draws exact outlines, and a street's or a building's card goes by them. Places that get a neighbour's numbers fall from 11.1 to 1.0 in 100 in England, from 8.2 to 0.6 in Wales and from 4.5 to 1.5 in Scotland ([measured with 1.7 million postcodes](docs/UK_RISK.md#outlines)). A place close to the line of two councils is looked for in both.
- **Costs:** 15 MB in the repository. A visitor loads them only from close by, for the councils in view: about 40 KB for Leeds as it is sent.
- **Fixed on the way:** files of a council could be asked for twice while the map opened, and not at all when a council left the view and came back at once. The card of a small area no longer changes its title a moment after it opens. On a laptop a small area from a link or the list is framed beside its card, where half of it lay behind the card, and a window too small for a frame no longer brings the whole page down.
- **Kept:** from high up everything is drawn as before, and the numbers themselves did not change.
- **Not measured:** Northern Ireland, whose postcodes are not open data.
- **Not tested:** a real phone, a screen reader, Safari itself, Firefox.

### 2027-01-02: The three questions, answered for any place
- **Why:** the owner asked on 2027-01-01 for more work on the flow, the looks and the faults. A walk through the site as a first-time visitor, on a laptop and a phone, and a second view from another model found the same gap: the first screen promises three answers "for any place in the UK", but a postcode or a village could not be found, a pressed small area was called "Leeds 055B", and each kind of thing that was pressed had a card of its own that answered one question at most.
- **Search:** finds 1.7 million postcodes, 8,639 towns and villages and every ward of Great Britain ([guide](docs/FIND.md)). "&" and "and" are the same to it. Northern Ireland's postcodes are not open data, and the search says so.
- **One card for any place:** a street, a building, a small area and a postcode open the same card with the three questions: how likely fires are around it, who comes and how fast, and what is near. Where nobody has worked out the times it names the nearest fire station. "Simulate a fire and watch the engines" is its main button.
- **Names:** the small areas of England and Wales are called after their ward, with the number beside it. "Bristol, City of" is Bristol.
- **Numbers in words:** "About 7 in ten years" and "More than in 84 of every 100 small areas of England" in place of a score out of 100. The panel stays about the council while the card is about the place, where the panel used to change its subject.
- **On the map:** the place of a card has a pin or an outline. On a phone the card leaves more than half of the map in sight, and on its side it has the whole height beside the map.
- **Questions on a laptop:** each shows its map, as on a phone, and the one in view is underlined.
- **A lighter first visit:** the page asks for 21 files of its own, where it asked for about 42. The source records wait for the menu, and the height lines, flood list and ward text for a look at Glasgow.
- **Fixed on the way:** the keyboard's ring no longer lies over a place that was chosen from the search. Back closes a card before it leaves the view. A card starts at its top when the menu closes. A card on a tablet or a phone on its side keeps a pressed place in sight beside it.
- **Kept:** every feature and every link of before.
- **Looked at:** 1440x900, 820x1180, 384x629, 320x568 and 780x360, by day and at night, in a build on a computer without a graphics card.
- **Not tested:** a real phone, a screen reader, Safari itself, Firefox.

### 2027-01-01: Faults found by a full check
- **Why:** the owner asked for a thorough check of the whole repository: code, architecture, every feature, and above all how it looks and works. Everything was read, and every feature was tried at laptop, phone and tablet sizes.
- **Search:** Enter takes the first place found. A name is found without its dots, commas, apostrophes and hyphens ("st helens", "kings lynn", "stoke on trent").
- **Back:** choosing a city is a step of its own, so Back returns to the view before it. A view that Back returns to is shown exactly, where on a phone the map used to land a little lower each time.
- **Keyboard:** Enter or Space on the map picks what lies in its middle, marked by a ring. Before, areas, streets and buildings could only be pressed with a pointer.
- **What the page says:** at sea and abroad the panel says that no council lies there, where it said for ever that the scores were loading. The flood key no longer says that England and Wales have no zones when the map is too far out, the list of the nearest places asks to zoom in instead of listing places far away, and the riskiest hours are not offered for the whole UK, which has none. An engine that waits is "Sets off on" its street, not "0 km/h".
- **Glasgow:** arrival times and the risk by small area can be on together, and the card for the arrival times stays.
- **Less motion:** after "Next event" the engine's shape moves along with its sign.
- **Layout:** on a tablet all three questions fit in their bar. "Skip the map" was hidden behind the search on phones and tablets. On a phone on its side the card of a fire keeps its Close and Follow buttons in reach. "Menu" on a phone opens at its beginning.
- **Documents:** the README and ADR-017 gave the test on 2025/26 with inputs that were published during that year (23.2% and 46.0%). They now give what the forecast could have known: 22.9% of home fires and 45.7% of commercial building fires. One wrong figure each in [UK risk](docs/UK_RISK.md) and [arrivals](docs/ARRIVALS.md) is corrected.
- **Looked at:** the changed views at 1440x900, 820x1180, 768x1024, 384x629, 320x568 and 780x360, in a build on a computer without a graphics card.
- **Not tested:** a real phone, a screen reader, Safari itself, Firefox.

### 2027-01-01: A page that marks past predictions
- **Why:** the goal promises to show how well each claim has held up ([ADR-017](docs/decisions/ADR-017-one-goal-three-questions.md)), and the owner chose on 2027-01-01 to build it.
- **Done:** a page of its own at `/predictions/`, with links to it in the menu. For five past years in England and Scotland it shows where the fires happened against where they were forecast, the same for a list of areas by past fires alone, how the totals missed, and every council with its likely range and the councils furthest off. It names the locked forecast for 2026/27, its fingerprint and when it can be marked.
- **Found while building it:** the likely ranges of councils hold a little less often than the nine in ten they aim at (England's homes 87 to 91%), and far less in Scotland when the national total falls (other buildings 2020/21: 17 of 32). The model beats past fires alone in every year in England and in all but one in Scotland (other buildings 2020/21, 39.9% against 40.0%), by 0.5 to 3.9 in every hundred fires.
- **Next:** mark England's totals when the figures up to September 2026 are out (end of January 2027), and the ranking when the small areas are (summer 2027).
- **Going live:** not without the owner's yes.
- **Not tested:** a real phone, a screen reader, Safari itself, Firefox.

### 2026-12-31: A bottom bar on phones
- **Why:** on a phone the logo, the search, the zoom buttons, the menu button, the row of questions, the panel and a strip of choices under it all lay over the map. The owner asked for a different layout with smaller buttons, was shown four on 2026-12-31 and chose the first, the bottom bar.
- **Done:** on a phone the three questions and the menu are four tabs along the lower edge: "Fire risk", "What's there", "Engines" and "Menu". "Fire risk" and "Engines" each show their map, and the one in view is marked by a line as well as by its colour. "What's there" opens the menu at "What is there?", because its answers are many layers. The search runs across the top with the logo inside it. One card holds the figures and their choices: "Homes" or "Commercial buildings" and the years ahead are two short lists beside the name, which engine and which stations are two lists beside the number, and the hour of the day is at the foot of the card.
- **On its side:** the tabs stand as a rail at the left edge, with the logo above them and the menu below. The search and the card keep to the left beside the rail, and the card scrolls inside when it is longer than the screen is high.
- **Kept:** everything a laptop shows, which did not change. Every control still has 44 pixels to press. Glasgow's years keep their strip under the card. A window zoomed to 400% keeps the layout it had, where the page scrolls.
- **Differs from the picture the owner chose:** while a card says more than its figures, or on a screen lower than 560 pixels, the zoom buttons lie in a row beside a shorter search, so that they never lie under the card. On its side the zoom buttons are at the top right, not the lower right, clear of Glasgow's years. The tilt button, which the picture left out, is kept.
- **Glasgow's wards on a phone:** the number stands beside the ward's name, as away from the wards, which gives the map back the height the tabs take.
- **A frame that is drawn back stays in the free map:** `cameraOf` in `cityMap.js` drew a fitted frame back around the middle of the screen, so on a phone the lower end of a fire's frame slid under the card, and GitHub's browser check found the second engine there. The frame is now fitted again at the lower zoom, which centres it in the room. This also moves ward, council and fire frames on a laptop a little towards the middle of the free map.
- **Looked at:** 384 by 629 pixels (the owner's phone) at night and by day: the whole UK, Leeds, a council with a long name, 10 years ahead, arrival times, Glasgow's wards, a building's card, a street's card, moving traffic, the search and the menu. On its side at 780x300, 844x390, 720x450 and 568x320. Also 320x480, 320x568, 350x550 and 390x844, and the page without a map.
- **Not tested:** a real phone, a screen reader, Safari itself, Firefox.

### 2026-12-31: One switch for key places
- **Why:** "What is there?" had two switches that answer it together, one for care homes, schools and the like and one for hydrants and open water. [ADR-017](docs/decisions/ADR-017-one-goal-three-questions.md) makes them one switch with a filter.
- **Done:** the menu has one switch, "Key places and water". It brings both kinds onto the map. While it is on, two buttons under it, "Care homes, schools and other places" and "Hydrants and open water", each press one kind away or back. With both pressed away the switch is off.
- **Kept:** the links. `?essentials=1` and `?water=1` mean what they meant, so a link of before with one of them shows that kind, with the switch on and the other button not pressed. Nothing is downloaded for a kind that is not shown.
- **Looked at:** the menu at laptop size in Glasgow and at 384 by 629 pixels at night in Leeds, with the switch on.
- **Not tested:** a real phone, a screen reader, Safari itself, Firefox.

### 2026-12-31: The site opens on the whole UK
- **Why:** the goal is any place in the UK ([ADR-017](docs/decisions/ADR-017-one-goal-three-questions.md)), and the site opened on Glasgow's wards, so a reader from Leeds first saw a city that was not theirs. The owner chose the whole UK by fire risk as the opening view on 2026-12-31.
- **Done:** a link that names no place opens on the whole UK, with the councils in four reds. The panel reads "The whole UK", says what the colours mean and that a press on a council or a search gives its numbers. From that high up no council is singled out; closer in, the one in the middle is named as before. Glasgow keeps its wards and years: a link that names a ward, a year, a flood map or Glasgow's small areas and no place still opens on Glasgow, and "Glasgow" is in the menu and the search. Back to the bare address says "Showing the whole UK."
- **Fixed on the way:** Forward to a council that was chosen a moment before showed the opening view, because its entry had no camera yet. It frames the council, as its link does.
- **Joined with the smaller layout on phones:** the whole UK is framed between the bar of questions and the panel, on every screen. What is framed now starts under the bar, which lay over Shetland. The panel gets its words after the map is made and is higher then, so the opening view is fitted once more when the pieces change their size, for as long as nobody has moved the map, and without writing to the link. The map may reach south to 5 degrees north (25 before), which a phone of 320 by 568 pixels needs to hold the UK above its panel.
- **Changed on purpose:** a link of before with only `reach`, `traffic` or `hour` and no place now opens on the whole UK, where the panel says to zoom in to a city. The page writes the place into a link as soon as the map moves, so few such links exist.
- **Looked at:** the bare address at laptop size and at 384 by 629 pixels (the owner's phone), by day and at night, with 10 years ahead, a council pressed from the whole UK, and links with arrival times and with moving traffic and no place. Measured at 320x568, 350x550, 360x640, 384x629, 390x844, 768x1024, 844x390, 1366x650 and 1440x900: the UK lies clear of the bar and the panel.
- **Not tested:** a real phone, a screen reader, Safari itself, Firefox.

### 2026-12-31: The three questions on the first screen
- **Why:** the first screen showed a map and a menu button, and did not say what the site is for. A new reader should see at once what can be asked here, for any place in the UK ([ADR-017](docs/decisions/ADR-017-one-goal-three-questions.md)).
- **Done:** a bar under the logo and the search reads "For any place in the UK" and asks "Where are fires likely?", "What is there?" and "Who comes, and how fast?". Pressing one opens the menu at that question, with the keyboard on its heading. A question that cannot be answered where the reader is, is not asked. On a phone the bar is slim and slides sideways, and it gives its row to an open card. A question that the keyboard reaches slides into view, with its ring drawn inside the bar. A window lower than 480 pixels has no bar: the questions are in the menu.
- **Looked at:** laptop and phone size, by day and at night, the page without a map, and 18 window sizes with and without an open card: the bar overlaps no card, button or key, and the flood key is still whole.
- **Not tested:** a real phone, a screen reader, Safari itself, Firefox.

### 2026-12-31: A search on the first screen
- **Why:** a reader who knows a name and not where it is had to open the menu, find "Who comes to my street?" under the fire engines and be over the right city already. The way in belongs on the first screen ([ADR-017](docs/decisions/ADR-017-one-goal-three-questions.md)).
- **Done:** a search stands beside the logo. From three letters it lists the cities, the councils, Glasgow's wards and the streets of the city in view, and pressing one shows it on the map: a street with its card of who comes. It says where the streets are searched, and that postcodes are not searched yet. "Who comes to my street?" is gone from the menu, since the search does the same from anywhere.
- **Checked over real streets:** Glasgow, Leeds and Belfast at laptop and phone size, by day and at night.
- **Not built yet:** postcodes. They need a file of postcode districts from open data.
- **Not tested:** a real phone and its keyboard, a screen reader, Safari itself, Firefox.

### 2026-12-31: The menu follows the three questions
- **Why:** the menu was sorted by kind of data ("Fire engines", "Streets and places", "Floods", "Find out more"), so a reader had to know where a thing was kept. The site is arranged by what a reader wants to know ([ADR-017](docs/decisions/ADR-017-one-goal-three-questions.md)).
- **Done:** the groups are "Where are fires likely?", "What is there?", "Who comes, and how fast?" and "The map". Every switch and list of before is there, under the question it answers: the lists that were all under "Find out more" now sit beside their switches. The title of the page, its description and its heading state the goal in place of "fire risk in Glasgow and across the UK".
- **Checked over real streets:** Glasgow at laptop size, Leeds at phone size.
- **Not tested:** a real phone, a screen reader, Safari itself, Firefox.

### 2026-12-31: One switch for the simulated cars and people
- **Why:** cars and people are scenery of a typical day, not recorded data, and the menu should say so where they are switched on ([ADR-017](docs/decisions/ADR-017-one-goal-three-questions.md)). The owner asked for both several times, so both stay.
- **Done:** "Moving traffic" and "People walking" are one switch, "Moving traffic and people (simulated)". A link of before with one of the two still shows that one.
- **Not tested:** a real phone, Safari itself, Firefox.

### 2026-12-31: The list of high buildings in a ward is gone
- **Why:** it was a list for Glasgow only, and the card of a building already says how high it is and what that means for a crew. The owner chose on 2026-12-31 to cut what does not serve the goal.
- **Done:** "High buildings in this ward" is removed from the menu. The heights, the building card and the flood lists stay.
- **Going live:** not without the owner's yes to the release that removes it.

### 2026-12-31: The live flood warnings are gone
- **Why:** the site is about where fires are likely, what is there and who comes. A flood warning is the weather of one day, not the fire risk of a place. The owner chose on 2026-12-31 to cut what does not serve the goal.
- **Done:** the switch "Live flood warnings (England)", its list, key, card and circles are removed, with the file of area places, its pipeline step and the permission to ask the Environment Agency's warning service. A link with `warnings=1` still opens the same place. The flood zones stay.
- **Going live:** not without the owner's yes to the release that removes it.
- **Not tested:** a real phone, Safari itself, Firefox.

### 2026-12-31: A smaller layout on phones
- **Asked for:** the owner opened the live site on his own Android phone, the first real phone it was seen on, and said that the buttons are far too large there and asked for a different layout with smaller buttons.
- **Done:** on a phone every pill, the play button and the list of cities are drawn about 32 px high inside the 44 px that they still take to press. Rows of pills lie closer. Away from the wards the number stands beside the name and its sentence runs the whole width. The credit is a low line, the cards and the menu have smaller words. No words were removed. All of it is in `frontend/fire_website/src/components/glass/phone.css`.
- **Measured at his screen size (384 by 629):** the pieces under the map took 54% of the height on the UK map and take 41%; with arrival times 64% and now 48%; over the wards 41% and now 37%.
- **Looked at:** the UK map, the wards, arrival times, a building's card, a flood map and the menu at 320, 350, 360, 384, 390 and 600 wide: nothing overlaps, nothing scrolls sideways, and no control is smaller to press than before.
- **Not tested:** the phone itself, a screen reader, Safari itself, Firefox.

### 2026-12-31: One goal for the whole site
- **Asked for:** the owner wants a tool for firefighters to predict fires and see what is out there, and a place for curious people to learn, with one clear goal that every feature revolves around.
- **Done:** the goal, its three questions (where are fires likely, what is there, who comes and how fast) and a four-part test for features are written down ([ADR-017](docs/decisions/ADR-017-one-goal-three-questions.md)), and README, `CLAUDE.md` and the architecture guide state them. Documents only: the site is unchanged.
- **Decided:** the owner chose "Goal, cuts and a new first screen" on 2026-12-31. ADR-017 lists what stays, goes or is folded in.
- **Next:** one pull request per verdict of ADR-017, then the first screen with a purpose line, a search and the three questions, with a registry of layers. No new layer before that.
- **Going live:** nothing is removed from the live site without the owner's yes to that release.

### 2026-12-31: The fire prediction reaches 20 years
- **Asked for:** the owner wants the prediction to be shown to work and to look 5, 10, 15 and 20 years ahead, in every major UK city and wherever there is data.
- **Done:** away from Glasgow's wards the strip has "This year", "+5", "+10", "+15" and "+20" for every council and small area of the UK. The map shows each area's chance to be in the riskiest tenth by then, the drop the fires expected with a range that widens, and the menu a line of the next 20 years. In Glasgow "+20" beside the years leads there ([guide](docs/UK_RISK.md#years-ahead), [ADR-016](docs/decisions/ADR-016-years-ahead.md)).
- **Checked:** forecasts made again as they would have been in every year since 2010, against the fires that followed. Ten years later England's riskiest tenth still held 22.0% of home fires (by chance 10%, from past fires alone 20.2%).
- **Known limits:** small areas could be tested 15 years ahead at most, and only once that far; the page says so. National totals strayed so far in the past that the number for 2046/47 can be less than half of the expected one, or more than twice. A new yearly release needs the years ahead worked out again.
- **Going live:** the owner said yes on 2026-12-31, once checks pass.
- **Not tested:** a real phone, Safari itself, Firefox.

### 2026-12-31: Two features fewer, and one list of what is nearest
- **Asked for:** the owner wants no feature that is there only for its own sake. Asked which should go, the owner chose to remove two and merge the lists.
- **Removed, shop points:** the points were made up by the reader, and shop counts did not make the forecasts better. Their files, builder and proof are gone too; they stay in the history of the repository.
- **Removed, live council readings:** the yellow circles over Glasgow, many of them from dead detectors. The page no longer asks the council for anything. The moving traffic and the recorder of readings stay.
- **Merged:** the nearest fire stations, water and key places are one list, "Nearest to here". It covers the switches that are on.
- **Old links:** `traffic=live` shows the moving traffic, and `points` is dropped.
- **Not tested:** a real phone, Safari itself, Firefox.

### 2026-12-31: Flood zones in Scotland
- **Why:** the flood zones covered England and Wales only, so Edinburgh, Aberdeen and Dundee had none.
- **Done:** SEPA's flood map, the one that Glasgow's floods come from, draws rivers and the sea at medium (1 in 200 a year) and low likelihood (1 in 1,000) from zoom 11, in the colours of the other two. The pictures come straight from SEPA under the Open Government Licence, so nothing is stored here.
- **Known limits:** floods from heavy rain are not shown. Northern Ireland is not covered, and the key says so.
- **Going live:** the owner said yes on 2026-12-31 to more UK data, once all checks pass.
- **Not tested:** a real phone, Safari itself, Firefox.

### 2026-12-31: Find a street by name in every city
- **Done:** "Who comes to my street?" worked in Glasgow only. It now works in all 33 cities with arrival times, the nearest street of a name first, with its council and distance ([guide](docs/ARRIVALS.md)). In Belfast and where the map shows no city it says why there is nothing to find.
- **Checked over real streets:** Bradford at phone size, London at laptop size.
- **Known limits:** only streets that a fire engine can drive on, so pedestrian streets such as Coney Street in York are missing.
- **Going live:** the owner said yes on 2026-12-31 to more UK data, once all checks pass.
- **Not tested:** a real phone, Safari itself, Firefox.

### 2026-12-31: Arrival times in the largest cities
- **Asked for:** the owner wants every feature in the 30 largest cities of the UK, and wherever else there is data.
- **Done:** arrival times by street and the engine simulation work in 33 of the 34 cities of the menu instead of 12 regions with 17 of them. New are West Yorkshire and Leicestershire with both engines, fitted to the times the services publish, and Brighton, Cardiff, Derby, Hull, Milton Keynes, Peterborough, Plymouth, Portsmouth, Southampton, Stoke-on-Trent, Swansea and York ([guide](docs/ARRIVALS.md)).
- **Where data is missing the map says so:** ten of those services do not publish how many engines each station has, so only the first engine shows. Belfast's publishes nothing on its stations, so it has no times.
- **Checked over real streets:** Derby and Leicester at laptop size, Bradford, Cardiff, Swansea, Brighton and Belfast at phone size.
- **Known limits:** worked out, not recorded. In the twelve cities on their own the times were never checked against real ones.
- **Going live:** the owner said yes on 2026-12-31, once all checks pass.
- **Not tested:** a real phone, Safari itself, Firefox.

### 2026-12-31: People walking in the 30 largest cities
- **Asked for:** the owner wants every feature in the 30 largest cities of the UK, and wherever else there is data.
- **Done:** people walk, and the smaller through roads have cars, in 34 cities instead of 13 and 15. New are Bradford, Leicester, Wakefield, Coventry, Doncaster, Milton Keynes, Salford, Sunderland, Brighton, Wolverhampton, Derby, Hull, Stoke-on-Trent, Plymouth, Southampton, Swansea, Peterborough, Portsmouth and York, and walkers in Aberdeen and Dundee ([guide](docs/MOVING_UK.md)). All are in the list of cities in the menu.
- **Known limits:** a simulation, with shoppers fitted to Glasgow's street cameras. Parks and footpaths stay empty.
- **Going live:** the owner said yes on 2026-12-31, once all checks pass.
- **Not tested:** a real phone, Safari itself, Firefox.

### 2026-12-31: Maps that can be told apart
- **Asked for:** the owner found people and cars hard to see over the fire forecast, and could not tell 5 from 8 minutes on the map of arrival times.
- **Done, arrival times:** two greens for within 8 minutes, amber and brown for later, in place of four teals, and the minutes in words on the streets from close by ([guide](docs/CITY3D.md)).
- **Done, cars and people:** they are wider and have an edge that shows on every ground; people have one colour, dark by day and white at night, on every map. While they move, the fire colours and their key turn pale. Close in, each stands on a pale patch.
- **Done, forecast years:** the stripes are two tones of one colour, and no longer drown the streets.
- **Done, menu:** six places as buttons and every city in one list, so that more cities do not push the switches out of sight.
- **Checked over real streets:** Glasgow, London, Manchester, Leeds, Cardiff and Belfast, all but Cardiff at phone size, and by night in Glasgow, Manchester and Belfast; with floods, water and key places on at once. The arrival colours stay apart in a test for three kinds of colour blindness.
- **Known limits:** light green and amber have 2.7 to 2.8 times the contrast of the pale ground, just under the 3 of WCAG; the words on the streets make up for it from zoom 14.
- **Going live:** the owner said yes on 2026-12-31, once all checks pass.

### 2026-12-31: How smooth the map is for visitors
- **Asked for:** the owner chose to measure the map as well as the server.
- **Done:** when a visitor leaves, the page reports how long the map took, how evenly it moved, how fast it reacted and what failed ([guide](docs/MONITORING.md#the-map), [ADR-015](docs/decisions/ADR-015-smoothness-reports.md)). It does not say who they are or where they looked, and the credits say that it reports. A second dashboard shows it.
- **Tested:** in Chromium at laptop and phone size against a real Loki and Grafana, on made-up visits.
- **Needs:** the two settings on Vercel, which only the owner can add. Without them nothing is stored.
- **Going live:** the owner said yes on 2026-12-31.
- **Not tested:** a real phone, Safari itself, Firefox.

### 2026-12-31: Numbers from the live server
- **Asked for:** the owner wants to see with Grafana and Prometheus how the server is doing and how smooth everything is.
- **Done:** the API counts and times its requests, and sends the numbers to Grafana Cloud every minute while it is awake ([guide](docs/MONITORING.md), [ADR-014](docs/decisions/ADR-014-prometheus-metrics.md)). Nothing calls it for them, so it still goes to sleep. A dashboard shows whether it is awake, its requests, errors, speed and memory, and how many of Render's free hours it uses.
- **Tested:** with a real Prometheus and Grafana, on a made-up week of traffic; a store that refuses the numbers does not disturb the API.
- **Needs:** two settings on Render, which only the owner can add. Without them nothing is sent.
- **Known limits:** since the one-map release only "Why this ward" asks the API, so this says little about the map itself.
- **Going live:** the owner said yes on 2026-12-31.

### 2026-12-30: Who may live in a building in England or Wales
- **Asked for:** the owner wants as much data as possible for the whole UK.
- **Done:** the card of a pressed building shows how many people may live there, as a range, for 261,314 buildings in England and Wales ([guide](docs/PEOPLE.md)). Only Glasgow had this. It comes from the 2021 census and the ONS's list of addresses.
- **Known limits:** an estimate, right to within about 5% to 23% in the middle case. Houses, small blocks, halls, new flats and buildings that OpenStreetMap does not have show no number. The ranges were tested on blocks of flats, hardly on rows of houses.
- **Going live:** the owner said yes on 2026-12-31.
- **Not tested:** a real phone, Safari itself, Firefox.

### 2026-12-30: Engines tried over real streets
- **Asked for:** the owner wants the work on fires and engines to go on, and tested.
- **Tested:** a fire in each of the twelve cities over real streets, at noon and in ten of them at 03:00, at laptop and phone size; 3,600 fires at random places, 300 in each city. For 608 of those, in open country, no street is within 300 m and no engine is sent. For the others two engines come and their times lie in their ranges. The routes looked at over real streets lie within 1 m of a mapped one. For the 489 fires compared, none of the next eight stations would have been sooner.
- **Fixed, the view:** outside Glasgow the card is wider than the one the flight began with, and could hide the fire or a station on a laptop. The map now fits the ways of the engines again when it lands, unless someone has moved it.
- **Fixed, stations:** six stood in the wrong place, up to 580 m off, because England's list still gives an old position beside a newer postcode: Sheffield Central, Swindon, Woodbridge, Sandringham, Hicks Gate and Fowey. The roads of Sheffield and Bristol were worked out again. The inputs are the same.
- **Known limits:** a fire beside a dual carriageway counts as on it, so an engine can take a long way round to a place close by (about 1 in 80).
- **Going live:** the owner said yes on 2026-12-30.

### 2026-12-30: Weekday mornings on Glasgow's streets
- **Fault:** with the hours that went live today, streets were too quiet from 05:00 to 08:00 on weekdays. The council's detectors miss much of the early traffic on main roads.
- **Done:** weekdays from 07:00 to 19:00 follow the government's roadside counts again, and 05:00 and 06:00 are raised by the same step ([guide](docs/CITY3D.md#moving-traffic-and-people)). At 07:00 on a weekday 43% more cars are out than before. Evenings, nights and weekends stay as the detectors measured them.
- **Checked:** at places left out of the average, 4.0% of the vehicles by day are in the wrong hour, against 5.6% before.
- **Known limits:** nobody counts by the road at weekends, so early weekend mornings may be too quiet as well.
- **Going live:** the owner said yes on 2026-12-31.

### 2026-12-30: Nights in the other cities of the UK
- **Asked for:** the owner wants traffic in all major cities to be realistic, and 01:00 to differ clearly from midday.
- **Fault:** cities and towns without counts of their own at night borrowed half of it from an older Glasgow night, which was too quiet, most of all at weekends.
- **Done:** they now take the mean of Edinburgh's nights and of those that Glasgow's detectors measured ([guide](docs/MOVING_UK.md#how-far-to-trust-it)). In Manchester 01:00 goes from 11% to 14% of midday on a weekday, from 18% to 23% on a Saturday and from 22% to 29% on a Sunday.
- **Checked:** against Edinburgh's own counters and Lambeth's in London, the measured night fits better on weekdays, Saturdays and Sundays. At 05:00 and 06:00 on weekdays it did not, so those two hours are Edinburgh's alone.
- **Also:** the build gives Aberdeen and Dundee cars on their smaller through roads, since both are now in the list of cities.
- **Known limits:** still borrowed: no other city publishes its nights.
- **Going live:** the owner said yes on 2026-12-31.
- **Not tested:** a real phone, Safari itself, Firefox.

### 2026-12-30: Traffic that is seen to move
- **Asked for:** the owner found that yellow traffic looks like the roads of a common map, so that nobody notices that something moves.
- **Done:** from high up the traffic is violet, a little wider, and its streaks keep a gap, because on busy streets they closed up to a solid line. The night is as much emptier than the day as before. On the map of arrival times, people are now yellow, since violet means traffic.
- **Checked over real streets:** Edinburgh, London, Manchester, Birmingham, Leeds, Bristol, Cardiff, Belfast and Glasgow at 12:00 and 01:00; cars that queue, turn and give way in the first two and Belfast.
- **Known limits:** a car that turns can still brush a standing one in a narrow junction, and a lorry sometimes waits in the middle of one.
- **Going live:** the owner said yes on 2026-12-30.
- **Not tested:** a real phone, Safari itself, Firefox.

### 2026-12-30: Every feature in every city
- **Asked for:** the owner wants everything to work in every city, tested thoroughly.
- **Tested:** 14 views in each of 16 cities at laptop and phone size, on the live site and on `dev`; links, reload, Back and Forward; one hour for everything; feeds that fail and come back; visitors with older files; a building pressed over real streets in each city.
- **Fixed, times:** far from a station the usual time of an engine could lie outside its own range, and the second engine could come before the first ([guide](docs/ARRIVALS.md)).
- **Fixed, phones:** arrival times, the council and the "nearest" lists follow the part of the map that no card covers, and a city from the menu lands there.
- **Fixed, silence:** the map says when a place has no arrival times or no walkers, and when stations, key places, water or hydrants did not load, with Retry. A failure is forgotten once its layer is off.
- **Fixed, data:** 38 West Midlands stations lose the code before their name ("Lad - Ladywood"). The inputs are the same.
- **Also:** Aberdeen and Dundee are in the menu. The card of a building says that an area's rank counts fires, not fires for each home.
- **Known limits:** no walkers in Aberdeen and Dundee; no arrival times in Leeds, Cardiff and Belfast. From middling heights some walkers in covered markets show through a low roof.
- **Going live:** the owner said yes on 2026-12-31.
- **Not tested:** a real phone, a screen reader, Safari itself, Firefox.

### 2026-12-30: Every feature looked at, and polished
- **Asked for:** the owner wants all features to look good and be pleasant to use.
- **Done:** the menu is in groups (fire engines, streets and places, floods, the map, find out more), with "Start a fire" as its one yellow button. Cards close with a round button. Lists of blocks have one line each and a button at the right. The end of a card or of the menu fades while there is more below. "Start a fire" closes the menu, so that the map can be pressed, and the list of cities stays folded where the simulation already works. A credit that several layers ask for is written once.
- **Also in it:** on a phone, a place chosen from a list lands clear of the card (PR #247).
- **Then, over real streets:** on a laptop a fire or an engine could start behind the card at the left (4 of 8 places tried), and is now framed clear of it. On a phone the card of a building is shorter. Signs of key places wait until there is room, and no longer lie on top of each other.
- **Looked at:** every feature at laptop and phone size, some at tablet size, by day and night, over real streets in Glasgow, Edinburgh, London, Manchester, Birmingham and Bristol.
- **Going live:** the owner said yes on 2026-12-31.
- **Not tested:** a real phone, a screen reader, Safari itself, Firefox. The fade is not drawn by browsers without scroll timelines.

### 2026-12-30: Measured hours for Glasgow's streets
- **Asked for:** the owner chose to add the council's past traffic counts (2019 to 2023) to the moving traffic.
- **Done:** how the traffic on Glasgow's streets falls over a weekday and a weekend now comes from 470 of the council's detectors, October 2021 to September 2023 ([guide](docs/CITY3D.md#moving-traffic-and-people)). Nights and weekends were partly borrowed from Great Britain before. At 01:00 at the weekend 80% more cars are out than before, at 05:00 on a weekday about half as many.
- **Checked:** the two years agree within 0.9% of a day's vehicles. The hours in the source are UTC, which it does not say; they are turned into the time on the clock.
- **Known limits:** one street can differ from the average of all. Motorways, and the nights of other cities, still use the older hours.
- **Going live:** the owner said yes on 2026-12-30.

### 2026-12-30: The traffic recorder starts itself
- **Why:** GitHub started 2 of about 90 due runs in the recorder's first 24 hours.
- **Done:** each run starts the next, held back for 15 minutes by the timer of the environment `traffic-wait` ([guide](docs/TRAFFIC_LOG.md#how-it-runs), [ADR-013](docs/decisions/ADR-013-each-recorder-run-starts-the-next.md)). The schedule only starts the chain again if it broke.

### 2026-12-30: A place picked from a list stays clear of its card on a phone
- **Fault:** on a narrow screen a station, street or other place picked from a list in the menu came to rest under its own card.
- **Done:** the map now moves it above the card. Test in `CityView.test.jsx`.
- **Going live:** the owner said yes on 2026-12-30.
- **Not tested:** a real phone, Safari itself, Firefox.

### 2026-12-29: Scotland's burnt ground
- **Asked for:** the owner wants as much data as possible for the whole UK, and allowed NatureScot's download site.
- **Done:** a switch, "Burnt ground (Scotland)", draws 1,298 wildfires and burns of 5 hectares or more since 2018, with a card for each and a list of the largest wildfires.
- **Fixed on the way:** pressing a name far down a list in the menu on a laptop could push the sheet up, so that the card it opened was out of sight and the lower half was blank. The live site had this in every list. `check:city3d` now looks for it.
- **Known limits:** nothing in the data tells a wildfire from planned heather burning, except for the ones that a person mapped (92 of them), so only those are called wildfires. It is not complete, because clouds hide some fires. The file is replaced about once a year.
- **Going live:** the owner said yes on 2026-12-30.
- **Not tested:** real streets under it, a real phone, Safari itself, Firefox.

### 2026-12-29: Tall blocks of flats across the UK
- **Asked for:** the owner wants as much data as possible for the whole UK.
- **Done:** the switch for care homes, schools and other key places also shows 5,958 tall blocks of flats, 7 floors or more or 18 m or more, with their floors where the map has them ([guide](docs/PLACES.md)).
- **Known limits:** volunteers mapped them, so many are missing, and about half have no name. The largest file of places, central London, grew from 122 KB to 231 KB, so its limit went from 200 KB to 250 KB.
- **Going live:** the owner said yes on 2026-12-29.
- **Not tested:** a real phone, Safari itself, Firefox.

### 2026-12-29: A shorter key for the flood zones
- **Why:** with the flood zones on, the card took two thirds of a laptop's height.
- **Done:** the key keeps the two blues, the warning about single homes and the credit. What else a reader needs (the sea, defences, climate change) stands under the switch in the menu while it is on.
- **Going live:** the owner said yes on 2026-12-30.

### 2026-12-29: The riskiest hours in England
- **Asked for:** the owner wants as much data as possible for the whole UK.
- **Done:** with a council in England in view, "The riskiest hours" shows England's 427,133 accidental home fires and the 2,890 deaths in them by hour, 2010-11 to 2025-26 ([guide](docs/ARRIVALS.md#the-riskiest-hours)). It showed Scotland's before.
- **Known limits:** Scotland counts all home fires, so the two cannot be compared. The panel is hidden in Wales and Northern Ireland.
- **Going live:** the owner said yes on 2026-12-29.
- **Not tested:** a real phone, Safari itself, Firefox.

### 2026-12-29: Live flood warnings in England
- **Asked for:** the owner wants as much data as possible for the whole UK.
- **Done:** a switch, off at first, shows the Environment Agency's flood alerts and warnings in force, asked for again every 15 minutes. A pressed one shows its area and the agency's message. If a later request fails, the last list stays and says how old it is.
- **Then:** the list of warnings in the menu had plain buttons and now looks like the other lists.
- **Fixed after the release:** the outline of a pressed warning did not load for anyone who had opened the map before. The map's worker keeps the content policy of the release it was first loaded with, so the page now asks for the outline itself. No layer may give the map an address of a new site for shapes or vector tiles.
- **Known limits:** England only. Where each of the 4,225 areas is comes from a file of 2026-12-29: a newer area is listed without a place until `python -m flood_warnings.areas` is run again.
- **Going live:** the owner said yes on 2026-12-29.
- **Not tested:** a severe warning (none was in force), a real phone, Safari itself, Firefox.

### 2026-12-29: Fire engines in seven more English cities
- **Asked for:** the owner wanted all the major cities, with as much data as possible.
- **Done:** the simulation and the arrival times by street also work in Birmingham, Bristol, Liverpool, Manchester, Newcastle, Nottingham and Sheffield, each with the whole area of its fire service. How many engines each station has was read from what the services publish. Crews that only work by day are away at night ([guide](docs/ARRIVALS.md#the-seven-english-services)).
- **Checked:** the shares of home fires reached within 5, 8 and 10 minutes are within 8 points of the published ones in all seven.
- **Not covered:** Leeds, Bradford, Cardiff and Belfast, because no list of engines by station was found.
- **Going live:** the owner said yes on 2026-12-30.

### 2026-12-29: Cars that no longer drive into each other
- **Asked for:** the owner wanted cars that drive realistically.
- **Done:** cars change lane only where nobody is beside them, slot in from slip roads, give way where streets cross without a light, and see others that are part-way through a turn ([guide](docs/CITY3D.md)). One car that could not finish its turn no longer stops everyone further along the street.
- **Checked:** around one spot in central Glasgow at 12:00, pairs of about 540 cars that overlap and drive the same way fell from 2.15 to 0.74 at any moment. In central Edinburgh pairs that meet at an angle fell from 0.14 to 0.07, of about 170 cars.
- **Known limits:** most of what is left in Glasgow is streets over and under the motorway, which the map draws at one level. On some narrow streets the lines of the two directions lie so close that cars brush past each other.
- **Going live:** the owner said yes on 2026-12-30.

### 2026-12-29: People who wait to cross the road
- **Asked for:** the owner wanted people who walk and cars that drive realistically.
- **Done:** close in, people wait at the kerb for a gap or a red light, and drivers brake for whoever is in the road ([guide](docs/CITY3D.md)). On narrow streets people now keep to the pavement; they used to walk close to the middle.
- **Checked:** around one spot in Edinburgh at 12:00, moments with somebody inside a car fell from 121 to 79 in four and a half minutes, and on crossings from 59 to 24. In central Glasgow they hardly changed (41 to 39).
- **Known limits:** what is left is mostly people beside slow cars in narrow streets, and lines that begin in a road. Real crossings are not used yet.
- **Going live:** the owner said yes on 2026-12-30.

### 2026-12-29: Cars that turn at junctions
- **Asked for:** the owner wanted cars that drive realistically.
- **Done:** close in, a car whose street ends, or carries fewer on, turns into another one, and gives way to those who go first ([guide](docs/CITY3D.md)).
- **Known limits:** no open data says where cars turn, so the turns are made to fit the counts. Where those of neighbouring streets do not match, some cars still fade in or out. The high view of streaks is unchanged.
- **Going live:** the owner said yes on 2026-12-30.

### 2026-12-29: People walking in 12 more cities
- **Asked for:** the owner wanted the movement of people too, and as much data as possible beyond Glasgow.
- **Done:** walkers on the streets of Edinburgh, London and ten more cities, from residents, jobs and shops ([guide](docs/MOVING_UK.md#people-walking)). The rule for who is where by day was fitted to Scotland's census and tried across Glasgow and Edinburgh.
- **Known limits:** shoppers are fitted to Glasgow only, tourists are missing, and Belfast has no jobs.
- **Going live:** the owner said yes on 2026-12-30.

### 2026-12-29: Moving traffic across the UK
- **Asked for:** the owner wanted moving traffic in Edinburgh, London and the other major cities, with as much data as possible for all of the UK.
- **Done:** cars on all motorways, A roads and B roads of the UK, and on smaller through roads in 13 cities, each city with its own hours. London has its own figures and speeds. The menu flies to each of the cities ([guide](docs/MOVING_UK.md)).
- **Known limits:** nights outside Glasgow, Edinburgh and London are borrowed, Northern Ireland has no counts, and the ground outside Glasgow is flat.
- **Going live:** the owner said yes on 2026-12-30. Not tested on a real phone, in Safari or in Firefox.

### 2026-12-29: England's care homes from the official register
- **Asked for:** the owner wanted as much data as possible for all of the UK.
- **Done:** England's care homes are now those of the Care Quality Commission: 14,295, where names on other lists had found 8,630. The card says how many beds each is registered for ([guide](docs/PLACES.md)).
- **Known limits:** a sign stands in the middle of the postcode, and homes of one postcode share a sign. Scotland, Wales and Northern Ireland are as before, with many missing.
- **Going live:** the owner said yes on 2026-12-29.

### 2026-12-29: Open water and hydrants for the whole UK
- **Asked for:** the owner wanted as much data as possible for all of the UK.
- **Done:** the switch "Hydrants and open water" now covers 92,089 lakes, reservoirs and ponds and 16,600 mapped hydrants, where it had 25,341 and 791 in Scotland only ([guide](docs/WATER.md)). The page reads only the places and hydrants around the middle of the map.
- **Known limits:** outside Scotland only large reservoirs have a volume. The hydrants are those that volunteers mapped, and most are missing.
- **Going live:** the owner said yes on 2026-12-29.

### 2026-12-29: Fires by year across England and Scotland
- **Asked for:** the owner wants as much data as possible for the whole UK.
- **Done:** the menu shows the fires counted in each year for the council in view or the area pressed, homes or other buildings: England from 2017/18, Scotland from 2009/10, 40,727 small areas ([files](docs/UK_RISK.md#files)). 2.4 MB in all, one file per council, read only when opened.
- **Known limits:** Wales and Northern Ireland publish no fires by small area, so they have no such line. Scotland's other buildings include sheds and garages.
- **Going live:** the owner said yes on 2026-12-29.
- **Not tested:** a real phone, Safari itself, Firefox.

### 2026-12-29: Flood zones across England and Wales
- **Asked for:** the owner wants as much data as possible for the whole UK.
- **Done:** a switch, off at first and only outside Glasgow, draws flood zones 2 and 3 for rivers and the sea. The pictures come straight from the Environment Agency (from zoom 10) and Natural Resources Wales (from zoom 12), so nothing is stored here. The security policy allows those two services by their paths ([deployment](docs/DEPLOY.md)).
- **Known limits:** nothing shows while a service is down, and a notice then says so. A picture took 1 to 2 seconds when measured. England leaves flood defences out and Wales allows for climate change, so the two cannot be compared. Scotland outside Glasgow and Northern Ireland have none.
- **Going live:** the owner said yes on 2026-12-29.
- **Not tested:** a real phone, Safari itself, Firefox.

### 2026-12-29: Arrival times by street in London and three more cities
- **Asked for:** the owner wanted more of London and the UK.
- **Done:** "How soon fire engines arrive" and "Who comes to a fire here" also work in London, Edinburgh, Aberdeen and Dundee ([guide](docs/ARRIVALS.md#the-other-cities)). The ground pales there, so that the streets can be read.
- **Checked:** the times agree with the simulation of a fire on the same streets to within seconds.
- **Known limits:** as for the simulation. Streets can be pressed there but not yet found by name.
- **Going live:** the owner said yes on 2026-12-30.

### 2026-12-29: Start a fire and watch the engines come
- **Asked for:** the owner wanted a mode that simulates how fast engines get from their station to a fire, "like in real life".
- **Done:** a button in the menu, and on the card of a building or street, starts a fire. The two engines that would be there first drive along real streets at the speed of the chosen hour, with a clock, a choice of speeds and a map that can follow. It works in Glasgow, Edinburgh, Aberdeen, Dundee and London ([guide](docs/ARRIVALS.md#the-simulation)).
- **Checked:** against the arrival times on the same map, and against 700 real home fires in London, where half of the times were within 47 seconds.
- **Known limits:** it takes every engine to be in its station. In Scotland its times were never checked against real trips, because none are published. Other cities wait for lists of how many engines their stations have.
- **Going live:** the owner said yes on 2026-12-30.
- **Not tested:** a real phone, Safari itself, Firefox, a screen reader.

### 2026-12-29: Traffic that is as quiet at night as it should be
- **Asked for:** the owner wanted 01:00 and 12:00 to look completely different.
- **Done:** the data had 8% of the busiest hour at 01:00 on a street, but the map drew as many cars as fit at each hour, so at night it looked nearly as full as by day, most of all on a phone. Now it draws the same share at every hour, and the key says how much of the busiest hour is out. The switches and the hour also work outside Glasgow, ready for other cities.
- **Next:** the ground outside Glasgow is flat, so hills and bridges are missing there.

### 2026-12-29: The colour key marks no step without an area

- **Fault, seen on the live site:** close up outside Glasgow, with no area pressed, the key marked "0–49" as if it belonged to the council's percentage.
- **Done:** the key marks a step only once an area is pressed. Tests in `ukRisk.test.js` and `CityView.test.jsx`.
- **Going live:** the owner said yes on 2026-12-30.

### 2026-12-29: Cars that queue at the lights, and more lifelike walkers
- **Asked for:** the owner asked for cars and people that move realistically.
- **Done:** close in, cars speed up, keep their distance, slow for bends and queue at the 896 junctions and crossings with lights on OpenStreetMap, with brake lights, and buses wait at their stops. Walkers go at their own pace, some in pairs, bend their knees and keep to the pavement of wide roads. They are lilac while the streets are coloured by arrival times, since both were teal ([guide](docs/CITY3D.md#moving-traffic-and-people)).
- **Known limits:** when the lights change is made up, so queues are typical and not those of a street. Cars turn off by leaving the line, not by turning. Roads over and under each other are drawn on one level, as before.
- **Going live:** the owner said yes on 2026-12-30.
- **Not tested:** a real phone, Safari itself, Firefox.

### 2026-12-29: Care homes, schools and other key places
- **Asked for:** the owner wanted all the essential facilities on the map.
- **Done:** a switch, off at first, shows 10,218 care homes, 28,073 schools, 478 ambulance stations, 8,178 fuel stations and 313 battery sites across the UK. A card says what each is and which fire station is nearest, and the menu lists the nearest of each kind ([guide](docs/PLACES.md)).
- **Known limits:** care homes come from the food hygiene register and open maps, because the official registers could not be reached, so many are missing. Police stations, water works, substations and hazardous sites are left out on purpose.
- **Approved** by the owner to go live on 2026-12-29.
- **Not tested:** a real phone, Safari itself, Firefox, a screen reader.

### 2026-12-29: Shop points and London's building levels on the map
- **Asked for:** areas with shops such as vape shops or firework sellers marked as a higher risk, with points that can be adjusted, and a risk for a single building where possible.
- **Done:** "Shop points" in the menu adds the reader's own points to the commercial score, off until switched on, with what was found about each kind of shop beside its slider. The page always shows them apart from the model, and gives the 400 answers proved in Lean. In London, choosing commercial buildings and zooming in colours the listed buildings by level, and pressing any building there says its level or that it has none ([guide](docs/CITY3D.md#the-view)).
- **Also fixed:** on a phone, opening the whole city with the moving traffic or the arrival times on showed the UK map instead of Glasgow's.
- **Known limits:** London's outlines and the street map's buildings come from two maps, so a small part of a tower can stay pale. The levels need the street map. Buildings that come into view are coloured once the map rests.
- **Approved** by the owner to go live on 2026-12-29, which accepts ADR-010.
- **Not tested:** a real phone, Safari itself, Firefox, a screen reader.

### 2026-12-28: UK risk model, part 3: the learning loop and shop points
- **Asked for:** a model that learns by itself from each new result, checked with TLA+ and Lean; shop types whose points can be adjusted.
- **Done:** `learn.py` writes forecasts down before the fires are known, checks the new figures, marks them, and lets a rival replace the live model only after three clear wins and the owner's yes ([ADR-011](docs/decisions/ADR-011-learning-loop.md)). It takes exactly the steps of the rules checked with TLA+. Forecasts for 2026/27 are frozen. Vape shops, phone shops, shopping centres and firework sellers are counted per area, with a points rule proved in Lean.
- **Next:** England's small-area figures for 2026/27, expected in summer 2027, are the first to mark; London's can be marked from April 2027. The map still has to draw the points.

### 2026-12-28: UK risk model, part 2: single buildings in London
- **Asked for:** risk for a precise building where the data can carry it.
- **Done:** a small neural network gives each of London's 1.6 million buildings a level, homes left out ([ADR-010](docs/decisions/ADR-010-london-building-risk.md), [guide](docs/UK_RISK.md#single-buildings-in-london)). London is the only place in the UK whose fires are published to the metre.
- **Result:** 1 in 100 buildings held 44 to 45% of the next year's fires in three tested years, against 34 to 37% for a list by past fires. At the highest level about 1 building in 13 has a fire in a year.
- **Not done yet:** drawing it on the map; the owner's yes to go live.

### 2026-12-29: Hydrants and open water in Scotland
- **Asked for:** the owner wanted every body of water to say how much it holds, and hydrants on the map, for fire crews.
- **Done:** a switch, off at first, shows 25,341 lochs, reservoirs and ponds with their volume, whether it was measured or estimated, and where a road comes within 50 m of the shore. The 791 hydrants on OpenStreetMap show from street level. The menu and the card of a pressed building list the nearest of both ([guide](docs/WATER.md)).
- **Known limits:** most hydrants are missing: 450 of the 791 are in Aberdeen and 3 in Glasgow. All but 337 volumes are estimates; half of those tested were within a factor of 1.49. For planning only.
- **Approved** by the owner to go live on 2026-12-29, in one release with the two below.
- **Not tested:** a real phone, Safari itself, Firefox, a screen reader.

### 2026-12-28: How soon fire engines arrive, and the riskiest hours
- **Asked for:** the owner asked for who comes to a street, how far crews get at each hour, and the riskiest hours.
- **Done:** a switch colours Glasgow's streets by how soon the first or second engine usually arrives, at any hour, now and after the station changes decided in June 2026. A pressed street or block, or a street found by name, says who comes, with a range. The menu has home fires and deaths by hour, counted over 17 years ([guide](docs/ARRIVALS.md)).
- **Result:** 82% of streets see the first engine within 8 minutes of the call at 17:00 on a weekday, 81% after the changes; round Yorkhill it comes about 69 s later. On London fires the model had not seen, half of its times are within 45 s; in six other cities its usual time is 0 to 51 s off.
- **Known limits:** worked out, not recorded: nobody publishes times by street in Glasgow. It takes every engine to be at its station, so changes may come out too large (Govan 2023: 91 s here, 57 s in truth). The hours are for all of Scotland.
- **Approved** by the owner to go live on 2026-12-29.
- **Not tested:** a real phone, Safari itself, Firefox, a screen reader.

### 2026-12-28: Moving traffic and people
- **Asked for:** the owner asked for moving traffic, as a smooth flow or as cars that look like cars, and for the movement of people, from Google Maps where possible and from open data.
- **Done:** two switches in the menu, both off at first. From high up a smooth flow of streaks, from close by 3D cars, vans, lorries, buses and walking people, with headlights in Night mode, for each hour of a weekday or a day of the weekend. Built from government counts, the census, the travel survey and the places of shops, with the shoppers fitted to the city's street camera counts ([guide](docs/CITY3D.md#moving-traffic-and-people)). The council's live readings are now a choice under "Moving traffic" (`traffic=live`).
- **Known limits:** a simulation, not live. 558 of 859 km of streets carry an estimate, small residential streets have no cars, and the walkers on a street are typically 2 times out, up or down, at cameras kept out of the fit. Google's terms rule out its data on this map.
- **Approved** by the owner to go live on 2026-12-29.
- **Not tested:** a real phone, Safari itself, Firefox.

### 2026-12-28: A log of Glasgow's traffic
- **Asked for:** the owner approved saving the council's traffic readings about every 15 minutes.
- **Done:** a GitHub workflow saves them in the release `traffic-readings`, one file per day, and checks daily that it still does ([guide](docs/TRAFFIC_LOG.md), [ADR-012](docs/decisions/ADR-012-traffic-readings-in-a-release.md)). The page does not use them yet.
- **Next:** see if an account on the council's developer site gives past readings. After about eight weeks, around 2027-02-22, work out a typical day from the log.
- **Known limits:** GitHub starts some runs late and drops others.

### 2026-12-28: Smoother zoom, turning, fire stations and buildings
- **Asked for:** the owner wanted a zoom without jumps, a map that two fingers turn all the way round, clear blue signs for fire stations and key sites, and facts and an estimate for any building that is pressed.
- **Done:** layers fade in and out instead of switching, and the ground stays sharp during a zoom. Two fingers slid sideways turn the map in Chrome; a twist does it in Safari and on a phone. 1,932 fire stations, 205 emergency hospitals and 90 power stations have signs. A pressed building anywhere in the UK opens a card with its street, height, floors, ground area, what is inside, the nearest fire station and the fires of its area; 8,851 Glasgow blocks get a likely range of people too, which held 82% of the true counts in tests ([guide](docs/CITY3D.md#people-living-in-a-block)).
- **Known limits:** England's official station list has wrong places for about 1 in 20, so each was checked against its postcode and a second map. Outside Glasgow heights are what volunteers mapped, and there is no estimate of people. Chrome gives a page no trackpad twist.
- **Approved** by the owner to go live on 2026-12-28, after the UK map.
- **Not tested:** a real phone, Safari itself, Firefox, a screen reader.
- **Found by the release checks (PR #237):** a card on a low laptop screen covered the line of years, so it now ends above it; far blocks in a tilted view stayed in the ground; the chosen score was hard to read under the pointer. `check:city3d` now runs in five parts, because two of the four came within two minutes of the time limit.
- **Follow-up:** small blocks still appear at once at zoom 14 (docs/CITY3D.md, "Smooth zoom"). `buildings.py` can mark the large ones in the z14 tiles, and needs its source file from Zenodo for that.

### 2026-12-28: The UK on the map
- **Asked for:** the owner asked for the whole UK, for a map that zooms out further, and for facts in the menu that matter to fire crews or to the curious.
- **Done:** zooming out of Glasgow leads to the UK: councils from high up, 43,494 small areas from closer by, for home fires and for commercial buildings, each with its score, the fires expected in 2026/27 and what the numbers rest on ([guide](docs/CITY3D.md#the-view)). In Glasgow the same areas are a switch in the menu. "Tallest buildings" is now "High buildings": only blocks over 18 m, with the reason, and without the block counts and codes.
- **Known limits:** outside Glasgow the ground is flat and buildings come from the street map. The UK view needs WebGL 2.
- **Not tested:** a real phone, Safari itself, Firefox, a screen reader.

### 2026-12-28: UK risk model, part 1: every small area of the UK
- **Asked for:** the owner approved building the fire risk model for the whole UK: as precise as the data allows, by building where possible and by area elsewhere, with everything checked first.
- **Done:** `data-pipeline/uk_risk/` downloads the public files (pinned by hash), learns from England's 247,075 home and 69,129 commercial building fires and from Scotland's own, and writes a forecast for 2026/27 for 43,494 areas in all four nations as static files (#225, [ADR-009](docs/decisions/ADR-009-uk-area-risk-model.md), [guide](docs/UK_RISK.md)). The checks run in sealed containers, with small versions in CI.
- **Result:** the riskiest tenth of areas held 23% of home fires and 46% of commercial building fires of 2025/26, predicted from earlier years only (past fires alone: 22% and 44%). Scotland: 30% and 44%, two years ahead (29% and 44%). Wales and Northern Ireland publish no fires by small area, so their model is learned in England; its totals of home fires are within 3% of the real ones.
- **Weakest part:** commercial buildings in Northern Ireland, which rest on food premises only.
- **Not done yet:** single buildings, the yearly learning loop, points per shop type. The owner approved going live, together with the map, on 2026-12-28.

### 2026-12-28: dev-team 1.4.0
- **Done:** moved from dev-team 0.3 to 1.4.0. New map, feature guide and runtime diagrams, which `devteam check` compares with the code.
- **Next session:** rules for which part may import which are not set up yet.

### 2026-12-28: One map
- **Asked for:** the owner asked to drop the 2D map and make the 3D map the default: still 2D from high up, and 3D by itself when zoomed in.
- **Done:** the site opens on the map, flat over all of Glasgow. From zoom 12 to 14.5 it leans back into 3D with the zoom, and zooming out lays it flat again, also after the reader tilted it by hand (`tilt.js`). The overview, the Leaflet ward map and three packages are gone. "Why this ward" in the menu holds what the ward map alone had: the baseline score, what it is made of, the ward's DataZones and the explanation. The raised model of the wards now stands in for the map in browsers without WebGL2. Old links open their ward. The opening view needs 0.98 MB of city data on a wide screen (was 1.76 MB) and 0.68 MB on a phone. Pictures: [before](docs/city3d/glass-everywhere.jpg), [after](docs/city3d/one-map-after.jpg) (only roads near the centre are drawn in, because the street service is blocked where the pictures were taken).
- **Chosen without the owner:** the overview went too, so that the site opens straight on the map. It can come back.
- **Gone from the page:** colouring by baseline score, sample data, the sample premises and events, comparing years, pinning a ward and texture patterns. Their API routes stay ([ADR-008](docs/decisions/ADR-008-one-maplibre-map.md)).
- **Checks:** the `explorer-controls` job went with the pages it tested. `check:city3d` has new checks for the tilt and for old links.
- **Not tested:** a real phone, Safari itself, Firefox, a screen reader.

### 2026-12-28: The same glass on all three pages
- **Asked for:** the owner approved "glass drops" and its release, then asked for the overview and the ward map in the same design, a smaller lower strip and smaller pieces (above all on phones), and chose the "Frosted" glass out of four levels.
- **Done:** the pieces of the 3D view moved to `src/components/glass/` and all three views use them. **Overview:** the wards stand as a raised model of the city, taller and darker with their number; a drop with the two ways in and the key, a strip with the years, and the top five wards. **Ward map:** the map fills the window; the drop holds the ward, its number, the key and any notice; the strip holds the baseline and the forecast years; the menu holds the ward's details, layers, ranking, Night mode and the data source. Gone: the header, the search box (the drop's ward list takes its place), the side panel with three heights, the legend card and the "Loading street map" notice. A ward pressed on the map no longer opens a panel. Pictures: [before](docs/city3d/glass-other-pages.jpg), [after](docs/city3d/glass-everywhere.jpg) (the ward map without its streets, which are blocked where the pictures were taken; the 3D view with real roads added).
- **Known limits:** as below, the glass bends the map only in Chromium. A notice that arrives while a popup is open can cover its foot.
- **Not tested:** a real phone, Safari itself, Firefox, a screen reader.

### 2026-12-28: Glass over the map
- **Released:** #216, 2026-12-28 (merge 80b2b37), without the entry above.
- **Asked for:** the owner found the dashboard column still cluttered and its header the wrong colour, tried nine layouts, and chose "glass drops".
- **Done:** the map fills the window. A glass drop holds the ward, its number and the key; a low glass strip holds the years with a lens to drag; everything else is behind one Menu button. New eye logo. The overview and the ward map take the same plum, pale and yellow colours. On phones one finger now moves the map, and a chosen ward is framed clear of the glass. Failed flood tiles are named on the map even with the menu closed. The colours of the map's data are unchanged. Pictures: [before](docs/city3d/red-with-roads.jpg), [after](docs/city3d/glass-with-roads.jpg) (real roads, added for the pictures because the street service is blocked where they were taken), [overview and ward map](docs/city3d/glass-other-pages.jpg).
- **Known limits:** the glass bends what is behind it only in Chrome, Edge and other Chromium browsers; Safari and Firefox blur it. The credit that Ordnance Survey asks for, for the street names in the lists, is now in the menu with those lists.
- **Not tested:** a real phone or graphics card, Safari itself, Firefox, a screen reader.

### 2026-12-28: Red, and far less on the page
- **Asked for:** the owner liked the map but not the logo, found the 3D page cluttered and plain, and wanted a colour range that is not blue and works for colourblind people.
- **Done:** a new logo (a flame with a map pin's eye). Fire counts use one red from pale to dark on the 3D view, the ward map and the overview; a test simulates three kinds of colour blindness. The header is deep red and the greens are gone from all three pages. The 3D page is the map at full height and one dashboard column, with the ward's count in its map colour; the bottom bar and the credits row are gone, floods are one menu, and the lists, help and sources are closed rows. Three places instead of six. Floods are blue, buildings pale grey, traffic yellow. Pictures: [before](docs/city3d/red-before.jpg), [after](docs/city3d/red-after.jpg), [with roads and water drawn in](docs/city3d/red-with-roads.jpg) (real roads, added for the picture because the street service is blocked where it was taken).
- **Known limits:** the baseline risk scale on the ward map (yellow to maroon) was left alone, so both scales there now end in dark red; the legend's title says which one is shown.
- **Not tested:** a real phone, Safari itself, Firefox, a screen reader.

### 2026-12-28: Finishing the 3D view's design
- **Done:** the hills can be read: height lines every 10 m from the committed terrain (`contours.py`), stronger shading, and a "Cathkin Braes" place. On phones the header is one line, the fires legend sits under the map instead of on it, the map is taller and the ten tallest blocks are in a closed list. On wide screens the header lines up with the page and the credits take one row. The zoom buttons follow Night mode. Pictures: [before](docs/city3d/finish-before.jpg), [after](docs/city3d/finish-after.jpg), [with the street map](docs/city3d/finish-with-streets.jpg).
- **Checks:** `check:city3d` expected "readings have" where the traffic panel has said "1 reading has" since the entry below; it now takes both.
- **Known limits:** the height lines stop at the ward boundaries, and the ground was smoothed over about 21 m, so they are for reading the hills and not for measuring. They add 0.3 MB to the opening view (1.76 MB of city data before compression on a wide screen, limit 3 MB).
- **Not tested:** a real phone, Safari itself, Firefox, a screen reader.

### 2026-12-25: Small faults after the third release
- **Done:** keyboard focus stays on the page after every Retry button on the overview and the ward map; the map keeps its place when late data arrives after the person has moved it; popups stay clear of the "Retry wards" notice and, at 375x553 and 360x560, of the zoom buttons; the 3D traffic card shows the current reading; the ward link field follows the view; wording fixes in the ward search, the traffic panel and the baseline explanation; two tests no longer depend on when mocked data arrives.
- **Known limits:** a popup opened while the half sheet is open can sit under the sheet on phones. "Retry streets" and the wards Retry in the 3D view were not checked for focus.
- **Not tested:** a real phone, Safari itself, Firefox, a screen reader.

### 2026-12-25: Popups, slow devices and a daily limit
- **Done:** map popups open above the markers and clear of the page's controls (#208; at 1440x900 and 1280x800 every premises popup was partly covered); on phones the street map notice no longer covers popups or pushes the 3D flood key off the first screen; the 3D street style and traffic keep an answer that arrives while the page is frozen (#209); live explanations have a limit per visitor per day, default 15, and read the visitor's address by position on Render (#210; live explanations stay off).
- **Known limits:** at 375x553 and 360x560, with the street map failing, the Zoom in button covers a popup's close button. The address by position has not been checked on the live service ([steps](docs/DEPLOY.md#per-client-identity-behind-renders-proxy)).
- **Not tested:** a real phone, Safari itself, Firefox, a screen reader.
- **Released:** #212, live 2026-12-25 14:30. Smoke check 20 of 20, live browser check clean, all 10 jobs passed on `main`.

### 2026-12-25: Improvements after the release
- **Done:** the year comparison runs forwards when the last forecast year is chosen (#200; it showed falls as rises); map popups work by keyboard and show event end dates (#201, #204); premises advice without broken sentences (#202); forecast wards keep their colour in the 3D view (#194); steadier UI tests (#192); dependency updates (#193, `maplibre-gl` and `playwright` unchanged); tests for the manifest writer and the ward lookup builder (#203).
- **Fixed after a CI failure:** `check:city3d` part 4 failed three times at one ward, once on `main` straight after the release. A page frozen by a long 3D frame aborted requests whose answer had already come. `useApiResource.js` now counts its 15 s limit in steps. The fault was reproduced locally; that it caused the CI failures is inferred.
- **Known limits:** `cityStyle.js` and `traffic.js` still use one timer each (fixed in #209). Not tested in Firefox or with a screen reader.
- **Next:** ideas for the owner in #196 to #199.

### 2026-12-25: 3D view released
- **Done:** PR #189 merged `dev` into `main` (14098e9). Smoke check 20 of 20 PASS. In headless Chromium the overview, ward map and 3D view showed no console errors, failed requests or policy violations. Vercel serves the `.pbf` and `.geojson` files compressed.
- **Not tested:** a real phone, a screen reader, Safari itself, Firefox.
- **Blocked:** the limits branch waits for one line in `backend/.env.example` from the owner.
- **Next:** the manual tests above, then measure memory and frame rate on a phone.

### 2026-12-24: 3D city view, release 1
- **Contains:** a separate view at `/?view=3d` beside the Leaflet map (ADR-007, accepted): 23 wards, 61,470 building blocks on LiDAR terrain with relief; dwelling fires by year, 2009/10 to 2028/29, with forecasts marked; SEPA flood extents (rivers, surface water and small watercourses, coast; three likelihoods) with the touched blocks and streets listed; optional live council traffic; text form and keyboard route for everything on the map; phone layout; fallback without WebGL2; source records and credits. Static data built by `data-pipeline/city3d/` ([contract](docs/CITY3D.md)). Since review: the map no longer waits for the street style, and a failed street style costs only the streets, with Retry; a click or hover on the map picks the block drawn under the pointer in tilted views too, where MapLibre's own hit test named blocks behind the camera.
- **Decisions (owner, 2026-12-23):** SEPA's flood layers are published with the credits SEPA requires; a `traffic=1` link loads the council readings at once.
- **Known limits:** each building is one flat-topped block from a 2020 to 2021 laser scan, so newer buildings are missing; no roof shapes. No buildings are drawn below zoom 13, so most whole-ward views show none. Zoomed out, less surface water is drawn than SEPA maps. SEPA statements were taken from the coastal download and the all-sources document only. The council feed states no unit or time zone. One curved block is drawn about 8 m high at one end. CI skips the three tests that read SEPA's guidance PDFs, which it does not have.
- **Follow-ups (2026-12-24):** CI runs the geo tests, `check:city3d` (then four parts) and `check:city3d-buildings`; the data files under `/data/city3d/` are revalidated before reuse; the smoke check covers the 3D view; a failed traffic request is tried once more; Dependabot leaves `maplibre-gl` versions alone. The first Linux run of the new CI jobs (PR #183) failed in three of the four `check:city3d` parts: canvas screenshots took longer than Playwright's 30 s limit; at 320x568 the flood key ended below the first screen with Linux text rendering (the map is now shorter on such phones); and the simulated finger moved nothing. The check now waits longer, and where a simulated finger scrolls no page at all it says so and relies on what the page does with a finger on the map. All five 3D jobs then passed on GitHub's Linux runners with Node 22 (PR #183).
- **Polish (2026-12-24):** the map now gives up height for the flood key on screens up to 359 px wide and 500 to 620 px high (was 340 px and 600 px); the check has a second simulated finger (separate touch events) for where the first scrolls no page, and waits for queued drawing before a screenshot. None of these three has run on Linux yet. A real finger swipe (a simulated finger that scrolls the page) has only been tested on macOS so far.
- **Not tested:** a real phone or GPU, a screen reader, Safari, Firefox.
- **Next:** try it on a real phone, with a screen reader and in Safari and Firefox; measure memory and frame rate on a phone; review whether both map stacks are still needed. Screenshots: `docs/city3d/`.

### 2026-12-22: Forecast model experiment (offline)
- **Done:** four candidate ward forecast models compared on the pinned FY2025/26 series ([report](docs/FORECAST_EXPERIMENT_2026-12.md), code in `data-pipeline/experiments/`, test in `backend/tests/test_forecast_experiment.py`). None is ready to promote.
- **Unchanged:** released forecasts, manifest, evaluation report and promotion rules.

### 2026-12-18: Render proxy hops measured (#91)
- **Done:** logged client identity on the live Render service. Render presets `FORWARDED_ALLOW_IPS=*` (spoofable), the peer is `127.0.0.1`, and `X-Forwarded-For` ends with a Cloudflare edge and a Render 10.x hop. `render.yaml` now trusts loopback, `10.0.0.0/8` and Cloudflare's ranges; verified live that the client's own address is resolved and forged entries are ignored. Test pins the observed hop chain to the `render.yaml` value. #91 closed.
- **In progress:** none.
- **Blocked:** none.
- **Decisions:** live explanations stay off (`EXPLAIN_LIVE_ENABLED=0`) until the owner chooses to turn them on.

### 2026-12-16: Recruiter cleanup release (v1.0.0)
- **Done:** cold-start retry so a sleeping Render API shows the wake hint for up to 90 s instead of an error (#173, PR #174 and the review fix); live-explanation client admitted before construction and closed after each call (#134, PR #175); dead CSS and the unused `TopRiskAreas` component removed (#82, PR #176). 76 stale branches deleted (all had merged or closed PRs). Feature, redesign and refactor issues closed as not planned (#63 to #66, #86, #87, #139, #140, #149).
- **In progress:** none.
- **Blocked:** #91 needs a Render deploy with `EXPLAIN_LOG_CLIENT_IDENTITY=1` to find the proxy CIDR; the code side is done and live explanations stay off on Render until then.
- **Decisions:** #82's refactor items (WardRankRow, splitting WardExplorer, code-splitting, tokens, pipeline `common.py`, notebook) are out of scope for a fixes-only release.

### 2026-12-16: Fix sprint (sections 1 to 4 of the owner's fix list)
- **Done:** security #127 #133 #135 #136; bugs #137 #138 #141 #142 #143 #144 #145; checks and docs #147 #148 #150 #151. One PR per issue into `dev` (PRs 154 to 168), each independently reviewed. #146 was already cleared on 2026-12-15.
- **In progress:** none.
- **Blocked:** none.
- **Decisions:** #150 promotion rules are a proposal for the owner to confirm; #141 regenerated `glasgowzones.csv` from the committed inputs (only `drivers` changed, new `score_contributions`), owner may re-run from raw downloads to confirm.
- **Follow-ups noted in reviews:** smoke check compares Model and Sample, so it fails against a sample-only deployment; ward DataZone list cache is not bound to a release; ruff default rules beyond E4/E7/E9/F not yet adopted; tied 0.1-point contributions are listed in weight order.

### 2026-12-15: Onboarding
- **Done:** documentation created (`CLAUDE.md`, `docs/architecture.md`, `docs/engineering.md`, ADR-001 to ADR-006); diagnosis written; 22 open issues triaged; 6 new issues proposed (3 more dropped after advisor review); ADR-006 added.
- **In progress:** none.
- **Blocked:** none.
- **Decisions:** [ADR-001](docs/decisions/ADR-001-precomputed-data-read-only-api.md), [ADR-002](docs/decisions/ADR-002-hash-pinned-offline-pipeline.md), [ADR-003](docs/decisions/ADR-003-react-vite-leaflet-frontend.md), [ADR-004](docs/decisions/ADR-004-render-api-vercel-frontend.md), [ADR-005](docs/decisions/ADR-005-opt-in-live-explanations.md), [ADR-006](docs/decisions/ADR-006-weighted-trend-release-model.md)
- **Next session:** #142, #145, #143 in sequence; then #141 and N1 (Dependabot).
