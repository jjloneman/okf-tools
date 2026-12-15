/*
 * A plan of one file's rewrites for a move, with defaults for what a test
 * doesn't give, for the tests of `okf mv`'s `planMoveEdits`, imported as
 * `#test/mv-plan`.
 */

import { applyEdits } from "../src/migrate-edits.ts";
import { planMoveEdits, type PlanMoveParams } from "../src/mv-plan.ts";
import { MOVE_FROM } from "./records.ts";

/** The file whose links each test plans, unless it says otherwise. */
export const REFERRER = "docs/decisions/b.md";

/** Where it moves to, unless a test says otherwise. */
export const TO = "docs/decisions/sub/a.md";

/**
 * Plan a file's rewrites, with the defaults above for what isn't given, on
 * a disk that finds no other spelling as the record.
 *
 * @param params - The file's text, and anything else to change.
 */
export function plan(
  params: Partial<PlanMoveParams> & Pick<PlanMoveParams, "text">
): ReturnType<typeof planMoveEdits> {
  return planMoveEdits({
    bundleDir: "docs/decisions",
    filePath: REFERRER,
    from: MOVE_FROM,
    isRecordFile: () => false,
    shouldKeepRecordLine: false,
    to: TO,
    ...params,
  });
}

/**
 * Plan a file's rewrites and apply them, failing on a refusal.
 *
 * @param params - The file's text, and anything else to change.
 */
export function rewrite(
  params: Partial<PlanMoveParams> & Pick<PlanMoveParams, "text">
): string {
  const planned = plan(params);

  if (!planned.isOk) {
    throw new Error(planned.reason);
  }

  return applyEdits({ edits: planned.edits, text: params.text });
}
