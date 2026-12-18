/*
 * A fake GitHub for the dashboard's whole round, imported as
 * `#test/standing`: its issue, from `#test/issues`, and a scratch repo's own
 * git behind the calls that read records and keep the standing pull request.
 *
 * - Each call must hold the token the workflow gives it, the job's own for
 *   the issue and the app's for the rest, or the fake refuses it.
 *
 * - `signOff` and `refresh` are the workflow's two jobs, and `round` runs
 *   one after the other, handing the outputs over as the workflow does.
 */

import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach } from "vitest";

import type { Fetch } from "../src/github-client.ts";

import { buildBundleContext } from "../src/cli/context.ts";
import { runDashboardSignOff } from "../src/dashboard-sign-off.ts";
import { runDashboard } from "../src/dashboard.ts";
import { STANDING_BRANCH } from "../src/sign-off-branch.ts";
import { SIGNERS } from "./dashboard.ts";
import { type FakeIssue, ISSUES_ROUTE, useFakeIssues } from "./issues.ts";
import { useOutput } from "./output.ts";
import { type TestRepo, unwrap } from "./repo.ts";
import {
  answer,
  answerRepo,
  type FakePull,
  readQuery,
  STATUS,
} from "./standing-repo.ts";

/** What the sign-off job hands to the refresh. */
export type JobOutputs = {
  /** The records whose checks it refused, encoded. @example "docs%2Fa.md" */
  refused: string;

  /** The lines for what waits. @example "none" */
  standing: string;
};

/** The event a run starts from. */
export type RunEvent = {
  /** The job's environment, over the default. @example `{}` */
  env?: Readonly<Record<string, string | undefined>>;

  /** What GitHub sends. @example `{ issue: { body: "…", number: 1 } }` */
  payload?: Record<string, unknown>;
};

/** The fake, and what a test drives it with. */
export type StandingHarness = {
  /** The lines printed. @example `{ errors: [], infos: [] }` */
  console: Pick<ReturnType<typeof useOutput>, "errors" | "infos">;

  /**
   * Change the dashboard's text, as the bot unless given, a minute after the
   * last change.
   *
   * @returns the event GitHub starts a run with.
   */
  edit: (params: {
    /** The change. @example `(body) => body.replace("[ ]", "[x]")` */
    change: (body: string) => string;

    /** Who makes it. @example "ann" */
    editor?: string;

    /** Whether an app named like that person does. @example true */
    isApp?: boolean;
  }) => RunEvent;

  /** The routes that fail, each with its status. @example `new Map()` */
  failing: Map<string, number>;

  /** The dashboard's issue, the newest open one. @example `issue()` */
  issue: () => FakeIssue;

  /** The fake's issues. @example `useFakeIssues()` */
  issues: ReturnType<typeof useFakeIssues>;

  /** Squash-merge the standing pull request. @example `merge()` */
  merge: () => void;

  /** Each person's access, `write` for both signers. @example `new Map()` */
  permissions: Map<string, string>;

  /** Every pull request. @example [] */
  pulls: FakePull[];

  /** Read a file on the standing branch. @example `readSigned("a.md")` */
  readSigned: (filePath: string) => string;

  /** Run the refresh job. @example `refresh(await signOff())` */
  refresh: (outputs?: JobOutputs) => Promise<number>;

  /** Run both jobs. @example `round(tick({ login: "jj" }))` */
  round: (event?: RunEvent) => Promise<number>;

  /** Run the sign-off job. @example `signOff()` */
  signOff: (event?: RunEvent) => Promise<SignOffRun>;

  /**
   * Toggle a row's box as a person, a minute after the last change.
   *
   * @returns the event GitHub starts a run with.
   */
  tick: (params: {
    /** The text it's saved over, the issue's own unless given. @example "…" */
    from?: string;

    /** Whether an app named like the person does. @example true */
    isApp?: boolean;

    /** Whether it checks the box; it does unless given. @example false */
    isTicked?: boolean;

    /** Who toggles it, `jj` unless given. @example "ann" */
    login?: string;

    /** The record, `docs/decisions/a.md` unless given. @example "b.md" */
    path?: string;
  }) => RunEvent;

  /** Each write the app's token made, in order. @example [] */
  writes: string[];
};

/** A sign-off job's end. */
type SignOffRun = {
  /** Its exit code. @example 0 */
  code: number;

  /** Its outputs; both empty when it wrote none. @example undefined */
  outputs: JobOutputs;
};

/** The record most tests verify. */
export const RECORD = "docs/decisions/a.md";

/** The route that moves the standing branch. */
export const BRANCH_ROUTE =
  "/repos/o/r/git/refs/heads%2Fokf-sign-off%2Fdashboard";

/** The app's token, which may not touch an issue. */
const APP_TOKEN = "app-token";

/** The job's own token, which only reads and writes issues. */
const ACTIONS_TOKEN = "actions-token";

/** One minute, in milliseconds. */
const MINUTE = 60_000;

