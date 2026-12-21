import { compareTr } from "@handijitcom/tr";

import { validateRuleInput } from "@handijitcom/domain-commission";
import type {
  Rule,
  RuleApi,
  RuleId,
  StageShare,
} from "@handijitcom/domain-commission";

import { parse } from "./context";
import type { Context } from "./context";

/** A row of `commission_rule`. */
type RuleRow = {
  id: string;
  version: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  name: string;
  staff_id: string | null;
  method: Rule["method"];
  basis: string;
  rate_ppm: number | null;
  amount: number | null;
  min_participants: number | null;
  floor_amount: number | null;
  return_window_days: number | null;
  stage_shares: string;
  scope: string;
  valid_from: string | null;
  valid_until: string | null;
  is_active: number;
  note: string;
};

const toRule = (row: RuleRow): Rule => ({
  id: row.id as RuleId,
  version: row.version,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  name: row.name,
  staffId: row.staff_id,
  method: row.method,
  basis: row.basis,
  ratePpm: row.rate_ppm,
  amount: row.amount,
  minParticipants: row.min_participants,
  floorAmount: row.floor_amount,
  returnWindowDays: row.return_window_days,
  stageShares: parse<StageShare[]>(row.stage_shares),
  scope: parse<Record<string, string[]>>(row.scope),
  validFrom: row.valid_from,
  validUntil: row.valid_until,
  isActive: row.is_active === 1,
  note: row.note,
});

type RulesPart = RuleApi & {
  /** The live, active rules (the calculation's candidates). */
  active: () => Rule[];
  /** A rule's return window by id, also of a rule removed since (an earlier line's). */
  windowOf: (id: string) => number | null;
};

const createRules = (x: Context): RulesPart => {
  const save: RuleApi["save"] = (input) => {
    const { value, fields } = validateRuleInput(input, x.texts);
    x.invalid(fields);
    return x.tx(() => {
      if (value.staffId !== null) x.staff(value.staffId);
      const values = {
        name: value.name,
        staff_id: value.staffId,
        method: value.method,
        basis: value.basis,
        rate_ppm: value.ratePpm,
        amount: value.amount,
        min_participants: value.minParticipants,
        floor_amount: value.floorAmount,
        return_window_days: value.returnWindowDays,
        stage_shares: value.stageShares,
        scope: value.scope,
        valid_from: value.validFrom,
        valid_until: value.validUntil,
        is_active: value.isActive,
        note: value.note,
      };
      if (input.id === undefined)
        return toRule(x.stores.rule.insert(values) as RuleRow);
      x.row<RuleRow>("commission_rule", input.id, "notFound");
      return toRule(
        x.stores.rule.update(
          input.id,
          input.version as number,
          values
        ) as RuleRow
      );
    });
  };

  const get: RuleApi["get"] = (id) => {
    const row = x.get<RuleRow>(
      "SELECT * FROM commission_rule WHERE id = ? AND deleted_at IS NULL",
      id
    );
    return row === undefined ? null : toRule(row);
  };

  const list: RuleApi["list"] = (query = {}) =>
    x
      .all<RuleRow>(
        "SELECT * FROM commission_rule WHERE deleted_at IS NULL ORDER BY created_at, id"
      )
      .map(toRule)
      .filter(
        (rule) =>
          (query.staffId === undefined || rule.staffId === query.staffId) &&
          (query.method === undefined || rule.method === query.method) &&
          (query.active === undefined || rule.isActive === query.active)
      )
      .sort((a, b) => compareTr(a.name, b.name));

  const remove: RuleApi["remove"] = (id, version) => {
    x.tx(() => {
      x.row<RuleRow>("commission_rule", id, "notFound");
      x.stores.rule.remove(id, version);
    });
  };

  return {
    save,
    get,
    list,
    remove,
    active: () =>
      x
        .all<RuleRow>(
          "SELECT * FROM commission_rule WHERE deleted_at IS NULL AND is_active = 1 ORDER BY created_at, id"
        )
        .map(toRule),
    // An earlier line's rule is always there (a foreign key), removed or not.
    windowOf: (id) =>
      (
        x.get<{ days: number | null }>(
          "SELECT return_window_days AS days FROM commission_rule WHERE id = ?",
          id
        ) as { days: number | null }
      ).days,
  };
};

export { createRules };
export type { RulesPart };
