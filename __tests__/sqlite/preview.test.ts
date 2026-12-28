import { DatabaseSync } from "node:sqlite";

import { describe, expect, test, vi } from "vitest";

import type {
  CommissionMonth,
  CommissionPreview,
  ComputeResult,
  Period,
} from "../../lib/index";
import { basisOf, wasPaid } from "../reference/period-reading";
import { MISSING, setup } from "../support/commission";
import { openEngine } from "../support/engine";
import type { Engine, EngineOptions } from "../support/engine";
import { refusal } from "../support/refusal";

const NOVEMBER = { startsOn: "2026-11-01", endsOn: "2026-11-30" };

const build = (options: EngineOptions = {}) => {
  const engine = openEngine(options);
  const ali = engine.hire("Ali");
  const veli = engine.hire("Veli");
  engine.service.rules.save({
    name: "%10",
    method: "percent",
    ratePpm: 100_000,
    returnWindowDays: 60,
  });
  engine.sales.push(
    { id: "s1", staffId: ali.id, date: "2026-11-03", amount: 1_000 },
    { id: "s2", staffId: veli.id, date: "2026-11-04", amount: 2_000 }
  );
  const value = <T>(channel: string, input?: unknown): T => {
    const answer = engine.answer(channel, input);
    if (!answer.ok) throw new Error(`${channel}: ${answer.message}`);
    return answer.value as T;
  };
  return { ...engine, ali, veli, value };
};

/** What the screen sends: the days and each person's pay as it was shown. */
const asShown = ({ startsOn, endsOn, entries }: CommissionPreview) => ({
  startsOn,
  endsOn,
  shown: entries.map(({ staffId, payableAmount }) => ({
    staffId,
    amount: payableAmount,
  })),
});

describe("a month before its approval", () => {
  test("is shown as it would be computed; no row and no journal line is written", () => {
    const { value, periods, written, tracked } = build();
    const rows = written();
    const shown = value<CommissionPreview>("commission.period.preview", {
      month: "2026-11",
    });
    expect(shown).toMatchObject({
      ...NOVEMBER,
      label: "Kasım 2026",
      isOver: true,
      period: null,
      totalAmount: 300,
      warnings: [],
      entries: [
        { name: "Ali", payableAmount: 100 },
        { name: "Veli", payableAmount: 200 },
      ],
    });
    expect(written()).toBe(rows);
    expect(tracked).toEqual([]);
    expect(periods.list()).toEqual([]);
  });

  test("reads a file that takes no writes", () => {
    const { db, periods } = build();
    db.exec("PRAGMA query_only = ON");
    expect(periods.preview("2026-11").totalAmount).toBe(300);
  });

  test("one approved is as it was, whatever changed since", () => {
    const engine = build();
    engine.approve("2026-11");
    const before = engine.periods.month("2026-11");
    engine.sales.push({
      id: "late",
      staffId: engine.ali.id,
      date: "2026-11-05",
      amount: 9_000,
    });
    expect(engine.periods.preview("2026-11")).toEqual({
      ...before,
      // The late sale changes no pay; it is told.
      leftOut: 1,
      totalAmount: 300,
      warnings: [],
    });
  });

  test("is refused as its compute would be", () => {
    const { service, periods, ali } = build();
    service.periods.create({
      startsOn: "2026-11-10",
      endsOn: "2026-11-20",
      label: "Ara",
    });
    expect(refusal(() => periods.preview("2026-11")).message).toContain("Ara");
    expect(
      refusal(() => service.periods.preview({ id: MISSING }, {})).code
    ).toBe("NOT_FOUND");
    expect(
      refusal(() =>
        service.periods.preview({ startsOn: "x", endsOn: "2026-11-30" }, {})
      ).code
    ).toBe("INVALID");
    expect(() =>
      service.periods.preview(
        { startsOn: "2026-12-01", endsOn: "2026-12-31" },
        {
          facts: [
            {
              staffId: ali.id,
              date: "2026-11-01",
              sourceType: "sale.line",
              sourceId: "s",
            },
          ],
        }
      )
    ).toThrow(TypeError);
  });

  test("keeps the differences written by hand, as its compute does", () => {
    const engine = build();
    const { period } = engine.compute("2026-11");
    engine.service.lines.addAdjustment({
      periodId: period.id,
      staffId: engine.ali.id,
      amount: -5_000,
      reason: "Avans",
    });
    engine.compute("2026-11");
    expect(engine.paysOf("2026-11")).toEqual({ Ali: 0, Veli: 200 });
  });
});

