/*
 * The question an interactive `okf verify` asks a signer whose actor
 * `okf.displayNames` has no key for: the name to show beside them, saved to
 * the config in the same commit as the records.
 *
 * - It asks once: an empty answer saves `null`, username only, which is a
 *   decision too, so neither answer is asked for again.
 *
 * - A config it couldn't save into, one git won't stage included, means no
 *   question, since it would come back at every sign-off: the run warns and
 *   signs with no name.
 *
 * - A config with other uncommitted changes is never committed: the answer
 *   goes into this sign-off only, with a line saying to save it with
 *   `okf config`.
 */

import { isCancel, log, text } from "@clack/prompts";

import type { GhRun } from "./gh.ts";
import type { RecordEdit } from "./records.ts";
import type { RunContext } from "./run-context.ts";

import { normalizeActor } from "./actor.ts";
import {
  type HeldConfig,
  readHeldConfig,
  setDisplayNameEntry,
} from "./config-command.ts";
import { writeHeldSettings } from "./config-write.ts";
import { checkDisplayName } from "./display-name-rule.ts";
import { suggestDisplayName } from "./display-name-suggest.ts";
import { describeSigner } from "./display-names.ts";
import { readStatusPaths } from "./git-paths.ts";
import { checkCommittable } from "./git.ts";
import { quoteForShell } from "./merge-config.ts";
import { describeSetting } from "./okf-block.ts";
import { findLinkedPath } from "./repo-paths.ts";

/** The name a sign-off writes, and the config edit that saves it. */
export type DisplayNameChoice = {
  /**
   * The config's edit that saves the answer, for the commit; none when
   * nothing was asked or the config can't take it now.
   *
   * @example `{ filePath: "okf.config.json", originalText: "{}", text: "…" }`
   */
  configEdit: RecordEdit | undefined;

  /**
   * The line the commit message adds for the config's edit; none without
   * one.
   *
   * @example "- Show human:a (A) in `displayNames` in okf.config.json"
   */
  messageLine: string | undefined;

  /**
   * The display name the sign-off writes beside the actor; none for
   * username only.
   *
   * @example "Wolfgang Amadeus Mozart"
   */
  name: string | undefined;
};

/** What the question reads from the run. */
type QuestionContext = Pick<
  RunContext,
  | "displayName"
  | "repoRoot"
  | "shouldAskDisplayName"
  | "shouldCommit"
  | "verifiedBy"
>;

/**
 * Ask the signer for the display name to sign with, when the config has no
 * key for them, and plan saving the answer.
 *
 * @returns the name and its config edit, or `undefined` when the signer
 *   cancels.
 */
export async function chooseDisplayName(params: {
  /** The run's settings. @example `{ shouldAskDisplayName: true, … }` */
  context: QuestionContext;

  /** Runs `gh`, for the suggested name. @example `createGhRunner("/repo")` */
  gh: GhRun;
}): Promise<DisplayNameChoice | undefined> {
  const { context, gh } = params;
  const { repoRoot, shouldAskDisplayName, verifiedBy } = context;
  const unasked = {
    configEdit: undefined,
    messageLine: undefined,
    name: context.displayName,
  };

  if (shouldAskDisplayName !== true) {
    return unasked;
  }

  const held = readSavableConfig(context);

  if (!held.isOk) {
    log.warn(
      `Not asking for a display name, since it couldn't be saved: ${held.reason}`
    );

    return unasked;
  }

  const { config, isDirty } = held;
  const setting = describeSetting({
    key: "displayNames",
    source: config.source,
  });
  const answer = await text({
    initialValue: await suggestDisplayName({ actor: verifiedBy, gh, repoRoot }),
    message: `Your display name, shown beside ${verifiedBy} in the records you verify and saved to ${setting}. Leave it empty to show ${verifiedBy} only.`,
    validate: (value) => describeBadName(value?.trim() ?? ""),
  });

  if (isCancel(answer)) {
    return undefined;
  }

  const trimmed = answer.trim();
  const value = trimmed === "" ? null : trimmed.normalize("NFC");
  const name = value ?? undefined;

  const key = normalizeActor(verifiedBy);

  if (isDirty) {
    log.warn(
      `${config.source} has other uncommitted changes, so the name isn't saved. To save it, run okf config displayNames set ${value === null ? "--none" : quoteForShell(value)} --actor ${quoteForShell(key)}`
    );

    return { configEdit: undefined, messageLine: undefined, name };
  }

  const newText = writeHeldSettings({
    changes: {
      displayNames: Object.fromEntries(
        setDisplayNameEntry({ block: config.block, key, value })
      ),
    },
    current: config.block,
    source: config.source,
    text: config.text,
  });

  return newText === undefined
    ? { configEdit: undefined, messageLine: undefined, name }
    : {
        configEdit: {
          filePath: config.source,
          originalText: config.text,
          text: newText,
        },
        messageLine: `- Show ${value === null ? `${key} by username only` : describeSigner({ by: key, displayName: value })} in ${setting}`,
        name,
      };
}

/**
 * Say why an answer can't be a display name, for the question to show; an
 * empty answer, for username only, is fine.
 */
function describeBadName(value: string): string | undefined {
  const reason = value === "" ? undefined : checkDisplayName(value);

  return reason === undefined
    ? undefined
    : `A display name can't do that: it ${reason}.`;
}

/**
 * Read the config the answer is saved to, and whether a commit can take it:
 * git would stage it, and it has no other uncommitted changes.
 *
 * - A run that doesn't commit asks git nothing, since it writes the config
 *   beside the records and commits neither.
 *
 * @returns the config, and whether it has other uncommitted changes, or why
 *   it can't be saved into.
 */
function readSavableConfig(
  context: Pick<QuestionContext, "repoRoot" | "shouldCommit">
):
  | {
      /**
       * The config, as read for an edit.
       *
       * @example `{ source: "okf.config.json", … }`
       */
      config: HeldConfig;

      /** Whether it has other uncommitted changes. @example false */
      isDirty: boolean;

      /** It can be read for an edit. @example true */
      isOk: true;
    }
  | {
      /** It can't be saved into. @example false */
      isOk: false;

      /** Why not. @example "git won't stage okf.config.json." */
      reason: string;
    } {
  const { repoRoot, shouldCommit } = context;
  const held = readHeldConfig(repoRoot);

  if (!held.isOk) {
    return held;
  }

  const config = held.value;
  const linkedPath = findLinkedPath({ filePath: config.source, repoRoot });

  // The records' writer never writes through a symlink, so neither does this.
  if (linkedPath !== undefined) {
    return {
      isOk: false,
      reason: `${config.source} is a symlink to ${linkedPath}, which okf verify doesn't write through.`,
    };
  }

  if (!shouldCommit) {
    return { config, isDirty: false, isOk: true };
  }

  const status = readStatusPaths({ pathspecs: [config.source], repoRoot });

  if (!status.isOk) {
    return status;
  }

  if (status.value.length > 0) {
    return { config, isDirty: true, isOk: true };
  }

  const committable = checkCommittable({
    filePaths: [config.source],
    repoRoot,
  });

  return committable.isOk
    ? { config, isDirty: false, isOk: true }
    : committable;
}
