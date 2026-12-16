import { defineConfig, type ViteUserConfig } from "vitest/config";

/**
 * How long a test may run, and each of its setup and teardown steps, in
 * milliseconds: three times the slowest test measured under two coverage runs
 * at once.
 *
 * - The slowest was `src/repo.test.ts`'s byte-reading property, at 6.8 seconds,
 *   in no `*.property.test.ts` file, so the limit is global (see
 *   docs/decisions/tooling.md).
 */
const TIMEOUT_MS = 20_000;

/** The test config: what runs, its pool and timeouts, and the coverage gate. */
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

    /*
     * The same limit as a test's, in place of vitest's 10 seconds, which a slow
     * CI runner crossed (#484).
     *
     * - `useTestRepo` makes a git repo in a `beforeEach`, so a slow machine
     *   slows the setup steps too.
     */
    hookTimeout: TIMEOUT_MS,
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
     * In place of vitest's 5 seconds, which a fast-check property crossed.
     *
     * - The linear-time tests alone turn it off, with `LINEAR_TIME_OPTIONS`.
     */
    testTimeout: TIMEOUT_MS,
  },
});

export default CONFIG;
