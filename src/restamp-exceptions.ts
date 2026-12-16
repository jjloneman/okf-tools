/*
 * The edits that keep a record's `generated` and `status`, written once for
 * the record rules, the tag rules, and the okf-record skill.
 *
 * - Each shipped sentence that lists them reads the phrase from here, so
 *   adding an exception changes every copy at once, as `TAG_RULES` is shared;
 *   the README and the records stay prose.
 *
 * - The sentences differ in grammar, some naming the record's own `tags`,
 *   others bare `tags`, so each entry holds every form, and a new one can't
 *   miss a form.
 *
 * - The builders join one, two, or more entries as English lists, and take
 *   only a list that holds one, so no phrase they build can be empty.
 *
 * - The list is built from `tags`, then the reorders, then `stale_after`, the
 *   rename, the split, the re-pin and the trivial edit, so it holds the shape
 *   the tag rules' sentence assumes: `tags` first and alone, then the edits
 *   it lists apart from them.
 *
 * - `T006` passes each of them, by `content-keys.ts` and `trivial-edit.ts`,
 *   as `unstamped-change.exceptions.test.ts` checks.
 */

/** A list that holds at least one entry. */
export type NonEmptyList<T> = readonly [T, ...T[]];

/** An edit that keeps a record's `generated` and `status`. */
type RestampException = {
  /**
   * The edit, naming the part of the record bare.
   *
   * @example "the order of `sources`"
   */
  bare: string;

  /**
   * The edit, naming the part of the record as the record's own.
   *
   * @example "the order of its `sources`"
   */
  owned: string;
};

/** An edit that keeps `generated` and `status` by only reordering. */
type RestampReorder = {
  /**
   * What the edit reorders, after "a reorder".
   *
   * @example "of the top-level keys"
   */
  reorderOf: string;
} & RestampException;

/** The change to `tags` alone, which the tag rules name by hand. */
const TAGS_EXCEPTION: RestampException = {
  bare: "`tags`",
  owned: "its `tags`",
};

/** The edits that keep `generated` and `status` by only reordering. */
const REORDERS: NonEmptyList<RestampReorder> = [
  {
    bare: "the order of `sources`",
    owned: "the order of its `sources`",
    reorderOf: "of `sources`",
  },
  {
    bare: "the order of top-level keys",
    owned: "the order of its top-level keys",
    reorderOf: "of the top-level keys",
  },
];

/**
 * A `sources` path that follows its file to where git renamed it, with no
 * change, or a module with none but its layout and where its imports come from,
 * with the same path in that entry's `title`.
 */
const RENAME_EXCEPTION: RestampException = {
  bare: "a `sources` path, in its entry's `resource` and `title`, that follows its file's rename with no change but a module's layout and where its imports come from",
  owned:
    "a path in one of its `sources` entries, in the `resource` and `title`, that follows its file's rename with no change but a module's layout and where its imports come from",
};

/**
 * A `sources` entry that follows a module split to a module its code went to,
 * as `split-sources.ts` judges it.
 */
const SPLIT_EXCEPTION: RestampException = {
  bare: "a `sources` entry added, or repointed in its `resource` and `title`, that follows a split which only moved declarations, to the modules that took them",
  owned:
    "one of its `sources` entries added, or repointed in the `resource` and `title`, that follows a split which only moved declarations, to the modules that took them",
};

/**
 * A `sources` permalink pinned to another commit of the same file, which is
 * link repair, as when a new spec pin re-pins every record that cites it.
 */
const REPIN_EXCEPTION: RestampException = {
  bare: "a GitHub permalink in a `sources` entry's `resource`, re-pinned to another commit with nothing else in the entry changed",
  owned:
    "a GitHub permalink in the `resource` of one of its `sources` entries, re-pinned to another commit with nothing else in the entry changed",
};

/** The date to look again, which §5.2 keeps apart from the content. */
const STALE_AFTER_EXCEPTION: RestampException = {
  bare: "`stale_after`",
  owned: "its `stale_after`",
};

/**
 * A trivial edit, which OKF v0.3 §5.2 says keeps `generated.at`: formatting,
 * whitespace, or link repair, as `okf mv` and `okf format` make one.
 */
