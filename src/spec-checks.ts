/*
 * The checks and readers only `SPEC_RULES` calls, each check worded as
 * upstream's `validate.py` words its finding at the pinned commit.
 *
 * - The readers here, such as `canFallBackToRoot` and `resolvePath`, follow
 *   the spec's own reading of a version or a path, so a new pin moves them
 *   with `SPEC_RULES`, in the same PR.
 */

import path from "node:path";
import { isMap, isScalar } from "yaml";

import type { BundleHit, CheckedBundle, RuleHit } from "./check-engine.ts";

import { type CheckedFile, readNodeLine } from "./check-file.ts";
import { isBlank, readTimestamp } from "./frontmatter/values.ts";
import { maskFences } from "./markdown-code.ts";
import { decodePath, hasScheme, splitLines } from "./markdown.ts";
import { isScopeDescriptor } from "./migrate-paths.ts";
import { isAttestedComputation, RESOURCE_HOLDERS } from "./spec-computation.ts";
import {
  isDateOnly,
  isValidTimestamp,
  type ParsedFile,
  readFootnotes,
  readLinkTargets,
  readParsed,
  readProseLines,
  readReferences,
  readSources,
  withConcept,
} from "./spec-readers.ts";

/** An actor: `<producer>/<version>` or `<scheme>:<id>` (§7). */
const ACTOR = /^(?:[^\s/:]+\/\S+|[A-Za-z][\d+.A-Za-z-]*:\S+)$/u;

/**
 * A plain scalar YAML 1.2's core schema reads as a number or a boolean, not
 * text: what §4 asks producers to quote.
 */
const CORE_NON_STRING = new RegExp(
  String.raw`^(?:` +
    [
      String.raw`[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][-+]?\d+)?`,
      String.raw`0o[0-7]+`,
      String.raw`0x[\dA-Fa-f]+`,
      String.raw`[-+]?\.(?:inf|Inf|INF)`,
      String.raw`\.(?:nan|NaN|NAN)`,
      String.raw`true`,
      String.raw`True`,
      String.raw`TRUE`,
      String.raw`false`,
      String.raw`False`,
      String.raw`FALSE`,
    ].join("|") +
    String.raw`)$`,
  "u"
);

/**
 * The core schema's tags for a number or a boolean, as the parser reports
 * them.
 */
const NON_STRING_TAGS: ReadonlySet<string> = new Set([
  "tag:yaml.org,2002:bool",
  "tag:yaml.org,2002:float",
  "tag:yaml.org,2002:int",
]);

/** Warn about an actor in neither of §7's forms. */
export function checkActor(params: {
  /** The frontmatter key, for the message. @example "generated.by" */
  field: string;

  /** The file being checked. @example `readCheckedFile({ … })` */
  file: CheckedFile;

  /** The YAML node the finding would point at. @example `new YAMLMap()` */
  node: unknown;
}): RuleHit[] {
  const { field, file, node } = params;
  const value = readTimestamp(node);

  return value !== undefined && isSpecActor(value)
    ? []
    : [
        {
          line: readNodeLine({ file, node }),
          message: `${field} is an actor: <producer>/<version> or <scheme>:<id>, such as human:<id> (§7); found ${describeValue(node)}`,
        },
      ];
}

/** Warn about a bundle with no root `index.md`, which declares its version. */
export function checkBundleVersion(bundle: CheckedBundle): BundleHit[] {
  const indexPath = path.posix.join(bundle.bundleDir, "index.md");

  return bundle.files.some((file) => file.filePath === indexPath)
    ? []
    : [
        {
          line: null,
          message: 'add a bundle-root index.md with okf_version: "0.3" (§8.1)',
          path: indexPath,
        },
      ];
}

/**
 * Warn about each footnote label that is no `id` of a `sources` entry with a
 * `resource` (§5.1).
 */
export function checkFootnotes(parsed: ParsedFile): RuleHit[] {
  // An entry without a `resource` is one consumers ignore (§11.2), so its
  // `id` attributes nothing, as upstream reads it.
  const ids = new Set(
    readSources(parsed).flatMap(({ hasResource, id }) =>
      hasResource && id !== undefined ? [id] : []
    )
  );
  const reported = new Set<string>();

  // Each label once, at its first use, a definition counted as one, as
  // upstream reports it.
  return readFootnotes(parsed.file).flatMap(({ label, line }) => {
    if (ids.has(label) || reported.has(label)) {
      return [];
    }

    reported.add(label);

    return [
      {
        line,
        message: `footnote [^${label}] has no sources entry with that id (§5.1)`,
      },
    ];
  });
}

