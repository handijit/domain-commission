import type { DatabaseSync } from "node:sqlite";

import type {
  CommissionBasis,
  CommissionBasisSource,
  CommissionPeriods,
  Statement,
} from "../../lib/index";

// Version 1.6.0's reading of a period, a question for every fact and a name for every line; the
// faster one must answer the same.

/** Whether approved periods paid for a source more than refunds took back. */
const wasPaid = (db: DatabaseSync, type: string, id: string): boolean =>
  (
    db
      .prepare(
        `SELECT coalesce(sum(l.amount), 0) AS total FROM commission_line l
       JOIN commission_period p ON p.id = l.period_id
      WHERE l.deleted_at IS NULL AND p.deleted_at IS NULL AND l.rule_id IS NOT NULL
        AND p.status IN ('approved', 'paid')
        AND ((l.kind = 'base' AND l.source_type = ? AND l.source_id = ?)
          OR (l.kind = 'clawback' AND l.ref_type = ? AND l.ref_id = ?))`
      )
      .get(type, id, type, id) as { total: number }
  ).total > 0;

/** Each person's part of a statement by source. */
const basisOf = (
  { entries }: Statement,
  sourceOf: CommissionPeriods["sourceOf"]
): CommissionBasis[] =>
  entries.map((entry) => {
    const sources = new Map<string, CommissionBasisSource>();
    for (const line of entry.lines) {
      const named = sourceOf(line);
      const key =
        line.jobId === null
          ? (named?.recordId ?? line.id)
          : `${line.jobType as string}|${line.jobId}`;
      const known = sources.get(key);
      sources.set(key, {
        reference: named?.reference ?? line.note,
        recordId: named?.recordId ?? null,
        baseAmount:
          (known?.baseAmount ?? 0) +
          (line.kind === "base" ? line.baseAmount : 0),
        amount: (known?.amount ?? 0) + line.amount,
      });
    }
    return {
      staffId: entry.staffId,
      name: entry.name,
      jobs: entry.jobs,
      baseAmount: entry.baseAmount,
      commissionAmount: entry.commissionAmount,
      deductionAmount: entry.deductionAmount + entry.clawbackAmount,
      payableAmount: entry.payableAmount,
      sources: [...sources.values()],
    };
  });

export { basisOf, wasPaid };
