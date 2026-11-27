# CLIPX — Feature Traceability Matrix

**Last updated:** 2026-11-27 (initial setup session — inventory only, no code exists)
**Source:** `docs/MASTER_SPECIFICATION.md` (MS §1–§56) + embedded design spec (DS §1–§14, numbering per PDF; see D-002).

## Legend

**Status:** `NOT_STARTED` · `IN_PROGRESS` · `IMPLEMENTED_UNVERIFIED` · `VERIFIED` · `BLOCKED` · `FEATURE_GATED` · `DEFERRED_WITH_REASON`
A row is `VERIFIED` only with recorded test evidence. Code existing or compiling is not enough (EP §7, MS §55).

**Ph (execution phase, per D-003):** 1 Foundation · 2 Marketplace · 3 Integrations/Rewards/Ledger · 4 Payments/Production. `X` = cross-cutting, applies every phase.

**Layers:** FE frontend · BE backend/API · DB database · WK worker · INT external integration · DOC documentation · OPS infra/CI · TST tests.

**Location / Evidence:** filled when work lands. `—` = nothing yet.

Rows can be split into sub-rows (e.g. `REQ-15.05a`) during implementation; never delete a row — mark `DEFERRED_WITH_REASON` instead.

---

## Summary counts

Counted 2026-11-27 after the Phase 1 closure review (statuses re-checked against tests; see PHASE2_READINESS.md). Total rows: **444**.

| Status | Count |
|---|---|
| VERIFIED | 36 |
| IMPLEMENTED_UNVERIFIED | 29 |
| IN_PROGRESS | 40 |
| FEATURE_GATED | 7 |
| DEFERRED_WITH_REASON | 3 |
| BLOCKED | 4 |
| NOT_STARTED | 325 |
