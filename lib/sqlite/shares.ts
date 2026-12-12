import {
  validateShareInput,
  validateShareTotal,
} from "@handijitcom/domain-commission";
import type {
  SalesFact,
  Share,
  ShareApi,
  ShareId,
} from "@handijitcom/domain-commission";

import type { Context } from "./context";

type CheckedShareTarget = {
  customerId: string | null;
  sourceType: string | null;
  sourceId: string | null;
};

type ShareRow = {
  id: string;
  version: number;
  created_at: string;
  updated_at: string;
  customer_id: string | null;
  source_type: string | null;
  source_id: string | null;
  staff_id: string;
  share_ppm: number;
  valid_from: string | null;
  valid_until: string | null;
};

const toShare = (row: ShareRow): Share => ({
  id: row.id as ShareId,
  version: row.version,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  customerId: row.customer_id,
  sourceType: row.source_type,
  sourceId: row.source_id,
  staffId: row.staff_id,
  sharePpm: row.share_ppm,
  validFrom: row.valid_from,
  validUntil: row.valid_until,
});

const IN_FORCE =
  "(valid_from IS NULL OR valid_from <= ?) AND (valid_until IS NULL OR valid_until >= ?)";

type SharesPart = ShareApi & {
  /** The shares crediting a sales line: its own, else its customer's, in force on its day. */
  sharesFor: (fact: SalesFact) => { staffId: string; sharePpm: number }[];
};

const createShares = (x: Context): SharesPart => {
  /** The live shares of the same customer or sales line, other than the one saved. */
  const siblings = (value: CheckedShareTarget, id: string | undefined) =>
    (value.customerId === null
      ? x.all<ShareRow>(
          "SELECT * FROM commission_share WHERE deleted_at IS NULL AND source_type = ? AND source_id = ?",
          value.sourceType,
          value.sourceId
        )
      : x.all<ShareRow>(
          "SELECT * FROM commission_share WHERE deleted_at IS NULL AND customer_id = ?",
          value.customerId
        )
    )
      .filter((row) => row.id !== id)
      .map((row) => ({
        sharePpm: row.share_ppm,
        validFrom: row.valid_from,
        validUntil: row.valid_until,
      }));

  const save: ShareApi["save"] = (input) => {
    const { value, fields } = validateShareInput(input, x.texts);
    x.invalid(fields);
    return x.tx(() => {
      x.staff(value.staffId);
      if (input.id !== undefined)
        x.row<ShareRow>("commission_share", input.id, "notFound");
      x.invalid(validateShareTotal(value, siblings(value, input.id), x.texts));
      const values = {
        customer_id: value.customerId,
        source_type: value.sourceType,
        source_id: value.sourceId,
        staff_id: value.staffId,
        share_ppm: value.sharePpm,
        valid_from: value.validFrom,
        valid_until: value.validUntil,
      };
      if (input.id === undefined)
        return toShare(x.stores.share.insert(values) as ShareRow);
      return toShare(
        x.stores.share.update(
          input.id,
          input.version as number,
          values
        ) as ShareRow
      );
    });
  };

  const list: ShareApi["list"] = (query = {}) =>
    x
      .all<ShareRow>(
        "SELECT * FROM commission_share WHERE deleted_at IS NULL ORDER BY valid_from, created_at, id"
      )
      .filter(
        (row) =>
          (query.customerId === undefined ||
            row.customer_id === query.customerId) &&
          (query.staffId === undefined || row.staff_id === query.staffId)
      )
      .map(toShare);

  const remove: ShareApi["remove"] = (id, version) => {
    x.tx(() => {
      x.row<ShareRow>("commission_share", id, "notFound");
      x.stores.share.remove(id, version);
    });
  };

  const sharesFor: SharesPart["sharesFor"] = (fact) => {
    const pick = (rows: ShareRow[]) =>
      rows.map((row) => ({ staffId: row.staff_id, sharePpm: row.share_ppm }));
    const own = x.all<ShareRow>(
      `SELECT * FROM commission_share
        WHERE deleted_at IS NULL AND source_type = ? AND source_id = ? AND ${IN_FORCE}
        ORDER BY created_at, id`,
      fact.sourceType,
      fact.sourceId,
      fact.date,
      fact.date
    );
    if (own.length > 0 || typeof fact.customerId !== "string") return pick(own);
    return pick(
      x.all<ShareRow>(
        `SELECT * FROM commission_share
          WHERE deleted_at IS NULL AND customer_id = ? AND ${IN_FORCE}
          ORDER BY created_at, id`,
        fact.customerId,
        fact.date,
        fact.date
      )
    );
  };

  return { save, list, remove, sharesFor };
};

export { createShares };
export type { SharesPart };
