// Checks the built entries against section 21: each imports only what its consumers provide (the
// pure entry the data contract's packages and app-kit's pure entry, sqlite the pure entry by its
// published name, data's sqlite entry and engine-kit, react the screens' packages), ES modules and CommonJS export the same
// names, and every path package.json promises exists.
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const ALLOWED_IMPORTS = {
  index: [
    /^@handijitcom\/app-kit$/,
    /^@handijitcom\/data$/,
    /^@handijitcom\/date$/,
    /^@handijitcom\/decimal$/,
  ],
  sqlite: [
    /^@handijitcom\/app-kit$/,
    /^@handijitcom\/data$/,
    /^@handijitcom\/data\/sqlite$/,
    /^@handijitcom\/engine-kit$/,
    /^@handijitcom\/engine-kit\/sqlite$/,
    /^@handijitcom\/tr$/,
    /^@handijitcom\/domain-commission$/,
  ],
  react: [
    /^react$/,
    /^react\/jsx-runtime$/,
    /^@handijitcom\/data$/,
    /^@handijitcom\/date$/,
    /^@handijitcom\/ui$/,
    /^@handijitcom\/app-kit$/,
    /^@handijitcom\/app-kit\/react$/,
    /^@handijitcom\/domain-commission$/,
  ],
};

// The react entry needs the peers a page has and is not loaded here.
const LOADED = Object.keys(ALLOWED_IMPORTS).filter(
  (entry) => entry !== "react"
);

const failures = [];
const fail = (message) => failures.push(message);

const IMPORT_PATTERN = /^import\s[\s\S]*?from\s+["']([^"']+)["'];?$/gm;
const REQUIRE_PATTERN = /require\(["']([^"']+)["']\)/g;

for (const [entry, allowed] of Object.entries(ALLOWED_IMPORTS)) {
  const esm = readFileSync(`build/${entry}.mjs`, "utf8");
  const cjs = readFileSync(`build/${entry}.cjs`, "utf8");
  const specifiers = [
    ...[...esm.matchAll(IMPORT_PATTERN)].map((match) => match[1]),
    ...[...cjs.matchAll(REQUIRE_PATTERN)].map((match) => match[1]),
  ];
  for (const specifier of new Set(specifiers)) {
    if (!allowed.some((pattern) => pattern.test(specifier))) {
      fail(
        `build/${entry}: imports "${specifier}", which its consumers may not have`
      );
    }
  }
}

// Same names from both formats. The entries import each other by the package's own name, which
// resolves to this package's build (self-reference through "exports").
const require = createRequire(import.meta.url);
for (const entry of LOADED) {
  const esmNames = Object.keys(
    await import(pathToFileURL(`build/${entry}.mjs`).href)
  ).sort();
  const cjsNames = Object.keys(require(`../build/${entry}.cjs`)).sort();
  if (JSON.stringify(esmNames) !== JSON.stringify(cjsNames)) {
    fail(
      `build/${entry}: ES module exports [${esmNames}] but CommonJS exports [${cjsNames}]`
    );
  }
}

const manifest = JSON.parse(readFileSync("package.json", "utf8"));
const promised = new Set([manifest.main, manifest.module, manifest.types]);
const collect = (target) => {
  if (typeof target === "string") promised.add(target);
  else if (target !== null && typeof target === "object") {
    Object.values(target).forEach(collect);
  }
};
collect(manifest.exports);
collect(manifest.typesVersions);
for (const path of promised) {
  if (!existsSync(path))
    fail(`package.json promises ${path}, which the build lacks`);
}

if (failures.length > 0) {
  for (const message of failures) console.error(`verify-build: ${message}`);
  process.exit(1);
}
console.log(
  `verify-build: ${Object.keys(ALLOWED_IMPORTS).length} entries, ${promised.size} promised paths OK`
);
