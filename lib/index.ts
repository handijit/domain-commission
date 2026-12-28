// The pure entry: the module's vocabularies, texts and errors, the checks of every input, the
// calculation of a period (rules and plans, rounded once at the result), the sample and
// progress figures of the plan screens, and the bridge a screen reaches the service with. It
// loads in Electron's main process, the data process, a renderer and Node alike, and keeps no
// day rules of its own: `@handijitcom/tr` counts the days, `@handijitcom/decimal` splits and rounds
// the kuruş, `@handijitcom/app-kit` fills its texts and `@handijitcom/data` gives its error class and
// id checks.
import {
  asCommissionClient,
  COMMISSION_API_METHODS,
  COMMISSION_ERROR_REVIVERS,
  COMMISSION_WRITE_METHODS,
  createCommissionClient,
  createCommissionDispatcher,
} from "./shared/api-methods";
import {
  calculateBaseLines,
  calculatePlanLines,
  calculateRuleLines,
  carryOutLines,
  draft as lineDraft,
  pickRule,
  rateFor,
  sampleCommission,
  tierProgress,
} from "./shared/calculate";
import {
  ACCRUALS,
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
  TIER_MODES,
} from "./shared/constants";
import {
  COMMISSION_REFUSAL_CODES,
  CommissionError,
  commissionError,
  hasErrors,
  isCommissionError,
  reviveCommissionError,
  toFieldIssues,
} from "./shared/errors";
import { exact, settle } from "./shared/exact";
import {
  COMMISSION_STATEMENT_TEMPLATE_KEY,
  statementDocumentData,
  statementTemplate,
} from "./shared/print";
import {
  commissionPeriodChannels,
  commissionPeriodOperations,
} from "./shared/period-channels";
import { isPeriodMonth, monthDays, periodLabel } from "./shared/period-days";
import { COMMISSION_RULE_FIELDS } from "./shared/rule-fields";
import { targetsFromGoal } from "./shared/targets";
import { COMMISSION_TEXTS } from "./shared/texts";
import {
  validateAdjustmentInput,
  validateDecision,
  validateDisputeInput,
  validatePeriodInput,
  validatePlanInput,
  validateRevisionInput,
  validateRuleInput,
  validateShareInput,
  validateShareTotal,
} from "./shared/validation";

export {
  ACCRUALS,
  asCommissionClient,
  calculateBaseLines,
  calculatePlanLines,
  calculateRuleLines,
  carryOutLines,
  COMMISSION_API_METHODS,
  COMMISSION_CURRENCY,
  COMMISSION_ERROR_REVIVERS,
  COMMISSION_RECORD_TYPES,
  COMMISSION_REFUSAL_CODES,
  COMMISSION_RULE_FIELDS,
  COMMISSION_STATEMENT_TEMPLATE_KEY,
  COMMISSION_TEXTS,
  COMMISSION_WRITE_METHODS,
  CommissionError,
  commissionError,
  commissionPeriodChannels,
  commissionPeriodOperations,
  createCommissionClient,
  createCommissionDispatcher,
  DISPUTE_STATUSES,
  exact,
  hasErrors,
  isCommissionError,
  isPeriodMonth,
  LEAVER_RULES,
  LIMITS,
  LINE_KINDS,
  LINE_ORIGINS,
  LINE_STATES,
  LINE_UNITS,
  monthDays,
  OVERDUE_ACTIONS,
  PERIOD_KINDS,
  PERIOD_STATUSES,
  periodLabel,
  lineDraft,
  pickRule,
  PLAN_BASES,
  PLAN_SCOPES,
  PPM_WHOLE,
  QTY_WHOLE,
  rateFor,
  RECORD_TYPE_PATTERN,
  reviveCommissionError,
  RULE_METHODS,
  sampleCommission,
  settle,
  statementDocumentData,
  statementTemplate,
  targetsFromGoal,
  TIER_MODES,
  tierProgress,
  toFieldIssues,
  validateAdjustmentInput,
  validateDecision,
  validateDisputeInput,
  validatePeriodInput,
  validatePlanInput,
  validateRevisionInput,
  validateRuleInput,
  validateShareInput,
  validateShareTotal,
};
export type {
  CalculationNotes,
  CalculationResult,
  JobEarning,
  LineDraft,
  PlanCalculationInput,
  PriorSale,
  RefundInput,
  RuleCalculationInput,
  RuleData,
  SampleTerms,
  SourceLine,
} from "./shared/calculate";
export type {
  CommissionErrorCode,
  CommissionRefusal,
  FieldErrors,
} from "./shared/errors";
export type { Exact } from "./shared/exact";
export type {
  StatementDocumentData,
  StatementDocumentEntry,
  StatementDocumentInput,
  StatementDocumentLine,
} from "./shared/print";
export type { CommissionTextOverrides, CommissionTexts } from "./shared/texts";
export type {
  CheckedMultiplier,
  CheckedPeriod,
  CheckedPlan,
  CheckedRevision,
  CheckedRule,
  CheckedShare,
  CheckedTier,
} from "./shared/validation";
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
} from "./types/api";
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
} from "./types/ids";
export type * from "./types/model";
export type * from "./types/periods";
