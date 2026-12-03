---
"@jjloneman/okf-tools": patch
---

`okf verify --yes --revoke <record>...` takes your own sign-off back: it removes every `verified` entry of the signer's, `okf.verifiedBy` or `--by`, from the named records, sets a `stable` record back to `draft` unless another signer's sign-off is still current, and commits just those files, or leaves them uncommitted with `--no-commit`. Another signer's entry is never touched, and a record with no entry of the signer's is reported and left alone.
