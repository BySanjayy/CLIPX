# CLIPX — Background Job Architecture

> **Status (2026-11-27): PLANNING DOCUMENT. NOTHING IMPLEMENTED.** Source: `docs/MASTER_SPECIFICATION.md` §40 (plus §16, §19, §21, §25–§27, §39, §41, §50). Covers REQ-03.13, REQ-40.01–40.04, REQ-39.03. Tables: `DATABASE_SCHEMA.md`; states: `STATE_MACHINES.md`; rules: `BUSINESS_RULES.md`.
>
> No numeric value (attempt counts, timeouts, intervals, concurrency) is given by the spec. Every such value below is **"Not specified — decision needed"** and will be set as configuration, not code constants.

## 1. Architecture

| Aspect | Design | Source |
|---|---|---|
| Engine | **BullMQ on Redis**, executed by `apps/worker`, a separately deployed process (never inside the API process) | MS §40, §5 |
| Truth | PostgreSQL is authoritative. Redis/BullMQ state is transport only; losing Redis must not lose business state (outbox rows and DB state allow re-derivation) | MS §40, §49 |
| Producers | (a) **Outbox relay** for anything caused by a business transaction; (b) **job schedulers** (BullMQ repeatable jobs) for time-based work; (c) authorized admin actions (`/admin/jobs/:id/retry`, `/admin/reconciliation/run`). The API never enqueues directly inside a DB transaction | MS §39, §38 |
| Delivery | At-least-once. **Every job tolerates duplicate delivery** | MS §40 |
| Shared contracts | Job payload schemas are Zod schemas in `packages/contracts`; validated on enqueue and again on consume | MS §40 "structured input validation" |
| Financial logic | Jobs call `packages/reward-engine` / `packages/financial-engine`; no financial math in job handlers | ARCHITECTURE §2 |
| Coordination | Redis locks/limiters may coordinate work, but financial integrity relies on DB transactions, row locks and unique constraints | MS §40 |
| Environments | Separate Redis per environment; sandbox adapters in dev/staging; real payouts impossible outside production | MS §51 |

```mermaid
flowchart LR
    API[apps/api] -- "BEGIN; domain write + outbox_events row; COMMIT" --> PG[(PostgreSQL)]
    PG -- "SELECT ... FOR UPDATE SKIP LOCKED" --> RELAY[outbox-dispatch]
    RELAY -- "add(jobId = outboxId:consumer)" --> R[(Redis / BullMQ)]
    SCHED[Job schedulers] --> R
    ADMIN[Admin retry] --> R
    R --> W[apps/worker consumers]
    W -- "idempotent tx: unique keys, row locks" --> PG
    W -- "after commit, via adapters" --> EXT[YouTube / Meta / Razorpay / RazorpayX / SES / KYC]
    W -- "final failure" --> DLQ[failed set + job_runs + alert]
```

## 2. Mandatory per-job contract (MS §40, REQ-40.03)

| Requirement | Implementation |
|---|---|
| Unique business operation ID | `jobId` = deterministic business key (e.g. `track:{submissionId}:{slot}`). BullMQ refuses a duplicate `jobId` while the first exists; the DB unique key is the real guard |
| Structured input validation | Zod parse on consume; invalid payload → fail **without retry** → dead-letter |
| Retry policy | Per retry class (§3). Attempt counts: Not specified — decision needed |
| Exponential backoff with jitter | Custom BullMQ backoff strategy: exponential (`base × 2^attempt`) with random jitter, capped at a max delay; base, max and jitter range: Not specified — decision needed |
| Execution timeout | Per queue; handler aborts via `AbortSignal`; values: Not specified — decision needed |
| Idempotent processing | Effects keyed by natural unique keys (§5); re-running a completed operation is a no-op |
| Failure logging | Structured JSON log with `queue`, `jobId`, `operationId`, `attempt`, `errorCode`, correlation id from outbox headers; secrets redacted (MS §45, §50) |
| Dead-letter handling | After final attempt the job stays in BullMQ's failed set **and** a row is written to `job_runs` (DECISION-DB-09) with redacted payload; alert raised |
| Monitoring | Queue depth, oldest-waiting age, failure rate, stalled count, provider rate-limit headroom → metrics + alerts (MS §50) |
| Manual retry where authorized | `POST /admin/jobs/:id/retry` — permission-checked, reason required, audited (MS §38); financial jobs re-run through the same idempotency guards |
| Safe shutdown | On SIGTERM: stop fetching, `worker.close()` waits for active jobs up to a grace period (Not specified — decision needed); unfinished jobs become stalled and are redelivered — handlers must be restart-safe |

