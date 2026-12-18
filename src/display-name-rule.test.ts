import { describe, expect, test } from "vitest";

import {
  checkDisplayName,
  DISPLAY_NAME_KEY,
  readDisplayName,
} from "./display-name-rule.ts";

describe("checkDisplayName", () => {
  test.each([
    { description: "a name", name: "Wolfgang Amadeus Mozart" },
    { description: "a name of one letter", name: "A" },
    { description: "a name in another script", name: "山田太郎" },
  ])("accepts $description", ({ name }) => {
    // When/Then - nothing wrong
    expect(checkDisplayName(name)).toBeUndefined();
  });

  test.each([
    {
      description: "an empty name",
      expected: "is blank; use null for an actor shown by username only",
      name: "",
    },
    {
      description: "a name of spaces",
      expected: "is blank; use null for an actor shown by username only",
      name: "   ",
    },
    {
      description: "a name with a space before it",
      expected: "starts or ends with white space",
      name: " Ada",
    },
    {
      description: "a name with a tab after it",
      expected: "starts or ends with white space",
      name: "Ada\t",
    },
    {
      description: "a name with a line break",
      expected: "holds a character a name can't, such as a line break",
      name: "Ada\nLovelace",
    },
  ])("refuses $description", ({ expected, name }) => {
    // When/Then - why, as a clause
    expect(checkDisplayName(name)).toBe(expected);
  });
});

describe("readDisplayName", () => {
  test.each([
    {
      description: "a name, composed",
      expected: "José",
      value: `Jose${String.fromCodePoint(0x3_01)}`,
    },
    { description: "nothing for a blank one", expected: undefined, value: "" },
    { description: "nothing for a number", expected: undefined, value: 7 },
    { description: "nothing for none", expected: undefined, value: undefined },
  ])("reads $description", ({ expected, value }) => {
    // When/Then - the name a record's event holds, or nothing
    expect(readDisplayName(value)).toBe(expected);
  });
});

describe("DISPLAY_NAME_KEY", () => {
  test("names the key the producer's own prefix marks as an extension", () => {
    // When/Then - `x-<producer>-<name>`, as OKF v0.3 §4.1 asks
    expect(DISPLAY_NAME_KEY).toBe("x-okf-display-name");
  });
});
