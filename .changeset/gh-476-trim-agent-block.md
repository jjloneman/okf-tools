---
"@jjloneman/okf-tools": patch
---

Cut the block `okf init` writes in `AGENTS.md` from 6.8 KB to 1.2 KB, and stop Prettier making it and the skills out of date. The block now holds only the rules an agent must not miss, and points at `okf guide`, which still prints every rule in full. `okf init` and `okf init --check` count a block or a skill that differs only in spaces, tabs and line breaks as current, so a repo can format its Markdown at any width. Every repo's block reads as out of date after this upgrade, so `okf init --check` fails until you run `okf init` again.
