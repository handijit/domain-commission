import { describe, expect, test } from "vitest";

import { COMMISSION_TEXTS, LIMITS } from "../../lib/index";
import type { Period, WorkFact } from "../../lib/index";
import { MISSING, setup } from "../support/commission";
import { fieldsOf, refusal } from "../support/refusal";

// Rule periods through the service: the pilot's S15 (P1–P8 across months), the course engine's
// M14 (H1–H3) and the period's statuses.

const JOB = "workorder.work_order";
const LINE = "commercialdocument.line";

const world = () => {
  const w = setup();
  const a = w.hire("Usta A");
  const b = w.hire("Usta B");
  const c = w.hire("Usta C");
  const rule = w.service.rules.save({
    name: "İşçilik cirosu %10",
    method: "percent",
    ratePpm: 100_000,
    returnWindowDays: 30,
  });
  const fact = (
    values: Partial<WorkFact> & Pick<WorkFact, "staffId" | "date" | "sourceId">
  ): WorkFact => ({
    sourceType: LINE,
    ...values,
  });
  const month = (startsOn: string, endsOn: string, label?: string) =>
    w.service.periods.create({
      startsOn,
      endsOn,
      ...(label === undefined ? {} : { label }),
    });
  return { ...w, a, b, c, rule, fact, month };
};

const totals = (lines: { staffId: string; amount: number }[]) => {
  const result: Record<string, number> = {};
  for (const line of lines)
    result[line.staffId] = (result[line.staffId] ?? 0) + line.amount;
  return result;
};

