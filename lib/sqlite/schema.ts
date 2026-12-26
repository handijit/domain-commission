import {
  COMMON_COLUMNS_SQL,
  migrateModule,
  moduleSchemaVersion,
  SEARCH_COLUMN_SQL,
} from "@handijitcom/data/sqlite";
import type { SqlConnection, Transaction } from "@handijitcom/data/sqlite";

import { COMMISSION_TABLES } from "./tables";

const BOOLEAN = (column: string, fallback: 0 | 1): string =>
  `${column} INTEGER NOT NULL DEFAULT ${String(fallback)} CHECK (${column} IN (0, 1))`;
const MAYBE_BOOLEAN = (column: string): string =>
  `${column} INTEGER CHECK (${column} IS NULL OR ${column} IN (0, 1))`;
const CURRENCY =
  "currency TEXT NOT NULL DEFAULT 'TRY' CHECK (currency = 'TRY')";
const JSON_ARRAY = (column: string): string =>
  `${column} TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(${column}) AND json_type(${column}) = 'array')`;
const PPM = (column: string, nullable = true): string =>
  `${column} INTEGER${nullable ? "" : " NOT NULL"} CHECK (${column} IS NULL OR ${column} BETWEEN 0 AND 100000000)`;
const DAY = (column: string, nullable = true): string =>
  `${column} TEXT${nullable ? "" : " NOT NULL"} CHECK (${column} IS NULL OR length(${column}) = 10)`;

/**
 * The module's tables, schema step 1 (declared in `COMMISSION_TABLES` with the later steps).
 *
 * - Main tables carry the common columns: a UUIDv7 `id`, `version`, ISO 8601 `created_at` and
 *   `updated_at`, and `deleted_at`.
 * - A staff member points at `domain-employee`'s `employee_staff` and a customer at
 *   `domain-party`'s `party_contact` (the dependency's direction, ORTAK §2): their tables
 *   are migrated before these.
 * - Amounts are kuruş in lira (`currency` pinned to TRY), rates and shares parts per million,
 *   quantities ten thousandths (ORTAK §4).
 * - Non-overlapping periods, one open dispute per line and one extra payment row per period and
 *   staff member are the service's rules, not unique indexes: two computers may each add one
 *   before they sync, and the merge must not refuse the package.
 * - A line of an approved period never changes: the service refuses it; a correction is a
 *   difference line in a later period.
 * - A plan's revisions and a period's lines are its parts: `parts_changes` counts their writes
 *   outside the record's own update (a new revision, a hand-written line), so such a write moves
 *   the record's version and a form that read it before is refused (ORTAK §3).
 */
