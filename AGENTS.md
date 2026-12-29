# Snap4ID SDK: map for coding agents

This is the public Snap4ID SDK: npm packages (`@snap4id-sdk/*`), copyable examples, a fake Snap4ID page for testing
without an account, and the partner docs site (https://sdk.snap4.id). It is **generated** by a one-way export from Snap4ID's own repository:
do not change exported files here (`npm run check:export` fails on a direct edit). Changes come from Snap4ID: report a
problem or a wish as an issue (`CONTRIBUTING.md`); the fix arrives with the next export.

## Where to read

| You want to | Read |
| --- | --- |
| integrate Snap4ID into an app | the docs site: `docs/src/content/docs/choose-your-setup.md`, then `docs/src/content/docs/integrate/react-native/` or `docs/src/content/docs/integrate/native-app/`, `docs/src/content/docs/set-up-payments/`, `docs/src/content/docs/test/`, `docs/src/content/docs/go-live/` |
| integrate Snap4ID into a website | the docs site: `docs/src/content/docs/integrate/web/` (start with `docs/src/content/docs/integrate/web/index.md`), `docs/src/content/docs/backend/` |
| read all docs | `docs/src/content/docs/index.md` first; as one file: `docs/dist/llms-full.txt` after `npm run docs:build` |
| give your own project's coding agent the Snap4ID rules | `agent-context/AGENTS.md` and `agent-context/skills/` (install steps per agent: `docs/src/content/docs/reference/agent-context.md`; Claude Code plugin `snap4id` from `.claude-plugin/marketplace.json`) |
| run an example | its README: `examples/partner-app/README.md` (app), `examples/partner-portal/README.md` (website), `examples/partner-backend/README.md`, `examples/purchase-verifier-self-host/README.md` |
| use a package | its README (API summary): `packages/typescript/<name>/README.md` |
| test without Snap4ID or a store account | `tools/fake-snap4id-page/README.md`; the docs' test pages: `docs/src/content/docs/test/` (app), `docs/src/content/docs/integrate/web/launch.md` (website) |

Each package, example, the fake page and `docs/` also has an `AGENTS.md` (local commands, layout, gotchas).

## Layout

- `packages/typescript/app-embed`: React Native component and Expo config plugin (published as TypeScript source).
- `packages/typescript/embed-protocol`: the bridge contract (messages, JSON Schemas, receipts, signing).
- `packages/typescript/purchase-verifier`: App Store / Google Play receipt verification and `verifyAndUnlock` (Node).
- `packages/typescript/web-embed`: the website script and React component.
- `packages/typescript/partner-api`: signed Partner API client and `job.paid` webhook verification (Node).
- `examples/partner-app` (Expo app), `examples/partner-portal` (demo website), `examples/partner-backend` (`node:http`),
  `examples/purchase-verifier-self-host`.
- `tools/fake-snap4id-page`: the fake Snap4ID page on `:8090` (bridge, fake verifier, Partner API; fake receipts).
- `contracts/`: the Partner API OpenAPI document, the embed contract, signing test vectors. `docs/`: the docs site.

## Commands (repository root)

Node 22.23.4 or later (Node 24 works for everything; the docs site needs at least 22.23.4). `npm ci` may warn that
some dependencies' install scripts were not run: expected, nothing depends on them.

```sh
npm ci                 # install every workspace
npm run build          # build the Node packages (dist/), then typecheck everything
npm test               # every workspace's tests (after a build)
npm run lint
npm run typecheck
npm run fake-page      # build the packages, then serve the fake page on http://127.0.0.1:8090
npm run docs:build     # the docs site into docs/dist/ (fails on a broken link)
npm run docs:test      # the generated reference pages are up to date
npm run check:export   # no exported file was changed by hand
```

One workspace: `npm run --workspace packages/typescript/partner-api test` (any workspace folder, any of its scripts).
The partner app against the fake page: `npm run --workspace examples/partner-app e2e:fake-page:ios` (a Maestro UI
test) and `npm run --workspace examples/partner-app storekit:ios` (Xcode StoreKit testing); see its README.

## Skills

`.claude/skills/`: `run-fake-page`, `run-example-ios` (the partner app on a simulator against the fake page),
`run-example-ios-storekit` (the real purchase sheet with Xcode StoreKit testing), `add-a-test`.

## Rules

- One-way export: never edit exported files; describe the change in an issue instead. Experiments belong in a copy
  (the examples are meant to be copied into your own project).
- No secrets in the repository. The fake page writes throwaway test keys to `.local/` (gitignored); delete `.local/` to
  reset its state.
- The only production Snap4ID origin is `https://snap4.id`; local testing uses the fake page.
