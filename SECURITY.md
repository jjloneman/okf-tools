# 🔐 Security policy

- **okf-tools is maintained by one person**, so please report a vulnerability privately, as below, rather than in a public issue.

## 🎯 What it covers

- **The `@jjloneman/okf-tools` npm package:**
  - the `okf` CLI and its `okf-verify` alias;
  - the functions it exports as a library;
  - what `okf init` writes into a repo: the Agent Skills, the agent block, the `okf merge-driver` git merge driver and the `okf hook` Claude Code hook.
- **The reusable `okf-check.yml`, `okf-dashboard.yml` and `okf-sign-off.yml` workflows**, used as `jjloneman/okf-tools/.github/workflows/<name>.yml@<commit SHA> # <release tag>`.
- **How the package is built and released from this repo**, since a flaw there reaches every user.
- **Examples of what counts:**
  - a sign-off that `okf verify`, `okf-sign-off.yml` or `okf-dashboard.yml` makes for someone who isn't allowed to sign off, or who didn't ask for it;
  - a workflow input, record or pull request that runs untrusted code in the caller's workflow run;
  - a record, merge or command that makes `okf` read or write outside the repo.
- **Not covered:**
  - the shared lint, format and CI tooling from [jj-kit](https://github.com/jjloneman/jj-kit), which has its own policy;
  - the Open Knowledge Format spec itself, which lives in [its own repo](https://github.com/open-knowledge-format/open-knowledge-format).

## 🏷️ Supported versions

- **The latest release only:** a fix ships as a new release rather than a patch to an older one.
- **The reusable workflows at the latest release's commit**, with the same release's package, as the README says to use them.

## 📣 Reporting a vulnerability

- **Report it through GitHub's private vulnerability reporting**: https://github.com/jjloneman/okf-tools/security/advisories/new
  - Include what's affected, how to reproduce it, and its impact as you see it.
  - The form needs a GitHub account.
- **Without a GitHub account**, open a public issue that asks for a private contact and gives no details of the vulnerability; I'll reply with a way to reach me privately.

## ⏱️ What to expect

- **An acknowledgement within 14 days**, on the advisory, or on your issue for a private contact.
- **A fix or a plan within 90 days**, on a best-effort basis; a solo maintainer can't promise a faster response.
- **The advisory is published once a fix is released**, crediting you unless you'd rather not be named.
