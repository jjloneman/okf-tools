/*
 * The house rules `okf check` runs when a repo turns them on in
 * `okf.rules`: conventions OKF leaves open that a repo would otherwise
 * enforce by hand, such as tags in one vocabulary, or an index that matches
 * its records.
 *
 * - Every one is off until named, at `warn` or `error`, so a bundle the
 *   spec calls conformant never fails on a convention it didn't choose.
 *
 * - Their codes start with `H`, a range upstream's `validate.py` doesn't use.
 *   A convention upstream checks, such as a footnote with no `sources` id,
 *   is a spec rule instead, so the two tools never report it twice.
 *
 * - The index rules judge an index against what `okf index` would write, so
 *   running it clears every one.
 */
import { isSeq } from "yaml";

import type {
  BundleHit,
  CheckedBundle,
  CheckRule,
  RuleHit,
} from "./check-engine.ts";
import type { CheckSeverity } from "./check-report.ts";
import type { IndexLister } from "./index-nearest.ts";

import { type CheckedFile, readNodeLine } from "./check-file.ts";
import { orderKeyNames } from "./frontmatter/format-keys.ts";
import { readRecordSummary } from "./frontmatter/read.ts";
import { readString, readTimestamp } from "./frontmatter/values.ts";
import {
  HOUSE_RULE_NAMES,
  type HouseLevel,
  type HouseRuleName,
  type HouseRules,
} from "./house-rules-config.ts";
import { NO_SIGNER } from "./index-command.ts";
import {
  findIndexDrift,
  type IndexDrift,
  type IndexRecord,
} from "./index-sync.ts";
import { checkIssueLinks } from "./issue-links.ts";
import {
  isConceptFile,
  type ParsedFile,
  readFootnotes,
  readParsed,
  readProseLines,
  readSourceIds,
  withConcept,
} from "./spec-readers.ts";

/** A tag or source `id` as written: its node, for the line, and its text. */
type TagItem = {
  /**
   * The item's node.
   *
   * @example `tags.items[0]`
   */
  node: unknown;

  /**
   * Its text, or `undefined` when it isn't a single value.
   *
   * @example "checks"
   */
  value: string | undefined;
};

/** The severity each level reports at. */
const LEVEL_SEVERITIES: Readonly<Record<HouseLevel, CheckSeverity>> = {
  error: "error",
  warn: "warning",
};

/** A tag in kebab-case: lower-case words of letters and digits. */
const KEBAB_CASE = /^[\da-z]+(?:-[\da-z]+)*$/u;

/** A wikilink, which OKF doesn't read as a link (§6.1). */
const WIKILINK = /\[\[[^\n\]]+\]\]/gu;

