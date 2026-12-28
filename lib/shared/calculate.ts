import { allocate } from "@handijitcom/decimal";
import { daysBetween } from "@handijitcom/date";

import type {
  ComputeWarning,
  LineKind,
  LineState,
  LineUnit,
  Multiplier,
  Participant,
  PlanBasis,
  PlanRevision,
  PlanScope,
  RefundFact,
  ReturnFact,
  Rule,
  SalesFact,
  Target,
  Tier,
  TierMode,
  WorkFact,
} from "../types/model";
import { PPM_WHOLE, QTY_WHOLE } from "./constants";
import { exact, rounded, settle, times, total, ZERO } from "./exact";
import type { Exact } from "./exact";

// The calculation of a period, pure: the facts or sales an engine hands in and the module's
// rules give the period's lines. No database and no clock: the service reads what came before
// (an earlier job's pay, an invoice's earlier lines) and hands it in through the lookups.
//
// Rounding: every line keeps its exact value; a staff member's lines are rounded once, together
// (`settle`), so a period's pay is its exact total rounded half away from zero. A per-job amount
// and a stage's part are split in kuruş within their job (`allocate`, the remainder to the
// largest share, the first of equals). A sales line's shares are fractions of it, rounded
// together the same way.

/** A line before it is saved. */
type LineDraft = {
  staffId: string;
  kind: LineKind;
  ruleId: string | null;
  planRevisionId: string | null;
  sourceType: string | null;
  sourceId: string | null;
  jobType: string | null;
  jobId: string | null;
  date: string;
  baseAmount: number;
  quantity: number | null;
  unit: LineUnit | null;
  ratePpm: number | null;
  unitAmount: number | null;
  multiplierPpm: number | null;
  tierNo: number | null;
  earnedAmount: number;
  amount: number;
  state: LineState;
  refType: string | null;
  refId: string | null;
  note: string;
};

/** What the calculation writes on its lines, in the program's words. */
type CalculationNotes = {
  deduction: string;
  clawbackOutside: string;
  held: string;
  forfeitedOverdue: string;
  forfeitedLeaver: string;
  carryOut: string;
};

/** A line with its exact earned and paid values, before the staff member's rounding. */
type Pending = { draft: LineDraft; earned: Exact; paid: Exact };

const PPM = BigInt(PPM_WHOLE);

const draft = (
  values: Partial<LineDraft> & Pick<LineDraft, "staffId" | "kind" | "date">
): LineDraft => ({
  ruleId: null,
  planRevisionId: null,
  sourceType: null,
  sourceId: null,
  jobType: null,
  jobId: null,
  baseAmount: 0,
  quantity: null,
  unit: null,
  ratePpm: null,
  unitAmount: null,
  multiplierPpm: null,
  tierNo: null,
  earnedAmount: 0,
  amount: 0,
  state: "normal",
  refType: null,
  refId: null,
  note: "",
  ...values,
});

/** Rounds each staff member's pending lines together and writes the results on the drafts. */
const settleByStaff = (pending: readonly Pending[]): LineDraft[] => {
  const byStaff = new Map<string, Pending[]>();
  for (const item of pending) {
    const list = byStaff.get(item.draft.staffId) ?? [];
    list.push(item);
    byStaff.set(item.draft.staffId, list);
  }
  for (const list of byStaff.values()) {
    const earned = settle(list.map((item) => item.earned));
    const paid = settle(list.map((item) => item.paid));
    list.forEach((item, index) => {
      item.draft.earnedAmount = earned[index] as number;
      item.draft.amount = paid[index] as number;
    });
  }
  return pending.map((item) => item.draft);
};

/** Splits whole kuruş by weights, the remainder to the largest (the first of equals). */
const split = (amount: number, weights: readonly number[]): number[] =>
  weights.some((weight) => weight > 0)
    ? allocate(amount, weights, "largestShare")
    : allocate(
        amount,
        weights.map(() => 1),
        "largestShare"
      );

// ------------------------------------------------------------------------------ rule periods ---

/** A rule as the calculation reads it. */
type RuleData = { id: string } & Pick<
  Rule,
  | "staffId"
  | "method"
  | "ratePpm"
  | "amount"
  | "minParticipants"
  | "floorAmount"
  | "returnWindowDays"
  | "stageShares"
  | "scope"
  | "validFrom"
  | "validUntil"
  | "createdAt"
