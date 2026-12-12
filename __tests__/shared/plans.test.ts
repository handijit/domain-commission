import { describe, expect, test } from "vitest";

import {
  calculatePlanLines,
  COMMISSION_TEXTS,
  exact,
  rateFor,
  sampleCommission,
  tierProgress,
} from "../../lib/index";
import type {
  PlanCalculationInput,
  PriorSale,
  SalesFact,
  Tier,
} from "../../lib/index";

// The sales commission calculation, pure: Satış Prim Hesaplama's plan (tiers, product group
// multipliers, shares, invoice or collection accrual, clawback, leavers, team plans).

const A = "0193a3c4-7e21-7a3b-9c4d-00000000000a";
const B = "0193a3c4-7e21-7a3b-9c4d-00000000000b";
const M = "0193a3c4-7e21-7a3b-9c4d-00000000000e";
const K = "0193a3c4-7e21-7a3b-9c4d-0000000000c1";

type Revision = PlanCalculationInput["revision"];

const revision = (values: Partial<Revision> = {}): Revision => ({
  id: "rev1",
  basis: "revenue",
  accrual: "invoice",
  clawbackDays: null,
  leaverRule: "pay",
  overdueDays: null,
  overdueAction: null,
  tierMode: "whole",
  ratePpm: 50_000,
  unitAmount: null,
  tiers: [],
  multipliers: [],
  ...values,
});

const tier = (
  fromPpm: number,
  toPpm: number | null,
  ratePpm: number | null,
  unitAmount: number | null = null
): Tier => ({
  id: `t${String(fromPpm)}` as Tier["id"],
  fromPpm,
  toPpm,
  ratePpm,
  unitAmount,
});

const TIERS = [
  tier(0, 800_000, 20_000),
  tier(800_000, 1_000_000, 40_000),
  tier(1_000_000, null, 60_000),
];

const sale = (values: Partial<SalesFact> = {}): SalesFact => ({
  sourceType: "paket_satisprim.line",
  sourceId: "s1",
  date: "2026-11-10",
  staffId: A,
  amount: 1_000_000,
  ...values,
});

const run = (input: Partial<PlanCalculationInput>) =>
  calculatePlanLines({
    revision: revision(),
    scope: "individual",
    period: { startsOn: "2026-11-01", endsOn: "2026-11-30" },
    sales: [],
    targets: [],
    participants: undefined,
    sharesFor: () => [],
    prior: () => null,
    leftOn: () => null,
    notes: COMMISSION_TEXTS.notes,
    ...input,
  });

const amounts = (lines: { staffId: string; amount: number }[]) =>
  lines.map((line) => [line.staffId, line.amount]);

describe("credits, multipliers and the rate without tiers", () => {
  test("a customer's shares split the line; the product group's multiplier counts", () => {
    const { lines, warnings } = run({
      revision: revision({
        multipliers: [
          {
            id: "m1" as never,
            productGroup: "g1",
            multiplierPpm: 1_500_000,
            validFrom: null,
            validUntil: null,
          },
          {
            id: "m2" as never,
            productGroup: "g2",
            multiplierPpm: 2_000_000,
            validFrom: null,
            validUntil: "2026-10-31",
          },
        ],
      }),
      sales: [
        sale({
          customerId: K,
          productGroup: "g1",
          staffId: null,
          documentNo: "F-1",
        }),
        sale({ sourceId: "s2", productGroup: "g2" }),
        sale({ sourceId: "s3" }),
      ],
      sharesFor: (fact) =>
        fact.customerId === K
          ? [
              { staffId: A, sharePpm: 600_000 },
              { staffId: B, sharePpm: 400_000 },
            ]
          : [],
    });
    expect(warnings).toEqual([]);
    // 10.000 × 1,5 × 5 % = 750: 450 and 300; g2's multiplier ran out in October.
    expect(amounts(lines)).toEqual([
      [A, 45_000],
      [B, 30_000],
      [A, 50_000],
      [A, 50_000],
    ]);
    expect(lines[0]).toMatchObject({
      kind: "base",
      planRevisionId: "rev1",
      baseAmount: 600_000,
      multiplierPpm: 1_500_000,
      ratePpm: 50_000,
      tierNo: null,
      earnedAmount: 45_000,
      note: "F-1",
    });
    expect(lines[1]?.note).toBe("F-1");
    expect(lines[2]?.note).toBe("");
    expect(lines[3]?.multiplierPpm).toBe(1_000_000);
  });

  test("gross profit and quantity bases; a line without the measure or a staff member is listed", () => {
    const profit = run({
      revision: revision({ basis: "gross_profit", ratePpm: 100_000 }),
      sales: [sale({ grossProfit: 300_000 }), sale({ sourceId: "s2" })],
    });
    expect(amounts(profit.lines)).toEqual([[A, 30_000]]);
    expect(profit.warnings).toEqual([
      {
        code: "no_measure",
        sourceType: "paket_satisprim.line",
        sourceId: "s2",
        staffId: A,
      },
    ]);
    const quantity = run({
      revision: revision({
        basis: "quantity",
        ratePpm: null,
        unitAmount: 1_000,
      }),
      sales: [
        sale({ quantity: 50_000 }),
        sale({ sourceId: "s2", staffId: undefined, quantity: 1 }),
      ],
    });
    expect(quantity.lines[0]).toMatchObject({
      baseAmount: 0,
      quantity: 50_000,
      unit: "item",
      unitAmount: 1_000,
      ratePpm: null,
      amount: 5_000,
    });
    expect(quantity.warnings).toEqual([
      {
        code: "no_staff",
        sourceType: "paket_satisprim.line",
        sourceId: "s2",
        staffId: null,
      },
    ]);
  });
});

