/*
 * The sign-offs git's index still holds after `okf verify --revoke` took them
 * out on disk, in records the run doesn't commit.
 *
 * - A plain `git commit` takes the index's copy, so a staged sign-off left
 *   there would be committed after it was revoked.
 *
 * - A record whose index copy, with the sign-off taken out, reads as the
 *   disk's is staged again, which stages only the revocation; any other is
 *   named, for the person to stage or unstage.
 */

import type { Outcome } from "./outcome.ts";
import type { Candidate } from "./records.ts";

import { splitFrontmatter } from "./frontmatter/fence.ts";
import {
  type OwnEvent,
  readOwnEvents,
  revokeRecord,
} from "./frontmatter/revoke.ts";
import { parseFrontmatter } from "./frontmatter/shared.ts";
import { readTextsAt } from "./git-blobs.ts";
import { describeGitFailure, runGit, toPathKey, tryGit } from "./git.ts";

/** What to do about the sign-offs git's index still holds. */
export type IndexPlan = {
  /**
   * The records whose index copy still holds the sign-off, and which can't be
   * staged again without the disk's other changes.
   *
   * @example ["kb/a.md"]
   */
  stuckPaths: string[];

  /**
   * The records to stage again, since only the revocation sets the disk's
   * copy apart from the index's.
   *
   * @example ["kb/a.md"]
   */
  toStagePaths: string[];
};

/** What staging the records again did. */
export type StageResult = {
  /**
   * One line per record git wouldn't stage.
   *
   * @example ["git won't stage kb/a.md: …"]
   */
  failures: string[];

  /** The records staged. @example ["kb/a.md"] */
  stagedPaths: string[];
};

/** A record's text, and whose sign-off to look for in it. */
type RecordTextParams = {
  /** The record's text. @example `"---\nverified: …\n---\n"` */
  text: string;

  /** Whose sign-off to look for. @example "human:jjloneman" */
  verifiedBy: string;
};

/**
 * Word the lines that say what the run did, or under `--dry-run` would do,
 * about the sign-offs git's index holds.
 */
export function describeIndexPlan(params: {
  /** Whether `--dry-run` asked to write nothing. @example true */
  isDryRun: boolean;

  /**
   * The plan, with `toStagePaths` as staged when the run staged them.
   *
   * @example `{ stuckPaths: [], toStagePaths: ["kb/a.md"] }`
   */
  plan: IndexPlan;
}): string[] {
  const { isDryRun, plan } = params;

  return [
    ...plan.toStagePaths.map(
      (filePath) =>
        `${isDryRun ? "would stage" : "staged"} ${filePath}, so git's index no longer holds the sign-off`
    ),
    ...plan.stuckPaths.map(
      (filePath) =>
        `${filePath}: git's index still holds the sign-off, which the next commit would take. Run \`git add ${filePath}\` to stage the revocation with the file's other changes, or \`git restore --staged ${filePath}\` to unstage it.`
    ),
  ];
}

/**
 * Say whether a record's text holds a sign-off of the signer's that a
 * revocation would take out, by meaning, not bytes, so a copy in a layout the
 * edit refuses can still hold one.
 *
 * - The signer's events older than `generated.at` are history a revocation
 *   keeps, so a record holding only those doesn't count.
 */
export function holdsSignOff(params: RecordTextParams): boolean {
  return readOwnEventsIn(params).some(({ isRevocable }) => isRevocable);
}

/**
 * List the paths whose file mode on disk differs from the index's, such as an
 * executable bit set since they were staged, from one `git diff-files`.
 *
 * - When git can't say, every path is listed, so none is staged with a mode
 *   change no one saw; each is then named for the person instead.
 *
 * @returns each such path's key, as `toPathKey` makes it.
 */