## 3. Retry classes

| Class | Applies to | Retry behaviour |
|---|---|---|
| **R1 Internal idempotent** | outbox-dispatch, notification-delivery, campaign-scheduling, campaign-expiration, report-generation, invoice-generation | Retry with backoff + jitter up to N attempts (N: decision), then dead-letter |
| **R2 Provider read** | social-account-sync, submission-verification, content-metadata-sync, content-view-tracking, content-availability-check | Respect provider `Retry-After`/quota; BullMQ rate limiter per provider (limits from real quotas, MS §21); a failure records `retrieval_status` — **never zero or invented data** (BR-501); temporary failure ≠ deleted (BR-504); after final attempt the submission/account is surfaced to ops, not dead-lettered silently |
| **R3 Internal financial** | reward-calculation, settlement-round-close, reward-hold-release, pool-settlement, retainer-evaluation, fraud-assessment | Retry is safe because every posting is keyed (`reward_allocations.idempotency_key`, `ledger_transactions (event_type, idempotency_key)`, `payout_rounds.close_operation_id`) and runs in one DB transaction with row locks. A ledger-invariant failure is **not** retried: it fails, alerts, and blocks money movement (BR-1106) |
| **R4 External financial write** | withdrawal-processing, refund-processing | **Never retried blindly after an ambiguous provider result** (MS §40, BR-910). Errors before the request is sent (validation, lock contention) may retry. Timeout/5xx/unknown after sending → mark attempt `UNKNOWN`, do not resubmit, enqueue the matching reconciliation job |
| **R5 Reconciliation** | payment-reconciliation, payout-reconciliation | Read-only provider queries by existing reference; retry with backoff; unresolved after threshold → ops alert (MS §50 stuck payment/payout) |

## 4. Outbox relay (`outbox-dispatch`) — REQ-39.03 · Phase 1

| Step | Behaviour |
|---|---|
| 1 | Domain transaction inserts `outbox_events` (`status=PENDING`) alongside the state change (MS §39 step 11) |
| 2 | Relay (repeatable job or long-running loop; poll interval: Not specified — decision needed; optional `LISTEN/NOTIFY` wake-up, proposed) selects a batch `WHERE status IN ('PENDING','FAILED') AND available_at <= now() ORDER BY available_at, id FOR UPDATE SKIP LOCKED LIMIT n` |
| 3 | For each event, looks up consumers in a static routing table (`event_type → [queue, job]`) and calls `queue.add(job, payload, { jobId: outboxId + ':' + consumer })` |
| 4 | Marks row `DISPATCHED` and commits. If the commit fails after enqueue, the next pass re-adds with the same `jobId` (deduped) and consumers are idempotent anyway |
| 5 | Enqueue failure → `attempts+1`, `status=FAILED`, `available_at = now + backoff`; after max attempts → `DEAD` + alert; authorized manual requeue (`DEAD → PENDING`) |
| Ordering | Not globally ordered. Consumers that need order (e.g. payment state) check current DB state and ignore stale events (STATE_MACHINES §6) |
| Retention | Dispatched rows kept for audit/replay; retention period: Not specified — decision needed |

