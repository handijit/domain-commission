import { describe, expect, test } from "vitest";

import { statementDocumentData } from "../../lib/index";
import { commissionPeriods } from "../../lib/sqlite";
import { MISSING } from "../support/commission";
import { NO_BALANCE, openEngine } from "../support/engine";
import type { Engine } from "../support/engine";
import { refusal } from "../support/refusal";

const percent = (
  engine: Engine,
  ratePpm = 100_000,
  extra: Record<string, unknown> = {}
) =>
  engine.service.rules.save({
    name: `%${String(ratePpm / 10_000)}`,
    method: "percent",
    ratePpm,
    ...extra,
  });

describe("a month", () => {
  test("nothing computed yet: its days, whether it is over and no pay", () => {
    const { periods } = openEngine();
    expect(periods.month("2026-11")).toEqual({
      month: "2026-11",
      startsOn: "2026-11-01",
      endsOn: "2026-11-30",
      label: "Kasım 2026",
      isOver: true,
      period: null,
      entries: [],
      leftOut: 0,
    });
    expect(periods.month("2026-12").isOver).toBe(false);
    expect(() => periods.month("2026-13")).toThrow(TypeError);
  });

  test("computed, approved: each person's pay with its jobs goes to their account once", () => {
    const engine = openEngine();
    const { sales, hire, periods, creditsOf } = engine;
    const ali = hire("Ali");
    const veli = hire("Veli");
    percent(engine);
    sales.push(
      {
        id: "s1",
        staffId: ali.id,
        date: "2026-11-03",
        amount: 10_000,
        job: "IE1",
      },
      {
        id: "s2",
        staffId: ali.id,
        date: "2026-11-03",
        amount: 5_000,
        job: "IE1",
      },
      { id: "s3", staffId: veli.id, date: "2026-11-30", amount: 2_000 },
      { id: "s4", staffId: veli.id, date: "2026-12-01", amount: 9_000 }
    );
    engine.compute("2026-11");
    const month = periods.month("2026-11");
    expect(month.period?.status).toBe("computed");
    expect(month.entries).toEqual([
      {
        staffId: ali.id,
        name: "Ali",
        jobs: 1,
        baseAmount: 15_000,
        commissionAmount: 1_500,
        deductionAmount: 0,
        payableAmount: 1_500,
        sources: [
          {
            reference: "IE1",
            recordId: "IE1",
            baseAmount: 15_000,
            amount: 1_500,
          },
        ],
      },
      expect.objectContaining({
        name: "Veli",
        payableAmount: 200,
        sources: [
          { reference: "s3", recordId: "s3", baseAmount: 2_000, amount: 200 },
        ],
      }),
    ]);
    expect(creditsOf(ali.id)).toEqual([]);
    engine.approve("2026-11");
    expect(creditsOf(ali.id)).toEqual([["2026-11-30", 1_500]]);
    expect(creditsOf(veli.id)).toEqual([["2026-11-30", 200]]);
    expect(periods.ofStaff(ali.id)).toEqual([
      expect.objectContaining({
        label: "Kasım 2026",
        status: "approved",
        payableAmount: 1_500,
        sources: month.entries[0]?.sources,
      }),
    ]);
  });

  test("a person's page looks back over the last twelve periods", () => {
    const engine = openEngine();
    const ali = engine.hire("Ali");
    percent(engine);
    const months = Array.from(
      { length: 13 },
      (_, index) =>
        `${String(2025 + Math.floor(index / 12))}-${String((index % 12) + 1).padStart(2, "0")}`
    );
    for (const month of months) {
      engine.sales.push({
        id: month,
        staffId: ali.id,
        date: `${month}-05`,
        amount: 1_000,
      });
      engine.approve(month);
    }
    const seen = engine.periods.ofStaff(ali.id).map(({ label }) => label);
    expect(seen).toHaveLength(12);
    expect(seen[0]).toBe("Ocak 2026");
    expect(seen).not.toContain("Ocak 2025");
  });

  test("days of the engine's own choosing are a period with their name, or the one given", () => {
    const { periods } = openEngine();
    expect(
      periods.compute({ startsOn: "2026-11-01", endsOn: "2026-11-15" }).period
        .label
    ).toBe("01.11.2026 – 15.11.2026");
    expect(
      periods.compute({
        startsOn: "2026-11-16",
        endsOn: "2026-11-30",
        label: " İkinci yarı ",
      }).period.label
    ).toBe("İkinci yarı");
    expect(periods.list().map(({ startsOn }) => startsOn)).toEqual([
      "2026-11-16",
      "2026-11-01",
    ]);
  });

  test("a period of a sales plan is not one of these", () => {
    const { periods, service } = openEngine();
    expect(refusal(() => periods.statement(MISSING)).code).toBe("NOT_FOUND");
    const plan = service.plans.save({
      name: "Satış",
      scope: "individual",
      periodKind: "month",
    } as never);
    const planned = service.periods.create({
      planId: plan.id,
      startsOn: "2026-11-01",
      endsOn: "2026-11-30",
      label: "Plan",
    });
    expect(periods.list()).toEqual([]);
    expect(periods.month("2026-11").period).toBeNull();
    expect(refusal(() => periods.basis(planned.id)).code).toBe("NOT_FOUND");
  });
});

