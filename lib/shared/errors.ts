import { fillText } from "@handijitcom/app-kit";
import { isServiceError, ServiceError } from "@handijitcom/data";
import type {
  FieldIssue,
  ServiceErrorOptions,
  ServiceFailure,
} from "@handijitcom/data";

import type { CommissionTexts } from "./texts";

/**
 * Why an operation was refused (ORTAK §10):
 *
 * - `INVALID`: an input to correct (`fields` names each field and what to do).
 * - `NOT_FOUND`: the record (a rule, a plan, a period, a line, a dispute, a staff card, a list
 *   row) does not exist (any more).
 * - `CONFLICT`: overlapping periods, a second open dispute of a line, a list row exported already,
 *   a period whose jobs or rules changed since it was computed.
 * - `WRONG_STATUS`: the period or the dispute is not in a status the operation takes.
 * - `BLOCKED`: something stands in the way (an undecided dispute, a plan without a revision on
 *   the day, a computed line that only a recompute changes).
 * - `PERIOD_LOCKED`: the period is approved or paid; its lines do not change while it is.
 *
 * `details.reason` names the refusal (`CommissionRefusal`). A stale `version` is data's
 * `VERSION_CONFLICT`.
 */
type CommissionErrorCode =
  | "INVALID"
  | "NOT_FOUND"
  | "CONFLICT"
  | "WRONG_STATUS"
  | "BLOCKED"
  | "PERIOD_LOCKED";

/** The refusal behind an error, in its `details.reason`: a sentence of `COMMISSION_TEXTS.errors`. */
type CommissionRefusal = keyof CommissionTexts["errors"];

/** The code of each refusal that is not `INVALID`. */
const COMMISSION_REFUSAL_CODES: Readonly<
  Partial<Record<CommissionRefusal, Exclude<CommissionErrorCode, "INVALID">>>
> = Object.freeze({
  notFound: "NOT_FOUND",
  staffNotFound: "NOT_FOUND",
  planNotFound: "NOT_FOUND",
  periodNotFound: "NOT_FOUND",
  lineNotFound: "NOT_FOUND",
  disputeNotFound: "NOT_FOUND",
  periodOverlaps: "CONFLICT",
  disputeOpen: "CONFLICT",
  payoutExported: "CONFLICT",
  periodChanged: "CONFLICT",
  periodNotComputed: "WRONG_STATUS",
  periodStatus: "WRONG_STATUS",
  periodPaid: "WRONG_STATUS",
  periodCarriedOn: "BLOCKED",
  commissionPaidOut: "BLOCKED",
  periodNoSteps: "WRONG_STATUS",
  approvalStep: "WRONG_STATUS",
  disputeStatus: "WRONG_STATUS",
  targetNotOpen: "WRONG_STATUS",
  payoutNotApproved: "WRONG_STATUS",
  noRevision: "BLOCKED",
  periodHasDisputes: "BLOCKED",
  lineHasDispute: "BLOCKED",
  lineNotManual: "BLOCKED",
  periodLocked: "PERIOD_LOCKED",
});

/** The field errors of a form: field name to the sentence shown under it. */
type FieldErrors = Partial<Record<string, string>>;

/**
 * A refusal with a sentence for the user (`message`, Turkish by default, from the program's
 * texts), a `code` (ORTAK §10), the fields to correct and `details.reason`:
 * `@handijitcom/data`'s `ServiceError`, so the data process's bridge carries it to a screen with
 * its class, code, fields and details. A programmer's mistake (a wrong type, a fact outside its
 * period) is a `TypeError` instead.
 */
class CommissionError extends ServiceError<CommissionErrorCode> {
  constructor(
    message: string,
    code: CommissionErrorCode,
    options: ServiceErrorOptions = {}
  ) {
    super(message, code, options);
    this.name = "CommissionError";
  }
}

/** True for a `CommissionError`, also one from another copy of this package or process. */
const isCommissionError = (value: unknown): value is CommissionError =>
  isServiceError(value, "CommissionError");

/** Whether a form has any field error. */
const hasErrors = (fields: FieldErrors): boolean =>
  Object.values(fields).some((message) => message !== undefined);

/** A form's field errors as the issues a `ServiceError` carries, in the form's order. */
const toFieldIssues = (fields: FieldErrors): FieldIssue[] =>
  Object.entries(fields).flatMap(([field, message]) =>
    message === undefined ? [] : [{ field, message }]
  );

/**
 * A `CommissionError` for a refusal (`reason`, a sentence of `texts.errors`): its sentence with
 * the values filled in, the refusal's code, the fields to correct and `details.reason`.
 */
const commissionError = (
  texts: CommissionTexts,
  reason: CommissionRefusal,
  values: Readonly<Record<string, string | number>> = {},
  fields: FieldErrors = {}
): CommissionError =>
  new CommissionError(
    fillText(texts.errors[reason], values),
    COMMISSION_REFUSAL_CODES[reason] ?? "INVALID",
    { fields: toFieldIssues(fields), details: { reason } }
  );

/** A `CommissionError` rebuilt from a failure that crossed a process. */
const reviveCommissionError = (failure: ServiceFailure): CommissionError =>
  new CommissionError(failure.message, failure.code as CommissionErrorCode, {
    fields: failure.fields,
    details: failure.details,
  });

export {
  COMMISSION_REFUSAL_CODES,
  CommissionError,
  commissionError,
  hasErrors,
  isCommissionError,
  reviveCommissionError,
  toFieldIssues,
};
export type { CommissionErrorCode, CommissionRefusal, FieldErrors };
