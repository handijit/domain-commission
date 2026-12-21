import { defineTable, schemaTable } from "@handijitcom/data";

const PREFIX = "commission_";

// The module's tables as `@handijitcom/data`'s table registry knows them (ORTAK §2):
// the class of each, its columns with their types and scales, and the fields folded into
// `search`. The store, the sync and the export archive read these
// declarations; `COMMISSION_SCHEMA_SQL` makes the same tables. A staff member is
// `domain-employee`'s `employee_staff` and a customer `domain-party`'s `party_contact`, both by
// foreign key (the dependency's direction, ORTAK §2); a sales line, a job, a fact's
// source and a dispute's attachment are other packages' records, referred to polymorphically.
// Every amount is in lira (`currency` pinned to TRY): an engine converts a foreign invoice
// before it hands it in.

const CURRENCY = { type: "text", specName: "para_birimi" } as const;
const KURUS = { type: "integer", scale: "kurus" } as const;
const PPM = { type: "integer", scale: "ppm" } as const;

const rule = defineTable({
  name: "commission_rule",
  prefix: PREFIX,
  class: "main",
  columns: {
    name: { type: "text", specName: "ad" },
    staff_id: {
      type: "id",
      nullable: true,
      references: "employee_staff",
      specName: "personel_id",
    },
    method: { type: "text", specName: "yontem" },
    basis: { type: "text", specName: "taban" },
    rate_ppm: { ...PPM, nullable: true, specName: "oran" },
    amount: { ...KURUS, nullable: true, specName: "tutar" },
    min_participants: {
      type: "integer",
      nullable: true,
      specName: "en_az_katilimci",
    },
    floor_amount: { ...KURUS, nullable: true, specName: "taban_tutar" },
    return_window_days: {
      type: "integer",
      nullable: true,
      specName: "geri_donus_penceresi",
    },
    stage_shares: { type: "json", specName: "asama_paylari" },
    scope: { type: "json", specName: "kapsam" },
    valid_from: {
      type: "date",
      nullable: true,
      specName: "gecerlilik_baslangic",
    },
    valid_until: { type: "date", nullable: true, specName: "gecerlilik_bitis" },
    is_active: { type: "boolean", specName: "aktif" },
    currency: CURRENCY,
    note: { type: "text", specName: "aciklama" },
  },
  search: ["name"],
  description:
    "A pay rule: percentage, per job, hourly, per session, per participant with a floor, or stage shares; its staff, scope, dates and return-job window.",
});

const plan = defineTable({
  name: "commission_plan",
  prefix: PREFIX,
  class: "main",
  columns: {
    name: { type: "text", specName: "ad" },
    scope: { type: "text", specName: "kapsam" },
    scope_label: { type: "text", specName: "kapsam_adi" },
    period_kind: { type: "text", specName: "donem_turu" },
    is_active: { type: "boolean", specName: "aktif" },
    note: { type: "text", specName: "aciklama" },
    parts_changes: { type: "integer" },
  },
  search: ["name", "scope_label"],
  description:
    "A sales commission plan: its name, whether it pays representatives or a team's manager, and its period length.",
});

const planRevision = defineTable({
  name: "commission_plan_revision",
  prefix: PREFIX,
  class: "main",
  columns: {
    plan_id: {
      type: "id",
      references: "commission_plan",
      specName: "plan_id",
    },
    revision_no: { type: "integer", specName: "surum_no" },
    valid_from: { type: "date", specName: "gecerlilik_baslangic" },
    valid_until: { type: "date", nullable: true, specName: "gecerlilik_bitis" },
    basis: { type: "text", specName: "esas" },
    accrual: { type: "text", specName: "hak_edis_turu" },
    clawback_days: {
      type: "integer",
      nullable: true,
      specName: "geri_alma_suresi",
    },
    leaver_rule: { type: "text", specName: "ayrilan_temsilci_kurali" },
    overdue_days: { type: "integer", nullable: true, specName: "gecikme_gunu" },
    overdue_action: { type: "text", nullable: true },
    tier_mode: { type: "text", specName: "uygulama_bicimi" },
    rate_ppm: { ...PPM, nullable: true, specName: "oran" },
    unit_amount: { ...KURUS, nullable: true },
    approval_steps: { type: "json", specName: "onay_adimlari" },
    finance_threshold_amount: { ...KURUS, nullable: true },
    currency: CURRENCY,
  },
  description:
    "A revision of a plan's terms from its first day: basis, accrual, clawback days, leaver and overdue rules, tier mode, the rate without tiers, approval steps and the dispute threshold.",
});

