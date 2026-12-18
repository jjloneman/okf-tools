/*
 * The stub `okf mv --stub` leaves at a moved record's old path: a short
 * deprecated record whose `superseded_by` names the new one, as OKF v0.3
 * §5.4 suggests, so links and stored references to the old path still work.
 *
 * - It has no body: a body would need the title and path written as
 *   Markdown, and `superseded_by` already says where the record went.
 */

import { spawnSync } from "node:child_process";
import path from "node:path";

import type { RecordVerification } from "./frontmatter/edit.ts";
import type { IndexRecord } from "./index-sync.ts";
import type { Candidate } from "./records.ts";

import { deprecateRecord } from "./frontmatter/deprecate.ts";
import { splitFrontmatter } from "./frontmatter/fence.ts";
import { scaffoldRecord } from "./frontmatter/scaffold.ts";
import {
  FRONTMATTER_KEYS,
  type FrontmatterKey,
  parseFrontmatter,
  readField,
} from "./frontmatter/shared.ts";
import {
  type EntryStyle,
  RECORD_STATUSES,
  REFUSAL_KINDS,
  type Timestamp,
} from "./frontmatter/types.ts";
import { readText } from "./frontmatter/values.ts";
import { encodePath } from "./markdown.ts";
import { ATTESTED_COMPUTATION } from "./spec-computation.ts";
import { readBody } from "./trust-events.ts";
import { readPackageVersion } from "./version.ts";

/**
 * The stub's `description`, with no path in it, since `okf mv` rewrites
 * `superseded_by` when the record moves again, but never prose.
 */
const STUB_DESCRIPTION = "Moved; superseded_by names where it is now.";

/**
 * The `type` of an Attested Computation's stub, one of OKF v0.3 §4.1's own
 * examples, which needs no other field.
 */
const COMPUTATION_STUB_TYPE = "Reference";

/**
 * Plan the stub's text: the moved record's `type` and title, deprecated and
 * superseded by the new path, with okf-tools as the producer, since it
 * writes every word of it.
 *
 * - An Attested Computation's stub is a `Reference` instead, since §10.2
 *   requires a `runtime` of that type, and a stub holds no computation.
 *
 * - A path git ignores is refused, one holding a tracked record included,
 *   since a clone's index would name a stub the clone doesn't have.
 */
export function planStub(params: {
  /** The time to write as `generated.at`. @example "2026-12-15T06:00:00Z" */
  at: Timestamp;

  /** The bundle the record stays in. @example "docs/decisions" */
  bundleDir: string;

  /** The record's path before the move. @example "docs/decisions/a.md" */
  from: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /** How the stub's `generated` is laid out. @example "match" */
  style: EntryStyle | undefined;

  /** The moved record's fields. @example `{ type: "Decision", … }` */
  summary: Pick<Candidate["summary"], "title" | "type">;

  /** Its path after the move. @example "docs/decisions/sub/a.md" */
  to: string;
}): RecordVerification {
  const { at, bundleDir, from, repoRoot, style, summary, to } = params;

  if (isIgnored({ filePath: from, repoRoot })) {
    return {
      isOk: false,
      kind: REFUSAL_KINDS.invalidParams,
      reason: `git ignores ${from}, so a clone would never get a stub there; run okf mv without --stub.`,
    };
  }

  const by = `okf-tools/${readPackageVersion()}`;
  const target = encodePath({ value: path.posix.relative(bundleDir, to) });

  return deprecateRecord({
    at,
    by,
    style,
    supersededBy: `/${target}`,
    text: scaffoldRecord({
      at,
      by,
      description: STUB_DESCRIPTION,
      style,
      tags: [],
      title: toStubTitle(summary.title),
      type:
        summary.type === ATTESTED_COMPUTATION
          ? COMPUTATION_STUB_TYPE
          : summary.type,
    }),
  });
}

/**
 * Read where a stub says its record moved: `superseded_by`, as written, of a
 * deprecated record with no body; `undefined` for any other text.
 *
 * @param text - A record's text, frontmatter included.
 */
export function readStubTarget(text: string): string | undefined {
  const block = splitFrontmatter(text);

  if (block === undefined || readBody(text).trim() !== "") {
    return undefined;
  }

  const doc = parseFrontmatter(block.text);
  const read = (key: FrontmatterKey): string | undefined =>
    readText(readField({ doc, key, map: doc.contents }));

  return read(FRONTMATTER_KEYS.status) === RECORD_STATUSES.deprecated
    ? read(FRONTMATTER_KEYS.supersededBy)
    : undefined;
}

/** The stub as an index lists it, before it's on disk to load. */
export function toStubRecord(params: {
  /** The record's path before the move. @example "docs/decisions/a.md" */
  from: string;

  /** The moved record's title, if any. @example "What we promise" */
  title: string | undefined;
}): IndexRecord {
  const { from, title } = params;

  return {
    description: STUB_DESCRIPTION,
    path: from,
    tags: [],
    title: toStubTitle(title),
  };
}

/**
 * Whether git's ignore rules match a path, even one git tracks, which
 * `git add` refuses to add again once the record has moved off it; `false`
 * when git can't say.
 *
 * - Not through `runGit`, since `git check-ignore` refuses the
 *   `--literal-pathspecs` it passes. The `./` keeps a path that starts with a
 *   `:` from being read as a pattern instead.
 */
function isIgnored(params: {
  /** The path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): boolean {
  const { filePath, repoRoot } = params;
  const { status } = spawnSync(
    "git",
    ["check-ignore", "--quiet", "--no-index", "--", `./${filePath}`],
    { cwd: repoRoot, stdio: "ignore" }
  );

  // It exits 0 when a rule matches, 1 when none does, and 128 on an error.
  return status === 0;
}

/** Title a stub apart from its record, so an index can list both. */
function toStubTitle(title: string | undefined): string | undefined {
  return title === undefined ? undefined : `${title} (moved)`;
}