describe("tiers and targets", () => {
  test("whole: the reached tier's rate on all; excess: each band's rate on its part", () => {
    const at = (tierMode: "whole" | "excess", amount: number) =>
      run({
        revision: revision({ tiers: TIERS, tierMode, ratePpm: null }),
        sales: [sale({ amount })],
        targets: [{ staffId: A, value: 1_000_000 }],
      }).lines[0];
    expect(at("whole", 900_000)).toMatchObject({
      amount: 36_000,
      tierNo: 2,
      ratePpm: 40_000,
    });
    expect(at("excess", 900_000)).toMatchObject({
      amount: 20_000,
      tierNo: 2,
      ratePpm: 22_222,
    });
    expect(at("whole", 1_200_000)).toMatchObject({ amount: 72_000, tierNo: 3 });
    expect(at("excess", 1_200_000)?.amount).toBe(36_000);
    expect(
      sampleCommission(
        { basis: "revenue", tiers: TIERS },
        { value: 900_000, target: 1_000_000 }
      )
    ).toEqual({ whole: 36_000, excess: 20_000, achievementPpm: 900_000 });
  });

  test("a product group's own target, else the whole; no target counts as 0 % and is listed once", () => {
    const { lines, warnings } = run({
      revision: revision({ tiers: TIERS, ratePpm: null }),
      sales: [
        sale({ productGroup: "g1", amount: 400_000 }),
        sale({ sourceId: "s2", productGroup: "g2", amount: 300_000 }),
        sale({ sourceId: "s3", staffId: B, amount: 300_000 }),
        sale({ sourceId: "s4", staffId: B, amount: 100_000 }),
      ],
      targets: [
        { staffId: A, productGroup: "g1", value: 500_000 },
        { staffId: A, productGroup: null, value: 1_000_000 },
      ],
    });
    expect(lines.map((line) => line.tierNo)).toEqual([2, 1, 1, 1]);
    expect(warnings).toEqual([
      { code: "no_target", sourceType: null, sourceId: null, staffId: B },
    ]);
  });

  test("returns beyond the sales leave the achievement at 0", () => {
    const { lines } = run({
      revision: revision({ tiers: TIERS, ratePpm: null }),
      sales: [sale({ kind: "return", amount: -100_000 })],
      targets: [{ staffId: A, value: 1_000_000 }],
    });
    expect(lines[0]).toMatchObject({
      kind: "clawback",
      tierNo: 1,
      amount: -2_000,
    });
  });

  test("rateFor and the screens' figures", () => {
    const quantity = rateFor(
      {
        basis: "quantity",
        tierMode: "excess",
        ratePpm: null,
        unitAmount: null,
        tiers: [tier(0, null, null, 500)],
      },
      exact(500_000)
    );
    expect(quantity).toMatchObject({
      unitAmount: 500,
      ratePpm: null,
      tierNo: 1,
    });
    expect(
      rateFor(
        {
          basis: "revenue",
          tierMode: "whole",
          ratePpm: null,
          unitAmount: null,
          tiers: [],
        },
        exact(0)
      )
    ).toMatchObject({ ratePpm: 0, tierNo: null });
    expect(
      rateFor(
        {
          basis: "quantity",
          tierMode: "whole",
          ratePpm: null,
          unitAmount: null,
          tiers: [],
        },
        exact(0)
      )
    ).toMatchObject({ unitAmount: 0 });
    expect(
      rateFor(
        {
          basis: "revenue",
          tierMode: "excess",
          ratePpm: null,
          unitAmount: null,
          tiers: TIERS,
        },
        exact(0)
      )
    ).toMatchObject({ ratePpm: 20_000, tierNo: 1 });
    expect(
      sampleCommission(
        { basis: "revenue", tiers: [], ratePpm: 10_000 },
        { value: 50_000, target: 0 }
      )
    ).toEqual({ whole: 500, excess: 500, achievementPpm: 0 });
    expect(
      sampleCommission(
        { basis: "quantity", tiers: [], unitAmount: 100 },
        { value: 20_000, target: 10_000 }
      )
    ).toEqual({ whole: 200, excess: 200, achievementPpm: 2_000_000 });
    expect(
      tierProgress(TIERS, { achieved: 900_000, target: 1_000_000 })
    ).toEqual({
      achievementPpm: 900_000,
      tierNo: 2,
      nextFromPpm: 1_000_000,
      remaining: 100_000,
    });
    expect(
      tierProgress(TIERS, { achieved: 1_200_000, target: 1_000_000 })
    ).toMatchObject({
      tierNo: 3,
      nextFromPpm: null,
      remaining: null,
    });
    expect(tierProgress([], { achieved: 5, target: 10 })).toEqual({
      achievementPpm: 500_000,
      tierNo: null,
      nextFromPpm: null,
      remaining: null,
    });
    expect(
      tierProgress(TIERS, { achieved: 0, target: 1_000_000 })
    ).toMatchObject({ tierNo: 1, remaining: 800_000 });
  });
});

