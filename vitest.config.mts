import { fileURLToPath } from "node:url";

import { library } from "@handijitcom/config/vitest";
import { mergeConfig } from "vitest/config";

const lib = fileURLToPath(new URL("./lib/", import.meta.url));

// Node (node:sqlite in memory), 100 % coverage. The logic-free entry barrels and the type-only
// files are measured by the surface tests.
const preset = library({
  barrels: ["lib/index.ts", "lib/sqlite.ts", "lib/types/**"],
});

export default mergeConfig(preset, {
  resolve: {
    // The published names of this package's entries point at their barrels, as in
    // tsconfig.json: the entries import each other by those names, as consumers do.
    alias: [
      {
        find: /^@handijitcom\/domain-commission$/,
        replacement: `${lib}index.ts`,
      },
      {
        find: /^@handijitcom\/domain-commission\/(sqlite)$/,
        replacement: `${lib}$1.ts`,
      },
    ],
  },
});
