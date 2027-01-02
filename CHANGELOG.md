# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the package follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.8.1] - 2027-01-02

### Changed

- Requires `@handijitcom/ui` 4.36.3.

### Fixed

- A long name and a person's many jobs take a second line in `CommissionPeriodWizard` and `CommissionTab`: the amounts
  beside them no longer leave a window of 1280 pixels.

## [1.8.0] - 2026-12-28

### Added

- A period is paid from a till that has not the money, once the user says so: `periods.pay` and the channel
  `commission.period.pay` take `accept`, the words of the questions said yes to, and give it to every movement
  (`StaffMoneyMovement.accept`). `CommissionPeriodsCard`'s payment asks the treasury's question with "Düzelt" and
  "Evet, yine de" instead of stopping at the refusal.

### Changed

- Requires `@handijitcom/app-kit` 8.31.1 and `@handijitcom/domain-employee` 1.10.0.

## [1.7.0] - 2026-12-28

### Added

- An approval is taken back while the prim is not paid: `periods.reopen(id, version)`, `commissionPeriods(...).reopen`
  and the channel `commission.period.reopen`; "Onayı geri al" on `CommissionPeriodWizard`. Each person's pay leaves
  their staff account. Refused with `periodPaid`, `periodCarriedOn`, `commissionPaidOut` or `payoutExported`. The
  staff account's `unpostCommission` comes with `@handijitcom/domain-employee` 1.9.0.
- `CommissionMonth.leftOut`: how much work was done after a month's approval and is in no approved period; the wizard
  says so and how to take it in.
- Event `commission.period.reopened`; `calculateBaseLines`, what the work earns before refunds and return jobs.

## [1.6.2] - 2026-12-26

### Fixed

- "Prim dökümünü yazdır" says it is at work until the answer and takes no second press: `CommissionProvider`'s `onPrint`
  may answer a promise. One that returns nothing works as before.

### Changed

- Requires `@handijitcom/app-kit` 8.25.1.

## [1.6.1] - 2026-12-26

### Changed

- Schema step 3 (`COMMISSION_LINE_INDEX_SQL`): an index of `commission_line` for what is carried on.
- `periods.list` takes `startsOn` and `endsOn`.

### Fixed

- A month's preview, compute and approval read every line of every approved month once for each of its facts and each
  of its refunds. What was paid is asked in one question, every question finds its lines by an index, and a job's source
  and a person's card are read once. The amounts are the same.

## [1.6.0] - 2026-12-26

### Added

- `commission.period.preview` (`commissionPeriods(…).preview(month)`, `periods.preview`): a month as a compute would make
  it now, by the same calculation, with nothing written; it answers in a read-only program too.
- `commission.period.approve` also takes `{ startsOn, endsOn, shown }` (`approveShown`): the period is made, computed and
  approved in one transaction, refused with nothing written when anyone's pay is not what was shown. The same request
  again answers the approved period. `{ id, version }` works as before.
- `COMMISSION_SCREEN_TEXTS.wizard`: `computing` and `renewed`.

### Changed

- `CommissionPeriodWizard` is one screen: the month, the people, the total and the approval. The chosen month is shown at
  once and written only by "Primi onayla"; the sentence that says the month will be locked stands beside the button.
  After a refused approval the figures are read again. "Prim dökümünü yazdır" is on an approved month. The name, the
  props and the test ids are the same. The engine must answer `commission.period.preview` (`commissionPeriodOps` does).
- Requires `@handijitcom/app-kit` 8.21.

### Fixed

- `CommissionPeriodWizard`: "Tamam" of a final month works while the program is read-only.

## [1.5.4] - 2026-12-24

### Changed

- The tables' number and money columns say why they are not edited (`readOnly`, ui 4.24 `DataTable`), so an engine's
  screens pass `undeclaredCells`. Requires `@handijitcom/ui` 4.24.

### Fixed

