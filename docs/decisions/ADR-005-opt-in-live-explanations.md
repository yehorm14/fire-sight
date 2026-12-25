# ADR-005: Template explanations by default, live LLM explanations opt-in and bounded

- **Status:** accepted
- **Date:** 2026-12-15
- **Advisor review:** Approve with changes (2026-12-15)

## Context
Recorded during onboarding. `/api/explain` returns a deterministic template explanation for a ward or DataZone. When `EXPLAIN_LIVE_ENABLED=1`, `OPENAI_API_KEY` is set and the proxy configuration is valid, it calls OpenAI chat completions (`OPENAI_MODEL`, default `gpt-4o-mini`, 15 s timeout, no retries, 160 tokens). Calls are bounded in-process: 5 per client per 60 s and 15 per client per rolling 24 h, 2 in flight, 200 per rolling 24 h in total, with an LRU cache of 1024 answers (PRs #24, #107; the per-client day limit and larger cache were added on 2026-12-24). Failures fall back to the template and are logged. Render currently runs with live explanations off. LLM output is rendered as plain React text.

## Decision
The template is the default and always-available explanation. Live LLM text is opt-in per deployment and must stay within per-client, concurrency and daily limits, falling back to the template on any failure.

## Options considered
| Option | Pros | Cons |
|---|---|---|
| Template default, bounded opt-in LLM (chosen) | No cost or dependency by default; predictable wording | Limits are per process and reset on restart; per-client limits need correct proxy config |
| Always-on LLM | Richer text | Cost, abuse risk on an unauthenticated endpoint, unverifiable claims |
| No LLM | Simplest | Loses the feature entirely |

## Consequences
Easier: safe default deploy. Harder: the in-memory daily budget (`main.py:1007`) resets on every restart, so a provider-side spend cap on the OpenAI account is the real backstop and must be set before enabling live mode; refused calls fall back to the template silently, with no 429; enabling live mode on Render waits on #91; scaling beyond one worker multiplies the daily budget; template wording must not overstate causal claims (#141). Client lifecycle cleanup is tracked in #134.

## Advisor notes
Approve with changes (applied): add a provider-side spend cap as a precondition for live mode, and note the silent fallback on refusal.
