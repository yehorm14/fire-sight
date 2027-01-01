# ADR-017: One goal, three questions, and a test for every feature

- **Status:** accepted (the owner chose "Goal, cuts and a new first screen" on 2026-12-31)
- **Date:** 2026-12-31
- **Advisor review:** pending

## Context
Fire Sight began as a Glasgow map of dwelling fires for planners. In December 2026 it grew to the whole UK and to about thirty features: a risk forecast for 43,494 small areas, recorded fires by year, arrival times by street in 33 cities, an engine simulation, key places, water, floods, burnt ground, moving cars and people, live traffic and more. Each was asked for and each works, but nothing said what they are for together.

The owner described the purpose on 2026-12-31: a tool for firefighters to predict fires and to look at the key infrastructure and what is out there, and a place where curious people see the statistics about fires and learn. It should have one clear goal, and every feature should revolve around it.

A review of the live site on that day found:

- The first screen shows Glasgow's wards, with no line that says what the site is for and no way to search for a place.
- The menu has 13 switches and more than a dozen lists and panels, sorted by kind of data, not by what a reader wants to know.
- Several features answer no question about fire, or are simulations drawn in the same way as recorded data.
- Glasgow has its own versions of things the UK view also has: three views of risk, two paths for arrival times, two flood systems and two year controls.
- README, `CLAUDE.md` and the architecture guide still described the Glasgow dashboard.

"Predict" needs care. The UK model ranks areas, it does not foresee a fire. In the test on 2025/26, with only what was published before that year, the riskiest tenth of England's areas held 22.9% of home fires, against 21.7% when areas are ranked by their past fires alone, and 45.7% of commercial building fires against 43.6% ([UK risk](../UK_RISK.md)). That is useful for deciding where to look first, and it is all the site may claim.

## Decision
Fire Sight has one goal: for any place in the UK, it shows where fires are likely, what is there, and how fire cover reaches it, from open data, and it shows how well each claim has held up.

That gives three questions, and the site is arranged by them:

1. **Where are fires likely?** Recorded fires, and the forecast with its tested error.
2. **What is there?** Buildings, people, key places, water and hazards such as floods.
3. **Who comes, and how fast?** Stations, engines and arrival times.

Trust sits under all three: every figure names its source, its date, and for a model its tested error.

The two audiences get the same map. A professional takes away a ranked list and its evidence. A curious reader learns why fires cluster and what a fire service weighs up. Neither gets a dispatch tool: the site still says "In an emergency call 999" and makes no claim that a fire service uses it.

A feature belongs only if it passes all four parts of this test:

1. It answers one of the three questions, and says which.
2. It is recorded data, or a model with a stated and tested error. Anything else is scenery and must look like scenery.
3. It works where the reader is, and says so plainly where it does not.
4. A reader can learn something from it or act on it.

## Options considered
| Option | Pros | Cons |
|---|---|---|
| One goal, three questions and a test (chosen) | Every feature has a place or goes; the first screen can say what the site is for; one design for all cities | Features that took days to build are removed or folded in; the menu and the first screen are rebuilt |
| Keep everything and only rearrange the menu | No work is lost | The site stays a collection; simulations still look like data; Glasgow's second copies stay |
| Two sites, one for professionals and one for learning | Each can speak to its reader | Two things to keep up to date from the same data; the professional's evidence is what teaches the curious reader |
| Stay a Glasgow dashboard | Small and finished | Throws away the UK model, which is the part that is tested and locked in advance |

## Consequences
What the test decides for the features of 2026-12-31. Each line is its own pull request, and nothing is removed from the live site without the owner's yes to that release.

| Feature | Verdict |
|---|---|
| UK risk by small area | Stays, and becomes the opening view |
| Recorded fires by year | Stays, as one design for Glasgow and the UK |
| Glasgow's ward forecast to 2028/29 | Goes: the UK model covers Glasgow with a tested error. The recorded years stay |
| "Why this ward" | Folds into the card of an area |
| Riskiest hours, London's building levels, burnt ground | Stay |
| Shop points, Glasgow's live traffic circles | Go (the owner's yes of 2026-12-31) |
| 3D buildings and the building card | Stay, and grow into one sheet for a building, a street or an area |
| The two switches for key places | Become one switch with a filter |
| "High buildings in this ward" | Goes: the building card and the key places say it |
| Flood zones | One background switch. Glasgow's stored flood maps can go, since SEPA's map covers Scotland |
| Live flood warnings | Go: weather of the day, not fire risk of a place |
| Arrival times and station changes | Stay. Fire stations show from the start |
| "Who comes to my street?" | Becomes the search on the first screen |
| The engine simulation | Stays as the showpiece of the third question |
| Hydrants and open water | Stay. Hydrants only where they are mapped |
| Moving cars and people walking | Stay, as one switch that says "a typical day, simulated": scenery of the hour control, not a layer of data. The owner asked for both several times |
| The traffic recorder | Open. The review would stop it, since the site does not use its readings. The owner chose on 2026-12-30 to keep it, and it stays until he says otherwise |
| The three "Nearest" lists | One list (the owner's yes of 2026-12-31) |
| Night mode, links, text lists, sources, monitoring | Stay |

To build, in this order: a first screen with the purpose, a search and the three questions; one sheet for any place; a page that marks the locked 2026/27 forecasts against the real fires when they are published; lists to take away as a table, CSV or print; a few short tours.

For the code: one record per region that says what it has, in place of the branches for Glasgow; a registry of layers, so that a new feature is one entry and not an edit in six shared files; and the API loses the routes that the page does not call. Whether the API itself stays is open: only "Why this ward" uses it, but the owner learns monitoring on it.

Harder from now on: a new idea has to name its question and its evidence before it is built, and no new layer is added until the first screen and the registry are in place.

## Advisor notes
Not reviewed by a second person. The goal and the verdicts come from a review of the site, its code and its research notes on 2026-12-31, which the owner read and chose to act on.
