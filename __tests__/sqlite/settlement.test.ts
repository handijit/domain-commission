import { describe, expect, test } from "vitest";

import { MISSING, setup } from "../support/commission";
import { refusal } from "../support/refusal";

// The statement (döküm), disputes (manager, then finance above the threshold) and the extra
// payment list of approved periods.

const LINE = "commercialdocument.line";
const JOB = "workorder.work_order";

const world = () => {
  const w = setup();
  const ali = w.hire("Ali Usta", { code: "P-1" });
  const zeki = w.hire("Zeki Usta");
  const can = w.hire("Can Kalfa");
  w.service.rules.save({
    name: "%10",
    method: "percent",
    ratePpm: 100_000,
    returnWindowDays: 30,
  });
  const november = w.service.periods.create({
    startsOn: "2026-11-01",
    endsOn: "2026-11-30",
    label: "Kasım",
  });
  const computed = w.service.periods.compute(november.id, november.version, {
    facts: [
      {
        staffId: ali.id,
        date: "2026-11-03",
        sourceType: LINE,
        sourceId: "l1",
        amount: 300_000,
        jobType: JOB,
        jobId: "j1",
      },
      {
        staffId: ali.id,
        date: "2026-11-04",
        sourceType: LINE,
        sourceId: "l2",
        amount: 200_000,
        jobType: JOB,
        jobId: "j1",
      },
      {
        staffId: ali.id,
        date: "2026-11-05",
        sourceType: LINE,
        sourceId: "l3",
        amount: 100_000,
        jobType: JOB,
        jobId: "j2",
      },
      {
        staffId: ali.id,
        date: "2026-11-05",
        sourceType: LINE,
        sourceId: "l4",
        amount: 50_000,
      },
      {
        staffId: zeki.id,
        date: "2026-11-06",
        sourceType: LINE,
        sourceId: "l5",
        amount: 100_000,
        jobType: JOB,
        jobId: "j3",
      },
      {
        staffId: can.id,
        date: "2026-11-07",
        sourceType: LINE,
        sourceId: "l6",
        amount: 10_000,
        jobType: JOB,
        jobId: "j4",
      },
    ],
    returns: [
      {
        jobType: JOB,
        jobId: "j4",
        returnType: JOB,
        returnId: "j8",
        previousDeliveredOn: "2026-11-07",
        returnOpenedOn: "2026-11-08",
        date: "2026-11-09",
      },
    ],
  });
  return {
    ...w,
    ali,
    zeki,
    can,
    november: computed.period,
    lines: computed.lines,
  };
};

describe("the statement", () => {
  test("each staff member's lines and totals, by name; one staff member alone", () => {
    const { service, ali, zeki, can, november } = world();
    const statement = service.statement.get(november.id);
    expect(statement.entries.map((entry) => entry.name)).toEqual([
      "Ali Usta",
      "Can Kalfa",
      "Zeki Usta",
    ]);
    expect(statement.entries[0]).toMatchObject({
      staffId: ali.id,
      code: "P-1",
      jobs: 2,
      baseAmount: 650_000,
      earnedAmount: 65_000,
      commissionAmount: 65_000,
      payableAmount: 65_000,
    });
    expect(statement.entries[1]).toMatchObject({
      staffId: can.id,
      commissionAmount: 1_000,
      deductionAmount: -1_000,
      payableAmount: 0,
    });
    expect(statement.totalAmount).toBe(75_000);
    expect(statement.period.id).toBe(november.id);
    const alone = service.statement.get(november.id, zeki.id);
    expect(alone.entries).toHaveLength(1);
    expect(alone.totalAmount).toBe(10_000);
    expect(refusal(() => service.statement.get(MISSING)).details?.reason).toBe(
      "periodNotFound"
    );
  });

  test("carried deductions and differences have their own totals", () => {
    const { service, ali, november } = world();
    service.lines.addAdjustment({
      periodId: november.id,
      staffId: ali.id,
      amount: -100_000,
      reason: "Avans",
    });
    const entry = service.statement.get(november.id, ali.id).entries[0];
    expect(entry).toMatchObject({
      adjustmentAmount: -100_000,
      carryOutAmount: 35_000,
      payableAmount: 0,
      clawbackAmount: 0,
      carryInAmount: 0,
    });
  });
});

