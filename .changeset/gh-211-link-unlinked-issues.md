---
"@jjloneman/okf-tools": patch
---

`okf check --fix` and `okf format` now fix an `issue-links` (`H014`) finding: each bare `#N` of the issue in the record's body becomes `[#N]`, with `[#N]: <url>N` defined once at the end of the record. It refuses a record whose sign-off still counts, a `[#N]` already defined as a link somewhere else, and a `#N` whose brackets could change the text around it, such as after a `\` or in an HTML block. The rule now counts a `#N` inside a shortcut link, `[text]`, as linked when the record defines its label, and inside a full reference, `[text][label]`, only then; it ignores links, definitions and `#N` mentions inside HTML comments and tags closed on their line; and its message names the fix.
