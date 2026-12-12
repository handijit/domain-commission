import { DataError } from "@handijitcom/data";
import { describe, expect, test } from "vitest";

import { createCommissionService } from "../../lib/sqlite";
import { MISSING, setup } from "../support/commission";
import { fieldsOf, refusal } from "../support/refusal";

describe("rules", () => {
  test("saved, changed under the lock, listed by name, filtered and removed", () => {
    const { service, hire } = setup();
    const ali = hire("Ali Yılmaz");
    const labour = service.rules.save({
      name: "İşçilik primi",
      method: "percent",
      ratePpm: 100_000,
      returnWindowDays: 30,
      scope: { repairType: ["mekanik"] },
    });
    expect(labour).toMatchObject({
      name: "İşçilik primi",
      staffId: null,
      scope: { repairType: ["mekanik"] },
      stageShares: [],
      isActive: true,
      version: 1,
    });
    const lesson = service.rules.save({
      name: "Ders ücreti",
      staffId: ali.id,
      method: "per_session",
      amount: 60_000,
      isActive: false,
    });
    const changed = service.rules.save({
      id: labour.id,
      version: labour.version,
      name: "Aşama primi",
      method: "stage_share",
      ratePpm: 50_000,
      stageShares: [
        { stage: "wash", sharePpm: 600_000 },
        { stage: "dry", sharePpm: 400_000 },
      ],
    });
    expect(changed).toMatchObject({
      version: 2,
      method: "stage_share",
      scope: {},
    });
    expect(service.rules.get(labour.id)?.stageShares).toHaveLength(2);
    expect(service.rules.get(MISSING)).toBeNull();
    expect(service.rules.list().map((rule) => rule.name)).toEqual([
      "Aşama primi",
      "Ders ücreti",
    ]);
    expect(
      service.rules.list({ staffId: ali.id }).map((rule) => rule.id)
    ).toEqual([lesson.id]);
    expect(service.rules.list({ method: "stage_share" })).toHaveLength(1);
    expect(
      service.rules.list({ active: false }).map((rule) => rule.id)
    ).toEqual([lesson.id]);
    expect(() =>
      service.rules.save({
        id: labour.id,
        version: 1,
        name: "x",
        method: "percent",
        ratePpm: 1,
      })
    ).toThrow(DataError);
    expect(
      refusal(() =>
        service.rules.save({
          id: MISSING,
          version: 1,
          name: "x",
          method: "percent",
          ratePpm: 1,
        })
      ).details?.reason
    ).toBe("notFound");
    expect(
      refusal(() =>
        service.rules.save({
          name: "x",
          method: "percent",
          ratePpm: 1,
          staffId: MISSING,
        })
      ).details?.reason
    ).toBe("staffNotFound");
    const invalid = refusal(() =>
      service.rules.save({ name: "", method: "percent", ratePpm: 1 })
    );
    expect(invalid.details?.reason).toBe("invalid");
    expect(fieldsOf(invalid)).toEqual({ name: "Bu alan zorunlu." });
    service.rules.remove(lesson.id, lesson.version);
    expect(service.rules.get(lesson.id)).toBeNull();
    expect(
      refusal(() => service.rules.remove(lesson.id, 2)).details?.reason
    ).toBe("notFound");
    expect(
      refusal(() => service.rules.remove(5 as never, 1)).details?.reason
    ).toBe("notFound");
  });

  test("the service needs domain-employee's staff cards", () => {
    expect(() => createCommissionService({} as never, {} as never)).toThrow(
      TypeError
    );
    expect(() =>
      createCommissionService({} as never, undefined as never)
    ).toThrow(TypeError);
  });
});

