/*
 * The words of `okf review-comments`: each draft's review comment, and the
 * text a thread is left with once a run resolves it.
 *
 * - Each comment ends in the hidden marker written here, which `readMarker`
 *   matches for `review-plan.ts`, to find a thread an earlier run started.
 *
 * - The hidden line before the marker names the commit the comment was
 *   written for, which `readMarker` reads too, for `okf sign-off`.
 */
import type { CheckFinding, CheckSeverity } from "./check-engine.ts";
import type { DraftFacts } from "./draft-facts.ts";
import type { ReviewThread } from "./review-plan.ts";

import { readTime } from "./frontmatter/shared.ts";
import { toTerminalLine } from "./output.ts";

/** The comment lines a draft's thread gives for its record, to post. */
export type ThreadCommands = {
  /**
   * Whether a reply in the thread runs the command too, as the caller's
   * relay and `thread-replies` make it, so the thread offers that first.
   *
   * @example true
   */
  canReply: boolean;

  /** The line that leaves it a draft. @example "/okf leave-draft docs/a.md" */
  leaveDraft: string;

  /** The line that signs it off. @example "/okf verify docs/a.md" */
  verify: string;
};

/**
 * The line a reply holds to say a record merges as a draft on purpose, by
 * hand or from `/okf leave-draft`.
 *
 * - It's for people to read: a run reads only a thread's first comment,
 *   and whether its last opens with this and the same person's name, so a
 *   retry posts it once.
 */
export const DRAFT_NOTE = "📝 Leaving this record as a draft on purpose";

/** The pinned spec a section such as §5.3 links to. */
const SPEC_URL =
  "https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md";

/** The marker that ends a comment: the record, the code, and the blob. */
const MARKER =
  /<!-- okf-check: (?<path>\S+) (?<code>\S+) (?<blob>[0-9a-f]+) -->$/u;

/**
 * The hidden line right before the marker that names the commit the
 * comment was written for: a full SHA-1 or SHA-256 commit ID.
 *
 * - It's a line of its own, not a field of the marker, so an older okf,
 *   whose marker pattern is anchored at the comment's end, still reads it.
 */
const COMMIT_LINE = new RegExp(
  [
    String.raw`\n<!-- okf-commit: (?<commit>[0-9a-f]{40}(?:[0-9a-f]{24})?) -->`,
    String.raw`\n(?=<!-- okf-check: [^\n]* -->$)`,
  ].join(""),
  "u"
);

/**
 * The GitHub alert a live comment sits in, by the finding's severity, so
 * the alert alone shows it: `NOTE` reads as information, not a failure.
 */
const SEVERITY_ALERTS: Record<CheckSeverity, string> = {
  error: "CAUTION",
  info: "NOTE",
  warning: "WARNING",
};

/**
 * Where the README documents each family of codes, by the code's letter:
 * okf-tools' own trust and house rules, and the spec rules for the rest.
 *
 * - It links `main`, not the installed version's tag, since a release's
 *   README can predate a rule, and a code is never reused, so its anchor
 *   holds.
 */
const RULE_DOCS: Readonly<Record<string, string>> = {
  H: "https://github.com/jjloneman/okf-tools#-house-rules",
  T: "https://github.com/jjloneman/okf-tools#-trust-rules",
};

/** The README section for the spec rules' `E`, `W` and `I` codes. */
const SPEC_RULE_DOCS = "https://github.com/jjloneman/okf-tools#-rules";

/** What follows an `@` so it mentions no one, written as its code point. */
const ZERO_WIDTH_SPACE = String.fromCodePoint(0x20_0b);

/** How a comment writes a day, in words. */
const DATE_FORMAT = "LLLL d, yyyy";

/** How a comment writes a time of day in UTC, to the minute. */
const MINUTE_FORMAT = "HH:mm 'UTC'";

/** How it writes one to the second, when two times share a minute. */
const SECOND_FORMAT = "HH:mm:ss 'UTC'";

/** A time written as a day alone, which has no time of day to show. */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/u;

/** Joins the files a comment names, as "a, b, and c". */
const LIST_FORMAT = new Intl.ListFormat("en-US", { type: "conjunction" });

/** Why an outdated sign-off makes a record a draft, after what outdated it. */
const OUTDATED = `That sign-off no longer covers the record ([§5.3](${SPEC_URL})), so its status is back to **draft**.`;