describe("disputes", () => {
  test("opened once per line; the manager rejects or accepts into an open period", () => {
    const { service, ali, november, lines, events } = world();
    const line = lines.find((item) => item.sourceId === "l4");
    const december = service.periods.create({
      startsOn: "2026-12-01",
      endsOn: "2026-12-31",
      label: "Aralık",
    });
    const opened = service.disputes.open({
      lineId: line?.id as string,
      reason: "Eksik işçilik",
      attachmentId: MISSING,
    });
    expect(opened).toMatchObject({
      status: "open",
      staffId: ali.id,
      periodId: november.id,
      attachmentId: MISSING,
      managerAccepted: null,
      financeAccepted: null,
    });
    expect(
      refusal(() =>
        service.disputes.open({ lineId: line?.id as string, reason: "Yine" })
      ).details?.reason
    ).toBe("disputeOpen");
    expect(
      refusal(() =>
        service.disputes.decide(opened.id, opened.version, { accept: false })
      ).message
    ).toBe("İtiraz bu işlem için uygun durumda değil (Açıldı).");
    const review = service.disputes.startReview(opened.id, opened.version);
    expect(review.status).toBe("manager_review");
    expect(
      refusal(() => service.disputes.startReview(review.id, review.version))
        .details?.reason
    ).toBe("disputeStatus");
    const rejected = service.disputes.decide(review.id, review.version, {
      accept: false,
      note: "Faturada yok",
    });
    expect(rejected).toMatchObject({
      status: "rejected",
      managerAccepted: false,
      managerNote: "Faturada yok",
      managerBy: "0193a3c4-7e21-7a3b-9c4d-0000000000aa",
    });
    expect(events.at(-1)).toEqual({
      type: "commission.dispute.decided",
      dispute: rejected,
    });

    // A new dispute of the same line, accepted: a difference in December, by the dispute.
    const again = service.disputes.open({
      lineId: line?.id as string,
      reason: "Fatura bulundu",
    });
    const inReview = service.disputes.startReview(again.id, again.version);
    const approvedNov = service.periods.approve(november.id, november.version);
    expect(
      refusal(() =>
        service.disputes.decide(inReview.id, inReview.version, {
          accept: true,
          correctionAmount: 5_000,
          targetPeriodId: november.id,
        })
      ).message
    ).toBe(
      "Düzeltme yalnız açık ya da hesaplanmış bir döneme yazılır; Kasım dönemi uygun değil."
    );
    expect(
      refusal(() =>
        service.disputes.decide(inReview.id, inReview.version, {
          accept: true,
          correctionAmount: 5_000,
          targetPeriodId: november.id,
        })
      ).code
    ).toBe("WRONG_STATUS");
    expect(approvedNov.status).toBe("approved");
    expect(
      refusal(() =>
        service.disputes.decide(inReview.id, inReview.version, { accept: true })
      ).details?.reason
    ).toBe("invalid");
    const accepted = service.disputes.decide(inReview.id, inReview.version, {
      accept: true,
      correctionAmount: 5_000,
      targetPeriodId: december.id,
    });
    expect(accepted).toMatchObject({
      status: "accepted",
      managerAccepted: true,
      correctionAmount: 5_000,
      targetPeriodId: december.id,
    });
    const difference = service.lines.list({ periodId: december.id })[0];
    expect(difference).toMatchObject({
      id: accepted.adjustmentLineId,
      kind: "adjustment",
      amount: 5_000,
      refType: "commission.dispute",
      refId: accepted.id,
      note: "Kabul edilen itiraz: Fatura bulundu",
    });
    expect(service.disputes.list({ periodId: november.id })).toHaveLength(2);
    expect(
      service.disputes
        .list({ staffId: ali.id, status: "accepted" })
        .map((item) => item.id)
    ).toEqual([accepted.id]);
    expect(service.disputes.list({ status: "open" })).toEqual([]);
    expect(service.disputes.get(accepted.id)?.status).toBe("accepted");
    expect(service.disputes.get(MISSING)).toBeNull();
    expect(
      refusal(() => service.disputes.startReview(MISSING, 1)).details?.reason
    ).toBe("disputeNotFound");
    expect(
      refusal(() => service.disputes.open({ lineId: MISSING, reason: "x" }))
        .details?.reason
    ).toBe("lineNotFound");
    expect(
      refusal(() => service.disputes.open({ lineId: MISSING, reason: "" }))
        .details?.reason
    ).toBe("invalid");
  });

  test("above the plan's threshold the dispute goes to finance after the manager", () => {
    const { service, hire } = setup();
    const ahmet = hire("Ahmet Temsilci");
    const plan = service.plans.save({ name: "Bayi primi" });
    service.plans.saveRevision({
      planId: plan.id,
      validFrom: "2026-01-01",
      basis: "revenue",
      ratePpm: 50_000,
      financeThresholdAmount: 10_000,
    });
    const november = service.periods.create({
      planId: plan.id,
      startsOn: "2026-11-01",
      endsOn: "2026-11-30",
    });
    const { lines } = service.periods.compute(november.id, november.version, {
      sales: [
        {
          sourceType: "paket_satisprim.line",
          sourceId: "s1",
          date: "2026-11-10",
          amount: 1_000_000,
          staffId: ahmet.id,
        },
      ],
    });
    const december = service.periods.create({
      planId: plan.id,
      startsOn: "2026-12-01",
      endsOn: "2026-12-31",
    });
    const decide = (amount: number, finance: { accept: boolean }) => {
      const opened = service.disputes.open({
        lineId: lines[0]?.id as string,
        reason: "Kademe yanlış",
      });
      const review = service.disputes.startReview(opened.id, opened.version);
      const first = service.disputes.decide(review.id, review.version, {
        accept: true,
        correctionAmount: amount,
        targetPeriodId: december.id,
      });
      if (first.status !== "finance_review") return first;
      return service.disputes.decide(first.id, first.version, {
        ...finance,
        note: "Mali işler",
        correctionAmount: -amount,
        targetPeriodId: december.id,
      });
    };
    const small = decide(9_999, { accept: true });
    expect(small).toMatchObject({ status: "accepted", financeAccepted: null });
    const large = decide(-10_000, { accept: true });
    expect(large).toMatchObject({
      status: "accepted",
      managerAccepted: true,
      financeAccepted: true,
      financeNote: "Mali işler",
      correctionAmount: 10_000,
    });
    const refused = decide(20_000, { accept: false });
    expect(refused).toMatchObject({
      status: "rejected",
      managerAccepted: true,
      financeAccepted: false,
      adjustmentLineId: null,
    });
    expect(
      service.lines
        .list({ periodId: december.id })
        .map((line) => line.amount)
        .sort()
    ).toEqual([10_000, 9_999]);
  });
});