/**
 * Warn about each link in a body to a path the bundle doesn't hold, inline
 * or a reference definition (§6.1).
 *
 * - A link resolves from its file's folder, or from the bundle root with a
 *   leading `/` (§6), in every bundle: v0.2's root fallback is for path
 *   fields only (§6.2), as `validate.py` reads links.
 *
 * - Code isn't read, fenced or indented, in any container, and neither is
 *   a line inside a paragraph that only looks like a definition, as
 *   CommonMark reads them (§4.4, §4.5, §4.7).
 *
 * - A definition is reported on its target's line, the label's or the next.
 *
 * @param file - The file being checked.
 */
export function checkLinks(file: CheckedFile): RuleHit[] {
  const inline = readProseLines(file).flatMap(({ content, line }) =>
    readLinkTargets(content).map((target) => ({ line, target }))
  );
  const references = readReferences(file.text).map(
    ({ target, targetLine }) => ({ line: targetLine, target })
  );

  return [...inline, ...references]
    .sort((left, right) => left.line - right.line)
    .flatMap(({ line, target }) =>
      resolvePath({ canFallBack: false, file, target }) === "missing"
        ? [
            {
              line,
              message: `link target "${target}" is not in the bundle (§6.1)`,
            },
          ]
        : []
    );
}

/**
 * Warn about each of a concept's path fields (§6.2) that resolves to no file
 * in the bundle, or, apart, each that resolves only through v0.2's fallback.
 */
export function checkPathFields(params: {
  /**
   * Whether a bare path that resolves only from the bundle root is read as
   * `fallback`, not `missing`, as in a bundle declared v0.2 or earlier.
   *
   * @example false
   */
  canFallBack: boolean;

  /** The file being checked. @example `readCheckedFile({ … })` */
  file: CheckedFile;

  /** Which of the two findings to report. @example "missing" */
  kind: "fallback" | "missing";
}): RuleHit[] {
  const { canFallBack, file, kind } = params;

  return withConcept(file, (parsed) =>
    readPathFields(parsed).flatMap(({ field, node, value }) =>
      resolvePath({ canFallBack, file, target: value }) === kind
        ? [
            {
              line: readNodeLine({ file, node }),
              message:
                kind === "missing"
                  ? `${field} "${value}" does not resolve to a file in the bundle (§6.2)`
                  : `${field} "${value}" resolves only from the bundle root, through the v0.2 fallback; write it as /${value} (§6.2)`,
            },
          ]
        : []
    )
  );
}

/** Warn about a text key written so YAML's core schema reads a non-string. */
export function checkQuoted(params: {
  /** The file being checked. @example `readCheckedFile({ … })` */
  file: CheckedFile;

  /** The frontmatter key, for the message. @example "title" */
  key: string;

  /** The YAML node the finding would point at. @example `new YAMLMap()` */
  node: unknown;
}): RuleHit[] {
  const { file, key, node } = params;

  return isCoreNonString(node)
    ? [
        {
          line: readNodeLine({ file, node }),
          message: `quote ${key}: YAML's core schema reads ${String(readTimestamp(node))} as a number or a boolean, not a string (§4)`,
        },
      ]
    : [];
}

/** Warn about a `stale_after` that can't be read, so is never fresh. */
export function checkStaleAfter(params: {
  /** The file being checked. @example `readCheckedFile({ … })` */
  file: CheckedFile;

  /** The YAML node the finding would point at. @example `new YAMLMap()` */
  node: unknown;
}): RuleHit[] {
  const { file, node } = params;

  return isBlank(node) || isValidTimestamp(readTimestamp(node) ?? "")
    ? []
    : [
        {
          line: readNodeLine({ file, node }),
          message: `stale_after does not parse, so consumers never treat the concept as fresh (§5.5); found ${describeValue(node)}`,
        },
      ];
}

/** Warn about a timestamp in neither of §5's forms. */
export function checkTimestamp(params: {
  /** The frontmatter key, for the message. @example "generated.at" */
  field: string;

  /** The file being checked. @example `readCheckedFile({ … })` */
  file: CheckedFile;

  /** The YAML node the finding would point at. @example `new YAMLMap()` */
  node: unknown;
}): RuleHit[] {
  const { field, file, node } = params;

  return isValidTimestamp(readTimestamp(node) ?? "")
    ? []
    : [
        {
          line: readNodeLine({ file, node }),
          message: `${field} is an RFC 3339 date-time with an offset, such as 2026-06-30T14:00:00Z, or a date such as 2026-06-30 (§5); found ${describeValue(node)}`,
        },
      ];
}

