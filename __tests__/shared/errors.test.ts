import { describe, expect, test } from "vitest";

import {
  COMMISSION_REFUSAL_CODES,
  COMMISSION_TEXTS,
  commissionError,
  toFieldIssues,
} from "../../lib/index";
import type { CommissionRefusal } from "../../lib/index";

// Every refusal carries one of ORTAK §10's codes and names itself in `details.reason`.
const ORTAK_CODES = [
  "INVALID",
  "NOT_FOUND",
  "CONFLICT",
  "WRONG_STATUS",
  "BLOCKED",
  "PERIOD_LOCKED",
];

describe("refusals", () => {
  test("each reason has an ORTAK code; LIMIT_REACHED is never used", () => {
    for (const reason of Object.keys(
      COMMISSION_TEXTS.errors
    ) as CommissionRefusal[]) {
      const error = commissionError(COMMISSION_TEXTS, reason, {
        label: "Kasım",
        next: "Aralık",
        status: "x",
        step: "sales",
        name: "Plan",
        day: "2026-11-01",
        ref: "F1",
      });
      expect(ORTAK_CODES, reason).toContain(error.code);
      expect(error.details).toEqual({ reason });
      expect(error.message).not.toContain("{");
    }
    expect(commissionError(COMMISSION_TEXTS, "invalid").code).toBe("INVALID");
    expect(Object.values(COMMISSION_REFUSAL_CODES)).not.toContain(
      "LIMIT_REACHED"
    );
    expect(COMMISSION_REFUSAL_CODES.periodLocked).toBe("PERIOD_LOCKED");
  });

  test("field errors keep the form's order and skip cleared fields", () => {
    expect(toFieldIssues({ name: "a", note: undefined, amount: "b" })).toEqual([
      { field: "name", message: "a" },
      { field: "amount", message: "b" },
    ]);
  });
});