describe("collection accrual", () => {
  const collection = (values: Partial<Revision> = {}) =>
    revision({ accrual: "collection", ...values });

  test("vests as the invoice is collected, across periods; nothing new is no line", () => {
    const first = run({
      revision: collection(),
      sales: [sale({ collected: 400_000 })],
    }).lines[0];
    expect(first).toMatchObject({
      earnedAmount: 50_000,
      amount: 20_000,
      state: "normal",
    });
    const prior: PriorSale = {
      earned: 50_000,
      vested: 20_000,
      value: 1_000_000,
      forfeited: false,
    };
    const later = run({
      revision: collection(),
      sales: [
        sale({ date: "2026-10-20", collected: 1_000_000 }),
        sale({ sourceId: "s2", date: "2026-10-20", collected: 400_000 }),
        sale({ sourceId: "s3", date: "2026-10-20", collected: 1_000_000 }),
        sale({ sourceId: "s4", date: "2026-10-20", collected: 2_000_000 }),
      ],
      prior: (_staff, _type, id) =>
        id === "s3"
          ? { ...prior, forfeited: true }
          : id === "s4"
            ? null
            : prior,
    }).lines;
    expect(
      later.map((line) => [line.sourceId, line.earnedAmount, line.amount])
    ).toEqual([
      ["s1", 0, 30_000],
      ["s4", 50_000, 50_000],
    ]);
    // Uncollected: earned, not vested; a free line (amount 0) vests whole.
    expect(
      run({ revision: collection(), sales: [sale({ collected: -5 })] }).lines[0]
        ?.amount
    ).toBe(0);
    expect(
      run({
        revision: collection({
          basis: "quantity",
          ratePpm: null,
          unitAmount: 100,
        }),
        sales: [sale({ amount: 0, quantity: 30_000 })],
      }).lines[0]?.amount
    ).toBe(300);
  });

  test("an overdue or doubtful invoice's commission is held or lost; a leaver's is lost", () => {
    const state = (
      values: Partial<Revision>,
      fact: Partial<SalesFact>,
      left: string | null = null
    ) => {
      const line = run({
        revision: collection(values),
        sales: [sale({ collected: 0, ...fact })],
        leftOn: () => left,
      }).lines[0];
      return [line?.state, line?.amount, line?.note];
    };
    const overdue = { overdueDays: 60, overdueAction: "hold" as const };
    expect(state(overdue, { dueOn: "2026-08-01" })).toEqual([
      "held",
      0,
      COMMISSION_TEXTS.notes.held,
    ]);
    expect(
      state({ ...overdue, overdueAction: "forfeit" }, { dueOn: "2026-08-01" })
    ).toEqual(["forfeited", 0, COMMISSION_TEXTS.notes.forfeitedOverdue]);
    expect(state(overdue, { dueOn: "2026-10-15" })[0]).toBe("normal");
    expect(
      state(overdue, { dueOn: "2026-08-01", collected: 1_000_000 })
    ).toEqual(["normal", 50_000, ""]);
    expect(state(overdue, {})[0]).toBe("normal");
    expect(state({ overdueAction: "hold" }, { doubtful: true })[0]).toBe(
      "held"
    );
    expect(state({ overdueAction: "hold" }, { dueOn: "2026-01-01" })[0]).toBe(
      "normal"
    );
    expect(state({}, { doubtful: true })[0]).toBe("normal");
    expect(
      state({ leaverRule: "forfeit" }, { collected: 500_000 }, "2026-10-15")
    ).toEqual(["forfeited", 0, COMMISSION_TEXTS.notes.forfeitedLeaver]);
    expect(
      state({ leaverRule: "forfeit" }, { collected: 500_000 }, "2026-11-15")[1]
    ).toBe(25_000);
    expect(
      state({ leaverRule: "pay" }, { collected: 500_000 }, "2026-10-15")[1]
    ).toBe(25_000);
  });
});

