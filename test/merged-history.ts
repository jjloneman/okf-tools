/*
 * A scratch repo with one record and its sources, branched and merged, for
 * the tests of what the source rules report in a history with a merge.
 */

import type { TestRepo } from "./repo.ts";

import { useCheck } from "./check.ts";
import { ROOT_INDEX } from "./records.ts";

/** What one commit, or a merge's resolution, does. */
export type HistoryChange = {
  /**
   * Each file to write, by path from the repo root.
   *
   * @example `{ "src/a.ts": RUN }`
   */
  files?: Readonly<Record<string, string>>;

  /**
   * Each file to move with `git mv` first, old path to new.
   *
   * @example `{ "src/a.ts": "src/b.ts" }`
   */
  moves?: Readonly<Record<string, string>>;

  /** The record to write. @example `{ cites: ["src/a.ts"] }` */
  record?: RecordShape;
};

/** The one record a test's history holds, at some commit. */
export type RecordShape = {
  /** The paths it cites, from the repo root. @example `["src/a.ts"]` */
  cites: readonly string[];

  /** The day of 2026-10 it was generated, 1 by default. @example 2 */
  generated?: number;

  /** Its body's last word. @example "Merged." */
  note?: string;

  /** Its path from the repo root, `kb/a.md` by default. @example "kb/b.md" */
  path?: string;

  /** The days of 2026-10 it was signed off. @example `[2, 3]` */
  signOffs?: readonly number[];
};

/** How a test builds a history, and reads what `okf check` says of it. */
type MergedHistory = {
  /** Commit a change, or an empty commit without one. */
  commit: (change?: HistoryChange) => void;

  /** The lines of the last JSON report. @example `['{ "findings": … }']` */
  data: readonly string[];

  /** What `okf check` printed to stderr. @example `["Couldn't tell …"]` */
  errors: readonly string[];

  /** Branch off `side`, build each branch, and end on `main`. */
  fork: (branches: {
    /** Build `main`, after the fork. @example `() => commit()` */
    main?: () => void;

    /** Build `side`. @example `() => commit()` */
    side?: () => void;
  }) => void;

  /** Merge a branch, `side` by default, with a change over git's result. */
  merge: (change?: HistoryChange, branch?: string) => void;

  /**
   * What some rules report, `T007` and `T008` by default, sorted, each as
   * `<code> <source>`, or `<code> <message>` for one that names no source.
   */
  readFindings: (codes?: readonly string[]) => string[];

  /** The current test's scratch repo. @example `useTestRepo().repo` */
  repo: TestRepo;
};

/** Give each test a fresh repo to build a merged history in. */
export function useMergedHistory(): MergedHistory {
  const { check, data, errors, repo } = useCheck();
  let commits = 0;

  const apply = ({ files = {}, moves = {}, record }: HistoryChange): void => {
    for (const [from, to] of Object.entries(moves)) {
      repo.git("mv", from, to);
    }

    for (const [filePath, text] of Object.entries(files)) {
      repo.write(filePath, text);
    }

    if (record !== undefined) {
      repo.write(record.path ?? "kb/a.md", writeRecord(record));
    }
  };

  const commit = (change: HistoryChange = {}): void => {
    commits += 1;
    apply(change);
    repo.git("add", "--all");

    // Two empty commits with one message in one second are the same commit.
    repo.git(
      "commit",
      "--quiet",
      "--allow-empty",
      "-m",
      `change ${String(commits)}`
    );
  };

  return {
    commit,
    data,
    errors,
    fork: ({ main = commit, side = commit }) => {
      repo.git("switch", "--quiet", "--create", "side");
      side();
      repo.git("switch", "--quiet", "main");
      main();
    },
    merge: (change = {}, branch = "side") => {
      try {
        repo.git("merge", "--quiet", "--no-ff", "--no-commit", branch);
      } catch {
        // A conflict, which the change resolves, or else the next line throws.
      }

      // Throws unless a merge is in progress, so none passes as a plain commit.
      repo.git("rev-parse", "--quiet", "--verify", "MERGE_HEAD");

      commit(change);
    },
    readFindings: (codes = ["T007", "T008"]) => {
      repo.write("kb/index.md", ROOT_INDEX);
      data.length = 0;
      check({ format: "json" });

      const report = JSON.parse(data.join("\n")) as {
        /** The findings. @example `[{ code: "T007", message: "…" }]` */
        findings: readonly {
          /** The rule's code. @example "T007" */
          code: string;

          /** What it found. @example "source ../src/a.ts changed in …" */
          message: string;
        }[];
      };

      return report.findings
        .filter(({ code }) => codes.includes(code))
        .map(
          ({ code, message }) =>
            `${code} ${/(?<=^source \.\.\/)\S+/u.exec(message)?.[0] ?? message}`
        )
        .sort();
    },
    repo,
  };
}

/** Write a record's text, with its stamps on the days it names. */
export function writeRecord(shape: RecordShape): string {
  const { cites, generated = 1, note = "Text.", signOffs = [] } = shape;

  return [
    "---",
    "type: Decision",
    `generated: { by: claude-code/1.0, at: ${toTime(generated)} }`,
    `verified: [${signOffs.map((day) => `{ by: human:jane, at: ${toTime(day)} }`).join(", ")}]`,
    "sources:",
    ...cites.map((filePath) => `  - { resource: ../${filePath} }`),
    "---",
    "",
    "# A",
    "",
    note,
    "",
  ].join("\n");
}

/** A day of 2026-10 as a timestamp. @param day - The day. */
function toTime(day: number): string {
  return `2026-10-${String(day).padStart(2, "0")}T15:00:00Z`;
}
