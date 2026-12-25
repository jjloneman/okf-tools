/*
 * Which side's `status` a merge takes when it keeps a sign-off: the side that
 * holds the sign-off, and only while the sign-off is current.
 */

import { beforeEach, describe, expect, test } from "vitest";

import { turnOnDriver, useMergeDriver } from "#test/merge-driver";
import { MOVE_FROM } from "#test/records";

import { EXIT_CODES } from "./exit-codes.ts";

/** The current test's scratch repo, the lines each run prints, and `okf`. */
const { infos, merge, repo, runOkf } = useMergeDriver();

/** A sign-off after the record's `generated.at`. */
const CURRENT = "{ by: human:a, at: 2026-10-02T00:00:00Z }";

/** A sign-off before the record's `generated.at`. */
const OLD = "{ by: human:a, at: 2026-09-01T00:00:00Z }";

/** A sign-off no clock has reached. */
const AHEAD = "{ by: human:a, at: 2999-01-01T00:00:00Z }";

/** A later sign-off by someone else. */
const LATER = "{ by: human:b, at: 2026-10-03T00:00:00Z }";

/** The record before anyone signed it off. */
const DRAFT = record({ status: "draft" });

/** The draft as `okf verify` signs it off. */
const SIGNED = record({ status: "stable", verified: CURRENT });

/** List the `T002` lines `okf check` prints for the record as given. */
async function findVerifiedDrafts(text: string): Promise<string[]> {
  repo.write(MOVE_FROM, text);
  infos.length = 0;

  await runOkf({ args: ["check", "--format", "json"] });

  return infos.join("\n").match(/T002/gu) ?? [];
}

/** A fabricated record whose text never changes, with its stamps as given. */
function record(stamps: {
  /** Its `generated` value. @example `"{ by: a/1 }"` */
  generated?: string;

  /** Its re-stamp's reason, if it has one. @example "a merge" */
  reason?: string;

  /** Its `status`, if it has one. @example "draft" */
  status?: string;

  /** Its `verified` value, if it has one. @example `CURRENT` */
  verified?: string;
}): string {
  const {
    generated = "{ by: claude-code/2.1.316, at: 2026-10-01T15:00:00Z }",
    reason,
    status,
    verified,
  } = stamps;

  return [
    "---",
    "type: Decision",
    "title: A",
    "description: About A.",
    ...(status === undefined ? [] : [`status: ${status}`]),
    `generated: ${generated}`,
    ...(verified === undefined ? [] : [`verified: ${verified}`]),
    ...(reason === undefined ? [] : [`x-okf-restamp-reason: ${reason}`]),
    "---\n\n# A\n\nText.\n",
  ].join("\n");
}

