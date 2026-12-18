/*
 * The sign-off comment's rows: one per record, its title linked into the
 * pull request's diff, then its path, then where it stands, in words a
 * person acts on.
 *
 * - A record with no title, or one the diff doesn't hold, starts with its
 *   path alone, linked when the diff holds it, as every row did before
 *   rows named titles.
 *
 * - A draft waiting to be verified says why: new in the pull request,
 *   edited in it, or changed since someone verified it.
 *
 * - A `/okf leave-draft` run finds a waiting row by its start, the same
 *   for each of those reasons, so it can mark the row left without the
 *   facts the reason was worded from; it reads the title back from the row,
 *   since the hidden line doesn't hold it.
 */

import { createHash } from "node:crypto";

import type { DraftFacts } from "./draft-facts.ts";
import type { RecordState } from "./sign-off-states.ts";

import {
  formatDay,
  formatOwnSigner,
  formatOwnText,
  formatOwnTitle,
} from "./draft-wording.ts";

/** How a row waiting to be verified says so, before why. */
const NOT_VERIFIED = "not verified: ";

/** How a signed-off record's row says to verify it again, before why. */
const VERIFY_AGAIN = "verify again: ";

/** How many cited files a row names before it counts the rest. */
const NAMED_FILES = 3;

/** Joins the files a row names, as "a, b, and c". */
const LIST_FORMAT = new Intl.ListFormat("en-US", { type: "conjunction" });

/**
 * How a titled row starts, up to the end of its title: the title as
 * `formatOwnTitle` escapes it, so no `[`, `]` or backtick but an escaped
 * one, and no other record's text can pass for the rest of the row.
 */
