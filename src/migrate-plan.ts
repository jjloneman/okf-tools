/*
 * The pure logic `okf migrate` runs on one bundle: it plans the edits that
 * move a bundle declared OKF v0.1 or v0.2, or undeclared, to v0.3, and the
 * problems only a person can settle.
 *
 * - `migrate-index.ts` plans the root `index.md`, `migrate-paths.ts` reads
 *   each bare path, and `migrate-edits.ts` applies the edits and checks what
 *   the frontmatter means after them.
 *
 * - v0.3 resolves a path without a leading `/` from the folder of the file
 *   that holds it, where v0.2's examples wrote path fields from the bundle
 *   root, so a bare path that resolves only from the root is rewritten to the
 *   relative path that reaches the same file, in the same step as the version
 *   bump.
 *
 * - Edits replace only the characters they change, by position, and never
 *   touch `generated` or `verified`, so a signed-off record stays current.
 *
 * - Code, fenced or inline, is never rewritten.
 */

import path from "node:path";

import { splitFrontmatter } from "./frontmatter/fence.ts";
import { parseFrontmatter } from "./frontmatter/shared.ts";
import { maskCode } from "./markdown-code.ts";
import { findBodyStart, splitSuffix } from "./markdown.ts";
import {
  ANCHORS_REFUSAL,
  applyEdits,
  checkFrontmatter,
  type Edit,
  type FilePlan,
  hasAnchors,
} from "./migrate-edits.ts";
import {
  compareVersions,
  planIndex,
  readDeclaredVersion,
} from "./migrate-index.ts";
import { listTargets, planPathFields, resolveBare } from "./migrate-paths.ts";
import { SUPPORTED_SPEC_VERSION } from "./version.ts";

/** What `planBundle` came to for one bundle. */
export type BundlePlan = {
  /**
   * The files to rewrite, each with its text before and after; empty unless
   * `state` is `migrate`.
   *
   * @example `[{ after: "…", before: "…", filePath: "docs/a/b.md" }]`
   */
  changes: FileChange[];

  /**
   * The `okf_version` the bundle declares, or `undefined` for none.
   *
   * @example "0.2"
   */
  declared: string | undefined;

  /**
   * What the run reports beside the changes: values filled in, and what
   * needs a person.
   *
   * @example `[{ filePath: "docs/a/index.md", level: "filled", message: "…" }]`
   */
  notes: MigrateNote[];

  /**
   * Whether the bundle is already on v0.3, can be migrated, or can't be
   * until a person settles a `blocked` note.
   *
   * @example "migrate"
   */
  state: "current" | "migrate" | "refused";
};

/** A file the migration rewrites. */
export type FileChange = {
  /**
   * Its text after the edits.
   *
   * @example `"---\nokf_version: \"0.3\"\n---\n"`
   */
  after: string;

  /**
   * Its text as read.
   *
   * @example `"---\nokf_version: \"0.2\"\n---\n"`
   */
  before: string;

  /**
   * Its path from the repo root.
   *
   * @example "docs/decisions/index.md"
   */
  filePath: string;
};

/** Something a plan reports beside its edits. */
export type MigrateNote = {
  /**
   * The file it's about, from the repo root.
   *
   * @example "docs/decisions/a/b.md"
   */
  filePath: string;

  /**
   * How it bears on the run:
   *
   * - `blocked` stops the bundle migrating until a person settles it;
   * - `check` asks a person to look, but the migration changes nothing about
   *   it;
   * - `filled` says what the migration filled in.
   *
   * @example "check"
   */
  level: "blocked" | "check" | "filled";

  /**
   * What it says, worded to follow the file's path.
   *
   * @example "links to b.md, which resolves under neither rule"
   */
  message: string;
};

