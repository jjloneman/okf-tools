/*
 * `okf merge-driver`: the git merge driver that merges a record whose only
 * conflict is its sign-off stamps, and re-stamps it as changed.
 *
 * - It first merges as git would, with `git merge-file`. A clean merge is
 *   kept as git made it, unless it combined both sides' edits, beyond a
 *   trivial edit, under a sign-off that still reads as current, which it
 *   re-stamps.
 *
 * - On a conflict, it masks each side's stamps with `maskStamps` and merges
 *   again; when that's clean, it puts the stamps back with `putBackStamps`,
 *   the current side's first, with the `verified` events merged three ways,
 *   and re-stamps the record with `touchRecord`, a `stable` one as a draft,
 *   unless both sides hold the merged text, up to a trivial edit, and a
 *   `generated` that means the same; then a sign-off it keeps brings its own
 *   side's `status`.
 *
 * - A trivial edit is formatting, whitespace or link repair, which OKF v0.3
 *   §5.2 says keeps `generated.at`, as `isTrivialRecordEdit` judges it; a
 *   value quoted on one side only, as `okf format` quotes it, the order of
 *   the keys and a YAML comment in the frontmatter are formatting.
 *
 * - When one side moved the record and left a stub, as `okf mv --stub` does,
 *   it writes git's own merge, clean or not, and exits `1`, since the other
 *   side's change belongs at the new path.
 *
 * - Anything else, a file it can't read as a record included, gets git's
 *   own merge with its markers, and exits `1`, so git stops the merge.
 *
 * - Its notes go to stderr, since git passes a driver's stdout through to
 *   its own, which a program such as `git merge-tree` prints a tree on.
 */

import { isUtf8 } from "node:buffer";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import type { MergeDriverOptions } from "./options/merge-driver.ts";
import type { Outcome } from "./outcome.ts";

import { EXIT_CODES, type ExitCode } from "./exit-codes.ts";
import { isSameMeaning } from "./frontmatter/meaning.ts";
import { type MaskedRecord, maskStamps } from "./frontmatter/merge.ts";
import { getTrustTier, readRecordSummary } from "./frontmatter/read.ts";
import { FRONTMATTER_KEYS } from "./frontmatter/shared.ts";
import { ANY_SIGNER, putBackStamps } from "./frontmatter/signed-stamps.ts";
import { touchRecord } from "./frontmatter/touch.ts";
import { TRUST_TIERS } from "./frontmatter/types.ts";
import { type MergedFile, mergeFile } from "./git.ts";
import { decodePath } from "./markdown.ts";
import { readStubTarget } from "./mv-stub.ts";
import { describeError, type Output, toTerminalLine } from "./output.ts";
import { currentTimestamp } from "./records.ts";
import { isTrivialRecordEdit } from "./trivial-edit.ts";
import { readBody } from "./trust-events.ts";
import { readPackageVersion } from "./version.ts";

/**
 * Why the merged record was re-stamped, written as `x-okf-restamp-reason`,
 * which `okf check` quotes to whoever signs it off.
 */
export const MERGE_REASON =
  "a merge combined two versions, so no sign-off covers the merged text";

/** A stamp merge's record, and whether it was re-stamped. */
type MergedStamps = {
  /** Whether it was re-stamped as changed. @example true */
  isRestamped: boolean;

  /** The merged record. @example `"---\ntype: Decision\n…"` */
  text: string;
};

/** The three versions of the file, as git passed them. */
type MergeInputs = {
  /** The common ancestor's bytes. @example `Buffer.from("---\n…")` */
  base: Buffer;

  /** The current side's bytes. @example `Buffer.from("---\n…")` */
  ours: Buffer;

  /** The other side's bytes. @example `Buffer.from("---\n…")` */
  theirs: Buffer;
};

