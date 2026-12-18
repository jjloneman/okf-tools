/*
 * `okf dashboard`: keep one issue listing every record on the default branch
 * that waits to be verified, from a GitHub Actions run on a checkout of it.
 *
 * - It opens the issue when a record first waits, edits it when the list
 *   changes, and closes it once nothing does; the same issue opens again
 *   next time.
 *
 * - A new issue is opened before an old one is closed, so a run that fails
 *   between them leaves two, and the next run closes the older.
 *
 * - With boxes on, it keeps a box checked until the run's sign-off has judged
 *   it, and lists what waits on the standing pull request, which the job
 *   before it, `okf sign-off --dashboard`, hands over; when that job gave
 *   nothing, the issue's own lines stay.
 *
 * - Whatever it can't read of a record is said on the issue; whatever it
 *   can't read of the repo or GitHub fails the run.
 */

import type { DisplayNames } from "./display-names.ts";
import type { Outcome } from "./outcome.ts";
import type { BundleContext } from "./run-context.ts";

import { readActionsRepo, readRepoUrl } from "./actions-env.ts";
import { readKeptCommits } from "./dashboard-commits.ts";
import {
  type CurrentDashboard,
  type DashboardPlan,
  findDashboards,
  planDashboard,
} from "./dashboard-issue.ts";
import {
  type DashboardRecords,
  readDashboardRecords,
} from "./dashboard-records.ts";
import {
  composeDashboard,
  DASHBOARD_TITLE,
  type DashboardBoxes,
  wordRetired,
} from "./dashboard-text.ts";
import { findTicks } from "./dashboard-ticks.ts";
import { EXIT_CODES, type ExitCode } from "./exit-codes.ts";
import {
  type BotIssue,
  createIssuesClient,
  type IssuesClient,
  type IssuesTarget,
  type OpenedIssue,
} from "./github-issues.ts";
import { type Output, toTerminalLine } from "./output.ts";
import { findTrustedBody, isTrustedHistory } from "./sign-off-history.ts";
import { formatDraftLine, readListedLines } from "./sign-off-lines.ts";
import { readStanding } from "./standing-lines.ts";

/** A job's environment. */
type Env = Readonly<Record<string, string | undefined>>;

/** What the sign-off job hands over, for a dashboard with boxes. */
type Handed = {
  /** The records whose check it refused. @example `new Set(["docs/a.md"])` */
  refused: ReadonlySet<string>;

  /**
   * The lines for what waits on the standing pull request, or `""` when the
   * job gave none.
   *
   * @example `"<!-- okf-standing: 9f3c… 512 -->"`
   */
  standing: string;
};

/** What the run prints for what it did, before the count. */
const DONE: Readonly<Record<DashboardPlan, string>> = {
  create: "Opened the dashboard",
  none: "Nothing to update",
  replace: "Moved the dashboard to a new issue",
  retire: "Closed the dashboard",
  update: "Updated the dashboard",
};

/**
 * Run `okf dashboard`: read the records that wait, then keep the issue that
 * lists them, or with `isDryRun` print its text and write nothing.
 */
