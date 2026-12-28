# ADR-011: The model learns every year, and a rival may replace it only by winning

- **Status:** proposed (the owner approved building it on 2026-12-28)
- **Date:** 2026-12-28
- **Advisor review:** pending
- **Relation:** applies to the models of ADR-009 and ADR-010

## Context
The owner wants a model that learns by itself: it predicts, gets the real result, and readjusts. A model that changes itself without a check can learn from a broken file, or swap to a worse model after one lucky year. In simulations a rival that was no better replaced the live model in 44 of 100 tries when one better year was enough.

## Decision
Learning happens on two levels.

1. **Every year the live model is trained again** on all fires up to then, as part of making a release.
2. **The model itself can be replaced** by a rival, by these steps (`uk_risk/learn.py`):
   - Both write down their forecasts before the year's fires are known. The hash goes into `ledger.json`, and only that file is marked later.
   - The new figures are checked: a fire service that is missing, counted twice or has its areas mixed up stops the file. A stopped file changes nothing, and a person looks at it.
   - Both forecasts are marked on two measures. The rival wins a year only if it is at least as good on both and better on the first.
   - After three wins in a row, and a gain too large and even to be chance, it may go live, and only when the owner says yes. One command undoes it.

The steps are written as rules in `uk_risk/rules/Learn.tla`. TLA+ checks every possible order of events, and catches the rules with the file check or the early freeze taken out. The code takes exactly the 881 steps the rules allow, no more and no fewer (`rules/compare.py`, also in CI).

**First rival:** for London's buildings, the network averaged with boosted trees. Replayed on the past it would have won 2023/24 and 2024/25 and missed 2025/26 by one fire (44.75% against 44.84% in the top 1%), so today it would not be live. The areas start without a rival: every alternative tried so far was level or worse.

## Options considered
| Option | Pros | Cons |
|---|---|---|
| Three wins, a clear gain and the owner's yes (chosen) | Equal rivals got in 1 time in 150, clearly better ones every time | A better model waits three years |
| Swap after one better year | Fast | Equal rivals get in almost every second time |
| A network that adjusts itself after each fire | Closest to the wish | Nobody can say which model made a forecast, a broken file teaches it nonsense at once, and it was no better in tests |
| Never change the model | Simple | Never improves |

## Consequences
Easier: every forecast can be proved to be older than its result; a bad year or file cannot damage the live model.

Harder: about one real file in five also trips the check, because a small service really had an unusual year. A person then has to look before it is marked.

The frozen forecasts are kept with the project's files, not in the repository (12 MB a year); the ledger holds their hashes.
