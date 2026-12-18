import { rmSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, test } from "vitest";

import { LISTED_CONFIG, readPart } from "#test/list";
import { useTestRepo } from "#test/repo";
import {
  CHECK_PATH,
  DASHBOARD_PATH,
  failingStamp,
  INVALID_TEXT,
  PAIRED_CHECK_INPUTS,
  renderCheck,
  renderDashboard,
  renderSignOff,
  SIGN_OFF_PATH,
} from "#test/workflows";

import { SIGN_OFF_GUIDE } from "./init-list-workflows.ts";

/** The current test's scratch repo, with one bundle. */
const { repo } = useTestRepo(LISTED_CONFIG);

/** A workflow file the repo wrote by hand. */
const CI_PATH = ".github/workflows/ci.yml";

/** The config, with a signer for the GitHub sign-off. */
const SIGNER_CONFIG = JSON.stringify({
  okf: {
    bundles: ["docs/decisions"],
    signers: { jjloneman: "human:jjloneman" },
    verifiedBy: "human:jjloneman",
  },
});

beforeEach(() => {
  repo.write("docs/decisions/index.md", '---\nokf_version: "0.3"\n---\n');
});

/** Write a workflow by hand with one job that calls a reusable workflow. */
function writeCall(file: string, input = ""): void {
  repo.write(
    CI_PATH,
    `jobs:\n  okf:\n    uses: jjloneman/okf-tools/.github/workflows/${file}@abc\n${input}`
  );
}

describe("the CI check part", () => {
  test("is in use through a current caller", () => {
    // Given - the caller this release writes
    repo.write(CHECK_PATH, renderCheck());

    // When/Then - it's named
    expect(readPart({ name: "ci-check", repo })).toStrictEqual({
      detail: "okf-check-caller.yml",
      next: [],
      state: "in-use",
    });
  });

  test("says a build with no release stamp didn't check the pin", () => {
    // Given - a caller, and an okf-tools run from source
    repo.write(CHECK_PATH, renderCheck());

    // When - reading the part
    const part = readPart({ name: "ci-check", readStamp: failingStamp, repo });

    // Then - it isn't called out of date
    expect(part).toStrictEqual({
      detail:
        "okf-check-caller.yml; its pin wasn't checked, since this okf-tools isn't a published release",
      next: [],
      state: "in-use",
    });
  });

  test.each([
    {
      description: "pinned to another commit",
      detail:
        "okf-check-caller.yml isn't pinned to okf-tools 9.8.7's release commit, 0123456789abcdef0123456789abcdef01234567",
      next: ["npx --no -- okf init"],
      text: renderCheck().replace(/@[\da-f]{40}/u, "@abc"),
    },
    {
      description: "changed by hand",
      detail: "okf-check-caller.yml is out of date",
      next: ["npx --no -- okf init"],
      text: `${renderCheck()}# mine\n`,
    },
    {
      description: "that can't be read back",
      detail: expect.stringMatching(/^okf-check-caller\.yml /u) as unknown,
      next: [`fix ${CHECK_PATH} by hand`, "npx --no -- okf init"],
      text: INVALID_TEXT,
    },
  ])("is outdated with a caller $description", ({ detail, next, text }) => {
    // Given - that caller
    repo.write(CHECK_PATH, text);

    // When/Then - the row says why, and how to fix it
    expect(readPart({ name: "ci-check", repo })).toStrictEqual({
      detail,
      next,
      state: "outdated",
    });
  });

  test("is in use through a hand-written call and a step", () => {
    // Given - one workflow of each kind
    writeCall("okf-check.yml");

    repo.write(
      ".github/workflows/docs.yml",
      "jobs:\n  docs:\n    steps:\n      - run: npx okf check\n"
    );

    // When/Then - both are named
    expect(readPart({ name: "ci-check", repo })).toStrictEqual({
      detail: "ci.yml calls okf-check.yml, docs.yml runs okf check",
      next: [],
      state: "in-use",
    });
  });

  test("is missing when no workflow checks", () => {
    // Given - a repo with no workflows

    // When/Then - the row says only what was looked at
    expect(readPart({ name: "ci-check", repo })).toStrictEqual({
      detail: "no check found in .github/workflows",
      next: ["npx --no -- okf init --workflows"],
      state: "missing",
    });
  });

  test("says to move a file okf init would refuse first", () => {
    // Given - a file of the repo's own at the caller's path
    repo.write(CHECK_PATH, "on: push\njobs: {}\n");

    // When/Then - moving it is the first step
    expect(readPart({ name: "ci-check", repo }).next).toStrictEqual([
      `move ${CHECK_PATH}, which okf init didn't write`,
      "npx --no -- okf init --workflows",
    ]);
  });

  test.each(["ci-check", "sign-off-comment", "github-sign-off", "dashboard"])(
    "says why %s can't be read beside a sign-off caller",
    (name) => {
      // Given - okf's sign-off caller, and a folder where the check one goes
      repo.write(SIGN_OFF_PATH, renderSignOff());
      repo.write(`${CHECK_PATH}/file.txt`, "");

      // When/Then - the row gives the reason
      expect(readPart({ name, repo })).toStrictEqual({
        detail: `${CHECK_PATH} isn't a file.`,
        next: [],
        state: "outdated",
      });
    }
  );
});

