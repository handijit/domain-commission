// The data process's entry: the module's tables, the service over the host's data context, and
// what an engine puts over it (its periods with their operations, the rule record). It loads where `node:sqlite` runs and reaches the pure entry by the
// package's published name.
export {
  COMMISSION_MODULE,
  COMMISSION_LINE_INDEX_SQL,
  COMMISSION_RULE_BASIS_SQL,
  COMMISSION_SCHEMA_SQL,
  COMMISSION_SCHEMA_STEPS,
  COMMISSION_SCHEMA_VERSION,
  commissionSchemaVersion,
  migrateCommissionSchema,
} from "./sqlite/schema";
export type { MigrateCommissionOptions } from "./sqlite/schema";
export { createCommissionService } from "./sqlite/service";
export type { CommissionService } from "./sqlite/service";
export type {
  CommissionServiceOptions,
  CommissionStaff,
  CommissionStaffPort,
} from "./sqlite/context";
export { commissionPeriods } from "./sqlite/period-flow";
export type { CommissionPeriodsOptions } from "./sqlite/period-flow";
export { commissionPeriodOps } from "./sqlite/period-ops";
export type { CommissionPeriodOpsOptions } from "./sqlite/period-ops";
export { commissionRuleRecord } from "./sqlite/rule-record";
export type {
  CommissionRuleRecord,
  CommissionRuleRecordOptions,
  RuleRecordQuery,
  RuleRecordRow,
  RuleRecordVersion,
} from "./sqlite/rule-record";
export type { SubjectMove, SubjectMover } from "./sqlite/subject-move";
export { COMMISSION_TABLES } from "./sqlite/tables";
