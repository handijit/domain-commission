import { describe, expect, test } from "vitest";

import { COMMISSION_TEXTS, commissionPeriodOperations } from "../../lib/index";
import type { CommissionMonth, ComputeResult, Period } from "../../lib/index";
import { commissionPeriodOps } from "../../lib/sqlite";
import { NO_BALANCE, openEngine } from "../support/engine";

const NOVEMBER = { startsOn: "2026-11-01", endsOn: "2026-11-30" };

const build = (options: Parameters<typeof openEngine>[0] = {}) => {
  const engine = openEngine(options);
  const ali = engine.hire("Ali");
  engine.service.rules.save({
    name: "%10",
    method: "percent",
    ratePpm: 100_000,
  });
  engine.sales.push({
    id: "s1",
    staffId: ali.id,
    date: "2026-11-03",
    amount: 1_000,
  });
  const value = <T>(channel: string, input?: unknown): T => {
    const answer = engine.answer(channel, input);
    if (!answer.ok) throw new Error(`${channel}: ${answer.message}`);
    return answer.value as T;
  };
  const refused = (channel: string, input?: unknown) => {
    const { ok, code, fields } = engine.answer(channel, input);
    if (ok) throw new Error(`${channel} went through`);
    return { code, fields: fields.map(({ field }) => field) };
  };
  return { ...engine, ali, value, refused };
};

describe("the period channels", () => {
  test("are the ones the pure entry declares", () => {
    expect(Object.keys(openEngine().ops).sort()).toEqual(
      Object.keys(commissionPeriodOperations()).sort()
    );
    expect(Object.keys(openEngine({ pays: "money" }).ops).sort()).toEqual(
      Object.keys(
        commissionPeriodOperations("commission", { pay: true })
      ).sort()
    );
  });

  test("a month from its compute to its approval", () => {
    const { value, ali, tracked, creditsOf } = build();
    const { period } = value<ComputeResult>("commission.period.compute", {
      ...NOVEMBER,
      label: null,
    });
    const again = value<ComputeResult>("commission.period.compute", {
      id: period.id,
      version: period.version,
    });
    const approved = value<Period>("commission.period.approve", {
      id: period.id,
      version: again.period.version,
    });
    expect(approved.status).toBe("approved");
    expect(creditsOf(ali.id)).toEqual([["2026-11-30", 100]]);
    // The computes are steps the user may take back; the approval is not.
    expect(tracked).toEqual([
      COMMISSION_TEXTS.periods.computed,
      COMMISSION_TEXTS.periods.computed,
    ]);
    expect(value("commission.period.list")).toHaveLength(1);
    expect(
      value<CommissionMonth>("commission.month", { month: "2026-11" }).entries
    ).toHaveLength(1);
    expect(value("commission.staff", { staff: ali.id })).toHaveLength(1);
    expect(value("commission.statement", { id: period.id })).toMatchObject({
      entries: [{ name: "Ali" }],
    });
    expect(
      value("commission.statement", { id: period.id, staff: ali.id })
    ).toMatchObject({ entries: [{ name: "Ali" }] });
  });

  test("an approval taken back; it is no undo step", () => {
    const { value, refused, ali, tracked, creditsOf } = build();
    const { period } = value<ComputeResult>(
      "commission.period.compute",
      NOVEMBER
    );
    const { id, version } = value<Period>("commission.period.approve", period);
    expect(refused("commission.period.reopen", { id }).fields).toEqual([
      "version",
    ]);
    expect(
      value<Period>("commission.period.reopen", { id, version }).status
    ).toBe("computed");
    expect(creditsOf(ali.id)).toEqual([]);
    expect(tracked).toHaveLength(1);
  });

  test("a payment, when the engine pays", () => {
    const { value, posted, refused, till } = build({ pays: "money" });
    const { period } = value<ComputeResult>(
      "commission.period.compute",
      NOVEMBER
    );
    const { id, version } = value<Period>("commission.period.approve", period);
    const payment = { id, version, paidOn: "2026-12-05", method: "cash" };
    expect(
      refused("commission.period.pay", { ...payment, method: "card" })
    ).toEqual({ code: "INVALID", fields: ["method"] });
    for (const accept of ["yes", [1]])
      expect(
        refused("commission.period.pay", { ...payment, accept }).fields
      ).toEqual(["accept"]);
    till.isEmpty = true;
    expect(refused("commission.period.pay", payment).code).toBe("CONFLICT");
    expect(posted).toEqual([]);
    value("commission.period.pay", { ...payment, accept: [NO_BALANCE] });
    expect(posted).toHaveLength(1);
    expect(refused("commission.period.pay", payment).code).toBe(
      "PERIOD_LOCKED"
    );
  });

  test("a wrong input is refused by its field", () => {
    const { refused } = build();
    expect(refused("commission.month", { month: "2026-13" })).toEqual({
      code: "INVALID",
      fields: ["month"],
    });
    expect(refused("commission.month").fields).toEqual(["month"]);
    expect(
      refused("commission.period.compute", { startsOn: "x", label: 5 }).fields
    ).toEqual(["startsOn", "endsOn", "label"]);
    expect(
      refused("commission.period.approve", { id: "", version: 0 }).fields
    ).toEqual(["id", "version"]);
  });

  test("under another module and prefix, and closed with the module", () => {
    const { periods } = openEngine();
    const ops = commissionPeriodOps(
      {
        isModuleOn: (module) => module !== "personnel",
        track: (_, work) => work(),
        transaction: (work) => work(),
      },
      periods,
      { module: "personnel", channel: "prim" }
    );
    expect(ops["prim.period.list"]?.({})).toMatchObject({ ok: false });
  });
});

describe("undo", () => {
  test("a compute is taken back whole: a new period goes, an earlier one gets its lines back", () => {
    const { value, undo, periods, sales, ali, paysOf } = build();
    const first = value<ComputeResult>("commission.period.compute", NOVEMBER);
    undo.undo();
    expect(periods.list()).toEqual([]);
    const { period } = value<ComputeResult>(
      "commission.period.compute",
      NOVEMBER
    );
    expect(period.id).not.toBe(first.period.id);
    sales.push({ id: "s2", staffId: ali.id, date: "2026-11-04", amount: 500 });
    value("commission.period.compute", {
      id: period.id,
      version: period.version,
    });
    expect(paysOf("2026-11")).toEqual({ Ali: 150 });
    undo.undo();
    expect(paysOf("2026-11")).toEqual({ Ali: 100 });
  });

  test("a compute approved since is not taken back: the final month stays", () => {
    const { value, undo, periods, ali, creditsOf } = build();
    const { period } = value<ComputeResult>(
      "commission.period.compute",
      NOVEMBER
    );
    value("commission.period.approve", period);
    expect(() => undo.undo()).toThrow();
    expect(periods.month("2026-11").period?.status).toBe("approved");
    expect(creditsOf(ali.id)).toEqual([["2026-11-30", 100]]);
  });
});
