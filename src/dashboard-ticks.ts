/*
 * Who checked which row's box on the dashboard, and when, from the issue's
 * edit history as GitHub keeps it.
 *
 * - Only a history no one but the bot wrote in, but to check boxes, is read.
 *
 * - A check counts only from a person's own edit of a box that stood
 *   unchecked: one the bot's text brought in, or an app's edit, signs
 *   nothing. GitHub's history gives an app's login without its `[bot]`, so
 *   an app named like a signer is told apart by its account's type alone.
 *
 * - A page opened before a refresh may save the text it was opened with, and
 *   so check a box again under the name of whoever checked another. A box
 *   that changes along with others counts only when no earlier text held it
 *   checked, so one like that signs nothing, and is unchecked again.
 *
 * - A refresh that was writing while a person checked a box overwrites the
 *   check, so the edit that started the run is looked for too, by the text
 *   its event carries.
 *
 * - A check is judged by the issue as it was when the box was checked, so
 *   what counts is the row that person had before them, and a later run can
 *   judge the same check again, whatever the issue says since.
 *
 * - A check is spent once its row went, as it does while its sign-off waits,
 *   and the record was listed with a box again: its pull request was closed
 *   or merged, or the record changed. Any workflow can write back a hidden
 *   line that says it still waits, but not take that text out of the history.
 */

import { isLinkedTo, readBoxes } from "./dashboard-box.ts";
import { isDashboard, linkFile } from "./dashboard-text.ts";
import {
  type CommentHistory,
  type CommentRevision,
  type DraftAnchor,
  isTrustedHistory,
  readAnchors,
} from "./sign-off-history.ts";

/** A person's check of one row's box. */
export type RowTick = {
  /** When they checked it, in ISO 8601. @example "2026-12-16T03:05:47Z" */
  askedAt: string;

  /** Who checked it, by login. @example "jjloneman" */
  login: string;

  /** The record, from the repo root. @example "docs/decisions/a.md" */
  path: string;
};

/** What one issue's history says of each check asked about. */
export type TickReader = {
  /**
   * Whether the issue has ever listed a record with a box, so a check made
   * on an earlier issue is spent; a text GitHub kept none of counts too.
   *
   * @example `reader.isListed("docs/decisions/a.md")`
   */
  isListed: (path: string) => boolean;

  /**
   * Read the dashboard's lines as they were when a person checked a box,
   * each with when it was first shown, from the revision that checked it.
   *
   * - The issue must be a dashboard no one but the bot had written in by
   *   then, and the revision that person's own, at that time, checking that
   *   box and changing no line; and since then no one may have unchecked the
   *   box, nor the record been listed again.
   *
   * - Its row must link to the record on this repo's site, at the commit its
   *   line names, so what that person could open is the text they verify.
   *
   * @returns the lines, which the checks of one edit share, or `undefined`
   *   when the history holds no such check.
   *
   * @example `reader.readAnchors({ login: "jj", path: "docs/a.md", … })`
   */
  readAnchors: (tick: RowTick) => Anchors | undefined;
};

/** Each record's line, by path. */
type Anchors = ReadonlyMap<string, DraftAnchor>;

/** One revision, with its rows' boxes. */
type BoxedRevision = {
  /** Each row's box. @example `new Map([["docs/a.md", true]])` */
  boxes: ReadonlyMap<string, boolean>;

  /** The revision. @example `{ body: "…", editor: "jjloneman", … }` */
  revision: CommentRevision;
};

/** The issue's lines as of one revision. */
type RevisionLines = {
  /** The lines, or `undefined` when they can't be read. @example `new Map()` */
  anchors: Anchors | undefined;

  /** Whether no one but the bot had written in it by then. @example true */
  isTrusted: boolean;
};

/**
 * Read an issue's history for every check asked about: its boxes once, and
 * its lines once for each revision that made one.
 */
