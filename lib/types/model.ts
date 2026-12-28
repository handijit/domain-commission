import type {
  ACCRUALS,
  DISPUTE_STATUSES,
  LEAVER_RULES,
  LINE_KINDS,
  LINE_ORIGINS,
  LINE_STATES,
  LINE_UNITS,
  OVERDUE_ACTIONS,
  PERIOD_KINDS,
  PERIOD_STATUSES,
  PLAN_BASES,
  PLAN_SCOPES,
  RULE_METHODS,
  TIER_MODES,
} from "../shared/constants";
import type {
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
} from "./ids";

// The module's records as the service answers them and the inputs it takes. Amounts are kuruş
// (`kurus`), rates and shares parts per million (`ppm`: 100 000 is 10 %), quantities ten
// thousandths (`qty4`), days `YYYY-MM-DD` and instants ISO 8601 UTC (ORTAK §4, §5).

type RuleMethod = (typeof RULE_METHODS)[number];
type PlanBasis = (typeof PLAN_BASES)[number];
type Accrual = (typeof ACCRUALS)[number];
type TierMode = (typeof TIER_MODES)[number];
type LeaverRule = (typeof LEAVER_RULES)[number];
type OverdueAction = (typeof OVERDUE_ACTIONS)[number];
type PlanScope = (typeof PLAN_SCOPES)[number];
type PeriodKind = (typeof PERIOD_KINDS)[number];
type PeriodStatus = (typeof PERIOD_STATUSES)[number];
type LineKind = (typeof LINE_KINDS)[number];
type LineOrigin = (typeof LINE_ORIGINS)[number];
type LineState = (typeof LINE_STATES)[number];
type LineUnit = (typeof LINE_UNITS)[number];
type DisputeStatus = (typeof DISPUTE_STATUSES)[number];

/** What every saved record carries. */
type RecordMeta = {
  /** The optimistic lock: a change names the version it read (ORTAK §3). */
  version: number;
  createdAt: string;
  updatedAt: string;
};

// ------------------------------------------------------------------------------------ rules ---

/** A stage's share of a `stage_share` rule's pay. */
type StageShare = { stage: string; sharePpm: number };

/** A rule's scope: a fact attribute's name to the values it matches (all keys must match). */
type RuleScope = Readonly<Record<string, readonly string[]>>;

/** A pay rule (a mechanic's labour commission, an instructor's lesson fee). */
type Rule = RecordMeta & {
  id: RuleId;
  name: string;
  /** The staff member the rule is for, or null for everyone it scopes. */
  staffId: string | null;
  method: RuleMethod;
  /**
   * What the rule is paid on, a code of the engine's (`collected`, `less_cost`); empty for its
   * usual one. The engine reads it when it makes a fact's amount; the calculation does not.
   */
  basis: string;
  /** `percent`, and `stage_share` on a share of the amount: the rate. */
  ratePpm: number | null;
  /** The amount per job, hour, session or participant, or a `stage_share` fixed pay. */
  amount: number | null;
  /** `per_participant`: below this many participants the floor is paid instead. */
  minParticipants: number | null;
  floorAmount: number | null;
  /** The days from the earlier job's delivery a return job deducts within; null for none. */
  returnWindowDays: number | null;
  stageShares: StageShare[];
  scope: Record<string, string[]>;
  validFrom: string | null;
  validUntil: string | null;
  isActive: boolean;
  note: string;
};

/** A rule as a form saves it: the whole rule; `id` and `version` to change a saved one. */
type RuleInput = {
  id?: string;
  version?: number;
  name: string;
  staffId?: string | null;
  method: RuleMethod;
  basis?: string;
  ratePpm?: number | null;
  amount?: number | null;
  minParticipants?: number | null;
  floorAmount?: number | null;
  returnWindowDays?: number | null;
  stageShares?: readonly StageShare[];
  scope?: RuleScope;
  validFrom?: string | null;
  validUntil?: string | null;
  isActive?: boolean;
  note?: string;
};

/** The filters of `rules.list`. */
type RuleQuery = { staffId?: string; method?: RuleMethod; active?: boolean };

// ------------------------------------------------------------------------------------ plans ---

