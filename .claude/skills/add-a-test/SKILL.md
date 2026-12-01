---
name: add-a-test
description: Add a test to a package or an example of this SDK (unit test, or a Maestro UI flow of the partner app against the fake page) and run it. Use when asked to cover a behaviour with a test.
---

# Add a test

Exported files change upstream (root `CONTRIBUTING.md`): write the test in your copy, run it, and propose it in an
issue. Pick the kind:

| Where | Framework | Put it in | Run (repository root) |
| --- | --- | --- | --- |
| `packages/typescript/app-embed` | Jest (`jest-expo`) | `tests/**/<name>.test.ts(x)` | `npm run --workspace packages/typescript/app-embed test` |
| `packages/typescript/embed-protocol`, `partner-api`, `purchase-verifier` | Vitest | `tests/<name>.test.ts` | `npm run --workspace packages/typescript/<name> test` |
| `examples/partner-app` (unit) | Jest (`jest-expo`) | `__tests__/<name>.test.ts(x)` | `npm run --workspace examples/partner-app test` |
| `examples/partner-backend` | Vitest | `tests/<name>.test.ts` | `npm run --workspace examples/partner-backend test` |
| `tools/fake-snap4id-page` | Vitest | `tests/<name>.test.ts` | `npm run --workspace tools/fake-snap4id-page test` |
| partner app UI (Maestro) | Maestro | `examples/partner-app/maestro/<name>.yaml` | `examples/partner-app/scripts/e2e-fake-page.sh ios examples/partner-app/maestro/<name>.yaml` |

Steps:

1. Read two neighbouring tests in the same folder and copy their setup (mocks, helpers such as
   `packages/typescript/app-embed/src/testing/` for the component: `FakeStore`, in-memory ports, `createTestClient`).
2. Name the behaviour in the test title; assert the outcome, not the implementation.
3. Run the workspace's tests (table), then `npm run typecheck` and `npm run lint` at the root.

Maestro flows: start from `examples/partner-app/maestro/fake-page-purchase.yaml` (it launches the app through the dev
client link the script passes as `DEV_URL`). Find the fake page's controls by their label and the app's by `testID`
(`get-photo`, `photos-list`, `photo-row-<jobId>`, `tile-image-<code>`, `photo-order-code`); the page's controls are
listed in `tools/fake-snap4id-page/README.md`. Needs the fake page running (skill `run-fake-page`).
