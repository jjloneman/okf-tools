---
"@jjloneman/okf-tools": patch
---

`okf check` now warns about a key of the okf config that isn't a setting (`C001`, `unknown-setting`), in `okf.config.json` or under `package.json`'s `okf` key, naming the closest setting when one is close, such as `rules` for `rulez`. Before, a misspelled setting was ignored without a word, so a repo could run with no house rule on. The warning is on the key's own line, comes before the bundles' findings, and shows under `--changed` too. `--strict` fails on it, so a repo that runs `okf check --strict`, or calls `okf-check.yml` with `strict: true`, fails on a stray key until it's fixed or removed. `schema.json` now refuses such a key too, apart from `$schema`, so an editor flags it in `okf.config.json`. A command you run in a checkout that stops because the config names no bundle, such as with `bundles` misspelled, now names each key that isn't a setting; `okf init` and the GitHub sign-off don't yet.
