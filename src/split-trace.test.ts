import { describe, expect, test } from "vitest";

import type { ModuleText } from "./moved-code.ts";

import { traceSplit } from "./split-trace.ts";

/** A declaration that uses `x`. */
const RUN = "export const run = (): number => x;\n";

/** Read texts as modules in `src/`. @param texts - Each, by its name. */
function readTexts(texts: Readonly<Record<string, string>>): ModuleText[] {
  return Object.entries(texts).map(([name, text]) => ({
    filePath: `src/${name}.ts`,
    text,
  }));
}

describe("traceSplit", () => {
  test.each([
    {
      after: { a: "", b: "export const run = 1;\n" },
      before: { a: "const run = 1;\n", b: "" },
      description: "one that moved and is now exported",
      sameIn: ["src/b.ts"],
    },
    {
      after: { a: "", b: "const run = 1;\n" },
      before: { a: "export const run = 1;\n", b: "" },
      description: "one that moved and is no longer exported",
      sameIn: [],
    },
    {
      after: { a: "const run = 1;\n", b: "const run = 1;\n" },
      before: { a: "const run = 1;\n", b: "" },
      description: "one copied to another module",
      sameIn: ["src/a.ts", "src/b.ts"],
    },
    {
      after: { a: "const run = 2;\n", b: "" },
      before: { a: "const run = 1;\n", b: "" },
      description: "one edited in place",
      sameIn: [],
    },
    {
      after: { a: "const run = 1;\nstart();\n", b: "" },
      before: { a: "const run = 1;\n", b: "" },
      description: "one in a module that gained a statement",
      sameIn: [],
    },
    {
      after: { a: "", b: `import { x } from "./x.ts";\n${RUN}` },
      before: { a: `import { x } from "./x.ts";\n${RUN}`, b: "" },
      description: "one that uses a name from the same file",
      sameIn: ["src/b.ts"],
    },
    {
      after: {
        a: "",
        b: `import { x } from "./x.ts";\n${RUN}`,
        x: "export const x = 2;\n",
      },
      before: {
        a: `import { x } from "./x.ts";\n${RUN}`,
        b: "",
        x: "export const x = 1;\n",
      },
      description: "one that uses a name from the same file, edited since",
      sameIn: ["src/b.ts"],
    },
    {
      after: {
        a: `import { x } from "./y.ts";\n${RUN}`,
        x: "",
        y: "export const x = 1;\n",
      },
      before: {
        a: `import { x } from "./x.ts";\n${RUN}`,
        x: "export const x = 1;\n",
        y: "",
      },
      description: "one that uses a declaration that moved to another file",
      sameIn: ["src/a.ts"],
    },
    {
      after: {
        a: `import { x } from "./x.ts";\n${RUN}`,
        x: "export const x = 2;\n",
      },
      before: { a: `const x = 1;\n${RUN}` },
      description: "one that uses a declaration edited as it moved",
      sameIn: [],
    },
    {
      after: { a: `import { x } from "./y.ts";\n${RUN}` },
      before: { a: `import { x } from "./x.ts";\n${RUN}` },
      description: "one that uses a name from another file",
      sameIn: [],
    },
    {
      after: { a: `import { x } from "x";\n${RUN}` },
      before: { a: `import { x } from "x";\n${RUN}` },
      description: "one that uses a name from the same package",
      sameIn: ["src/a.ts"],
    },
    {
      after: { a: `import { x } from "y";\n${RUN}` },
      before: { a: `import { x } from "x";\n${RUN}` },
      description: "one that uses a name from another package",
      sameIn: [],
    },
    {
      after: { a: RUN },
      before: { a: `const x = 1;\n${RUN}` },
      description: "one that uses a name nothing declares now",
      sameIn: [],
    },
  ])("traces $description", ({ after, before, sameIn }) => {
    // When - tracing the group between the two commits
    const trace = traceSplit({
      after: readTexts(after),
      before: readTexts(before),
    });

    // Then - the declaration is found where it's unchanged, both ways
    expect(trace.before.find(({ name }) => name === "run")).toStrictEqual({
      filePath: "src/a.ts",
      name: "run",
      sameIn,
    });

    expect(
      trace.after
        .filter((each) => each.name === "run" && each.sameIn.length > 0)
        .map(({ filePath }) => filePath)
    ).toStrictEqual(sameIn);
  });
});