/** Every house rule, by name: its code, and what it checks once on. */
const HOUSE_RULES: {
  readonly [Name in HouseRuleName]: {
    /**
     * Builds the rule's checks from the repo's setting for it, and the rule
     * for which index lists a path, which the index rules judge by.
     *
     * @example `({ setting }) => ({ checkFile: … })`
     */
    build: (params: {
      /**
       * Find the index that lists a path, as `okf index` does.
       *
       * @example `(filePath) => "docs/index.md"`
       */
      findIndex: IndexLister;

      /** The repo's setting for the rule. @example "warn" */
      setting: NonNullable<HouseRules[Name]>;
    }) => Pick<CheckRule, "checkBundle" | "checkFile">;

    /** The code `okf check` reports its findings under. @example "H002" */
    code: string;
  };
} = {
  "index-entry-missing": {
    build: ({ findIndex }) => ({
      checkBundle: (bundle) =>
        checkIndexes({ bundle, findIndex, kind: "missing" }),
    }),
    code: "H007",
  },
  "index-entry-order": {
    build: ({ findIndex }) => ({
      checkBundle: (bundle) =>
        checkIndexes({ bundle, findIndex, kind: "order" }),
    }),
    code: "H009",
  },
  "index-entry-stale": {
    build: ({ findIndex }) => ({
      checkBundle: (bundle) =>
        checkIndexes({ bundle, findIndex, kind: "stale" }),
    }),
    code: "H008",
  },
  "issue-links": {
    build: ({ setting: { url } }) => ({
      checkFile: (file) =>
        isConceptFile(file) ? checkIssueLinks({ file, url }) : [],
    }),
    code: "H014",
  },
  "key-order": {
    build: ({ setting: { order } }) => ({
      checkFile: (file) =>
        withConcept(file, (parsed) => checkKeyOrder({ order, parsed })),
    }),
    code: "H012",
  },
  "source-uncited": {
    build: () => ({
      checkFile: (file) =>
        withConcept(file, (parsed) => {
          const cited = new Set(
            readFootnotes(file)
              .filter(({ isDefinition }) => !isDefinition)
              .map(({ label }) => label)
          );

          return readSourceIds(parsed).flatMap(({ id, node }) =>
            cited.has(id)
              ? []
              : [
                  {
                    line: readNodeLine({ file, node }),
                    message: `no footnote cites the source "${id}"; add [^${id}] after the claim it supports`,
                  },
                ]
          );
        }),
    }),
    code: "H010",
  },
  "sources-sorted": {
    build: () => ({
      checkFile: (file) =>
        withConcept(file, (parsed) =>
          findUnsorted({
            file,
            items: readSourceIds(parsed).map(({ id, node }) => ({
              node,
              value: id,
            })),
            what: "sources aren't sorted by `id`",
          })
        ),
    }),
    code: "H013",
  },
  "tags-count": {
    build: ({ setting: { max, min } }) => {
      return {
        checkFile: (file) =>
          withConcept(file, (parsed) => {
            const count = readTags(parsed).filter(
              ({ value }) => value !== undefined
            ).length;

            return count >= min && count <= max
              ? []
              : [
                  {
                    line: readNodeLine({ file, node: parsed.get("tags") }),
                    message: `the record has ${String(count)} tags; give it ${String(min)} to ${String(max)}`,
                  },
                ];
          }),
      };
    },
    code: "H006",
  },
  "tags-kebab-case": {
    build: () => ({
      checkFile: (file) =>
        withConcept(file, (parsed) =>
          readTags(parsed).flatMap(({ node, value }) =>
            value === undefined || KEBAB_CASE.test(value)
              ? []
              : [
                  {
                    line: readNodeLine({ file, node }),
                    message: `tag "${value}" isn't kebab-case, such as "open-knowledge"`,
                  },
                ]
          )
        ),
    }),
    code: "H003",
  },
  "tags-layout": {
    build: ({ setting: { layout } }) => {
      return {
        checkFile: (file) =>
          withConcept(file, (parsed) => {
            const tags = parsed.get("tags");

            return isSeq(tags) &&
              tags.items.length > 0 &&
              layout !== "any" &&
              (layout === "block") === (tags.flow === true)
              ? [
                  {
                    line: readNodeLine({ file, node: tags }),
                    message:
                      layout === "block"
                        ? "write tags as a block list, one `- tag` line each"
                        : "write tags as a flow list, such as `[a, b]`",
                  },
                ]
              : [];
          }),
      };
    },
    code: "H005",
  },
  "tags-required": {
    build: () => ({
      checkFile: (file) =>
        withConcept(file, (parsed) =>
          readTags(parsed).every(({ value }) => value === undefined)
            ? [
                {
                  line: readNodeLine({ file, node: parsed.get("tags") }),
                  message: "the record has no tags",
                },
              ]
            : []
        ),
    }),
    code: "H001",
  },
  "tags-sorted": {
    build: () => ({
      checkFile: (file) =>
        withConcept(file, (parsed) =>
          findUnsorted({
            file,
            items: readTags(parsed),
            what: "tags aren't sorted",
          })
        ),
    }),
    code: "H002",
  },
  "tags-vocabulary": {
    build: ({ setting }) => {
      const vocabulary = new Set(setting.tags);

      return {
        checkFile: (file) =>
          withConcept(file, (parsed) =>
            readTags(parsed).flatMap(({ node, value }) =>
              value === undefined || vocabulary.has(value)
                ? []
                : [
                    {
                      line: readNodeLine({ file, node }),
                      message: `tag "${value}" isn't in the vocabulary \`okf.rules\` lists`,
                    },
                  ]
            )
          ),
      };
    },
    code: "H004",
  },
  wikilink: {
    build: () => ({
      checkFile: (file) =>
        isConceptFile(file)
          ? readProseLines(file).flatMap(({ content, line }) =>
              [...content.matchAll(WIKILINK)].map(([wikilink]) => ({
                line,
                message: `${wikilink} isn't a link in OKF; write [text](path) (§6.1)`,
              }))
            )
          : [],
    }),
    code: "H011",
  },
};