const tier = defineTable({
  name: "commission_tier",
  prefix: PREFIX,
  class: "main",
  columns: {
    revision_id: {
      type: "id",
      references: "commission_plan_revision",
      specName: "plan_surumu_id",
    },
    from_ppm: { ...PPM, specName: "alt_sinir" },
    to_ppm: { ...PPM, nullable: true, specName: "ust_sinir" },
    rate_ppm: { ...PPM, nullable: true, specName: "oran" },
    unit_amount: { ...KURUS, nullable: true },
    currency: CURRENCY,
  },
  description:
    "A tier of a revision: from an achievement of the target up to the next tier, its rate (amount bases) or unit amount (quantity).",
});

const multiplier = defineTable({
  name: "commission_multiplier",
  prefix: PREFIX,
  class: "main",
  columns: {
    revision_id: {
      type: "id",
      references: "commission_plan_revision",
      specName: "plan_surumu_id",
    },
    product_group: { type: "text", specName: "urun_grubu" },
    multiplier_ppm: { ...PPM, specName: "carpan" },
    valid_from: {
      type: "date",
      nullable: true,
      specName: "gecerlilik_baslangic",
    },
    valid_until: { type: "date", nullable: true, specName: "gecerlilik_bitis" },
  },
  description:
    "A product group's multiplier in a revision, chosen by the invoice day.",
});

const share = defineTable({
  name: "commission_share",
  prefix: PREFIX,
  class: "main",
  columns: {
    customer_id: {
      type: "id",
      nullable: true,
      references: "party_contact",
      specName: "musteri_id",
    },
    source_type: { type: "text", nullable: true, specName: "satis_satiri_tur" },
    source_id: { type: "text", nullable: true, specName: "satis_satiri_id" },
    staff_id: {
      type: "id",
      references: "employee_staff",
      specName: "temsilci_id",
    },
    share_ppm: { ...PPM, specName: "pay_orani" },
    valid_from: { type: "date", nullable: true, specName: "baslangic" },
    valid_until: { type: "date", nullable: true, specName: "bitis" },
  },
  description:
    "A sales share: a customer's or one sales line's sales credited to a representative at a share, from a day.",
});

const period = defineTable({
  name: "commission_period",
  prefix: PREFIX,
  class: "main",
  columns: {
    plan_id: {
      type: "id",
      nullable: true,
      references: "commission_plan",
      specName: "plan_id",
    },
    plan_revision_id: {
      type: "id",
      nullable: true,
      references: "commission_plan_revision",
      specName: "plan_surumu_id",
    },
    kind: { type: "text", specName: "donem_turu" },
    label: { type: "text", specName: "donem" },
    starts_on: { type: "date", specName: "baslangic" },
    ends_on: { type: "date", specName: "bitis" },
    status: { type: "text", specName: "durum" },
    approval_steps: { type: "json", specName: "onay_adimlari" },
    approvals: { type: "json", specName: "onaylayanlar" },
    computed_at: { type: "instant", nullable: true },
    approved_at: { type: "instant", nullable: true },
    paid_on: { type: "date", nullable: true, specName: "odeme_tarihi" },
    payment_ref: { type: "text", nullable: true },
    parts_changes: { type: "integer" },
  },
  search: ["label"],
  description:
    "A pay period, rule based or a plan's: its days, status (open, computed, in approval, approved, paid), approval chain and payment.",
});

