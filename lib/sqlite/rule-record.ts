import { compareTr } from "@handijitcom/tr";
import {
  CommissionError,
  isCommissionError,
} from "@handijitcom/domain-commission";
import type {
  Rule,
  RuleInput,
  RuleScope,
} from "@handijitcom/domain-commission";

import type { CommissionService } from "./service";

// The pay rule as an engine's record: what `@handijitcom/engine-kit`'s `serviceRecordOps` needs
// (`RecordService`), over the service. `COMMISSION_RULE_FIELDS` has the fields; a save that leaves
// one out keeps the stored value.

/** A record's row (`RecordServiceRow`). */
type RuleRecordRow = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly version: number;
};

/** A list request (`RecordServiceQuery`). */
type RuleRecordQuery = {
  readonly search: string;
  readonly filters: Readonly<Record<string, unknown>>;
  readonly sort: { readonly field: string; readonly direction: "asc" | "desc" };
  readonly offset: number;
  readonly limit: number;
};

type RuleRecordVersion = { readonly id: string; readonly version: number };

/** The pay rule as engine-kit's `RecordService`. */
type CommissionRuleRecord = {
  readonly list: (query: RuleRecordQuery) => {
    readonly rows: readonly RuleRecordRow[];
    readonly total: number;
  };
  readonly get: (id: string) => RuleRecordRow | null;
  readonly save: (
    save: {
      readonly id: string | null;
      readonly version: number | null;
      readonly values: Readonly<Record<string, unknown>>;
    },
    previous: RuleRecordRow | null
  ) => string;
  readonly remove: (item: RuleRecordVersion) => void;
};

/** Options of `commissionRuleRecord`. */
type CommissionRuleRecordOptions = {
  /**
   * The engine's scope fields by the fact attribute each narrows a rule to
   * (`{ repair_types: "repairType" }`): lists of ids or codes, empty for all.
   */
  readonly scopes?: Readonly<Record<string, string>>;
};

/** The record's field of each rule field a refusal names. */
const FIELD_OF: ReadonlyMap<string, string> = new Map([
  ["ratePpm", "rate"],
  ["minParticipants", "min_participants"],
  ["floorAmount", "floor_amount"],
  ["stageShares", "stage_shares"],
  ["returnWindowDays", "return_window_days"],
  ["staffId", "employee"],
  ["validFrom", "valid_from"],
  ["validUntil", "valid_until"],
]);

const listOf = (value: unknown): readonly string[] =>
  Array.isArray(value) ? (value as string[]) : [];
const orNull = <T>(value: unknown): T | null =>
  value === undefined || value === "" ? null : (value as T | null);
const lower = (text: string): string => text.toLocaleLowerCase("tr");

/** Orders two values of a column, an empty one first. */
const compare = (a: unknown, b: unknown): number => {
  if (typeof a === "string" && typeof b === "string") return compareTr(a, b);
  const [x, y] = [a, b].map((value) =>
    value === null || value === undefined ? -1 : Number(value)
  ) as [number, number];
  return x - y;
};