>;

/** An earlier base line of a job (or a refund's clawback of it), for a return's deduction. */
type JobEarning = {
  staffId: string;
  ruleId: string | null;
  baseAmount: number;
  amount: number;
};

/** A line a refund finds of its source: what it paid, or what an earlier refund took back. */
type SourceLine = Pick<
  LineDraft,
  | "staffId"
  | "kind"
  | "ruleId"
  | "sourceType"
  | "sourceId"
  | "jobType"
  | "jobId"
  | "baseAmount"
  | "amount"
  | "refType"
  | "refId"
>;

type RefundInput = {
  facts: readonly RefundFact[];
  /** The source's base lines and the clawbacks that name it, in the other periods. */
  linesOf: (sourceType: string, sourceId: string) => readonly SourceLine[];
  /** Whether another period's return job already took the job's pay back from this person. */
  isJobTaken: (staffId: string, jobType: string, jobId: string) => boolean;
  note: string;
};

type RuleCalculationInput = {
  /** The live, active rules. */
  rules: readonly RuleData[];
  facts: readonly WorkFact[];
  returns: readonly ReturnFact[];
  /** A rule's return window by id, also of a rule no longer active (an earlier line's). */
  windowOf: (ruleId: string) => number | null;
  /** The job's base lines, and the clawbacks of them, in the other periods. */
  priorJobLines: (jobType: string, jobId: string) => readonly JobEarning[];
  /** Whether another period already takes the return's earlier job back from this staff member. */
  deducted: (staffId: string, returnFact: ReturnFact) => boolean;
  /** The period's refunds and what they find in the other periods. */
  refunds?: RefundInput;
  notes: CalculationNotes;
};

type CalculationResult = { lines: LineDraft[]; warnings: ComputeWarning[] };

/** Code-point order: instants and ids sort the same on every computer, whatever its locale. */
const byCode = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const inForce = (
  item: { validFrom: string | null; validUntil: string | null },
  day: string
): boolean =>
  (item.validFrom === null || item.validFrom <= day) &&
  (item.validUntil === null || item.validUntil >= day);

/**
 * The rule a fact is paid by: the rules in force on its day whose staff and scope match it, the
 * most specific first (a staff member's own, then the most scope keys), then the oldest.
 */
const pickRule = <R extends RuleData>(
  rules: readonly R[],
  fact: WorkFact
): R | undefined => {
  const matching = rules.filter(
    (rule) =>
      inForce(rule, fact.date) &&
      (rule.staffId === null || rule.staffId === fact.staffId) &&
      Object.entries(rule.scope).every(([key, values]) => {
        const value = fact.attributes?.[key];
        return value !== undefined && values.includes(value);
      })
  );
  const rank = (rule: RuleData): number =>
    (rule.staffId === null ? 0 : 1000) + Object.keys(rule.scope).length;
  return matching.sort(
    (a, b) =>
      rank(b) - rank(a) ||
      byCode(a.createdAt, b.createdAt) ||
      byCode(a.id, b.id)
  )[0];
};

const warning = (
  code: ComputeWarning["code"],
  sourceType: string | null,
  sourceId: string | null,
  staffId: string | null
): ComputeWarning => ({ code, sourceType, sourceId, staffId });

/** A job's staff for a per-job rule. */
type JobGroup = {
  rule: RuleData;
  jobType: string;
  jobId: string;
  date: string;
  net: Map<string, number>;
};

/** A service's stages for a stage-share rule. */
type StageGroup = {
  rule: RuleData;
  fact: WorkFact;
  net: number;
  staff: Map<string, string[]>;
};

/**
 * The lines that take back what refunded sources paid: a part of it, or all that is left. A
 * source's staff are rounded together and nobody gives back more than they were paid.
 */
