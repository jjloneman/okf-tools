import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";

import { OWNER } from "./run.ts";

/** The repo's root. */
const ROOT = new URL("../../", import.meta.url);

/** The condition both workflows use to tell this repo's PRs from a fork's. */
const SAME_REPO =
  "github.event.pull_request.head.repo.full_name == github.repository";

/** A workflow job, as far as these checks read it. */
type Job = {
  /** The job's `if:`. @example "github.event_name == 'push'" */
  if?: string;

  /** The job's display name. @example "🔏 Owner approval" */
  name?: string;
};

/** One required check. */
type RequiredCheck = {
  /** The check's name. @example "🔏 Owner approval" */
  context: string;
};

/** The ruleset, as far as these checks read it. */
type Ruleset = {
  /** Its rules, of which one lists the required checks. @example `[]` */
  rules: RulesetRule[];
};

/** One rule of the ruleset. */
type RulesetRule = {
  /** The rule's settings. @example `{ required_status_checks: [] }` */
  parameters?: {
    /** The checks every PR must pass. @example `[{ context: "🧪 Tests" }]` */
    required_status_checks?: RequiredCheck[];
  };
};

/** A workflow, as far as these checks read it. */
type Workflow = {
  /** Its jobs, by ID. @example `{ changeset: { name: "🦋 Changeset" } }` */
  jobs: Record<string, Job>;
};

/** The branch a condition compares against, by the expression it reads. */
function readBranch({
  condition,
  expression,
}: {
  /** The job's `if:`. @example "github.head_ref == 'x'" */
  condition: string;

  /** The expression compared. @example "github.head_ref" */
  expression: string;
}): string | undefined {
  const quoted = expression.replaceAll(".", String.raw`\.`);

  return new RegExp(`${quoted} == '(?<branch>[^']+)'`, "u").exec(condition)
    ?.groups?.branch;
}

/** Read one job of a workflow. */
function readJob({
  job,
  workflow,
}: {
  /** The job's ID. @example "changeset" */
  job: string;

  /** The workflow's file name. @example "ci.yml" */
  workflow: string;
}): Job {
  const parsed: unknown = parse(readText(`.github/workflows/${workflow}`));
  const { jobs } = parsed as Workflow;

  return jobs[job] ?? {};
}

/** Read a file under the repo's root as text. */
function readText(path: string): string {
  return readFileSync(new URL(path, ROOT), "utf8");
}

describe("owner-approval.yml", () => {
  test("gates the same version PR that ci.yml's changeset job skips", () => {
    // Given - the owner-approval job and ci.yml's changeset job
    const ownerApproval = readJob({
      job: "owner-approval",
      workflow: "owner-approval.yml",
    }).if;
    const changeset = readJob({ job: "changeset", workflow: "ci.yml" }).if;

    // When - reading the branch each one names
    const gated = readBranch({
      condition: ownerApproval ?? "",
      expression: "github.event.pull_request.head.ref",
    });
    const skipped = readBranch({
      condition: changeset ?? "",
      expression: "github.head_ref",
    });

    // Then - the same branch, from this repo only, in both
    expect(gated).toBe("changeset-release/main");
    expect(skipped).toBe(gated);
    expect(ownerApproval).toContain(SAME_REPO);
    expect(changeset).toContain(SAME_REPO);
  });

  test("names its job as a required check in the ruleset", () => {
    // Given - the job's display name and the ruleset
    const { name } = readJob({
      job: "owner-approval",
      workflow: "owner-approval.yml",
    });
    const ruleset: unknown = JSON.parse(readText(".github/rulesets/main.json"));

    // When - listing the ruleset's required checks
    const { rules } = ruleset as Ruleset;
    const contexts = rules.flatMap(
      (rule) =>
        rule.parameters?.required_status_checks?.map(
          (check) => check.context
        ) ?? []
    );

    // Then - the job's name is one of them
    expect(contexts).toContain(name);
  });

  test("leaves the owner to the script, never the YAML", () => {
    // Given - the workflow's text
    const text = readText(".github/workflows/owner-approval.yml");

    // When - looking for the owner's ID or login in it
    const owners = [String(OWNER.id), OWNER.login].filter((value) =>
      text.includes(value)
    );

    // Then - neither, so the script's constant is the only one
    expect(owners).toStrictEqual([]);
  });
});
