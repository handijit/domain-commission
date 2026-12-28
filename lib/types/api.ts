import type {
  AdjustmentInput,
  ComputeInput,
  ComputePreview,
  ComputeResult,
  Dispute,
  DisputeDecision,
  DisputeInput,
  DisputeQuery,
  ExtraPayment,
  Line,
  LineQuery,
  PayoutQuery,
  Period,
  PeriodInput,
  PeriodQuery,
  Plan,
  PlanInput,
  PlanRevision,
  PlanRevisionInput,
  PlanWithRevisions,
  Rule,
  RuleInput,
  RuleQuery,
  Share,
  ShareInput,
  ShareQuery,
  Statement,
} from "./model";

/** Pay rules of rule periods (service, lessons, timesheets). */
type RuleApi = {
  save: (input: RuleInput) => Rule;
  get: (id: string) => Rule | null;
  /** Live rules, by name in Turkish alphabetical order. */
  list: (query?: RuleQuery) => Rule[];
  remove: (id: string, version: number) => void;
};

/** Sales commission plans and their revisions. */
type PlanApi = {
  save: (input: PlanInput) => Plan;
  get: (id: string) => PlanWithRevisions | null;
  list: () => Plan[];
  remove: (id: string, version: number) => void;
  /** Saves the plan's terms as a new revision with its tiers and multipliers. */
  saveRevision: (input: PlanRevisionInput) => PlanRevision;
  revision: (id: string) => PlanRevision | null;
  /** The revision in force on a day, or null. */
  revisionOn: (planId: string, day: string) => PlanRevision | null;
};

/** Sales shares: customers and sales lines credited to staff. */
type ShareApi = {
  save: (input: ShareInput) => Share;
  list: (query?: ShareQuery) => Share[];
  remove: (id: string, version: number) => void;
};

/** Pay periods: create, compute, approve, pay. */
type PeriodApi = {
  create: (input: PeriodInput) => Period;
  get: (id: string) => Period | null;
  /** Live periods, the latest first. */
  list: (query?: PeriodQuery) => Period[];
  /**
   * What `compute` would give for a period there is (`id`) or for a new one's days, by the same
   * calculation and refused alike; writes nothing.
   */
  preview: (
    period: { readonly id: string } | PeriodInput,
    input: ComputeInput
  ) => ComputePreview;
  /** Removes a period that is not approved, with its lines. */
  remove: (id: string, version: number) => void;
  /** Computes the draft lines from the facts; replaces the computed ones, keeps adjustments. */
  compute: (id: string, version: number, input: ComputeInput) => ComputeResult;
  /** Sends a computed period along its approval chain. */
  submit: (id: string, version: number) => Period;
  /**
   * Approves: a period without steps from `computed`, one with steps step by step in order;
   * the last approval locks it.
   */
  approve: (id: string, version: number, step?: string) => Period;
  /** Sends a period in approval back to `computed`, clearing its approvals. */
  returnToDraft: (id: string, version: number, reason: string) => Period;
  /**
   * Takes the approval of a period not paid yet back: it is `computed` again and its lines may
   * change. Refused once it is paid (`periodPaid`), its payment list was exported
   * (`payoutExported`) or a later approved period builds on it (`periodCarriedOn`). A payment
   * list prepared and not exported goes with the approval.
   */
  reopen: (id: string, version: number) => Period;
  /** Marks an approved period paid. */
  markPaid: (
    id: string,
    version: number,
    input: { paidOn: string; reference?: string | null }
  ) => Period;
};

/** A period's lines and the differences written by hand. */
type LineApi = {
  list: (query: LineQuery) => Line[];
  addAdjustment: (input: AdjustmentInput) => Line;
  removeAdjustment: (id: string, version: number) => void;
};

/** The statement (döküm) of a period. */
type StatementApi = {
  get: (periodId: string, staffId?: string) => Statement;
};

/** Disputes of a line: manager, then finance above the plan's threshold. */
type DisputeApi = {
  open: (input: DisputeInput) => Dispute;
  get: (id: string) => Dispute | null;
  list: (query?: DisputeQuery) => Dispute[];
  /** The manager takes up an opened dispute. */
  startReview: (id: string, version: number) => Dispute;
  /** The manager's decision in review, or finance's after it. */
  decide: (id: string, version: number, decision: DisputeDecision) => Dispute;
};

/** The extra payment list of approved periods, for the accounting export. */
type PayoutApi = {
  /** The list's rows of an approved period, one per staff member with pay; made once. */
  prepare: (periodId: string, payCode?: string) => ExtraPayment[];
  list: (query?: PayoutQuery) => ExtraPayment[];
  /** Marks rows written to a file; a row is exported once. */
  markExported: (ids: readonly string[], exportRef: string) => ExtraPayment[];
};

/** The module's service. */
type CommissionApi = {
  rules: RuleApi;
  plans: PlanApi;
  shares: ShareApi;
  periods: PeriodApi;
  lines: LineApi;
  statement: StatementApi;
  disputes: DisputeApi;
  payouts: PayoutApi;
};

/** A method by its bridge name (`periods.compute`). */
type CommissionMethod = {
  [
    Group in keyof CommissionApi
  ]: `${Group}.${Extract<keyof CommissionApi[Group], string>}`;
}[keyof CommissionApi];

/** The service as a renderer calls it over the bridge: every method answers a promise. */
type CommissionClient = {
  [Group in keyof CommissionApi]: {
    [Name in keyof CommissionApi[Group]]: CommissionApi[Group][Name] extends (
      ...args: infer Args
    ) => infer Result
      ? (...args: Args) => Promise<Awaited<Result>>
      : never;
  };
};

export type {
  CommissionApi,
  CommissionClient,
  CommissionMethod,
  DisputeApi,
  LineApi,
  PayoutApi,
  PeriodApi,
  PlanApi,
  RuleApi,
  ShareApi,
  StatementApi,
};
