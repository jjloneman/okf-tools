/*
 * The guidance for agents that `okf guide` prints, from the installed
 * version, so it never goes stale in a repo.
 *
 * - It prints the rules in full, the tag rules from `tag-rules.ts` included.
 *   The agent block in `agent-block.ts` is a short text of its own, and it
 *   and `okf verify --help` point at `okf guide` for the rest.
 */

import type { Output } from "./output.ts";

import { answerRefusal } from "./cli/run-command.ts";
import { EXIT_CODES, type ExitCode } from "./exit-codes.ts";
import { GUIDE_USAGE, parseGuideArgs } from "./options/guide.ts";
import { OWNED_RESTAMP_EXCEPTIONS } from "./restamp-exceptions.ts";
import { SKILLS } from "./skills.ts";
import { TAG_RULES } from "./tag-rules.ts";

/** What the records are, the paragraph that opens the guide. */
const RECORDS_INTRO =
  "The Markdown files in the bundles that `bundles` lists in the okf config, `okf.config.json` or the `okf` key of `package.json`, are [Open Knowledge Format](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md) records. okf-tools follows OKF v0.3; `okf migrate` moves a v0.1 or v0.2 bundle to it.";

/** How an agent writes, edits, and verifies records, as Markdown bullets. */
export const RECORD_RULES: string = [
  `- **Start a new record with \`okf new <record> --type <type> --by <producer>/<version>\`**, such as \`--by claude-code/2.1.316\`, which writes it as \`status: draft\` with \`generated\` stamped from the clock, and lists it in its index; then write its body.
- **List in \`sources\` each repo file or folder a record was written from**, with \`resource\` relative to the record's folder, such as \`../../src/git.ts\`, and footnote each claim it rests on with a footnote whose label is the source's \`id\`, such as \`[^git]\`, so \`okf check\` notes when a cited file changes after the record was written or signed off.
  - Cite files, or a folder only when the record covers all of it, and leave out a file nearly every change touches, such as \`package.json\`, which would flag the record on every release.
- **When you edit a record, other than an edit that changes only ${OWNED_RESTAMP_EXCEPTIONS}, re-stamp it with \`okf touch <record>... --by <producer>/<version> --draft\`**, which sets \`generated\` from the clock and a \`stable\` one, or one with no \`status\`, back to \`status: draft\`, keeping its \`verified\` entry, so it shows as changed until it's signed off again.
  - A reorder of \`sources\` keeps \`generated\` and \`status\`, since a footnote cites its source by \`id\`, so the order changes no claim. Adding, removing, or editing an entry is re-stamped as usual, other than to follow a rename or a split, as below.
  - A reorder of the top-level keys, such as \`okf format\` makes under the \`key-order\` house rule, keeps them too, since a key means the same wherever it sits.
  - A path in \`sources\` that follows its file's rename with no change keeps them too, since the file says what it said, and so does one that follows a JavaScript or TypeScript module moved with no change but its layout and where its imports come from; \`okf format\` writes it when \`okf check\` reports \`T008\` with the new path, in the entry's \`resource\` and wherever its \`title\` or its footnote's definition names the old path whole, and when \`T008\` says to cite it by hand, change only that path, in all three. A rename with any other change is re-stamped as usual.
  - An entry in \`sources\` that follows a module split keeps them too, whether you add it or repoint one, when the split only moved declarations: cite the module that took the code a claim rests on, which \`T007\` and \`T008\` name. Once \`okf check\` no longer notes the record's modules, it cites only code it was checked against. Its footnote may follow it: move every claim that uses the old label to the new one, with the old label's definition, and change only the path in a definition, never its other words. Any other edit to a footnote is still re-stamped, and so is an entry for any other change.
  - A trivial edit keeps them too, as OKF v0.3 §5.2 says: formatting or whitespace, such as a re-wrap, a link or path field repaired to follow a file that moved, or a link added around text already there, such as \`okf format\` adds for an issue.
  - A GitHub permalink in an entry's \`resource\`, re-pinned to another commit of the same file, keeps them too, as link repair, when nothing else in the entry changed, and so does \`stale_after\`, which says when to look again, not what the record says.
  - \`okf check\` fails any other change to a signed-off record, its body or its frontmatter, \`title\`, \`description\` and \`sources\` included, that isn't re-stamped (\`T006\`).
  - Never type \`generated.at\` by hand; a wrong time makes a record look changed, or not.
  - Where the repo turns on the \`unsigned-not-draft\` house rule (\`H018\`), \`okf check\` reports a record that needs a sign-off but isn't a draft. Do what the finding says: \`okf touch --draft\` for one you edited, or \`status: draft\` written by hand for one no one edited, which keeps \`generated\` true.
- **When only a file a record cites changed, don't re-stamp the record**, since its text didn't change. Check it still holds against the file.
  - If it does, leave it, and tell the person it needs signing off again: \`okf check\` notes it as \`T007\`, and \`okf verify\` signs it off again.
  - If it no longer does, edit it and re-stamp it, as above.
- **Never add or change a \`verified\` entry yourself.** Signing a record off is the person's call.
- **Verify only when the person asks you to**, with \`okf verify --yes <record>...\`, naming the files they approved.
  - Pass \`--changed\` instead only when they asked for every changed record.
  - Never verify a record as a side effect of drafting or editing it.`,
  TAG_RULES,
].join("\n");

