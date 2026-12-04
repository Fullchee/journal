// This repo's `bun run check` steps; `scripts/check.ts` is shared with rex-mobile, this file is not.
import type { CheckConfig } from "./check.ts";

const config: CheckConfig = {
  // Two Jest runs at once thrash a CI runner, so every Jest suite sits in the one `test` step.
  parallel: [["lint", "typecheck"], ["test"]],
  // fallow reads the coverage that `test` writes.
  after: ["fallow"],
};

export default config;
