import { fillText, mergeTexts, todayIso } from "@handijitcom/app-kit";
import type { DataContext } from "@handijitcom/data/sqlite";
import type { StaffAccount } from "@handijitcom/domain-employee";
import type { StaffMoneyPort } from "@handijitcom/domain-employee/sqlite";
import {
  COMMISSION_TEXTS,
  commissionError,
  monthDays,
  periodLabel,
  pickRule,
} from "@handijitcom/domain-commission";
import type {
  CommissionBasis,
  CommissionBasisSource,
  CommissionPeriods,
  CommissionSource,
  CommissionTextOverrides,
  ComputeResult,
  ComputeWarning,
  Line,
  Period,
  PeriodDays,
  PeriodFacts,
  Rule,
  RuleReader,
  Statement,
  WorkFact,
} from "@handijitcom/domain-commission";

import type { CommissionService } from "./service";

/** The source a person's pay of a period is posted and paid under: `<period>:<staff>`. */
const COMMISSION_STATEMENT = "commission.statement";

/** The periods a person's page looks back over. */
const STAFF_PERIODS = 12;

/** What an engine gives its periods. */
type CommissionPeriodsOptions = {
  /**
   * The period's facts, returns and refunds. A source is paid once: a fact whose source an
   * approved period already paid is left out with a warning (`already_paid`), so a sale paid as
   * it is collected names each collection, not the sale.
   */
  readonly facts: (days: PeriodDays, rules: RuleReader) => PeriodFacts;
  /** A line's source in the user's words; none for a line that has none (a carry). */
  readonly sourceOf?: (line: Line) => CommissionSource | null;
  /** The staff account (`createStaffAccount`): an approved period posts each person's pay to it. */
  readonly account?: Pick<StaffAccount, "postCommission">;
  /** The till and the bank, for an engine that pays its periods itself; never with `account`. */
  readonly money?: Pick<StaffMoneyPort, "post">;
  /** The company's time zone, where today is taken. Default `Europe/Istanbul`. */
  readonly timeZone?: string;
  /** The program's words over `COMMISSION_TEXTS`, as `createCommissionService` takes them. */
  readonly texts?: CommissionTextOverrides;
};

/** Each person's pay of a statement, to tell whether two of them pay the same. */
const payOf = (statement: Statement): string =>
  JSON.stringify(
    statement.entries
      .filter((entry) => entry.payableAmount !== 0)
      .map((entry) => [entry.staffId, entry.payableAmount])
      .sort()
  );

/**
 * An engine's commission periods over the service: computed from the facts the engine gathers,
 * made final once and then never changed, posted to the staff account or paid from the till.
 */
