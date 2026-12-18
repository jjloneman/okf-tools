---
"@jjloneman/okf-tools": patch
---

Add `okf leave-draft`, which posts the `/okf leave-draft` comment on the branch's pull request as you, through the `gh` CLI: it asks which drafts in a terminal, or takes `--yes` with `all` or record paths, and `--pr <number>` names the pull request.
