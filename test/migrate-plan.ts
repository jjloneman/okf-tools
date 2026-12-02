/*
 * A fabricated bundle and the planners over it, for the tests of the plan
 * `okf migrate` makes, imported as `#test/migrate-plan`.
 */
import type {
  BundlePlan,
  MigrateNote,
  PlannedFile,
} from "../src/migrate-plan.ts";

import { planBundle } from "../src/migrate-plan.ts";

/**
 * Why frontmatter with an anchor or alias is refused, written out rather
 * than imported, so a change to the wording a person reads fails a test.
 */
export const ANCHORS_MESSAGE =
  "uses YAML anchors or aliases, which okf migrate doesn't edit, since a change would reach every alias; edit it by hand";

/** The fabricated bundle's folder, from the repo root. */
export const BUNDLE = "docs/kb";

/** The bundle's root index.md's path, from the repo root. */
export const INDEX_PATH = "docs/kb/index.md";

/** A v0.2 root index.md that already has a title and a description. */
export const INDEX = `---
okf_version: "0.2"
title: Knowledge
description: What we know.
---

# Knowledge
`;

/** That index once migrated. */
export const MIGRATED_INDEX: string = INDEX.replace('"0.2"', '"0.3"');

/** The record the record tests plan, in a folder below the bundle root. */
export const RECORD_PATH = "docs/kb/guides/b.md";

/** The files the fabricated bundle holds, from the repo root. */
export const FILES: readonly string[] = [
  "docs/kb/a.md",
  "docs/kb/guides/b.md",
  "docs/kb/guides/c.md",
  "docs/kb/notes/it's.md",
  "docs/kb/notes/my c.md",
  "docs/kb/notes/d.md",
];

/**
 * Whether a path names one of the files, or a folder holding one, with or
 * without a trailing slash, as `existsSync` reads it.
 */
export function existsIn(
  files: readonly string[]
): (filePath: string) => boolean {
  return (filePath) => {
    const folder = filePath.replace(/\/$/u, "");

    return files.some(
      (file) => file === filePath || file.startsWith(`${folder}/`)
    );
  };
}

/** Plan only the fabricated bundle's index, with no records. */
export function planIndex(indexText: string | undefined): BundlePlan {
  return planBundle({
    bundleDir: BUNDLE,
    doesExist: existsIn(FILES),
    indexText,
    records: [],
  });
}

/** Plan one record at `RECORD_PATH`, and read what it became. */
export function planRecord(params: {
  /**
   * More files on disk than `FILES`, from the repo root.
   *
   * @example `["docs/kb/c.md"]`
   */
  extraFiles?: readonly string[];

  /**
   * The record's text.
   *
   * @example `"---\nresource: a.md\n---\n"`
   */
  text: string;
}): {
  /**
   * The record's text after the plan, or `undefined` when unchanged.
   *
   * @example `"---\n---\n"`
   */
  after: string | undefined;

  /** The notes the plan raised. @example [] */
  notes: MigrateNote[];

  /** The whole plan for the bundle. @example `{ changes: [], … }` */
  plan: BundlePlan;
} {
  const { extraFiles, text } = params;
  const plan = planRecords({
    extraFiles,
    records: [{ filePath: RECORD_PATH, text }],
  });

  return {
    after: plan.changes.find((change) => change.filePath === RECORD_PATH)
      ?.after,
    notes: plan.notes,
    plan,
  };
}

/** Plan the fabricated bundle with the given records and v0.2 index. */
export function planRecords(params: {
  /**
   * More files on disk than `FILES`, from the repo root.
   *
   * @example `["docs/kb/c.md"]`
   */
  extraFiles?: readonly string[] | undefined;

  /**
   * The records to plan.
   *
   * @example `[{ filePath: "docs/kb/guides/b.md", text: "---\n…" }]`
   */
  records: readonly PlannedFile[];
}): BundlePlan {
  const { extraFiles = [], records } = params;

  return planBundle({
    bundleDir: BUNDLE,
    doesExist: existsIn([...FILES, ...extraFiles]),
    indexText: INDEX,
    records,
  });
}

/** A note about the record at `RECORD_PATH`. */
export function recordNote(
  level: MigrateNote["level"]
): (message: string) => MigrateNote {
  return (message) => ({ filePath: RECORD_PATH, level, message });
}

/** A record with the given frontmatter lines and body. */
export function recordText(params: {
  /**
   * The body after the frontmatter.
   *
   * @example `"\n[A](a.md)\n"`
   */
  body?: string | undefined;

  /**
   * The frontmatter lines.
   *
   * @example `["type: Decision"]`
   */
  frontmatter: readonly string[];
}): string {
  const { body = "", frontmatter } = params;

  return `---\n${frontmatter.join("\n")}\n---\n${body}`;
}
