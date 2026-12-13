import { log, multiselect } from "@clack/prompts";
import { describe, expect, test, vi } from "vitest";

import { useInteractiveRepo } from "#test/interactive";
import { record, VERIFIED_BY } from "#test/repo";

import { runInteractive } from "./interactive.ts";

vi.mock(import("@clack/prompts"), async (importOriginal) =>
  (await import("#test/clack")).mockClack(importOriginal)
);

/** The scratch repo, and the context for both bundles in it. */
const { context, repo } = useInteractiveRepo();

describe("runInteractive, for a record whose cited file changed", () => {
  test("lists it to sign off again, and names the change before confirming", async () => {
    // Given - a signed-off record, then a commit to the file it cites
    repo.write("src/a.ts", "export const a = 1;\n");

    repo.write(
      "docs/decisions/e.md",
      record([
        "type: Decision",
        "title: E",
        "sources:",
        "  - id: a",
        "    resource: ../../src/a.ts",
        "    title: src/a.ts",
        "status: stable",
        "generated: { by: claude-code/model, at: 2026-10-01T10:00:00Z }",
        `verified: { by: ${VERIFIED_BY}, at: 2026-10-02T10:00:00Z }`,
      ])
    );

    repo.commitAll("add e");
    repo.write("src/a.ts", "export const a = 2;\n");
    repo.commitAll("change a");

    // When - running and accepting every prompt
    const code = await runInteractive(context());

    // Then - it can be picked, the change is named, and it's signed again
    expect(code).toBe(0);

    expect(vi.mocked(multiselect).mock.calls[0]?.[0].options).toContainEqual(
      expect.objectContaining({
        disabled: false,
        hint: "a file it cites changed since its last sign-off",
        label: "E — e.md",
      })
    );

    expect(log.warn).toHaveBeenCalledWith(
      expect.stringMatching(
        /^docs\/decisions\/e\.md: source \.\.\/\.\.\/src\/a\.ts changed in /u
      )
    );

    expect(repo.read("docs/decisions/e.md")).not.toContain(
      "at: 2026-10-02T10:00:00Z"
    );
  });
});
