import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";

import { useCli } from "#test/cli";
import { draftRecord } from "#test/repo";

import { run } from "../cli.ts";
import { EXIT_CODES } from "../exit-codes.ts";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo } = useCli();

describe("run as okf sign-off", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  /** Run `okf sign-off` from the repo root. */
  function runSignOff(args: string[]): Promise<number> {
    return run({
      args: ["sign-off", ...args],
      cwd: repo.root,
      isInteractive: false,
      program: "okf",
    });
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

  test("signs a current draft off as its signer, and commits it", async () => {
    // Given - a draft, a signer on the default branch, and a dispatch for it
    const folder = mkdtempSync(path.join(tmpdir(), "okf-cli-sign-off-"));
    const eventFile = path.join(folder, "event.json");

    repo.write(
      "package.json",
      JSON.stringify({
        okf: {
          bundles: ["docs/decisions"],
          signers: { jj: "human:jjloneman" },
        },
      })
    );
    repo.write("docs/decisions/a.md", draftRecord("A"));
    repo.commitAll("draft");
    repo.git("update-ref", "refs/remotes/origin/main", "HEAD");

    const head = repo.git("rev-parse", "HEAD").trim();
    const blob = repo.git("rev-parse", "HEAD:docs/decisions/a.md").trim();
    const answers: Record<string, unknown> = {
      "GET /repos/acme/kb/actions/runs/7": {
        created_at: "2026-11-30T12:00:00Z",
      },
      "GET /repos/acme/kb/collaborators/jj/permission": { permission: "admin" },
      "GET /repos/acme/kb/pulls/5": {
        head: { ref: "topic", repo: { full_name: "acme/kb" }, sha: head },
        state: "open",
      },
      "POST /graphql": {
        data: {
          repository: {
            pullRequest: {
              reviewThreads: {
                nodes: [
                  {
                    comments: {
                      nodes: [
                        {
                          author: { login: "github-actions" },
                          body: `Draft.\n\n<!-- okf-check: docs%2Fdecisions%2Fa.md T001 ${blob} -->`,
                          createdAt: "2026-11-30T10:00:00Z",
                          databaseId: 1,
                        },
                      ],
                    },
                    id: "T1",
                    isResolved: false,
                    path: "docs/decisions/a.md",
                  },
                ],
                pageInfo: { endCursor: null, hasNextPage: false },
              },
            },
          },
        },
      },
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
    vi.stubEnv("GITHUB_OUTPUT", "");
    vi.stubEnv("GITHUB_REF", "refs/heads/main");
    vi.stubEnv("GITHUB_REPOSITORY", "acme/kb");
    vi.stubEnv("GITHUB_RUN_ATTEMPT", "1");
    vi.stubEnv("GITHUB_RUN_ID", "7");
    vi.stubEnv("GITHUB_TOKEN", "t");
    vi.stubGlobal("fetch", (input: Request | string, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input);

      return Promise.resolve(
        Response.json(answers[`${init?.method ?? "GET"} ${url.pathname}`])
      );
    });

    // When - signing off, the event's folder removed whatever happens
    const code = await runSignOff([]).finally(() => {
      rmSync(folder, { force: true, recursive: true });
    });

    // Then - the record signed off as the signer's actor, and committed
    expect(code).toBe(EXIT_CODES.ok);
    expect(repo.read("docs/decisions/a.md")).toContain("human:jjloneman");
    expect(repo.git("status", "--porcelain")).toBe("");
    expect(repo.git("rev-parse", "HEAD").trim()).not.toBe(head);
  });
});
