// The module's record ids: UUIDv7 strings (ORTAK §3), branded so that one kind of id
// is not passed where another is expected. A plain string from a screen or another process is
// checked by the service and accepted.

declare const brand: unique symbol;

/** An id of one kind of record. */
type Id<Kind extends string> = string & { readonly [brand]: Kind };

type RuleId = Id<"commission.rule">;
type PlanId = Id<"commission.plan">;
type PlanRevisionId = Id<"commission.plan_revision">;
type TierId = Id<"commission.tier">;
type MultiplierId = Id<"commission.multiplier">;
type ShareId = Id<"commission.share">;
type PeriodId = Id<"commission.period">;
type LineId = Id<"commission.line">;
type DisputeId = Id<"commission.dispute">;
type ExtraPaymentId = Id<"commission.extra_payment">;

export type {
  DisputeId,
  ExtraPaymentId,
  LineId,
  MultiplierId,
  PeriodId,
  PlanId,
  PlanRevisionId,
  RuleId,
  ShareId,
  TierId,
};
