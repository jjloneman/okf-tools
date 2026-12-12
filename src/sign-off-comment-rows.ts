/*
 * The sign-off comment's rows: one per record, its path linked into the
 * pull request's diff, then where it stands, in words a person acts on.
 *
 * - A draft waiting to be verified says why: new in the pull request,
 *   edited in it, or changed since someone verified it.
 *
 * - A `/okf leave-draft` run finds a waiting row by its start alone, the
 *   same for each of those reasons, so it can mark the row left without the
 *   facts the reason was worded from.
 */
import { createHash } from "node:crypto";

import type { DraftFacts } from "./draft-facts.ts";
import type { RecordState } from "./sign-off-states.ts";

import { formatDay, formatOwnText } from "./draft-wording.ts";

/** How a person's actor starts, as `okf verify` records one. */
const HUMAN_PREFIX = "human:";

/** How a row waiting to be verified says so, before why. */
const NOT_VERIFIED = "not verified: ";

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

/** Word one record's row: its path, then where it stands. */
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

  /** The record's state. @example `{ path: "docs/a.md", state: "sign-off", … }` */
  record: RecordState;
}): string {
  const { draft, files, pullUrl, record } = params;
  const { path } = record;
  const start = wordRowStart({ files, path, pullUrl });

  switch (record.state) {
    case "draft": {
      const { commentId, login } = record.left;

      return `${start}left as a draft by ${formatOwnText(login)} ([comment](${pullUrl}#issuecomment-${String(commentId)})). To verify it anyway: ${formatOwnText(`/okf verify ${path}`)}.`;
    }

    case "elsewhere": {
      return `${start}not changed by this pull request, so verify it in a terminal: run \`okf verify\` and push.`;
    }

    case "removed": {
      return `${start}no longer in this pull request.`;
    }

    case "settled": {
      return `${start}✅ no longer a draft.`;
    }

    case "sign-off": {
      return `${start}${NOT_VERIFIED}${wordWhyWaiting({ draft, isNew: record.isNew })}`;
    }
  }
}

/**
 * How a record's row starts while it waits to be verified, whatever the
 * reason, which a `/okf leave-draft` run finds it by.
 */
export function wordWaitingRowStart(params: {
  /** Each changed file's blob. @example `new Map([["docs/a.md", "3b1…"]])` */
  files: ReadonlyMap<string, string>;

  /** The record. @example "docs/a.md" */
  path: string;

  /** The pull request's page. @example "https://github.com/o/r/pull/1" */
  pullUrl: string;
}): string {
  return `${wordRowStart(params)}${NOT_VERIFIED}`;
}

/**
 * Name who verified a record as the reader knows them: a person's login,
 * or any other actor, such as an agent, as the record names it.
 *
 * @example formatSigner("human:jjloneman") // "`jjloneman`"
 */
function formatSigner(actor: string): string {
  return formatOwnText(
    actor.startsWith(HUMAN_PREFIX) ? actor.slice(HUMAN_PREFIX.length) : actor
  );
}

/** How every row starts: its path, linked into the diff when it's there. */
function wordRowStart(params: {
  /** Each changed file's blob. @example `new Map([["docs/a.md", "3b1…"]])` */
  files: ReadonlyMap<string, string>;

  /** The record. @example "docs/a.md" */
  path: string;

  /** The pull request's page. @example "https://github.com/o/r/pull/1" */
  pullUrl: string;
}): string {
  const code = formatOwnText(params.path);
  const url = linkDiff(params);

  return `- ${url === undefined ? code : `[${code}](${url})`} · `;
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
    return `changed since ${formatSigner(draft.signedOffBy)} verified it on ${formatDay(draft.signedOffAt)}`;
  }

  return isNew ? "new in this pull request" : "edited in this pull request";
}
