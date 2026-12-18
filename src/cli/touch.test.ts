import { describe, expect, test } from "vitest";

import { useCli } from "#test/cli";
import { STAMP_BY } from "#test/records";
import { draftRecord, record } from "#test/repo";

import { EXIT_CODES } from "../exit-codes.ts";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo, runOkf } = useCli();

describe("run as okf touch", () => {
  test("refuses -h where --bundle's value should be", async () => {
    // Given - a draft
    repo.write("docs/decisions/a.md", draftRecord("A"));

    // When - passing -h where --bundle's value should be
    const code = await runOkf({
      args: [
        "touch",
        "docs/decisions/a.md",
        "--by",
        STAMP_BY,
        "--bundle",
        "-h",
      ],
    });

    // Then - a usage error saying how to pass it, and the record as it was
    expect(code).toBe(EXIT_CODES.failure);
    expect(infos).toStrictEqual([]);
    expect(errors.join("\n")).toMatch(/--bundle=-XYZ[\s\S]*usage: okf touch/u);
    expect(repo.read("docs/decisions/a.md")).toBe(draftRecord("A"));
  });

  test("lays out a new generated as okf.style asks", async () => {
    // Given - okf.style set to block, and a record with no generated
    repo.write(
      "package.json",
      JSON.stringify({
        okf: {
          bundles: ["docs/decisions"],
          style: "block",
          verifiedBy: "human:jjloneman",
        },
      })
    );

    repo.write(
      "docs/decisions/a.md",
      record(["type: Decision", 'title: "A"', "status: draft"])
    );

    // When - re-stamping it
    const code = await runOkf({
      args: ["touch", "docs/decisions/a.md", "--by", STAMP_BY],
    });

    // Then - generated a block mapping, by and at on lines of their own
    expect(code).toBe(EXIT_CODES.ok);

    expect(repo.read("docs/decisions/a.md")).toMatch(
      new RegExp(
        `^generated:\\n {2}by: "${STAMP_BY}"\\n {2}at: "\\S+"\\n`,
        "mu"
      )
    );
  });
});
