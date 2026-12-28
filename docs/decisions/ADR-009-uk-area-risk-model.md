# ADR-009: A yearly fire risk model for the UK, released as static files

- **Status:** proposed (the owner approved building it on 2026-12-28; going live needs the owner's separate yes)
- **Date:** 2026-12-28
- **Advisor review:** pending
- **Relation:** follows ADR-002 (pinned inputs) and ADR-008 (the map works without the API). Glasgow's released scores and ward forecasts (ADR-006) stay as they are.

## Context
Fire Sight covers Glasgow only, with fixed weights on five deprivation indicators. The owner wants the whole UK, commercial buildings as well as homes, weights that come from real fires, and the finest detail the data supports: single buildings where exact fire positions are published, small areas elsewhere. Everything must be tested against real fires before it is shown.

England publishes every incident since 2010 by small area (about 1,500 people). Scotland publishes yearly counts by data zone. Wales and Northern Ireland publish much less.

## Decision
One kind of model, fitted once a year, gives two numbers per small area: home fires and commercial building fires expected next year. They are released as static files, and the map reads them without an API.

- **Model:** a Poisson regression with a smooth curve per input, then blended with the record of the fire service, the council and the area. Weights are learned from fires, never set by hand.
- **Own fires where they exist:** England and Scotland each learn from their own. Wales and Northern Ireland publish none by small area, so their curves are learned in England on inputs both sides publish, and tested by hiding whole English fire services and against the yearly totals that are published. Every nation's files say what its numbers rest on.
- **Two scores, never one:** homes and commercial buildings burn for different reasons. A score of 0 to 100 is a rank within the nation. Nations are not compared.
- **Checks first:** a release is built only after `uk_risk/run_checks.sh` passes in sealed containers without a network.
- **Release folders are never changed.** `current.json` is written last, so no reader sees half a release.
- **New dependencies:** scikit-learn, SciPy, Shapely, pyogrio and pyproj, for building and testing only. The API does not load them.

## Options considered
| Option | Pros | Cons |
|---|---|---|
| Curved Poisson plus the area's own record (chosen) | Every input's effect can be read off; stable from year to year; finds planted causes in made-up fires | Slow to follow a sudden change: after a trebling it reaches about 60% of the new level in eight years |
| Neural network on small areas | Can learn any shape | Added almost nothing for areas (23.9% of home fires in the top tenth of areas against 23.8%). It does pay for single buildings, which get their own decision |
| Boosted trees | Common choice | Worse than the chosen model on future years |
| Fixed weights, as for Glasgow today | Simple | The weights are a guess, and cannot be tested against fires |
| Past fires alone | No model at all | Worse in every year tested in England; in Scotland it explains less in every year |
| Leave Wales and Northern Ireland out | Nothing unproven is shown | They would stay blank for years, though the borrowed model does as well on unseen English services as those services' own records do, except for Northern Ireland's commercial buildings |
| Serve it from the API | Queries | A sleeping server in front of data that changes once a year |

Building ages and map listings of shops were tried as inputs and left out: over four years the share of fires caught was the same without them (homes 23.7%, commercial 45.5%).

## Consequences
Easier: any place in the UK has a score with a stated track record; next year's release is one command after new figures come out; a release can be rebuilt from public files and compared.

Harder: 26 MB of files, most of it outlines shared by every release; official files are pinned by hash, so new editions need a person to look; the yearly inputs come from six publishers.

Follow-up: single buildings in London, the learning loop, points per shop type, drawing it on the map.

## Advisor notes
Not reviewed yet. Risks to look at: the forecast for a year describes areas, not households, and must be worded so; deprivation is a strong input, so the score repeats existing inequality and should direct prevention, not blame.
