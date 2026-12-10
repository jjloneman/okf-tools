import { describe, expect, test } from "vitest";

import {
  ANCHORS_MESSAGE,
  planRecord,
  RECORD_PATH,
  recordNote,
  recordText,
} from "#test/migrate-plan";

describe("planBundle, on a record's path fields", () => {
  test("refuses a record whose rewritten path is anchored", () => {
    // Given - a path an alias repeats, so rewriting it would reach the alias
    const text = recordText({
      frontmatter: ["resource: &r a.md", "computation: *r"],
    });

    // When - planning it
    const { notes, plan } = planRecord({ text });

    // Then - refused, leaving it for a person
    expect(plan.state).toBe("refused");

    expect(notes).toStrictEqual([
      { filePath: RECORD_PATH, level: "blocked", message: ANCHORS_MESSAGE },
    ]);
  });

  test("refuses a rewrite that would leave the frontmatter invalid", () => {
    // Given/When - a record whose frontmatter is already invalid YAML
    const { notes, plan } = planRecord({
      text: recordText({ frontmatter: ["resource: a.md", "resource: b.md"] }),
    });

    // Then - refused, with its other notes dropped
    expect(plan.state).toBe("refused");

    expect(notes).toStrictEqual([
      recordNote("blocked")(
        "can't be migrated: the edit wouldn't leave the frontmatter as valid YAML meaning only what's intended"
      ),
    ]);
  });
});
