---
"@jjloneman/okf-tools": patch
---

A record that cites a workflow no longer needs verifying again when only an action's pin moved within its major version. `okf check` skips `T007` for it, and `okf status`, `okf verify` and the sign-off comment follow. The version is read from a commit SHA's comment, `# v7.0.1` or `# setup@1.2.0`, or from the tag. A new major still counts, and so do a new 0.x minor, a version that can't be read, and any other change to the file.
