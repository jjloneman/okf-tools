/*
 * The sizes and growth limit the linear-time tests share, for the scans that
 * replaced end-anchored regexes CodeQL's `js/polynomial-redos` warns about.
 *
 * - #352's probes timed each at 3 to 4 seconds on a run of 50,000 blanks
 *   inside its input, and #340's at about 16 seconds on `RUN_LENGTH`.
 */

import { TestRunner } from "vitest";

/** How long a hostile run is, the length #340's probe timed its regex at. */
export const RUN_LENGTH = 100_000;

/** How many times larger the second input is than the first. */
export const GROWTH_FACTOR = 8;

/**
 * The most the time may grow when the input grows by `GROWTH_FACTOR`: linear
 * code grows about 8 times, quadratic code about 64, so this sits between, with
 * room for the extra a large input costs in cache misses and collection (on a
 * loaded machine these tests read up to 13 times, and a quadratic version of
 * each at least 46).
 */
export const MAX_GROWTH_RATIO = 32;

/**
 * The options of every test that calls `measureGrowth`, which turn its timeout
 * off.
 *
 * - Vitest can't interrupt a synchronous test: its timeout only fails one that
 *   has already finished, so it stops no hang here, and is a wall-clock budget
 *   a loaded machine crosses (#450).
 */
export const LINEAR_TIME_OPTIONS = { timeout: 0 };

/** How many times each size runs, so a busy machine's slow run is dropped. */
const ATTEMPTS = 3;

/**
 * How much more CPU time a call takes on an input `GROWTH_FACTOR` times larger.
 *
 * - Both sizes run on the same machine in the same moments, so its speed
 *   cancels out of the ratio, which a wall-clock budget can't do (#376).
 *
 * - The time a call waits for a core doesn't count. It doesn't cancel out: a
 *   short call can finish before it loses its core, and a long one can't, so by
 *   the wall clock a linear scan read 44 times on a loaded machine (#450).
 *
 * @throws When the test calling it doesn't take `LINEAR_TIME_OPTIONS`.
 */
export function measureGrowth(params: {
  /** Run the call at a size. @example `(size) => scan(size)` */
  call: (size: number) => unknown;

  /** The smaller size. @example 12_500 */
  size: number;
}): number {
  const { call, size } = params;

  // Left to run, it would pass here and time out only on a loaded machine.
  if (TestRunner.getCurrentTest()?.timeout !== LINEAR_TIME_OPTIONS.timeout) {
    throw new Error(
      "a test that calls measureGrowth takes LINEAR_TIME_OPTIONS"
    );
  }

  const large = size * GROWTH_FACTOR;

  // A warm-up run keeps the JIT's compile time out of the smaller size.
  call(size);

  let fastestLarge = Infinity;
  let fastestSmall = Infinity;

  // The sizes alternate, so a burst of load slows both, not just one.
  for (let run = 0; run < ATTEMPTS; run += 1) {
    fastestSmall = Math.min(
      fastestSmall,
      attempt(() => call(size))
    );

    fastestLarge = Math.min(
      fastestLarge,
      attempt(() => call(large))
    );
  }

  return fastestLarge / fastestSmall;
}

/**
 * How much CPU time one attempt spends calling, in milliseconds, so a call that
 * takes microseconds is averaged over many runs rather than read off the
 * clock's resolution.
 */
const MIN_ATTEMPT_MS = 50;

/** Time a call, repeating it until `MIN_ATTEMPT_MS` is spent, per call. */
function attempt(call: () => unknown): number {
  const started = readCpuTime();
  let calls = 0;
  let spent: number;

  do {
    call();
    calls += 1;
    spent = readCpuTime() - started;
  } while (spent < MIN_ATTEMPT_MS);

  return spent / calls;
}

/** How many microseconds, `process.cpuUsage`'s unit, are in a millisecond. */
const MICROSECONDS_PER_MS = 1000;

/**
 * The CPU time this process has used, in milliseconds.
 *
 * - It counts every thread, so it relies on the `forks` pool, which
 *   `vitest.config.ts` sets: no other test file runs in this process at the
 *   same time.
 */
function readCpuTime(): number {
  const { system, user } = process.cpuUsage();

  return (system + user) / MICROSECONDS_PER_MS;
}