/** The same, in the past tense, for a resolved thread's original report. */
const WAS_OUTDATED = `That sign-off no longer covered the record ([§5.3](${SPEC_URL})), so its status went back to **draft**.`;

/** What a comment says of a draft whose finding carries no facts. */
const UNSIGNED =
  "This record's status is **draft**, so the record doesn't count as signed off.";

/** The same, in the past tense, for a resolved thread's original report. */
const WAS_UNSIGNED =
  "This record's status was **draft**, so the record didn't count as signed off.";

/** A comment's heading, out of its alert, with what kind of sign-off. */
const HEADING =
  /^\*\*Draft record: needs a (?<kind>new sign-off|sign-off)\*\* · /u;

/** How every layout opens its steps, which a resolved thread leaves out. */
const STEPS_LEAD = "**What to do";

/** How the one step of a draft at `error` opens. */
const ONE_STEP_LEAD = "**What to do next:** ";

/** What a draft at `warning` adds: resolving its thread may not be enough. */
const STRICT =
  "A check run with `--strict` still fails until the record is signed off.";

/** Why a draft at `error` has no step that leaves it a draft. */
const BLOCKED =
  "This repo blocks drafts with `okf.drafts: block`, so the record can't merge as a draft.";

/**
 * Set a record's own text, such as an actor or a path, as code on one
 * line, since a line break in it would end the bullet it sits in, and a
 * bidi mark could reorder it.
 */
export function formatOwnText(actor: string): string {
  return formatCode(toTerminalLine(actor).replaceAll(/\s+/gu, " "));
}

/**
 * Whether a draft's comment is the one-step kind `okf.drafts: block` gives,
 * by the alert `wordComment` opens it with, so a record the person saw
 * couldn't merge as a draft isn't left as one.
 */
export function isBlockedComment(body: string): boolean {
  return body.startsWith(`> [!${SEVERITY_ALERTS.error}]\n`);
}

/**
 * Read the marker that ends a comment, as its record's encoded path, its
 * code and its blob, with the commit the line before it names, if any, or
 * nothing when the comment doesn't end in one.
 */
export function readMarker(
  body: string
): Readonly<Record<string, string>> | undefined {
  const groups = MARKER.exec(body)?.groups;
  const commit = COMMIT_LINE.exec(body)?.groups?.commit;

  return groups === undefined || commit === undefined
    ? groups
    : { ...groups, commit };
}

/**
 * Name a commit in a comment that names none yet, on a hidden line right
 * before its marker, keeping the rest of its text as it is.
 *
 * - A comment that names a commit already, or ends in no marker, is
 *   returned as it is.
 */
export function withCommit(params: {
  /**
   * The comment's text, ending in its marker.
   *
   * @example "Draft record: needs a sign-off …"
   */
  body: string;

  /** The commit to name. @example "e8da3644c0b1e8da3644c0b1e8da3644c0b1e8da" */
  commit: string;
}): string {
  const { body, commit } = params;
  const marker = MARKER.exec(body);

  if (marker === null || COMMIT_LINE.test(body)) {
    return body;
  }

  const before = body.slice(0, marker.index).replace(/\n+$/u, "");

  return `${before}\n\n${formatCommitLine(commit)}\n${marker[0]}`;
}

/**
 * Word a draft's comment, ending in its marker: an alert by severity,
 * holding a heading in plain words with the linked code, and why the record
 * is a draft; then, after the alert, the facts as labeled bullets, and the
 * two ways to settle it.
 *
 * - It's worded from the finding's `draft` facts, not its message; a draft
 *   without them is said only to be a draft, since it may hold a sign-off
 *   that's current, ahead of the clock, or unreadable.
 *
 * - An error, as `okf.drafts: block` makes a draft, has one step, since
 *   resolving its thread doesn't let it merge.
 *
 * - Nothing says "it": the record and the sign-off are named each time.
 *
 * - Each cited file the branch changed reads as code, by its path from the
 *   repo root, linked to its file in the pull request's diff when it's
 *   there.
 *
 * - A record's own text reaches the bullets, so an actor is set as code on
 *   one line, and a reason can't mention anyone, open an HTML comment, or
 *   forge a marker.
 */
