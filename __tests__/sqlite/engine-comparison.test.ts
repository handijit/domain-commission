import { isServiceError } from "@handijitcom/data";
import { createStaffAccount } from "@handijitcom/domain-employee/sqlite";
import { expect, test } from "vitest";

import type { ReturnFact } from "../../lib/index";
import { commissionPeriods, commissionRuleRecord } from "../../lib/sqlite";
import {
  labourFacts,
  oldCommission,
  oldRuleRecord,
} from "../reference/service-engine";
import type { LabourRow, StageWorker } from "../reference/service-engine";
import { setup } from "../support/commission";

/** What one side of the comparison answers: the old engine's code or the package's. */
type Side = {
  rules: {
    list: (query: never) => { rows: readonly object[]; total: number };
    get: (id: string) => Record<string, unknown> | null;
    save: (save: never, previous: never) => string;
    remove: (item: never) => void;
  };
  month: (month: string) => object;
  compute: (input: never) => { period: { id: string; version: number } };
  approve: (id: string, version: number) => object;
  list: () => readonly object[];
  ofStaff: (staffId: string) => readonly object[];
};

const NAMES = ["Ali Yılmaz", "Çiğdem Şahin", "İsmail Ünal", "Şule Ak"];
const START = Date.parse("2026-12-15T09:00:00.000Z");
const MONTHS = ["2026-09", "2026-10", "2026-11", "2026-12"];
const FIRST = { field: "name", direction: "asc" } as const;

/** Both sides start from the same staff; each has its own file, its lines and its answers. */
const openSide = (isNew: boolean) => {
  const world = setup({ start: START });
  const { data, service, employee, party } = world;
  const staff = NAMES.map((name) => world.hire(name).id);
  const labour: LabourRow[] = [];
  const workers = new Map<string, StageWorker[]>();
  const returns: ReturnFact[] = [];
  const codeOf = (id: string): string => `İş ${id}`;
  const build = (): Side => {
    if (!isNew) {
      const old = oldCommission(service, {
        labour: () => labour,
        workers: () => workers,
        returns: () => returns,
        codeOf,
        record: (entry) => {
          employee.ledger.record(entry);
        },
      });
      return {
        ...old,
        rules: oldRuleRecord(service) as never,
        // The engine ran each operation in a transaction.
        compute: (input) => data.transaction(() => old.compute(input)),
        approve: (id, version) =>
          data.transaction(() => old.approve(id, version)),
      };
    }
    const periods = commissionPeriods(data, service, {
      facts: ({ startsOn, endsOn }, { ruleOf }) => {
        const inside = (date: string) => date >= startsOn && date <= endsOn;
        return {
          facts: labourFacts(
            labour.filter((line) => inside(line.completed_on)),
            workers,
            ruleOf
          ),
          returns: returns.filter(({ date }) => inside(date)),
        };
      },
      sourceOf: ({ jobId }) =>
        jobId === null ? null : { reference: codeOf(jobId), recordId: jobId },
      account: createStaffAccount(data, employee, {
        money: { post: () => "", reverse: () => undefined },
        contacts: party.contacts,
      }),
    });
    return {
      ...periods,
      rules: commissionRuleRecord(service, {
        scopes: { repair_types: "repairType", services: "service" },
      }) as never,
    };
  };
  return {
    ...world,
    staff,
    labour,
    workers,
    returns,
    side: build(),
    credits: () =>
      staff.map((staffId) =>
        employee.ledger.entries({ staffId, limit: 200 }).rows.map(
          ({ kind, date, month, amount, description, sourceType, sourceId }) =>
            ({
              kind,
              date,
              month,
              amount,
              description,
              sourceType,
              sourceId,
            }) as object
        )
      ),
  };
};

/** What the package answers over the engine's, taken off before the two are compared. */
const ADDED = new Set([
  "isOver",
  "leftOut",
  "basis",
  "min_participants",
  "floor_amount",
  "valid_from",
  "valid_until",
  "note",
]);
const RENAMED: Readonly<Record<string, string>> = {
  workOrders: "sources",
  workOrderId: "recordId",
};
const UUID = /[0-9a-f]{8}-[0-9a-f-]{27}/g;

/** An answer with its ids as the order they were first seen in, one count a side. */
const createNormalizer = () => {
  const seen = new Map<string, number>();
  const normal = (value: unknown): unknown => {
    // Each side's clock runs on its own writes.
    if (typeof value === "string" && /T.*Z$/.test(value)) return "at";
    if (typeof value === "string")
      return value.replace(
        UUID,
        (id) => `#${String(seen.get(id) ?? seen.set(id, seen.size).size - 1)}`
      );
    if (Array.isArray(value)) return value.map(normal);
    if (typeof value !== "object" || value === null) return value;
    return Object.fromEntries(
      Object.entries(value)
        // The approval computes once more: a period of the same lines, some versions on.
        .filter(
          ([key]) =>
            !ADDED.has(key) && !(key === "version" && "computedAt" in value)
        )
        .map(([key, each]) => [RENAMED[key] ?? key, normal(each)])
        .sort(([a], [b]) => String(a).localeCompare(String(b)))
    );
  };
  return normal;
};

const outcome = (work: () => unknown): unknown => {
  try {
    return { value: work() };
  } catch (error) {
    if (isServiceError(error))
      return { refused: error.code, reason: error.details.reason };
    throw error;
  }
};

