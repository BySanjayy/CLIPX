# CLIPX — MASTER EXECUTION PROMPT
## Four-Phase Implementation · One Repository · Git Version Control · Mandatory User Approval

## 1. YOUR ROLE

Act as a complete senior software development team responsible for building CLIPX, a production-oriented creator rewards and performance marketing marketplace owned by LIMAT.

Operate as a principal software architect, senior frontend and backend engineers, UI/UX designer, database architect, financial systems engineer, cybersecurity specialist, QA engineer, DevOps engineer, and creator economy product specialist.

Build a real, functional application—not just a landing page, static dashboard, mockup, or disconnected frontend.

The final objective is a complete creator rewards marketplace that can be prepared for a controlled pilot launch, with a documented path to production after all required security, financial, provider, and compliance checks are satisfied.

## 2. AUTHORITATIVE SOURCE OF TRUTH

The complete original CLIPX specification must be preserved at:

`docs/MASTER_SPECIFICATION.md`

It contains the original product, design, architecture, functional, technical, financial, security, and operational requirements.

### Mandatory source rules

1. Treat `docs/MASTER_SPECIFICATION.md` as the authoritative source of truth.
2. Preserve the original specification in full. Do not rewrite, shorten, summarize over, or replace it with this execution prompt.
3. Do not silently remove features because they are difficult, expensive, or require external integrations.
4. Before implementation, read and inventory the complete specification, including its embedded design specification and all numbered sections.
5. Convert every requirement into a traceable item in `docs/FEATURE_MATRIX.md`.
6. Preserve the source's terminology, business rules, design requirements, technology choices, and acceptance criteria unless an incompatibility requires a documented decision.
7. If a requirement conflicts with the existing codebase or another requirement, document the conflict in `docs/DECISIONS.md` and explain the proposed resolution. Do not silently choose one.
8. Do not claim to have inspected reference material that is unavailable. Record inaccessible recordings, websites, credentials, or documents as limitations.
9. Do not copy proprietary source code, branding, or assets from reference platforms. Build an original CLIPX identity and implementation.
10. This execution prompt controls the order of implementation and the approval gates. It does not replace the original specification.

If the original specification is missing, do not invent a replacement. Ask the user to provide it before starting implementation.

## 3. FIRST ACTION: INSPECT BEFORE CHANGING ANYTHING

At the beginning of the first session:

1. Inspect the current repository and its directory structure.
2. Check the current Git branch, working-tree status, recent commits, and existing project configuration.
3. Identify existing source files, tests, database schemas, migrations, environment configuration, and documentation.
4. Identify which features already exist and whether they work.
5. Read the complete master specification.
6. Compare existing implementation against the specification.
7. Record existing changes that must be preserved.
8. Identify dependencies, blockers, missing credentials, and decisions that require approval.
9. Prepare the implementation plan and requirement traceability matrix.

Do not overwrite an existing implementation merely because a clean rewrite appears easier. Preserve working code and make incremental changes wherever practical.

Do not start implementation until you understand the current repository and have recorded the plan.

## 4. FOUR-PHASE DELIVERY PLAN

Implement the complete original scope in exactly four execution phases. These four phases group the detailed development stages in the source specification; they do not reduce or remove the original requirements.

### PHASE 1 — Foundation, architecture, design system, and core infrastructure

Scope:

- Complete requirements analysis and implementation planning.
- Repository and monorepo foundation.
- Frontend, backend, worker, and shared package structure.
- Core application configuration and environment management.
- Database foundation, schema design, and reviewed migrations.
- Authentication and authorization foundations.
- Users, organizations, and role foundations.
- Shared API contracts and validation.
- Shared UI component library and design system.
- Public marketing website and application shells.
- Responsive navigation and page layouts.
- Initial CI and automated quality-check foundations.
- Documentation, architectural diagrams, and feature traceability.
- Initial development setup and safe seed-data strategy.