const commissionPeriods = (
  context: DataContext,
  service: CommissionService,
  {
    facts: gather,
    sourceOf = () => null,
    account,
    money,
    timeZone = "Europe/Istanbul",
    texts: overrides,
  }: CommissionPeriodsOptions
): CommissionPeriods => {
  if (account !== undefined && money !== undefined)
    throw new TypeError(
      "commissionPeriods: a period is paid through the staff account or through money, not both"
    );
  const texts = mergeTexts(COMMISSION_TEXTS, overrides);

  /** What approved periods paid for a source, less what refunds took back. */
  const paid = context.db.prepare(
    `SELECT coalesce(sum(l.amount), 0) AS total FROM commission_line l
       JOIN commission_period p ON p.id = l.period_id
      WHERE l.deleted_at IS NULL AND p.deleted_at IS NULL AND l.rule_id IS NOT NULL
        AND p.status IN ('approved', 'paid')
        AND ((l.kind = 'base' AND l.source_type = ? AND l.source_id = ?)
          OR (l.kind = 'clawback' AND l.ref_type = ? AND l.ref_id = ?))`
  );
  const isPaid = (type: string, id: string): boolean =>
    (paid.get(type, id, type, id) as { total: number }).total > 0;

  const required = (id: string): Period => {
    const period = service.periods.get(id);
    if (period === null || period.planId !== null)
      throw commissionError(texts, "periodNotFound");
    return period;
  };

  const list = (): Period[] => service.periods.list({ planId: null });

  const run = (period: Period): ComputeResult => {
    const active = service.rules.list({ active: true });
    const ruleOf = (fact: WorkFact): Rule | undefined => pickRule(active, fact);
    const { facts, returns, refunds } = gather(
      { startsOn: period.startsOn, endsOn: period.endsOn },
      { active, ruleOf }
    );
    const warnings: ComputeWarning[] = [];
    const due = facts.filter((fact) => {
      // A return job pays nothing, and a negative fact takes back.
      if (
        fact.returnJob === true ||
        (fact.amount ?? 0) - (fact.discount ?? 0) < 0
      )
        return true;
      const isJob = ruleOf(fact)?.method === "per_job";
      const isDue = !isPaid(
        (isJob ? fact.jobType : null) ?? fact.sourceType,
        (isJob ? fact.jobId : null) ?? fact.sourceId
      );
      if (!isDue)
        warnings.push({
          code: "already_paid",
          sourceType: fact.sourceType,
          sourceId: fact.sourceId,
          staffId: fact.staffId,
        });
      return isDue;
    });
    const result = service.periods.compute(period.id, period.version, {
      facts: due,
      ...(returns === undefined ? {} : { returns }),
      ...(refunds === undefined ? {} : { refunds }),
    });
    return { ...result, warnings: [...warnings, ...result.warnings] };
  };

  const compute: CommissionPeriods["compute"] = (input) =>
    context.transaction(() =>
      run(
        "id" in input
          ? { ...required(input.id), version: input.version }
          : service.periods.create({
              startsOn: input.startsOn,
              endsOn: input.endsOn,
              label: input.label?.trim() || periodLabel(input),
            })
      )
    );

  const approve: CommissionPeriods["approve"] = (id, version) =>
    context.transaction(() => {
      const period = { ...required(id), version };
      const shown = payOf(service.statement.get(id));
      const current =
        period.status === "computed" ? run(period).period : period;
      if (payOf(service.statement.get(id)) !== shown)
        throw commissionError(texts, "periodChanged", { label: period.label });
      const approved = service.periods.approve(id, current.version);
      account?.postCommission({
        periodId: approved.id,
        label: approved.label,
        endsOn: approved.endsOn,
        lines: service.statement
          .get(id)
          .entries.map(({ staffId, payableAmount }) => ({
            staffId,
            amount: payableAmount,
          })),
      });
      return approved;
    });

  const pay: CommissionPeriods["pay"] = ({ id, version, paidOn, method }) => {
    if (money === undefined)
      throw new TypeError(
        "commissionPeriods: pay needs money; with the staff account a person is paid from it"
      );
    return context.transaction(() => {
      required(id);
      // Marked first: a period that is not approved, or already paid, moves no money.
      const period = service.periods.markPaid(id, version, { paidOn });
      for (const { staffId, name, payableAmount } of service.statement.get(id)
        .entries)
        if (payableAmount > 0)
          money.post({
            direction: "out",
            method,
            amount: payableAmount,
            date: paidOn,
            partyName: name,
            category: texts.periods.paymentCategory,
            description: fillText(texts.periods.payment, {
              label: period.label,
              name,
            }),
            sourceType: COMMISSION_STATEMENT,
            sourceId: `${period.id}:${staffId}`,
          });
      return period;
    });
  };

  const statement: CommissionPeriods["statement"] = (id, staffId) =>
    service.statement.get(
      required(id).id,
      ...(staffId === undefined ? [] : [staffId])
    );

  const basis: CommissionPeriods["basis"] = (id, staffId) =>
    statement(id, staffId).entries.map((entry): CommissionBasis => {
      const sources = new Map<string, CommissionBasisSource>();
      for (const line of entry.lines) {
        const named = sourceOf(line);
        const key =
          line.jobId === null
            ? (named?.recordId ?? line.id)
            : `${line.jobType as string}|${line.jobId}`;
        const known = sources.get(key);
        sources.set(key, {
          reference: named?.reference ?? line.note,
          recordId: named?.recordId ?? null,
          baseAmount:
            (known?.baseAmount ?? 0) +
            (line.kind === "base" ? line.baseAmount : 0),
          amount: (known?.amount ?? 0) + line.amount,
        });
      }
      return {
        staffId: entry.staffId,
        name: entry.name,
        jobs: entry.jobs,
        baseAmount: entry.baseAmount,
        commissionAmount: entry.commissionAmount,
        deductionAmount: entry.deductionAmount + entry.clawbackAmount,
        payableAmount: entry.payableAmount,
        sources: [...sources.values()],
      };
    });

  return Object.freeze({
    list,
    month: (month) => {
      const days = monthDays(month);
      const period =
        list().find(
          (each) =>
            each.startsOn === days.startsOn && each.endsOn === days.endsOn
        ) ?? null;
      return {
        month,
        ...days,
        label: periodLabel(days),
        isOver: todayIso(context.now(), timeZone) > days.endsOn,
        period,
        entries: period === null ? [] : basis(period.id),
      };
    },
    compute,
    approve,
    pay,
    statement,
    basis,
    ofStaff: (staffId) =>
      list()
        .slice(0, STAFF_PERIODS)
        .flatMap((period) =>
          basis(period.id, staffId).map(({ payableAmount, sources }) => ({
            periodId: period.id,
            label: period.label,
            startsOn: period.startsOn,
            endsOn: period.endsOn,
            status: period.status,
            payableAmount,
            sources,
          }))
        ),
    sourceOf,
  } satisfies CommissionPeriods);
};

export { commissionPeriods };
export type { CommissionPeriodsOptions };
