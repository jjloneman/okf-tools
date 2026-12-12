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
