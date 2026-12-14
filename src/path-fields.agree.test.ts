import { describe, expect, test } from "vitest";

import { readCheckedFile } from "./check-file.ts";
import { isScopeDescriptor, listPathFields } from "./migrate-paths.ts";
import { readPathFields } from "./spec-checks.ts";
import { readParsed } from "./spec-readers.ts";

/*
 * `okf check` warns about the path fields `okf mv` and `okf migrate`
 * rewrite, so a field one reads and the other skips is either never checked
 * or never fixed.
 *
 * - The check reads `computation`, `executor.resource` and
 *   `attester.resource` only in an Attested Computation, as upstream does,
 *   where the rewrites take them in any concept.
 *
 * - The check follows an alias, which the rewrites leave alone, since
 *   rewriting it would change every field that names its anchor.
 *
 * - The check skips a plain number or boolean, which isn't text to YAML's
 *   core schema, as upstream skips a value that isn't a string.
 */
describe("the check's path fields and the rewrites'", () => {
  test.each([
    {
      description: "every field of an Attested Computation",
      different: [],
      lines: [
        "type: Attested Computation",
        "resource: /a.md",
        "superseded_by: /b.md",
        "computation: /c.sql",
        "executor: { resource: /run.md }",
        "attester: { resource: /attest.py }",
        "sources:",
        "  - resource: /d.md",
        "  - resource: all queries in X",
        "  - resource: https://e.example",
      ],
    },
    {
      description: "a bare mapping as the one source",
      different: [],
      lines: ["type: Decision", "sources: { resource: /d.md }"],
    },
    {
      description: "the §10 fields in a concept of another type",
      different: ["attester.resource", "computation", "executor.resource"],
      lines: [
        "type: Decision",
        "computation: /c.sql",
        "executor: { resource: /run.md }",
        "attester: { resource: /attest.py }",
      ],
    },
    {
      description: "a plain number, which the check reads as no path",
      different: ["resource"],
      lines: ["type: Decision", "resource: 123"],
    },
    {
      description: "an alias",
      different: ["resource"],
      lines: ["type: Decision", "x-r: &r /a.md", "resource: *r"],
    },
  ])("agree on $description", ({ different, lines }) => {
    // Given - a record with those fields
    const file = readCheckedFile({
      bundleDir: "kb",
      doesExist: () => true,
      filePath: "kb/a.md",
      text: `---\n${lines.join("\n")}\n---\n# A\n`,
    });
    const parsed = readParsed(file);

    if (parsed === undefined || file.frontmatter.kind !== "parsed") {
      throw new Error("the record's frontmatter doesn't parse");
    }

    // When - each lists its fields, the rewrites' scope descriptors dropped
    const checked = readPathFields(parsed).map(({ field }) => field);
    const rewritten = listPathFields(file.frontmatter.doc)
      .filter(
        ({ keys, node }) =>
          !isScopeDescriptor({ keys, written: String(node.value) })
      )
      .map(({ keys }) => nameField(keys));

    // Then - only the named fields differ
    expect(
      [
        ...rewritten.filter((field) => !checked.includes(field)),
        ...checked.filter((field) => !rewritten.includes(field)),
      ].sort()
    ).toStrictEqual(different);
  });
});

/** Name a rewrite's field as the check's messages do. */
function nameField(keys: readonly (number | string)[]): string {
  return keys[0] === "sources" && keys.length === 2
    ? "sources[0].resource"
    : keys
        .map((key) => (typeof key === "number" ? `[${String(key)}]` : key))
        .join(".")
        .replaceAll(".[", "[");
}
