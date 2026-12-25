/*
 * Which side's `status` a merge takes when it keeps the stamps.
 *
 * - With a sign-off it keeps: the side that holds the sign-off, and only
 *   while the sign-off is current.
 *
 * - Once the sides revoked every sign-off: a side that's a `draft`.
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

/** A sign-off whose time can't be read. */
const UNDATED = "{ by: human:a, at: soon }";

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

/** Write `verified` events as a block list, for `record`'s `verified`. */
function list(...events: string[]): string {
  return events.map((event) => `\n  - ${event}`).join("");
}

/** Quote a record's `generated.by`, as `okf format` does. */
function quoteGenerated(text: string): string {
  return text.replace("claude-code/2.1.316", '"claude-code/2.1.316"');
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

describe("okf merge-driver once the sides revoked every sign-off", () => {
  test.each([
    {
      base: SIGNED,
      description: "one side revoked, and the other only quoted generated",
      kept: quoteGenerated(SIGNED),
      revoked: DRAFT,
    },
    {
      base: record({ status: "stable", verified: list(CURRENT, LATER) }),
      description: "each side took out from another signer, one set to draft",
      kept: record({ status: "stable", verified: list(LATER) }),
      revoked: record({ status: "draft", verified: list(CURRENT) }),
    },
    {
      base: record({ status: "stable", verified: list(OLD, CURRENT) }),
      description: "one side revoked, leaving an older one as history",
      kept: quoteGenerated(
        record({ status: "stable", verified: list(OLD, CURRENT) })
      ),
      revoked: record({ status: "draft", verified: list(OLD) }),
    },
    {
      base: SIGNED,
      description: "one side revoked, and the other took its status out",
      kept: quoteGenerated(record({ verified: CURRENT })),
      revoked: DRAFT,
    },
    {
      base: record({ verified: CURRENT }),
      description: "one side revoked, and the other wrote it stable",
      kept: quoteGenerated(SIGNED),
      revoked: DRAFT,
    },
    {
      base: record({ status: "stable", verified: "{ by: human:a }" }),
      description: "one side revoked, which had no time",
      kept: quoteGenerated(
        record({ status: "stable", verified: "{ by: human:a }" })
      ),
      revoked: DRAFT,
    },
    {
      base: record({ status: "stable", verified: UNDATED }),
      description: "one side revoked, whose time can't be read",
      kept: quoteGenerated(record({ status: "stable", verified: UNDATED })),
      revoked: DRAFT,
    },
    {
      base: SIGNED,
      description: "one side revoked, leaving an empty list",
      kept: quoteGenerated(SIGNED),
      revoked: record({ status: "draft", verified: "[]" }),
    },
    {
      base: SIGNED,
      description: "one side revoked, writing its draft in quotes",
      kept: quoteGenerated(SIGNED),
      revoked: record({ status: '"draft"' }),
    },
  ])(
    "drafts a record whose sign-off $description",
    async ({ base, kept, revoked }) => {
      // Given - each way round: the side that set draft as theirs, then ours
      const sides = [
        { ours: kept, theirs: revoked },
        { ours: revoked, theirs: kept },
      ];

      for (const { ours, theirs } of sides) {
        // When - merging
        const code = await merge({ base, ours, theirs });

        // Then - a draft as that side wrote it, which okf check passes
        const merged = repo.read("ours");

        expect(code).toBe(EXIT_CODES.ok);
        expect(readStampLines(merged)).toStrictEqual(readStampLines(revoked));
        expect(merged).not.toContain(CURRENT);
        await expect(findVerifiedDrafts(merged)).resolves.toStrictEqual([]);
      }
    }
  );

  test.each([
    {
      base: record({ status: "stable" }),
      description: "no one ever signed off",
      ours: quoteGenerated(record({ status: "stable" })),
      theirs: DRAFT,
    },
    {
      base: record({ status: "stable", verified: OLD }),
      description: "lost only a sign-off older than its last change",
      ours: quoteGenerated(record({ status: "stable" })),
      theirs: record({ status: "draft", verified: OLD }),
    },
    {
      base: record({ status: "stable", verified: list(AHEAD, CURRENT) }),
      description: "a sign-off ahead of the clock still holds",
      ours: quoteGenerated(
        record({ status: "stable", verified: list(AHEAD, CURRENT) })
      ),
      theirs: record({ status: "draft", verified: list(AHEAD) }),
    },
    {
      base: record({ status: "stable", verified: list(CURRENT, LATER) }),
      description: "each side's signer revoked from, as okf verify does",
      ours: record({ status: "stable", verified: list(LATER) }),
      theirs: record({ status: "stable", verified: list(CURRENT) }),
    },
  ])("leaves our stable as it is on a record $description", async (sides) => {
    // Given - our side stable, with no sign-off the merge keeps as current

    // When - merging
    const code = await merge(sides);

    // Then - our status, as before
    expect(code).toBe(EXIT_CODES.ok);
    expect(readStampLines(repo.read("ours"))).toStrictEqual(["status: stable"]);
  });

  test("keeps our draft beside an old sign-off it can't read as events", async () => {
    // Given - one old sign-off with a comment on every side, our status set
    // back to draft, and generated quoted on theirs
    const base = record({
      status: "stable",
      verified: `${OLD} # in person`,
    });
    const ours = base.replace("status: stable", "status: draft");

    // When - merging
    const code = await merge({ base, ours, theirs: quoteGenerated(base) });

    // Then - our draft, the sign-off untouched
    expect(code).toBe(EXIT_CODES.ok);
    expect(repo.read("ours")).toBe(ours);
  });
});

describe("git merge of a signed-off branch and a draft", () => {
  beforeEach(() => {
    turnOnDriver(repo);
    repo.write("docs/decisions/index.md", '---\nokf_version: "0.3"\n---\n');
    repo.commitAll("add the bundle");
  });

  test.each([
    {
      description: "the branch revoked",
      ours: quoteGenerated(SIGNED),
      theirs: DRAFT,
    },
    {
      description: "main revoked",
      ours: DRAFT,
      theirs: quoteGenerated(SIGNED),
    },
  ])(
    "commits a draft when $description the only sign-off",
    async ({ ours, theirs }) => {
      // Given - a signed-off record, revoked on one side and quoted on the
      // other
      repo.write(MOVE_FROM, SIGNED);
      repo.commitAll("sign off");
      repo.git("switch", "--quiet", "--create", "side");
      repo.write(MOVE_FROM, theirs);
      repo.commitAll("theirs");
      repo.git("switch", "--quiet", "main");
      repo.write(MOVE_FROM, ours);
      repo.commitAll("ours");

      // When - merging the branch
      repo.git("merge", "--no-edit", "side");

      // Then - a draft with no sign-off, which okf check passes
      const merged = repo.read(MOVE_FROM);

      expect(readStampLines(merged)).toStrictEqual(["status: draft"]);
      expect(merged).not.toContain("verified:");
      await expect(findVerifiedDrafts(merged)).resolves.toStrictEqual([]);
    }
  );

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
