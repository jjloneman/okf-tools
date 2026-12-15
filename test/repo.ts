/*
 * Scratch git repos for the tests that run real git.
 *
 * - Each repo has its own identity and no hooks or signing, so a test never
 *   depends on the machine's git config.
 *
 * - The path is resolved through symlinks (macOS's `/var` is `/private/var`),
 *   so it matches what `git rev-parse --show-toplevel` prints.
 */

import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach } from "vitest";

import type { Outcome } from "../src/outcome.ts";

export {
  concept,
  draftRecord,
  record,
  REFUSAL_REASON,
  refusedRecord,
  VERIFIED_BY,
  verifiedRecord,
} from "./records.ts";

/** Which other spellings of a name a disk resolves to the same file. */
export type DiskSpelling = {
  /**
   * Whether a name in another case names the same file, as on macOS and
   * Windows by default.
   *
   * @example true
   */
  isCaseInsensitive: boolean;

  /**
   * Whether a name in another Unicode form (NFC or NFD) names the same
   * file, as on macOS.
   *
   * @example true
   */
  isNormalizationInsensitive: boolean;
};

/** A pre-commit hook that prints `output` and fails, after running `script`. */
export type FailingHook = {
  /**
   * What the hook prints before failing.
   *
   * @example "lint found 1 problem"
   */
  output: string;

  /**
   * Shell commands to run first, such as breaking the repo for what follows.
   *
   * @example `"echo broken > .git/HEAD"`
   */
  script?: string;
};

/** A record whose frontmatter block is almost right, and why it isn't. */
export type NearMiss = {
  /**
   * What is wrong with it, for the test's name.
   *
   * @example "no closing fence"
   */
  description: string;

  /**
   * Why `findFrontmatterProblem` says it can't be read.
   *
   * @example "the frontmatter has no closing `---` line"
   */
  problem: string;

  /**
   * The record's text.
   *
   * @example `"---\ntype: Decision\n\n# Title\n"`
   */
  text: string;
};

/** A scratch repo and the helpers a test drives it with. */
export type TestRepo = {
  /** Commit every change with the given message. */
  commitAll: (message: string) => void;

  /** Run git in the repo. */
  git: (...args: string[]) => string;

  /** Install a hook that fails, so the next commit is rejected. */
  installFailingHook: (hook: FailingHook) => void;

  /** Read a file, relative to the repo root. */
  read: (filePath: string) => string;

  /** Delete the repo. */
  remove: () => void;

  /**
   * The repo's root directory.
   *
   * @example "/private/var/folders/xy/okf-tools-abc123"
   */
  root: string;

  /** Write a file, relative to the repo root, creating its directories. */
  write: (filePath: string, text: string) => void;
};

/** The `package.json` a test repo holds when none is given: no `okf` block. */
export const EMPTY_PACKAGE_JSON = "{}\n";

/** Why a block whose lines end in lone carriage returns can't be read. */
const LONE_CR_PROBLEM =
  "a line in the frontmatter or its fences ends in a lone carriage return; only LF and CRLF line breaks are read";

/**
 * Records whose frontmatter block is almost right, each with the problem
 * reported for it.
 */
export const NEAR_MISSES: readonly NearMiss[] = [
  {
    description: "no closing fence",
    problem: "the frontmatter has no closing `---` line",
    text: "---\ntype: Decision\nstatus: draft\n\n# Title\n",
  },
  {
    description: "a byte order mark and no closing fence",
    problem: "the frontmatter has no closing `---` line",
    text: "\uFEFF---\ntype: Decision\nstatus: draft\n",
  },
  {
    description: "a space after the opening fence",
    problem: 'the opening fence must be `---` alone on its line, not "--- "',
    text: "--- \ntype: Decision\nstatus: draft\n---\n\n# Title\n",
  },
  {
    description: "a Markdown rule for a first line",
    problem: 'the opening fence must be `---` alone on its line, not "----"',
    text: "----\n\n# Title\n",
  },
  {
    description: "a space after the closing fence",
    problem: 'the closing fence must be `---` alone on its line, not "--- "',
    text: "---\ntype: Decision\nstatus: draft\n--- \n\n# Title\n",
  },
  {
    description: "a tab after a CRLF closing fence",
    problem: 'the closing fence must be `---` alone on its line, not "---\\t"',
    text: "---\r\ntype: Decision\r\nstatus: draft\r\n---\t\r\n\r\n# Title\r\n",
  },
  {
    description: "a blank line before the opening fence",
    problem:
      "the opening `---` must be the first line, with no blank line before it",
    text: "\n---\ntype: Decision\nstatus: draft\n---\n\n# Title\n",
  },
  {
    description: "a `...` closing fence",
    problem:
      "the frontmatter has no closing `---` line; a `...` line can't close it",
    text: "---\ntype: Decision\nstatus: draft\n...\n\n# Title\n",
  },
  {
    description: "lone carriage returns for line breaks",
    problem: LONE_CR_PROBLEM,
    text: "---\rtype: Decision\rstatus: draft\r---\r\r# Title\r",
  },
  {
    description: "a lone carriage return before the closing fence",
    problem: LONE_CR_PROBLEM,
    text: "---\ntype: Decision\r---\n\n# Title\n",
  },
  {
    description: "an indented opening fence",
    problem: 'the opening fence must be `---` alone on its line, not "  ---"',
    text: "  ---\ntype: Decision\nstatus: draft\n---\n\n# Title\n",
  },
  {
    description: "an indented closing fence",
    problem: 'the closing fence must be `---` alone on its line, not "  ---"',
    text: "---\ntype: Decision\nstatus: draft\n  ---\n\n# Title\n",
  },
];