const refundLines = (
  { facts, linesOf, isJobTaken, note }: RefundInput,
  base: readonly LineDraft[]
): LineDraft[] => {
  const written: LineDraft[] = [];
  for (const refund of facts) {
    const { sourceType, sourceId, part } = refund;
    const found: SourceLine[] = [
      ...[...base, ...written].filter((line) =>
        line.kind === "base"
          ? line.sourceType === sourceType && line.sourceId === sourceId
          : line.refType === sourceType && line.refId === sourceId
      ),
      ...linesOf(sourceType, sourceId),
    ];
    if (
      found.some(
        (line) =>
          line.kind === "clawback" &&
          line.sourceType === refund.refundType &&
          line.sourceId === refund.refundId
      )
    )
      continue;
    const byStaff = new Map<
      string,
      { first: SourceLine; paid: number; left: number; on: number; net: number }
    >();
    for (const line of found) {
      const sum = byStaff.get(line.staffId) ?? {
        first: line,
        paid: 0,
        left: 0,
        on: 0,
        net: 0,
      };
      if (line.kind === "base") {
        sum.paid += line.amount;
        sum.on += line.baseAmount;
      }
      sum.left += line.amount;
      sum.net += line.baseAmount;
      byStaff.set(line.staffId, sum);
    }
    const owing = [...byStaff].filter(
      ([staffId, { first, left }]) =>
        left > 0 &&
        (first.jobId === null ||
          !isJobTaken(staffId, first.jobType as string, first.jobId))
    );
    const partOf = (value: number): Exact =>
      part === undefined
        ? exact(value)
        : exact(BigInt(value) * BigInt(part.taken), part.of);
    const back = settle(
      owing.map(([, { paid, left }]) =>
        partOf(part === undefined ? left : paid)
      )
    );
    owing.forEach(([staffId, { first, left, on, net }], index) => {
      const amount = Math.min(back[index] as number, left);
      if (amount === 0) return;
      written.push(
        draft({
          staffId,
          kind: "clawback",
          ruleId: first.ruleId,
          sourceType: refund.refundType,
          sourceId: refund.refundId,
          jobType: first.jobType,
          jobId: first.jobId,
          date: refund.date,
          baseAmount: 0 - rounded(partOf(part === undefined ? net : on)),
          earnedAmount: -amount,
          amount: -amount,
          refType: sourceType,
          refId: sourceId,
          note,
        })
      );
    });
  }
  return written;
};

