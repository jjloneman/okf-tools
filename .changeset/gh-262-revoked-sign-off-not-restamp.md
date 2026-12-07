---
"@jjloneman/okf-tools": patch
---

`okf check`'s `T007` no longer counts a commit that only takes a sign-off out, such as `okf verify --revoke`'s, as the record having seen its sources, so a source change it was warning about keeps warning. A commit counts when it changes `generated` or adds or renews a `verified` entry; the order or form of the entries alone doesn't count.
