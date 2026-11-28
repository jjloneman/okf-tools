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
import path from "node:path";
import { isSeq } from "yaml";

import type {
  BundleHit,
  CheckedBundle,
  CheckedFile,
  CheckRule,
  CheckSeverity,
  RuleHit,
} from "./check-engine.ts";
import type { IndexDrift, IndexRecord } from "./index-sync.ts";
import type { ParsedFile } from "./spec-rules.ts";

import { readNodeLine } from "./check-engine.ts";
import { orderKeyNames } from "./frontmatter/format.ts";
import { readRecordSummary } from "./frontmatter/read.ts";
import { readString, readTimestamp } from "./frontmatter/shared.ts";
import { NO_SIGNER } from "./index-command.ts";
import { findIndexDrift } from "./index-sync.ts";
import { hasScheme } from "./markdown.ts";
import {
  isConceptFile,
  maskLinks,
  readFootnotes,
  readLinkTargets,
  readParsed,
  readProseLines,
  readSourceIds,
  withConcept,
} from "./spec-rules.ts";

/** How loud a house rule is once turned on. */
export type HouseLevel = (typeof HOUSE_LEVELS)[number];

/** The house rules a repo turned on, from `okf.rules`. */
export type HouseRules = {
  /**
   * A record no line in its nearest `index.md` links to.
   *
   * @example "warn"
   */
  "index-entry-missing"?: HouseLevel;

  /**
   * An index line out of the order `okf index` sorts by.
   *
   * @example "warn"
   */
  "index-entry-order"?: HouseLevel;

  /**
   * An index line whose title or description differs from its record's.
   *
   * @example "error"
   */
  "index-entry-stale"?: HouseLevel;

  /**
   * An issue a record's body cites as `#N` with no link to it under `url`.
   *
   * @example `{ level: "error", url: "https://github.com/o/r/issues/" }`
   */
  "issue-links"?: {
    /**
     * How loud it is.
     *
     * @example "error"
     */
    level: HouseLevel;

    /**
     * The URL an issue's number follows, ending in `/`.
     *
     * @example "https://github.com/o/r/issues/"
     */
    url: string;
  };

  /**
   * Top-level keys out of the order `order` lists, the keys it doesn't list
   * after the ones it does.
   *
   * @example `{ level: "warn", order: ["type", "title", "description"] }`
   */
  "key-order"?: {
    /** How serious a finding is. @example "warn" */
    level: HouseLevel;

    /** The keys, in the order they belong. @example ["type", "title"] */
    order: readonly string[];
  };

  /**
   * A `sources` entry no footnote in the body cites by its `id`.
   *
   * @example "warn"
   */
  "source-uncited"?: HouseLevel;

  /**
   * A `sources` entry whose `id` sorts before the one above it.
   *
   * @example "error"
   */
  "sources-sorted"?: HouseLevel;

  /**
   * How many tags a record has, at least `min` and at most `max`.
   *
   * @example `{ level: "warn", max: 10, min: 5 }`
   */
  "tags-count"?: {
    /** How serious a finding is. @example "warn" */
    level: HouseLevel;

    /** The most tags a record may have. @example 10 */
    max: number;

    /** The fewest tags a record may have. @example 5 */
    min: number;
  };

  /**
   * A tag that isn't kebab-case.
   *
   * @example "error"
   */
  "tags-kebab-case"?: HouseLevel;

  /**
   * How `tags` is written: a block list, a flow list, or either.
   *
   * @example `{ layout: "block", level: "warn" }`
   */
  "tags-layout"?: {
    /** How `tags` must be written. @example "block" */
    layout: TagsLayout;

    /** How serious a finding is. @example "warn" */
    level: HouseLevel;
  };

  /**
   * A record with no tags.
   *
   * @example "warn"
   */
  "tags-required"?: HouseLevel;

  /**
   * Tags out of alphabetical order.
   *
   * @example "error"
   */
  "tags-sorted"?: HouseLevel;

  /**
   * A tag outside the repo's vocabulary.
   *
   * @example `{ level: "error", tags: ["checks", "cli"] }`
   */
  "tags-vocabulary"?: {
    /** How serious a finding is. @example "error" */
    level: HouseLevel;

    /** The tags a record may use. @example ["checks", "cli"] */
    tags: readonly string[];
  };

  /**
   * A `[[wikilink]]` in a body, which OKF doesn't read as a link (§6.1).
   *
   * @example "warn"
   */
  wikilink?: HouseLevel;
};