/** What the work itself earns by the rules, before refunds and return jobs take back. */
const calculateBaseLines = (
  input: Pick<RuleCalculationInput, "rules" | "facts">
): CalculationResult => {
  const pending: Pending[] = [];
  const warnings: ComputeWarning[] = [];
  const jobs = new Map<string, JobGroup>();
  const stages = new Map<string, StageGroup>();

  const push = (value: Exact, line: LineDraft): void => {
    pending.push({ draft: line, earned: value, paid: value });
  };

  for (const fact of input.facts) {
    if (fact.returnJob === true) continue;
    const rule = pickRule(input.rules, fact);
    const warn = (code: ComputeWarning["code"]): void => {
      warnings.push(
        warning(code, fact.sourceType, fact.sourceId, fact.staffId)
      );
    };
    if (rule === undefined) {
      warn("no_rule");
      continue;
    }
    const net = (fact.amount ?? 0) - (fact.discount ?? 0);
    const base = draft({
      staffId: fact.staffId,
      kind: "base",
      ruleId: rule.id,
      sourceType: fact.sourceType,
      sourceId: fact.sourceId,
      jobType: fact.jobType ?? null,
      jobId: fact.jobId ?? null,
      date: fact.date,
      baseAmount: net,
      note: fact.note ?? "",
    });
    const amount = rule.amount as number;
    switch (rule.method) {
      case "percent":
        if (fact.amount === undefined) warn("no_measure");
        else
          push(exact(BigInt(net) * BigInt(rule.ratePpm as number), PPM), {
            ...base,
            ratePpm: rule.ratePpm,
          });
        break;
      case "hourly":
        if (fact.minutes === undefined) warn("no_measure");
        else
          push(exact(fact.minutes * amount, 60), {
            ...base,
            quantity: fact.minutes * QTY_WHOLE,
            unit: "minute",
            unitAmount: amount,
          });
        break;
      case "per_session": {
        const sessions = fact.sessions ?? 1;
        push(exact(sessions * amount), {
          ...base,
          quantity: sessions * QTY_WHOLE,
          unit: "session",
          unitAmount: amount,
        });
        break;
      }
      case "per_participant": {
        const count = fact.participants;
        if (count === undefined) {
          warn("no_measure");
          break;
        }
        const floored =
          rule.minParticipants !== null && count < rule.minParticipants;
        push(exact(floored ? (rule.floorAmount as number) : count * amount), {
          ...base,
          quantity: count * QTY_WHOLE,
          unit: "participant",
          unitAmount: amount,
        });
        break;
      }
      case "per_job": {
        const jobType = fact.jobType ?? fact.sourceType;
        const jobId = fact.jobId ?? fact.sourceId;
        const key = `${rule.id}|${jobType}|${jobId}`;
        const group = jobs.get(key) ?? {
          rule,
          jobType,
          jobId,
          date: fact.date,
          net: new Map<string, number>(),
        };
        group.net.set(fact.staffId, (group.net.get(fact.staffId) ?? 0) + net);
        jobs.set(key, group);
        break;
      }
      default: {
        const stage = fact.stage ?? "";
        if (!rule.stageShares.some((share) => share.stage === stage)) {
          warn("unknown_stage");
          break;
        }
        const key = `${rule.id}|${fact.sourceType}|${fact.sourceId}`;
        const group = stages.get(key) ?? {
          rule,
          fact,
          net,
          staff: new Map<string, string[]>(),
        };
        const staff = group.staff.get(stage) ?? [];
        if (!staff.includes(fact.staffId)) staff.push(fact.staffId);
        group.staff.set(stage, staff);
        stages.set(key, group);
      }
    }
  }

  // A job counts once; its amount is split by the staff's net labour (equally when it is 0).
  for (const group of jobs.values()) {
    const staff = [...group.net.keys()];
    const nets = staff.map((id) => group.net.get(id) as number);
    const sign = nets.reduce((sum, net) => sum + net, 0) < 0 ? -1 : 1;
    const amount = sign * (group.rule.amount as number);
    const shares = split(
      amount,
      nets.map((net) => Math.max(0, sign * net))
    );
    staff.forEach((staffId, index) => {
      push(exact(shares[index] as number), {
        ...draft({
          staffId,
          kind: "base",
          ruleId: group.rule.id,
          sourceType: group.jobType,
          sourceId: group.jobId,
          jobType: group.jobType,
          jobId: group.jobId,
          date: group.date,
        }),
        baseAmount: nets[index] as number,
        quantity: QTY_WHOLE,
        unit: "job",
        unitAmount: group.rule.amount,
      });
    });
  }

  // A service's pay, split by its stages' shares and each stage's part among its staff.
  for (const group of stages.values()) {
    const { rule, fact } = group;
    const pool =
      rule.ratePpm === null
        ? (rule.amount as number)
        : rounded(exact(BigInt(group.net) * BigInt(rule.ratePpm), PPM));
    const parts = split(
      pool,
      rule.stageShares.map((share) => share.sharePpm)
    );
    rule.stageShares.forEach((share, index) => {
      const staff = group.staff.get(share.stage);
      if (staff === undefined) {
        warnings.push(
          warning("stage_without_staff", fact.sourceType, fact.sourceId, null)
        );
        return;
      }
      const amounts = split(
        parts[index] as number,
        staff.map(() => 1)
      );
      staff.forEach((staffId, position) => {
        push(exact(amounts[position] as number), {
          ...draft({
            staffId,
            kind: "base",
            ruleId: rule.id,
            sourceType: fact.sourceType,
            sourceId: fact.sourceId,
            jobType: fact.jobType ?? null,
            jobId: fact.jobId ?? null,
            date: fact.date,
          }),
          baseAmount: group.net,
          ratePpm: rule.ratePpm,
          unitAmount: rule.amount,
          note: share.stage,
        });
      });
    });
  }

  return { lines: settleByStaff(pending), warnings };
};

