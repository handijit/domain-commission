import { createUndoStack } from "@handijitcom/data/sqlite";
import { EMPLOYEE_TABLES } from "@handijitcom/domain-employee/sqlite";
import { createStaffAccount } from "@handijitcom/domain-employee/sqlite";
import type { StaffMoneyMovement } from "@handijitcom/domain-employee/sqlite";

import type {
  CommissionPeriods,
  RefundFact,
  ReturnFact,
  WorkFact,
} from "../../lib/index";
import {
  COMMISSION_TABLES,
  commissionPeriodOps,
  commissionPeriods,
} from "../../lib/sqlite";
import type {
  CommissionPeriodOpsOptions,
  CommissionPeriodsOptions,
} from "../../lib/sqlite";
import { setup } from "./commission";

/** A sold line of the small engine under test: a job's line one person did. */
type Sale = {
  id: string;
  staffId: string;
  date: string;
  amount: number;
  job?: string;
  attributes?: Record<string, string>;
  note?: string;
};

type EngineOptions = {
  /** `account`: the approval posts to the staff account. `money`: the engine pays. */
  pays?: "account" | "money" | "none";
  periods?: Partial<CommissionPeriodsOptions>;
  ops?: CommissionPeriodOpsOptions;
  isOn?: boolean;
  start?: number;
};

/**
 * A small engine: its sales, returns and refunds in arrays, its periods over the package and the
 * channels over them, with a real staff account, a till that keeps what is posted and the undo
 * stack an engine has.
 */
const openEngine = ({
  pays = "account",
  periods: periodOptions = {},
  ops: opsOptions = {},
  isOn = true,
  start = Date.parse("2026-12-15T09:00:00.000Z"),
}: EngineOptions = {}) => {
  const world = setup({ start });
  const { data, employee, party, service } = world;
  const sales: Sale[] = [];
  const returns: ReturnFact[] = [];
  const refunds: RefundFact[] = [];
  const posted: StaffMoneyMovement[] = [];
  const till = { isOpen: true };
  const money = {
    post: (movement: StaffMoneyMovement): string => {
      if (!till.isOpen) throw new Error("the till is closed");
      posted.push(movement);
      return `m${String(posted.length)}`;
    },
    reverse: (): void => undefined,
  };
  const account = createStaffAccount(data, employee, {
    money,
    contacts: party.contacts,
  });
  const inside = <T extends { date: string }>(
    list: readonly T[],
    days: { startsOn: string; endsOn: string }
  ): T[] =>
    list.filter(({ date }) => date >= days.startsOn && date <= days.endsOn);
  const periods: CommissionPeriods = commissionPeriods(data, service, {
    facts: (days) => ({
      facts: inside(sales, days).map((sale): WorkFact => ({
        staffId: sale.staffId,
        date: sale.date,
        sourceType: "sale.line",
        sourceId: sale.id,
        amount: sale.amount,
        ...(sale.job === undefined
          ? {}
          : { jobType: "sale.order", jobId: sale.job }),
        ...(sale.attributes === undefined
          ? {}
          : { attributes: sale.attributes }),
      })),
      returns: inside(returns, days),
      refunds: inside(refunds, days),
    }),
    sourceOf: (line) => {
      const sale = sales.find(
        ({ id, job }) =>
          id === line.sourceId ||
          (line.jobId !== null && job === line.jobId) ||
          id === line.refId
      );
      return sale === undefined
        ? null
        : {
            reference: sale.job ?? sale.id,
            recordId: sale.job ?? sale.id,
            note: sale.note ?? "",
          };
    },
    ...(pays === "account" ? { account } : {}),
    ...(pays === "money" ? { money } : {}),
    ...periodOptions,
  });
  const undo = createUndoStack(data, {
    tables: [
      ...Object.values(COMMISSION_TABLES),
      ...Object.values(EMPLOYEE_TABLES),
    ],
  });
  const tracked: string[] = [];
  const ops = commissionPeriodOps(
    {
      isModuleOn: () => isOn,
      track: (label, work) => {
        tracked.push(label);
        return undo.track(label, work);
      },
      transaction: (work) => data.transaction(work),
    },
    periods,
    { pay: pays === "money", ...opsOptions }
  );
  type Answer = {
    ok: boolean;
    value: unknown;
    code: string;
    message: string;
    fields: { field: string; message: string }[];
  };
  const answer = (channel: string, input?: unknown): Answer => {
    const operation = ops[channel];
    if (operation === undefined) throw new Error(`no channel ${channel}`);
    world.tick();
    return operation(input) as Answer;
  };
  /** A month computed, as the wizard does. */
  const compute = (month: string) => {
    world.tick();
    const { period, startsOn, endsOn } = periods.month(month);
    return periods.compute(
      period === null
        ? { startsOn, endsOn }
        : { id: period.id, version: period.version }
    );
  };
  /** A month computed and approved. */
  const approve = (month: string) => {
    const { period } = compute(month);
    world.tick();
    return periods.approve(period.id, period.version);
  };
  /** What a month pays each person, by name. */
  const paysOf = (month: string): Record<string, number> =>
    Object.fromEntries(
      periods
        .month(month)
        .entries.map(({ name, payableAmount }) => [name, payableAmount])
    );
  /** The staff account's prim entries of a person: day and amount. */
  const creditsOf = (staffId: string): [string, number][] =>
    employee.ledger
      .entries({ staffId, limit: 100 })
      .rows.filter((entry) => entry.kind === "commission")
      .map((entry) => [entry.date, entry.amount]);
  return {
    ...world,
    sales,
    returns,
    refunds,
    posted,
    till,
    account,
    periods,
    undo,
    tracked,
    ops,
    answer,
    compute,
    approve,
    paysOf,
    creditsOf,
  };
};

type Engine = ReturnType<typeof openEngine>;

export { openEngine };
export type { Engine, EngineOptions, Sale };
