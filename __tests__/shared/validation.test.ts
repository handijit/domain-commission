import { describe, expect, test } from "vitest";

import {
  COMMISSION_TEXTS,
  validateAdjustmentInput,
  validateDecision,
  validateDisputeInput,
  validatePeriodInput,
  validatePlanInput,
  validateRevisionInput,
  validateRuleInput,
  validateShareInput,
} from "../../lib/index";
import type { RuleInput } from "../../lib/index";

const T = COMMISSION_TEXTS;
const F = T.fields;
const ID = "0193a3c4-7e21-7a3b-9c4d-00000000000a";

const rule = (input: Partial<RuleInput>) =>
  validateRuleInput(
    {
      name: "Kural",
      method: "percent",
      ratePpm: 100_000,
      ...input,
    } as RuleInput,
    T
  );

describe("rule checks", () => {
  test("a basis is the engine's short code", () => {
    expect(rule({ basis: "collected" }).value?.basis).toBe("collected");
    expect(Object.keys(rule({ basis: "x".repeat(41) }).fields)).toEqual([
      "basis",
    ]);
  });

  test("a valid rule comes back whole, with its defaults", () => {
    const { value, fields } = rule({ name: "  İşçilik  " });
    expect(fields).toEqual({});
    expect(value).toEqual({
      name: "İşçilik",
      basis: "",
      staffId: null,
      method: "percent",
      ratePpm: 100_000,
      amount: null,
      minParticipants: null,
      floorAmount: null,
      returnWindowDays: null,
      stageShares: [],
      scope: {},
      validFrom: null,
      validUntil: null,
      isActive: true,
      note: "",
    });
    expect(rule({ isActive: false, note: null as never }).value).toMatchObject({
      isActive: false,
      note: "",
    });
  });

  test("each method asks for its own measure", () => {
    const needs = (input: Partial<RuleInput>) => rule(input).fields;
    expect(needs({ ratePpm: null })).toEqual({
      ratePpm: "Bu yöntemde oran girilir.",
    });
    expect(needs({ amount: 5 })).toEqual({
      ratePpm: "Bu yöntemde oran girilir.",
    });
    expect(
      needs({ method: "hourly", ratePpm: undefined, amount: 100 })
    ).toEqual({});
    expect(needs({ method: "hourly" })).toEqual({
      amount: "Bu yöntemde tutar girilir.",
    });
    expect(needs({ method: "hourly", ratePpm: null, amount: null })).toEqual({
      amount: "Bu yöntemde tutar girilir.",
    });
    const stages = [{ stage: "wash", sharePpm: 1_000_000 }];
    expect(needs({ method: "stage_share", stageShares: stages })).toEqual({});
    expect(
      needs({
        method: "stage_share",
        ratePpm: null,
        amount: 100,
        stageShares: stages,
      })
    ).toEqual({});
    expect(
      needs({ method: "stage_share", amount: 100, stageShares: stages })
    ).toEqual({
      ratePpm: "Bu yöntemde oran ya da tutardan biri girilir.",
    });
    expect(needs({ method: "x" as never })).toMatchObject({
      method: F.invalidChoice,
    });
  });

  test("the participant floor, the stages and the numbers", () => {
    const participant = {
      method: "per_participant" as const,
      ratePpm: null,
      amount: 100,
    };
    expect(
      rule({ ...participant, minParticipants: 4, floorAmount: 500 }).fields
    ).toEqual({});
    expect(rule({ ...participant, minParticipants: 4 }).fields).toEqual({
      floorAmount: F.floorNeedsMinimum,
    });
    expect(rule({ ...participant, floorAmount: 500 }).fields).toEqual({
      floorAmount: F.floorNeedsMinimum,
    });
    expect(rule({ minParticipants: 4, floorAmount: 5 }).fields).toEqual({
      minParticipants: F.invalidChoice,
    });
    expect(rule({ floorAmount: 5 }).fields).toMatchObject({
      minParticipants: F.invalidChoice,
    });
    expect(
      rule({ ...participant, minParticipants: 0, floorAmount: 1 }).fields
    ).toMatchObject({
      minParticipants: "1 ile 10000 arasında bir tam sayı girin.",
    });
    expect(rule({ ratePpm: 1_000_001 }).fields).toEqual({
      ratePpm: F.invalidRate,
    });
    expect(rule({ ratePpm: 0.5 }).fields).toMatchObject({
      ratePpm: F.invalidRate,
    });
    expect(
      rule({ method: "hourly", ratePpm: null, amount: -1 }).fields
    ).toMatchObject({
      amount: "Tutar 0 ile 1000000000000 kuruş arasında bir tam sayı olmalı.",
    });
    const stage = { method: "stage_share" as const };
    expect(
      rule({
        ...stage,
        stageShares: [
          { stage: "a", sharePpm: 500_000 },
          { stage: "b", sharePpm: 400_000 },
        ],
      }).fields
    ).toEqual({ stageShares: F.stageSharesTotal });
    expect(
      rule({
        ...stage,
        stageShares: [
          { stage: "a", sharePpm: 500_000 },
          { stage: "a", sharePpm: 500_000 },
        ],
      }).fields
    ).toEqual({ stageShares: "Aynı değer iki kez girilmiş: a." });
    expect(
      rule({ ...stage, stageShares: [null as never] }).fields
    ).toMatchObject({
      "stageShares.0.stage": F.invalidCode,
      "stageShares.0.sharePpm": F.required,
    });
    expect(rule({ ...stage, stageShares: "x" as never }).fields).toMatchObject({
      stageShares: F.invalidChoice,
    });
    expect(
      rule({
        ...stage,
        stageShares: Array.from({ length: 21 }, (_, i) => ({
          stage: `s${String(i)}`,
          sharePpm: 1,
        })),
      }).fields
    ).toMatchObject({ stageShares: "En çok 20 satır girilebilir." });
    expect(
      rule({ stageShares: [{ stage: "a", sharePpm: 1_000_000 }] }).fields
    ).toEqual({ stageShares: F.invalidChoice });
    expect(rule({ returnWindowDays: 30, staffId: ID }).value).toMatchObject({
      returnWindowDays: 30,
      staffId: ID,
    });
    expect(rule({ staffId: "x" }).fields).toEqual({ staffId: F.invalidId });
  });

  test("the scope: attribute names and their values", () => {
    expect(
      rule({ scope: { sessionType: ["group", "private"], branch: ["piano"] } })
        .value.scope
    ).toEqual({
      sessionType: ["group", "private"],
      branch: ["piano"],
    });
    expect(rule({ scope: {} }).fields).toEqual({});
    expect(rule({ scope: null as never }).value.scope).toEqual({});
    const bad = [
      "x",
      { "1bad": ["a"] },
      { key: "a" },
      { key: [] },
      { key: Array.from({ length: 201 }, (_, i) => String(i)) },
      { key: [1] },
      { key: [""] },
      { key: ["x".repeat(81)] },
      Object.fromEntries(
        Array.from({ length: 11 }, (_, i) => [`k${String(i)}`, ["a"]])
      ),
    ];
    for (const scope of bad)
      expect(
        rule({ scope: scope as never }).fields,
        JSON.stringify(scope)
      ).toEqual({ scope: F.invalidScope });
  });

  test("texts, days and the input itself", () => {
    expect(rule({ name: "" }).fields).toEqual({ name: F.required });
    expect(rule({ name: 5 as never }).fields).toEqual({ name: F.required });
    expect(rule({ name: "x".repeat(121) }).fields).toEqual({
      name: "En çok 120 karakter olabilir.",
    });
    expect(
      rule({ validFrom: "2026-11-01", validUntil: "2026-10-01" }).fields
    ).toEqual({ validUntil: F.untilBeforeFrom });
    expect(rule({ validFrom: "2026-13-01" }).fields).toEqual({
      validFrom: F.invalidDay,
    });
    expect(rule({ validFrom: 5 as never }).fields).toEqual({
      validFrom: F.invalidDay,
    });
    expect(() => validateRuleInput(null as never, T)).toThrow(TypeError);
    expect(() => validateRuleInput([] as never, T)).toThrow(TypeError);
    expect(() => validateRuleInput("x" as never, T)).toThrow(TypeError);
  });
});