/** A sales commission plan: its name, scope and period length; its terms are in revisions. */
type Plan = RecordMeta & {
  id: PlanId;
  name: string;
  scope: PlanScope;
  /** What it covers, in the company's words (a team, a channel, a region). */
  scopeLabel: string;
  periodKind: PeriodKind;
  isActive: boolean;
  note: string;
};

type PlanInput = {
  id?: string;
  version?: number;
  name: string;
  scope?: PlanScope;
  scopeLabel?: string;
  periodKind?: PeriodKind;
  isActive?: boolean;
  note?: string;
};

/** A tier: from an achievement up to the next, the rate (amount bases) or unit amount. */
type Tier = {
  id: TierId;
  fromPpm: number;
  /** Null: open above. */
  toPpm: number | null;
  ratePpm: number | null;
  unitAmount: number | null;
};

type TierInput = {
  fromPpm: number;
  toPpm?: number | null;
  ratePpm?: number | null;
  unitAmount?: number | null;
};

/** A product group's multiplier, chosen by the invoice day. */
type Multiplier = {
  id: MultiplierId;
  productGroup: string;
  multiplierPpm: number;
  validFrom: string | null;
  validUntil: string | null;
};

type MultiplierInput = {
  productGroup: string;
  multiplierPpm: number;
  validFrom?: string | null;
  validUntil?: string | null;
};

/**
 * A revision of a plan's terms. Every change saves a new one from its first day; a period is
 * computed with the revision in force on its first day, so recomputing a past period uses its
 * own revision.
 */
type PlanRevision = RecordMeta & {
  id: PlanRevisionId;
  planId: PlanId;
  revisionNo: number;
  validFrom: string;
  validUntil: string | null;
  basis: PlanBasis;
  accrual: Accrual;
  /** The days after the invoice a return takes its commission back within; null: always. */
  clawbackDays: number | null;
  leaverRule: LeaverRule;
  /** Days past the due day after which an unpaid invoice's commission is held or lost. */
  overdueDays: number | null;
  overdueAction: OverdueAction | null;
  tierMode: TierMode;
  /** Without tiers: the rate (amount bases) or the unit amount (quantity). */
  ratePpm: number | null;
  unitAmount: number | null;
  /** The approval steps a period of the plan passes, in order (`sales`, `hr`). */
  approvalSteps: string[];
  /** A dispute correcting this much or more goes to finance after the manager; null: never. */
  financeThresholdAmount: number | null;
  tiers: Tier[];
  multipliers: Multiplier[];
};

type PlanRevisionInput = {
  planId: string;
  validFrom: string;
  validUntil?: string | null;
  basis: PlanBasis;
  accrual?: Accrual;
  clawbackDays?: number | null;
  leaverRule?: LeaverRule;
  overdueDays?: number | null;
  overdueAction?: OverdueAction | null;
  tierMode?: TierMode;
  ratePpm?: number | null;
  unitAmount?: number | null;
  approvalSteps?: readonly string[];
  financeThresholdAmount?: number | null;
  tiers?: readonly TierInput[];
  multipliers?: readonly MultiplierInput[];
};

/** A plan with its revisions, the latest first. */
type PlanWithRevisions = Plan & { revisions: PlanRevision[] };

// ----------------------------------------------------------------------------------- shares ---

/**
 * A sales share: a customer's (or one sales line's) sales credited to a staff member at a share,
 * from a day; a representative change is a new share from the change's day.
 */
type Share = RecordMeta & {
  id: ShareId;
  customerId: string | null;
  sourceType: string | null;
  sourceId: string | null;
  staffId: string;
  sharePpm: number;
  validFrom: string | null;
  validUntil: string | null;
};

type ShareInput = {
  id?: string;
  version?: number;
  customerId?: string | null;
  sourceType?: string | null;
  sourceId?: string | null;
  staffId: string;
  sharePpm: number;
  validFrom?: string | null;
  validUntil?: string | null;
};

type ShareQuery = { customerId?: string; staffId?: string };

// ---------------------------------------------------------------------------------- periods ---

/** An approval recorded on a period. */
type Approval = { step: string; by: string | null; at: string };

