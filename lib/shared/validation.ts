import { fillText } from "@handijitcom/app-kit";
import { isCalendarDate, isId } from "@handijitcom/data";
import { toDecimalText } from "@handijitcom/decimal";

import type {
  AdjustmentInput,
  DisputeDecision,
  DisputeInput,
  MultiplierInput,
  PeriodInput,
  PlanInput,
  PlanRevisionInput,
  RuleInput,
  ShareInput,
  StageShare,
  TierInput,
} from "../types/model";
import {
  ACCRUALS,
  CODE_PATTERN,
  LEAVER_RULES,
  LIMITS,
  OVERDUE_ACTIONS,
  PERIOD_KINDS,
  PLAN_BASES,
  PLAN_SCOPES,
  PPM_WHOLE,
  RECORD_TYPE_PATTERN,
  RULE_METHODS,
  SCOPE_KEY_PATTERN,
  TIER_MODES,
} from "./constants";
import type { FieldErrors } from "./errors";
import type { CommissionTexts } from "./texts";

// The checks of every input, as field errors in the user's words: a form shows them under its
// fields and the service refuses with them (`INVALID_INPUT`). Pure: no database, no clock. An
// input that is not an object at all is a programmer's mistake (`TypeError`).

/** Throws `TypeError` unless the input is an object. */
const assertObject = (value: unknown, caller: string): void => {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new TypeError(`${caller}: expected an object`);
};

const isInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value);

/** The field errors of one form and the readers that fill them. */
const createForm = (texts: CommissionTexts) => {
  const t = texts.fields;
  const fields: FieldErrors = {};
  const set = (field: string, message: string): void => {
    fields[field] ??= message;
  };

  /** A text, trimmed; blank refused when `required`. */
  const text = (
    field: string,
    value: unknown,
    max: number,
    required = false
  ): string => {
    if (value !== undefined && value !== null && typeof value !== "string") {
      set(field, t.required);
      return "";
    }
    const trimmed = (value ?? "").trim();
    if (required && trimmed === "") set(field, t.required);
    else if (trimmed.length > max) set(field, fillText(t.tooLong, { max }));
    return trimmed;
  };

  /** An id, or null when left out and not `required`. */
  const id = (
    field: string,
    value: unknown,
    required = false
  ): string | null => {
    if (value === undefined || value === null) {
      if (required) set(field, t.required);
      return null;
    }
    if (typeof value !== "string" || !isId(value)) {
      set(field, t.invalidId);
      return null;
    }
    return value;
  };

  /** A calendar day, or null when left out and not `required`. */
  const day = (
    field: string,
    value: unknown,
    required = false
  ): string | null => {
    if (value === undefined || value === null) {
      if (required) set(field, t.required);
      return null;
    }
    if (typeof value !== "string" || !isCalendarDate(value)) {
      set(field, t.invalidDay);
      return null;
    }
    return value;
  };

  /** A span's two days, the end not before the start. */
  const span = (
    from: [string, unknown, boolean?],
    until: [string, unknown, boolean?]
  ): [string | null, string | null] => {
    const start = day(...from);
    const end = day(...until);
    if (start !== null && end !== null && end < start)
      set(until[0], t.untilBeforeFrom);
    return [start, end];
  };

  /** One of a list; `fallback` when left out. */
  const choice = <T extends string>(
    field: string,
    value: unknown,
    list: readonly T[],
    fallback?: T
  ): T => {
    if (value === undefined && fallback !== undefined) return fallback;
    if (!list.includes(value as T)) set(field, t.invalidChoice);
    return value as T;
  };

  /** A whole number in a range, or null when left out and not `required`. */
  const integer = (
    field: string,
    value: unknown,
    min: number,
    max: number,
    message: string,
    required = false
  ): number | null => {
    if (value === undefined || value === null) {
      if (required) set(field, t.required);
      return null;
    }
    if (!isInteger(value) || value < min || value > max) {
      set(field, message);
      return null;
    }
    return value;
  };

  const amount = (field: string, value: unknown, required = false) =>
    integer(
      field,
      value,
      0,
      LIMITS.amount,
      fillText(t.invalidAmount, { max: LIMITS.amount }),
      required
    );
  const rate = (field: string, value: unknown, required = false) =>
    integer(field, value, 1, PPM_WHOLE, t.invalidRate, required);
  const count = (field: string, value: unknown, max: number) =>
    integer(field, value, 1, max, fillText(t.invalidCount, { max }));

  /** A code (a stage, an approval step, a pay code). */
  const code = (field: string, value: unknown): string => {
    if (typeof value !== "string" || !CODE_PATTERN.test(value)) {
      set(field, t.invalidCode);
      return "";
    }
    return value;
  };

  /** A list of at most `max` items, read one by one; refuses a value twice. */
  const list = <T>(
    field: string,
    value: unknown,
    max: number,
    read: (item: unknown, at: string) => T,
    keyOf: (item: T) => string
  ): T[] => {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value)) {
      set(field, t.invalidChoice);
      return [];
    }
    if (value.length > max) set(field, fillText(t.tooMany, { max }));
    const items = value.map((item, index) =>
      read(item, `${field}.${String(index)}`)
    );
    const seen = new Set<string>();
    for (const item of items) {
      const key = keyOf(item);
      if (seen.has(key)) set(field, fillText(t.duplicate, { value: key }));
      seen.add(key);
    }
    return items;
  };

  /** A polymorphic source pair: both or neither. */
  const source = (
    field: string,
    type: unknown,
    sourceId: unknown
  ): [string | null, string | null] => {
    const hasType = type !== undefined && type !== null;
    const hasId = sourceId !== undefined && sourceId !== null;
    if (hasType !== hasId) {
      set(field, t.sourcePair);
      return [null, null];
    }
    if (!hasType) return [null, null];
    if (
      typeof type !== "string" ||
      !RECORD_TYPE_PATTERN.test(type) ||
      typeof sourceId !== "string" ||
      sourceId === "" ||
      sourceId.length > 64
    ) {
      set(field, t.sourcePair);
      return [null, null];
    }
    return [type, sourceId];
  };

  return {
    t,
    fields,
    set,
    text,
    id,
    day,
    span,
    choice,
    integer,
    amount,
    rate,
    count,
    code,
    list,
    source,
  };
};