describe("S15: prim periods across months", () => {
  test("P1–P6 through the service: deductions, locked months, carried deductions", () => {
    const { service, a, c, fact, month, events } = world();

    // October: C's job j0 brings 200 (2.000 labour); approved and locked.
    const october = month("2026-10-01", "2026-10-31", "Ekim 2026");
    service.periods.compute(october.id, october.version, {
      facts: [
        fact({
          staffId: c.id,
          date: "2026-10-20",
          sourceId: "o1",
          amount: 200_000,
          jobType: JOB,
          jobId: "j0",
        }),
      ],
    });
    const lockedOctober = service.periods.approve(october.id, 2);
    expect(lockedOctober).toMatchObject({
      status: "approved",
      totalAmount: 20_000,
    });

    // November: A's labour of 40.000 after discount, a return job's paid labour, j1 coming back.
    const november = month("2026-11-01", "2026-11-30", "Kasım 2026");
    const computed = service.periods.compute(november.id, november.version, {
      facts: [
        fact({
          staffId: a.id,
          date: "2026-11-05",
          sourceId: "n1",
          amount: 200_000,
          jobType: JOB,
          jobId: "j1",
        }),
        fact({
          staffId: a.id,
          date: "2026-11-12",
          sourceId: "n2",
          amount: 4_000_000,
          discount: 200_000,
          jobType: JOB,
          jobId: "j2",
        }),
        fact({
          staffId: a.id,
          date: "2026-11-25",
          sourceId: "n3",
          amount: 100_000,
          jobType: JOB,
          jobId: "j9",
          returnJob: true,
        }),
      ],
      returns: [
        {
          jobType: JOB,
          jobId: "j1",
          returnType: JOB,
          returnId: "j9",
          previousDeliveredOn: "2026-11-06",
          returnOpenedOn: "2026-11-25",
          date: "2026-11-25",
        },
      ],
    });
    expect(computed.warnings).toEqual([]);
    expect(computed.period).toMatchObject({
      status: "computed",
      totalAmount: 380_000,
    });
    expect(computed.period.computedAt).not.toBeNull();
    expect(totals(computed.lines)).toEqual({ [a.id]: 380_000 });
    expect(events.at(-1)).toMatchObject({
      type: "commission.period.computed",
      lines: 3,
    });
    // Computing again replaces the computed lines; nothing doubles.
    const again = service.periods.compute(
      november.id,
      computed.period.version,
      {
        facts: [
          fact({
            staffId: a.id,
            date: "2026-11-12",
            sourceId: "n2",
            amount: 4_000_000,
            jobType: JOB,
            jobId: "j2",
          }),
        ],
      }
    );
    expect(again.period.totalAmount).toBe(400_000);
    expect(service.lines.list({ periodId: november.id })).toHaveLength(1);
    service.periods.approve(november.id, again.period.version);

    // December: A's November invoice of 5.000 returned (P5); C's base 1.500 and j0 back (P4, P6).
    const december = month("2026-12-01", "2026-12-31", "Aralık 2026");
    const returnOfJ0 = {
      jobType: JOB,
      jobId: "j0",
      returnType: JOB,
      returnId: "j7",
      previousDeliveredOn: "2026-10-25",
      returnOpenedOn: "2026-11-20",
      date: "2026-12-02",
    };
    const dec = service.periods.compute(december.id, december.version, {
      facts: [
        fact({
          staffId: a.id,
          date: "2026-12-03",
          sourceId: "d1",
          amount: -500_000,
        }),
        fact({
          staffId: c.id,
          date: "2026-12-10",
          sourceId: "d2",
          amount: 150_000,
          jobType: JOB,
          jobId: "j5",
        }),
      ],
      returns: [returnOfJ0],
    });
    const byKind = (staffId: string, kind: string) =>
      dec.lines
        .filter((line) => line.staffId === staffId && line.kind === kind)
        .map((line) => line.amount);
    expect(byKind(a.id, "base")).toEqual([-50_000]);
    expect(byKind(a.id, "carry_out")).toEqual([50_000]);
    expect(byKind(c.id, "base")).toEqual([15_000]);
    expect(byKind(c.id, "deduction")).toEqual([-20_000]);
    expect(byKind(c.id, "carry_out")).toEqual([5_000]);
    expect(dec.lines.find((line) => line.kind === "deduction")).toMatchObject({
      jobId: "j0",
      sourceId: "j7",
    });
    expect(dec.period.totalAmount).toBe(0);
    // October did not change.
    expect(service.periods.get(october.id)?.totalAmount).toBe(20_000);
    expect(service.lines.list({ periodId: october.id })).toHaveLength(1);
    service.periods.approve(december.id, dec.period.version);

    // January: the carried deductions come in; the same return deducts nothing twice.
    const january = month("2027-01-01", "2027-01-31", "Ocak 2027");
    const jan = service.periods.compute(january.id, january.version, {
      facts: [
        fact({
          staffId: a.id,
          date: "2027-01-10",
          sourceId: "y1",
          amount: 2_000_000,
        }),
      ],
      returns: [
        { ...returnOfJ0, date: "2027-01-05" },
        // A second return naming the same earlier job takes its pay back no second time.
        { ...returnOfJ0, returnId: "j8", date: "2027-01-06" },
      ],
    });
    const carryIn = jan.lines.filter((line) => line.kind === "carry_in");
    expect(carryIn.map((line) => [line.staffId, line.amount])).toEqual([
      [a.id, -50_000],
      [c.id, -5_000],
    ]);
    expect(carryIn[0]?.note).toBe("Aralık 2026 döneminden devreden kesinti");
    expect(carryIn[0]?.refType).toBe("commission.line");
    expect(jan.lines.filter((line) => line.kind === "deduction")).toEqual([]);
    expect(totals(jan.lines)).toEqual({ [a.id]: 150_000, [c.id]: 0 });
    // Recomputing January takes the carry once more, not twice.
    const jan2 = service.periods.compute(january.id, jan.period.version, {
      facts: [
        fact({
          staffId: a.id,
          date: "2027-01-10",
          sourceId: "y1",
          amount: 2_000_000,
        }),
      ],
    });
    expect(jan2.lines.filter((line) => line.kind === "carry_in")).toHaveLength(
      2
    );
    // A second January-like period of the same scope finds nothing left to carry.
    const february = month("2027-02-01", "2027-02-28");
    expect(february.label).toBe("2027-02-01 – 2027-02-28");
    const feb = service.periods.compute(february.id, february.version, {});
    expect(feb.lines).toEqual([]);
    expect(feb.period.planRevisionId).toBeNull();

    // A locked period refuses every change.
    expect(
      refusal(() => service.periods.compute(december.id, 3, {})).details?.reason
    ).toBe("periodLocked");
    expect(
      refusal(() =>
        service.lines.addAdjustment({
          periodId: december.id,
          staffId: a.id,
          amount: 1,
          reason: "x",
        })
      ).message
    ).toBe(
      "Aralık 2026 dönemi onaylı; onaylıyken satırları değişmez. Ödenmediyse onayı geri alın; ödendiyse düzeltmeyi sonraki döneme fark satırı olarak yazın."
    );
    expect(
      refusal(() => service.periods.remove(december.id, 3)).details?.reason
    ).toBe("periodLocked");
  });

  test("P7 and P8 through the service: per-job shares and rounding at the result", () => {
    const { service, a, b, c, fact, month, rule } = world();
    service.rules.remove(rule.id, rule.version);
    service.rules.save({
      name: "İş başı",
      method: "per_job",
      amount: 10_000,
      scope: { kind: ["job"] },
    });
    service.rules.save({
      name: "%12,5",
      method: "percent",
      ratePpm: 125_000,
      scope: { kind: ["pct"] },
    });
    const period = month("2026-11-01", "2026-11-30");
    const { lines, warnings } = service.periods.compute(
      period.id,
      period.version,
      {
        facts: [
          ...[a, b, c].map((staff, index) =>
            fact({
              staffId: staff.id,
              date: "2026-11-03",
              sourceId: `j${String(index)}`,
              amount: 50_000,
              jobType: JOB,
              jobId: "j1",
              attributes: { kind: "job" },
            })
          ),
          fact({
            staffId: a.id,
            date: "2026-11-04",
            sourceId: "p1",
            amount: 123_460,
            attributes: { kind: "pct" },
          }),
          fact({
            staffId: a.id,
            date: "2026-11-04",
            sourceId: "x1",
            amount: 1,
          }),
        ],
      }
    );
    expect(warnings).toEqual([
      { code: "no_rule", sourceType: LINE, sourceId: "x1", staffId: a.id },
    ]);
    expect(totals(lines)).toEqual({
      [a.id]: 3_334 + 15_433,
      [b.id]: 3_333,
      [c.id]: 3_333,
    });
  });

  test("the facts are checked: an engine's mistake is a TypeError, an unknown staff member a refusal", () => {
    const { service, a, fact, month } = world();
    const period = month("2026-11-01", "2026-11-30");
    const compute = (input: unknown) => () =>
      service.periods.compute(period.id, period.version, input as never);
    const good = fact({
      staffId: a.id,
      date: "2026-11-10",
      sourceId: "l1",
      amount: 100,
    });
    const back = {
      jobType: JOB,
      jobId: "j1",
      returnType: JOB,
      returnId: "j2",
      previousDeliveredOn: "2026-11-01",
      returnOpenedOn: "2026-11-02",
      date: "2026-11-03",
    };
    const wrong = [
      null,
      "x",
      { facts: "x" },
      { facts: new Array(LIMITS.facts + 1) },
      { sales: [{}] },
      { facts: [{ ...good, date: "2026-12-01" }] },
      { facts: [{ ...good, date: "2026-10-31" }] },
      { facts: [{ ...good, date: "01.11.2026" }] },
      { facts: [{ ...good, sourceType: "Bad" }] },
      { facts: [{ ...good, sourceType: 5 }] },
      { facts: [{ ...good, sourceId: 5 }] },
      { facts: [{ ...good, sourceId: "" }] },
      { facts: [{ ...good, amount: 1.5 }] },
      { facts: [{ ...good, discount: "1" }] },
      { facts: [{ ...good, minutes: -1 }] },
      { facts: [{ ...good, sessions: -1 }] },
      { facts: [{ ...good, participants: -1 }] },
      { returns: [{ ...back, date: "2026-12-03" }] },
      { returns: [{ ...back, previousDeliveredOn: "x" }] },
      { returns: [{ ...back, returnOpenedOn: null }] },
      { returns: [{ ...back, jobId: "" }] },
      { returns: [{ ...back, returnType: "x" }] },
    ];
    for (const input of wrong)
      expect(compute(input), JSON.stringify(input)).toThrow(TypeError);
    expect(
      refusal(compute({ facts: [{ ...good, staffId: MISSING }] })).details
        ?.reason
    ).toBe("staffNotFound");
    expect(
      refusal(compute({ facts: [{ ...good, staffId: 7 }] })).details?.reason
    ).toBe("staffNotFound");
    expect(service.periods.get(period.id)?.status).toBe("open");
    expect(
      compute({ facts: [good], sales: [], targets: [], participants: [] })()
        .lines
    ).toHaveLength(1);
  });
});

