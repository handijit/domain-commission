import { describe, expect, test } from "vitest";

import {
  calculateRuleLines,
  carryOutLines,
  COMMISSION_TEXTS,
  exact,
  pickRule,
  settle,
} from "../../lib/index";
import type {
  JobEarning,
  ReturnFact,
  RuleData,
  WorkFact,
} from "../../lib/index";

// The rule calculation, pure. The pilot's prim tests (Oto Servis §3.5, P1–P8; rule 10 % of
// labour revenue unless written otherwise) and the course engine's instructor pay (M14).

const A = "0193a3c4-7e21-7a3b-9c4d-00000000000a";
const B = "0193a3c4-7e21-7a3b-9c4d-00000000000b";
const C = "0193a3c4-7e21-7a3b-9c4d-00000000000c";

const rule = (values: Partial<RuleData> = {}): RuleData => ({
  id: "r-percent",
  staffId: null,
  method: "percent",
  ratePpm: 100_000,
  amount: null,
  minParticipants: null,
  floorAmount: null,
  returnWindowDays: 30,
  stageShares: [],
  scope: {},
  validFrom: null,
  validUntil: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  ...values,
});

const fact = (values: Partial<WorkFact> = {}): WorkFact => ({
  staffId: A,
  date: "2026-11-10",
  sourceType: "commercialdocument.line",
  sourceId: "l1",
  ...values,
});

type Input = Parameters<typeof calculateRuleLines>[0];

const run = (input: Partial<Input>) =>
  calculateRuleLines({
    rules: [rule()],
    facts: [],
    returns: [],
    windowOf: () => 30,
    priorJobLines: () => [],
    deducted: () => false,
    notes: COMMISSION_TEXTS.notes,
    ...input,
  });

const totalOf = (lines: { staffId: string; amount: number }[], staff = A) =>
  lines
    .filter((line) => line.staffId === staff)
    .reduce((sum, line) => sum + line.amount, 0);

const returnOf = (values: Partial<ReturnFact> = {}): ReturnFact => ({
  jobType: "workorder.work_order",
  jobId: "j1",
  returnType: "workorder.work_order",
  returnId: "j9",
  previousDeliveredOn: "2026-11-05",
  returnOpenedOn: "2026-11-20",
  date: "2026-11-21",
  ...values,
});

describe("exact amounts, rounded once", () => {
  test("a total rounds half away from zero and the lines add up to it", () => {
    expect(settle([exact(15_432_5, 10)])).toEqual([15_433]);
    expect(settle([exact(-15_432_5, 10)])).toEqual([-15_433]);
    // Two thirds and a third: 1 in all, the difference on the larger fraction.
    expect(settle([exact(2, 3), exact(1, 3)])).toEqual([1, 0]);
    expect(settle([exact(1, 3), exact(2, 3)])).toEqual([0, 1]);
    // A whole amount never moves; nothing to move when the parts add up.
    expect(settle([exact(5), exact(1, 2)])).toEqual([5, 1]);
    expect(settle([exact(1, 2), exact(-1, 2)])).toEqual([0, 0]);
    expect(settle([])).toEqual([]);
    expect(exact(6, 4)).toEqual({ n: 3n, d: 2n });
  });
});

