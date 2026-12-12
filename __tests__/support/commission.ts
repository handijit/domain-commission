import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import {
  createPartyStore,
  migratePartySchema,
} from "@handijitcom/domain-party/sqlite";
import {
  createEmployeeService,
  migrateEmployeeSchema,
} from "@handijitcom/domain-employee/sqlite";

import type { CommissionEvent } from "../../lib/index";
import type { CommissionServiceOptions } from "../../lib/sqlite";
import {
  createCommissionService,
  migrateCommissionSchema,
} from "../../lib/sqlite";

/** 12 November 2026, 10:00 in Istanbul. */
const NOW = Date.parse("2026-11-12T07:00:00.000Z");

/** The signed-in user of every setup. */
const ACTOR = "0193a3c4-7e21-7a3b-9c4d-0000000000aa";

/** An id no record has, a UUIDv7. */
const MISSING = "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c7f";

/** A fresh database with data's, party's, employee's and this module's tables. */
const openDb = (path = ":memory:"): DatabaseSync => {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON");
  migrateDataTables(db);
  migratePartySchema(db);
  migrateEmployeeSchema(db);
  migrateCommissionSchema(db);
  return db;
};

type SetupOptions = Partial<CommissionServiceOptions> & {
  path?: string;
  start?: number;
};

/**
 * The service over a fresh database with domain-party's contacts and domain-employee's real
 * staff cards as its port, a clock at `NOW` (each write 1 ms later), signed in as `ACTOR`, and
 * every event remembered.
 */
const setup = (options: SetupOptions = {}) => {
  const { path, start, ...rest } = options;
  const db = openDb(path);
  let time = start ?? NOW;
  const data: DataContext = createDataContext(db, {
    now: () => time,
    actor: () => ACTOR,
  });
  const party = createPartyStore(data);
  const employee = createEmployeeService(data, { contacts: party.contacts });
  const events: CommissionEvent[] = [];
  const service = createCommissionService(data, {
    staff: employee.staff,
    onEvent: (event) => events.push(event),
    ...rest,
  });
  /** A staff card over a new contact. */
  const hire = (name: string, input: Record<string, unknown> = {}) =>
    employee.staff.save({
      contactId: party.contacts.save({ kind: "employee", name }).id,
      ...input,
    });
  /** A customer contact. */
  const customer = (name: string) =>
    party.contacts.save({ kind: "customer", name });
  return {
    db,
    data,
    party,
    employee,
    events,
    service,
    hire,
    customer,
    tick: (ms = 1) => {
      time += ms;
    },
  };
};

export { ACTOR, MISSING, NOW, openDb, setup };