/** A pay period: rule based (`planId` null) or a plan's. */
type Period = RecordMeta & {
  id: PeriodId;
  planId: PlanId | null;
  planRevisionId: PlanRevisionId | null;
  kind: PeriodKind;
  label: string;
  startsOn: string;
  endsOn: string;
  status: PeriodStatus;
  approvalSteps: string[];
  approvals: Approval[];
  computedAt: string | null;
  approvedAt: string | null;
  paidOn: string | null;
  paymentRef: string | null;
  /** The sum of the live lines: what the period pays. */
  totalAmount: number;
};

type PeriodInput = {
  planId?: string | null;
  kind?: PeriodKind;
  label?: string;
  startsOn: string;
  endsOn: string;
  /** The approval steps; default the plan revision's, none for a rule period. */
  approvalSteps?: readonly string[];
};

type PeriodQuery = {
  planId?: string | null;
  status?: PeriodStatus;
  /** The period's own first and last day. */
  startsOn?: string;
  endsOn?: string;
};

/**
 * A fact an engine hands a rule period: a labour line of an invoice, a lesson held, a
 * timesheet day, a stage of a car wash. Amounts are VAT excluded; a returned or cancelled
 * invoice's labour is a fact with a negative amount on the return's day.
 */
type WorkFact = {
  staffId: string;
  /** The day the fact belongs to: the invoice's, the lesson's; inside the period. */
  date: string;
  sourceType: string;
  sourceId: string;
  /** The job (work order) the fact is part of: a per-job rule's unit, a deduction's target. */
  jobType?: string | null;
  jobId?: string | null;
  /** The amount before discount (kuruş), and the line's and its share of the document's. */
  amount?: number;
  discount?: number;
  minutes?: number;
  sessions?: number;
  participants?: number;
  stage?: string | null;
  /** A return job's labour: neither a base nor a job. */
  returnJob?: boolean;
  attributes?: Readonly<Record<string, string>>;
  note?: string;
};

/** A return job confirmed in the period: the earlier job's staff give back what it paid them. */
type ReturnFact = {
  /** The earlier job. */
  jobType: string;
  jobId: string;
  /** The return job. */
  returnType: string;
  returnId: string;
  previousDeliveredOn: string;
  returnOpenedOn: string;
  /** The day the return was confirmed: the period the deduction is written to. */
  date: string;
};

/**
 * A sale or a job cancelled or given back after a rule period paid for it: the period of the day it
 * happened takes back what the source paid each of its staff, by the rule that paid it, however
 * the rules changed since. A period not approved yet needs none: the engine leaves the fact out.
 */
type RefundFact = {
  /** The source that was paid: the fact's; of a per-job rule's pay, the job. */
  sourceType: string;
  sourceId: string;
  /** What gave it back (a refund receipt): it takes from the source once. */
  refundType: string;
  refundId: string;
  /** The day of the refund, inside the period. */
  date: string;
  /** The part given back (400 of 1000, 1 session of 3). Left out: all that is left. */
  part?: { taken: number; of: number };
};

/** A sales line an engine hands a plan period (an invoice line, or an imported one). */
type SalesFact = {
  sourceType: string;
  sourceId: string;
  /** The invoice day (a return's own day). */
  date: string;
  kind?: "sale" | "return" | "cancel";
  documentNo?: string;
  customerId?: string | null;
  /** The representative named on the line, when no share covers it. */
  staffId?: string | null;
  productGroup?: string | null;
  /** Net amount, VAT excluded (negative for a return). */
  amount: number;
  grossProfit?: number;
  /** Quantity (`qty4`). */
  quantity?: number;
  /**
   * Collected so far, by the period's end (collection accrual), net of refunds: a refund in the
   * same period lowers the vested base directly. A `return` line's clawback takes back only what
   * vested in earlier periods.
   */
  collected?: number;
  dueOn?: string | null;
  doubtful?: boolean;
  /** A return's original line and invoice day. */
  originalSourceType?: string | null;
  originalSourceId?: string | null;
  originalDate?: string | null;
};

/** A target of a plan period (read from `domain-goal` by the engine). */
type Target = {
  staffId: string;
  /** Null: the staff member's whole target. */
  productGroup?: string | null;
  /** Amount bases: kuruş; quantity: `qty4`. */
  value: number;
};

