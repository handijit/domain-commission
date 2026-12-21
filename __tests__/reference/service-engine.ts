// The prim periods and the rule record as the service engine 13.6.0 had them, kept word for word
// where the package's own replaced them (its input schemas, `zod`, and the SQL that read its work
// orders left out: the labour lines are handed in as the query answered them).
// `engine-comparison.test.ts` runs both on the same random days. Not a pattern to follow.
import { pickRule } from "../../lib/index";
import type { ReturnFact, Rule, StageShare, WorkFact } from "../../lib/index";
import type { CommissionService } from "../../lib/sqlite";

const LINE_TYPE = "workorder.line";
const WORK_ORDER_TYPE = "workorder.work_order";
const REPAIR_TYPE = "repairType";
const SERVICE = "service";

const MONTHS = [
  "Ocak",
  "Şubat",
  "Mart",
  "Nisan",
  "Mayıs",
  "Haziran",
  "Temmuz",
  "Ağustos",
  "Eylül",
  "Ekim",
  "Kasım",
  "Aralık",
];

/** A labour line of a completed work order, as the period's facts read it. */
type LabourRow = {
  id: string;
  work_order_id: string;
  employee_id: string | null;
  /** The line's net, which `lineNet` gave. */
  net: number;
  quantity: number;
  completed_on: string;
  type_id: string;
  product_id: string | null;
  return_job: number;
};

type StageWorker = { stage: string; employee_id: string };

/** What the old module read of its engine. */
type OldWorld = {
  labour: () => readonly LabourRow[];
  workers: () => ReadonlyMap<string, readonly StageWorker[]>;
  returns: () => readonly ReturnFact[];
  /** A work order's code and object ("IE000041 · 34 ABC 123"). */
  codeOf: (workOrderId: string) => string;
  /** The staff ledger's `record`, as `postCommission` called it. */
  record: (entry: {
    staffId: string;
    kind: "commission";
    date: string;
    month: string;
    amount: number;
    description: string;
    sourceType: string;
    sourceId: string;
  }) => void;
};

const periodLabel = (startsOn: string, endsOn: string): string => {
  const [year, month] = startsOn.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (
    startsOn.endsWith("-01") &&
    endsOn === `${startsOn.slice(0, 8)}${String(last)}`
  )
    return `${MONTHS[month - 1] as string} ${String(year)}`;
  const day = (iso: string) => iso.split("-").reverse().join(".");
  return `${day(startsOn)} – ${day(endsOn)}`;
};

const monthDays = (month: string): { startsOn: string; endsOn: string } => {
  const [year, number] = month.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return {
    startsOn: `${month}-01`,
    endsOn: `${month}-${String(last).padStart(2, "0")}`,
  };
};

/** The facts of the labour lines, shared with the package's side as its engine would keep them. */
const labourFacts = (
  labour: readonly LabourRow[],
  workers: ReadonlyMap<string, readonly StageWorker[]>,
  ruleOf: (fact: WorkFact) => { method: string } | undefined
): WorkFact[] =>
  labour.flatMap((line): WorkFact[] => {
    const fact: WorkFact = {
      staffId: line.employee_id ?? "",
      date: line.completed_on,
      sourceType: LINE_TYPE,
      sourceId: line.id,
      jobType: WORK_ORDER_TYPE,
      jobId: line.work_order_id,
      amount: line.net,
      minutes: Math.round((line.quantity * 60) / 10_000),
      returnJob: line.return_job === 1,
      attributes: {
        [REPAIR_TYPE]: line.type_id,
        ...(line.product_id === null ? {} : { [SERVICE]: line.product_id }),
      },
    };
    const stages =
      ruleOf(fact)?.method === "stage_share"
        ? (workers.get(line.work_order_id) ?? [])
        : [];
    if (stages.length > 0)
      return stages.map(({ stage, employee_id }) => ({
        ...fact,
        staffId: employee_id,
        stage,
      }));
    return line.employee_id === null ? [] : [{ ...fact, stage: null }];
  });