describe("plan and revision checks", () => {
  test("a plan takes its defaults", () => {
    expect(validatePlanInput({ name: "Bayi primi" }, T)).toEqual({
      value: {
        name: "Bayi primi",
        scope: "individual",
        scopeLabel: "",
        periodKind: "month",
        isActive: true,
        note: "",
      },
      fields: {},
    });
    expect(
      validatePlanInput(
        { name: "x", scope: "team", periodKind: "quarter", isActive: false },
        T
      ).value
    ).toMatchObject({
      scope: "team",
      periodKind: "quarter",
      isActive: false,
    });
    expect(
      validatePlanInput({ name: "x", scope: "all" as never }, T).fields
    ).toEqual({ scope: F.invalidChoice });
  });

  const revision = (input: Record<string, unknown>) =>
    validateRevisionInput(
      {
        planId: ID,
        validFrom: "2026-01-01",
        basis: "revenue",
        ratePpm: 50_000,
        ...input,
      } as never,
      T
    );

  test("a revision without tiers needs its rate, or its unit amount on a quantity basis", () => {
    const { value, fields } = revision({});
    expect(fields).toEqual({});
    expect(value).toEqual({
      planId: ID,
      validFrom: "2026-01-01",
      validUntil: null,
      basis: "revenue",
      accrual: "invoice",
      clawbackDays: null,
      leaverRule: "pay",
      overdueDays: null,
      overdueAction: null,
      tierMode: "whole",
      ratePpm: 50_000,
      unitAmount: null,
      approvalSteps: [],
      financeThresholdAmount: null,
      tiers: [],
      multipliers: [],
    });
    expect(revision({ ratePpm: null }).fields).toEqual({
      ratePpm: "Bu yöntemde oran girilir.",
    });
    expect(revision({ unitAmount: 5 }).fields).toEqual({
      ratePpm: "Bu yöntemde oran girilir.",
    });
    expect(
      revision({ basis: "quantity", ratePpm: null, unitAmount: 500 }).fields
    ).toEqual({});
    expect(revision({ basis: "quantity", unitAmount: 500 }).fields).toEqual({
      unitAmount: "Bu yöntemde tutar girilir.",
    });
    expect(
      revision({ planId: undefined, validFrom: undefined }).fields
    ).toEqual({ planId: F.required, validFrom: F.required });
    expect(
      revision({ planId: undefined, validFrom: undefined }).value
    ).toMatchObject({ planId: "", validFrom: "" });
    expect(
      revision({
        accrual: "collection",
        clawbackDays: 0,
        leaverRule: "forfeit",
        overdueDays: 60,
        overdueAction: "hold",
        tierMode: "excess",
        approvalSteps: ["sales", "hr"],
        financeThresholdAmount: 100_000,
        validUntil: "2026-12-31",
      }).fields
    ).toEqual({});
  });

  test("tiers start at 0 %, follow each other and only the last is open", () => {
    const tiers = [
      { fromPpm: 0, toPpm: 800_000, ratePpm: 20_000 },
      { fromPpm: 800_000, toPpm: null, ratePpm: 40_000 },
    ];
    expect(revision({ ratePpm: null, tiers }).fields).toEqual({});
    expect(revision({ ratePpm: null, tiers }).value.tiers).toEqual([
      { fromPpm: 0, toPpm: 800_000, ratePpm: 20_000, unitAmount: null },
      { fromPpm: 800_000, toPpm: null, ratePpm: 40_000, unitAmount: null },
    ]);
    const order = { tiers: F.tiersOrder };
    expect(
      revision({ ratePpm: null, tiers: [{ ...tiers[0], fromPpm: 1 }] }).fields
    ).toEqual(order);
    expect(revision({ ratePpm: null, tiers: [tiers[1]] }).fields).toEqual(
      order
    );
    expect(
      revision({
        ratePpm: null,
        tiers: [
          { fromPpm: 0, toPpm: null, ratePpm: 1 },
          { fromPpm: 5, toPpm: null, ratePpm: 1 },
        ],
      }).fields
    ).toEqual(order);
    expect(
      revision({
        ratePpm: null,
        tiers: [tiers[0], { fromPpm: 900_000, toPpm: null, ratePpm: 1 }],
      }).fields
    ).toEqual(order);
    expect(
      revision({ ratePpm: null, tiers: [{ fromPpm: 0, toPpm: 0, ratePpm: 1 }] })
        .fields
    ).toMatchObject({ "tiers.0.toPpm": F.invalidChoice });
    expect(
      revision({ ratePpm: null, tiers: [{ ...tiers[0] }, { ...tiers[0] }] })
        .fields
    ).toMatchObject({ tiers: "Aynı değer iki kez girilmiş: 0." });
    expect(revision({ ratePpm: null, tiers: [null] }).fields).toMatchObject({
      "tiers.0.fromPpm": F.required,
      "tiers.0.ratePpm": "Bu yöntemde oran girilir.",
    });
    // With tiers the tiers' rates apply; the revision's own rate is kept but not used.
    expect(revision({ tiers: [{ fromPpm: 0, ratePpm: 1 }] }).fields).toEqual(
      {}
    );
  });

  test("multipliers, the overdue rule and the approval steps", () => {
    const multipliers = [
      {
        productGroup: "Boya",
        multiplierPpm: 1_500_000,
        validFrom: "2026-01-01",
        validUntil: "2026-06-30",
      },
      {
        productGroup: "Boya",
        multiplierPpm: 1_200_000,
        validFrom: "2026-07-01",
      },
    ];
    expect(revision({ multipliers }).fields).toEqual({});
    expect(revision({ multipliers }).value.multipliers[1]).toEqual({
      productGroup: "Boya",
      multiplierPpm: 1_200_000,
      validFrom: "2026-07-01",
      validUntil: null,
    });
    expect(
      revision({ multipliers: [multipliers[0], multipliers[0]] }).fields
    ).toEqual({
      multipliers: "Aynı değer iki kez girilmiş: Boya 2026-01-01.",
    });
    expect(revision({ multipliers: [null] }).fields).toEqual({
      "multipliers.0.productGroup": F.required,
      "multipliers.0.multiplierPpm": F.required,
    });
    expect(
      revision({ multipliers: [{ productGroup: "x", multiplierPpm: 0 }] })
        .fields
    ).toEqual({
      "multipliers.0.multiplierPpm": F.invalidMultiplier,
    });
    expect(
      revision({
        multipliers: [
          { productGroup: "x", multiplierPpm: 1 },
          { productGroup: "x", multiplierPpm: 1 },
        ],
      }).fields
    ).toEqual({
      multipliers: "Aynı değer iki kez girilmiş: x .",
    });
    expect(revision({ overdueDays: 30 }).fields).toEqual({
      overdueAction: F.overdueAction,
    });
    expect(revision({ overdueAction: "later" }).fields).toEqual({
      overdueAction: F.invalidChoice,
    });
    expect(revision({ overdueAction: "hold" }).value.overdueAction).toBe(
      "hold"
    );
    expect(revision({ approvalSteps: ["sales", "sales"] }).fields).toEqual({
      approvalSteps: "Aynı değer iki kez girilmiş: sales.",
    });
    expect(revision({ approvalSteps: ["bad step"] }).fields).toEqual({
      "approvalSteps.0": F.invalidCode,
    });
    expect(revision({ clawbackDays: -1 }).fields).toEqual({
      clawbackDays: "1 ile 3650 arasında bir tam sayı girin.",
    });
  });
});

