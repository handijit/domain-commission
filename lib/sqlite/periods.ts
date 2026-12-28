import { fillText } from "@handijitcom/app-kit";
import { isCalendarDate, isId } from "@handijitcom/data";

import {
  calculatePlanLines,
  calculateRuleLines,
  carryOutLines,
  COMMISSION_RECORD_TYPES,
  LIMITS,
  lineDraft,
  RECORD_TYPE_PATTERN,
  validateAdjustmentInput,
  validatePeriodInput,
} from "@handijitcom/domain-commission";
import type {
  CalculationNotes,
  ComputeInput,
  ComputeWarning,
  Line,
  LineApi,
  LineDraft,
  LineId,
  Period,
  PeriodApi,
  PeriodId,
  PeriodInput,
  PeriodStatus,
  PlanId,
  PlanRevisionId,
  RuleId,
} from "@handijitcom/domain-commission";

import { parse } from "./context";
import type { Context } from "./context";
import type { PlansPart } from "./plans";
import type { RulesPart } from "./rules";
import type { SharesPart } from "./shares";
import { statementEntries } from "./statement";

type PeriodRow = {
  id: string;
  version: number;
  created_at: string;
  updated_at: string;
  plan_id: string | null;
  plan_revision_id: string | null;
  kind: Period["kind"];
  label: string;
  starts_on: string;
  ends_on: string;
  status: PeriodStatus;
  approval_steps: string;
  approvals: string;
  computed_at: string | null;
  approved_at: string | null;
  paid_on: string | null;
  payment_ref: string | null;
  parts_changes: number;
};

type LineRow = {
  id: string;
  version: number;
  created_at: string;
  updated_at: string;
  period_id: string;
  staff_id: string;
  kind: Line["kind"];
  origin: Line["origin"];
  rule_id: string | null;
  plan_revision_id: string | null;
  source_type: string | null;
  source_id: string | null;
  job_type: string | null;
  job_id: string | null;
  date: string;
  base_amount: number;
  quantity: number | null;
  unit: Line["unit"];
  rate_ppm: number | null;
  unit_amount: number | null;
  multiplier_ppm: number | null;
  tier_no: number | null;
  earned_amount: number;
  amount: number;
  state: Line["state"];
  ref_type: string | null;
  ref_id: string | null;
  note: string;
};

const toLine = (row: LineRow): Line => ({
  id: row.id as LineId,
  version: row.version,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  periodId: row.period_id as PeriodId,
  staffId: row.staff_id,
  kind: row.kind,
  origin: row.origin,
  ruleId: row.rule_id as RuleId | null,
  planRevisionId: row.plan_revision_id as PlanRevisionId | null,
  sourceType: row.source_type,
  sourceId: row.source_id,
  jobType: row.job_type,
  jobId: row.job_id,
  date: row.date,
  baseAmount: row.base_amount,
  quantity: row.quantity,
  unit: row.unit,
  ratePpm: row.rate_ppm,
  unitAmount: row.unit_amount,
  multiplierPpm: row.multiplier_ppm,
  tierNo: row.tier_no,
  earnedAmount: row.earned_amount,
  amount: row.amount,
  state: row.state,
  refType: row.ref_type,
  refId: row.ref_id,
  note: row.note,
});

/** A line's values for the store. */
const lineValues = (
  periodId: string,
  line: LineDraft,
  origin: Line["origin"]
): Record<string, unknown> => ({
  period_id: periodId,
  staff_id: line.staffId,
  kind: line.kind,
  origin,
  rule_id: line.ruleId,
  plan_revision_id: line.planRevisionId,
  source_type: line.sourceType,
  source_id: line.sourceId,
  job_type: line.jobType,
  job_id: line.jobId,
  date: line.date,
  base_amount: line.baseAmount,
  quantity: line.quantity,
  unit: line.unit,
  rate_ppm: line.ratePpm,
  unit_amount: line.unitAmount,
  multiplier_ppm: line.multiplierPpm,
  tier_no: line.tierNo,
  earned_amount: line.earnedAmount,
  amount: line.amount,
  state: line.state,
  ref_type: line.refType,
  ref_id: line.refId,
  note: line.note,
});