describe("P1–P8: the pilot's prim rules", () => {
  test("P1: the base is the labour after discount, VAT left out; 10 % of 40.000 is 4.000", () => {
    const { lines, warnings } = run({
      facts: [fact({ amount: 4_200_000, discount: 200_000 })],
    });
    expect(warnings).toEqual([]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      kind: "base",
      baseAmount: 4_000_000,
      ratePpm: 100_000,
      earnedAmount: 400_000,
      amount: 400_000,
      ruleId: "r-percent",
    });
  });

  test("P2: a return job's paid labour enters neither the base nor the jobs", () => {
    const { lines } = run({
      facts: [
        fact({
          amount: 4_000_000,
          jobType: "workorder.work_order",
          jobId: "j1",
        }),
        fact({ amount: 100_000, returnJob: true, sourceId: "l2", jobId: "j2" }),
      ],
    });
    expect(lines).toHaveLength(1);
    expect(totalOf(lines)).toBe(400_000);
  });

  test("P3: a job that comes back in the same month takes back its prim: 4.000 − 200", () => {
    const { lines } = run({
      facts: [
        fact({ amount: 200_000, jobType: "workorder.work_order", jobId: "j1" }),
        fact({
          amount: 3_800_000,
          sourceId: "l2",
          jobType: "workorder.work_order",
          jobId: "j2",
        }),
      ],
      returns: [returnOf()],
    });
    const deduction = lines.find((line) => line.kind === "deduction");
    expect(deduction).toMatchObject({
      amount: -20_000,
      baseAmount: 200_000,
      sourceId: "j9",
      jobId: "j1",
      date: "2026-11-21",
      note: COMMISSION_TEXTS.notes.deduction,
    });
    expect(totalOf(lines)).toBe(380_000);
  });

  test("P4: the earlier job of a locked month deducts from this month, sourced to that job", () => {
    const prior: JobEarning[] = [
      { staffId: A, ruleId: "r-percent", baseAmount: 200_000, amount: 20_000 },
    ];
    const { lines } = run({
      facts: [fact({ amount: 4_000_000 })],
      returns: [returnOf({ previousDeliveredOn: "2026-10-25" })],
      priorJobLines: (type, id) =>
        type === "workorder.work_order" && id === "j1" ? prior : [],
    });
    expect(totalOf(lines)).toBe(380_000);
    expect(lines.find((line) => line.kind === "deduction")?.jobId).toBe("j1");
  });

  test("P5: a return in the next month is a negative base there: −5.000, prim −500", () => {
    const { lines } = run({
      facts: [fact({ amount: -500_000, date: "2026-12-03" })],
    });
    expect(lines[0]).toMatchObject({ baseAmount: -500_000, amount: -50_000 });
  });

  test("P6: a deduction past the prim leaves 0 and carries 50 to the next period", () => {
    const { lines } = run({
      facts: [
        fact({ staffId: C, amount: 150_000, jobType: "w.o", jobId: "j1" }),
      ],
      returns: [returnOf({ jobType: "w.o" })],
      priorJobLines: () => [
        {
          staffId: C,
          ruleId: "r-percent",
          baseAmount: 2_000_00,
          amount: 20_000,
        },
      ],
    });
    // Its own 150 prim on j1 and the earlier 200: 350 back; C's total is −200.
    const total = totalOf(lines, C);
    expect(total).toBe(-20_000);
    const carry = carryOutLines(lines, "2026-12-31", "devir");
    expect(carry).toEqual([
      expect.objectContaining({
        staffId: C,
        kind: "carry_out",
        amount: 20_000,
        date: "2026-12-31",
        note: "devir",
      }),
    ]);
    expect(
      carryOutLines([{ staffId: C, amount: 1 }], "2026-12-31", "")
    ).toEqual([]);
  });

  test("P6 as written: a base of 1.500 (150) and a deduction of 200 carry 50", () => {
    const lines = [
      { staffId: C, amount: 15_000 },
      { staffId: C, amount: -20_000 },
    ];
    expect(carryOutLines(lines, "2026-12-31", "")[0]?.amount).toBe(5_000);
  });

  test("P7: per job split by labour shares, equal shares to the first, percent per mechanic", () => {
    const perJob = rule({
      id: "r-job",
      method: "per_job",
      ratePpm: null,
      amount: 30_000,
    });
    const split = run({
      rules: [perJob],
      facts: [
        fact({ amount: 100_000, jobType: "w.o", jobId: "j1" }),
        fact({
          staffId: B,
          amount: 50_000,
          sourceId: "l2",
          jobType: "w.o",
          jobId: "j1",
        }),
      ],
    }).lines;
    expect(split.map((line) => [line.staffId, line.amount])).toEqual([
      [A, 20_000],
      [B, 10_000],
    ]);
    expect(split[0]).toMatchObject({
      sourceType: "w.o",
      sourceId: "j1",
      jobId: "j1",
      unit: "job",
      quantity: 10_000,
      unitAmount: 30_000,
      baseAmount: 100_000,
    });
    const equal = run({
      rules: [
        rule({ id: "r-job", method: "per_job", ratePpm: null, amount: 10_000 }),
      ],
      facts: [A, B, C].map((staffId, index) =>
        fact({
          staffId,
          amount: 50_000,
          sourceId: `l${String(index)}`,
          jobType: "w.o",
          jobId: "j1",
        })
      ),
    }).lines;
    expect(equal.map((line) => line.amount)).toEqual([3_334, 3_333, 3_333]);
    const percent = run({
      facts: [
        fact({ amount: 300_000, jobId: "j1", jobType: "w.o" }),
        fact({
          staffId: B,
          amount: 100_000,
          sourceId: "l2",
          jobId: "j1",
          jobType: "w.o",
        }),
      ],
    }).lines;
    expect(percent.map((line) => line.amount)).toEqual([30_000, 10_000]);
  });

  test("P8: rounded half away from zero, once, at the result", () => {
    const at = (ratePpm: number, amount: number) =>
      run({ rules: [rule({ ratePpm })], facts: [fact({ amount })] }).lines[0]
        ?.amount;
    expect(at(125_000, 123_460)).toBe(15_433);
    expect(at(75_000, 123_455)).toBe(9_259);
    // Two lines of half a kuruş each make one kuruş, not two.
    const halves = run({
      rules: [rule({ ratePpm: 5_000 })],
      facts: [fact({ amount: 100 }), fact({ amount: 100, sourceId: "l2" })],
    }).lines;
    expect(totalOf(halves)).toBe(1);
  });
});

