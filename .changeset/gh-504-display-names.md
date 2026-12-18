---
"@jjloneman/okf-tools": minor
---

Add `okf.displayNames`, which maps an actor to the name shown beside it: a sign-off writes the name into its `verified` event as `x-okf-display-name`, a renewal brings it in line with the map, and `okf status`, the sign-off comment, the dashboard and the GitHub sign-off show it after the actor, never instead of it. `okf status --format json` adds `verifiedByDisplayName` (`schemaVersion` 4), and `okf check --format json` adds `signedOffByDisplayName` to `draft` and `sourceChange` (`schemaVersion` 6).
