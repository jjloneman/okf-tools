---
"@jjloneman/okf-tools": minor
---

Stop asking for a re-stamp when only a file a record cites changed, as OKF v0.3 §5.2 defines `generated.at`: the record's text didn't change, so it needs a new sign-off, not a new `generated`. `okf check` now reports `T007 source-changed` as a notice, so `--strict` no longer fails on it. `okf verify` signs off again a signed-off record whose cited file changed in a commit, naming each change first, and `--changed` includes each such record that cites a file the branch changed, so a `--yes` run that used to exit `2` with nothing to verify may now sign such a record off. `okf touch` no longer takes `--reason`, and says so when given one; the merge driver still writes `x-okf-restamp-reason`, and `okf check` still quotes it. `okf guide`, the agent block and the `okf-record` skill now tell an agent to leave such a record for the person to verify, so run `okf init` again to refresh the block and the skills.
