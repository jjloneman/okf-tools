import type { Linter } from "eslint";

import { createConfig } from "@jjloneman/jj-kit-eslint-config";
import jsdocPlugin from "eslint-plugin-jsdoc";
import { defineConfig } from "eslint/config";

/** The lint config: jj-kit's, then the doc comment rule the kit leaves out. */
const CONFIG: Linter.Config[] = defineConfig(
  createConfig({ tsconfigRootDir: import.meta.dirname, vitest: true }),

  /*
   * A doc comment on every export, every function declaration, every
   * top-level `const` and `let`, and every property of a type, named or an
   * inline literal, a function's object parameter included, as AGENTS.md
   * asks (see docs/decisions/tooling.md).
   *
   * - jj-kit doesn't bring `eslint-plugin-jsdoc`, so it stays local, scoped to
   *   TypeScript so it never runs on the JSON and YAML the kit also lints.
   *
   * - `export default CONFIG` is left out: it names a constant declared
   *   above, not a declaration of its own.
   *
   * - The fixer is off: it inserts an empty doc comment, which passes.
   */
  {
    files: ["**/*.mts", "**/*.ts"],
    plugins: { jsdoc: jsdocPlugin },
    rules: {
      "jsdoc/require-jsdoc": [
        "error",
        {
          contexts: [
            "ExportDefaultDeclaration[declaration.type!='Identifier']",
            "ExportNamedDeclaration:not([source])",
            "Program > VariableDeclaration[kind=/^(?:const|let)$/]",
            "PropertyDefinition",
            "TSIndexSignature",
            "TSMethodSignature",
            "TSPropertySignature",
          ],
          enableFixer: false,
        },
      ],
    },
  },

  /*
   * A test asserts through fast-check's `fc.assert`, whose property runs the
   * `expect` calls, or through `expectTypeOf`, a type-level check, as well as
   * through `expect` itself.
   */
  {
    files: ["**/*.test.ts"],
    rules: {
      "vitest/expect-expect": [
        "error",
        { assertFunctionNames: ["expect", "expectTypeOf", "fc.assert"] },
      ],
    },
  }
);

export default CONFIG;