Phase 1 routing (initial): `user.registered`, `user.email_verification_requested`, `user.password_reset_requested`, `security.alert` → `email-delivery`; `organization.invitation_created` → `email-delivery`.

## 5. Queue catalogue (MS §40: 22 queues)

Op ID = BullMQ `jobId` and the business idempotency key. "Guard" = the DB constraint that makes a duplicate harmless.

| # | Queue | Purpose | Trigger / schedule | Op ID | Idempotency guard | Retry | Phase | Spec |
|---|---|---|---|---|---|---|---|---|
| 1 | `outbox-dispatch` | Relay outbox → queues (§4) | Continuous / repeatable | `outbox:{batch}` | `outbox_events.status` + row lock; consumer `jobId` | R1 | **P1** | MS §39, §40 |
| 2 | `email-delivery` | Send transactional email via provider adapter (SES; sandbox in dev) | Outbox events | `email:{notificationId or outboxId}:{template}` | `notification_deliveries UNIQUE (notification_id, channel)` / outbox id | R1 (provider send is not financial; duplicate email risk accepted only if provider message id unknown — decision) | **P1** (verification, reset, invitations) | MS §40, §41 |
| 3 | `notification-delivery` | Create in-app notifications, fan out to channels per preferences, dedupe | Outbox events | `notif:{userId}:{dedupeKey}` | `notifications UNIQUE (user_id, dedupe_key)` | R1 | P2 | MS §41 |
| 4 | `campaign-scheduling` | SCHEDULED → ACTIVE when `starts_at ≤ now` (C7), announcing pending ASSIGNED invitations in the same transaction (D-039 F2); each campaign in its own transaction, a failure is logged, counted and retried next run without blocking the others (D-039 F4) | Repeatable scan (interval: decision) + delayed job at `starts_at` on schedule | `campaign-activate:{campaignId}` | State transition guard (`status='SCHEDULED'` + version) | R1 | P2 | MS §16, §40 |
| 5 | `campaign-expiration` | ACTIVE/PAUSED → SUBMISSIONS_CLOSED at deadline (C10/C11) with the `campaign_ending` notice to ACTIVE members in the same transaction (D-037 R-8); expire PENDING applications. Member notices are inserted set-based in batches of 500 with an explicit 60 s transaction limit, and each campaign and each application runs in its own transaction: a failure is logged and retried on the next run and does not stop the rest (D-039 F4). Campaign invitations expire in the separate `campaign-invitation-expiry` job (row locks, audit + outbox per invitation, D-037 R-7) | Delayed job at deadline + repeatable sweep | `campaign-close:{campaignId}`; `app-expire:{applicationId}` | Transition guard | R1 | P2 | MS §16, §17, §40 |
| 6 | `report-generation` | CSV exports, printable campaign reports, admin reports | Admin/brand request via outbox | `report:{reportExportId}` | `report_exports.status` | R1 | P2 (financial reports P3/P4) | MS §14, §40, §42 |
| 7 | `social-account-sync` | Refresh tokens, account profile, account-level metrics; detect revoked/expired | Repeatable per account (interval: decision) + on connect/reconnect | `social-sync:{accountId}:{slot}` | `social_sync_history.job_operation_id UNIQUE` | R2 | P3 | MS §18, §40 |
| 8 | `submission-verification` | Resolve canonical id, verify ownership, publication time, window, availability, duplicates; store initial snapshot; S2→S3/S4/S5 | Outbox `submission.verifying` | `verify:{submissionId}:{attemptGroup}` | Transition guard + `submission_metric_snapshots.job_operation_id` | R2 | P3 | MS §19, §40 |
| 9 | `content-metadata-sync` | Title, duration, type, publish time refresh | After verification; periodic while tracked | `meta:{socialContentId}:{slot}` | Upsert on `social_content (platform, external_content_id)` | R2 | P3 | MS §18, §40 |
| 10 | `content-view-tracking` | Fetch metrics, insert immutable snapshots; enqueue reward-calculation | Schedule per MS §21: initial, periodic while earning, denser near settlement, final at end of eligibility, reduced for unresolved (intervals: decision); batched per provider | `track:{submissionId}:{slot}` | `submission_metric_snapshots.job_operation_id UNIQUE` | R2 | P3 | MS §21, §40 |
| 11 | `content-availability-check` | Detect deleted/private content; temporary failure ≠ deleted (BR-504) | Periodic while tracked + before settlement close | `avail:{socialContentId}:{slot}` | Upsert `social_content.availability_status` with observed_at monotonic | R2 | P3 | MS §21, §40 |
| 12 | `fraud-assessment` | Compute signals + score; create holds/cases for High (BR-1204) | Outbox `submission.pending_review`, new snapshots with anomalies, payout-destination changes | `fraud:{subjectType}:{subjectId}:{inputsHash}` | `fraud_assessments` keyed by inputs hash (P); hold creation unique per (subject, reason) active | R3 | P3 (ops P4) | MS §28, §40 |
| 13 | `reward-calculation` | CPM cumulative calc → allocation (E3/E4); fixed-post allocation on approval | New snapshot; submission approved | `reward:{submissionId}:{snapshotId}` | `reward_calculations.operation_id`, `reward_allocations.idempotency_key`, ledger `(event_type, idempotency_key)`; campaign budget row lock | R3 | P3 | MS §22, §40 |
| 14 | `settlement-round-close` | Close round at metric cutoff (§11): fees, tax (simulated), holds (E5/E6) | Delayed job at `metric_cutoff_at` (TEST-ONLY 7-day period) + sweep | `round-close:{payoutRoundId}` | `payout_rounds.close_operation_id UNIQUE`; status guard | R3 | P3 | MS §27, §40 |
| 15 | `reward-hold-release` | ON_HOLD → AVAILABLE when timer elapsed **and** no blocking hold (E8) | Delayed job at `hold_release_at` (TEST-ONLY 3 days) + sweep | `hold-release:{payoutHoldId}` | Hold status guard; ledger idempotency key | R3 | P3 | MS §27, §40 |
| 16 | `pool-settlement` | Final pool distribution with largest-remainder (BR-642) | At final metric cutoff | `pool:{campaignId}:{roundId}` | Single final round + ledger idempotency; Σ = pool asserted | R3 | P3 | MS §22.4, §40 |
| 17 | `retainer-evaluation` | Evaluate cycle deliverables, compute proportional/all-or-nothing reward (BR-632–634) | At cycle end | `retainer:{agreementId}:{cycleIndex}` | Allocation idempotency key per cycle | R3 | P3 | MS §22.3, §40 |
| 18 | `withdrawal-processing` | Submit approved withdrawal to payout provider (W4→W8/W9) | Outbox `withdrawal.processing` | `payout:{withdrawalId}:{attemptNumber}` | `payout_attempts` one-in-flight partial unique; `provider_reference UNIQUE`; real payouts behind feature flag | **R4** | P4 | MS §26, §40 |
| 19 | `payment-reconciliation` | Query provider for unresolved orders; cancel abandoned (P5); detect mismatches | Repeatable (interval: decision) + on webhook gaps | `pay-recon:{paymentOrderId}:{slot}` | State guards; webhook/event dedupe | R5 | P4 | MS §25, §40 |
| 20 | `payout-reconciliation` | Resolve PROCESSING/UNKNOWN payouts by existing reference (W7/W11) | Repeatable + after R4 ambiguity | `payout-recon:{withdrawalId}:{slot}` | State guards; never submits a payout | R5 | P4 | MS §26, §40 |
| 21 | `refund-processing` | Submit approved refunds; ledger REFUND on verified success | Outbox `refund.approved`; campaign completion/cancellation remainder (P) | `refund:{refundId}` | `payment_refunds.provider_refund_id UNIQUE`; status guard | **R4** | P4 | MS §25, §40 |
| 22 | `invoice-generation` | Receipts, invoices, credit notes (invoice-grade, tax engine configurable) | Payment captured; refund succeeded; withdrawal succeeded (receipt) | `invoice:{type}:{sourceId}` | `invoices UNIQUE (series, number)` + unique per source (P) | R1 | P4 | MS §25, §40, §46 |