const TITLED_START = /^- \[(?:[^\\[\]`]|\\.)*/u;

/**
 * Where a file is in the pull request's diff, or nothing when the diff
 * doesn't hold it.
 */
export function linkDiff(params: {
  /** Each changed file's blob. @example `new Map([["docs/a.md", "3b1…"]])` */
  files: ReadonlyMap<string, string>;

  /** The file, from the repo root. @example "docs/a.md" */
  path: string;

  /** The pull request's page. @example "https://github.com/o/r/pull/1" */
  pullUrl: string;
}): string | undefined {
  const { files, path, pullUrl } = params;

  // GitHub anchors each file of a pull request's diff by its path's SHA-256.
  const hash = createHash("sha256").update(path).digest("hex");

  return files.has(path) ? `${pullUrl}/files#diff-${hash}` : undefined;
}

/**
 * Name the cited files a row lists, each linked when there's a page for it,
 * at most a few, with a count of the rest, as "`a`, `b`, and 2 more files".
 */
export function nameCited(params: {
  /**
   * The page a file links to, or nothing to leave it as code alone.
   *
   * @example `(path) => "https://github.com/o/r/pull/1/files#diff-…"`
   */
  link: (path: string) => string | undefined;

  /** The cited files, sorted. @example ["src/a.ts"] */
  paths: readonly string[];
}): string {
  const { link, paths } = params;
  const named = paths.slice(0, NAMED_FILES).map((path) => {
    const code = formatOwnText(path);
    const url = link(path);

    return url === undefined ? code : `[${code}](${url})`;
  });
  const rest = paths.length - named.length;
  const more =
    rest === 0 ? [] : [`${String(rest)} more ${rest === 1 ? "file" : "files"}`];

  return LIST_FORMAT.format([...named, ...more]);
}

/**
 * Find how a record's row starts, up to why it waits, when a comment's
 * line is that row while it waits to be verified, whatever the reason and
 * whether or not it names a title, as a `/okf leave-draft` run finds it.
 *
 * @returns the row's start, or `undefined` when the line isn't that row.
 */
export function readWaitingRowStart(params: {
  /** Each changed file's blob. @example `new Map([["docs/a.md", "3b1…"]])` */
  files: ReadonlyMap<string, string>;

  /** The record. @example "docs/a.md" */
  path: string;

  /** The pull request's page. @example "https://github.com/o/r/pull/1" */
  pullUrl: string;

  /** The comment's line. @example "- [A](…) · `docs/a.md` · not verified: …" */
  text: string;
}): string | undefined {
  const { files, path, pullUrl, text } = params;
  const plain = wordRowStart({ files, path, pullUrl });

  if (text.startsWith(`${plain}${NOT_VERIFIED}`)) {
    return plain;
  }

  const url = linkDiff({ files, path, pullUrl });
  const title = TITLED_START.exec(text)?.[0];

  if (url === undefined || title === undefined) {
    return undefined;
  }

  const rest = `](${url}) · ${formatOwnText(path)} · `;

  return text.startsWith(`${rest}${NOT_VERIFIED}`, title.length)
    ? `${title}${rest}`
    : undefined;
}

/**
 * Word one record's row: its title, linked into the diff, and its path, or
 * its path alone, then where it stands.
 */
export function wordRow(params: {
  /**
   * The facts of the record's last sign-off, from its finding, for a draft
   * changed since; absent for any other.
   *
   * @example `{ signedOffAt: "2026-10-02T15:00:00Z", … }`
   */
  draft?: DraftFacts;

  /** Each changed file's blob. @example `new Map([["docs/a.md", "3b1…"]])` */
  files: ReadonlyMap<string, string>;

  /** The pull request's page. @example "https://github.com/o/r/pull/1" */
  pullUrl: string;

  /**
   * The record's state.
   *
   * @example `{ path: "docs/a.md", state: "sign-off", … }`
   */
  record: RecordState;

  /**
   * The record's `title` at the head, as it wrote it; absent when it has
   * none or wasn't read.
   *
   * @example "How okf-check.yml keeps a sign-off comment"
   */
  title?: string;
}): string {
  const { draft, files, pullUrl, record, title } = params;
  const start = wordRowStart({
    files,
    path: record.path,
    pullUrl,
    ...(title === undefined ? {} : { title }),
  });

  const end = wordRowEnd({
    ...(draft === undefined ? {} : { draft }),
    files,
    pullUrl,
    record,
  });

  return `${start}${end}`;
}

/**
 * Word where a record stands, after its row's start, which a
 * `/okf leave-draft` run puts after the start it found.
 */
export function wordRowEnd(params: {
  /**
   * The facts of the record's last sign-off, for a draft changed since.
   *
   * @example `{ signedOffAt: "2026-10-02T15:00:00Z", … }`
   */
  draft?: DraftFacts;

  /**
   * Each changed file's blob, so a cited file the diff holds is linked;
   * absent links none.
   *
   * @example `new Map([["src/a.ts", "3b1…"]])`
   */
  files?: ReadonlyMap<string, string>;

  /** The pull request's page. @example "https://github.com/o/r/pull/1" */
  pullUrl: string;

  /** The record's state. @example `{ path: "docs/a.md", state: "draft", … }` */
  record: RecordState;
}): string {
  const { draft, pullUrl, record } = params;
  const files = params.files ?? new Map<string, string>();

  // A `T007` with no usable source still names that a cited file changed.
  const cited = (paths: readonly string[]): string =>
    paths.length === 0
      ? "a file it cites"
      : nameCited({
          link: (path) => linkDiff({ files, path, pullUrl }),
          paths,
        });

  switch (record.state) {
    case "behind": {
      return `${cited(record.cited)} changed on the base branch since it was verified, so merge the base branch in to verify it again here.`;
    }

    case "draft": {
      const { commentId, login } = record.left;

      return `left as a draft by ${formatOwnText(login)} ([comment](${pullUrl}#issuecomment-${String(commentId)})). To verify it anyway: ${formatOwnText(`/okf verify ${record.path}`)}.`;
    }

    case "elsewhere": {
      return "not changed by this pull request, so verify it in a terminal: run `okf verify` and push.";
    }

    case "removed": {
      return "no longer in this pull request.";
    }

    case "renew": {
      return `${VERIFY_AGAIN}${formatOwnSigner({ by: record.signedOffBy, displayName: record.signedOffByDisplayName })} verified it on ${formatDay(record.signedOffAt)}, then ${cited(record.cited)} changed.`;
    }

    case "renewed": {
      return "✅ no longer needs verifying again.";
    }

    case "settled": {
      return "✅ no longer a draft.";
    }

    case "sign-off": {
      const why = `${NOT_VERIFIED}${wordWhyWaiting({ draft, isNew: record.isNew })}`;

      // A cited file's change moves the line's commit, so the row says so too.
      return record.cited === undefined || record.cited.length === 0
        ? why
        : `${why}; ${cited(record.cited)}, which it cites, changed since it was written`;
    }
  }
}

/**
 * How a row starts: its title linked into the diff, then its path, or,
 * with no title or no link, its path alone, linked when it's there.
 */
function wordRowStart(params: {
  /** Each changed file's blob. @example `new Map([["docs/a.md", "3b1…"]])` */
  files: ReadonlyMap<string, string>;

  /** The record. @example "docs/a.md" */
  path: string;

  /** The pull request's page. @example "https://github.com/o/r/pull/1" */
  pullUrl: string;

  /** The record's `title`, if any. @example "How rows are worded" */
  title?: string;
}): string {
  const code = formatOwnText(params.path);
  const url = linkDiff(params);
  const title =
    params.title === undefined ? undefined : formatOwnTitle(params.title);

  if (url === undefined) {
    return `- ${code} · `;
  }

  return title === undefined
    ? `- [${code}](${url}) · `
    : `- [${title}](${url}) · ${code} · `;
}

/**
 * Word why a draft waits to be verified, after "not verified: ".
 *
 * - A draft with no facts of an earlier sign-off may still carry a
 *   `verified` entry, such as one set back to draft without a re-stamp, so
 *   its row says only that it was edited, never that it wasn't verified.
 */
function wordWhyWaiting(params: {
  /** The facts of its last sign-off, if any. @example `{ … }` */
  draft: DraftFacts | undefined;

  /** Whether the pull request adds it. @example false */
  isNew: boolean;
}): string {
  const { draft, isNew } = params;

  if (draft !== undefined) {
    return `changed since ${formatOwnSigner({ by: draft.signedOffBy, displayName: draft.signedOffByDisplayName })} verified it on ${formatDay(draft.signedOffAt)}`;
  }

  return isNew ? "new in this pull request" : "edited in this pull request";
}