/** Each command, and when an agent may run it, as Markdown bullets. */
const COMMAND_RULES = `- **\`okf status\`** lists every record's trust state, and writes nothing. Run it whenever you need to know which records are draft, changed, or stale; \`--format json\` prints it for a program.
- **\`okf diff <record>...\`** prints what changed in each record since its last sign-off, and writes nothing. Run it to show the person what they would be signing off.
- **\`okf verify --yes <record>...\`** signs records off and commits just those files, or with \`--no-commit\` leaves committing to the person. Run it only when the person asks you to, as the rules above say.
  - It signs as the configured \`verifiedBy\`, the person, since the approval is theirs; never pass \`--by\` with your own name.
  - It also signs off again a record whose cited files changed in a commit since its sign-off, naming each change, and \`--changed\` includes each signed-off one citing a file the branch changed.
  - Pass \`--stale-in <duration>\`, such as \`P90D\`, only when the person says how long the sign-off holds; it sets each record's \`stale_after\` that long after the sign-off.
  - Pass \`--revoke\` only when the person asks you to take their sign-off back, naming the records: it takes their own current \`verified\` events out, keeping earlier ones as history, and sets a \`stable\` record, or one with no \`status\`, back to \`draft\` unless another sign-off still holds, and never touches anyone else's.
- **\`okf verify\`** without \`--yes\` asks in a terminal which records to sign off. It's for the person, not for you.
- **\`okf leave-draft --yes <record>...\`** posts a \`/okf leave-draft\` comment on the branch's pull request as the person, with \`gh\`, so the pull request can merge with those drafts unverified. Run it only when the person asks you to leave drafts, naming the records they chose, and pass \`all\` in place of paths only when they asked for every draft; it clears a required check, so it's their call as much as a sign-off is. Without \`--yes\` it asks in a terminal, for the person, not for you; \`--dry-run\` prints the comment and posts nothing.
- **\`okf check\`** reports problems in the bundles against OKF's spec rules, and whether each record's sign-off still holds, and writes nothing. Run it whenever you like, and after editing records, before you hand back; fix each error it reports in the files you touched, such as a body or a \`description\` changed without a re-stamped \`generated\`. \`--changed\` reports only on what the branch changed, and \`--format json\` prints it for a program.
  - It also warns, on every run, about a key of the okf config that isn't a setting, such as a misspelled one, which okf-tools ignores. Tell the person; edit the config only when they ask.
- **\`okf format\`**, the same as \`okf check --fix\`, fixes what \`okf check\` finds that has one obvious fix, such as unsorted tags or an index line out of date, then reports what's left. It never changes what \`generated\` or \`verified\` say, only how their \`by\` and \`at\` are quoted, and commits nothing. Run it with \`--changed\` after editing records, in the same change, so it touches only the records the branch changed and their indexes.
- **\`okf tags\`** lists every tag in the bundles with its record count, and writes nothing. Run it whenever you choose a record's tags; \`--format json\` prints it for a program.
- **\`okf index\`** rewrites each \`index.md\` line that links to a record from the record's title and description, and lists records no line does. Run it after you add, remove, retitle, or retag a record, in the same change.
  - \`okf index --check\` writes nothing, so run it whenever you like.
- **\`okf new <record>\`** writes a draft record's frontmatter, stamped from the clock, and its index line. Run it whenever you start a record, before writing its body.
- **\`okf touch <record>...\`** re-stamps \`generated\` from the clock, and with \`--draft\` sets a \`stable\` record, or one with no \`status\`, back to draft. Run it after every edit to a record, other than one that changes only ${OWNED_RESTAMP_EXCEPTIONS}, in the same change. Never run it when only a file the record cites changed: the person signs that record off again with \`okf verify\`.
- **\`okf deprecate <record>... --by <producer>/<version>\`** marks records \`status: deprecated\`, kept for links and history, and re-stamps \`generated\` as \`okf touch\` does; \`--superseded-by <record>\` names the record that replaces them. Run it when a change retires or replaces a record, in place of deleting it.
- **\`okf mv <record> <to>\`** moves a record within its bundle, with \`git mv\` when git tracks it, and rewrites every link to it in the bundles, its own links when it changes folders, and its index line, keeping every record's \`generated\` and \`status\`, since each is a link repair. Run it whenever you rename or move a record, in place of moving it by hand, then fix each link it lists from outside the bundles, such as in a README. With \`--stub\`, it also leaves a short deprecated record at the old path whose \`superseded_by\` names the new one, so those links keep working; use it for a record something outside the repo may link to.
- **\`okf migrate\`** prints the changes that move each bundle from OKF v0.1 or v0.2 to v0.3, and writes nothing; \`--write\` applies them. Run it bare whenever you like, but pass \`--write\` only when the person asks you to migrate.
  - \`okf migrate --check\` writes nothing, and fails while a bundle still needs migrating.
- **\`okf migrate-names\`** prints the changes that move each signer's name out of their actor, from \`human:<id> (<name>)\` to \`human:<id>\` with \`x-okf-display-name\`, in every record and the okf config, and writes nothing; \`--write\` applies them. Run it bare whenever you like, but pass \`--write\` only when the person asks you to move the names.
  - A signer's actor with a name after it, typed in \`okf verify --by\`, \`okf init --by\`, or \`okf config verifiedBy set\`, \`signers add\` or \`displayNames set\`, is refused: pass the plain actor, \`human:<id>\`, and save the name with \`okf config displayNames set\`, which the refusal prints. \`okf config displayNames remove\` still takes one, to remove a key \`okf migrate-names\` reports.
- **\`okf init\`** writes the okf config, the agent block, the okf skills in \`.claude/skills\`, and the \`.gitattributes\` lines for \`okf merge-driver\`, and sets the driver in the clone's git config. Run it only when the person asks you to set up okf-tools, or to refresh the block or the skills.
  - \`okf init --check\` writes nothing, so run it whenever you like.
  - \`okf init --list\` writes nothing, so run it whenever you like: it lists every part okf-tools offers, whether this repo uses it, and the next step for each one it lacks. A missing part may be a choice, so read this repo's records first, and take a step only when the person asks.
  - A part that \`skip\` in the okf config lists, \`agent-block\`, \`merge-driver\` or \`skills\`, is left out on purpose, and every \`okf init\` keeps it out. Pass \`--skip\` or change the list only when the person asks.
  - \`okf init --workflows\` also writes the GitHub Actions caller of \`okf-check.yml\`, and \`--sign-off-environment\` the caller of \`okf-sign-off.yml\`, pinned to the installed release, and every later \`okf init\` refreshes them. Add them only when the person asks; after a bump of \`@jjloneman/okf-tools\`, run \`okf init\` so the callers move with it.
- **\`okf config list\`** prints every setting in the okf config, its value and the file it came from, and writes nothing, so run it whenever you like.
  - \`okf config displayNames set <name>\`, \`set --none\` and \`remove\` edit the display name a sign-off writes beside the person's actor, or another's with \`--actor\`, and commit nothing. Run them only when the person asks, with the name they gave: it writes a name into the repo for them.
  - \`okf config bundles\`, \`exclude\`, \`signers\`, \`drafts\`, \`style\`, \`verifiedBy\` and \`rules\` edit the other settings, and commit nothing. Run them only when the person asks, with the values they gave. \`signers\` and \`verifiedBy\` say who signs off, so never put your own name or actor in either.
- **\`okf hook\`** is a Claude Code hook: Claude Code runs it after each \`Edit\` or \`Write\`, never you, once the person has added it to \`.claude/settings.json\` with \`okf init --claude-hook\`. When it shows what \`okf check\` found in a file you just wrote, fix each finding before you go on, as you would after running \`okf check\`; it never blocks the edit. Add it only when the person asks.
- **\`okf merge-driver\`** is a git merge driver: git runs it during a merge, never you. When a record's only conflict is its sign-off stamps, it merges the rest; when both sides hold the same text, up to a trivial edit, and the same \`generated\`, such as two branches that each verified it, it keeps both sides' sign-offs, with \`status\` from the side that verified it, and otherwise re-stamps \`generated\` with a reason, setting a \`stable\` record, or one with no \`status\`, back to \`status: draft\`, so the person signs off the merged text. When one side moved the record with \`okf mv --stub\`, it stops and names the new path: keep the stub, and make the other side's change there. Any other conflict keeps git's markers, which you resolve as usual. Set it up only when the person asks, with \`okf init\`, and in another clone with \`okf init --git-config-only\`. After a merge it re-stamped, tell the person which records need signing off again; never verify them yourself.
- **\`okf review-comments <file>\`** lists the drafts that \`okf check --review-file\` wrote to \`<file>\` in one sign-off comment on the pull request, for the reusable \`okf-check.yml\` workflow in GitHub Actions. Never run it yourself: it posts to GitHub.
- **\`okf sign-off\`** verifies a pull request's drafts, or leaves them as drafts, for the person who asked in a comment or by checking the sign-off comment's box, from a run of the reusable \`okf-sign-off.yml\` workflow in GitHub Actions. Never run it yourself: the decision is that person's.
- **\`okf dashboard\`** keeps one GitHub issue listing every record on the default branch that needs verifying, for the reusable \`okf-dashboard.yml\` workflow in GitHub Actions. Never run it without \`--dry-run\`: it posts to GitHub.
  - \`okf dashboard --dry-run\` prints the issue's text and writes nothing, so run it whenever you like.
  - With \`--checkbox\`, each record has a box a signer checks to verify it, and \`okf sign-off --dashboard\` puts those on one pull request, from the branch \`okf-sign-off/dashboard\`. Never check a box, edit the issue or push to that branch: each is that person's to do, or rebuilt over yours.
- **\`okf spec\`** prints the OKF spec okf-tools follows, from the installed version, and writes nothing; \`--section <id>\` prints one section, such as \`okf spec --section 7\` for the actor convention. Before you reason about an OKF field or what it means, such as an actor in \`verified[].by\` or what \`status\` allows, read its section and cite it, rather than going from memory.
- **\`okf guide\`** prints this guide.`;