export function wordComment(params: {
  /**
   * The record's blob at the pull request's head.
   *
   * @example "3b18e512dba79e4c8300dd08aeb37f8e728b8dad"
   */
  blob: string;

  /**
   * The lines each step gives in a code block, to post on the
   * conversation, or nothing for `okf verify` and a reply by hand alone.
   *
   * @example `{ leaveDraft: "/okf leave-draft docs/a.md", verify: "…" }`
   */
  commands?: ThreadCommands | undefined;

  /**
   * The commit the comment is written for, named on a hidden line before
   * the marker, so a sign-off can tell what changed since.
   *
   * @example "e8da3644c0b1e8da3644c0b1e8da3644c0b1e8da"
   */
  commit: string;

  /**
   * Where a path's file is in the pull request's diff, or nothing when the
   * diff doesn't hold it; nothing is linked, unless given.
   *
   * @example `(path) => "https://github.com/o/r/pull/1/files#diff-…"`
   */
  diffUrl?: ((path: string) => string | undefined) | undefined;

  /** The draft's finding. @example `{ code: "T001", path: "docs/a.md", … }` */
  finding: CheckFinding;
}): string {
  const { blob, commands, commit, diffUrl = () => undefined, finding } = params;
  const { draft } = finding;
  const files = (finding.sources ?? []).map(({ path }) => {
    const code = formatOwnText(path);
    const url = diffUrl(path);

    return url === undefined ? code : `[${code}](${url})`;
  });
  const named = LIST_FORMAT.format(files);
  const alert = [
    `[!${SEVERITY_ALERTS[finding.severity]}]`,
    `**Draft record: needs a ${draft === undefined ? "" : "new "}sign-off** · ${linkCode(finding.code)}`,
    "",
    draft === undefined
      ? UNSIGNED
      : `This record was marked as changed after its last sign-off. ${OUTDATED}`,
  ];
  const check =
    files.length === 0 ? "" : `check the record against ${named}, then `;
  const canReply = commands?.canReply === true;
  const reply = canReply
    ? "reply `/okf verify` here, alone on its first line; or "
    : "";
  const notHere = canReply ? "" : ", not as a reply here";
  const how =
    commands === undefined
      ? "run `okf verify` and push."
      : `${reply}post the line below as a new comment on the pull request's conversation${notHere}, with nothing before it; or run \`okf verify\` and push.`;
  const signOff = `${check}${how} The next CI run resolves this thread.`;
  const block =
    commands === undefined ? [] : ["", "```text", commands.verify, "```"];

  return [
    ...alert.map((line) => (line === "" ? ">" : `> ${line}`)),
    "",
    ...(draft === undefined ? [] : [...wordFacts({ draft, named }), ""]),
    ...(finding.severity === "error"
      ? [`${ONE_STEP_LEAD}${signOff} ${BLOCKED}`, ...block]
      : wordSteps({
          block,
          canReply,
          isNew: draft === undefined,
          isWarning: finding.severity === "warning",
          leaveDraft: commands?.leaveDraft,
          signOff,
        })),
    "",
    formatCommitLine(commit),
    formatMarker({ blob, code: finding.code, path: finding.path }),
  ].join("\n");
}

/**
 * Word a thread `okf check` resolves: a quote on top saying why, at which
 * commit, then the finding as it was, folded away as the original report.
 *
 * - The report is history, so it's in the past tense, and its steps are
 *   left out, since nothing is left to do.
 *
 * - The quote is plain, not an alert: no alert's label fits a resolved
 *   thread, and the ✅ or ↪️ says which it is.
 *
 * - When the draft is still reported, a newer thread for its new text
 *   replaces this one, so it's superseded.
 *
 * - A thread in a layout before this one keeps its text as it was, under a
 *   summary that names only its code.
 *
 * - Its marker's blob is set to `0`, so if the record comes back as it was,
 *   a resolution the owner never made can't stand for theirs.
 */
