import { describe, expect, test } from "vitest";

import {
  commentsOf,
  failed,
  fakeGh,
  ok,
  OPEN_LINE,
  PULL_URL,
  SIGN_OFF_BODY,
  signOffBodyOf,
  viewOf,
} from "#test/gh";
import { useTestRepo } from "#test/repo";
import { EARLIER, HEAD, HEAD_LINE } from "#test/sign-off-lines";

import {
  findPullTarget,
  type PullTarget,
  readPullHead,
  readSignedInLogin,
  readSignOffLines,
} from "./leave-draft-pull.ts";
import { NO_COMMENT } from "./sign-off-anchors.ts";

/** The current test's scratch repo, whose branch and HEAD are read. */
const { repo } = useTestRepo();

/** The fabricated pull request, as `findPullTarget` reads it. */
const TARGET: PullTarget = {
  head: HEAD,
  host: "github.com",
  number: 147,
  owner: "acme",
  repo: "kb",
  url: PULL_URL,
};

describe("findPullTarget", () => {
  test("reads the pull request --pr names", async () => {
    // Given - a gh that knows #147
    const { calls, gh } = fakeGh({ views: [ok(viewOf())] });

    // When - it's found by number
    const target = await findPullTarget({ gh, pr: 147, repoRoot: repo.root });

    // Then - its head, host, owner and repo come from gh
    expect(target).toStrictEqual({ isOk: true, value: TARGET });

    expect(calls.map(({ args }) => args)).toStrictEqual([
      [
        "pr",
        "view",
        "147",
        "--json",
        "headRefOid,isCrossRepository,number,state,url",
      ],
    ]);
  });

  test.each([
    {
      description: "gh fails",
      reason: "Couldn't read pull request 147: no pull requests found",
      view: failed("no pull requests found"),
    },
    {
      description: "gh prints no JSON",
      reason: "Couldn't read pull request 147: gh's answer wasn't JSON.",
      view: ok("nope"),
    },
    {
      description: "gh gives no URL",
      reason: "Couldn't read pull request 147: gh gave no head or URL.",
      view: ok(viewOf({ url: "not a pull" })),
    },
    {
      description: "gh gives no head",
      reason: "Couldn't read pull request 147: gh gave no head or URL.",
      view: ok(JSON.stringify({ url: PULL_URL })),
    },
    {
      description: "gh gives a head and no URL",
      reason: "Couldn't read pull request 147: gh gave no head or URL.",
      view: ok(JSON.stringify({ headRefOid: HEAD })),
    },
    {
      description: "the pull request is merged",
      reason: `${PULL_URL} is merged, so its drafts can't be left.`,
      view: ok(viewOf({ state: "MERGED" })),
    },
    {
      description: "gh gives no state",
      reason: `${PULL_URL} is not open, so its drafts can't be left.`,
      view: ok(JSON.stringify({ headRefOid: HEAD, url: PULL_URL })),
    },
    {
      description: "the pull request comes from a fork",
      reason: `${PULL_URL} comes from a fork, which a comment's run refuses; leave its drafts once its branch is in this repo.`,
      view: ok(viewOf({ isCrossRepository: true })),
    },
  ])("refuses when $description", async ({ reason, view }) => {
    // Given - gh's answer for #147
    const { gh } = fakeGh({ views: [view] });

    // When - it's found by number
    const target = await findPullTarget({ gh, pr: 147, repoRoot: repo.root });

    // Then - it says why it can't post there
    expect(target).toStrictEqual({ isOk: false, reason });
  });

  test("finds the branch's one open pull request at HEAD", async () => {
    // Given - a branch whose head is the pull request's
    repo.git("switch", "--quiet", "-c", "feature/x");

    const head = repo.git("rev-parse", "HEAD").trim();
    const { calls, gh } = fakeGh({
      open: ok("147\n"),
      views: [ok(viewOf({ headRefOid: head }))],
    });

    // When - it's found from the branch
    const target = await findPullTarget({
      gh,
      pr: undefined,
      repoRoot: repo.root,
    });

    // Then - it's that pull request
    expect(target).toStrictEqual({
      isOk: true,
      value: { ...TARGET, head },
    });

    expect(calls[0]?.args).toStrictEqual([
      "pr",
      "list",
      "--head",
      "feature/x",
      "--state",
      "open",
      "--json",
      "number",
      "--jq",
      ".[].number",
    ]);
  });

  test("refuses when HEAD isn't the pull request's head", async () => {
    // Given - a pull request at another commit
    const { gh } = fakeGh({ open: ok("147\n"), views: [ok(viewOf())] });

    // When - it's found from the branch
    const target = await findPullTarget({
      gh,
      pr: undefined,
      repoRoot: repo.root,
    });

    // Then - it says to push or pull
    expect(target).toStrictEqual({
      isOk: false,
      reason:
        "Your HEAD isn't the pull request's head, e8da364, which the sign-off comment lists the drafts as of; push or pull, then try again.",
    });
  });

  test("passes on a refusal from reading the branch's pull request", async () => {
    // Given - a pull request gh can't read
    const { gh } = fakeGh({ open: ok("147\n"), views: [failed("boom")] });

    // When - it's found from the branch
    const target = await findPullTarget({
      gh,
      pr: undefined,
      repoRoot: repo.root,
    });

    // Then - it says why
    expect(target).toStrictEqual({
      isOk: false,
      reason: "Couldn't read pull request 147: boom",
    });
  });

  test.each([
    {
      description: "no open pull request",
      open: ok(""),
      reason:
        "main has no open pull request; push it and open one, or pass --pr <number>.",
    },
    {
      description: "several open pull requests",
      open: ok("147\n148\n"),
      reason: "main has 2 open pull requests, #147, #148; pass --pr <number>.",
    },
    {
      description: "gh failing to list them",
      open: failed("not signed in"),
      reason: "Couldn't list the pull requests for main: not signed in",
    },
  ])("refuses a branch with $description", async ({ open, reason }) => {
    // Given - gh's list for the branch
    const { gh } = fakeGh({ open });

    // When - it's found from the branch
    const target = await findPullTarget({
      gh,
      pr: undefined,
      repoRoot: repo.root,
    });

    // Then - it says why
    expect(target).toStrictEqual({ isOk: false, reason });
  });

  test("refuses a detached HEAD", async () => {
    // Given - a HEAD on no branch
    repo.git("switch", "--quiet", "--detach");

    const { gh } = fakeGh({});

    // When - it's found from the branch
    const target = await findPullTarget({
      gh,
      pr: undefined,
      repoRoot: repo.root,
    });

    // Then - it says to pass --pr
    expect(target).toStrictEqual({
      isOk: false,
      reason:
        "HEAD isn't on a branch, so there's no pull request to find; pass --pr <number>.",
    });
  });
});

