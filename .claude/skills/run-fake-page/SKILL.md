---
name: run-fake-page
description: Start the fake Snap4ID page (bridge, fake verifier, Partner API on :8090) to test an app or backend without a Snap4ID account. Use before running an example or a UI test against it.
---

# Run the fake Snap4ID page

From the repository root (Node 22):

```sh
npm ci                 # once
npm run fake-page      # builds the packages, then serves http://127.0.0.1:8090 (keep it running)
```

Ready when it prints `fake Snap4ID page: http://127.0.0.1:8090/embed/test-verifier`. Check:
`curl -s http://127.0.0.1:8090/api/v1/embed/partners/test-verifier` answers the partner's JSON.

- Partners: `test-verifier` (the page's verifier stand-in checks purchases) and `test-backend` (your backend unlocks
  through the Partner API). Both sell `dev.snap4id.test.photo`.
- Origins for an app: `http://127.0.0.1:8090` (iOS simulator), `http://10.0.2.2:8090` (Android emulator), the
  computer's LAN address for a phone (start the page with `FAKE_SNAP4ID_HOST=0.0.0.0`).
- Webhooks to your backend: start it with `FAKE_SNAP4ID_WEBHOOK_URL=http://127.0.0.1:8012/webhooks/snap4id`.
- State and throwaway test keys: `.local/` at the root; delete it (with the page stopped) to reset.
- Port 8090 taken: `FAKE_SNAP4ID_PORT=<port>`.

More: `tools/fake-snap4id-page/README.md` (controls, endpoints, environment).
