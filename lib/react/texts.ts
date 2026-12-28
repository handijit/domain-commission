import type { TextOverrides } from "@handijitcom/app-kit";

// Every sentence of the commission screens, Turkish by default; `texts` of `CommissionProvider`
// lays a program's words over them. `{name}` marks a value filled in (app-kit's `fillText`);
// `{person}`, `{personLower}`, `{job}`, `{jobs}`, `{jobLower}` and `{base}` are the program's
// words.

const COMMISSION_SCREEN_TEXTS = {
  common: {
    failed: "İşlem yapılamadı. Yeniden deneyin.",
    month: "Ay",
    amount: "Prim",
    state: "Durum",
  },
  /** A period's state; a computed one waits for "Primi onayla". */
  states: {
    open: "Hesaplanmadı",
    computed: "Onay bekliyor",
    in_approval: "Onay bekliyor",
    approved: "Onaylandı",
    paid: "Ödendi",
  },
  /** Ayın primini hesapla. */
  wizard: {
    title: "Ayın primini hesapla",
    monthHint:
      "Primi hesaplanacak ay; o ay tamamlanan işlerden ve prim kurallarından hesaplanır.",
    people: "Kişi başına prim",
    peopleHint: "Her kişinin primi ve dayandığı işler.",
    lockedHint: "Bu ayın primi onaylandı; onay durdukça tutarlar değişmez.",
    /** Work done after the approval, and the way to take it in. */
    leftOut:
      "{count} {jobLower} bu ayın primine girmedi; onaydan sonra tamamlandı ya da kuralı sonradan yazıldı. Eklemek için onayı geri alıp yeniden onaylayın.",
    leftOutPaid:
      "{count} {jobLower} bu ayın primine girmedi; onaydan sonra tamamlandı ya da kuralı sonradan yazıldı. Bu ayın primi ödendiği için onay geri alınamaz.",
    reopen: "Onayı geri al",
    reopened:
      "{month} priminin onayı geri alındı; tutarları denetleyip yeniden onaylayın.",
    empty:
      "Bu ay prim doğuran iş yok. Prim kurallarını ve işi yapanı kontrol edin.",
    more: "ve {count} {jobLower} daha",
    deduction: "Kesinti",
    warnings: "Prim yazılmayan kayıtlar",
    warning: "{reason}: {count} kayıt",
    running:
      "Bu ay henüz bitmedi. Onaydan sonra iş tamamlanırsa onayı geri alıp yeniden onaylamanız gerekir.",
    approval: "Onay",
    peopleCount: "Prim alan",
    total: "Toplam prim",
    print: "Prim dökümünü yazdır",
    approve: "Primi onayla",
    close: "Tamam",
    notComputed: "Önce ayın primini hesaplayın.",
    computing: "Hesap sürüyor; tutarlar gelince onaylayın.",
    renewed: "Tutarlar yenilendi; denetleyip yeniden onaylayın.",
    /** What the approval does: the prim goes to the staff account, or is paid from the list. */
    approveAccount:
      "Onaylayınca her kişinin primi hesabına alacak olarak geçer ve ay kilitlenir.",
    approvePays:
      "Onaylayınca ay kilitlenir; prim, dönem listesindeki Öde ile ödenir.",
    lockedAccount: "Bu ayın primi onaylandı ve her kişinin hesabına geçti.",
    lockedPays: "Bu ayın primi onaylandı.",
    approvedAccount: "{month} primi onaylandı; her kişinin hesabına geçti.",
    approvedPays: "{month} primi onaylandı.",
  },
  /** A person's Prim tab. */
  tab: {
    title: "{person} primi",
    empty: "Bu kişinin primi henüz hesaplanmadı.",
    footerAccount:
      "Prim, Ayın primini hesapla ile onaylanınca kişinin hesabına alacak olarak geçer.",
    footerPays: "Prim, onaylanan dönem ödenince kişiye ödenmiş olur.",
  },
  /** The periods and their payment. */
  periods: {
    title: "Prim dönemleri",
    empty: "Henüz prim hesaplanmadı.",
    actions: "İşlemler",
    pay: "Öde",
    payTitle: "{month} primini öde",
    payHint:
      "Toplam {amount}; her kişinin primi ayrı bir çıkış olarak yazılır.",
    paySubmit: "Primi öde",
    method: "Ödeme şekli",
    methods: { cash: "Nakit", transfer: "Havale" },
    day: "Gün",
    dayMissing: "Günü seçin.",
    paid: "{month} primi ödendi.",
  },
};

type CommissionScreenTexts = typeof COMMISSION_SCREEN_TEXTS;

/** A program's words over `COMMISSION_SCREEN_TEXTS`, group by group. */
type CommissionScreenTextOverrides = TextOverrides<CommissionScreenTexts>;

export { COMMISSION_SCREEN_TEXTS };
export type { CommissionScreenTextOverrides, CommissionScreenTexts };
