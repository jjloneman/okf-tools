import { describe, expect, test } from "vitest";

import { concept } from "#test/repo";
import { findHits, findLines, ROOT_INDEX } from "#test/spec-rules";

describe("W115 link-target", () => {
  test("reports each link to a path the bundle doesn't hold", () => {
    // Given - a root index linking every kind of target
    const index = [
      "---",
      'okf_version: "0.3"',
      "---",
      "# KB",
      "",
      "- [A](a.md)",
      "- [Missing](missing.md)",
      "- [Web](https://example.com/missing.md)",
      "- [Host](//example.com/missing.md)",
      "- [Anchor](#missing)",
      "- [Query](a.md?view=1#top)",
      "- [Rooted](/a.md)",
      "- [Rooted missing](/sub/missing.md)",
      "- [Up](../elsewhere/missing.md)",
      "- [Parent](..)",
      "- [Space](a%20b.md)",
      "- [Bad escape](%E0%A4%A)",
      "- ![Image](missing.png)",
      "- `[Code](missing.md)`",
      "- [Folder](<sub>)",
      '- [Titled](a.md "The A record")',
      "",
      "```",
      "[Fenced](missing.md)",
      "```",
      "",
    ].join("\n");

    // When - checking it
    const hits = findHits({
      code: "W115",
      existing: ["kb/a b.md", "kb/sub"],
      files: { "kb/a.md": concept([]), "kb/index.md": index },
    });

    // Then - the three missing targets
    expect(hits).toStrictEqual([
      {
        line: 7,
        message: 'link target "missing.md" is not in the bundle (§6.1)',
        path: "kb/index.md",
      },
      {
        line: 13,
        message: 'link target "/sub/missing.md" is not in the bundle (§6.1)',
        path: "kb/index.md",
      },
      {
        line: 17,
        message: 'link target "%E0%A4%A" is not in the bundle (§6.1)',
        path: "kb/index.md",
      },
    ]);
  });

  test.each([
    {
      description: "a subfolder index.md to its own file",
      expected: [],
      files: { "kb/sub/b.md": concept([]), "kb/sub/index.md": "- [B](b.md)\n" },
    },
    {
      description: "a subfolder index.md to a missing file",
      expected: ["kb/sub/index.md:2"],
      files: { "kb/sub/index.md": "# Sub\n- [B](b.md)\n" },
    },
    {
      description: "a concept to a missing file",
      expected: ["kb/a.md:9"],
      files: { "kb/a.md": `${concept([])}\n[Missing](missing.md)\n` },
    },
    {
      description: "a file that isn't a concept",
      expected: [],
      files: { "kb/a.md": "# A\n\n[Missing](missing.md)\n" },
    },
    {
      description: "a log.md",
      expected: [],
      files: { "kb/log.md": "---\n---\n[Missing](missing.md)\n" },
    },
    {
      description: "a reference definition to a missing file",
      expected: ["kb/a.md:9"],
      files: { "kb/a.md": `${concept([])}\n[r]: missing.md "Gone"\n` },
    },
    {
      description: "a definition over two lines, on its target's, in order",
      expected: ["kb/a.md:10", "kb/a.md:12"],
      files: {
        "kb/a.md": `${concept([])}\n[r]:\n  missing.md\n\n[B](gone.md)\n`,
      },
    },
    {
      description: "a reference definition to its own file",
      expected: [],
      files: {
        "kb/a.md": `${concept([])}\n[r]: <b two.md>\n`,
        "kb/b two.md": concept([]),
      },
    },
    {
      description: "text that only looks like a reference definition",
      expected: [],
      files: { "kb/a.md": `${concept([])}\n[note]: see below\n` },
    },
    {
      description: "a footnote definition",
      expected: [],
      files: { "kb/a.md": `${concept([])}\n[^1]: missing.md\n` },
    },
    {
      description: "indented code",
      expected: [],
      files: { "kb/a.md": `${concept([])}\n    [x](missing.md)\n` },
    },
    {
      description: "a definition-shaped line inside a paragraph",
      expected: [],
      files: { "kb/a.md": `${concept([])}\nText\n[y]: missing.md\n` },
    },
    {
      description: "a fence four columns into a list item",
      expected: [],
      files: {
        "kb/a.md": `${concept([])}\n- a\n\n    \`\`\`\n    [z](missing.md)\n    \`\`\`\n`,
      },
    },
    {
      description: "quoted code, fenced and indented",
      expected: [],
      files: {
        "kb/a.md": `${concept([])}\n> \`\`\`\n> [q](missing.md)\n> \`\`\`\n\n>     [r](missing.md)\n`,
      },
    },
    {
      description: "a quoted link outside code",
      expected: ["kb/a.md:9"],
      files: { "kb/a.md": `${concept([])}\n> [q](missing.md)\n` },
    },
    {
      description: "angle brackets around a missing path with a space",
      expected: ["kb/a.md:9"],
      files: { "kb/a.md": `${concept([])}\n[B](<b two.md>)\n` },
    },
    {
      description: "a percent-encoded space",
      expected: [],
      files: {
        "kb/a.md": `${concept([])}\n[B](b%20two.md)\n`,
        "kb/b two.md": concept([]),
      },
    },
    {
      description: "a path in another case than the file's, on any OS",
      expected: ["kb/a.md:9"],
      files: {
        "kb/a.md": `${concept([])}\n[B](/B.md)\n`,
        "kb/b.md": concept([]),
      },
    },
  ])("checks links in $description", ({ expected, files }) => {
    // When/Then - the lines it reports
    expect(findLines({ code: "W115", files })).toStrictEqual(expected);
  });
});