describe("M14: an instructor's pay", () => {
  test("H1 per session, H2 hourly, H3 a correction after approval is next period's difference", () => {
    const { service, hire, events } = setup();
    const ayse = hire("Ayşe Öğretmen");
    const mehmet = hire("Mehmet Hoca");
    service.rules.save({
      name: "Ders başı",
      staffId: ayse.id,
      method: "per_session",
      amount: 60_000,
    });
    service.rules.save({
      name: "Saatlik",
      staffId: mehmet.id,
      method: "hourly",
      amount: 40_000,
    });
    const october = service.periods.create({
      startsOn: "2026-10-01",
      endsOn: "2026-10-31",
      label: "Ekim",
    });
    const facts: WorkFact[] = [
      ...Array.from({ length: 18 }, (_, index) => ({
        staffId: ayse.id,
        date: "2026-10-15",
        sourceType: "scheduling.session",
        sourceId: `s${String(index)}`,
      })),
      ...Array.from({ length: 10 }, (_, index) => ({
        staffId: mehmet.id,
        date: "2026-10-16",
        sourceType: "scheduling.session",
        sourceId: `m${String(index)}`,
        minutes: 90,
      })),
    ];
    const computed = service.periods.compute(october.id, october.version, {
      facts,
    });
    expect(totals(computed.lines)).toEqual({
      [ayse.id]: 1_080_000,
      [mehmet.id]: 600_000,
    });
    const approved = service.periods.approve(
      october.id,
      computed.period.version
    );
    expect(events.at(-1)).toEqual({
      type: "commission.period.approved",
      period: approved,
    });
    expect(approved.approvedAt).not.toBeNull();

    // One lesson was counted twice: the approved month stays, November takes −600.
    const november = service.periods.create({
      startsOn: "2026-11-01",
      endsOn: "2026-11-30",
      label: "Kasım",
    });
    const difference = service.lines.addAdjustment({
      periodId: november.id,
      staffId: ayse.id,
      amount: -60_000,
      reason: "Ekim: mükerrer ders",
      correctsPeriodId: october.id,
    });
    expect(difference).toMatchObject({
      kind: "adjustment",
      origin: "manual",
      amount: -60_000,
      refType: "commission.period",
      refId: october.id,
      date: "2026-11-30",
      note: "Ekim: mükerrer ders",
    });
    // Alone it would make November negative: the carry lifts it to 0.
    expect(service.periods.get(november.id)?.totalAmount).toBe(0);
    // The hand-written line is a part of the period: its version moved, so a form that read the
    // period before the line is refused (ORTAK §3).
    const moved = service.periods.get(november.id) as Period;
    expect(moved.version).toBe(november.version + 1);
    expect(() =>
      service.periods.compute(november.id, november.version, {})
    ).toThrow(expect.objectContaining({ code: "VERSION_CONFLICT" }));
    const nov = service.periods.compute(november.id, moved.version, {
      facts: [
        {
          staffId: ayse.id,
          date: "2026-11-10",
          sourceType: "scheduling.session",
          sourceId: "n1",
        },
      ],
    });
    expect(totals(nov.lines)).toEqual({ [ayse.id]: 0 });
    expect(nov.lines.map((line) => line.kind).sort()).toEqual([
      "adjustment",
      "base",
    ]);
    expect(service.periods.get(october.id)?.totalAmount).toBe(1_680_000);
  });
});

