# The log of Glasgow's traffic

Glasgow City Council's open feed holds only the current reading of about 1,000 traffic detectors. The recorder saves it about every 15 minutes. The evenings, nights and weekends of the typical day on the map come from the same detectors, from October 2021 to September 2023 ([CITY3D.md](CITY3D.md#moving-traffic-and-people)). The log can show whether the days since then look different.

The council's site says that its [traffic API](https://code.open.glasgow.gov.uk/api/traffic.html) has past readings too. Without an account it refused them on 2026-12-28. If an account gives them, they are the better source and this recorder is a back-up.

## Where the readings are
In the release [traffic-readings](https://github.com/yehorm14/fire-sight/releases/tag/traffic-readings), one file per day (UTC), such as `glasgow-2027-01-04-until-2353-with-96.csv.gz`: the last reading was at 23:53, and 96 of the day's 96 quarter-hours have one. A full day is about 0.4 MB. They are not in the repository itself, where they would grow every clone.

| Column | Meaning |
|---|---|
| `read_at` | When we asked, UTC |
| `time` | The council's own time of the reading. It names no zone, and is UTC: the past readings move by an hour at each change of the clocks |
| `detector` | The detector. Its place is `siteId` in the council's [list of sites](https://api.glasgow.gov.uk/traffic/v1/movement/sites) |
| `flow` | The council states no unit. It looks like vehicles an hour, worked out from one cycle of the lights |
| `concentration` | Nearly always 0, and no unit. Not to be used |

Licence: Open Government Licence v3.0. Source: Glasgow City Council.

## How to use them
- Leave out detectors that say 0 more than 90% of the time. They are dead, not quiet: [researchers](https://doi.org/10.1038/s41597-025-04494-y) dropped 189 of 1,033 for this.
- The council repeats the last value when one is missing.
- One reading is noise. Use the average of many days, for one hour and one kind of day.
- The feed sends about 1,000 readings, and the council lists about 1,300 sites, so some may never appear.

## How it runs
`.github/workflows/traffic-recorder.yml`, on GitHub, without a server, a key or a cost.

- **save**, about every 15 minutes, on the branch `traffic-recorder`: asks the council once and joins the answer to the day's file. The old file is removed only once its readings are in the new one. If the council or GitHub does not answer, the run says so and stays green. Then it starts the next run ([ADR-013](decisions/ADR-013-each-recorder-run-starts-the-next.md)).
- **keep**, whenever GitHub starts the schedule, every few hours: starts the runs again if they stopped, and fails if nothing was saved for three hours. GitHub then sends an email to whoever last changed the schedule.
- **try**, on a pull request that changes the recorder: asks the council once and saves nothing.

What holds a run back for 15 minutes is the wait timer of the environment `traffic-wait` ([settings](https://github.com/yehorm14/fire-sight/settings/environments)). If it is missing, a run saves its reading and starts no other.

- **Switch it off:** Actions, Traffic recorder, the menu with three dots, Disable workflow. The same menu switches it on, and Run workflow then starts it at once.
- **After a change to the recorder on `main`:** merge `main` into the branch `traffic-recorder`, which is where it runs.
- **After 60 days without a change in the repository** GitHub switches the schedule off, and with it whatever starts the runs again.
- **A release holds 1,000 files**, enough until the autumn of 2029.
