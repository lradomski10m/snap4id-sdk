# @snap4id-sdk/web-embed

Shows the Snap4ID page on a website: the script `v1.js`, the same as an npm package, and a React component. API summary:
`README.md`; options and events: `docs/src/content/docs/integrate/web/reference.md`.

Commands (from this folder):

```sh
npm test               # Vitest (includes a build)
npm run test:browser   # Playwright, Chromium and WebKit (once: npx playwright install chromium webkit)
npm run typecheck
npm run lint           # also refuses HTML strings, storage and inline styles in src/
npm run build          # dist/ (script, ESM, CJS, types); fails when the script grows past its size limit
```

Layout: `src/index.ts` (entry `.`), `src/react/` (entry `./react`), `src/browser.ts` + `src/auto.ts` (the script tag),
`src/controller.ts` (one embed), `src/session.ts` (the messages with the page), `src/unlock.ts` (calls your unlock
endpoint), `src/resume.ts` (the unfinished photo), `src/ui/` (window, inline, button, styles), `tests/`.

Gotchas:

- `onCompleted` is never proof of payment: only a server unlocks a photo.
- No runtime dependencies. The messages come from `embed-protocol`'s `./web-host`, bundled into `dist/`.
- After a change here, `npm run build` before running the fake page or the demo website.
- Exported from Snap4ID's source repository: do not edit here (root `CONTRIBUTING.md`).