/** Numbers that look random and are the same on every run. */
const dice = (seed: number) => {
  let state = seed;
  return (sides: number): number => {
    state = (state * 48_271) % 2_147_483_647;
    return state % sides;
  };
};

// Forty files with everything a month can hold, on a computer that does other work too.
test(
  "in 40 random files every month's preview is what its compute stores and its approval pays, read as version 1.6.0 read it",
  {
    timeout: 60_000,
  },
  () => {
    let paidBefore = 0;
    const months = ["2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
    for (let seed = 1; seed <= 40; seed += 1) {
      const roll = dice(seed * 7_919);
      const engine = build();
      engine.sales.length = 0;
      const { service, sales, refunds, returns, periods } = engine;
      service.rules.save({
        name: "Boya",
        method: "per_job",
        amount: 333,
        scope: { kind: ["boya"] },
      });
      const people = [engine.ali.id, engine.veli.id, engine.hire("Çiğdem").id];
      for (const [index, month] of months.entries()) {
        const day = (): string =>
          `${month}-${String(roll(28) + 1).padStart(2, "0")}`;
        for (let count = roll(12); count > 0; count -= 1) {
          const id = `${month}-${String(count)}`;
          const isJob = roll(2) === 0;
          sales.push({
            id,
            staffId: people[roll(3)] as string,
            date: day(),
            amount: roll(100_000) - 5_000,
            ...(isJob ? { job: `IE-${month}-${String(roll(4))}` } : {}),
            attributes: isJob && roll(2) === 0 ? { kind: "boya" } : {},
          });
        }
        // A sale of an approved month moved into this one: it was paid already, or taken back.
        for (const sale of sales)
          if (sale.date < `${month}-01` && roll(6) === 0) sale.date = day();
        const earlier = sales.filter(({ date }) => date < `${month}-01`);
        for (let count = roll(4); count > 0 && earlier.length > 0; count -= 1) {
          const sale = earlier[roll(earlier.length)] as (typeof sales)[number];
          if (sale.job !== undefined && roll(2) === 0)
            returns.push({
              jobType: "sale.order",
              jobId: sale.job,
              returnType: "sale.order",
              returnId: `R-${month}-${String(count)}`,
              previousDeliveredOn: sale.date,
              returnOpenedOn: `${month}-01`,
              date: day(),
            });
          else
            refunds.push({
              sourceType: "sale.line",
              sourceId: sale.id,
              refundType: "sale.refund",
              refundId: `F-${month}-${String(count)}`,
              date: day(),
              ...(roll(2) === 0 ? { part: { taken: 1, of: 3 } } : {}),
            });
        }
        // The support's compute compares the preview with what it stores.
        if (roll(2) === 0) {
          const { period } = engine.compute(month);
          if (roll(2) === 0)
            service.lines.addAdjustment({
              periodId: period.id,
              staffId: people[roll(3)] as string,
              amount: roll(20_000) - 10_001,
              reason: "Fark",
            });
          engine.compute(month);
        }
        const shown = periods.preview(month);
        const isJobRule = (kind?: string): boolean => kind === "boya";
        const left = sales
          .filter(
            (sale) =>
              sale.date.startsWith(month) &&
              sale.amount >= 0 &&
              (isJobRule(sale.attributes?.["kind"]) && sale.job !== undefined
                ? wasPaid(engine.db, "sale.order", sale.job)
                : wasPaid(engine.db, "sale.line", sale.id))
          )
          .map(({ id }) => id);
        expect(
          shown.warnings
            .filter(({ code }) => code === "already_paid")
            .map(({ sourceId }) => sourceId)
        ).toEqual(left);
        paidBefore += left.length;
        const approved = periods.approveShown(asShown(shown));
        expect(approved.totalAmount).toBe(shown.totalAmount);
        expect(periods.month(month).entries).toEqual(shown.entries);
        expect(shown.entries).toEqual(
          basisOf(periods.statement(approved.id), periods.sourceOf)
        );
        expect(periods.list()).toHaveLength(index + 1);
      }
    }
    expect(paidBefore).toBeGreaterThan(20);
  }
);

test("no question of a month reads every line there is", () => {
  const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
  const engine = build();
  engine.returns.push({
    jobType: "sale.order",
    jobId: "IE1",
    returnType: "sale.order",
    returnId: "IE9",
    previousDeliveredOn: "2026-10-03",
    returnOpenedOn: "2026-11-02",
    date: "2026-11-05",
  });
  engine.refunds.push({
    sourceType: "sale.line",
    sourceId: "s1",
    refundType: "sale.refund",
    refundId: "r1",
    date: "2026-11-05",
  });
  engine.value(
    "commission.period.approve",
    asShown(engine.periods.preview("2026-11"))
  );
  engine.compute("2026-12");
  const asked = new Set(
    prepare.mock.calls
      .map(([sql]) => sql)
      .filter((sql) => /^\s*SELECT[^]*commission_line/u.test(sql))
  );
  prepare.mockRestore();
  expect(asked.size).toBeGreaterThan(5);
  for (const sql of asked) {
    const count = Math.max(
      ...[...sql.matchAll(/\?(\d?)/gu)].map(([, at], index) =>
        at === "" ? index + 1 : Number(at)
      )
    );
    const plan = (
      engine.db
        .prepare(`EXPLAIN QUERY PLAN ${sql}`)
        .all(...Array.from({ length: count }, () => "[]")) as {
        detail: string;
      }[]
    ).map(({ detail }) => detail);
    expect(
      plan.filter((step) => /^SCAN (l|c|commission_line)\b/u.test(step)),
      sql
    ).toEqual([]);
  }
});

test("a person's card is read once however many jobs they did", () => {
  const read = vi.fn<(id: string, options?: { deleted?: boolean }) => never>();
  const { service, employee, hire } = setup({ staff: { get: read } });
  read.mockImplementation(
    (id, options) =>
      (options === undefined
        ? employee.staff.get(id)
        : employee.staff.get(id, options)) as never
  );
  const ali = hire("Ali");
  service.rules.save({ name: "%10", method: "percent", ratePpm: 100_000 });
  const facts = Array.from({ length: 50 }, (_, index) => ({
    staffId: ali.id,
    date: "2026-11-03",
    sourceType: "sale.line",
    sourceId: `s${String(index)}`,
    amount: 1_000,
  }));
  expect(service.periods.preview(NOVEMBER, { facts }).totalAmount).toBe(5_000);
  // Once to know them, once more for their name on the statement.
  expect(read).toHaveBeenCalledTimes(2);
});

test("a sales plan's period without terms is refused as its compute is", () => {
  const { service } = build();
  const plan = service.plans.save({
    name: "Satış",
    scope: "individual",
    periodKind: "month",
  } as never);
  const period = service.periods.create({ planId: plan.id, ...NOVEMBER });
  const codeOf = (work: () => unknown) => refusal(work).message;
  expect(codeOf(() => service.periods.preview({ id: period.id }, {}))).toBe(
    codeOf(() => service.periods.compute(period.id, period.version, {}))
  );
});

describe("the approval of what was shown", () => {
  const approve = (engine: ReturnType<typeof build>) =>
    engine.value<Period>(
      "commission.period.approve",
      asShown(engine.periods.preview("2026-11"))
    );

  test("makes, computes and approves the month in one step and posts it once", () => {
    const engine = build();
    const { creditsOf, ali, veli, periods, tracked } = engine;
    const approved = approve(engine);
    expect(approved).toMatchObject({
      ...NOVEMBER,
      label: "Kasım 2026",
      status: "approved",
      totalAmount: 300,
    });
    expect(creditsOf(ali.id)).toEqual([["2026-11-30", 100]]);
    expect(creditsOf(veli.id)).toEqual([["2026-11-30", 200]]);
    expect(periods.list()).toHaveLength(1);
    expect(tracked).toEqual([]);
  });

  test("asked twice, the second answers the same period and writes nothing", () => {
    const engine = build();
    const request = asShown(engine.periods.preview("2026-11"));
    const first = engine.value<Period>("commission.period.approve", request);
    const rows = engine.written();
    expect(engine.value("commission.period.approve", request)).toEqual(first);
    expect(engine.written()).toBe(rows);
    // Another amount is not the same request.
    expect(
      engine.answer("commission.period.approve", { ...request, shown: [] }).code
    ).toBe("PERIOD_LOCKED");
    expect(engine.creditsOf(engine.ali.id)).toHaveLength(1);
  });

  test("refused when anyone's pay changed: no period, no line, no credit", () => {
    const engine = build();
    const request = asShown(engine.periods.preview("2026-11"));
    engine.sales.push({
      id: "late",
      staffId: engine.ali.id,
      date: "2026-11-05",
      amount: 500,
    });
    const answer = engine.answer("commission.period.approve", request);
    expect(answer).toMatchObject({ ok: false, code: "CONFLICT" });
    expect(answer.message).toContain("Kasım 2026");
    expect(engine.periods.list()).toEqual([]);
    for (const table of ["commission_period", "commission_line"])
      expect(
        engine.db.prepare(`SELECT count(*) AS rows FROM ${table}`).get()
      ).toEqual({ rows: 0 });
    expect(engine.creditsOf(engine.ali.id)).toEqual([]);
  });

  test("a month an earlier version computed and left is approved as it is shown now", () => {
    const engine = build();
    const { period } = engine.value<ComputeResult>(
      "commission.period.compute",
      NOVEMBER
    );
    engine.sales.push({
      id: "late",
      staffId: engine.ali.id,
      date: "2026-11-05",
      amount: 500,
    });
    const shown = engine.periods.preview("2026-11");
    expect(shown.period).toMatchObject({ id: period.id, status: "computed" });
    expect(shown.totalAmount).toBe(350);
    const approved = approve(engine);
    expect(approved).toMatchObject({ id: period.id, status: "approved" });
    expect(engine.creditsOf(engine.ali.id)).toEqual([["2026-11-30", 150]]);
    expect(engine.periods.list()).toHaveLength(1);
  });

  test("an engine that pays its periods pays it afterwards", () => {
    const engine = build({ pays: "money" });
    const { id, version } = approve(engine);
    engine.value("commission.period.pay", {
      id,
      version,
      paidOn: "2026-12-05",
      method: "cash",
    });
    expect(engine.posted).toHaveLength(2);
    expect(
      engine.value<CommissionMonth>("commission.month", { month: "2026-11" })
        .period?.status
    ).toBe("paid");
    expect(approve(engine).status).toBe("paid");
  });

  test.each([
    ["no list", { ...NOVEMBER, shown: "x" }, ["shown"]],
    ["a person without a name", { ...NOVEMBER, shown: [null] }, ["shown"]],
    [
      "half a kuruş",
      { ...NOVEMBER, shown: [{ staffId: "a", amount: 0.5 }] },
      ["shown"],
    ],
    ["wrong days", { shown: [] }, ["startsOn", "endsOn"]],
    ["neither", {}, ["id", "version"]],
  ])("a wrong request is refused by its field: %s", (_, request, fields) => {
    const engine: Engine = build();
    const answer = engine.answer("commission.period.approve", request);
    expect(answer.code).toBe("INVALID");
    expect(answer.fields.map(({ field }) => field)).toEqual(fields);
  });
});
