import { describe, expect, test } from "vitest";

import { comparisonKey, readComparisonLoads } from "./module-loads.ts";
import { readModuleKey } from "./moved-code.ts";

/** The comparison every test reads, from `OLD` to `NEW`. */
const COMPARISON = { after: "NEW", before: "OLD" };

/** The modules git holds, by `<commit>:<path>`. */
const STORE: ReadonlyMap<string, string> = new Map([
  ["NEW:src/a.ts", 'import { b } from "./b.ts";\nexport const a = b;\n'],
  ["NEW:src/b.ts", "export const b = 2;\n"],
  ["OLD:src/a.ts", 'import { b } from "./b.ts";\nexport const a = b;\n'],
  ["OLD:src/b.ts", "export const b = 1;\n"],
]);

/**
 * Make a reader that copies modules from `STORE` into `texts`, or fails.
 *
 * @param params - The texts it fills, and why it fails, if it does.
 */
function makeRead(params: {
  /** Why each read fails, or `undefined` when it doesn't. @example "no git" */
  failure: string | undefined;

  /** The texts it fills. @example `new Map()` */
  texts: Map<string, string | undefined>;
}): (names: readonly string[]) => string | undefined {
  const { failure, texts } = params;

  return (names) => {
    if (failure !== undefined) {
      return failure;
    }

    for (const name of names) {
      texts.set(name, STORE.get(name));
    }

    return undefined;
  };
}

describe("readComparisonLoads", () => {
  test("reads the modules an inert module loads, at both commits", () => {
    // Given - only the later commit's a.ts read so far
    const texts = new Map([["NEW:src/a.ts", STORE.get("NEW:src/a.ts")]]);
    const loaded = [
      readModuleKey({ filePath: "src/a.ts", specifier: "./b.ts" }),
    ];

    // When - reading the loads
    const loads = readComparisonLoads({
      comparisons: new Map([[comparisonKey(COMPARISON), COMPARISON]]),
      read: makeRead({ failure: undefined, texts }),
      texts,
    });

    // Then - a.ts and the b.ts it loads are read at both commits
    const expected = new Map([
      ["src/a.ts", loaded],
      ["src/b.ts", []],
    ]);

    expect(loads).toStrictEqual(
      new Map([
        [comparisonKey(COMPARISON), { after: expected, before: expected }],
      ])
    );
  });

  test("gives no loads for a module git couldn't read at the other commit", () => {
    // Given - a.ts read at the later commit only, and a reader that fails
    const texts = new Map([["NEW:src/a.ts", STORE.get("NEW:src/a.ts")]]);

    // When - reading the loads
    const loads = readComparisonLoads({
      comparisons: new Map([[comparisonKey(COMPARISON), COMPARISON]]),
      read: makeRead({ failure: "git failed", texts }),
      texts,
    });

    // Then - a.ts stands as itself on both sides
    expect(loads).toStrictEqual(
      new Map([
        [comparisonKey(COMPARISON), { after: new Map(), before: new Map() }],
      ])
    );
  });
});
