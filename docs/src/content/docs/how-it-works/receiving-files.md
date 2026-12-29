---
title: Receiving the files
description: Which files a paid photo has, how long they last, and how they reach the user, your app or website, and your server.
documents: [app-embed, embed-protocol, partner-api, web-embed]
---

Once the photo is paid, all its files are ready at the same time. **They live for 30 days**, then Snap4ID deletes them
together with the job. So copy the files you want to keep; don't keep the links.

## Which files

For an ID or passport photo they are typically:

| File | Type |
| --- | --- |
| the main photo | JPG |
| a print sheet with several copies | JPG |
| the same print sheet | PDF |
| the photo with a transparent background | PNG |

The set and the codes can differ per document and may grow. Don't hard-code a list: go through `artifacts`, use `code`
as the key, and `mimeType` and `title` for display. Previews and thumbnails are never delivered.

## What your code gets

The React Native component and the website script call `onCompleted` when the job is paid **and** every file has a
link; a native app gets the same data in the `job.completed` message.

| Field | Meaning |
| --- | --- |
| `jobId` | the paid job |
| `orderCode` | six characters, shown to the user and quoted to support |
| `artifacts[]` | every file of the order |
| `artifacts[].code` | the file's code, the same for every photo of this document |
| `artifacts[].title` | a title in the language of the page |
| `artifacts[].mimeType` | `image/jpeg`, `image/png` or `application/pdf` |
| `artifacts[].filename` | a safe name to save under (letters, digits, `_ . -`) |
| `artifacts[].url` | a signed download link |
| `artifacts[].expiresAt` | when the link stops working: 30 days after the job was created |

```json
{
  "jobId": "eu-6f1c2b9e-3d4a-4b8f-9c2e-1a7d5e3f0b42",
  "orderCode": "7K3M9Q",
  "artifacts": [
    {
      "code": "photo-main",
      "title": "Zdjęcie do dowodu",
      "mimeType": "image/jpeg",
      "filename": "snap4id-photo.jpg",
      "url": "https://storage.googleapis.com/example-bucket/…/photo.jpg?GoogleAccessId=…&Expires=…&Signature=…",
      "expiresAt": "2026-12-24T12:00:00.000Z"
    }
  ]
}
```

Use `url` as it is: don't parse, rewrite or shorten it, and don't count on its host, which may change. Today it is a
Google Cloud Storage link. If your firewall or proxy allows only listed hosts, add `storage.googleapis.com`.

It can arrive **more than once** for the same job, for example when the job is opened again. Handle a repeat safely,
by `jobId`.

## In an app

Your app always gets all the files, whatever the page shows at the end. It downloads them and keeps them:

- **React Native:** one call in `onCompleted` does it: [files in the component](/integrate/react-native/details/#files).
- **Any native app:** download each `url`: [iOS](/integrate/native-app/ios/#store-the-files),
  [Android](/integrate/native-app/android/#store-the-files).

If the app is killed before the files are stored, they are delivered again on the next start:
[closing and coming back](/how-it-works/delivery-and-recovery/#in-an-app).

## On a website

The user downloads the files in the Snap4ID page. Your page gets `onCompleted`, which is good for showing "your photo
is ready", but [never as proof of payment](/integrate/web/security/#the-browser-never-decides).

Want the files yourself, for example in the user's account? Copy them on [your server](#on-your-server).

## On your server

Both an app and a website can also have the files on their server. Two parts, described in
[your backend](/backend/):

1. **Know that the photo is paid:** right after your own unlock, or from the signed
   [`job.paid` webhook](/set-up-payments/webhooks/).
2. **Read the job** with the Partner API and [copy its files](/backend/#copy-the-files).

:::tip[Next step]
[Closing and coming back](/how-it-works/delivery-and-recovery/): what happens when the user leaves in the middle.
:::