/** What the merge steps share: the versions, and how git labels markers. */
type MergeParams = {
  /** Where git ran the driver, for the repo's config. @example "/repo" */
  cwd: string;

  /** The three versions. @example `{ base: Buffer.from("---\n…"), … }` */
  inputs: MergeInputs;

  /** The labels after the conflict markers. @example `{ base: "base", … }` */
  labels: MergeDriverOptions["labels"];

  /** How long each conflict marker is. @example 7 */
  markerSize: number;
};

/** What the driver writes over the current side's file, and says about it. */
type MergePlan = {
  /**
   * The exit code: `0` for a clean merge, `1` for one a person finishes.
   *
   * @example 0
   */
  code: ExitCode;

  /**
   * The note it prints, if any.
   *
   * @example "Left conflict markers in docs/a.md: …"
   */
  note: string | undefined;

  /**
   * The bytes to write.
   *
   * @example `Buffer.from("---\n…")`
   */
  text: Buffer;
};

/**
 * Run `okf merge-driver`: write the merge of the three versions over the
 * current side's file, git's `%A`.
 *
 * - Exits `0` for a clean merge, re-stamped as changed when it needs a new
 *   sign-off, and `1` when it left conflict markers, found a stub on one
 *   side, or couldn't merge at all, which git reads as a conflict too.
 */
export function runMergeDriver(params: {
  /** Where git ran the driver, which its paths are from. @example "/repo" */
  cwd: string;

  /**
   * The files and labels git passed.
   *
   * @example `{ basePath: ".merge_file_a1b2c3", … }`
   */
  options: MergeDriverOptions;

  /** Where it prints. @example `createOutput("okf")` */
  output: Output;
}): ExitCode {
  const { cwd, options, output } = params;
  const { labels, markerSize, recordPath } = options;
  const name = toTerminalLine(recordPath);
  const basePath = path.resolve(cwd, options.basePath);
  const oursPath = path.resolve(cwd, options.oursPath);
  const theirsPath = path.resolve(cwd, options.theirsPath);
  let inputs: MergeInputs;

  try {
    inputs = {
      base: readFileSync(basePath),
      ours: readFileSync(oursPath),
      theirs: readFileSync(theirsPath),
    };
  } catch (error) {
    output.error(`Couldn't read ${name}'s versions: ${describeError(error)}`);

    return EXIT_CODES.failure;
  }

  const merged = mergeFile({
    basePath,
    cwd,
    labels,
    markerSize,
    oursPath,
    theirsPath,
  });

  if (!merged.isOk) {
    output.error(`Couldn't merge ${name}: ${merged.reason}`);

    return EXIT_CODES.failure;
  }

  const plan = planMerge({
    merge: { cwd, inputs, labels, markerSize },
    merged: merged.value,
    name,
  });

  try {
    writeFileSync(oursPath, plan.text);
  } catch (error) {
    output.error(`Couldn't write ${name}'s merge: ${describeError(error)}`);

    return EXIT_CODES.failure;
  }

  if (plan.note !== undefined) {
    output.error(plan.note);
  }

  return plan.code;
}

/**
 * Find where the record went when exactly one side moved it and left a stub
 * here; when both did, git merges the two stubs like any file.
 *
 * @returns the stub's `superseded_by`, or `undefined` for any other merge.
 */
function findStubbedMove(inputs: MergeInputs): string | undefined {
  const base = inputs.base.toString("utf8");
  const [ours, theirs] = [inputs.ours, inputs.theirs].map((side) =>
    readNewStub({ base, side: side.toString("utf8") })
  );

  return ours === undefined || theirs === undefined
    ? (ours ?? theirs)
    : undefined;
}

/**
 * Whether a record holds a `verified` event, by anyone and however old; one
 * without both a `by` and an `at` doesn't count, since OKF v0.3 §5.2 has
 * readers ignore it.
 */
function hasSignOff(text: string): boolean {
  const count = readRecordSummary({ text, verifiedBy: ANY_SIGNER })
    ?.verifications?.length;

  return count !== undefined && count > 0;
}

