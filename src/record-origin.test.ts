import { describe, expect, test } from "vitest";

import {
  canBeOrigin,
  type DepartedRecord,
  findRecordOrigin,
  hasLeft,
  isNewThere,
  listSignOffTimes,
  readDepartedRecord,
  type RecordOrigin,
  type TouchedFile,
} from "./record-origin.ts";

/** When record A, and each record signed off in its batch, was signed. */
const BATCH = "2026-10-02T13:30:00Z";

/** Where the record arrived. */
const ARRIVED = "kb/c.md";

/** Find where the record at `ARRIVED` came from. */
function findOrigin(params: {
  /** The record's path, `ARRIVED` by default. @example "kb/sub/c.md" */
  filePath?: string;

  /** The record, record A by default. @example `signed()` */
  text?: string | undefined;

  /** The files its commit touched. @example `[{ before: signed(), … }]` */
  touched: readonly TouchedFile[];
}): RecordOrigin {
  const { filePath = ARRIVED, text = signed(), touched } = params;

  return findRecordOrigin({
    departed: touched
      .map(readDepartedRecord)
      .filter((record): record is DepartedRecord => record !== undefined),
    filePath,
    text,
  });
}

/** The origin when it's the record at a path. */
function found(path: string): RecordOrigin {
  return { kind: "found", path };
}

/** A fabricated record, signed off after it was generated. */
function signed(
  params: {
    /** When it was signed off, or `undefined` for never. @example BATCH */
    at?: string | undefined;

    /** Its body. @example "A." */
    body?: string;

    /** When it was generated, or `undefined` for no stamp. @example BATCH */
    generated?: string | undefined;

    /** Its title. @example "A" */
    title?: string;
  } = {}
): string {
  const { body = "A.", title = "A" } = params;
  const at = "at" in params ? params.at : BATCH;
  const generated =
    "generated" in params ? params.generated : "2026-10-01T15:00:00Z";

  return [
    "---",
    "type: Decision",
    `title: ${title}`,
    ...(generated === undefined
      ? []
      : [`generated: { by: claude-code/1.0, at: ${generated} }`]),
    ...(at === undefined ? [] : [`verified: [{ by: human:a, at: ${at} }]`]),
    `---\n\n${body}\n`,
  ].join("\n");
}

/** The stub `okf mv --stub` leaves, naming where its record moved. */
function stub(target: string): string {
  return `---\ntype: Decision\nstatus: deprecated\nsuperseded_by: ${target}\n---\n`;
}