describe("the same work is paid once", () => {
  test("a period computed twice has the same lines; approved it is never computed again", () => {
    const engine = openEngine();
    const { hire, sales, creditsOf, periods } = engine;
    const ali = hire("Ali");
    percent(engine);
    sales.push({ id: "s1", staffId: ali.id, date: "2026-11-03", amount: 777 });
    const first = engine.compute("2026-11");
    const again = engine.compute("2026-11");
    expect(again.period.totalAmount).toBe(first.period.totalAmount);
    expect(again.lines).toHaveLength(first.lines.length);
    // The page of the first compute is behind.
    expect(() =>
      periods.approve(first.period.id, first.period.version)
    ).toThrow(expect.objectContaining({ code: "VERSION_CONFLICT" }));
    const approved = engine.approve("2026-11");
    expect(refusal(() => engine.compute("2026-11")).code).toBe("PERIOD_LOCKED");
    expect(
      refusal(() => periods.approve(approved.id, approved.version)).code
    ).toBe("PERIOD_LOCKED");
    expect(creditsOf(ali.id)).toEqual([["2026-11-30", 78]]);
  });

  test("a sale moved into the next month after its month was approved is left out with a warning", () => {
    const engine = openEngine();
    const { hire, sales } = engine;
    const ali = hire("Ali");
    percent(engine);
    const sale = {
      id: "s1",
      staffId: ali.id,
      date: "2026-11-30",
      amount: 1_000,
    };
    sales.push(sale, {
      id: "s2",
      staffId: ali.id,
      date: "2026-12-02",
      amount: 500,
    });
    engine.approve("2026-11");
    sale.date = "2026-12-01";
    const { warnings } = engine.compute("2026-12");
    expect(warnings).toEqual([
      {
        code: "already_paid",
        sourceType: "sale.line",
        sourceId: "s1",
        staffId: ali.id,
      },
    ]);
    expect(engine.paysOf("2026-12")).toEqual({ Ali: 50 });
  });

  test("a job paid by the piece is paid once, whichever of its lines comes later", () => {
    const engine = openEngine();
    const { hire, sales } = engine;
    const ali = hire("Ali");
    engine.service.rules.save({ name: "İş", method: "per_job", amount: 700 });
    sales.push(
      { id: "a", staffId: ali.id, date: "2026-11-30", amount: 1, job: "IE1" },
      { id: "b", staffId: ali.id, date: "2026-12-01", amount: 1, job: "IE1" },
      { id: "c", staffId: ali.id, date: "2026-12-01", amount: 1, job: "IE2" }
    );
    engine.approve("2026-11");
    engine.compute("2026-12");
    expect(engine.paysOf("2026-11")).toEqual({ Ali: 700 });
    expect(engine.paysOf("2026-12")).toEqual({ Ali: 700 });
  });

  test("what changed since it was computed is shown before it is approved", () => {
    const engine = openEngine();
    const { hire, sales, periods, creditsOf } = engine;
    const ali = hire("Ali");
    percent(engine);
    sales.push({
      id: "s1",
      staffId: ali.id,
      date: "2026-11-03",
      amount: 1_000,
    });
    const { period } = engine.compute("2026-11");
    sales.push({
      id: "s2",
      staffId: ali.id,
      date: "2026-11-04",
      amount: 1_000,
    });
    const error = refusal(() => periods.approve(period.id, period.version));
    expect(error.code).toBe("CONFLICT");
    expect(error.message).toContain("Kasım 2026");
    // The refusal changed nothing: the period is as it was shown.
    expect(periods.month("2026-11").period).toMatchObject({
      status: "computed",
      version: period.version,
      totalAmount: 100,
    });
    expect(creditsOf(ali.id)).toEqual([]);
    engine.approve("2026-11");
    expect(creditsOf(ali.id)).toEqual([["2026-11-30", 200]]);
  });

  test("a period not computed yet is not approved", () => {
    const { periods, service } = openEngine();
    const period = service.periods.create({
      startsOn: "2026-11-01",
      endsOn: "2026-11-30",
      label: "Kasım",
    });
    expect(
      refusal(() => periods.approve(period.id, period.version)).code
    ).not.toBe("NOT_FOUND");
    expect(periods.month("2026-11").period?.status).toBe("open");
  });
});

