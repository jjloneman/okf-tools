import { describe, expect, test } from "vitest";

import type { ModuleLoads } from "./module-loads.ts";
import type { Move } from "./moved-groups.ts";

import { isOrderKept } from "./import-order.ts";

/** The two commits every change is between. */
const COMPARISON = { after: "HEAD", before: "5e6f7a8b" };

/** A name moved from `src/b.ts` to `src/lib/b.ts`. */
const MOVE: Move = {
  ...COMPARISON,
  from: ["src/b.ts"],
  imported: "b",
  to: ["src/lib/b.ts"],
};

/** What no module loads, at either commit. */
const NO_LOADS: ModuleLoads = { after: new Map(), before: new Map() };

describe("isOrderKept", () => {
  test.each([
    {
      after: ["src/a.ts", "src/b.ts"],
      before: ["src/a.ts", "src/b.ts"],
      description: "the same modules in the same order",
      expected: true,
      loads: undefined,
      moves: [],
    },
    {
      after: ["src/b.ts", "src/a.ts"],
      before: ["src/a.ts", "src/b.ts"],
      description: "two modules swapped",
      expected: false,
      loads: NO_LOADS,
      moves: [],
    },
    {
      after: ["src/lib/b.ts", "src/a.ts"],
      before: ["src/b.ts", "src/a.ts"],
      description: "a moved module in the old one's place",
      expected: true,
      loads: NO_LOADS,
      moves: [MOVE],
    },
    {
      after: ["src/split.ts", "src/a.ts"],
      before: ["src/a.ts"],
      description: "a new module of inert declarations that loads the next",
      expected: true,
      loads: {
        after: new Map([["src/split.ts", ["src/split.ts", "src/a.ts"]]]),
        before: new Map(),
      },
      moves: [],
    },
  ])(
    "reads $description as $expected",
    ({ after, before, expected, loads, moves }) => {
      // When - comparing the order the modules run in
      const isKept = isOrderKept({
        change: { comparison: COMPARISON, moves, order: { after, before } },
        verdicts: {
          kept: new Set(moves),
          loads: new Map(loads === undefined ? [] : [["5e6f7a8b HEAD", loads]]),
        },
      });

      // Then - only a module that runs something in another place counts
      expect(isKept).toBe(expected);
    }
  );
});
