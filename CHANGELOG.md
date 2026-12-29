# Changelog

All `@snap4id-sdk/*` packages share one version.

## 1.1.0

Snap4ID on your website, next to mobile apps:

- New package `@snap4id-sdk/web-embed`: the website script as npm, and a React component.
- `@snap4id-sdk/partner-api`: unlock a photo made on your website (`platform: 'web'`), and the `payment` field of the
  `job.paid` webhook.
- `@snap4id-sdk/embed-protocol`: the messages between the page and a website. The bridge protocol for apps stays 1.0.
- `@snap4id-sdk/app-embed` and `@snap4id-sdk/purchase-verifier`: no change in what they do.
- New example `examples/partner-portal`: a demo website with its own server. The fake Snap4ID page plays websites too.

## 1.0.0

Initial release: `@snap4id-sdk/app-embed`, `@snap4id-sdk/embed-protocol` (bridge protocol 1.0),
`@snap4id-sdk/partner-api` and `@snap4id-sdk/purchase-verifier`.
