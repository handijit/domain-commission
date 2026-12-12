import { isCommissionError } from "../../lib/index";
import type { CommissionError } from "../../lib/index";

/** The `CommissionError` the call throws; fails the test when it throws something else or nothing. */
const refusal = (call: () => unknown): CommissionError => {
  try {
    call();
  } catch (error) {
    if (isCommissionError(error)) return error;
    throw error;
  }
  throw new Error("expected a CommissionError, nothing was thrown");
};

/** A refusal's field errors as a form shows them: field name to sentence. */
const fieldsOf = (error: CommissionError): Record<string, string> =>
  Object.fromEntries(
    (error.fields ?? []).map((issue) => [issue.field, issue.message])
  );

export { fieldsOf, refusal };
