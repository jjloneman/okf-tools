/*
 * Masks a record's sign-off stamps for the merge driver, so a three-way merge
 * of three masked records conflicts only where something else conflicts.
 *
 * - Each run of stamp fields on adjacent lines is replaced by one placeholder
 *   line, named for the field above the run, so git sees no change there
 *   even where one side added a stamp the other didn't, such as a sign-off's
 *   `verified` and a re-stamp's reason, both written after `generated`.
 *
 * - `status` is masked only while it's `draft` or `stable`, the values a
 *   sign-off and a re-stamp write, so any other status merges, or
 *   conflicts, like any other line.
 *
 * - `restoreStamps` puts every side's stamps back in the placeholders the
 *   merge kept, the current side's text first.
 *
 * - Nothing here touches the file system, git, or the clock.
 */

import { isMap, isScalar } from "yaml";

import { parseRecord } from "./fields.ts";
import { findLineEnd, LF, readLineStart } from "./position.ts";
import {
  FRONTMATTER_KEYS,
  type FrontmatterKey,
  isPlaced,
  readNodeEnd,
} from "./shared.ts";
import { applyEdits, type TextEdit } from "./text-edit.ts";
import { RECORD_STATUSES } from "./types.ts";
import { readString } from "./values.ts";

/** The fields a sign-off or a re-stamp rewrites, which are masked. */
const STAMP_KEYS: ReadonlySet<string> = new Set<FrontmatterKey>([
  FRONTMATTER_KEYS.generated,
  FRONTMATTER_KEYS.restampReason,
  FRONTMATTER_KEYS.status,
  FRONTMATTER_KEYS.verified,
]);

/** The `status` values a sign-off or a re-stamp writes, which are masked. */
const STAMP_STATUSES: ReadonlySet<string> = new Set([
  RECORD_STATUSES.draft,
  RECORD_STATUSES.stable,
]);

/** A record with its stamps masked, or why they can't be. */
export type MaskedRecord =
  | {
      /**
       * Whether the stamps were masked; `false` here.
       *
       * @example false
       */
      isOk: false;

      /**
       * Why not.
       *
       * @example "no frontmatter block"
       */
      reason: string;
    }
  | {
      /**
       * Whether the stamps were masked; `true` here.
       *
       * @example true
       */
      isOk: true;

      /**
       * Each masked field, by its key, in the order it's written.
       *
       * @example
       * ```ts
       * new Map([["status", { anchor: "title", text: "status: stable" }]])
       * ```
       */
      stamps: Stamps;

      /**
       * The record's text with each run of stamp fields replaced by its
       * placeholder line.
       *
       * @example `'---\ntitle: T\n# okf-merge-1 after "title"\n---\n'`
       */
      text: string;
    };

/** What `maskStamps` needs: the record, and the placeholders' token. */
export type MaskStampsParams = {
  /**
   * The record's text, frontmatter included.
   *
   * @example `"---\ntype: Decision\nstatus: stable\n---\n"`
   */
  text: string;

  /**
   * The text every placeholder line holds, which no side's text may hold.
   *
   * @example "okf-merge-3f2a"
   */
  token: string;
};

/** What `restoreStamps` needs: the merged text, and each side's stamps. */
export type RestoreStampsParams = {
  /**
   * The common ancestor's stamps, so a field one side took out stays out.
   *
   * @example
   * ```ts
   * new Map([["status", { anchor: "title", text: "status: draft" }]])
   * ```
   */
  base: Stamps;

  /**
   * The current side's stamps, whose text wins; `signed-stamps.ts` passes
   * the signed-off side's `status` here when a sign-off covers the merge,
   * or a `draft` side's once the sides revoked every one that held it.
   *
   * @example
   * ```ts
   * new Map([["status", { anchor: "title", text: "status: stable" }]])
   * ```
   */
  ours: Stamps;

  /**
   * The merged record, holding placeholder lines.
   *
   * @example `'---\ntitle: T\n# okf-merge-1 after "title"\n---\n'`
   */
  text: string;

  /**
   * The other side's stamps, for the fields the current side lacks.
   *
   * @example
   * ```ts
   * new Map([["verified", { anchor: "title", text: "verified: …" }]])
   * ```
   */
  theirs: Stamps;

  /**
   * The token the placeholders hold.
   *
   * @example "okf-merge-3f2a"
   */
  token: string;
};

/** One masked stamp field, and the placeholder it was masked by. */
export type Stamp = {
  /**
   * The key of the field above the stamp's run, which names its placeholder;
   * empty for a run at the top of the frontmatter.
   *
   * @example "title"
   */
  anchor: string;

  /**
   * The field's text as written, from the start of its key's line to the end
   * of its value's last line.
   *
   * @example "status: stable"
   */
  text: string;
};

/** A side's masked stamp fields, by key, in the order they're written. */
export type Stamps = ReadonlyMap<string, Stamp>;

/**
 * Replace each run of stamp fields in a record with its placeholder line,
 * `# <token> after "<anchor>"`, keeping every other byte.
 *
 * - It refuses what an edit refuses before it plans one: no frontmatter,
 *   YAML that isn't valid or whose meaning is ambiguous, and a lone carriage
 *   return; and frontmatter that isn't a block mapping, a stamp field that
 *   doesn't start its line, and a text that already holds the token.
 */