### 5.1 Implied jobs (not in MS §40 — need confirmation)

| Proposed queue | Purpose | Source | Phase |
|---|---|---|---|
| `ledger-reconciliation` | Run `reconciliation_runs` (ledger invariant, budget vs ledger, projections vs entries); failure blocks money movement | MS §24, §38 `/admin/reconciliation/run`, §50 | P3 |
| `maintenance` | Purge expired tokens/verification rows, expired idempotency records, dispatched outbox rows past retention; expire org invitations | MS §31, §39, §45 retention | P1 |
| `webhook-processing` | Process stored `webhook_events` asynchronously after fast 2xx acknowledgement (alternative: process inline) | MS §25, §38 `/admin/webhooks/:id/reprocess` | P4 |
| `analytics-aggregation` | Background analytics rollups for dashboards | MS §49 "background analytics processing" | P3 |
| `account-retention` | Data-deletion requests / anonymisation after checks | MS §45 | P4 |

## 5.2 Queue technology decision for Phase 3 (OPEN; needs the user's approval; D-039)

**Requirement:** MS §40 "Use BullMQ with Redis and separately managed workers" and MS §5 "Redis … BullMQ for background jobs" (REQ-05.05, REQ-40.01). **Status: NOT implemented.** Phase 1 and 2 run on PostgreSQL only by accepted decisions: D-015 (no Redis on the development machine; a Redis store is required before more than one API instance) and D-024 (database polling behind a `JobHandler` interface "so a queue implementation can replace the scheduler"). Neither decision covers Phase 3; nothing is deferred beyond Phase 2 without a new decision.

