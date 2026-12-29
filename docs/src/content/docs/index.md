---
title: What is Snap4ID embedding?
description: Your users take a compliant ID or passport photo inside your mobile app or website, without leaving it.
documents: [app-embed, embed-protocol, partner-api, purchase-verifier, web-embed]
sidebar:
  label: What is Snap4ID embedding?
---

Snap4ID turns a selfie into a compliant ID or passport photo (Polish documents first: `pl` locale, PLN prices). With
embedding, your users do it without leaving **your mobile app** or **your website**.

```mermaid
flowchart LR
  Y[Your app<br/>or website] -->|opens| P[Snap4ID page:<br/>take the photo]
  P --> U{Paid or approved?<br/>A server unlocks it}
  U --> F[Files for the user,<br/>and for you]
```

1. **Open.** Your app or website shows the Snap4ID page. You don't build any photo screens.
2. **Photo.** The user takes or picks a photo, and Snap4ID makes the ID photo from it.
3. **Payment or unlock.** The user pays, or you decide that the photo is included. A server then unlocks it.
4. **Files.** The user gets the photo and a print sheet. You can have the files too.

## Start here

| | Mobile app | Website |
| --- | --- | --- |
| **Try it, no account** | [example app](/try-it/#a-mobile-app) | [demo website](/try-it/#a-website) |
| **What you add** | our React Native component, or a WebView in any native app | one script and one `<div>` |
| **Who takes the payment** | you, through the App Store or Google Play | you, or Snap4ID |
| **Start building** | [choose your app setup](/choose-your-setup/) | [add it to your website](/integrate/web/) |

Not sure which? [Mobile app or website](/overview/app-or-website/). To go live on `https://snap4.id`, you need a
[partner id](/go-live/onboarding/).

Using an AI coding agent? [Install the Snap4ID skills](/reference/agent-context/#install-the-skills), or point it at
[`/llms.txt`](/llms.txt).

## Packages

| Package | Runs in | For |
| --- | --- | --- |
| `@snap4id-sdk/app-embed` | your React Native / Expo app | the component that shows the page, sells the photo and delivers the files |
| `@snap4id-sdk/embed-protocol` | any native app | the messages between the page and your app |
| `@snap4id-sdk/purchase-verifier` | your Node server | check App Store and Google Play receipts (mobile apps) |
| `@snap4id-sdk/web-embed` | your website | the script as an npm package, and a React component |
| `@snap4id-sdk/partner-api` | your Node server | unlock and read photos, verify webhooks |

The source code of the packages, the examples and these docs is in the public GitHub repository
[lradomski10m/snap4id-sdk](https://github.com/lradomski10m/snap4id-sdk).

:::tip[Next step]
[Mobile app or website](/overview/app-or-website/): what differs, side by side.
:::