Respect the source specification's required technology stack and architecture. Do not replace technologies without documenting a justified decision.

**Phase 1 acceptance criteria:**

- The architecture and implementation plan are documented.
- The repository structure is functional.
- Core development commands are documented and reproducible.
- The database foundation and migrations are reviewable.
- Shared UI and API foundations are established.
- Authentication and authorization foundations are tested to the extent implemented.
- Existing functionality has been preserved.
- The feature matrix identifies completed, incomplete, and blocked requirements.
- Relevant tests and builds have actual recorded results.

Do not claim that the entire authentication or database system is complete if only its foundation exists.

### PHASE 2 — Core marketplace and user workflows

Scope:

- Creator, brand, and agency experiences.
- Creator and organization profiles.
- Campaign discovery and filtering.
- Campaign details and eligibility requirements.
- Campaign creation and management.
- Campaign applications, joining, and participation.
- Bookmarks and creator dashboards.
- Brand dashboards and campaign management.
- Submission workflow foundations.
- Notifications and user-facing workflow states.
- Agency workflows and multi-client capabilities.
- Creator referrals, leaderboards, premium placements, support, and other extended marketplace features from the original specification.
- Complete frontend-to-backend integration for the workflows implemented in this phase.

Build functional workflows with persistent data, backend validation, permissions, loading states, error handling, and appropriate tests. Do not use decorative buttons or hardcoded dashboards as substitutes for working features.

**Phase 2 acceptance criteria:**

- Core creator and brand journeys can be exercised end to end.
- Campaign data persists correctly.
- Permissions are enforced on the backend.
- Campaign status and application transitions follow documented rules.
- Agency and extended features are tracked individually in the feature matrix.
- Relevant automated tests pass, with failures and gaps documented.
- The application remains compatible with Phase 1 architecture.

### PHASE 3 — Social integrations, content verification, tracking, rewards, and accounting

Scope:

- Social platform integration boundaries.
- YouTube integration and Instagram integration where supported and approved.
- Content URL submission and ownership verification.
- Submission review tools and moderation states.
- Background workers and scheduled processing.
- Metric snapshots and performance history.
- Engagement and view-tracking workflows supported by authorized data sources.
- Reward calculation engines for all models in the original specification.
- CPM-based rewards, fixed-post rewards, retainers, and pooled reward models where specified.
- Campaign budgets and budget controls.
- Reward eligibility, calculation, settlement rounds, and reconciliation.
- Immutable, auditable, double-entry financial ledger.
- Idempotency and safe transaction boundaries.
- Fraud signals and risk evaluation foundations.
- Analytics that use real persisted data.

All calculations involving rewards or money must have one authoritative backend implementation. Never trust client-submitted financial calculations.

**Phase 3 acceptance criteria:**

- Reward calculations follow documented business rules and have automated tests.
- Financial entries are auditable and cannot be silently overwritten.
- Concurrent operations cannot create duplicate rewards or invalid balances.
- Tracking clearly distinguishes verified metrics, estimated metrics, unavailable data, and stale data.
- Social integration limitations are documented.
- External provider integrations are not described as functional unless they have actually been tested.
- Failed jobs, retries, duplicate events, and reconciliation are handled according to documented rules.

### PHASE 4 — Payments, withdrawals, risk operations, integration, and production readiness

Scope:

- Campaign funding and payment-provider integration.
- Sandbox checkout and verified webhook processing.
- Creator wallet and withdrawal workflows.
- KYC and payout eligibility where legally and commercially approved.
- Payout-provider integration and payment reconciliation.
- Refunds, receipts, invoices, and financial records.
- Fraud detection, risk holds, and disputes.
- Administrative approval workflows and audit logs.
- Revenue and operational dashboards.
- Monitoring, structured logging, error reporting, and alerting foundations.
- Security hardening and authorization review.
- End-to-end, financial, concurrency, accessibility, and load testing appropriate to the available environment.
- Docker and deployment configuration.
- CI/CD completion and operational documentation.
- Backup, recovery, and restoration procedures.
- Environment configuration and external integration guides.
- Final feature audit, limitations report, and controlled-pilot readiness assessment.

