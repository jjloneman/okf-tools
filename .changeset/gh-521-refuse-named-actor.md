---
"@jjloneman/okf-tools": patch
---

Refuse a signer's actor typed with a name after it, such as `human:ana (Ana Lima)`, in `okf verify --by`, `okf init --by` and `okf config verifiedBy set`, `signers add` and `displayNames set`, naming the plain actor and the `okf config displayNames set` command that saves the name. One already in the config still signs until `okf migrate-names` moves it.