describe("plans and revisions", () => {
  test("a plan, its numbered revisions with tiers and multipliers, and the one in force on a day", () => {
    const { service } = setup();
    const plan = service.plans.save({
      name: "Bayi primi",
      scopeLabel: "Ege bölgesi",
    });
    expect(plan).toMatchObject({
      scope: "individual",
      periodKind: "month",
      isActive: true,
      scopeLabel: "Ege bölgesi",
    });
    const team = service.plans.save({
      name: "Bölge müdürü",
      scope: "team",
      periodKind: "quarter",
    });
    expect(service.plans.list().map((item) => item.name)).toEqual([
      "Bayi primi",
      "Bölge müdürü",
    ]);
    const renamed = service.plans.save({
      id: team.id,
      version: team.version,
      name: "Bölge müdürleri",
      scope: "team",
    });
    expect(renamed.version).toBe(2);
    expect(
      refusal(() => service.plans.save({ id: MISSING, version: 1, name: "x" }))
        .details?.reason
    ).toBe("planNotFound");
    expect(
      refusal(() => service.plans.save({ name: "" })).details?.reason
    ).toBe("invalid");

    const first = service.plans.saveRevision({
      planId: plan.id,
      validFrom: "2026-01-01",
      validUntil: "2026-06-30",
      basis: "revenue",
      ratePpm: 30_000,
    });
    const second = service.plans.saveRevision({
      planId: plan.id,
      validFrom: "2026-07-01",
      basis: "revenue",
      accrual: "collection",
      tierMode: "excess",
      approvalSteps: ["sales", "hr"],
      financeThresholdAmount: 100_000,
      tiers: [
        { fromPpm: 0, toPpm: 800_000, ratePpm: 20_000 },
        { fromPpm: 800_000, ratePpm: 40_000 },
      ],
      multipliers: [{ productGroup: "Boya", multiplierPpm: 1_500_000 }],
    });
    expect(first.revisionNo).toBe(1);
    expect(second).toMatchObject({
      revisionNo: 2,
      approvalSteps: ["sales", "hr"],
      tiers: [
        { fromPpm: 0, toPpm: 800_000, ratePpm: 20_000, unitAmount: null },
        { fromPpm: 800_000, toPpm: null, ratePpm: 40_000, unitAmount: null },
      ],
      multipliers: [
        {
          productGroup: "Boya",
          multiplierPpm: 1_500_000,
          validFrom: null,
          validUntil: null,
        },
      ],
    });
    expect(service.plans.revision(first.id)?.ratePpm).toBe(30_000);
    expect(service.plans.revision(MISSING)).toBeNull();
    expect(service.plans.revisionOn(plan.id, "2026-03-01")?.id).toBe(first.id);
    expect(service.plans.revisionOn(plan.id, "2026-11-01")?.id).toBe(second.id);
    expect(service.plans.revisionOn(plan.id, "2025-12-31")).toBeNull();
    expect(
      service.plans.get(plan.id)?.revisions.map((item) => item.revisionNo)
    ).toEqual([2, 1]);
    // A revision is a part of its plan: each moved the plan's version (ORTAK §3).
    expect(service.plans.get(plan.id)?.version).toBe(plan.version + 2);
    expect(() =>
      service.plans.save({ id: plan.id, version: plan.version, name: "x" })
    ).toThrow(expect.objectContaining({ code: "VERSION_CONFLICT" }));
    expect(service.plans.get(MISSING)).toBeNull();
    expect(
      refusal(() =>
        service.plans.saveRevision({
          planId: MISSING,
          validFrom: "2026-01-01",
          basis: "revenue",
          ratePpm: 1,
        })
      ).details?.reason
    ).toBe("planNotFound");
    expect(
      refusal(() =>
        service.plans.saveRevision({
          planId: plan.id,
          validFrom: "x",
          basis: "revenue",
          ratePpm: 1,
        })
      ).details?.reason
    ).toBe("invalid");

    service.plans.remove(renamed.id, renamed.version);
    expect(service.plans.get(renamed.id)).toBeNull();
    expect(
      refusal(() => service.plans.remove(renamed.id, 3)).details?.reason
    ).toBe("planNotFound");
  });
});

describe("shares", () => {
  test("a customer's or a sales line's share, listed and removed", () => {
    const { service, hire, customer } = setup();
    const ali = hire("Ali");
    const veli = hire("Veli");
    const firm = customer("Ege Boya");
    const share = service.shares.save({
      customerId: firm.id,
      staffId: ali.id,
      sharePpm: 1_000_000,
      validFrom: "2026-01-01",
    });
    const line = service.shares.save({
      sourceType: "paket_satisprim.line",
      sourceId: "l1",
      staffId: veli.id,
      sharePpm: 500_000,
    });
    expect(share).toMatchObject({
      customerId: firm.id,
      sourceId: null,
      sharePpm: 1_000_000,
      validUntil: null,
    });
    const moved = service.shares.save({
      id: share.id,
      version: share.version,
      customerId: firm.id,
      staffId: ali.id,
      sharePpm: 1_000_000,
      validFrom: "2026-01-01",
      validUntil: "2026-06-30",
    });
    expect(moved.validUntil).toBe("2026-06-30");
    const over = refusal(() =>
      service.shares.save({
        customerId: firm.id,
        staffId: veli.id,
        sharePpm: 600_000,
        validFrom: "2026-03-01",
      })
    );
    expect(over.code).toBe("INVALID");
    expect(fieldsOf(over).sharePpm).toBe(
      "Bu tarihlerde geçerli payların toplamı %160 olur; bir müşterinin ya da satış satırının payları toplamı %100'ü aşamaz."
    );
    const after = service.shares.save({
      customerId: firm.id,
      staffId: veli.id,
      sharePpm: 600_000,
      validFrom: "2026-07-01",
    });
    expect(after.sharePpm).toBe(600_000);
    service.shares.remove(after.id, after.version);
    expect(service.shares.list()).toHaveLength(2);
    expect(
      service.shares.list({ customerId: firm.id }).map((item) => item.id)
    ).toEqual([share.id]);
    expect(
      service.shares.list({ staffId: veli.id }).map((item) => item.id)
    ).toEqual([line.id]);
    expect(
      refusal(() =>
        service.shares.save({
          id: MISSING,
          version: 1,
          customerId: firm.id,
          staffId: ali.id,
          sharePpm: 1,
        })
      ).details?.reason
    ).toBe("notFound");
    expect(
      refusal(() =>
        service.shares.save({
          customerId: firm.id,
          staffId: MISSING,
          sharePpm: 1,
        })
      ).details?.reason
    ).toBe("staffNotFound");
    expect(
      refusal(() => service.shares.save({ staffId: ali.id, sharePpm: 1 }))
        .details?.reason
    ).toBe("invalid");
    service.shares.remove(line.id, line.version);
    expect(service.shares.list()).toHaveLength(1);
    expect(
      refusal(() => service.shares.remove(line.id, 2)).details?.reason
    ).toBe("notFound");
  });
});
