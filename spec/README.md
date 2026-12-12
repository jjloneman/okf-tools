# 📜 The OKF spec okf-tools follows

- **`SPEC.md` and `LICENSE.md` are verbatim copies** of `SPEC.md` and `LICENSE.md` in [open-knowledge-format/open-knowledge-format](https://github.com/open-knowledge-format/open-knowledge-format), at commit `527e81aff55992be21507e97004286789126f88c`, the OKF v0.3 text that `upstream.json` pins.
- **The spec is under the Apache License 2.0**, in `LICENSE.md`; okf-tools changes neither file.
- **`okf spec` prints `SPEC.md`** from the installed package, and `okf spec --section 7` prints one section.
- **A test checks `SPEC.md` hashes to `upstream.json`'s `blob`**, so the copy can't drift from the pin; the pull request that bumps the pin replaces both copies and updates this file, as `AGENTS.md` says.
