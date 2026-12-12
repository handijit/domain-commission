import { mergeTexts } from "@handijitcom/app-kit";
import { isId } from "@handijitcom/data";
import type { Row } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type { Staff } from "@handijitcom/domain-employee";
import type {
  DataContext,
  SqlStatement,
  SqlValue,
  Store,
  Transaction,
} from "@handijitcom/data/sqlite";

import {
  COMMISSION_TEXTS,
  commissionError,
  hasErrors,
} from "@handijitcom/domain-commission";
import type {
  CommissionRefusal,
  CommissionEvent,
  CommissionTextOverrides,
  CommissionTexts,
  FieldErrors,
} from "@handijitcom/domain-commission";

import { COMMISSION_TABLES } from "./tables";

/** A staff member as the service reads it: `domain-employee`'s card (`service.staff`). */
type CommissionStaff = Pick<Staff, "id" | "name" | "code" | "leftOn">;

/** The staff cards of `@handijitcom/domain-employee` (`createEmployeeService(...).staff`). */
type CommissionStaffPort = {
  /**
   * A card by id; `{ deleted: true }` also returns a deleted card (a past period's statement and
   * extra payment list still name its staff member).
   */
  get: (id: string, options?: { deleted?: boolean }) => CommissionStaff | null;
};

/** Options of `createCommissionService`. */
type CommissionServiceOptions = {
  /**
   * The staff cards of `@handijitcom/domain-employee` (required): a rule, a share, a line and an
   * extra payment name a staff member; the statement and the payroll list show their name and
   * personnel number, and the leaver rule reads the day they left.
   */
  staff: CommissionStaffPort;
  /** The program's words over `COMMISSION_TEXTS` (app-kit's `mergeTexts`). */
  texts?: CommissionTextOverrides;
  /** Told of every computed, approved and paid period, decision and export, in its transaction. */
  onEvent?: (event: CommissionEvent) => void;
};

/** The record stores of the module's tables (`@handijitcom/data`'s `createStore`). */
type CommissionStores = {
  [Key in Exclude<keyof typeof COMMISSION_TABLES, "schema">]: Store;
};

/** What the parts of the service share. */
type Context = {
  data: DataContext;
  get: <T>(sql: string, ...params: SqlValue[]) => T | undefined;
  all: <T>(sql: string, ...params: SqlValue[]) => T[];
  tx: Transaction;
  stores: CommissionStores;
  texts: CommissionTexts;
  emit: (event: CommissionEvent) => void;
  fail: (
    code: CommissionRefusal,
    values?: Readonly<Record<string, string | number>>,
    fields?: FieldErrors
  ) => never;
  /** Refuses with `INVALID` when the form has errors. */
  invalid: (fields: FieldErrors) => void;
  /** A staff card, or `staffNotFound`; `{ deleted: true }` also takes a deleted card. */
  staff: (id: string, options?: { deleted?: boolean }) => CommissionStaff;
  /** A live row of a table by id, or the reason's refusal. */
  row: <T>(table: string, id: unknown, reason: CommissionRefusal) => T;
};

const createContext = (
  data: DataContext,
  options: CommissionServiceOptions
): Context => {
  if (typeof options?.staff?.get !== "function")
    throw new TypeError(
      "createCommissionService: the staff option (domain-employee's staff) is required"
    );
  const texts = mergeTexts(COMMISSION_TEXTS, options.texts);
  // Prepared once per SQL text: the service's statements are a fixed set.
  const statements = new Map<string, SqlStatement>();
  const prepare = (sql: string): SqlStatement => {
    let statement = statements.get(sql);
    if (statement === undefined) {
      statement = data.db.prepare(sql);
      statements.set(sql, statement);
    }
    return statement;
  };
  const stores = Object.fromEntries(
    Object.entries(COMMISSION_TABLES)
      .filter(([key]) => key !== "schema")
      .map(([key, table]) => [key, createStore<Row>(data, table)])
  ) as CommissionStores;
  const fail: Context["fail"] = (reason, values = {}, fields = {}) => {
    throw commissionError(texts, reason, values, fields);
  };
  const get: Context["get"] = <T>(sql: string, ...params: SqlValue[]) =>
    prepare(sql).get(...params) as T | undefined;
  return {
    data,
    get,
    all: <T>(sql: string, ...params: SqlValue[]) =>
      prepare(sql).all(...params) as T[],
    tx: data.transaction,
    stores,
    texts,
    emit: (event) => options.onEvent?.(event),
    fail,
    invalid: (fields) => {
      if (hasErrors(fields)) fail("invalid", {}, fields);
    },
    staff: (id, read) =>
      (typeof id === "string" && isId(id)
        ? read?.deleted === true
          ? options.staff.get(id, { deleted: true })
          : options.staff.get(id)
        : null) ?? fail("staffNotFound"),
    row: <T>(table: string, id: unknown, reason: CommissionRefusal): T =>
      (typeof id === "string" && isId(id)
        ? get<T>(
            `SELECT * FROM ${table} WHERE id = ? AND deleted_at IS NULL`,
            id
          )
        : undefined) ?? fail(reason),
  };
};

/** A JSON column's value. */
const parse = <T>(text: string): T => JSON.parse(text) as T;

export { createContext, parse };
export type {
  CommissionServiceOptions,
  CommissionStaff,
  CommissionStaffPort,
  Context,
};