describe("findRecordOrigin", () => {
  test.each([
    {
      description: "deleted, its body edited",
      text: signed({ body: "A, and more." }),
      touched: [{ after: undefined, before: signed(), path: "kb/a.md" }],
    },
    {
      description: "deleted, its body and stamp changed, its title kept",
      text: signed({ body: "B.", generated: "2026-10-05T15:00:00Z" }),
      touched: [{ after: undefined, before: signed(), path: "kb/a.md" }],
    },
    {
      description: "replaced by a stub that names it, its body edited",
      text: signed({ body: "B.", title: "B" }),
      touched: [{ after: stub("/c.md"), before: signed(), path: "kb/a.md" }],
    },
    {
      description: "never signed off, replaced by a stub that names it",
      text: signed({ at: undefined, body: "B." }),
      touched: [
        {
          after: stub("c.md#why"),
          before: signed({ at: undefined }),
          path: "kb/a.md",
        },
      ],
    },
    {
      description: "replaced by another record, its body kept",
      touched: [
        {
          after: signed({ at: "2026-11-01T10:00:00Z", body: "New." }),
          before: signed({ title: "Old" }),
          path: "kb/a.md",
        },
      ],
    },
    {
      description: "replaced by another record, its title kept",
      text: signed({ body: "B." }),
      touched: [
        {
          after: signed({ at: "2026-11-01T10:00:00Z", body: "New." }),
          before: signed(),
          path: "kb/a.md",
        },
      ],
    },
  ])("finds a record $description", ({ text, touched }) => {
    // Given/When/Then - the record's path before the commit
    expect(findOrigin({ text, touched })).toStrictEqual(found("kb/a.md"));
  });

  test.each([
    { filePath: "kb/c.md", target: "/c.md" },
    { filePath: "kb/c.md", target: "c.md" },
    { filePath: "kb/sub/c.md", target: "sub/c.md" },
    { filePath: "kb/sub/c.md", target: "/sub/c.md" },
    { filePath: "kb/c.md", target: "/kb/c.md" },
    { filePath: "kb/c d.md", target: "/c%20d.md" },
    { filePath: "c.md", target: "../c.md" },
  ])("reads a stub's $target as $filePath", ({ filePath, target }) => {
    // Given - a record never signed off, so only the stub can tell
    const before = signed({ at: undefined });

    // When - finding where the record at that path came from
    const origin = findOrigin({
      filePath,
      text: before,
      touched: [{ after: stub(target), before, path: "kb/a.md" }],
    });

    // Then - the stub's path
    expect(origin).toStrictEqual(found("kb/a.md"));
  });

  test.each([
    {
      description: "the stub that names it",
      others: [
        { after: stub("/c.md"), before: signed({ body: "B." }) },
        { after: undefined, before: signed() },
      ],
    },
    {
      description: "the same body",
      others: [
        { after: undefined, before: signed({ title: "Z" }) },
        { after: undefined, before: signed({ body: "B." }) },
      ],
    },
    {
      description: "the same stamp",
      others: [
        { after: undefined, before: signed({ body: "B.", title: "B" }) },
        {
          after: undefined,
          before: signed({ body: "B.", generated: "2026-09-01T15:00:00Z" }),
        },
      ],
    },
    {
      description: "the same title",
      others: [
        { after: undefined, before: signed({ body: "B." }) },
        { after: undefined, before: signed({ body: "C.", title: "C" }) },
      ],
    },
  ])(
    "tells two records with one sign-off apart by $description",
    ({ others }) => {
      // Given - two records signed off together, the first the origin
      const touched = others.map((other, index) => ({
        ...other,
        path: index === 0 ? "kb/a.md" : "kb/b.md",
      }));

      // When/Then - the first, in either order
      expect(findOrigin({ touched })).toStrictEqual(found("kb/a.md"));

      expect(findOrigin({ touched: [...touched].reverse() })).toStrictEqual(
        found("kb/a.md")
      );
    }
  );

  test.each([
    {
      description: "two records alike left",
      touched: [
        { after: undefined, before: signed({ body: "B." }), path: "kb/a.md" },
        { after: undefined, before: signed({ body: "C." }), path: "kb/b.md" },
      ],
    },
    {
      description: "the one that left shares only its sign-off",
      touched: [
        {
          after: undefined,
          before: signed({
            body: "B.",
            generated: "2026-09-01T15:00:00Z",
            title: "B",
          }),
          path: "kb/b.md",
        },
      ],
    },
    {
      description: "its stub names another record",
      touched: [
        {
          after: stub("/d.md"),
          before: signed({ body: "B." }),
          path: "kb/b.md",
        },
      ],
    },
    {
      description: "it was edited where it is, its sign-off kept",
      touched: [
        {
          after: signed({ body: "B, and more." }),
          before: signed({ body: "B." }),
          path: "kb/b.md",
        },
      ],
    },
  ])("is unclear when $description", ({ touched }) => {
    // Given/When/Then - no record credited
    expect(findOrigin({ touched })).toStrictEqual({ kind: "unclear" });
  });

  test.each([
    {
      description: "a record with another sign-off",
      touched: [
        {
          after: undefined,
          before: signed({ at: "2026-09-02T13:30:00Z" }),
          path: "kb/a.md",
        },
      ],
    },
    {
      description: "a record still there, only re-stamped",
      touched: [
        {
          after: signed({ generated: "2026-10-05T15:00:00Z" }),
          before: signed(),
          path: "kb/a.md",
        },
      ],
    },
    {
      description: "a record the commit added",
      touched: [{ after: signed(), before: undefined, path: "kb/a.md" }],
    },
    {
      description: "a stub that was one already",
      touched: [
        { after: stub("/c.md"), before: stub("/b.md"), path: "kb/a.md" },
      ],
    },
    {
      description: "a file with no frontmatter",
      touched: [{ after: undefined, before: "A.\n", path: "kb/a.md" }],
    },
  ])("finds none from $description", ({ touched }) => {
    // Given/When/Then - the record started here
    expect(findOrigin({ touched })).toStrictEqual({ kind: "none" });
  });

  test("finds none for a new record a deprecated one names", () => {
    // Given - a record superseded by a new one, its body taken out, as a
    // stub has none
    const touched = [
      { after: stub("/c.md"), before: signed(), path: "kb/a.md" },
    ];
    const text = signed({
      at: undefined,
      body: "B.",
      generated: "2026-11-01T15:00:00Z",
      title: "B",
    });

    // When/Then - the new record's own history
    expect(findOrigin({ text, touched })).toStrictEqual({ kind: "none" });
  });

  test("finds the record a stub doesn't name when the named one isn't it", () => {
    // Given - a record moved onto another's path as a third left a stub
    // there, each with a sign-off of its own, all generated at one time
    const origin = signed({ at: "2026-09-02T13:30:00Z", body: "B." });

    // When/Then - the one that held its sign-off
    expect(
      findOrigin({
        text: signed({ at: "2026-09-02T13:30:00Z", body: "B, and more." }),
        touched: [
          { after: stub("/c.md"), before: signed(), path: "kb/a.md" },
          { after: undefined, before: origin, path: "kb/b.md" },
        ],
      })
    ).toStrictEqual(found("kb/b.md"));
  });

  test("finds none for two records with no stamp at all", () => {
    // Given - a stub naming a record, where neither holds a `generated`
    const bare = signed({ at: undefined, generated: undefined });

    // When/Then - nothing shows they're one record
    expect(
      findOrigin({
        text: bare,
        touched: [{ after: stub("/c.md"), before: bare, path: "kb/a.md" }],
      })
    ).toStrictEqual({ kind: "none" });
  });

  test("finds none for a record whose frontmatter can't be read", () => {
    // Given/When/Then - no sign-off to look for
    expect(
      findOrigin({
        text: "---\ntitle: [\n---\n\nA.\n",
        touched: [{ after: undefined, before: signed(), path: "kb/a.md" }],
      })
    ).toStrictEqual({ kind: "none" });
  });

  test("doesn't take two empty bodies for the same one", () => {
    // Given - two records with no body and one sign-off, one in a stub that
    // names another record
    const text = signed({ body: "", generated: undefined, title: "C" });

    // When/Then - no mark tells them to be one
    expect(
      findOrigin({
        text,
        touched: [
          {
            after: stub("/d.md"),
            before: signed({ body: "", title: "A" }),
            path: "kb/a.md",
          },
        ],
      })
    ).toStrictEqual({ kind: "unclear" });
  });
});