export function listModeChanges(params: {
  /** The paths to compare, from the repo root. @example ["kb/a.md"] */
  filePaths: readonly string[];

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Set<string> {
  const { filePaths, repoRoot } = params;
  const output = tryGit({
    args: ["diff-files", "--raw", "-z", "--", ...filePaths],
    repoRoot,
  });

  if (output === undefined) {
    return new Set(filePaths.map(toPathKey));
  }

  // Each entry is `:<old mode> <new mode> <old id> <new id> <status>`, then
  // its path, each ended by a NUL.
  const fields = output.split("\0");
  const changed = new Set<string>();

  for (let index = 0; index + 1 < fields.length; index += 2) {
    const [oldMode, newMode] = String(fields[index]).slice(1).split(" ");

    if (oldMode !== newMode) {
      changed.add(toPathKey(String(fields[index + 1])));
    }
  }

  return changed;
}

/**
 * Find each record whose copy in git's index holds the signer's sign-off,
 * among those the run doesn't commit, and whether it can be staged again.
 *
 * - Only a copy that differs from `HEAD`'s counts, so a record the person
 *   never staged is left alone, even under `--no-commit`.
 *
 * - The index's copy is read at stage 0, so a path in a merge's conflict
 *   reads as missing, and is left alone.
 *
 * - A path with a line break is left alone too, since `git cat-file --batch`
 *   can't name it, and refusing it would fail a run that worked before.
 *
 * - A record whose file mode differs from the index's is named, not staged,
 *   since `git add` would stage the mode too.
 *
 * @returns the plan, or why git's copies couldn't be read.
 */
export function planIndexRevocations(params: {
  /**
   * The records the run doesn't commit, each with its text on disk once the
   * run has written it.
   *
   * @example `[{ filePath: "kb/a.md", text: "---\n…" }]`
   */
  records: readonly Pick<Candidate, "filePath" | "text">[];

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /** Whose sign-off comes out. @example "human:jjloneman" */
  verifiedBy: string;
}): Outcome<IndexPlan> {
  const { repoRoot, verifiedBy } = params;
  const plan: IndexPlan = { stuckPaths: [], toStagePaths: [] };
  const records = params.records.filter(
    ({ filePath }) => !filePath.includes("\n")
  );

  if (records.length === 0) {
    return { isOk: true, value: plan };
  }

  const texts = readTextsAt({
    names: records.flatMap(({ filePath }) => [
      `:0:${filePath}`,
      `HEAD:${filePath}`,
    ]),
    repoRoot,
  });

  if (!texts.isOk) {
    return texts;
  }

  records.forEach(({ filePath, text }) => {
    const indexText = texts.value.get(`:0:${filePath}`);

    if (
      indexText === undefined ||
      indexText === texts.value.get(`HEAD:${filePath}`) ||
      !holdsSignOff({ text: indexText, verifiedBy })
    ) {
      return;
    }

    const revoked = revokeRecord({ text: indexText, verifiedBy });

    (revoked.isOk && revoked.text === text
      ? plan.toStagePaths
      : plan.stuckPaths
    ).push(filePath);
  });

  if (plan.toStagePaths.length === 0) {
    return { isOk: true, value: plan };
  }

  const modeChanges = listModeChanges({
    filePaths: plan.toStagePaths,
    repoRoot,
  });

  return {
    isOk: true,
    value: {
      stuckPaths: [
        ...plan.stuckPaths,
        ...plan.toStagePaths.filter((filePath) =>
          modeChanges.has(toPathKey(filePath))
        ),
      ],
      toStagePaths: plan.toStagePaths.filter(
        (filePath) => !modeChanges.has(toPathKey(filePath))
      ),
    },
  };
}

/**
 * Read the signer's `verified` events in a record's text, by meaning, not
 * bytes, each with whether a revocation would take it out; none when the
 * text has no frontmatter.
 */
export function readOwnEventsIn(params: RecordTextParams): OwnEvent[] {
  const block = splitFrontmatter(params.text);

  return block === undefined
    ? []
    : readOwnEvents({
        doc: parseFrontmatter(block.text),
        verifiedBy: params.verifiedBy,
      });
}

/**
 * Stage each record from the disk, one `git add` at a time, so a failure
 * names only the records it left unstaged.
 */
export function stageRecords(params: {
  /** The records to stage, from the repo root. @example ["kb/a.md"] */
  filePaths: readonly string[];

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): StageResult {
  const { filePaths, repoRoot } = params;
  const result: StageResult = { failures: [], stagedPaths: [] };

  filePaths.forEach((filePath) => {
    try {
      runGit({ args: ["add", "--", filePath], repoRoot });
      result.stagedPaths.push(filePath);
    } catch (error) {
      result.failures.push(
        `git won't stage ${filePath}, so its index copy still holds the sign-off: ${describeGitFailure(error)}`
      );
    }
  });

  return result;
}