describe("a sale taken back", () => {
  const sold = (engine: Engine) => {
    const ali = engine.hire("Ali");
    percent(engine);
    engine.sales.push({
      id: "s1",
      staffId: ali.id,
      date: "2026-11-03",
      amount: 10_000,
      job: "IE1",
    });
    return ali;
  };
  const refund = (engine: Engine, input: Record<string, unknown> = {}) => {
    engine.refunds.push({
      sourceType: "sale.line",
      sourceId: "s1",
      refundType: "sale.refund",
      refundId: "r1",
      date: "2026-12-05",
      ...input,
    });
  };

  test("cancelled after its month is final: the next month takes the prim back, the final one stays", () => {
    const engine = openEngine();
    const ali = sold(engine);
    engine.approve("2026-11");
    const before = engine.periods.month("2026-11");
    refund(engine);
    engine.sales.push({
      id: "s2",
      staffId: ali.id,
      date: "2026-12-06",
      amount: 30_000,
    });
    engine.compute("2026-12");
    expect(engine.periods.month("2026-11")).toEqual(before);
    expect(engine.periods.month("2026-12").entries).toEqual([
      expect.objectContaining({
        commissionAmount: 3_000,
        deductionAmount: -1_000,
        payableAmount: 2_000,
        sources: [
          { reference: "IE1", recordId: "IE1", baseAmount: 0, amount: -1_000 },
          {
            reference: "s2",
            recordId: "s2",
            baseAmount: 30_000,
            amount: 3_000,
          },
        ],
      }),
    ]);
    engine.approve("2026-12");
    expect(
      engine
        .creditsOf(ali.id)
        .map(([, amount]) => amount)
        .sort()
    ).toEqual([1_000, 2_000]);
  });

  test("more is taken back than the month pays: nothing is paid and the rest is carried on", () => {
    const engine = openEngine();
    const ali = sold(engine);
    engine.approve("2026-11");
    refund(engine);
    engine.approve("2026-12");
    expect(engine.creditsOf(ali.id)).toEqual([["2026-11-30", 1_000]]);
    engine.sales.push({
      id: "s3",
      staffId: ali.id,
      date: "2027-01-06",
      amount: 30_000,
    });
    engine.compute("2027-01");
    expect(engine.paysOf("2027-01")).toEqual({ Ali: 2_000 });
  });

  test("the same refund seen again in a later month takes nothing more", () => {
    const engine = openEngine();
    sold(engine);
    engine.approve("2026-11");
    refund(engine);
    engine.approve("2026-12");
    refund(engine, { date: "2027-01-05" });
    const { lines } = engine.compute("2027-01");
    expect(lines.filter(({ kind }) => kind === "clawback")).toEqual([]);
  });

  test("refunded in the month it was sold: the two cancel out", () => {
    const engine = openEngine();
    sold(engine);
    refund(engine, { date: "2026-11-20" });
    engine.approve("2026-11");
    expect(engine.paysOf("2026-11")).toEqual({ Ali: 0 });
  });

  test("a part, then the rest: together exactly what was paid", () => {
    const engine = openEngine();
    sold(engine);
    engine.approve("2026-11");
    refund(engine, { part: { taken: 1, of: 3 } });
    refund(engine, { refundId: "r2", part: { taken: 1, of: 3 } });
    refund(engine, { refundId: "r3" });
    const { lines } = engine.compute("2026-12");
    expect(
      lines
        .filter(({ kind }) => kind === "clawback")
        .map(({ amount }) => amount)
    ).toEqual([-333, -333, -334]);
  });

  test("a refund never takes more than was paid, and one of an unpaid source takes nothing", () => {
    const engine = openEngine();
    sold(engine);
    engine.approve("2026-11");
    refund(engine);
    refund(engine, { refundId: "r2", part: { taken: 1, of: 2 } });
    refund(engine, { refundId: "r3", sourceId: "unknown" });
    const { lines } = engine.compute("2026-12");
    expect(
      lines
        .filter(({ kind }) => kind === "clawback")
        .map(({ amount }) => amount)
    ).toEqual([-1_000]);
  });

  test("a part too small for a kuruş takes nothing", () => {
    const engine = openEngine();
    const ali = engine.hire("Ali");
    percent(engine);
    engine.sales.push({
      id: "s1",
      staffId: ali.id,
      date: "2026-11-03",
      amount: 100,
    });
    engine.approve("2026-11");
    refund(engine, { part: { taken: 1, of: 1_000 } });
    expect(engine.compute("2026-12").lines).toEqual([]);
  });

  test("a job already taken back by its return job is not taken back again, in either order", () => {
    const back = {
      jobType: "sale.order",
      jobId: "IE1",
      returnType: "sale.order",
      returnId: "IE9",
      previousDeliveredOn: "2026-11-03",
      returnOpenedOn: "2026-11-25",
      date: "2026-12-02",
    };
    const build = () => {
      const engine = openEngine();
      const ali = engine.hire("Ali");
      percent(engine, 100_000, { returnWindowDays: 60 });
      engine.sales.push({
        id: "s1",
        staffId: ali.id,
        date: "2026-11-03",
        amount: 10_000,
        job: "IE1",
      });
      engine.approve("2026-11");
      return engine;
    };
    const taken = (engine: Engine, month: string) =>
      engine
        .compute(month)
        .lines.filter(({ kind }) => kind === "clawback" || kind === "deduction")
        .map(({ kind, amount }) => [kind, amount]);
    const returned = build();
    returned.returns.push(back);
    returned.approve("2026-12");
    refund(returned, { date: "2027-01-05" });
    expect(taken(returned, "2027-01")).toEqual([]);
    const refunded = build();
    refund(refunded);
    refunded.approve("2026-12");
    refunded.returns.push({ ...back, date: "2027-01-05" });
    expect(taken(refunded, "2027-01")).toEqual([]);
  });

  test("sold again after a full refund, the source is paid again", () => {
    const engine = openEngine();
    const ali = sold(engine);
    engine.approve("2026-11");
    refund(engine);
    engine.approve("2026-12");
    engine.sales[0] = {
      id: "s1",
      staffId: ali.id,
      date: "2027-01-10",
      amount: 10_000,
    };
    expect(engine.compute("2027-01").warnings).toEqual([]);
  });

  test("a negative line is written though its source was paid", () => {
    const engine = openEngine();
    const ali = sold(engine);
    engine.approve("2026-11");
    engine.sales.push(
      { id: "s1", staffId: ali.id, date: "2026-12-03", amount: -2_000 },
      { id: "s2", staffId: ali.id, date: "2026-12-03", amount: 5_000 }
    );
    expect(engine.compute("2026-12").warnings).toEqual([]);
    expect(engine.paysOf("2026-12")).toEqual({ Ali: 300 });
  });
});

