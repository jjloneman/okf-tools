import { writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { useTestRepo } from "#test/repo";
import { DRAFT, sourceChanged } from "#test/review";

import { markHeldCommits, readReviewHead } from "./review-head.ts";

/** The current test's scratch repo. */
const { repo } = useTestRepo();

/** A commit no repo here holds. @example "d…" */
const UNKNOWN_COMMIT = "d".repeat(40);

/**
 * Make a repo whose `main` holds one commit a branch lacks, as a pull
 * request's base moves on after it starts.
 *
 * @returns the branch's head, a commit it holds and the one it lacks.
 */
function branchBehindMain(): {
  /** The branch's head. @example "1a2b…" */
  head: string;

  /** A commit the head holds. @example "3c4d…" */
  held: string;

  /** A commit on main alone. @example "5e6f…" */
  missing: string;
} {
  repo.write("src/a.ts", "a\n");
  repo.commitAll("add a");
  const held = repo.git("rev-parse", "HEAD").trim();

  repo.git("switch", "--quiet", "-c", "edit");
  repo.write("src/b.ts", "b\n");
  repo.commitAll("add b");
  const head = repo.git("rev-parse", "HEAD").trim();

  repo.git("switch", "--quiet", "-");
  repo.write("src/a.ts", "a2\n");
  repo.commitAll("change a on main");
  const missing = repo.git("rev-parse", "HEAD").trim();

  return { head, held, missing };
}

describe("markHeldCommits", () => {
  test("marks each T007 commit held or not, and leaves the rest", () => {
    // Given - one T007 the head holds, one on main alone, and a draft
    const { head, held, missing } = branchBehindMain();
    const findings = [
      DRAFT,
      sourceChanged({ cited: "src/a.ts", commit: held, isSignedOff: true }),
      sourceChanged({ cited: "src/a.ts", commit: missing, isSignedOff: true }),
    ];

    // When - marking them
    const marked = markHeldCommits({ findings, head, repoRoot: repo.root });

    // Then - each T007 marked, and the draft as it was
    expect(marked).toStrictEqual([
      DRAFT,
      sourceChanged({
        cited: "src/a.ts",
        commit: held,
        isInHead: true,
        isSignedOff: true,
      }),
      sourceChanged({
        cited: "src/a.ts",
        commit: missing,
        isInHead: false,
        isSignedOff: true,
      }),
    ]);
  });

  test("leaves a commit git can't place unmarked", () => {
    // Given - a T007 naming a commit the clone doesn't have
    const { head } = branchBehindMain();
    const finding = sourceChanged({
      cited: "src/a.ts",
      commit: UNKNOWN_COMMIT,
      isSignedOff: true,
    });

    // When - marking it
    const marked = markHeldCommits({
      findings: [finding, finding],
      head,
      repoRoot: repo.root,
    });

    // Then - as it was, so the comment takes it as held
    expect(marked).toStrictEqual([finding, finding]);
  });
});

describe("readReviewHead", () => {
  /** Write an event file and return the environment naming it. */
  function eventEnv(event: unknown): Record<string, string> {
    const file = path.join(repo.root, "event.json");

    writeFileSync(file, JSON.stringify(event));

    return { GITHUB_EVENT_PATH: file };
  }

  test.each([
    {
      description: "a pull request's head",
      event: { pull_request: { head: { sha: "e".repeat(40) } } },
      expected: "e".repeat(40),
    },
    {
      description: "nothing from a push's event",
      event: { after: "e".repeat(40) },
      expected: undefined,
    },
    {
      description: "nothing for a head that isn't a full hash",
      event: { pull_request: { head: { sha: "--all" } } },
      expected: undefined,
    },
  ])("reads $description", ({ event, expected }) => {
    // When/Then - the head, or nothing
    expect(readReviewHead(eventEnv(event))).toBe(expected);
  });

  test("reads nothing outside GitHub Actions or from an unreadable event", () => {
    // When/Then - nothing, either way
    expect(readReviewHead({})).toBeUndefined();

    expect(
      readReviewHead({ GITHUB_EVENT_PATH: path.join(repo.root, "missing") })
    ).toBeUndefined();
  });
});
