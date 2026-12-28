import type { PaymentMethod } from "@handijitcom/domain-employee";

import type {
  ComputeResult,
  ComputeWarning,
  Line,
  Period,
  PeriodStatus,
  RefundFact,
  ReturnFact,
  Rule,
  Statement,
  WorkFact,
} from "./model";

// What an engine's period operations take and answer (`commissionPeriods`, `/react`).

/** The days of a period, both in it. */
type PeriodDays = { readonly startsOn: string; readonly endsOn: string };

/** A line's source in the user's words. */
type CommissionSource = {
  /** What the user knows it by ("IE000041 · 34 ABC 123"); null for none. */
  readonly reference: string | null;
  /** The record a click opens; null for none. */
  readonly recordId: string | null;
  /** What the line was ("Fren balatası değişimi"). */
  readonly note?: string;
};

/** What an engine hands over for a period's days. */
type PeriodFacts = {
  readonly facts: readonly WorkFact[];
  readonly returns?: readonly ReturnFact[];
  readonly refunds?: readonly RefundFact[];
};

/** The rules as an engine may read them while it gathers its facts. */
type RuleReader = {
  readonly active: readonly Rule[];
  /** The rule a fact is paid by (its method, its `basis`), or undefined. */
  readonly ruleOf: (fact: WorkFact) => Rule | undefined;
};

/** One source of a person's pay: a job with its lines together, or a line of its own. */
type CommissionBasisSource = {
  readonly reference: string;
  readonly recordId: string | null;
  readonly baseAmount: number;
  readonly amount: number;
};

/** A person's part of a period and what it comes from. */
type CommissionBasis = {
  readonly staffId: string;
  readonly name: string;
  readonly jobs: number;
  readonly baseAmount: number;
  readonly commissionAmount: number;
  /** What return jobs and refunds took back (below zero). */
  readonly deductionAmount: number;
  readonly payableAmount: number;
  readonly sources: readonly CommissionBasisSource[];
};

/** A month and its period, if one was computed. */
type CommissionMonth = PeriodDays & {
  readonly month: string;
  readonly label: string;
  /** Whether the month's last day is behind; work done after the approval is `leftOut`. */
  readonly isOver: boolean;
  readonly period: Period | null;
  readonly entries: readonly CommissionBasis[];
  /**
   * How much work of a final month would earn something and is in no approved period: it was
   * done after the approval. `reopen` and a new approval take it in. 0 for any other month.
   */
  readonly leftOut: number;
};

/** A month before its approval, as it would be approved now; a final one as it was. */
type CommissionPreview = CommissionMonth & {
  readonly totalAmount: number;
  /** What was left out; none for a final month. */
  readonly warnings: readonly ComputeWarning[];
};

/** What a screen shows a person will be paid. */
type ShownPay = { readonly staffId: string; readonly amount: number };

/** Days to approve, with each person's pay as it was shown. */
type ApproveShownInput = PeriodDays & { readonly shown: readonly ShownPay[] };

/** A period that pays a person something, for their page. */
type StaffCommission = PeriodDays & {
  readonly periodId: string;
  readonly label: string;
  readonly status: PeriodStatus;
  readonly payableAmount: number;
  readonly sources: readonly CommissionBasisSource[];
};

/** A period to compute: one there is, or the days of a new one. */
type ComputePeriodInput =
  | { readonly id: string; readonly version: number }
  | (PeriodDays & { readonly label?: string | undefined });

type PayPeriodInput = {
  readonly id: string;
  readonly version: number;
  readonly paidOn: string;
  readonly method: PaymentMethod;
  /** The questions the user said yes to (`details.accept` of a refusal); left out when none was. */
  readonly accept?: readonly string[];
};

/** An engine's periods (`commissionPeriods`). */
type CommissionPeriods = {
  /** The rule periods, the latest first. */
  readonly list: () => Period[];
  /** A month's period (`YYYY-MM`) with each person's pay. */
  readonly month: (month: string) => CommissionMonth;
  /**
   * A month as `compute` would make it now, by the same calculation; nothing is written, so a
   * read-only program shows it too. A final month (or one in approval) is as it is stored.
   */
  readonly preview: (month: string) => CommissionPreview;
  /** Computes a period from the engine's facts, making it first when it is new. */
  readonly compute: (input: ComputePeriodInput) => ComputeResult;
  /**
   * Makes a computed period final: its lines change only after `reopen`. It is computed once more, and
   * refused (`periodChanged`) when anyone's pay is not what was shown. With `account`, each
   * person's pay goes to their account in the same transaction.
   */
  readonly approve: (id: string, version: number) => Period;
  /**
   * Makes the days' period, computes and approves it in one transaction. Refused with nothing
   * written (`periodChanged`) when anyone's pay is not what was shown. The same request again
   * answers the approved period and writes nothing.
   */
  readonly approveShown: (input: ApproveShownInput) => Period;
  /**
   * Takes an approval back: the period is `computed` again, and with `account` each person's pay
   * leaves their account. Refused when the period is paid (`periodPaid`), a later approved one
   * builds on it (`periodCarriedOn`), or a person was paid it already and would be left owing
   * (`commissionPaidOut`).
   */
  readonly reopen: (id: string, version: number) => Period;
  /**
   * Pays an approved period's people through `money` and marks it paid, once. A till without the
   * money refuses with a question; `accept` carries the yes to every movement.
   */
  readonly pay: (input: PayPeriodInput) => Period;
  readonly statement: (id: string, staffId?: string) => Statement;
  /** Each person's part of a period and its sources. */
  readonly basis: (id: string, staffId?: string) => CommissionBasis[];
  /** What the last twelve periods pay a person. */
  readonly ofStaff: (staffId: string) => StaffCommission[];
  /** A line's source, as `sourceOf` names it; for the printed statement. */
  readonly sourceOf: (line: Line) => CommissionSource | null;
};

/** What the period channels do. */
type CommissionPeriodAction =
  | "list"
  | "month"
  | "preview"
  | "compute"
  | "approve"
  | "reopen"
  | "pay"
  | "statement"
  | "ofStaff";

export type {
  ApproveShownInput,
  CommissionBasis,
  CommissionBasisSource,
  CommissionMonth,
  CommissionPeriodAction,
  CommissionPeriods,
  CommissionPreview,
  CommissionSource,
  ComputePeriodInput,
  PayPeriodInput,
  PeriodDays,
  PeriodFacts,
  RuleReader,
  ShownPay,
  StaffCommission,
};