describe("the dashboard part", () => {
  test.each([
    {
      description: "a caller okf init wrote",
      detail: "okf-dashboard-caller.yml",
      write: () => {
        repo.write(DASHBOARD_PATH, renderDashboard());
      },
    },
    {
      description: "a call by hand",
      detail: "ci.yml calls okf-dashboard.yml",
      write: () => {
        writeCall("okf-dashboard.yml");
      },
    },
  ])("is in use through $description", ({ detail, write }) => {
    // Given - the workflow, in a repo with a signer
    write();

    // When/Then - its file is named
    expect(readPart({ name: "dashboard", repo })).toStrictEqual({
      detail,
      next: [],
      state: "in-use",
    });
  });

  test("is missing with no call", () => {
    // Given - a repo with no workflows

    // When/Then - okf init writes the caller
    expect(readPart({ name: "dashboard", repo })).toStrictEqual({
      detail: "lists the records to verify in one issue",
      next: ["npx --no -- okf init --dashboard"],
      state: "missing",
    });
  });

  test("is outdated with a caller changed by hand", () => {
    // Given - a caller okf init would rewrite
    repo.write(DASHBOARD_PATH, `${renderDashboard()}# mine\n`);

    // When/Then - okf init refreshes it
    expect(readPart({ name: "dashboard", repo })).toStrictEqual({
      detail: "okf-dashboard-caller.yml is out of date",
      next: ["npx --no -- okf init"],
      state: "outdated",
    });
  });

  test("is in use when only okf.signers names someone", () => {
    // Given - a signer, and no okf.verifiedBy
    repo.write(
      "package.json",
      JSON.stringify({ okf: { signers: { jjloneman: "human:jjloneman" } } })
    );

    writeCall("okf-dashboard.yml");

    // When/Then - their sign-offs count
    expect(readPart({ name: "dashboard", repo }).state).toBe("in-use");
  });

  test.each([
    {
      config: { bundles: ["docs/decisions"] },
      description: "bundles configured",
      next: "npx --no -- okf init --by human:YOUR-NAME",
    },
    {
      config: {},
      description: "no bundle configured",
      next: "npx --no -- okf init --bundle docs/decisions --by human:YOUR-NAME",
    },
  ])("is outdated with no signer and $description", ({ config, next }) => {
    // Given - the workflow, and no one whose sign-off counts
    repo.write("package.json", JSON.stringify({ okf: config }));
    writeCall("okf-dashboard.yml");

    // When/Then - the step names one, once
    expect(readPart({ name: "dashboard", repo })).toStrictEqual({
      detail: "okf.verifiedBy and okf.signers name no one, so its runs fail",
      next: [next],
      state: "outdated",
    });
  });
});