const oldCommission = (commission: CommissionService, world: OldWorld) => {
  const factsOf = (
    startsOn: string,
    endsOn: string
  ): { facts: WorkFact[]; returns: ReturnFact[] } => {
    const inside = (date: string) => date >= startsOn && date <= endsOn;
    const rules = commission.rules.list({ active: true });
    return {
      facts: labourFacts(
        world.labour().filter((line) => inside(line.completed_on)),
        world.workers(),
        (fact) => pickRule(rules, fact)
      ),
      returns: world.returns().filter((row) => inside(row.date)),
    };
  };

  const basisOf = (periodId: string, staffId?: string) => {
    const statement = commission.statement.get(
      periodId,
      ...(staffId === undefined ? [] : [staffId])
    );
    return statement.entries.map((entry) => {
      const byOrder = new Map<
        string,
        {
          reference: string;
          workOrderId: string | null;
          baseAmount: number;
          amount: number;
        }
      >();
      for (const line of entry.lines) {
        const named = {
          reference: line.jobId === null ? null : world.codeOf(line.jobId),
          workOrderId: line.jobId,
        };
        const key = line.jobId ?? line.id;
        const known = byOrder.get(key);
        byOrder.set(key, {
          reference: named.reference ?? line.note,
          workOrderId: named.workOrderId,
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
        workOrders: [...byOrder.values()],
      };
    });
  };

  return {
    ofStaff: (staffId: string) =>
      commission.periods
        .list()
        .slice(0, 12)
        .flatMap((period) =>
          basisOf(period.id, staffId).map((entry) => ({
            periodId: period.id,
            label: period.label,
            startsOn: period.startsOn,
            endsOn: period.endsOn,
            status: period.status,
            payableAmount: entry.payableAmount,
            workOrders: entry.workOrders,
          }))
        ),
    list: () =>
      [...commission.periods.list()].sort((a, b) =>
        b.startsOn.localeCompare(a.startsOn)
      ),
    compute: (
      input:
        | { id: string; version: number }
        | { startsOn: string; endsOn: string; label?: string }
    ) => {
      const period =
        "id" in input
          ? {
              ...(commission.periods.get(input.id) as NonNullable<
                ReturnType<typeof commission.periods.get>
              >),
              version: input.version,
            }
          : commission.periods.create({
              startsOn: input.startsOn,
              endsOn: input.endsOn,
              label:
                input.label?.trim() ||
                periodLabel(input.startsOn, input.endsOn),
            });
      return commission.periods.compute(
        period.id,
        period.version,
        factsOf(period.startsOn, period.endsOn)
      );
    },
    approve: (periodId: string, stored: number) => {
      const approved = commission.periods.approve(periodId, stored);
      for (const line of commission.statement
        .get(approved.id)
        .entries.map((entry) => ({
          staffId: entry.staffId,
          amount: entry.payableAmount,
        }))) {
        if (line.amount <= 0) continue;
        world.record({
          staffId: line.staffId,
          kind: "commission",
          date: approved.endsOn,
          month: approved.endsOn.slice(0, 7),
          amount: line.amount,
          description: `Usta primi · ${approved.label}`,
          sourceType: "commission.statement",
          sourceId: `${approved.id}:${line.staffId}`,
        });
      }
      return approved;
    },
    month: (month: string) => {
      const { startsOn, endsOn } = monthDays(month);
      const period =
        commission.periods
          .list()
          .find(
            (each) => each.startsOn === startsOn && each.endsOn === endsOn
          ) ?? null;
      return {
        month,
        startsOn,
        endsOn,
        label: periodLabel(startsOn, endsOn),
        period,
        entries: period === null ? [] : basisOf(period.id),
      };
    },
  };
};

type Row = Record<string, unknown> & { id: string; version: number };

const textOf = (value: unknown): string =>
  typeof value === "string" ? value : "";

/** The old bridge of the rule record. */
const oldRuleRecord = (commission: CommissionService) => {
  const ruleRow = (rule: Rule): Row => ({
    id: rule.id,
    version: rule.version,
    created_at: rule.createdAt,
    updated_at: rule.updatedAt,
    deleted_at: null,
    name: rule.name,
    method: rule.method,
    rate: rule.ratePpm === null ? null : rule.ratePpm / 100,
    amount: rule.amount,
    stage_shares: rule.stageShares.map(({ stage, sharePpm }) => ({
      stage,
      share: sharePpm,
    })),
    return_window_days: rule.returnWindowDays,
    repair_types: rule.scope[REPAIR_TYPE] ?? [],
    services: rule.scope[SERVICE] ?? [],
    employee: rule.staffId,
    active: rule.isActive,
  });
  return {
    list: ({
      search,
      filters,
      offset,
      limit,
    }: {
      search: string;
      filters: Readonly<Record<string, unknown>>;
      offset: number;
      limit: number;
    }) => {
      const needle = search.toLocaleLowerCase("tr");
      const methods = Array.isArray(filters.method)
        ? (filters.method as string[])
        : [];
      const all = commission.rules
        .list()
        .filter(
          (rule) =>
            (needle === "" ||
              rule.name.toLocaleLowerCase("tr").includes(needle)) &&
            (methods.length === 0 || methods.includes(rule.method))
        )
        .map(ruleRow);
      return { rows: all.slice(offset, offset + limit), total: all.length };
    },
    get: (ruleId: string) => {
      const rule = commission.rules.get(ruleId);
      return rule === null ? null : ruleRow(rule);
    },
    save: (
      {
        values,
        version: stored,
      }: {
        values: Readonly<Record<string, unknown>>;
        version: number | null;
      },
      previous: Row | null
    ) => {
      const value = (field: string): unknown =>
        field in values ? values[field] : previous?.[field];
      const list = (field: string): string[] =>
        (value(field) as string[] | null | undefined) ?? [];
      const rate = (value("rate") ?? null) as number | null;
      const window = (value("return_window_days") ?? null) as number | null;
      const scope = Object.fromEntries(
        (
          [
            [REPAIR_TYPE, list("repair_types")],
            [SERVICE, list("services")],
          ] as const
        ).filter(([, values]) => values.length > 0)
      );
      const employee = textOf(value("employee"));
      const method = value("method") as Rule["method"];
      const stageShares: StageShare[] =
        method === "stage_share"
          ? (
              (value("stage_shares") as
                { stage: string; share: number }[] | null | undefined) ?? []
            ).map(({ stage, share }) => ({ stage, sharePpm: share }))
          : [];
      return commission.rules.save({
        ...(previous === null
          ? {}
          : { id: previous.id, version: stored as number }),
        name: textOf(value("name")),
        method,
        ratePpm: rate === null ? null : rate * 100,
        stageShares,
        amount: (value("amount") ?? null) as number | null,
        returnWindowDays: window,
        scope,
        staffId: employee === "" ? null : employee,
        isActive: value("active") !== false,
      }).id;
    },
    remove: ({ id: ruleId, version: stored }: Row) => {
      commission.rules.remove(ruleId, stored);
    },
  };
};

export { labourFacts, oldCommission, oldRuleRecord };
export type { LabourRow, StageWorker };