describe("readPullHead", () => {
  test("reads the head again by the pull request's URL", async () => {
    // Given - a pull request that moved
    const { calls, gh } = fakeGh({
      views: [ok(viewOf({ headRefOid: EARLIER }))],
    });

    // When - its head is read
    const head = await readPullHead({ gh, target: TARGET });

    // Then - it's the new head
    expect(head).toStrictEqual({ isOk: true, value: EARLIER });
    expect(calls[0]?.args[2]).toBe(PULL_URL);
  });

  test("passes on a refusal", async () => {
    // Given - a pull request merged meanwhile
    const { gh } = fakeGh({ views: [ok(viewOf({ state: "MERGED" }))] });

    // When - its head is read
    const head = await readPullHead({ gh, target: TARGET });

    // Then - it says why
    expect(head).toStrictEqual({
      isOk: false,
      reason: `${PULL_URL} is merged, so its drafts can't be left.`,
    });
  });
});

describe("readSignOffLines", () => {
  test("reads the newest sign-off comment's lines", async () => {
    // Given - someone's comment, an older sign-off comment and the newest
    const { calls, gh } = fakeGh({
      comments: ok(
        commentsOf([
          { body: SIGN_OFF_BODY, login: "someone" },
          { body: signOffBodyOf([HEAD_LINE]), login: "github-actions[bot]" },
          { body: SIGN_OFF_BODY, login: "github-actions[bot]" },
          { body: "thanks", login: null },
        ])
      ),
    });

    // When - its lines are read
    const lines = await readSignOffLines({ gh, target: TARGET });

    // Then - the newest bot comment's draft is read
    expect(lines.isOk && [...lines.value.lines.keys()]).toStrictEqual([
      "kb/a.md",
    ]);

    expect(calls[0]?.args).toStrictEqual([
      "api",
      "--hostname",
      "github.com",
      "--paginate",
      "repos/acme/kb/issues/147/comments?per_page=100",
      "--jq",
      '.[] | {body: (.body // ""), id, login: .user.login, nodeId: .node_id}',
    ]);
  });

  test.each([
    {
      comments: failed("HTTP 404"),
      description: "gh fails",
      reason: "Couldn't read the pull request's comments: HTTP 404",
    },
    {
      comments: ok("[1]\n"),
      description: "gh's answer isn't comments",
      reason:
        "Couldn't read the pull request's comments: gh's answer wasn't JSON.",
    },
    {
      comments: ok('{"body":"x"}\n'),
      description: "a comment lacks a field",
      reason:
        "Couldn't read the pull request's comments: gh's answer wasn't JSON.",
    },
    {
      comments: ok("1\n"),
      description: "a line isn't an object",
      reason:
        "Couldn't read the pull request's comments: gh's answer wasn't JSON.",
    },
    {
      comments: ok("{\n"),
      description: "a line isn't JSON",
      reason:
        "Couldn't read the pull request's comments: gh's answer wasn't JSON.",
    },
    {
      comments: ok('{"body":"x","id":1,"login":2,"nodeId":"IC_1"}\n'),
      description: "a comment's login isn't text",
      reason:
        "Couldn't read the pull request's comments: gh's answer wasn't JSON.",
    },
    {
      comments: ok('{"body":"x","id":1,"login":"jj","nodeId":3}\n'),
      description: "a comment's node ID isn't text",
      reason:
        "Couldn't read the pull request's comments: gh's answer wasn't JSON.",
    },
    {
      comments: ok("\n"),
      description: "there's no sign-off comment",
      reason: NO_COMMENT,
    },
    {
      comments: ok(
        commentsOf([
          {
            body: signOffBodyOf([OPEN_LINE]),
            login: "github-actions[bot]",
          },
        ])
      ),
      description: "the comment is an older okf-check's",
      reason:
        "The sign-off comment on this pull request is from an older OKF check, which doesn't list what's waiting to be verified; re-run the OKF check with this release, then ask again.",
    },
    {
      comments: ok(
        commentsOf([
          {
            body: signOffBodyOf([OPEN_LINE, `<!-- okf-head: ${EARLIER} -->`]),
            login: "github-actions",
          },
        ])
      ),
      description: "the comment is as of an older head",
      reason:
        "The sign-off comment lists the drafts as of 0123456, not the pull request's head, e8da364; try again once the OKF check on the latest commit has run.",
    },
  ])("refuses when $description", async ({ comments, reason }) => {
    // Given - gh's answer for the comments
    const { gh } = fakeGh({ comments });

    // When - the lines are read
    const lines = await readSignOffLines({ gh, target: TARGET });

    // Then - it says why
    expect(lines).toStrictEqual({ isOk: false, reason });
  });
});

