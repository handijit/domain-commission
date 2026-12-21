import type { TemplateDefinition } from "@handijitcom/doc-template";
import type { DocumentCompany } from "@handijitcom/document-theme";

import type { CommissionSource } from "../types/periods";
import type { Line, LineKind, Statement } from "../types/model";
import { COMMISSION_TEXTS } from "./texts";
import type { CommissionTexts } from "./texts";

// The statement (prim dökümü) as a document: the data its template reads, built from
// `statement.get`'s answer, and the template for `@handijitcom/doc-template`. The look is the
// theme's (`@handijitcom/document-theme`) and the letterhead the program's own company, never
// Han Dijit's (ORTAK §15); both engines that pay commission install it with their other
// documents.

/** The key the statement's template is installed under (`@handijitcom/doc-template`'s store). */
const COMMISSION_STATEMENT_TEMPLATE_KEY = "commission.statement";

/** What `statementDocumentData` takes. */
type StatementDocumentInput = {
  /** `statement.get`'s answer: a whole period, or one staff member's part of it. */
  statement: Statement;
  /** The program's own company (`data_company`), for the letterhead and the footer. */
  company: DocumentCompany;
  /** `YYYY-MM-DD` printed as the issue date. */
  printedOn: string;
  /** Default `COMMISSION_TEXTS`. */
  texts?: CommissionTexts;
  /**
   * A stage's label by its code (`onarim` → "Onarım"), for the note of a `stage_share` rule's
   * line, which the calculation writes as the stage's code. None, or no label: the code.
   */
  stageLabel?: (code: string) => string | null | undefined;
  /**
   * A line's source in the user's words (a work order's code, a receipt's number) and, for a line
   * without a note, what it was. Without it the page prints the ids.
   */
  sourceOf?: (line: Line) => CommissionSource | null;
};

/** One line of a staff member's page as the template reads it. */
type StatementDocumentLine = {
  date: string;
  /** The line's kind in words, with its state when it is not paid ("Prim (Bekletiliyor)"). */
  kind: string;
  /** The job, else the source the line came from. */
  reference: string;
  note: string;
  /** Null on a line without a base (a carry, a difference). */
  baseAmount: number | null;
  ratePpm: number | null;
  earnedAmount: number;
  amount: number;
};

/** One staff member's page. */
type StatementDocumentEntry = {
  name: string;
  code: string;
  jobs: number;
  lines: StatementDocumentLine[];
  /** The totals by kind that are not zero, in the kinds' order, in words. */
  totals: { label: string; amount: number }[];
  payableAmount: number;
};

/** The data the statement's template (`statementTemplate`) reads. */
type StatementDocumentData = {
  company: DocumentCompany;
  /** The letterhead's title and subtitle (the period's label). */
  document: { title: string; subtitle: string };
  period: { label: string; startsOn: string; endsOn: string; status: string };
  printedOn: string;
  entries: StatementDocumentEntry[];
  totalAmount: number;
};

/** The statement's totals by kind, in the order the page lists them. */
const TOTALS: readonly [LineKind, keyof Statement["entries"][number]][] = [
  ["base", "commissionAmount"],
  ["deduction", "deductionAmount"],
  ["clawback", "clawbackAmount"],
  ["carry_in", "carryInAmount"],
  ["carry_out", "carryOutAmount"],
  ["adjustment", "adjustmentAmount"],
];

/**
 * A statement as the data its template reads: the company for the theme's letterhead, the
 * period, and each staff member's lines and totals (a stage's code in a line's note shown by
 * `stageLabel`). Render it with `@handijitcom/doc-template`
 * (`renderDocument`, or the template store's `render` under `COMMISSION_STATEMENT_TEMPLATE_KEY`).
 */
