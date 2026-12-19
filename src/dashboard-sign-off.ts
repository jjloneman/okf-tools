/*
 * `okf sign-off --dashboard`: verify the records whose boxes signers checked
 * on the dashboard, on one standing pull request, from a GitHub Actions run
 * with no checkout.
 *
 * - It runs on each check, each push to the default branch and each manual
 *   run, and does the same thing each time: read what waits on the pull
 *   request and every box checked now, judge both at the default branch's
 *   commit, then bring the pull request in line. So a run GitHub cancelled,
 *   or one that failed partway, is made up for by the next.
 *
 * - It never writes the issue: it hands what waits, and which checks it
 *   refused, to `okf dashboard`, the job's next step, as job outputs.
 *
 * - The app's token reads the repo and writes the branch and its pull
 *   request; the job's own reads the issue and comments on it, since the app
 *   has no access to issues.
 *
 * - It exits `0` when it refused a check, having said so on the issue, and
 *   `1` only when something couldn't be read or written.
 */

import { appendFileSync } from "node:fs";

import type { Outcome } from "./outcome.ts";

import {
  readActionsEvent,
  readActionsRepo,
  readRepoUrl,
} from "./actions-env.ts";
import { findDashboards } from "./dashboard-issue.ts";
import {
  type IssueTick,
  type Judged,
  judgeSignOffs,
  type OwnRefusal,
} from "./dashboard-judge.ts";
import { wordFailure, wordRefusals } from "./dashboard-sign-off-text.ts";
import { findTicks } from "./dashboard-ticks.ts";
import { EXIT_CODES, type ExitCode } from "./exit-codes.ts";
import { createGitHubClient, type Fetch } from "./github-client.ts";
import {
  type BotIssue,
  createIssuesClient,
  type IssuesClient,
} from "./github-issues.ts";
import {
  createStandingClient,
  type StandingClient,
} from "./github-standing.ts";
import { readPath } from "./json.ts";
import { type Output, toTerminalLine } from "./output.ts";
import {
  STANDING_BRANCH,
  type StandingState,
  syncStandingPull,
} from "./sign-off-branch.ts";
import { type CommentHistory, findTrustedBody } from "./sign-off-history.ts";
import {
  formatStandingLines,
  NOTHING_STANDING,
  readStanding,
  type Standing,
} from "./standing-lines.ts";

/** What a run reads from its event. */
type DashboardEvent = {
  /** The repo's default branch. @example "main" */
  defaultBranch: string;

  /**
   * The edit that started it, or `undefined` for any other event, and for a
   * re-run, which would act on the first run's edit again.
   *
   * @example `{ body: "## 📝 …", number: 481 }`
   */
  edit: EventEdit | undefined;
};

/** What a run reads of the dashboard. */
type DashboardRead = {
  /** Each issue's history a check is on, by number. @example `new Map()` */
  histories: ReadonlyMap<number, CommentHistory>;

  /** The issue that's the dashboard now, if any. @example undefined */
  issue: BotIssue | undefined;

  /** What the issue says waits, if anything. @example undefined */
  recorded: Standing | undefined;

  /** The boxes people checked. @example [] */
  ticks: readonly IssueTick[];
};

/** A job's environment. */
type Env = Readonly<Record<string, string | undefined>>;

/** The edit of an issue that started a run. */
type EventEdit = {
  /** The issue's text after it. @example "## 📝 3 records to verify…" */
  body: string;

  /** The issue's number. @example 481 */
  number: number;
};

/** What ends the job output that holds the waiting sign-offs. */
const OUTPUT_END = "OKF_STANDING_END";

/** Why a job with no token of its own can't read the issue. */
const NO_ACTIONS_TOKEN =
  "OKF_ACTIONS_TOKEN must be set to the job's GITHUB_TOKEN, which reads the dashboard.";