describe("rules and people that change", () => {
  test("an hourly rule pays a fact that has no amount", () => {
    const engine = openEngine({
      periods: {
        facts: ({ startsOn }) => ({
          facts: [
            {
              staffId: ali.id,
              date: startsOn,
              sourceType: "shift.hour",
              sourceId: "h1",
              minutes: 90,
            },
          ],
        }),
      },
    });
    const ali = engine.hire("Ali");
    engine.service.rules.save({
      name: "Saat",
      method: "hourly",
      amount: 1_000,
    });
    engine.compute("2026-11");
    expect(engine.paysOf("2026-11")).toEqual({ Ali: 1_500 });
  });

  test("a rule that changes within the month pays each day by the rule of that day", () => {
    const engine = openEngine();
    const { hire, sales } = engine;
    const ali = hire("Ali");
    percent(engine, 100_000, { validUntil: "2026-11-15" });
    percent(engine, 200_000, { validFrom: "2026-11-16" });
    sales.push(
      { id: "s1", staffId: ali.id, date: "2026-11-15", amount: 1_000 },
      { id: "s2", staffId: ali.id, date: "2026-11-16", amount: 1_000 }
    );
    engine.compute("2026-11");
    expect(engine.paysOf("2026-11")).toEqual({ Ali: 300 });
  });

  test("a rule changed later leaves the final month as it was paid", () => {
    const engine = openEngine();
    const ali = engine.hire("Ali");
    const rule = percent(engine);
    engine.sales.push(
      { id: "s1", staffId: ali.id, date: "2026-11-15", amount: 1_000 },
      { id: "s2", staffId: ali.id, date: "2026-12-01", amount: 1_000 }
    );
    engine.approve("2026-11");
    engine.service.rules.save({
      id: rule.id,
      version: rule.version,
      name: rule.name,
      method: "percent",
      ratePpm: 300_000,
    });
    engine.compute("2026-12");
    expect(engine.paysOf("2026-11")).toEqual({ Ali: 100 });
    expect(engine.paysOf("2026-12")).toEqual({ Ali: 300 });
  });

  test("a rule changed between the compute and the approval is shown first", () => {
    const engine = openEngine();
    const ali = engine.hire("Ali");
    const rule = percent(engine);
    engine.sales.push({
      id: "s1",
      staffId: ali.id,
      date: "2026-11-15",
      amount: 1_000,
    });
    const { period } = engine.compute("2026-11");
    engine.service.rules.remove(rule.id, rule.version);
    expect(
      refusal(() => engine.periods.approve(period.id, period.version)).code
    ).toBe("CONFLICT");
  });

  test("the engine reads a fact's rule while it gathers: its basis chooses the amount", () => {
    const engine = openEngine({
      periods: {
        facts: ({ startsOn }, rules) => {
          expect(rules.active).toHaveLength(1);
          const fact = {
            staffId: ali.id,
            date: startsOn,
            sourceType: "sale.line",
            sourceId: "s1",
            amount: 1_000,
          };
          return {
            facts: [
              {
                ...fact,
                amount: rules.ruleOf(fact)?.basis === "collected" ? 400 : 1_000,
              },
            ],
          };
        },
      },
    });
    const ali = engine.hire("Ali");
    percent(engine, 100_000, { basis: "collected" });
    engine.compute("2026-11");
    expect(engine.paysOf("2026-11")).toEqual({ Ali: 40 });
  });

  test("someone who leaves within the month is paid for what they did", () => {
    const engine = openEngine();
    const ali = engine.hire("Ali", { hiredOn: "2026-01-01" });
    percent(engine);
    engine.sales.push({
      id: "s1",
      staffId: ali.id,
      date: "2026-11-10",
      amount: 1_000,
    });
    engine.compute("2026-11");
    engine.employee.staff.save({
      id: ali.id,
      version: ali.version,
      contactId: ali.contactId,
      hiredOn: "2026-01-01",
      leftOn: "2026-11-15",
    });
    engine.approve("2026-11");
    expect(engine.creditsOf(ali.id)).toEqual([["2026-11-30", 100]]);
    expect(engine.periods.ofStaff(ali.id)).toHaveLength(1);
  });
});

