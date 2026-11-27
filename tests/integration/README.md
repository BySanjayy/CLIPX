# tests/integration

Cross-cutting integration tests. In Phase 1, tests live next to the code they cover:

- unit: `packages/*/src/*.test.ts`
- integration (real PostgreSQL): `packages/database/src/*.integration.test.ts`, `apps/api/src/*.integration.test.ts`, `apps/worker/src/*.integration.test.ts`
- e2e: `apps/web/e2e/`

See docs/TEST_PLAN.md for what lands here in later phases.
