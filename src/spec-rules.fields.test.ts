import { describe, expect, test } from "vitest";

import { concept, record } from "#test/repo";
import { findHits, findLines, ROOT_INDEX } from "#test/spec-rules";

describe("W101 timestamp-format", () => {
  test.each([
    {
      description: "a date-time generated.at",
      expected: [],
      lines: ["generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }"],
    },
    {
      description: "a date-only generated.at",
      expected: [],
      lines: ["generated: { by: claude-code/1.0, at: 2026-10-01 }"],
    },
    {
      description: "a date-time with an offset and fraction",
      expected: [],
      lines: [
        "generated: { by: claude-code/1.0, at: 2026-10-01t15:00:00.5+02:00 }",
      ],
    },
    {
      description: "a generated.at in words",
      expected: ["kb/a.md:5"],
      lines: ["generated:", "  by: claude-code/1.0", "  at: yesterday"],
    },
    {
      description: "a generated.at with no offset",
      expected: ["kb/a.md:3"],
      lines: ["generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00 }"],
    },
    {
      description: "a generated.at with no seconds",
      expected: ["kb/a.md:3"],
      lines: ["generated: { by: claude-code/1.0, at: 2026-10-01T15:00Z }"],
    },
    {
      description: "a generated.at at hour 24",
      expected: ["kb/a.md:3"],
      lines: ["generated: { by: claude-code/1.0, at: 2026-10-01T24:00:00Z }"],
    },
    {
      description: "a generated.at with an offset out of range",
      expected: ["kb/a.md:3"],
      lines: [
        "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00+99:99 }",
      ],
    },
    {
      description: "a generated.at that isn't a real date",
      expected: ["kb/a.md:3"],
      lines: ["generated: { by: claude-code/1.0, at: 2026-02-30 }"],
    },
    {
      description: "a generated.at with no by, which W102 reports",
      expected: [],
      lines: ["generated: { at: yesterday }"],
    },
    {
      description: "a blank generated.at",
      expected: [],
      lines: ["generated: { by: claude-code/1.0, at: ~ }"],
    },
    {
      description: "a bad verified[].at",
      expected: ["kb/a.md:5"],
      lines: ["verified:", "  - by: human:a", "    at: soon"],
    },
    {
      description: "an incomplete verified event, which W104 reports",
      expected: [],
      lines: ["verified:", "  - at: soon"],
    },
    {
      description: "a bad stale_after",
      expected: ["kb/a.md:3"],
      lines: ["stale_after: next year"],
    },
    {
      description: "a stale_after that's a mapping",
      expected: ["kb/a.md:3"],
      lines: ["stale_after: { at: 2027-01-01 }"],
    },
    {
      description: "a good stale_after",
      expected: [],
      lines: ["stale_after: 2027-01-01"],
    },
    {
      description: "a blank stale_after",
      expected: [],
      lines: ['stale_after: ""'],
    },
  ])("checks $description", ({ expected, lines }) => {
    // When/Then - the lines it reports
    expect(
      findLines({ code: "W101", files: { "kb/a.md": concept(lines) } })
    ).toStrictEqual(expected);
  });

  test("checks nothing in a file that isn't a concept", () => {
    // When/Then - nothing, without a type
    expect(
      findLines({
        code: "W101",
        files: { "kb/a.md": record(["stale_after: next year"]) },
      })
    ).toStrictEqual([]);
  });

  test("quotes the value, or names one that isn't text", () => {
    // Given - a mapping for an at, and text for stale_after
    const text = concept([
      "generated: { by: claude-code/1.0, at: { day: 1 } }",
      "stale_after: soon",
    ]);

    // When - checking it
    const messages = findHits({ code: "W101", files: { "kb/a.md": text } }).map(
      ({ message }) => message
    );

    // Then - each described
    expect(messages).toStrictEqual([
      "generated.at is an RFC 3339 date-time with an offset, such as 2026-06-30T14:00:00Z, or a date such as 2026-06-30 (§5); found a value that isn't text",
      'stale_after does not parse, so consumers never treat the concept as fresh (§5.5); found "soon"',
    ]);
  });
});