describe("returns take their commission back", () => {
  const original: PriorSale = {
    earned: 50_000,
    vested: 20_000,
    value: 1_000_000,
    forfeited: false,
  };
  const back = (
    values: Partial<Revision>,
    fact: Partial<SalesFact>,
    prior: PriorSale | null = original
  ) =>
    run({
      revision: revision(values),
      sales: [
        sale({
          kind: "return",
          sourceId: "r1",
          amount: -500_000,
          originalSourceId: "s1",
          originalDate: "2026-10-01",
          ...fact,
        }),
      ],
      prior: (_staff, type, id) =>
        type === "paket_satisprim.line" && id === "s1" ? prior : null,
    }).lines[0];

  test("in proportion to the original line: what it earned, or what vested on collection", () => {
    expect(back({}, {})).toMatchObject({
      kind: "clawback",
      amount: -25_000,
      earnedAmount: -25_000,
    });
    expect(back({ accrual: "collection" }, { kind: "cancel" })?.amount).toBe(
      -10_000
    );
    expect(
      back({}, { originalSourceType: "paket_satisprim.line" })?.amount
    ).toBe(-25_000);
    expect(back({}, { originalSourceType: "other.line" })?.amount).toBe(
      -25_000
    );
  });

  test("without the original line at this period's rate; past the clawback days nothing", () => {
    expect(back({}, { originalSourceId: null })?.amount).toBe(-25_000);
    expect(back({}, {}, { ...original, value: 0 })?.amount).toBe(-25_000);
    expect(back({ clawbackDays: 90 }, {})?.amount).toBe(-25_000);
    expect(back({ clawbackDays: 30 }, {})).toMatchObject({
      amount: 0,
      note: COMMISSION_TEXTS.notes.clawbackOutside,
    });
    expect(back({ clawbackDays: 30 }, { originalDate: null })?.amount).toBe(
      -25_000
    );
  });
});

describe("who a plan pays", () => {
  const sales = [sale(), sale({ sourceId: "s2", staffId: B, amount: 500_000 })];

  test("a team plan pays its manager on the members' sales", () => {
    const team = run({
      scope: "team",
      sales,
      participants: [{ staffId: M, memberIds: [A, B] }, { staffId: A }],
    }).lines;
    expect(amounts(team)).toEqual([
      [M, 50_000],
      [M, 25_000],
    ]);
    expect(run({ scope: "team", sales }).lines).toEqual([]);
  });

  test("an individual plan pays the participants named, everyone without a list", () => {
    expect(
      amounts(run({ sales, participants: [{ staffId: B }] }).lines)
    ).toEqual([[B, 25_000]]);
    expect(run({ sales }).lines).toHaveLength(2);
  });
});

describe("shares over the whole", () => {
  test("shares written on two computers past 100 % are scaled to the whole, with a warning", () => {
    const { lines, warnings } = run({
      sales: [sale({ staffId: null })],
      sharesFor: () => [
        { staffId: A, sharePpm: 1_000_000 },
        { staffId: B, sharePpm: 1_000_000 },
      ],
    });
    expect(lines.map((line) => [line.staffId, line.baseAmount])).toEqual([
      [A, 500_000],
      [B, 500_000],
    ]);
    expect(warnings).toEqual([
      {
        code: "shares_over_whole",
        sourceType: "paket_satisprim.line",
        sourceId: "s1",
        staffId: null,
      },
    ]);
  });
});

describe("achievement without credits in the period", () => {
  test("an earlier invoice alone, or returns past the sales, reach the first tier", () => {
    const tiers = [
      {
        id: "t1" as never,
        fromPpm: 0,
        toPpm: 1_000_000,
        ratePpm: 10_000,
        unitAmount: null,
      },
      {
        id: "t2" as never,
        fromPpm: 1_000_000,
        toPpm: null,
        ratePpm: 50_000,
        unitAmount: null,
      },
    ];
    const earlier = run({
      revision: revision({ accrual: "collection", tiers, ratePpm: null }),
      sales: [sale({ date: "2026-10-10", collected: 1_000_000 })],
      targets: [{ staffId: A, value: 500_000 }],
    });
    expect(earlier.lines.map((line) => [line.tierNo, line.amount])).toEqual([
      [1, 10_000],
    ]);
    const back = run({
      revision: revision({ tiers, ratePpm: null }),
      sales: [sale({ kind: "return", amount: -200_000 })],
      targets: [{ staffId: A, value: 500_000 }],
    });
    expect(
      back.lines.map((line) => [line.kind, line.tierNo, line.amount])
    ).toEqual([["clawback", 1, -2_000]]);
  });
});
