import { toast } from "@handijitcom/ui";
import { screen, waitFor } from "@testing-library/react";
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
const NEXT = /^(İleri|Devam|Sonraki)/;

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

const toPeople = async (): Promise<void> => {
  click(NEXT);
  await screen.findByRole("table", { name: T.people });
};

test("the last month is computed, each person's prim is shown with its jobs, and approved", async () => {
  const engine = build();
  const onOpenPerson = vi.fn();
  const onOpenSource = vi.fn();
  const onPrint = vi.fn();
  const onClose = open(engine, { onOpenPerson, onOpenSource, onPrint });
  expect(screen.getByRole("combobox", { name: "Ay" }).textContent).toContain(
    "Kasım 2026"
  );
  expect(await violationsInBothThemes()).toEqual([]);
  await toPeople();
  const [ali, veli] = cells(T.people);
  expect(ali?.[0]).toBe("Ali");
  expect(ali?.[1]).toContain("IE1 (10,00 TL), IE2");
  expect(ali?.[1]).toContain("ve 2 iş daha");
  expect(ali?.at(-1)).toBe("70,00 TL");
  expect(veli?.[1]).toBe("v1 (5,00 TL)");
  expect(await violationsInBothThemes()).toEqual([]);
  click("Ali");
  expect(onOpenPerson).toHaveBeenCalledWith(engine.ali.id);
  click("IE1");
  expect(onOpenSource).toHaveBeenCalledWith("IE1");
  click(NEXT);
  await screen.findByText(T.approveAccount);
  expect(screen.getByText("75,00 TL")).toBeTruthy();
  expect(screen.queryByTestId("commission-running")).toBeNull();
  click(T.print);
  expect(onPrint).toHaveBeenCalledWith(engine.periods.list()[0]?.id);
  expect(await violationsInBothThemes()).toEqual([]);
  click(T.approve);
  await waitFor(() => {
    expect(onClose).toHaveBeenCalledOnce();
  });
  expect(engine.creditsOf(engine.ali.id)).toEqual([["2026-11-30", 7_000]]);
  expect(
    screen.getByText("Kasım 2026 primi onaylandı; her kişinin hesabına geçti.")
  ).toBeTruthy();
});

test("a final month is shown as it was; nothing is computed or approved again", async () => {
  const engine = build();
  engine.approve("2026-11");
  const onClose = open(engine);
  await toPeople();
  expect(screen.getByText(T.lockedHint)).toBeTruthy();
  click(NEXT);
  await screen.findByText(T.lockedAccount);
  expect(screen.queryByRole("button", { name: T.print })).toBeNull();
  click(T.close);
  await waitFor(() => {
    expect(onClose).toHaveBeenCalledOnce();
  });
  expect(engine.calls).toEqual(["commission.month"]);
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
  await choose("Ay", "Aralık 2026");
  click(NEXT);
  await screen.findByText(T.empty);
  expect(screen.getByTestId("commission-warnings").textContent).toContain(
    "Kuralı yok: 2 kayıt"
  );
  click(NEXT);
  expect((await screen.findByTestId("commission-running")).textContent).toBe(
    T.running
  );
});

test("an earlier compute is computed again under its version; a refusal stays on the step", async () => {
  const engine = build();
  engine.compute("2026-11");
  engine.fail("commission.period.compute");
  open(engine);
  click(NEXT);
  await screen.findByText(COMMISSION_SCREEN_TEXTS.common.failed);
  await toPeople();
  expect(engine.periods.list()).toHaveLength(1);
  // Someone sold meanwhile: the approval is refused in the module's words.
  engine.sales.push({
    id: "s99",
    staffId: engine.ali.id,
    date: "2026-11-05",
    amount: 1_000,
  });
  click(NEXT);
  await screen.findByText(T.approveAccount);
  click(T.approve);
  await screen.findByText(/Kasım 2026 hesaplandıktan sonra/);
  expect(engine.creditsOf(engine.ali.id)).toEqual([]);
});

test("it opens on the month it is given; giving up leaves", async () => {
  const engine = build();
  const onClose = open(engine, {}, "2026-10");
  expect(screen.getByRole("combobox", { name: "Ay" }).textContent).toContain(
    "Ekim 2026"
  );
  click("Vazgeç");
  await waitFor(() => {
    expect(onClose).toHaveBeenCalled();
  });
});

test("an engine that pays its periods says so; its words replace the package's", async () => {
  const engine = build({ pays: "money" });
  open(engine, {
    pays: true,
    person: "Hekim",
    jobs: "Seanslar",
    base: "Tahsilat",
    texts: { wizard: { approve: "Onayla" } },
  });
  await toPeople();
  expect(
    screen.getAllByRole("columnheader").map(({ textContent }) => textContent)
  ).toEqual(["Hekim", "Seanslar", "Tahsilat", "Kesinti", "Prim"]);
  click(NEXT);
  await screen.findByText(T.approvePays);
  click("Onayla");
  await screen.findByText("Kasım 2026 primi onaylandı.");
});

test("a compute taken back meanwhile is not approved", async () => {
  const engine = build();
  let months = 0;
  const onClose = open(
    engine,
    {
      now: undefined as never,
      call: async (channel, input) => {
        if (channel === "commission.month") {
          months += 1;
          if (months === 2) engine.undo.undo();
        }
        return engine.call(channel, input);
      },
    },
    "2026-11"
  );
  click(NEXT);
  await screen.findByText(T.empty);
  click(NEXT);
  await screen.findByText(T.approveAccount);
  click(T.approve);
  await screen.findByText(new RegExp(T.notComputed));
  expect(onClose).not.toHaveBeenCalled();
});

test("a paid month is final too", async () => {
  const engine = build({ pays: "money" });
  const { id, version } = engine.approve("2026-11");
  engine.periods.pay({ id, version, paidOn: "2026-12-05", method: "cash" });
  open(engine, { pays: true });
  await toPeople();
  click(NEXT);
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
    await toPeople();
    click(NEXT);
    await screen.findByText(T.approveAccount);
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
