import { cancel, confirm, multiselect } from "@clack/prompts";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";

import { CANCEL } from "#test/clack";
import { useCli } from "#test/cli";
import {
  commentsOf,
  failed,
  fakeGh,
  type GhScene,
  ok,
  OPEN_LINE,
  PULL_URL,
  SIGN_OFF_BODY,
  signOffBodyOf,
  viewOf,
} from "#test/gh";
import { useOutput } from "#test/output";
import { draftRecord } from "#test/repo";
import { EARLIER, HEAD, HEAD_LINE } from "#test/sign-off-lines";

import { EXIT_CODES } from "../exit-codes.ts";
import { LEAVE_DRAFT_USAGE } from "../options/leave-draft.ts";
import { NO_COMMENT } from "../sign-off-anchors.ts";
import { formatDraftLine, formatUnreachableLine } from "../sign-off-lines.ts";
import { runLeaveDraftCommand } from "./leave-draft.ts";

vi.mock(import("@clack/prompts"), async (importOriginal) =>
  (await import("#test/clack")).mockClack(importOriginal)
);

/** The scratch repo, and `okf` run in it for the dispatch test. */
const CLI = useCli();

/** The current test's scratch repo. */
const { repo } = CLI;

/** The lines the runner prints. */
const { data, errors, infos, output } = useOutput();

afterEach(() => {
  vi.unstubAllEnvs();
});

/** The permissions a stub `gh` needs to run: `rwxr-xr-x`, in octal. */
const EXECUTABLE = 0o755;

/** The URL the posted comment gets. */
const COMMENT_URL = `${PULL_URL}#issuecomment-9`;

/** The line for `kb/b.md`, left by jj. */
const LEFT_LINE = formatDraftLine({
  blob: "bbbb",
  commit: HEAD,
  left: { commentId: 5, login: "jj" },
  path: "kb/b.md",
});

/** The line for `kb/c.md`, which `okf.drafts: block` blocks. */
const BLOCKED_LINE = formatDraftLine({
  blob: "cccc",
  commit: HEAD,
  isBlocked: true,
  path: "kb/c.md",
});

/** Read the comment's text from a post's JSON input. */
function readBody(input: string | undefined): string {
  const { body } = JSON.parse(input ?? "") as Record<string, unknown>;

  return String(body);
}

/** Run the command on #147 with a gh answering from a scene. */
async function runWith(params: {
  /** The arguments after --pr 147. @example ["--yes", "all"] */
  args: readonly string[];

  /** Whether a terminal is attached. @example false */
  isInteractive?: boolean;

  /** What gh answers. @example sceneOf() */
  scene: GhScene;
}): Promise<{
  /** The exit code. @example 0 */
  code: number;

  /** The posted bodies. @example ["/okf leave-draft all"] */
  posted: string[];
}> {
  const { args, isInteractive = false, scene } = params;
  const { calls, gh } = fakeGh(scene);
  const code = await runLeaveDraftCommand({
    args: ["--pr", "147", ...args],
    cwd: repo.root,
    gh,
    isInteractive,
    output,
  });
  const posted = calls
    .filter(({ args: called }) => called.includes("POST"))
    .map(({ input }) => readBody(input));

  return { code, posted };
}

/** A scene where every call works, with the comment given. */
function sceneOf(body: string = SIGN_OFF_BODY): GhScene {
  return {
    comments: ok(commentsOf([{ body, login: "github-actions[bot]" }])),
    login: ok("jj\n"),
    post: ok(`${COMMENT_URL}\n`),
    views: [ok(viewOf())],
  };
}

