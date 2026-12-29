---
title: Your backend and the Partner API
description: When you need a server, how to make and rotate your key, and how to read a photo and copy its files with the Partner API client.
documents: [partner-api]
sidebar:
  label: Partner API client
---

The **Partner API** is how your server talks to Snap4ID: it unlocks a photo, reads a photo and gets its files. It is
the same for an app and a website.

You need it when:

- your **app's** purchases are checked in your own backend: [your own backend](/set-up-payments/your-backend/);
- your **website** unlocks photos itself: [your unlock endpoint](/integrate/web/your-backend/);
- you want the **files on your server**, from either.

## Your keys

Your server signs its calls with an Ed25519 key pair. Make one, and send Snap4ID **only the public half**
(`partner.pub.pem`). You get a **key id** back.

```sh
openssl genpkey -algorithm ed25519 -out partner.pem
openssl pkey -in partner.pem -pubout -out partner.pub.pem
```

Keep the private key in your server's secret manager. Never put it in an app, a web page or a repository.

To change the key: register the new one, switch your server to it, then ask Snap4ID to revoke the old one.

## The client

For Node:

```sh
npm install @snap4id-sdk/partner-api
```

```ts
import { createPartnerClient } from '@snap4id-sdk/partner-api';

export const snap4id = createPartnerClient({
  baseUrl: 'https://snap4.id',
  partnerId: 'your-partner-id',
  keyId: process.env.SNAP4ID_KEY_ID!,
  privateKey: process.env.SNAP4ID_PRIVATE_KEY!, // PKCS#8 PEM
});
```

Another language? The calls and the signature are in the [Partner API reference](/reference/partner-api/), and the SDK
repository's `contracts/` has test vectors for your signing code.

## Read a photo

`getJob` returns a job of yours: whether it is `paid`, its order code, and its files once it is paid.

```ts
import type { PartnerClient } from '@snap4id-sdk/partner-api';

declare const snap4id: PartnerClient;
declare function copyToStorage(url: string, filename: string): Promise<void>;

export async function copyPhoto(jobId: string) {
  const job = await snap4id.getJob(jobId);
  if (job.paid) for (const file of job.artifacts ?? []) await copyToStorage(file.url, file.filename);
}
```

Each file is `{ code, title, mime_type, filename, url, expires_at }`.

## Copy the files

The links stop working after **30 days**, when Snap4ID deletes the photo. So copy the files, with the code above:

- right after your own successful unlock, or
- after the [`job.paid` webhook](/set-up-payments/webhooks/).

The file names include the order code, for example `snap4id-7K3M9Q-<code>.jpg`, so they don't collide in one bucket.

Neither the webhook nor `getJob` says which of your users the photo is for. Save the job id for your user. An app
sends it to your server with the purchase, or from `onCompleted`. On a website, save it
[when the photo starts](/integrate/web/your-backend/#save-whose-photo-it-is).

## Errors

A failed call throws an error with a `code`, for example `not_found` for a job that is not yours. The client repeats
what is safe to repeat. All codes: [error codes](/reference/errors/#partner-api). When you write to support, quote the
error's `requestId`.

:::tip[Next step]
[Webhooks](/set-up-payments/webhooks/): get told when a photo is paid.
:::
