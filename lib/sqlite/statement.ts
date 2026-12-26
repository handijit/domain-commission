import { compareTr } from "@handijitcom/tr";

import type {
  Line,
  Statement,
  StatementEntry,
} from "@handijitcom/domain-commission";

import type { Context } from "./context";

/** Each staff member's lines and totals, by name; the lines keep their order. */
const statementEntries = (
  x: Context,
  lines: readonly Line[]
): Pick<Statement, "entries" | "totalAmount"> => {
  const byStaff = new Map<string, StatementEntry>();
  for (const line of lines) {
    let entry = byStaff.get(line.staffId);
    if (entry === undefined) {
      const card = x.staff(line.staffId, { deleted: true });
      entry = {
        staffId: line.staffId,
        name: card.name,
        code: card.code,
        lines: [],
        jobs: 0,
        baseAmount: 0,
        earnedAmount: 0,
        commissionAmount: 0,
        deductionAmount: 0,
        clawbackAmount: 0,
        carryInAmount: 0,
        carryOutAmount: 0,
        adjustmentAmount: 0,
        payableAmount: 0,
      };
      byStaff.set(line.staffId, entry);
    }
    entry.lines.push(line);
    entry.earnedAmount += line.earnedAmount;
    entry.payableAmount += line.amount;
    const field = {
      base: "commissionAmount",
      deduction: "deductionAmount",
      clawback: "clawbackAmount",
      carry_in: "carryInAmount",
      carry_out: "carryOutAmount",
      adjustment: "adjustmentAmount",
    } as const;
    entry[field[line.kind]] += line.amount;
    if (line.kind === "base") entry.baseAmount += line.baseAmount;
  }
  const entries = [...byStaff.values()]
    .map((entry) => ({
      ...entry,
      jobs: new Set(
        entry.lines
          .filter((line) => line.kind === "base" && line.jobId !== null)
          .map((line) => `${line.jobType as string}|${line.jobId as string}`)
      ).size,
    }))
    .sort((a, b) => compareTr(a.name, b.name));
  return {
    entries,
    totalAmount: entries.reduce((sum, entry) => sum + entry.payableAmount, 0),
  };
};

export { statementEntries };