describe("W102 generated-shape", () => {
  test.each([
    {
      description: "a mapping with a by",
      expected: [],
      lines: ["generated: { by: claude-code/1.0 }"],
    },
    {
      description: "an anchored mapping, through an alias",
      expected: [],
      lines: [
        "base: &g { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }",
        "generated: *g",
      ],
    },
    { description: "no generated", expected: [], lines: [] },
    { description: "a null generated", expected: [], lines: ["generated: ~"] },
    { description: "an empty list", expected: [], lines: ["generated: []"] },
    { description: "an empty string", expected: [], lines: ['generated: ""'] },
    {
      description: "text",
      expected: ["kb/a.md:3"],
      lines: ["generated: claude-code/1.0"],
    },
    {
      description: "a mapping with no by",
      expected: ["kb/a.md:3"],
      lines: ["generated: { at: 2026-10-01T15:00:00Z }"],
    },
    {
      description: "a mapping with a blank by",
      expected: ["kb/a.md:3"],
      lines: ["generated: { by: null }"],
    },
  ])("checks $description", ({ expected, lines }) => {
    // When/Then - the lines it reports
    expect(
      findLines({ code: "W102", files: { "kb/a.md": concept(lines) } })
    ).toStrictEqual(expected);
  });
});

describe("W103 actor-format", () => {
  test.each([
    {
      description: "a producer and version",
      expected: [],
      lines: ["generated: { by: claude-code/2.1.316 }"],
    },
    {
      description: "a scheme and id",
      expected: [],
      lines: ["generated: { by: human:someone }"],
    },
    {
      description: "a bare name",
      expected: ["kb/a.md:3"],
      lines: ["generated: { by: claude }"],
    },
    {
      description: "a bare name in a verified event",
      expected: ["kb/a.md:5"],
      lines: ["verified:", "  - at: 2026-10-02T00:00:00Z", "    by: someone"],
    },
    {
      description: "an incomplete verified event, which W104 reports",
      expected: [],
      lines: ["verified:", "  - by: someone"],
    },
  ])("checks $description", ({ expected, lines }) => {
    // When/Then - the lines it reports
    expect(
      findLines({ code: "W103", files: { "kb/a.md": concept(lines) } })
    ).toStrictEqual(expected);
  });

  test("names an actor that isn't text", () => {
    // When - checking a by that's a mapping
    const hits = findHits({
      code: "W103",
      files: { "kb/a.md": concept(["generated: { by: { name: a } }"]) },
    });

    // Then - described as not text
    expect(hits.map(({ message }) => message)).toStrictEqual([
      "generated.by is an actor: <producer>/<version> or <scheme>:<id>, such as human:<id> (§7); found a value that isn't text",
    ]);
  });
});

describe("W104 verified-event-shape", () => {
  test.each([
    {
      description: "a complete event",
      expected: [],
      lines: ["verified:", "  - { by: human:a, at: 2026-10-02T00:00:00Z }"],
    },
    {
      description: "a bare mapping that's complete",
      expected: [],
      lines: ["verified: { by: human:a, at: 2026-10-02T00:00:00Z }"],
    },
    {
      description: "an anchored event, through an alias",
      expected: [],
      lines: [
        "base: &v { by: human:a, at: 2026-10-02T00:00:00Z }",
        "verified:",
        "  - *v",
      ],
    },
    { description: "no verified", expected: [], lines: [] },
    { description: "a null verified", expected: [], lines: ["verified: null"] },
    { description: "an empty list", expected: [], lines: ["verified: []"] },
    {
      description: "an event with no at",
      expected: ["kb/a.md:5"],
      lines: [
        "verified:",
        "  - { by: human:a, at: 2026-10-02T00:00:00Z }",
        "  - { by: human:b }",
      ],
    },
    {
      description: "a bare mapping with no at",
      expected: ["kb/a.md:3"],
      lines: ["verified: { by: human:a }"],
    },
    {
      description: "an event that's text",
      expected: ["kb/a.md:4"],
      lines: ["verified:", "  - human:a"],
    },
    {
      description: "an anchored event with no by",
      expected: ["kb/a.md:3"],
      lines: ["base: &v { at: 2026-10-02T00:00:00Z }", "verified: [*v]"],
    },
  ])("checks $description", ({ expected, lines }) => {
    // When/Then - the lines it reports
    expect(
      findLines({ code: "W104", files: { "kb/a.md": concept(lines) } })
    ).toStrictEqual(expected);
  });

  test("names the event's index", () => {
    // When - checking a second event with no by
    const hits = findHits({
      code: "W104",
      files: {
        "kb/a.md": concept([
          "verified:",
          "  - { by: human:a, at: 2026-10-02T00:00:00Z }",
          '  - { by: "", at: 2026-10-03T00:00:00Z }',
        ]),
      },
    });

    // Then - verified[1]
    expect(hits.map(({ message }) => message)).toStrictEqual([
      "verified[1] needs by and at; consumers ignore it (§5.2)",
    ]);
  });
});

