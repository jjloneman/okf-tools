import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

import {
  buildConfigSchema,
  formatConfigSchema,
  sortKeys,
} from "./config-schema.ts";
import { OKF_SETTINGS } from "./okf-settings.ts";

describe("sortKeys", () => {
  test("sorts every object's keys, and keeps each array's order", () => {
    // Given - nested objects, an array and a null
    const value: unknown = JSON.parse('{"b":[{"d":null,"c":1},2],"a":"x"}');

    // When/Then - the keys sorted, the array as it was
    expect(JSON.stringify(sortKeys(value))).toBe(
      '{"a":"x","b":[{"c":1,"d":null},2]}'
    );
  });
});

describe("buildConfigSchema", () => {
  test("describes every setting, and $schema, and refuses any other key", () => {
    // When - building it
    const { additionalProperties, properties } = buildConfigSchema() as {
      /** Whether a key it doesn't list is allowed. @example false */
      additionalProperties: unknown;

      /** The schema of each key. @example `{ bundles: {} }` */
      properties: Record<string, unknown>;
    };

    // Then - one per setting, and the editor's key, and no other
    expect(Object.keys(properties).sort()).toStrictEqual(
      ["$schema", ...OKF_SETTINGS].sort()
    );

    expect(additionalProperties).toBe(false);
  });
});

describe("formatConfigSchema", () => {
  test("matches the committed schema.json", () => {
    // Given - the file the package ships
    const committed = readFileSync(
      new URL("../schema.json", import.meta.url),
      "utf8"
    );

    // When/Then - the same, so `pnpm run schema` was run after a change
    expect(formatConfigSchema()).toBe(committed);
  });
});
