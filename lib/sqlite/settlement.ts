import { compareTr } from "@handijitcom/tr";

import {
  COMMISSION_RECORD_TYPES,
  lineDraft,
  validateDecision,
  validateDisputeInput,
} from "@handijitcom/domain-commission";
import type {
  Dispute,
  DisputeApi,
  DisputeId,
  ExtraPayment,
  ExtraPaymentId,
  LineId,
  PayoutApi,
  PeriodId,
  PlanRevision,
  StatementApi,
  StatementEntry,
} from "@handijitcom/domain-commission";

import type { Context } from "./context";
import type { PeriodsPart } from "./periods";
import type { PlansPart } from "./plans";

type DisputeRow = {
  id: string;
  version: number;
  created_at: string;
  updated_at: string;
  line_id: string;
  period_id: string;
  staff_id: string;
  reason: string;
  attachment_id: string | null;
  status: Dispute["status"];
  manager_accepted: number | null;
  manager_note: string;
  manager_by: string | null;
  finance_accepted: number | null;
  finance_note: string;
  finance_by: string | null;
  correction_amount: number | null;
  target_period_id: string | null;
  adjustment_line_id: string | null;
};

type PaymentRow = {
  id: string;
  version: number;
  created_at: string;
  updated_at: string;
  period_id: string;
  staff_id: string;
  staff_code: string | null;
  staff_name: string;
  pay_code: string;
  amount: number;
  exported_at: string | null;
  export_ref: string | null;
};

const flag = (value: number | null): boolean | null =>
  value === null ? null : value === 1;

const toDispute = (row: DisputeRow): Dispute => ({
  id: row.id as DisputeId,
  version: row.version,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  lineId: row.line_id as LineId,
  periodId: row.period_id as PeriodId,
  staffId: row.staff_id,
  reason: row.reason,
  attachmentId: row.attachment_id,
  status: row.status,
  managerAccepted: flag(row.manager_accepted),
  managerNote: row.manager_note,
  managerBy: row.manager_by,
  financeAccepted: flag(row.finance_accepted),
  financeNote: row.finance_note,
  financeBy: row.finance_by,
  correctionAmount: row.correction_amount,
  targetPeriodId: row.target_period_id as PeriodId | null,
  adjustmentLineId: row.adjustment_line_id as LineId | null,
});

const toPayment = (row: PaymentRow): ExtraPayment => ({
  id: row.id as ExtraPaymentId,
  version: row.version,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  periodId: row.period_id as PeriodId,
  staffId: row.staff_id,
  staffCode: row.staff_code,
  staffName: row.staff_name,
  payCode: row.pay_code,
  amount: row.amount,
  exportedAt: row.exported_at,
  exportRef: row.export_ref,
});

/** The statement (döküm): each staff member's lines and totals, as the PDF prints them. */
const createStatement = (x: Context, periods: PeriodsPart): StatementApi => ({
  get: (periodId, staffId) =>
    x.tx(() => {
      const period = periods.period(periodId);
      const lines = periods.lines.list({
        periodId: period.id,
        ...(staffId === undefined ? {} : { staffId }),
      });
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
              .map(
                (line) => `${line.jobType as string}|${line.jobId as string}`
              )
          ).size,
        }))
        .sort((a, b) => compareTr(a.name, b.name));
      return {
        period,
        entries,
        totalAmount: entries.reduce(
          (sum, entry) => sum + entry.payableAmount,
          0
        ),
      };
    }),
});

/**
 * Disputes: opened by the staff member, decided by the manager and, above the threshold, by
 * finance.
 */
