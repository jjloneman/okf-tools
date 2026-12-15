/*
 * The spec rules on an Attested Computation's contract (§10.2) and its
 * computation (§10.3), each worded as upstream's `validate.py` words its
 * finding at the pinned commit.
 *
 * - They run only on a concept whose `type` is exactly
 *   `Attested Computation`, as upstream compares it.
 *
 * - The `Computation` section's fences and headings are read as okf-tools
 *   reads Markdown elsewhere, by CommonMark, where upstream takes any indent.
 */

import { isMap, isSeq } from "yaml";

import type { CheckRule, RuleHit } from "./check-engine.ts";

import { type CheckedFile, readNodeLine } from "./check-file.ts";
import { isBlank, readTimestamp } from "./frontmatter/values.ts";
import { listFencedLines, listFenceStarts } from "./markdown-code.ts";
import { findBodyStart, splitLines } from "./markdown.ts";
import { type ParsedFile, readListItems, withConcept } from "./spec-readers.ts";

/** An ATX heading, up to three spaces in, with its level and its text. */
const ATX_HEADING =
  /^ {0,3}(?<marks>#{1,6})(?:[\t ]+(?<text>.*?))?(?:[\t ]+#+)?[\t ]*$/u;

/** The `type` §10.1 gives a sanctioned computation. */
export const ATTESTED_COMPUTATION = "Attested Computation";

/** The contract keys whose value is a mapping with a `resource` (§10.2). */
export const RESOURCE_HOLDERS = ["attester", "executor"] as const;

/** The spec rules on Attested Computations, by code. */
export const COMPUTATION_SPEC_RULES: readonly CheckRule[] = [
  {
    checkFile: (file) =>
      withComputation(file, (parsed) => {
        const runtime = parsed.get("runtime");

        return isBlank(runtime)
          ? [
              {
                line: readKeyLine({ key: "runtime", parsed }),
                message: "an Attested Computation needs runtime (§10.2)",
              },
            ]
          : [];
      }),
    code: "W111",
    name: "computation-runtime",
    severity: "warning",
  },
  {
    checkFile: (file) =>
      withComputation(file, (parsed) => {
        const computation = parsed.get("computation");
        const fences = readComputationFences(file);

        if (!isBlank(computation)) {
          return fences.length === 0
            ? []
            : [
                {
                  line: readNodeLine({ file, node: computation }),
                  message:
                    "with a computation field, do not also put a fenced block in the Computation section (§10.3)",
                },
              ];
        }

        return fences.length === 0
          ? [
              {
                line: readKeyLine({ key: "computation", parsed }),
                message:
                  "no computation: no computation field and no fenced block in a Computation section, so the concept is not attestable (§10.3)",
              },
            ]
          : [];
      }),
    code: "W112",
    name: "computation-given",
    severity: "warning",
  },
  {
    checkFile: (file) =>
      withComputation(file, (parsed) =>
        readListItems({ parsed, value: parsed.get("parameters") }).flatMap(
          (node, index) =>
            isMap(node) &&
            !isBlank(parsed.read(node, "name")) &&
            !isBlank(parsed.read(node, "type"))
              ? []
              : [
                  {
                    line: readNodeLine({ file, node }),
                    message: `parameters[${String(index)}] needs name and type (§10.2)`,
                  },
                ]
        )
      ),
    code: "W113",
    name: "parameter-shape",
    severity: "warning",
  },
  {
    checkFile: (file) =>
      withComputation(file, (parsed) =>
        RESOURCE_HOLDERS.flatMap((key) => {
          const node = parsed.get(key);

          if (isBlank(node)) {
            return [];
          }

          if (!isMap(node) || isBlank(parsed.read(node, "resource"))) {
            return [
              {
                line: readNodeLine({ file, node }),
                message: `${key} is a mapping with a resource field (§10.2)`,
              },
            ];
          }

          const receipt = parsed.read(node, "receipt");

          return key === "executor" && !isSeq(receipt)
            ? [
                {
                  line: readNodeLine({ file, node: receipt ?? node }),
                  message:
                    "executor.receipt lists the fields that a run returns (§10.2)",
                },
              ]
            : [];
        })
      ),
    code: "W114",
    name: "contract-resource",
    severity: "warning",
  },
  {
    checkFile: (file) =>
      withComputation(file, (parsed) => {
        const fences = readComputationFences(file);
        const ignored = fences[1];

        return isBlank(parsed.get("computation")) && ignored !== undefined
          ? [
              {
                line: ignored,
                message: `put exactly one fenced block in the Computation section; consumers use the first of ${String(fences.length)} (§10.3)`,
              },
            ]
          : [];
      }),
    code: "W126",
    name: "computation-one-fence",
    severity: "warning",
  },
  {
    checkFile: (file) =>
      withComputation(file, (parsed) =>
        isBlank(parsed.get("attester"))
          ? [
              {
                line: readKeyLine({ key: "attester", parsed }),
                message:
                  "without an attester, consumers cannot show values from this computation as attested (§10.2)",
              },
            ]
          : []
      ),
    code: "I205",
    name: "no-attester",
    severity: "info",
  },
];

/** Whether a parsed file is an Attested Computation (§10.1). */
export function isAttestedComputation(parsed: ParsedFile): boolean {
  return readTimestamp(parsed.get("type")) === ATTESTED_COMPUTATION;
}

/**
 * Read the 1-based line of each fenced block in a body's `Computation`
 * section (§10.3): from the first heading named `Computation`, at any ATX
 * level and in any case, to the next heading of the same or a higher level.
 */
export function readComputationFences(file: CheckedFile): number[] {
  const bodyStart = findBodyStart(file.text);
  const body = file.text.slice(bodyStart);
  const lineOffset = file.text.slice(0, bodyStart).split("\n").length - 1;
  const fenced = listFencedLines(body);
  const starts = new Set(listFenceStarts(body));
  const fences: number[] = [];
  let level: number | undefined;

  for (const [index, { content }] of splitLines(body).entries()) {
    if (fenced[index] === true) {
      if (level !== undefined && starts.has(index)) {
        fences.push(lineOffset + index + 1);
      }

      continue;
    }

    const heading = ATX_HEADING.exec(content)?.groups;

    if (heading?.marks === undefined) {
      continue;
    }

    const depth = heading.marks.length;

    if (level !== undefined && depth <= level) {
      break;
    }

    if (
      level === undefined &&
      heading.text?.trim().toLowerCase() === "computation"
    ) {
      level = depth;
    }
  }

  return fences;
}

/**
 * Read the line of a key for a finding about it: its value's, or, when the
 * key is absent, the `type` line that makes the concept a computation.
 */
function readKeyLine(params: {
  /** The key. @example "runtime" */
  key: string;

  /** The parsed file. @example `readParsed(file)` */
  parsed: ParsedFile;
}): number {
  const { key, parsed } = params;
  const node = parsed.get(key);

  return readNodeLine({
    file: parsed.file,
    node: node === undefined ? parsed.get("type") : node,
  });
}

/**
 * Run a check over an Attested Computation's frontmatter, or find nothing in
 * any other file.
 */
function withComputation(
  file: CheckedFile,
  check: (parsed: ParsedFile) => RuleHit[]
): RuleHit[] {
  return withConcept(file, (parsed) =>
    isAttestedComputation(parsed) ? check(parsed) : []
  );
}
