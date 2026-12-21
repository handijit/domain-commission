import { expect, test } from "vitest";

import type { ComputeInput, RefundFact } from "../../lib/index";
import { setup } from "../support/commission";

const REFUND: RefundFact = {
  sourceType: "sale.line",
  sourceId: "s1",
  refundType: "sale.refund",
  refundId: "r1",
  date: "2026-11-20",
};

const build = () => {
  const world = setup();
  const { service } = world;
  const november = service.periods.create({
    startsOn: "2026-11-01",
    endsOn: "2026-11-30",
    label: "Kasım",
  });
  return {
    ...world,
    compute: (input: ComputeInput) => {
      const { version } = service.periods.get(november.id) ?? november;
      return service.periods.compute(november.id, version, input);
    },
  };
};

test("a refund with a wrong day, source or part is refused where it is wrong", () => {
  const { compute } = build();
  const wrong: [Partial<RefundFact>, RegExp][] = [
    [{ date: "2026-12-01" }, /refunds\[0\]\.date/],
    [{ sourceId: "" }, /refunds\[0\]/],
    [{ refundType: "" }, /refunds\[0\] refund/],
    [{ part: { taken: 0, of: 2 } }, /part\.taken/],
    [{ part: { taken: 3, of: 2 } }, /part\.of/],
  ];
  // The engine's mistake, not the user's: it is told in its own words.
  for (const [refund, message] of wrong)
    expect(() => compute({ refunds: [{ ...REFUND, ...refund }] })).toThrow(
      message
    );
});

test("a plan's period takes no refunds: its sales say what was refunded", () => {
  const { service } = build();
  const plan = service.plans.save({
    name: "Satış",
    scope: "individual",
    periodKind: "month",
  } as never);
  const period = service.periods.create({
    planId: plan.id,
    startsOn: "2026-11-01",
    endsOn: "2026-11-30",
    label: "Plan",
  });
  expect(() =>
    service.periods.compute(period.id, period.version, { refunds: [REFUND] })
  ).toThrow(TypeError);
});

test("several people's shares of a source are taken back to the kuruş", () => {
  const { compute, hire, service } = build();
  const staff = ["Ali", "Veli", "Ayşe"].map((name) => hire(name));
  service.rules.save({
    name: "Aşama",
    method: "stage_share",
    ratePpm: 100_000,
    stageShares: [
      { stage: "a", sharePpm: 333_333 },
      { stage: "b", sharePpm: 333_333 },
      { stage: "c", sharePpm: 333_334 },
    ],
  });
  const facts = staff.map(({ id }, index) => ({
    staffId: id,
    date: "2026-11-05",
    sourceType: "sale.line",
    sourceId: "s1",
    amount: 1_000,
    stage: ["a", "b", "c"][index] as string,
  }));
  const paid = compute({ facts }).period.totalAmount;
  expect(paid).toBe(100);
  const half = compute({
    facts,
    refunds: [{ ...REFUND, part: { taken: 1, of: 2 } }],
  });
  expect(half.period.totalAmount).toBe(50);
  const all = compute({
    facts,
    refunds: [
      { ...REFUND, part: { taken: 1, of: 2 } },
      { ...REFUND, refundId: "r2" },
    ],
  });
  expect(all.period.totalAmount).toBe(0);
  expect(
    service.statement
      .get(all.period.id)
      .entries.map(({ payableAmount }) => payableAmount)
  ).toEqual([0, 0, 0]);
});