/** The company's pay rules as a record of an engine (`commission.rule`). */
const commissionRuleRecord = (
  { rules }: Pick<CommissionService, "rules">,
  { scopes = {} }: CommissionRuleRecordOptions = {}
): CommissionRuleRecord => {
  const scopeFields = Object.entries(scopes);

  const rowOf = (rule: Rule): RuleRecordRow => ({
    id: rule.id,
    version: rule.version,
    created_at: rule.createdAt,
    updated_at: rule.updatedAt,
    deleted_at: null,
    name: rule.name,
    method: rule.method,
    basis: rule.basis,
    // A percentage with two decimals over parts per million.
    rate: rule.ratePpm === null ? null : rule.ratePpm / 100,
    amount: rule.amount,
    min_participants: rule.minParticipants,
    floor_amount: rule.floorAmount,
    stage_shares: rule.stageShares.map(({ stage, sharePpm }) => ({
      stage,
      share: sharePpm,
    })),
    return_window_days: rule.returnWindowDays,
    ...Object.fromEntries(
      scopeFields.map(([field, key]) => [field, rule.scope[key] ?? []])
    ),
    employee: rule.staffId,
    valid_from: rule.validFrom,
    valid_until: rule.validUntil,
    active: rule.isActive,
    note: rule.note,
  });

  /** A refusal with the record's field names. */
  const asRecordRefusal = (error: unknown): unknown =>
    !isCommissionError(error) || error.fields.length === 0
      ? error
      : new CommissionError(error.message, error.code, {
          fields: error.fields.flatMap(({ field, message }) => {
            const [name] = field.split(/[.[]/, 1) as [string];
            // The service checks the scopes together: the first one's field says it.
            const own =
              name === "scope"
                ? scopeFields.slice(0, 1).map(([scope]) => scope)
                : [FIELD_OF.get(name) ?? name];
            return own.map((each) => ({ field: each, message }));
          }),
          details: error.details,
          cause: error,
        });

  return Object.freeze({
    list: ({ search, filters, sort, offset, limit }) => {
      const needle = lower(search);
      const direction = sort.direction === "desc" ? -1 : 1;
      const rows = rules
        .list()
        .map(rowOf)
        .filter(
          (row) =>
            lower(row.name as string).includes(needle) &&
            Object.entries(filters).every(([field, wanted]) =>
              wanted === undefined || wanted === null
                ? true
                : Array.isArray(wanted)
                  ? wanted.length === 0 || wanted.includes(row[field])
                  : wanted === row[field]
            )
        )
        .sort((a, b) => direction * compare(a[sort.field], b[sort.field]));
      return { rows: rows.slice(offset, offset + limit), total: rows.length };
    },
    get: (id) => {
      const rule = rules.get(id);
      return rule === null ? null : rowOf(rule);
    },
    save: ({ version, values }, previous) => {
      const stored = previous === null ? null : rules.get(previous.id);
      const before = stored === null ? {} : rowOf(stored);
      const value = (field: string): unknown =>
        Object.hasOwn(values, field)
          ? values[field]
          : (before as Record<string, unknown>)[field];
      const method = value("method") as Rule["method"];
      const rate = orNull<number>(value("rate"));
      const scope: Record<string, readonly string[]> = { ...stored?.scope };
      for (const [field, key] of scopeFields) {
        const chosen = listOf(value(field));
        if (chosen.length > 0) scope[key] = chosen;
        else delete scope[key];
      }
      const isCounted = method === "per_participant";
      const input: RuleInput = {
        ...(previous === null
          ? {}
          : { id: previous.id, version: version as number }),
        name: (value("name") ?? "") as string,
        method,
        basis: (value("basis") ?? "") as string,
        ratePpm: rate === null ? null : Math.round(rate * 100),
        amount: orNull(value("amount")),
        // Another method keeps none of a method's own fields.
        minParticipants: isCounted ? orNull(value("min_participants")) : null,
        floorAmount: isCounted ? orNull(value("floor_amount")) : null,
        stageShares:
          method === "stage_share"
            ? (
                (value("stage_shares") ?? []) as readonly {
                  stage: string;
                  share: number;
                }[]
              ).map(({ stage, share }) => ({ stage, sharePpm: share }))
            : [],
        returnWindowDays: orNull(value("return_window_days")),
        scope: scope satisfies RuleScope,
        staffId: orNull(value("employee")),
        validFrom: orNull(value("valid_from")),
        validUntil: orNull(value("valid_until")),
        isActive: value("active") !== false,
        note: (value("note") ?? "") as string,
      };
      try {
        return rules.save(input).id;
      } catch (error) {
        throw asRecordRefusal(error);
      }
    },
    remove: ({ id, version }) => {
      rules.remove(id, version);
    },
  } satisfies CommissionRuleRecord);
};

export { commissionRuleRecord };
export type {
  CommissionRuleRecord,
  CommissionRuleRecordOptions,
  RuleRecordQuery,
  RuleRecordRow,
  RuleRecordVersion,
};
