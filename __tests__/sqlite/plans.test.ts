import { describe, expect, test } from "vitest";

import { LIMITS } from "../../lib/index";
import type { SalesFact } from "../../lib/index";
import { MISSING, setup } from "../support/commission";
import { refusal } from "../support/refusal";

// Plan periods through the service: Satış Prim Hesaplama's plan, shares from the database,
// earlier periods' lines read back for collection and clawback, team plans and leavers.

const LINE = "paket_satisprim.line";

const world = (revision: Record<string, unknown> = {}) => {
  const w = setup();
  const a = w.hire("Ahmet Temsilci");
  const b = w.hire("Burcu Temsilci");
  const firm = w.customer("Ege Boya");
  const plan = w.service.plans.save({ name: "Bayi primi" });
  w.service.plans.saveRevision({
    planId: plan.id,
    validFrom: "2026-01-01",
    basis: "revenue",
    ratePpm: 50_000,
    ...revision,
  });
  const sale = (values: Partial<SalesFact>): SalesFact => ({
    sourceType: LINE,
    sourceId: "s1",
    date: "2026-11-10",
    amount: 1_000_000,
    ...values,
  });
  const period = (startsOn: string, endsOn: string) =>
    w.service.periods.create({
      planId: plan.id,
      startsOn,
      endsOn,
      label: startsOn.slice(0, 7),
    });
  return { ...w, a, b, firm, plan, sale, period };
};

const sums = (lines: { staffId: string; amount: number }[]) => {
  const result: Record<string, number> = {};
  for (const line of lines)
    result[line.staffId] = (result[line.staffId] ?? 0) + line.amount;
  return result;
};

