import { EMPLOYEE_RECORD_TYPES } from "@handijitcom/domain-employee";
import { describe, expect, test } from "vitest";

import {
  calculatePlanLines,
  COMMISSION_TEXTS,
  targetsFromGoal,
} from "../../lib/index";
import type { GoalTarget, Participant } from "../../lib/index";

// A goal's targets as a plan period's (`targetsFromGoal`): a staff member's target is theirs, a
// unit's target (`employee.department`) is the target of the team plan's manager of that unit.

const A = "0193a3c4-7e21-7a3b-9c4d-00000000000a";
const B = "0193a3c4-7e21-7a3b-9c4d-00000000000b";
const M = "0193a3c4-7e21-7a3b-9c4d-00000000000e";
const N = "0193a3c4-7e21-7a3b-9c4d-00000000000f";
const UNIT = "0193a3c4-7e21-7a3b-9c4d-0000000000d1";
const OTHER_UNIT = "0193a3c4-7e21-7a3b-9c4d-0000000000d2";

const staff = (
  id: string,
  value: number,
  productGroup?: string | null
): GoalTarget => ({
  subject: { type: "employee.staff", id },
  productGroup,
  value,
});

const unit = (
  id: string,
  value: number,
  productGroup?: string | null
): GoalTarget => ({
  subject: { type: "employee.department", id },
  productGroup,
  value,
});

const team: Participant[] = [{ staffId: M, memberIds: [A, B], unitId: UNIT }];