export function wordRelease(params: {
  /** The head commit the run checked. @example "e8da3644c0b1" */
  commitId: string;

  /** Whether the run still reports the draft. @example false */
  isReported: boolean;

  /**
   * The pull request's page, which the commit links into.
   *
   * @example "https://github.com/jjloneman/okf-tools/pull/162"
   */
  pullUrl: string;

  /** The thread to resolve. @example `{ code: "T001", path: "a.md", … }` */
  thread: ReviewThread;
}): string {
  const { commitId, isReported, pullUrl, thread } = params;
  const at = `[\`${commitId.slice(0, 7)}\`](${pullUrl}/commits/${commitId})`;
  const note = isReported
    ? `↪️ **Superseded** at ${at}: the record changed, so a newer thread replaces this one.`
    : `✅ **Resolved by \`okf check\`** at ${at}: the record is no longer reported as a draft.`;
  const lines = thread.commentBody
    .replace(COMMIT_LINE, "\n")
    .replace(MARKER, "")
    .split("\n")
    .filter((line, index) => index > 0 || !/^> \[!\w+\]$/u.test(line))
    .map((line) => line.replace(/^> ?/u, ""));

  // The heading's pattern is anchored at the start, so only the first line
  // can match it.
  const kind = HEADING.exec(lines.join("\n"))?.groups?.kind;
  const code = `<code>${thread.code.replaceAll("<", "&lt;")}</code>`;
  const steps = lines.findIndex((line) => line.startsWith(STEPS_LEAD));
  const report = lines
    .slice(kind === undefined ? 0 : 1, steps === -1 ? undefined : steps)
    .map((line) => (line === UNSIGNED ? WAS_UNSIGNED : line))
    .map((line) => line.replace(OUTDATED, WAS_OUTDATED))
    .join("\n")
    .trim();

  return [
    `> ${note}`,
    "",
    "<details>",
    kind === undefined
      ? `<summary>Original report · ${code}</summary>`
      : `<summary>Original report: draft record needed a ${kind} · ${code}</summary>`,
    "",
    report,
    "",
    "</details>",
    "",
    formatMarker({ blob: "0", code: thread.code, path: thread.path }),
  ].join("\n");
}

/**
 * Write text as a bullet, its later lines indented two spaces, so a blank
 * line in a record's own text keeps the rest in the same bullet.
 */
function formatBullet(text: string): string[] {
  return splitLines(text).map((line, index) => {
    if (index === 0) {
      return `- ${line}`;
    }

    return line === "" ? "" : `  ${line}`;
  });
}

/**
 * Set text as a code span, its fence longer than any run of backticks in
 * it, so a record's own text can't close it early.
 */
function formatCode(text: string): string {
  const runs = text.match(/`+/gu) ?? [];
  const fence = "`".repeat(
    Math.max(0, ...runs.map(({ length }) => length)) + 1
  );
  const pad = text.startsWith("`") || text.endsWith("`") ? " " : "";

  return `${fence}${pad}${text}${pad}${fence}`;
}

/** Write the hidden line that names the commit a comment was written for. */
function formatCommitLine(commit: string): string {
  return `<!-- okf-commit: ${commit} -->`;
}

/** Write the marker that ends a comment, for a later run to find it by. */
function formatMarker(params: {
  /** The record's blob, or `0` once released. @example "aaaa1111" */
  blob: string;

  /** The finding's code. @example "T001" */
  code: string;

  /** The record, from the repo root. @example "docs/a.md" */
  path: string;
}): string {
  const { blob, code, path } = params;

  return `<!-- okf-check: ${encodeURIComponent(path)} ${code} ${blob} -->`;
}

/**
 * Write a time in words, as a person reads one, or as the record wrote it
 * when it can't be read as a time.
 *
 * - A day alone is written as one, with no time of day it never had.
 */
function formatTime(params: {
  /** The time, as the record wrote it. @example "2026-10-02T15:00:00Z" */
  at: string;

  /** How to write its time of day. @example "HH:mm 'UTC'" */
  format: string;
}): string {
  const { at, format } = params;
  const time = readTime(at).toUTC().setLocale("en-US");

  if (!time.isValid) {
    return formatOwnText(at);
  }

  return DATE_ONLY.test(at)
    ? time.toFormat(DATE_FORMAT)
    : time.toFormat(`${DATE_FORMAT}, ${format}`);
}

/** Set a rule code as code, linked to the README's table of its rules. */
function linkCode(code: string): string {
  return `[\`${code}\`](${RULE_DOCS[code.charAt(0)] ?? SPEC_RULE_DOCS})`;
}

/**
 * Split text into its lines at any line ending Markdown reads, so each
 * line of a record's own text can be kept in its bullet.
 *
 * - A line's leading `>`, after at most three spaces, is escaped, so a
 *   record's own `> [!CAUTION]` can't open a quote or an alert of its own;
 *   after four, Markdown reads the line as code, and a `\` would show.
 */
function splitLines(text: string): string[] {
  return text
    .split(/\r\n|\r|\n/u)
    .map((line) =>
      line.replace(/^(?<indent> {0,3})>/u, String.raw`$<indent>\>`)
    );
}