const TRIVIAL_EXCEPTION: RestampException = {
  bare: "a trivial edit (formatting, whitespace, or link repair)",
  owned: "a trivial edit to it (formatting, whitespace, or link repair)",
};

/**
 * The edits other than to `tags` that keep `generated` and `status`, which
 * the tag rules list after them: the reorders, then `stale_after`, then a
 * path that follows a rename, an entry that follows a split, a re-pinned
 * permalink and a trivial edit.
 */
const OTHER_EDITS: NonEmptyList<RestampException | RestampReorder> = [
  ...REORDERS,
  STALE_AFTER_EXCEPTION,
  RENAME_EXCEPTION,
  SPLIT_EXCEPTION,
  REPIN_EXCEPTION,
  TRIVIAL_EXCEPTION,
];

/**
 * Every edit that keeps `generated` and `status`, in the order named: the
 * change to `tags` alone, which the tag rules name by hand, first, then the
 * rest.
 */
export const RESTAMP_EXCEPTION_LIST: NonEmptyList<
  RestampException | RestampReorder
> = [TAGS_EXCEPTION, ...OTHER_EDITS];

/** The edits that keep `generated`, after "only", naming parts bare. */
export const RESTAMP_EXCEPTIONS: string = listExceptions(
  mapList({ list: RESTAMP_EXCEPTION_LIST, read: ({ bare }) => bare })
);

/** The edits that keep `generated`, after "only", as the record's own. */
export const OWNED_RESTAMP_EXCEPTIONS: string = listExceptions(
  mapList({ list: RESTAMP_EXCEPTION_LIST, read: ({ owned }) => owned })
);

/**
 * The edits other than to `tags` that keep `generated`, after "apart
 * from": the reorders as one "a reorder of …", then each other edit.
 */
export const RESTAMP_OTHER_EDITS: string = listOtherEdits(OTHER_EDITS);

/**
 * List the edits as one phrase that also allows any mix of them.
 *
 * @example listExceptions(["a", "b"]) // "a or b, or both"
 */
export function listExceptions(edits: NonEmptyList<string>): string {
  if (edits.length === 2) {
    return `${joinWithOr(edits)}, or both`;
  }
  if (edits.length > 2) {
    return joinWithOr([...edits, "several of these"]);
  }
  return joinWithOr(edits);
}

/**
 * List the edits after the change to `tags`, the reorders first, as one
 * "a reorder of …", then each other edit, joined with ", or ".
 *
 * @example `listOtherEdits([reorder, rename])` // "a reorder of …, or …"
 */
export function listOtherEdits(
  edits: NonEmptyList<RestampException | RestampReorder>
): string {
  const [first, ...rest] = edits.flatMap((edit) =>
    "reorderOf" in edit ? [edit.reorderOf] : []
  );
  const reorders = first === undefined ? [] : [listReorders([first, ...rest])];
  const others = edits.flatMap((edit) =>
    "reorderOf" in edit ? [] : [edit.bare]
  );

  return [...reorders, ...others].join(", or ");
}

/**
 * List what the reorders reorder, each after "of", as one reorder phrase.
 *
 * @example listReorders(["of a", "of b"]) // "a reorder of a or of b"
 */
export function listReorders(objects: NonEmptyList<string>): string {
  return `a reorder ${joinWithOr(objects)}`;
}

/**
 * Join phrases as an English list with "or", serial comma included.
 *
 * @example joinWithOr(["a", "b", "c"]) // "a, b, or c"
 */
function joinWithOr(phrases: NonEmptyList<string>): string {
  const [first, ...rest] = phrases;
  const last = rest.pop();
  if (last === undefined) {
    return first;
  }
  const separator = rest.length === 0 ? " or " : ", or ";
  return `${[first, ...rest].join(", ")}${separator}${last}`;
}

/**
 * Read one value from each entry of a list, keeping it non-empty.
 *
 * @example `mapList({ list: [1, 2], read: String })` // ["1", "2"]
 */
function mapList<Entry, Value>({
  list,
  read,
}: {
  /** The entries to read. @example `[1, 2]` */
  list: NonEmptyList<Entry>;

  /** Read the value from one entry. @example `String` */
  read: (entry: Entry) => Value;
}): NonEmptyList<Value> {
  const [first, ...rest] = list;
  return [read(first), ...rest.map((entry) => read(entry))];
}
