# Changesets

All `@snap4id-sdk/*` packages share one version (fixed mode). The version is set by the export from the source
repository (`.sdk-export.json` `version`), so no changeset files are written here: on a push to `main`, the release
workflow runs `changeset publish`, which publishes every package whose version is not on npm yet and tags it.
