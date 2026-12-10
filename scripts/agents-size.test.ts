import { execFileSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

/** The repo's root, one folder up from this file. */
const ROOT = fileURLToPath(new URL("..", import.meta.url));

/**
 * The owner's limit for agent docs, 24 KiB in bytes.
 *
 * - Codex stops reading `AGENTS.md` files at 32 KiB combined, its default
 *   `project_doc_max_bytes`, so this leaves 8 KiB of headroom (see
 *   docs/decisions/agent-docs.md).
 */
const LIMIT_BYTES = 24 * 1024;

describe("the repo's AGENTS.md files", () => {
  test("stay under 24 KiB in bytes, combined", () => {
    // Given - every AGENTS.md git tracks that's still on disk, nested included
    const paths = execFileSync(
      "git",
      ["ls-files", "-z", "--", ":(glob)**/AGENTS.md"],
      { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }
    )
      .split("\0")
      .filter((file) => file !== "" && existsSync(path.join(ROOT, file)));

    // When - adding up their sizes in bytes, not characters
    const sizes = paths.map((file) => ({
      bytes: statSync(path.join(ROOT, file)).size,
      path: file,
    }));
    const total = sizes.reduce((sum, { bytes }) => sum + bytes, 0);

    // Then - the root one is counted, and the total is under the limit
    expect(paths).toContain("AGENTS.md");

    expect(
      total,
      `${sizes.map(({ bytes, path }) => `${path}: ${bytes}`).join(", ")}. Move what only one area needs to a doc under docs/ that AGENTS.md links.`
    ).toBeLessThan(LIMIT_BYTES);
  });
});
