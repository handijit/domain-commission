import { defineRecord } from "@handijitcom/engine-kit";
import type { RecordService } from "@handijitcom/engine-kit";
import { describe, expect, test } from "vitest";

import { COMMISSION_RULE_FIELDS } from "../../lib/index";
import { commissionRuleRecord } from "../../lib/sqlite";
import type { RuleRecordQuery } from "../../lib/sqlite";
import { MISSING, setup } from "../support/commission";
import { fieldsOf, refusal } from "../support/refusal";

const open = () => {
  const world = setup();
  const record = commissionRuleRecord(world.service, {
    scopes: { services: "service", repair_types: "repairType" },
  });
  // What an engine hands to `serviceRecordOps`.
  const contract: RecordService = record;
  expect(contract.undoInsert).toBeUndefined();
  const add = (values: Record<string, unknown>) =>
    record.get(record.save({ id: null, version: null, values }, null)) ??
    expect.fail("not saved");
  const change = (id: string, values: Record<string, unknown>) => {
    const previous = record.get(id) ?? expect.fail("not there");
    record.save({ id, version: previous.version, values }, previous);
    return record.get(id);
  };
  const names = (query: Partial<RuleRecordQuery> = {}) => {
    const { rows, total } = record.list({
      search: "",
      filters: {},
      sort: { field: "name", direction: "asc" },
      offset: 0,
      limit: 50,
      ...query,
    });
    return [total, ...rows.map(({ name }) => name)];
  };
  return { ...world, record, add, change, names };
};

test("the fields are a record definition's", () => {
  const record = defineRecord({
    id: "commission_rule",
    module: "commission",
    class: "main",
    channel: "commission.rule",
    terms: { one: "commissionRule", many: "commissionRule.plural" },
    fields: COMMISSION_RULE_FIELDS,
    title: "name",
    list: {
      columns: [{ field: "name" }, { field: "rate" }],
      defaultSort: { field: "name", direction: "asc" },
      filters: [],
    },
    import: false,
    export: false,
    print: false,
    permissions: { read: "commission.read", write: "commission.write" },
  });
  expect(Object.keys(record.fields)).toContain("valid_until");
});