describe("isNewThere", () => {
  test.each([
    { before: undefined, description: "no file" },
    { before: stub("/b.md"), description: "a stub" },
    {
      before: signed({ at: "2026-09-02T13:30:00Z", body: "B.", title: "B" }),
      description: "another record",
    },
  ])("finds a record new where there was $description", ({ before }) => {
    // Given/When/Then - a commit brought it there
    expect(isNewThere({ before, text: signed() })).toBe(true);
  });

  test.each([
    {
      before: signed({ at: "2026-09-02T13:30:00Z", body: "B." }),
      description: "edited and signed off again",
    },
    {
      before: signed({ at: "2026-09-02T13:30:00Z", title: "B" }),
      description: "retitled and signed off again",
    },
    {
      before: signed({ body: "B.", title: "B" }),
      description: "retitled and edited",
    },
    {
      before: signed({ body: "B." }).replace("title: A", 'title: "A"'),
      description: "edited, its title quoted anew",
    },
    { before: "A.\n", description: "given frontmatter" },
  ])("finds a record $description the one that was there", ({ before }) => {
    // Given/When/Then - the same record, changed where it is
    expect(isNewThere({ before, text: signed() })).toBe(false);
  });

  test("finds a record new where another with no title was", () => {
    // Given - two records with no title, signed off at different times
    const dropTitle = (text: string): string =>
      text.replace(/^title:.*\n/mu, "");
    const before = dropTitle(
      signed({ at: "2026-09-02T13:30:00Z", body: "B." })
    );

    // When/Then - a commit put one at the other's path
    expect(isNewThere({ before, text: dropTitle(signed()) })).toBe(true);
  });
});

describe("canBeOrigin", () => {
  test.each([
    {
      before: signed(),
      description: "a file that held its sign-off",
      expected: true,
      isStub: false,
    },
    {
      before: undefined,
      description: "a file the commit added",
      expected: false,
      isStub: true,
    },
    {
      before: signed({ at: "2026-09-02" }),
      description: "a file that held another",
      expected: false,
      isStub: false,
    },
    {
      before: signed({ at: undefined }),
      description: "a stub",
      expected: true,
      isStub: true,
    },
  ])("says $expected of $description", ({ before, expected, isStub }) => {
    // Given - the times record A was signed off at
    const times = listSignOffTimes(signed());

    // When/Then - whether the file is worth parsing
    expect(times).toStrictEqual([BATCH]);

    expect(canBeOrigin({ before, isStub, times })).toBe(expected);
  });

  test("lists no time for a record whose frontmatter can't be read", () => {
    // Given/When/Then - none
    expect(listSignOffTimes("---\ntitle: [\n---\n")).toStrictEqual([]);
  });
});

describe("hasLeft", () => {
  test("finds a sign-off whose signer's accent is typed as two characters", () => {
    // Given - one record, its signer written in each Unicode form
    const before = signed().replace("human:a", "human:Jos\u{E9}");
    const after = signed().replace("human:a", "human:Jose\u{301}");

    // When/Then - the same sign-off, so the record is still there
    expect(hasLeft({ after, before })).toBe(false);
  });

  test.each([
    { after: signed({ body: "*A.*" }), description: "reformatted" },
    { after: signed({ title: "B" }), description: "retitled" },
  ])("finds a record $description still there", ({ after }) => {
    // Given/When/Then - the same body and sign-off
    expect(hasLeft({ after, before: signed() })).toBe(false);
  });

  test.each([
    { after: signed({ body: "B." }), description: "with another body" },
    { after: signed({ at: undefined }), description: "with no sign-off" },
    { after: "A.\n", description: "with no frontmatter" },
  ])("finds a record gone from a file $description", ({ after }) => {
    // Given/When/Then - its content is no longer there
    expect(hasLeft({ after, before: signed() })).toBe(true);
  });
});
