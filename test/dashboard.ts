/*
 * A scratch repo's records in every state `okf dashboard` tells apart, with
 * two signers, for its tests, imported as `#test/dashboard`.
 */

import type { TestRepo } from "./repo.ts";

import { record, VERIFIED_BY } from "./records.ts";

/** Who else signs records off in the dashboard's tests. */
export const SECOND_SIGNER = "human:ann";

/** Both signers: `okf.verifiedBy`'s, then `okf.signers`' other one. */
export const SIGNERS: readonly string[] = [VERIFIED_BY, SECOND_SIGNER];

/** The test repos' `package.json`: one bundle, and both signers. */
export const DASHBOARD_CONFIG: string = JSON.stringify({
  okf: {
    bundles: ["docs/decisions"],
    exclude: ["**/excluded.md"],
    signers: { ann: SECOND_SIGNER, jj: VERIFIED_BY },
    verifiedBy: VERIFIED_BY,
  },
});

/** When a dashboard test's records are first generated. */
export const GENERATED = "2026-10-01T10:00:00Z";

/** When an edit after the sign-offs generates one again. */
const REGENERATED = "2026-10-05T10:00:00Z";

/** When the records are signed off. */
export const SIGNED = "2026-10-02T10:00:00Z";

/** The file the citing records cite. */
export const SOURCE = "src/a.ts";

/**
 * Write records in every state, commit them, then commit an edit to some
 * and to the file others cite.
 */
export function commitEveryState(repo: TestRepo): void {
  const write = (name: string, text: string): void => {
    repo.write(`docs/decisions/${name}.md`, text);
  };

  repo.write(SOURCE, "export const a = 1;\n");
  write("agent-only", dashboardRecord({ by: ["claude-code/model"] }));
  write("changed", dashboardRecord({ by: [VERIFIED_BY] }));
  write("deprecated", dashboardRecord({ status: "deprecated" }));
  write("draft", dashboardRecord({ status: "draft" }));

  write(
    "draft-current",
    dashboardRecord({ by: [VERIFIED_BY], status: "draft" })
  );

  write("excluded", dashboardRecord({}));
  write("future", dashboardRecord({ generatedAt: "2099-01-01T00:00:00Z" }));
  write("renew", dashboardRecord({ by: [VERIFIED_BY], cites: true }));
  write("renew-second", dashboardRecord({ by: [SECOND_SIGNER], cites: true }));
  write("second", dashboardRecord({ by: [SECOND_SIGNER] }));
  write("settled", dashboardRecord({ by: [VERIFIED_BY] }));
  write("é space", dashboardRecord({}));
  repo.write("docs/decisions/unreadable.md", "---\ntype: [\n---\n\n# No\n");
  repo.commitAll("add records");

  repo.write(SOURCE, "export const a = 2;\n");

  repo.write(
    "docs/decisions/changed.md",
    dashboardRecord({ by: [VERIFIED_BY], generatedAt: REGENERATED }).replace(
      "Body text.",
      "New body text."
    )
  );

  repo.commitAll("change a record and a cited file");
}

/** A record signed off by each actor at `SIGNED`, as the options say. */
export function dashboardRecord(params: {
  /** Who signed it off; no one unless given. @example ["human:ann"] */
  by?: readonly string[];

  /** Whether it cites `SOURCE`. @example true */
  cites?: boolean;

  /** Its `generated.at`, `GENERATED` unless given. @example "2026-10-05" */
  generatedAt?: string;

  /** Its `status`, `stable` unless given. @example "draft" */
  status?: string;

  /** Its `title`, `A` unless given. @example "What exports promise" */
  title?: string;
}): string {
  const {
    by = [],
    cites = false,
    generatedAt = GENERATED,
    status = "stable",
    title = "A",
  } = params;

  return record([
    "type: Decision",
    `title: ${JSON.stringify(title)}`,
    ...(cites
      ? ["sources:", "  - id: a", `    resource: ../../${SOURCE}`]
      : []),
    `status: ${status}`,
    `generated: { by: claude-code/model, at: ${generatedAt} }`,
    ...(by.length === 0
      ? []
      : [
          "verified:",
          ...by.map((actor) => `  - { by: ${actor}, at: ${SIGNED} }`),
        ]),
  ]);
}