/** Verify what was checked on the dashboard, by the job's environment. */
export async function runDashboardSignOff(params: {
  /**
   * The job's environment, for its tokens, event and output file.
   *
   * @example `process.env`
   */
  env: Env;

  /** The `fetch` to call GitHub with. @example `globalThis.fetch` */
  fetch: Fetch;

  /** Where the run prints. @example `createOutput("okf")` */
  output: Output;
}): Promise<ExitCode> {
  const { env, fetch, output } = params;
  const fail = (reason: string): ExitCode => {
    output.error(toTerminalLine(reason));

    return EXIT_CODES.failure;
  };
  const event = readDashboardEvent(env);
  const repo = readActionsRepo(env);

  if (!event.isOk) {
    return fail(event.reason);
  }

  if (!repo.isOk) {
    return fail(`${repo.reason}.`);
  }

  const { defaultBranch, edit } = event.value;

  if (env.GITHUB_REF !== `refs/heads/${defaultBranch}`) {
    return fail(
      `This run started from ${env.GITHUB_REF ?? "no ref"}, whose copy of the workflow may not be ${defaultBranch}'s, so start it from ${defaultBranch}.`
    );
  }

  const actionsToken = env.OKF_ACTIONS_TOKEN ?? "";

  if (actionsToken === "") {
    return fail(NO_ACTIONS_TOKEN);
  }

  const actionsTarget = { ...repo.value, fetch, token: actionsToken };
  const dashboard = await readDashboard({
    client: createIssuesClient(actionsTarget),
    edit,
  });

  if (!dashboard.isOk) {
    return fail(`Couldn't read the dashboard: ${dashboard.reason}`);
  }

  const { histories, issue, recorded, ticks } = dashboard.value;

  // With no dashboard there's no check to comment on, so it's never called.
  const { createPullComment } = createGitHubClient({
    ...actionsTarget,
    commitId: "",
    number: issue?.number ?? 0,
  });
  const comment = async (body: string): Promise<void> => {
    const posted = await createPullComment(body);

    if (!posted.isOk) {
      output.error(
        toTerminalLine(`Couldn't comment on the dashboard: ${posted.reason}`)
      );
    }
  };

  // Only a check makes a failure comment, not each push after it.
  const failJudging = async (reason: string): Promise<ExitCode> => {
    if (edit !== undefined && ticks.length > 0) {
      await comment(wordFailure(reason));
    }

    return fail(reason);
  };
  const app = { ...repo.value, commitId: "", fetch, number: 0 };
  const client = createGitHubClient(app);
  const standing = createStandingClient(app);
  const state = await readState({
    base: defaultBranch,
    client: standing,
    recorded,
  });

  if (!state.isOk) {
    return failJudging(`Couldn't read the pull request: ${state.reason}`);
  }

  const head = await client.readBranchCommit(defaultBranch);

  if (!head.isOk) {
    return failJudging(`Couldn't read ${defaultBranch}: ${head.reason}`);
  }

  const repoUrl = readRepoUrl(env);
  const judged = await judgeSignOffs({
    client,
    defaultBranch,
    head: head.value,
    histories,
    repoUrl,
    ticks,
    waiting: listWaiting(state.value),
  });

  if (!judged.isOk) {
    return failJudging(judged.reason);
  }

  const { signed, signOffs } = judged.value;

  for (const reason of judged.value.notSigners) {
    output.info(toTerminalLine(reason));
  }

  const synced = await syncStandingPull({
    base: defaultBranch,
    client: standing,
    ...signed,
    head: head.value,
    repoUrl,
    signOffs,
    state: state.value,
  });

  if (!synced.isOk) {
    return failJudging(
      `Couldn't update the pull request from ${STANDING_BRANCH}: ${synced.reason}`
    );
  }

  for (const body of wordEach({
    commit: head.value,
    judged: judged.value,
    repoUrl,
  })) {
    await comment(body);
  }

  writeOutputs({ env, judged: judged.value, standing: synced.value });

  output.info(
    `${String(signOffs.length)} verified and waiting${synced.value === undefined ? "" : ` on #${String(synced.value.number)}`}, ${String(judged.value.refused.length)} refused, ${String(judged.value.dropped.length)} taken off.`
  );

  return EXIT_CODES.ok;
}

/**
 * List the sign-offs the dashboard says wait, while the pull request it
 * names is the one open: one merged has nothing left to carry, and one
 * closed was declined.
 */
function listWaiting(state: StandingState): Standing["signOffs"] {
  const { openPull, recorded } = state;

  return recorded !== undefined && recorded.number === openPull
    ? recorded.signOffs
    : [];
}

/**
 * Read the dashboard: what it says waits, from the text before anyone else
 * wrote in it, the boxes checked, and the history of each issue those checks
 * are on, since one that took over from another keeps what waits.
 */
