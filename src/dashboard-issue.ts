/*
 * What `okf dashboard` does with its issue: which of the issues the
 * workflow's token opened is the dashboard, and whether its new text opens,
 * edits, closes or replaces it.
 *
 * - An issue anyone but the bot ever wrote in is replaced, never edited, by
 *   the sign-off comment's own rule, since its hidden lines decide what a
 *   sign-off may sign.
 *
 * - One with a long edit history is replaced too, since every run reads the
 *   whole of it, and a repo's dashboard never ends; not while a box is
 *   checked, which a new issue's history couldn't show.
 *
 * - An edit can also move or delete the marker that names the dashboard, so
 *   an open issue is found by its title too, or that edit would leave it
 *   open beside its replacement for good.
 */

import type { BotIssue } from "./github-issues.ts";

import {
  DASHBOARD_TITLE,
  isDashboard,
  isSameDashboard,
} from "./dashboard-text.ts";
import { type CommentHistory, isTrustedHistory } from "./sign-off-history.ts";

/** The dashboard's issue, with its edit history. */
export type CurrentDashboard = {
  /** Its text and revisions. @example `{ body: "…", revisions: [], … }` */
  history: CommentHistory;

  /** The issue. @example `{ isOpen: true, number: 481, … }` */
  issue: BotIssue;
};

/**
 * What to do with the issue:
 *
 * - `create`: open the first one;
 *
 * - `none`: leave it as it is;
 *
 * - `replace`: open a new one, then retire this one;
 *
 * - `retire`: close this one and take its marker off, with nothing to list;
 *
 * - `update`: edit this one, opening it or closing it to match.
 */
export type DashboardPlan = "create" | "none" | "replace" | "retire" | "update";

/**
 * The most revisions an issue gathers before a new one takes over: one page
 * of GitHub's edit history, so a run reads it in a request or two.
 */
const MAX_REVISIONS = 100;

/**
 * Find the dashboards among the issues the workflow's token opened: those
 * that end with the marker, then the open ones with the dashboard's title
 * alone, each in the order given, newest first.
 *
 * - The first is the dashboard; any other was left by a run that failed
 *   partway, or lost its marker to an edit.
 *
 * - A closed one with no marker is one a run retired, which stays so.
 */
export function findDashboards(issues: readonly BotIssue[]): BotIssue[] {
  return [
    ...issues.filter(({ body }) => isDashboard(body)),
    ...issues.filter(
      ({ body, isOpen, title }) =>
        isOpen && title === DASHBOARD_TITLE && !isDashboard(body)
    ),
  ];
}

/** Decide what a run does with the issue, from the text it would hold. */
export function planDashboard(params: {
  /** The text it would hold. @example "## 📝 3 records to verify…" */
  body: string;

  /** The issue now, or `undefined` when there's none. @example undefined */
  current: CurrentDashboard | undefined;

  /** Whether a box stays checked in it. @example false */
  hasTicks: boolean;

  /** Whether the text lists nothing, so the issue closes. @example false */
  isEmpty: boolean;
}): DashboardPlan {
  const { body, current, hasTicks, isEmpty } = params;

  if (current === undefined) {
    return isEmpty ? "none" : "create";
  }

  const { history, issue } = current;
  const replace = isEmpty ? "retire" : "replace";

  if (!isTrustedHistory(history)) {
    return replace;
  }

  // An issue someone closed while records wait stays closed until the list
  // changes; one with nothing to list is closed again.
  if (isSameDashboard(history.body, body) && !(isEmpty && issue.isOpen)) {
    return "none";
  }

  return history.revisions.length < MAX_REVISIONS || hasTicks
    ? "update"
    : replace;
}
