# ADR-002: Offline, hash-pinned data pipeline

- **Status:** accepted
- **Date:** 2026-12-15
- **Advisor review:** Approve with changes (2026-12-15)

## Context
Recorded during onboarding. `data-pipeline/` is a set of standalone scripts (download, `run_model.py`, `ward_forecasts.py`, evaluators, audits). Inputs are pinned by SHA-256 (`simd_inputs.py`, `build_best_fit_ward_series.py`), outputs are written atomically with LF endings (`pipeline_io.py`), and `backend/data_contract.py` validates the committed outputs in CI on Linux and Windows. The choice of forecast model is recorded separately in ADR-006.

## Decision
The pipeline runs offline, by hand, with pinned inputs, and commits its outputs as a versioned release validated by the data contract in CI.

## Options considered
| Option | Pros | Cons |
|---|---|---|
| Offline scripts, pinned inputs, committed outputs (chosen) | Reproducible byte for byte, auditable, no runtime data dependencies | Manual reruns; scripts share helpers by copy |
| Scheduled pipeline (Actions or cron) | Fresh data | Upstream sources are annual; adds secrets and failure modes |
| Notebook-driven | Fast exploration | Not reproducible; `notebook.ipynb` already diverges from the scripts |

## Consequences
Easier: trust in released numbers, CI-enforced data contract. Harder: duplicated helpers (five SHA-256 helpers, see #82) and the stale notebook. Any change to a released CSV changes manifest hashes, so related data changes (#141 and the legacy-column removal in #82) should ship as one release.

## Advisor notes
Approve with changes (applied): the model choice moved to ADR-006 because its promotion condition needed its own record.
