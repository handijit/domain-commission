import { ReadOnlyProvider } from "@handijitcom/app-kit/react";
import { toast } from "@handijitcom/ui";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";

import { CommissionError } from "../../lib/index";
import {
  COMMISSION_SCREEN_TEXTS,
  CommissionPeriodWizard,
} from "../../lib/react";
import type { CommissionProviderProps } from "../../lib/react";
import { violationsInBothThemes } from "../support/dom";
import { cells, choose, click, mount, screenEngine } from "../support/screens";
import type { EngineOptions } from "../support/engine";

const T = COMMISSION_SCREEN_TEXTS.wizard;

const build = (options: EngineOptions = {}) => {
  const engine = screenEngine(options);
  const ali = engine.hire("Ali");
  const veli = engine.hire("Veli");
  engine.service.rules.save({
    name: "%10",
    method: "percent",
    ratePpm: 100_000,
  });
  for (let index = 1; index <= 7; index += 1)
    engine.sales.push({
      id: `s${String(index)}`,
      staffId: ali.id,
      date: "2026-11-03",
      amount: 10_000,
      job: `IE${String(index)}`,
    });
  engine.sales.push({
    id: "v1",
    staffId: veli.id,
    date: "2026-11-04",
    amount: 5_000,
  });
  return { ...engine, ali, veli };
};

const open = (
  engine: ReturnType<typeof build>,
  options: Partial<CommissionProviderProps> = {},
  month?: string
) => {
  const onClose = vi.fn();
  const { unmount } = mount(
    engine,
    <CommissionPeriodWizard
      onClose={onClose}
      {...(month === undefined ? {} : { month })}
    />,
    options
  );
  return Object.assign(onClose, { leavePage: unmount });
};

const people = () => screen.findByRole("table", { name: T.people });
const footer = (): string =>
  screen.getByRole("button", { name: /onayla|Tamam/i }).closest("footer")
    ?.textContent ?? "";

/** Sells while the page is open. */
const sellMore = (engine: ReturnType<typeof build>): void => {
  engine.sales.push({
    id: "s99",
    staffId: engine.ali.id,
    date: "2026-11-05",
    amount: 1_000,
  });
};

test("one screen: the last month, each person's prim with its jobs, the total and the approval", async () => {
  const engine = build();
  const onOpenPerson = vi.fn();
  const onOpenSource = vi.fn();
  const onClose = open(engine, {
    onOpenPerson,
    onOpenSource,
    onPrint: vi.fn(),
  });
  expect(
    screen.getByRole<HTMLInputElement>("combobox", { name: "Ay" }).value
  ).toBe("Kasım 2026");
  await people();
  expect(screen.queryByRole("button", { name: /İleri/ })).toBeNull();
  expect(screen.getByText(T.monthHint)).toBeTruthy();
  expect(screen.getByText(T.peopleHint)).toBeTruthy();
  const [ali, veli] = cells(T.people);
  expect(ali?.[0]).toBe("Ali");
  expect(ali?.[1]).toContain("IE1 (10,00 TL), IE2");
  expect(ali?.[1]).toContain("ve 2 iş daha");
  expect(ali?.at(-1)).toBe("70,00 TL");
  expect(veli?.[1]).toBe("v1 (5,00 TL)");
  expect(screen.getByText("75,00 TL")).toBeTruthy();
  expect(screen.queryByTestId("commission-running")).toBeNull();
  // The sentence that says the month will be locked stands beside the button.
  expect(footer()).toContain(T.approveAccount);
  // Printed from the approved month only.
  expect(screen.queryByRole("button", { name: T.print })).toBeNull();
  expect(await violationsInBothThemes()).toEqual([]);
  click("Ali");
  expect(onOpenPerson).toHaveBeenCalledWith(engine.ali.id);
  click("IE1");
  expect(onOpenSource).toHaveBeenCalledWith("IE1");
  // Looking wrote nothing.
  expect(engine.calls).toEqual(["commission.period.preview"]);
  expect(engine.periods.list()).toEqual([]);
  click(T.approve);
  await waitFor(() => {
    expect(onClose).toHaveBeenCalledOnce();
  });
  expect(engine.calls).toEqual([
    "commission.period.preview",
    "commission.period.approve",
  ]);
  expect(engine.creditsOf(engine.ali.id)).toEqual([["2026-11-30", 7_000]]);
  expect(
    screen.getByText("Kasım 2026 primi onaylandı; her kişinin hesabına geçti.")
  ).toBeTruthy();
});

