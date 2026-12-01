---
title: Done screen and Save / Share
description: Choose what the page shows after payment - all files, the photo only, or nothing - and whether it offers Save and Share.
documents: [app-embed, embed-protocol]
sidebar:
  label: Done screen, Save / Share
  order: 3
---

After payment the page always sends **every** file to your app (`job.completed`). The done screen only decides what
the user sees next.

| `doneScreen` | The user sees | Then |
| --- | --- | --- |
| `all` | every file in a carousel, Save / Share per file, "Back" | `close` when the user taps "Back" |
| `photo` (default) | the main photo with Save / Share, "Back" | `close` on "Back" |
| `none` | a short "Returning to the app" state | `close` right after `job.completed`: show the files in your own UI |

The default comes from your partner configuration; your app can override it per session: React Native
`<Snap4IdFlow doneScreen="none">`, native host `hello.doneScreen`.

## Save and Share

Save and Share buttons appear only for what your app grants in `hello.capabilities`; the page then sends
`artifact.save` / `artifact.share` with the file's `code` and your app does the work (photo library, share sheet).

- React Native: `<Snap4IdFlow capabilities={{ save: true, share: true }}>` (default: both, where the device supports
  them); the component saves and shares through `client.files`.
- Native host: `capabilities: { save, share }` in `hello` (absent ⇒ both off), then handle the two messages.

Save needs the photo-library add permission (iOS `NSPhotoLibraryAddUsageDescription`; the Expo config plugin's
`savePhotosPermission`).

:::tip[Next step]
[Test](/test/fake-store/) your integration.
:::