/**
 * Mask one version's stamps, refusing bytes that aren't UTF-8 text, so a
 * file that isn't text is never rewritten.
 */
function maskVersion(params: {
  /** The version's bytes. @example `Buffer.from("---\n…")` */
  bytes: Buffer;

  /** The placeholders' token. @example "okf-merge-3f2a" */
  token: string;
}): MaskedRecord {
  const { bytes, token } = params;

  // Git passes an empty ancestor for a file both sides added.
  if (bytes.length === 0) {
    return { isOk: true, stamps: new Map(), text: "" };
  }

  return isUtf8(bytes)
    ? maskStamps({ text: bytes.toString("utf8"), token })
    : { isOk: false, reason: "a version isn't UTF-8 text" };
}

/**
 * Merge three versions with `git merge-file`, from files in a scratch
 * folder it removes again.
 */
function mergeInScratch(params: MergeParams): Outcome<MergedFile> {
  const { cwd, inputs, labels, markerSize } = params;
  const scratch = mkdtempSync(path.join(tmpdir(), "okf-merge-"));

  try {
    const basePath = path.join(scratch, "base");
    const oursPath = path.join(scratch, "ours");
    const theirsPath = path.join(scratch, "theirs");

    writeFileSync(basePath, inputs.base);
    writeFileSync(oursPath, inputs.ours);
    writeFileSync(theirsPath, inputs.theirs);

    return mergeFile({
      basePath,
      cwd,
      labels,
      markerSize,
      oursPath,
      theirsPath,
    });
  } finally {
    rmSync(scratch, { force: true, recursive: true });
  }
}

/**
 * Merge the three versions with their stamps masked, then put the stamps
 * back, the current side's first, merge the `verified` events three ways,
 * and re-stamp the record.
 *
 * - When both sides hold the merged text, up to a trivial edit, and the same
 *   `generated`, such as two sign-offs of the same text, it keeps the
 *   stamps, both sides' `verified` events included, since a sign-off on
 *   either side covers that text, and takes `status` from the side that
 *   signed it off, or from a side that's a `draft` once the sides revoked
 *   every sign-off that held it.
 *
 * @returns the merged record, or why only git's own merge will do.
 */
function mergeStamps(params: MergeParams): Outcome<MergedStamps> {
  const { inputs } = params;
  const token = `okf-merge-${randomUUID()}`;
  const base = maskVersion({ bytes: inputs.base, token });
  const ours = maskVersion({ bytes: inputs.ours, token });
  const theirs = maskVersion({ bytes: inputs.theirs, token });

  if (!base.isOk || !ours.isOk || !theirs.isOk) {
    const reasons = [base, ours, theirs].flatMap((masked) =>
      masked.isOk ? [] : [masked.reason]
    );

    return {
      isOk: false,
      reason: `it can't be read as a record, since ${[...new Set(reasons)].join("; ")}`,
    };
  }

  // With nothing masked, a second merge would only repeat the first.
  if (base.stamps.size + ours.stamps.size + theirs.stamps.size === 0) {
    return { isOk: false, reason: "it holds no sign-off stamps" };
  }

  const merged = mergeInScratch({
    ...params,
    inputs: {
      base: Buffer.from(base.text, "utf8"),
      ours: Buffer.from(ours.text, "utf8"),
      theirs: Buffer.from(theirs.text, "utf8"),
    },
  });

  if (!merged.isOk) {
    return merged;
  }

  if (merged.value.conflicts > 0) {
    return { isOk: false, reason: "more than its sign-off stamps conflict" };
  }

  const mergedText = merged.value.merged.toString("utf8");
  const generated = FRONTMATTER_KEYS.generated;
  const ourGenerated = ours.stamps.get(generated)?.text;
  const theirGenerated = theirs.stamps.get(generated)?.text;

  // A stamp quoted on one side only still names the same writer and time.
  const isCovered =
    ourGenerated !== undefined &&
    theirGenerated !== undefined &&
    isSameMeaning({ left: ourGenerated, right: theirGenerated }) &&
    [ours.text, theirs.text].every((side) =>
      isTrivialRecordEdit({ after: mergedText, before: side })
    );

  const stamped = putBackStamps({
    base: { stamps: base.stamps, text: inputs.base.toString("utf8") },
    isCovered,
    ours: { stamps: ours.stamps, text: inputs.ours.toString("utf8") },
    text: mergedText,
    theirs: { stamps: theirs.stamps, text: inputs.theirs.toString("utf8") },
    token,
  });

  if (!stamped.isOk) {
    return stamped;
  }

  if (isCovered) {
    return { isOk: true, value: { isRestamped: false, text: stamped.value } };
  }

  const restamped = restamp(stamped.value);

  return restamped.isOk
    ? { isOk: true, value: { isRestamped: true, text: restamped.value } }
    : restamped;
}

