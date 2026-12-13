# ✍️ Writing for people

How okf-tools words what a person reads: `--help`, output lines, the sign-off comment on a pull request, the README, and any other text a person reads to decide what to do. Read it before writing or changing any of them. [How okf-tools words what people read](decisions/writing.md) says why the rules are these, and why they live here.

Each rule names the guideline it comes from. A rule here wins over habit; where two pull apart, the reader's next action wins.

## 📖 Table of contents

- [🧭 Lead with what the reader needs](#-lead-with-what-the-reader-needs)
- [🔤 Words](#-words)
- [🧱 Structure](#-structure)
- [🔘 Controls and steps](#-controls-and-steps)
- [📚 Sources](#-sources)

## 🧭 Lead with what the reader needs

- **Say what's going on first, then who acts and why it matters, then how.** The heading or first line is the status, such as "1 draft to verify", not a label, such as "Draft records" ([NN/g, inverted pyramid]; [Microsoft, top 10 tips]).
- **Write a chain in the order it happened: cause, then what it means, then the conclusion.** "The record changed after `human:jjloneman` verified it, so it needs verifying again", never the conclusion first with its cause trailing behind.
- **Say the exact cause for this case, not a generic one.** A row says "changed since `human:jjloneman` verified it on December 11, 2026", not "needs a new sign-off" ([Baymard]).
- **Say what happens next and what it touches**, such as a commit on the branch, before the reader acts ([NN/g, error messages]).
- **Match how loud a message is to how much it matters.** Use an alert block only for something the reader must not miss, and never on every run of a routine step ([Primer]; [GitHub, alerts]).

## 🔤 Words

- **One term for one thing, everywhere the reader sees it.** Use the word the reader types or sees in the file: "verify", since they post `/okf verify` and the record gains `verified`. Don't switch to "sign off" or "approve" for the same act ([Google, words]).
- **Use the reader's words, not the tool's.** "Marked as changed", not "re-stamped"; "drafts waiting", not "ready records" ([NN/g, error messages]; [NN/g, plain language]).
- **Repeat the noun instead of "it" when "it" could mean two things.** "The record changed after that sign-off", not "it changed after it" ([Google, words]).
- **One idea in each sentence**, and cut every word the reader doesn't need ([Digital.gov]; [NN/g, how users read]).
- **Count things the reader can see, once.** "2 drafts to verify", not three counts of the same set.
- **Write dates in words, with the time zone:** "December 12, 2026, 03:25 UTC", never `2026-12-12T03:25:00Z` ([Google, dates]).
- **Write paths from the repo root**, such as `src/git.ts`, never `../../src/git.ts`.
- **American English**, such as "check a box", not "tick" it, and units as words in prose, such as "a 5-second wait".

## 🧱 Structure

- **Bullets and sub-bullets with blank lines between them**, never prose paragraphs, as AGENTS.md says for `--help`.
- **A bold lead-in on each bullet that has one job**, such as **Last verified:**, so a skimming reader finds it ([NN/g, how users read]; [Microsoft, scannable content]).
- **Fold the long why under its row**, in a `<details>` block, and keep the short reason on the row itself.
- **Put a command the reader copies in its own code block**, so a phone copies it in one tap.

## 🔘 Controls and steps

- **State the goal before the action:** "To merge it as a draft on purpose, post this" ([Google, procedures]).
- **A checkbox's label says what it does, in its checked state**, with no "Check to…" or "Click…", since the reader knows how a box works ([Microsoft, check boxes]; [NN/g, checkboxes]).
- **A checkbox that acts, such as one that commits, says what it does in the text beside it**, since a box normally changes a setting, not runs a command ([NN/g, checkboxes]; [Microsoft, check boxes]).
- **A label that must stay fixed, such as one a workflow matches word for word, names no count or person:** it points at words on the rows instead, such as `Verify every record marked "not verified" or "verify again"`.
- **Give the shortest way first, then the others**, each under a bold lead-in ([Google, procedures]).

## 📚 Sources

Read on 2026-12-12 for the sign-off comment's wording, and on 2026-11-29 for the wording spike in [#203]:

- [NN/g, error messages]: say what happened, precisely, in the reader's words, with constructive advice.
- [NN/g, how users read]: people scan; use highlighted keywords, bulleted lists, one idea per paragraph, and half the words.
- [NN/g, inverted pyramid]: the conclusion first.
- [NN/g, plain language]: plain language suits experts too.
- [NN/g, checkboxes]: a checkbox label is positive and active, and a box is not an action button.
- [Baymard]: a message that names the exact cause beats a generic one.
- [Digital.gov]: short sentences, one idea in each.
- [Google, words]: one term per concept, and no ambiguous "it".
- [Google, procedures]: the goal before the action, the shortest method first.
- [Google, dates]: dates in words.
- [Primer]: a message's prominence matches its severity.
- [GitHub, alerts]: alert blocks, used sparingly.
- [Microsoft, top 10 tips]: get to the point fast, and write like you speak.
- [Microsoft, scannable content]: headings and lists a reader can scan.
- [Microsoft, check boxes]: a brief label that describes the checked state, and no box to perform a command.

[#203]: https://github.com/jjloneman/okf-tools/issues/203
[Baymard]: https://baymard.com/blog/adaptive-validation-error-messages
[Digital.gov]: https://digital.gov/guides/plain-language/writing/clear-short
[GitHub, alerts]: https://docs.github.com/en/get-started/writing-on-github/getting-started-with-writing-and-formatting-on-github/basic-writing-and-formatting-syntax#alerts
[Google, dates]: https://developers.google.com/style/dates-times
[Google, procedures]: https://developers.google.com/style/procedures
[Google, words]: https://developers.google.com/tech-writing/one/words
[Microsoft, check boxes]: https://learn.microsoft.com/en-us/windows/win32/uxguide/ctrl-check-boxes
[Microsoft, scannable content]: https://learn.microsoft.com/en-us/style-guide/scannable-content/
[Microsoft, top 10 tips]: https://learn.microsoft.com/en-us/style-guide/top-10-tips-style-voice
[NN/g, checkboxes]: https://www.nngroup.com/articles/checkboxes-vs-radio-buttons/
[NN/g, error messages]: https://www.nngroup.com/articles/error-message-guidelines/
[NN/g, how users read]: https://www.nngroup.com/articles/how-users-read-on-the-web/
[NN/g, inverted pyramid]: https://www.nngroup.com/articles/inverted-pyramid/
[NN/g, plain language]: https://www.nngroup.com/articles/plain-language-experts/
[Primer]: https://primer.style/product/ui-patterns/notification-messaging/
