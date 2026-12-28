import { mergeTexts } from "@handijitcom/app-kit";
import { isCalendarDate } from "@handijitcom/data";
import type { FieldIssue } from "@handijitcom/data";
import {
  COMMISSION_TEXTS,
  commissionPeriodChannels,
  isPeriodMonth,
  LIMITS,
} from "@handijitcom/domain-commission";
import type {
  ApproveShownInput,
  CommissionPeriods,
  CommissionTextOverrides,
  ComputePeriodInput,
  PayPeriodInput,
  ShownPay,
} from "@handijitcom/domain-commission";
import { inputSchema } from "@handijitcom/engine-kit";
import type { StandardSchema } from "@handijitcom/engine-kit";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type {
  OperationTable,
  OperationWorld,
} from "@handijitcom/engine-kit/sqlite";

/** Options of `commissionPeriodOps`. */
type CommissionPeriodOpsOptions = {
  /** The module the operations belong to. Default `commission`. */
  readonly module?: string;
  /** The channels' prefix (`commissionPeriodChannels`). Default `commission`. */
  readonly channel?: string;
  /** Whether the engine pays its periods itself (`money`): adds the payment. Default false. */
  readonly pay?: boolean;
  /** The program's words over `COMMISSION_TEXTS`, as `commissionPeriods` takes them. */
  readonly texts?: CommissionTextOverrides;
};

type Check = {
  readonly isRight: (value: unknown) => boolean;
  readonly message: string;
  readonly isOptional?: boolean;
};

/** An input read field by field; a wrong one is an issue in the user's words. */
const input = <T>(
  checksOf: (given: Readonly<Record<string, unknown>>) => Record<string, Check>
): StandardSchema<unknown, T> =>
  inputSchema<T>((value) => {
    const given = (
      typeof value === "object" && value !== null ? value : {}
    ) as Record<string, unknown>;
    const issues: FieldIssue[] = [];
    const output: Record<string, unknown> = {};
    for (const [field, { isRight, message, isOptional }] of Object.entries(
      checksOf(given)
    )) {
      const each = given[field] ?? undefined;
      if (each === undefined && isOptional === true) continue;
      if (isRight(each)) output[field] = each;
      else issues.push({ field, message });
    }
    return issues.length > 0 ? { issues } : { value: output as T };
  });

/** Whether a value is the words of the questions said yes to. */
const isWords = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((each) => typeof each === "string");

/** Whether a value is each person's pay as a screen showed it. */
const isShown = (value: unknown): value is readonly ShownPay[] =>
  Array.isArray(value) &&
  value.length <= LIMITS.facts &&
  value.every((each: unknown) => {
    const { staffId, amount } = (each ?? {}) as Partial<ShownPay>;
    return typeof staffId === "string" && Number.isSafeInteger(amount);
  });

/**
 * The period operations of an engine (`commissionPeriodChannels`, `commissionPeriodOperations`):
 * the periods, a month with each person's pay as stored or as it would be computed now, a
 * computation (one undo step), the approval that makes a period final (no undo; by the period's
 * version, or by the days and what was shown), taking that approval back, the payment, a statement and a person's last periods. Each
 * answers `{ ok: true, value }` or the refusal (`operationTable`).
 */
const commissionPeriodOps = (
  world: OperationWorld,
  periods: CommissionPeriods,
  {
    module = "commission",
    channel = "commission",
    pay = false,
    texts: overrides,
  }: CommissionPeriodOpsOptions = {}
): OperationTable => {
  const texts = mergeTexts(COMMISSION_TEXTS, overrides);
  const channels = commissionPeriodChannels(channel);
  const id: Check = {
    isRight: (value) => typeof value === "string" && value !== "",
    message: texts.fields.invalidId,
  };
  const version: Check = {
    isRight: (value) => Number.isSafeInteger(value) && (value as number) >= 1,
    message: texts.periods.invalidVersion,
  };
  const day: Check = {
    isRight: (value) => typeof value === "string" && isCalendarDate(value),
    message: texts.fields.invalidDay,
  };
  const versioned = { id, version };
  const month = input<{ month: string }>(() => ({
    month: { isRight: isPeriodMonth, message: texts.periods.invalidMonth },
  }));

  return operationTable(world, module, {
    [channels.list]: operation({
      input: input<object>(() => ({})),
      run: () => periods.list(),
    }),
    [channels.month]: operation({
      input: month,
      run: ({ month: of }) => periods.month(of),
    }),
    [channels.preview]: operation({
      input: month,
      run: ({ month: of }) => periods.preview(of),
    }),
    [channels.statement]: operation({
      input: input<{ id: string; staff?: string }>(() => ({
        id,
        staff: { ...id, isOptional: true },
      })),
      run: ({ id: periodId, staff }) => periods.statement(periodId, staff),
    }),
    [channels.ofStaff]: operation({
      input: input<{ staff: string }>(() => ({ staff: id })),
      run: ({ staff }) => periods.ofStaff(staff),
    }),
    [channels.compute]: operation({
      input: input<ComputePeriodInput>((given) =>
        (given.id ?? undefined) === undefined
          ? {
              startsOn: day,
              endsOn: day,
              label: {
                isRight: (value) => typeof value === "string",
                message: texts.fields.required,
                isOptional: true,
              },
            }
          : versioned
      ),
      undo: texts.periods.computed,
      run: (period) => periods.compute(period),
    }),
    [channels.approve]: operation({
      input: input<{ id: string; version: number } | ApproveShownInput>(
        (given) =>
          (given.shown ?? undefined) === undefined
            ? versioned
            : {
                startsOn: day,
                endsOn: day,
                shown: {
                  isRight: isShown,
                  message: texts.periods.invalidVersion,
                },
              }
      ),
      write: true,
      run: (period) =>
        "id" in period
          ? periods.approve(period.id, period.version)
          : periods.approveShown(period),
    }),
    [channels.reopen]: operation({
      input: input<{ id: string; version: number }>(() => versioned),
      write: true,
      run: ({ id: periodId, version: known }) =>
        periods.reopen(periodId, known),
    }),
    ...(pay
      ? {
          [channels.pay]: operation({
            input: input<PayPeriodInput>(() => ({
              ...versioned,
              paidOn: day,
              method: {
                isRight: (value) => value === "cash" || value === "transfer",
                message: texts.periods.invalidMethod,
              },
              accept: {
                isRight: isWords,
                message: texts.fields.invalidChoice,
                isOptional: true,
              },
            })),
            write: true,
            run: (payment) => periods.pay(payment),
          }),
        }
      : {}),
  });
};

export { commissionPeriodOps };
export type { CommissionPeriodOpsOptions };