describe("the other methods", () => {
  test("M14: per session 18 × 600 = 10.800, hourly 15 hours × 400 = 6.000", () => {
    const session = rule({
      id: "r-s",
      method: "per_session",
      ratePpm: null,
      amount: 60_000,
    });
    const sessions = run({
      rules: [session],
      facts: Array.from({ length: 18 }, (_, index) =>
        fact({
          sourceType: "scheduling.session",
          sourceId: `s${String(index)}`,
        })
      ),
    }).lines;
    expect(totalOf(sessions)).toBe(1_080_000);
    expect(sessions[0]).toMatchObject({ unit: "session", quantity: 10_000 });
    expect(
      run({ rules: [session], facts: [fact({ sessions: 2 })] }).lines[0]?.amount
    ).toBe(120_000);
    const hourly = rule({
      id: "r-h",
      method: "hourly",
      ratePpm: null,
      amount: 40_000,
    });
    const hours = run({
      rules: [hourly],
      facts: Array.from({ length: 10 }, (_, index) =>
        fact({ minutes: 90, sourceId: `t${String(index)}` })
      ),
    }).lines;
    expect(totalOf(hours)).toBe(600_000);
    expect(hours[0]).toMatchObject({
      unit: "minute",
      quantity: 900_000,
      unitAmount: 40_000,
    });
    // 50 minutes at 400 an hour is 333,33…: rounded with the rest.
    expect(
      run({ rules: [hourly], facts: [fact({ minutes: 50 })] }).lines[0]?.amount
    ).toBe(33_333);
  });

  test("per participant: below the minimum the floor is paid", () => {
    const participant = rule({
      id: "r-p",
      method: "per_participant",
      ratePpm: null,
      amount: 15_000,
      minParticipants: 4,
      floorAmount: 50_000,
    });
    const paid = (participants: number) =>
      run({ rules: [participant], facts: [fact({ participants })] }).lines[0]
        ?.amount;
    expect(paid(3)).toBe(50_000);
    expect(paid(4)).toBe(60_000);
    expect(paid(6)).toBe(90_000);
    const open = rule({
      id: "r-o",
      method: "per_participant",
      ratePpm: null,
      amount: 15_000,
    });
    expect(
      run({ rules: [open], facts: [fact({ participants: 1 })] }).lines[0]
    ).toMatchObject({ amount: 15_000, unit: "participant", quantity: 10_000 });
  });

  test("a fact without the rule's measure pays nothing and is listed", () => {
    const rules = [
      rule({ id: "p", scope: { kind: ["p"] } }),
      rule({
        id: "h",
        method: "hourly",
        ratePpm: null,
        amount: 1,
        scope: { kind: ["h"] },
      }),
      rule({
        id: "c",
        method: "per_participant",
        ratePpm: null,
        amount: 1,
        scope: { kind: ["c"] },
      }),
    ];
    const { lines, warnings } = run({
      rules,
      facts: ["p", "h", "c", "x"].map((kind) =>
        fact({ attributes: { kind }, sourceId: kind })
      ),
    });
    expect(lines).toEqual([]);
    expect(warnings).toEqual([
      {
        code: "no_measure",
        sourceType: "commercialdocument.line",
        sourceId: "p",
        staffId: A,
      },
      {
        code: "no_measure",
        sourceType: "commercialdocument.line",
        sourceId: "h",
        staffId: A,
      },
      {
        code: "no_measure",
        sourceType: "commercialdocument.line",
        sourceId: "c",
        staffId: A,
      },
      {
        code: "no_rule",
        sourceType: "commercialdocument.line",
        sourceId: "x",
        staffId: A,
      },
    ]);
  });

  test("per job: a job with no labour splits equally; a returned job pays back; the source is the job", () => {
    const perJob = rule({
      id: "r-job",
      method: "per_job",
      ratePpm: null,
      amount: 10_000,
    });
    const zero = run({
      rules: [perJob],
      facts: [fact(), fact({ staffId: B, sourceId: "l1" })],
    }).lines;
    // No job named: the source is the job; no labour: equal shares.
    expect(zero.map((line) => [line.sourceId, line.amount])).toEqual([
      ["l1", 5_000],
      ["l1", 5_000],
    ]);
    const back = run({
      rules: [perJob],
      facts: [fact({ amount: -100_000, jobType: "w.o", jobId: "j1" })],
    }).lines;
    expect(back[0]?.amount).toBe(-10_000);
  });

  test("stage shares: a share of the service or a fixed pay, split by stage and by staff", () => {
    const stages = [
      { stage: "wash", sharePpm: 600_000 },
      { stage: "dry", sharePpm: 400_000 },
    ];
    const byRate = rule({
      id: "r-st",
      method: "stage_share",
      ratePpm: 100_000,
      stageShares: stages,
    });
    const service = (staffId: string, stage: string | null, sourceId = "s1") =>
      fact({
        staffId,
        stage,
        sourceId,
        amount: 50_000,
        jobType: "w.o",
        jobId: "j1",
      });
    const { lines, warnings } = run({
      rules: [byRate],
      facts: [
        service(A, "wash"),
        service(B, "wash"),
        service(B, "wash"),
        service(C, "dry"),
        service(C, "polish"),
        service(C, null),
      ],
    });
    // 10 % of 500 is 50: 30 for washing (15 each), 20 for drying.
    expect(lines.map((line) => [line.staffId, line.amount, line.note])).toEqual(
      [
        [A, 1_500, "wash"],
        [B, 1_500, "wash"],
        [C, 2_000, "dry"],
      ]
    );
    expect(lines[0]).toMatchObject({
      jobId: "j1",
      baseAmount: 50_000,
      ratePpm: 100_000,
    });
    expect(warnings.map((item) => item.code)).toEqual([
      "unknown_stage",
      "unknown_stage",
    ]);
    const fixed = rule({
      id: "r-fx",
      method: "stage_share",
      ratePpm: null,
      amount: 1_000,
      stageShares: stages,
    });
    const alone = run({
      rules: [fixed],
      facts: [fact({ stage: "wash", amount: 50_000 })],
    });
    expect(alone.lines.map((line) => line.amount)).toEqual([600]);
    expect(alone.lines[0]).toMatchObject({ jobId: null, unitAmount: 1_000 });
    expect(alone.warnings).toEqual([
      {
        code: "stage_without_staff",
        sourceType: "commercialdocument.line",
        sourceId: "l1",
        staffId: null,
      },
    ]);
  });
});