/** Keep a fake GitHub over the test's scratch repo, emptied before each. */
export function useFakeStanding(repo: TestRepo): StandingHarness {
  const failing = new Map<string, number>();
  const issues = useFakeIssues();
  const { errors, infos, output } = useOutput();
  const permissions = new Map<string, string>();
  const pulls: FakePull[] = [];
  const writes: string[] = [];

  beforeEach(() => {
    failing.clear();
    permissions.clear();
    permissions.set("ann", "write").set("jj", "admin");
    pulls.length = 0;
    writes.length = 0;
  });

  const fetch: Fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const method = init?.method ?? "GET";
    const body: unknown =
      typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    const query = readQuery(body);
    const route =
      query === undefined
        ? `${method} ${url.pathname}`
        : (/^\s*query (?<name>\w+)/u.exec(query)?.groups?.name ?? "");
    const isIssue =
      url.pathname.startsWith(ISSUES_ROUTE) || route === "CommentHistory";
    const token = new Headers(init?.headers).get("authorization") ?? "";
    const status = failing.get(route);

    if (!token.endsWith(isIssue ? ACTIONS_TOKEN : APP_TOKEN)) {
      return answer({ message: "wrong token" }, STATUS.forbidden);
    }

    if (status !== undefined) {
      return answer({ message: "no" }, status);
    }

    if (isIssue) {
      return issues.fetch(input, init);
    }

    if (method !== "GET" && query === undefined) {
      writes.push(route);
    }

    return answerRepo({ body, permissions, pulls, query, repo, route, url });
  };

  const issue = (): FakeIssue => {
    const open = [...issues.list].reverse().find(({ isOpen }) => isOpen);

    if (open === undefined) {
      throw new Error("The fake has no open issue");
    }

    return open;
  };

  const later = (): void => {
    issues.time.now = `${new Date(Date.parse(issues.time.now) + MINUTE)
      .toISOString()
      .slice(0, "2026-12-15T10:00:00".length)}Z`;
  };

  const edit: StandingHarness["edit"] = ({ change, ...by }) => {
    const { body: current, number } = issue();
    const body = change(current);

    later();
    issues.edit({ body, number, ...by });

    return { payload: { issue: { body, number } } };
  };

  const signOff: StandingHarness["signOff"] = async (event = {}) => {
    const folder = mkdtempSync(path.join(tmpdir(), "okf-standing-"));
    const eventPath = path.join(folder, "event.json");
    const outputPath = path.join(folder, "output");

    writeFileSync(outputPath, "");

    writeFileSync(
      eventPath,
      JSON.stringify({
        repository: { default_branch: "main" },
        ...event.payload,
      })
    );

    const code = await runDashboardSignOff({
      env: {
        GITHUB_EVENT_NAME: event.payload === undefined ? "push" : "issues",
        GITHUB_EVENT_PATH: eventPath,
        GITHUB_OUTPUT: outputPath,
        GITHUB_REF: "refs/heads/main",
        GITHUB_REPOSITORY: "o/r",
        GITHUB_RUN_ATTEMPT: "1",
        GITHUB_TOKEN: APP_TOKEN,
        OKF_ACTIONS_TOKEN: ACTIONS_TOKEN,
        ...event.env,
      },
      fetch,
      output,
    });
    const written = readFileSync(outputPath, "utf8");

    return {
      code,
      outputs: {
        refused: /^refused=(?<paths>.*)$/mu.exec(written)?.groups?.paths ?? "",
        standing:
          /^standing<<(?<end>\w+)\n(?<lines>[\s\S]*)\n\k<end>$/mu.exec(written)
            ?.groups?.lines ?? "",
      },
    };
  };

  const refresh: StandingHarness["refresh"] = (
    outputs = { refused: "", standing: "" }
  ) => {
    later();

    return runDashboard({
      context: unwrap(
        buildBundleContext({ bundles: [], cwd: repo.root, output })
      ),
      displayNames: {},
      env: {
        GITHUB_REPOSITORY: "o/r",
        GITHUB_TOKEN: ACTIONS_TOKEN,
        OKF_REFUSED: outputs.refused,
        OKF_STANDING: outputs.standing,
      },
      fetch,
      hasBoxes: true,
      isDryRun: false,
      output,
      signers: SIGNERS,
    });
  };

  return {
    console: { errors, infos },
    edit,
    failing,
    issue,
    issues,
    merge: () => {
      repo.git("merge", "--quiet", "--squash", STANDING_BRANCH);
      repo.git("commit", "--quiet", "-m", "merge the sign-offs");

      for (const pull of pulls) {
        pull.isOpen = false;
      }
    },
    permissions,
    pulls,
    readSigned: (filePath) =>
      repo.git("show", `${STANDING_BRANCH}:${filePath}`),
    refresh,
    round: async (event) => {
      const { code, outputs } = await signOff(event);
      const refreshed = await refresh(outputs);

      return Math.max(code, refreshed);
    },
    signOff,
    tick: (params) => {
      const {
        from,
        isApp = false,
        isTicked = true,
        login = "jj",
        path: filePath = RECORD,
      } = params;
      const box = (mark: string): string =>
        `- [${mark}] <!-- okf-box: ${encodeURIComponent(filePath)} -->`;
      const [before, after] = isTicked
        ? [box(" "), box("x")]
        : [box("x"), box(" ")];

      return edit({
        change: (current) => {
          const base = from ?? current;

          if (!base.includes(before)) {
            throw new Error(`No box to toggle for ${filePath}`);
          }

          return base.replace(before, after);
        },
        editor: login,
        isApp,
      });
    },
    writes,
  };
}