/** What `planBundle` reads: the bundle, its files, and the file system. */
export type PlanBundleParams = {
  /**
   * The bundle's folder, from the repo root; `.` for the repo root itself.
   *
   * @example "docs/decisions"
   */
  bundleDir: string;

  /**
   * Whether a path from the repo root names a file or folder on disk.
   *
   * @example `(filePath) => existsSync(path.join(repoRoot, filePath))`
   */
  doesExist: (filePath: string) => boolean;

  /**
   * The bundle's root `index.md` as read, or `undefined` when it has none.
   *
   * @example `"---\nokf_version: \"0.2\"\n---\n\n# Decisions\n"`
   */
  indexText: string | undefined;

  /**
   * The bundle's records, each with its path from the repo root and its text.
   *
   * @example `[{ filePath: "docs/decisions/a/b.md", text: "---\n…" }]`
   */
  records: readonly PlannedFile[];
};

/** A file the planner reads: its path from the repo root, and its text. */
export type PlannedFile = {
  /**
   * Its path from the repo root.
   *
   * @example "docs/decisions/a/b.md"
   */
  filePath: string;

  /**
   * Its text as read.
   *
   * @example `"---\ntype: Decision\n---\n"`
   */
  text: string;
};

/** The v0.1 `# Citations` heading, which a 0.3 bundle gets no fallback for. */
const CITATIONS_HEADING = /^ {0,3}#[\t ]+Citations[\t ]*#*[\t ]*$/mu;

/** The version a bundle that declares none is read as. */
export const UNDECLARED_VERSION = "0.2";

/**
 * Plan one bundle's migration to v0.3: the edits to its root `index.md` and
 * its records, and what needs a person.
 *
 * - A bundle declaring v0.3 plans nothing; one declaring a newer version, or
 *   one with no root `index.md` to declare it in, is refused.
 *
 * - Any `blocked` note refuses the whole bundle, so it never half-migrates.
 */
export function planBundle(params: PlanBundleParams): BundlePlan {
  const { bundleDir, indexText, records } = params;
  const indexPath = path.posix.join(bundleDir, "index.md");

  if (indexText === undefined) {
    return refuse({
      declared: undefined,
      notes: [
        {
          filePath: indexPath,
          level: "blocked",
          message: `doesn't exist, so the bundle can't declare okf_version ${SUPPORTED_SPEC_VERSION}; add one with a heading, then run okf migrate again`,
        },
      ],
    });
  }

  const declared = readDeclaredVersion(indexText);

  if (!declared.isOk) {
    return refuse({
      declared: undefined,
      notes: [
        { filePath: indexPath, level: "blocked", message: declared.reason },
      ],
    });
  }

  const order = compareVersions({
    left: declared.value ?? UNDECLARED_VERSION,
    right: SUPPORTED_SPEC_VERSION,
  });

  if (order === undefined || order > 0) {
    const version = JSON.stringify(declared.value);

    return refuse({
      declared: declared.value,
      notes: [
        {
          filePath: indexPath,
          level: "blocked",
          message:
            order === undefined
              ? `declares okf_version ${version}, which isn't a <major>.<minor> version`
              : `declares okf_version ${version}, newer than the ${SUPPORTED_SPEC_VERSION} okf migrate writes; upgrade okf-tools instead`,
        },
      ],
    });
  }

  if (order === 0) {
    return {
      changes: [],
      declared: declared.value,
      notes: [],
      state: "current",
    };
  }

  const changes: FileChange[] = [];
  const notes: MigrateNote[] = [];
  const files: {
    /** The file's path from the repo root. @example "docs/decisions/a/b.md" */
    filePath: string;

    /** What planning the file came to. @example `{ edits: [], notes: [] }` */
    plan: FilePlan;

    /** The file's text as read. @example `"---\ntype: Decision\n---\n"` */
    text: string;
  }[] = [
    {
      filePath: indexPath,
      plan: planIndex({ indexPath, text: indexText }),
      text: indexText,
    },
    ...records.map((file) => ({
      ...file,
      plan: planRecord({ ...params, file }),
    })),
  ];

  for (const { filePath, plan, text } of files) {
    notes.push(...plan.notes);

    if (plan.edits.length > 0) {
      changes.push({
        after: applyEdits({ edits: plan.edits, text }),
        before: text,
        filePath,
      });
    }
  }

  return notes.some((note) => note.level === "blocked")
    ? refuse({ declared: declared.value, notes })
    : { changes, declared: declared.value, notes, state: "migrate" };
}

