import type { CommissionPeriodAction } from "../types/periods";

type Access = "read" | "write";

const ACTIONS: Readonly<
  Record<
    CommissionPeriodAction,
    { readonly name: string; readonly access: Access }
  >
> = Object.freeze({
  list: { name: "period.list", access: "read" },
  month: { name: "month", access: "read" },
  preview: { name: "period.preview", access: "read" },
  statement: { name: "statement", access: "read" },
  ofStaff: { name: "staff", access: "read" },
  compute: { name: "period.compute", access: "write" },
  approve: { name: "period.approve", access: "write" },
  reopen: { name: "period.reopen", access: "write" },
  pay: { name: "period.pay", access: "write" },
});

/** The channel of each period operation under an engine's prefix (`commission.period.compute`). */
const commissionPeriodChannels = (
  prefix = "commission"
): Readonly<Record<CommissionPeriodAction, string>> =>
  Object.freeze(
    Object.fromEntries(
      Object.entries(ACTIONS).map(([action, { name }]) => [
        action,
        `${prefix}.${name}`,
      ])
    ) as Record<CommissionPeriodAction, string>
  );

/**
 * The access of each period channel, for an engine's channel list (`engineChannels`). The payment
 * is there only for an engine that pays its periods itself (`pay`), not through the staff account.
 */
const commissionPeriodOperations = (
  prefix = "commission",
  { pay = false }: { readonly pay?: boolean } = {}
): Readonly<Record<string, Access>> =>
  Object.freeze(
    Object.fromEntries(
      Object.entries(ACTIONS)
        .filter(([action]) => pay || action !== "pay")
        .map(([, { name, access }]) => [`${prefix}.${name}`, access])
    )
  );

export { commissionPeriodChannels, commissionPeriodOperations };