/** Who a plan period pays: a staff member, or a manager over the team's members. */
type Participant = {
  staffId: string;
  memberIds?: readonly string[];
  /**
   * The unit (`employee.department`: a department or a team) the participant manages in a team
   * plan: the unit's target is theirs (`targetsFromGoal`). `compute` does not read it. A manager
   * over two units is two participants with one `staffId`; their units' targets add up.
   */
  unitId?: string | null;
};

/**
 * A target as `domain-goal` resolves it for a period's window (its `ResolvedTarget`): a
 * subject's sum for a product group or all, in the goal's unit.
 */
type GoalTarget = {
  /** `employee.staff` or `employee.department`. */
  subject: { type: string; id: string };
  productGroup?: string | null;
  value: number;
};

/**
 * Why `targetsFromGoal` gave a goal target to nobody:
 *
 * - `subject_type`: a subject the plan's scope does not take (a unit in an individual plan,
 *   any type other than `employee.staff` and `employee.department`);
 * - `no_participant`: a team plan's unit no participant manages, or a staff member who is not
 *   a participant;
 * - `duplicate`: a team plan's participant also has their unit's target for that product group
 *   (the unit's wins), or the same slot's target again (a staff member's second own target, a
 *   unit's second target for one product group). A manager's targets of different units are not
 *   duplicates: they add up.
 */
type UnusedTargetReason = "subject_type" | "no_participant" | "duplicate";

type UnusedTarget = { entry: GoalTarget; reason: UnusedTargetReason };

/** What `targetsFromGoal` takes: the plan's scope and the period's participants. */
type TargetMappingInput = {
  scope: PlanScope;
  participants?: readonly Participant[];
};

type TargetMapping = {
  /** The targets `compute` takes. */
  targets: Target[];
  /** The goal targets given to nobody, for the wizard's list. */
  unused: UnusedTarget[];
};

/** What `periods.compute` takes: facts for a rule period, sales for a plan's. */
type ComputeInput = {
  facts?: readonly WorkFact[];
  returns?: readonly ReturnFact[];
  refunds?: readonly RefundFact[];
  sales?: readonly SalesFact[];
  targets?: readonly Target[];
  participants?: readonly Participant[];
};

/** Why a fact or a sales line paid nothing, for the wizard's list. */
type ComputeWarning = {
  code:
    | "no_rule"
    | "no_measure"
    | "no_staff"
    | "unknown_stage"
    | "stage_without_staff"
    | "no_target"
    | "shares_over_whole"
    /** `commissionPeriods`: an approved period already paid for the source. */
    | "already_paid";
  sourceType: string | null;
  sourceId: string | null;
  staffId: string | null;
};

type ComputeResult = {
  period: Period;
  lines: Line[];
  warnings: ComputeWarning[];
};

/** What a compute would give, with nothing written (`periods.preview`). */
type ComputePreview = {
  /** Each staff member's lines and totals, as the statement of the computed period has them. */
  entries: StatementEntry[];
  totalAmount: number;
  warnings: ComputeWarning[];
};

// ------------------------------------------------------------------------------------ lines ---

/** A line of a period. */
type Line = RecordMeta & {
  id: LineId;
  periodId: PeriodId;
  staffId: string;
  kind: LineKind;
  origin: LineOrigin;
  ruleId: RuleId | null;
  planRevisionId: PlanRevisionId | null;
  sourceType: string | null;
  sourceId: string | null;
  jobType: string | null;
  jobId: string | null;
  date: string;
  baseAmount: number;
  quantity: number | null;
  unit: LineUnit | null;
  ratePpm: number | null;
  unitAmount: number | null;
  multiplierPpm: number | null;
  tierNo: number | null;
  /** Commission earned (doğan) by the line. */
  earnedAmount: number;
  /** What the line pays in its period (hak edilen less what is taken back). */
  amount: number;
  state: LineState;
  /** The line this one carries in, the period an adjustment corrects or the refunded source. */
  refType: string | null;
  refId: string | null;
  note: string;
};

type LineQuery = { periodId: string; staffId?: string; kind?: LineKind };