/** `okf.rules`, or why it can't be read. */
export type HouseRulesResult =
  | {
      /**
       * Whether it could be read; `false` here.
       *
       * @example false
       */
      isOk: false;

      /**
       * Why not, naming the rule.
       *
       * @example "`okf.rules` in package.json names no rule \"tag-case\"."
       */
      reason: string;
    }
  | {
      /**
       * Whether it could be read; `true` here.
       *
       * @example true
       */
      isOk: true;

      /**
       * The rules turned on.
       *
       * @example `{ "tags-sorted": "error" }`
       */
      rules: HouseRules;
    };

/** How `tags` must be written under `tags-layout`. */
export type TagsLayout = (typeof TAGS_LAYOUTS)[number];

/** A house rule's name. */
type HouseRuleName = keyof HouseRules;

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

/** The levels a house rule takes once turned on. */
export const HOUSE_LEVELS = ["error", "warn"] as const;

/** The layouts `tags-layout` takes. */
export const TAGS_LAYOUTS = ["any", "block", "flow"] as const;

/** `tags-count`'s bounds when it's turned on without them. */
const DEFAULT_TAG_COUNT = { max: 10, min: 5 } as const;

/** The severity each level reports at. */
const LEVEL_SEVERITIES: Readonly<Record<HouseLevel, CheckSeverity>> = {
  error: "error",
  warn: "warning",
};

/** A tag in kebab-case: lower-case words of letters and digits. */
const KEBAB_CASE = /^[\da-z]+(?:-[\da-z]+)*$/u;

/** An autolink, `<scheme:…>`, and its target. */
const AUTOLINK = /<(?<target>[a-z][\d+.a-z-]*:[^\s<>]*)>/giu;

/**
 * An issue cited as `#N`, not inside a word, a path, an HTML entity, or a
 * reference to another repo's, such as `owner/repo#12`; emphasis such as
 * `_#12_` and a range such as `#12-#14` still cite it.
 */
const ISSUE_REFERENCE =
  /(?<![\dA-Za-z#&/])#(?<number>\d+)(?![\dA-Za-z]|-[\dA-Za-z])/gu;

/** An issue's number at the start of a link target's rest, and its end. */
const ISSUE_NUMBER = /^(?<number>\d+)(?:[#/?]|$)/u;

/**
 * A reference-style link's text and label, `[text][label]`, not text before
 * a footnote's `[^label]`.
 */
const REFERENCE_LINK = /\[[^\]]*\]\[(?!\^)[^\]]*\]/gu;

/** A reference-style link definition, not a footnote's, and its target. */
const LINK_DEFINITION = /^ {0,3}\[(?!\^)[^\]]+\]:\s*<?(?<target>[^\s>]+)/u;

/** The options each rule takes; a rule not listed takes none. */
const RULE_OPTIONS: Readonly<
  Partial<Record<HouseRuleName, readonly string[]>>
> = {
  "issue-links": ["url"],
  "key-order": ["order"],
  "tags-count": ["max", "min"],
  "tags-layout": ["layout"],
  "tags-vocabulary": ["tags"],
};

/** A wikilink, which OKF doesn't read as a link (§6.1). */
const WIKILINK = /\[\[[^\n\]]+\]\]/gu;

