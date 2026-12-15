/*
 * Whether the footnote edits in a record's body only follow its sources to
 * the files that hold the same code now, which is link repair under OKF v0.3
 * §5.2, since a footnote's label is the join key into `sources` (§5.1).
 *
 * - A source is followed only where `T007` and `T008` already say the code
 *   is the same: to the path git renamed its file to, or to a module a split
 *   moved its declarations to, as `UnseenCommits` holds them.
 *
 * - A label follows its source only when every claim that used it uses the
 *   new one, since nothing says which of a shared label's claims moved.
 *
 * - A definition follows its source only by its path: every other word must
 *   stay.
 *
 * - Each edit that follows a source is undone, then the bodies are compared
 *   as `isTrivialEdit` compares any two, so whatever isn't explained still
 *   counts as a change.
 *
 * - `okf check --fix` rewrites a renamed source's definition by the same
 *   rule, so what it writes always passes.
 */

import type { UnseenCommits } from "./check-file.ts";
import type { ParsedFile } from "./spec-readers.ts";

import { type CitedSource, readSourcesById } from "./cited-sources.ts";
import {
  type FootnoteDefinition,
  readFootnoteBlocks,
} from "./footnote-blocks.ts";
import { applyEdits, type TextEdit } from "./frontmatter/text-edit.ts";
import { toPathKey } from "./git.ts";
import { findBodyStart } from "./markdown.ts";
import {
  findPaths,
  listSpellings,
  rewritePaths,
  type SourceRename,
  type Spelling,
} from "./path-spellings.ts";
import { isTrivialEdit } from "./trivial-edit.ts";

/** A version of a record, as its footnotes are compared. */
export type FootnoteVersion = {
  /** Its body, with LF line breaks. @example `"Kept.[^a]\n"` */
  body: string;

  /** Its frontmatter, as read. @example `readParsed(file)` */
  parsed: ParsedFile;
};

/** A version's footnotes, with the source each label joins. */
type Footnotes = {
  /** Its body. @example `"Kept.[^a]\n"` */
  body: string;

  /**
   * Its definitions by label, but for a label defined twice.
   *
   * @example `new Map([["a", { end: 42, isWhole: true, … }]])`
   */
  definitions: ReadonlyMap<string, FootnoteDefinition>;

  /** Its references, in order. @example `[{ label: "a", start: 12 }]` */
  references: ReturnType<typeof readFootnoteBlocks>["references"];

  /**
   * Its cited sources by `id`.
   *
   * @example `new Map([["a", { path: "src/a.ts", … }]])`
   */
  sources: ReadonlyMap<string, CitedSource>;
};

/** Lists the paths a path's code was at when the record last read it. */
type OriginLister = (filePath: string) => readonly string[];

/**
 * Rewrite the old path in the definition of each renamed source's footnote,
 * wherever it names the path whole, as its `title` is rewritten.
 *
 * - A definition is never a reason to refuse: one that doesn't name the path,
 *   or whose label is defined twice or joins two entries, is left as it is.
 */
export function citeRenamedFootnotes(params: {
  /** The record's frontmatter before the fix. @example `readParsed(file)` */
  parsed: ParsedFile;

  /**
   * Each `resource` to rename, as written, with where its file went.
   *
   * @example `new Map([["../src/a.ts", { path: "src/a.ts", renamedTo: "src/b.ts", resource: "../src/b.ts" }]])`
   */
  renames: ReadonlyMap<string, SourceRename>;

  /** The record's text. @example `"---\n…\n---\n\n[^a]: src/a.ts\n"` */
  text: string;
}): string {
  const { parsed, renames, text } = params;
  const bodyStart = findBodyStart(text);
  const body = text.slice(bodyStart);
  const sources = readSourcesById(parsed);
  const edits: TextEdit[] = [];

  for (const [label, { end, textStart }] of indexDefinitions(
    readFootnoteBlocks(body).definitions
  )) {
    const resource = sources.get(label)?.resource ?? "";
    const renamed = renames.get(resource);

    if (renamed !== undefined) {
      edits.push(
        ...findPaths({
          spellings: listSpellings({ renamed, resource }),
          text: body.slice(textStart, end),
        }).map((match) => ({
          end: textStart + match.end,
          start: textStart + match.start,
          text: match.to,
        }))
      );
    }
  }

  return `${text.slice(0, bodyStart)}${applyEdits({ edits, text: body })}`;
}

/**
 * Say whether a body differs from its earlier version only by trivial edits
 * and by footnotes that follow their sources, as this module's header says.
 */
