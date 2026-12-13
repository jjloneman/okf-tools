---
"@jjloneman/okf-tools": patch
---

Null, empty and single-item frontmatter values now read as the OKF spec says (§11.2). A null or empty `description` or `type` reads as none, and a `title` or `type` that is only spaces reads as none too. A single `tags` value is one tag, never split at commas, and null tags in a list are dropped. A `generated` with no `by` is ignored, so it gives no `generated.at` to `okf status`, `okf verify` or `okf check`'s trust rules. `okf touch` and `okf verify` fill an empty `generated` or `verified` written as `""` or `''`, and `okf migrate` reads a null or empty `okf_version` as none declared. A value with an explicit tag, such as `!!str null`, is still text, and the edits refuse a tagged null or empty value, such as `generated: !!null ~`, rather than write after its tag.