const statementDocumentData = ({
  statement,
  company,
  printedOn,
  texts = COMMISSION_TEXTS,
  stageLabel,
  sourceOf,
}: StatementDocumentInput): StatementDocumentData => {
  const { labels } = texts;
  const { period } = statement;
  return {
    company,
    document: { title: texts.statement.title, subtitle: period.label },
    period: {
      label: period.label,
      startsOn: period.startsOn,
      endsOn: period.endsOn,
      status: labels.periodStatus[period.status],
    },
    printedOn,
    entries: statement.entries.map((entry) => ({
      name: entry.name,
      code: entry.code ?? "",
      jobs: entry.jobs,
      lines: entry.lines.map((line) => {
        const source = sourceOf?.(line);
        return {
          date: line.date,
          kind:
            line.state === "normal"
              ? labels.lineKind[line.kind]
              : `${labels.lineKind[line.kind]} (${labels.lineState[line.state]})`,
          reference:
            sourceOf === undefined
              ? (line.jobId ?? line.sourceId ?? "")
              : (source?.reference ?? ""),
          note:
            line.note === ""
              ? (source?.note ?? "")
              : ((line.kind === "base" ? stageLabel?.(line.note) : null) ??
                line.note),
          baseAmount: line.kind === "base" ? line.baseAmount : null,
          ratePpm: line.ratePpm,
          earnedAmount: line.earnedAmount,
          amount: line.amount,
        };
      }),
      totals: TOTALS.filter(([, field]) => entry[field] !== 0).map(
        ([kind, field]) => ({
          label: labels.lineKind[kind],
          amount: entry[field] as number,
        })
      ),
      payableAmount: entry.payableAmount,
    })),
    totalAmount: statement.totalAmount,
  };
};

// A label goes into the template's text: written as HTML, and never read as a tag of the
// template language.
const text = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\{\{/g, "\\{{");

/**
 * The statement's template for `@handijitcom/doc-template` (A4, the theme's letterhead, field
 * boxes, line table and totals; no look of its own): one page per staff member. Install it
 * in the program's template store with its other documents; its headings are the texts'
 * (`COMMISSION_TEXTS` by default) and a user may change the installed template like any other.
 */
const statementTemplate = (
  texts: CommissionTexts = COMMISSION_TEXTS
): TemplateDefinition => {
  const t = texts.statement;
  const field = (label: string, value: string, wide = false): string =>
    `<div class="hd-field${wide ? " hd-field--2" : ""}"><span class="hd-field__label">${text(label)}</span><span class="hd-field__value">${value}</span></div>`;
  const source = `{{> letterhead}}
<div class="hd-boxes">
${field(t.period, "{{period.label}}")}
${field(t.dates, "{{period.startsOn | day}} – {{period.endsOn | day}}")}
${field(t.status, "{{period.status}}")}
${field(t.printedAt, "{{printedOn | day}}")}
</div>
{{#each entries as entry}}
{{#if @first}}{{else}}<div class="hd-page-break"></div>{{/if}}
<div class="hd-boxes">
${field(t.staff, "{{entry.name}}", true)}
${field(t.code, "{{entry.code}}")}
${field(t.jobs, "{{entry.jobs | number}}")}
</div>
<table class="hd-table">
<thead><tr><th>${text(t.date)}</th><th>${text(t.kind)}</th><th>${text(t.reference)}</th><th>${text(t.note)}</th><th class="num">${text(t.base)}</th><th class="num">${text(t.rate)}</th><th class="num">${text(t.earned)}</th><th class="num">${text(t.amount)}</th></tr></thead>
<tbody>
{{#each entry.lines as line}}
<tr><td>{{line.date | day}}</td><td>{{line.kind}}</td><td>{{line.reference}}</td><td>{{line.note}}</td><td class="num">{{#if line.baseAmount}}{{line.baseAmount | amount}}{{/if}}</td><td class="num">{{#if line.ratePpm}}{{line.ratePpm | ppm}}{{/if}}</td><td class="num">{{line.earnedAmount | amount}}</td><td class="num">{{line.amount | amount}}</td></tr>
{{/each}}
</tbody>
</table>
<table class="hd-totals">
{{#each entry.totals as total}}
<tr><td>{{total.label}}</td><td>{{total.amount | amount}}</td></tr>
{{/each}}
<tr><td>${text(t.payable)}</td><td>{{entry.payableAmount | money}}</td></tr>
</table>
{{else}}
<p class="hd-muted">${text(t.empty)}</p>
{{/each}}
<table class="hd-totals">
<tr><td>${text(t.total)}</td><td>{{totalAmount | money}}</td></tr>
</table>
{{> footer}}`;
  return {
    key: COMMISSION_STATEMENT_TEMPLATE_KEY,
    name: t.title,
    kind: "statement",
    source,
    paper: "A4",
  };
};

export {
  COMMISSION_STATEMENT_TEMPLATE_KEY,
  statementDocumentData,
  statementTemplate,
};
export type {
  StatementDocumentData,
  StatementDocumentEntry,
  StatementDocumentInput,
  StatementDocumentLine,
};