describe("the rule a fact is paid by", () => {
  test("the most specific rule in force: staff's own, then scope keys, then the oldest", () => {
    const general = rule({ id: "b-general" });
    const older = rule({
      id: "c-older",
      createdAt: "2025-01-01T00:00:00.000Z",
    });
    const twin = rule({ id: "a-twin", createdAt: "2025-01-01T00:00:00.000Z" });
    const scoped = rule({ id: "scoped", scope: { repairType: ["mechanic"] } });
    const own = rule({ id: "own", staffId: A });
    const other = rule({ id: "other", staffId: B });
    const expired = rule({
      id: "expired",
      staffId: A,
      validUntil: "2026-10-31",
    });
    const future = rule({ id: "future", staffId: A, validFrom: "2026-12-01" });
    const now = rule({
      id: "now",
      staffId: A,
      validFrom: "2026-11-01",
      validUntil: "2026-11-30",
    });
    const plain = fact();
    const mechanic = fact({ attributes: { repairType: "mechanic" } });
    expect(pickRule([general, older], plain)?.id).toBe("c-older");
    expect(pickRule([older, twin], plain)?.id).toBe("a-twin");
    expect(pickRule([twin, older], plain)?.id).toBe("a-twin");
    expect(pickRule([general, scoped], mechanic)?.id).toBe("scoped");
    expect(pickRule([general, scoped], plain)?.id).toBe("b-general");
    expect(
      pickRule([scoped], fact({ attributes: { repairType: "paint" } }))
    ).toBeUndefined();
    expect(pickRule([scoped, own, other], mechanic)?.id).toBe("own");
    expect(pickRule([expired, future, general], plain)?.id).toBe("b-general");
    expect(pickRule([expired, now], plain)?.id).toBe("now");
  });
});