export function createTickReader(params: {
  /** The issue, with its revisions. @example `{ body: "…", … }` */
  history: CommentHistory;

  /** The repo's page. @example "https://github.com/jjloneman/okf-tools" */
  repoUrl: string;
}): TickReader {
  const { history, repoUrl } = params;
  const revisions = listBoxes(history);
  const listed = new Set(
    [readBoxes(history.body), ...revisions.map(({ boxes }) => boxes)].flatMap(
      (boxes) => [...boxes.keys()]
    )
  );
  const isTextMissing = history.revisions.some(
    ({ body }) => body === undefined
  );
  const linesByIndex = new Map<number, RevisionLines>();

  const readLinesAt = (index: number, body: string): RevisionLines => {
    const known = linesByIndex.get(index);

    if (known !== undefined) {
      return known;
    }

    const then = {
      ...history,
      body,
      revisions: history.revisions.slice(index),
    };
    const anchors = readAnchors(then);
    const lines = {
      anchors: anchors.isOk ? anchors.value : undefined,
      isTrusted: isTrustedHistory(then),
    };

    linesByIndex.set(index, lines);

    return lines;
  };

  return {
    isListed: (path) => isTextMissing || listed.has(path),
    readAnchors: (tick) => {
      const { path } = tick;

      for (const [index, { revision }] of revisions.entries()) {
        const { body, editedAt } = revision;

        if (
          body === undefined ||
          editedAt !== tick.askedAt ||
          !isDashboard(body) ||
          !isStanding({ index, revisions, tick }) ||
          isWithdrawn({ index, path, revisions }) ||
          isRelisted({ index, path, revisions })
        ) {
          continue;
        }

        const { anchors, isTrusted } = readLinesAt(index, body);

        // An older revision of the same second may still be trusted.
        if (!isTrusted) {
          continue;
        }

        const commit = anchors?.get(path)?.commit;

        return commit !== undefined &&
          isLinkedTo({ body, path, url: linkFile({ commit, path, repoUrl }) })
          ? anchors
          : undefined;
      }

      return undefined;
    },
  };
}

/**
 * Find each check the dashboard's history holds: every box checked now, then
 * each the event's own edit checked that no one unchecked since.
 *
 * @returns the checks, one a record; none from a history that isn't trusted.
 */
export function findTicks(params: {
  /**
   * The issue's text as the event carries it, or `undefined` for a run no
   * edit started.
   *
   * @example "## 📝 3 records to verify…"
   */
  eventBody: string | undefined;

  /** The issue, with its revisions. @example `{ body: "…", … }` */
  history: CommentHistory;
}): RowTick[] {
  const { eventBody, history } = params;

  if (!isTrustedHistory(history)) {
    return [];
  }

  const revisions = listBoxes(history);
  const ticks = new Map<string, RowTick>();

  for (const [path, isTicked] of readBoxes(history.body)) {
    const tick = isTicked ? readStandingTick({ path, revisions }) : undefined;

    if (tick !== undefined) {
      ticks.set(path, tick);
    }
  }

  const index = revisions.findIndex(
    ({ revision }) =>
      revision.isPerson === true &&
      eventBody !== undefined &&
      revision.body === eventBody
  );

  for (const path of revisions[index]?.boxes.keys() ?? []) {
    const tick = readTick({ index, path, revisions });

    if (
      tick !== undefined &&
      !ticks.has(path) &&
      !isWithdrawn({ index, path, revisions })
    ) {
      ticks.set(path, tick);
    }
  }

  return [...ticks.values()];
}

/**
 * Whether a record's row went after a revision, then came back with a box; a
 * text GitHub kept none of may have held it, so it counts as one.
 */
function isRelisted(params: {
  /** The revision that checked it, newest first. @example 2 */
  index: number;

  /** The record, from the repo root. @example "docs/decisions/a.md" */
  path: string;

  /** Every revision, newest first. @example [] */
  revisions: readonly BoxedRevision[];
}): boolean {
  const { index, path, revisions } = params;
  const since = revisions.slice(0, index);

  // Newest first, so its last boxed row comes before the first text without.
  const lastListed = since.findIndex(({ boxes }) => boxes.has(path));

  return (
    since.some(({ revision }) => revision.body === undefined) ||
    (lastListed !== -1 &&
      since.slice(lastListed).some(({ boxes }) => !boxes.has(path)))
  );
}