describe("W115 link-target from the bundle root", () => {
  test.each([
    { description: "an undeclared bundle", version: undefined },
    { description: "a v0.1 bundle", version: '"0.1"' },
    { description: "a v0.2 bundle", version: '"0.2"' },
    { description: "a version that isn't one", version: "next" },
    { description: "a v0.3 bundle", version: '"0.3"' },
  ])(
    "never reads a bare link from the root, in $description",
    ({ version }) => {
      // Given - a subfolder concept linking to a root file by a bare path
      const files = {
        "kb/b.md": concept([]),
        "kb/index.md":
          version === undefined
            ? "# KB\n"
            : `---\nokf_version: ${version}\n---\n# KB\n`,
        "kb/sub/a.md": `${concept([])}\n[B](b.md)\n`,
      };

      // When/Then - missing: v0.2's fallback is for path fields only (§6.2)
      expect(findLines({ code: "W115", files })).toStrictEqual([
        "kb/sub/a.md:9",
      ]);
    }
  );

  test("reads a link with a leading / from the bundle root", () => {
    // Given - a subfolder concept linking to a root file from the root
    const files = {
      "kb/b.md": concept([]),
      "kb/sub/a.md": `${concept([])}\n[B](/b.md)\n`,
    };

    // When/Then - found
    expect(findLines({ code: "W115", files })).toStrictEqual([]);
  });

  test("leaves a climb out of the bundle from the root alone", () => {
    // Given - a link that climbs out of the bundle
    const files = {
      "kb/sub/a.md": `${concept([])}\n[Out](../../x.md)\n`,
      "kb/x.md": concept([]),
    };

    // When/Then - nothing to report: it's external
    expect(findLines({ code: "W115", files })).toStrictEqual([]);
  });

  test("doesn't fall back for a link that starts with /", () => {
    // Given - an undeclared bundle and a rooted link to nothing
    const files = {
      "kb/sub/a.md": `${concept([])}\n[Gone](/sub/b.md)\n`,
      "kb/sub/b.md/x.md": concept([]),
    };

    // When/Then - missing
    expect(findLines({ code: "W115", files })).toStrictEqual(["kb/sub/a.md:9"]);
  });

  test("doesn't fall back for a path that climbs out from the root", () => {
    // Given - an undeclared bundle, and a link that resolves nowhere
    const files = { "kb/sub/a.md": `${concept([])}\n[Up](../b.md)\n` };

    // When/Then - missing
    expect(
      findLines({ code: "W115", existing: ["b.md"], files })
    ).toStrictEqual(["kb/sub/a.md:9"]);
  });
});