describe("return deductions", () => {
  test("only within the paying rule's window, once, and never a zero line", () => {
    const facts = [
      fact({ amount: 200_000, jobType: "workorder.work_order", jobId: "j1" }),
    ];
    const deductions = (input: Partial<Input>) =>
      run({ facts, ...input }).lines.filter(
        (line) => line.kind === "deduction"
      );
    expect(deductions({ returns: [returnOf()] })).toHaveLength(1);
    // 31 days after delivery, a window of 30: no deduction.
    expect(
      deductions({ returns: [returnOf({ returnOpenedOn: "2026-12-06" })] })
    ).toEqual([]);
    // Opened before the delivery: not a return of that job.
    expect(
      deductions({ returns: [returnOf({ returnOpenedOn: "2026-11-01" })] })
    ).toEqual([]);
    // A rule without a window deducts nothing.
    expect(deductions({ returns: [returnOf()], windowOf: () => null })).toEqual(
      []
    );
    // Another period took it already.
    expect(deductions({ returns: [returnOf()], deducted: () => true })).toEqual(
      []
    );
    // Earlier lines that add up to nothing.
    expect(
      deductions({
        facts: [],
        returns: [returnOf()],
        priorJobLines: () => [
          { staffId: B, ruleId: "r", baseAmount: 100, amount: 10 },
          { staffId: B, ruleId: "r", baseAmount: -100, amount: -10 },
        ],
      })
    ).toEqual([]);
  });

  test("two returns of one job in a period take its pay back once, without a rule lookup of a deduction", () => {
    const facts = [
      fact({ amount: 200_000, jobType: "workorder.work_order", jobId: "j1" }),
    ];
    const asked: string[] = [];
    const { lines } = run({
      facts,
      returns: [returnOf(), returnOf({ returnId: "j8", date: "2026-11-22" })],
      windowOf: (ruleId) => {
        asked.push(ruleId);
        return 30;
      },
    });
    expect(
      lines
        .filter((line) => line.kind === "deduction")
        .map((line) => line.amount)
    ).toEqual([-20_000]);
    expect(asked).toEqual(["r-percent", "r-percent"]);
    expect(totalOf(lines)).toBe(0);
  });
});
