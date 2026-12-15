/*
 * What Prettier writes when it re-indents a body's lists must read as a
 * trivial edit, as long as the code in them keeps its characters, so a
 * signed-off record stays signed off after a repo's formatter runs.
 */

import { format } from "prettier";
import { describe, expect, test } from "vitest";

import { isTrivialEdit } from "./trivial-edit.ts";

/** A fabricated body shaped like a decision: a list holding a fence. */
const BODY = [
  "# How lists are laid out",
  "",
  "- **The recommended layout is a block list:**",
  "",
  "  ```yaml",
  "  items:",
  "    - first",
  "    - second",
  "  ```",
  "",
  "  - **Rejected:** a flow list, which wraps past 80 columns.",
  "  - **Rejected:** no layout at all.",
  "",
  "- **Records keep any layout.** The tools read them all.[^tools]",
  "",
  "[^tools]: The readers.",
  "",
].join("\n");

/** Format a body as Prettier does at `tabWidth: 4`, with the options given. */
async function prettify(params: {
  /** Whether Prettier formats the code in fences too. @example "off" */
  embeddedLanguageFormatting: "auto" | "off";
}): Promise<string> {
  return format(BODY, { ...params, parser: "markdown", tabWidth: 4 });
}

describe("isTrivialEdit, after Prettier at tabWidth 4", () => {
  test("reads a list re-indented with its fence as trivial", async () => {
    // Given - the body re-indented, the fence's code left as it is
    const after = await prettify({ embeddedLanguageFormatting: "off" });

    // When - comparing the two
    const isTrivial = isTrivialEdit({ after, before: BODY });

    // Then - the fence moved four columns in, and read as formatting
    expect(after).toContain("    ```yaml\n    items:\n      - first\n");
    expect(isTrivial).toBe(true);
  });

  test("reads the fence's own code re-indented as a change", async () => {
    // Given - the body re-indented, and the YAML in its fence too
    const after = await prettify({ embeddedLanguageFormatting: "auto" });

    // When - comparing the two
    const isTrivial = isTrivialEdit({ after, before: BODY });

    // Then - the YAML's items moved past the fence, a change to its code
    expect(after).toContain("    items:\n        - first\n");
    expect(isTrivial).toBe(false);
  });

  test.each([
    {
      body: "[a]:\n  b.md\n",
      description: "a target on its label's next line",
    },
    { body: "> <div>\n[a]: b.md\n", description: "a definition after a quote" },
  ])("reads $description, formatted, as trivial", async ({ body }) => {
    // Given - the body as Prettier writes it
    const after = await format(body, { parser: "markdown" });

    // When - comparing the two
    const isTrivial = isTrivialEdit({ after, before: body });

    // Then - the definition on one line, read as formatting
    expect(after).toContain("[a]: b.md\n");
    expect(isTrivial).toBe(true);
  });
});
