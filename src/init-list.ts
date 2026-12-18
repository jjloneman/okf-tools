/*
 * `okf init --list`: every part okf-tools offers, how each stands in this
 * repo, and the exact next step for each gap.
 *
 * - It writes nothing and exits 0 whatever it finds, since a gap can be the
 *   repo's choice; `okf init --check` is the one that fails.
 *
 * - It reports the parts of the version running, so
 *   `npx -p @jjloneman/okf-tools@latest` shows what an upgrade would offer,
 *   in a repo that doesn't have okf-tools too.
 */

import type { StatusFormat } from "./options/status.ts";
import type { Outcome } from "./outcome.ts";

import { EXIT_CODES, type ExitCode } from "./exit-codes.ts";
import {
  nameSetting,
  readRepoFacts,
  type RepoFacts,
} from "./init-list-facts.ts";
import { PACKAGE_NAME } from "./init-list-install.ts";
import { LISTED_PARTS, type PartRow } from "./init-list-parts.ts";
import {
  LIST_SCHEMA_VERSION,
  type ListedPart,
  type PartReading,
  type PartsReport,
  type PartState,
} from "./init-list-types.ts";
import { describeError, type Output, toTerminalLine } from "./output.ts";
import { readReleaseStamp, type ReleaseStamp } from "./release-stamp.ts";
import { readPackageVersion } from "./version.ts";

/** What a report is made from: the repo, and the okf-tools running. */
export type ListSource = {
  /** The `okf` entry that's running. @example "/repo/src/okf-bin.ts" */
  binPath: string;

  /** Read the running release's stamp. @example readReleaseStamp */
  readStamp?: () => Outcome<ReleaseStamp>;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /**
   * The running version; the package's own unless a test names another.
   *
   * @example "0.7.0"
   */
  running?: string;
};

/** Each state as the text report prints it. */
const STATE_LABELS: Readonly<Record<PartState, string>> = {
  "in-use": "in use",
  missing: "missing",
  "not-applicable": "not applicable",
  outdated: "outdated",
};

/** How many spaces the text report leaves between columns. */
const COLUMN_GAP = 2;

/**
 * The command that reports on the latest release, with no copy installed.
 *
 * - Never `pnpm dlx`: in a repo with a release-age floor it can run a much
 *   older release, even with `@latest`.
 */
const LATEST_COMMAND = `npx --yes -p ${PACKAGE_NAME}@latest okf init --list`;

/** Build the report on every part, writing nothing. */
export function buildPartsReport(source: ListSource): PartsReport {
  const facts = readFacts(source);

  return {
    parts: LISTED_PARTS.map((row) => ({
      name: row.name,
      title: row.title,
      ...readRow({ facts, row }),
    })),
    problem: facts.config.isOk ? null : facts.config.reason,
    repoVersion: facts.install.version ?? null,
    schemaVersion: LIST_SCHEMA_VERSION,
    version: facts.running,
  };
}

/** Lay the report out as text, in columns. */
export function formatPartsReport(report: PartsReport): string {
  const { parts, problem, repoVersion, version } = report;
  const stateWidth = Math.max(
    ...Object.values(STATE_LABELS).map((label) => label.length)
  );
  const titleWidth = Math.max(...parts.map(({ title }) => title.length));
  const gap = " ".repeat(COLUMN_GAP);
  const indent = " ".repeat(stateWidth + titleWidth + 2 * COLUMN_GAP);
  const install = parts.find(({ name }) => name === "okf-tools");
  const isBehind = install !== undefined && install.next.length > 0;

  return [
    `okf-tools ${version}. ${describeRepoVersion({ install, repoVersion })}`,
    ...(problem === null
      ? []
      : [
          "",
          `Fix the okf config first: ${toTerminalLine(problem)}`,
          "The parts that depend on it weren't checked.",
        ]),
    "",
    ...parts.flatMap(({ detail, next, state, title }) => [
      [
        STATE_LABELS[state].padEnd(stateWidth),
        title.padEnd(titleWidth),
        toTerminalLine(detail),
      ].join(gap),
      ...next.map((step) => `${indent}→ ${toTerminalLine(step)}`),
    ]),
    "",
    "A missing part may be a choice: check this repo's records first.",
    isBehind
      ? "Do the okf-tools step first, since the other steps run the repo's own copy."
      : `This covers okf-tools ${version}; for the latest release, run ${LATEST_COMMAND}`,
  ].join("\n");
}

/**
 * Say how many optional parts are off, at the end of a plain `okf init`, or
 * nothing when none is.
 *
 * - It can't fail the run, whose work is done by then.
 */
export function reportOptionalParts(
  params: {
    /** Where the run prints its lines. @example createOutput("okf") */
    output: Output;
  } & ListSource
): void {
  const { output, ...source } = params;
  let count: number;

  try {
    const facts = readFacts(source);

    count = LISTED_PARTS.filter(
      (row) => row.isOptional && readRow({ facts, row }).state === "missing"
    ).length;
  } catch {
    return;
  }

  if (count > 0) {
    output.info(
      `${count} optional ${count === 1 ? "part is" : "parts are"} off; run okf init --list to see ${count === 1 ? "it" : "them"}.`
    );
  }
}

/** Run `okf init --list`: print the report, and exit 0. */
export function runList(
  params: {
    /** How to print the report. @example "json" */
    format: StatusFormat;

    /** Where the run prints its lines. @example createOutput("okf") */
    output: Output;
  } & ListSource
): ExitCode {
  const { format, output, ...source } = params;
  const report = buildPartsReport(source);

  if (format === "json") {
    output.data(JSON.stringify(report, undefined, 2));
  } else {
    output.info(formatPartsReport(report));
  }

  return EXIT_CODES.ok;
}

/** Say which version of okf-tools the repo has. */
function describeRepoVersion(params: {
  /** The okf-tools part. @example `{ name: "okf-tools", … }` */
  install: ListedPart | undefined;

  /** The repo's version, if it has one. @example "0.5.0" */
  repoVersion: null | string;
}): string {
  const { install, repoVersion } = params;

  if (repoVersion !== null) {
    return `This repo has ${toTerminalLine(repoVersion)}.`;
  }

  return install?.state === "missing"
    ? "This repo doesn't have it."
    : "This repo's version can't be read.";
}

/** Read the repo, with the running okf-tools unless a test names another. */
function readFacts(source: ListSource): RepoFacts {
  return readRepoFacts({
    binPath: source.binPath,
    readStamp: source.readStamp ?? readReleaseStamp,
    repoRoot: source.repoRoot,
    running: source.running ?? readPackageVersion(),
  });
}

/**
 * Judge one part, or say why it isn't judged: the repo skips it, its config
 * can't be read, or reading it failed.
 */
function readRow(params: {
  /** What the repo holds. @example readRepoFacts(…) */
  facts: RepoFacts;

  /** The part. @example `LISTED_PARTS[0]` */
  row: PartRow;
}): PartReading {
  const { facts, row } = params;

  if (
    row.skippedAs !== undefined &&
    facts.skippedParts.includes(row.skippedAs)
  ) {
    return {
      detail: `skipped in ${nameSetting({ facts, key: "skip" })}`,
      next: [],
      state: "not-applicable",
    };
  }

  if (row.needsConfig && !facts.config.isOk) {
    return {
      detail: "not checked, since the okf config can't be read",
      next: [],
      state: "outdated",
    };
  }

  try {
    return row.read(facts);
  } catch (error) {
    return { detail: describeError(error), next: [], state: "outdated" };
  }
}