/** The lines of a rule period. */
const calculateRuleLines = (input: RuleCalculationInput): CalculationResult => {
  const { lines, warnings } = calculateBaseLines(input);
  if (input.refunds !== undefined)
    lines.push(...refundLines(input.refunds, lines));

  // A return job takes back what the earlier job paid each of its staff, within the window of
  // the rule that paid it; written to the period of the return's confirmation. An earlier job's
  // pay is taken back once per staff member, however many returns name it.
  const taken = new Set<string>();
  for (const item of input.returns) {
    const days = daysBetween(item.previousDeliveredOn, item.returnOpenedOn);
    const earnings: JobEarning[] = [
      ...lines.filter(
        (line) =>
          (line.kind === "base" || line.kind === "clawback") &&
          line.jobType === item.jobType &&
          line.jobId === item.jobId
      ),
      ...input.priorJobLines(item.jobType, item.jobId),
    ];
    const byStaff = new Map<string, { base: number; amount: number }>();
    for (const earning of earnings) {
      // A rule period's base lines always name their rule.
      const window = input.windowOf(earning.ruleId as string);
      if (window === null || days < 0 || days > window) continue;
      const sum = byStaff.get(earning.staffId) ?? { base: 0, amount: 0 };
      sum.base += earning.baseAmount;
      sum.amount += earning.amount;
      byStaff.set(earning.staffId, sum);
    }
    for (const [staffId, sum] of byStaff) {
      const key = `${staffId}|${item.jobType}|${item.jobId}`;
      if (sum.amount === 0 || taken.has(key) || input.deducted(staffId, item))
        continue;
      taken.add(key);
      lines.push(
        draft({
          staffId,
          kind: "deduction",
          sourceType: item.returnType,
          sourceId: item.returnId,
          jobType: item.jobType,
          jobId: item.jobId,
          date: item.date,
          baseAmount: sum.base,
          amount: -sum.amount,
          note: input.notes.deduction,
        })
      );
    }
  }
  return { lines, warnings };
};

// ------------------------------------------------------------------------------ plan periods ---

/** The rate of a staff member's sales for a plan revision and an achievement. */
type RateOf = {
  /** Commission per unit of value: a fraction of an amount, kuruş per `qty4` of a quantity. */
  rate: Exact;
  tierNo: number | null;
  ratePpm: number | null;
  unitAmount: number | null;
};

/** The rate a tier (or the revision without tiers) names, per unit of value. */
const unitRate = (
  basis: PlanBasis,
  terms: { ratePpm: number | null; unitAmount: number | null }
): Exact =>
  basis === "quantity"
    ? exact(terms.unitAmount ?? 0, QTY_WHOLE)
    : exact(terms.ratePpm ?? 0, PPM);

/** The tiers an achievement (ppm of the target) reaches: the last that starts at or below it. */
const tierIndex = (tiers: readonly Tier[], achievement: Exact): number => {
  let found = 0;
  tiers.forEach((tier, index) => {
    if (achievement.n >= BigInt(tier.fromPpm) * achievement.d) found = index;
  });
  return found;
};

/**
 * The rate for an achievement: the revision's own without tiers; with tiers, the reached tier's
 * rate on all the sales (`whole`), or each tier's rate on the part of the achievement inside
 * its band (`excess`), as one blended rate.
 */
const rateFor = (
  terms: Pick<PlanRevision, "basis" | "tierMode" | "ratePpm" | "unitAmount"> & {
    tiers: readonly Tier[];
  },
  achievement: Exact
): RateOf => {
  const { basis, tiers } = terms;
  const shown = (rate: Exact): Pick<RateOf, "ratePpm" | "unitAmount"> =>
    basis === "quantity"
      ? { ratePpm: null, unitAmount: rounded(times(rate, exact(QTY_WHOLE))) }
      : { ratePpm: rounded(times(rate, exact(PPM))), unitAmount: null };
  if (tiers.length === 0) {
    const rate = unitRate(basis, terms);
    return { rate, tierNo: null, ...shown(rate) };
  }
  const index = tierIndex(tiers, achievement);
  if (terms.tierMode === "whole" || achievement.n === 0n) {
    const rate = unitRate(basis, tiers[index] as Tier);
    return { rate, tierNo: index + 1, ...shown(rate) };
  }
  // Excess: Σ rate × overlap of the band, over the achievement.
  const parts = tiers.map((tier) => {
    const from = exact(tier.fromPpm);
    const to = tier.toPpm === null ? achievement : exact(tier.toPpm);
    const top = to.n * achievement.d < achievement.n * to.d ? to : achievement;
    const overlap = total([top, exact(-from.n, from.d)]);
    return overlap.n > 0n ? times(unitRate(basis, tier), overlap) : ZERO;
  });
  const rate = times(total(parts), exact(achievement.d, achievement.n));
  return { rate, tierNo: index + 1, ...shown(rate) };
};

/** The multiplier of a product group on a day (1 when none). */
const multiplierOf = (
  multipliers: readonly Multiplier[],
  group: string | null | undefined,
  day: string
): number =>
  multipliers.find(
    (item) => item.productGroup === (group ?? "") && inForce(item, day)
  )?.multiplierPpm ?? PPM_WHOLE;

