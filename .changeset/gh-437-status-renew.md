---
"@jjloneman/okf-tools": minor
---

`okf status` lists a signed-off record whose cited file changed since its sign-off under its own group, `renew`, with `state: "renew"` and the changed files in `changedSources`, so it no longer reads as settled. Its JSON moves to `schemaVersion` 3, which also adds `renewalFailures`, saying why, such as in a shallow clone, when it couldn't tell.