/** Every house rule, by name: its code, and what it checks once on. */
const HOUSE_RULES: {
  readonly [Name in HouseRuleName]: {
    /**
     * Builds the rule's checks from the repo's setting for it.
     *
     * @example `(setting) => ({ checkFile: … })`
     */
    build: (
      setting: NonNullable<HouseRules[Name]>
    ) => Pick<CheckRule, "checkBundle" | "checkFile">;

    /** The code `okf check` reports its findings under. @example "H002" */
    code: string;
  };
} = {
  "index-entry-missing": {
    build: () => ({
      checkBundle: (bundle) => checkIndexes({ bundle, kind: "missing" }),
    }),
    code: "H007",
  },
  "index-entry-order": {
    build: () => ({
      checkBundle: (bundle) => checkIndexes({ bundle, kind: "order" }),
    }),
    code: "H009",
  },
  "index-entry-stale": {
    build: () => ({
      checkBundle: (bundle) => checkIndexes({ bundle, kind: "stale" }),
    }),
    code: "H008",
  },
  "issue-links": {
    build: ({ url }) => {
      const prefixes = url.endsWith("/issues/")
        ? [url, `${url.slice(0, -"issues/".length)}pull/`]
        : [url];

      return {
        checkFile: (file) =>
          isConceptFile(file) ? checkIssueLinks({ file, prefixes, url }) : [],
      };
    },
    code: "H014",
  },
  "key-order": {
    build: ({ order }) => ({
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
    build: ({ max, min }) => {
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
    build: ({ layout }) => {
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
          readTags(parsed).length === 0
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
    build: (setting) => {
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

/** Every house rule's name, in the order `okf.rules` errors list them. */
const HOUSE_RULE_NAMES: readonly HouseRuleName[] = Object.keys(
  HOUSE_RULES
).filter((name) => isHouseRuleName(name));

/** Build the house rules a repo turned on, at its levels, in code order. */
export function buildHouseRules(rules: HouseRules): CheckRule[] {
  return HOUSE_RULE_NAMES.flatMap((name) =>
    buildHouseRule({ name, rules })
  ).sort((left, right) => (left.code < right.code ? -1 : 1));
}

/**
 * Judge each index in a bundle as the index rules do: where it differs from
 * what `okf index` would write, or why `okf index` can't read it.
 *
 * - `okf check --fix` reads it too, so it syncs the very index a finding
 *   judged.
 */
export function judgeIndexes(bundle: CheckedBundle): {
  /** Where the index differs from what `okf index` would write. @example [] */
  found: ReturnType<typeof findIndexDrift>;

  /** The index's path from the repo root. @example "kb/index.md" */
  indexPath: string;
}[] {
  const indexes = new Map(
    bundle.files
      .filter((file) => file.kind === "index")
      .map((file) => [file.filePath, file])
  );
  const records = bundle.files.flatMap((file) => readIndexRecord(file));

  return [...indexes.values()].map((index) => ({
    found: findIndexDrift({
      doesExist: index.doesExist,
      indexPath: index.filePath,
      records,
      scoped: records.filter(
        (record) =>
          findNearestIndex({
            bundle,
            folder: path.posix.dirname(record.path),
            indexes,
          }) === index.filePath
      ),
      text: index.text,
    }),
    indexPath: index.filePath,
  }));
}

/**
 * Read `okf.rules`: each rule's level, `off`, `warn` or `error`, or a
 * `[level, options]` pair, as ESLint takes them.
 *
 * - A rule set to `off`, like one not named, isn't run.
 *
 * - A name, level or option it doesn't know is refused, so a typo can't
 *   silently turn a rule off.
 */
export function readHouseRules(value: unknown): HouseRulesResult {
  if (value === undefined) {
    return { isOk: true, rules: {} };
  }

  if (!isObject(value)) {
    return {
      isOk: false,
      reason: "`okf.rules` in package.json must be an object of rule levels.",
    };
  }

  const rules: Record<string, unknown> = {};

  for (const [name, setting] of Object.entries(value)) {
    const read = readHouseRule({ name, setting });

    if (!read.isOk) {
      return {
        isOk: false,
        reason: `\`okf.rules\` in package.json: ${read.reason}`,
      };
    }

    if (read.rule !== undefined) {
      rules[name] = read.rule;
    }
  }

  // Each value was read against its own name's shape.
  return { isOk: true, rules };
}

/** Build one house rule when the repo turned it on. */
function buildHouseRule<Name extends HouseRuleName>(params: {
  /** The rule's name. @example "tags-sorted" */
  name: Name;

  /**
   * The repo's settings, narrowed to this rule.
   *
   * @example `{ "tags-sorted": "warn" }`
   */
  rules: Pick<HouseRules, Name>;
}): CheckRule[] {
  const { name, rules } = params;
  const setting: HouseRules[Name] = rules[name];

  if (setting === undefined) {
    return [];
  }

  const { build, code } = HOUSE_RULES[name];
  const level = typeof setting === "string" ? setting : setting.level;

  return [{ ...build(setting), code, name, severity: LEVEL_SEVERITIES[level] }];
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
  /** The kind of drift this rule reports. @example "missing" */
  kind: IndexDrift["kind"];
}): BundleHit[] {
  const { bundle, kind } = params;

  return judgeIndexes(bundle).flatMap(({ found, indexPath }) => {
    // Every index rule says so, since each alone would otherwise pass it.
    if (!found.isOk) {
      return [
        {
          line: 1,
          message: `can't judge ${indexPath} against its records, since okf index can't read it: ${found.problem}`,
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
 * Report each issue a record's body cites as `#N`, outside code, that no
 * link in its body points to, once, on the line of its first mention.
 *
 * - A link counts by its target alone, whatever its text, so a link to
 *   another repo's `#N` never counts.
 *
 * - A `#N` inside an inline or reference-style link's text is linked
 *   already, to wherever it points.
 */
function checkIssueLinks(params: {
  /**
   * The record to check.
   *
   * @example `readCheckedFile({ … })`
   */
  file: CheckedFile;

  /**
   * The URLs a linked issue's number may follow: `url`, and its `pull/` twin
   * when it ends in `issues/`.
   *
   * @example `["https://github.com/o/r/issues/", "https://github.com/o/r/pull/"]`
   */
  prefixes: readonly string[];

  /**
   * The URL an issue's number follows, for the message.
   *
   * @example "https://github.com/o/r/issues/"
   */
  url: string;
}): RuleHit[] {
  const { file, prefixes, url } = params;
  const linked = new Set<string>();
  const mentions = new Map<string, number>();

  for (const { content, line } of readProseLines(file)) {
    const definition = LINK_DEFINITION.exec(content)?.groups?.target;
    const targets = [
      ...readLinkTargets(content),
      ...[...content.matchAll(AUTOLINK)].map((match) =>
        match.slice(1).join("")
      ),
      ...(definition === undefined ? [] : [definition]),
    ];

    for (const target of targets) {
      const issue = readIssueNumber({ prefixes, target });

      if (issue !== undefined) {
        linked.add(issue);
      }
    }

    const prose =
      definition === undefined
        ? maskLinks(content).replaceAll(REFERENCE_LINK, (link) =>
            " ".repeat(link.length)
          )
        : "";

    for (const match of prose.matchAll(ISSUE_REFERENCE)) {
      const issue = readIssue(match.slice(1).join(""));

      if (!mentions.has(issue)) {
        mentions.set(issue, line);
      }
    }
  }

  return [...mentions].flatMap(([issue, line]) =>
    linked.has(issue)
      ? []
      : [
          {
            line,
            message: `#${issue} isn't linked; add [#${issue}](${url}${issue}) to the record's links`,
          },
        ]
  );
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
 * Find the index that lists a record, as `okf index` does: the nearest
 * `index.md` in its folder or one above it, up to the bundle's own.
 */
function findNearestIndex(params: {
  /**
   * The bundle the record is in.
   *
   * @example `{ bundleDir: "docs/decisions", files: […] }`
   */
  bundle: CheckedBundle;
  /** The record's folder, from the repo root. @example "kb/notes" */
  folder: string;
  /** The bundle's index files, by path. @example new Map() */
  indexes: ReadonlyMap<string, CheckedFile>;
}): string | undefined {
  const { bundle, folder, indexes } = params;
  const indexPath = path.posix.join(folder, "index.md");

  if (indexes.has(indexPath)) {
    return indexPath;
  }

  return folder === bundle.bundleDir
    ? undefined
    : findNearestIndex({ ...params, folder: path.posix.dirname(folder) });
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

/** Whether a value is a whole number of at least zero. */
function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/** Whether a name is a house rule's. */
function isHouseRuleName(name: string): name is HouseRuleName {
  return Object.hasOwn(HOUSE_RULES, name);
}

/** Whether a value is a level a house rule takes, `off` included. */
function isLevel(value: unknown): value is "off" | HouseLevel {
  return value === "off" || HOUSE_LEVELS.some((level) => level === value);
}

/** Whether a parsed JSON value is an object, not an array or `null`. */
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Read one rule's setting, or `undefined` for `off`, or why it's refused. */
function readHouseRule(params: {
  /** The rule's name, as written in the config. @example "tags-sorted" */
  name: string;
  /** Its setting, as written. @example "warn" */
  setting: unknown;
}):
  | {
      /**
       * Whether the setting was read; `false` here.
       *
       * @example false
       */
      isOk: false;

      /**
       * Why it was refused.
       *
       * @example "unknown rule name"
       */
      reason: string;
    }
  | {
      /**
       * Whether the setting was read; `true` here.
       *
       * @example true
       */
      isOk: true;

      /**
       * The rule's setting, read against its own shape.
       *
       * @example "warn"
       */
      rule: HouseRules[HouseRuleName];
    } {
  const { name, setting } = params;

  if (!isHouseRuleName(name)) {
    return {
      isOk: false,
      reason: `there's no house rule "${name}"; they're ${HOUSE_RULE_NAMES.join(", ")}.`,
    };
  }

  const [level, options = {}, ...extra] = Array.isArray(setting)
    ? (setting as unknown[])
    : [setting];

  if (!isLevel(level) || extra.length > 0 || !isObject(options)) {
    return {
      isOk: false,
      reason: `"${name}" must be "off", "warn", "error", or [level, { options }].`,
    };
  }

  const allowed = RULE_OPTIONS[name] ?? [];
  const unknown = Object.keys(options).find((key) => !allowed.includes(key));

  if (unknown !== undefined) {
    return {
      isOk: false,
      reason: `"${name}" takes ${allowed.length === 0 ? "no options" : `only ${allowed.join(", ")}`}, not "${unknown}".`,
    };
  }

  if (level === "off") {
    return { isOk: true, rule: undefined };
  }

  return readRuleOptions({ level, name, options });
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

/** Read an issue's digits as its number, without leading zeros. */
function readIssue(digits: string): string {
  return digits.replace(/^0+(?=\d)/u, "");
}

/**
 * Read the issue a link target points to under one of `issue-links`'
 * prefixes: its `url`, or its `pull/` twin, since GitHub redirects an issue's
 * URL and a pull request's to each other.
 */
function readIssueNumber(params: {
  /**
   * The URLs an issue's number may follow.
   *
   * @example `["https://github.com/o/r/issues/"]`
   */
  prefixes: readonly string[];

  /**
   * The link's target.
   *
   * @example "https://github.com/o/r/pull/12#discussion_r1"
   */
  target: string;
}): string | undefined {
  const { prefixes, target } = params;
  const prefix = prefixes.find((known) => target.startsWith(known));
  const issue =
    prefix === undefined
      ? undefined
      : ISSUE_NUMBER.exec(target.slice(prefix.length))?.groups?.number;

  return issue === undefined ? undefined : readIssue(issue);
}

/** Read a turned-on rule's options against its own shape. */
function readRuleOptions(params: {
  /** The rule's level, already read. @example "warn" */
  level: HouseLevel;
  /** The rule's name. @example "tags-count" */
  name: HouseRuleName;
  /** The rule's options, as written. @example `{ max: 10, min: 5 }` */
  options: Record<string, unknown>;
}):
  | {
      /**
       * Whether the setting was read; `false` here.
       *
       * @example false
       */
      isOk: false;

      /**
       * Why it was refused.
       *
       * @example "unknown rule name"
       */
      reason: string;
    }
  | {
      /**
       * Whether the setting was read; `true` here.
       *
       * @example true
       */
      isOk: true;

      /**
       * The rule's setting, read against its own shape.
       *
       * @example "warn"
       */
      rule: HouseRules[HouseRuleName];
    } {
  const { level, name, options } = params;

  if (name === "issue-links") {
    const { url } = options;

    return typeof url === "string" && hasScheme(url) && url.endsWith("/")
      ? { isOk: true, rule: { level, url } }
      : {
          isOk: false,
          reason: `"issue-links" needs the URL an issue's number follows, ending in "/", as [level, { "url": "https://github.com/<owner>/<repo>/issues/" }].`,
        };
  }

  if (name === "key-order") {
    const { order } = options;

    return Array.isArray(order) &&
      order.length > 0 &&
      order.every((key) => typeof key === "string") &&
      new Set(order).size === order.length
      ? { isOk: true, rule: { level, order } }
      : {
          isOk: false,
          reason: `"key-order" needs its keys, each once, as [level, { "order": [...] }].`,
        };
  }

  if (name === "tags-count") {
    const { max = DEFAULT_TAG_COUNT.max, min = DEFAULT_TAG_COUNT.min } =
      options;

    return isCount(min) && isCount(max) && min <= max
      ? { isOk: true, rule: { level, max, min } }
      : {
          isOk: false,
          reason: `"tags-count" takes a whole-number min and max, min no more than max.`,
        };
  }

  if (name === "tags-layout") {
    const { layout = "any" } = options;

    return TAGS_LAYOUTS.some((known) => known === layout)
      ? { isOk: true, rule: { layout: layout as TagsLayout, level } }
      : {
          isOk: false,
          reason: `"tags-layout" takes a layout of ${TAGS_LAYOUTS.join(", ")}.`,
        };
  }

  if (name === "tags-vocabulary") {
    const { tags } = options;

    return Array.isArray(tags) &&
      tags.length > 0 &&
      tags.every((tag) => typeof tag === "string")
      ? { isOk: true, rule: { level, tags } }
      : {
          isOk: false,
          reason: `"tags-vocabulary" needs its tags, as [level, { "tags": [...] }].`,
        };
  }

  return { isOk: true, rule: level };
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