export function isFootnoteFollow(params: {
  /** The record now. @example `{ body: "Kept.[^b]\n", parsed }` */
  after: FootnoteVersion;

  /** The record as it was signed off. @example `{ body, parsed }` */
  before: FootnoteVersion;

  /**
   * The record's unseen commits, which say where its sources' code went.
   *
   * @example `{ renamedPaths, splitOrigins, … }`
   */
  commits: UnseenCommits;
}): boolean {
  const { commits } = params;
  const after = readFootnotes(params.after);
  const before = readFootnotes(params.before);
  const listOrigins: OriginLister = (filePath) => {
    const key = toPathKey(filePath);

    return [
      ...[...commits.renamedPaths]
        .filter(([, to]) => toPathKey(to) === key)
        .map(([from]) => from),
      ...(commits.splitOrigins.get(key) ?? []),
    ];
  };
  const paired = pairLabels({ after, before, listOrigins });

  if (paired === undefined) {
    return false;
  }

  const { labels, undone } = paired;
  const definitions = undoDefinitions({ after, before, labels, listOrigins });

  return isTrivialEdit({
    after: applyEdits({
      edits: [...undone, ...definitions.after],
      text: after.body,
    }),
    before: applyEdits({ edits: definitions.before, text: before.body }),
  });
}

/** Index a body's definitions by label, leaving out one defined twice. */
function indexDefinitions(
  definitions: readonly FootnoteDefinition[]
): Map<string, FootnoteDefinition> {
  const labels = definitions.map(({ label }) => label);

  return new Map(
    definitions
      .filter(
        ({ label }) => labels.indexOf(label) === labels.lastIndexOf(label)
      )
      .map((definition) => [definition.label, definition])
  );
}

/** Say whether a source's code is now where another source cites it. */
function isFollowed(params: {
  /** The source it was cited by. @example `{ path: "src/a.ts", … }` */
  from: CitedSource | undefined;

  /** Lists where a path's code was. @example `() => ["src/a.ts"]` */
  listOrigins: OriginLister;

  /** The source it's cited by now. @example `{ path: "src/b.ts", … }` */
  to: CitedSource | undefined;
}): boolean {
  const { from, listOrigins, to } = params;

  return (
    from !== undefined &&
    to !== undefined &&
    listOrigins(to.path).some(
      (origin) => toPathKey(origin) === toPathKey(from.path)
    )
  );
}

/**
 * Say whether a definition's text is an earlier one's, trivial edits aside,
 * once the path its source follows is rewritten.
 */
function isSameDefinition(params: {
  /** The text now. @example " src/b.ts" */
  after: string;

  /** The earlier text. @example " src/a.ts" */
  before: string;

  /** The paths rewritten in it. @example `[["src/a.ts", "src/b.ts"]]` */
  spellings: readonly Spelling[];
}): boolean {
  const { after, before, spellings } = params;

  return isTrivialEdit({
    after,
    before: rewritePaths({ spellings, text: before }),
  });
}

/**
 * List the spellings of an old path a definition may have rewritten: its
 * source's own, when the new source follows it, or, for a source already
 * cited where it is now, each path its code was at.
 */
function listFollowed(params: {
  /** The source the label joined. @example `{ path: "src/a.ts", … }` */
  from: CitedSource | undefined;

  /** Lists where a path's code was. @example `() => ["src/a.ts"]` */
  listOrigins: OriginLister;

  /** The source it joins now. @example `{ path: "src/b.ts", … }` */
  to: CitedSource | undefined;
}): Spelling[] {
  const { from, listOrigins, to } = params;

  if (from === undefined || to === undefined) {
    return [];
  }

  if (toPathKey(from.path) === toPathKey(to.path)) {
    return listOrigins(to.path).flatMap((origin) =>
      listSpellings({
        renamed: { path: origin, renamedTo: to.path, resource: to.path },
        resource: origin,
      })
    );
  }

  return isFollowed({ from, listOrigins, to })
    ? listSpellings({
        renamed: {
          path: from.path,
          renamedTo: to.path,
          resource: to.resource,
        },
        resource: from.resource,
      })
    : [];
}

/**
 * Pair each label the earlier body refers to with the one that took its
 * place, reference by reference, with the edits that put the old labels
 * back, or `undefined` when a label went to two, or to one whose source
 * doesn't follow its own.
 */