const COMMISSION_SCHEMA_SQL = `
CREATE TABLE commission_rule (
  ${COMMON_COLUMNS_SQL},
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  staff_id TEXT REFERENCES employee_staff (id),
  method TEXT NOT NULL
    CHECK (method IN ('percent', 'per_job', 'hourly', 'per_session', 'per_participant', 'stage_share')),
  ${PPM("rate_ppm")},
  amount INTEGER CHECK (amount IS NULL OR amount >= 0),
  min_participants INTEGER CHECK (min_participants IS NULL OR min_participants >= 1),
  floor_amount INTEGER CHECK (floor_amount IS NULL OR floor_amount >= 0),
  return_window_days INTEGER CHECK (return_window_days IS NULL OR return_window_days >= 1),
  ${JSON_ARRAY("stage_shares")},
  scope TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(scope) AND json_type(scope) = 'object'),
  ${DAY("valid_from")},
  ${DAY("valid_until")},
  ${BOOLEAN("is_active", 1)},
  ${CURRENCY},
  note TEXT NOT NULL DEFAULT '',
  ${SEARCH_COLUMN_SQL},
  CHECK (valid_from IS NULL OR valid_until IS NULL OR valid_until >= valid_from)
);
CREATE INDEX commission_rule_staff_idx ON commission_rule (staff_id) WHERE deleted_at IS NULL;

CREATE TABLE commission_plan (
  ${COMMON_COLUMNS_SQL},
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  scope TEXT NOT NULL CHECK (scope IN ('individual', 'team')),
  scope_label TEXT NOT NULL DEFAULT '',
  period_kind TEXT NOT NULL CHECK (period_kind IN ('day', 'month', 'quarter', 'custom')),
  ${BOOLEAN("is_active", 1)},
  note TEXT NOT NULL DEFAULT '',
  parts_changes INTEGER NOT NULL DEFAULT 0 CHECK (parts_changes >= 0),
  ${SEARCH_COLUMN_SQL}
);

CREATE TABLE commission_plan_revision (
  ${COMMON_COLUMNS_SQL},
  plan_id TEXT NOT NULL REFERENCES commission_plan (id),
  revision_no INTEGER NOT NULL CHECK (revision_no >= 1),
  ${DAY("valid_from", false)},
  ${DAY("valid_until")},
  basis TEXT NOT NULL CHECK (basis IN ('revenue', 'gross_profit', 'quantity')),
  accrual TEXT NOT NULL CHECK (accrual IN ('invoice', 'collection')),
  clawback_days INTEGER CHECK (clawback_days IS NULL OR clawback_days >= 0),
  leaver_rule TEXT NOT NULL CHECK (leaver_rule IN ('pay', 'forfeit')),
  overdue_days INTEGER CHECK (overdue_days IS NULL OR overdue_days >= 1),
  overdue_action TEXT CHECK (overdue_action IS NULL OR overdue_action IN ('hold', 'forfeit')),
  tier_mode TEXT NOT NULL CHECK (tier_mode IN ('whole', 'excess')),
  ${PPM("rate_ppm")},
  unit_amount INTEGER CHECK (unit_amount IS NULL OR unit_amount >= 0),
  ${JSON_ARRAY("approval_steps")},
  finance_threshold_amount INTEGER
    CHECK (finance_threshold_amount IS NULL OR finance_threshold_amount >= 0),
  ${CURRENCY},
  CHECK (valid_until IS NULL OR valid_until >= valid_from)
);
CREATE INDEX commission_plan_revision_plan_idx ON commission_plan_revision (plan_id, revision_no)
  WHERE deleted_at IS NULL;

CREATE TABLE commission_tier (
  ${COMMON_COLUMNS_SQL},
  revision_id TEXT NOT NULL REFERENCES commission_plan_revision (id),
  ${PPM("from_ppm", false)},
  ${PPM("to_ppm")},
  ${PPM("rate_ppm")},
  unit_amount INTEGER CHECK (unit_amount IS NULL OR unit_amount >= 0),
  ${CURRENCY},
  CHECK (to_ppm IS NULL OR to_ppm > from_ppm)
);
CREATE INDEX commission_tier_revision_idx ON commission_tier (revision_id, from_ppm)
  WHERE deleted_at IS NULL;

CREATE TABLE commission_multiplier (
  ${COMMON_COLUMNS_SQL},
  revision_id TEXT NOT NULL REFERENCES commission_plan_revision (id),
  product_group TEXT NOT NULL CHECK (length(product_group) BETWEEN 1 AND 80),
  ${PPM("multiplier_ppm", false)},
  ${DAY("valid_from")},
  ${DAY("valid_until")},
  CHECK (valid_from IS NULL OR valid_until IS NULL OR valid_until >= valid_from)
);
CREATE INDEX commission_multiplier_revision_idx ON commission_multiplier (revision_id)
  WHERE deleted_at IS NULL;

CREATE TABLE commission_share (
  ${COMMON_COLUMNS_SQL},
  customer_id TEXT REFERENCES party_contact (id),
  source_type TEXT,
  source_id TEXT,
  staff_id TEXT NOT NULL REFERENCES employee_staff (id),
  share_ppm INTEGER NOT NULL CHECK (share_ppm BETWEEN 1 AND 1000000),
  ${DAY("valid_from")},
  ${DAY("valid_until")},
  CHECK ((source_type IS NULL) = (source_id IS NULL)),
  CHECK ((customer_id IS NULL) <> (source_id IS NULL)),
  CHECK (valid_from IS NULL OR valid_until IS NULL OR valid_until >= valid_from)
);
CREATE INDEX commission_share_customer_idx ON commission_share (customer_id)
  WHERE deleted_at IS NULL AND customer_id IS NOT NULL;
CREATE INDEX commission_share_source_idx ON commission_share (source_type, source_id)
  WHERE deleted_at IS NULL AND source_id IS NOT NULL;

CREATE TABLE commission_period (
  ${COMMON_COLUMNS_SQL},
  plan_id TEXT REFERENCES commission_plan (id),
  plan_revision_id TEXT REFERENCES commission_plan_revision (id),
  kind TEXT NOT NULL CHECK (kind IN ('day', 'month', 'quarter', 'custom')),
  label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 80),
  ${DAY("starts_on", false)},
  ${DAY("ends_on", false)},
  status TEXT NOT NULL CHECK (status IN ('open', 'computed', 'in_approval', 'approved', 'paid')),
  ${JSON_ARRAY("approval_steps")},
  ${JSON_ARRAY("approvals")},
  computed_at TEXT,
  approved_at TEXT,
  ${DAY("paid_on")},
  payment_ref TEXT,
  parts_changes INTEGER NOT NULL DEFAULT 0 CHECK (parts_changes >= 0),
  ${SEARCH_COLUMN_SQL},
  CHECK (ends_on >= starts_on)
);
CREATE INDEX commission_period_span_idx ON commission_period (plan_id, starts_on)
  WHERE deleted_at IS NULL;

CREATE TABLE commission_line (
  ${COMMON_COLUMNS_SQL},
  period_id TEXT NOT NULL REFERENCES commission_period (id),
  staff_id TEXT NOT NULL REFERENCES employee_staff (id),
  kind TEXT NOT NULL
    CHECK (kind IN ('base', 'deduction', 'clawback', 'carry_in', 'carry_out', 'adjustment')),
  origin TEXT NOT NULL CHECK (origin IN ('computed', 'manual')),
  rule_id TEXT REFERENCES commission_rule (id),
  plan_revision_id TEXT REFERENCES commission_plan_revision (id),
  source_type TEXT,
  source_id TEXT,
  job_type TEXT,
  job_id TEXT,
  ${DAY("date", false)},
  base_amount INTEGER NOT NULL DEFAULT 0,
  quantity INTEGER,
  unit TEXT CHECK (unit IS NULL OR unit IN ('minute', 'session', 'participant', 'job', 'item')),
  ${PPM("rate_ppm")},
  unit_amount INTEGER,
  ${PPM("multiplier_ppm")},
  tier_no INTEGER CHECK (tier_no IS NULL OR tier_no >= 1),
  earned_amount INTEGER NOT NULL DEFAULT 0,
  amount INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('normal', 'held', 'forfeited')),
  ref_type TEXT,
  ref_id TEXT,
  ${CURRENCY},
  note TEXT NOT NULL DEFAULT '',
  CHECK ((source_type IS NULL) = (source_id IS NULL)),
  CHECK ((job_type IS NULL) = (job_id IS NULL)),
  CHECK ((ref_type IS NULL) = (ref_id IS NULL))
);
CREATE INDEX commission_line_period_idx ON commission_line (period_id, staff_id)
  WHERE deleted_at IS NULL;
CREATE INDEX commission_line_source_idx ON commission_line (source_type, source_id, staff_id)
  WHERE deleted_at IS NULL AND source_id IS NOT NULL;
CREATE INDEX commission_line_job_idx ON commission_line (job_type, job_id)
  WHERE deleted_at IS NULL AND job_id IS NOT NULL;
CREATE INDEX commission_line_ref_idx ON commission_line (ref_type, ref_id)
  WHERE deleted_at IS NULL AND ref_id IS NOT NULL;

CREATE TABLE commission_dispute (
  ${COMMON_COLUMNS_SQL},
  line_id TEXT NOT NULL REFERENCES commission_line (id),
  period_id TEXT NOT NULL REFERENCES commission_period (id),
  staff_id TEXT NOT NULL REFERENCES employee_staff (id),
  reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 1000),
  attachment_id TEXT,
  status TEXT NOT NULL
    CHECK (status IN ('open', 'manager_review', 'finance_review', 'accepted', 'rejected')),
  ${MAYBE_BOOLEAN("manager_accepted")},
  manager_note TEXT NOT NULL DEFAULT '',
  manager_by TEXT,
  ${MAYBE_BOOLEAN("finance_accepted")},
  finance_note TEXT NOT NULL DEFAULT '',
  finance_by TEXT,
  correction_amount INTEGER,
  target_period_id TEXT REFERENCES commission_period (id),
  adjustment_line_id TEXT REFERENCES commission_line (id),
  ${CURRENCY},
  ${SEARCH_COLUMN_SQL}
);
CREATE INDEX commission_dispute_line_idx ON commission_dispute (line_id) WHERE deleted_at IS NULL;
CREATE INDEX commission_dispute_period_idx ON commission_dispute (period_id, status)
  WHERE deleted_at IS NULL;

CREATE TABLE commission_extra_payment (
  ${COMMON_COLUMNS_SQL},
  period_id TEXT NOT NULL REFERENCES commission_period (id),
  staff_id TEXT NOT NULL REFERENCES employee_staff (id),
  staff_code TEXT,
  staff_name TEXT NOT NULL,
  pay_code TEXT NOT NULL CHECK (length(pay_code) BETWEEN 1 AND 40),
  amount INTEGER NOT NULL CHECK (amount > 0),
  exported_at TEXT,
  export_ref TEXT,
  ${CURRENCY},
  CHECK ((exported_at IS NULL) = (export_ref IS NULL))
);
CREATE INDEX commission_extra_payment_period_idx ON commission_extra_payment (period_id)
  WHERE deleted_at IS NULL;
`;

