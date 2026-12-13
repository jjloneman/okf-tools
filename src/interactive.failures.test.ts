import { cancel, confirm, multiselect } from "@clack/prompts";
import { chmodSync, unlinkSync } from "node:fs";
import path from "node:path";
import { describe, expect, test, vi } from "vitest";

import { useInteractiveRepo } from "#test/interactive";
import { draftRecord } from "#test/repo";

import { runInteractive } from "./interactive.ts";

vi.mock(import("@clack/prompts"), async (importOriginal) =>
  (await import("#test/clack")).mockClack(importOriginal)
);

/** The scratch repo, and the context for both bundles in it. */
const { context, repo } = useInteractiveRepo();

describe("runInteractive, when a file or git call fails", () => {
  test("closes the prompts naming a record deleted while the prompt is open", async () => {
    // Given - the person deletes a draft before confirming
    vi.mocked(confirm).mockImplementation(() => {
      unlinkSync(path.join(repo.root, "docs/decisions/a.md"));

      return Promise.resolve(true);
    });

    // When - running
    const code = await runInteractive(context());

    // Then - a failure naming the record, and the other draft untouched
    expect(code).toBe(1);

    const record = String.raw`^docs\/decisions\/a\.md`;
    const failure = String.raw` can't be read any more: ENOENT[^\n]*`;
    const outcome = String.raw`\nNo files changed\.$`;

    expect(cancel).toHaveBeenCalledWith(
      expect.stringMatching(
        new RegExp(String.raw`${record}${failure}${outcome}`, "u")
      )
    );

    expect(repo.read("docs/references/c.md")).toBe(draftRecord("C"));
  });

  test("closes the prompts naming a bundle that can't be listed", async () => {
    // Given - a bundle with no read permission
    const bundle = path.join(repo.root, "docs/references");

    chmodSync(bundle, 0o000);

    try {
      // When - running
      const code = await runInteractive(context());

      // Then - a failure naming the bundle, before any prompt
      expect(code).toBe(1);

      expect(cancel).toHaveBeenCalledWith(
        expect.stringMatching(/^docs\/references can't be listed: EACCES/u)
      );

      expect(multiselect).not.toHaveBeenCalled();
    } finally {
      chmodSync(bundle, 0o755);
    }
  });

  test("closes the prompts naming the bundles when git status fails", async () => {
    // Given - an index git can't read
    repo.write(".git/index", "garbage\n");

    // When - running
    const code = await runInteractive(context());

    // Then - a failure naming the bundles and git's reason, before any prompt
    expect(code).toBe(1);

    expect(cancel).toHaveBeenCalledWith(
      "Couldn't read git status for docs/decisions, docs/references: fatal: .git/index: index file smaller than expected"
    );

    expect(multiselect).not.toHaveBeenCalled();
  });
});
