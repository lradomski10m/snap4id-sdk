# Contracts

The wire contracts between a partner and Snap4ID, as published by Snap4ID. Do not edit them.

| File | What |
| --- | --- |
| `partner-api.openapi.json` | The Partner API (server to server): unlock a job, read a job and its files, the `job.paid` webhook |
| `embed-contract.json` | The embed configuration contract (partner configuration, theme tokens) |
| `partner-api-signing-vectors.json` | Test vectors for the Partner API request signature (Ed25519) |
| `partner-webhook-vectors.json` | Test vectors for the `job.paid` webhook signature |

The bridge messages between the Snap4ID page and the app are JSON Schemas in
[`packages/typescript/embed-protocol/schema/`](../packages/typescript/embed-protocol/schema/).
