import { describe, expect, test } from "vitest";

import { readHouseRules } from "./house-rules-config.ts";
import { TAG_RULES } from "./tag-rules.ts";

describe("TAG_RULES", () => {
  test.each([
    {
      description: "tags-count's defaults",
      value: { "tags-count": "error" },
    },
    { description: "the recommended-tags preset", value: "recommended-tags" },
  ])("asks for as many tags as $description", ({ value }) => {
    // When - reading the rules either way
    const read = readHouseRules({ source: "package.json", value });

    // Then - the bounds are the ones the guide's text names
    const count = read.isOk ? read.rules["tags-count"] : undefined;

    expect(count).toBeDefined();

    expect(TAG_RULES).toContain(
      `Give each record ${String(count?.min)} to ${String(count?.max)} specific tags`
    );
  });
});
