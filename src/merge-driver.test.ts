import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { turnOnDriver } from "#test/merge-driver";
import { useClock, useOutput } from "#test/output";
import { isRoot, useTestRepo } from "#test/repo";

import type * as Git from "./git.ts";
import type { MergeDriverOptions } from "./options/merge-driver.ts";

import { EXIT_CODES } from "./exit-codes.ts";
import { touchRecord } from "./frontmatter/touch.ts";
import { mergeFile } from "./git.ts";
import { MERGE_REASON, runMergeDriver } from "./merge-driver.ts";
import { readPackageVersion } from "./version.ts";

// The re-stamp runs for real, but a test can make it throw.
vi.mock(import("./frontmatter/touch.ts"), async (importOriginal) => {
  const actual = await importOriginal();

  return { ...actual, touchRecord: vi.fn(actual.touchRecord) };
});

// Git runs for real, but a test can make its second merge fail.
vi.mock(import("./git.ts"), async (importOriginal) => {
  const actual = await importOriginal();

  return { ...actual, mergeFile: vi.fn(actual.mergeFile) };
});

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** The clock the re-stamp reads. */
const AT = "2026-11-28T12:00:00Z";

/** The `generated.by` a merge stamps. */
const BY = `okf-tools/${readPackageVersion()}`;

/** The lines each run prints, emptied before each test, and their output. */
const { errors, output } = useOutput();

useClock(AT);

/** The body every fabricated record here starts with. */
const BODY = ["# Title", "", "First paragraph.", "", "Last paragraph.", ""];

/** A fabricated draft, never signed off, the common ancestor in most tests. */
const BASE = draft(BODY);

/** The base re-stamped with no change to its text, as `okf touch` does. */
const RESTAMPED = BASE.replace("2026-10-01T15:00:00Z", "2026-10-02T15:00:00Z");

afterEach(() => {
  vi.unstubAllEnvs();

  // A once-implementation a test didn't use must not reach the next test.
  vi.mocked(mergeFile).mockReset();
  vi.mocked(touchRecord).mockReset();
});

/** A fabricated draft record with the given body lines. */
function draft(body: readonly string[]): string {
  return [
    "---",
    "type: Decision",
    "title: Title",
    "status: draft",
    "generated: { by: claude-code/2.1.316, at: 2026-10-01T15:00:00Z }",
    "---",
    ...body,
  ].join("\n");
}

/**
 * Run the driver on three versions written to the repo root, as git passes
 * them.
 *
 * @returns the exit code and the merge written over `ours`.
 */
function merge(params: {
  /** The ancestor's text. @example `"---\ntype: Decision\n---\n"` */
  base: Buffer | string;

  /** Options to pass in place of the defaults. @example `{ markerSize: 9 }` */
  options?: Partial<MergeDriverOptions>;

  /** The current side's text. @example `"---\ntype: Decision\n---\n"` */
  ours: Buffer | string;

  /** The other side's text. @example `"---\ntype: Decision\n---\n"` */
  theirs: Buffer | string;
}): {
  /** The driver's exit code. @example 0 */
  code: number;

  /** What it wrote over `ours`. @example `"---\ntype: Decision\n---\n"` */
  merged: string;
} {
  const { base, options = {}, ours, theirs } = params;

  writeFileSync(path.join(repo.root, "base"), base);
  writeFileSync(path.join(repo.root, "ours"), ours);
  writeFileSync(path.join(repo.root, "theirs"), theirs);

  const code = runMergeDriver({
    cwd: repo.root,
    options: {
      basePath: "base",
      labels: { base: "base", ours: "HEAD", theirs: "side" },
      markerSize: 7,
      oursPath: "ours",
      recordPath: "docs/decisions/a.md",
      theirsPath: "theirs",
      ...options,
    },
    output,
  });

  return { code, merged: repo.read("ours") };
}

/** Sign a fabricated draft off as `by` at `at`, as `okf verify` writes. */
function signOff(params: {
  /** When it was signed off. @example "2026-10-02T13:30:00Z" */
  at: string;

  /** Who signed it off. @example "human:jjloneman" */
  by: string;

  /** The draft. @example `draft(BODY)` */
  text: string;
}): string {
  const { at, by, text } = params;

  return text
    .replace("status: draft", "status: stable")
    .replace(
      "2026-10-01T15:00:00Z }\n",
      `2026-10-01T15:00:00Z }\nverified: { by: ${by}, at: ${at} }\n`
    );
}

/**
 * A fabricated signed-off record whose `generated` and `verified` sit lines
 * apart, so git merges an edit to each cleanly.
 */
function spread(params: {
  /** The body's lines. @example `BODY` */
  body: readonly string[];

  /** The `generated` value. @example `"{ by: a/1 }"` */
  generated: string;

  /** When it was signed off. @example "2026-10-02T00:00:00Z" */
  verifiedAt: string;
}): string {
  const { body, generated, verifiedAt } = params;

  return [
    "---",
    "type: Decision",
    "status: stable",
    `generated: ${generated}`,
    "tags: [a]",
    "title: Title",
    `verified: { by: human:a, at: ${verifiedAt} }`,
    "---",
    ...body,
  ].join("\n");
}

/**
 * Our sign-off, `human:a`'s, with `human:b`'s after it as history, as a merge
 * of two sign-offs of one text writes it.
 */
function withTheirSignOff(ours: string): string {
  return ours.replace(
    "verified: { by: human:a, at: 2026-10-02T00:00:00Z }",
    [
      "verified:",
      "  - { by: human:a, at: 2026-10-02T00:00:00Z }",
      '  - { by: "human:b", at: "2026-10-03T00:00:00Z" }',
    ].join("\n")
  );
}