test("a final month is shown as it was and printed; it is not approved again", async () => {
  const engine = build();
  const { id } = engine.approve("2026-11");
  const onPrint = vi.fn();
  const onClose = open(engine, { onPrint });
  await people();
  expect(screen.getByText(T.lockedHint)).toBeTruthy();
  expect(footer()).toContain(T.lockedAccount);
  expect(await violationsInBothThemes()).toEqual([]);
  click(T.print);
  expect(onPrint).toHaveBeenCalledWith(id);
  click(T.close);
  await waitFor(() => {
    expect(onClose).toHaveBeenCalledOnce();
  });
  expect(engine.calls).toEqual(["commission.period.preview"]);
});

test("the statement is asked for once until it is printed", async () => {
  const engine = build();
  engine.approve("2026-11");
  let printed = (): void => undefined;
  const onPrint = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        printed = resolve;
      })
  );
  open(engine, { onPrint });
  await people();
  const button = () => screen.getByRole("button", { name: T.print });
  click(T.print);
  await waitFor(() => {
    expect(button().getAttribute("aria-busy")).toBe("true");
  });
  fireEvent.click(button());
  expect(onPrint).toHaveBeenCalledOnce();
  printed();
  await waitFor(() => {
    expect(button().getAttribute("aria-busy")).not.toBe("true");
  });
  click(T.print);
  expect(onPrint).toHaveBeenCalledTimes(2);
  printed();
});

test("a month an earlier version computed and left is approved here", async () => {
  const engine = build();
  const { period } = engine.compute("2026-11");
  sellMore(engine);
  const onClose = open(engine);
  await people();
  expect(cells(T.people)[0]?.at(-1)).toBe("71,00 TL");
  click(T.approve);
  await waitFor(() => {
    expect(onClose).toHaveBeenCalledOnce();
  });
  expect(engine.periods.list()).toEqual([
    expect.objectContaining({ id: period.id, status: "approved" }),
  ]);
});

test("while the program is read-only a month is shown, and one that is final can be closed", async () => {
  const engine = build();
  engine.approve("2026-10");
  const onClose = vi.fn();
  mount(
    engine,
    <ReadOnlyProvider
      notice={{ message: "Program salt okunur.", tooltip: "Salt okunur" }}
    >
      <CommissionPeriodWizard onClose={onClose} />
    </ReadOnlyProvider>
  );
  await people();
  click(T.approve);
  await choose("Ay", "Ekim 2026");
  click(await screen.findByText(T.close).then(() => T.close));
  await waitFor(() => {
    expect(onClose).toHaveBeenCalledOnce();
  });
  expect(engine.calls).not.toContain("commission.period.approve");
});

test("a month that has not ended says so; what paid nothing is counted by its reason", async () => {
  const engine = build();
  const { sales, ali, service } = engine;
  for (const rule of service.rules.list())
    service.rules.remove(rule.id, rule.version);
  service.rules.save({
    name: "Boya",
    method: "percent",
    ratePpm: 100_000,
    scope: { kind: ["boya"] },
  });
  sales.push(
    { id: "d1", staffId: ali.id, date: "2026-12-03", amount: 1_000 },
    { id: "d2", staffId: ali.id, date: "2026-12-03", amount: 1_000 }
  );
  open(engine, { moduleTexts: { warnings: { no_rule: "Kuralı yok" } } });
  await people();
  expect(screen.queryByTestId("commission-running")).toBeNull();
  await choose("Ay", "Aralık 2026");
  expect((await screen.findByTestId("commission-running")).textContent).toBe(
    T.running
  );
  expect(screen.getByText(T.empty)).toBeTruthy();
  const warnings = screen.getByTestId("commission-warnings").textContent;
  expect(warnings).toContain(T.warnings);
  expect(warnings).toContain("Kuralı yok: 2 kayıt");
});

