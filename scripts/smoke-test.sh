#!/bin/sh
# The gate measures the source; this measures the tarball a consumer installs. It packs the built
# package, installs the tarball into an empty project with its peers, loads every entry by its
# published name as an ES module and as CommonJS, and runs real work through each: the pure
# calculation, a migrated file with a staff card, a computed period and a refusal. Run it after
# `npm run build`. Network access is needed for the peers.
set -e

ROOT="$(pwd)"
TARBALL="$ROOT/$(npm pack --silent | tail -n 1)"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"; rm -f "$TARBALL"' EXIT
cd "$WORK"
npm init -y >/dev/null
npm install --ignore-scripts --no-audit --no-fund --loglevel=error \
  "$TARBALL" "@handijitcom/app-kit@^2.0.0" "@handijitcom/data@^2.1.0" \
  "@handijitcom/date@^1.0.0" "@handijitcom/decimal@^1.0.0" "@handijitcom/tr@^1.1.0" \
  "@handijitcom/tr-codes@^1.0.0" "@handijitcom/domain-party@^1.3.0" \
  "@handijitcom/domain-attachment@^1.2.0" "@handijitcom/domain-employee@^1.1.0"

cat > esm.mjs <<'JS'
import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import { createPartyStore, migratePartySchema } from "@handijitcom/domain-party/sqlite";
import { createEmployeeService, migrateEmployeeSchema } from "@handijitcom/domain-employee/sqlite";
import { exact, isCommissionError, settle } from "@handijitcom/domain-commission";
import { createCommissionService, migrateCommissionSchema } from "@handijitcom/domain-commission/sqlite";

if (settle([exact(1, 2), exact(1, 2)]).join() !== "1,0") throw new Error("ESM: the pure entry is broken");

const db = new DatabaseSync(":memory:");
migrateDataTables(db);
migratePartySchema(db);
migrateEmployeeSchema(db);
migrateCommissionSchema(db);
const data = createDataContext(db);
const party = createPartyStore(data);
const employee = createEmployeeService(data, { contacts: party.contacts });
const commission = createCommissionService(data, { staff: employee.staff });
const ali = employee.staff.save({ contactId: party.contacts.save({ kind: "employee", name: "Ali", openAccount: false }).id });
commission.rules.save({ name: "İşçilik", method: "percent", ratePpm: 125_000, returnWindowDays: 30 });
const november = commission.periods.create({ startsOn: "2026-11-01", endsOn: "2026-11-30", label: "Kasım" });
const { period } = commission.periods.compute(november.id, november.version, {
  facts: [{ staffId: ali.id, date: "2026-11-12", sourceType: "commercialdocument.line", sourceId: "l1", amount: 123_460 }],
});
if (period.totalAmount !== 15_433) throw new Error("ESM: the sqlite entry is broken");
const approved = commission.periods.approve(period.id, period.version);
try {
  commission.periods.compute(approved.id, approved.version, {});
  throw new Error("ESM: a locked period was computed");
} catch (error) {
  if (!isCommissionError(error) || error.code !== "PERIOD_LOCKED") throw error;
}
console.log("@handijitcom/domain-commission, /sqlite: ESM OK");
JS

cat > cjs.cjs <<'JS'
const { COMMISSION_TEXTS, validateRuleInput } = require("@handijitcom/domain-commission");
const { COMMISSION_SCHEMA_VERSION, COMMISSION_MODULE } = require("@handijitcom/domain-commission/sqlite");

if (validateRuleInput({ name: "", method: "percent", ratePpm: 1 }, COMMISSION_TEXTS).fields.name !== COMMISSION_TEXTS.fields.required)
  throw new Error("CJS: the pure entry is broken");
if (COMMISSION_SCHEMA_VERSION !== 1 || COMMISSION_MODULE.after.join() !== "party,employee")
  throw new Error("CJS: the sqlite entry is broken");
console.log("@handijitcom/domain-commission, /sqlite: CJS OK");
JS

node esm.mjs
node cjs.cjs