/** Build the house rules a repo turned on, at its levels, in code order. */
export function buildHouseRules(params: {
  /**
   * Find the index that lists a path, as `okf index` does, for the index
   * rules.
   *
   * @example `readBundles(…).value.findIndex`
   */
  findIndex: IndexLister;

  /** The house rules the repo turned on. @example `{ "tags-sorted": "warn" }` */
  rules: HouseRules;
}): CheckRule[] {
  return HOUSE_RULE_NAMES.flatMap((name) =>
    buildHouseRule({ ...params, name })
  ).sort((left, right) => (left.code < right.code ? -1 : 1));
}

/**
 * Judge each index in a bundle as the index rules do: where it differs from
 * what `okf index` would write, or why `okf index` can't read it.
 *
 * - `okf check --fix` reads it too, so it syncs the very index a finding
 *   judged.
 */
export function judgeIndexes(params: {
  /**
   * The bundle whose indexes are judged.
   *
   * @example `{ bundleDir: "docs/decisions", files: […] }`
   */
  bundle: CheckedBundle;

  /**
   * Find the index that lists a path, as `okf index` does.
   *
   * @example `(filePath) => "docs/decisions/index.md"`
   */
  findIndex: IndexLister;
}): {
  /**
   * Where the index differs from what `okf index` would write, or why it
   * can't be judged.
   *
   * @example `{ drift: [], isOk: true }`
   */
  found: ReturnType<typeof findIndexDrift>;

  /** The index's path from the repo root. @example "kb/index.md" */
  indexPath: string;
}[] {
  const { bundle, findIndex } = params;
  const records = bundle.files.flatMap((file) => readIndexRecord(file));

  return bundle.files
    .filter((file) => file.kind === "index")
    .map((index) => ({
      found: findIndexDrift({
        bundleDirs: [bundle.bundleDir],
        doesExist: index.doesExist,
        findIndex,
        indexPath: index.filePath,
        records,
        text: index.text,
      }),
      indexPath: index.filePath,
    }));
}

/** Build one house rule when the repo turned it on. */
function buildHouseRule<Name extends HouseRuleName>(params: {
  /**
   * Find the index that lists a path, for the index rules.
   *
   * @example `(filePath) => "docs/index.md"`
   */
  findIndex: IndexLister;

  /** The rule's name. @example "tags-sorted" */
  name: Name;

  /**
   * The repo's settings, narrowed to this rule.
   *
   * @example `{ "tags-sorted": "warn" }`
   */
  rules: Pick<HouseRules, Name>;
}): CheckRule[] {
  const { findIndex, name, rules } = params;
  const setting: HouseRules[Name] = rules[name];

  if (setting === undefined) {
    return [];
  }

  const { build, code } = HOUSE_RULES[name];
  const level = typeof setting === "string" ? setting : setting.level;

  return [
    {
      ...build({ findIndex, setting }),
      code,
      name,
      severity: LEVEL_SEVERITIES[level],
    },
  ];
}

/**
 * Report where each index in a bundle differs from what `okf index` would
 * write, in one way: a missing record on the record, a line on the index.
 */
function checkIndexes(params: {
  /**
   * The bundle whose indexes are judged.
   *
   * @example `{ bundleDir: "docs/decisions", files: […] }`
   */
  bundle: CheckedBundle;

  /**
   * Find the index that lists a path, as `okf index` does.
   *
   * @example `(filePath) => "docs/decisions/index.md"`
   */
  findIndex: IndexLister;

  /** The kind of drift this rule reports. @example "missing" */
  kind: IndexDrift["kind"];
}): BundleHit[] {
  const { kind } = params;

  return judgeIndexes(params).flatMap(({ found, indexPath }) => {
    // Every index rule says so, since each alone would otherwise pass it.
    if (!found.isOk) {
      return [
        {
          line: 1,
          message: `can't judge ${indexPath} against its records, since okf index can't read it: it ${found.problem}`,
          path: indexPath,
        },
      ];
    }

    return found.drift
      .filter((drift) => drift.kind === kind)
      .map((drift) => describeDrift({ drift, indexPath }));
  });
}

