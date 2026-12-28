import type { TextOverrides } from "@handijitcom/app-kit";

// Every sentence a user may read from this module, Turkish by default; a program lays its own
// words over them (`texts` of `createCommissionService`, app-kit's `mergeTexts`). `{name}` marks
// a value filled in (app-kit's `fillText`).

const COMMISSION_TEXTS = {
  /** Why an operation was refused (`CommissionError.details.reason`). */
  errors: {
    invalid: "Kayıt kaydedilemedi: işaretli alanları düzeltin.",
    notFound: "Kayıt bulunamadı; silinmiş olabilir.",
    staffNotFound: "Personel kartı bulunamadı; silinmiş olabilir.",
    planNotFound: "Prim planı bulunamadı; silinmiş olabilir.",
    noRevision:
      "{name} planının {day} gününde geçerli bir sürümü yok; önce sürüm kaydedin.",
    periodNotFound: "Prim dönemi bulunamadı; silinmiş olabilir.",
    periodOverlaps:
      "Bu tarihler {label} dönemiyle çakışıyor; bir tarih yalnız bir dönemde olur.",
    periodLocked:
      "{label} dönemi onaylı; onaylıyken satırları değişmez. Ödenmediyse onayı geri alın; ödendiyse düzeltmeyi sonraki döneme fark satırı olarak yazın.",
    periodPaid:
      "{label} primi ödendi; onayı geri alınamaz. Düzeltmeyi sonraki döneme fark satırı olarak yazın.",
    periodCarriedOn:
      "{label} döneminden sonraki {next} dönemi buna dayanarak onaylandı. Önce {next} döneminin onayını geri alın.",
    commissionPaidOut:
      "{label} primi {name} adlı kişiye ödenmiş; onay geri alınırsa kişi borçlu kalır. Önce o ödemeyi geri alın.",
    periodNotComputed: "{label} dönemi önce hesaplanmalı.",
    periodStatus:
      "{label} dönemi bu işlem için uygun durumda değil ({status}).",
    periodHasDisputes:
      "{label} döneminde sonuçlanmamış itiraz var; itirazlar karara bağlanmadan dönem yeniden hesaplanamaz ya da silinemez.",
    periodNoSteps: "{label} döneminin onay adımı yok; doğrudan onaylanır.",
    approvalStep: "Sıradaki onay adımı {step}; bu adım şimdi onaylanamaz.",
    lineNotFound: "Prim satırı bulunamadı; silinmiş olabilir.",
    lineNotManual: "Yalnız elle yazılan fark satırı silinebilir.",
    disputeNotFound: "İtiraz bulunamadı; silinmiş olabilir.",
    disputeOpen: "Bu satır için açık bir itiraz zaten var.",
    lineHasDispute:
      "Bu satır için sonuçlanmamış bir itiraz var; itiraz karara bağlanmadan satır silinemez.",
    disputeStatus: "İtiraz bu işlem için uygun durumda değil ({status}).",
    targetNotOpen:
      "Düzeltme yalnız açık ya da hesaplanmış bir döneme yazılır; {label} dönemi uygun değil.",
    periodChanged:
      "{label} hesaplandıktan sonra işler ya da prim kuralları değişti; primi yeniden hesaplayıp denetleyin.",
    payoutNotApproved: "Ek ödeme listesi yalnız onaylı dönemden hazırlanır.",
    payoutExported: "{name} satırı zaten {ref} dosyasına aktarıldı.",
  },
  /** The sentences under a form's fields. */
  fields: {
    required: "Bu alan zorunlu.",
    tooLong: "En çok {max} karakter olabilir.",
    invalidId: "Geçerli bir kayıt seçin.",
    invalidDay: "Geçerli bir tarih girin (GG.AA.YYYY).",
    invalidChoice: "Listeden bir seçenek seçin.",
    invalidAmount: "Tutar 0 ile {max} kuruş arasında bir tam sayı olmalı.",
    invalidSignedAmount: "Tutar sıfırdan farklı bir tam sayı (kuruş) olmalı.",
    invalidRate: "Oran %0'dan büyük, en çok %100 olmalı.",
    invalidMultiplier: "Çarpan sıfırdan büyük, en çok 100 olmalı.",
    invalidCount: "1 ile {max} arasında bir tam sayı girin.",
    invalidCode: "Kod harf, rakam, tire ve alt çizgiden oluşur.",
    invalidScope: "Kapsam alanı adı ve değerleri geçerli olmalı.",
    untilBeforeFrom: "Bitiş tarihi başlangıçtan önce olamaz.",
    rateOrAmount: "Bu yöntemde {needed} girilir.",
    floorNeedsMinimum:
      "Taban tutar en az katılımcı sayısıyla birlikte girilir.",
    stageSharesTotal: "Aşama payları toplamı %100 olmalı.",
    duplicate: "Aynı değer iki kez girilmiş: {value}.",
    tiersOrder:
      "Kademeler %0'dan başlar, her kademe öncekinin bittiği yerde başlar; yalnız sonuncusu açık olabilir.",
    overdueAction: "Gecikme günü ile birlikte gecikme davranışı seçilir.",
    shareTarget: "Pay ya bir müşteriye ya bir satış satırına verilir.",
    sharesOverWhole:
      "Bu tarihlerde geçerli payların toplamı %{total} olur; bir müşterinin ya da satış satırının payları toplamı %100'ü aşamaz.",
    sourcePair: "Kaynak türü ile kaynak birlikte verilir.",
    tooMany: "En çok {max} satır girilebilir.",
  },
  /** What `rateOrAmount` names. */
  needed: {
    rate: "oran",
    amount: "tutar",
    rateOrAmount: "oran ya da tutardan biri",
  },
  /** The kinds a list shows. */
  labels: {
    method: {
      percent: "Ciro yüzdesi",
      per_job: "İş başı",
      hourly: "Saatlik",
      per_session: "Seans başı",
      per_participant: "Katılımcı başı",
      stage_share: "Aşama payı",
    },
    basis: {
      revenue: "Ciro",
      gross_profit: "Brüt kâr",
      quantity: "Adet",
    },
    accrual: { invoice: "Faturada", collection: "Tahsilatta" },
    tierMode: {
      whole: "Bütün satışa",
      excess: "Yalnız kademeyi aşan kısma",
    },
    leaverRule: { pay: "Ödenir", forfeit: "Düşer" },
    overdueAction: { hold: "Bekletilir", forfeit: "Düşer" },
    scope: { individual: "Temsilci", team: "Ekip ve yönetici" },
    periodKind: {
      day: "Gün",
      month: "Ay",
      quarter: "Çeyrek",
      custom: "Serbest",
    },
    periodStatus: {
      open: "Açık",
      computed: "Hesaplandı",
      in_approval: "Onayda",
      approved: "Onaylı",
      paid: "Ödendi",
    },
    lineKind: {
      base: "Prim",
      deduction: "Geri dönüş kesintisi",
      clawback: "İade geri alma",
      carry_in: "Devreden kesinti",
      carry_out: "Sonraki döneme devir",
      adjustment: "Fark",
    },
    lineState: {
      normal: "Hak edildi",
      held: "Bekletiliyor",
      forfeited: "Düştü",
    },
    unit: {
      minute: "dakika",
      session: "seans",
      participant: "katılımcı",
      job: "iş",
      item: "adet",
    },
    disputeStatus: {
      open: "Açıldı",
      manager_review: "Yönetici incelemesinde",
      finance_review: "Mali işlerde",
      accepted: "Kabul",
      rejected: "Ret",
    },
  },
  /** The statement's printed document (`statementTemplate`). */
  statement: {
    title: "Prim dökümü",
    period: "Dönem",
    dates: "Tarihler",
    status: "Durum",
    printedAt: "Basım tarihi",
    staff: "Personel",
    code: "Sicil no",
    jobs: "İş sayısı",
    date: "Tarih",
    kind: "Tür",
    reference: "Kaynak",
    note: "Açıklama",
    base: "Matrah",
    rate: "Oran",
    earned: "Doğan",
    amount: "Tutar",
    payable: "Ödenecek",
    total: "Dönem toplamı",
    empty: "Bu dönemde satır yok.",
  },
  /** The notes the calculation writes on its lines. */
  notes: {
    carryIn: "{label} döneminden devreden kesinti",
    carryOut: "Karşılanmayan kesinti sonraki döneme devreder",
    deduction: "Geri dönüş: önceki işin primi",
    refund: "İptal ya da iade: ödenen prim geri alındı",
    clawbackOutside: "Geri alma süresi geçtiği için prim geri alınmadı",
    held: "Vadesi geçmiş ya da şüpheli alacak: prim bekletiliyor",
    forfeitedOverdue: "Vadesi geçmiş ya da şüpheli alacak: prim düştü",
    forfeitedLeaver: "Ayrılan temsilcinin kalan hak edişi düştü",
    dispute: "Kabul edilen itiraz",
  },
  /** The words of `commissionPeriods` and its operations. */
  periods: {
    /** The undo step of a computed period. */
    computed: "Prim dönemi hesaplandı",
    /** A payment's group and sentence in the till or the bank. */
    paymentCategory: "Personel",
    payment: "Prim · {label} · {name}",
    invalidMonth: "Ayı seçin.",
    invalidMethod: "Ödeme şeklini seçin.",
    invalidVersion: "Kayıt okunamadı; sayfayı yenileyin.",
  },
  /** The codes of `ComputeWarning`, as the wizard lists them. */
  warnings: {
    no_rule: "Uyan kural yok",
    no_measure: "Kuralın istediği ölçü (tutar, dakika, katılımcı) yok",
    no_staff: "Satış bir temsilciye bağlanamadı",
    unknown_stage: "Kuralda olmayan aşama",
    stage_without_staff: "Aşamada çalışan yok; payı dağıtılmadı",
    no_target: "Hedef yok; gerçekleşme %0 sayıldı",
    shares_over_whole:
      "Satışın paylarının toplamı %100'ü aşıyor; paylar oranlanarak dağıtıldı",
    already_paid: "Primi onaylanan bir dönemde verildi; yeniden yazılmadı",
  },
};

/** The module's sentences. */
type CommissionTexts = typeof COMMISSION_TEXTS;

/** A program's words over `COMMISSION_TEXTS`, group by group. */
type CommissionTextOverrides = TextOverrides<CommissionTexts>;

export { COMMISSION_TEXTS };
export type { CommissionTextOverrides, CommissionTexts };