test("the kuruş of a month add up to its total however they are split", () => {
  const engine = openEngine();
  const staff = ["Ali", "Veli", "Ayşe"].map((name) => engine.hire(name));
  percent(engine, 33_333);
  let seed = 7;
  const next = (below: number): number => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed % below;
  };
  for (let index = 0; index < 300; index += 1)
    engine.sales.push({
      id: `s${String(index)}`,
      staffId: staff[next(3)]?.id as string,
      date: `2026-11-${String(next(30) + 1).padStart(2, "0")}`,
      amount: next(5_000) + 1,
      job: `IE${String(next(40))}`,
    });
  engine.approve("2026-11");
  const { period, entries } = engine.periods.month("2026-11");
  const sum = (values: readonly number[]): number =>
    values.reduce((total, value) => total + value, 0);
  expect(sum(entries.map(({ payableAmount }) => payableAmount))).toBe(
    period?.totalAmount
  );
  for (const { staffId, payableAmount, sources, baseAmount } of entries) {
    expect(sum(sources.map(({ amount }) => amount))).toBe(payableAmount);
    // A person's total is rounded once, not line by line.
    expect(Math.abs(payableAmount - baseAmount * 0.033333)).toBeLessThanOrEqual(
      0.5
    );
    expect(engine.creditsOf(staffId)).toEqual([["2026-11-30", payableAmount]]);
  }
});

