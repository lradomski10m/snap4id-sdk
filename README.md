# Snap4ID SDK

Embed Snap4ID (ID and passport photos: capture, processing, delivery) in your mobile app, sell the photo through the
App Store or Google Play, and work with the Snap4ID Partner API from your backend.

## Start here

- **Try it now, no account**: run the example app on your machine (a development build in the iOS simulator or
  Android emulator, not Expo Go) against the local fake Snap4ID page and a fake store, no purchases:
  `npm ci && npm run fake-page`, then the steps in
  [`examples/partner-app/README.md`](examples/partner-app/README.md#run-it-against-the-fake-page).
- **Go live**: get your partner id from Snap4ID ([onboarding](docs/src/content/docs/go-live/onboarding.md)), then
  integrate against `https://snap4.id` ([quickstart](docs/src/content/docs/integrate/react-native/index.md)).
- **Using an AI coding agent?** Install the Snap4ID skills: [Coding agents](#coding-agents).

**Documentation**: the partner docs site, <https://sdk.snap4.id> (built from [`docs/`](docs/)), with `llms.txt` / `llms-full.txt` and an
[agent context](agent-context/AGENTS.md) for coding agents.

## Packages

| Package | For | |
| --- | --- | --- |
| [`@snap4id-sdk/app-embed`](packages/typescript/app-embed/) | React Native / Expo apps | The embed component and Expo config plugin: WebView, bridge, store purchases, file delivery, recovery |
| [`@snap4id-sdk/embed-protocol`](packages/typescript/embed-protocol/) | Any host | The bridge contract: message types, JSON Schemas, the host shim |
| [`@snap4id-sdk/partner-api`](packages/typescript/partner-api/) | Node backends | Signed Partner API client and `job.paid` webhook verification |
| [`@snap4id-sdk/purchase-verifier`](packages/typescript/purchase-verifier/) | Node backends | App Store / Google Play receipt verification and `verifyAndUnlock` |

All packages share one version.

## Examples

- [`examples/partner-app`](examples/partner-app/): a copyable Expo app with `<Snap4IdFlow>`.
- [`examples/partner-backend`](examples/partner-backend/): a copyable partner backend (`node:http`): purchases,
  the `job.paid` webhook, keeping the files.
- [`examples/purchase-verifier-self-host`](examples/purchase-verifier-self-host/): run the purchase verifier on your
  own host.

## Test tools

[`tools/fake-snap4id-page`](tools/fake-snap4id-page/): a fake Snap4ID page on your machine, for testing your app and
backend without a Snap4ID account (the bridge, a fake verifier and the Partner API; accepts the fake store's
receipts). `npm ci && npm run fake-page`, then point a development build at `http://127.0.0.1:8090` with partner
`test-verifier` (or `test-backend` for your own backend). See its README and the docs' "Fake store" page.

## Contracts

[`contracts/`](contracts/): the Partner API OpenAPI document, the embed contract and the signing test vectors.

## Develop

Node 22 (the docs site needs Node 22.23.4 or later).

```sh
npm ci
npm run build
npm test
npm run docs:build
```

## Coding agents

[`AGENTS.md`](AGENTS.md) maps this repository for coding agents (each package and example has its own), with skills in
`.claude/skills/`. For your own project's agent, install the [agent context](agent-context/AGENTS.md) (rules and
skills): steps per agent in [the docs](docs/src/content/docs/reference/agent-context.md). Claude Code installs the
skills as a plugin from this repository's marketplace (`.claude-plugin/marketplace.json`):

```sh
claude plugin marketplace add lradomski10m/snap4id-sdk
claude plugin install snap4id@snap4id-sdk
```

## Contributing

This repository is generated: see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[Apache-2.0](LICENSE).
