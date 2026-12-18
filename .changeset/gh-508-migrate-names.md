---
"@jjloneman/okf-tools": patch
---

New `okf migrate-names` command: it moves each signer's name out of their actor, from `by: "human:<id> (<name>)"` to `by: "human:<id>"` with `x-okf-display-name`, in every record, and adds the name to `okf.displayNames` and writes `okf.verifiedBy` and `okf.signers` plain in the same config write. It prints the changes and writes nothing; `--write` applies them, committing nothing. `okf check`, `okf diff` and `okf verify` now read a signer written in the old form as its plain actor, so a moved sign-off still counts as the same signer's, and an interactive `okf verify` doesn't ask for a display name while `okf.verifiedBy` is in the old form.