async function readDashboard(params: {
  /** The calls it makes. @example `createIssuesClient(target)` */
  client: Pick<IssuesClient, "listBotIssues" | "readHistory">;

  /** The edit that started the run, if one did. @example undefined */
  edit: EventEdit | undefined;
}): Promise<Outcome<DashboardRead>> {
  const { client, edit } = params;
  const listed = await client.listBotIssues();

  if (!listed.isOk) {
    return listed;
  }

  const [issue] = findDashboards(listed.value);

  if (issue === undefined) {
    return {
      isOk: true,
      value: { histories: new Map(), issue, recorded: undefined, ticks: [] },
    };
  }

  const history = await client.readHistory(issue.nodeId);

  if (!history.isOk) {
    return history;
  }

  const { number } = issue;
  const recorded = readStanding(findTrustedBody(history.value));
  const histories = new Map([[number, history.value]]);
  const earlier = new Set(
    recorded?.signOffs.map((signOff) => signOff.issue) ?? []
  );

  for (const other of listed.value) {
    if (other.number !== number && earlier.has(other.number)) {
      const read = await client.readHistory(other.nodeId);

      if (!read.isOk) {
        return read;
      }

      histories.set(other.number, read.value);
    }
  }

  const ticks = findTicks({
    eventBody: edit?.number === number ? edit.body : undefined,
    history: history.value,
  });

  return {
    isOk: true,
    value: {
      histories,
      issue,
      recorded,
      ticks: ticks.map((tick) => ({ ...tick, issue: number })),
    },
  };
}

/** Read the default branch, and the edit that started the run, if one did. */
function readDashboardEvent(env: Env): Outcome<DashboardEvent> {
  const event = readActionsEvent(env);

  if (!event.isOk) {
    return event;
  }

  const read = (keys: readonly string[]): unknown =>
    readPath({ keys, value: event.value });
  const body = read(["issue", "body"]);
  const defaultBranch = read(["repository", "default_branch"]);
  const number = read(["issue", "number"]);

  if (typeof defaultBranch !== "string") {
    return {
      isOk: false,
      reason: "The run's event needs the repo's default branch.",
    };
  }

  return {
    isOk: true,
    value: {
      defaultBranch,
      edit:
        env.GITHUB_EVENT_NAME === "issues" &&
        env.GITHUB_RUN_ATTEMPT === "1" &&
        typeof body === "string" &&
        typeof number === "number"
          ? { body, number }
          : undefined,
    },
  };
}

/** Read the standing pull request and its branch as they are now. */
async function readState(params: {
  /** The repo's default branch. @example "main" */
  base: string;

  /** The calls it makes. @example `createStandingClient(target)` */
  client: StandingClient;

  /** What the dashboard says waits, if anything. @example undefined */
  recorded: Standing | undefined;
}): Promise<Outcome<StandingState>> {
  const { base, client, recorded } = params;
  const openPull = await client.findOpenPull({ base, branch: STANDING_BRANCH });

  if (!openPull.isOk) {
    return openPull;
  }

  const branchCommit = await client.readBranch(STANDING_BRANCH);

  return branchCommit.isOk
    ? {
        isOk: true,
        value: {
          branchCommit: branchCommit.value,
          openPull: openPull.value,
          recorded,
        },
      }
    : branchCommit;
}

/** Word one comment for each person something was refused or taken off for. */
function wordEach(params: {
  /**
   * The commit the records were read at, which each link is to.
   *
   * @example "4c2a"
   */
  commit: string;

  /** What was judged. @example `{ dropped: [], refused: [], … }` */
  judged: Judged;

  /** The repo's page. @example "https://github.com/jjloneman/okf-tools" */
  repoUrl: string;
}): string[] {
  const { commit, judged, repoUrl } = params;
  const { dropped, filesAtHead, refused } = judged;
  const isBy =
    (login: string) =>
    (refusal: OwnRefusal): boolean =>
      refusal.login === login;

  return [...new Set([...refused, ...dropped].map(({ login }) => login))].map(
    (login) =>
      wordRefusals({
        commit,
        dropped: dropped.filter(isBy(login)),
        files: filesAtHead,
        login,
        refused: refused.filter(isBy(login)),
        repoUrl,
      })
  );
}

/**
 * Hand what waits, and the checks to take off, to the job that writes the
 * issue, in the job's output file when there is one.
 */
function writeOutputs(params: {
  /** The job's environment. @example `process.env` */
  env: Env;

  /** What was judged. @example `{ ignored: [], refused: [], … }` */
  judged: Judged;

  /** What waits now, if anything. @example undefined */
  standing: Standing | undefined;
}): void {
  const { env, judged, standing } = params;

  if (env.GITHUB_OUTPUT === undefined || env.GITHUB_OUTPUT === "") {
    return;
  }

  const refused = [
    ...judged.ignored,
    ...judged.refused.map(({ path }) => path),
  ];
  const lines =
    standing === undefined ? [NOTHING_STANDING] : formatStandingLines(standing);

  appendFileSync(
    env.GITHUB_OUTPUT,
    [
      `refused=${refused.map(encodeURIComponent).join(" ")}`,
      `standing<<${OUTPUT_END}`,
      ...lines,
      OUTPUT_END,
      "",
    ].join("\n")
  );
}