describe("the sign-off comment part", () => {
  test.each([
    {
      description: "a caller okf init wrote",
      detail: "okf-check-caller.yml sets review-comments",
      write: () => {
        repo.write(CHECK_PATH, renderCheck());
      },
    },
    {
      description: "a call by hand",
      detail: "ci.yml sets review-comments",
      write: () => {
        writeCall("okf-check.yml", "    with:\n      review-comments: true\n");
      },
    },
    {
      description: "a call by hand with an expression",
      detail: "ci.yml sets review-comments",
      write: () => {
        writeCall(
          "okf-check.yml",
          "    with:\n      review-comments: ${{ inputs.comments }}\n"
        );
      },
    },
  ])("is in use through $description", ({ detail, write }) => {
    // Given - a job that posts it
    write();

    // When/Then - its file is named
    expect(readPart({ name: "sign-off-comment", repo })).toStrictEqual({
      detail,
      next: [],
      state: "in-use",
    });
  });

  test("says which input turns it on in a call that leaves it off", () => {
    // Given - a call with no inputs
    writeCall("okf-check.yml");

    // When/Then - the step is an edit, since okf init keeps the inputs
    expect(readPart({ name: "sign-off-comment", repo })).toStrictEqual({
      detail: "ci.yml leaves review-comments off",
      next: [`set review-comments: true under with: in ${CI_PATH}`],
      state: "missing",
    });
  });

  test("is missing with no call", () => {
    // Given - a repo with no workflows

    // When/Then - okf init writes the caller that posts it
    expect(readPart({ name: "sign-off-comment", repo })).toStrictEqual({
      detail: "lists a pull request's drafts in one comment",
      next: ["npx --no -- okf init --workflows"],
      state: "missing",
    });
  });

  test("is outdated when its checkbox does nothing", () => {
    // Given - the checkbox on, with no sign-off caller to answer it
    repo.write(CHECK_PATH, renderCheck(PAIRED_CHECK_INPUTS));

    // When/Then - the row says so, as `--check` does
    expect(readPart({ name: "sign-off-comment", repo })).toStrictEqual({
      detail: expect.stringContaining("so the box does nothing") as unknown,
      next: [],
      state: "outdated",
    });
  });
});

describe("the GitHub sign-off part", () => {
  test("needs a GitHub App before its command", () => {
    // Given - a repo with no workflows

    // When/Then - the README comes first
    expect(readPart({ name: "github-sign-off", repo })).toStrictEqual({
      detail: "needs a GitHub App first",
      next: [
        `set the app up: ${SIGN_OFF_GUIDE}`,
        "npx --no -- okf init --sign-off-environment okf-sign-off",
      ],
      state: "missing",
    });
  });

  test.each([
    {
      description: "a caller okf init wrote",
      detail: "okf-sign-off-caller.yml; signers: jjloneman",
      write: () => {
        repo.write(SIGN_OFF_PATH, renderSignOff());
      },
    },
    {
      description: "a call by hand",
      detail: "ci.yml calls okf-sign-off.yml; signers: jjloneman",
      write: () => {
        writeCall("okf-sign-off.yml");
      },
    },
  ])("is in use through $description and a signer", ({ detail, write }) => {
    // Given - the workflow, and someone who may sign
    repo.write("package.json", SIGNER_CONFIG);
    write();

    // When/Then - both are named
    expect(readPart({ name: "github-sign-off", repo })).toStrictEqual({
      detail,
      next: [],
      state: "in-use",
    });
  });

  test("is outdated when no one may sign", () => {
    // Given - the workflow, and no signers
    repo.write(SIGN_OFF_PATH, renderSignOff());

    // When/Then - the step is the setting
    expect(readPart({ name: "github-sign-off", repo })).toStrictEqual({
      detail: "okf.signers in package.json lists no one, so no one can sign",
      next: [
        'add "signers": { "YOUR-LOGIN": "human:YOUR-NAME" } to okf in package.json',
      ],
      state: "outdated",
    });
  });

  test("names package.json when it holds no okf key yet", () => {
    // Given - the workflow, and a package.json with no settings
    repo.write(SIGN_OFF_PATH, renderSignOff());
    repo.write("package.json", "{}\n");

    // When/Then - the setting as package.json would spell it
    expect(readPart({ name: "github-sign-off", repo })).toMatchObject({
      detail: "okf.signers in package.json lists no one, so no one can sign",
    });
  });

  test("names okf.config.json when there's no package.json", () => {
    // Given - the workflow, and no config file of either kind
    repo.write(SIGN_OFF_PATH, renderSignOff());
    rmSync(path.join(repo.root, "package.json"));

    // When/Then - the setting as the new file would spell it
    expect(readPart({ name: "github-sign-off", repo })).toStrictEqual({
      detail: "signers in okf.config.json lists no one, so no one can sign",
      next: [
        'add "signers": { "YOUR-LOGIN": "human:YOUR-NAME" } to okf.config.json',
      ],
      state: "outdated",
    });
  });

  test("is outdated with a caller changed by hand", () => {
    // Given - a caller okf init would rewrite
    repo.write(SIGN_OFF_PATH, `${renderSignOff()}# mine\n`);

    // When/Then - okf init refreshes it
    expect(readPart({ name: "github-sign-off", repo })).toStrictEqual({
      detail: "okf-sign-off-caller.yml is out of date",
      next: ["npx --no -- okf init"],
      state: "outdated",
    });
  });
});
