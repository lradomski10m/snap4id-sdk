# Contributing

This repository is **generated**: every file comes from a one-way export of Snap4ID's own source repository, where the
packages, examples, contracts and docs are developed and tested. `.sdk-export.json` records the source commit and the
hash of every exported file. Changes therefore come from Snap4ID.

- Do not edit files here directly: CI (`npm run check:export`) fails a pull request that changes an exported file
  outside an export.
- Issues and suggestions are welcome as GitHub issues: describe the problem, the file and, if you have one, the fix.
  Snap4ID makes the change in the source repository and it arrives here with the next export.
- Security issues: do not open a public issue; write to the security contact listed on the Snap4ID website.