export async function runDashboard(params: {
  /** The repo and bundles to read. @example `buildBundleContext(…)` */
  context: BundleContext;

  /**
   * The names `okf.displayNames` gives the signers.
   *
   * @example `{ "human:TrazomGnagflow1756": "Wolfgang Amadeus Mozart" }`
   */
  displayNames: DisplayNames;

  /** The job's environment, for its repo and token. @example process.env */
  env: Env;

  /** The `fetch` to call GitHub with. @example `globalThis.fetch` */
  fetch: IssuesTarget["fetch"];

  /** Whether each row has a box to check. @example false */
  hasBoxes: boolean;

  /** Whether to print the issue's text alone. @example false */
  isDryRun: boolean;

  /** Where the run prints. @example `createOutput("okf")` */
  output: Output;

  /** Every actor whose sign-off counts. @example ["human:jjloneman"] */
  signers: readonly string[];
}): Promise<ExitCode> {
  const {
    context,
    displayNames,
    env,
    fetch,
    hasBoxes,
    isDryRun,
    output,
    signers,
  } = params;
  const records = readDashboardRecords({ context, displayNames, signers });

  if (!records.isOk) {
    output.error(toTerminalLine(records.reason));

    return EXIT_CODES.failure;
  }

  if (isDryRun) {
    output.data(
      composeDashboard({
        boxes: hasBoxes
          ? { standing: undefined, ticked: new Set() }
          : undefined,
        commits: new Map(),
        records: records.value,
        repoUrl: readRepoUrl(env),
      })
    );

    return EXIT_CODES.ok;
  }

  const repo = readActionsRepo(env);
  const written = repo.isOk
    ? await writeDashboard({
        client: createIssuesClient({ ...repo.value, fetch }),
        context,
        handed: hasBoxes ? readHanded(env) : undefined,
        records: records.value,
        repoUrl: readRepoUrl(env),
      })
    : repo;

  if (!written.isOk) {
    output.error(
      toTerminalLine(`Couldn't update the dashboard: ${written.reason}`)
    );

    return EXIT_CODES.failure;
  }

  output.info(written.value);

  return EXIT_CODES.ok;
}

/**
 * Carry out the plan on the issue, but for closing one it replaces.
 *
 * @returns the issue that holds the list now, or `undefined` when none does.
 */
async function applyPlan(params: {
  /** The text the issue holds. @example "## 📝 3 records to verify…" */
  body: string;

  /** The calls it makes. @example `createIssuesClient(target)` */
  client: IssuesClient;

  /** Whether the text lists nothing, so the issue closes. @example false */
  isEmpty: boolean;

  /** The issue now, or `undefined` when there's none. @example undefined */
  issue: BotIssue | undefined;

  /** What to do. @example "update" */
  plan: DashboardPlan;
}): Promise<Outcome<OpenedIssue | undefined>> {
  const { body, client, isEmpty, issue, plan } = params;

  if (plan === "create" || plan === "replace") {
    return client.createIssue({ body, title: DASHBOARD_TITLE });
  }

  if (plan === "retire") {
    return { isOk: true, value: undefined };
  }

  if (plan === "update" && issue !== undefined) {
    const updated = await client.updateIssue({
      body,
      number: issue.number,
      state: isEmpty ? "completed" : "open",
    });

    if (!updated.isOk) {
      return updated;
    }
  }

  return { isOk: true, value: issue };
}

/**
 * Read what the boxes show: each still checked by a person and not refused,
 * and what waits on the standing pull request.
 */
function readBoxState(params: {
  /** The dashboard now, if there's one. @example undefined */
  current: CurrentDashboard | undefined;

  /** What the sign-off job handed over. @example `{ standing: "", … }` */
  handed: Handed;
}): DashboardBoxes {
  const { current, handed } = params;
  const history = current?.history;
  const lines = readListedLines(history?.body);
  const ticks =
    history === undefined ? [] : findTicks({ eventBody: undefined, history });

  return {
    standing: readStanding(
      handed.standing === "" && history !== undefined
        ? findTrustedBody(history)
        : handed.standing
    ),
    ticked: new Set(
      ticks.flatMap(({ path }) => {
        const line = lines.get(path);

        return line === undefined || handed.refused.has(path)
          ? []
          : [formatDraftLine(line)];
      })
    ),
  };
}

/**
 * Find the dashboard among the issues the workflow's token opened, with its
 * edit history, and any other a failed run or an edit left.
 */
async function readCurrent(client: IssuesClient): Promise<
  Outcome<{
    /** The dashboard, or `undefined` when there's none. @example undefined */
    current: CurrentDashboard | undefined;

    /** The other dashboards, to retire. @example [] */
    others: readonly BotIssue[];
  }>
> {
  const listed = await client.listBotIssues();

  if (!listed.isOk) {
    return listed;
  }

  const [issue, ...others] = findDashboards(listed.value);

  if (issue === undefined) {
    return { isOk: true, value: { current: undefined, others } };
  }

  const history = await client.readHistory(issue.nodeId);

  return history.isOk
    ? {
        isOk: true,
        value: { current: { history: history.value, issue }, others },
      }
    : history;
}

