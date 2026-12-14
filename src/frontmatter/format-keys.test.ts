import { describe, expect, test } from "vitest";

import { orderKeyNames } from "./format-keys.ts";

describe("orderKeyNames", () => {
  test("puts the listed keys first, in order, then the rest as they were", () => {
    // When - ordering keys
    const names = orderKeyNames({
      keyOrder: ["type", "title"],
      names: ["status", "title", "x-a", "type", "tags"],
    });

    // Then - listed first, the rest in their own order
    expect(names).toStrictEqual(["type", "title", "status", "x-a", "tags"]);
  });
});