describe("the extra payment list", () => {
  test("goes with an approval taken back, unless it was exported", () => {
    const { service, november } = world();
    const approve = (version: number) =>
      service.periods.approve(november.id, version);
    const first = approve(november.version);
    service.payouts.prepare(first.id);
    const back = service.periods.reopen(first.id, first.version);
    expect(service.payouts.list({ periodId: first.id })).toEqual([]);
    const second = approve(back.version);
    const [row] = service.payouts.prepare(second.id);
    service.payouts.markExported([row?.id as string], "BORDRO");
    expect(
      refusal(() => service.periods.reopen(second.id, second.version)).details
        ?.reason
    ).toBe("payoutExported");
    // Nothing was written: the whole list is still there.
    expect(service.payouts.list({ periodId: second.id })).toHaveLength(2);
    expect(service.periods.get(second.id)?.status).toBe("approved");
  });

  test("rows of an approved period, made once, exported once", () => {
    const { service, ali, zeki, november, events } = world();
    expect(
      refusal(() => service.payouts.prepare(november.id)).details?.reason
    ).toBe("payoutNotApproved");
    const approved = service.periods.approve(november.id, november.version);
    const rows = service.payouts.prepare(approved.id);
    // Can's period comes to 0: no row.
    expect(
      rows.map((row) => [row.staffName, row.staffCode, row.payCode, row.amount])
    ).toEqual([
      ["Ali Usta", "P-1", "PRIM", 65_000],
      ["Zeki Usta", null, "PRIM", 10_000],
    ]);
    expect(
      service.payouts.prepare(approved.id, "EK-ODEME").map((row) => row.id)
    ).toEqual(rows.map((row) => row.id));
    expect(() => service.payouts.prepare(approved.id, "bad code")).toThrow(
      TypeError
    );
    expect(() => service.payouts.prepare(approved.id, 5 as never)).toThrow(
      TypeError
    );
    expect(service.payouts.list({ exported: false })).toHaveLength(2);
    expect(service.payouts.list({ periodId: MISSING })).toEqual([]);
    const exported = service.payouts.markExported(
      [rows[0]?.id as string],
      " BORDRO-2026-11 "
    );
    expect(exported[0]).toMatchObject({
      staffId: ali.id,
      exportRef: "BORDRO-2026-11",
    });
    expect(exported[0]?.exportedAt).not.toBeNull();
    expect(events.at(-1)).toEqual({
      type: "commission.payouts.exported",
      payments: exported,
    });
    expect(
      service.payouts.list({ exported: true }).map((row) => row.staffId)
    ).toEqual([ali.id]);
    expect(
      service.payouts
        .list({ periodId: approved.id, exported: false })
        .map((row) => row.staffId)
    ).toEqual([zeki.id]);
    expect(
      refusal(() => service.payouts.markExported([rows[0]?.id as string], "X"))
        .message
    ).toBe("Ali Usta satırı zaten BORDRO-2026-11 dosyasına aktarıldı.");
    expect(
      refusal(() => service.payouts.markExported([MISSING], "X")).details
        ?.reason
    ).toBe("notFound");
    expect(() => service.payouts.markExported("x" as never, "X")).toThrow(
      TypeError
    );
    expect(() => service.payouts.markExported([], " ")).toThrow(TypeError);
    expect(() => service.payouts.markExported([], 5 as never)).toThrow(
      TypeError
    );
    expect(() => service.payouts.markExported([], "x".repeat(81))).toThrow(
      TypeError
    );
    // A paid period still gives its list.
    const paid = service.periods.markPaid(approved.id, approved.version, {
      paidOn: "2026-12-05",
    });
    expect(service.payouts.prepare(paid.id)).toHaveLength(2);
  });
});