describe("targetsFromGoal", () => {
  test("names the subjects the way domain-employee does", () => {
    expect(staff(A, 1).subject.type).toBe(EMPLOYEE_RECORD_TYPES.staff);
    expect(unit(UNIT, 1).subject.type).toBe(EMPLOYEE_RECORD_TYPES.department);
  });

  test("an individual plan takes the staff members' targets; a unit's pays nobody", () => {
    const goal = [
      staff(A, 1_000_000),
      staff(B, 500_000, "g1"),
      unit(UNIT, 3_000_000),
    ];
    expect(targetsFromGoal(goal, { scope: "individual" })).toEqual({
      targets: [
        { staffId: A, productGroup: null, value: 1_000_000 },
        { staffId: B, productGroup: "g1", value: 500_000 },
      ],
      unused: [{ entry: goal[2], reason: "subject_type" }],
    });
    // Participants do not narrow an individual plan's targets: compute pays only them anyway.
    expect(
      targetsFromGoal(goal, {
        scope: "individual",
        participants: [{ staffId: B }],
      }).targets
    ).toHaveLength(2);
  });

  test("a team plan gives a unit's target to each participant who manages the unit", () => {
    const goal = [unit(UNIT, 3_000_000), unit(UNIT, 800_000, "g1")];
    const participants: Participant[] = [
      ...team,
      { staffId: N, memberIds: [A, B], unitId: UNIT },
    ];
    expect(targetsFromGoal(goal, { scope: "team", participants })).toEqual({
      targets: [
        { staffId: M, productGroup: null, value: 3_000_000 },
        { staffId: N, productGroup: null, value: 3_000_000 },
        { staffId: M, productGroup: "g1", value: 800_000 },
        { staffId: N, productGroup: "g1", value: 800_000 },
      ],
      unused: [],
    });
  });

  test("a team plan lists a unit nobody manages and a staff member who is not a participant", () => {
    const goal = [unit(OTHER_UNIT, 3_000_000), staff(A, 1_000_000)];
    expect(
      targetsFromGoal(goal, { scope: "team", participants: team })
    ).toEqual({
      targets: [],
      unused: [
        { entry: goal[0], reason: "no_participant" },
        { entry: goal[1], reason: "no_participant" },
      ],
    });
    expect(targetsFromGoal(goal, { scope: "team" }).targets).toEqual([]);
  });

  test("a team plan keeps a manager's own target; the unit's wins for the same product group", () => {
    const own = staff(M, 1_000_000);
    const ownGroup = staff(M, 200_000, "g1");
    const ofUnit = unit(UNIT, 3_000_000);
    // In either order the unit's target is the one kept.
    for (const goal of [
      [own, ofUnit, ownGroup],
      [ofUnit, own, ownGroup],
    ]) {
      expect(
        targetsFromGoal(goal, { scope: "team", participants: team })
      ).toEqual({
        targets: [
          { staffId: M, productGroup: null, value: 3_000_000 },
          { staffId: M, productGroup: "g1", value: 200_000 },
        ],
        unused: [{ entry: own, reason: "duplicate" }],
      });
    }
  });

  test("a second target of one slot is a duplicate; a manager's units add up", () => {
    const first = staff(A, 1_000_000);
    const second = staff(A, 2_000_000);
    expect(targetsFromGoal([first, second], { scope: "individual" })).toEqual({
      targets: [{ staffId: A, productGroup: null, value: 1_000_000 }],
      unused: [{ entry: second, reason: "duplicate" }],
    });
    const units: Participant[] = [
      { staffId: M, unitId: UNIT },
      { staffId: M, unitId: OTHER_UNIT },
    ];
    const ofUnit = unit(UNIT, 3_000_000);
    const ofOther = unit(OTHER_UNIT, 4_000_000);
    expect(
      targetsFromGoal([ofUnit, ofOther], { scope: "team", participants: units })
    ).toEqual({
      targets: [{ staffId: M, productGroup: null, value: 7_000_000 }],
      unused: [],
    });
    expect(
      targetsFromGoal([ofUnit, ofUnit], { scope: "team", participants: units })
    ).toEqual({
      targets: [{ staffId: M, productGroup: null, value: 3_000_000 }],
      unused: [{ entry: ofUnit, reason: "duplicate" }],
    });
  });

  test("any other subject type pays nobody", () => {
    const region = {
      subject: { type: "sales.region", id: UNIT },
      value: 1,
    };
    for (const scope of ["individual", "team"] as const)
      expect(
        targetsFromGoal([region], { scope, participants: team }).unused
      ).toEqual([{ entry: region, reason: "subject_type" }]);
  });

  test("a team target reaches the manager's tier in compute", () => {
    const { targets } = targetsFromGoal([unit(UNIT, 1_500_000)], {
      scope: "team",
      participants: team,
    });
    const { lines, warnings } = calculatePlanLines({
      revision: {
        id: "rev1",
        basis: "revenue",
        accrual: "invoice",
        clawbackDays: null,
        leaverRule: "pay",
        overdueDays: null,
        overdueAction: null,
        tierMode: "whole",
        ratePpm: null,
        unitAmount: null,
        tiers: [
          {
            id: "t0" as never,
            fromPpm: 0,
            toPpm: 1_000_000,
            ratePpm: 20_000,
            unitAmount: null,
          },
          {
            id: "t1" as never,
            fromPpm: 1_000_000,
            toPpm: null,
            ratePpm: 60_000,
            unitAmount: null,
          },
        ],
        multipliers: [],
      },
      scope: "team",
      period: { startsOn: "2026-11-01", endsOn: "2026-11-30" },
      sales: [
        {
          sourceType: "paket_satisprim.line",
          sourceId: "s1",
          date: "2026-11-10",
          staffId: A,
          amount: 1_000_000,
        },
        {
          sourceType: "paket_satisprim.line",
          sourceId: "s2",
          date: "2026-11-12",
          staffId: B,
          amount: 500_000,
        },
      ],
      targets,
      participants: team,
      sharesFor: () => [],
      prior: () => null,
      leftOn: () => null,
      notes: COMMISSION_TEXTS.notes,
    });
    // The members sold 1 500 000 of the unit's 1 500 000: 100 %, the 6 % tier.
    expect(warnings).toEqual([]);
    expect(lines.map((line) => [line.staffId, line.amount])).toEqual([
      [M, 60_000],
      [M, 30_000],
    ]);
  });

  test("units' targets past a safe integer are an engine's mistake", () => {
    const units: Participant[] = [
      { staffId: M, unitId: UNIT },
      { staffId: M, unitId: OTHER_UNIT },
    ];
    expect(() =>
      targetsFromGoal(
        [unit(UNIT, Number.MAX_SAFE_INTEGER), unit(OTHER_UNIT, 1)],
        { scope: "team", participants: units }
      )
    ).toThrow(TypeError);
  });
});
