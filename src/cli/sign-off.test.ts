import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";

import { useCli } from "#test/cli";
import { draftRecord } from "#test/repo";
import {
  commentRoutes,
  COMMIT,
  contentsRoute,
  createFakeFetch,
  type FakeAnswer,
  type FakeCalls,
  fileAnswer,
  MAIN_BRANCH,
  MAIN_REF,
  PERMISSION,
  PULL,
  RUN,
} from "#test/sign-off";

import { EXIT_CODES } from "../exit-codes.ts";
import { toGitBlobId } from "../github-contents.ts";
import { readPath } from "../json.ts";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo, runOkf } = useCli();

describe("run as okf sign-off", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  /** Run `okf sign-off` from the repo root. */
  function runSignOff(args: string[]): Promise<number> {
    return runOkf({ args: ["sign-off", ...args] });
  }

  test("prints its usage for --help", async () => {
    // When - asking for help
    const code = await runSignOff(["--help"]);

    // Then - its own usage on stdout
    expect(code).toBe(EXIT_CODES.ok);
    expect(infos.join("\n")).toContain("[okf] usage: okf sign-off");
  });

  test("prints why and its usage for a usage error", async () => {
    // When - naming a path, which the run's event names instead
    const code = await runSignOff(["docs/decisions/a.md"]);

    // Then - a usage error, with the usage
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors.join("\n")).toContain("usage: okf sign-off");
  });

  test("reads the dashboard with --dashboard", async () => {
    // Given - a job with no event, whatever the machine running this sets
    vi.stubEnv("GITHUB_EVENT_PATH", undefined);

    // When - asking for the dashboard's checks
    const code = await runSignOff(["--dashboard"]);

    // Then - its own run fails, saying what it needs
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors.join("\n")).toContain("GITHUB_EVENT_PATH");
  });

  test("signs a current draft off as its signer, in one commit through GitHub", async () => {
    // Given - a draft at the head, a signer on the default branch, and a
    // dispatch for it
    const folder = mkdtempSync(path.join(tmpdir(), "okf-cli-sign-off-"));
    const eventFile = path.join(folder, "event.json");
    const draft = Buffer.from(draftRecord("A"));
    const calls: FakeCalls = {
      comments: [],
      commits: [],
      reactions: [],
      requests: [],
    };
    const answers: Record<string, FakeAnswer> = {
      [COMMIT]: {
        body: { data: { createCommitOnBranch: { commit: { oid: "c0ff" } } } },
      },
      [contentsRoute({ path: "docs/decisions/a.md", ref: "4c2a" })]:
        fileAnswer(draft),
      [contentsRoute({ path: "package.json", ref: "4c2a" })]: fileAnswer(
        JSON.stringify({ okf: { bundles: ["docs/decisions"] } })
      ),
      [contentsRoute({ path: "package.json", ref: MAIN_REF })]: fileAnswer(
        JSON.stringify({ okf: { signers: { jj: "human:jjloneman" } } })
      ),
      ...commentRoutes({
        lines: [{ blob: toGitBlobId(draft), path: "docs/decisions/a.md" }],
      }),
      [MAIN_BRANCH]: {
        body: {
          object: { sha: MAIN_REF, type: "commit" },
          ref: "refs/heads/main",
        },
      },
      [PERMISSION]: { body: { permission: "admin" } },
      [PULL]: {
        body: {
          head: { ref: "topic", repo: { full_name: "acme/kb" }, sha: "4c2a" },
          state: "open",
        },
      },
      [RUN]: { body: { created_at: "2026-11-30T12:00:00Z" } },
    };

    writeFileSync(
      eventFile,
      JSON.stringify({
        inputs: { paths: "all", "pull-request": "5" },
        repository: { default_branch: "main" },
        sender: { login: "jj" },
      })
    );

    vi.stubEnv("GITHUB_API_URL", "https://api.github.com");
    vi.stubEnv("GITHUB_EVENT_NAME", "workflow_dispatch");
    vi.stubEnv("GITHUB_EVENT_PATH", eventFile);
    vi.stubEnv("GITHUB_REF", "refs/heads/main");
    vi.stubEnv("GITHUB_REPOSITORY", "acme/kb");
    vi.stubEnv("GITHUB_RUN_ATTEMPT", "1");
    vi.stubEnv("GITHUB_RUN_ID", "7");
    vi.stubEnv("GITHUB_TOKEN", "t");
    vi.stubGlobal("fetch", createFakeFetch({ calls, routes: answers }));

    // When - signing off, the event's folder removed whatever happens
    const code = await runSignOff([]).finally(() => {
      rmSync(folder, { force: true, recursive: true });
    });

    // Then - the record verified as the signer's actor, in one commit, and the
    // clone untouched
    expect(code).toBe(EXIT_CODES.ok);

    expect(infos).toContain(
      "[okf] 1 verified as human:jjloneman in c0ff, 0 refused."
    );

    expect(calls.commits).toHaveLength(1);

    const additions = readPath({
      keys: ["fileChanges", "additions"],
      value: calls.commits[0],
    });
    const contents = readPath({
      keys: ["contents"],
      value: Array.isArray(additions) ? additions[0] : undefined,
    });

    expect(Buffer.from(String(contents), "base64").toString("utf8")).toContain(
      'verified: { by: "human:jjloneman"'
    );

    expect(repo.git("status", "--porcelain")).toBe("");
  });
});
