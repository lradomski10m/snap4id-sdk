# partner-portal

An example partner website: the portal of a fictional driving school (in Polish), with its own backend, where a student
takes an ID photo without leaving the page. It embeds Snap4ID with the `web-embed` script and unlocks photos with
`partner-api`. Plain `node:http` and plain HTML: no framework, no database, no build step (the server bundles the React view itself). It is written to be copied.
Licence: Apache-2.0.

Where to look:

| File | What it shows |
| --- | --- |
| `src/pages.ts` (`photoWidget`), `public/student.js` | HTML and JavaScript on a page, and what the portal does on each event (`public/events.js`) |
| `public/own-window.js` | Snap4ID in the portal's own window: a `<dialog>` with the school's header and close button |
| `src/react-view.tsx` | the same with the React component from the npm package |
| `src/unlock.ts` | the unlock endpoint: login, CSRF, **whose job it is**, then the grant; approval; `onJobCreated` |
| `src/web-unlock.ts` | spending a grant safely: an exact copy of `partner-api`'s tested example |
| `src/state.ts` | the data, and the SQL that serialises one user's grants |
| `src/webhook.ts`, `src/photos.ts` | `job.paid` and copying the paid files |
| `src/server.ts` (`securityHeaders`) | the Content-Security-Policy and Permissions-Policy of a strict portal |

## Run it against the fake page

From the repository root, in two terminals. The fake page (`tools/fake-snap4id-page` in the SDK repository) is the
stand-in Snap4ID on `:8090`; it creates the test keys the portal uses, so start it first.

```sh
npm run fake-page                                                        # :8090
npm run --workspace examples/partner-portal dev                          # :8013, the school unlocks the photo
PORTAL_PAYMENT=snap4id PORT=8014 npm run --workspace examples/partner-portal dev   # the student pays
```

Open **`http://127.0.0.1:8013`** (exactly this address: the portal refuses forms from any other origin). The portal is on
`127.0.0.1` and Snap4ID on `localhost`, so the browser treats them as different sites, as in real life. To get the
`job.paid` webhook, start the fake page with `FAKE_SNAP4ID_WEBHOOK_URL=http://127.0.0.1:8013/webhooks/snap4id`; without
it the portal still gets the photo when the student's page reports that the photo is finished.

| Student | What happens |
| --- | --- |
| Anna | the package includes one photo: unlocked; a second one is denied |
| Jan | no photo in the package: denied |
| Ola | the office approves first (`/office`, "Zatwierdź"); her open window then shows the photos |

`/office` also lists the grants and the webhooks, and sells a student one more photo, so you can try again. The links
under the photo switch how Snap4ID sits on the page: Snap4ID's window (`?view=modal`), inside the page (`?view=inline`),
the portal's own window (`?view=overlay`), the JavaScript API (`?view=js`) or the React component (`?view=react`). To
start from nothing, delete the data folder (`.local/partner-portal/{PORT}`).

**This is a demo:** anyone who opens it can log in as any student and use the office page. Put your user authentication
in place of it, and never run it with a key whose unlocks are billed.

## Environment

Read once at start; a missing or wrong value stops the process with `partner-portal refused to start: <VARIABLE>: …`.

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORTAL_PAYMENT` | `partner` | `partner`: the school unlocks. `snap4id`: the student pays in the window |
| `SNAP4ID_ORIGIN` | `http://localhost:8090` | where `v1.js` and the page come from (`https`, or `http` on this machine) |
| `SNAP4ID_API_BASE_URL` | the origin | where the Partner API is, when it is elsewhere |
| `SNAP4ID_PARTNER_ID` | `test-web-partner` / `test-web-snap4id` | your partner id |
| `SNAP4ID_KEY_ID` | the test key's | your key id (required for a Snap4ID that is not on this machine) |
| `SNAP4ID_PRIVATE_KEY` or `_FILE` | the test key | your Ed25519 private key, PKCS #8 PEM (same rule) |
| `SNAP4ID_ENVIRONMENT` | `sandbox` | `production` unlocks are billed |
| `PORTAL_ORIGIN` | `http://127.0.0.1:{PORT}` | this portal as the browser sees it |
| `PORT`, `HOST` | `8013`, `127.0.0.1` | where to listen |
| `DATA_DIR` | `.local/partner-portal/{PORT}` | the state file and the copied photos |

Behind your own HTTPS proxy, set `PORTAL_ORIGIN=https://your.address`: the session cookie is then `Secure`, and that
origin is the one Snap4ID must have in its list of your sites.

## Develop

From this folder: `npm test`, `npm run typecheck`, and `npm run e2e` for the browser tests (once:
`npx playwright install chromium firefox webkit`).

The browser tests (`e2e/`) start the fake page and the portal themselves, on two different sites, over HTTPS with a
certificate made at start (needs `openssl`); no port has to be free and nothing needs to run beforehand. They cover
Chromium, Firefox and WebKit at desktop and phone size, two workers, about ten minutes. One engine or file:
`npm run e2e -- --project=chromium-desktop resume`.