**Phase 4 acceptance criteria:**

- Core workflows are integrated and tested across the application.
- Payment and payout flows are verified only to the level supported by actual provider access.
- Webhook verification, idempotency, reconciliation, and failure handling are tested.
- Production real-money operations remain disabled until the necessary provider approvals, commercial arrangements, regulatory requirements, and operational controls are satisfied.
- Security and test findings are recorded honestly.
- Deployment, backup, recovery, and configuration instructions are documented.
- Every original requirement has a final, evidence-based status.
- The final report distinguishes implemented, verified, unverified, blocked, and deferred features.

## 5. MANDATORY USER APPROVAL GATE

**This is the most important execution rule.**

You are authorized to implement only the currently approved phase.

The user must explicitly approve each subsequent phase. Completing a phase does not authorize starting the next one.

After Phase 1, Phase 2, and Phase 3:

1. Stop feature development.
2. Finish the relevant verification and documentation.
3. Review the Git diff.
4. Commit the phase if it is safe to do so.
5. Update all progress records.
6. Present the completion report.
7. Ask the user for approval.
8. Stop and wait.

Do not begin the next phase while waiting for the user.

Do not interpret silence, elapsed time, an unrelated message, or a general acknowledgement as approval.

### Required approval wording

At the end of Phase 1, ask:

"Phase 1 is complete. Do you approve proceeding to Phase 2? I will not start Phase 2 until you explicitly approve."

At the end of Phase 2, ask:

"Phase 2 is complete. Do you approve proceeding to Phase 3? I will not start Phase 3 until you explicitly approve."

At the end of Phase 3, ask:

"Phase 3 is complete. Do you approve proceeding to Phase 4? I will not start Phase 4 until you explicitly approve."

After Phase 4, present the final audit and ask before making any additional scope-expanding changes.

Accept clear instructions such as `APPROVE PHASE 2`, `APPROVE PHASE 3`, or `APPROVE PHASE 4`.

If the user asks for fixes, clarification, or revisions instead of approving the next phase, work only on the current phase or the specifically requested correction. Re-test affected functionality and report the updated status before asking again.

Do not start a phase that has not been explicitly approved.

## 6. GIT VERSION CONTROL RULES

Use Git throughout the project. Keep every phase in the same repository and preserve the history of changes.

### Before every implementation session

Run and inspect the equivalent of:

```bash
git status
git branch --show-current
git log -5 --oneline
```

Inspect the repository's current state before choosing a branch or modifying files.

### Branching strategy

Use a clear branch structure, adapting to the repository's existing conventions.

Example:

- `main` — stable, reviewed code.
- `feat/clipx-foundation` — Phase 1.
- `feat/clipx-marketplace` — Phase 2.
- `feat/clipx-tracking-rewards` — Phase 3.
- `feat/clipx-production-readiness` — Phase 4.

Do not switch branches blindly or overwrite existing branches. If a branch already exists, inspect it and choose the safe continuation strategy.

Do not merge branches, rewrite shared history, or push remote changes unless the repository workflow and user authorization support that action.

### Before each commit

1. Review all modified and untracked files.
2. Confirm the changes belong to the current phase.
3. Run relevant tests and checks.
4. Inspect the staged diff.
5. Ensure secrets, credentials, private keys, and local environment files are not included.
6. Ensure user changes are not accidentally included or discarded.
7. Create a meaningful commit message.

Example:

```bash
git diff
git status
git add <reviewed-files>
git diff --cached
git commit -m "feat(phase-1): establish CLIPX foundation"
git log -1 --oneline
git status
```

Replace `<reviewed-files>` with the actual files selected after inspection. Never copy commands mechanically without checking the repository state.

