# Example: partner website (node:http)

A driving school's portal (in Polish) with Snap4ID in its pages: every way to show it, the unlock endpoint, the
`job.paid` webhook and file copy. How to run it against the fake page and every setting: `README.md`. Concepts:
`docs/src/content/docs/integrate/web/index.md`.

Commands (from this folder):

```sh
npm test               # Vitest
npm run typecheck
npm run dev            # http://127.0.0.1:8013; start the fake page first (`npm run fake-page` in the root)
npm run e2e            # Playwright against the fake page (once: npx playwright install chromium firefox webkit)
```

Layout: `src/server.ts` (routes, security headers), `src/pages.ts` (HTML), `public/` (browser code: `student.js`,
`own-window.js`, `events.js`), `src/react-view.tsx`, `src/unlock.ts` + `src/web-unlock.ts` (the unlock),
`src/webhook.ts`, `src/photos.ts`, `src/state.ts` (a JSON file standing in for your database), `tests/`, `e2e/`.

Gotchas:

- Open `http://127.0.0.1:8013`, not `localhost`: the portal refuses forms from any other origin.
- It is a demo: anyone can log in as any student. Never run it with a key whose unlocks are billed.
- The test keys come from `.local/test-keys/` at the repository root, written by the fake page on its first start.