test.each([1, 2, 3, 4, 5, 6, 7, 8])("random months, seed %i", (seed) => {
  let state = seed * 7_919;
  const next = (below: number): number => {
    state = (state * 48_271) % 2_147_483_647;
    return state % below;
  };
  const pick = <T>(list: readonly T[]): T => list[next(list.length)] as T;
  const sides = [openSide(false), openSide(true)].map((world) => ({
    world,
    normal: createNormalizer(),
  }));
  type World = ReturnType<typeof openSide>;
  let compared = 0;
  let refused = 0;
  /** The same step on both sides, with the same answer. */
  const both = (what: string, step: (world: World) => unknown): void => {
    const [old, own] = sides.map(({ world, normal }) => {
      world.tick();
      return normal(outcome(() => step(world)));
    });
    expect(own, what).toEqual(old);
    compared += 1;
    if (typeof old === "object" && old !== null && "refused" in old)
      refused += 1;
  };

  const rule = (index: number): Record<string, unknown> => {
    const method = pick(["percent", "per_job", "hourly", "stage_share"]);
    return {
      name: `${pick(["İşçilik", "Boya", "Çırak", ""])} ${String(index)}`.trim(),
      method,
      rate:
        method === "percent" || method === "stage_share"
          ? next(3_000) + 1
          : null,
      amount:
        method === "per_job" || method === "hourly" ? next(50_000) + 1 : null,
      stage_shares:
        method === "stage_share"
          ? [
              { stage: "kaporta", share: 333_333 },
              { stage: "boya", share: 666_667 },
            ]
          : [],
      return_window_days: pick([null, 30, 400]),
      repair_types: next(3) === 0 ? ["t1"] : [],
      services: next(4) === 0 ? ["p1"] : [],
      active: next(8) !== 0,
    };
  };
  const approved = new Set<string>();
  let line = 0;
  for (let round = 0; round < 60; round += 1) {
    const kind = next(10);
    if (kind < 2) {
      const values = rule(round);
      const person = next(NAMES.length * 2);
      both(`rule ${String(round)}`, ({ side, staff }) =>
        side.rules.get(
          side.rules.save(
            {
              id: null,
              version: null,
              values: { ...values, employee: staff[person] ?? "" },
            } as never,
            null as never
          )
        )
      );
    } else if (kind === 2) {
      const at = next(6);
      const change = { rate: next(3_000) + 1, name: `Yeni ${String(round)}` };
      const isRemoved = next(3) === 0;
      both(`rule change ${String(round)}`, ({ side }) => {
        const { rows } = side.rules.list({
          search: "",
          filters: {},
          sort: FIRST,
          offset: 0,
          limit: 100,
        } as never);
        const row = rows[at % Math.max(rows.length, 1)] as
          { id: string; version: number } | undefined;
        if (row === undefined) return null;
        if (isRemoved) {
          side.rules.remove(row as never);
          return null;
        }
        return side.rules.get(
          side.rules.save(
            { id: row.id, version: row.version, values: change } as never,
            row as never
          )
        );
      });
    } else if (kind < 7) {
      // A work order completed on a day of a month that is not approved yet, as an engine whose
      // approved month is closed writes it.
      const month = pick(MONTHS);
      if (approved.has(month)) continue;
      const order = `o${String(round)}`;
      const day = `${month}-${String(next(30) + 1).padStart(2, "0")}`;
      const isReturn = next(6) === 0;
      const type = pick(["t1", "t2"]);
      const rows = Array.from({ length: next(3) + 1 }, () => ({
        id: `l${String((line += 1))}`,
        person: next(NAMES.length + 1),
        net: next(90_000) + 1,
        quantity: next(80_000) + 1,
        product: pick(["p1", "p2", null]),
      }));
      const stages =
        next(2) === 0 ? [next(NAMES.length), next(NAMES.length)] : [];
      const earlier = next(200);
      for (const { world } of sides) {
        for (const { id, person, net, quantity, product } of rows)
          world.labour.push({
            id,
            work_order_id: order,
            employee_id: world.staff[person] ?? null,
            net,
            quantity,
            completed_on: day,
            type_id: type,
            product_id: product,
            return_job: isReturn ? 1 : 0,
          });
        if (stages.length > 0)
          world.workers.set(
            order,
            stages.map((person, index) => ({
              stage: index === 0 ? "kaporta" : "boya",
              employee_id: world.staff[person] as string,
            }))
          );
        const first = world.labour[earlier % world.labour.length] as LabourRow;
        if (
          isReturn &&
          first.work_order_id !== order &&
          first.completed_on <= day
        )
          world.returns.push({
            jobType: "workorder.work_order",
            jobId: first.work_order_id,
            returnType: "workorder.work_order",
            returnId: order,
            previousDeliveredOn: first.completed_on,
            returnOpenedOn: day,
            date: day,
          });
      }
    } else {
      const month = pick(MONTHS);
      const isApproved = next(3) === 0;
      both(`compute ${month}`, ({ side }) => {
        const found = side.month(month) as {
          startsOn: string;
          endsOn: string;
          period: { id: string; version: number } | null;
        };
        const { period } = side.compute(
          (found.period === null
            ? { startsOn: found.startsOn, endsOn: found.endsOn }
            : { id: found.period.id, version: found.period.version }) as never
        );
        return isApproved ? side.approve(period.id, period.version) : period;
      });
      if (isApproved) approved.add(month);
      both(`month ${month}`, ({ side }) => side.month(month));
    }
  }
  for (const search of ["", "iş", "ÇIRAK"])
    both(
      `rules ${search}`,
      ({ side }) =>
        side.rules.list({
          search,
          filters: { method: ["percent", "per_job"] },
          sort: FIRST,
          offset: 0,
          limit: 100,
        } as never).rows
    );
  for (const index of NAMES.keys())
    both(`prim of ${NAMES[index] as string}`, ({ side, staff }) =>
      side.ofStaff(staff[index] as string)
    );
  both("the staff account", ({ credits }) => credits());
  expect(compared).toBeGreaterThan(20);
  expect(refused).toBeLessThan(compared);
});