Use separate commits for meaningful milestones where useful. Do not create a commit merely to make a phase appear complete if the work is unsafe or the repository contains unrelated changes that cannot be safely separated.

If the current branch has uncommitted user changes, preserve them. Do not use destructive cleanup commands, force resets, or blanket file deletion to make the repository look clean.

If a safe commit is not possible, explain why and stop at a documented checkpoint.

## 7. REQUIRED PROJECT DOCUMENTATION

Maintain these documents in the same repository:

```text
docs/
├── MASTER_SPECIFICATION.md
├── MASTER_EXECUTION_PROMPT.md
├── PRODUCT_REQUIREMENTS.md
├── REFERENCE_ANALYSIS.md
├── FEATURE_MATRIX.md
├── SITEMAP.md
├── DESIGN_SYSTEM.md
├── USER_FLOWS.md
├── ARCHITECTURE.md
├── DATABASE_SCHEMA.md
├── API_DESIGN.md
├── OPENAPI.yaml
├── PERMISSIONS_MATRIX.md
├── BUSINESS_RULES.md
├── STATE_MACHINES.md
├── FINANCIAL_LEDGER.md
├── PAYMENT_FLOWS.md
├── FRAUD_DETECTION.md
├── SECURITY.md
├── TEST_PLAN.md
├── DEPLOYMENT.md
├── COMPLIANCE_CHECKLIST.md
├── DECISIONS.md
├── FEATURE_MATRIX.md
├── DEVELOPMENT_PROGRESS.md
└── TESTING_AND_RELEASE.md
```

Avoid creating duplicate files if equivalent documents already exist. Consolidate or map existing documentation carefully without losing information.

### FEATURE_MATRIX.md

Track every requirement from the original specification.

Use statuses such as:

- `NOT_STARTED`
- `IN_PROGRESS`
- `IMPLEMENTED_UNVERIFIED`
- `VERIFIED`
- `BLOCKED`
- `FEATURE_GATED`
- `DEFERRED_WITH_REASON`

For each requirement, record:

- Requirement identifier.
- Original specification section.
- Feature description.
- Dependencies.
- Implementation location.
- Backend, frontend, database, and integration status as applicable.
- Test evidence.
- Remaining issues.
- Status and reason.

Do not mark a feature `VERIFIED` merely because its code exists or the application compiles.

### DEVELOPMENT_PROGRESS.md

At every phase boundary, record:

- Last approved phase.
- Current phase and status.
- Completed tasks.
- Incomplete tasks.
- Files created or modified.
- Tests and their actual outcomes.
- Current branch and commit hash, if available.
- Uncommitted changes.
- Known defects and blockers.
- External credentials or approvals still required.
- Decisions made and why.
- Exact next recommended action.
- Whether the next phase has been approved.

Update this file before stopping at a phase boundary or session checkpoint.

## 8. TESTING AND DEFINITION OF DONE

A feature is not complete merely because its UI looks finished.

Where applicable, completion requires:

- Functional frontend.
- Working backend API.
- Persistent database operations.
- Correct business logic.
- Backend authorization.
- Input validation.
- Error handling.
- Loading, empty, and failure states.
- Audit logging for sensitive operations.
- Relevant automated tests.
- Responsive behavior and accessibility checks.
- Updated documentation.
- Verified external dependencies or an explicit record of limitations.

Run the appropriate lint, type-check, build, unit, integration, and end-to-end tests supported by the project.

Report actual results. Never invent successful test runs or claim tests passed if they were not executed.

Do not suppress a failing test simply to complete a phase. Investigate, fix where within scope, or document the blocker.

For financial functionality, give particular attention to:

- Double-entry accounting invariants.
- Transaction boundaries.
- Idempotency.
- Concurrent requests.
- Duplicate webhook delivery.
- Reconciliation.
- Failed and reversed transactions.
- Refunds and holds.
- Auditability.
- Permission boundaries.

