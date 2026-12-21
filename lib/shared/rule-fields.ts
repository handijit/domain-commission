import { COMMISSION_TEXTS } from "./texts";

// The fields of the rule record (`/sqlite`'s `commissionRuleRecord`) as
// `@handijitcom/engine-kit`'s `defineRecord` takes them. An engine picks the ones its form shows,
// leaves out the methods it has no measure for and adds its scopes (`scopes`). Plain data.

const { method } = COMMISSION_TEXTS.labels;

/** The fields `commissionRuleRecord` reads and writes, by name, besides an engine's scopes. */
const COMMISSION_RULE_FIELDS = Object.freeze({
  name: { kind: "text", label: "Ad", required: true, search: true },
  method: {
    kind: "choice",
    label: "Tür",
    required: true,
    default: "percent",
    options: [
      { value: "percent", label: method.percent },
      { value: "per_job", label: method.per_job },
      { value: "hourly", label: method.hourly },
      { value: "per_session", label: method.per_session },
      { value: "per_participant", label: method.per_participant },
      { value: "stage_share", label: method.stage_share },
    ],
  },
  /** What it is paid on: an engine with more than one gives it as a `choice` of its codes. */
  basis: { kind: "text", label: "Taban" },
  /** A percentage: 1000 is 10 %. */
  rate: { kind: "number", label: "Oran", scale: "pct2", min: 0 },
  amount: { kind: "number", label: "Tutar", scale: "kurus", min: 0 },
  min_participants: { kind: "integer", label: "En az katılımcı", min: 1 },
  floor_amount: {
    kind: "number",
    label: "Daha azında ödenen",
    scale: "kurus",
    min: 0,
  },
  /** A stage's code and its percentage with four decimals (20 % is 200000). */
  stage_shares: {
    kind: "rows",
    label: "Aşama payları",
    columns: {
      stage: { kind: "text", label: "Aşama kodu", required: true },
      share: {
        kind: "number",
        label: "Pay (%)",
        scale: "qty4",
        min: 0,
        max: 1_000_000,
        required: true,
      },
    },
    maxRows: 20,
  },
  return_window_days: {
    kind: "integer",
    label: "Geri dönüş penceresi (gün)",
    min: 1,
    max: 3650,
  },
  /** Empty: everyone. */
  employee: {
    kind: "ref",
    label: "Personel",
    record: "employee",
    display: "name",
    table: "employee_staff",
  },
  valid_from: { kind: "date", label: "Başlangıç" },
  valid_until: { kind: "date", label: "Bitiş" },
  active: { kind: "boolean", label: "Etkin", default: true },
  note: { kind: "text", label: "Not", multiline: true },
} as const);

export { COMMISSION_RULE_FIELDS };
