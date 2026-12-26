#!/bin/sh
# The gate measures the source; this measures the tarball a consumer installs. It packs the built
# package, installs the tarball into an empty project with its peers, loads every entry by its
# published name as an ES module and as CommonJS, and runs real work through each: the pure
# calculation, a migrated file with a staff card, a computed period and a refusal, a month through
# the period channels to the staff account, and the periods drawn on the server. Run it after
# `npm run build`. Network access is needed for the peers.
set -e

ROOT="$(pwd)"
TARBALL="$ROOT/$(npm pack --silent | tail -n 1)"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"; rm -f "$TARBALL"' EXIT
cd "$WORK"
npm init -y >/dev/null
npx --prefix "$ROOT" handijit-smoke-install "$ROOT" --tarball "$TARBALL" @handijitcom/app-kit \
  @handijitcom/data @handijitcom/date @handijitcom/decimal @handijitcom/tr @handijitcom/tr-codes \
  @handijitcom/domain-party @handijitcom/domain-attachment @handijitcom/domain-employee \
  @handijitcom/engine-kit @handijitcom/ui react react-dom react-bootstrap-icons

cat > esm.mjs <<'JS'
import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import { createPartyStore, migratePartySchema } from "@handijitcom/domain-party/sqlite";
import { createEmployeeService, createStaffAccount, migrateEmployeeSchema } from "@handijitcom/domain-employee/sqlite";
import { exact, isCommissionError, settle } from "@handijitcom/domain-commission";
import { commissionPeriodOps, commissionPeriods, commissionRuleRecord, createCommissionService, migrateCommissionSchema } from "@handijitcom/domain-commission/sqlite";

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
const account = createStaffAccount(data, employee, { contacts: party.contacts, money: { post: () => "m1", reverse: () => {} } });
const periods = commissionPeriods(data, commission, {
  account,
  facts: ({ startsOn }) => ({ facts: [{ staffId: ali.id, date: startsOn, sourceType: "commercialdocument.line", sourceId: "l2", amount: 200_000 }] }),
});
const ops = commissionPeriodOps({ isModuleOn: () => true, track: (_label, work) => data.transaction(work), transaction: (work) => data.transaction(work) }, periods);
const computed = ops["commission.period.compute"]({ startsOn: "2026-12-01", endsOn: "2026-12-31" });
const final = ops["commission.period.approve"]({ id: computed.value.period.id, version: computed.value.period.version });
if (!final.ok || employee.ledger.balance({ staffId: ali.id, month: "2026-12" }).remaining !== 25_000)
  throw new Error("ESM: the period flow is broken");
const rules = commissionRuleRecord(commission).list({ search: "işç", filters: {}, sort: { field: "name", direction: "asc" }, offset: 0, limit: 10 });
if (rules.total !== 1 || rules.rows[0].rate !== 1_250) throw new Error("ESM: the rule record is broken");
console.log("@handijitcom/domain-commission, /sqlite: ESM OK");
JS

cat > cjs.cjs <<'JS'
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { AppKitProvider } = require("@handijitcom/app-kit/react");
const { COMMISSION_SCREEN_TEXTS, CommissionPeriodsCard, CommissionProvider } = require("@handijitcom/domain-commission/react");
const { COMMISSION_TEXTS, validateRuleInput } = require("@handijitcom/domain-commission");
const { COMMISSION_SCHEMA_VERSION, COMMISSION_MODULE } = require("@handijitcom/domain-commission/sqlite");

if (validateRuleInput({ name: "", method: "percent", ratePpm: 1 }, COMMISSION_TEXTS).fields.name !== COMMISSION_TEXTS.fields.required)
  throw new Error("CJS: the pure entry is broken");
if (COMMISSION_SCHEMA_VERSION !== 3 || COMMISSION_MODULE.after.join() !== "party,employee")
  throw new Error("CJS: the sqlite entry is broken");
const html = renderToStaticMarkup(createElement(AppKitProvider, null,
  createElement(CommissionProvider, { call: () => Promise.reject(new Error("no bridge")) }, createElement(CommissionPeriodsCard))));
if (!html.includes(COMMISSION_SCREEN_TEXTS.periods.title)) throw new Error("CJS: the react entry is broken");
console.log("@handijitcom/domain-commission, /sqlite, /react: CJS OK");
JS

node esm.mjs
node cjs.cjs
