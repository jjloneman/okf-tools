---
"@jjloneman/okf-tools": patch
---

`okf init --claude-hook` adds `okf hook` to `.claude/settings.json`, a Claude Code `PostToolUse` hook on `Edit` and `Write` that runs `okf check`'s rules on a record right after an agent writes it, and shows the agent each error and warning but the draft notice. It never blocks the edit, prints nothing for a file outside the bundles, and runs only once okf is installed. It's off by default; settings that already hold it are refreshed by `okf init`, and `okf init --check --claude-hook` fails when they don't.