/**
 * Keep git's clean merge, but re-stamp it when it differs from both sides
 * beyond their stamps and a trivial edit, and a sign-off in it still reads
 * as current, since neither side signed off the merged text.
 */
function planCleanMerge(params: {
  /** The three versions. @example `{ base: Buffer.from("---\n…"), … }` */
  inputs: MergeInputs;

  /** Git's clean merge. @example `{ conflicts: 0, … }` */
  merged: MergedFile;

  /** The path, as a note names it. @example "docs/decisions/a.md" */
  name: string;
}): MergePlan {
  const { inputs, merged, name } = params;
  const kept: MergePlan = {
    code: EXIT_CODES.ok,
    note: undefined,
    text: merged.merged,
  };

  if (
    merged.merged.equals(inputs.ours) ||
    merged.merged.equals(inputs.theirs) ||
    !isUtf8(merged.merged)
  ) {
    return kept;
  }

  const text = merged.merged.toString("utf8");
  const token = `okf-merge-${randomUUID()}`;
  const masked = maskVersion({ bytes: merged.merged, token });
  const isCovered =
    masked.isOk &&
    [inputs.ours, inputs.theirs].every((bytes) => {
      const side = maskVersion({ bytes, token });

      return (
        side.isOk &&
        isTrivialRecordEdit({ after: masked.text, before: side.text })
      );
    });
  const summary = readRecordSummary({ text, verifiedBy: ANY_SIGNER });

  /*
   * Apart from the stamps and a trivial edit, both sides hold the merge's
   * text, so either side's sign-off holds.
   *
   * - Such as two sign-offs renewed on lines apart, or a link repaired beside
   *   a sign-off.
   */
  if (isCovered) {
    return kept;
  }

  // A sign-off still current, by OKF v0.3's trust tier, would read as
  // covering the merged text, which neither side signed off.
  if (
    summary === undefined ||
    getTrustTier(summary) === TRUST_TIERS.unverified
  ) {
    return kept;
  }

  const restamped = restamp(text);

  return restamped.isOk
    ? {
        code: EXIT_CODES.ok,
        note: `Merged ${name}, combining both sides' edits under a sign-off of neither, and re-stamped it as changed; sign it off again.`,
        text: Buffer.from(restamped.value, "utf8"),
      }
    : {
        // A clean exit would let git commit a sign-off over text no one
        // reviewed, so it stops the merge for a person.
        ...kept,
        code: EXIT_CODES.failure,
        note: `Kept git's merge of ${name}, which no sign-off covers, since ${toTerminalLine(restamped.reason)}; re-stamp it with okf touch.`,
      };
}

/**
 * Plan what to write: git's clean merge, re-stamped when it needs a new
 * sign-off, or on a conflict, the stamp merge or git's markers.
 *
 * - A stub on one side exits `1` whichever git's merge is, and a clean one
 *   has no markers, so its note never says it left any.
 *
 * - Anything thrown while planning, such as a scratch folder that can't be
 *   made, keeps git's merge, so git's own result is never lost, and exits
 *   `1`, since a clean merge it couldn't judge may need a new sign-off.
 */
