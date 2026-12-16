/*
 * Every actor whose sign-off counts for a repo, for a command that judges
 * its records by all of them rather than by the one who runs it.
 */

import type { Outcome } from "./outcome.ts";

import { describeBadActor, isActor, normalizeActor } from "./actor.ts";
import { readSigning } from "./config.ts";

/**
 * List every actor whose sign-off counts for the repo: `okf.verifiedBy`,
 * then each actor `okf.signers` maps a login to, each once, composed (NFC);
 * none when the config names no one.
 */
export function listSigningActors(
  packageJsonText: string | undefined
): Outcome<string[]> {
  const read = readSigning(packageJsonText);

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