function pairLabels(params: {
  /** The footnotes now. @example `readFootnotes({ body, parsed })` */
  after: Footnotes;

  /** The footnotes before. @example `readFootnotes({ body, parsed })` */
  before: Footnotes;

  /** Lists where a path's code was. @example `() => ["src/a.ts"]` */
  listOrigins: OriginLister;
}):
  | {
      /** Each label, with its new one. @example `new Map([["a", "b"]])` */
      labels: Map<string, string>;

      /** The edits. @example `[{ end: 13, start: 12, text: "a" }]` */
      undone: TextEdit[];
    }
  | undefined {
  const { after, before, listOrigins } = params;
  const labels = new Map<string, string>();
  const undone: TextEdit[] = [];

  if (after.references.length > before.references.length) {
    return undefined;
  }

  for (const [index, { label }] of before.references.entries()) {
    const moved = after.references[index];

    if (moved === undefined) {
      return undefined;
    }

    if ((labels.get(label) ?? moved.label) !== moved.label) {
      return undefined;
    }

    labels.set(label, moved.label);

    undone.push({
      end: moved.start + moved.label.length,
      start: moved.start,
      text: label,
    });
  }

  return [...labels].every(
    ([from, to]) =>
      from === to ||
      isFollowed({
        from: before.sources.get(from),
        listOrigins,
        to: after.sources.get(to),
      })
  )
    ? { labels, undone }
    : undefined;
}

/** Read a label's definition's text, when it has one, defined once. */
function readDefinition(params: {
  /** The version's footnotes. @example `readFootnotes({ body, parsed })` */
  footnotes: Footnotes;

  /** The label. @example "a" */
  label: string;
}): string | undefined {
  const { footnotes, label } = params;
  const { body, definitions } = footnotes;
  const definition = definitions.get(label);

  return definition === undefined
    ? undefined
    : body.slice(definition.textStart, definition.end);
}

/** Read a version's footnotes, with the source each label joins. */
function readFootnotes({ body, parsed }: FootnoteVersion): Footnotes {
  const { definitions, references } = readFootnoteBlocks(body);

  return {
    body,
    definitions: indexDefinitions(definitions),
    references,
    sources: readSourcesById(parsed),
  };
}

/**
 * Plan the edits that undo each definition that follows its source.
 *
 * - One whose label stayed gets its earlier text back.
 *
 * - One added for a label that took another's place is taken out, when it's
 *   that other's definition with only its path rewritten.
 *
 * - One taken out since its label has no reference left is taken out of the
 *   earlier body too, when the label that took its place has the same one
 *   with only its path rewritten, so no word of it is lost.
 */
function undoDefinitions(params: {
  /** The footnotes now. @example `readFootnotes({ body, parsed })` */
  after: Footnotes;

  /** The footnotes before. @example `readFootnotes({ body, parsed })` */
  before: Footnotes;

  /** Each label, with its new one. @example `new Map([["a", "b"]])` */
  labels: ReadonlyMap<string, string>;

  /** Lists where a path's code was. @example `() => ["src/a.ts"]` */
  listOrigins: OriginLister;
}): {
  /**
   * The edits to the body now.
   *
   * @example `[{ end: 42, start: 20, text: "" }]`
   */
  after: TextEdit[];

  /** The edits to the earlier body. @example `[]` */
  before: TextEdit[];
} {
  const { after, before, labels, listOrigins } = params;
  const edits: Record<"after" | "before", TextEdit[]> = {
    after: [],
    before: [],
  };
  const isFollowing = ([from, to]: readonly [string, string]): boolean => {
    const now = readDefinition({ footnotes: after, label: to });
    const old = readDefinition({ footnotes: before, label: from });

    return (
      now !== undefined &&
      old !== undefined &&
      isSameDefinition({
        after: now,
        before: old,
        spellings: listFollowed({
          from: before.sources.get(from),
          listOrigins,
          to: after.sources.get(to),
        }),
      })
    );
  };

  for (const [label, { end, isWhole, start, textStart }] of after.definitions) {
    const kept = readDefinition({ footnotes: before, label });

    if (kept !== undefined) {
      if (isFollowing([label, label])) {
        edits.after.push({ end, start: textStart, text: kept });
      }
    } else if (
      isWhole &&
      [...labels].some((pair) => pair[1] === label && isFollowing(pair))
    ) {
      edits.after.push({ end, start, text: "" });
    }
  }

  for (const [label, { end, isWhole, start }] of before.definitions) {
    const moved = labels.get(label);

    if (
      isWhole &&
      moved !== undefined &&
      !after.definitions.has(label) &&
      isFollowing([label, moved])
    ) {
      edits.before.push({ end, start, text: "" });
    }
  }

  return edits;
}