describe("W116 path-target", () => {
  test.each([
    {
      description: "an SPDX expression",
      expected: [],
      files: {
        "kb/index.md":
          '---\nokf_version: "0.3"\nlicense: MIT OR Apache-2.0\n---\n',
      },
    },
    {
      description: "a file in the bundle",
      expected: [],
      files: {
        "kb/index.md": '---\nokf_version: "0.3"\nlicense: ./LICENSE.txt\n---\n',
        "kb/LICENSE.txt": "",
      },
    },
    {
      description: "no license",
      expected: [],
      files: { "kb/index.md": ROOT_INDEX },
    },
    {
      description: "neither",
      expected: ["kb/index.md:3"],
      files: {
        "kb/index.md":
          '---\nokf_version: "0.3"\nlicense: see the LICENSE file\n---\n',
      },
    },
    {
      description: "a subfolder index.md's license",
      expected: [],
      files: { "kb/sub/index.md": "---\nlicense: not one at all\n---\n" },
    },
  ])("checks $description", ({ expected, files }) => {
    // When/Then - the lines it reports
    expect(findLines({ code: "W116", files })).toStrictEqual(expected);
  });

  test("quotes the license", () => {
    // When - checking a license that's neither
    const hits = findHits({
      code: "W116",
      files: { "kb/index.md": "---\nlicense: mine, all mine\n---\n" },
    });

    // Then - the value, quoted
    expect(hits.map(({ message }) => message)).toStrictEqual([
      'license "mine, all mine" is not an SPDX expression or a file in the bundle (§8.1)',
    ]);
  });
});

describe("W116 path-target and W119 path-root-fallback on superseded_by", () => {
  test.each([
    {
      description: "a target that exists",
      expected: { W116: [], W119: [] },
      value: "/b.md",
      version: '"0.3"',
    },
    {
      description: "a URL",
      expected: { W116: [], W119: [] },
      value: "https://example.com/b.md",
      version: '"0.3"',
    },
    {
      description: "a target that doesn't exist",
      expected: { W116: ["kb/sub/a.md:4"], W119: [] },
      value: "/gone.md",
      version: '"0.3"',
    },
    {
      description: "a bare root path in a v0.3 bundle",
      expected: { W116: ["kb/sub/a.md:4"], W119: [] },
      value: "b.md",
      version: '"0.3"',
    },
    {
      description: "a bare root path in a v0.2 bundle",
      expected: { W116: [], W119: ["kb/sub/a.md:4"] },
      value: "b.md",
      version: '"0.2"',
    },
    {
      description: "a value that isn't text",
      expected: { W116: [], W119: [] },
      value: "[a, b]",
      version: '"0.3"',
    },
  ])("checks $description", ({ expected, value, version }) => {
    // Given - a deprecated subfolder concept and a root concept
    const files = {
      "kb/b.md": concept([]),
      "kb/index.md": `---\nokf_version: ${version}\n---\n`,
      "kb/sub/a.md": concept(["status: deprecated", `superseded_by: ${value}`]),
    };

    // When/Then - what each rule reports
    expect({
      W116: findLines({ code: "W116", files }),
      W119: findLines({ code: "W119", files }),
    }).toStrictEqual(expected);
  });

  test("names the field and the fix", () => {
    // Given - a bare root path in a v0.2 bundle
    const files = {
      "kb/b.md": concept([]),
      "kb/index.md": '---\nokf_version: "0.2"\n---\n',
      "kb/sub/a.md": concept(["status: deprecated", "superseded_by: b.md"]),
    };

    // When/Then - the message
    expect(findHits({ code: "W119", files })).toStrictEqual([
      {
        line: 4,
        message:
          'superseded_by "b.md" resolves only from the bundle root, through the v0.2 fallback; write it as /b.md (§6.2)',
        path: "kb/sub/a.md",
      },
    ]);
  });
});