type Checked<T> = { value: T; fields: FieldErrors };

/** A rule as checked: every field present. */
type CheckedRule = {
  name: string;
  staffId: string | null;
  method: RuleInput["method"];
  basis: string;
  ratePpm: number | null;
  amount: number | null;
  minParticipants: number | null;
  floorAmount: number | null;
  returnWindowDays: number | null;
  stageShares: StageShare[];
  scope: Record<string, string[]>;
  validFrom: string | null;
  validUntil: string | null;
  isActive: boolean;
  note: string;
};

/** Checks a rule: the measure its method needs, its scope, its stages and its dates. */
const validateRuleInput = (
  input: RuleInput,
  texts: CommissionTexts
): Checked<CheckedRule> => {
  assertObject(input, "validateRuleInput");
  const f = createForm(texts);
  const method = f.choice("method", input.method, RULE_METHODS);
  const ratePpm = f.rate("ratePpm", input.ratePpm);
  const amount = f.amount("amount", input.amount);
  const minParticipants = f.count(
    "minParticipants",
    input.minParticipants,
    LIMITS.participants
  );
  const floorAmount = f.amount("floorAmount", input.floorAmount);
  // What each method needs: a rate, an amount, or one of them (a stage share).
  const needs =
    method === "percent"
      ? "rate"
      : method === "stage_share"
        ? "rateOrAmount"
        : "amount";
  const hasRate = input.ratePpm !== undefined && input.ratePpm !== null;
  const hasAmount = input.amount !== undefined && input.amount !== null;
  const fits =
    needs === "rate"
      ? hasRate && !hasAmount
      : needs === "amount"
        ? hasAmount && !hasRate
        : hasRate !== hasAmount;
  if (!fits)
    f.set(
      needs === "amount" ? "amount" : "ratePpm",
      fillText(f.t.rateOrAmount, { needed: texts.needed[needs] })
    );
  if (method !== "per_participant" && (minParticipants ?? floorAmount) !== null)
    f.set("minParticipants", f.t.invalidChoice);
  if ((minParticipants === null) !== (floorAmount === null))
    f.set("floorAmount", f.t.floorNeedsMinimum);
  const stageShares = f.list(
    "stageShares",
    input.stageShares,
    LIMITS.stages,
    (item, at) => {
      const share = (item ?? {}) as Partial<StageShare>;
      return {
        stage: f.code(`${at}.stage`, share.stage),
        sharePpm: f.rate(`${at}.sharePpm`, share.sharePpm, true) ?? 0,
      };
    },
    (share) => share.stage
  );
  if (method === "stage_share") {
    if (
      stageShares.reduce((sum, share) => sum + share.sharePpm, 0) !== PPM_WHOLE
    )
      f.set("stageShares", f.t.stageSharesTotal);
  } else if (stageShares.length > 0) f.set("stageShares", f.t.invalidChoice);
  const scope: Record<string, string[]> = {};
  if (input.scope !== undefined && input.scope !== null) {
    const entries =
      typeof input.scope === "object" ? Object.entries(input.scope) : [];
    const fine =
      entries.length > 0 &&
      entries.length <= LIMITS.scopeKeys &&
      entries.every(
        ([key, values]) =>
          SCOPE_KEY_PATTERN.test(key) &&
          Array.isArray(values) &&
          values.length > 0 &&
          values.length <= LIMITS.scopeValues &&
          values.every(
            (value) =>
              typeof value === "string" &&
              value !== "" &&
              value.length <= LIMITS.label
          )
      );
    if (fine) for (const [key, values] of entries) scope[key] = [...values];
    else if (entries.length > 0 || typeof input.scope !== "object")
      f.set("scope", f.t.invalidScope);
  }
  const [validFrom, validUntil] = f.span(
    ["validFrom", input.validFrom],
    ["validUntil", input.validUntil]
  );
  const value: CheckedRule = {
    name: f.text("name", input.name, LIMITS.name, true),
    staffId: f.id("staffId", input.staffId),
    method,
    basis:
      (input.basis ?? "") === "" ? "" : f.code("basis", input.basis as string),
    ratePpm,
    amount,
    minParticipants,
    floorAmount,
    returnWindowDays: f.count(
      "returnWindowDays",
      input.returnWindowDays,
      LIMITS.days
    ),
    stageShares,
    scope,
    validFrom,
    validUntil,
    isActive: input.isActive !== false,
    note: f.text("note", input.note, LIMITS.note),
  };
  return { value, fields: f.fields };
};

