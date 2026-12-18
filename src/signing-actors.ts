/*
 * Who signs for a repo: `okf.signers`, the GitHub logins whose sign-off from
 * a pull request counts, and every actor whose sign-off counts, for a
 * command that judges records by all of them rather than by the one who
 * runs it.
 *
 * - Each reader reads only `signers` and `verifiedBy`, so another setting on
 *   the default branch can't stop the signer check; `okf sign-off` reads
 *   the pull request's whole config, as `okf verify` does.
 */

import type { Outcome } from "./outcome.ts";

import { describeBadActor, isActor, normalizeActor } from "./actor.ts";
import { isPlainObject } from "./json.ts";
import {
  type ConfigFiles,
  type ConfigSource,
  describeSetting,
  readOkfBlock,
} from "./okf-block.ts";

/**
 * A GitHub user's login: letters, digits and single hyphens, with no hyphen
 * first or last, and an Enterprise Managed User's `_shortcode` suffix.
 */
const LOGIN = /^(?!-)(?!.*--)[\dA-Za-z-]{1,39}(?<!-)(?:_[\dA-Za-z]+)?$/u;

/** Say why `okf.signers` can't be read, naming it as its file spells it. */
export function describeBadSigners(source: ConfigSource | undefined): string {
  return `${describeSetting({ key: "signers", source })} must map each GitHub login, no two the same but for case, to the actor it signs as, such as \`{ "jjloneman": "human:jjloneman" }\`.`;
}

/**
 * Find the actor `okf.signers` maps a GitHub login to.
 *
 * - Logins match whatever their case, as GitHub's do.
 *
 * @returns the actor, composed (NFC), or `undefined` when the login isn't
 *   listed.
 */
export function findSigner(params: {
  /** The repo's config files. @example `{ configFile, packageJson }` */
  files: ConfigFiles;

  /** The GitHub login. @example "JJLoneman" */
  login: string;
}): Outcome<string | undefined> {
  const { files, login } = params;
  const read = readSigning(files);

  if (!read.isOk) {
    return read;
  }

  const key = login.toLowerCase();
  const actor = Object.entries(read.value.signers).find(
    ([listed]) => listed.toLowerCase() === key
  )?.[1];

  return {
    isOk: true,
    value: actor === undefined ? undefined : normalizeActor(actor),
  };
}

/** Whether a value is a GitHub login, as `okf.signers` takes one. */
export function isLogin(value: string): boolean {
  return LOGIN.test(value);
}

/**
 * Whether a parsed JSON value is `okf.signers`: an object whose every key is
 * a login, no two the same but for case, and whose every value is an actor.
 */
export function isSignerMap(value: unknown): value is Record<string, string> {
  if (!isPlainObject(value)) {
    return false;
  }

  const entries = Object.entries(value);
  const logins = new Set(entries.map(([login]) => login.toLowerCase()));

  return (
    logins.size === entries.length &&
    entries.every(
      ([login, actor]) =>
        isLogin(login) && typeof actor === "string" && isActor(actor)
    )
  );
}

/** List the GitHub logins `okf.signers` names, sorted; none when unset. */
export function listSigners(files: ConfigFiles): Outcome<string[]> {
  const read = readSigning(files);

  return read.isOk
    ? { isOk: true, value: Object.keys(read.value.signers).sort() }
    : read;
}

/**
 * List every actor whose sign-off counts for the repo: `okf.verifiedBy`,
 * then each actor `okf.signers` maps a login to, each once, composed (NFC);
 * none when the config names no one.
 */
export function listSigningActors(files: ConfigFiles): Outcome<string[]> {
  const read = readSigning(files);

  if (!read.isOk) {
    return read;
  }

  const { signers, verifiedBy } = read.value;
  const actors = [
    ...(typeof verifiedBy === "string" ? [verifiedBy] : []),
    ...Object.values(signers),
  ];
  const bad = actors.find((actor) => !isActor(actor));

  return bad === undefined
    ? { isOk: true, value: [...new Set(actors.map(normalizeActor))] }
    : { isOk: false, reason: describeBadActor(bad) };
}

/**
 * Read who signs, `okf.signers` checked and `okf.verifiedBy` as it is, or
 * why `okf.signers` can't be read.
 */
function readSigning(files: ConfigFiles): Outcome<{
  /** The map, empty when missing. @example `{ jjloneman: "human:jj" }` */
  signers: Readonly<Record<string, string>>;

  /** The value, unchecked. @example "human:jjloneman" */
  verifiedBy: unknown;
}> {
  const read = readOkfBlock(files);

  if (!read.isOk) {
    return read;
  }

  const { signers = {}, verifiedBy } = read.value.block ?? {};

  return isSignerMap(signers)
    ? { isOk: true, value: { signers, verifiedBy } }
    : { isOk: false, reason: describeBadSigners(read.value.source) };
}