/**
 * Whether the tests run as root, who can write a read-only file and list a
 * folder no one may read, so a test of such a failure skips for it.
 */
export const isRoot: boolean = process.getuid?.() === 0;

/** The `okf` entry, which git runs as the merge driver in the git tests. */
export const OKF_BIN: string = fileURLToPath(
  new URL("../src/okf-bin.ts", import.meta.url)
);

/**
 * Which other spellings of a name the scratch disk resolves to the same file,
 * probed once, so a test of one can skip on a disk that doesn't.
 */
export const DISK_SPELLING: DiskSpelling = probeDiskSpelling();

/**
 * Create a repo on `main` with one commit holding a `package.json`.
 *
 * - `packageJson` is written as given, so a test can pass invalid JSON.
 */
export function createTestRepo(
  packageJson: string = EMPTY_PACKAGE_JSON
): TestRepo {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "okf-tools-")));

  const git = (...args: string[]): string =>
    execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });

  const write = (filePath: string, text: string): void => {
    const absolutePath = path.join(root, filePath);
    mkdirSync(path.dirname(absolutePath), { recursive: true });
    writeFileSync(absolutePath, text);
  };

  const commitAll = (message: string): void => {
    git("add", "--all");
    git("commit", "--quiet", "-m", message);
  };

  git("init", "--quiet", "--initial-branch", "main");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  git("config", "commit.gpgsign", "false");
  git("config", "core.hooksPath", ".git/hooks");
  write("package.json", packageJson);
  commitAll("initial");

  return {
    commitAll,
    git,
    installFailingHook: ({ output, script = "" }) => {
      const hookPath = path.join(root, ".git/hooks/pre-commit");

      write(
        ".git/hooks/pre-commit",
        `#!/bin/sh\n${script}\necho "${output}"\nexit 1\n`
      );

      chmodSync(hookPath, 0o755);
    },
    read: (filePath) => readFileSync(path.join(root, filePath), "utf8"),
    remove: () => {
      rmSync(root, { force: true, recursive: true });
    },
    root,
    write,
  };
}

/** A git config value in the repo, or `undefined` when it isn't set. */
export function readGitConfig(params: {
  /** The config key. @example "merge.okf.driver" */
  key: string;

  /** The repo to read it in. @example `useTestRepo().repo` */
  repo: TestRepo;
}): string | undefined {
  const { key, repo } = params;

  try {
    return repo.git("config", "--get", key).trim();
  } catch {
    return undefined;
  }
}

/** The value of an outcome a test expects to succeed. */
export function unwrap<T>(outcome: Outcome<T>): T {
  if (!outcome.isOk) {
    throw new Error(outcome.reason);
  }

  return outcome.value;
}

/**
 * Give each test in the calling file a fresh scratch repo, removed after it.
 *
 * - Call it at the top level of a test file as
 *   `const { repo } = useTestRepo()`; that repo forwards each call to the
 *   current test's, so tests keep writing `repo.write(…)`.
 *
 * - Its own `beforeEach` runs before any the file registers later, so those
 *   can already fill the repo.
 *
 * @param packageJson - Each repo's `package.json`, `{}` when left out.
 */
export function useTestRepo(packageJson?: string): {
  /** The current test's scratch repo. @example `createTestRepo()` */
  repo: TestRepo;
} {
  let current: TestRepo | undefined;

  beforeEach(() => {
    current = createTestRepo(packageJson);
  });

  afterEach(() => {
    current?.remove();
    current = undefined;
  });

  const readCurrent = (): TestRepo => {
    if (current === undefined) {
      throw new Error("useTestRepo's repo exists only while a test runs.");
    }

    return current;
  };

  const repo: TestRepo = {
    commitAll: (message) => {
      readCurrent().commitAll(message);
    },
    git: (...args) => readCurrent().git(...args),
    installFailingHook: (hook) => {
      readCurrent().installFailingHook(hook);
    },
    read: (filePath) => readCurrent().read(filePath),
    remove: () => {
      readCurrent().remove();
    },
    get root() {
      return readCurrent().root;
    },
    write: (filePath, text) => {
      readCurrent().write(filePath, text);
    },
  };

  return { repo };
}

/** Probe a scratch folder for the spellings its disk resolves to one file. */
function probeDiskSpelling(): DiskSpelling {
  const dir = mkdtempSync(path.join(tmpdir(), "okf-disk-"));

  try {
    writeFileSync(path.join(dir, "probe"), "");
    writeFileSync(path.join(dir, "caf\u00e9"), "");

    return {
      isCaseInsensitive: existsSync(path.join(dir, "PROBE")),
      isNormalizationInsensitive: existsSync(path.join(dir, "cafe\u0301")),
    };
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
}
