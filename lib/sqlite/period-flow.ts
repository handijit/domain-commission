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
  ComputeInput,
  ComputeResult,
  ComputeWarning,
  Line,
  Period,
  PeriodDays,
  PeriodFacts,
  Rule,
  RuleReader,
  ShownPay,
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

/** Each person's pay, to tell whether two lists of them pay the same. */
const payOf = (pays: readonly ShownPay[]): string =>
  JSON.stringify(
    pays
      .filter(({ amount }) => amount !== 0)
      .map(({ staffId, amount }) => [staffId, amount])
      .sort()
  );

const paysOf = (entries: Statement["entries"]): ShownPay[] =>
  entries.map(({ staffId, payableAmount }) => ({
    staffId,
    amount: payableAmount,
  }));

const isFinal = ({ status }: Period): boolean =>
  status === "approved" || status === "paid";

/** Whether a period is no draft any more: it is shown as it is stored. */
const isSettled = (period: Period): boolean =>
  !["open", "computed"].includes(period.status);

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

  /**
   * What approved periods paid for each source of a list and what refunds took back of it. The
   * list is one question, each source found by its index: a month has thousands of them.
   */
  const paidBy = (kind: "base" | "clawback", column: "source" | "ref") =>
    context.db.prepare(
      `SELECT l.${column}_id AS id, sum(l.amount) AS total
         FROM json_each(?2) asked
         CROSS JOIN commission_line l ON l.${column}_type = ?1 AND l.${column}_id = asked.value
         CROSS JOIN commission_period p ON p.id = l.period_id
        WHERE l.deleted_at IS NULL AND l.${column}_id IS NOT NULL AND l.kind = '${kind}'
          AND l.rule_id IS NOT NULL AND p.deleted_at IS NULL AND p.status IN ('approved', 'paid')
        GROUP BY l.${column}_id`
    );
  const paidParts = [paidBy("base", "source"), paidBy("clawback", "ref")];
  type Source = readonly [type: string, id: string];
  const keyOf = ([type, id]: Source): string => `${type}|${id}`;
  /** Those of the sources that approved periods paid something for, by `keyOf`. */
  const paidOf = (sources: readonly Source[]): ReadonlySet<string> => {
    const byType = new Map<string, Set<string>>();
    for (const [type, id] of sources)
      byType.set(type, (byType.get(type) ?? new Set()).add(id));
    const totals = new Map<string, number>();
    for (const [type, ids] of byType)
      for (const part of paidParts)
        for (const { id, total } of part.all(
          type,
          JSON.stringify([...ids])
        ) as { id: string; total: number }[]) {
          const key = keyOf([type, id]);
          totals.set(key, (totals.get(key) ?? 0) + total);
        }
    return new Set(
      [...totals].filter(([, total]) => total > 0).map(([key]) => key)
    );
  };

  const required = (id: string): Period => {
    const period = service.periods.get(id);
    if (period === null || period.planId !== null)
      throw commissionError(texts, "periodNotFound");
    return period;
  };

  const list = (): Period[] => service.periods.list({ planId: null });

  const ofDays = ({ startsOn, endsOn }: PeriodDays): Period | null =>
    service.periods.list({ planId: null, startsOn, endsOn })[0] ?? null;

  /** What the days are computed from, and what of it an approved period already paid. */
  const work = (
    days: PeriodDays
  ): { input: ComputeInput; paidBefore: ComputeWarning[] } => {
    const active = service.rules.list({ active: true });
    const ruleOf = (fact: WorkFact): Rule | undefined => pickRule(active, fact);
    const { facts, returns, refunds } = gather(
      { startsOn: days.startsOn, endsOn: days.endsOn },
      { active, ruleOf }
    );
    const sources = facts.map((fact): Source => {
      const isJob = ruleOf(fact)?.method === "per_job";
      return [
        (isJob ? fact.jobType : null) ?? fact.sourceType,
        (isJob ? fact.jobId : null) ?? fact.sourceId,
      ];
    });
    const paid = paidOf(sources);
    const paidBefore: ComputeWarning[] = [];
    const due = facts.filter((fact, index) => {
      // A return job pays nothing, and a negative fact takes back.
      if (
        fact.returnJob === true ||
        (fact.amount ?? 0) - (fact.discount ?? 0) < 0 ||
        !paid.has(keyOf(sources[index] as Source))
      )
        return true;
      paidBefore.push({
        code: "already_paid",
        sourceType: fact.sourceType,
        sourceId: fact.sourceId,
        staffId: fact.staffId,
      });
      return false;
    });
    return {
      input: {
        facts: due,
        ...(returns === undefined ? {} : { returns }),
        ...(refunds === undefined ? {} : { refunds }),
      },
      paidBefore,
    };
  };

  const run = (period: Period): ComputeResult => {
    const { input, paidBefore } = work(period);
    const result = service.periods.compute(period.id, period.version, input);
    return { ...result, warnings: [...paidBefore, ...result.warnings] };
  };

  const open = (days: PeriodDays, label?: string): Period =>
    service.periods.create({
      startsOn: days.startsOn,
      endsOn: days.endsOn,
      label: label?.trim() || periodLabel(days),
    });

  const compute: CommissionPeriods["compute"] = (input) =>
    context.transaction(() =>
      run(
        "id" in input
          ? { ...required(input.id), version: input.version }
          : open(input, input.label)
      )
    );

  /** Approves a period that was just computed, when it pays what was shown. */
  const settle = (
    { id, version, label }: Period,
    shown: readonly ShownPay[]
  ): Period => {
    const pays = paysOf(service.statement.get(id).entries);
    if (payOf(pays) !== payOf(shown))
      throw commissionError(texts, "periodChanged", { label });
    const approved = service.periods.approve(id, version);
    account?.postCommission({
      periodId: approved.id,
      label: approved.label,
      endsOn: approved.endsOn,
      lines: pays,
    });
    return approved;
  };

  const approve: CommissionPeriods["approve"] = (id, version) =>
    context.transaction(() => {
      const period = { ...required(id), version };
      const shown = paysOf(service.statement.get(id).entries);
      return settle(
        period.status === "computed" ? run(period).period : period,
        shown
      );
    });

  const approveShown: CommissionPeriods["approveShown"] = ({
    shown,
    ...days
  }) =>
    context.transaction(() => {
      const known = ofDays(days);
      if (
        known !== null &&
        isFinal(known) &&
        payOf(paysOf(service.statement.get(known.id).entries)) === payOf(shown)
      )
        return known;
      return settle(run(known ?? open(days)).period, shown);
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

  const basisOf = (entries: Statement["entries"]): CommissionBasis[] =>
    entries.map((entry): CommissionBasis => {
      const jobs = new Map<string, { last: Line; base: number; pay: number }>();
      for (const line of entry.lines) {
        // A job's lines are one source; a line of no job is known by the record it opens.
        const key =
          line.jobId === null
            ? (sourceOf(line)?.recordId ?? line.id)
            : `${line.jobType as string}|${line.jobId}`;
        const known = jobs.get(key);
        jobs.set(key, {
          last: line,
          base:
            (known?.base ?? 0) + (line.kind === "base" ? line.baseAmount : 0),
          pay: (known?.pay ?? 0) + line.amount,
        });
      }
      // Named once a source: the engine reads its files for each name.
      const sources = [...jobs.values()].map(
        ({ last, base, pay }): CommissionBasisSource => {
          const named = sourceOf(last);
          return {
            reference: named?.reference ?? last.note,
            recordId: named?.recordId ?? null,
            baseAmount: base,
            amount: pay,
          };
        }
      );
      return {
        staffId: entry.staffId,
        name: entry.name,
        jobs: entry.jobs,
        baseAmount: entry.baseAmount,
        commissionAmount: entry.commissionAmount,
        deductionAmount: entry.deductionAmount + entry.clawbackAmount,
        payableAmount: entry.payableAmount,
        sources,
      };
    });

  const basis: CommissionPeriods["basis"] = (id, staffId) =>
    basisOf(statement(id, staffId).entries);

  const monthOf = (month: string) => {
    const days = monthDays(month);
    return {
      month,
      ...days,
      label: periodLabel(days),
      isOver: todayIso(context.now(), timeZone) > days.endsOn,
      period: ofDays(days),
    };
  };

  const preview: CommissionPeriods["preview"] = (month) => {
    const shown = monthOf(month);
    const { period, startsOn, endsOn } = shown;
    if (period !== null && isSettled(period))
      return {
        ...shown,
        entries: basis(period.id),
        totalAmount: period.totalAmount,
        warnings: [],
      };
    const { input, paidBefore } = work({ startsOn, endsOn });
    const { entries, totalAmount, warnings } = service.periods.preview(
      period === null ? { startsOn, endsOn } : { id: period.id },
      input
    );
    return {
      ...shown,
      entries: basisOf(entries),
      totalAmount,
      warnings: [...paidBefore, ...warnings],
    };
  };

  return Object.freeze({
    list,
    month: (month) => {
      const shown = monthOf(month);
      return {
        ...shown,
        entries: shown.period === null ? [] : basis(shown.period.id),
      };
    },
    preview,
    compute,
    approve,
    approveShown,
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