describe("a period's statuses", () => {
  test("open, computed, in approval step by step, sent back, approved and paid", () => {
    const { service, a, fact, events } = world();
    const period = service.periods.create({
      startsOn: "2026-11-01",
      endsOn: "2026-11-30",
      label: "Kasım",
      approvalSteps: ["sales", "hr"],
    });
    expect(period).toMatchObject({
      status: "open",
      approvalSteps: ["sales", "hr"],
      approvals: [],
      totalAmount: 0,
    });
    expect(
      refusal(() => service.periods.submit(period.id, 1)).details?.reason
    ).toBe("periodNotComputed");
    expect(
      refusal(() => service.periods.approve(period.id, 1, "sales")).message
    ).toBe("Kasım dönemi önce hesaplanmalı.");
    const computed = service.periods.compute(period.id, 1, {
      facts: [
        fact({
          staffId: a.id,
          date: "2026-11-10",
          sourceId: "l1",
          amount: 100_000,
        }),
      ],
    }).period;
    expect(
      refusal(() =>
        service.periods.approve(period.id, computed.version, "sales")
      ).message
    ).toBe("Kasım dönemi bu işlem için uygun durumda değil (computed).");
    const sent = service.periods.submit(period.id, computed.version);
    expect(sent.status).toBe("in_approval");
    expect(
      refusal(() => service.periods.compute(period.id, sent.version, {}))
        .details?.reason
    ).toBe("periodStatus");
    expect(
      refusal(() => service.periods.approve(period.id, sent.version, "hr"))
        .message
    ).toBe("Sıradaki onay adımı sales; bu adım şimdi onaylanamaz.");
    const half = service.periods.approve(period.id, sent.version, "sales");
    expect(half).toMatchObject({
      status: "in_approval",
      approvals: [
        { step: "sales", by: "0193a3c4-7e21-7a3b-9c4d-0000000000aa" },
      ],
    });
    expect(
      fieldsOf(
        refusal(() =>
          service.periods.returnToDraft(period.id, half.version, " ")
        )
      )
    ).toEqual({ reason: "Bu alan zorunlu." });
    expect(
      refusal(() =>
        service.periods.returnToDraft(period.id, half.version, 5 as never)
      ).details?.reason
    ).toBe("invalid");
    const back = service.periods.returnToDraft(
      period.id,
      half.version,
      "Eksik fatura"
    );
    expect(back).toMatchObject({ status: "computed", approvals: [] });
    expect(
      refusal(() => service.periods.returnToDraft(period.id, back.version, "x"))
        .details?.reason
    ).toBe("periodStatus");
    let item = service.periods.submit(period.id, back.version);
    item = service.periods.approve(period.id, item.version, "sales");
    item = service.periods.approve(period.id, item.version, "hr");
    expect(item.status).toBe("approved");
    expect(item.approvals.map((approval) => approval.step)).toEqual([
      "sales",
      "hr",
    ]);
    expect(
      refusal(() => service.periods.approve(period.id, item.version, "hr"))
        .details?.reason
    ).toBe("periodLocked");
    expect(
      fieldsOf(
        refusal(() =>
          service.periods.markPaid(period.id, item.version, { paidOn: "x" })
        )
      )
    ).toEqual({
      paidOn: "Geçerli bir tarih girin (GG.AA.YYYY).",
    });
    expect(
      refusal(() =>
        service.periods.markPaid(period.id, item.version, undefined as never)
      ).details?.reason
    ).toBe("invalid");
    const paid = service.periods.markPaid(period.id, item.version, {
      paidOn: "2026-12-05",
      reference: "  Bordro Aralık ",
    });
    expect(paid).toMatchObject({
      status: "paid",
      paidOn: "2026-12-05",
      paymentRef: "Bordro Aralık",
    });
    expect(events.at(-1)).toEqual({
      type: "commission.period.paid",
      period: paid,
    });
    expect(
      refusal(() =>
        service.periods.markPaid(period.id, paid.version, {
          paidOn: "2026-12-05",
        })
      ).details?.reason
    ).toBe("periodLocked");
    expect(
      refusal(() => service.periods.submit(period.id, paid.version)).details
        ?.reason
    ).toBe("periodLocked");
  });

  test("without steps: no submitting, approving names no step; paid without a reference", () => {
    const { service, a, fact } = world();
    const period = service.periods.create({
      startsOn: "2026-11-01",
      endsOn: "2026-11-30",
      label: "Kasım",
    });
    const computed = service.periods.compute(period.id, 1, {
      facts: [
        fact({
          staffId: a.id,
          date: "2026-11-10",
          sourceId: "l1",
          amount: 100_000,
        }),
      ],
    }).period;
    expect(
      refusal(() => service.periods.submit(period.id, computed.version)).message
    ).toBe("Kasım döneminin onay adımı yok; doğrudan onaylanır.");
    expect(
      refusal(() =>
        service.periods.approve(period.id, computed.version, "sales")
      ).message
    ).toBe("Sıradaki onay adımı —; bu adım şimdi onaylanamaz.");
    const approved = service.periods.approve(period.id, computed.version);
    expect(
      service.periods.markPaid(period.id, approved.version, {
        paidOn: "2026-12-01",
        reference: " ",
      }).paymentRef
    ).toBeNull();
  });

  test("created without overlap, listed, found and removed with its lines", () => {
    const { service, a, fact } = world();
    const plan = service.plans.save({ name: "Bayi" });
    const november = service.periods.create({
      startsOn: "2026-11-01",
      endsOn: "2026-11-30",
      label: "Kasım",
    });
    expect(
      refusal(() =>
        service.periods.create({ startsOn: "2026-11-30", endsOn: "2026-12-30" })
      ).message
    ).toBe(
      "Bu tarihler Kasım dönemiyle çakışıyor; bir tarih yalnız bir dönemde olur."
    );
    expect(
      refusal(() =>
        service.periods.create({ startsOn: "2026-11-30", endsOn: "2026-11-01" })
      ).details?.reason
    ).toBe("invalid");
    expect(
      refusal(() =>
        service.periods.create({
          startsOn: "2026-11-01",
          endsOn: "2026-11-30",
          planId: MISSING,
        })
      ).details?.reason
    ).toBe("planNotFound");
    // A plan's period may share the days of a rule period; it takes no steps without a revision.
    const planPeriod = service.periods.create({
      planId: plan.id,
      startsOn: "2026-11-01",
      endsOn: "2026-11-30",
    });
    expect(planPeriod.approvalSteps).toEqual([]);
    service.plans.saveRevision({
      planId: plan.id,
      validFrom: "2026-01-01",
      basis: "revenue",
      ratePpm: 1,
      approvalSteps: ["sales"],
    });
    const december = service.periods.create({
      planId: plan.id,
      kind: "quarter",
      startsOn: "2026-12-01",
      endsOn: "2027-02-28",
    });
    expect(december).toMatchObject({
      approvalSteps: ["sales"],
      kind: "quarter",
      planId: plan.id,
    });
    expect(service.periods.list().map((item) => item.id)).toEqual([
      december.id,
      planPeriod.id,
      november.id,
    ]);
    expect(
      service.periods.list({ planId: null }).map((item) => item.id)
    ).toEqual([november.id]);
    expect(
      service.periods.list({ planId: plan.id, status: "open" })
    ).toHaveLength(2);
    expect(service.periods.list({ status: "computed" })).toEqual([]);
    expect(service.periods.get(MISSING)).toBeNull();
    const computed = service.periods.compute(november.id, 1, {
      facts: [
        fact({
          staffId: a.id,
          date: "2026-11-10",
          sourceId: "l1",
          amount: 100_000,
        }),
      ],
    }).period;
    service.periods.remove(november.id, computed.version);
    expect(service.periods.get(november.id)).toBeNull();
    expect(
      refusal(
        () =>
          service.lines.list({ periodId: november.id }).length === 0 &&
          service.periods.remove(november.id, 3)
      ).details?.reason
    ).toBe("periodNotFound");
    expect(
      refusal(() => service.periods.compute(MISSING, 1, {})).details?.reason
    ).toBe("periodNotFound");
  });
});

