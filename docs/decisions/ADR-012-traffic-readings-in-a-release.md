# ADR-012: Save the council's traffic readings with GitHub, in a release

- **Status:** accepted (the owner approved recording on 2026-12-28). How its runs start is replaced by [ADR-013](ADR-013-each-recorder-run-starts-the-next.md)
- **Date:** 2026-12-28
- **Advisor review:** pending

## Context
The hours of a typical day in Glasgow are partly borrowed from the pattern of Great Britain. The council's open feed holds only the current readings. Its past ones need an account, whose price and terms are not known. The site has no database and the free API server sleeps, so nothing we run can save readings by itself.

## Decision
A scheduled GitHub workflow asks the feed four times an hour and keeps one file per day in the release `traffic-readings`. One job of the workflow may write to the repository, and it runs one script without packages from outside.

## Options considered
| Option | Pros | Cons |
|---|---|---|
| Files in a release (chosen) | No server, key or cost; clones stay small; anyone can download them | Runs come late or are dropped, so the log has gaps; the job needs write access |
| A commit per reading on its own branch | History of every change | Every clone grows, and Vercel builds a preview for each push, which could use up its daily limit |
| Workflow artifacts | No write access | Deleted after 90 days at most |
| A database and a small server | Exact timing | Another account, and a server that must never sleep |
| Only the council's past readings | Years at once | Needs an account first; 50 whole days were missing from 2019 to 2023 |

## Consequences
After about eight weeks there are some 160 readings for each hour of a weekday, enough to replace the borrowed hours. The log stays raw: dead detectors and repeated values are for its reader to take out.

A year is about 130 MB. If the council's past readings turn out to be open to us, the recorder can be switched off.

## Advisor notes
Not reviewed yet.
