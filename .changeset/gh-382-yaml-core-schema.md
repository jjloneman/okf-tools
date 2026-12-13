---
"@jjloneman/okf-tools": patch
---

Frontmatter keys and tags are now read by YAML 1.2's core schema, as the OKF spec says (§4). `okf check` reports a key given twice (`E007`) by what the key means, so `~` beside `null`, `True` beside `true`, two equal lists, or an alias key repeating another, repeats a key, and `1` beside `"1"` doesn't. A tag the core schema doesn't define, such as `!foo` or `!!binary`, or one that can't read its value, such as `!!int abc`, is now an `E002`. When frontmatter has several of these, `okf check` reports the one upstream's `validate.py` meets first. `okf verify` and the other edits refuse the same keys and tags before any edit. Values still read as the text written.
