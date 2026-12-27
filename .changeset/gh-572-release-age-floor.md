---
"@jjloneman/okf-tools": patch
---

The reusable workflows no longer install a package published in the last 7 days when they run okf-tools from npm, except okf-tools itself. Before, okf-tools' indirect dependencies came in at their newest versions, also in the two jobs that hold the sign-off app's private key. `okf-check.yml` and `okf-dashboard.yml` also stop reading the repo's `.npmrc` for that install, so with `okf-version` set, okf-tools now always comes from npm's public registry. With `okf-version` set, all three workflows need Node 22.9 or later.