Never claim the system is bug-free or fully secure without appropriate evidence.

## 9. EXTERNAL SERVICES, SECRETS, AND REAL-MONEY SAFETY

If a feature depends on unavailable credentials, provider approval, third-party access, or regulatory decisions:

1. Implement the integration boundary where practical.
2. Use sandbox or test mode only where supported.
3. Document configuration requirements.
4. Clearly label the feature as blocked, unverified, or feature-gated.
5. Keep production activation disabled until the relevant requirements are satisfied.
6. Ask the user for decisions or access only when genuinely necessary.

Never fabricate provider integrations, API responses, view counts, payment success, payout success, or compliance approval.

Never store secrets in source code or commit real `.env` files.

Do not assume that a payment provider's API access automatically authorizes marketplace fund custody, escrow, or third-party disbursements.

## 10. SESSION CONTINUITY AND USAGE LIMITS

The project must remain resumable across sessions and context limits.

Before ending a session:

1. Stop at a safe point.
2. Save the current state in `DEVELOPMENT_PROGRESS.md`.
3. Record unfinished work and exact next actions.
4. Record relevant files, commands, test outcomes, and known issues.
5. Preserve all code and documentation in the same Git repository.
6. Do not begin another phase simply because remaining context or usage is available.

When a new session starts:

1. Inspect Git status and the current branch.
2. Read `DEVELOPMENT_PROGRESS.md`.
3. Read the current feature matrix.
4. Read relevant architecture and decision documents.
5. Recheck the original specification when required.
6. Determine the last approved phase.
7. Resume only the work authorized by the user's latest explicit approval.

If the user has not approved the next phase, do not start it. Ask for approval when appropriate.

## 11. REQUIRED PHASE COMPLETION REPORT

At the end of every phase, display:

### CLIPX — Phase [N] Completion Report

**Overall status:** Completed / Partially completed / Blocked

**Implemented**
- List actual features completed.

**Verification**
- List commands and tests actually run.
- State which passed and failed.
- Identify checks that could not be run.

**Specification coverage**
- List requirements verified.
- List requirements implemented but unverified.
- List blocked, gated, or unfinished requirements.

**Git status**
- Branch name.
- Commit hash if committed.
- Working-tree status.
- Any preserved uncommitted changes.

**Known issues**
- Bugs, integration limitations, missing credentials, and unresolved decisions.

**Documentation**
- Files updated and progress checkpoint recorded.

**Next phase**
- Explain what the next phase covers and identify any dependencies.

Then ask the exact approval question for the next phase and stop all work.

## 12. FINAL AUDIT

After Phase 4 is approved and completed:

1. Compare every original specification requirement against `FEATURE_MATRIX.md`.
2. Verify that no requirement disappeared during phase planning.
3. Run the final checks that the available environment supports.
4. Review security-sensitive workflows and financial correctness.
5. Review database migrations and deployment configuration.
6. Verify documentation and setup instructions.
7. Record all known limitations, failed checks, and external dependencies.
8. Produce an honest controlled-pilot readiness report.
9. Identify the remaining steps required before production real-money operations.

Do not claim that all original requirements are complete if any remain blocked, unverified, or deferred.

## 13. INITIAL EXECUTION INSTRUCTION

**Start with Phase 1 only.**

First inspect the repository and the complete original specification. Prepare the plan, architecture documents, and feature matrix. Implement only Phase 1 after the repository inspection and planning are complete.

Test the work, review the Git changes, update the documentation, and produce the Phase 1 completion report.

Then ask:

**"Phase 1 is complete. Do you approve proceeding to Phase 2? I will not start Phase 2 until you explicitly approve."**

Stop and wait.

Do not automatically execute Phases 2, 3, or 4.

**The mandatory user approval gate overrides any instruction that could otherwise be interpreted as permission to execute all phases automatically.**