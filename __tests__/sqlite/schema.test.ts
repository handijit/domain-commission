import { DatabaseSync } from "node:sqlite";

import {
  createTableRegistry,
  DATA_TABLES,
  SchemaTooNewError,
} from "@handijitcom/data";
import { migrateDataTables } from "@handijitcom/data/sqlite";
import {
  PARTY_TABLES,
  migratePartySchema,
} from "@handijitcom/domain-party/sqlite";
import {
  EMPLOYEE_TABLES,
  migrateEmployeeSchema,
} from "@handijitcom/domain-employee/sqlite";
import { describe, expect, test } from "vitest";

import {
  COMMISSION_LINE_INDEX_SQL,
  COMMISSION_MODULE,
  COMMISSION_RULE_BASIS_SQL,
  COMMISSION_SCHEMA_SQL,
  COMMISSION_SCHEMA_STEPS,
  COMMISSION_SCHEMA_VERSION,
  COMMISSION_TABLES,
  commissionSchemaVersion,
  migrateCommissionSchema,
} from "../../lib/sqlite";

const fresh = () => {
  const db = new DatabaseSync(":memory:");
  migrateDataTables(db);
  migratePartySchema(db);
  migrateEmployeeSchema(db);
  return db;
};

describe("the module's tables", () => {
  test("the migration makes the declared tables with their columns", () => {
    const db = fresh();
    expect(commissionSchemaVersion(db)).toBe(0);
    expect(migrateCommissionSchema(db)).toEqual({
      from: 0,
      to: COMMISSION_SCHEMA_VERSION,
    });
    expect(commissionSchemaVersion(db)).toBe(3);
    expect(COMMISSION_SCHEMA_STEPS).toEqual([
      COMMISSION_SCHEMA_SQL,
      COMMISSION_RULE_BASIS_SQL,
      COMMISSION_LINE_INDEX_SQL,
    ]);
    expect(COMMISSION_SCHEMA_SQL).toContain("CREATE TABLE commission_line");
    expect(COMMISSION_MODULE).toMatchObject({
      name: "commission",
      layer: "domain",
      steps: COMMISSION_SCHEMA_STEPS,
      after: ["party", "employee"],
    });
    expect(COMMISSION_MODULE.tables).toContain(COMMISSION_TABLES.schema);
    for (const [key, table] of Object.entries(COMMISSION_TABLES)) {
      if (key === "schema") continue;
      const columns = (
        db.prepare(`PRAGMA table_info(${table.name})`).all() as {
          name: string;
        }[]
      ).map((row) => row.name);
      const declared = [
        "id",
        "version",
        "created_at",
        "updated_at",
        "deleted_at",
        ...Object.keys(table.columns),
      ];
      if (table.search.length > 0) declared.push("search");
      expect(columns.sort(), table.name).toEqual(declared.sort());
    }
  });

  test("a file of the first version keeps its rules, with no basis", () => {
    const db = fresh();
    migrateCommissionSchema(db);
    db.exec("ALTER TABLE commission_rule DROP COLUMN basis");
    db.exec("DROP INDEX commission_line_carry_idx");
    db.exec("UPDATE commission_schema SET version = 1");
    db.exec(
      `INSERT INTO commission_rule (id, version, created_at, updated_at, name, method, currency)
       VALUES ('0193a3c4-7e21-7a3b-9c4d-000000000001', 1, '2026-11-12T07:00:00.000Z', '2026-11-12T07:00:00.000Z', 'x', 'per_job', 'TRY')`
    );
    expect(migrateCommissionSchema(db)).toEqual({ from: 1, to: 3 });
    expect(db.prepare("SELECT name, basis FROM commission_rule").all()).toEqual(
      [{ name: "x", basis: "" }]
    );
  });

  test("a file of the second version, as programs in use left it, gets the index alone", () => {
    const db = fresh();
    migrateCommissionSchema(db);
    db.exec("DROP INDEX commission_line_carry_idx");
    db.exec("UPDATE commission_schema SET version = 2");
    const objects = () =>
      (
        db.prepare("SELECT name FROM sqlite_master ORDER BY name").all() as {
          name: string;
        }[]
      ).map(({ name }) => name);
    const before = objects();
    expect(migrateCommissionSchema(db)).toEqual({ from: 2, to: 3 });
    expect(objects()).toEqual([...before, "commission_line_carry_idx"].sort());
    expect(migrateCommissionSchema(db)).toEqual({ from: 3, to: 3 });
  });

  test("the registry orders the synced tables after the ones they point at", () => {
    const registry = createTableRegistry()
      .register(...Object.values(DATA_TABLES))
      .register(...Object.values(PARTY_TABLES))
      .register(...Object.values(EMPLOYEE_TABLES))
      .register(...Object.values(COMMISSION_TABLES));
    const order = registry.syncOrder().map((table) => table.name);
    const before = (a: string, b: string) =>
      expect(order.indexOf(a), `${a} before ${b}`).toBeLessThan(
        order.indexOf(b)
      );
    before("employee_staff", "commission_rule");
    before("party_contact", "commission_share");
    before("commission_plan", "commission_plan_revision");
    before("commission_plan_revision", "commission_tier");
    before("commission_period", "commission_line");
    before("commission_line", "commission_dispute");
    before("commission_period", "commission_extra_payment");
  });

  test("the schema refuses what the service never writes", () => {
    const db = fresh();
    migrateCommissionSchema(db);
    const common = "id, version, created_at, updated_at";
    const values =
      "'0193a3c4-7e21-7a3b-9c4d-000000000001', 1, '2026-11-12T07:00:00.000Z', '2026-11-12T07:00:00.000Z'";
    expect(() =>
      db.exec(
        `INSERT INTO commission_plan (${common}, name, scope, period_kind) VALUES (${values}, 'x', 'all', 'month')`
      )
    ).toThrow(/CHECK/);
    expect(() =>
      db.exec(
        `INSERT INTO commission_rule (${common}, name, method, currency) VALUES (${values}, 'x', 'percent', 'USD')`
      )
    ).toThrow(/CHECK/);
  });

  test("a file of a newer version is refused, not changed; a host's transaction helper is used", () => {
    const db = fresh();
    let used = 0;
    migrateCommissionSchema(db, {
      transaction: (work) => {
        used += 1;
        db.exec("SAVEPOINT host");
        const result = work();
        db.exec("RELEASE host");
        return result;
      },
    });
    expect(used).toBeGreaterThan(0);
    db.prepare("UPDATE commission_schema SET version = 9").run();
    expect(() => migrateCommissionSchema(db)).toThrow(SchemaTooNewError);
  });
});