describe("W105 status-value", () => {
  test.each([
    { description: "draft", expected: [], lines: ["status: draft"] },
    { description: "stable", expected: [], lines: ["status: stable"] },
    { description: "deprecated", expected: [], lines: ["status: deprecated"] },
    { description: "no status", expected: [], lines: [] },
    { description: "a blank status", expected: [], lines: ["status:"] },
    {
      description: "a value OKF doesn't define",
      expected: [
        'status is draft, stable, or deprecated; consumers treat "final" as not current (§5.4)',
      ],
      lines: ["status: final"],
    },
    {
      description: "a mapping",
      expected: [
        "status is draft, stable, or deprecated; consumers treat this value as not current (§5.4)",
      ],
      lines: ["status: { value: draft }"],
    },
  ])("checks $description", ({ expected, lines }) => {
    // When/Then - the messages it reports
    expect(
      findHits({ code: "W105", files: { "kb/a.md": concept(lines) } }).map(
        ({ message }) => message
      )
    ).toStrictEqual(expected);
  });
});

describe("W108 footnote-source", () => {
  test.each([
    {
      description: "a footnote with its source",
      expected: [],
      text:
        record([
          "type: Decision",
          "sources:",
          "  - id: spec",
          "    resource: https://example.com",
        ]) + "\nA claim.[^spec]\n\n[^spec]: The spec.\n",
    },
    {
      description: "a bare mapping as the one source",
      expected: [],
      text:
        record([
          "type: Decision",
          "sources: { id: spec, resource: https://example.com }",
        ]) + "\nA claim.[^spec]\n",
    },
    {
      description: "a footnote with no source, once",
      expected: ["kb/a.md:11"],
      text:
        record([
          "type: Decision",
          "sources:",
          "  - resource: https://example.com",
        ]) + "\nA claim.[^gone]\n\n[^gone]: Gone.\n",
    },
    {
      description: "a footnote and no sources",
      expected: ["kb/a.md:9"],
      text: record(["type: Decision"]) + "\nA claim.[^gone]\n",
    },
    {
      description: "a footnote in code",
      expected: [],
      text: record(["type: Decision"]) + "\n`[^gone]`\n\n```\n[^gone]\n```\n",
    },
    {
      description: "a file that isn't a concept",
      expected: [],
      text: "# A\n\nA claim.[^gone]\n",
    },
  ])("checks $description", ({ expected, text }) => {
    // When/Then - the lines it reports
    expect(
      findLines({ code: "W108", files: { "kb/a.md": text } })
    ).toStrictEqual(expected);
  });
});

describe("W110 tags-list", () => {
  test.each([
    { description: "a list", expected: [], lines: ["tags: [cli]"] },
    { description: "no tags", expected: [], lines: [] },
    { description: "null tags", expected: [], lines: ["tags: ~"] },
    {
      description: "text with commas",
      expected: [
        'write tags as a YAML list (§4.1, §11.2); consumers read it as the single tag "cli, api"',
      ],
      lines: ["tags: cli, api"],
    },
    {
      description: "a single word",
      expected: ["write tags as a YAML list (§4.1, §11.2)"],
      lines: ["tags: cli"],
    },
    {
      description: "a mapping",
      expected: ["write tags as a YAML list of strings (§4.1)"],
      lines: ["tags: { cli: true }"],
    },
  ])("checks $description", ({ expected, lines }) => {
    // When/Then - the messages it reports
    expect(
      findHits({ code: "W110", files: { "kb/a.md": concept(lines) } }).map(
        ({ message }) => message
      )
    ).toStrictEqual(expected);
  });
});

