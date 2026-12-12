// The module's closed vocabularies and limits. A value stored in a column is one of these; the
// sentences shown for them are the program's (`COMMISSION_TEXTS`).

/**
 * The polymorphic type values of the module's records (ORTAK §2:
 * `<short name>.<entity>`), the way another package names them: a treasury movement paying a
 * period, an accounting export record of an extra payment, a document attached to a dispute.
 */
const COMMISSION_RECORD_TYPES = {
  rule: "commission.rule",
  plan: "commission.plan",
  period: "commission.period",
  line: "commission.line",
  dispute: "commission.dispute",
  extraPayment: "commission.extra_payment",
} as const;

/**
 * How a pay rule turns a fact into pay:
 *
 * - `percent`: a share of the fact's net amount (labour revenue, lesson revenue);
 * - `per_job`: a fixed amount per job, split among the job's staff by their net labour;
 * - `hourly`: an amount per hour of the fact's minutes (a lesson, a timesheet day);
 * - `per_session`: an amount per session held;
 * - `per_participant`: an amount per counted participant, with a floor under a minimum;
 * - `stage_share`: a service's pay (a share of its amount, or a fixed amount) split among its
 *   stages by their shares, and a stage's part among the staff who worked it.
 */
const RULE_METHODS = [
  "percent",
  "per_job",
  "hourly",
  "per_session",
  "per_participant",
  "stage_share",
] as const;

/**
 * The subjects of a `domain-goal` target a plan period takes (`targetsFromGoal`), named as
 * `domain-employee` names its records (its `EMPLOYEE_RECORD_TYPES`; the pure entry does not load
 * that package, a test keeps the two equal).
 */
const TARGET_SUBJECT_TYPES = {
  staff: "employee.staff",
  unit: "employee.department",
} as const;

/** What a sales commission plan pays on: the net amount, the gross profit or the quantity. */
const PLAN_BASES = ["revenue", "gross_profit", "quantity"] as const;

/** When a sales commission is earned: with the invoice, or as the invoice is collected. */
const ACCRUALS = ["invoice", "collection"] as const;

/**
 * How a tier's rate applies: `whole` to all the sales once the achievement reaches the tier,
 * `excess` only to the part of the sales inside the tier's band (an accelerator).
 */
const TIER_MODES = ["whole", "excess"] as const;

/** Whether a staff member who left is paid what vests after leaving (`pay`) or not. */
const LEAVER_RULES = ["pay", "forfeit"] as const;

/** What happens to the commission of an overdue or doubtful invoice: held, or lost. */
const OVERDUE_ACTIONS = ["hold", "forfeit"] as const;

/** Whether a plan pays each staff member on their own sales or a manager on a team's. */
const PLAN_SCOPES = ["individual", "team"] as const;

/** A period's length: a day (a car wash's day end), a month, a quarter or any span. */
const PERIOD_KINDS = ["day", "month", "quarter", "custom"] as const;

/**
 * Where a period stands: `open` (not computed yet), `computed` (draft lines), `in_approval`
 * (sent along its approval chain), `approved` (locked: its lines never change again) and
 * `paid` (paid out, or handed to the payroll file).
 */
const PERIOD_STATUSES = [
  "open",
  "computed",
  "in_approval",
  "approved",
  "paid",
] as const;

/**
 * A line of a period:
 *
 * - `base`: pay from a fact or a sales line (the base and its rate);
 * - `deduction`: a return job's deduction, the pay the earlier job brought;
 * - `clawback`: a returned or cancelled sale taking its commission back;
 * - `carry_in`: a deduction left uncovered in an earlier period, taken here;
 * - `carry_out`: what lifts a period's negative total to zero, carried to the next;
 * - `adjustment`: a difference written by hand or by an accepted dispute.
 */
const LINE_KINDS = [
  "base",
  "deduction",
  "clawback",
  "carry_in",
  "carry_out",
  "adjustment",
] as const;

/** How a line came about: computed from the facts, or written by hand (kept on a recompute). */
const LINE_ORIGINS = ["computed", "manual"] as const;

/** Whether a sales line's commission vested, waits (`held`) or was lost (`forfeited`). */
const LINE_STATES = ["normal", "held", "forfeited"] as const;

/** The unit a line's quantity counts. */
const LINE_UNITS = ["minute", "session", "participant", "job", "item"] as const;

/**
 * A dispute's steps, the columns of its board: opened, with the manager, with finance (above
 * the plan's threshold), accepted or rejected.
 */
const DISPUTE_STATUSES = [
  "open",
  "manager_review",
  "finance_review",
  "accepted",
  "rejected",
] as const;

/** The parts per million of a whole: 100 %. */
const PPM_WHOLE = 1_000_000;

/** The scale of a quantity (`qty4`): 1 is 10 000. */
const QTY_WHOLE = 10_000;

/** The currency every amount of the module is in: commission is paid in lira. */
const COMMISSION_CURRENCY = "TRY";

/** The lengths, counts and bounds the module accepts. */
const LIMITS = {
  name: 120,
  note: 1000,
  reason: 1000,
  label: 80,
  /** The largest amount of one rule, tier or line, in kuruş (ten billion lira). */
  amount: 1_000_000_000_000,
  /** The largest multiplier: 100 times. */
  multiplierPpm: 100_000_000,
  /** The largest achievement a tier may name: 1 000 %. */
  achievementPpm: 10_000_000,
  days: 3650,
  participants: 10_000,
  scopeKeys: 10,
  scopeValues: 200,
  stages: 20,
  tiers: 20,
  multipliers: 500,
  approvalSteps: 5,
  facts: 200_000,
} as const;

/** A scope key of a rule (`service`, `repairType`, `sessionType`, `branch`). */
const SCOPE_KEY_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/;

/** A stage code, an approval step code or a pay code: ASCII letters, digits, `_` and `-`. */
const CODE_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}$/;

/**
 * A polymorphic type value: `<short name>.<entity>` (ORTAK §2), a sector package's
 * short name with its `paket_` (`paket_satisprim.line`).
 */
const RECORD_TYPE_PATTERN = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/;

export {
  ACCRUALS,
  CODE_PATTERN,
  COMMISSION_CURRENCY,
  COMMISSION_RECORD_TYPES,
  DISPUTE_STATUSES,
  LEAVER_RULES,
  LIMITS,
  LINE_KINDS,
  LINE_ORIGINS,
  LINE_STATES,
  LINE_UNITS,
  OVERDUE_ACTIONS,
  PERIOD_KINDS,
  PERIOD_STATUSES,
  PLAN_BASES,
  PLAN_SCOPES,
  PPM_WHOLE,
  QTY_WHOLE,
  RECORD_TYPE_PATTERN,
  RULE_METHODS,
  SCOPE_KEY_PATTERN,
  TARGET_SUBJECT_TYPES,
  TIER_MODES,
};
