import { describe, expect, test } from "vitest";

import { writeHeldSettings, writeSettings } from "./config-write.ts";

describe("writeHeldSettings", () => {
  test("writes nothing when no setting changes", () => {
    // Given/When/Then - the same value
    expect(
      writeHeldSettings({
        changes: { bundles: ["docs"] },
        current: { bundles: ["docs"] },
        source: "okf.config.json",
        text: '{ "bundles": ["docs"] }',
      })
    ).toBeUndefined();
  });

  test("writes each changed setting of okf.config.json as its own member", () => {
    // Given/When - two settings, one already there
    const text = writeHeldSettings({
      changes: { bundles: ["a"], verifiedBy: "human:a" },
      current: { bundles: ["docs"] },
      source: "okf.config.json",
      text: '{\n  "bundles": ["docs"] // why\n}\n',
    });

    // Then - the member replaced, its comment kept, and the other added
    expect(text).toBe(
      '{\n  "bundles": ["a"], // why\n  "verifiedBy": "human:a"\n}\n'
    );
  });

  test("writes the whole okf member of package.json", () => {
    // Given/When - a setting added to a package.json with no okf key
    const text = writeHeldSettings({
      changes: { verifiedBy: "human:a" },
      current: {},
      source: "package.json",
      text: '{\n  "name": "x"\n}\n',
    });

    // Then - the okf key holds it
    expect(text).toBe(
      '{\n  "name": "x",\n  "okf": {\n    "verifiedBy": "human:a"\n  }\n}\n'
    );
  });
});

describe("writeSettings", () => {
  test("plans nothing when neither file is there", () => {
    // Given/When/Then - no file to hold the settings
    expect(
      writeSettings({
        changes: { bundles: ["docs"] },
        current: {},
        files: {
          configFile: { kind: "absent" },
          packageJson: { kind: "absent" },
        },
      })
    ).toBeUndefined();
  });

  test("refuses a package.json that isn't an object", () => {
    // Given/When/Then - the reason
    expect(
      writeSettings({
        changes: { bundles: ["docs"] },
        current: {},
        files: {
          configFile: { kind: "absent" },
          packageJson: { kind: "text", text: "[]" },
        },
      })
    ).toStrictEqual({
      isOk: false,
      reason: "package.json must hold a JSON object.",
    });
  });

  test("writes okf.config.json over package.json", () => {
    // Given/When - both files
    const planned = writeSettings({
      changes: { bundles: ["docs"] },
      current: {},
      files: {
        configFile: { kind: "text", text: "{}" },
        packageJson: { kind: "text", text: "{}" },
      },
    });

    // Then - okf.config.json
    expect(planned).toStrictEqual({
      isOk: true,
      value: { filePath: "okf.config.json", text: '{"bundles":["docs"]}' },
    });
  });
});