describe("W117 string-quoted", () => {
  test.each([
    {
      description: "a plain title",
      expected: [],
      lines: ["title: Plain words"],
    },
    { description: "a quoted number", expected: [], lines: ['title: "1.0"'] },
    {
      description: "a number tagged as text",
      expected: [],
      lines: ["title: !!str 1.0"],
    },
    {
      description: "a value tagged as a number",
      expected: ["kb/a.md:3"],
      lines: ["title: !!float 1.0"],
    },
    { description: "a mapping", expected: [], lines: ["title: { a: 1 }"] },
    { description: "a number", expected: ["kb/a.md:3"], lines: ["title: 1.0"] },
    {
      description: "a boolean",
      expected: ["kb/a.md:3"],
      lines: ["status: true"],
    },
    {
      description: "a hex number",
      expected: ["kb/a.md:3"],
      lines: ["description: 0x1F"],
    },
    {
      description: "an infinity",
      expected: ["kb/a.md:3"],
      lines: ["description: -.inf"],
    },
    {
      description: "an okf_version, outside the root index.md",
      expected: [],
      lines: ["okf_version: 0.3"],
    },
  ])("checks a concept's $description", ({ expected, lines }) => {
    // When/Then - the lines it reports
    expect(
      findLines({ code: "W117", files: { "kb/a.md": concept(lines) } })
    ).toStrictEqual(expected);
  });

  test("checks a number for a type", () => {
    // When - checking a type written as a number
    const hits = findHits({
      code: "W117",
      files: { "kb/a.md": record(["type: 12"]) },
    });

    // Then - the message names the key and value
    expect(hits).toStrictEqual([
      {
        line: 2,
        message:
          "quote type: YAML's core schema reads 12 as a number or a boolean, not a string (§4)",
        path: "kb/a.md",
      },
    ]);
  });

  test.each([
    { description: "a quoted okf_version", expected: [], text: ROOT_INDEX },
    {
      description: "a plain okf_version",
      expected: ["kb/index.md:2"],
      text: "---\nokf_version: 0.3\n---\n",
    },
    {
      description: "a boolean okf_version",
      expected: ["kb/index.md:2"],
      text: "---\nokf_version: true\n---\n",
    },
    {
      description: "no okf_version",
      expected: [],
      text: "---\ntitle: KB\n---\n",
    },
  ])("checks the root index.md's $description", ({ expected, text }) => {
    // When/Then - the lines it reports
    expect(
      findLines({ code: "W117", files: { "kb/index.md": text } })
    ).toStrictEqual(expected);
  });
});

describe("W122 date-only-trust-time", () => {
  test.each([
    {
      description: "a date-only generated.at",
      expected: [
        "write generated.at as a date-time, because consumers compare generated.at with verified[].at (§5)",
      ],
      lines: ["generated: { by: claude-code/1.0, at: 2026-10-01 }"],
    },
    {
      description: "a date-only verified[].at",
      expected: [
        "write verified[0].at as a date-time, because consumers compare generated.at with verified[].at (§5)",
      ],
      lines: ["verified: [{ by: human:a, at: 2026-10-02 }]"],
    },
    {
      description: "date-times",
      expected: [],
      lines: [
        "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }",
        "verified: [{ by: human:a, at: 2026-10-02T15:00:00Z }]",
      ],
    },
    {
      description: "a date that isn't real, which W101 reports",
      expected: [],
      lines: ["generated: { by: claude-code/1.0, at: 2026-02-30 }"],
    },
    {
      description: "an at that's a mapping",
      expected: [],
      lines: ["generated: { by: claude-code/1.0, at: { day: 1 } }"],
    },
  ])("checks $description", ({ expected, lines }) => {
    // When/Then - the messages it reports
    expect(
      findHits({ code: "W122", files: { "kb/a.md": concept(lines) } }).map(
        ({ message }) => message
      )
    ).toStrictEqual(expected);
  });
});

describe("W123 superseded-by-status", () => {
  test.each([
    {
      description: "superseded_by on a deprecated concept",
      expected: [],
      lines: ["status: deprecated", "superseded_by: /b.md"],
    },
    {
      description: "superseded_by on a draft",
      expected: ["kb/a.md:4"],
      lines: ["status: draft", "superseded_by: /b.md"],
    },
    {
      description: "superseded_by with no status",
      expected: ["kb/a.md:3"],
      lines: ["superseded_by: /b.md"],
    },
    {
      description: "no superseded_by",
      expected: [],
      lines: ["status: draft"],
    },
  ])("checks $description", ({ expected, lines }) => {
    // When/Then - the lines it reports
    expect(
      findLines({
        code: "W123",
        existing: ["kb/b.md"],
        files: { "kb/a.md": concept(lines) },
      })
    ).toStrictEqual(expected);
  });
});
