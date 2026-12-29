---
title: The done screen
description: What the page shows after payment - all files, the photo only, or nothing - in an app and on a website, and the Save and Share buttons of an app.
documents: [app-embed, embed-protocol, web-embed]
sidebar:
  label: Done screen
---

The done screen is the last step of the page, after the photo is paid. It decides only what the user sees there: your
code [always gets every file](/how-it-works/receiving-files/#what-your-code-gets).

| Done screen | The user sees |
| --- | --- |
| `all` | every file, and a "Back" button |
| `photo` (default) | the main photo, and a "Back" button |
| `none` | nothing: the page closes by itself, and you show the photo in your own way |

It is part of your settings at Snap4ID: say which one you want when you [get your partner id](/go-live/onboarding/).

## In an app

Your app can choose another done screen each time: `<Snap4IdFlow doneScreen="none">` in React Native, `doneScreen` in
your `hello` message in any native app.

### Save and Share

The page shows Save and Share buttons only if your app allows them. A press sends `artifact.save` / `artifact.share`
with the file's `code`, and your app does the work: the photo library, or the share sheet.

- **React Native:** `<Snap4IdFlow capabilities={{ save: true, share: true }}>` (default: both, where the device supports
  them); the component saves and shares through `client.files`.
- **Any native app:** `capabilities: { save, share }` in `hello` (absent ⇒ both off), then handle the two messages.

Save needs the permission to add to the photo library (iOS `NSPhotoLibraryAddUsageDescription`; the Expo config plugin's
`savePhotosPermission`).

## On a website

The user downloads the files right in the page. The done screen comes only from your settings; the script has no option
for it.

With `none`, `onCompleted` comes first and then the page closes. Copy the files [on your server](/backend/) if you want
to show them: your user has not downloaded anything yet.

:::tip[Next step]
[Your backend](/backend/), if you want files or payments on your server. Else [get your partner id](/go-live/onboarding/).
:::