describe("an engine that pays its periods itself", () => {
  const build = () => {
    const engine = openEngine({ pays: "money" });
    const ali = engine.hire("Ali");
    const veli = engine.hire("Veli");
    percent(engine);
    engine.sales.push(
      { id: "s1", staffId: ali.id, date: "2026-11-03", amount: 1_000 },
      { id: "s2", staffId: veli.id, date: "2026-11-03", amount: 4 }
    );
    return { ...engine, ali, veli };
  };

  test("each person's pay leaves the bank once; a paid period is never paid again", () => {
    const { approve, periods, posted, ali, creditsOf } = build();
    const approved = approve("2026-11");
    expect(posted).toEqual([]);
    expect(creditsOf(ali.id)).toEqual([]);
    const pay = (version: number) =>
      periods.pay({
        id: approved.id,
        version,
        paidOn: "2026-12-05",
        method: "transfer",
      });
    const paid = pay(approved.version);
    expect(paid).toMatchObject({ status: "paid" });
    // Veli's pay rounds to nothing: no movement of zero.
    expect(posted).toEqual([
      {
        direction: "out",
        method: "transfer",
        amount: 100,
        date: "2026-12-05",
        partyName: "Ali",
        category: "Personel",
        description: "Prim · Kasım 2026 · Ali",
        sourceType: "commission.statement",
        sourceId: `${approved.id}:${ali.id}`,
      },
    ]);
    expect(refusal(() => pay(paid.version)).code).toBe("PERIOD_LOCKED");
    expect(posted).toHaveLength(1);
  });

  test("a period not approved moves no money; a till that refuses leaves the period unpaid", () => {
    const { compute, approve, periods, posted, till } = build();
    const { period } = compute("2026-11");
    const input = { paidOn: "2026-12-05", method: "cash" } as const;
    refusal(() =>
      periods.pay({ id: period.id, version: period.version, ...input })
    );
    const approved = approve("2026-11");
    till.isOpen = false;
    expect(() =>
      periods.pay({ id: approved.id, version: approved.version, ...input })
    ).toThrow("the till is closed");
    expect(posted).toEqual([]);
    expect(periods.month("2026-11").period).toMatchObject({
      status: "approved",
      version: approved.version,
    });
  });

  test("a till without the money refuses with a question; the yes goes with every movement", () => {
    const { approve, periods, posted, till, veli, sales } = build();
    sales.push({
      id: "s3",
      staffId: veli.id,
      date: "2026-11-04",
      amount: 2_000,
    });
    const { id, version } = approve("2026-11");
    const payment = {
      id,
      version,
      paidOn: "2026-12-05",
      method: "cash",
    } as const;
    till.isEmpty = true;
    expect(() => periods.pay(payment)).toThrow("Yine de ödensin mi?");
    expect(posted).toEqual([]);
    expect(periods.month("2026-11").period).toMatchObject({
      status: "approved",
      version,
    });
    expect(periods.pay({ ...payment, accept: [NO_BALANCE] }).status).toBe(
      "paid"
    );
    expect(posted.map(({ accept }) => accept)).toEqual([
      [NO_BALANCE],
      [NO_BALANCE],
    ]);
  });

  test("a period is paid one way, and only by an engine that has one", () => {
    const { data, service, account, periods } = openEngine();
    expect(() =>
      commissionPeriods(data, service, {
        facts: () => ({ facts: [] }),
        account,
        money: { post: () => "m" },
      })
    ).toThrow(TypeError);
    expect(() =>
      periods.pay({
        id: MISSING,
        version: 1,
        paidOn: "2026-12-05",
        method: "cash",
      })
    ).toThrow(TypeError);
  });

  test("without an account or money the approval only makes the period final", () => {
    const engine = openEngine({ pays: "none" });
    const ali = engine.hire("Ali");
    percent(engine);
    engine.sales.push({
      id: "s1",
      staffId: ali.id,
      date: "2026-11-03",
      amount: 1_000,
    });
    expect(engine.approve("2026-11").status).toBe("approved");
    expect(engine.creditsOf(ali.id)).toEqual([]);
  });
});

