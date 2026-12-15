import { describe, expect, test } from "vitest";

import { findHits, findLines } from "#test/spec-rules";

/** A contract every §10 rule passes, apart from the line under test. */
const CONTRACT = [
  "runtime: bigquery",
  "executor: { resource: https://run.example, receipt: [job_id] }",
  "attester: { resource: https://attest.example }",
];

/** A `Computation` section with one fenced block. */
const ONE_FENCE = "# Rev\n\n## Computation\n\n```sql\nSELECT 1\n```\n";

/** Build a fabricated Attested Computation from frontmatter and a body. */
function computation(lines: readonly string[], body = ONE_FENCE): string {
  return `---\n${["type: Attested Computation", ...lines].join("\n")}\n---\n${body}`;
}

describe("W111 computation-runtime", () => {
  test.each([
    {
      description: "a runtime",
      expected: [],
      text: computation(CONTRACT),
    },
    {
      description: "no runtime, at the type",
      expected: ["kb/a.md:2"],
      text: computation(CONTRACT.slice(1)),
    },
    {
      description: "an empty runtime, at its own line",
      expected: ["kb/a.md:3"],
      text: computation(["runtime: ''", ...CONTRACT.slice(1)]),
    },
    {
      description: "another type, even in another case",
      expected: [],
      text: "---\ntype: attested computation\n---\n# Rev\n",
    },
  ])("checks $description", ({ expected, text }) => {
    // When/Then - the lines reported
    expect(
      findLines({ code: "W111", files: { "kb/a.md": text } })
    ).toStrictEqual(expected);
  });

  test("says what's missing", () => {
    // Given - no runtime
    const files = { "kb/a.md": computation(CONTRACT.slice(1)) };

    // When/Then - the message
    expect(findHits({ code: "W111", files })).toStrictEqual([
      {
        line: 2,
        message: "an Attested Computation needs runtime (§10.2)",
        path: "kb/a.md",
      },
    ]);
  });
});

describe("W112 computation-given and W126 computation-one-fence", () => {
  test.each([
    {
      body: ONE_FENCE,
      description: "one fence in the section",
      expected: { W112: [], W126: [] },
      lines: CONTRACT,
    },
    {
      body: "# Rev\n",
      description: "a computation file and no fence",
      expected: { W112: [], W126: [] },
      lines: [...CONTRACT, "computation: https://sql.example/rev.sql"],
    },
    {
      body: ONE_FENCE,
      description: "a computation file and a fence",
      expected: { W112: ["kb/a.md:6"], W126: [] },
      lines: [...CONTRACT, "computation: https://sql.example/rev.sql"],
    },
    {
      body: "# Rev\n",
      description: "neither, at the type",
      expected: { W112: ["kb/a.md:2"], W126: [] },
      lines: CONTRACT,
    },
    {
      body: "# Rev\n",
      description: "neither, at an empty computation",
      expected: { W112: ["kb/a.md:6"], W126: [] },
      lines: [...CONTRACT, "computation: ''"],
    },
    {
      body: "# Rev\n\n## Other\n\n```\nA\n```\n",
      description: "a fence outside the section",
      expected: { W112: ["kb/a.md:2"], W126: [] },
      lines: CONTRACT,
    },
    {
      body: "# Rev\n\n## Computation\n\nNone here.\n\n## Next\n\n```\nA\n```\n",
      description: "a fence after the section ends",
      expected: { W112: ["kb/a.md:2"], W126: [] },
      lines: CONTRACT,
    },
    {
      body: "# Computation\n\n## Detail\n\n```\nA\n```\n",
      description: "a fence in the section's subsection",
      expected: { W112: [], W126: [] },
      lines: CONTRACT,
    },
    {
      body: "# Rev\n\n## computation ##\n\n~~~\nA\n~~~\n",
      description: "a heading in another case, closed with #",
      expected: { W112: [], W126: [] },
      lines: CONTRACT,
    },
    {
      body: "# Rev\n\n```\n## Computation\n```\n\n```\nA\n```\n",
      description: "a heading inside a fence",
      expected: { W112: ["kb/a.md:2"], W126: [] },
      lines: CONTRACT,
    },
    {
      body: "# Rev\n\n## Computation\n\n```sql\nA\n```\n\n```sql\nB\n```\n",
      description: "two fences in the section, at the second",
      expected: { W112: [], W126: ["kb/a.md:15"] },
      lines: CONTRACT,
    },
    {
      body: "# Rev\n\n## Computation\n\n```\nA\n```\n```\nB\n```\n",
      description: "two fences with no line between",
      expected: { W112: [], W126: ["kb/a.md:14"] },
      lines: CONTRACT,
    },
    {
      body: "# Rev\n\n## Computation\n\n- step\n\n    ```sql\n    A\n    ```\n\n> ```\n> B\n> ```\n",
      description: "a fence in a list item and one in a quote, at the second",
      expected: { W112: [], W126: ["kb/a.md:17"] },
      lines: CONTRACT,
    },
    {
      body: "# Rev\n\n## Computation\n\n```\nA\n```\n\n```\nB\n```\n",
      description: "two fences and a computation file",
      expected: { W112: ["kb/a.md:6"], W126: [] },
      lines: [...CONTRACT, "computation: https://sql.example/rev.sql"],
    },
  ])("checks $description", ({ body, expected, lines }) => {
    // Given - a computation with that body
    const files = { "kb/a.md": computation(lines, body) };

    // When/Then - what each rule reports
    expect({
      W112: findLines({ code: "W112", files }),
      W126: findLines({ code: "W126", files }),
    }).toStrictEqual(expected);
  });

  test("says what's wrong", () => {
    // Given - one computation with a file and a fence, one with neither,
    // and one with two fences
    const files = {
      "kb/a.md": computation([
        ...CONTRACT,
        "computation: https://sql.example/rev.sql",
      ]),
      "kb/b.md": computation(CONTRACT, "# Rev\n"),
      "kb/c.md": computation(
        CONTRACT,
        "# Rev\n\n## Computation\n\n```\nA\n```\n\n```\nB\n```\n"
      ),
    };

    // When/Then - the messages
    expect([
      ...findHits({ code: "W112", files }),
      ...findHits({ code: "W126", files }),
    ]).toStrictEqual([
      {
        line: 6,
        message:
          "with a computation field, do not also put a fenced block in the Computation section (§10.3)",
        path: "kb/a.md",
      },
      {
        line: 2,
        message:
          "no computation: no computation field and no fenced block in a Computation section, so the concept is not attestable (§10.3)",
        path: "kb/b.md",
      },
      {
        line: 15,
        message:
          "put exactly one fenced block in the Computation section; consumers use the first of 2 (§10.3)",
        path: "kb/c.md",
      },
    ]);
  });
});