describe("runLeaveDraftCommand", () => {
  test("posts the comment for the paths named, and says what answers it", async () => {
    // Given - a pull request with a draft

    // When - leaving it by path
    const { code, posted } = await runWith({
      args: ["--yes", "kb/a.md"],
      scene: sceneOf(),
    });

    // Then - the comment is posted, and the URL printed
    expect({ code, errors, infos, posted }).toStrictEqual({
      code: EXIT_CODES.ok,
      errors: [],
      infos: [
        `Posted ${COMMENT_URL} as jj.`,
        "okf-sign-off.yml answers it when its call sets `commands: true`, and ⏳ OKF drafts updates once that run finishes.",
      ],
      posted: ["/okf leave-draft `kb/a.md`"],
    });
  });

  test("prints the comment and posts nothing for --dry-run", async () => {
    // Given - a pull request with a draft

    // When - a dry run of all
    const { code, posted } = await runWith({
      args: ["--yes", "--dry-run", "all"],
      scene: sceneOf(),
    });

    // Then - it says what it would post
    expect({ code, data, infos, posted }).toStrictEqual({
      code: EXIT_CODES.ok,
      data: ["/okf leave-draft all"],
      infos: [`Would post this on ${PULL_URL} as jj, and posted nothing:`],
      posted: [],
    });
  });

  test("names the drafts the comment had no room to list", async () => {
    // Given - a comment with one unlisted draft
    const body = signOffBodyOf([
      OPEN_LINE,
      HEAD_LINE,
      formatUnreachableLine(1),
    ]);

    // When - leaving all
    const { code } = await runWith({
      args: ["--yes", "--dry-run", "all"],
      scene: sceneOf(body),
    });

    // Then - it says the one can't be left from here
    expect(code).toBe(EXIT_CODES.ok);

    expect(infos[0]).toBe(
      "1 more draft waits that the sign-off comment had no room to list; this can't leave it, so verify it in a terminal."
    );
  });

  test("says there's nothing to leave for all, with exit code 2", async () => {
    // Given - a comment whose only draft is blocked

    // When - leaving all
    const { code, posted } = await runWith({
      args: ["--yes", "all"],
      scene: sceneOf(signOffBodyOf([BLOCKED_LINE, HEAD_LINE])),
    });

    // Then - it says so and posts nothing, as verify does with nothing
    expect({ code, infos, posted }).toStrictEqual({
      code: EXIT_CODES.nothingToVerify,
      infos: ["The sign-off comment lists no draft that can be left."],
      posted: [],
    });
  });

  test("still posts all when every draft is left, to post the status again", async () => {
    // Given - a comment whose only draft is left

    // When - leaving all
    const { code, posted } = await runWith({
      args: ["--yes", "all"],
      scene: sceneOf(signOffBodyOf([LEFT_LINE, HEAD_LINE])),
    });

    // Then - the comment is posted
    expect({ code, posted }).toStrictEqual({
      code: EXIT_CODES.ok,
      posted: ["/okf leave-draft all"],
    });
  });

  test("names several unlisted drafts", async () => {
    // Given - a comment with three unlisted drafts
    const body = signOffBodyOf([
      OPEN_LINE,
      HEAD_LINE,
      formatUnreachableLine(3),
    ]);

    // When - leaving all
    await runWith({
      args: ["--yes", "--dry-run", "all"],
      scene: sceneOf(body),
    });

    // Then - it counts them
    expect(infos[0]).toBe(
      "3 more drafts wait that the sign-off comment had no room to list; this can't leave them, so verify them in a terminal."
    );
  });

  test.each([
    {
      args: ["--yes", "kb/c.md"],
      description: "a blocked draft",
      reason:
        "kb/c.md can't merge as a draft, since this repo blocks drafts with `drafts: block` in its okf config; verify it instead.",
      scene: sceneOf(signOffBodyOf([BLOCKED_LINE, HEAD_LINE])),
    },
    {
      args: ["--yes", "kb/a,b.md"],
      description: "a path a comment can't name",
      reason:
        "kb/a,b.md isn't a draft the sign-off comment lists; name records by their path from the repo root, as `okf leave-draft` without --yes lists them.",
      scene: sceneOf(),
    },
    {
      args: ["--yes", "all"],
      description: "a pull request gh can't read",
      reason: "Couldn't read pull request 147: boom",
      scene: { ...sceneOf(), views: [failed("boom")] },
    },
    {
      args: ["--yes", "all"],
      description: "a bot's sign-in",
      reason:
        "gh is signed in as github-actions[bot], which can't leave a draft; sign in as yourself with `gh auth login`, and unset GH_TOKEN and GITHUB_TOKEN.",
      scene: { ...sceneOf(), login: ok("github-actions[bot]\n") },
    },
    {
      args: ["--yes", "all"],
      description: "no sign-off comment",
      reason: NO_COMMENT,
      scene: { ...sceneOf(), comments: ok("") },
    },
    {
      args: ["--yes", "all"],
      description: "a head that moved before posting",
      reason: `${PULL_URL} moved to 0123456 while you chose; try again once the OKF check on it has run.`,
      scene: {
        ...sceneOf(),
        views: [ok(viewOf()), ok(viewOf({ headRefOid: EARLIER }))],
      },
    },
    {
      args: ["--yes", "--dry-run", "all"],
      description: "a head that moved, in a dry run too",
      reason: `${PULL_URL} moved to 0123456 while you chose; try again once the OKF check on it has run.`,
      scene: {
        ...sceneOf(),
        views: [ok(viewOf()), ok(viewOf({ headRefOid: EARLIER }))],
      },
    },
    {
      args: ["--yes", "all"],
      description: "a pull request merged before posting",
      reason: `${PULL_URL} is merged, so its drafts can't be left.`,
      scene: {
        ...sceneOf(),
        views: [ok(viewOf()), ok(viewOf({ state: "MERGED" }))],
      },
    },
    {
      args: ["--yes", "all"],
      description: "a post that fails",
      reason: `Couldn't post the comment: HTTP 502. It may have been posted anyway; look at ${PULL_URL} before running this again.`,
      scene: { ...sceneOf(), post: failed("HTTP 502") },
    },
  ])("refuses $description", async ({ args, reason, scene }) => {
    // Given - a scene that stops the run

    // When - leaving drafts
    const { code } = await runWith({ args, scene });

    // Then - it says why, and fails
    expect({ code, errors }).toStrictEqual({
      code: EXIT_CODES.failure,
      errors: [reason],
    });
  });

  test("answers a usage error with the usage", async () => {
    // Given - --yes alone

    // When - it runs
    const { code } = await runWith({ args: ["--yes"], scene: {} });

    // Then - the problem and the usage
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      `--yes needs all or at least one record path.\n\n${LEAVE_DRAFT_USAGE}`,
    ]);
  });

  test("refuses the prompts without a terminal", async () => {
    // Given - no --yes and no terminal

    // When - it runs
    const { code } = await runWith({ args: [], scene: {} });

    // Then - it points to --yes
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      "Prompts need an interactive terminal. To run without one, pass --yes with all or record paths.",
    ]);
  });

  test("refuses outside a git repo", async () => {
    // Given - a folder outside any repo
    const { gh } = fakeGh({});

    // When - it runs there
    const code = await runLeaveDraftCommand({
      args: ["--yes", "all"],
      cwd: path.parse(repo.root).root,
      gh,
      isInteractive: false,
      output,
    });

    // Then - it fails with git's reason
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors).toHaveLength(1);
  });
});