/** A difference written by hand into an open period (a correction after approval). */
type AdjustmentInput = {
  periodId: string;
  staffId: string;
  amount: number;
  reason: string;
  /** The approved period it corrects. */
  correctsPeriodId?: string | null;
};

// -------------------------------------------------------------------------------- statement ---

/** One staff member's part of a period, the statement's page. */
type StatementEntry = {
  staffId: string;
  name: string;
  code: string | null;
  lines: Line[];
  /** Distinct jobs of the base lines. */
  jobs: number;
  baseAmount: number;
  earnedAmount: number;
  commissionAmount: number;
  deductionAmount: number;
  clawbackAmount: number;
  carryInAmount: number;
  carryOutAmount: number;
  adjustmentAmount: number;
  payableAmount: number;
};

type Statement = {
  period: Period;
  entries: StatementEntry[];
  totalAmount: number;
};

// --------------------------------------------------------------------------------- disputes ---

type Dispute = RecordMeta & {
  id: DisputeId;
  lineId: LineId;
  periodId: PeriodId;
  staffId: string;
  reason: string;
  attachmentId: string | null;
  status: DisputeStatus;
  managerAccepted: boolean | null;
  managerNote: string;
  managerBy: string | null;
  financeAccepted: boolean | null;
  financeNote: string;
  financeBy: string | null;
  correctionAmount: number | null;
  targetPeriodId: PeriodId | null;
  adjustmentLineId: LineId | null;
};

type DisputeInput = {
  lineId: string;
  reason: string;
  attachmentId?: string | null;
};

/** A decision on a dispute: accepted with the correction and its period, or rejected. */
type DisputeDecision = {
  accept: boolean;
  note?: string;
  correctionAmount?: number;
  targetPeriodId?: string;
};

type DisputeQuery = {
  periodId?: string;
  staffId?: string;
  status?: DisputeStatus;
};

// ---------------------------------------------------------------------------------- payouts ---

/** A row of the extra payment list the payroll program imports. */
type ExtraPayment = RecordMeta & {
  id: ExtraPaymentId;
  periodId: PeriodId;
  staffId: string;
  staffCode: string | null;
  staffName: string;
  payCode: string;
  amount: number;
  exportedAt: string | null;
  exportRef: string | null;
};

type PayoutQuery = { periodId?: string; exported?: boolean };

// ----------------------------------------------------------------------------------- events ---

/** What the service tells the program, inside the write's transaction. */
type CommissionEvent =
  | { type: "commission.period.computed"; period: Period; lines: number }
  | { type: "commission.period.approved"; period: Period }
  | { type: "commission.period.reopened"; period: Period }
  | { type: "commission.period.paid"; period: Period }
  | { type: "commission.dispute.decided"; dispute: Dispute }
  | { type: "commission.payouts.exported"; payments: ExtraPayment[] };

export type {
  Accrual,
  AdjustmentInput,
  Approval,
  CommissionEvent,
  ComputeInput,
  ComputePreview,
  ComputeResult,
  ComputeWarning,
  Dispute,
  DisputeDecision,
  DisputeInput,
  DisputeQuery,
  DisputeStatus,
  ExtraPayment,
  GoalTarget,
  LeaverRule,
  Line,
  LineKind,
  LineOrigin,
  LineQuery,
  LineState,
  LineUnit,
  Multiplier,
  MultiplierInput,
  OverdueAction,
  Participant,
  PayoutQuery,
  Period,
  PeriodInput,
  PeriodKind,
  PeriodQuery,
  PeriodStatus,
  Plan,
  PlanBasis,
  PlanInput,
  PlanRevision,
  PlanRevisionInput,
  PlanScope,
  PlanWithRevisions,
  RecordMeta,
  RefundFact,
  ReturnFact,
  Rule,
  RuleInput,
  RuleMethod,
  RuleQuery,
  RuleScope,
  SalesFact,
  Share,
  ShareInput,
  ShareQuery,
  StageShare,
  Statement,
  StatementEntry,
  Target,
  TargetMapping,
  TargetMappingInput,
  Tier,
  TierInput,
  TierMode,
  UnusedTarget,
  UnusedTargetReason,
  WorkFact,
};