/** An invoice's earlier lines for a staff member, from the periods before. */
type PriorSale = {
  earned: number;
  vested: number;
  /** The base the earlier lines credited (amount bases: kuruş; quantity: `qty4`). */
  value: number;
  forfeited: boolean;
};

type PlanCalculationInput = {
  revision: { id: string } & Pick<
    PlanRevision,
    | "basis"
    | "accrual"
    | "clawbackDays"
    | "leaverRule"
    | "overdueDays"
    | "overdueAction"
    | "tierMode"
    | "ratePpm"
    | "unitAmount"
    | "tiers"
    | "multipliers"
  >;
  scope: PlanScope;
  period: { startsOn: string; endsOn: string };
  sales: readonly SalesFact[];
  targets: readonly Target[];
  participants: readonly Participant[] | undefined;
  /** The shares crediting a sales line (its own, else its customer's on its day). */
  sharesFor: (
    fact: SalesFact
  ) => readonly { staffId: string; sharePpm: number }[];
  prior: (
    staffId: string,
    sourceType: string,
    sourceId: string
  ) => PriorSale | null;
  /** The day a staff member left, or null. */
  leftOn: (staffId: string) => string | null;
  notes: CalculationNotes;
};

/** A sales line's part credited to one staff member. */
type Credit = { staffId: string; fact: SalesFact; value: number };

