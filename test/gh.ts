/*
 * A stand-in for `gh`, for the tests of `okf leave-draft`, so no test reaches
 * GitHub, even on a CI runner signed in to it.
 *
 * - Each kind of call answers from the scene a test gives; a call the scene
 *   doesn't answer fails the test.
 */

import type { GhRun } from "../src/gh.ts";
import type { Outcome } from "../src/outcome.ts";

import { MARKER } from "../src/sign-off-comment-text.ts";
import { formatDraftLine } from "../src/sign-off-lines.ts";
import { bodyOf, HEAD, HEAD_LINE } from "./sign-off-lines.ts";

/** One call the stand-in took. */
export type GhCall = {
  /** The arguments after `gh`. @example ["pr", "view", "147"] */
  args: readonly string[];

  /** What was written to its stdin. @example `'{"body":"x"}'` */
  input: string | undefined;
};

/** What each kind of `gh` call answers; one left out fails the test. */
export type GhScene = {
  /** `gh api --paginate …/comments`. @example `ok(commentsOf([]))` */
  comments?: Outcome<string>;

  /** `gh api user`. @example `ok("jj\n")` */
  login?: Outcome<string>;

  /** `gh pr list --head …`. @example `ok("147\n")` */
  open?: Outcome<string>;

  /** `gh api --method POST …`. @example `ok("https://…#issuecomment-1\n")` */
  post?: Outcome<string>;

  /**
   * `gh pr view`, each call taking the next answer, the last repeating.
   *
   * @example `[ok(viewOf({}))]`
   */
  views?: readonly Outcome<string>[];
};

/** The fabricated pull request's URL. */
export const PULL_URL = "https://github.com/acme/kb/pull/147";

/** The line for `kb/a.md`, a draft no one has left, as of `HEAD`. */
export const OPEN_LINE: string = formatDraftLine({
  blob: "aaaa",
  commit: HEAD,
  path: "kb/a.md",
});

/** A sign-off comment listing `kb/a.md`, as of `HEAD`. */
export const SIGN_OFF_BODY: string = signOffBodyOf([OPEN_LINE, HEAD_LINE]);

/** `gh api --paginate --jq`'s answer: one comment per line. */
export function commentsOf(
  comments: readonly {
    /** Its text. @example SIGN_OFF_BODY */
    body: string;

    /** Who posted it. @example "github-actions[bot]" */
    login: null | string;
  }[]
): string {
  return comments
    .map(({ body, login }, index) =>
      JSON.stringify({ body, id: index + 1, login, nodeId: `IC_${index}` })
    )
    .join("\n")
    .concat("\n");
}

/** A failed call, with gh's message. */
export function failed(reason: string): Outcome<string> {
  return { isOk: false, reason };
}

/** A `gh` that answers from a scene, and the calls it took. */
export function fakeGh(scene: GhScene): {
  /** The calls, in order. @example [] */
  calls: GhCall[];

  /** The stand-in. @example `fakeGh({}).gh` */
  gh: GhRun;
} {
  const calls: GhCall[] = [];
  let viewed = 0;

  const answer = (args: readonly string[]): Outcome<string> | undefined => {
    if (args[0] === "pr") {
      if (args[1] === "list") {
        return scene.open;
      }

      const views = scene.views ?? [];
      const view = views[Math.min(viewed, views.length - 1)];

      viewed += 1;

      return view;
    }

    if (args.includes("user")) {
      return scene.login;
    }

    return args.includes("POST") ? scene.post : scene.comments;
  };

  const gh: GhRun = ({ args, input }) => {
    calls.push({ args, input });

    const answered = answer(args);

    if (answered === undefined) {
      throw new Error(`The scene has no answer for gh ${args.join(" ")}.`);
    }

    return Promise.resolve(answered);
  };

  return { calls, gh };
}

/** A call that printed the text given. */
export function ok(value: string): Outcome<string> {
  return { isOk: true, value };
}

/** A sign-off comment's text of the given lines, ending in its marker. */
export function signOffBodyOf(lines: readonly string[]): string {
  return `${bodyOf(lines)}\n\n${MARKER}`;
}

/** `gh pr view --json`'s answer for a pull request. */
export function viewOf(
  params: {
    /** Its head. @example HEAD */
    headRefOid?: string;

    /** Whether it comes from a fork. @example false */
    isCrossRepository?: boolean;

    /** Its state. @example "OPEN" */
    state?: string;

    /** Its URL. @example PULL_URL */
    url?: string;
  } = {}
): string {
  return JSON.stringify({
    headRefOid: HEAD,
    isCrossRepository: false,
    number: 147,
    state: "OPEN",
    url: PULL_URL,
    ...params,
  });
}
