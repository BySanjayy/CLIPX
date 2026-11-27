# CLIPX — Session Handoff

**Updated:** 2026-11-27, end of Session 1 (setup complete)

## 1. Where things stand
- **Project:** CLIPX, a creator rewards marketplace owned by LIMAT. India first, INR.
- **Phase:** Setup is complete. **Phase 1 is NOT approved.** Wait for an explicit `APPROVE PHASE 1` from the user.
- **Git:** Repo root is `C:\Users\SEC\Desktop\Claude\Clipx`. Branch is `main`. No remote. Setup checkpoint commit: `docs: add CLIPX specification and project recovery records`. Get its hash with `git log --oneline`; it isn't written here because a file can't contain the hash of the commit it is part of.
- **Implemented:** Documentation and git configuration only. **No source code exists.** No packages are installed.

## 2. Do NOT treat these as complete
- Any product feature. Of the 444 matrix rows, 436 are `NOT_STARTED`, 5 `IN_PROGRESS` (docs/process) and 3 `BLOCKED` (reference material).
- The Phase 1 planning documents (PRD, SITEMAP, DESIGN_SYSTEM, USER_FLOWS, DATABASE_SCHEMA, API_DESIGN, OPENAPI, PERMISSIONS_MATRIX, BUSINESS_RULES, STATE_MACHINES, FINANCIAL_LEDGER, PAYMENT_FLOWS, FRAUD_DETECTION, SECURITY, TEST_PLAN, DEPLOYMENT, COMPLIANCE_CHECKLIST, REFERENCE_ANALYSIS, TESTING_AND_RELEASE). **Not created yet.** They belong to Phase 1.
- D-013: production fee and tax values. Test-only until business and legal approval.

## 3. Files in the repo
| File | Purpose |
|---|---|
| `.gitignore` | Excludes env files/secrets, deps, build, test output, OS files. Keeps `.env.example`. Verified with `git check-ignore`. |
| `.gitattributes` | LF normalization; spec files byte-exact (`-text`); PDF binary (D-014) |
| `docs/source/*` | User originals: spec MD, execution prompt MD, PDF. **Never edit.** |
| `docs/MASTER_SPECIFICATION.md` | Identical copy, authoritative (never edit) |
| `docs/MASTER_EXECUTION_PROMPT.md` | Identical copy (never edit) |
| `docs/DECISIONS.md` | D-001 to D-014; D-003 to D-011 ACCEPTED 2026-11-27 |
| `docs/ARCHITECTURE.md` | Target architecture; implemented-components table |
| `docs/FEATURE_MATRIX.md` | 444 requirement rows, each assigned to a phase; counts corrected |
| `docs/DEVELOPMENT_PROGRESS.md` | Progress log |
| `docs/SESSION_HANDOFF.md` | This file |

## 4. Verification done (Session 1)
- Source SHA-256 hashes unchanged. Re-check them at the start of every session:
  - PDF `c04cd08b4d83f32421b95b6df3fcda413b9dec93b5a2fe2f6e687878e956086a`
  - Spec MD `da4e43bbd5b12c822232d54c6f27013e7f0302e062ce0353b7c26a9e0d3cb821`
  - Execution prompt MD `8eafeaa3729fc4e2ac8e0ab4f847f07dffec0c44db371af8148d2f8ae3ed744e`
- Spec MD vs PDF word comparison: no PDF words missing.
- `git check-ignore`: 14 sample paths behaved as intended.
- `git check-attr`: spec files `text: unset`, PDF `binary: set`.
- Secret review of staged files before commit: pattern scan for keys, tokens, passwords, private keys, `.env`. Every hit was descriptive spec/doc text (e.g. "Never log passwords"), with no credential values. No `.env` or key files staged.
- Tests: none (no code).

## 5. Environment
- Windows 11, Git Bash + PowerShell. Node v22.18.0, Python 3.13.0, git 2.38.1, pdftotext.
- Global git `core.autocrlf=true` is overridden for this repo by `.gitattributes`.
- Commits use the machine's existing global git identity. Claude did not change git config.
- pnpm, Docker, PostgreSQL, Redis: **not checked yet**. Check them at the start of Phase 1. pnpm comes via `corepack enable` (D-011); this is a package-tool action that needs Phase 1 approval.
- No secrets exist or are needed yet.

## 6. Risks
- No reference recording or research doc (D-008, acknowledged). UI fidelity relies on the written design spec only.
- Social APIs (Meta app review, YouTube quota) and Razorpay marketplace permissions may block Phases 3 and 4.
- Tax, legal and fund-custody questions are unresolved (D-013). Real money stays disabled.
- Logo and product-name direction are still open. They are needed early in Phase 1 for the design system and brand kit.

## 7. Accepted decisions to apply in Phase 1
- **D-003:** four-phase mapping. Money-moving parts of the extended features stay FEATURE_GATED until Phases 3/4.
- **D-004:** emerald palette. Payout colors: CPM blue `#2F5BEA`, Retainer gold `#D4A843`, Per-post green `#22C55E`, Pool purple `#8B5CF6` (verify contrast).
- **D-005:** MS §9 routes. Drafts is a tab under submissions; Partners lives at `/creator/referrals`; articles at `/blog/[slug]`.
- **D-006:** 4px spacing, 1280 container, Tailwind breakpoints, and the 9 test viewports from MS §7.
- **D-007:** light marketing; dark creator app; light brand/admin; user's choice saved to the account.
- **D-010:** `Clipx/` is the monorepo root; package scope `@clipx/*`.
- **D-011:** pnpm workspaces + Turborepo, Node 22 LTS, pinned versions, lockfile committed.

## 8. Next steps, in order
1. **Wait for an explicit `APPROVE PHASE 1`.** Do not install, scaffold or write product code before it.
2. Once it arrives:
   1. Create the branch: `git checkout -b feat/clipx-foundation`.
   2. Check pnpm, Docker, Postgres and Redis. Ask about the logo/name direction.
   3. Write the Phase 1 planning docs (REQ-03.03 to REQ-03.17).
   4. Scaffold the monorepo (REQ-06.*). Set up config/env and `.env.example`.
   5. Docker Compose with Postgres, Redis, MinIO and Mailpit.
   6. Prisma foundation tables (identity, orgs, audit, settings, flags, idempotency, outbox) with reviewed migrations.
   7. Contracts and the error envelope.
   8. Auth (REQ-11, REQ-31) and orgs/RBAC (REQ-34.01–03).
   9. Design system and Storybook (REQ-07, REQ-08).
   10. Public site and app shells.
   11. CI.
   12. Run tests and record the results.
   13. Write the Phase 1 report and ask the exact approval question from EP §5.
3. Commit a checkpoint after each tested unit. Update this file and `DEVELOPMENT_PROGRESS.md` each time.

## 9. Startup checklist for the next session
Read: MASTER_SPECIFICATION → MASTER_EXECUTION_PROMPT → DEVELOPMENT_PROGRESS → SESSION_HANDOFF → FEATURE_MATRIX. Then:
- `git status`
- `git branch --show-current`
- `git log -5 --oneline`
- `sha256sum docs/source/*`, compared with §4

Check the actual repo against this handoff before acting.
