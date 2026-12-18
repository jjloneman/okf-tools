/*
 * The display name `okf verify` suggests when it asks a signer for one, which
 * the signer confirms or edits; nothing here is written on its own.
 *
 * - The first of: the GitHub profile name of the account `gh` is signed in
 *   as, when that account is the signer's actor; the `author` or a
 *   `contributors` entry in `package.json` whose email is `git config
 *   user.email`; `git config user.name`; nothing.
 *
 * - Each source that fails, is missing, is slow or gives a name #504's rule
 *   refuses is skipped for the next, so the question always opens.
 */

import type { GhRun } from "./gh.ts";

import { normalizeActor } from "./actor.ts";
import { readConfigFiles } from "./config-files.ts";
import { checkDisplayName } from "./display-name-rule.ts";
import { readConfigValue } from "./git.ts";
import { isPlainObject, readArray } from "./json.ts";

/** The arguments that ask `gh` for the signed-in account and its name. */
const GH_USER_ARGS = [
  "api",
  "user",
  "--jq",
  String.raw`.login + "\t" + (.name // "")`,
] as const;

/**
 * How long `gh` may take, in milliseconds, before the suggestion moves on:
 * two seconds, so a slow or offline network never holds the question.
 */
const GH_TIMEOUT = 2000;

/** The kind an actor's id is a person's GitHub login under (OKF §7). */
const HUMAN_PREFIX = "human:";

/**
 * Suggest a display name for the signer, or an empty one when no source
 * gives a name `checkDisplayName` accepts.
 */
export async function suggestDisplayName(params: {
  /** The actor who signs. @example "human:TrazomGnagflow1756" */
  actor: string;

  /** Runs `gh`. @example `createGhRunner("/repo")` */
  gh: GhRun;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Promise<string> {
  const { actor, gh, repoRoot } = params;
  const email = readConfigValue({ key: "user.email", repoRoot });
  const names = [
    await readGitHubName({ actor, gh }),
    email === undefined ? undefined : readAuthorName({ email, repoRoot }),
    readConfigValue({ key: "user.name", repoRoot }),
  ];

  return (
    names
      .map((name) => name?.trim())
      .find(
        (name): name is string =>
          name !== undefined &&
          name !== "" &&
          checkDisplayName(name) === undefined
      ) ?? ""
  );
}

/**
 * Read the name of the `author` or `contributors` entry in `package.json`
 * whose email matches, ignoring case.
 *
 * @returns the name, or `undefined` when no entry matches or the file can't
 *   be read as JSON.
 */
function readAuthorName(params: {
  /** The signer's git email. @example `"mozart@example.com"` */
  email: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): string | undefined {
  const { email, repoRoot } = params;
  const { packageJson } = readConfigFiles(repoRoot);

  if (packageJson.kind !== "text") {
    return undefined;
  }

  let manifest: unknown;

  try {
    manifest = JSON.parse(packageJson.text);
  } catch {
    return undefined;
  }

  if (!isPlainObject(manifest)) {
    return undefined;
  }

  const wanted = email.trim().toLowerCase();

  return [manifest.author, ...readArray(manifest.contributors)]
    .map(readPerson)
    .find((person) => person.email?.trim().toLowerCase() === wanted)?.name;
}

/**
 * Read the GitHub profile name of the account `gh` is signed in as, when
 * that account is the actor's, with no prompt and a time limit.
 *
 * @returns the name, or `undefined` when `gh` fails, is slow, is signed in
 *   as someone else, or the profile has no name.
 */
async function readGitHubName(params: {
  /** The actor who signs. @example "human:TrazomGnagflow1756" */
  actor: string;

  /** Runs `gh`. @example `createGhRunner("/repo")` */
  gh: GhRun;
}): Promise<string | undefined> {
  const { actor, gh } = params;
  const user = await gh({ args: GH_USER_ARGS, timeout: GH_TIMEOUT });

  if (!user.isOk) {
    return undefined;
  }

  const [login = "", name] = user.value.trim().split("\t");
  const isSigner =
    normalizeActor(actor).toLowerCase() ===
    `${HUMAN_PREFIX}${login}`.toLowerCase();

  return isSigner ? name : undefined;
}

/**
 * Read a `package.json` person, in its string form, `"Name <email> (url)"`,
 * or its object form, `{ name, email }`.
 *
 * @returns the name and email, either `undefined` when it has none.
 */
function readPerson(value: unknown): {
  /** The person's email. @example `"mozart@example.com"` */
  email: string | undefined;

  /** The person's name. @example "Wolfgang Amadeus Mozart" */
  name: string | undefined;
} {
  if (typeof value === "string") {
    const nameEnd = value.search(/[<(]/u);
    const open = value.indexOf("<");
    const close = value.indexOf(">", open);

    return {
      email:
        open === -1 || close === -1 ? undefined : value.slice(open + 1, close),
      name: nameEnd === -1 ? value : value.slice(0, nameEnd),
    };
  }

  if (!isPlainObject(value)) {
    return { email: undefined, name: undefined };
  }

  const { email, name } = value;

  return {
    email: typeof email === "string" ? email : undefined,
    name: typeof name === "string" ? name : undefined,
  };
}
