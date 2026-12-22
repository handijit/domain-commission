import { createPartyStore } from "@handijitcom/domain-party/sqlite";
import {
  auditPartyMerge,
  findPartyReferences,
} from "@handijitcom/domain-party/testing";
import { describe, expect, test } from "vitest";

import type { SubjectMover } from "../../lib/sqlite";
import type { ContactId } from "@handijitcom/domain-party";
import { setup } from "../support/commission";

// Two cards of domain-party become one: what this module keeps about them follows, inside the
// merge's own transaction.

/** The module beside the real cards, wired as a program does; `refuse` stops a merge at its end. */
const open = (refuse = false) => {
  const w = setup();
  const modules = [w.service, w.employee];
  const moveSubject = (...move: Parameters<SubjectMover["moveSubject"]>) => {
    for (const one of modules) one.moveSubject(...move);
  };
  const party = createPartyStore(w.data, {
    onContactMerge: (from, to) => {
      moveSubject("party.contact", from, to, "Aynı kişi");
    },
    onAccountMerge: (from, to) => {
      moveSubject("party.account", from, to);
      if (refuse) throw new Error("refused at the end");
    },
  });
  const card = (name: string) => {
    const contact = party.contacts.save({ kind: "customer", name }).id;
    return { contact, account: party.accounts.ensure(contact).id };
  };
  type Card = ReturnType<typeof card>;
  const merge = (keep: Card, gone: Card) =>
    party.contacts.merge({
      keepId: keep.contact,
      mergeId: gone.contact,
      mergeVersion: party.contacts.get(gone.contact)?.version as number,
    });
  return { ...w, party, card, merge };
};

/** Real records naming a card and its account. */
const fill = (
  w: ReturnType<typeof open>,
  { contact, account }: { contact: string; account: string }
): void => {
  void account;
  w.service.shares.save({
    customerId: contact as ContactId,
    staffId: w.hire("Ayşe").id,
    sharePpm: 500_000,
  });
};

describe("moveSubject", () => {
  test("no column of the module is left on the card that went", () => {
    const w = open();
    const { checked, problems } = auditPartyMerge({
      data: w.data,
      party: w.party,
    });
    expect(checked).not.toEqual([]);
    expect(problems).toEqual([]);
  });

  test("moves real records in the merge and journals each", () => {
    const w = open();
    const [keep, gone] = [w.card("Ali Yılmaz"), w.card("Ali Yilmaz")];
    fill(w, gone);
    const named = () =>
      [gone.contact, gone.account]
        .flatMap((id) => findPartyReferences(w.db, id))
        .filter((column) => !column.startsWith("party_"));
    expect(named()).not.toEqual([]);
    w.merge(keep, gone);
    expect(named()).toEqual([]);
    expect(w.data.journal.verify().ok).toBe(true);
  });

  test("a merge refused at its end leaves every row where it was", () => {
    const w = open(true);
    const [keep, gone] = [w.card("Ali Yılmaz"), w.card("Ali Yilmaz")];
    fill(w, gone);
    const named = () =>
      [gone.contact, gone.account, keep.contact, keep.account].map((id) =>
        findPartyReferences(w.db, id)
      );
    const before = named();
    expect(() => w.merge(keep, gone)).toThrow("refused at the end");
    expect(named()).toEqual(before);
  });

  test("refuses to move a record to itself", () => {
    const w = open();
    expect(() => w.service.moveSubject("party.contact", "a", "a")).toThrow(
      TypeError
    );
  });

  test("shares of both cards stay unless they name one person twice or pass the whole", () => {
    const w = open();
    const [keep, gone] = [w.card("Ali"), w.card("Ali Y.")];
    const [ayse, can, ece, dora] = [
      w.hire("Ayşe").id,
      w.hire("Can").id,
      w.hire("Ece").id,
      w.hire("Dora").id,
    ];
    const share = (
      card: { contact: string },
      staffId: typeof ayse,
      sharePpm: number,
      more: { validFrom?: string; validUntil?: string } = {}
    ) =>
      w.service.shares.save({
        customerId: card.contact as ContactId,
        staffId,
        sharePpm,
        ...more,
      });
    share(keep, ayse, 500_000, {
      validFrom: "2026-02-01",
      validUntil: "2026-06-30",
    });
    share(keep, dora, 100_000);
    share(gone, dora, 200_000);
    share(gone, ayse, 300_000, { validUntil: "2026-03-31" });
    share(gone, ayse, 400_000, { validFrom: "2026-07-01" });
    share(gone, can, 400_000, { validUntil: "2026-06-30" });
    share(gone, ece, 100_000, {
      validFrom: "2026-05-01",
      validUntil: "2026-05-31",
    });
    w.merge(keep, gone);
    expect(
      w.db
        .prepare(
          "SELECT staff_id, share_ppm FROM commission_share WHERE deleted_at IS NULL AND customer_id = ? ORDER BY share_ppm, staff_id"
        )
        .all(keep.contact)
        .map((row) => [row.staff_id, row.share_ppm])
    ).toEqual([
      [dora, 100_000],
      ...[
        [ayse, 400_000],
        [can, 400_000],
      ].sort(),
      [ayse, 500_000],
    ]);
  });
});
