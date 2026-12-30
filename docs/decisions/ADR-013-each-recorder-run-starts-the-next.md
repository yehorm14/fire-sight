# ADR-013: Each run of the traffic recorder starts the next

- **Status:** accepted (the owner chose the fix on 2026-12-30)
- **Date:** 2026-12-30
- **Advisor review:** pending

## Context
[ADR-012](ADR-012-traffic-readings-in-a-release.md) left it to GitHub's schedule to ask the council four times an hour. In its first 24 hours the schedule started 2 of about 90 due runs, at 16:28 and 22:22 UTC on 2026-12-29. Others report the same fault, and GitHub names no fix. Runs that were started by hand all worked.

## Decision
A saving run starts the next one before it ends. The next one is held back by the 15-minute wait timer of the environment `traffic-wait`. The schedule stays, only to start the chain again when it broke and to say when nothing was saved for three hours. Where and how the readings are kept does not change.

## Options considered
| Option | Pros | Cons |
|---|---|---|
| Each run starts the next, held back by an environment's timer (chosen) | No server, key or cost; no machine runs during the wait | The owner sets the timer once by hand; the saving job may also start workflows |
| A run that sleeps for 15 minutes | No setting | Keeps a machine busy day and night |
| A timer service outside GitHub | Exact | Another account, and a key to this repository in its hands |
| Only the schedule | Nothing to do | A reading every six hours or so |

## Consequences
The council is asked about 90 times a day, a little over 15 minutes apart. The runs are on the branch `traffic-recorder`, because a waiting run would mark the newest commit of `main` as unfinished. A change to the recorder on `main` therefore works only once `main` is merged into that branch.

Without the timer each run would start the next at once. So a run that waited less than ten minutes starts none.

## Advisor notes
Not reviewed yet.
