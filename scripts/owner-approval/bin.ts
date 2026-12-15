/*
 * The owner-approval check's entry, which
 * `.github/workflows/owner-approval.yml` runs under Node's type stripping:
 * erasable syntax only, and `.ts` import specifiers.
 */

import { runOwnerApproval } from "./run.ts";

process.exitCode = await runOwnerApproval({
  env: process.env,
  fetch,
  printer: {
    error: (line) => {
      console.error(line);
    },
    info: (line) => {
      console.log(line);
    },
  },
});