describe("readSignedInLogin", () => {
  test("reads the login gh posts as", async () => {
    // Given - a gh signed in as jj
    const { calls, gh } = fakeGh({ login: ok("jj\n") });

    // When - the login is read
    const login = await readSignedInLogin({ gh, host: "github.com" });

    // Then - it's jj, read from the pull request's host
    expect(login).toStrictEqual({ isOk: true, value: "jj" });

    expect(calls[0]?.args).toStrictEqual([
      "api",
      "--hostname",
      "github.com",
      "user",
      "--jq",
      ".login",
    ]);
  });

  test.each([
    {
      answer: "github-actions[bot]\n",
      description: "a bot",
      name: "github-actions[bot]",
    },
    { answer: "\n", description: "no one", name: "no one" },
  ])("refuses $description", async ({ answer, name }) => {
    // Given - a gh signed in as a bot, or as no one
    const { gh } = fakeGh({ login: ok(answer) });

    // When - the login is read
    const login = await readSignedInLogin({ gh, host: "github.com" });

    // Then - it says to sign in as yourself
    expect(login).toStrictEqual({
      isOk: false,
      reason: `gh is signed in as ${name}, which can't leave a draft; sign in as yourself with \`gh auth login\`, and unset GH_TOKEN and GITHUB_TOKEN.`,
    });
  });

  test("passes on gh's failure", async () => {
    // Given - a gh not signed in
    const { gh } = fakeGh({ login: failed("gh auth login") });

    // When - the login is read
    const login = await readSignedInLogin({ gh, host: "github.com" });

    // Then - it says why
    expect(login).toStrictEqual({
      isOk: false,
      reason:
        "Couldn't read who gh is signed in as on github.com: gh auth login",
    });
  });
});