type CheckedPlan = {
  name: string;
  scope: NonNullable<PlanInput["scope"]>;
  scopeLabel: string;
  periodKind: NonNullable<PlanInput["periodKind"]>;
  isActive: boolean;
  note: string;
};

const validatePlanInput = (
  input: PlanInput,
  texts: CommissionTexts
): Checked<CheckedPlan> => {
  assertObject(input, "validatePlanInput");
  const f = createForm(texts);
  const value: CheckedPlan = {
    name: f.text("name", input.name, LIMITS.name, true),
    scope: f.choice("scope", input.scope, PLAN_SCOPES, "individual"),
    scopeLabel: f.text("scopeLabel", input.scopeLabel, LIMITS.label),
    periodKind: f.choice("periodKind", input.periodKind, PERIOD_KINDS, "month"),
    isActive: input.isActive !== false,
    note: f.text("note", input.note, LIMITS.note),
  };
  return { value, fields: f.fields };
};

type CheckedTier = {
  fromPpm: number;
  toPpm: number | null;
  ratePpm: number | null;
  unitAmount: number | null;
};

type CheckedMultiplier = {
  productGroup: string;
  multiplierPpm: number;
  validFrom: string | null;
  validUntil: string | null;
};

type CheckedRevision = {
  planId: string;
  validFrom: string;
  validUntil: string | null;
  basis: PlanRevisionInput["basis"];
  accrual: NonNullable<PlanRevisionInput["accrual"]>;
  clawbackDays: number | null;
  leaverRule: NonNullable<PlanRevisionInput["leaverRule"]>;
  overdueDays: number | null;
  overdueAction: (typeof OVERDUE_ACTIONS)[number] | null;
  tierMode: NonNullable<PlanRevisionInput["tierMode"]>;
  ratePpm: number | null;
  unitAmount: number | null;
  approvalSteps: string[];
  financeThresholdAmount: number | null;
  tiers: CheckedTier[];
  multipliers: CheckedMultiplier[];
};

