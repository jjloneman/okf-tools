---
"@jjloneman/okf-tools": patch
---

`okf-check.yml`'s new `sign-off-comment` input keeps one comment on a pull request that lists its draft records, says where each stands, and gives `/okf verify all` to post, with who can, read from `okf.signers` on the default branch; each review comment then gives its record's own `/okf verify <path>` line. It needs `review-comments: true`, and runs `okf review-comments --sign-off-comment`.