/**
 * Whether a bundle's root `index.md`, or none, makes the bundle read a bare
 * path field from its root too, v0.2's reading (§6.2): it declares
 * `okf_version` 0.2 or earlier, or no version it can be read as.
 */
export function isRootRelativeIndex(index: CheckedFile | undefined): boolean {
  const parsed = index === undefined ? undefined : readParsed(index);
  const declared = readTimestamp(parsed?.get("okf_version"))?.split(".");

  if (!declared?.every((part) => /^\d+$/u.test(part))) {
    return true;
  }

  // Compared as upstream compares tuples, so 0.2.1 is past 0.2.
  const [major = 0, minor = 0, ...rest] = declared.map(Number);

  return major === 0 && (minor < 2 || (minor === 2 && rest.length === 0));
}

/** Whether a value is an actor as `W103` reads one (see `ACTOR`). */
export function isSpecActor(value: string): boolean {
  return ACTOR.test(value);
}

/** Read `generated.at` when `generated` has a `by` and a non-blank `at`. */
export function readGeneratedAt(parsed: ParsedFile): {
  /** The key the node was read from. @example "generated.at" */
  field: string;

  /** The `generated.at` node. @example `new Scalar("2026-11-25T21:24:51Z")` */
  node: unknown;
}[] {
  const at = parsed.read(parsed.get("generated"), "at");

  return readGeneratedBy(parsed).length === 0 || isBlank(at)
    ? []
    : [{ field: "generated.at", node: at }];
}

/** Read `generated.by` when `generated` is a mapping with one. */
export function readGeneratedBy(parsed: ParsedFile): unknown[] {
  const by = parsed.read(parsed.get("generated"), "by");

  return isBlank(by) ? [] : [by];
}

/**
 * Read each `## ` heading of a `log.md` outside fenced code, with its date
 * when it's one.
 */
export function readLogHeadings(file: CheckedFile): {
  /**
   * The heading's date, or `undefined` when it isn't one.
   *
   * @example "2026-11-11"
   */
  date: string | undefined;

  /** The heading's text after `## `. @example "2026-11-11" */
  heading: string;

  /** The 1-based line of the heading. @example 5 */
  line: number;
}[] {
  if (file.kind !== "log") {
    return [];
  }

  return splitLines(maskFences(file.text)).flatMap(({ content }, index) => {
    if (!content.startsWith("## ")) {
      return [];
    }

    const heading = content.slice(3).trim();

    return [
      {
        date: isDateOnly(heading) ? heading : undefined,
        heading,
        line: index + 1,
      },
    ];
  });
}

/**
 * Read a concept's path fields that hold text (§6.2), as upstream's
 * `validate.py` checks them.
 *
 * - A `sources[].resource` is one only on an entry consumers read, and only
 *   when it holds no whitespace, which makes it a scope descriptor (§5.1).
 *
 * - `computation`, `executor.resource` and `attester.resource` are read
 *   only in an Attested Computation (§10.2), and the last two only in a
 *   mapping.
 */
export function readPathFields(parsed: ParsedFile): {
  /** The key, for the message. @example "sources[0].resource" */
  field: string;

  /** The value's node. @example `new Scalar("/a.md")` */
  node: unknown;

  /** The value as written. @example "/a.md" */
  value: string;
}[] {
  const fields: {
    /** The key, for the message. @example "resource" */
    field: string;

    /** The value's node, whatever it holds. @example `new YAMLMap()` */
    node: unknown;
  }[] = [
    { field: "superseded_by", node: parsed.get("superseded_by") },
    { field: "resource", node: parsed.get("resource") },
    ...readSources(parsed).flatMap(({ field, hasResource, read }, index) => {
      const node = read("resource");
      const written = readTimestamp(node) ?? "";

      return hasResource &&
        !isScopeDescriptor({ keys: ["sources", index, "resource"], written })
        ? [{ field: `${field}.resource`, node }]
        : [];
    }),
  ];

  if (isAttestedComputation(parsed)) {
    fields.push({ field: "computation", node: parsed.get("computation") });

    for (const holder of RESOURCE_HOLDERS) {
      const node = parsed.get(holder);

      if (isMap(node)) {
        fields.push({
          field: `${holder}.resource`,
          node: parsed.read(node, "resource"),
        });
      }
    }
  }

  // A plain `123` or `true`, or one tagged `!!int`, isn't text to YAML's
  // core schema, so upstream reads no path in it.
  return fields.flatMap(({ field, node }) => {
    const value = readTimestamp(node);

    return value === undefined || isCoreNonString(node)
      ? []
      : [{ field, node, value }];
  });
}

