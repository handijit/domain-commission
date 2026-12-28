import { describe, expect, test } from "vitest";

import {
  commissionPeriodChannels,
  commissionPeriodOperations,
  isPeriodMonth,
  monthDays,
  periodLabel,
} from "../../lib/index";

describe("period days", () => {
  test("a month's days, in a short and a leap February too", () => {
    expect(monthDays("2026-02")).toEqual({
      startsOn: "2026-02-01",
      endsOn: "2026-02-28",
    });
    expect(monthDays("2028-02").endsOn).toBe("2028-02-29");
    expect(() => monthDays("2026-2")).toThrow(TypeError);
    expect([isPeriodMonth("2026-12"), isPeriodMonth("2026-00")]).toEqual([
      true,
      false,
    ]);
    expect(isPeriodMonth(202_612)).toBe(false);
  });

  test("a whole month is named; other days are written", () => {
    expect(periodLabel(monthDays("2026-12"))).toBe("Aralık 2026");
    expect(periodLabel({ startsOn: "2026-12-01", endsOn: "2027-01-31" })).toBe(
      "01.12.2026 – 31.01.2027"
    );
    expect(periodLabel({ startsOn: "2026-12-02", endsOn: "2026-12-31" })).toBe(
      "02.12.2026 – 31.12.2026"
    );
  });
});

describe("period channels", () => {
  test("carry the engine's prefix and their access; the payment only when the engine pays", () => {
    expect(commissionPeriodChannels().compute).toBe(
      "commission.period.compute"
    );
    expect(commissionPeriodChannels("prim").ofStaff).toBe("prim.staff");
    expect(commissionPeriodOperations()).toEqual({
      "commission.period.list": "read",
      "commission.month": "read",
      "commission.period.preview": "read",
      "commission.statement": "read",
      "commission.staff": "read",
      "commission.period.compute": "write",
      "commission.period.approve": "write",
      "commission.period.reopen": "write",
    });
    expect(
      commissionPeriodOperations("prim", { pay: true })["prim.period.pay"]
    ).toBe("write");
  });
});
