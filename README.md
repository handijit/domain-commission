# @handijitcom/domain-commission

> Formerly `@handijit/domain-commission` 0.1.2 (unpublished); see [Migrating](#migrating-from-handijitdomain-commission).

[![npm version](https://img.shields.io/npm/v/@handijitcom/domain-commission.svg)](https://www.npmjs.com/package/@handijitcom/domain-commission)
[![license](https://img.shields.io/npm/l/@handijitcom/domain-commission.svg)](./LICENSE)

Commission and earned pay of Han Dijit's desktop programs (the service engine's `commission`
module), in plain TypeScript on `@handijitcom/data`'s contract layer: **pay rules**, **sales
commission plans**, **periods** computed from the facts an engine hands in and rounded once at
the result, their **approval and payment**, **differences**, **disputes**, the **statement**
(döküm) and the **extra payment list** the accounting export reads. Over them, what an engine
plugs in as it is: its **monthly periods** with their channels, the **rule record** and the
**screens** (the period wizard, the periods, a person's Prim tab).

- **Who uses it:** the service engine (Oto Servis, Telefon: labour percentage or per-job pay,
  stage shares, the 30-day return-job deduction; P1–P8), and later the membership engine
  (instructors: per session, hourly, per participant with a floor) and Satış Prim Hesaplama
  (versioned plans, tiers, product group multipliers, sales shares, invoice or collection
  accrual, clawback, leavers, team plans).
- **What it does not do:** the facts (labour lines of final invoices, sessions, sales lines) are
  the engine's; targets are `domain-goal`'s and handed in; the payroll file is the engine's. Every amount is gross, in lira.

## Table of contents

- [Requirements](#requirements)
- [Installation](#installation)
- [Quick start](#quick-start)
- [The service](#the-service)
- [An engine's periods](#an-engines-periods)
- [The rule record](#the-rule-record)
- [Screens](#screens)
- [Tables](#tables)
- [Errors](#errors)
- [Merged cards](#merged-cards)
- [Migrating from @handijit/domain-commission](#migrating-from-handijitdomain-commission)
- [License](#license)

## Requirements

- Node.js 24 or later (`node:sqlite`), or Electron's utility process.
- Peers: `@handijitcom/data` ^2.6.1, `@handijitcom/decimal` ^1, `@handijitcom/date` ^1,
  `@handijitcom/tr` ^1.1, `@handijitcom/app-kit` ^8.31.1, `@handijitcom/engine-kit` ^2.1,
  `@handijitcom/domain-employee` ^1.10 and `@handijitcom/domain-party` ^1.1; for `/react`,
  `@handijitcom/ui` ^4.16 and `react` ^19 (optional); for the döküm, `@handijitcom/doc-template` ^1 and
  `@handijitcom/document-theme` ^1.2 (optional, types only). A staff member is `domain-employee`'s `employee_staff` and a
  customer `domain-party`'s `party_contact`, both by foreign key: their migrations run first.

## Installation

```sh
npm install @handijitcom/domain-commission @handijitcom/data @handijitcom/decimal @handijitcom/date @handijitcom/tr @handijitcom/app-kit @handijitcom/engine-kit @handijitcom/domain-employee @handijitcom/domain-party
```

| Entry                                   | Where                                   | What                                                                                                                                  |
| --------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `@handijitcom/domain-commission`        | anywhere (main, data process, renderer) | vocabularies, texts, `CommissionError`, input checks, the calculation, the plan screens' figures, the bridge client                   |
| `@handijitcom/domain-commission/sqlite` | the data process                        | tables, migration, `COMMISSION_MODULE`, `createCommissionService`, `commissionPeriods`, `commissionPeriodOps`, `commissionRuleRecord` |
| `@handijitcom/domain-commission/react`  | a program's window                      | `CommissionProvider`, `CommissionPeriodWizard`, `CommissionPeriodsCard`, `CommissionTab`                                              |

## Quick start

```ts
import { DatabaseSync } from "node:sqlite";
import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import {
  createPartyStore,
  migratePartySchema,
} from "@handijitcom/domain-party/sqlite";
import {
  createEmployeeService,
  migrateEmployeeSchema,
} from "@handijitcom/domain-employee/sqlite";
import {
  createCommissionService,
  migrateCommissionSchema,
} from "@handijitcom/domain-commission/sqlite";

const db = new DatabaseSync(":memory:");
db.exec("PRAGMA foreign_keys = ON");
migrateDataTables(db);
migratePartySchema(db);
migrateEmployeeSchema(db);
migrateCommissionSchema(db);
const data = createDataContext(db);
const party = createPartyStore(data);
const employee = createEmployeeService(data, { contacts: party.contacts });
const commission = createCommissionService(data, { staff: employee.staff });

const ali = employee.staff.save({
  contactId: party.contacts.save({
    kind: "employee",
    name: "Ali Usta",
    openAccount: false,
  }).id,
});
commission.rules.save({
  name: "İşçilik cirosu %12,5",
  method: "percent",
  ratePpm: 125_000,
  returnWindowDays: 30,
});
const november = commission.periods.create({
  startsOn: "2026-11-01",
  endsOn: "2026-11-30",
  label: "Kasım 2026",
});
const { period } = commission.periods.compute(november.id, november.version, {
  facts: [
    {
      staffId: ali.id,
      date: "2026-11-12",
      sourceType: "commercialdocument.line",
      sourceId: "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c7f",
      amount: 123_460, // 1.234,60 TL labour, VAT excluded
    },
  ],
});
period.totalAmount; // 15433: 154,325 TL rounded once, half away from zero
```

## The service

`createCommissionService(data, { staff, texts?, onEvent? })` takes `@handijitcom/data`'s data
context and `domain-employee`'s staff cards (`employee.staff`, for names, personnel numbers and
the day a staff member left). Every write runs in the context's transaction; a refusal is a
`CommissionError` (see [Errors](#errors)); a stale version is data's `DataError`
(`VERSION_CONFLICT`); an engine's malformed fact is a `TypeError`. An update names the `version`
it read; a plan's new revision and a period's hand-written line move the plan's or the period's
version.

| Group       | Methods                                                                                                             |
| ----------- | ------------------------------------------------------------------------------------------------------------------- |
| `rules`     | `save`, `get`, `list`, `remove`                                                                                     |
| `plans`     | `save`, `get`, `list`, `remove`, `saveRevision`, `revision`, `revisionOn`                                           |
| `shares`    | `save`, `list`, `remove`                                                                                            |
| `periods`   | `create`, `get`, `list`, `preview`, `remove`, `compute`, `submit`, `approve`, `returnToDraft`, `reopen`, `markPaid` |
| `lines`     | `list`, `addAdjustment`, `removeAdjustment`                                                                         |
| `statement` | `get`                                                                                                               |
| `disputes`  | `open`, `get`, `list`, `startReview`, `decide`                                                                      |
| `payouts`   | `prepare`, `list`, `markExported`                                                                                   |

### Rules (rule periods)

A rule pays a fact by its method: `percent` (net amount × rate; labour revenue, lesson revenue),
`per_job` (a fixed amount per job, split among the job's staff by their net labour, equally when
it is 0), `hourly` (minutes × amount ÷ 60), `per_session`, `per_participant` (below
`minParticipants` the `floorAmount` is paid instead) and `stage_share` (a service's pay, a share of
its amount or a fixed amount, split by its stages' shares and each stage's part among its staff).
A rule may be a staff member's own, scoped by fact attributes (`{ repairType: ["mekanik"] }`,
`{ sessionType: ["grup"], branch: ["piyano"] }`) and dated; a fact is paid by the most specific
rule in force on its day (the staff member's own, then the most scope keys, then the oldest).
`returnWindowDays` is the return-job window. `basis` is the engine's own code of what the rule is
paid on (net or list price, invoiced or collected): the engine reads it when it makes a fact's
amount; the calculation does not.

A rule that changes within a period is two rules with dates (`validUntil`, `validFrom`): each day
is paid by the rule of that day. A final period keeps what it paid whatever its rules become.

### Periods and the calculation

A period is rule based (`planId` null) or a plan's, never overlapping another of the same kind.
`periods.compute(id, version, input)` replaces the period's computed lines (hand-written ones
stay):

- a rule period takes `facts` (`WorkFact`: staff, day inside the period, source, job, amount and
  discount, minutes, sessions, participants, stage, attributes; a return job's labour is
  `returnJob: true` and enters neither the base nor the jobs; a returned invoice's labour is a
  negative fact on the return's day) and `returns` (`ReturnFact`: the earlier job's staff give back
  what it paid them under a rule with a window, written to the period of the confirmation, once
  per earlier job and staff member, even when the earlier period is locked) and `refunds`
  (`RefundFact`: a source cancelled or refunded, whole or in `part`, takes back what it paid its
  staff, in the period of the refund's day; once per `refundId`, never more than was paid, and
  not again when a return job already took the job back);
- a plan period takes `sales` (`SalesFact`), `targets` (from `domain-goal`) and `participants`.
  The engine resolves the goal for the period's days (`goals.resolve`) and hands the entries to
  `targetsFromGoal(entries, { scope, participants })`: a staff member's target (`employee.staff`)
  is theirs; in a team plan a unit's target (`employee.department`) is the target of each
  participant whose `unitId` names the unit, and a staff member's own counts only for a
  participant (the unit's wins for the same product group). A manager over two units is two
  participants with one `staffId`: `compute` credits them both units' members, and their target
  is the sum of the units' targets, so the achievement is measured against both. What pays
  nobody comes back in `unused` with its reason (`subject_type`, `no_participant`, `duplicate`)
  for the wizard. The team's `memberIds` are still the engine's (the unit's staff, from
  `domain-employee`).

Every line keeps its exact value; each staff member's lines are rounded once, together, half away
from zero (`settle`), and handed back by the largest remainder so that they add up to the total
and each line is its exact value's floor or ceiling, never a kuruş or more away from it (P8): a
return deduction takes back what the job's line paid. A per-job amount and a
stage's part are split in kuruş within their job by `@handijitcom/decimal`'s `allocate`: a share
that divides evenly stays exact, the kuruş left go one each to the others, the largest first and
the first of equals before the rest (ORTAK §4, P7). A staff member's negative total is lifted to zero by a `carry_out` line and comes in
as `carry_in` in the next computed period of the same kind (P6). Each compute answers the lines
and `warnings` (no rule, no measure, no staff member, an unknown stage, a stage nobody worked, no
target, a sales line's shares over 100 %). While a dispute of the period is undecided, the period
is neither computed again nor removed (`periodHasDisputes`) and the disputed hand-written line
is not removed (`lineHasDispute`).

Statuses: `open` → `computed` → (`submit` → `in_approval` → `approve(step)` in order) →
`approved` (locked; `returnToDraft` only before the last approval, `reopen` after it) → `paid`
(`markPaid`). A period without steps is approved from `computed`. A correction after approval is
`lines.addAdjustment` in an open period, naming the period it corrects (M14 H3).

### Plans (Satış Prim Hesaplama)

`plans.saveRevision` saves the plan's terms from a day as a new revision; a period is computed
with the revision in force on its first day. Terms: basis (`revenue`, `gross_profit`,
`quantity`), accrual (`invoice`, or `collection`: earned at the invoice, vested as it is
collected, across periods), clawback days, the leaver rule (`pay` or `forfeit` what vests after
leaving), the overdue rule (an invoice past its due day by `overdueDays`, or doubtful, is `held`
or `forfeited`), tiers (from 0 % of the target, `whole` or `excess`), product group multipliers by
the invoice day, approval steps and the dispute threshold above which finance decides after the
manager. Shares credit a customer's (or one line's) sales to staff from a day: a share is that
fraction of the line (`measure × sharePpm / 10^6`; below 100 % in all, the rest is nobody's) and
the shares of one customer or line in force on any day add up to at most 100 % (`shares.save`
refuses more); a representative change closes the old share and starts a new one from its day. A team plan pays its participants (managers) on their
members' sales. A return takes back, within the clawback days, what the original line earned (or
vested, on collection) for the returned part. On collection, `collected` is net of refunds by the period's
end, so a refund in the same period lowers the vested base directly; a clawback line takes
back only what vested in earlier periods. `sampleCommission` (the rule screen's sample box,
both tier modes side by side) and `tierProgress` (the representative screen: the achievement, the
tier and what is left to the next) are pure.

### Statement, disputes and payouts

`statement.get(periodId, staffId?)` gives each staff member's lines and totals (base, earned,
commission, deductions, clawbacks, carried in and out, differences, jobs, payable). The döküm
(`commission-statement`, A4) is this package's `@handijitcom/doc-template` template:
`statementTemplate()` is installed in the program's template store under
`COMMISSION_STATEMENT_TEMPLATE_KEY` and `statementDocumentData({ statement, company, printedOn, stageLabel? })`
is the data it reads, styled by `@handijitcom/document-theme` (one page per staff member;
`stageLabel(code)` prints a stage share line's stage by its label, `onarim` as "Onarım", the
code when it gives none, and `sourceOf(line)` names a line's source in words, so no id is printed); a staff card deleted since is still read for its name and personnel number (the port's
`get(id, { deleted: true })`), as by `payouts.prepare`. A dispute of a line is opened by its staff member, taken up by the manager and decided; an
acceptance names its correction and an open period, where it is written as a difference.
`payouts.prepare` makes an approved period's extra payment list once (personnel number, name, pay
code, gross amount); `payouts.markExported` marks the rows a file took, once.

### The bridge

`COMMISSION_API_METHODS` names every method by its bridge name; `createCommissionDispatcher`
answers a renderer's `createCommissionClient` in the data process and refuses the writes while a
program is read only; `asCommissionClient` is the same round trip in one process.

## An engine's periods

`commissionPeriods(data, commission, options)` is an engine's months: it computes a period from
the facts the engine gathers, shows each person's pay with what it comes from, makes the period
final and hands the pay over.

```ts
const periods = commissionPeriods(data, commission, {
  facts: ({ startsOn, endsOn }, rules) => ({
    facts: labourOf(startsOn, endsOn),
    refunds: refundsOf(startsOn, endsOn),
  }),
  sourceOf: (line) => orderOf(line.jobId), // { reference: "IE000041 · 34 ABC 123", recordId }
  account: createStaffAccount(data, employee, { money, contacts }),
});
const ops = commissionPeriodOps(world, periods);
```

| Method                                          | What                                                                                     |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `list()`                                        | the rule periods, newest first                                                           |
| `month("2026-12")`                              | the month's period, if any, each person's pay and sources, and whether the month is over |
| `preview("2026-12")`                            | the month as a compute would make it now, with its warnings; nothing is written          |
| `compute({ id, version })`                      | computes the period again; `{ startsOn, endsOn, label? }` makes it first                 |
| `approve(id, version)`                          | makes a computed period final                                                            |
| `approveShown({ startsOn, endsOn, shown })`     | makes, computes and approves the days' period in one transaction                         |
| `reopen(id, version)`                           | takes the approval of a period not paid yet back                                         |
| `pay({ id, version, paidOn, method, accept? })` | pays an approved period, once (with `money`); `accept` answers the till's question       |
| `statement`, `basis`, `ofStaff`                 | the lines, each person's part by source, and a person's last twelve periods              |

- **A source is paid once.** A fact whose source (for a per-job rule, its job) an approved period
  already paid is left out with the warning `already_paid`; after a full refund it may be paid
  again. A sale paid as it is collected therefore names each collection as its source.
- **What is approved is what was shown.** The approval computes once more in its transaction and
  is refused (`periodChanged`) when anyone's pay is different. A preview and a compute take their
  lines from the same calculation. `approveShown` is told what was shown (`{ staffId, amount }` a
  person), writes nothing when it is refused, and answers the approved period when the same
  request comes again.
- **One way to pay.** With `account` (`domain-employee`'s `createStaffAccount`) the approval posts
  each person's pay to their staff account and it is paid from there. With `money` (the same port
  as the staff account's) the engine pays the period itself: one movement a person, marked paid in
  the same transaction. Both together are a `TypeError`; with neither the period is only final.
- **Undo.** A compute is one undo step. An approval is taken back with `reopen` (channel
  `commission.period.reopen`): the period is `computed` again and each person's pay leaves their
  account. It is refused when the period is paid (`periodPaid`), a later approved period builds on
  it (`periodCarriedOn`), or someone was paid it and would be left owing (`commissionPaidOut`). A
  payment is not undone: the correction is a refund or a difference in the next period.
- **Work done after the approval** is counted by the month's `leftOut`; `reopen` and a new approval
  take it in.

`commissionPeriodOps(world, periods, { module?, channel?, pay?, texts? })` serves them on the
channels `commissionPeriodChannels(prefix)` names (`commission.period.compute`,
`commission.month`…); `commissionPeriodOperations(prefix, { pay })` is their access for the
engine's channel list.

## The rule record

`commissionRuleRecord(commission, { scopes })` is the pay rule as `engine-kit`'s `RecordService`,
for `serviceRecordOps`; `COMMISSION_RULE_FIELDS` has its fields for `defineRecord`. `scopes` maps
an engine's list fields to the fact attributes they narrow (`{ services: "service" }`). `rate` is
a percentage with two decimals. A save keeps the fields it does not name, and a refusal names the
record's own fields.

## Screens

```tsx
<CommissionProvider
  call={call}
  person="Usta"
  job="İş emri"
  jobs="İş emirleri"
  base="İşçilik matrahı"
  onOpenPerson={openPerson}
  onOpenSource={openWorkOrder}
  onPrint={printStatement}
>
  <CommissionPeriodWizard onClose={back} />
</CommissionProvider>
```

- `CommissionPeriodWizard`: "Ayın primini hesapla", one screen: the month, each person's prim with
  its sources, the total and the approval. It opens on the last month that ended, or on `month`,
  and shows a month as soon as it is chosen; only the approval writes. An approved month is shown
  as it was, with "Prim dökümünü yazdır", how much work it left out and, until it is paid, "Onayı
  geri al".
- `CommissionPeriodsCard`: the periods with their state; with the provider's `pays`, "Öde".
- `CommissionTab`: a person's Prim tab, source by source.

Every sentence is in `COMMISSION_SCREEN_TEXTS` and changes with the provider's `texts`.

## Tables

Three schema steps (`COMMISSION_SCHEMA_SQL`, then `COMMISSION_RULE_BASIS_SQL`, which adds a rule's
`basis`, and `COMMISSION_LINE_INDEX_SQL`, an index of the lines); `COMMISSION_MODULE` gives the module to `engine-kit`'s
migration chain, after `party` and `employee`.

| Table                      | Class | What                                                                                            |
| -------------------------- | ----- | ----------------------------------------------------------------------------------------------- |
| `commission_rule`          | main  | a pay rule: method, basis, rate or amount, floor, return window, stages, scope, staff and dates |
| `commission_plan`          | main  | a sales commission plan: name, individual or team, period length                                |
| `commission_plan_revision` | main  | a revision of a plan's terms from its first day                                                 |
| `commission_tier`          | main  | a revision's tier: from an achievement to the next, its rate or unit amount                     |
| `commission_multiplier`    | main  | a product group's multiplier in a revision, by the invoice day                                  |
| `commission_share`         | main  | a customer's or a sales line's sales credited to a representative from a day                    |
| `commission_period`        | main  | a period: days, status, approval chain, payment                                                 |
| `commission_line`          | main  | a line of a period: base, deduction, clawback, carry in or out, difference                      |
| `commission_dispute`       | main  | a dispute of a line: reason, attachment, decisions, correction                                  |
| `commission_extra_payment` | main  | a row of an approved period's extra payment list, and the file it went to                       |

Amounts are kuruş in lira (`currency` pinned to TRY), rates and shares parts per million,
quantities ten thousandths. `commission_schema` (auxiliary) holds the module's schema version.
Polymorphic references are `<short name>.<entity>` (`commission.line`, `workorder.work_order`).

## Errors

A refusal is a `CommissionError`, `@handijitcom/data`'s `ServiceError`: a Turkish sentence
(`COMMISSION_TEXTS.errors`, a program lays its own words over them), the fields to correct, an
ORTAK §10 code and the refusal in `details.reason` (`COMMISSION_REFUSAL_CODES` maps each):

| Code            | Reasons                                                                                                                     |
| --------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `INVALID`       | `invalid` (with `fields`)                                                                                                   |
| `NOT_FOUND`     | `notFound`, `staffNotFound`, `planNotFound`, `periodNotFound`, `lineNotFound`, `disputeNotFound`                            |
| `CONFLICT`      | `periodOverlaps`, `periodChanged`, `disputeOpen`, `payoutExported`                                                          |
| `WRONG_STATUS`  | `periodNotComputed`, `periodStatus`, `periodNoSteps`, `approvalStep`, `disputeStatus`, `targetNotOpen`, `payoutNotApproved` |
| `BLOCKED`       | `noRevision`, `periodHasDisputes`, `lineHasDispute`, `lineNotManual`                                                        |
| `PERIOD_LOCKED` | `periodLocked`: an approved or paid period never changes; a correction is a difference line in a later period               |

## Merged cards

When two cards become one, `moveSubject(type, fromId, toId, reason?)` moves the customer's shares,
and the sources and jobs of commissions. Call it from domain-party's hooks, inside the merge's
transaction; a merge refused later takes everything back.

```ts
const party = createPartyStore(data, {
  onContactMerge: (from, to) => {
    service.moveSubject("party.contact", from, to);
  },
  onAccountMerge: (from, to) => {
    service.moveSubject("party.account", from, to);
  },
});
```

It answers `{ moved, merged }`; each moved row is journaled and keeps its version. A share naming
the same staff member in overlapping days, or taking the shares over the whole, stays as the kept
card had it; the other is soft-deleted (`merged` counts them).

## Migrating from @handijit/domain-commission

- Install `@handijitcom/domain-commission` and its `@handijitcom` peers; `@handijit/tr`'s day
  arithmetic is `@handijitcom/date`'s.
- `CommissionError.code` is ORTAK §10's code; the old code is `details.reason`, in camelCase
  (`PERIOD_LOCKED` → `periodLocked`, `INVALID_INPUT` → `invalid`).
- `COMMISSION_SCHEMA_V1_SQL` is `COMMISSION_SCHEMA_SQL`; a customer is `party_contact`.
- See [CHANGELOG.md](./CHANGELOG.md) for the rest.

## License

MIT
