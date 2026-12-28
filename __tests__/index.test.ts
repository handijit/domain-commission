import { EMPLOYEE_RECORD_TYPES } from "@handijitcom/domain-employee";
import { describe, expect, test } from "vitest";

import * as pure from "../lib/index";
import * as sqlite from "../lib/sqlite";

// The public surface of every entry, name for name (NPM_PACKAGE.md section 12): a name missing
// or added here is a breaking change or a new feature, never an accident.

describe("entries", () => {
  test("the pure entry", () => {
    expect(Object.keys(pure).sort()).toEqual([
      "ACCRUALS",
      "COMMISSION_API_METHODS",
      "COMMISSION_CURRENCY",
      "COMMISSION_ERROR_REVIVERS",
      "COMMISSION_RECORD_TYPES",
      "COMMISSION_REFUSAL_CODES",
      "COMMISSION_RULE_FIELDS",
      "COMMISSION_STATEMENT_TEMPLATE_KEY",
      "COMMISSION_TEXTS",
      "COMMISSION_WRITE_METHODS",
      "CommissionError",
      "DISPUTE_STATUSES",
      "LEAVER_RULES",
      "LIMITS",
      "LINE_KINDS",
      "LINE_ORIGINS",
      "LINE_STATES",
      "LINE_UNITS",
      "OVERDUE_ACTIONS",
      "PERIOD_KINDS",
      "PERIOD_STATUSES",
      "PLAN_BASES",
      "PLAN_SCOPES",
      "PPM_WHOLE",
      "QTY_WHOLE",
      "RECORD_TYPE_PATTERN",
      "RULE_METHODS",
      "TIER_MODES",
      "asCommissionClient",
      "calculateBaseLines",
      "calculatePlanLines",
      "calculateRuleLines",
      "carryOutLines",
      "commissionError",
      "commissionPeriodChannels",
      "commissionPeriodOperations",
      "createCommissionClient",
      "createCommissionDispatcher",
      "exact",
      "hasErrors",
      "isCommissionError",
      "isPeriodMonth",
      "lineDraft",
      "monthDays",
      "periodLabel",
      "pickRule",
      "rateFor",
      "reviveCommissionError",
      "sampleCommission",
      "settle",
      "statementDocumentData",
      "statementTemplate",
      "targetsFromGoal",
      "tierProgress",
      "toFieldIssues",
      "validateAdjustmentInput",
      "validateDecision",
      "validateDisputeInput",
      "validatePeriodInput",
      "validatePlanInput",
      "validateRevisionInput",
      "validateRuleInput",
      "validateShareInput",
      "validateShareTotal",
    ]);
    expect(pure.COMMISSION_RECORD_TYPES.line).toBe("commission.line");
  });

  test("the sqlite entry", () => {
    expect(Object.keys(sqlite).sort()).toEqual([
      "COMMISSION_LINE_INDEX_SQL",
      "COMMISSION_MODULE",
      "COMMISSION_RULE_BASIS_SQL",
      "COMMISSION_SCHEMA_SQL",
      "COMMISSION_SCHEMA_STEPS",
      "COMMISSION_SCHEMA_VERSION",
      "COMMISSION_TABLES",
      "commissionPeriodOps",
      "commissionPeriods",
      "commissionRuleRecord",
      "commissionSchemaVersion",
      "createCommissionService",
      "migrateCommissionSchema",
    ]);
  });

  test("a goal target names staff and units as domain-employee does", () => {
    const team = pure.targetsFromGoal(
      [
        { subject: { type: EMPLOYEE_RECORD_TYPES.staff, id: "a" }, value: 1 },
        {
          subject: { type: EMPLOYEE_RECORD_TYPES.department, id: "u" },
          value: 2,
        },
      ],
      { scope: "team", participants: [{ staffId: "a", unitId: "u" }] }
    );
    expect(team.targets).toEqual([
      { staffId: "a", productGroup: null, value: 2 },
    ]);
    expect(team.unused.map((item) => item.reason)).toEqual(["duplicate"]);
  });
});
