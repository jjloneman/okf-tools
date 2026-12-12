---
"@jjloneman/okf-tools": minor
---

Reword the sign-off comment by the new wording rules in `docs/writing.md`: one verb, "verify", a heading that says how many drafts wait, who must verify them and why the `OKF drafts` check fails, a reason on each row (new, edited, or changed since it was verified), and a box labeled `Verify every draft marked "not verified"`; drop the lines saying the GitHub mobile app can't check the box, since it can. **Breaking:** `okf-sign-off.yml` starts a sign-off only from the new box's label, so update its pin and the `okf-version` it runs together; an older `okf-sign-off.yml` with this version never starts a job from the box, and this one never starts a job from an older comment's box, which keeps its trust until the next CI run rewrites the comment with the new box.