describe("runLeaveDraftCommand's prompts", () => {
  test("posts the drafts picked, once confirmed", async () => {
    // Given - one open, one left and one blocked draft, and a pick
    const body = signOffBodyOf([OPEN_LINE, LEFT_LINE, BLOCKED_LINE, HEAD_LINE]);

    vi.mocked(multiselect).mockResolvedValueOnce(["kb/a.md"]);
    vi.mocked(confirm).mockResolvedValueOnce(true);

    // When - it runs in a terminal
    const { code, posted } = await runWith({
      args: [],
      isInteractive: true,
      scene: sceneOf(body),
    });

    // Then - the open one is offered, the others shown and posted for none
    expect({ code, posted }).toStrictEqual({
      code: EXIT_CODES.ok,
      posted: ["/okf leave-draft `kb/a.md`"],
    });

    expect(vi.mocked(multiselect).mock.calls[0]?.[0].options).toStrictEqual([
      { label: "kb/a.md", value: "kb/a.md" },
      {
        disabled: true,
        hint: "already left",
        label: "kb/b.md",
        value: "kb/b.md",
      },
      {
        disabled: true,
        hint: "drafts: block; verify it instead",
        label: "kb/c.md",
        value: "kb/c.md",
      },
    ]);

    expect(vi.mocked(confirm).mock.calls[0]?.[0].message).toBe(
      "Post /okf leave-draft for this draft as jj?"
    );
  });

  test("counts several drafts in the confirmation", async () => {
    // Given - two open drafts, both picked
    const second = formatDraftLine({
      blob: "dddd",
      commit: HEAD,
      path: "kb/d.md",
    });

    vi.mocked(multiselect).mockResolvedValueOnce(["kb/a.md", "kb/d.md"]);
    vi.mocked(confirm).mockResolvedValueOnce(true);

    // When - it runs in a terminal
    const { posted } = await runWith({
      args: [],
      isInteractive: true,
      scene: sceneOf(signOffBodyOf([OPEN_LINE, second, HEAD_LINE])),
    });

    // Then - both are posted
    expect(posted).toStrictEqual(["/okf leave-draft `kb/a.md`, `kb/d.md`"]);

    expect(vi.mocked(confirm).mock.calls.at(-1)?.[0].message).toBe(
      "Post /okf leave-draft for these 2 drafts as jj?"
    );
  });

  test.each([
    { confirmed: CANCEL, description: "cancelling the pick", picked: CANCEL },
    {
      confirmed: CANCEL,
      description: "cancelling the confirmation",
      picked: ["kb/a.md"],
    },
    {
      confirmed: false,
      description: "declining the confirmation",
      picked: ["kb/a.md"],
    },
  ])("posts nothing for $description", async ({ confirmed, picked }) => {
    // Given - a pick and an answer
    vi.mocked(multiselect).mockResolvedValueOnce(picked);
    vi.mocked(confirm).mockResolvedValueOnce(confirmed);

    // When - it runs in a terminal
    const { code, posted } = await runWith({
      args: [],
      isInteractive: true,
      scene: sceneOf(),
    });

    // Then - nothing is posted, and it ends cleanly
    expect({ code, posted }).toStrictEqual({ code: EXIT_CODES.ok, posted: [] });
    expect(vi.mocked(cancel)).toHaveBeenLastCalledWith("Nothing posted.");
  });

  test.each([
    {
      body: signOffBodyOf([LEFT_LINE, HEAD_LINE]),
      description: "every draft is left",
      line: "Every draft the sign-off comment lists is already left; pass --yes all to post again, which posts ⏳ OKF drafts again.",
    },
    {
      body: signOffBodyOf([BLOCKED_LINE, HEAD_LINE]),
      description: "no draft can be left",
      line: "The sign-off comment lists no draft that can be left.",
    },
  ])("asks nothing when $description", async ({ body, line }) => {
    // Given - a comment with nothing to pick

    // When - it runs in a terminal
    const { code, posted } = await runWith({
      args: [],
      isInteractive: true,
      scene: sceneOf(body),
    });

    // Then - it says so, with exit code 2
    expect({ code, infos, posted }).toStrictEqual({
      code: EXIT_CODES.nothingToVerify,
      infos: [line],
      posted: [],
    });
  });
});

describe("okf leave-draft", () => {
  test("runs as its own command, never as verify", async () => {
    // Given - a draft in the repo, and a gh that only fails
    const bin = path.join(repo.root, ".bin");

    mkdirSync(bin);

    writeFileSync(
      path.join(bin, "gh"),
      "#!/bin/sh\necho 'no gh here' >&2\nexit 1\n"
    );

    chmodSync(path.join(bin, "gh"), EXECUTABLE);
    vi.stubEnv("PATH", `${bin}${path.delimiter}${process.env.PATH ?? ""}`);
    repo.write("docs/decisions/a.md", draftRecord("A"));
    repo.commitAll("draft");

    const before = repo.git("rev-parse", "HEAD");

    // When - leaving it with --yes
    const code = await CLI.runOkf({
      args: ["leave-draft", "--yes", "docs/decisions/a.md"],
    });

    // Then - it asked gh, and verified and committed nothing
    expect(code).toBe(EXIT_CODES.failure);
    expect(CLI.errors.join("\n")).toContain("no gh here");
    expect(repo.git("rev-parse", "HEAD")).toBe(before);
  });
});