test("another month's figures are never shown or approved under this one's name", async () => {
  const engine = build();
  const held: (() => void)[] = [];
  open(engine, {
    call: async <T,>(channel: string, input?: unknown): Promise<T> => {
      const answer = await engine.call<T>(channel, input);
      await new Promise<void>((resolve) => {
        held.push(resolve);
      });
      return answer;
    },
  });
  await waitFor(() => {
    expect(held).toHaveLength(1);
  });
  await choose("Ay", "Ekim 2026");
  await waitFor(() => {
    expect(held).toHaveLength(2);
  });
  // November's answer comes after October was chosen, and is dropped.
  held[0]?.();
  click(T.approve);
  await screen.findByText(T.computing);
  expect(screen.queryByRole("table")).toBeNull();
  held[1]?.();
  await screen.findByText(T.empty);
  expect(engine.calls).not.toContain("commission.period.approve");
});

test("figures that changed meanwhile are refused, shown anew and approved then", async () => {
  const engine = build();
  const onClose = open(engine);
  await people();
  sellMore(engine);
  click(T.approve);
  const said = await screen.findByText(/Kasım 2026 hesaplandıktan sonra/);
  expect(said.textContent).toContain(T.renewed);
  expect(engine.periods.list()).toEqual([]);
  expect(cells(T.people)[0]?.at(-1)).toBe("71,00 TL");
  click(T.approve);
  await waitFor(() => {
    expect(onClose).toHaveBeenCalledOnce();
  });
  expect(engine.creditsOf(engine.ali.id)).toEqual([["2026-11-30", 7_100]]);
});

test("a month that could not be read is not approved; it is asked for again", async () => {
  const engine = build();
  engine.fail("commission.period.preview");
  open(engine);
  await screen.findByText(COMMISSION_SCREEN_TEXTS.common.failed);
  engine.fail("commission.period.preview");
  click(T.approve);
  await screen.findByText(T.notComputed);
  expect(engine.calls).not.toContain("commission.period.approve");
  click("Yeniden dene");
  await people();
});

test("a month approved elsewhere meanwhile is shown as final", async () => {
  const engine = build();
  open(engine);
  await people();
  sellMore(engine);
  engine.approve("2026-11");
  click(T.approve);
  await screen.findByText(T.lockedAccount);
  expect(screen.queryByText(new RegExp(T.renewed))).toBeNull();
  expect(engine.creditsOf(engine.ali.id)).toEqual([["2026-11-30", 7_100]]);
});

test("it opens on the month it is given; giving up leaves", async () => {
  const engine = build();
  const onClose = open(engine, {}, "2026-10");
  expect(
    screen.getByRole<HTMLInputElement>("combobox", { name: "Ay" }).value
  ).toBe("Ekim 2026");
  click("Vazgeç");
  await waitFor(() => {
    expect(onClose).toHaveBeenCalled();
  });
});

test("an engine that pays its periods says so; its words replace the package's", async () => {
  const engine = build({ pays: "money" });
  open(
    engine,
    {
      pays: true,
      person: "Hekim",
      jobs: "Seanslar",
      base: "Tahsilat",
      now: undefined as never,
      texts: { wizard: { approve: "Onayla" } },
    },
    "2026-11"
  );
  await people();
  expect(
    screen.getAllByRole("columnheader").map(({ textContent }) => textContent)
  ).toEqual(["Hekim", "Seanslar", "Tahsilat", "Kesinti", "Prim"]);
  expect(footer()).toContain(T.approvePays);
  click("Onayla");
  await screen.findByText("Kasım 2026 primi onaylandı.");
});

test("a paid month is final too", async () => {
  const engine = build({ pays: "money" });
  const { id, version } = engine.approve("2026-11");
  engine.periods.pay({ id, version, paidOn: "2026-12-05", method: "cash" });
  open(engine, { pays: true });
  await screen.findByText(T.lockedPays);
});