**What exists (apps/worker):** `PollingScheduler` runs `JobHandler.runOnce` at intervals; the outbox relay claims rows with `FOR UPDATE SKIP LOCKED`, a lease (`locked_at`, `locked_by`), attempts, exponential backoff capped at 1 h (no jitter), `available_at` for delays and a terminal `failed` state. Jobs are idempotent by guarded updates and unique keys. No Redis client or BullMQ dependency is installed; `docker-compose.yml` defines `redis:7.4-alpine`; the CI workflow has no Redis service.

**Infrastructure limits:** the development machine has no Docker and no WSL (CPU virtualization is disabled in firmware) and Redis has no supported native Windows build, so Redis cannot run locally today. GitHub Actions can run Redis as a service container.

| Option | What it is | Compliance with MS §40 | Local testing | Cost and risk |
|---|---|---|---|---|
| A. BullMQ + Redis from the start of Phase 3 | Queues and workers on BullMQ; the outbox relay becomes the `outbox-dispatch` producer (job id = business operation id); handlers keep the `JobHandler` contract | Compliant | Needs a local Redis: enable virtualization and install Docker or WSL2 (user action, admin rights), or a Redis-compatible Windows server (compatibility with BullMQ must be verified first), or a remote development Redis (tests then depend on the network and a credential) | Extra always-on service in every environment; job tests cannot run on this machine until Redis is available |
| B. BullMQ + Redis, verified in CI only | As A, but job integration tests run only in GitHub Actions (add a `redis` service); local runs skip them | Compliant | None for job code (slow feedback on money-adjacent jobs) | Defects found late; local and CI behaviour can differ |
| C. One queue port, two adapters | Phase 3 jobs written against a small queue interface with a BullMQ adapter (CI, staging, production) and a PostgreSQL adapter (local development and local tests); one contract test suite runs against both | Compliant where deployed; local runs use a substitute | Full, through the PostgreSQL adapter; the BullMQ adapter is exercised in CI | Two adapters to keep equivalent |
| D. PostgreSQL queue only in Phase 3, BullMQ later | Durable job table reusing the relay mechanics; BullMQ added when Redis is introduced | **Deviation from MS §40** for Phase 3; needs explicit approval and a recorded decision | Full | Least infrastructure now; a later migration of every queue |