describe("lines and differences", () => {
  test("listed by staff and kind; a difference added and removed by hand only in an open period", () => {
    const { service, a, b, fact } = world();
    const period = service.periods.create({
      startsOn: "2026-11-01",
      endsOn: "2026-11-30",
      label: "Kasım",
    });
    const computed = service.periods.compute(period.id, 1, {
      facts: [
        fact({
          staffId: a.id,
          date: "2026-11-10",
          sourceId: "l1",
          amount: 100_000,
        }),
        fact({
          staffId: b.id,
          date: "2026-11-10",
          sourceId: "l2",
          amount: 50_000,
        }),
      ],
    });
    const base = computed.lines.find((line) => line.staffId === a.id);
    expect(
      service.lines.list({ periodId: period.id, staffId: b.id })
    ).toHaveLength(1);
    expect(
      service.lines.list({ periodId: period.id, kind: "adjustment" })
    ).toEqual([]);
    expect(() => service.lines.list({ periodId: "x" })).toThrow(TypeError);
    expect(() => service.lines.list(undefined as never)).toThrow(TypeError);
    const plus = service.lines.addAdjustment({
      periodId: period.id,
      staffId: b.id,
      amount: 2_500,
      reason: "Prim farkı",
    });
    expect(plus.refType).toBeNull();
    expect(service.periods.get(period.id)?.totalAmount).toBe(17_500);
    const minus = service.lines.addAdjustment({
      periodId: period.id,
      staffId: b.id,
      amount: -20_000,
      reason: "Avans",
    });
    expect(
      service.lines
        .list({ periodId: period.id, staffId: b.id, kind: "carry_out" })
        .map((line) => line.amount)
    ).toEqual([12_500]);
    service.lines.removeAdjustment(minus.id, minus.version);
    expect(
      service.lines.list({ periodId: period.id, kind: "carry_out" })
    ).toEqual([]);
    // An undecided dispute of a hand-written line keeps it.
    const disputed = service.disputes.open({
      lineId: plus.id,
      reason: "Tutar yanlış",
    });
    const blocked = refusal(() =>
      service.lines.removeAdjustment(plus.id, plus.version)
    );
    expect([blocked.code, blocked.details?.reason]).toEqual([
      "BLOCKED",
      "lineHasDispute",
    ]);
    const review = service.disputes.startReview(disputed.id, disputed.version);
    service.disputes.decide(review.id, review.version, { accept: false });
    expect(
      refusal(() => service.lines.removeAdjustment(base?.id as string, 1))
        .details?.reason
    ).toBe("lineNotManual");
    expect(
      refusal(() => service.lines.removeAdjustment(MISSING, 1)).details?.reason
    ).toBe("lineNotFound");
    expect(
      refusal(() =>
        service.lines.addAdjustment({
          periodId: MISSING,
          staffId: b.id,
          amount: 1,
          reason: "x",
        })
      ).details?.reason
    ).toBe("periodNotFound");
    expect(
      refusal(() =>
        service.lines.addAdjustment({
          periodId: period.id,
          staffId: MISSING,
          amount: 1,
          reason: "x",
        })
      ).details?.reason
    ).toBe("staffNotFound");
    expect(
      refusal(() =>
        service.lines.addAdjustment({
          periodId: period.id,
          staffId: b.id,
          amount: 1,
          reason: "x",
          correctsPeriodId: MISSING,
        })
      ).details?.reason
    ).toBe("periodNotFound");
    expect(
      refusal(() =>
        service.lines.addAdjustment({
          periodId: period.id,
          staffId: b.id,
          amount: 0,
          reason: "x",
        })
      ).details?.reason
    ).toBe("invalid");
    const approved = service.periods.approve(
      period.id,
      service.periods.get(period.id)?.version as number
    );
    expect(approved.totalAmount).toBe(17_500);
    expect(
      refusal(() => service.lines.removeAdjustment(plus.id, plus.version))
        .details?.reason
    ).toBe("periodLocked");
    expect(COMMISSION_TEXTS.labels.lineKind.carry_out).toBe(
      "Sonraki döneme devir"
    );
  });
});
