import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

/** The scripts' own folder, `scripts/`. */
const FOLDER = new URL(".", import.meta.url);

/**
 * A module specifier: after `from`, as an import or re-export names it, or
 * right after `import`, as a side-effect import or a dynamic `import()` does.
 */
const SPECIFIER_PATTERN = /\b(?:from|import)\s*\(?\s*"(?<specifier>[^"]+)"/gu;

/** A specifier Node resolves with no install: a relative path or a builtin. */
const NO_INSTALL_PATTERN = /^(?:\.|node:)/u;

/** Every module a source file imports or re-exports from. */
function readSpecifiers(file: URL): string[] {
  return [...readFileSync(file, "utf8").matchAll(SPECIFIER_PATTERN)].map(
    (match) => match.groups?.specifier ?? ""
  );
}

describe("the scripts' imports", () => {
  test("never reach node_modules, since the workflows run them with no install", () => {
    // Given - every source file under scripts/, the entries the workflows run
    // and the modules they share
    const queue = readdirSync(FOLDER, { recursive: true })
      .map(String)
      .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
      .map((file) => new URL(file, FOLDER));

    // When - following every relative import, into src/ too, and keeping
    // each specifier that isn't relative or one of Node's own
    const seen = new Set<string>();
    const bare: string[] = [];

    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
      if (seen.has(file.href)) {
        continue;
      }

      seen.add(file.href);

      for (const specifier of readSpecifiers(file)) {
        if (!NO_INSTALL_PATTERN.test(specifier)) {
          bare.push(`${file.pathname}: ${specifier}`);
        } else if (specifier.startsWith(".")) {
          queue.push(new URL(specifier, file));
        }
      }
    }

    // Then - only relative paths and Node's own modules, and src/'s shared
    // output module among the files followed
    expect(bare).toStrictEqual([]);

    expect([...seen].some((href) => href.endsWith("/src/output.ts"))).toBe(
      true
    );
  });
});
