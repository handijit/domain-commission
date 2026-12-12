import { DataError } from "@handijitcom/data";
import { describe, expect, test } from "vitest";

import {
  asCommissionClient,
  COMMISSION_API_METHODS,
  COMMISSION_WRITE_METHODS,
  CommissionError,
  createCommissionClient,
  createCommissionDispatcher,
  isCommissionError,
  reviveCommissionError,
} from "../../lib/index";
import type { CommissionApi } from "../../lib/index";
import { setup } from "../support/commission";

describe("the bridge", () => {
  test("names every method of every part once, the writes after the reads", () => {
    const { service } = setup();
    const own = Object.entries(service)
      .flatMap(([group, part]) =>
        Object.keys(part as object).map((name) => `${group}.${name}`)
      )
      .sort();
    expect([...COMMISSION_API_METHODS].sort()).toEqual(own);
    expect(new Set(COMMISSION_API_METHODS).size).toBe(
      COMMISSION_API_METHODS.length
    );
    expect(COMMISSION_WRITE_METHODS[0]).toBe("rules.save");
    expect(COMMISSION_WRITE_METHODS).toHaveLength(21);
  });

  test("a screen's client over a dispatcher: nested methods, refusals with their class and fields", async () => {
    const { service } = setup();
    const dispatcher = createCommissionDispatcher(service);
    const client = createCommissionClient((method, args) =>
      dispatcher(method, args)
    );
    const saved = await client.plans.save({ name: "Bayi primi" });
    expect((await client.plans.get(saved.id))?.name).toBe("Bayi primi");
    expect(await client.plans.list()).toHaveLength(1);
    const refused = await client.plans
      .save({ name: "" })
      .catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(CommissionError);
    expect(isCommissionError(refused)).toBe(true);
    expect((refused as CommissionError).fields[0]?.field).toBe("name");
    const stale = await client.plans
      .save({ id: saved.id, version: 9, name: "x" })
      .catch((error: unknown) => error);
    expect(stale).toBeInstanceOf(DataError);
    const revived = reviveCommissionError({
      ok: false,
      name: "CommissionError",
      message: "m",
      code: "NOT_FOUND",
      fields: [],
      details: { reason: "periodNotFound" },
    } as never);
    expect(revived).toMatchObject({
      name: "CommissionError",
      code: "NOT_FOUND",
      message: "m",
      details: { reason: "periodNotFound" },
    });
  });

  test("read-only: writes refused, reads answered", async () => {
    const { service } = setup();
    const dispatcher = createCommissionDispatcher(service, {
      readOnly: () => true,
    });
    const client = createCommissionClient((method, args) =>
      dispatcher(method, args)
    );
    await expect(client.plans.save({ name: "x" })).rejects.toMatchObject({
      code: "READ_ONLY",
    });
    expect(await client.rules.list()).toEqual([]);
    const local = asCommissionClient(service as CommissionApi, {
      readOnly: () => true,
    });
    await expect(local.plans.save({ name: "x" })).rejects.toMatchObject({
      code: "READ_ONLY",
    });
    const open = asCommissionClient(service);
    expect((await open.plans.save({ name: "Ekip" })).name).toBe("Ekip");
  });
});