/** The lines of a plan period. */
const calculatePlanLines = (input: PlanCalculationInput): CalculationResult => {
  const { revision, period, notes } = input;
  const warnings: ComputeWarning[] = [];
  const pending: Pending[] = [];

  // Credit each sales line to its staff by its shares.
  let credits: Credit[] = [];
  for (const fact of input.sales) {
    const measure =
      revision.basis === "revenue"
        ? fact.amount
        : revision.basis === "gross_profit"
          ? fact.grossProfit
          : fact.quantity;
    let shares = input.sharesFor(fact);
    if (shares.length === 0 && typeof fact.staffId === "string")
      shares = [{ staffId: fact.staffId, sharePpm: PPM_WHOLE }];
    if (measure === undefined || shares.length === 0) {
      warnings.push(
        warning(
          measure === undefined ? "no_measure" : "no_staff",
          fact.sourceType,
          fact.sourceId,
          fact.staffId ?? null
        )
      );
      continue;
    }
    // A share is a fraction of the sales line: `measure × sharePpm / 10^6`; below 100 % in all,
    // the rest is nobody's. Over 100 % (shares written on two computers before a sync; `save`
    // refuses it on one) the shares are scaled to the whole, with a warning.
    const whole = shares.reduce((sum, share) => sum + share.sharePpm, 0);
    if (whole > PPM_WHOLE)
      warnings.push(
        warning(
          "shares_over_whole",
          fact.sourceType,
          fact.sourceId,
          fact.staffId ?? null
        )
      );
    const values = settle(
      shares.map((share) =>
        exact(
          BigInt(measure) * BigInt(share.sharePpm),
          Math.max(whole, PPM_WHOLE)
        )
      )
    );
    shares.forEach((share, index) => {
      credits.push({
        staffId: share.staffId,
        fact,
        value: values[index] as number,
      });
    });
  }

  // A team plan pays its managers on their members' credits; an individual plan its
  // participants (everyone credited when none are named).
  if (input.scope === "team") {
    credits = (input.participants ?? []).flatMap((participant) =>
      credits
        .filter((credit) => participant.memberIds?.includes(credit.staffId))
        .map((credit) => ({ ...credit, staffId: participant.staffId }))
    );
  } else if (input.participants !== undefined) {
    const paid = new Set(input.participants.map((item) => item.staffId));
    credits = credits.filter((credit) => paid.has(credit.staffId));
  }

  // Achievement against the targets: a product group's own target when it has one.
  const targets = new Map(
    input.targets.map((target) => [
      `${target.staffId}|${target.productGroup ?? ""}`,
      target.value,
    ])
  );
  const keyOf = (credit: Credit): string => {
    const own = `${credit.staffId}|${credit.fact.productGroup ?? ""}`;
    return targets.has(own) ? own : `${credit.staffId}|`;
  };
  const inPeriod = (credit: Credit): boolean =>
    credit.fact.date >= period.startsOn;
  const achieved = new Map<string, number>();
  for (const credit of credits.filter(inPeriod)) {
    const key = keyOf(credit);
    achieved.set(key, (achieved.get(key) ?? 0) + credit.value);
  }
  const rates = new Map<string, RateOf>();
  const rateOf = (credit: Credit): RateOf => {
    const key = keyOf(credit);
    let rate = rates.get(key);
    if (rate === undefined) {
      const target = targets.get(key) ?? 0;
      if (revision.tiers.length > 0 && target <= 0)
        warnings.push(warning("no_target", null, null, credit.staffId));
      const achievement =
        target > 0 ? exact(BigInt(achieved.get(key) ?? 0) * PPM, target) : ZERO;
      rate = rateFor(revision, achievement.n < 0n ? ZERO : achievement);
      rates.set(key, rate);
    }
    return rate;
  };

  for (const credit of credits) {
    const { fact, staffId } = credit;
    const rate = rateOf(credit);
    const multiplierPpm = multiplierOf(
      revision.multipliers,
      fact.productGroup,
      fact.date
    );
    const earnedExact = times(
      times(exact(credit.value), exact(multiplierPpm, PPM)),
      rate.rate
    );
    const quantityBasis = revision.basis === "quantity";
    const line = draft({
      staffId,
      kind: "base",
      planRevisionId: revision.id,
      sourceType: fact.sourceType,
      sourceId: fact.sourceId,
      date: fact.date,
      baseAmount: quantityBasis ? 0 : credit.value,
      quantity: quantityBasis ? credit.value : null,
      unit: quantityBasis ? "item" : null,
      ratePpm: rate.ratePpm,
      unitAmount: rate.unitAmount,
      multiplierPpm,
      tierNo: rate.tierNo,
      note: fact.documentNo ?? "",
    });

    if (fact.kind === "return" || fact.kind === "cancel") {
      // A return takes back what the original line paid for the returned part, within the
      // plan's clawback days of the original invoice.
      const original =
        typeof fact.originalSourceId === "string"
          ? input.prior(
              staffId,
              fact.originalSourceType ?? fact.sourceType,
              fact.originalSourceId
            )
          : null;
      const within =
        revision.clawbackDays === null ||
        typeof fact.originalDate !== "string" ||
        daysBetween(fact.originalDate, fact.date) <= revision.clawbackDays;
      const back =
        original !== null && original.value !== 0
          ? exact(
              BigInt(
                revision.accrual === "collection"
                  ? original.vested
                  : original.earned
              ) * BigInt(credit.value),
              Math.abs(original.value)
            )
          : earnedExact;
      const value = within ? back : ZERO;
      pending.push({
        draft: {
          ...line,
          kind: "clawback",
          note: within ? line.note : notes.clawbackOutside,
        },
        earned: value,
        paid: value,
      });
      continue;
    }

    const earlier = !inPeriod(credit);
    const prior = earlier
      ? input.prior(staffId, fact.sourceType, fact.sourceId)
      : null;
    if (prior?.forfeited === true) continue;
    const earnedNow = prior === null ? earnedExact : ZERO;
    if (revision.accrual === "invoice") {
      pending.push({ draft: line, earned: earnedNow, paid: earnedNow });
      continue;
    }

    // Collection: what the collected part of the invoice brings, less what vested before.
    const earnedTotal = prior === null ? earnedExact : exact(prior.earned);
    const collected = Math.min(Math.max(fact.collected ?? 0, 0), fact.amount);
    const blocked =
      revision.overdueAction !== null &&
      collected < fact.amount &&
      (fact.doubtful === true ||
        (typeof fact.dueOn === "string" &&
          revision.overdueDays !== null &&
          daysBetween(fact.dueOn, period.endsOn) > revision.overdueDays));
    const left = input.leftOn(staffId);
    const leaver =
      revision.leaverRule === "forfeit" &&
      left !== null &&
      left < period.startsOn;
    let state: LineState = "normal";
    let note = line.note;
    if (leaver) {
      state = "forfeited";
      note = notes.forfeitedLeaver;
    } else if (blocked) {
      state = revision.overdueAction === "hold" ? "held" : "forfeited";
      note = state === "held" ? notes.held : notes.forfeitedOverdue;
    }
    const paid =
      state === "normal"
        ? total([
            fact.amount === 0
              ? earnedTotal
              : times(earnedTotal, exact(collected, fact.amount)),
            exact(-(prior?.vested ?? 0)),
          ])
        : ZERO;
    if (earlier && paid.n === 0n && earnedNow.n === 0n && state === "normal")
      continue;
    pending.push({
      draft: { ...line, state, note },
      earned: earnedNow,
      paid,
    });
  }
  return { lines: settleByStaff(pending), warnings };
};

