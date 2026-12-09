import { describe, expect, test } from "vitest";

import { useCli } from "#test/cli";
import { STAMP_BY } from "#test/records";
import { draftRecord } from "#test/repo";

import { EXIT_CODES } from "../exit-codes.ts";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo, runOkf } = useCli();

describe("run as okf touch", () => {
  test("refuses -h where --reason's value should be", async () => {
    // Given - a draft
    repo.write("docs/decisions/a.md", draftRecord("A"));

    // When - passing -h where --reason's value should be
    const code = await runOkf({
      args: [
        "touch",
        "docs/decisions/a.md",
        "--by",
        STAMP_BY,
        "--reason",
        "-h",
      ],
    });

    // Then - a usage error saying how to pass it, and the record as it was
    expect(code).toBe(EXIT_CODES.failure);
    expect(infos).toStrictEqual([]);
    expect(errors.join("\n")).toMatch(/--reason=-XYZ[\s\S]*usage: okf touch/u);
    expect(repo.read("docs/decisions/a.md")).toBe(draftRecord("A"));
  });
});
