/** The fast-check arbitraries the frontmatter property tests share. */

import fc from "fast-check";
import { DateTime } from "luxon";

/** A whole-second UTC timestamp, as `okf touch` and `--stale-in` write them. */
export const AT_ARB: fc.Arbitrary<string> = fc
  .integer({ max: 4_102_444_800_000, min: 946_684_800_000 })
  .map((millis) =>
    DateTime.fromMillis(millis, { zone: "utc" }).toFormat(
      "yyyy-MM-dd'T'HH:mm:ss'Z'"
    )
  );

/** Plain text that YAML reads as itself, in flow and block context alike. */
export const TEXT_ARB: fc.Arbitrary<string> = fc.stringMatching(
  /^[A-Za-z][A-Za-z0-9 .]{0,10}[A-Za-z0-9]$/
);