- `CommissionPeriodWizard`: a refusal after its page was left was said twice, by the package and by app-kit's `Wizard`.
  The wizard alone says it; `@handijitcom/app-kit` 8.8 or newer is needed.

## [1.5.3] - 2026-12-22

### Fixed

- `CommissionPeriodWizard` calls `onClose` only while it is on screen: whoever opened another page before the
  approval was written was pulled back. A refusal that comes after they left is said in a notice.

## [1.5.2] - 2026-12-22

### Changed

- `@handijitcom/app-kit` 8 is accepted beside 7: nothing this package uses changed in it.

## [1.5.1] - 2026-12-22

### Fixed

- No button of the package sends the form it stands in by itself: each says its type, and lint
  (`handijit/button-has-type`, `@handijitcom/config` 1.6) refuses one that does not.

## [1.5.0] - 2026-12-22

### Added

- `moveSubject(type, fromId, toId, reason?)`: when two cards become one, moves the customer's
  shares, and the sources and jobs of commissions inside the merge's transaction (`SubjectMover`,
  `SubjectMove`). A share naming the same staff member in overlapping days, or taking the shares
  over the whole, stays as the kept card had it; the other is soft-deleted (`merged` counts them).

## [1.4.0] - 2026-12-22

### Added

- `/sqlite`: `commissionPeriods`, an engine's periods over the service: `month`, `compute`,
  `approve`, `pay`, `statement`, `basis` and `ofStaff`. The approval posts to the staff account
  (`account`) or the period is paid through `money`; a source an approved period paid is not paid
  again (`already_paid`); what changed since the compute refuses the approval (`periodChanged`).
- `/sqlite`: `commissionPeriodOps`, their channels; `commissionPeriodChannels` and
  `commissionPeriodOperations` name them in the pure entry.
- `/sqlite`: `commissionRuleRecord`, the pay rule as engine-kit's `RecordService`, with
  `COMMISSION_RULE_FIELDS`.
- `/react`: `CommissionProvider`, `CommissionPeriodWizard`, `CommissionPeriodsCard`,
  `CommissionTab` and `COMMISSION_SCREEN_TEXTS`.
- `ComputeInput.refunds` (`RefundFact`): a cancelled or refunded source takes back what it paid,
  whole or in part, also from a final period; never twice with a return job.
- A rule's `basis`: schema step 2 (`COMMISSION_RULE_BASIS_SQL`).
- `statementDocumentData` takes `sourceOf`, which names a line's source in words.
- `monthDays`, `periodLabel` and `isPeriodMonth`.

### Changed

- `pickRule` answers the rule type it was given.
- Peers: `@handijitcom/engine-kit` ^2.1 is new; `@handijitcom/ui` ^4.16 and `react` ^19 are
  optional, for `/react`; `@handijitcom/data` ^2.6.1, `@handijitcom/domain-employee` ^1.5 and
  `@handijitcom/app-kit` ^7 are the lowest versions.

## [1.3.4] - 2026-12-19

### Changed

- Works with `@handijitcom/app-kit` 7 (peer `|| ^7.0.0`): the license-key model (D43) changes only
  a program's start, frame and settings, nothing this package uses.
- Doc comments name the license (not the trial or the subscription) as what makes the program read-only.

## [1.3.3] - 2026-12-18

### Changed

- Works with `@handijitcom/app-kit` 6 (peer `|| ^6.0.0`): Back is now the shell's (owner, 18 Dec 2026, S1).

## [1.3.2] - 2026-12-16

### Changed

- Accepts `@handijitcom/app-kit` 5 (peer `^1.0.0 || ^2.0.0 || ^3.0.0 || ^4.0.0 || ^5.0.0`): 5 changes only the program frame
  (D41: Eklentiler in the menu, the sign-in gate), nothing this package uses.

## [1.3.1] - 2026-12-15

### Changed

- Accepts `@handijitcom/app-kit` 4 (peer `^1.0.0 || ^2.0.0 || ^3.0.0 || ^4.0.0`): 4.0 removed only the feature
  switches and the menu limit, which this package never used.

