/*
 * The sizes and budget the linear-time tests share, for the scans that
 * replaced end-anchored regexes CodeQL's `js/polynomial-redos` warns about.
 *
 * - #352's probes timed each at 3 to 4 seconds on a run of 50,000 blanks
 *   inside its input, and #340's at about 16 seconds on `RUN_LENGTH`.
 */

/** How long a hostile run is, the length #340's probe timed its regex at. */
export const RUN_LENGTH = 100_000;

/**
 * How long a call on a hostile input may take, in milliseconds: far above a
 * linear scan's few, far below a quadratic regex's seconds.
 */
export const TIME_BUDGET_MS = 1000;

/** Run a call, and say what it returned and how long it took. */
export function timeCall<T>(call: () => T): {
  /** How long it took, in milliseconds. @example 3 */
  elapsed: number;

  /** What it returned. @example 4 */
  result: T;
} {
  const started = performance.now();
  const result = call();

  return { elapsed: performance.now() - started, result };
}

/** How many times larger the second input is than the first. */
export const GROWTH_FACTOR = 4;

/**
 * The most the time may grow when the input grows by `GROWTH_FACTOR`: linear
 * code grows about 4 times, quadratic code about 16, so this sits between.
 */
export const MAX_GROWTH_RATIO = 10;

/** How many times each size runs, so a busy machine's slow run is dropped. */
const ATTEMPTS = 3;

/**
 * How much longer a call takes on an input `GROWTH_FACTOR` times larger.
 *
 * - Both sizes run on the same machine in the same moments, so the load
 *   cancels out of the ratio, which a wall-clock budget can't do (#376).
 */
export function measureGrowth(params: {
  /** Run the call at a size. @example `(size) => scan(size)` */
  call: (size: number) => unknown;

  /** The smaller size. @example 12_500 */
  size: number;
}): number {
  const { call, size } = params;
  const large = size * GROWTH_FACTOR;

  // A warm-up run keeps the JIT's compile time out of the smaller size.
  call(size);

  return fastest(() => call(large)) / fastest(() => call(size));
}

/** The fastest of a call's timed runs, in milliseconds. */
function fastest(call: () => unknown): number {
  return Math.min(
    ...Array.from({ length: ATTEMPTS }, () => timeCall(call).elapsed)
  );
}
