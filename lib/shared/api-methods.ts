import {
  createLocalClient,
  createServiceClient,
  createServiceDispatcher,
} from "@handijitcom/data";
import type { ServiceDispatcher, ServiceInvoke } from "@handijitcom/data";

import type {
  CommissionApi,
  CommissionClient,
  CommissionMethod,
} from "../types/api";
import { reviveCommissionError } from "./errors";

/**
 * Every method of `CommissionApi` by its bridge name (`periods.compute`), for the data process's
 * bridge (`@handijitcom/data`'s service client and dispatcher). Reads first, then writes;
 * `COMMISSION_WRITE_METHODS` names the writes, which a read-only (expired) program refuses.
 */
const COMMISSION_API_METHODS: readonly CommissionMethod[] = [
  "rules.get",
  "rules.list",
  "plans.get",
  "plans.list",
  "plans.revision",
  "plans.revisionOn",
  "shares.list",
  "periods.get",
  "periods.list",
  "periods.preview",
  "lines.list",
  "statement.get",
  "disputes.get",
  "disputes.list",
  "payouts.list",
  "rules.save",
  "rules.remove",
  "plans.save",
  "plans.remove",
  "plans.saveRevision",
  "shares.save",
  "shares.remove",
  "periods.create",
  "periods.remove",
  "periods.compute",
  "periods.submit",
  "periods.approve",
  "periods.returnToDraft",
  "periods.reopen",
  "periods.markPaid",
  "lines.addAdjustment",
  "lines.removeAdjustment",
  "disputes.open",
  "disputes.startReview",
  "disputes.decide",
  "payouts.prepare",
  "payouts.markExported",
];

/** The methods that write. */
const COMMISSION_WRITE_METHODS: readonly CommissionMethod[] =
  COMMISSION_API_METHODS.slice(COMMISSION_API_METHODS.indexOf("rules.save"));

/** The error revivers of the module's client: an `CommissionError` comes back as one. */
const COMMISSION_ERROR_REVIVERS = {
  CommissionError: reviveCommissionError,
} as const;

/** The service with one key per bridge name, as data's dispatcher calls it. */
type FlatApi = {
  [Method in CommissionMethod]: Method extends `${infer Group}.${infer Name}`
    ? Group extends keyof CommissionApi
      ? Name extends keyof CommissionApi[Group]
        ? CommissionApi[Group][Name]
        : never
      : never
    : never;
};

const split = (method: string): [string, string] =>
  method.split(".") as [string, string];

/** The service flattened to its bridge names. */
const flatten = (api: CommissionApi): FlatApi =>
  Object.fromEntries(
    COMMISSION_API_METHODS.map((method) => {
      const [group, name] = split(method);
      const part = api[group as keyof CommissionApi] as unknown as Record<
        string,
        (...args: unknown[]) => unknown
      >;
      return [method, (...args: unknown[]) => part[name]?.(...args)];
    })
  ) as unknown as FlatApi;

/** A flat client grouped again by namespace (`client.periods.compute`). */
const nest = (flat: Record<string, unknown>): CommissionClient => {
  const client: Record<string, Record<string, unknown>> = {};
  for (const method of COMMISSION_API_METHODS) {
    const [group, name] = split(method);
    (client[group] ??= {})[name] = flat[method];
  }
  return client as unknown as CommissionClient;
};

/**
 * The renderer's half of the bridge: `CommissionClient` over the program's `invoke` (one IPC
 * channel that carries the method's name and arguments). A refusal comes back as an
 * `CommissionError` with its code and fields; a stale version as data's `DataError`
 * (`VERSION_CONFLICT`).
 */
const createCommissionClient = (invoke: ServiceInvoke): CommissionClient =>
  nest(
    createServiceClient<FlatApi, CommissionMethod>({
      methods: COMMISSION_API_METHODS,
      invoke,
      errors: COMMISSION_ERROR_REVIVERS,
    })
  );

/**
 * The data process's half: answers an `CommissionClient`'s calls with the service, refuses the
 * writes while `readOnly()` is true (the license is not in force), and sends every
 * refusal as plain data so its code and fields cross the process.
 */
const createCommissionDispatcher = (
  service: CommissionApi,
  { readOnly }: { readOnly?: () => boolean } = {}
): ServiceDispatcher =>
  createServiceDispatcher<FlatApi, CommissionMethod, undefined>({
    methods: COMMISSION_API_METHODS,
    service: flatten(service),
    writes: COMMISSION_WRITE_METHODS,
    ...(readOnly === undefined ? {} : { readOnly }),
  });

/**
 * The service as a screen calls it, through `@handijitcom/data`'s local client: every call goes
 * through the dispatcher and a structured clone, as an IPC round trip makes it, and a refusal
 * comes back as an `CommissionError` with its code and fields. For tests, stories and a
 * single-process host; `readOnly` refuses the writes as an expired program does.
 */
const asCommissionClient = (
  service: CommissionApi,
  { readOnly }: { readOnly?: () => boolean } = {}
): CommissionClient =>
  nest(
    createLocalClient<FlatApi, CommissionMethod>({
      methods: COMMISSION_API_METHODS,
      service: flatten(service),
      writes: COMMISSION_WRITE_METHODS,
      errors: COMMISSION_ERROR_REVIVERS,
      ...(readOnly === undefined ? {} : { readOnly }),
    })
  );

export {
  asCommissionClient,
  createCommissionClient,
  createCommissionDispatcher,
  COMMISSION_API_METHODS,
  COMMISSION_ERROR_REVIVERS,
  COMMISSION_WRITE_METHODS,
};