describe("runMergeDriver", () => {
  test("keeps git's own merge when it's clean", () => {
    // Given - one side edits the body, the other nothing
    const ours = draft(BODY.map((line) => line.replace("First", "1st")));

    // When - merging
    const { code, merged } = merge({ base: BASE, ours, theirs: BASE });

    // Then - git's merge, with nothing re-stamped or printed
    expect(code).toBe(EXIT_CODES.ok);
    expect(merged).toBe(ours);
    expect(errors).toStrictEqual([]);
  });

  test("keeps a clean merge of both sides' edits with no current sign-off", () => {
    // Given - a draft whose first and last paragraphs each side edited
    const ours = draft(BODY.map((line) => line.replace("First", "1st")));
    const theirs = draft(BODY.map((line) => line.replace("Last", "End")));

    // When - merging
    const { code, merged } = merge({ base: BASE, ours, theirs });

    // Then - git's merge, with nothing re-stamped or printed
    expect(code).toBe(EXIT_CODES.ok);

    expect(merged).toBe(
      draft(
        BODY.map((line) => line.replace("First", "1st").replace("Last", "End"))
      )
    );

    expect(errors).toStrictEqual([]);
  });

  test.each([
    {
      base: "one\ntwo\nthree\nfour\nfive\n",
      description: "a file with no frontmatter",
      ours: "ONE\ntwo\nthree\nfour\nfive\n",
      theirs: "one\ntwo\nthree\nfour\nFIVE\n",
    },
    {
      base: Buffer.from("\u00ff\ntwo\nthree\nfour\nfive\n", "latin1"),
      description: "bytes that aren't UTF-8",
      ours: Buffer.from("\u00ff\nTWO\nthree\nfour\nfive\n", "latin1"),
      theirs: Buffer.from("\u00ff\ntwo\nthree\nfour\nFIVE\n", "latin1"),
    },
  ])("keeps a clean merge of both sides' edits to $description", (versions) => {
    // When - merging
    const { code } = merge(versions);

    // Then - git's merge, with nothing printed
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);
  });

  test("re-stamps a clean merge whose sign-off would cover neither side", () => {
    // Given - we re-stamped a body edit; they signed off the old body later
    const base = spread({
      body: BODY,
      generated: "{ by: a/1, at: 2026-10-01T00:00:00Z }",
      verifiedAt: "2026-10-02T00:00:00Z",
    });
    const ours = spread({
      body: BODY.map((line) => line.replace("First", "1st")),
      generated: "{ by: a/1, at: 2026-10-04T00:00:00Z }",
      verifiedAt: "2026-10-02T00:00:00Z",
    });
    const theirs = spread({
      body: BODY,
      generated: "{ by: a/1, at: 2026-10-01T00:00:00Z }",
      verifiedAt: "2026-10-05T00:00:00Z",
    });

    // When - merging
    const { code, merged } = merge({ base, ours, theirs });

    // Then - both edits, re-stamped as a draft, and why
    expect(code).toBe(EXIT_CODES.ok);

    expect(merged).toContain(
      `status: draft\ngenerated: { by: "${BY}", at: "${AT}" }\n`
    );

    expect(merged).toContain(
      "verified: { by: human:a, at: 2026-10-05T00:00:00Z }"
    );

    expect(merged).toContain("1st paragraph.");

    expect(errors).toStrictEqual([
      "Merged docs/decisions/a.md, combining both sides' edits under a sign-off of neither, and re-stamped it as changed; sign it off again.",
    ]);
  });

  test("leaves a clean merge with no status as a draft too", () => {
    // Given - the same merge, of a record with no status
    const build = (params: Parameters<typeof spread>[0]): string =>
      spread(params).replace("status: stable\n", "");
    const generated = "{ by: a/1, at: 2026-10-01T00:00:00Z }";
    const base = build({
      body: BODY,
      generated,
      verifiedAt: "2026-10-02T00:00:00Z",
    });
    const ours = build({
      body: BODY.map((line) => line.replace("First", "1st")),
      generated: "{ by: a/1, at: 2026-10-04T00:00:00Z }",
      verifiedAt: "2026-10-02T00:00:00Z",
    });
    const theirs = build({
      body: BODY,
      generated,
      verifiedAt: "2026-10-05T00:00:00Z",
    });

    // When - merging
    const { code, merged } = merge({ base, ours, theirs });

    // Then - re-stamped, and a draft, so it's listed for a sign-off
    expect(code).toBe(EXIT_CODES.ok);

    expect(merged).toContain(
      `status: draft\ngenerated: { by: "${BY}", at: "${AT}" }\n`
    );
  });

  test("keeps a clean merge it can't make a draft, saying so", () => {
    // Given - the same merge, where `status` has an anchor
    const build = (params: Parameters<typeof spread>[0]): string =>
      spread(params).replace("status: stable", "status: &s stable");
    const generated = "{ by: a/1, at: 2026-10-01T00:00:00Z }";
    const base = build({
      body: BODY,
      generated,
      verifiedAt: "2026-10-02T00:00:00Z",
    });
    const ours = build({
      body: BODY.map((line) => line.replace("First", "1st")),
      generated: "{ by: a/1, at: 2026-10-04T00:00:00Z }",
      verifiedAt: "2026-10-02T00:00:00Z",
    });
    const theirs = build({
      body: BODY,
      generated,
      verifiedAt: "2026-10-05T00:00:00Z",
    });

    // When - merging
    const { code, merged } = merge({ base, ours, theirs });

    // Then - git's merge as it was, stopping git's merge, and why
    expect(code).toBe(EXIT_CODES.failure);
    expect(merged).not.toContain(BY);

    expect(errors).toStrictEqual([
      expect.stringContaining("`status` has an anchor, an alias or a tag"),
    ]);
  });

  test("keeps a clean merge it can't re-stamp, saying so", () => {
    // Given - a `generated` re-stamping refuses; each side edits apart
    const generated = "[claude-code/2.1.316]";
    const base = spread({
      body: BODY,
      generated,
      verifiedAt: "2026-10-02T00:00:00Z",
    });
    const ours = spread({
      body: BODY.map((line) => line.replace("First", "1st")),
      generated,
      verifiedAt: "2026-10-02T00:00:00Z",
    });
    const theirs = spread({
      body: BODY,
      generated,
      verifiedAt: "2026-10-05T00:00:00Z",
    });

    // When - merging
    const { code, merged } = merge({ base, ours, theirs });

    // Then - git's merge as it was, stopping git's merge, and why
    expect(code).toBe(EXIT_CODES.failure);
    expect(merged).not.toContain(BY);

    expect(errors).toStrictEqual([
      "Kept git's merge of docs/decisions/a.md, which no sign-off covers, since the merge can't be re-stamped, since `generated` isn't a mapping; edit the record by hand; re-stamp it with okf touch.",
    ]);
  });

  test("keeps a clean merge that differs from the sides only in stamps", () => {
    // Given - each side renewed a different signer's entry, lines apart
    const base = [
      "---",
      "type: Decision",
      "status: stable",
      "generated: { by: a/1, at: 2026-10-01T00:00:00Z }",
      "verified:",
      "  - { by: human:a, at: 2026-10-02T00:00:00Z }",
      "  - { by: human:c, at: 2026-10-02T00:00:00Z }",
      "  - { by: human:b, at: 2026-10-02T00:00:00Z }",
      "---",
      ...BODY,
    ].join("\n");
    const ours = base.replace(
      "human:a, at: 2026-10-02",
      "human:a, at: 2026-10-04"
    );
    const theirs = base.replace(
      "human:b, at: 2026-10-02",
      "human:b, at: 2026-10-05"
    );

    // When - merging
    const { code, merged } = merge({ base, ours, theirs });

    // Then - both renewals, and nothing re-stamped
    expect(code).toBe(EXIT_CODES.ok);
    expect(merged).toContain("human:a, at: 2026-10-04");
    expect(merged).toContain("human:b, at: 2026-10-05");
    expect(merged).not.toContain(BY);
    expect(errors).toStrictEqual([]);
  });

  test("keeps a clean merge of two trivial edits under a sign-off", () => {
    // Given - a signed-off record; we repaired a link, they re-wrapped a line
    const body = BODY.map((line) =>
      line.replace("First paragraph.", "See [the record](a.md).")
    );
    const base = signOff({
      at: "2026-10-02T00:00:00Z",
      by: "human:a",
      text: draft(body),
    });
    const ours = base.replace("(a.md)", "(sub/a.md)");
    const theirs = base.replace("Last paragraph.", "Last\nparagraph.");

    // When - merging
    const { code, merged } = merge({ base, ours, theirs });

    // Then - both edits, the sign-off kept, and nothing re-stamped
    expect(code).toBe(EXIT_CODES.ok);
    expect(merged).toBe(ours.replace("Last paragraph.", "Last\nparagraph."));
    expect(errors).toStrictEqual([]);
  });

  test("re-stamps a clean merge it can't mask, under a current sign-off", () => {
    // Given - a tag before `status`, and each side editing apart
    const base = spread({
      body: BODY,
      generated: "{ by: a/1, at: 2026-10-01T00:00:00Z }",
      verifiedAt: "2026-10-02T00:00:00Z",
    }).replace("status: stable", "!!str status: stable");
    const ours = base.replace("First", "1st");
    const theirs = base.replace("at: 2026-10-02", "at: 2026-10-05");

    // When - merging
    const { merged } = merge({ base, ours, theirs });

    // Then - re-stamped all the same
    expect(merged).toContain(`generated: { by: "${BY}", at: "${AT}" }`);
  });

  test("merges stamps in a file both sides added", () => {
    // Given - the same new record, signed off on one side, re-stamped on the
    // other
    const ours = signOff({
      at: "2026-10-02T00:00:00Z",
      by: "human:a",
      text: BASE,
    });
    const theirs = RESTAMPED;

    // When - merging with an empty ancestor
    const { code, merged } = merge({ base: "", ours, theirs });

    // Then - merged, as a draft
    expect(code).toBe(EXIT_CODES.ok);

    expect(merged).toContain(
      `status: draft\ngenerated: { by: "${BY}", at: "${AT}" }\n`
    );
  });

  test("keeps our stamps in a file both sides added and signed off", () => {
    // Given - the same new record, signed off on each side
    const ours = signOff({
      at: "2026-10-02T00:00:00Z",
      by: "human:a",
      text: BASE,
    });
    const theirs = signOff({
      at: "2026-10-03T00:00:00Z",
      by: "human:b",
      text: BASE,
    });

    // When - merging with an empty ancestor
    const { code, merged } = merge({ base: "", ours, theirs });

    // Then - our side, signed off, with their sign-off as history
    expect(code).toBe(EXIT_CODES.ok);
    expect(merged).toBe(withTheirSignOff(ours));
  });

  test.each([
    {
      code: EXIT_CODES.failure,
      description: "a clean merge",
      versions: {
        base: spread({
          body: BODY,
          generated: "{ by: a/1, at: 2026-10-01T00:00:00Z }",
          verifiedAt: "2026-10-02T00:00:00Z",
        }),
        ours: spread({
          body: BODY.map((line) => line.replace("First", "1st")),
          generated: "{ by: a/1, at: 2026-10-04T00:00:00Z }",
          verifiedAt: "2026-10-02T00:00:00Z",
        }),
        theirs: spread({
          body: BODY,
          generated: "{ by: a/1, at: 2026-10-01T00:00:00Z }",
          verifiedAt: "2026-10-05T00:00:00Z",
        }),
      },
    },
    {
      code: EXIT_CODES.failure,
      description: "a stamp conflict",
      versions: {
        base: BASE,
        ours: signOff({
          at: "2026-10-02T00:00:00Z",
          by: "human:a",
          text: BASE,
        }),
        theirs: RESTAMPED,
      },
    },
  ])(
    "keeps git's merge when re-stamping $description throws",
    ({ code, versions }) => {
      // Given - a re-stamp that throws
      vi.mocked(touchRecord).mockImplementationOnce(() => {
        throw new Error("out of memory");
      });

      // When - merging
      const merged = merge(versions);

      // Then - git's own merge, with its own exit code, and why
      expect(merged.code).toBe(code);
      expect(merged.merged).not.toContain(BY);

      expect(errors).toStrictEqual([
        "Kept git's merge of docs/decisions/a.md, since out of memory.",
      ]);
    }
  );

  test("merges a record whose only conflict is its stamps, as a draft", () => {
    // Given - we signed the draft off; they re-stamped it
    const ours = signOff({
      at: "2026-10-02T00:00:00Z",
      by: "human:a",
      text: BASE,
    });
    const theirs = RESTAMPED;

    // When - merging
    const { code, merged } = merge({ base: BASE, ours, theirs });

    // Then - our sign-off kept, set back to draft, and re-stamped with why
    expect(code).toBe(EXIT_CODES.ok);

    expect(merged).toBe(
      [
        "---",
        "type: Decision",
        "title: Title",
        "status: draft",
        `generated: { by: "${BY}", at: "${AT}" }`,
        "verified: { by: human:a, at: 2026-10-02T00:00:00Z }",
        `x-okf-restamp-reason: ${MERGE_REASON}`,
        "---",
        ...BODY,
      ].join("\n")
    );

    expect(errors).toStrictEqual([
      "Merged docs/decisions/a.md, whose only conflict was its sign-off stamps, and re-stamped it as changed; sign it off again.",
    ]);
  });

  test("keeps our stamps when both sides signed off the same text", () => {
    // Given - both sides signed the draft off, at different times
    const ours = signOff({
      at: "2026-10-02T00:00:00Z",
      by: "human:a",
      text: BASE,
    });
    const theirs = signOff({
      at: "2026-10-03T00:00:00Z",
      by: "human:b",
      text: BASE,
    });

    // When - merging
    const { code, merged } = merge({ base: BASE, ours, theirs });

    // Then - our side, still signed off, with both sign-offs, and why
    expect(code).toBe(EXIT_CODES.ok);
    expect(merged).toBe(withTheirSignOff(ours));

    expect(errors).toStrictEqual([
      "Merged docs/decisions/a.md, whose only conflict was its sign-off stamps, keeping both sides' sign-offs, since both sides hold the same text.",
    ]);
  });

  test("keeps a sign-off when one side only quoted values", () => {
    // Given - a signed-off record; we only quoted its title and generated,
    // and they renewed the sign-off
    const base = signOff({
      at: "2026-10-02T00:00:00Z",
      by: "human:a",
      text: BASE,
    });
    const ours = base
      .replace("title: Title", 'title: "Title"')
      .replace(
        "generated: { by: claude-code/2.1.316, at: 2026-10-01T15:00:00Z }",
        'generated: { by: "claude-code/2.1.316", at: "2026-10-01T15:00:00Z" }'
      );
    const theirs = base.replace(
      "at: 2026-10-02T00:00:00Z",
      "at: 2026-10-03T00:00:00Z"
    );

    // When - merging
    const { code, merged } = merge({ base, ours, theirs });

    // Then - our quoted values under their renewed sign-off, still signed
    // off rather than re-stamped
    expect(code).toBe(EXIT_CODES.ok);

    expect(merged).toBe(
      [
        "---",
        "type: Decision",
        'title: "Title"',
        "status: stable",
        'generated: { by: "claude-code/2.1.316", at: "2026-10-01T15:00:00Z" }',
        "verified:",
        '  - { by: "human:a", at: "2026-10-03T00:00:00Z" }',
        "---",
        ...BODY,
      ].join("\n")
    );

    expect(errors).toStrictEqual([
      "Merged docs/decisions/a.md, whose only conflict was its sign-off stamps, keeping both sides' sign-offs, since both sides hold the same text.",
    ]);
  });

  test.each([
    {
      description: "the sides revoked the only one",
      signed: "verified: { by: human:a, at: 2026-10-02T00:00:00Z }\n",
      theirs: "",
    },
    {
      description: "a revocation left an empty list",
      signed: "verified: { by: human:a, at: 2026-10-02T00:00:00Z }\n",
      theirs: "verified: []\n",
    },
    { description: "no one ever signed it off", signed: "", theirs: "" },
    {
      description: "its only event has no time, which OKF ignores",
      signed: "verified: { by: human:a }\n",
      theirs: "verified: { by: human:a }\n",
    },
  ])(
    "says the merged record has no sign-off when $description",
    ({ signed, theirs: left }) => {
      // Given - a stable record; we only quoted its generated.by, and they
      // set it to draft
      const [stable, revoked] = [signed, left].map((verified) =>
        BASE.replace("15:00:00Z }\n", `15:00:00Z }\n${verified}`)
      ) as [string, string];
      const base = stable.replace("status: draft", "status: stable");
      const ours = base.replace("claude-code/2.1.316", '"claude-code/2.1.316"');

      // When - merging
      const { code } = merge({ base, ours, theirs: revoked });

      // Then - merged, and the note claims no sign-off
      expect(code).toBe(EXIT_CODES.ok);

      expect(errors).toStrictEqual([
        "Merged docs/decisions/a.md, whose only conflict was its sign-off stamps. Both sides hold the same text, and the merged record has no sign-off.",
      ]);
    }
  );

  test("says it kept the sign-offs when only an old one is left", () => {
    // Given - a record signed off before its last change and after it; we only
    // quoted its generated.by, and they revoked the later sign-off
    const old = "  - { by: human:a, at: 2026-09-01T00:00:00Z }\n";
    const revoked = BASE.replace(
      "15:00:00Z }\n",
      `15:00:00Z }\nverified:\n${old}`
    );
    const base = revoked
      .replace("status: draft", "status: stable")
      .replace(old, `${old}  - { by: human:a, at: 2026-10-02T00:00:00Z }\n`);
    const ours = base.replace("claude-code/2.1.316", '"claude-code/2.1.316"');

    // When - merging
    const { code, merged } = merge({ base, ours, theirs: revoked });

    // Then - the old sign-off stays as history, so the note still names it
    expect(code).toBe(EXIT_CODES.ok);
    expect(merged).toContain(old);

    expect(errors).toStrictEqual([
      "Merged docs/decisions/a.md, whose only conflict was its sign-off stamps, keeping both sides' sign-offs, since both sides hold the same text.",
    ]);
  });

  test("re-stamps a stamp merge when neither side has generated", () => {
    // Given - a record with no generated, signed off on both sides
    const base = BASE.replace(
      "generated: { by: claude-code/2.1.316, at: 2026-10-01T15:00:00Z }\n",
      ""
    );
    const ours = base.replace(
      "status: draft",
      "status: stable\nverified: { by: human:a, at: 2026-10-02T00:00:00Z }"
    );
    const theirs = base.replace(
      "status: draft",
      "status: stable\nverified: { by: human:b, at: 2026-10-03T00:00:00Z }"
    );

    // When - merging
    const { code } = merge({ base, ours, theirs });

    // Then - re-stamped, since no generated says both sides match
    expect(code).toBe(EXIT_CODES.ok);

    expect(errors).toStrictEqual([
      "Merged docs/decisions/a.md, whose only conflict was its sign-off stamps, and re-stamped it as changed; sign it off again.",
    ]);
  });

  test("keeps our stamps beside a link repaired on one side", () => {
    // Given - both sides signed off, and ours also repaired a link
    const linked = BODY.map((line) =>
      line.replace("First paragraph.", "See [the record](sub/a.md).")
    );
    const before = BODY.map((line) =>
      line.replace("First paragraph.", "See [the record](a.md).")
    );
    const ours = signOff({
      at: "2026-10-02T00:00:00Z",
      by: "human:a",
      text: draft(linked),
    });
    const theirs = signOff({
      at: "2026-10-03T00:00:00Z",
      by: "human:b",
      text: draft(before),
    });

    // When - merging
    const { code, merged } = merge({ base: draft(before), ours, theirs });

    // Then - the repaired link, under our sign-off, with theirs as history
    expect(code).toBe(EXIT_CODES.ok);
    expect(merged).toBe(withTheirSignOff(ours));
  });

  test("re-stamps a stamp merge that combined a real edit", () => {
    // Given - both sides signed off, and ours also reworded a line
    const ours = signOff({
      at: "2026-10-02T00:00:00Z",
      by: "human:a",
      text: draft(BODY.map((line) => line.replace("First", "Our first"))),
    });
    const theirs = signOff({
      at: "2026-10-03T00:00:00Z",
      by: "human:b",
      text: BASE,
    });

    // When - merging
    const { code, merged } = merge({ base: BASE, ours, theirs });

    // Then - our edit, re-stamped as a draft
    expect(code).toBe(EXIT_CODES.ok);
    expect(merged).toContain("Our first paragraph.");
    expect(merged).toContain(`x-okf-restamp-reason: ${MERGE_REASON}\n`);
  });

  test("takes the other side's stamp where ours has none", () => {
    // Given - we re-stamped the draft with a reason; they signed it off
    const ours = BASE.replace(
      "2026-10-01T15:00:00Z }\n",
      "2026-10-05T00:00:00Z }\nx-okf-restamp-reason: a cited file changed\n"
    );
    const theirs = signOff({
      at: "2026-10-03T00:00:00Z",
      by: "human:b",
      text: BASE,
    });

    // When - merging
    const { code, merged } = merge({ base: BASE, ours, theirs });

    // Then - their sign-off kept, and the reason now says why it merged
    expect(code).toBe(EXIT_CODES.ok);

    expect(merged).toContain(
      `status: draft\ngenerated: { by: "${BY}", at: "${AT}" }\nverified: { by: human:b, at: 2026-10-03T00:00:00Z }\nx-okf-restamp-reason: ${MERGE_REASON}\n`
    );
  });

  test("leaves git's markers when the body conflicts too", () => {
    // Given - both sides signed off different edits to one line
    const ours = signOff({
      at: "2026-10-02T00:00:00Z",
      by: "human:a",
      text: draft(BODY.map((line) => line.replace("First", "Our first"))),
    });
    const theirs = signOff({
      at: "2026-10-03T00:00:00Z",
      by: "human:b",
      text: draft(BODY.map((line) => line.replace("First", "Their first"))),
    });

    // When - merging, with longer markers
    const { code, merged } = merge({
      base: BASE,
      options: { markerSize: 9 },
      ours,
      theirs,
    });

    // Then - git's markers, labelled, and nothing re-stamped
    expect(code).toBe(EXIT_CODES.failure);

    const ourSide = String.raw`^<{9} HEAD\n[\s\S]*Our first paragraph\.\n`;
    const divider = String.raw`={9}\n`;
    const theirSide = String.raw`[\s\S]*Their first paragraph\.\n`;
    const end = String.raw`>{9} side\n`;

    expect(merged).toMatch(
      new RegExp(String.raw`${ourSide}${divider}${theirSide}${end}`, "mu")
    );

    expect(merged).not.toContain(BY);

    expect(errors).toStrictEqual([
      "Left conflict markers in docs/decisions/a.md: more than its sign-off stamps conflict.",
    ]);
  });

  test("keeps one side's deprecation beside the other's sign-off", () => {
    // Given - we deprecated the draft; they signed it off
    const ours = BASE.replace("status: draft", "status: deprecated");
    const theirs = signOff({
      at: "2026-10-03T00:00:00Z",
      by: "human:b",
      text: BASE,
    });

    // When - merging
    const { code, merged } = merge({ base: BASE, ours, theirs });

    // Then - still deprecated, with their sign-off, re-stamped
    expect(code).toBe(EXIT_CODES.ok);

    expect(merged).toContain(
      `status: deprecated\ngenerated: { by: "${BY}", at: "${AT}" }\nverified: { by: human:b, at: 2026-10-03T00:00:00Z }\n`
    );
  });

  test("keeps a stamp out that one side took out", () => {
    // Given - a reason on its own line; we signed off, they re-stamped
    const base = [
      "---",
      "type: Decision",
      "status: draft",
      "generated: { by: a/1, at: 2026-10-01T00:00:00Z }",
      "tags: [a]",
      "x-okf-restamp-reason: a cited file changed",
      "---",
      ...BODY,
    ].join("\n");
    const ours = base
      .replace("status: draft", "status: stable")
      .replace(
        "00Z }\n",
        "00Z }\nverified: { by: human:a, at: 2026-10-02T00:00:00Z }\n"
      )
      .replace("x-okf-restamp-reason: a cited file changed\n", "");
    const theirs = base
      .replace("2026-10-01T00:00:00Z", "2026-10-03T00:00:00Z")
      .replace("a cited file changed", "another file changed");

    // When - merging
    const { code, merged } = merge({ base, ours, theirs });

    // Then - merged, with only the merge's own reason
    expect(code).toBe(EXIT_CODES.ok);
    expect(merged).not.toContain("file changed");
    expect(merged).toContain(`x-okf-restamp-reason: ${MERGE_REASON}\n`);
  });

  test("places their stamp when our edit renamed the run's placeholder", () => {
    // Given - we added a field above the stamps and signed off; they
    // re-stamped with a reason
    const ours = signOff({
      at: "2026-10-02T00:00:00Z",
      by: "human:a",
      text: BASE.replace("title: Title\n", "title: Title\ndescription: D\n"),
    });
    const theirs = BASE.replace(
      "2026-10-01T15:00:00Z }\n",
      "2026-10-05T00:00:00Z }\nx-okf-restamp-reason: a cited file changed\n"
    );

    // When - merging
    const { code, merged } = merge({ base: BASE, ours, theirs });

    // Then - merged under our placeholder, with our field and sign-off
    expect(code).toBe(EXIT_CODES.ok);

    expect(merged).toContain(
      `description: D\nstatus: draft\ngenerated: { by: "${BY}", at: "${AT}" }\nverified: { by: human:a, at: 2026-10-02T00:00:00Z }\n`
    );
  });

  test("leaves git's markers when the merge keeps no place for a stamp", () => {
    // Given - we took every stamp out by hand; they signed it off
    const ours = BASE.replace("status: draft\n", "").replace(
      "generated: { by: claude-code/2.1.316, at: 2026-10-01T15:00:00Z }\n",
      ""
    );
    const theirs = signOff({
      at: "2026-10-03T00:00:00Z",
      by: "human:b",
      text: BASE,
    });

    // When - merging
    const { code, merged } = merge({ base: BASE, ours, theirs });

    // Then - git's markers, and why
    expect(code).toBe(EXIT_CODES.failure);
    expect(merged).toContain("<<<<<<< HEAD\n");

    expect(errors).toStrictEqual([
      "Left conflict markers in docs/decisions/a.md: the merge kept no place for its sign-off stamps.",
    ]);
  });

  test("leaves git's markers on a conflict in a file with no stamps", () => {
    // Given - an index-like file both sides retitled
    const index = (title: string): string =>
      `---\nokf_version: "0.3"\ntitle: ${title}\n---\n`;

    // When - merging
    const { code } = merge({
      base: index("A"),
      ours: index("B"),
      theirs: index("C"),
    });

    // Then - git's markers, and why
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      "Left conflict markers in docs/decisions/a.md: it holds no sign-off stamps.",
    ]);
  });

  test.each([
    { description: "the ancestor", side: "base" },
    { description: "our side", side: "ours" },
    { description: "their side", side: "theirs" },
  ] as const)(
    "leaves git's markers when $description isn't a record",
    ({ side }) => {
      // Given - conflicting sign-offs, and one version with no frontmatter
      const signedOff = {
        base: BASE,
        ours: signOff({
          at: "2026-10-02T00:00:00Z",
          by: "human:a",
          text: BASE,
        }),
        theirs: signOff({
          at: "2026-10-03T00:00:00Z",
          by: "human:b",
          text: BASE,
        }),
      };
      const versions = { ...signedOff, [side]: "plain\n" };

      // When - merging
      const { code, merged } = merge(versions);

      // Then - git's markers, and why
      expect(code).toBe(EXIT_CODES.failure);
      expect(merged).toContain("<<<<<<< HEAD\n");

      expect(errors).toStrictEqual([
        "Left conflict markers in docs/decisions/a.md: it can't be read as a record, since no frontmatter block.",
      ]);
    }
  );

  test("leaves git's markers when a sign-off holds a comment", () => {
    // Given - conflicting sign-offs, theirs with a comment after it
    const ours = signOff({
      at: "2026-10-02T00:00:00Z",
      by: "human:a",
      text: BASE,
    });
    const theirs = signOff({
      at: "2026-10-03T00:00:00Z",
      by: "human:b",
      text: BASE,
    }).replace("2026-10-03T00:00:00Z }", "2026-10-03T00:00:00Z } # checked");

    // When - merging
    const { code, merged } = merge({ base: BASE, ours, theirs });

    // Then - git's markers, and why, since the comment can't be carried
    // across
    expect(code).toBe(EXIT_CODES.failure);
    expect(merged).toContain("<<<<<<< HEAD\n");

    expect(errors).toStrictEqual([
      "Left conflict markers in docs/decisions/a.md: its `verified` events can't be merged one by one, since a version's `verified` holds a comment, an anchor, an alias or a tag.",
    ]);
  });

  test("leaves git's markers on a version that isn't UTF-8", () => {
    // Given - conflicting edits, and a version that isn't text
    const ours = Buffer.from([0x2d, 0xff, 0x0a]);

    // When - merging
    const { code } = merge({ base: "one\n", ours, theirs: "two\n" });

    // Then - git's merge is kept, and why
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors.join("\n")).toContain("a version isn't UTF-8 text");
  });

  test("leaves git's markers when the merge can't be re-stamped", () => {
    // Given - a `generated` re-stamping refuses, and conflicting sign-offs
    const base = BASE.replace(
      "generated: { by: claude-code/2.1.316, at: 2026-10-01T15:00:00Z }",
      "generated: [claude-code/2.1.316]"
    );
    const ours = base
      .replace("status: draft", "status: stable")
      .replace(
        "]\n",
        "]\nverified: { by: human:a, at: 2026-10-02T00:00:00Z }\n"
      );
    const theirs = base
      .replace("status: draft", "status: stable")
      .replace("2.1.316]", "2.1.317]")
      .replace(
        "]\n",
        "]\nverified: { by: human:b, at: 2026-10-03T00:00:00Z }\n"
      );

    // When - merging
    const { code, merged } = merge({ base, ours, theirs });

    // Then - git's markers, and why
    expect(code).toBe(EXIT_CODES.failure);
    expect(merged).toContain("<<<<<<< HEAD\n");

    expect(errors.join("\n")).toContain(
      "the merge can't be re-stamped, since `generated` isn't a mapping"
    );
  });

  test("keeps git's markers when the scratch folder can't be made", () => {
    // Given - conflicting sign-offs, and a temp folder that doesn't exist
    vi.stubEnv("TMPDIR", path.join(repo.root, "missing"));
    const ours = signOff({
      at: "2026-10-02T00:00:00Z",
      by: "human:a",
      text: BASE,
    });
    const theirs = signOff({
      at: "2026-10-03T00:00:00Z",
      by: "human:b",
      text: BASE,
    });

    // When - merging
    const { code, merged } = merge({ base: BASE, ours, theirs });

    // Then - git's markers, and why
    expect(code).toBe(EXIT_CODES.failure);
    expect(merged).toContain("<<<<<<< HEAD\n");

    expect(errors).toStrictEqual([
      expect.stringMatching(
        /^Kept git's merge of docs\/decisions\/a\.md, since .*ENOENT/u
      ) as unknown,
    ]);
  });

  test("keeps git's markers when the masked merge fails", async () => {
    // Given - conflicting sign-offs, and git failing the second merge
    const actual = await vi.importActual<typeof Git>("./git.ts");

    vi.mocked(mergeFile)
      .mockImplementationOnce(actual.mergeFile)
      .mockImplementationOnce(() => ({ isOk: false, reason: "git died" }));

    const ours = signOff({
      at: "2026-10-02T00:00:00Z",
      by: "human:a",
      text: BASE,
    });
    const theirs = signOff({
      at: "2026-10-03T00:00:00Z",
      by: "human:b",
      text: BASE,
    });

    // When - merging
    const { code, merged } = merge({ base: BASE, ours, theirs });

    // Then - git's markers, and why
    expect(code).toBe(EXIT_CODES.failure);
    expect(merged).toContain("<<<<<<< HEAD\n");

    expect(errors).toStrictEqual([
      "Left conflict markers in docs/decisions/a.md: git died.",
    ]);
  });

  test("fails when a version can't be read", () => {
    // Given - an ancestor file that isn't there
    writeFileSync(path.join(repo.root, "ours"), BASE);
    writeFileSync(path.join(repo.root, "theirs"), BASE);

    // When - merging
    const code = runMergeDriver({
      cwd: repo.root,
      options: {
        basePath: "missing",
        labels: { base: "base", ours: "ours", theirs: "theirs" },
        markerSize: 7,
        oursPath: "ours",
        recordPath: "docs/decisions/a.md",
        theirsPath: "theirs",
      },
      output,
    });

    // Then - a failure, which git reads as a conflict, and why
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors.join("\n")).toContain(
      "Couldn't read docs/decisions/a.md's versions:"
    );
  });

  test("fails when git can't be run", () => {
    // Given - no git on the PATH
    vi.stubEnv("PATH", path.join(repo.root, "no-bin"));

    // When - merging
    const { code } = merge({ base: BASE, ours: BASE, theirs: BASE });

    // Then - a failure, and why
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors.join("\n")).toContain(
      "Couldn't merge docs/decisions/a.md: git merge-file failed:"
    );
  });

  test("fails when git refuses the merge", () => {
    // Given - a marker size git can't read
    const { code } = merge({
      base: BASE,
      options: { markerSize: Number.MAX_SAFE_INTEGER },
      ours: BASE,
      theirs: BASE,
    });

    // Then - a failure, with git's own reason
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors.join("\n")).toMatch(/git merge-file failed: \S/u);
  });

  test.skipIf(isRoot)("fails when the merge can't be written", () => {
    // Given - conflicting sign-offs, and our file read-only
    const oursPath = path.join(repo.root, "ours");
    const ours = signOff({
      at: "2026-10-02T00:00:00Z",
      by: "human:a",
      text: BASE,
    });
    const theirs = signOff({
      at: "2026-10-03T00:00:00Z",
      by: "human:b",
      text: BASE,
    });
    writeFileSync(path.join(repo.root, "base"), BASE);
    writeFileSync(oursPath, ours);
    writeFileSync(path.join(repo.root, "theirs"), theirs);
    chmodSync(oursPath, 0o444);

    // When - merging
    const code = runMergeDriver({
      cwd: repo.root,
      options: {
        basePath: "base",
        labels: { base: "base", ours: "ours", theirs: "theirs" },
        markerSize: 7,
        oursPath: "ours",
        recordPath: "docs/decisions/a.md",
        theirsPath: "theirs",
      },
      output,
    });

    // Then - a failure, our file as it was, and why
    expect(code).toBe(EXIT_CODES.failure);
    expect(readFileSync(oursPath, "utf8")).toBe(ours);

    expect(errors.join("\n")).toContain(
      "Couldn't write docs/decisions/a.md's merge:"
    );
  });
});

