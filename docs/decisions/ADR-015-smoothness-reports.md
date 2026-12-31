# ADR-015: The page reports how smooth a visit was, through a function on Vercel

- **Status:** accepted (the owner chose to measure the server and the map on 2026-12-31)
- **Date:** 2026-12-31
- **Advisor review:** pending

## Context
Since ADR-008 the map is the whole site, and almost all of it is static files. The API's metrics (ADR-014) see only "Why this ward". Whether the map comes up fast, moves evenly and works is only known in the visitor's browser. The API takes no writes (ADR-001), and a report to it from every visit would keep the free server awake.

## Decision
When a visitor puts the page away, it sends one small report to `/api/smoothness` on its own site: how long the map took, frames per second while it moved, the slowest press, the wait for the server, the parts that did not load, and up to five error messages. A function on Vercel checks it and passes it to Grafana Cloud as log lines, with the key it already has for the API.

The report names the kind of browser and whether the screen is small. It holds no place, ward, address, cookie or number that could join two visits. Web addresses, codes of areas and coordinates are cut out of error messages. The page says so beside the credits.

This is the site's first address that takes data. It accepts only known fields within bounds, up to 4 KB, from pages of the same site, and answers with nothing.

## Options considered
| Option | Pros | Cons |
|---|---|---|
| Our own report and a function on Vercel (chosen) | Small; no new package; the visitor's browser talks to nobody new; the content policy stays as it is | About 250 lines to maintain; the site's first writable address |
| Grafana Faro in the browser | Ready-made dashboards | A package on every page load; follows visitors through sessions; their addresses reach Grafana; opens the content policy |
| Vercel's Speed Insights | One switch | Knows how fast a page loads, not how a map moves; another dashboard |
| Reports to the API | One place for all numbers | Every visit would wake it and use up its hours |
| A robot that opens the site on a schedule | No visitor is measured | One fast machine without a real graphics card; Vercel's bot check turns it away |

## Consequences
The numbers come from real visits, so a quiet week says little. A visitor who blocks such reports, or whose browser ends before the page is hidden, is missing. Safari and Firefox may leave out single numbers.

Anyone can post a well-formed false report, since the check for the same site stops only other pages. That can spoil the numbers, but reaches nothing else.

## Advisor notes
Not reviewed yet.
