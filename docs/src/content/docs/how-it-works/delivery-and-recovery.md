---
title: Closing and coming back
description: What happens when the user closes the page in the middle, how the same photo goes on, and how a paid photo is never lost.
documents: [app-embed, embed-protocol, web-embed]
sidebar:
  label: Closing and coming back
---

People switch apps, close windows and reload pages. Nothing is lost at Snap4ID: a job lives for **30 days**, and its
**job id** opens it again.

- **Not paid yet:** the user continues with the same photo.
- **Paid:** the page shows the files again, and tells you once more that the photo is ready.
- **Closed while paying:** a payment that went through still counts. The files are there when the job is opened again.

So the one thing to keep is the job id. You get it as soon as the photo is started.

## In an app

An app can be killed at any moment, even between the payment and the files. So your app keeps a small record of its
jobs and purchases, and finishes interrupted work **at every start**. The user does nothing.

- **Purchases** that the store still holds are unlocked.
- **Paid jobs whose files are not stored yet** are opened again, out of sight, and delivered.

The [React Native component](/integrate/react-native/) does both; you call `client.start()` and mount
`<Snap4IdResume>`. A native app follows [the same rules](/integrate/native-app/#what-your-host-does). What happens in
each case: [if the app is killed](/set-up-payments/store-purchases/#if-the-app-is-killed).

Several users on one device? Keep jobs and purchases per signed-in user (in the component: one `namespace` per user).

## On a website

| The user… | What happens |
| --- | --- |
| closes and opens again, on the same page | continues with the same photo; the script remembers it |
| reloads the page, or comes back on another device | starts a new photo, unless you pass the saved job id |
| opens again after the photo is finished | starts a new photo |

The script stores nothing in the browser, because computers are shared. To continue after a reload, save the id from
`onJobCreated` for your user, and pass it as `jobId` or `data-job-id`. All the cases, also several people on one page:
[continuing a photo](/integrate/web/reference/#continuing-a-photo).

:::tip[Next step]
[Privacy and consent](/how-it-works/privacy-and-consent/).
:::
