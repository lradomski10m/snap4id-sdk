---
title: Test and launch your website
description: Try your site against the fake Snap4ID page, test your unlock endpoint, and go through the launch checklist.
documents: [web-embed, partner-api]
sidebar:
  label: Test and launch
next: false
---

## Test on your computer

The [fake Snap4ID page](/try-it/#start-the-fake-snap4id-page) works with your own site too, without an account. It
takes no photos and no money; it plays the steps. Load the script from it:

```html
<script src="http://localhost:8090/web-embed/v1.js" async></script>
<div data-snap4id="test-web-partner" data-unlock-url="/api/photo/unlock"></div>
```

| Partner id | What it plays |
| --- | --- |
| `test-web-partner` | you unlock |
| `test-web-snap4id` | the user pays: **Pay (test)** or **Pay, declined (test)** |
| `test-web-other-site` | your site is not on the list: `origin_not_allowed` |
| `test-web-unverified` | the browser can't be verified: `verification_failed` |

It accepts sites on `127.0.0.1` and `localhost`, ports 8013 and 8014. For another address, start it with your list:

```sh
FAKE_SNAP4ID_WEB_ORIGINS=http://127.0.0.1:3000 npm run fake-page
```

Open your site on `127.0.0.1`, not on `localhost` like the script: the browser then treats them as two different
sites, as in real life.

**Your server** calls the fake page with `baseUrl: 'http://localhost:8090'` and the test key it makes on its first
start: `.local/test-keys/partner.ed25519.private.pem` in the SDK folder, with the key id in `key-ids.json` next to it.

### What to test

When you unlock:

- a user with a credit gets the photo, and one without it is refused (`403`);
- the same request twice at once uses one credit;
- a job of another user is refused (`404`);
- a request with another site's `Origin` is refused;
- an answer that got lost, then a repeat, uses one credit. The fake page can fail on purpose: see "faults" in its
  README, `tools/fake-snap4id-page/README.md` in the SDK.

In both cases: close the window in the middle and open it again. And your [webhook](/set-up-payments/webhooks/#test-it), if you
use it.

## Test on `https://snap4.id`

With your partner id, and your test site on your list. When you unlock, use `environment: 'sandbox'` for photos that
must not be billed; Snap4ID has to allow it for you first.

Do **one full run on a real iPhone and one on an Android phone**: that is where the camera and the payment differ.

## Launch checklist

| # | Item | Why |
| --- | --- | --- |
| 1 | Every site that shows Snap4ID is on [your list](/integrate/web/security/#allowed-sites), with `www` and without if you use both | other sites are refused |
| 2 | Your [security headers](/integrate/web/security/#your-security-headers) allow Snap4ID | else nothing loads, or there is no camera |
| 3 | Nothing is recorded as paid because of `onCompleted` | the browser can't be trusted |
| 4 | [Consent](/how-it-works/privacy-and-consent/) comes from the user's real choice | analytics run only on `statistics: true` |
| 5 | [Files copied](/backend/#copy-the-files) to your server, if you need them | links stop after **30 days** |
| 6 | Your privacy policy names Snap4ID | it processes the photo |

When **you unlock**, also:

| # | Item | Why |
| --- | --- | --- |
| 7 | The endpoint checks the session, the `X-Snap4ID-Embed` header, `Origin`, and that the job is saved for this user | other sites can't spend a user's credit, and it can't pay for someone else's photo |
| 8 | The credit is reserved before the unlock call, and repeating a request is safe ([example](/integrate/web/your-backend/#six-steps)) | no credit is spent twice or lost |
| 9 | The private key is only on your server | it unlocks photos |
| 10 | `environment: 'production'` | `sandbox` is only for tests |

:::tip[Next step]
[Who does what after launch](/go-live/responsibilities/). Something wrong? [Troubleshooting](/help/troubleshooting/).
:::
