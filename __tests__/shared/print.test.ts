import { renderDocument } from "@handijitcom/doc-template";
import { describe, expect, test } from "vitest";

import {
  COMMISSION_STATEMENT_TEMPLATE_KEY,
  COMMISSION_TEXTS,
  statementDocumentData,
  statementTemplate,
} from "../../lib/index";
import type { StatementDocumentData } from "../../lib/index";
import { setup } from "../support/commission";

const company = {
  name: "Han Oto Servis",
  address: "Sanayi Cad. 48\nPendik / İstanbul",
  taxOffice: "Pendik",
  taxNumber: "6540012345",
};

const render = (data: StatementDocumentData, template = statementTemplate()) =>
  renderDocument(template.source, data, {
    title: "Prim dökümü",
    stylesheet: "",
  });

const world = () => {
  const w = setup();
  const ali = w.hire("Ali Usta", { code: "P001" });
  const veli = w.hire("Veli Usta");
  w.service.rules.save({
    name: "İşçilik %10",
    method: "percent",
    ratePpm: 100_000,
    returnWindowDays: 30,
  });
  const november = w.service.periods.create({
    startsOn: "2026-11-01",
    endsOn: "2026-11-30",
    label: "Kasım 2026",
  });
  const fact = (staffId: string, sourceId: string, amount: number) => ({
    staffId,
    date: "2026-11-10",
    sourceType: "commercialdocument.line",
    sourceId,
    jobType: "workorder.work_order",
    jobId: `İE-${sourceId}`,
    amount,
  });
  w.service.periods.compute(november.id, november.version, {
    facts: [fact(ali.id, "1", 400_000), fact(veli.id, "2", 150_000)],
  });
  w.service.lines.addAdjustment({
    periodId: november.id,
    staffId: veli.id,
    amount: -20_000,
    reason: "Avans <nakit>",
  });
  return { ...w, ali, veli, november };
};

describe("the statement document", () => {
  test("a doc-template template over statement.get, one page per staff member", () => {
    const { service, november } = world();
    expect(statementTemplate()).toMatchObject({
      key: COMMISSION_STATEMENT_TEMPLATE_KEY,
      name: "Prim dökümü",
      kind: "statement",
      paper: "A4",
    });
    const data = statementDocumentData({
      statement: service.statement.get(november.id),
      company,
      printedOn: "2026-12-01",
    });
    expect(data.document).toEqual({
      title: "Prim dökümü",
      subtitle: "Kasım 2026",
    });
    expect(data.period).toEqual({
      label: "Kasım 2026",
      startsOn: "2026-11-01",
      endsOn: "2026-11-30",
      status: "Hesaplandı",
    });
    expect(
      data.entries.map((entry) => [
        entry.name,
        entry.code,
        entry.jobs,
        entry.payableAmount,
      ])
    ).toEqual([
      ["Ali Usta", "P001", 1, 40_000],
      ["Veli Usta", "", 1, 0],
    ]);
    expect(data.entries[1]?.totals).toEqual([
      { label: "Prim", amount: 15_000 },
      { label: "Sonraki döneme devir", amount: 5_000 },
      { label: "Fark", amount: -20_000 },
    ]);
    expect(
      data.entries[1]?.lines.find((line) => line.kind === "Fark")
    ).toMatchObject({ baseAmount: null, ratePpm: null, reference: "" });
    expect(data.entries[0]?.lines[0]).toMatchObject({
      kind: "Prim",
      reference: "İE-1",
      baseAmount: 400_000,
      ratePpm: 100_000,
      amount: 40_000,
    });
    const { html, missing } = render(data);
    expect(missing).toEqual([]);
    expect(html).toContain("Han Oto Servis");
    expect(html).toContain("Prim dökümü");
    expect(html).toContain("01.11.2026 – 30.11.2026");
    expect(html).toContain("Ali Usta");
    expect(html).toContain("4.000,00");
    expect(html).toContain("400,00 TL");
    expect(html).toContain("hd-page-break");
    expect(html).toContain("Avans &lt;nakit&gt;");
  });

  test("a held line names its state; an empty statement says so; the program's words", () => {
    const { service, november, ali } = world();
    const statement = service.statement.get(november.id, ali.id);
    const held = {
      ...statement.entries[0],
      lines: [{ ...statement.entries[0]?.lines[0], state: "held" }],
    } as never;
    const data = statementDocumentData({
      statement: { ...statement, entries: [held] },
      company,
      printedOn: "2026-12-01",
    });
    expect(data.entries[0]?.lines[0]?.kind).toBe("Prim (Bekletiliyor)");
    expect(data.entries).toHaveLength(1);
    const empty = statementDocumentData({
      statement: { ...statement, entries: [], totalAmount: 0 },
      company,
      printedOn: "2026-12-01",
    });
    expect(render(empty).html).toContain("Bu dönemde satır yok.");
    const texts = {
      ...COMMISSION_TEXTS,
      statement: { ...COMMISSION_TEXTS.statement, title: "Usta primi {{x}}" },
    };
    const own = statementTemplate(texts);
    expect(own.name).toBe("Usta primi {{x}}");
    expect(own.source).not.toContain("Usta primi");
    expect(
      statementDocumentData({
        statement,
        company,
        printedOn: "2026-12-01",
        texts,
      }).document.title
    ).toBe("Usta primi {{x}}");
  });

  test("a stage's code in a line's note is shown by the caller's label, the code without one", () => {
    const { service, november, ali } = world();
    const statement = service.statement.get(november.id, ali.id);
    const line = statement.entries[0]?.lines[0];
    const entry = {
      ...statement.entries[0],
      lines: [
        { ...line, note: "onarim" },
        { ...line, note: "kabul" },
        { ...line, note: "" },
        { ...line, kind: "deduction", note: "onarim" },
      ],
    } as never;
    const notes = (stageLabel?: (code: string) => string | undefined) =>
      statementDocumentData({
        statement: { ...statement, entries: [entry] },
        company,
        printedOn: "2026-12-01",
        ...(stageLabel === undefined ? {} : { stageLabel }),
      }).entries[0]?.lines.map((item) => item.note);
    const labels: Record<string, string> = { onarim: "Onarım", "": "Boş" };
    expect(notes((code) => labels[code])).toEqual([
      "Onarım",
      "kabul",
      "",
      "onarim",
    ]);
    expect(notes()).toEqual(["onarim", "kabul", "", "onarim"]);
  });
});