/**
 * Step 2: what a rule is paid on, a code of the engine's; the rules already there keep the
 * engine's usual one.
 */
const COMMISSION_RULE_BASIS_SQL = `
ALTER TABLE commission_rule ADD COLUMN basis TEXT NOT NULL DEFAULT '' CHECK (length(basis) <= 40);
`;

/** Step 3: what is carried on is found without reading every line of every month. */
const COMMISSION_LINE_INDEX_SQL = `
CREATE INDEX commission_line_carry_idx ON commission_line (period_id)
  WHERE deleted_at IS NULL AND kind = 'carry_out';
`;

const COMMISSION_SCHEMA_STEPS: readonly string[] = [
  COMMISSION_SCHEMA_SQL,
  COMMISSION_RULE_BASIS_SQL,
  COMMISSION_LINE_INDEX_SQL,
];

/** The version this package's service expects. */
const COMMISSION_SCHEMA_VERSION = COMMISSION_SCHEMA_STEPS.length;

/** Options of `migrateCommissionSchema`. */
type MigrateCommissionOptions = {
  /** The host's transaction helper; default savepoints, which nest in the host's transaction. */
  transaction?: Transaction;
};

/**
 * Brings the module's tables to `COMMISSION_SCHEMA_VERSION` with `@handijitcom/data`'s module
 * migration (`migrateModule`, version in `commission_schema`), inside one transaction.
 * Idempotent. Call it from a step of the host's migration chain after `migrateDataTables`,
 * `domain-party`'s and `domain-employee`'s migrations, never on its own at start-up. A database
 * newer than this package throws data's `SchemaTooNewError` instead of being changed.
 */
