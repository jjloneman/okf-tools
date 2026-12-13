import { describe, expect, test } from "vitest";
import { isScalar, type Scalar } from "yaml";

import { parseFrontmatter } from "./shared.ts";
import {
  isBlank,
  isEmptyScalar,
  isNullScalar,
  readFilledText,
  readText,
} from "./values.ts";

/** Parse `value: <text>` and return its value node. */
function readNode(text: string): unknown {
  return parseFrontmatter(`value: ${text}\n`).get("value", true);
}

/** Parse `value: <text>` and return its value, which must be a scalar. */
function readScalar(text: string): Scalar {
  const node = readNode(text);

  if (!isScalar(node)) {
    throw new Error(`not a scalar: ${text}`);
  }

  return node;
}

describe("isNullScalar", () => {
  test.each(["~", "null", "Null", "NULL", "", "!!null ~", "!!null"])(
    "reads %j as null",
    (text) => {
      // Given/When/Then - an untagged or !!null spelling of null
      expect(isNullScalar(readScalar(text))).toBe(true);
    }
  );

  test.each(['"null"', "!!str null", "! null", "!!null foo", "nul"])(
    "reads %j as text",
    (text) => {
      // Given/When/Then - a quoted, tagged or other value
      expect(isNullScalar(readScalar(text))).toBe(false);
    }
  );
});

describe("isEmptyScalar", () => {
  test.each(["~", "", '""', "''", '"" # why'])("reads %j as empty", (text) => {
    // Given/When/Then - an untagged value on one line that holds none
    expect(isEmptyScalar(readScalar(text))).toBe(true);
  });

  test.each(['!!str ""', "!!null ~", "a", "|"])(
    "reads %j as not empty",
    (text) => {
      // Given/When/Then - a tagged empty, a value, or a block scalar
      expect(isEmptyScalar(readScalar(text))).toBe(false);
    }
  );
});

describe("isBlank", () => {
  test.each(["~", '""', "[]", "!!null ~"])("reads %j as absent", (text) => {
    // Given/When/Then - a value OKF reads as absent (§11.2)
    expect(isBlank(readNode(text))).toBe(true);
  });

  test.each(["a", "[~]", "{}"])("reads %j as present", (text) => {
    // Given/When/Then - a value or a collection with an item
    expect(isBlank(readNode(text))).toBe(false);
  });
});

describe("readText and readFilledText", () => {
  test.each([
    { filled: undefined, text: "~", value: undefined },
    { filled: undefined, text: '""', value: undefined },
    { filled: undefined, text: '"  "', value: "  " },
    { filled: "null", text: "!!str null", value: "null" },
    { filled: "a", text: "a", value: "a" },
  ])("reads $text", ({ filled, text, value }) => {
    // Given - a value
    const node = readNode(text);

    // When/Then - readText keeps whitespace, readFilledText drops it
    expect(readText(node)).toBe(value);
    expect(readFilledText(node)).toBe(filled);
  });
});