test("lines are named by the engine; without a name by their note", () => {
  const engine = openEngine({ periods: { sourceOf: undefined as never } });
  const ali = engine.hire("Ali");
  percent(engine);
  engine.sales.push({
    id: "s1",
    staffId: ali.id,
    date: "2026-11-03",
    amount: 1_000,
  });
  engine.compute("2026-11");
  expect(engine.periods.month("2026-11").entries[0]?.sources).toEqual([
    { reference: "", recordId: null, baseAmount: 1_000, amount: 100 },
  ]);
});

test("the printed statement names a line by its source, never by an id", () => {
  const engine = openEngine();
  const ali = engine.hire("Ali");
  percent(engine);
  engine.sales.push({
    id: "s1",
    staffId: ali.id,
    date: "2026-11-03",
    amount: 1_000,
    job: "IE1",
    note: "Balata değişimi",
  });
  const { id } = engine.approve("2026-11");
  engine.refunds.push({
    sourceType: "sale.line",
    sourceId: "s1",
    refundType: "sale.refund",
    refundId: "r1",
    date: "2026-12-03",
  });
  const next = engine.approve("2026-12");
  const print = (periodId: string, sourceOf = engine.periods.sourceOf) =>
    statementDocumentData({
      statement: engine.periods.statement(periodId, ali.id),
      company: { name: "Örnek" } as never,
      printedOn: "2026-12-15",
      sourceOf,
    }).entries.flatMap(({ lines }) =>
      lines.map(({ reference, note }) => [reference, note])
    );
  expect(print(id)).toEqual([["IE1", "Balata değişimi"]]);
  expect(print(id, () => null)).toEqual([["", ""]]);
  expect(print(next.id)[0]).toEqual([
    "IE1",
    "İptal ya da iade: ödenen prim geri alındı",
  ]);
});

