import { validateShareTotal } from "@handijitcom/domain-commission";

import type { Context } from "./context";
import { COMMISSION_TABLES } from "./tables";

/** What a move did. */
type SubjectMove = {
  /** References moved to the record that stays. */
  readonly moved: number;
  /** Sales shares removed (soft delete): with the shares of the customer that stays they would credit a sale twice. */
  readonly merged: number;
};

/** The service's face for merged records. */
type SubjectMover = {
  /**
   * Moves everything this module keeps about one record to another, when the two became one. Call
   * it inside the merge: from domain-party's `onContactMerge` with `party.contact`, from
   * `onAccountMerge` with `party.account`. Each moved row is journaled and keeps its version, as
   * data's `mergeRecords` does.
   * Shares of the customer that stays come first; one of the other that names the
   * same staff member on the same days, or takes the total over 100 %, is removed.
   */
  readonly moveSubject: (
    type: string,
    fromId: string,
    toId: string,
    reason?: string | null
  ) => SubjectMove;
};

/** Every column naming another module's record, from the tables' declarations; `named` is its type in SQL. */
const REFERENCES = Object.values(COMMISSION_TABLES).flatMap((table) =>
  Object.entries(table.columns).flatMap(([column, { references }]) => {
    const typeColumn = column.replace(/_id$/, "_type");
    if (typeColumn !== column && typeColumn in table.columns)
      return [{ table: table.name, column, named: typeColumn }];
    // The table `party_account` holds the records of the type `party.account`.
    return references?.startsWith("party_") === true
      ? [
          {
            table: table.name,
            column,
            named: `'${references.replace("_", ".")}'`,
          },
        ]
      : [];
  })
);

const createSubjectMover = (x: Context): SubjectMover => ({
  moveSubject: (type, fromId, toId, reason = null) =>
    x.data.transaction(() => {
      if (fromId === toId)
        throw new TypeError("moveSubject: a record cannot be moved to itself");
      const rewrite = (
        table: string,
        id: string,
        column: string,
        from: string,
        to: string
      ): void => {
        x.data.db
          .prepare(`UPDATE ${table} SET ${column} = ? WHERE id = ?`)
          .run(to, id);
        x.data.journal.append({
          table,
          rowId: id,
          op: "update",
          version: null,
          changes: { [column]: [from, to] },
          reason,
        });
      };
      let merged = 0;
      if (type === "party.contact") {
        const sharesOf = (customerId: string) =>
          x.stores.share
            .list({
              where: "customer_id = ?",
              params: [customerId],
              orderBy: "created_at, id",
            })
            .map((row) => ({
              id: row.id as string,
              version: row.version as number,
              staffId: row.staff_id as string,
              sharePpm: row.share_ppm as number,
              validFrom: row.valid_from as string | null,
              validUntil: row.valid_until as string | null,
            }));
        const kept = sharesOf(toId);
        for (const share of sharesOf(fromId)) {
          const isTwice = kept.some(
            (other) =>
              other.staffId === share.staffId &&
              (other.validFrom ?? "") <= (share.validUntil ?? "9999-12-31") &&
              (share.validFrom ?? "") <= (other.validUntil ?? "9999-12-31")
          );
          if (
            isTwice ||
            "sharePpm" in validateShareTotal(share, kept, x.texts)
          ) {
            x.stores.share.remove(share.id, share.version, { reason });
            merged += 1;
          } else kept.push(share);
        }
      }
      let moved = 0;
      for (const { table, column, named } of REFERENCES) {
        const rows = x.data.db
          .prepare(
            `SELECT id FROM ${table} WHERE ${column} = ? AND ${named} = ?`
          )
          .all(fromId, type) as { id: string }[];
        for (const { id } of rows) rewrite(table, id, column, fromId, toId);
        moved += rows.length;
      }
      return { moved, merged };
    }),
});

export { createSubjectMover };
export type { SubjectMove, SubjectMover };