/**
 * Whether a revision that checks a box may have only brought an earlier
 * check back, from a page opened before it was taken off: other boxes change
 * with it, and an earlier text held it checked.
 */
function isRestored(params: {
  /** The revision's boxes. @example `new Map([["docs/a.md", true]])` */
  after: ReadonlyMap<string, boolean>;

  /** The boxes before it. @example `new Map([["docs/a.md", false]])` */
  before: ReadonlyMap<string, boolean>;

  /** Every revision before those, newest first. @example [] */
  earlier: readonly BoxedRevision[];

  /** The record, from the repo root. @example "docs/decisions/a.md" */
  path: string;
}): boolean {
  const { after, before, earlier, path } = params;

  return (
    [...after].some(
      ([other, isTicked]) => other !== path && before.get(other) !== isTicked
    ) && earlier.some(({ boxes }) => boxes.get(path) === true)
  );
}

/** Whether a check is the one that stands for its record at a revision. */
function isStanding(params: {
  /** The revision, newest first. @example 2 */
  index: number;

  /** Every revision, newest first. @example [] */
  revisions: readonly BoxedRevision[];

  /** The check. @example `{ login: "jj", path: "docs/a.md", … }` */
  tick: RowTick;
}): boolean {
  const { index, revisions, tick } = params;
  const found = readStandingTick({
    path: tick.path,
    revisions: revisions.slice(index),
  });

  return found?.askedAt === tick.askedAt && found.login === tick.login;
}

/** Whether a person unchecked a record's box after a revision. */
function isWithdrawn(params: {
  /** The revision that checked it, newest first. @example 2 */
  index: number;

  /** The record, from the repo root. @example "docs/decisions/a.md" */
  path: string;

  /** Every revision, newest first. @example [] */
  revisions: readonly BoxedRevision[];
}): boolean {
  const { index, path, revisions } = params;

  return revisions
    .slice(0, index)
    .some(
      ({ boxes, revision }, position) =>
        revision.isPerson === true &&
        boxes.get(path) === false &&
        revisions[position + 1]?.boxes.get(path) === true
    );
}

/** Read each revision's boxes; one GitHub kept no text of has none. */
function listBoxes(history: CommentHistory): BoxedRevision[] {
  return history.revisions.map((revision) => ({
    boxes: readBoxes(revision.body ?? ""),
    revision,
  }));
}

/**
 * Read the check that a record's box, checked in the newest revision, stands
 * by: the oldest of the newest unbroken run of revisions that hold it
 * checked, or nothing when that isn't a person's check, as when every
 * revision holds it.
 */
function readStandingTick(params: {
  /** The record, from the repo root. @example "docs/decisions/a.md" */
  path: string;

  /** The revisions, newest first. @example [] */
  revisions: readonly BoxedRevision[];
}): RowTick | undefined {
  const { path, revisions } = params;
  const end = revisions.findIndex(({ boxes }) => boxes.get(path) !== true);

  return readTick({ index: end - 1, path, revisions });
}

/**
 * Read a revision as a person's check of a record's box, or nothing when it
 * isn't one: the box must stand checked in it, and unchecked in the one
 * before, and not have been brought back by a page opened earlier.
 */
function readTick(params: {
  /** The revision, newest first. @example 0 */
  index: number;

  /** The record, from the repo root. @example "docs/decisions/a.md" */
  path: string;

  /** Every revision, newest first. @example [] */
  revisions: readonly BoxedRevision[];
}): RowTick | undefined {
  const { index, path, revisions } = params;
  const after = revisions[index];
  const before = revisions[index + 1];

  if (after === undefined || before === undefined) {
    return undefined;
  }

  const { editedAt, editor, isPerson } = after.revision;

  return isPerson === true &&
    editedAt !== undefined &&
    editor !== undefined &&
    after.boxes.get(path) === true &&
    before.boxes.get(path) === false &&
    !isRestored({
      after: after.boxes,
      before: before.boxes,
      earlier: revisions.slice(index + 2),
      path,
    })
    ? { askedAt: editedAt, login: editor, path }
    : undefined;
}
