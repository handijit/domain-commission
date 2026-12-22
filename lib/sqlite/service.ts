import type { DataContext } from "@handijitcom/data/sqlite";

import { COMMISSION_API_METHODS } from "@handijitcom/domain-commission";
import type { CommissionApi } from "@handijitcom/domain-commission";

import { createContext } from "./context";
import type { CommissionServiceOptions } from "./context";
import { createPeriods } from "./periods";
import { createPlans } from "./plans";
import { createRules } from "./rules";
import { createDisputes, createPayouts, createStatement } from "./settlement";
import { createShares } from "./shares";
import { createSubjectMover } from "./subject-move";
import type { SubjectMover } from "./subject-move";

/**
 * The commission business layer over the host's data context, where the database is (the data
 * process): pay rules, sales plans and shares, periods computed from an engine's facts, their
 * approval and payment, differences, disputes, the statement and the extra payment list. Every
 * write runs in the context's transaction.
 */
type CommissionService = CommissionApi;

/** A part with only its public methods (the bridge's list): the shared lookups stay inside. */
const only = <Group extends keyof CommissionApi>(
  group: Group,
  part: CommissionApi[Group]
): CommissionApi[Group] =>
  Object.fromEntries(
    COMMISSION_API_METHODS.filter((method) =>
      method.startsWith(`${group}.`)
    ).map((method) => {
      const name = method.slice(group.length + 1) as keyof CommissionApi[Group];
      return [name, part[name]];
    })
  ) as unknown as CommissionApi[Group];

/** Makes the service (see `CommissionServiceOptions` for the port the engine binds). */
const createCommissionService = (
  data: DataContext,
  options: CommissionServiceOptions
): CommissionService & SubjectMover => {
  const context = createContext(data, options);
  const rules = createRules(context);
  const plans = createPlans(context);
  const shares = createShares(context);
  const periods = createPeriods(context, rules, plans, shares);
  return {
    ...createSubjectMover(context),
    rules: only("rules", rules),
    plans: only("plans", plans),
    shares: only("shares", shares),
    periods: periods.periods,
    lines: periods.lines,
    statement: createStatement(context, periods),
    disputes: createDisputes(context, periods, plans),
    payouts: createPayouts(context, periods),
  };
};

export { createCommissionService };
export type { CommissionService };