describe("okf merge-driver under git", () => {
  /** The record every test here merges. */
  const RECORD = "docs/decisions/a.md";

  beforeEach(() => {
    turnOnDriver(repo);
    repo.write(RECORD, BASE);
    repo.commitAll("add the draft");
  });

  /**
   * Commit `ours` on `main` and `theirs` on a branch from it, then merge the
   * branch into `main`.
   *
   * @returns whether git merged without a conflict.
   */
  function mergeBranches(params: {
    /** The record on `main`. @example `draft(BODY)` */
    ours: string;

    /** The record on the branch. @example `draft(BODY)` */
    theirs: string;
  }): boolean {
    const { ours, theirs } = params;

    repo.git("switch", "--quiet", "--create", "side");
    repo.write(RECORD, theirs);
    repo.commitAll("theirs");
    repo.git("switch", "--quiet", "main");
    repo.write(RECORD, ours);
    repo.commitAll("ours");

    try {
      repo.git("merge", "--no-edit", "side");

      return true;
    } catch {
      return false;
    }
  }

  test("merges two sign-offs of the same record with no markers, signed off", () => {
    // Given - both branches signed the draft off, at different times
    const ours = signOff({
      at: "2026-10-02T00:00:00Z",
      by: "human:a",
      text: BASE,
    });
    const theirs = signOff({
      at: "2026-10-03T00:00:00Z",
      by: "human:b",
      text: BASE,
    });

    // When - merging the branch
    const isMerged = mergeBranches({ ours, theirs });

    // Then - committed, with no markers, both sign-offs kept
    const merged = repo.read(RECORD);

    expect(isMerged).toBe(true);
    expect(merged).toBe(withTheirSignOff(ours));
  });

  test("merges a sign-off and a re-stamp with no markers, as a draft", () => {
    // Given - one branch signed the draft off; the other re-stamped it
    const ours = signOff({
      at: "2026-10-02T00:00:00Z",
      by: "human:a",
      text: BASE,
    });

    // When - merging the branch
    const isMerged = mergeBranches({ ours, theirs: RESTAMPED });

    // Then - committed, with no markers, and the record a draft
    const merged = repo.read(RECORD);

    expect(isMerged).toBe(true);
    expect(merged).not.toContain("<<<<<<<");
    expect(merged).toContain("status: draft\n");
    expect(merged).toContain(`x-okf-restamp-reason: ${MERGE_REASON}\n`);
  });

  test("still stops on a real body conflict, with git's labels", () => {
    // Given - both branches signed off different edits to one line
    const ours = signOff({
      at: "2026-10-02T00:00:00Z",
      by: "human:a",
      text: draft(BODY.map((line) => line.replace("First", "Our first"))),
    });
    const theirs = signOff({
      at: "2026-10-03T00:00:00Z",
      by: "human:b",
      text: draft(BODY.map((line) => line.replace("First", "Their first"))),
    });

    // When - merging the branch
    const isMerged = mergeBranches({ ours, theirs });

    // Then - the merge stops, with markers in the record
    expect(isMerged).toBe(false);

    const ourSide = String.raw`^<{7} HEAD\n[\s\S]*Our first paragraph\.\n`;
    const divider = String.raw`={7}\n`;
    const theirSide = String.raw`[\s\S]*Their first paragraph\.\n`;
    const end = String.raw`>{7} side\n`;

    expect(repo.read(RECORD)).toMatch(
      new RegExp(String.raw`${ourSide}${divider}${theirSide}${end}`, "mu")
    );
  });

  test("merges a one-sided body edit beside a stamp conflict, as a draft", () => {
    // Given - we signed the draft off; they edited and signed off its body
    const ours = signOff({
      at: "2026-10-02T00:00:00Z",
      by: "human:a",
      text: BASE,
    });
    const theirs = signOff({
      at: "2026-10-03T00:00:00Z",
      by: "human:b",
      text: draft(BODY.map((line) => line.replace("Last", "Their last"))),
    });

    // When - merging the branch
    const isMerged = mergeBranches({ ours, theirs });

    // Then - their body edit merged, and the record a draft
    const merged = repo.read(RECORD);

    expect(isMerged).toBe(true);
    expect(merged).toContain("Their last paragraph.\n");
    expect(merged).toContain("status: draft\n");
    expect(merged).not.toContain("<<<<<<<");
  });
});