describe("W113 parameter-shape", () => {
  test.each([
    {
      description: "entries with a name and a type",
      expected: [],
      lines: [
        "parameters:",
        "  - { name: year, type: integer, required: true }",
      ],
    },
    {
      description: "an entry with no type",
      expected: ["kb/a.md:7"],
      lines: ["parameters:", "  - { name: year }"],
    },
    {
      description: "an entry as text",
      expected: ["kb/a.md:7"],
      lines: ["parameters:", "  - year"],
    },
    {
      description: "a bare mapping with no name",
      expected: ["kb/a.md:6"],
      lines: ["parameters: { type: integer }"],
    },
    {
      description: "an empty list",
      expected: [],
      lines: ["parameters: []"],
    },
  ])("checks $description", ({ expected, lines }) => {
    // Given - a computation with those parameters
    const files = { "kb/a.md": computation([...CONTRACT, ...lines]) };

    // When/Then - the lines reported
    expect(findLines({ code: "W113", files })).toStrictEqual(expected);
  });

  test("names the entry", () => {
    // Given - the second parameter has no type
    const files = {
      "kb/a.md": computation([
        ...CONTRACT,
        "parameters:",
        "  - { name: year, type: integer }",
        "  - { name: month }",
      ]),
    };

    // When/Then - the message
    expect(findHits({ code: "W113", files })).toStrictEqual([
      {
        line: 8,
        message: "parameters[1] needs name and type (§10.2)",
        path: "kb/a.md",
      },
    ]);
  });
});

describe("W114 contract-resource", () => {
  test.each([
    {
      description: "an executor and an attester with resources",
      expected: [],
      lines: CONTRACT,
    },
    {
      description: "an executor as text",
      expected: ["kb/a.md:4"],
      lines: ["runtime: bigquery", "executor: run it"],
    },
    {
      description: "an attester with no resource",
      expected: ["kb/a.md:4"],
      lines: ["runtime: bigquery", "attester: { receipt: [job_id] }"],
    },
    {
      description: "an executor with no receipt, at the executor",
      expected: ["kb/a.md:4"],
      lines: ["runtime: bigquery", "executor: { resource: /run.md }"],
    },
    {
      description: "a receipt as text, at the receipt",
      expected: ["kb/a.md:6"],
      lines: [
        "runtime: bigquery",
        "executor:",
        "  resource: /run.md",
        "  receipt: job_id",
      ],
    },
    {
      description: "an empty receipt list",
      expected: [],
      lines: [
        "runtime: bigquery",
        "executor: { resource: /run.md, receipt: [] }",
      ],
    },
    {
      description: "neither",
      expected: [],
      lines: ["runtime: bigquery"],
    },
  ])("checks $description", ({ expected, lines }) => {
    // Given - a computation with that contract
    const files = {
      "kb/a.md": computation(lines),
      "kb/run.md": "---\ntype: Guide\n---\n# Run\n",
    };

    // When/Then - the lines reported
    expect(findLines({ code: "W114", files })).toStrictEqual(expected);
  });

  test("says what each needs", () => {
    // Given - an attester with no resource and an executor with no receipt
    const files = {
      "kb/a.md": computation([
        "runtime: bigquery",
        "executor: { resource: https://run.example }",
        "attester: https://attest.example",
      ]),
    };

    // When/Then - the messages
    expect(findHits({ code: "W114", files })).toStrictEqual([
      {
        line: 4,
        message: "executor.receipt lists the fields that a run returns (§10.2)",
        path: "kb/a.md",
      },
      {
        line: 5,
        message: "attester is a mapping with a resource field (§10.2)",
        path: "kb/a.md",
      },
    ]);
  });
});

describe("I205 no-attester", () => {
  test.each([
    {
      description: "an attester",
      expected: [],
      lines: CONTRACT,
    },
    {
      description: "no attester, at the type",
      expected: ["kb/a.md:2"],
      lines: CONTRACT.slice(0, 2),
    },
    {
      description: "an empty attester, at its own line",
      expected: ["kb/a.md:5"],
      lines: [...CONTRACT.slice(0, 2), "attester:"],
    },
  ])("checks $description", ({ expected, lines }) => {
    // Given - a computation with that contract
    const files = { "kb/a.md": computation(lines) };

    // When/Then - the lines reported
    expect(findLines({ code: "I205", files })).toStrictEqual(expected);
  });

  test("says what consumers can't do", () => {
    // Given - no attester
    const files = { "kb/a.md": computation(CONTRACT.slice(0, 2)) };

    // When/Then - the message
    expect(findHits({ code: "I205", files })).toStrictEqual([
      {
        line: 2,
        message:
          "without an attester, consumers cannot show values from this computation as attested (§10.2)",
        path: "kb/a.md",
      },
    ]);
  });
});