const line = defineTable({
  name: "commission_line",
  prefix: PREFIX,
  class: "main",
  columns: {
    period_id: {
      type: "id",
      references: "commission_period",
      specName: "donem_id",
    },
    staff_id: {
      type: "id",
      references: "employee_staff",
      specName: "personel_id",
    },
    kind: { type: "text", specName: "tur" },
    origin: { type: "text" },
    rule_id: {
      type: "id",
      nullable: true,
      references: "commission_rule",
      specName: "kural_id",
    },
    plan_revision_id: {
      type: "id",
      nullable: true,
      references: "commission_plan_revision",
      specName: "plan_surumu_id",
    },
    source_type: { type: "text", nullable: true, specName: "kaynak_tur" },
    source_id: { type: "text", nullable: true, specName: "kaynak_id" },
    job_type: { type: "text", nullable: true, specName: "is_tur" },
    job_id: { type: "text", nullable: true, specName: "is_id" },
    date: { type: "date", specName: "tarih" },
    base_amount: { ...KURUS, specName: "esas_tutar" },
    quantity: {
      type: "integer",
      nullable: true,
      scale: "qty4",
      specName: "miktar",
    },
    unit: { type: "text", nullable: true, specName: "birim" },
    rate_ppm: { ...PPM, nullable: true, specName: "kademe_orani" },
    unit_amount: { ...KURUS, nullable: true, specName: "birim_tutar" },
    multiplier_ppm: { ...PPM, nullable: true, specName: "carpan" },
    tier_no: { type: "integer", nullable: true, specName: "kademe" },
    earned_amount: { ...KURUS, specName: "dogan_prim" },
    amount: { ...KURUS, specName: "hak_edilen_prim" },
    state: { type: "text", specName: "durum" },
    ref_type: { type: "text", nullable: true },
    ref_id: { type: "text", nullable: true },
    currency: CURRENCY,
    note: { type: "text", specName: "aciklama" },
  },
  description:
    "A line of a period: a base with its rate, a return deduction, a clawback, a carried deduction in or out, or a difference; what it earned and what it pays.",
});

const dispute = defineTable({
  name: "commission_dispute",
  prefix: PREFIX,
  class: "main",
  columns: {
    line_id: {
      type: "id",
      references: "commission_line",
      specName: "prim_satiri_id",
    },
    period_id: {
      type: "id",
      references: "commission_period",
      specName: "donem_id",
    },
    staff_id: {
      type: "id",
      references: "employee_staff",
      specName: "temsilci_id",
    },
    reason: { type: "text", specName: "gerekce" },
    attachment_id: { type: "id", nullable: true, specName: "ek_belge" },
    status: { type: "text", specName: "durum" },
    manager_accepted: { type: "boolean", nullable: true },
    manager_note: { type: "text", specName: "yonetici_karari" },
    manager_by: { type: "text", nullable: true },
    finance_accepted: { type: "boolean", nullable: true },
    finance_note: { type: "text", specName: "mali_isler_karari" },
    finance_by: { type: "text", nullable: true },
    correction_amount: {
      ...KURUS,
      nullable: true,
      specName: "duzeltme_tutari",
    },
    target_period_id: {
      type: "id",
      nullable: true,
      references: "commission_period",
      specName: "yansiyacagi_donem",
    },
    adjustment_line_id: {
      type: "id",
      nullable: true,
      references: "commission_line",
    },
    currency: CURRENCY,
  },
  search: ["reason"],
  description:
    "A dispute of a line: its reason and attachment, the manager's and finance's decisions, and the correction written to an open period.",
});

const extraPayment = defineTable({
  name: "commission_extra_payment",
  prefix: PREFIX,
  class: "main",
  columns: {
    period_id: {
      type: "id",
      references: "commission_period",
      specName: "donem_id",
    },
    staff_id: {
      type: "id",
      references: "employee_staff",
      specName: "personel_id",
    },
    staff_code: { type: "text", nullable: true, specName: "sicil_no" },
    staff_name: { type: "text", specName: "ad_soyad" },
    pay_code: { type: "text", specName: "ek_odeme_kodu" },
    amount: { ...KURUS, specName: "brut_tutar" },
    exported_at: { type: "instant", nullable: true },
    export_ref: { type: "text", nullable: true },
    currency: CURRENCY,
  },
  description:
    "A row of the extra payment list of an approved period: the staff member's personnel number and gross pay, and the file it went to.",
});

const COMMISSION_TABLES = {
  rule,
  plan,
  planRevision,
  tier,
  multiplier,
  share,
  period,
  line,
  dispute,
  extraPayment,
  schema: schemaTable(PREFIX),
} as const;

export { COMMISSION_TABLES };
