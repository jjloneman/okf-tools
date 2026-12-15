/*
 * The rules OKF v0.3's SPEC.md states, for `okf check`.
 *
 * - Each rule's code, severity, and wording follow upstream's own checker,
 *   `skills/okf-generate/scripts/validate.py` at the pinned commit, so the
 *   two tools report a finding the same way.
 *
 * - An error is what §11.1 makes a conformance failure: frontmatter that
 *   doesn't parse as a mapping, and an `index.md` or `log.md` that breaks §8
 *   or §9. Everything else is a warning, or information that needs no fix,
 *   as upstream has it.
 *
 * - A key the spec doesn't define passes without a finding, so a repo can
 *   use okf-tools beside a tool that adds its own keys.
 */

import { isSeq } from "yaml";

import type { CheckRule, RuleHit } from "./check-engine.ts";

import { readNodeLine } from "./check-file.ts";
import { getRecordState, isStale } from "./frontmatter/read.ts";
import { isBlank, readTimestamp } from "./frontmatter/values.ts";
import {
  checkActor,
  checkBundleVersion,
  checkFootnotes,
  checkLinks,
  checkPathFields,
  checkQuoted,
  checkStaleAfter,
  checkTimestamp,
  readGeneratedAt,
  readGeneratedBy,
  readLogHeadings,
  readsFrontmatter,
  resolvePath,
  withEachFile,
  withRootIndex,
} from "./spec-checks.ts";
import { COMPUTATION_SPEC_RULES } from "./spec-computation.ts";
import {
  isConcept,
  isConceptFile,
  isDateOnly,
  isValidTimestamp,
  readEvents,
  readParsed,
  withConcept,
} from "./spec-readers.ts";
import {
  checkSourceAuthors,
  checkSourceTimestamps,
  SOURCE_SPEC_RULES,
} from "./spec-sources.ts";

/** An SPDX license expression, as upstream recognizes one. */
const SPDX = /^[\d+.A-Za-z-]+(?: (?:AND|OR|WITH) [\d+.A-Za-z-]+)*$/u;

/** The `status` values §5.4 defines. */
const STATUSES: ReadonlySet<string> = new Set([
  "deprecated",
  "draft",
  "stable",
]);

/** The concept keys §4 expects as text. */
const TEXT_KEYS = ["description", "status", "title", "type"] as const;

/**
 * The spec rules on frontmatter, bodies, and the reserved files, apart from
 * those on `sources` and Attested Computations.
 */
