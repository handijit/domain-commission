import { compareTr } from "@handijitcom/tr";

import {
  validatePlanInput,
  validateRevisionInput,
} from "@handijitcom/domain-commission";
import type {
  Multiplier,
  MultiplierId,
  Plan,
  PlanApi,
  PlanId,
  PlanRevision,
  PlanRevisionId,
  Tier,
  TierId,
} from "@handijitcom/domain-commission";

import { parse } from "./context";
import type { Context } from "./context";

type PlanRow = {
  id: string;
  version: number;
  created_at: string;
  updated_at: string;
  name: string;
  scope: Plan["scope"];
  scope_label: string;
  period_kind: Plan["periodKind"];
  is_active: number;
  note: string;
  parts_changes: number;
};

type RevisionRow = {
  id: string;
  version: number;
  created_at: string;
  updated_at: string;
  plan_id: string;
  revision_no: number;
  valid_from: string;
  valid_until: string | null;
  basis: PlanRevision["basis"];
  accrual: PlanRevision["accrual"];
  clawback_days: number | null;
  leaver_rule: PlanRevision["leaverRule"];
  overdue_days: number | null;
  overdue_action: PlanRevision["overdueAction"];
  tier_mode: PlanRevision["tierMode"];
  rate_ppm: number | null;
  unit_amount: number | null;
  approval_steps: string;
  finance_threshold_amount: number | null;
};

type TierRow = {
  id: string;
  from_ppm: number;
  to_ppm: number | null;
  rate_ppm: number | null;
  unit_amount: number | null;
};

type MultiplierRow = {
  id: string;
  product_group: string;
  multiplier_ppm: number;
  valid_from: string | null;
  valid_until: string | null;
};

const toPlan = (row: PlanRow): Plan => ({
  id: row.id as PlanId,
  version: row.version,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  name: row.name,
  scope: row.scope,
  scopeLabel: row.scope_label,
  periodKind: row.period_kind,
  isActive: row.is_active === 1,
  note: row.note,
});

type PlansPart = PlanApi & {
  /** A live plan, or `PLAN_NOT_FOUND`. */
  plan: (id: unknown) => Plan;
};

