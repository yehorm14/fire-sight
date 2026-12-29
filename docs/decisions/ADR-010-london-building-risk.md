# ADR-010: Risk levels for single buildings in London, from a small neural network

- **Status:** proposed (the owner approved building it on 2026-12-28; going live needs the owner's separate yes)
- **Date:** 2026-12-28
- **Advisor review:** pending
- **Relation:** adds a finer layer to ADR-009 and uses its area scores as an input

## Context
The owner wants the risk of a single building wherever the data can carry it, and an area or postcode elsewhere. A model can only learn which buildings burn from fires with an exact place. In the UK only London Fire Brigade publishes those: 98% of its fires outside homes since 2009 have a position, and 98% of these lie within 30 m of a mapped building. Fires in homes are rounded to 50 m on purpose.

## Decision
A small neural network gives each of London's 1.6 million buildings the chance of a fire next year, homes left out. The map gets a level, not the number.

- **Input:** size, height and kind of building, kinds of business in and around it, the area's expected commercial fires (ADR-009), and its own past fires, false alarms and other calls.
- **Learning:** it is trained afresh each year on the last five years. Three networks are averaged.
- **Levels:** highest (riskiest 1 in 1,000), high (rest of the top 1%), raised (rest of the top 5%). The rest are not listed. The manifest says how often a building at each level really had a fire in the tested years, and the page uses those words.
- **Not published:** names, addresses, kinds of business, past fires, the chance itself. A level describes buildings like this one and accuses nobody.
- **Homes stay out.** The place is not published, and a home's score would point at a household.
- **Elsewhere in the UK:** area scores only, until a fire service shares exact places to test against.
- **Its own release folder**, because London's data comes monthly and the areas' yearly. Same rules: never changed, `current.json` last.

## Options considered
Share of the next year's fires in the riskiest 1% of buildings, for 2023/24, 2024/25 and 2025/26:

| Option | Result | Verdict |
|---|---|---|
| Neural network (chosen) | 44.5%, 43.8%, 44.8% | Level with trees; one kind of model to look after, and the owner asked for one that learns |
| Boosted trees | 44.8%, 43.9%, 44.2% | As good |
| Both averaged | 45.6%, 45.1%, 44.8% | Half a point more, for twice the parts |
| Buildings listed by past fires | 37.2%, 33.6%, 36.6% | Says nothing about buildings without a fire so far |
| Area score shared by floor space | 31.4%, 29.0%, 31.0% | What could be done anywhere in the UK today |

## Consequences
Easier: 1,585 buildings where about 1 in 13 has a fire in a year, instead of an area of 1,500 people. The level can be checked every month as London publishes.

Harder: London and Overture Maps both replace their files, so an old release can only be rebuilt from the saved inputs, whose hashes are in the manifest. The outlines contain OpenStreetMap data, so the files carry the Open Database License and its credit.

Known limits: today's buildings and businesses are used for past years too, because no older map exists, so the tests may flatter it slightly. Fires from April to October 2026 are after everything it learned from, and 47% fell in the top 1%. Most fires in buildings that never had one are still missed: earlier tests caught about a fifth of them.
