---
"@jjloneman/okf-tools": patch
---

`okf check` has a new house rule, `issue-links` (`H014`), off until `okf.rules` turns it on with the URL an issue's number follows: it reports an issue a record's body cites as `#N`, outside code, that no link in the body points to, once, at its first mention, counting a `pull/N` link under a `url` ending in `issues/`.
