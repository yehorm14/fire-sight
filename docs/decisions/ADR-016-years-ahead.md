# ADR-016: Look 5, 10, 15 and 20 years ahead, with a range that widens

- **Status:** accepted (the owner asked for it on 2026-12-31)
- **Date:** 2026-12-31
- **Advisor review:** pending
- **Relation:** starts from the forecast of ADR-009 and changes nothing in it

## Context
The owner wants the fire prediction to reach 5, 10, 15 and 20 years. The forecast of ADR-009 is for one year. Fires by small area are published from 2009/10 in Scotland and 2010/11 in England, so no forecast for a small area can be tested over more than 15 years. National totals go back to 1981/82, and totals by fire service to 2001/02.

## Decision
Take the forecast in use and add only what past forecasts can teach (`uk_risk/outlook.py`):

1. **Level:** a nation's total goes on with the trend of its last ten years, a tenth weaker each year.
2. **Difference:** areas grow more alike with time. How fast is learned from forecasts made again for each year since 2010.
3. **Range:** how far areas, councils, fire services and nations strayed from such forecasts, so many years later.

The map does not show a score for a later year. It shows the chance that an area is then among the riskiest tenth. The order of the areas is the same in every year ahead, so a map of ranks would look equally sure in 2046 as today. A chance fades towards the average of 10%.

Beyond 15 years nothing could be tested by small area. The page says so beside those numbers.

## Options considered
| Option | Pros | Cons |
|---|---|---|
| Trend that fades, learned fading and range (chosen) | Every part is tested on real later years; the range is honest | Knows nothing about new homes or new laws |
| Go on with the full trend | Simple | Further off at 20 years than no change at all |
| Scale by the population projections | Sounds right | Even with the population that really came, councils were not predicted better |
| Stop at 15 years | Nothing untested | Not what was asked for; national totals do allow 20 years |

## Consequences
Easier: a planner sees which places are likely to stay at risk, and how soon that stops being known.

Harder: the files belong to one release. A new release needs `python -m uk_risk.outlook release` again; until then the page offers no years ahead.