/**
 * Whether a file's frontmatter is OKF's to read: a concept's or the root
 * index's.
 */
export function readsFrontmatter(file: CheckedFile): boolean {
  return (
    file.kind === "markdown" || (file.kind === "index" && file.isAtBundleRoot)
  );
}

/**
 * Resolve a link target or path field by §6's rules.
 *
 * - A URL, an in-page anchor, and a path that leaves the bundle are
 *   `external`, so they resolve as far as the bundle is concerned (§6).
 *
 * - With `canFallBack`, a bare path that resolves only from the bundle root
 *   is `fallback`, v0.2's reading (§6.2).
 */
export function resolvePath(params: {
  /**
   * Whether a bare path that resolves only from the bundle root is read as
   * `fallback`, not `missing`, as in a bundle declared v0.2 or earlier.
   *
   * @example false
   */
  canFallBack: boolean;

  /** The file being checked. @example `readCheckedFile({ … })` */
  file: CheckedFile;

  /** The link target as written. @example "../a.md#usage" */
  target: string;
}): "external" | "fallback" | "found" | "missing" {
  const { canFallBack, file, target } = params;

  if (hasScheme(target) || target.startsWith("//") || target.startsWith("#")) {
    return "external";
  }

  const clean = decodePath(target.replace(/[#?].*$/u, ""));
  const base = clean.startsWith("/")
    ? file.bundleDir
    : path.posix.dirname(file.filePath);
  const resolved = path.posix.join(base, clean);
  const fromBundle = path.posix.relative(file.bundleDir, resolved);

  if (fromBundle === ".." || fromBundle.startsWith("../")) {
    return "external";
  }

  if (file.doesExist(resolved)) {
    return "found";
  }

  const fromRoot = path.posix.join(file.bundleDir, clean);
  const isFallback =
    canFallBack &&
    !clean.startsWith("/") &&
    !path.posix.relative(file.bundleDir, fromRoot).startsWith("..") &&
    file.doesExist(fromRoot);

  return isFallback ? "fallback" : "missing";
}

/**
 * Run a check over each file of a bundle, told whether the bundle reads a
 * bare path from its root too, and name each finding's file.
 */
export function withEachFile(params: {
  /**
   * The bundle whose files to check.
   *
   * @example `{ bundleDir: "docs/decisions", files: […] }`
   */
  bundle: CheckedBundle;

  /** The check to run on each file. @example `(file, canFallBack) => []` */
  check: (file: CheckedFile, canFallBack: boolean) => RuleHit[];
}): BundleHit[] {
  const { bundle, check } = params;
  const canFallBack = canFallBackToRoot(bundle);

  return bundle.files.flatMap((file) =>
    check(file, canFallBack).map((hit) => ({ ...hit, path: file.filePath }))
  );
}

/**
 * Run a check over the root `index.md`'s parsed frontmatter, or find nothing.
 */
export function withRootIndex(
  file: CheckedFile,
  check: (parsed: ParsedFile) => RuleHit[]
): RuleHit[] {
  const parsed = readParsed(file);

  return file.kind === "index" && file.isAtBundleRoot && parsed !== undefined
    ? check(parsed)
    : [];
}

/**
 * Whether a bundle reads a bare path field from its root too, v0.2's
 * reading (§6.2).
 */
function canFallBackToRoot(bundle: CheckedBundle): boolean {
  const indexPath = path.posix.join(bundle.bundleDir, "index.md");

  return isRootRelativeIndex(
    bundle.files.find((file) => file.filePath === indexPath)
  );
}

/** Quote a value for a message, or name it when it isn't a single value. */
function describeValue(node: unknown): string {
  const value = readTimestamp(node);

  return value === undefined ? "a value that isn't text" : `"${value}"`;
}

/**
 * Whether a value is one YAML's core schema reads as a number or a boolean,
 * not text: a plain `123` or `true`, or one tagged `!!int`, `!!float` or
 * `!!bool`. Any other tag, such as `!!str 123`, makes it no number.
 */
function isCoreNonString(node: unknown): boolean {
  if (!isScalar(node) || typeof node.value !== "string") {
    return false;
  }

  return node.tag === undefined
    ? node.type === "PLAIN" && CORE_NON_STRING.test(node.value)
    : NON_STRING_TAGS.has(node.tag);
}