/**
 * Checks a plan revision: the rate or unit amount its basis needs (on the revision without
 * tiers, on every tier with them), tiers from 0 % with no gap or overlap, one multiplier per
 * product group and day, and the overdue rule's two halves together.
 */
const validateRevisionInput = (
  input: PlanRevisionInput,
  texts: CommissionTexts
): Checked<CheckedRevision> => {
  assertObject(input, "validateRevisionInput");
  const f = createForm(texts);
  const basis = f.choice("basis", input.basis, PLAN_BASES);
  const quantity = basis === "quantity";
  /** The rate (amount bases) or unit amount (quantity) of a revision or a tier, alone. */
  const terms = (
    at: string,
    item: { ratePpm?: number | null; unitAmount?: number | null },
    required: boolean
  ): { ratePpm: number | null; unitAmount: number | null } => {
    const ratePpm = f.rate(`${at}ratePpm`, item.ratePpm);
    const unitAmount = f.amount(`${at}unitAmount`, item.unitAmount);
    const wanted = quantity ? unitAmount : ratePpm;
    const other = quantity ? ratePpm : unitAmount;
    if ((required && wanted === null) || other !== null)
      f.set(
        `${at}${quantity ? "unitAmount" : "ratePpm"}`,
        fillText(f.t.rateOrAmount, {
          needed: texts.needed[quantity ? "amount" : "rate"],
        })
      );
    return { ratePpm, unitAmount };
  };
  const tiers = f.list(
    "tiers",
    input.tiers,
    LIMITS.tiers,
    (item, at) => {
      const tier = (item ?? {}) as Partial<TierInput>;
      return {
        fromPpm:
          f.integer(
            `${at}.fromPpm`,
            tier.fromPpm,
            0,
            LIMITS.achievementPpm,
            f.t.invalidChoice,
            true
          ) ?? 0,
        toPpm: f.integer(
          `${at}.toPpm`,
          tier.toPpm,
          1,
          LIMITS.achievementPpm,
          f.t.invalidChoice
        ),
        ...terms(`${at}.`, tier, true),
      };
    },
    (tier) => String(tier.fromPpm)
  );
  const ordered = tiers.every(
    (tier, index) =>
      tier.fromPpm === (index === 0 ? 0 : tiers[index - 1]?.toPpm) &&
      (tier.toPpm === null
        ? index === tiers.length - 1
        : tier.toPpm > tier.fromPpm)
  );
  if (!ordered) f.set("tiers", f.t.tiersOrder);
  const own = terms("", input, tiers.length === 0);
  const multipliers = f.list(
    "multipliers",
    input.multipliers,
    LIMITS.multipliers,
    (item, at) => {
      const multiplier = (item ?? {}) as Partial<MultiplierInput>;
      const [validFrom, validUntil] = f.span(
        [`${at}.validFrom`, multiplier.validFrom],
        [`${at}.validUntil`, multiplier.validUntil]
      );
      return {
        productGroup: f.text(
          `${at}.productGroup`,
          multiplier.productGroup,
          LIMITS.label,
          true
        ),
        multiplierPpm:
          f.integer(
            `${at}.multiplierPpm`,
            multiplier.multiplierPpm,
            1,
            LIMITS.multiplierPpm,
            f.t.invalidMultiplier,
            true
          ) ?? 0,
        validFrom,
        validUntil,
      };
    },
    (item) => `${item.productGroup} ${item.validFrom ?? ""}`
  );
  const overdueDays = f.count("overdueDays", input.overdueDays, LIMITS.days);
  const overdueAction =
    input.overdueAction === undefined || input.overdueAction === null
      ? null
      : f.choice("overdueAction", input.overdueAction, OVERDUE_ACTIONS);
  if (overdueDays !== null && overdueAction === null)
    f.set("overdueAction", f.t.overdueAction);
  const [validFrom, validUntil] = f.span(
    ["validFrom", input.validFrom, true],
    ["validUntil", input.validUntil]
  );
  const value: CheckedRevision = {
    planId: f.id("planId", input.planId, true) ?? "",
    validFrom: validFrom ?? "",
    validUntil,
    basis,
    accrual: f.choice("accrual", input.accrual, ACCRUALS, "invoice"),
    clawbackDays: f.integer(
      "clawbackDays",
      input.clawbackDays,
      0,
      LIMITS.days,
      fillText(f.t.invalidCount, { max: LIMITS.days })
    ),
    leaverRule: f.choice("leaverRule", input.leaverRule, LEAVER_RULES, "pay"),
    overdueDays,
    overdueAction,
    tierMode: f.choice("tierMode", input.tierMode, TIER_MODES, "whole"),
    ...own,
    approvalSteps: f.list(
      "approvalSteps",
      input.approvalSteps,
      LIMITS.approvalSteps,
      (item, at) => f.code(at, item),
      (step) => step
    ),
    financeThresholdAmount: f.amount(
      "financeThresholdAmount",
      input.financeThresholdAmount
    ),
    tiers,
    multipliers,
  };
  return { value, fields: f.fields };
};