const CORE_SPEC_RULES: readonly CheckRule[] = [
  {
    checkFile: (file) =>
      readsFrontmatter(file) &&
      file.frontmatter.kind === "broken" &&
      !file.frontmatter.isDuplicateKey
        ? [
            {
              line: file.frontmatter.line,
              message: `frontmatter doesn't parse as a YAML mapping: ${file.frontmatter.reason} (§4)`,
            },
          ]
        : [],
    code: "E002",
    name: "frontmatter-parses",
    severity: "error",
  },
  {
    checkFile: (file) =>
      file.kind === "index" && !file.isAtBundleRoot && file.doesOpenWithFence
        ? [
            {
              line: 1,
              message:
                "an index.md below the bundle root must have no frontmatter (§8)",
            },
          ]
        : [],
    code: "E004",
    name: "subfolder-index-frontmatter",
    severity: "error",
  },
  {
    checkFile: (file) =>
      readLogHeadings(file)
        .filter(({ date }) => date === undefined)
        .map(({ heading, line }) => ({
          line,
          message: `a log.md date heading must be YYYY-MM-DD (§9); found "${heading}"`,
        })),
    code: "E005",
    name: "log-date-heading",
    severity: "error",
  },
  {
    checkFile: (file) =>
      file.kind === "log" && file.doesOpenWithFence
        ? [{ line: 1, message: "log.md must have no frontmatter (§9)" }]
        : [],
    code: "E006",
    name: "log-frontmatter",
    severity: "error",
  },
  {
    checkFile: (file) =>
      readsFrontmatter(file) &&
      file.frontmatter.kind === "broken" &&
      file.frontmatter.isDuplicateKey
        ? [
            {
              line: file.frontmatter.line,
              message: "frontmatter repeats a key; keys must be unique (§4)",
            },
          ]
        : [],
    code: "E007",
    name: "frontmatter-unique-keys",
    severity: "error",
  },
  {
    checkFile: (file) =>
      withConcept(file, (parsed) => {
        const node = parsed.get("stale_after");
        const staleAfter = readTimestamp(node);

        return staleAfter !== undefined &&
          isValidTimestamp(staleAfter) &&
          isStale({ staleAfter })
          ? [
              {
                line: readNodeLine({ file, node }),
                message: `the concept is stale: stale_after ${staleAfter} has passed (§5.5)`,
              },
            ]
          : [];
      }),
    code: "I201",
    name: "stale",
    severity: "info",
  },
  {
    checkFile: (file) =>
      withConcept(file, (parsed) => {
        const generatedAt = readTimestamp(readGeneratedAt(parsed)[0]?.node);
        const times = readEvents(parsed)
          .filter(({ isComplete }) => isComplete)
          .map(({ at }) => readTimestamp(at) ?? "")
          .filter(isValidTimestamp);

        // `T001` says the same of a draft, and why, so only one finding
        // tells the owner the record needs signing off again.
        return readTimestamp(parsed.get("status")) === "draft" ||
          generatedAt === undefined ||
          !isValidTimestamp(generatedAt) ||
          times.length === 0 ||
          times.some(
            (verifiedAt) =>
              getRecordState({ generatedAt, verifiedAt }) === "verified"
          )
          ? []
          : [
              {
                line: readNodeLine({ file, node: parsed.get("verified") }),
                message:
                  "no verification is current: each verified event is older than generated.at, so consumers read the concept as unverified (§5.3)",
              },
            ];
      }),
    code: "I204",
    name: "no-current-verification",
    severity: "info",
  },
  {
    checkFile: (file) =>
      withConcept(file, (parsed) => [
        ...readGeneratedAt(parsed).flatMap(({ field, node }) =>
          checkTimestamp({ field, file, node })
        ),
        ...readEvents(parsed)
          .filter(({ isComplete }) => isComplete)
          .flatMap(({ at, index }) =>
            checkTimestamp({ field: `verified[${index}].at`, file, node: at })
          ),
        ...checkStaleAfter({ file, node: parsed.get("stale_after") }),
        ...checkSourceTimestamps(parsed),
      ]),
    code: "W101",
    name: "timestamp-format",
    severity: "warning",
  },
  {
    checkFile: (file) =>
      withConcept(file, (parsed) => {
        const generated = parsed.get("generated");

        return isBlank(generated) || readGeneratedBy(parsed).length > 0
          ? []
          : [
              {
                line: readNodeLine({ file, node: generated }),
                message: "generated is a mapping with a by field (§5.2)",
              },
            ];
      }),
    code: "W102",
    name: "generated-shape",
    severity: "warning",
  },
  {
    checkFile: (file) =>
      withConcept(file, (parsed) => [
        ...readGeneratedBy(parsed).flatMap((node) =>
          checkActor({ field: "generated.by", file, node })
        ),
        ...readEvents(parsed)
          .filter(({ isComplete }) => isComplete)
          .flatMap(({ by, index }) =>
            checkActor({ field: `verified[${index}].by`, file, node: by })
          ),
        ...checkSourceAuthors(parsed),
      ]),
    code: "W103",
    name: "actor-format",
    severity: "warning",
  },
  {
    checkFile: (file) =>
      withConcept(file, (parsed) =>
        readEvents(parsed)
          .filter(({ isComplete }) => !isComplete)
          .map(({ index, node }) => ({
            line: readNodeLine({ file, node }),
            message: `verified[${index}] needs by and at; consumers ignore it (§5.2)`,
          }))
      ),
    code: "W104",
    name: "verified-event-shape",
    severity: "warning",
  },
  {
    checkFile: (file) =>
      withConcept(file, (parsed) => {
        const status = parsed.get("status");
        const value = readTimestamp(status);

        return isBlank(status) || (value !== undefined && STATUSES.has(value))
          ? []
          : [
              {
                line: readNodeLine({ file, node: status }),
                message: `status is draft, stable, or deprecated; consumers treat ${value === undefined ? "this value" : `"${value}"`} as not current (§5.4)`,
              },
            ];
      }),
    code: "W105",
    name: "status-value",
    severity: "warning",
  },
  {
    checkFile: (file) => withConcept(file, (parsed) => checkFootnotes(parsed)),
    code: "W108",
    name: "footnote-source",
    severity: "warning",
  },
  {
    checkFile: (file) =>
      withConcept(file, (parsed) => {
        const tags = parsed.get("tags");

        if (isBlank(tags) || isSeq(tags)) {
          return [];
        }

        const value = readTimestamp(tags);

        return [
          {
            line: readNodeLine({ file, node: tags }),
            message:
              value === undefined
                ? "write tags as a YAML list of strings (§4.1)"
                : `write tags as a YAML list (§4.1, §11.2)${value.includes(",") ? `; consumers read it as the single tag "${value}"` : ""}`,
          },
        ];
      }),
    code: "W110",
    name: "tags-list",
    severity: "warning",
  },
  {
    checkBundle: (bundle) =>
      withEachFile({
        bundle,
        check: (file) =>
          file.kind === "index" || isConceptFile(file) ? checkLinks(file) : [],
      }),
    code: "W115",
    name: "link-target",
    severity: "warning",
  },
  {
    checkBundle: (bundle) =>
      withEachFile({
        bundle,
        check: (file, canFallBack) =>
          checkPathFields({ canFallBack, file, kind: "missing" }),
      }),
    checkFile: (file) =>
      withRootIndex(file, (parsed) => {
        const license = parsed.get("license");
        const value = readTimestamp(license);

        return value === undefined ||
          SPDX.test(value) ||
          resolvePath({ canFallBack: false, file, target: value }) !== "missing"
          ? []
          : [
              {
                line: readNodeLine({ file, node: license }),
                message: `license "${value}" is not an SPDX expression or a file in the bundle (§8.1)`,
              },
            ];
      }),
    code: "W116",
    name: "path-target",
    severity: "warning",
  },
  {
    checkFile: (file) => [
      ...withConcept(file, (parsed) =>
        TEXT_KEYS.flatMap((key) =>
          checkQuoted({ file, key, node: parsed.get(key) })
        )
      ),
      ...withRootIndex(file, (parsed) =>
        checkQuoted({
          file,
          key: "okf_version",
          node: parsed.get("okf_version"),
        })
      ),
    ],
    code: "W117",
    name: "string-quoted",
    severity: "warning",
  },
  {
    checkFile: (file) => {
      const hits: RuleHit[] = [];
      let newer: string | undefined;

      for (const { date, line } of readLogHeadings(file)) {
        if (date !== undefined && newer !== undefined && date > newer) {
          hits.push({
            line,
            message: `log.md puts the newest date first (§9); ${date} follows ${newer}`,
          });
        }

        newer = date ?? newer;
      }

      return hits;
    },
    code: "W118",
    name: "log-date-order",
    severity: "warning",
  },
  {
    checkBundle: (bundle) =>
      withEachFile({
        bundle,
        check: (file, canFallBack) =>
          checkPathFields({ canFallBack, file, kind: "fallback" }),
      }),
    code: "W119",
    name: "path-root-fallback",
    severity: "warning",
  },
  {
    checkFile: (file) => {
      if (file.kind !== "markdown") {
        return [];
      }

      if (file.frontmatter.kind === "absent") {
        return [
          {
            line: 1,
            message: "not a concept: the file has no frontmatter (§3.2)",
          },
        ];
      }

      const parsed = readParsed(file);

      return parsed !== undefined && !isConcept(parsed)
        ? [
            {
              line: 1,
              message:
                "not a concept: the frontmatter has no non-empty type (§3.2)",
            },
          ]
        : [];
    },
    code: "W120",
    name: "not-a-concept",
    severity: "warning",
  },
  {
    checkFile: (file) =>
      withConcept(file, (parsed) =>
        [
          ...readGeneratedAt(parsed),
          ...readEvents(parsed)
            .filter(({ isComplete }) => isComplete)
            .map(({ at, index }) => ({
              field: `verified[${index}].at`,
              node: at,
            })),
        ].flatMap(({ field, node }) =>
          isDateOnly(readTimestamp(node) ?? "")
            ? [
                {
                  line: readNodeLine({ file, node }),
                  message: `write ${field} as a date-time, because consumers compare generated.at with verified[].at (§5)`,
                },
              ]
            : []
        )
      ),
    code: "W122",
    name: "date-only-trust-time",
    severity: "warning",
  },
  {
    checkFile: (file) =>
      withConcept(file, (parsed) => {
        const supersededBy = parsed.get("superseded_by");

        return isBlank(supersededBy) ||
          readTimestamp(parsed.get("status")) === "deprecated"
          ? []
          : [
              {
                line: readNodeLine({ file, node: supersededBy }),
                message:
                  "superseded_by has a meaning only with status: deprecated (§5.4)",
              },
            ];
      }),
    code: "W123",
    name: "superseded-by-status",
    severity: "warning",
  },
  {
    checkBundle: checkBundleVersion,
    checkFile: (file) => {
      if (file.kind !== "index" || !file.isAtBundleRoot) {
        return [];
      }

      if (file.frontmatter.kind === "absent") {
        return [
          {
            line: 1,
            message:
              'give the root index.md frontmatter with okf_version: "0.3" (§8.1)',
          },
        ];
      }

      return withRootIndex(file, (parsed) =>
        isBlank(parsed.get("okf_version"))
          ? [
              {
                line: 1,
                message: 'add okf_version: "0.3" to the root index.md (§8.1)',
              },
            ]
          : []
      );
    },
    code: "W125",
    name: "bundle-version",
    severity: "warning",
  },
];

/**
 * The spec rules, by code: every rule upstream's `validate.py` runs at the
 * pinned commit but `I203`, which `check-rules.md` rejects.
 */
export const SPEC_RULES: readonly CheckRule[] = [
  ...CORE_SPEC_RULES,
  ...COMPUTATION_SPEC_RULES,
  ...SOURCE_SPEC_RULES,
].sort((left, right) => (left.code < right.code ? -1 : 1));
