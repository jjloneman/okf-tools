import { defineConfig, type ViteUserConfig } from "vitest/config";

/** The test config: what runs, its pool and timeout, and the coverage gate. */
const CONFIG: ViteUserConfig = defineConfig({
  test: {
    /*
     * An explicit `include` counts untested files against coverage instead of
     * leaving them out of the report.
     *
     * - `text` is listed twice: the bare entry prints to the log, and the one
     *   given a `file` writes the per-file table to `coverage/`.
     */
    coverage: {
      exclude: ["{scripts,src}/**/*.test.ts"],
      include: ["{scripts,src}/**/*.ts"],
      provider: "v8",
      reporter: [
        "html",
        "json",
        "json-summary",
        "text",
        ["text", { file: "coverage.txt" }],
      ],
      thresholds: { 100: true },
    },
    environment: "node",
    include: ["{scripts,src}/**/*.test.ts"],

    /*
     * Vitest's default, named because `readCpuTime` in `test/timing.ts` relies
     * on it.
     *
     * - It reads the CPU time of the whole process, so no other test file may
     *   run in that process at the same time, as one would under `threads`.
     */
    pool: "forks",

    /*
     * Three times the slowest test measured under two coverage runs at once,
     * in place of vitest's 5 seconds, which a fast-check property crossed.
     *
     * - The slowest was `src/repo.test.ts`'s byte-reading property, at 6.8
     *   seconds, in no `*.property.test.ts` file, so the timeout is global
     *   (see docs/decisions/tooling.md).
     *
     * - The linear-time tests alone turn it off, with `LINEAR_TIME_OPTIONS`.
     */
    testTimeout: 20_000,
  },
});

export default CONFIG;
