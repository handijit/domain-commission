import { mergeTexts } from "@handijitcom/app-kit";
import { isCalendarDate } from "@handijitcom/data";
import type { FieldIssue } from "@handijitcom/data";
import {
  COMMISSION_TEXTS,
  commissionPeriodChannels,
  isPeriodMonth,
} from "@handijitcom/domain-commission";
import type {
  CommissionPeriods,
  CommissionTextOverrides,
  ComputePeriodInput,
  PayPeriodInput,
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

/**
 * The period operations of an engine (`commissionPeriodChannels`, `commissionPeriodOperations`):
 * the periods, a month with each person's pay, a computation (one undo step), the approval that
 * makes a period final (no undo), the payment, a statement and a person's last periods. Each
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

  return operationTable(world, module, {
    [channels.list]: operation({
      input: input<object>(() => ({})),
      run: () => periods.list(),
    }),
    [channels.month]: operation({
      input: input<{ month: string }>(() => ({
        month: {
          isRight: isPeriodMonth,
          message: texts.periods.invalidMonth,
        },
      })),
      run: ({ month }) => periods.month(month),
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
      input: input<{ id: string; version: number }>(() => versioned),
      write: true,
      run: (period) => periods.approve(period.id, period.version),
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