const LIVE_LINES =
  "SELECT * FROM commission_line WHERE period_id = ? AND deleted_at IS NULL";

/** What the calculation reads of a period; `id` is empty for one that is not stored yet. */
type Span = {
  readonly id: string;
  readonly planId: string | null;
  readonly startsOn: string;
  readonly endsOn: string;
};

/** A reading asked once for each id: a month names the same few people thousands of times. */
const once = <T>(read: (id: string) => T): ((id: string) => T) => {
  const known = new Map<string, T>();
  return (id) => {
    if (!known.has(id)) known.set(id, read(id));
    return known.get(id) as T;
  };
};

/** Text by its code units, as SQLite's `ORDER BY` has it. */
const order = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

type PeriodsPart = {
  periods: PeriodApi;
  lines: LineApi;
  /** A live period, or `periodNotFound`. */
  period: (id: unknown) => Period;
  /** A live line, or `lineNotFound`. */
  line: (id: unknown) => Line;
  /** Refuses unless the period's lines may change (open or computed). */
  writable: (period: Period, reason?: "targetNotOpen") => void;
  /** Adds a hand-written line to an open period and evens its carry again. */
  writeManual: (periodId: string, line: LineDraft) => Line;
};

const createPeriods = (
  x: Context,
  rules: RulesPart,
  plans: PlansPart,
  shares: SharesPart
): PeriodsPart => {
  const toPeriod = (row: PeriodRow): Period => ({
    id: row.id as PeriodId,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    planId: row.plan_id as PlanId | null,
    planRevisionId: row.plan_revision_id as PlanRevisionId | null,
    kind: row.kind,
    label: row.label,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    status: row.status,
    approvalSteps: parse<string[]>(row.approval_steps),
    approvals: parse<Period["approvals"]>(row.approvals),
    computedAt: row.computed_at,
    approvedAt: row.approved_at,
    paidOn: row.paid_on,
    paymentRef: row.payment_ref,
    totalAmount: (
      x.get<{ total: number }>(
        "SELECT coalesce(sum(amount), 0) AS total FROM commission_line WHERE period_id = ? AND deleted_at IS NULL",
        row.id
      ) as { total: number }
    ).total,
  });

  const period: PeriodsPart["period"] = (id) =>
    toPeriod(x.row<PeriodRow>("commission_period", id, "periodNotFound"));

  const line: PeriodsPart["line"] = (id) =>
    toLine(x.row<LineRow>("commission_line", id, "lineNotFound"));

  /** Refuses unless the period is in one of the statuses, with the fitting sentence. */
  const expect = (item: Period, allowed: readonly PeriodStatus[]): void => {
    if (allowed.includes(item.status)) return;
    const values = { label: item.label, status: item.status };
    if (item.status === "approved" || item.status === "paid")
      x.fail("periodLocked", values);
    x.fail(
      item.status === "open" ? "periodNotComputed" : "periodStatus",
      values
    );
  };

  const writable: PeriodsPart["writable"] = (item, reason) => {
    if (reason !== undefined && !["open", "computed"].includes(item.status))
      x.fail(reason, { label: item.label });
    expect(item, ["open", "computed"]);
  };

  /** The statuses of a dispute not yet decided. */
  const UNDECIDED = "('open', 'manager_review', 'finance_review')";

  /**
   * Refuses while a dispute of the period (or of one line) is undecided: its line would go and
   * the dispute could never be accepted.
   */
  const noOpenDisputes = (item: Period, lineId?: string): void => {
    const open = x.get(
      `SELECT 1 FROM commission_dispute
        WHERE deleted_at IS NULL AND status IN ${UNDECIDED} AND ${lineId === undefined ? "period_id" : "line_id"} = ?`,
      lineId ?? item.id
    );
    if (open === undefined) return;
    if (lineId === undefined)
      x.fail("periodHasDisputes", { label: item.label });
    x.fail("lineHasDispute");
  };

  const removeLines = (rows: readonly { id: string; version: number }[]) => {
    for (const row of rows) x.stores.line.remove(row.id, row.version);
  };

  /** Evens a period's carry: a negative staff total is lifted to zero and carried on. */
  const refreshCarry = (item: Period): void => {
    removeLines(
      x.all<LineRow>(`${LIVE_LINES} AND kind = 'carry_out'`, item.id)
    );
    for (const draft of carryOutLines(
      x.all<LineRow>(LIVE_LINES, item.id).map((row) => ({
        staffId: row.staff_id,
        amount: row.amount,
      })),
      item.endsOn,
      x.texts.notes.carryOut
    ))
      x.stores.line.insert(lineValues(item.id, draft, "computed"));
  };

  /**
   * Moves a period's version when only its lines changed (a hand-written line added or
   * removed): the period is what an approver reads, so an approval of what they read before is
   * refused, not taken over the new lines (ORTAK §3).
   */
  const touch = (periodId: string): void => {
    const row = x.row<PeriodRow>(
      "commission_period",
      periodId,
      "periodNotFound"
    );
    x.stores.period.update(row.id, row.version, {
      parts_changes: row.parts_changes + 1,
    });
  };

  const writeManual: PeriodsPart["writeManual"] = (periodId, draft) => {
    const row = x.stores.line.insert(
      lineValues(periodId, draft, "manual")
    ) as LineRow;
    refreshCarry(period(periodId));
    touch(periodId);
    return toLine(row);
  };

  /** A new period's checked fields: refused on wrong days, and over another period's days. */
  const fresh = (input: PeriodInput) => {
    const { value, fields } = validatePeriodInput(input, x.texts);
    x.invalid(fields);
    const plan = value.planId === null ? null : plans.plan(value.planId);
    const clash = x.get<{ label: string }>(
      `SELECT label FROM commission_period
          WHERE deleted_at IS NULL AND plan_id IS ? AND starts_on <= ? AND ends_on >= ?`,
      value.planId,
      value.endsOn,
      value.startsOn
    );
    if (clash !== undefined) x.fail("periodOverlaps", { label: clash.label });
    const steps =
      value.approvalSteps ??
      (plan === null
        ? []
        : (plans.revisionOn(plan.id, value.startsOn)?.approvalSteps ?? []));
    return { ...value, steps };
  };

  const create: PeriodApi["create"] = (input) =>
    x.tx(() => {
      const { steps, ...value } = fresh(input);
      const row = x.stores.period.insert({
        plan_id: value.planId,
        plan_revision_id: null,
        kind: value.kind,
        label: value.label || `${value.startsOn} – ${value.endsOn}`,
        starts_on: value.startsOn,
        ends_on: value.endsOn,
        status: "open",
        approval_steps: steps,
        approvals: [],
      }) as PeriodRow;
      return toPeriod(row);
    });

  const get: PeriodApi["get"] = (id) => {
    const row = x.get<PeriodRow>(
      "SELECT * FROM commission_period WHERE id = ? AND deleted_at IS NULL",
      id
    );
    return row === undefined ? null : toPeriod(row);
  };

  const list: PeriodApi["list"] = (query = {}) =>
    x
      .all<PeriodRow>(
        "SELECT * FROM commission_period WHERE deleted_at IS NULL ORDER BY starts_on DESC, created_at DESC"
      )
      .filter(
        (row) =>
          (query.planId === undefined || row.plan_id === query.planId) &&
          (query.status === undefined || row.status === query.status) &&
          (query.startsOn === undefined || row.starts_on === query.startsOn) &&
          (query.endsOn === undefined || row.ends_on === query.endsOn)
      )
      .map(toPeriod);

  const remove: PeriodApi["remove"] = (id, version) => {
    x.tx(() => {
      const item = period(id);
      expect(item, ["open", "computed", "in_approval"]);
      noOpenDisputes(item);
      removeLines(x.all<LineRow>(LIVE_LINES, item.id));
      x.stores.period.remove(item.id, version);
    });
  };

  const notes = (): CalculationNotes => x.texts.notes;

  /** The checks of a compute input: an engine's mistake is a `TypeError`, never stored. */
  const checkInput = (item: Span, input: ComputeInput): void => {
    const wrong = (what: string): never => {
      throw new TypeError(`periods.compute: ${what}`);
    };
    if (typeof input !== "object" || input === null)
      wrong("expected an object");
    const lists = [
      "facts",
      "returns",
      "refunds",
      "sales",
      "targets",
      "participants",
    ] as const;
    for (const key of lists) {
      const list = input[key];
      if (
        list !== undefined &&
        (!Array.isArray(list) || list.length > LIMITS.facts)
      )
        wrong(`${key} must be a list of at most ${String(LIMITS.facts)}`);
    }
    const rulePeriod = item.planId === null;
    if (
      rulePeriod
        ? (input.sales?.length ?? 0) > 0
        : (input.facts?.length ?? 0) +
            (input.returns?.length ?? 0) +
            (input.refunds?.length ?? 0) >
          0
    )
      wrong(
        rulePeriod
          ? "a rule period takes facts, not sales"
          : "a plan period takes sales, not facts"
      );
    const day = (value: unknown, what: string): void => {
      if (typeof value !== "string" || !isCalendarDate(value))
        wrong(`${what} must be a calendar day`);
    };
    const inside = (value: unknown, what: string): void => {
      day(value, what);
      if ((value as string) < item.startsOn || (value as string) > item.endsOn)
        wrong(`${what} ${String(value)} is outside the period`);
    };
    const whole = (value: unknown, what: string, min: number): void => {
      if (
        value !== undefined &&
        (!Number.isSafeInteger(value) || (value as number) < min)
      )
        wrong(`${what} must be a whole number from ${String(min)}`);
    };
    const source = (type: unknown, id: unknown, what: string): void => {
      if (
        typeof type !== "string" ||
        !RECORD_TYPE_PATTERN.test(type) ||
        typeof id !== "string" ||
        id === ""
      )
        wrong(`${what} needs a type and an id`);
    };
    const MIN = Number.MIN_SAFE_INTEGER;
    const staff = once((id) => x.staff(id));
    (input.facts ?? []).forEach((fact, index) => {
      const at = `facts[${String(index)}]`;
      inside(fact.date, `${at}.date`);
      source(fact.sourceType, fact.sourceId, at);
      staff(fact.staffId);
      whole(fact.amount, `${at}.amount`, MIN);
      whole(fact.discount, `${at}.discount`, MIN);
      whole(fact.minutes, `${at}.minutes`, 0);
      whole(fact.sessions, `${at}.sessions`, 0);
      whole(fact.participants, `${at}.participants`, 0);
    });
    (input.returns ?? []).forEach((item, index) => {
      const at = `returns[${String(index)}]`;
      inside(item.date, `${at}.date`);
      day(item.previousDeliveredOn, `${at}.previousDeliveredOn`);
      day(item.returnOpenedOn, `${at}.returnOpenedOn`);
      source(item.jobType, item.jobId, `${at} job`);
      source(item.returnType, item.returnId, `${at} return`);
    });
    (input.refunds ?? []).forEach((item, index) => {
      const at = `refunds[${String(index)}]`;
      inside(item.date, `${at}.date`);
      source(item.sourceType, item.sourceId, at);
      source(item.refundType, item.refundId, `${at} refund`);
      if (item.part === undefined) return;
      whole(item.part.taken, `${at}.part.taken`, 1);
      whole(item.part.of, `${at}.part.of`, item.part.taken);
    });
    const collection =
      !rulePeriod &&
      plans.revisionOn(item.planId as string, item.startsOn)?.accrual ===
        "collection";
    (input.sales ?? []).forEach((sale, index) => {
      const at = `sales[${String(index)}]`;
      const earlier = collection && (sale.kind ?? "sale") === "sale";
      if (earlier) day(sale.date, `${at}.date`);
      else inside(sale.date, `${at}.date`);
      if ((sale.date as string) > item.endsOn)
        wrong(`${at}.date is after the period`);
      source(sale.sourceType, sale.sourceId, at);
      if (!Number.isSafeInteger(sale.amount))
        wrong(`${at}.amount must be whole`);
      whole(sale.grossProfit, `${at}.grossProfit`, MIN);
      whole(sale.quantity, `${at}.quantity`, MIN);
      whole(sale.collected, `${at}.collected`, MIN);
      if (typeof sale.staffId === "string") staff(sale.staffId);
    });
    for (const participant of input.participants ?? []) {
      staff(participant.staffId);
      for (const member of participant.memberIds ?? []) staff(member);
    }
  };

  /**
   * The lines a period's facts give, those its earlier periods carry into it first. Reads only:
   * a preview shows what a compute stores because both take their lines from here. The period's
   * own stored lines never count.
   */
  const calculate = (
    item: Span,
    input: ComputeInput
  ): {
    drafts: LineDraft[];
    revisionId: string | null;
    warnings: ComputeWarning[];
  } => {
    let revisionId: string | null = null;
    let result;
    if (item.planId === null) {
      const isJobTaken = (
        staffId: string,
        jobType: string,
        jobId: string
      ): boolean =>
        x.get(
          `SELECT 1 FROM commission_line
              WHERE deleted_at IS NULL AND kind = 'deduction' AND staff_id = ?
                AND job_type = ? AND job_id = ? AND period_id <> ?`,
          staffId,
          jobType,
          jobId,
          item.id
        ) !== undefined;
      result = calculateRuleLines({
        rules: rules.active(),
        facts: input.facts ?? [],
        returns: input.returns ?? [],
        windowOf: rules.windowOf,
        priorJobLines: (jobType, jobId) =>
          x
            .all<LineRow>(
              `SELECT * FROM commission_line
                  WHERE deleted_at IS NULL AND kind IN ('base', 'clawback')
                    AND job_type = ? AND job_id = ? AND period_id <> ?`,
              jobType,
              jobId,
              item.id
            )
            .map((row) => ({
              staffId: row.staff_id,
              ruleId: row.rule_id,
              baseAmount: row.base_amount,
              amount: row.amount,
            })),
        deducted: (staffId, fact) =>
          isJobTaken(staffId, fact.jobType, fact.jobId),
        refunds: {
          facts: input.refunds ?? [],
          // A plan's lines have no rule: another period kind pays a source its own way.
          linesOf: (sourceType, sourceId) =>
            x
              .all<LineRow>(
                // Two halves, each by its own index: over both an OR reads every line there is.
                `SELECT * FROM (
                    SELECT * FROM commission_line
                     WHERE kind = 'base' AND source_type = ?2 AND source_id = ?3 AND source_id IS NOT NULL
                       AND deleted_at IS NULL AND rule_id IS NOT NULL AND period_id <> ?1
                    UNION ALL
                    SELECT * FROM commission_line
                     WHERE kind = 'clawback' AND ref_type = ?2 AND ref_id = ?3 AND ref_id IS NOT NULL
                       AND deleted_at IS NULL AND rule_id IS NOT NULL AND period_id <> ?1)
                  ORDER BY created_at, id`,
                item.id,
                sourceType,
                sourceId
              )
              .map(toLine),
          isJobTaken,
          note: x.texts.notes.refund,
        },
        notes: notes(),
      });
    } else {
      const plan = plans.plan(item.planId);
      const revision =
        plans.revisionOn(plan.id, item.startsOn) ??
        x.fail("noRevision", { name: plan.name, day: item.startsOn });
      revisionId = revision.id;
      const quantity = revision.basis === "quantity";
      result = calculatePlanLines({
        revision,
        scope: plan.scope,
        period: item,
        sales: input.sales ?? [],
        targets: input.targets ?? [],
        participants: input.participants,
        sharesFor: shares.sharesFor,
        prior: (staffId, sourceType, sourceId) => {
          // The same plan's earlier periods: another plan pays the same line its own way.
          const rows = x.all<LineRow>(
            `SELECT l.* FROM commission_line l
                 JOIN commission_period p ON p.id = l.period_id
                WHERE l.deleted_at IS NULL AND l.kind = 'base' AND l.staff_id = ?
                  AND l.source_type = ? AND l.source_id = ? AND l.period_id <> ?
                  AND p.plan_id = ? AND p.deleted_at IS NULL`,
            staffId,
            sourceType,
            sourceId,
            item.id,
            plan.id
          );
          if (rows.length === 0) return null;
          return {
            earned: rows.reduce((sum, row) => sum + row.earned_amount, 0),
            vested: rows.reduce((sum, row) => sum + row.amount, 0),
            value: rows.reduce(
              (sum, row) =>
                sum + (quantity ? (row.quantity as number) : row.base_amount),
              0
            ),
            forfeited: rows.some((row) => row.state === "forfeited"),
          };
        },
        leftOn: once((id) => x.staff(id, { deleted: true }).leftOn),
        notes: notes(),
      });
    }
    // Deductions an earlier period of the same kind could not cover come in first.
    const carried = x.all<LineRow & { label: string }>(
      `SELECT l.*, p.label FROM commission_period p
         CROSS JOIN commission_line l ON l.period_id = p.id
          WHERE l.deleted_at IS NULL AND l.kind = 'carry_out' AND p.deleted_at IS NULL
            AND p.status IN ('approved', 'paid') AND p.ends_on < ? AND p.plan_id IS ?
            AND NOT EXISTS (
              SELECT 1 FROM commission_line c
               WHERE c.deleted_at IS NULL AND c.kind = 'carry_in'
                 AND c.ref_type = '${COMMISSION_RECORD_TYPES.line}' AND c.ref_id = l.id
                 AND c.period_id <> ?)
          ORDER BY p.ends_on, l.created_at, l.id`,
      item.startsOn,
      item.planId,
      item.id
    );
    const drafts: LineDraft[] = [
      ...carried.map((row) =>
        lineDraft({
          staffId: row.staff_id,
          kind: "carry_in",
          date: item.startsOn,
          amount: -row.amount,
          refType: COMMISSION_RECORD_TYPES.line,
          refId: row.id,
          note: fillText(x.texts.notes.carryIn, { label: row.label }),
        })
      ),
      ...result.lines,
    ];
    return { drafts, revisionId, warnings: result.warnings };
  };

  const preview: PeriodApi["preview"] = (of, input) => {
    let item: Span;
    let written: Line[] = [];
    if ("id" in of) {
      const stored = period(of.id);
      writable(stored);
      noOpenDisputes(stored);
      item = stored;
      // What a compute keeps: the lines written by hand.
      written = x
        .all<LineRow>(LIVE_LINES, stored.id)
        .filter((row) => row.origin === "manual")
        .map(toLine);
    } else item = { ...fresh(of), id: "" };
    checkInput(item, input);
    const { drafts, warnings } = calculate(item, input);
    const now = x.data.now();
    const lines = [
      ...written,
      ...[
        ...drafts,
        ...carryOutLines(
          [...written, ...drafts],
          item.endsOn,
          x.texts.notes.carryOut
        ),
      ].map((draft, index) => ({
        ...(draft as unknown as Line),
        id: `preview:${String(index)}` as LineId,
        version: 0,
        createdAt: now,
        updatedAt: now,
        periodId: item.id as PeriodId,
        origin: "computed" as const,
      })),
    ].sort((a, b) => order(a.staffId, b.staffId) || order(a.date, b.date));
    return { ...statementEntries(x, lines), warnings };
  };

  const compute: PeriodApi["compute"] = (id, version, input) =>
    x.tx(() => {
      const item = period(id);
      writable(item);
      checkInput(item, input);
      noOpenDisputes(item);
      const { drafts, revisionId, warnings } = calculate(item, input);
      // Earlier computed lines go; hand-written ones stay.
      removeLines(
        x.all<LineRow>(`${LIVE_LINES} AND origin = 'computed'`, item.id)
      );
      for (const draft of drafts)
        x.stores.line.insert(lineValues(item.id, draft, "computed"));
      refreshCarry(item);
      const updated = toPeriod(
        x.stores.period.update(item.id, version, {
          status: "computed",
          plan_revision_id: revisionId,
          computed_at: x.data.now(),
        }) as PeriodRow
      );
      const lines = x.all<LineRow>(LIVE_LINES, item.id).map(toLine);
      x.emit({
        type: "commission.period.computed",
        period: updated,
        lines: lines.length,
      });
      return { period: updated, lines, warnings };
    });

  const submit: PeriodApi["submit"] = (id, version) =>
    x.tx(() => {
      const item = period(id);
      expect(item, ["computed"]);
      if (item.approvalSteps.length === 0)
        x.fail("periodNoSteps", { label: item.label });
      return toPeriod(
        x.stores.period.update(item.id, version, {
          status: "in_approval",
        }) as PeriodRow
      );
    });

  const approve: PeriodApi["approve"] = (id, version, step) =>
    x.tx(() => {
      const item = period(id);
      const steps = item.approvalSteps;
      expect(item, steps.length === 0 ? ["computed"] : ["in_approval"]);
      const next = steps[item.approvals.length];
      if (next !== step) x.fail("approvalStep", { step: next ?? "—" });
      const approvals =
        next === undefined
          ? item.approvals
          : [
              ...item.approvals,
              { step: next, by: x.data.actor(), at: x.data.now() },
            ];
      const done = approvals.length === steps.length;
      const updated = toPeriod(
        x.stores.period.update(item.id, version, {
          approvals,
          ...(done ? { status: "approved", approved_at: x.data.now() } : {}),
        }) as PeriodRow
      );
      if (done) x.emit({ type: "commission.period.approved", period: updated });
      return updated;
    });

  const returnToDraft: PeriodApi["returnToDraft"] = (id, version, reason) =>
    x.tx(() => {
      const item = period(id);
      expect(item, ["in_approval"]);
      if (typeof reason !== "string" || reason.trim() === "")
        x.fail("invalid", {}, { reason: x.texts.fields.required });
      return toPeriod(
        x.stores.period.update(
          item.id,
          version,
          { status: "computed", approvals: [] },
          { reason: reason.trim() }
        ) as PeriodRow
      );
    });

  /**
   * The approved period that builds on this one, by name: for a rule period the one its uncovered
   * deduction was carried into; for a plan's, whose sales vest across periods, any later one.
   */
  const builtOn = (item: Period): string | undefined =>
    (item.planId === null
      ? x.get<{ label: string }>(
          `SELECT p.label FROM commission_line o
             JOIN commission_line c ON c.ref_type = '${COMMISSION_RECORD_TYPES.line}' AND c.ref_id = o.id
             JOIN commission_period p ON p.id = c.period_id
            WHERE o.period_id = ? AND o.kind = 'carry_out' AND o.deleted_at IS NULL
              AND c.kind = 'carry_in' AND c.deleted_at IS NULL
              AND p.deleted_at IS NULL AND p.status IN ('approved', 'paid')`,
          item.id
        )
      : x.get<{ label: string }>(
          `SELECT label FROM commission_period
            WHERE plan_id = ? AND starts_on > ? AND deleted_at IS NULL
              AND status IN ('approved', 'paid')
            ORDER BY starts_on DESC`,
          item.planId,
          item.endsOn
        )
    )?.label;

  const reopen: PeriodApi["reopen"] = (id, version) =>
    x.tx(() => {
      const item = period(id);
      if (item.status === "paid") x.fail("periodPaid", { label: item.label });
      expect(item, ["approved"]);
      noOpenDisputes(item);
      const next = builtOn(item);
      if (next !== undefined)
        x.fail("periodCarriedOn", { label: item.label, next });
      for (const row of x.all<{
        id: string;
        version: number;
        staff_name: string;
        export_ref: string | null;
      }>(
        "SELECT id, version, staff_name, export_ref FROM commission_extra_payment WHERE period_id = ? AND deleted_at IS NULL",
        item.id
      )) {
        if (row.export_ref !== null)
          x.fail("payoutExported", {
            name: row.staff_name,
            ref: row.export_ref,
          });
        x.stores.extraPayment.remove(row.id, row.version);
      }
      const updated = toPeriod(
        x.stores.period.update(item.id, version, {
          status: "computed",
          approvals: [],
          approved_at: null,
        }) as PeriodRow
      );
      x.emit({ type: "commission.period.reopened", period: updated });
      return updated;
    });

  const markPaid: PeriodApi["markPaid"] = (id, version, input) =>
    x.tx(() => {
      const item = period(id);
      expect(item, ["approved"]);
      if (typeof input?.paidOn !== "string" || !isCalendarDate(input.paidOn))
        x.fail("invalid", {}, { paidOn: x.texts.fields.invalidDay });
      const updated = toPeriod(
        x.stores.period.update(item.id, version, {
          status: "paid",
          paid_on: input.paidOn,
          payment_ref:
            typeof input.reference === "string" && input.reference.trim() !== ""
              ? input.reference.trim().slice(0, LIMITS.label)
              : null,
        }) as PeriodRow
      );
      x.emit({ type: "commission.period.paid", period: updated });
      return updated;
    });

  const linesList: LineApi["list"] = (query) => {
    if (typeof query?.periodId !== "string" || !isId(query.periodId))
      throw new TypeError("lines.list: periodId must be a period id");
    return x
      .all<LineRow>(
        `${LIVE_LINES} ORDER BY staff_id, date, created_at, id`,
        query.periodId
      )
      .filter(
        (row) =>
          (query.staffId === undefined || row.staff_id === query.staffId) &&
          (query.kind === undefined || row.kind === query.kind)
      )
      .map(toLine);
  };

  const addAdjustment: LineApi["addAdjustment"] = (input) => {
    const { value, fields } = validateAdjustmentInput(input, x.texts);
    x.invalid(fields);
    return x.tx(() => {
      const item = period(value.periodId);
      writable(item);
      x.staff(value.staffId);
      const corrects =
        value.correctsPeriodId === null ? null : period(value.correctsPeriodId);
      return writeManual(
        item.id,
        lineDraft({
          staffId: value.staffId,
          kind: "adjustment",
          date: item.endsOn,
          amount: value.amount,
          refType: corrects === null ? null : COMMISSION_RECORD_TYPES.period,
          refId: corrects === null ? null : corrects.id,
          note: value.reason,
        })
      );
    });
  };

  const removeAdjustment: LineApi["removeAdjustment"] = (id, version) => {
    x.tx(() => {
      const item = line(id);
      if (item.origin !== "manual") x.fail("lineNotManual");
      const owner = period(item.periodId);
      writable(owner);
      noOpenDisputes(owner, item.id);
      x.stores.line.remove(item.id, version);
      refreshCarry(owner);
      touch(owner.id);
    });
  };

  return {
    periods: {
      create,
      get,
      list,
      preview,
      remove,
      compute,
      submit,
      approve,
      returnToDraft,
      reopen,
      markPaid,
    },
    lines: { list: linesList, addAdjustment, removeAdjustment },
    period,
    line,
    writable,
    writeManual,
  };
};

export { createPeriods, toLine };
export type { LineRow, PeriodsPart };
