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
 * - The index rules, in `house-rules-index.ts`, judge an index against what
 *   `okf index` would write, so running it clears every one.
 */

import { isSeq } from "yaml";

import type { CheckRule, RuleHit } from "./check-engine.ts";
import type { CheckSeverity } from "./check-report.ts";
import type { IndexLister } from "./index-nearest.ts";

import { type CheckedFile, readNodeLine } from "./check-file.ts";
import { orderKeyNames } from "./frontmatter/format-keys.ts";
import {
  findUnquoted,
  type QuoteTargets,
} from "./frontmatter/format-quotes.ts";
import { readString, readTimestamp } from "./frontmatter/values.ts";
import {
  HOUSE_RULE_NAMES,
  type HouseLevel,
  type HouseRuleName,
  type HouseRules,
} from "./house-rules-config.ts";
import { checkIndexes } from "./house-rules-index.ts";
import { checkIssueLinks } from "./issue-links.ts";
import { findUnsortedDefinition } from "./link-definitions.ts";
import {
  isConceptFile,
  type ParsedFile,
  readFootnotes,
  readProseLines,
  readSourceIds,
  withConcept,
} from "./spec-readers.ts";
import { checkUnsigned } from "./unsigned-record.ts";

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
     * Builds the rule's checks from the repo's setting for it, which index
     * lists a path, which the index rules judge by, and the signers, which
     * `unsigned-not-draft` judges by.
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

      /** Every actor whose sign-off counts. @example ["human:jjloneman"] */
      signers: readonly string[];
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
  "link-definitions-sorted": {
    build: () => ({
      checkFile: (file) => {
        const found = isConceptFile(file)
          ? findUnsortedDefinition(file.text)
          : undefined;

        return found === undefined
          ? []
          : [
              {
                line: found.line,
                message: `the link definitions ending the body aren't sorted by label: [${found.label}] comes after [${found.previous}]`,
              },
            ];
      },
    }),
    code: "H017",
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
                      message: `tag "${value}" isn't in the vocabulary \`rules\` in the okf config lists`,
                    },
                  ]
            )
          ),
      };
    },
    code: "H004",
  },
  "text-quoted": {
    build: () => ({
      checkFile: (file) =>
        checkQuoted({ file, shouldQuoteText: true, shouldQuoteTrust: false }),
    }),
    code: "H015",
  },
  "trust-quoted": {
    build: () => ({
      checkFile: (file) =>
        checkQuoted({ file, shouldQuoteText: false, shouldQuoteTrust: true }),
    }),
    code: "H016",
  },
  "unsigned-not-draft": {
    build: ({ signers }) => ({
      checkFile: (file) => checkUnsigned({ file, signers }),
    }),
    code: "H018",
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

  /**
   * The house rules the repo turned on.
   *
   * @example `{ "tags-sorted": "warn" }`
   */
  rules: HouseRules;

  /**
   * Every actor whose sign-off counts for the repo, for
   * `unsigned-not-draft`, which finds nothing with none.
   *
   * @example ["human:jjloneman"]
   */
  signers: readonly string[];
}): CheckRule[] {
  return HOUSE_RULE_NAMES.flatMap((name) =>
    buildHouseRule({ ...params, name })
  ).sort((left, right) => (left.code < right.code ? -1 : 1));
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

  /** Every actor whose sign-off counts. @example ["human:jjloneman"] */
  signers: readonly string[];
}): CheckRule[] {
  const { findIndex, name, rules, signers } = params;
  const setting: HouseRules[Name] = rules[name];

  if (setting === undefined) {
    return [];
  }

  const { build, code } = HOUSE_RULES[name];
  const level = typeof setting === "string" ? setting : setting.level;

  return [
    {
      ...build({ findIndex, setting, signers }),
      code,
      name,
      severity: LEVEL_SEVERITIES[level],
    },
  ];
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
 * Report each value written unquoted that a quoting rule covers, so it
 * always reads as the text written (§4, §11.2).
 */
function checkQuoted(
  params: {
    /** The file to check. @example `readCheckedFile({ … })` */
    file: CheckedFile;
  } & QuoteTargets
): RuleHit[] {
  const { file } = params;
  const { frontmatter } = file;

  if (frontmatter.kind !== "parsed") {
    return [];
  }

  return withConcept(file, () =>
    findUnquoted({
      ...params,
      map: frontmatter.map,

      // The nodes' positions count from here, and the closing fence ends any
      // search past the last value.
      text: file.text.slice(frontmatter.start),
    }).map(({ isCutShort, key, node }) => ({
      line: readNodeLine({ file, node }),
      message: isCutShort
        ? `a \` #\` cuts \`${key}\` short, since YAML reads what follows as a comment; quote the whole text by hand, such as \`${key}: "…"\`, or only the value if the rest is a comment (§4)`
        : `\`${key}\` is written unquoted; quote it, such as \`${key}: "…"\`, so it always reads as the text written (§4)`,
    }))
  );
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
