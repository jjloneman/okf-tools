/*
 * The spec rules on a concept's `sources` and `usage_window` (§5.1), and the
 * checks `W101` and `W103` run on them, each worded as upstream's
 * `validate.py` words its finding at the pinned commit.
 *
 * - An entry without a `resource` gets `W106` and nothing else, since
 *   consumers ignore it (§11.2), as upstream skips it.
 */

import { isMap } from "yaml";

import type { CheckRule, RuleHit } from "./check-engine.ts";

import { readNodeLine } from "./check-file.ts";
import { isBlank } from "./frontmatter/values.ts";
import { checkActor, checkTimestamp } from "./spec-checks.ts";
import { type ParsedFile, readSources, withConcept } from "./spec-readers.ts";

/** The spec rules on `sources` alone, by code. */
export const SOURCE_SPEC_RULES: readonly CheckRule[] = [
  {
    checkFile: (file) =>
      withConcept(file, (parsed) =>
        readSources(parsed)
          .filter(({ hasResource }) => !hasResource)
          .map(({ field, node }) => ({
            line: readNodeLine({ file, node }),
            message: `${field} needs a resource; consumers ignore it (§5.1)`,
          }))
      ),
    code: "W106",
    name: "source-resource",
    severity: "warning",
  },
  {
    checkFile: (file) =>
      withConcept(file, (parsed) => {
        const seen = new Set<string>();

        return readSources(parsed).flatMap(
          ({ field, hasResource, id, read }) => {
            if (!hasResource || id === undefined) {
              return [];
            }

            const isRepeat = seen.has(id);

            seen.add(id);

            return isRepeat
              ? [
                  {
                    line: readNodeLine({ file, node: read("id") }),
                    message: `${field}.id "${id}" is not unique (§5.1)`,
                  },
                ]
              : [];
          }
        );
      }),
    code: "W107",
    name: "source-id-unique",
    severity: "warning",
  },
  {
    checkFile: (file) =>
      withConcept(file, (parsed) => {
        const hasSharedWindow = !isBlank(parsed.get("usage_window"));

        return readSources(parsed).flatMap(({ field, hasResource, read }) => {
          const count = read("usage_count");

          return !hasResource ||
            isBlank(count) ||
            hasSharedWindow ||
            !isBlank(read("usage_window"))
            ? []
            : [
                {
                  line: readNodeLine({ file, node: count }),
                  message: `${field}.usage_count needs a usage_window that gives its period (§5.1)`,
                },
              ];
        });
      }),
    code: "W109",
    name: "usage-window",
    severity: "warning",
  },
];

/** Warn about each `sources[].author` in neither of §7's actor forms. */
export function checkSourceAuthors(parsed: ParsedFile): RuleHit[] {
  return readSources(parsed)
    .filter(({ hasResource }) => hasResource)
    .flatMap(({ field, read }) => {
      const author = read("author");

      return isBlank(author)
        ? []
        : checkActor({
            field: `${field}.author`,
            file: parsed.file,
            node: author,
          });
    });
}

/**
 * Warn about each timestamp `sources` holds that's in neither of §5's forms:
 * the shared `usage_window`, and each entry's `last_modified` and own
 * `usage_window`.
 */
export function checkSourceTimestamps(parsed: ParsedFile): RuleHit[] {
  const shared = parsed.get("usage_window");

  return [
    ...(isBlank(shared)
      ? []
      : checkWindow({ field: "usage_window", node: shared, parsed })),
    ...readSources(parsed)
      .filter(({ hasResource }) => hasResource)
      .flatMap(({ field, read }) => {
        const lastModified = read("last_modified");
        const window = read("usage_window");

        return [
          ...(isBlank(lastModified)
            ? []
            : checkTimestamp({
                field: `${field}.last_modified`,
                file: parsed.file,
                node: lastModified,
              })),
          ...(isBlank(window)
            ? []
            : checkWindow({
                field: `${field}.usage_window`,
                node: window,
                parsed,
              })),
        ];
      }),
  ];
}

/**
 * Warn about a `usage_window` that isn't a `{ from, to }` mapping, or each of
 * its times in neither of §5's forms.
 */
function checkWindow(params: {
  /** The key, for the message. @example "sources[0].usage_window" */
  field: string;

  /** The `usage_window` node. @example `new YAMLMap()` */
  node: unknown;

  /** The parsed file. @example `readParsed(file)` */
  parsed: ParsedFile;
}): RuleHit[] {
  const { field, node, parsed } = params;
  const from = parsed.read(node, "from");
  const to = parsed.read(node, "to");

  if (!isMap(node) || isBlank(from) || isBlank(to)) {
    return [
      {
        line: readNodeLine({ file: parsed.file, node }),
        message: `${field} is a { from, to } mapping of timestamps (§5.1)`,
      },
    ];
  }

  return [
    ...checkTimestamp({
      field: `${field}.from`,
      file: parsed.file,
      node: from,
    }),
    ...checkTimestamp({ field: `${field}.to`, file: parsed.file, node: to }),
  ];
}