describe("a rule as a record", () => {
  test("saves every field and reads it back as it was given", () => {
    const { add, hire, service } = open();
    const ali = hire("Ali");
    const values = {
      name: "Boya",
      method: "percent",
      basis: "collected",
      rate: 1_250,
      amount: null,
      min_participants: null,
      floor_amount: null,
      stage_shares: [],
      return_window_days: 30,
      services: [],
      repair_types: ["t1", "t2"],
      employee: ali.id,
      valid_from: "2026-01-01",
      valid_until: "2026-12-31",
      active: false,
      note: "Yıl sonuna kadar",
    };
    const row = add(values);
    expect(row).toMatchObject(values);
    expect(row.deleted_at).toBeNull();
    expect(service.rules.get(row.id)).toMatchObject({
      ratePpm: 125_000,
      scope: { repairType: ["t1", "t2"] },
    });
  });

  test("a method's own fields go when the method changes", () => {
    const { add, change } = open();
    const stage = add({
      name: "Aşama",
      method: "stage_share",
      rate: 1_000,
      stage_shares: [
        { stage: "kaporta", share: 400_000 },
        { stage: "boya", share: 600_000 },
      ],
    });
    expect(stage.stage_shares).toHaveLength(2);
    const group = change(stage.id, {
      method: "per_participant",
      rate: null,
      amount: 500,
      min_participants: 3,
      floor_amount: 1_000,
    });
    expect(group).toMatchObject({
      stage_shares: [],
      min_participants: 3,
      floor_amount: 1_000,
    });
    expect(change(stage.id, { method: "per_job" })).toMatchObject({
      min_participants: null,
      floor_amount: null,
      amount: 500,
    });
  });

  test("a save keeps what it does not name, also a scope the engine's form has no field for", () => {
    const { change, service, record } = open();
    const { id } = service.rules.save({
      name: "Boya",
      method: "percent",
      ratePpm: 100_000,
      note: "eski",
      validFrom: "2026-01-01",
      scope: { service: ["a"], brand: ["x"] },
    });
    change(id, { name: "Boya işi", services: [] });
    expect(service.rules.get(id)).toMatchObject({
      name: "Boya işi",
      note: "eski",
      validFrom: "2026-01-01",
      scope: { brand: ["x"] },
    });
    change(id, { valid_from: "", employee: "" });
    expect(service.rules.get(id)).toMatchObject({
      validFrom: null,
      staffId: null,
    });
    expect(record.get(id)).not.toHaveProperty("brand");
  });

  test("a stage share rule without shares is refused under its shares", () => {
    const { add } = open();
    expect(
      Object.keys(
        fieldsOf(
          refusal(() => add({ name: "x", method: "stage_share", rate: 100 }))
        )
      )
    ).toEqual(["stage_shares"]);
  });

  test("a rule removed meanwhile is refused, not made again", () => {
    const { add, record } = open();
    const row = add({ name: "x", method: "per_job", amount: 5 });
    record.remove(row);
    expect(record.get(row.id)).toBeNull();
    expect(() =>
      record.save(
        { id: row.id, version: row.version, values: { name: "y" } },
        row
      )
    ).toThrow();
  });

  test("a refusal names the record's fields", () => {
    const { add, record, service } = open();
    expect(
      Object.keys(
        fieldsOf(refusal(() => add({ method: "percent", rate: 0.001 })))
      )
    ).toEqual(expect.arrayContaining(["name", "rate"]));
    expect(
      Object.keys(
        fieldsOf(
          refusal(() =>
            add({
              name: "x",
              method: "per_job",
              amount: 5,
              valid_from: "2026-02-01",
              valid_until: "2026-01-01",
            })
          )
        )
      )[0]
    ).toMatch(/^valid_/);
    expect(
      Object.keys(
        fieldsOf(
          refusal(() =>
            add({ name: "x", method: "per_job", amount: 5, services: [""] })
          )
        )
      )
    ).toEqual(["services"]);
    const bare = commissionRuleRecord(service);
    expect(
      Object.keys(
        fieldsOf(
          refusal(() =>
            bare.save(
              {
                id: null,
                version: null,
                values: {
                  name: "x",
                  method: "stage_share",
                  rate: 100,
                  stage_shares: [{ stage: "", share: 1 }],
                },
              },
              null
            )
          )
        )
      )[0]
    ).toBe("stage_shares");
    // One that names no field stays as it is.
    expect(refusal(() => record.remove({ id: MISSING, version: 1 })).code).toBe(
      "NOT_FOUND"
    );
    expect(
      refusal(() =>
        add({ name: "x", method: "per_job", amount: 5, employee: MISSING })
      )
    ).toBeInstanceOf(Error);
  });

  test("the list searches, filters, sorts and pages in Turkish", () => {
    const { add, names, hire } = open();
    const ali = hire("Ali");
    add({ name: "İşçilik", method: "percent", rate: 1_000, employee: ali.id });
    add({ name: "Çıraklık", method: "per_job", amount: 500 });
    add({ name: "Zımpara", method: "percent", rate: 500, active: false });
    expect(names()).toEqual([3, "Çıraklık", "İşçilik", "Zımpara"]);
    expect(names({ search: "işç" })).toEqual([1, "İşçilik"]);
    expect(names({ filters: { method: ["percent"], active: null } })).toEqual([
      2,
      "İşçilik",
      "Zımpara",
    ]);
    expect(names({ filters: { method: [], active: false } })).toEqual([
      1,
      "Zımpara",
    ]);
    expect(names({ filters: { employee: ali.id, name: undefined } })).toEqual([
      1,
      "İşçilik",
    ]);
    expect(names({ sort: { field: "rate", direction: "desc" } })).toEqual([
      3,
      "İşçilik",
      "Zımpara",
      "Çıraklık",
    ]);
    expect(names({ sort: { field: "colour", direction: "asc" } })[0]).toBe(3);
    expect(names({ offset: 1, limit: 1 })).toEqual([3, "İşçilik"]);
  });
});