const createPlans = (x: Context): PlansPart => {
  const toRevision = (row: RevisionRow): PlanRevision => ({
    id: row.id as PlanRevisionId,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    planId: row.plan_id as PlanId,
    revisionNo: row.revision_no,
    validFrom: row.valid_from,
    validUntil: row.valid_until,
    basis: row.basis,
    accrual: row.accrual,
    clawbackDays: row.clawback_days,
    leaverRule: row.leaver_rule,
    overdueDays: row.overdue_days,
    overdueAction: row.overdue_action,
    tierMode: row.tier_mode,
    ratePpm: row.rate_ppm,
    unitAmount: row.unit_amount,
    approvalSteps: parse<string[]>(row.approval_steps),
    financeThresholdAmount: row.finance_threshold_amount,
    tiers: x
      .all<TierRow>(
        "SELECT * FROM commission_tier WHERE revision_id = ? AND deleted_at IS NULL ORDER BY from_ppm",
        row.id
      )
      .map((tier): Tier => ({
        id: tier.id as TierId,
        fromPpm: tier.from_ppm,
        toPpm: tier.to_ppm,
        ratePpm: tier.rate_ppm,
        unitAmount: tier.unit_amount,
      })),
    multipliers: x
      .all<MultiplierRow>(
        "SELECT * FROM commission_multiplier WHERE revision_id = ? AND deleted_at IS NULL ORDER BY product_group, valid_from",
        row.id
      )
      .map((item): Multiplier => ({
        id: item.id as MultiplierId,
        productGroup: item.product_group,
        multiplierPpm: item.multiplier_ppm,
        validFrom: item.valid_from,
        validUntil: item.valid_until,
      })),
  });

  const plan: PlansPart["plan"] = (id) =>
    toPlan(x.row<PlanRow>("commission_plan", id, "planNotFound"));

  const save: PlanApi["save"] = (input) => {
    const { value, fields } = validatePlanInput(input, x.texts);
    x.invalid(fields);
    const values = {
      name: value.name,
      scope: value.scope,
      scope_label: value.scopeLabel,
      period_kind: value.periodKind,
      is_active: value.isActive,
      note: value.note,
    };
    return x.tx(() => {
      if (input.id === undefined)
        return toPlan(x.stores.plan.insert(values) as PlanRow);
      plan(input.id);
      return toPlan(
        x.stores.plan.update(
          input.id,
          input.version as number,
          values
        ) as PlanRow
      );
    });
  };

  const revisions = (planId: string): PlanRevision[] =>
    x
      .all<RevisionRow>(
        "SELECT * FROM commission_plan_revision WHERE plan_id = ? AND deleted_at IS NULL ORDER BY revision_no DESC",
        planId
      )
      .map(toRevision);

  const get: PlanApi["get"] = (id) => {
    const row = x.get<PlanRow>(
      "SELECT * FROM commission_plan WHERE id = ? AND deleted_at IS NULL",
      id
    );
    return row === undefined
      ? null
      : { ...toPlan(row), revisions: revisions(row.id) };
  };

  const list: PlanApi["list"] = () =>
    x
      .all<PlanRow>("SELECT * FROM commission_plan WHERE deleted_at IS NULL")
      .map(toPlan)
      .sort((a, b) => compareTr(a.name, b.name));

  const remove: PlanApi["remove"] = (id, version) => {
    x.tx(() => {
      plan(id);
      x.stores.plan.remove(id, version);
    });
  };

  const saveRevision: PlanApi["saveRevision"] = (input) => {
    const { value, fields } = validateRevisionInput(input, x.texts);
    x.invalid(fields);
    return x.tx(() => {
      const owner = x.row<PlanRow>(
        "commission_plan",
        value.planId,
        "planNotFound"
      );
      const last =
        (
          x.get<{ no: number | null }>(
            "SELECT max(revision_no) AS no FROM commission_plan_revision WHERE plan_id = ?",
            value.planId
          ) as { no: number | null }
        ).no ?? 0;
      const row = x.stores.planRevision.insert({
        plan_id: value.planId,
        revision_no: last + 1,
        valid_from: value.validFrom,
        valid_until: value.validUntil,
        basis: value.basis,
        accrual: value.accrual,
        clawback_days: value.clawbackDays,
        leaver_rule: value.leaverRule,
        overdue_days: value.overdueDays,
        overdue_action: value.overdueAction,
        tier_mode: value.tierMode,
        rate_ppm: value.ratePpm,
        unit_amount: value.unitAmount,
        approval_steps: value.approvalSteps,
        finance_threshold_amount: value.financeThresholdAmount,
      }) as RevisionRow;
      for (const tier of value.tiers)
        x.stores.tier.insert({
          revision_id: row.id,
          from_ppm: tier.fromPpm,
          to_ppm: tier.toPpm,
          rate_ppm: tier.ratePpm,
          unit_amount: tier.unitAmount,
        });
      for (const item of value.multipliers)
        x.stores.multiplier.insert({
          revision_id: row.id,
          product_group: item.productGroup,
          multiplier_ppm: item.multiplierPpm,
          valid_from: item.validFrom,
          valid_until: item.validUntil,
        });
      // A revision is a part of its plan: the plan's version moves (ORTAK §3).
      x.stores.plan.update(owner.id, owner.version, {
        parts_changes: owner.parts_changes + 1,
      });
      return toRevision(row);
    });
  };

  const revision: PlanApi["revision"] = (id) => {
    const row = x.get<RevisionRow>(
      "SELECT * FROM commission_plan_revision WHERE id = ? AND deleted_at IS NULL",
      id
    );
    return row === undefined ? null : toRevision(row);
  };

  // The latest revision whose span holds the day.
  const revisionOn: PlanApi["revisionOn"] = (planId, day) => {
    const row = x.get<RevisionRow>(
      `SELECT * FROM commission_plan_revision
        WHERE plan_id = ? AND deleted_at IS NULL AND valid_from <= ?
          AND (valid_until IS NULL OR valid_until >= ?)
        ORDER BY revision_no DESC LIMIT 1`,
      planId,
      day,
      day
    );
    return row === undefined ? null : toRevision(row);
  };

  return {
    save,
    get,
    list,
    remove,
    saveRevision,
    revision,
    revisionOn,
    plan,
  };
};

export { createPlans };
export type { PlansPart };