describe("W116 path-target and W119 path-root-fallback on every path field", () => {
  test.each([
    {
      description: "a resource that doesn't exist",
      expected: { W116: ["kb/sub/a.md:3"], W119: [] },
      lines: ["type: Decision", "resource: /gone.md"],
      version: '"0.3"',
    },
    {
      description: "a bare root resource in a v0.2 bundle",
      expected: { W116: [], W119: ["kb/sub/a.md:3"] },
      lines: ["type: Decision", "resource: b.md"],
      version: '"0.2"',
    },
    {
      description: "a number, which isn't text to YAML's core schema",
      expected: { W116: [], W119: [] },
      lines: ["type: Decision", "resource: 123"],
      version: '"0.3"',
    },
    {
      description: "a number tagged as text",
      expected: { W116: ["kb/sub/a.md:3"], W119: [] },
      lines: ["type: Decision", "resource: !!str 123"],
      version: '"0.3"',
    },
    {
      description: "a value tagged as a number",
      expected: { W116: [], W119: [] },
      lines: ["type: Decision", "resource: !!int 123"],
      version: '"0.3"',
    },
    {
      description: "a quoted number, which is text",
      expected: { W116: ["kb/sub/a.md:3"], W119: [] },
      lines: ["type: Decision", 'resource: "123"'],
      version: '"0.3"',
    },
    {
      description: "a sources[].resource that doesn't exist",
      expected: { W116: ["kb/sub/a.md:4"], W119: [] },
      lines: ["type: Decision", "sources:", "  - resource: gone.md"],
      version: '"0.3"',
    },
    {
      description: "a scope descriptor, which isn't a path",
      expected: { W116: [], W119: [] },
      lines: ["type: Decision", "sources:", "  - resource: all queries in X"],
      version: '"0.3"',
    },
    {
      description: "a sources[].resource outside the bundle",
      expected: { W116: [], W119: [] },
      lines: ["type: Decision", "sources:", "  - resource: ../../src/a.ts"],
      version: '"0.3"',
    },
    {
      description: "a computation that doesn't exist",
      expected: { W116: ["kb/sub/a.md:3"], W119: [] },
      lines: ["type: Attested Computation", "computation: gone.sql"],
      version: '"0.3"',
    },
    {
      description: "a computation in a concept of another type",
      expected: { W116: [], W119: [] },
      lines: ["type: Decision", "computation: gone.sql"],
      version: '"0.3"',
    },
    {
      description: "a bare root executor.resource in a v0.2 bundle",
      expected: { W116: [], W119: ["kb/sub/a.md:3"] },
      lines: ["type: Attested Computation", "executor: { resource: b.md }"],
      version: '"0.2"',
    },
    {
      description: "an attester.resource that doesn't exist",
      expected: { W116: ["kb/sub/a.md:4"], W119: [] },
      lines: ["type: Attested Computation", "attester:", "  resource: /x.py"],
      version: '"0.3"',
    },
    {
      description: "an executor as text, which W114 reports",
      expected: { W116: [], W119: [] },
      lines: ["type: Attested Computation", "executor: gone.md"],
      version: '"0.3"',
    },
  ])("checks $description", ({ expected, lines, version }) => {
    // Given - a subfolder concept and a root concept
    const files = {
      "kb/b.md": concept([]),
      "kb/index.md": `---\nokf_version: ${version}\n---\n`,
      "kb/sub/a.md": `---\n${lines.join("\n")}\n---\n# A\n`,
    };

    // When/Then - what each rule reports
    expect({
      W116: findLines({ code: "W116", files }),
      W119: findLines({ code: "W119", files }),
    }).toStrictEqual(expected);
  });

  test("names each field", () => {
    // Given - a missing sources[].resource and executor.resource
    const files = {
      "kb/a.md": [
        "---",
        "type: Attested Computation",
        "executor: { resource: /run.md }",
        "sources:",
        "  - resource: gone.md",
        "---",
        "# A",
        "",
      ].join("\n"),
      "kb/index.md": ROOT_INDEX,
    };

    // When/Then - the messages
    expect(findHits({ code: "W116", files })).toStrictEqual([
      {
        line: 3,
        message:
          'executor.resource "/run.md" does not resolve to a file in the bundle (§6.2)',
        path: "kb/a.md",
      },
      {
        line: 5,
        message:
          'sources[0].resource "gone.md" does not resolve to a file in the bundle (§6.2)',
        path: "kb/a.md",
      },
    ]);
  });
});