type CheckedShare = {
  customerId: string | null;
  sourceType: string | null;
  sourceId: string | null;
  staffId: string;
  sharePpm: number;
  validFrom: string | null;
  validUntil: string | null;
};

/** Checks a share: a customer's or one sales line's, never both. */
const validateShareInput = (
  input: ShareInput,
  texts: CommissionTexts
): Checked<CheckedShare> => {
  assertObject(input, "validateShareInput");
  const f = createForm(texts);
  const customerId = f.id("customerId", input.customerId);
  const [sourceType, sourceId] = f.source(
    "sourceId",
    input.sourceType,
    input.sourceId
  );
  if ((customerId === null) === (sourceId === null))
    f.set("customerId", f.t.shareTarget);
  const [validFrom, validUntil] = f.span(
    ["validFrom", input.validFrom],
    ["validUntil", input.validUntil]
  );
  const value: CheckedShare = {
    customerId,
    sourceType,
    sourceId,
    staffId: f.id("staffId", input.staffId, true) ?? "",
    sharePpm: f.rate("sharePpm", input.sharePpm, true) ?? 0,
    validFrom,
    validUntil,
  };
  return { value, fields: f.fields };
};

/** A share's part and days, for the total of a customer's or a line's shares. */
type ShareSpan = Pick<CheckedShare, "sharePpm" | "validFrom" | "validUntil">;

/** The first and last day of a span, open ends as the earliest and latest. */
const FIRST_DAY = "0000-01-01";
const LAST_DAY = "9999-12-31";

/**
 * Checks that a share and the other shares of the same customer (or the same sales line) add up
 * to at most 100 % on every day of its span: the field error under `sharePpm` names the highest
 * day's total. A day's total peaks where a share starts, so only those days are tried.
 */
const validateShareTotal = (
  share: ShareSpan,
  others: readonly ShareSpan[],
  texts: CommissionTexts
): FieldErrors => {
  const span = (item: ShareSpan) => ({
    from: item.validFrom ?? FIRST_DAY,
    until: item.validUntil ?? LAST_DAY,
    ppm: item.sharePpm,
  });
  const own = span(share);
  const rest = others.map(span);
  let highest = 0;
  for (const day of [own.from, ...rest.map((item) => item.from)]) {
    if (day < own.from || day > own.until) continue;
    const sum = rest
      .filter((item) => item.from <= day && item.until >= day)
      .reduce((total, item) => total + item.ppm, own.ppm);
    highest = Math.max(highest, sum);
  }
  return highest > PPM_WHOLE
    ? {
        sharePpm: fillText(texts.fields.sharesOverWhole, {
          total: toDecimalText(highest, 4).replace(".", ","),
        }),
      }
    : {};
};