/**
 * Report the first top-level key out of the order `key-order` lists: the key
 * that belongs where another sits.
 */
function checkKeyOrder(params: {
  /** The keys, in the order they belong. @example ["type", "title"] */
  order: readonly string[];

  /** The record, parsed. @example `{ file, get: (key) => …, … }` */
  parsed: ParsedFile;
}): RuleHit[] {
  const { order, parsed } = params;
  const keys = parsed.keys.map((key) => ({ key, name: readString(key) }));
  const names = keys.flatMap(({ name }) => (name === undefined ? [] : [name]));

  // A key that isn't a single value can't be ordered by name.
  if (names.length < keys.length) {
    return [];
  }

  const wanted = orderKeyNames({ keyOrder: order, names });
  const index = wanted.findIndex((name, at) => name !== names[at]);
  const misplaced = wanted[index];
  const displaced = names[index];

  return misplaced === undefined || displaced === undefined
    ? []
    : [
        {
          line: readNodeLine({
            file: parsed.file,
            node: keys[names.indexOf(misplaced)]?.key,
          }),
          message: `\`${misplaced}\` belongs before \`${displaced}\`, as key-order lists the keys`,
        },
      ];
}

/**
 * Say how an index differs, on the record, since a change to the record is
 * what usually puts its line out of date, and `--changed` reports only on
 * the files a branch changed.
 */
function describeDrift(params: {
  /**
   * Where the index differs from its record.
   *
   * @example `{ kind: "stale", line: 7, recordPath: "kb/a.md" }`
   */
  drift: IndexDrift;

  /** The index's path from the repo root. @example "kb/index.md" */
  indexPath: string;
}): BundleHit {
  const { drift, indexPath } = params;
  const where = `its line in ${indexPath}:${String(drift.line)}`;
  const messages: Record<IndexDrift["kind"], string> = {
    missing: `no line in ${indexPath} links to this record; run okf index`,
    order: `${where} sorts before the line above it, but okf index sorts by title, ignoring case; run okf index`,
    stale: `${where} differs from the record's title or description; run okf index`,
  };

  return { line: 1, message: messages[drift.kind], path: drift.recordPath };
}

/**
 * Report the first item that sorts before the one above it, by code unit,
 * passing over an item that isn't a single value.
 */
function findUnsorted(params: {
  /** The file the items are in. @example `readCheckedFile({ … })` */
  file: CheckedFile;

  /** The items to check, in file order. @example [] */
  items: readonly TagItem[];

  /** What the items are, for the finding's message. @example "tags" */
  what: string;
}): RuleHit[] {
  const { file, items, what } = params;
  let previous: string | undefined;

  for (const { node, value } of items) {
    if (value === undefined) {
      continue;
    }

    if (previous !== undefined && previous > value) {
      return [
        {
          line: readNodeLine({ file, node }),
          message: `${what}: "${value}" comes after "${previous}"`,
        },
      ];
    }

    previous = value;
  }

  return [];
}

/** Read a file as `okf index` lists it, or nothing for a non-record. */
function readIndexRecord(file: CheckedFile): IndexRecord[] {
  const summary =
    file.kind === "markdown" && readParsed(file) !== undefined
      ? readRecordSummary({ text: file.text, verifiedBy: NO_SIGNER })
      : undefined;

  return summary === undefined
    ? []
    : [
        {
          description: summary.description,
          path: file.filePath,

          // The index rules judge record lines only, never the tag index.
          tags: [],
          title: summary.title,
        },
      ];
}

/**
 * Read a record's tags as written, a single value as one tag (§11.2), or
 * none when `tags` is blank.
 */
function readTags(parsed: ParsedFile): TagItem[] {
  const tags = parsed.get("tags");

  if (isSeq(tags)) {
    return tags.items.map((item) => {
      const node = parsed.resolve(item);

      return { node, value: readTimestamp(node) };
    });
  }

  const value = readTimestamp(tags);

  return value === undefined ? [] : [{ node: tags, value }];
}
