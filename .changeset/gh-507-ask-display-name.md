---
"@jjloneman/okf-tools": patch
---

The interactive `okf verify` asks once for your display name when `okf.displayNames` has no key for your actor, suggesting your GitHub profile name, your `package.json` author entry or your git name, and commits the answer to `okf.displayNames` with the records it signs; leave it empty to be shown by username only.