describe("okf merge-driver keeping one side's sign-off", () => {
  test.each([
    {
      base: "",
      description: "signed off a record both sides added",
      other: DRAFT,
      signed: SIGNED,
    },
    {
      base: "",
      description: "signed off a record with no status",
      other: DRAFT,
      signed: record({ verified: CURRENT }),
    },
    {
      base: "",
      description: "signed off a draft that says why it was re-stamped",
      other: record({ reason: "a merge", status: "draft" }),
      signed: SIGNED,
    },
    {
      base: DRAFT,
      description: "signed off a draft whose status the other took out",
      other: record({}),
      signed: SIGNED,
    },
    {
      base: SIGNED,
      description: "signed off what the other revoked its sign-off from",
      other: DRAFT,
      signed: record({ status: "stable", verified: LATER }),
    },
    {
      base: "",
      description: "holds, as stable, a sign-off the other holds as a draft",
      other: record({
        status: "draft",
        verified: '{ by: human:a, at: "2026-10-02T00:00:00.000Z" }',
      }),
      signed: SIGNED,
    },
  ])(
    "takes the status of the side that $description",
    async ({ base, other, signed }) => {
      // Given - each way round: the signed-off side as ours, then as theirs
      const sides = [
        { ours: signed, theirs: other },
        { ours: other, theirs: signed },
      ];

      for (const { ours, theirs } of sides) {
        // When - merging
        const code = await merge({ base, ours, theirs });

        // Then - the signed-off side's fields, which okf check passes
        const merged = repo.read("ours");

        expect(code).toBe(EXIT_CODES.ok);
        expect(readStampLines(merged)).toStrictEqual(readStampLines(signed));
        await expect(findVerifiedDrafts(merged)).resolves.toStrictEqual([]);
      }
    }
  );

  test.each([
    { description: "older than the record's last change", verified: OLD },
    { description: "ahead of the clock", verified: AHEAD },
  ])(
    "leaves our draft a draft beside a sign-off $description",
    async ({ verified }) => {
      // Given - their side stable, on a sign-off that isn't current
      const theirs = record({ status: "stable", verified });

      // When - merging it into our draft
      const code = await merge({ base: "", ours: DRAFT, theirs });

      // Then - still a draft, with the sign-off as history
      const merged = repo.read("ours");

      expect(code).toBe(EXIT_CODES.ok);
      expect(merged).toContain("status: draft\n");
      expect(merged).toContain("verified:");
      await expect(findVerifiedDrafts(merged)).resolves.toStrictEqual([]);
    }
  );

  test("writes their status where our side wrote its own", async () => {
    // Given - our draft with status last, under tags, and their sign-off
    // with status above tags, as the ancestor had it
    const ours = record({}).replace(
      "\n---\n\n",
      "\ntags: [a]\nstatus: draft\n---\n\n"
    );
    const [base, theirs] = [DRAFT, SIGNED].map((text) =>
      text.replace("generated:", "tags: [a]\ngenerated:")
    ) as [string, string];

    // When - merging their sign-off
    const code = await merge({ base, ours, theirs });

    // Then - stable, still under our tags
    expect(code).toBe(EXIT_CODES.ok);

    expect(repo.read("ours")).toContain(
      "\ntags: [a]\nstatus: stable\nverified:"
    );
  });

  test("leaves our draft a draft when we revoked their only sign-off", async () => {
    // Given - a sign-off we revoked, and they only quoted their generated
    const theirs = SIGNED.replace(
      "claude-code/2.1.316",
      '"claude-code/2.1.316"'
    );

    // When - merging
    const code = await merge({ base: SIGNED, ours: DRAFT, theirs });

    // Then - our draft, since the sign-off is gone
    expect(code).toBe(EXIT_CODES.ok);
    expect(repo.read("ours")).toBe(DRAFT);
  });

  test("leaves a sign-off of an earlier version a draft", async () => {
    // Given - our re-stamp of the record, and their sign-off from before it
    const ours = record({
      generated: "{ by: claude-code/2.1.316, at: 2026-10-05T00:00:00Z }",
      status: "draft",
    });

    // When - merging
    const code = await merge({ base: DRAFT, ours, theirs: SIGNED });

    // Then - re-stamped as changed, as a draft
    expect(code).toBe(EXIT_CODES.ok);
    expect(repo.read("ours")).toContain("status: draft\n");
    expect(repo.read("ours")).toContain("x-okf-restamp-reason:");
  });

  test("keeps the sign-off in a verified it can't edit", async () => {
    // Given - one sign-off with a comment on every side, its status set back
    // to draft on ours, and generated quoted on theirs
    const verified = `${CURRENT} # in person`;
    const base = record({ status: "stable", verified });
    const ours = base.replace("status: stable", "status: draft");
    const theirs = base.replace("claude-code/2.1.316", '"claude-code/2.1.316"');

    // When - merging
    const code = await merge({ base, ours, theirs });

    // Then - merged, with the status that goes with the sign-off
    expect(code).toBe(EXIT_CODES.ok);
    expect(repo.read("ours")).toBe(base);
  });
});

describe("git merge of a signed-off branch and a draft", () => {
  beforeEach(() => {
    turnOnDriver(repo);
    repo.write("docs/decisions/index.md", '---\nokf_version: "0.3"\n---\n');
    repo.commitAll("add the bundle");
  });

  test.each([
    { description: "the branch", ours: DRAFT, theirs: SIGNED },
    { description: "main", ours: SIGNED, theirs: DRAFT },
  ])(
    "commits the record as $description signed it off",
    async ({ ours, theirs }) => {
      // Given - the same new record on both, signed off on one
      repo.git("switch", "--quiet", "--create", "side");
      repo.write(MOVE_FROM, theirs);
      repo.commitAll("theirs");
      repo.git("switch", "--quiet", "main");
      repo.write(MOVE_FROM, ours);
      repo.commitAll("ours");

      // When - merging the branch
      repo.git("merge", "--no-edit", "side");

      // Then - the signed-off record, which okf check passes
      const merged = repo.read(MOVE_FROM);

      expect(merged).toBe(SIGNED);
      await expect(findVerifiedDrafts(merged)).resolves.toStrictEqual([]);
    }
  );
});

/** Read a record's `status` and re-stamp reason lines. */
function readStampLines(text: string): string[] {
  return text
    .split("\n")
    .filter((line) => /^(?:status|x-okf-restamp-reason):/u.test(line));
}