function planMerge(params: {
  /** The merge steps' inputs. @example `{ cwd: "/repo", … }` */
  merge: MergeParams;

  /** Git's merge of the three versions. @example `{ conflicts: 0, … }` */
  merged: MergedFile;

  /** The path, as a note names it. @example "docs/decisions/a.md" */
  name: string;
}): MergePlan {
  const { merge, merged, name } = params;

  try {
    const target = findStubbedMove(merge.inputs);

    if (target !== undefined) {
      return {
        code: EXIT_CODES.failure,
        note: `Stopped the merge of ${name}: one side moved the record to ${toTerminalLine(decodePath(target))} in its bundle, and left a stub here. Keep the stub, and make the other side's change at the new path.`,
        text: merged.merged,
      };
    }

    return merged.conflicts === 0
      ? planCleanMerge({ inputs: merge.inputs, merged, name })
      : planStampMerge({ merge, merged, name });
  } catch (error) {
    return {
      code: EXIT_CODES.failure,
      note: `Kept git's merge of ${name}, since ${toTerminalLine(describeError(error))}.`,
      text: merged.merged,
    };
  }
}

/**
 * Merge a conflict whose only lines are sign-off stamps, or keep git's
 * markers, saying why.
 */
function planStampMerge(params: {
  /** The merge steps' inputs. @example `{ cwd: "/repo", … }` */
  merge: MergeParams;

  /** Git's merge, with markers. @example `{ conflicts: 1, … }` */
  merged: MergedFile;

  /** The path, as a note names it. @example "docs/decisions/a.md" */
  name: string;
}): MergePlan {
  const { merge, merged, name } = params;
  const stamped = mergeStamps(merge);

  if (!stamped.isOk) {
    return {
      code: EXIT_CODES.failure,
      note: `Left conflict markers in ${name}: ${toTerminalLine(stamped.reason)}.`,
      text: merged.merged,
    };
  }

  const { isRestamped, text } = stamped.value;
  const lead = `Merged ${name}, whose only conflict was its sign-off stamps`;
  let note = `${lead}. Both sides hold the same text, and the merged record has no sign-off.`;

  if (isRestamped) {
    note = `${lead}, and re-stamped it as changed; sign it off again.`;
  } else if (hasSignOff(text)) {
    note = `${lead}, keeping both sides' sign-offs, since both sides hold the same text.`;
  }

  return { code: EXIT_CODES.ok, note, text: Buffer.from(text, "utf8") };
}

/**
 * Read where a side's stub says the record went, when that side put the stub
 * in the record's place.
 *
 * - A record retired in place, with no body of its own, reads as a stub too,
 *   so one whose `description` is still the ancestor's isn't one, and
 *   neither is a stub the ancestor already was.
 */
function readNewStub(params: {
  /** The common ancestor's text. @example `"---\ntype: Decision\n---\n"` */
  base: string;

  /** The side's text. @example `"---\nstatus: deprecated\n---\n"` */
  side: string;
}): string | undefined {
  const { base, side } = params;
  const describe = (text: string): string | undefined =>
    readRecordSummary({ text, verifiedBy: ANY_SIGNER })?.description;

  return readBody(base).trim() === "" && describe(base) === describe(side)
    ? undefined
    : readStubTarget(side);
}

/**
 * Re-stamp a merged record as `okf touch --draft` would, with a reason, as
 * `okf-tools/<version>`, from the clock.
 */
function restamp(text: string): Outcome<string> {
  const touched = touchRecord({
    at: currentTimestamp(),
    by: `okf-tools/${readPackageVersion()}`,
    reason: MERGE_REASON,
    shouldDraft: true,
    text,
  });

  return touched.isOk
    ? { isOk: true, value: touched.text }
    : {
        isOk: false,
        reason: `the merge can't be re-stamped, since ${touched.reason}`,
      };
}