All options keep the rules MS §40 states for correctness: unique business operation id, idempotent handlers, tolerate duplicate delivery, "rely on database constraints and transactional correctness for financial integrity", no blind retry of financial operations. Enqueueing goes through the transactional outbox in every option, because a Redis write cannot be part of a PostgreSQL transaction.

**Decisions needed from the user:** (1) which option; (2) for A, how Redis will run locally; (3) for B or C, approval to add a Redis service to CI; (4) for D, an explicit, recorded deviation from MS §40. Until then no queue dependency is installed and no architecture change is made.

## 6. Phase rollout

| Phase | Queues |
|---|---|
| P1 Foundation | Worker process skeleton, BullMQ connection, per-job contract framework (§2), retry classes, dead-letter + alerting hooks, graceful shutdown, health; queues `outbox-dispatch`, `email-delivery`; implied `maintenance` |
| P2 Marketplace | `notification-delivery`, `campaign-scheduling`, `campaign-expiration`, `report-generation` |
| P3 Integrations/Rewards/Ledger | `social-account-sync`, `submission-verification`, `content-metadata-sync`, `content-view-tracking`, `content-availability-check`, `fraud-assessment`, `reward-calculation`, `settlement-round-close`, `reward-hold-release`, `pool-settlement`, `retainer-evaluation`; implied `ledger-reconciliation`, `analytics-aggregation` |
| P4 Payments/Production | `withdrawal-processing`, `payment-reconciliation`, `payout-reconciliation`, `refund-processing`, `invoice-generation`; implied `webhook-processing`, `account-retention`; admin jobs UI (`/admin/jobs`) |

## 7. Testing requirements for jobs (from MS §40, §47)

| Test | Expectation |
|---|---|
| Duplicate delivery | Running any job twice with the same op ID produces identical DB state (no duplicate snapshot, allocation, journal, email record) |
| Concurrency | Two workers running `reward-calculation` for the same campaign never overspend the budget (real Postgres via Testcontainers, REQ-47.02) |
| Crash mid-job | Killing the worker after commit but before ack → redelivery is a no-op; killing before commit → full redo |
| Ambiguous payout | Simulated provider timeout → no second payout request; reconciliation resolves it |
| Re-close round | `settlement-round-close` re-run on a CLOSED round changes nothing (BR-803) |
| Replay | Replaying all payment/payout webhooks leaves balances unchanged (MS §48) |
| Provider outage | Tracking failure records unavailable status, never zero; no earnings change |

## 8. Decisions needed (jobs)

| # | Question |
|---|---|
| J-1 | Attempt counts, backoff base/max, and timeouts per retry class/queue. |
| J-2 | Polling/schedule intervals: outbox relay, campaign scheduling sweep, social sync, view tracking cadence (initial / periodic / near-settlement / final / unresolved), reconciliation cadence. Must be derived from real provider quotas (MS §21). |
| J-3 | Worker concurrency per queue and per-provider rate limits. |
| J-4 | Graceful-shutdown grace period. |
| J-5 | Durable dead-letter table `job_runs` (DECISION-DB-09) and alert routing. |
| J-6 | Approve implied queues (§5.1) or fold them into existing ones (e.g. ledger reconciliation under `payment-reconciliation`). |
| J-7 | Webhook processing inline vs async queue. |
| J-8 | Email duplicate tolerance when provider acceptance is ambiguous. |
| J-9 | Retention of dispatched outbox rows, idempotency records, completed BullMQ jobs. |