describe("an approval taken back", () => {
  const start = (options: Parameters<typeof openEngine>[0] = {}) => {
    const engine = openEngine(options);
    const ali = engine.hire("Ali");
    percent(engine);
    const sell = (id: string, date: string, amount: number) =>
      engine.sales.push({ id, staffId: ali.id, date, amount });
    return { ...engine, ali, sell };
  };

  test("approved before the month ended: later work is counted and taken in", () => {
    const { ali, sell, approve, periods, creditsOf, paysOf } = start();
    sell("s1", "2026-12-03", 1_000);
    const early = approve("2026-12");
    expect(periods.month("2026-12").leftOut).toBe(0);
    sell("s2", "2026-12-20", 5_000);
    sell("s3", "2026-12-21", 0);
    expect(periods.month("2026-12").leftOut).toBe(1);
    const back = periods.reopen(early.id, early.version);
    expect(back).toMatchObject({ status: "computed", approvedAt: null });
    expect(creditsOf(ali.id)).toEqual([]);
    // No final month: nothing is left out of a draft.
    expect(periods.month("2026-12").leftOut).toBe(0);
    approve("2026-12");
    expect(paysOf("2026-12")).toEqual({ Ali: 600 });
    expect(creditsOf(ali.id)).toEqual([["2026-12-31", 600]]);
    expect(periods.month("2026-12").leftOut).toBe(0);
  });

  test("a sale refunded in full is not work left out", () => {
    const { sell, approve, periods, refunds } = start();
    sell("s1", "2026-11-03", 1_000);
    approve("2026-11");
    refunds.push({
      date: "2026-12-02",
      refundType: "sale.return",
      refundId: "r1",
      sourceType: "sale.line",
      sourceId: "s1",
    });
    approve("2026-12");
    expect(periods.month("2026-11").leftOut).toBe(0);
  });

  test("not while the person was paid it: their account would be left owing", () => {
    const { ali, sell, approve, periods, account, creditsOf } = start();
    sell("s1", "2026-11-03", 1_000);
    const november = approve("2026-11");
    const paid = account.pay({
      kind: "advance",
      staffId: ali.id,
      date: "2026-12-10",
      amount: 100,
      method: "cash",
    });
    expect(paid).toBeDefined();
    expect(
      refusal(() => periods.reopen(november.id, november.version))
    ).toMatchObject({
      code: "BLOCKED",
      details: { reason: "commissionPaidOut" },
      message:
        "Kasım 2026 primi Ali adlı kişiye ödenmiş; onay geri alınırsa kişi borçlu kalır. Önce o ödemeyi geri alın.",
    });
    expect(creditsOf(ali.id)).toEqual([["2026-11-30", 100]]);
    expect(periods.month("2026-11").period?.status).toBe("approved");
  });

  test("someone who owed already is no obstacle", () => {
    const { ali, sell, approve, periods, account, creditsOf } = start();
    account.pay({
      kind: "advance",
      staffId: ali.id,
      date: "2026-12-10",
      amount: 5_000,
      method: "cash",
    });
    sell("s1", "2026-11-03", 1_000);
    const november = approve("2026-11");
    periods.reopen(november.id, november.version);
    expect(creditsOf(ali.id)).toEqual([]);
  });

  test("not once a later approved month took its deduction over, nor once it is paid", () => {
    const engine = start({ pays: "money" });
    const { sell, approve, periods } = engine;
    sell("s1", "2026-11-03", -1_000);
    const november = approve("2026-11");
    sell("s2", "2026-12-03", 5_000);
    const december = approve("2026-12");
    expect(
      refusal(() => periods.reopen(november.id, november.version)).details
        ?.reason
    ).toBe("periodCarriedOn");
    const paid = periods.pay({
      id: december.id,
      version: december.version,
      paidOn: "2026-12-15",
      method: "cash",
    });
    const refused = refusal(() => periods.reopen(paid.id, paid.version));
    expect([refused.code, refused.details?.reason]).toEqual([
      "WRONG_STATUS",
      "periodPaid",
    ]);
    expect(refusal(() => periods.reopen(MISSING, 1)).details?.reason).toBe(
      "periodNotFound"
    );
  });

  test("a period posted nowhere is only a draft again", () => {
    const { sell, approve, periods } = start({ pays: "none" });
    sell("s1", "2026-11-03", 1_000);
    const { id, version } = approve("2026-11");
    expect(periods.reopen(id, version).status).toBe("computed");
  });

  test("an account that cannot take the pay back is a wiring mistake; nothing is written", () => {
    const { sell, approve, periods, data, service, account } = start();
    sell("s1", "2026-11-03", 1_000);
    const { id, version } = approve("2026-11");
    for (const partial of [
      { postCommission: account.postCommission },
      { postCommission: account.postCommission, person: account.person },
    ])
      expect(() =>
        commissionPeriods(data, service, {
          facts: () => ({ facts: [] }),
          account: partial,
        }).reopen(id, version)
      ).toThrow(TypeError);
    expect(periods.month("2026-11").period?.status).toBe("approved");
  });
});
