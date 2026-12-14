/*
 * The shapes the editable-layout allowlist returns: the `status` and
 * `verified` fields as typed for the edits, and the result of checking one.
 */

import type { Scalar, YAMLMap, YAMLSeq } from "yaml";

import type { Placed } from "./shared.ts";

/** The frontmatter's `status` and `verified`, in a layout the edits support. */
export type EditableLayout = {
  /**
   * The top-level mapping, or `undefined` for frontmatter of only comments or
   * nothing.
   *
   * @example `doc.contents`
   */
  map: Placed<YAMLMap> | undefined;

  /**
   * The `status` value, when the record has one.
   *
   * @example `doc.get("status", true)`
   */
  status: Placed<Scalar> | undefined;

  /**
   * The `verified` field's layout.
   *
   * @example `{ kind: "absent" }`
   */
  verified: VerifiedLayout;
};

/** One `verified` entry in an editable layout, with its `by` and `at`. */
export type Entry = {
  /**
   * The entry's `at`, or `undefined` when it has none.
   *
   * @example `entry.get("at", true)`
   */
  at: Placed<Scalar> | undefined;

  /**
   * The entry's `by`, or `undefined` when it has none.
   *
   * @example `entry.get("by", true)`
   */
  by: Placed<Scalar> | undefined;

  /**
   * The entry's mapping, flow or block.
   *
   * @example `doc.get("verified", true)`
   */
  node: Placed<YAMLMap>;
};

/** A checked part of the layout, or why it isn't editable. */
export type LayoutPartResult<T> =
  | {
      /**
       * Whether the part is editable; `false` here.
       *
       * @example false
       */
      isOk: false;

      /**
       * Why it isn't.
       *
       * @example "`status` is an alias"
       */
      reason: string;
    }
  | {
      /**
       * Whether the part is editable; `true` here.
       *
       * @example true
       */
      isOk: true;

      /**
       * The part, typed for the edits.
       *
       * @example `{ kind: "absent" }`
       */
      value: T;
    };

/** The editable layout, or why the frontmatter's isn't. */
export type LayoutResult =
  | {
      /**
       * Whether the layout is editable; `false` here.
       *
       * @example false
       */
      isOk: false;

      /**
       * Why it isn't.
       *
       * @example "`verified` is an alias"
       */
      reason: string;
    }
  | {
      /**
       * Whether the layout is editable; `true` here.
       *
       * @example true
       */
      isOk: true;

      /**
       * The layout, typed for the edits.
       *
       * @example `{ map, status, verified: { kind: "absent" } }`
       */
      layout: EditableLayout;
    };

/** The `verified` field, in one of the layouts the edits support. */
export type VerifiedLayout =
  | {
      /**
       * The `verified` key, so a list written in place of the null is
       * indented past it.
       *
       * @example `pair.key`
       */
      key: Placed<Scalar>;

      /**
       * The layout: a null value, such as `~` or nothing.
       *
       * @example "null"
       */
      kind: "null";

      /**
       * The null value.
       *
       * @example `doc.get("verified", true)`
       */
      node: Placed<Scalar>;
    }
  | {
      /**
       * The layout: no `verified` field.
       *
       * @example "absent"
       */
      kind: "absent";
    }
  | {
      /**
       * The list's entries, in order.
       *
       * @example `[{ at, by, node }]`
       */
      entries: Entry[];

      /**
       * The `verified` key, so the whole field can be taken out.
       *
       * @example `pair.key`
       */
      key: Placed<Scalar>;

      /**
       * The layout: a list, flow on one line or block.
       *
       * @example "list"
       */
      kind: "list";

      /**
       * The list.
       *
       * @example `doc.get("verified", true)`
       */
      node: Placed<YAMLSeq>;
    }
  | {
      /**
       * The single entry, someone's or the signer's.
       *
       * @example `{ at, by, node }`
       */
      entry: Entry;

      /**
       * The `verified` key, so a list made from the entry is indented past it.
       *
       * @example `pair.key`
       */
      key: Placed<Scalar>;

      /**
       * The layout: one entry.
       *
       * @example "entry"
       */
      kind: "entry";
    };