type CheckedPeriod = {
  planId: string | null;
  kind: NonNullable<PeriodInput["kind"]>;
  label: string;
  startsOn: string;
  endsOn: string;
  approvalSteps: string[] | null;
};

const validatePeriodInput = (
  input: PeriodInput,
  texts: CommissionTexts
): Checked<CheckedPeriod> => {
  assertObject(input, "validatePeriodInput");
  const f = createForm(texts);
  const [startsOn, endsOn] = f.span(
    ["startsOn", input.startsOn, true],
    ["endsOn", input.endsOn, true]
  );
  const value: CheckedPeriod = {
    planId: f.id("planId", input.planId),
    kind: f.choice("kind", input.kind, PERIOD_KINDS, "month"),
    label: f.text("label", input.label, LIMITS.label),
    startsOn: startsOn ?? "",
    endsOn: endsOn ?? "",
    approvalSteps:
      input.approvalSteps === undefined
        ? null
        : f.list(
            "approvalSteps",
            input.approvalSteps,
            LIMITS.approvalSteps,
            (item, at) => f.code(at, item),
            (step) => step
          ),
  };
  return { value, fields: f.fields };
};

/** Checks a hand-written difference: a non-zero amount and its reason. */
const validateAdjustmentInput = (
  input: AdjustmentInput,
  texts: CommissionTexts
): Checked<Required<AdjustmentInput>> => {
  assertObject(input, "validateAdjustmentInput");
  const f = createForm(texts);
  const amount = f.integer(
    "amount",
    input.amount,
    -LIMITS.amount,
    LIMITS.amount,
    f.t.invalidSignedAmount,
    true
  );
  if (amount === 0) f.set("amount", f.t.invalidSignedAmount);
  const value = {
    periodId: f.id("periodId", input.periodId, true) ?? "",
    staffId: f.id("staffId", input.staffId, true) ?? "",
    amount: amount ?? 0,
    reason: f.text("reason", input.reason, LIMITS.reason, true),
    correctsPeriodId: f.id("correctsPeriodId", input.correctsPeriodId),
  };
  return { value, fields: f.fields };
};

const validateDisputeInput = (
  input: DisputeInput,
  texts: CommissionTexts
): Checked<{ lineId: string; reason: string; attachmentId: string | null }> => {
  assertObject(input, "validateDisputeInput");
  const f = createForm(texts);
  const value = {
    lineId: f.id("lineId", input.lineId, true) ?? "",
    reason: f.text("reason", input.reason, LIMITS.reason, true),
    attachmentId: f.id("attachmentId", input.attachmentId),
  };
  return { value, fields: f.fields };
};

/** Checks a decision: an acceptance names its correction and the period it goes to. */
const validateDecision = (
  input: DisputeDecision,
  texts: CommissionTexts
): Checked<{
  accept: boolean;
  note: string;
  correctionAmount: number | null;
  targetPeriodId: string | null;
}> => {
  assertObject(input, "validateDecision");
  const f = createForm(texts);
  const accept = input.accept === true;
  const correctionAmount = f.integer(
    "correctionAmount",
    input.correctionAmount,
    -LIMITS.amount,
    LIMITS.amount,
    f.t.invalidSignedAmount,
    accept
  );
  if (correctionAmount === 0)
    f.set("correctionAmount", f.t.invalidSignedAmount);
  const value = {
    accept,
    note: f.text("note", input.note, LIMITS.note),
    correctionAmount: accept ? correctionAmount : null,
    targetPeriodId: accept
      ? f.id("targetPeriodId", input.targetPeriodId, true)
      : null,
  };
  return { value, fields: f.fields };
};

export {
  assertObject,
  validateAdjustmentInput,
  validateDecision,
  validateDisputeInput,
  validatePeriodInput,
  validatePlanInput,
  validateRevisionInput,
  validateRuleInput,
  validateShareInput,
  validateShareTotal,
};
export type {
  CheckedMultiplier,
  CheckedPeriod,
  CheckedPlan,
  CheckedRevision,
  CheckedRule,
  CheckedShare,
  CheckedTier,
  ShareSpan,
};