describe("share, period, adjustment and dispute checks", () => {
  test("a share is a customer's or a sales line's, never both", () => {
    const share = (input: Record<string, unknown>) =>
      validateShareInput(
        { staffId: ID, sharePpm: 500_000, ...input } as never,
        T
      );
    expect(share({ customerId: ID })).toEqual({
      value: {
        customerId: ID,
        sourceType: null,
        sourceId: null,
        staffId: ID,
        sharePpm: 500_000,
        validFrom: null,
        validUntil: null,
      },
      fields: {},
    });
    expect(
      share({ sourceType: "paket_satisprim.line", sourceId: "l1" }).fields
    ).toEqual({});
    expect(share({}).fields).toEqual({ customerId: F.shareTarget });
    expect(
      share({ customerId: ID, sourceType: "a.b", sourceId: "l1" }).fields
    ).toEqual({ customerId: F.shareTarget });
    expect(share({ sourceType: "a.b" }).fields).toMatchObject({
      sourceId: F.sourcePair,
    });
    for (const [type, id] of [
      ["Bad", "l1"],
      [5, "l1"],
      ["a.b", 5],
      ["a.b", ""],
      ["a.b", "x".repeat(65)],
    ])
      expect(share({ sourceType: type, sourceId: id }).fields).toMatchObject({
        sourceId: F.sourcePair,
      });
    expect(
      share({ customerId: ID, staffId: undefined, sharePpm: undefined }).fields
    ).toEqual({
      staffId: F.required,
      sharePpm: F.required,
    });
    expect(share({ customerId: ID, staffId: undefined }).value.staffId).toBe(
      ""
    );
  });

  test("a period: its days, kind and steps", () => {
    expect(
      validatePeriodInput({ startsOn: "2026-11-01", endsOn: "2026-11-30" }, T)
    ).toEqual({
      value: {
        planId: null,
        kind: "month",
        label: "",
        startsOn: "2026-11-01",
        endsOn: "2026-11-30",
        approvalSteps: null,
      },
      fields: {},
    });
    expect(
      validatePeriodInput(
        {
          startsOn: "2026-11-01",
          endsOn: "2026-11-01",
          kind: "day",
          approvalSteps: ["hr"],
          planId: ID,
        },
        T
      ).value
    ).toMatchObject({ kind: "day", approvalSteps: ["hr"], planId: ID });
    expect(validatePeriodInput({} as never, T).fields).toEqual({
      startsOn: F.required,
      endsOn: F.required,
    });
    expect(validatePeriodInput({} as never, T).value).toMatchObject({
      startsOn: "",
      endsOn: "",
    });
  });

  test("an adjustment is a non-zero amount with its reason", () => {
    const adjustment = (input: Record<string, unknown>) =>
      validateAdjustmentInput(
        {
          periodId: ID,
          staffId: ID,
          amount: -60_000,
          reason: "Düzeltme",
          ...input,
        } as never,
        T
      );
    expect(adjustment({})).toEqual({
      value: {
        periodId: ID,
        staffId: ID,
        amount: -60_000,
        reason: "Düzeltme",
        correctsPeriodId: null,
      },
      fields: {},
    });
    expect(adjustment({ amount: 0 }).fields).toEqual({
      amount: F.invalidSignedAmount,
    });
    expect(adjustment({ amount: 1.5 }).fields).toEqual({
      amount: F.invalidSignedAmount,
    });
    expect(
      adjustment({
        amount: undefined,
        periodId: undefined,
        staffId: undefined,
        reason: "",
      }).fields
    ).toEqual({
      amount: F.required,
      periodId: F.required,
      staffId: F.required,
      reason: F.required,
    });
    expect(
      adjustment({ amount: undefined, periodId: undefined, staffId: undefined })
        .value
    ).toMatchObject({ amount: 0, periodId: "", staffId: "" });
  });

  test("a dispute and a decision", () => {
    expect(validateDisputeInput({ lineId: ID, reason: "Eksik" }, T)).toEqual({
      value: { lineId: ID, reason: "Eksik", attachmentId: null },
      fields: {},
    });
    expect(validateDisputeInput({} as never, T)).toEqual({
      value: { lineId: "", reason: "", attachmentId: null },
      fields: { lineId: F.required, reason: F.required },
    });
    expect(validateDecision({ accept: false, note: "Uygun değil" }, T)).toEqual(
      {
        value: {
          accept: false,
          note: "Uygun değil",
          correctionAmount: null,
          targetPeriodId: null,
        },
        fields: {},
      }
    );
    expect(
      validateDecision(
        { accept: true, correctionAmount: 5_000, targetPeriodId: ID },
        T
      ).value
    ).toEqual({
      accept: true,
      note: "",
      correctionAmount: 5_000,
      targetPeriodId: ID,
    });
    expect(validateDecision({ accept: true }, T).fields).toEqual({
      correctionAmount: F.required,
      targetPeriodId: F.required,
    });
    expect(
      validateDecision(
        { accept: true, correctionAmount: 0, targetPeriodId: ID },
        T
      ).fields
    ).toEqual({
      correctionAmount: F.invalidSignedAmount,
    });
  });
});
