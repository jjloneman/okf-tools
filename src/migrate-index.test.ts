import { describe, expect, test } from "vitest";

import {
  ANCHORS_MESSAGE,
  BUNDLE,
  existsIn,
  FILES,
  INDEX,
  INDEX_PATH,
  MIGRATED_INDEX,
  planIndex,
  RECORD_PATH,
  recordText,
} from "#test/migrate-plan";

import { planBundle } from "./migrate-plan.ts";

describe("planBundle, on a bundle's root index.md", () => {
  test("refuses a bundle with no root index.md", () => {
    // Given/When - a bundle with no index
    const plan = planIndex(undefined);

    // Then - refused, saying how to fix it
    expect(plan).toStrictEqual({
      changes: [],
      declared: undefined,
      notes: [
        {
          filePath: INDEX_PATH,
          level: "blocked",
          message:
            "doesn't exist, so the bundle can't declare okf_version 0.3; add one with a heading, then run okf migrate again",
        },
      ],
      state: "refused",
    });
  });

  test.each([
    {
      declared: undefined,
      description: "frontmatter that isn't valid YAML",
      indexText: "---\nokf_version: [0.2\n---\n",
      message: "has frontmatter that isn't a valid YAML mapping",
    },
    {
      declared: undefined,
      description: "frontmatter that isn't a mapping",
      indexText: "---\n- a\n- b\n---\n",
      message: "has frontmatter that isn't a valid YAML mapping",
    },
    {
      declared: undefined,
      description: "an okf_version that's a list",
      indexText: "---\nokf_version: [0.2]\n---\n",
      message:
        'has an okf_version that isn\'t a single quoted or plain version, such as "0.2"',
    },
    {
      declared: undefined,
      description: "an okf_version written as a block scalar",
      indexText: "---\nokf_version: |-\n  0.2\n---\n",
      message:
        'has an okf_version that isn\'t a single quoted or plain version, such as "0.2"',
    },
    {
      declared: "v0.2",
      description: "an okf_version that isn't <major>.<minor>",
      indexText: "---\nokf_version: v0.2\n---\n",
      message:
        'declares okf_version "v0.2", which isn\'t a <major>.<minor> version',
    },
    {
      declared: "0.2.1",
      description: "an okf_version with a patch number",
      indexText: "---\nokf_version: 0.2.1\n---\n",
      message:
        'declares okf_version "0.2.1", which isn\'t a <major>.<minor> version',
    },
    {
      declared: "0.4",
      description: "a newer minor version",
      indexText: '---\nokf_version: "0.4"\n---\n',
      message:
        'declares okf_version "0.4", newer than the 0.3 okf migrate writes; upgrade okf-tools instead',
    },
    {
      declared: "1.0",
      description: "a newer major version",
      indexText: "---\nokf_version: 1.0\n---\n",
      message:
        'declares okf_version "1.0", newer than the 0.3 okf migrate writes; upgrade okf-tools instead',
    },
  ])(
    "refuses an index with $description",
    ({ declared, indexText, message }) => {
      // Given/When - an index whose version can't be migrated from
      const plan = planIndex(indexText);

      // Then - refused, with nothing changed
      expect(plan).toStrictEqual({
        changes: [],
        declared,
        notes: [{ filePath: INDEX_PATH, level: "blocked", message }],
        state: "refused",
      });
    }
  );

  test.each([
    { description: "quoted", indexText: '---\nokf_version: "0.3"\n---\n' },
    { description: "plain", indexText: "---\nokf_version: 0.3\n---\n# A\n" },
  ])("plans nothing for a $description v0.3 index", ({ indexText }) => {
    // Given/When - a bundle already on v0.3, with records that would change
    const plan = planBundle({
      bundleDir: BUNDLE,
      doesExist: existsIn(FILES),
      indexText,
      records: [
        {
          filePath: RECORD_PATH,
          text: recordText({ frontmatter: ["resource: a.md"] }),
        },
      ],
    });

    // Then - current, with nothing to do
    expect(plan).toStrictEqual({
      changes: [],
      declared: "0.3",
      notes: [],
      state: "current",
    });
  });

  test.each([
    {
      after: MIGRATED_INDEX,
      before: INDEX,
      description: "replaces a double-quoted version",
      notes: [],
    },
    {
      after:
        '---\nokf_version: "0.3" # the spec\'s\ntitle: K\ndescription: D\n---\n',
      before:
        "---\nokf_version: '0.1' # the spec's\ntitle: K\ndescription: D\n---\n",
      description: "replaces a single-quoted version, keeping its comment",
      notes: [],
    },
    {
      after: '---\nokf_version: "0.3"\ntitle: K\ndescription: D\n---\n# K\n',
      before: "---\ntitle: K\ndescription: D\n---\n# K\n",
      description: "declares a version the frontmatter lacks",
      notes: [],
    },
    {
      after:
        '---\nokf_version: "0.3"\ntitle: "Knowledge"\ndescription: "What we know, and why."\n---\n# Knowledge ##\n\nWhat we know,\n  and why.\n\nMore.\n',
      before: "# Knowledge ##\n\nWhat we know,\n  and why.\n\nMore.\n",
      description:
        "writes frontmatter for an index with none, from its heading and paragraph",
      notes: [
        { level: "filled", message: 'title filled in as "Knowledge"' },
        {
          level: "filled",
          message: 'description filled in as "What we know, and why."',
        },
      ],
    },
    {
      after:
        '﻿---\r\nokf_version: "0.3"\r\ntitle: "K"\r\ndescription: "D."\r\n---\r\n# K\r\n\r\nD.\r\n',
      before: "﻿# K\r\n\r\nD.\r\n",
      description:
        "writes frontmatter after a byte order mark, with CRLF line breaks",
      notes: [
        { level: "filled", message: 'title filled in as "K"' },
        { level: "filled", message: 'description filled in as "D."' },
      ],
    },
    {
      after:
        '---\nokf_version: "0.3"\ntitle: "K"\ndescription: "D."\n---\n# K\n\nD.\n',
      before: "---\n---\n# K\n\nD.\n",
      description: "fills in empty frontmatter",
      notes: [
        { level: "filled", message: 'title filled in as "K"' },
        { level: "filled", message: 'description filled in as "D."' },
      ],
    },
    {
      after:
        '---\nokf_version: "0.3"\n# kept\ntitle: "K"\ndescription: "D."\n---\n# K\n\nD.\n',
      before: "---\n# kept\n---\n# K\n\nD.\n",
      description: "fills in frontmatter that holds only a comment",
      notes: [
        { level: "filled", message: 'title filled in as "K"' },
        { level: "filled", message: 'description filled in as "D."' },
      ],
    },
    {
      after:
        '---\nokf_version: "0.3"\ndescription: D\ntitle: "Real"\n---\n```\n# Quoted\n```\n# Real\n',
      before:
        '---\nokf_version: "0.2"\ndescription: D\n---\n```\n# Quoted\n```\n# Real\n',
      description: "takes the title from the first heading outside code",
      notes: [{ level: "filled", message: 'title filled in as "Real"' }],
    },
    {
      after: '---\nokf_version: "0.3"\n---\nNo heading here.\n',
      before: "No heading here.\n",
      description: "asks for a title and description with no heading",
      notes: [
        {
          level: "check",
          message:
            "has no heading to take a title from; add title to its frontmatter by hand",
        },
        {
          level: "check",
          message:
            "has no heading to take a description from; add description to its frontmatter by hand",
        },
      ],
    },
    {
      after: '---\nokf_version: "0.3"\ntitle: "K"\n---\n# K\n\n- [A](a.md)\n',
      before: "# K\n\n- [A](a.md)\n",
      description: "asks for a description when a list follows the heading",
      notes: [
        { level: "filled", message: 'title filled in as "K"' },
        {
          level: "check",
          message:
            "has no paragraph after its first heading to take a description from; add description to its frontmatter by hand",
        },
      ],
    },
    {
      after:
        '---\nokf_version: "0.3"\ntitle: "K"\ndescription: "D."\n---\n# K\nD.\n> quoted\n',
      before: "# K\nD.\n> quoted\n",
      description: "ends the description where another block starts",
      notes: [
        { level: "filled", message: 'title filled in as "K"' },
        { level: "filled", message: 'description filled in as "D."' },
      ],
    },
    {
      after: '---\nokf_version: "0.3"\ndescription: "D."\n---\n#\n\nD.\n',
      before: "#\n\nD.\n",
      description: "asks for a title when the heading is empty",
      notes: [
        {
          level: "check",
          message:
            "has an empty first heading to take a title from; add title to its frontmatter by hand",
        },
        { level: "filled", message: 'description filled in as "D."' },
      ],
    },
  ])("$description", ({ after, before, notes }) => {
    // Given/When - planning an index
    const plan = planIndex(before);

    // Then - the index rewritten, with what was filled in or needs a person
    expect(plan.state).toBe("migrate");

    expect(plan.changes).toStrictEqual([
      { after, before, filePath: INDEX_PATH },
    ]);

    expect(plan.notes).toStrictEqual(
      notes.map((note) => ({ ...note, filePath: INDEX_PATH }))
    );
  });

  test.each([
    { description: "an empty value", version: "" },
    { description: "a tilde", version: " ~" },
    { description: "null", version: " null" },
    { description: "an empty double-quoted string", version: ' ""' },
    { description: "an empty single-quoted string", version: " ''" },
    { description: "nothing before a comment", version: "   # why" },
  ])(
    "reads an okf_version of $description as undeclared, and declares v0.3",
    ({ version }) => {
      // Given - an index whose okf_version OKF reads as absent (§11.2)
      const before = INDEX.replace(' "0.2"', version);

      // When - planning it
      const plan = planIndex(before);

      // Then - migrated from no declared version, the value written in place
      expect(plan.state).toBe("migrate");
      expect(plan.declared).toBeUndefined();

      expect(plan.changes[0]?.after).toBe(
        MIGRATED_INDEX.replace(
          ' "0.3"',
          version.includes("#") ? ' "0.3" # why' : ' "0.3"'
        )
      );
    }
  );

  test("refuses an okf_version written as an empty block scalar", () => {
    // Given/When - an index whose okf_version is an empty block scalar
    const plan = planIndex("---\nokf_version: |\n---\n# K\n\nD.\n");

    // Then - refused, since the edit can't replace a value spanning lines
    expect(plan.state).toBe("refused");
  });

  test.each([
    { description: "a tagged null", version: "!!null ~" },
    { description: "a bare null tag", version: "!!null" },
    { description: "a tagged empty string", version: '!!str ""' },
  ])("refuses an okf_version written as $description", ({ version }) => {
    // Given/When - an index whose okf_version carries a tag
    const plan = planIndex(
      `---\nokf_version: ${version}\ntitle: K\ndescription: D\n---\n# K\n\nD.\n`
    );

    // Then - refused, since a new version would follow the kept tag
    expect(plan.state).toBe("refused");
    expect(plan.changes).toStrictEqual([]);
  });

  test("reads an undeclared index as v0.2", () => {
    // Given/When - an index with no frontmatter
    const plan = planIndex("# K\n\nD.\n");

    // Then - migrated, from no declared version
    expect(plan.state).toBe("migrate");
    expect(plan.declared).toBeUndefined();
  });

  test.each([
    {
      description: "a flow mapping a new line can't follow",
      indexText: "---\n{okf_version: '0.2'}\n---\n# K\n\nD.\n",
      message:
        "can't be migrated: the edit wouldn't leave the frontmatter as valid YAML meaning only what's intended",
    },
    {
      description: "a version under an alias key a new line would shadow",
      indexText:
        '---\nx: &k okf_version\n*k : "0.2"\ntitle: K\ndescription: D\n---\n',
      message: ANCHORS_MESSAGE,
    },
    {
      description: "an anchored version an alias repeats",
      indexText:
        '---\nokf_version: &v "0.2"\nother: *v\ntitle: K\ndescription: D\n---\n',
      message: ANCHORS_MESSAGE,
    },
  ])("refuses an index with $description", ({ indexText, message }) => {
    // Given/When - an index whose edit would change its meaning
    const plan = planIndex(indexText);

    // Then - refused, saying why
    expect(plan.state).toBe("refused");
    expect(plan.changes).toStrictEqual([]);

    expect(plan.notes).toStrictEqual([
      {
        filePath: INDEX_PATH,
        level: "blocked",
        message,
      },
    ]);
  });

  test("migrates a bundle at the repo root", () => {
    // Given - a bundle at the repo root, with a record below it
    const text = recordText({ frontmatter: ["resource: a.md"] });

    // When - planning it
    const plan = planBundle({
      bundleDir: ".",
      doesExist: existsIn(["a.md", "guides/b.md"]),
      indexText: INDEX,
      records: [{ filePath: "guides/b.md", text }],
    });

    // Then - paths from the repo root
    expect(plan.changes).toStrictEqual([
      { after: MIGRATED_INDEX, before: INDEX, filePath: "index.md" },
      {
        after: recordText({ frontmatter: ["resource: ../a.md"] }),
        before: text,
        filePath: "guides/b.md",
      },
    ]);
  });
});

