---
title: Payments on your website
description: You unlock the photo from your server, or the user pays Snap4ID in the page - what happens, what you build, and how you know that a photo is paid.
documents: [web-embed, partner-api]
sidebar:
  label: Payments
---

Either **you unlock** the photo, or **the user pays Snap4ID**. Tell Snap4ID which one you want; it is set for your
account, not in your page. You choose it when you [get your partner id](/go-live/onboarding/).

## You unlock

You decide who gets a photo: a student whose course includes one, a customer who paid you, a member. The page shows
no price, only a button **Get your photo**.

1. The user presses the button.
2. The script asks **your endpoint**, with the user's normal session: may this user have this photo?
3. Your server checks its rule and sends Snap4ID a signed unlock.
4. Your endpoint answers, and the page shows the result:

| Your endpoint answers | The user sees |
| --- | --- |
| `200` `{"status":"unlocked"}` | the photos |
| `202` `{"status":"pending"}` | waiting for approval |
| `403` `{"status":"denied"}` | not included |

You take the money, if any, in your own way, and the user accepts your terms.

Build it: [your unlock endpoint](/integrate/web/your-backend/), with ready-made code.

## The user pays Snap4ID

The user pays in the page: by card, Apple Pay, Google Pay or BLIK. You build nothing for it: leave out
`data-unlock-url`.

- Snap4ID is the seller. It shows its terms, takes the payment and sends the order email.
- The user pays Snap4ID's list price. There are no discount codes, and no bank transfers such as Przelewy24.
- Your share follows your partner agreement.
- Apple Pay needs Safari 17. Snap4ID registers your site for it.

If your site sends a `Permissions-Policy` header, [allow `payment`](/integrate/web/security/#your-security-headers).

## How you know that a photo is paid

Never from the browser. On your server:

- **You unlock:** your own successful unlock tells you.
- **The user pays Snap4ID:** the [`job.paid` webhook](/set-up-payments/webhooks/) tells you, or you ask with
  [`getJob`](/backend/#read-a-photo).

To know **whose** photo it is, [save the job id for your user](/integrate/web/your-backend/#save-whose-photo-it-is)
when the photo starts. You need this for both ways.

:::tip[Next step]
You unlock: [your unlock endpoint](/integrate/web/your-backend/). The user pays Snap4ID:
[security](/integrate/web/security/).
:::