describe("a plan period", () => {
  test("shares by customer and by line, a representative change on its day, tiers from targets", () => {
    const { service, a, b, firm, plan, sale, period } = world();
    service.plans.saveRevision({
      planId: plan.id,
      validFrom: "2026-07-01",
      basis: "revenue",
      tiers: [
        { fromPpm: 0, toPpm: 1_000_000, ratePpm: 20_000 },
        { fromPpm: 1_000_000, ratePpm: 40_000 },
      ],
      multipliers: [{ productGroup: "Boya", multiplierPpm: 1_500_000 }],
    });
    service.shares.save({
      customerId: firm.id,
      staffId: a.id,
      sharePpm: 1_000_000,
      validUntil: "2026-11-15",
    });
    service.shares.save({
      customerId: firm.id,
      staffId: b.id,
      sharePpm: 1_000_000,
      validFrom: "2026-11-16",
    });
    service.shares.save({
      sourceType: LINE,
      sourceId: "s3",
      staffId: a.id,
      sharePpm: 500_000,
    });
    service.shares.save({
      sourceType: LINE,
      sourceId: "s3",
      staffId: b.id,
      sharePpm: 500_000,
    });
    const november = period("2026-11-01", "2026-11-30");
    const {
      lines,
      period: computed,
      warnings,
    } = service.periods.compute(november.id, november.version, {
      sales: [
        sale({ customerId: firm.id }),
        sale({
          sourceId: "s2",
          customerId: firm.id,
          date: "2026-11-20",
          productGroup: "Boya",
        }),
        sale({ sourceId: "s3", customerId: firm.id, amount: 400_000 }),
        sale({ sourceId: "s4", staffId: a.id, amount: 200_000 }),
        sale({ sourceId: "s5" }),
      ],
      targets: [
        { staffId: a.id, value: 1_000_000 },
        { staffId: b.id, value: 2_000_000 },
      ],
    });
    // A: 1.000.000 + 200.000 + 200.000 = 140 % → 4 %; B: 1.000.000 + 200.000 = 60 % → 2 %.
    expect(
      lines
        .map((line) => [
          line.sourceId,
          line.staffId === a.id ? "A" : "B",
          line.amount,
        ])
        .sort()
    ).toEqual([
      ["s1", "A", 40_000],
      ["s2", "B", 30_000],
      ["s3", "A", 8_000],
      ["s3", "B", 4_000],
      ["s4", "A", 8_000],
    ]);
    expect(warnings).toEqual([
      { code: "no_staff", sourceType: LINE, sourceId: "s5", staffId: null },
    ]);
    expect(computed.planRevisionId).toBe(
      service.plans.revisionOn(plan.id, "2026-11-01")?.id
    );
    expect(lines.find((line) => line.sourceId === "s2")).toMatchObject({
      multiplierPpm: 1_500_000,
      tierNo: 1,
      ratePpm: 20_000,
    });
  });

  test("collection accrual across periods; a return takes back what vested; a leaver's rest is lost", () => {
    const { service, a, b, hire, sale, period } = world({
      accrual: "collection",
      clawbackDays: 90,
      leaverRule: "forfeit",
    });
    const october = period("2026-10-01", "2026-10-31");
    const oct = service.periods.compute(october.id, october.version, {
      sales: [
        sale({ staffId: a.id, date: "2026-10-10", collected: 400_000 }),
        sale({
          sourceId: "s2",
          staffId: b.id,
          date: "2026-10-12",
          collected: 0,
        }),
      ],
    });
    expect(sums(oct.lines)).toEqual({ [a.id]: 20_000, [b.id]: 0 });
    service.periods.approve(october.id, oct.period.version);
    // B leaves on 20 October; A's invoice is paid in full; half of it comes back.
    const left = service.periods.get(october.id);
    expect(left?.status).toBe("approved");
    const card = hire("Cem Temsilci");
    const november = period("2026-11-01", "2026-11-30");
    const nov = service.periods.compute(november.id, november.version, {
      sales: [
        sale({ staffId: a.id, date: "2026-10-10", collected: 1_000_000 }),
        sale({
          sourceId: "r1",
          staffId: a.id,
          kind: "return",
          amount: -500_000,
          originalSourceId: "s1",
          originalDate: "2026-10-10",
        }),
        sale({ sourceId: "s3", staffId: card.id, collected: 1_000_000 }),
      ],
    });
    expect(
      nov.lines.map((line) => [
        line.sourceId,
        line.kind,
        line.earnedAmount,
        line.amount,
      ])
    ).toEqual([
      ["s1", "base", 0, 30_000],
      ["r1", "clawback", -10_000, -10_000],
      ["s3", "base", 50_000, 50_000],
    ]);
    // A leaver's invoice collected after leaving vests nothing under `forfeit`.
    const gone = hire("Deniz Temsilci", {
      status: "left",
      hiredOn: "2020-01-01",
      leftOn: "2026-10-20",
    });
    const december = period("2026-12-01", "2026-12-31");
    const dec = service.periods.compute(december.id, december.version, {
      sales: [
        sale({
          sourceId: "s9",
          staffId: gone.id,
          date: "2026-12-02",
          collected: 1_000_000,
        }),
      ],
    });
    expect(dec.lines[0]).toMatchObject({
      state: "forfeited",
      amount: 0,
      earnedAmount: 50_000,
    });
  });

  test("a team plan pays the manager on the members' sales", () => {
    const { service, a, b, hire, sale } = world();
    const manager = hire("Murat Müdür");
    const team = service.plans.save({ name: "Bölge müdürü", scope: "team" });
    service.plans.saveRevision({
      planId: team.id,
      validFrom: "2026-01-01",
      basis: "revenue",
      ratePpm: 10_000,
    });
    const period = service.periods.create({
      planId: team.id,
      startsOn: "2026-11-01",
      endsOn: "2026-11-30",
    });
    const { lines } = service.periods.compute(period.id, period.version, {
      sales: [
        sale({ staffId: a.id }),
        sale({ sourceId: "s2", staffId: b.id, amount: 500_000 }),
      ],
      participants: [{ staffId: manager.id, memberIds: [a.id, b.id] }],
    });
    expect(sums(lines)).toEqual({ [manager.id]: 15_000 });
  });

  test("the sales are checked; a plan needs a revision in force", () => {
    const { service, a, sale, period, plan } = world();
    const november = period("2026-11-01", "2026-11-30");
    const compute = (input: unknown) => () =>
      service.periods.compute(november.id, november.version, input as never);
    const good = sale({ staffId: a.id });
    const wrong = [
      { facts: [{}] },
      { returns: [{}] },
      { sales: [{ ...good, date: "2026-10-31" }] },
      { sales: [{ ...good, date: "2026-12-01" }] },
      { sales: [{ ...good, sourceType: "x" }] },
      { sales: [{ ...good, amount: "1" }] },
      { sales: [{ ...good, grossProfit: 0.5 }] },
      { sales: [{ ...good, quantity: 0.5 }] },
      { sales: [{ ...good, collected: 0.5 }] },
      { targets: new Array(LIMITS.facts + 1) },
    ];
    for (const input of wrong)
      expect(compute(input), JSON.stringify(input)).toThrow(TypeError);
    expect(
      refusal(compute({ sales: [{ ...good, staffId: MISSING }] })).details
        ?.reason
    ).toBe("staffNotFound");
    expect(
      refusal(compute({ sales: [good], participants: [{ staffId: MISSING }] }))
        .details?.reason
    ).toBe("staffNotFound");
    expect(
      refusal(
        compute({
          sales: [good],
          participants: [{ staffId: a.id, memberIds: [MISSING] }],
        })
      ).details?.reason
    ).toBe("staffNotFound");
    expect(
      compute({ sales: [good], participants: [{ staffId: a.id }] })().lines
    ).toHaveLength(1);

    // Collection accrual takes an earlier invoice, never a later one or an earlier return.
    const collecting = service.plans.save({ name: "Tahsilat" });
    service.plans.saveRevision({
      planId: collecting.id,
      validFrom: "2026-01-01",
      basis: "revenue",
      ratePpm: 1,
      accrual: "collection",
    });
    const cp = service.periods.create({
      planId: collecting.id,
      startsOn: "2026-11-01",
      endsOn: "2026-11-30",
    });
    const collect = (input: unknown) => () =>
      service.periods.compute(cp.id, cp.version, input as never);
    expect(collect({ sales: [{ ...good, date: "2026-12-01" }] })).toThrow(
      TypeError
    );
    expect(collect({ sales: [{ ...good, date: "2026-13-01" }] })).toThrow(
      TypeError
    );
    expect(
      collect({ sales: [{ ...good, kind: "return", date: "2026-10-01" }] })
    ).toThrow(TypeError);
    expect(
      collect({ sales: [{ ...good, kind: "sale", date: "2026-10-01" }] })()
        .lines
    ).toHaveLength(1);

    const bare = service.plans.save({ name: "Sürümsüz" });
    const bp = service.periods.create({
      planId: bare.id,
      startsOn: "2026-11-01",
      endsOn: "2026-11-30",
    });
    expect(
      refusal(() =>
        service.periods.compute(bp.id, bp.version, { sales: [good] })
      ).message
    ).toBe(
      "Sürümsüz planının 2026-11-01 gününde geçerli bir sürümü yok; önce sürüm kaydedin."
    );
    expect(plan.name).toBe("Bayi primi");
  });

  test("a quantity plan on collection reads back the quantity it credited; an empty input computes nothing", () => {
    const { service, a, sale, period } = world({
      basis: "quantity",
      ratePpm: null,
      unitAmount: 1_000,
      accrual: "collection",
    });
    const october = period("2026-10-01", "2026-10-31");
    const oct = service.periods.compute(october.id, october.version, {
      sales: [
        sale({
          staffId: a.id,
          date: "2026-10-10",
          quantity: 40_000,
          collected: 500_000,
        }),
      ],
    });
    // 4 items × 10 TL = 40 TL earned, half collected.
    expect(
      oct.lines.map((line) => [line.quantity, line.earnedAmount, line.amount])
    ).toEqual([[40_000, 4_000, 2_000]]);
    service.periods.approve(october.id, oct.period.version);
    const november = period("2026-11-01", "2026-11-30");
    const nov = service.periods.compute(november.id, november.version, {
      sales: [
        sale({
          staffId: a.id,
          date: "2026-10-10",
          quantity: 40_000,
          collected: 1_000_000,
        }),
        sale({
          sourceId: "s2",
          staffId: a.id,
          kind: "return",
          date: "2026-11-12",
          amount: -500_000,
          quantity: -20_000,
          originalSourceId: "s1",
          originalDate: "2026-10-10",
        }),
      ],
    });
    expect(
      nov.lines.map((line) => [line.kind, line.earnedAmount, line.amount])
    ).toEqual([
      ["base", 0, 2_000],
      // The returned half of what vested before this period.
      ["clawback", -1_000, -1_000],
    ]);
    const december = period("2026-12-01", "2026-12-31");
    expect(
      service.periods.compute(december.id, december.version, {}).lines
    ).toEqual([]);
  });

  test("an approval is not taken back under a later approved period of the plan", () => {
    const { service, a, sale, period, events } = world();
    const approved = (startsOn: string, endsOn: string, sales: SalesFact[]) => {
      const made = period(startsOn, endsOn);
      const { period: item } = service.periods.compute(made.id, made.version, {
        sales,
      });
      return service.periods.approve(item.id, item.version);
    };
    const october = approved("2026-10-01", "2026-10-31", [
      sale({ staffId: a.id, date: "2026-10-10" }),
    ]);
    const november = approved("2026-11-01", "2026-11-30", []);
    expect(
      refusal(() => service.periods.reopen(october.id, october.version))
    ).toMatchObject({
      code: "BLOCKED",
      details: { reason: "periodCarriedOn" },
      message:
        "2026-10 döneminden sonraki 2026-11 dönemi buna dayanarak onaylandı. Önce 2026-11 döneminin onayını geri alın.",
    });
    const reopened = service.periods.reopen(november.id, november.version);
    expect(reopened).toMatchObject({ status: "computed", approvedAt: null });
    expect(events.at(-1)).toEqual({
      type: "commission.period.reopened",
      period: reopened,
    });
    expect(service.periods.reopen(october.id, october.version).status).toBe(
      "computed"
    );
  });

  test("an undecided dispute stops a recompute and a removal of the period", () => {
    const { service, a, sale, period } = world();
    const november = period("2026-11-01", "2026-11-30");
    const { lines, period: computed } = service.periods.compute(
      november.id,
      november.version,
      { sales: [sale({ staffId: a.id })] }
    );
    service.disputes.open({
      lineId: lines[0]?.id as string,
      reason: "Oran yanlış",
    });
    for (const call of [
      () => service.periods.compute(november.id, computed.version, {}),
      () => service.periods.remove(november.id, computed.version),
    ]) {
      const refused = refusal(call);
      expect([refused.code, refused.details?.reason, refused.message]).toEqual([
        "BLOCKED",
        "periodHasDisputes",
        "2026-11 döneminde sonuçlanmamış itiraz var; itirazlar karara bağlanmadan dönem yeniden hesaplanamaz ya da silinemez.",
      ]);
    }
  });
});