describe("planBundle, on an index's empty values", () => {
  test.each([
    {
      description: "a null title",
      indexText: '---\nokf_version: "0.2"\ntitle:\ndescription: D\n---\n# K\n',
      key: "title",
    },
    {
      description: "an empty description",
      indexText:
        '---\nokf_version: "0.2"\ntitle: K\ndescription: ""\n---\n# K\n',
      key: "description",
    },
    {
      description: "a tilde title",
      indexText:
        '---\nokf_version: "0.2"\ntitle: ~\ndescription: D\n---\n# K\n',
      key: "title",
    },
    {
      description: "a title of only spaces",
      indexText:
        '---\nokf_version: "0.2"\ntitle: "  "\ndescription: D\n---\n# K\n',
      key: "title",
    },
    {
      description: "an empty list description",
      indexText:
        '---\nokf_version: "0.2"\ntitle: K\ndescription: []\n---\n# K\n',
      key: "description",
    },
  ])("asks a person to fill in $description", ({ indexText, key }) => {
    // Given/When - an index with the key present but empty
    const plan = planIndex(indexText);

    // Then - a check note, and nothing filled in
    expect(plan.notes).toStrictEqual([
      {
        filePath: INDEX_PATH,
        level: "check",
        message: `has an empty ${key}; fill it in by hand`,
      },
    ]);
  });
});