/**
 * Word a draft's facts as labeled bullets, in the order they happened: the
 * sign-off, the change that outdated it, the reason recorded for the
 * change, and whether the record's text differs from the base branch's.
 *
 * - The reason is quoted as the record wrote it, apart from what would
 *   mention someone or open an HTML comment.
 */
function wordFacts(params: {
  /** The draft's facts. @example `{ changedAt: "2026-10-03T09:00:00Z", … }` */
  draft: DraftFacts;

  /** The cited files the branch changed, joined. @example "`src/a.ts`" */
  named: string;
}): string[] {
  const { draft, named } = params;
  const { change, changedAt, changedBy, reason, signedOffAt, signedOffBy } =
    draft;
  const by = changedBy === undefined ? "" : `, by ${formatOwnText(changedBy)}`;

  // A block scalar ends in a line break, which would put the closing quote
  // on a line of its own.
  const defused = reason
    ?.trim()
    .replaceAll("<", "&lt;")
    .replaceAll("@", `@${ZERO_WIDTH_SPACE}`);
  const cited =
    named === ""
      ? "a file the record cites"
      : `${named}, which the record cites,`;
  const texts = {
    frontmatter:
      "unchanged since the base branch; only its frontmatter changed",
    sources: `unchanged since the base branch; ${cited} changed on this branch`,
    text: "changed since the base branch",
  };

  // Two times in the same minute would read as one, and hide which came
  // first, so both are then written to the second.
  const isSameMinute =
    formatTime({ at: signedOffAt, format: MINUTE_FORMAT }) ===
    formatTime({ at: changedAt, format: MINUTE_FORMAT });
  const format = isSameMinute ? SECOND_FORMAT : MINUTE_FORMAT;

  return [
    `- **Last sign-off:** ${formatTime({ at: signedOffAt, format })}, by ${formatOwnText(signedOffBy)}`,
    `- **Marked as changed:** ${formatTime({ at: changedAt, format })}${by}`,
    ...(defused === undefined || defused === ""
      ? []
      : formatBullet(`**Recorded reason:** "${defused}"`)),
    ...(change === undefined ? [] : [`- **Record text:** ${texts[change]}`]),
  ];
}

/** Word the two steps that settle a draft a repo doesn't block. */
function wordSteps(params: {
  /**
   * The code block that follows the sign-off step, a blank line first, or
   * none.
   *
   * @example []
   */
  block: readonly string[];

  /** Whether a reply in the thread runs the command too. @example true */
  canReply: boolean;

  /** Whether the draft has no outdated sign-off to renew. @example true */
  isNew: boolean;

  /** Whether the draft is a warning, which `--strict` fails. @example false */
  isWarning: boolean;

  /**
   * The `/okf leave-draft` line the draft step gives in a code block, or
   * nothing for a reply by hand alone.
   *
   * @example "/okf leave-draft docs/a.md"
   */
  leaveDraft: string | undefined;

  /** The sign-off step's text. @example "run `okf verify` and push." */
  signOff: string;
}): string[] {
  const { block, canReply, isNew, isWarning, leaveDraft, signOff } = params;
  const strict = isWarning ? ` ${STRICT}` : "";
  const lead = isNew ? "To sign the record off," : "To sign off again,";
  const stays = `It stays resolved until the record changes again.${strict}`;
  const where = canReply
    ? "reply `/okf leave-draft` here, alone on its first line, or post the line below as a new comment on the pull request's conversation"
    : "post the line below as a new comment on the pull request's conversation, not as a reply here";
  const draftStep =
    leaveDraft === undefined
      ? [
          `- **To leave the record as a draft,** reply with the line below, adding why if it helps, then resolve this thread. ${stays}`,
          "",
          "  ```text",
          `  ${DRAFT_NOTE}.`,
          "  ```",
        ]
      : [
          `- **To leave the record as a draft,** ${where}, with why on the lines after it if it helps; to leave several, name them in one comment, split by commas. Or reply \`${DRAFT_NOTE}.\` and resolve this thread. ${stays}`,
          "",
          "  ```text",
          `  ${leaveDraft}`,
          "  ```",
        ];

  return [
    "**What to do next** (pick one):",
    "",
    `- **${lead}** ${signOff}`,
    ...block.map((line) => (line === "" ? "" : `  ${line}`)),
    ...draftStep,
  ];
}