## [1.3.0] - 2026-12-15

### Changed

- Accepts `@handijitcom/app-kit` 3 (peer `^1.0.0 || ^2.0.0 || ^3.0.0`); tests run
  against it. The smoke test installs the peers at the lockfile's versions
  (`@handijitcom/config`'s `handijit-smoke-install`).

## [1.2.0] - 2026-12-15

### Changed

- Accepts the new majors; tests and the smoke test run against ui 4 and app-kit 2. Peers:
  `@handijitcom/app-kit` `^1.0.0 || ^2.0.0`.

## [1.1.0] - 2026-12-13

### Added

- **`statementDocumentData`'s `stageLabel`**: a stage's label by its code (`onarim` →
  "Onarım"). The calculation writes a `stage_share` rule's line note as the stage's code; the
  statement now prints the caller's label for it (a base line's note only), and the code when
  there is no function or no label.

## [1.0.0] - 2026-12-12

First release under the `@handijitcom` scope: previously `@handijit/domain-commission` 0.1.2,
unpublished and used by no program, rebuilt against the service engine's `commission` module.
The two entries are the same (`@handijitcom/domain-commission`, `/sqlite`). An archive build
(with its archive peers) and this one were run side by side on 28,000 random calls of the pure
functions and 40 random SQLite worlds (rule and plan periods over three months); they differ only
where a split's leftover kuruş go and where a job comes back twice (below). Period totals are
otherwise the same to the kuruş.

### Changed

- **Renamed** to `@handijitcom/domain-commission` on `@handijitcom/data` 2.1, `decimal` 1,
  `date` 1 (day arithmetic, formerly `@handijit/tr`'s), `tr` 1.1, `app-kit` 1,
  `domain-employee` 1 and `domain-party` 1.1; a customer is `party_contact`.
- Refusals use ORTAK §10's codes (`INVALID`, `NOT_FOUND`, `CONFLICT`, `WRONG_STATUS`, `BLOCKED`,
  `PERIOD_LOCKED`) with the refusal in `details.reason` (the old code in camelCase);
  `COMMISSION_REFUSAL_CODES` maps each. An undecided dispute of a hand-written line is its own
  reason (`lineHasDispute`, `BLOCKED`).
- One schema step, `COMMISSION_SCHEMA_SQL` (was `COMMISSION_SCHEMA_V1_SQL`), and
  `COMMISSION_SCHEMA_STEPS`.
- A per-job amount and a stage's part are split by `decimal` 1's `allocate` (ORTAK §4): the
  kuruş left go one each to the shares that do not divide evenly, not all to one share.
- A plan's new revision and a period's hand-written line (an adjustment, an accepted dispute's
  difference, a removal) move the plan's or the period's version (`parts_changes`), so a form
  that read it before is refused with `VERSION_CONFLICT`.
- Rules pick the oldest of equals by code-point order of their instants and ids, not the
  computer's locale.

### Added

- `COMMISSION_MODULE` for `engine-kit`'s migration chain, after `party` and `employee`.
- The döküm (`commission-statement`, A4) as a `@handijitcom/doc-template` template
  (`statementTemplate`, `COMMISSION_STATEMENT_TEMPLATE_KEY`) over `statement.get`'s data
  (`statementDocumentData`), styled by `@handijitcom/document-theme`: one page per staff member.
  Both are optional peers, read for their types only.
- `SalesFact.collected` is documented as net of refunds by the period's end: a refund in the same
  period lowers the vested base; a clawback takes back only what vested in earlier periods.

### Fixed

- Two returns of one job in a period crashed the compute (`TypeError` on the first return's
  deduction line); an earlier job's pay is now taken back once per staff member, however many
  returns name it, in the same period or a later one.

### Removed

- The `program-tools` contract step and its dev dependency (D10).

[Unreleased]: https://github.com/handijit/domain-commission/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/handijit/domain-commission/releases/tag/v1.0.0