// ------------------------------------------------------------------------------------ carry ---

/**
 * The lines that lift each staff member's negative total to zero: a deduction or clawback the
 * period's pay does not cover is carried to the next period (`carry_out`), never paid as a
 * negative amount.
 */
const carryOutLines = (
  lines: readonly Pick<LineDraft, "staffId" | "amount">[],
  date: string,
  note: string
): LineDraft[] => {
  const totals = new Map<string, number>();
  for (const line of lines)
    totals.set(line.staffId, (totals.get(line.staffId) ?? 0) + line.amount);
  return [...totals]
    .filter(([, sum]) => sum < 0)
    .map(([staffId, sum]) =>
      draft({ staffId, kind: "carry_out", date, amount: -sum, note })
    );
};

// ----------------------------------------------------------------------------------- screens ---

/** The terms a sample calculation reads. */
type SampleTerms = {
  basis: PlanBasis;
  tiers: readonly Pick<Tier, "fromPpm" | "toPpm" | "ratePpm" | "unitAmount">[];
  ratePpm?: number | null;
  unitAmount?: number | null;
};

const asTiers = (tiers: SampleTerms["tiers"]): Tier[] =>
  tiers.map((tier, index) => ({
    id: String(index) as Tier["id"],
    ...tier,
  }));

/** An achievement in ppm of a target, exact (0 without a target). */
const achievementOf = (achieved: number, target: number): Exact =>
  target > 0 && achieved > 0 ? exact(BigInt(achieved) * PPM, target) : ZERO;

/**
 * The commission of one amount (or quantity) under both tier modes, side by side: the rule
 * screen's sample box ("Örnek Hesap").
 */
const sampleCommission = (
  terms: SampleTerms,
  sample: { value: number; target: number }
): Record<TierMode, number> & { achievementPpm: number } => {
  const achievement = achievementOf(sample.value, sample.target);
  const tiers = asTiers(terms.tiers);
  const of = (tierMode: TierMode): number =>
    rounded(
      times(
        exact(sample.value),
        rateFor(
          {
            basis: terms.basis,
            tierMode,
            ratePpm: terms.ratePpm ?? null,
            unitAmount: terms.unitAmount ?? null,
            tiers,
          },
          achievement
        ).rate
      )
    );
  return {
    whole: of("whole"),
    excess: of("excess"),
    achievementPpm: rounded(achievement),
  };
};

/**
 * Where a representative stands: the achievement, the tier reached and what is left to the
 * next one (the representative screen).
 */
const tierProgress = (
  tiers: SampleTerms["tiers"],
  progress: { achieved: number; target: number }
): {
  achievementPpm: number;
  tierNo: number | null;
  nextFromPpm: number | null;
  remaining: number | null;
} => {
  const achievement = achievementOf(progress.achieved, progress.target);
  if (tiers.length === 0)
    return {
      achievementPpm: rounded(achievement),
      tierNo: null,
      nextFromPpm: null,
      remaining: null,
    };
  const index = tierIndex(asTiers(tiers), achievement);
  const next = tiers[index + 1];
  return {
    achievementPpm: rounded(achievement),
    tierNo: index + 1,
    nextFromPpm: next?.fromPpm ?? null,
    remaining:
      next === undefined
        ? null
        : Math.max(
            0,
            rounded(
              exact(BigInt(next.fromPpm) * BigInt(progress.target), PPM)
            ) - progress.achieved
          ),
  };
};

export {
  calculateBaseLines,
  calculatePlanLines,
  calculateRuleLines,
  carryOutLines,
  draft,
  inForce,
  pickRule,
  rateFor,
  sampleCommission,
  tierProgress,
};
export type {
  CalculationNotes,
  CalculationResult,
  JobEarning,
  LineDraft,
  PlanCalculationInput,
  PriorSale,
  RefundInput,
  RuleCalculationInput,
  RuleData,
  SampleTerms,
  SourceLine,
};
