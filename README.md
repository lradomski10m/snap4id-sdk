# Snap4ID SDK

Embed Snap4ID (ID and passport photos: capture, processing, delivery) in your **mobile app** or **website**, and work
with the Snap4ID Partner API from your backend. What differs between the two:
[mobile app or website](docs/src/content/docs/overview/app-or-website.md).

## Start here

- **Try it now, no account**: `npm ci && npm run fake-page` starts a fake Snap4ID page on your machine. Then run one of
  the two against it, without real payments:
  - the example **app** (a development build in the iOS simulator or Android emulator, not Expo Go): the steps in
    [`examples/partner-app/README.md`](examples/partner-app/README.md#run-it-against-the-fake-page);
  - the demo **website**: `npm run --workspace examples/partner-portal dev`, then open `http://127.0.0.1:8013`
    ([README](examples/partner-portal/README.md)).
- **Go live**: get your partner id from Snap4ID ([onboarding](docs/src/content/docs/go-live/onboarding.md)), then
  integrate against `https://snap4.id`: [mobile app](docs/src/content/docs/choose-your-setup.md),
  [website](docs/src/content/docs/integrate/web/index.md).
- **Using an AI coding agent?** Install the Snap4ID skills: [Coding agents](#coding-agents).

**Documentation**: the partner docs site, <https://sdk.snap4.id> (built from [`docs/`](docs/)), with `llms.txt` / `llms-full.txt` and an
[agent context](agent-context/AGENTS.md) for coding agents.

## Packages

| Package | For | |
| --- | --- | --- |
| [`@snap4id-sdk/app-embed`](packages/typescript/app-embed/) | React Native / Expo apps | The embed component and Expo config plugin: WebView, bridge, store purchases, file delivery, recovery |
| [`@snap4id-sdk/embed-protocol`](packages/typescript/embed-protocol/) | Any native app | The bridge contract: message types, JSON Schemas, the host shim |
| [`@snap4id-sdk/purchase-verifier`](packages/typescript/purchase-verifier/) | Node backends of apps | App Store / Google Play receipt verification and `verifyAndUnlock` |
| [`@snap4id-sdk/web-embed`](packages/typescript/web-embed/) | Websites | The website script as npm, and the React component: shows the page in a window or inline |
| [`@snap4id-sdk/partner-api`](packages/typescript/partner-api/) | Node backends | Signed Partner API client and `job.paid` webhook verification |

All packages share one version.

## Examples

- [`examples/partner-app`](examples/partner-app/): a copyable Expo app with `<Snap4IdFlow>`.
- [`examples/partner-portal`](examples/partner-portal/): a demo website of a driving school with its own small server:
  every way to show the page, the unlock endpoint, the webhook.
- [`examples/partner-backend`](examples/partner-backend/): a copyable partner backend (`node:http`): purchases,
  the `job.paid` webhook, keeping the files.
- [`examples/purchase-verifier-self-host`](examples/purchase-verifier-self-host/): run the purchase verifier on your
  own host.

## Test tools

[`tools/fake-snap4id-page`](tools/fake-snap4id-page/): a fake Snap4ID page on your machine, for testing your app
or website and your backend without a Snap4ID account. `npm ci && npm run fake-page`, then:

- a development build of an app opens `http://127.0.0.1:8090` with partner `test-verifier` (or `test-backend` for your
  own backend): the docs' "Fake store" page;
- a website loads the script from `http://localhost:8090`: the docs' "Test and launch" page.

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
