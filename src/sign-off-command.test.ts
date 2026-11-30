import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import {
  COMMENTS,
  DISPATCH,
  GRAPHQL,
  threadNode,
  threadsAnswer,
  useSignOff,
} from "#test/sign-off";

import { EXIT_CODES } from "./exit-codes.ts";

/** The checkout and fake GitHub each test runs against. */
const HARNESS = useSignOff();

describe("runSignOff", () => {
  test.each([
    { description: "another event", name: "push" },
    { description: "no event name", name: undefined },
  ])("does nothing for $description", async ({ name }) => {
    // When - run for an event that asks for nothing
    const code = await HARNESS.run({ env: { GITHUB_EVENT_NAME: name } });

    // Then - nothing signed, and a clean exit
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.verifyCalls).toStrictEqual([]);
    expect(HARNESS.infos).toStrictEqual([
      `Nothing to sign off for a ${name ?? "missing"} event.`,
    ]);
  });

  test("signs the current draft as the signer, whatever the login's case, and refuses the outdated one on the pull request", async () => {
    // Given - somewhere to write the outputs, and the head before the run
    const outputFile = path.join(HARNESS.folder, "output");
    const head = HARNESS.repo.git("rev-parse", "main").trim();

    // When - asked for all
    const code = await HARNESS.run({ env: { GITHUB_OUTPUT: outputFile } });

    // Then - the current one signed, the outputs written, and the refusal posted
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.verifyCalls).toStrictEqual([["kb/a.md"]]);
    expect(readFileSync(outputFile, "utf8")).toBe(
      `branch=topic\nhead=${head}\nsigned=1\n`
    );
    expect(HARNESS.infos).toStrictEqual([
      "1 signed off as human:jj, 1 refused.",
    ]);
    expect(HARNESS.comments).toStrictEqual([
      expect.stringContaining(
        "- `kb/b.md` changed after its review comment"
      ) as unknown,
    ]);
  });

  test("posts nothing when it signs everything asked for", async () => {
    // Given - a dispatch for the current draft alone
    const event = {
      ...DISPATCH,
      inputs: { ...DISPATCH.inputs, paths: "kb/a.md" },
    };

    // When - run
    const code = await HARNESS.run({ event });

    // Then - signed, and no comment
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.verifyCalls).toHaveLength(1);
    expect(HARNESS.comments).toStrictEqual([]);
  });

  test("fails, after commenting, when it signs nothing asked for", async () => {
    // Given - a dispatch for the outdated draft alone
    const event = {
      ...DISPATCH,
      inputs: { ...DISPATCH.inputs, paths: "kb/b.md" },
    };

    // When - run
    const code = await HARNESS.run({ event });

    // Then - nothing signed, and the refusal posted
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.verifyCalls).toStrictEqual([]);
    expect(HARNESS.comments).toHaveLength(1);
  });

  test("refuses a record whose comment changed after the run was started", async () => {
    // Given - the current draft's comment edited after the run's creation
    const routes = {
      [GRAPHQL]: {
        body: threadsAnswer([
          threadNode({
            blob: HARNESS.blob("kb/a.md"),
            lastEditedAt: "2026-11-30T12:00:01Z",
            path: "kb/a.md",
          }),
        ]),
      },
    };

    // When - run
    const code = await HARNESS.run({ routes });

    // Then - refused, asking for a new run
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.comments).toStrictEqual([
      expect.stringContaining(
        "- `kb/a.md` has a review comment posted or edited after this run was started"
      ) as unknown,
    ]);
  });

  test("lists a record okf verify skipped as refused, and counts only what it committed", async () => {
    // Given - two current drafts
    const routes = {
      [GRAPHQL]: {
        body: threadsAnswer([
          threadNode({ blob: HARNESS.blob("kb/a.md"), path: "kb/a.md" }),
          threadNode({ blob: HARNESS.blob("kb/b.md"), path: "kb/b.md" }),
        ]),
      },
    };

    // When - verify signs only one of them
    const code = await HARNESS.run({
      routes,
      verify: { signs: ["kb/b.md"] },
    });

    // Then - one counted, the other refused as skipped
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.infos).toStrictEqual([
      "1 signed off as human:jj, 1 refused.",
    ]);
    expect(HARNESS.comments).toStrictEqual([
      expect.stringContaining(
        "- `kb/a.md` was skipped by okf verify, as already signed off"
      ) as unknown,
    ]);
  });

  test("fails when okf verify signs nothing at all", async () => {
    // Given - a dispatch for the current draft alone
    const event = {
      ...DISPATCH,
      inputs: { ...DISPATCH.inputs, paths: "kb/a.md" },
    };

    // When - verify finds nothing to sign
    const code = await HARNESS.run({
      event,
      verify: { code: EXIT_CODES.nothingToVerify, signs: [] },
    });

    // Then - failed, with the skip posted
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.comments).toStrictEqual([
      expect.stringContaining("was skipped by okf verify") as unknown,
    ]);
  });

  test("commits as the app's bot user when the workflow names the app", async () => {
    // Given - the bot user's ID
    const routes = {
      "GET /users/okf-bot%5Bbot%5D": { body: { id: 41 } },
    };

    // When - run with the app's slug
    const code = await HARNESS.run({
      env: { OKF_APP_SLUG: "okf-bot" },
      routes,
    });

    // Then - the checkout's identity is the bot's, by its ID
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.repo.git("config", "user.email").trim()).toBe(
      "41+okf-bot[bot]@users.noreply.github.com"
    );
    expect(HARNESS.repo.git("config", "user.name").trim()).toBe("okf-bot[bot]");
  });

  test.each([
    {
      description: "is on another file than its marker names",
      node: { threadPath: "kb/other.md" },
    },
    { description: "someone else edited", node: { editor: "ann" } },
  ])("ignores a thread that $description", async ({ node }) => {
    // Given - the current draft's only thread
    const routes = {
      [GRAPHQL]: {
        body: threadsAnswer([
          threadNode({
            blob: HARNESS.blob("kb/a.md"),
            path: "kb/a.md",
            ...node,
          }),
        ]),
      },
    };
    const event = {
      ...DISPATCH,
      inputs: { ...DISPATCH.inputs, paths: "kb/a.md" },
    };

    // When - run
    const code = await HARNESS.run({ event, routes });

    // Then - refused as having no open draft review comment
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.comments).toStrictEqual([
      expect.stringContaining(
        "- `kb/a.md` has no open draft review comment"
      ) as unknown,
    ]);
  });

  test("trusts a thread the bot itself edited", async () => {
    // Given - the current draft's comment, edited by the bot
    const routes = {
      [GRAPHQL]: {
        body: threadsAnswer([
          threadNode({
            blob: HARNESS.blob("kb/a.md"),
            editor: "github-actions",
            path: "kb/a.md",
          }),
        ]),
      },
    };

    // When - run
    const code = await HARNESS.run({ routes });

    // Then - signed
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.verifyCalls).toStrictEqual([["kb/a.md"]]);
  });

  test("refuses with the plan's reasons, never looking up the bot, when nothing can be signed", async () => {
    // Given - a dispatch for the outdated draft alone, from the workflow
    const event = {
      ...DISPATCH,
      inputs: { ...DISPATCH.inputs, paths: "kb/b.md" },
    };

    // When - run with an app whose bot user can't be read
    const code = await HARNESS.run({ env: { OKF_APP_SLUG: "okf-bot" }, event });

    // Then - the plan's refusal, not the lookup's
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.comments).toStrictEqual([
      expect.stringContaining(
        "- `kb/b.md` changed after its review comment"
      ) as unknown,
    ]);
  });

  test("says so when it can't post the comment", async () => {
    // When - GitHub refuses the comment
    const code = await HARNESS.run({ routes: { [COMMENTS]: { status: 403 } } });

    // Then - still signed, with the failure printed
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.errors).toStrictEqual([
      expect.stringContaining(
        "Couldn't comment on the pull request:"
      ) as unknown,
    ]);
  });

  test("fails when it can't write the outputs", async () => {
    // When - GITHUB_OUTPUT names a folder
    const code = await HARNESS.run({
      env: { GITHUB_OUTPUT: HARNESS.folder },
    });

    // Then - failed, saying why
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.errors).toStrictEqual([
      expect.stringContaining(
        "Couldn't write the outputs to GITHUB_OUTPUT:"
      ) as unknown,
    ]);
  });
});
