/*
 * The release stamp's entry, which `pnpm build` runs after tsdown under
 * Node's type stripping: erasable syntax only, and `.ts` import specifiers.
 */

import { writeReleaseStamp } from "./stamp.ts";

console.log(
  writeReleaseStamp({
    env: process.env,
    packageRoot: new URL("../../", import.meta.url),
  })
);