const migrateCommissionSchema = (
  db: SqlConnection,
  { transaction }: MigrateCommissionOptions = {}
): { from: number; to: number } =>
  migrateModule(db, {
    name: "commission",
    steps: COMMISSION_SCHEMA_STEPS,
    ...(transaction === undefined ? {} : { transaction }),
  });

/**
 * The module as an engine's migration chain takes it (`@handijitcom/engine-kit`'s
 * `defineEngineModule`): its name, layer, tables and steps, after `party` and `employee` (a share
 * points at a contact, a rule, a line and a share at a staff card). `commission_schema`, the
 * version table, is among the tables.
 */
const COMMISSION_MODULE = Object.freeze({
  name: "commission",
  layer: "domain",
  tables: Object.freeze(Object.values(COMMISSION_TABLES)),
  steps: COMMISSION_SCHEMA_STEPS,
  after: Object.freeze(["party", "employee"]),
} as const);

/** The version of the module's tables in `db` (0: none). Reads only. */
const commissionSchemaVersion = (db: SqlConnection): number =>
  moduleSchemaVersion(db, "commission");

export {
  COMMISSION_LINE_INDEX_SQL,
  COMMISSION_MODULE,
  COMMISSION_RULE_BASIS_SQL,
  COMMISSION_SCHEMA_SQL,
  COMMISSION_SCHEMA_STEPS,
  COMMISSION_SCHEMA_VERSION,
  commissionSchemaVersion,
  migrateCommissionSchema,
};
export type { MigrateCommissionOptions };