test.each([
  ["approved", undefined],
  ["refused", new CommissionError("Ay az önce onaylandı.", "CONFLICT")],
])(
  "whoever leaves while the month is being %s stays where they went",
  async (_, refusal) => {
    const success = vi.spyOn(toast, "success");
    const failure = vi.spyOn(toast, "error");
    const engine = build();
    let settle = (): void => undefined;
    const onClose = open(engine, {
      call: async <T,>(channel: string, input?: unknown): Promise<T> => {
        if (channel === "commission.period.approve")
          await new Promise<void>((resolve, reject) => {
            settle = () => {
              if (refusal === undefined) resolve();
              else reject(refusal);
            };
          });
        return engine.call<T>(channel, input);
      },
    });
    await people();
    const idle = settle;
    click(T.approve);
    await waitFor(() => {
      expect(settle).not.toBe(idle);
    });
    onClose.leavePage();
    settle();
    const said = refusal === undefined ? success : failure;
    await waitFor(() => {
      expect(said).toHaveBeenCalledTimes(1);
    });
    expect(said.mock.calls[0]?.[0]).toContain(
      refusal?.message ?? "Kasım 2026 primi onaylandı"
    );
    expect(onClose).not.toHaveBeenCalled();
  }
);

test("work done after the approval is told; the approval is taken back and given again", async () => {
  const engine = build();
  engine.approve("2026-11");
  sellMore(engine);
  open(engine);
  await people();
  expect(screen.getByTestId("commission-left-out").textContent).toContain(
    "1 iş bu ayın primine girmedi"
  );
  expect(await violationsInBothThemes()).toEqual([]);
  click(T.reopen);
  await screen.findByText(
    "Kasım 2026 priminin onayı geri alındı; tutarları denetleyip yeniden onaylayın."
  );
  await screen.findByRole("button", { name: T.approve });
  expect(screen.queryByTestId("commission-left-out")).toBeNull();
  expect(screen.queryByRole("button", { name: T.reopen })).toBeNull();
  expect(cells(T.people)[0]?.at(-1)).toBe("71,00 TL");
  expect(engine.creditsOf(engine.ali.id)).toEqual([]);
});

test("an approval that cannot be taken back says why and stays", async () => {
  const engine = build();
  engine.approve("2026-11");
  open(engine);
  await people();
  engine.fail(
    "commission.period.reopen",
    new CommissionError("Prim ödenmiş.", "BLOCKED")
  );
  click(T.reopen);
  await screen.findByText("Prim ödenmiş.");
  expect(screen.getByText(T.lockedHint)).toBeTruthy();
});

test("a paid month tells what it left out; its approval stays", async () => {
  const engine = build({ pays: "money" });
  const { id, version } = engine.approve("2026-11");
  engine.periods.pay({ id, version, paidOn: "2026-12-05", method: "cash" });
  sellMore(engine);
  open(engine, { pays: true });
  await people();
  expect(screen.getByTestId("commission-left-out").textContent).toContain(
    "onay geri alınamaz"
  );
  expect(screen.queryByRole("button", { name: T.reopen })).toBeNull();
});

test("a long name and the jobs take a second line, so the amounts beside them stay in sight", async () => {
  const engine = screenEngine();
  const person = engine.hire(
    "Küçükosmanoğulları Yedek Parça Sanayi ve Ticaret Limited Şirketi"
  );
  engine.service.rules.save({
    name: "%10",
    method: "percent",
    ratePpm: 100_000,
  });
  engine.sales.push({
    id: "s1",
    staffId: person.id,
    date: "2026-11-03",
    amount: 1_234_567_890,
  });
  mount(engine, <CommissionPeriodWizard onClose={vi.fn()} />);
  const table = (await people()) as HTMLTableElement;
  const row = table.tBodies[0]?.rows[0] as HTMLTableRowElement;
  const [name, jobs] = row.cells;
  expect(row.textContent).toContain("1.234.567,89 TL");
  for (const cell of [name, jobs])
    expect(cell?.className).toContain("cell--wrapped");
});
