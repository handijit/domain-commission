import typescript from "@rollup/plugin-typescript";
import { dts } from "rollup-plugin-dts";

// One build per entry and no chunks shared between them (section 21). The sqlite entry
// imports the pure one by the package's own name, so a program that loads several entries
// holds one `CommissionError` class and one `COMMISSION_TEXTS`.
const ENTRIES = ["index", "sqlite"];

// The peers, Node's own modules and the package's own entry names are never bundled.
const external = [/^node:/, /^@handijitcom\//];

// TypeScript alone downlevels to the tsconfig target; no Babel anywhere.
const ts = () =>
  typescript({ tsconfig: "./tsconfig.json", noEmitOnError: true });

export default ENTRIES.flatMap((name) => {
  const input = `./lib/${name}.ts`;
  return [
    {
      input,
      external,
      output: [
        { file: `./build/${name}.mjs`, format: "es", sourcemap: true },
        {
          file: `./build/${name}.cjs`,
          format: "cjs",
          exports: "named",
          sourcemap: true,
        },
      ],
      plugins: [ts()],
    },
    {
      // One bundled declaration per entry, written twice: TypeScript reads the format of a
      // declaration file from its extension, so the ESM entry needs a .d.mts next to the .d.ts.
      input,
      external,
      output: [
        { file: `./build/${name}.d.ts`, format: "es" },
        { file: `./build/${name}.d.mts`, format: "es" },
      ],
      plugins: [dts({ tsconfig: "./tsconfig.json" })],
    },
  ];
});