/**
 * Plan one record: rewrite each bare path that names a file only from the
 * bundle root, in a path field or a Markdown link, and report what v0.3 no
 * longer reads.
 */
function planRecord(
  params: {
    /**
     * The record being planned.
     *
     * @example `{ filePath: "docs/decisions/a/b.md", text: "---\n…" }`
     */
    file: PlannedFile;
  } & PlanBundleParams
): FilePlan {
  const { bundleDir, doesExist, file } = params;
  const { filePath, text } = file;
  const fileDir = path.posix.relative(bundleDir, path.posix.dirname(filePath));
  const block = splitFrontmatter(text);
  const doc = parseFrontmatter(block?.text ?? "");
  const notes: MigrateNote[] = [];
  const edits: Edit[] = [];
  const note = (entry: Pick<MigrateNote, "level" | "message">): void => {
    notes.push({ filePath, ...entry });
  };

  if (doc.has("timestamp") && !doc.has("generated")) {
    note({
      level: "check",
      message:
        "has a v0.1 `timestamp`, which readers stop falling back to once the bundle declares 0.3 (§12.1); move it into `generated` by hand",
    });
  }

  const bodyStart = findBodyStart(text);
  const masked = maskCode(text.slice(bodyStart));

  if (CITATIONS_HEADING.test(masked) && !doc.has("sources")) {
    note({
      level: "check",
      message:
        "has a v0.1 `# Citations` list, which readers stop falling back to once the bundle declares 0.3 (§12.1); move it into `sources` by hand",
    });
  }

  // A file at the bundle root reads a bare path the same under both rules.
  if (fileDir === "") {
    return { edits, notes };
  }

  if (block !== undefined) {
    const fields = planPathFields({ ...params, block, doc, fileDir });

    notes.push(...fields.notes);

    if (fields.edits.length > 0) {
      const problem = hasAnchors(doc)
        ? ANCHORS_REFUSAL
        : checkFrontmatter({
            after: applyEdits({ edits: fields.edits, text }),
            before: text,
            intended: fields.intended,
          });

      if (problem !== undefined) {
        return {
          edits: [],
          notes: [
            ...notes,
            {
              filePath,
              level: "blocked",
              message:
                problem === ANCHORS_REFUSAL
                  ? problem
                  : `can't be migrated: ${problem}`,
            },
          ],
        };
      }

      edits.push(...fields.edits);
    }
  }

  for (const { start, target } of listTargets({
    body: text.slice(bodyStart),
    masked,
  })) {
    const isAngled = target.startsWith("<");
    const inner = isAngled ? target.slice(1, -1) : target;
    const { suffix, value } = splitSuffix(inner);
    const resolution = resolveBare({ bundleDir, doesExist, fileDir, value });

    // v0.2 read a bare link from its own file too, so one that names a file
    // from there means the same under both versions, whatever the root holds.
    if (resolution.kind === "rewrite") {
      const rewritten = `${resolution.value}${suffix}`;

      edits.push({
        end: bodyStart + start + target.length,
        start: bodyStart + start,
        text: isAngled ? `<${rewritten}>` : rewritten,
      });
    } else if (resolution.kind === "unresolved") {
      note({
        level: "check",
        message: `links to ${inner}, which names no file under either rule`,
      });
    }
  }

  return { edits, notes };
}

/** A plan that migrates nothing, for a bundle a person must settle first. */
function refuse(params: {
  /**
   * The `okf_version` the index declares, or `undefined` when it has none.
   *
   * @example "0.2"
   */
  declared: string | undefined;

  /**
   * Why the bundle is refused.
   *
   * @example `[{ filePath: "docs/decisions/index.md", level: "blocked", … }]`
   */
  notes: MigrateNote[];
}): BundlePlan {
  return { changes: [], ...params, state: "refused" };
}