/** Read what the sign-off job handed over, from the job's environment. */
function readHanded(env: Env): Handed {
  return {
    refused: new Set(
      (env.OKF_REFUSED ?? "").split(" ").map(decodeURIComponent)
    ),
    standing: env.OKF_STANDING ?? "",
  };
}

/** Say what the run did, with the issue's page when there's one. */
function wordDone(params: {
  /** The issue that holds the list now, if one does. @example undefined */
  holder: OpenedIssue | undefined;

  /** What the run did. @example "update" */
  plan: DashboardPlan;

  /** How many problems kept it from reading everything. @example 0 */
  unread: number;

  /** How many records wait. @example 3 */
  waiting: number;
}): string {
  const { holder, plan, unread, waiting } = params;
  const count =
    waiting === 1
      ? "1 record needs verifying"
      : `${waiting === 0 ? "no" : String(waiting)} ${waiting === 0 ? "record needs" : "records need"} verifying`;
  const missed = unread === 0 ? "" : `, and ${String(unread)} couldn't be read`;
  const page = holder === undefined ? "" : ` ${holder.url}`;

  return `${DONE[plan]}; ${count}${missed}.${page}`;
}

/**
 * Bring the issue up to date with the records that wait, then close each
 * issue it took over from.
 *
 * @returns what it did, as a line to print.
 */
async function writeDashboard(params: {
  /** The calls it makes. @example `createIssuesClient(target)` */
  client: IssuesClient;

  /** The repo and bundles read. @example `buildBundleContext(…)` */
  context: BundleContext;

  /**
   * What the sign-off job handed over, or `undefined` for a dashboard with
   * no boxes.
   *
   * @example `{ refused: new Set(), standing: "" }`
   */
  handed: Handed | undefined;

  /** What was read. @example `{ head: "4c2a…", unread: [], waiting: [] }` */
  records: DashboardRecords;

  /** The repo's page. @example "https://github.com/jjloneman/okf-tools" */
  repoUrl: string;
}): Promise<Outcome<string>> {
  const { client, context, handed, records, repoUrl } = params;
  const { head, unread, waiting } = records;
  const found = await readCurrent(client);

  if (!found.isOk) {
    return found;
  }

  const { current, others } = found.value;
  const commits = await readKeptCommits({
    bundleDirs: context.bundleDirs,

    // A line someone else may have written decides nothing.
    earlier:
      current !== undefined && isTrustedHistory(current.history)
        ? readListedLines(current.history.body)
        : new Map(),
    head,
    repoRoot: context.repoRoot,
    waiting,
  });

  const isEmpty = waiting.length + unread.length === 0;
  const boxes =
    handed === undefined ? undefined : readBoxState({ current, handed });
  const kept = composeDashboard({ boxes, commits, records, repoUrl });
  const plan = planDashboard({
    body: kept,
    current,
    hasTicks: boxes !== undefined && boxes.ticked.size > 0,
    isEmpty,
  });
  const applied = await applyPlan({
    // A new issue's history can't show when an earlier one listed a record.
    body:
      plan === "replace"
        ? composeDashboard({ boxes, commits: new Map(), records, repoUrl })
        : kept,
    client,
    isEmpty,
    issue: current?.issue,
    plan,
  });

  if (!applied.isOk) {
    return applied;
  }

  const holder = applied.value;
  const retired = [
    ...(plan === "replace" || plan === "retire" ? [current?.issue] : []),
    ...others,
  ].filter((issue) => issue !== undefined);

  for (const { number } of retired) {
    const closed = await client.updateIssue({
      body: wordRetired(holder?.number),
      number,
      state: holder === undefined ? "completed" : "not_planned",
    });

    if (!closed.isOk) {
      return closed;
    }
  }

  return {
    isOk: true,
    value: wordDone({
      holder,
      plan,
      unread: unread.length,
      waiting: waiting.length,
    }),
  };
}