export function maskStamps(params: MaskStampsParams): MaskedRecord {
  const { text: recordText, token } = params;

  if (recordText.includes(token)) {
    return { isOk: false, reason: "the record holds the placeholder's token" };
  }

  const parsed = parseRecord(recordText);

  if (!parsed.isOk) {
    return parsed;
  }

  const { block, doc } = parsed;
  const { text } = block;
  const map = doc.contents;

  // Frontmatter of only comments, or nothing, holds no stamp to mask.
  if (map === null) {
    return { isOk: true, stamps: new Map(), text: recordText };
  }

  if (!isMap(map) || !isPlaced(map) || map.flow === true) {
    return { isOk: false, reason: "the frontmatter isn't a block mapping" };
  }

  const stamps = new Map<string, Stamp>();
  const edits: TextEdit[] = [];
  let previous = "";
  let run: (Pick<Stamp, "anchor"> & TextEdit) | undefined;

  for (const { key, value } of map.items) {
    const name = String(key);
    const above = previous;

    previous = name;

    if (!isScalar(key) || !isPlaced(key) || !isStampField({ name, value })) {
      run = undefined;
      continue;
    }

    const start = readLineStart({ index: key.range[0], text });

    // An anchor or a tag before the key would be masked with the value, so
    // the placeholder line wouldn't match the other sides'.
    if (text.slice(start, key.range[0]).trim() !== "") {
      return { isOk: false, reason: `\`${name}\` doesn't start its line` };
    }

    const end = findLineEnd({
      index: Math.max(readNodeEnd(key), readNodeEnd(value)),
      text,
    });

    // A run is broken by anything between two stamps, such as a comment,
    // and named for the field above it, stamp or not, so no two share one.
    if (run !== undefined && /^\r?\n$/u.test(text.slice(run.end, start))) {
      run.end = end;
    } else {
      run = {
        anchor: above,
        end,
        start,
        text: formatPlaceholder({ anchor: above, token }),
      };

      edits.push(run);
    }

    stamps.set(name, { anchor: run.anchor, text: text.slice(start, end) });
  }

  return {
    isOk: true,
    stamps,
    text: [
      recordText.slice(0, block.start),
      applyEdits({ edits, text }),
      recordText.slice(block.end),
    ].join(""),
  };
}

/**
 * Put both sides' stamps back in a merged record, in place of its
 * placeholder lines.
 *
 * - Each field either side has goes back, with the current side's text when
 *   it has the field, unless the ancestor had it and one side took it out,
 *   as a sign-off takes out a re-stamp's reason.
 *
 * - `verified` always goes back when either side has it, since a side that
 *   took it out took out only the events it held, which `mergeVerified`
 *   then takes out of it, event by event.
 *
 * - A field goes in the placeholder the current side wrote it under, else
 *   the one the other side did, else the first the merge kept, such as when
 *   one side added a field above the run, which renames its placeholder.
 *
 * - A placeholder no field goes in is taken out, with its line.
 *
 * @returns the record, or `undefined` when the merge kept no placeholder
 * for a field to go in.
 */
export function restoreStamps(params: RestoreStampsParams): string | undefined {
  const { base, ours, text, theirs, token } = params;
  const prefix = `# ${token} after `;
  const lines = text.split(LF);
  const kept = lines
    .map((line) => line.replace(/\r$/u, ""))
    .filter((line) => line.startsWith(prefix));
  const placed = new Map<string, readonly [string, string]>();

  for (const [name, stamp] of [...ours, ...theirs]) {
    const isTakenOut =
      name !== FRONTMATTER_KEYS.verified &&
      base.has(name) &&
      !(ours.has(name) && theirs.has(name));

    if (placed.has(name) || isTakenOut) {
      continue;
    }

    const placeholder =
      [ours.get(name), theirs.get(name)]
        .flatMap((side) =>
          side === undefined
            ? []
            : [formatPlaceholder({ anchor: side.anchor, token })]
        )
        .find((line) => kept.includes(line)) ?? kept[0];

    if (placeholder === undefined) {
      return undefined;
    }

    placed.set(name, [placeholder, stamp.text]);
  }

  return lines
    .flatMap((line) => {
      const bare = line.replace(/\r$/u, "");

      if (!bare.startsWith(prefix)) {
        return [line];
      }

      const lineEnd = line.slice(bare.length);

      return [...placed.values()]
        .filter(([placeholder]) => placeholder === bare)
        .map(([, stamp]) => `${stamp}${lineEnd}`);
    })
    .join(LF);
}

/** Write a run's placeholder line, without its line break. */
function formatPlaceholder(params: {
  /** The key of the field above the run. @example "title" */
  anchor: string;

  /** The token every placeholder holds. @example "okf-merge-3f2a" */
  token: string;
}): string {
  return `# ${params.token} after ${JSON.stringify(params.anchor)}`;
}

/** Whether a top-level field is a stamp `maskStamps` masks. */
function isStampField(params: {
  /** The field's key, as text. @example "status" */
  name: string;

  /** The field's value. @example `new Scalar("stable")` */
  value: unknown;
}): boolean {
  const { name, value } = params;

  return (
    STAMP_KEYS.has(name) &&
    (name !== FRONTMATTER_KEYS.status ||
      STAMP_STATUSES.has(readString(value) ?? ""))
  );
}
