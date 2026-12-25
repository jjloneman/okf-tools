---
"@jjloneman/okf-tools": patch
---

When `okf merge-driver` merges a record whose two sides hold the same text, and the merged record has no sign-off, its note now says so. Before, the note always said the merge kept both sides' sign-offs, also when the sides had revoked the only one, or no one had ever signed the record off.