const createDisputes = (
  x: Context,
  periods: PeriodsPart,
  plans: PlansPart
): DisputeApi => {
  const dispute = (id: unknown): DisputeRow =>
    x.row<DisputeRow>("commission_dispute", id, "disputeNotFound");

  const expect = (row: DisputeRow, status: Dispute["status"][]): void => {
    if (!status.includes(row.status))
      x.fail("disputeStatus", {
        status: x.texts.labels.disputeStatus[row.status],
      });
  };

  const open: DisputeApi["open"] = (input) => {
    const { value, fields } = validateDisputeInput(input, x.texts);
    x.invalid(fields);
    return x.tx(() => {
      const line = periods.line(value.lineId);
      const taken = x.get(
        `SELECT 1 FROM commission_dispute
          WHERE line_id = ? AND deleted_at IS NULL AND status IN ('open', 'manager_review', 'finance_review')`,
        line.id
      );
      if (taken !== undefined) x.fail("disputeOpen");
      return toDispute(
        x.stores.dispute.insert({
          line_id: line.id,
          period_id: line.periodId,
          staff_id: line.staffId,
          reason: value.reason,
          attachment_id: value.attachmentId,
          status: "open",
          manager_accepted: null,
          manager_note: "",
          manager_by: null,
          finance_accepted: null,
          finance_note: "",
          finance_by: null,
          correction_amount: null,
          target_period_id: null,
          adjustment_line_id: null,
        }) as DisputeRow
      );
    });
  };

  const get: DisputeApi["get"] = (id) => {
    const row = x.get<DisputeRow>(
      "SELECT * FROM commission_dispute WHERE id = ? AND deleted_at IS NULL",
      id
    );
    return row === undefined ? null : toDispute(row);
  };

  const list: DisputeApi["list"] = (query = {}) =>
    x
      .all<DisputeRow>(
        "SELECT * FROM commission_dispute WHERE deleted_at IS NULL ORDER BY created_at, id"
      )
      .filter(
        (row) =>
          (query.periodId === undefined || row.period_id === query.periodId) &&
          (query.staffId === undefined || row.staff_id === query.staffId) &&
          (query.status === undefined || row.status === query.status)
      )
      .map(toDispute);

  const startReview: DisputeApi["startReview"] = (id, version) =>
    x.tx(() => {
      const row = dispute(id);
      expect(row, ["open"]);
      return toDispute(
        x.stores.dispute.update(row.id, version, {
          status: "manager_review",
        }) as DisputeRow
      );
    });

  const decide: DisputeApi["decide"] = (id, version, decision) => {
    const { value, fields } = validateDecision(decision, x.texts);
    x.invalid(fields);
    return x.tx(() => {
      const row = dispute(id);
      expect(row, ["manager_review", "finance_review"]);
      const manager = row.status === "manager_review";
      const by = x.data.actor();
      const own = manager
        ? {
            manager_accepted: value.accept,
            manager_note: value.note,
            manager_by: by,
          }
        : {
            finance_accepted: value.accept,
            finance_note: value.note,
            finance_by: by,
          };
      let status: Dispute["status"] = value.accept ? "accepted" : "rejected";
      let adjustment: string | null = null;
      if (value.accept) {
        const amount = value.correctionAmount as number;
        const target = periods.period(value.targetPeriodId);
        periods.writable(target, "targetNotOpen");
        const line = periods.line(row.line_id);
        // A plan line's revision is always there (a foreign key).
        const threshold =
          line.planRevisionId === null
            ? null
            : (plans.revision(line.planRevisionId) as PlanRevision)
                .financeThresholdAmount;
        if (manager && threshold !== null && Math.abs(amount) >= threshold)
          status = "finance_review";
        else
          adjustment = periods.writeManual(
            target.id,
            lineDraft({
              staffId: row.staff_id,
              kind: "adjustment",
              date: target.endsOn,
              amount,
              refType: COMMISSION_RECORD_TYPES.dispute,
              refId: row.id,
              note: `${x.texts.notes.dispute}: ${row.reason}`.slice(0, 1000),
            })
          ).id;
      }
      const updated = toDispute(
        x.stores.dispute.update(row.id, version, {
          ...own,
          status,
          correction_amount: value.correctionAmount,
          target_period_id: value.targetPeriodId,
          adjustment_line_id: adjustment,
        }) as DisputeRow
      );
      if (status !== "finance_review")
        x.emit({ type: "commission.dispute.decided", dispute: updated });
      return updated;
    });
  };

  return { open, get, list, startReview, decide };
};

/** A pay code of the payroll program (`PRIM`, `EK-ODEME`). */
const PAY_CODE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}$/;

/** The extra payment list: rows of approved periods the accounting export writes once. */
const createPayouts = (x: Context, periods: PeriodsPart): PayoutApi => {
  const rowsOf = (periodId: string): PaymentRow[] =>
    x.all<PaymentRow>(
      "SELECT * FROM commission_extra_payment WHERE period_id = ? AND deleted_at IS NULL ORDER BY staff_name, id",
      periodId
    );

  const prepare: PayoutApi["prepare"] = (periodId, payCode = "PRIM") => {
    if (typeof payCode !== "string" || !PAY_CODE.test(payCode))
      throw new TypeError("payouts.prepare: payCode must be a code");
    return x.tx(() => {
      const period = periods.period(periodId);
      if (period.status !== "approved" && period.status !== "paid")
        x.fail("payoutNotApproved");
      if (rowsOf(period.id).length === 0)
        for (const { staff_id: staffId, total } of x.all<{
          staff_id: string;
          total: number;
        }>(
          `SELECT staff_id, sum(amount) AS total FROM commission_line
            WHERE period_id = ? AND deleted_at IS NULL GROUP BY staff_id HAVING sum(amount) > 0`,
          period.id
        )) {
          const card = x.staff(staffId, { deleted: true });
          x.stores.extraPayment.insert({
            period_id: period.id,
            staff_id: staffId,
            staff_code: card.code,
            staff_name: card.name,
            pay_code: payCode,
            amount: total,
            exported_at: null,
            export_ref: null,
          });
        }
      return rowsOf(period.id)
        .map(toPayment)
        .sort((a, b) => compareTr(a.staffName, b.staffName));
    });
  };

  const list: PayoutApi["list"] = (query = {}) =>
    x
      .all<PaymentRow>(
        "SELECT * FROM commission_extra_payment WHERE deleted_at IS NULL ORDER BY created_at, id"
      )
      .filter(
        (row) =>
          (query.periodId === undefined || row.period_id === query.periodId) &&
          (query.exported === undefined ||
            (row.exported_at !== null) === query.exported)
      )
      .map(toPayment);

  const markExported: PayoutApi["markExported"] = (ids, exportRef) => {
    if (!Array.isArray(ids))
      throw new TypeError("payouts.markExported: ids must be a list");
    if (
      typeof exportRef !== "string" ||
      exportRef.trim() === "" ||
      exportRef.length > 80
    )
      throw new TypeError(
        "payouts.markExported: exportRef must be a short text"
      );
    return x.tx(() => {
      const at = x.data.now();
      const payments = ids.map((id) => {
        const row = x.row<PaymentRow>(
          "commission_extra_payment",
          id,
          "notFound"
        );
        if (row.export_ref !== null)
          x.fail("payoutExported", {
            name: row.staff_name,
            ref: row.export_ref,
          });
        return toPayment(
          x.stores.extraPayment.update(row.id, row.version, {
            exported_at: at,
            export_ref: exportRef.trim(),
          }) as PaymentRow
        );
      });
      x.emit({ type: "commission.payouts.exported", payments });
      return payments;
    });
  };

  return { prepare, list, markExported };
};

export { createDisputes, createPayouts, createStatement };
