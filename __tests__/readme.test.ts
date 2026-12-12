import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import {
  createEmployeeService,
  migrateEmployeeSchema,
} from "@handijitcom/domain-employee/sqlite";
import {
  createPartyStore,
  migratePartySchema,
} from "@handijitcom/domain-party/sqlite";
import { expect, test } from "vitest";

import {
  createCommissionService,
  migrateCommissionSchema,
} from "../lib/sqlite";

// The README's quick start, as written there.
test("quick start", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  migrateDataTables(db);
  migratePartySchema(db);
  migrateEmployeeSchema(db);
  migrateCommissionSchema(db);
  const data = createDataContext(db);
  const party = createPartyStore(data);
  const employee = createEmployeeService(data, { contacts: party.contacts });
  const commission = createCommissionService(data, { staff: employee.staff });

  const ali = employee.staff.save({
    contactId: party.contacts.save({
      kind: "employee",
      name: "Ali Usta",
      openAccount: false,
    }).id,
  });
  commission.rules.save({
    name: "İşçilik cirosu %12,5",
    method: "percent",
    ratePpm: 125_000,
    returnWindowDays: 30,
  });
  const november = commission.periods.create({
    startsOn: "2026-11-01",
    endsOn: "2026-11-30",
    label: "Kasım 2026",
  });
  const { period } = commission.periods.compute(november.id, november.version, {
    facts: [
      {
        staffId: ali.id,
        date: "2026-11-12",
        sourceType: "commercialdocument.line",
        sourceId: "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c7f",
        amount: 123_460,
      },
    ],
  });
  expect(period.totalAmount).toBe(15_433);
});