/**
 * The whole guide `okf guide` prints, as Markdown with `\n` line breaks.
 *
 * - It's the rules, then the commands, then the skills `okf init` installs.
 */
export const GUIDE: string = [
  "# OKF records",
  RECORDS_INTRO,
  "This guide comes from the version of okf-tools installed in the repo, so it matches the commands you have. Run each through the repo's package manager, such as `pnpm exec okf status`.",
  "## Rules",
  RECORD_RULES,
  "## Commands",
  COMMAND_RULES,
  "Run `okf <command> --help` for a command's flags.",
  "## Skills",
  "`okf init` installs these skills in `.claude/skills`, from the same version as this guide, unless `skip` in the okf config lists `skills`. Load the one that fits the task:",
  SKILLS.map(
    ({ description, name }) => `- **\`${name}\`**: ${description}`
  ).join("\n"),
].join("\n\n");

/**
 * Run `okf guide`: print the guide, or its usage.
 *
 * - The guide prints as it is, with no `[okf]` prefix, so it reads as the
 *   Markdown it is; its usage, for `--help` or an error, is prefixed.
 *
 * @returns the exit code.
 */
export function runGuide(params: {
  /**
   * The arguments after `guide`.
   *
   * @example `["--help"]`
   */
  args: readonly string[];

  /**
   * Where the guide and any error print.
   *
   * @example `createOutput("okf")`
   */
  output: Output;
}): ExitCode {
  const { args, output } = params;
  const parsed = parseGuideArgs(args);

  if (parsed.kind !== "guide") {
    return answerRefusal({ output, refusal: parsed, usage: GUIDE_USAGE });
  }

  output.data(GUIDE);

  return EXIT_CODES.ok;
}
