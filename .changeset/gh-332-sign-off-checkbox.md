---
"@jjloneman/okf-tools": patch
---

The sign-off comment can offer a checkbox that signs off every record it lists as ready, as `/okf verify all` does, when a signer ticks it in a web browser. Turn it on with `sign-off-checkbox: true` in `okf-check.yml` and `checkbox: true` in `okf-sign-off.yml`, and add `edited` to the caller's `issue_comment` types. The GitHub mobile app can't tick a checkbox, so post `/okf verify all` from a phone. The comment's trust now allows anyone's edit that only ticks or unticks the box.
