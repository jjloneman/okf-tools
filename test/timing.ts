/*
 * The sizes and growth limit the linear-time tests share, for the scans that
 * replaced end-anchored regexes CodeQL's `js/polynomial-redos` warns about.
 *
 * - #352's probes timed each at 3 to 4 seconds on a run of 50,000 blanks
 *   inside its input, and #340's at about 16 seconds on `RUN_LENGTH`.
 */

/** How long a hostile run is, the length #340's probe timed its regex at. */
export const RUN_LENGTH = 100_000;

/** How many times larger the second input is than the first. */
export const GROWTH_FACTOR = 8;

/**
 * The most the time may grow when the input grows by `GROWTH_FACTOR`: linear
 * code grows about 8 times, quadratic code about 64, so this sits between, with
 * room for the extra a large input costs in cache misses and collection (a
 * linear scan read 11 to 12 times at a factor of 4 on a loaded machine).
 */
export const MAX_GROWTH_RATIO = 32;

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
 * How long one attempt keeps calling, in milliseconds, so a call that takes
 * microseconds is averaged over many runs rather than read off the clock's
 * resolution.
 */
const MIN_ATTEMPT_MS = 50;

/** Time a call, repeating it until `MIN_ATTEMPT_MS` has passed, per call. */
function attempt(call: () => unknown): number {
  const started = performance.now();
  let calls = 0;

  do {
    call();
    calls += 1;
  } while (performance.now() - started < MIN_ATTEMPT_MS);

  return (performance.now() - started) / calls;
}
