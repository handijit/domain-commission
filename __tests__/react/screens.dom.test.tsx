import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";

import {
  COMMISSION_SCREEN_TEXTS,
  CommissionPeriodsCard,
  CommissionProvider,
  CommissionTab,
} from "../../lib/react";
import { violationsInBothThemes } from "../support/dom";
import { cells, click, mount, screenEngine } from "../support/screens";
import { NO_BALANCE } from "../support/engine";
import type { EngineOptions } from "../support/engine";

const T = COMMISSION_SCREEN_TEXTS;

const build = (options: EngineOptions = {}) => {
  const engine = screenEngine(options);
  const ali = engine.hire("Ali");
  engine.service.rules.save({
    name: "%10",
    method: "percent",
    ratePpm: 100_000,
  });
  engine.sales.push(
    {
      id: "s1",
      staffId: ali.id,
      date: "2026-11-03",
      amount: 10_000,
      job: "IE1",
    },
    {
      id: "s2",
      staffId: ali.id,
      date: "2026-12-03",
      amount: 20_000,
      job: "IE2",
    }
  );
  return { ...engine, ali };
};

test("Prim: a person's periods source by source, with their state", async () => {
  const engine = build();
  engine.approve("2026-11");
  engine.compute("2026-12");
  const onOpenSource = vi.fn();
  mount(engine, <CommissionTab staffId={engine.ali.id} />, {
    onOpenSource,
    job: "İş emri",
  });
  await screen.findByRole("button", { name: "IE1" });
  expect(cells("Usta primi")).toEqual([
    ["Aralık 2026", "IE2", "200,00 TL", "20,00 TL", "Onay bekliyor"],
    ["Kasım 2026", "IE1", "100,00 TL", "10,00 TL", "Onaylandı"],
  ]);
  click("IE2");
  expect(onOpenSource).toHaveBeenCalledWith("IE2");
  expect(screen.getByText(T.tab.footerAccount)).toBeTruthy();
  expect(await violationsInBothThemes()).toEqual([]);
});

test("Prim: a person without any, and a read that failed", async () => {
  const engine = build({ pays: "money" });
  const { unmount } = mount(engine, <CommissionTab staffId={engine.ali.id} />, {
    pays: true,
  });
  await screen.findByText(T.tab.empty);
  expect(screen.getByText(T.tab.footerPays)).toBeTruthy();
  unmount();
  engine.fail("commission.staff");
  mount(engine, <CommissionTab staffId={engine.ali.id} />);
  await screen.findByText(T.common.failed);
});

test("another person's page drops the answer it no longer waits for", async () => {
  const engine = build();
  engine.approve("2026-11");
  const veli = engine.hire("Veli");
  const held: (() => void)[] = [];
  const slow = {
    ...engine,
    call: async <V,>(channel: string, input?: unknown): Promise<V> => {
      const answer = engine.call<V>(channel, input).then((value) => {
        if ((input as { staff: string }).staff === veli.id) return value;
        throw new Error("too late");
      });
      const settled = answer.then(
        (value) => () => value,
        (error: unknown) => () => {
          throw error as Error;
        }
      );
      await new Promise<void>((resolve) => held.push(resolve));
      return (await settled)();
    },
  };
  const page = (staffId: string) => (
    <CommissionProvider call={slow.call}>
      <CommissionTab staffId={staffId} />
    </CommissionProvider>
  );
  const { rerender } = render(page(engine.ali.id));
  await waitFor(() => {
    expect(held).toHaveLength(1);
  });
  rerender(page(veli.id));
  await waitFor(() => {
    expect(held).toHaveLength(2);
  });
  for (const release of held) release();
  await screen.findByText(T.tab.empty);
  expect(screen.queryByText(T.common.failed)).toBeNull();
  // The same the other way: a value nobody waits for.
  rerender(page(engine.ali.id));
  rerender(page(veli.id));
  rerender(page(engine.ali.id));
  await waitFor(() => {
    expect(held.length).toBeGreaterThan(4);
  });
  for (const release of held) release();
  await screen.findByText(T.common.failed);
});

test("the periods, newest first; a name opens its period", async () => {
  const engine = build();
  engine.approve("2026-11");
  engine.compute("2026-12");
  const onOpen = vi.fn();
  mount(
    engine,
    <CommissionPeriodsCard onOpen={onOpen} toolbar={<span>Araç</span>} />
  );
  await screen.findByRole("button", { name: "Aralık 2026" });
  expect(cells(T.periods.title)).toEqual([
    ["Aralık 2026", "20,00 TL", "Onay bekliyor"],
    ["Kasım 2026", "10,00 TL", "Onaylandı"],
  ]);
  expect(screen.getByText("Araç")).toBeTruthy();
  click("Kasım 2026");
  expect(onOpen).toHaveBeenCalledWith(
    expect.objectContaining({ label: "Kasım 2026" })
  );
  expect(await violationsInBothThemes()).toEqual([]);
});

test("an approved period is paid from the list, once", async () => {
  const engine = build({ pays: "money" });
  engine.approve("2026-11");
  engine.compute("2026-12");
  mount(engine, <CommissionPeriodsCard />, { pays: true });
  await screen.findByRole("button", { name: T.periods.pay });
  click(T.periods.pay);
  expect(await violationsInBothThemes()).toEqual([]);
  // The chosen way pressed again stays chosen.
  fireEvent.click(screen.getByRole("radio", { name: "Havale" }));
  fireEvent.click(screen.getByRole("radio", { name: "Nakit" }));
  const day = screen.getByLabelText(/Gün/, { selector: "input" });
  fireEvent.change(day, { target: { value: "" } });
  expect(screen.getByText(T.periods.dayMissing)).toBeTruthy();
  click(T.periods.paySubmit);
  expect(engine.posted).toEqual([]);
  fireEvent.change(day, { target: { value: "2026-12-05" } });
  engine.fail("commission.period.pay");
  click(T.periods.paySubmit);
  await screen.findByText(T.common.failed);
  click(T.periods.paySubmit);
  await screen.findByText("Kasım 2026 primi ödendi.");
  expect(engine.posted).toMatchObject([
    { method: "cash", date: "2026-12-05", amount: 1_000 },
  ]);
  await screen.findByText(T.states.paid);
  expect(screen.queryByRole("button", { name: T.periods.pay })).toBeNull();
});

test("a till without the money asks: Düzelt pays nothing, Evet, yine de pays", async () => {
  const engine = build({ pays: "money" });
  engine.approve("2026-11");
  engine.till.isEmpty = true;
  mount(engine, <CommissionPeriodsCard />, { pays: true });
  fireEvent.click(await screen.findByRole("button", { name: T.periods.pay }));
  click(T.periods.paySubmit);
  fireEvent.click(await screen.findByRole("button", { name: "Düzelt" }));
  await waitFor(() => {
    expect(screen.queryByRole("button", { name: "Düzelt" })).toBeNull();
  });
  expect(engine.posted).toEqual([]);
  // The form is as it was, without an error, and may be sent again.
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(
    await screen.findByRole("button", { name: T.periods.paySubmit })
  );
  fireEvent.click(await screen.findByRole("button", { name: "Evet, yine de" }));
  await screen.findByText("Kasım 2026 primi ödendi.");
  expect(engine.posted).toMatchObject([
    { amount: 1_000, accept: [NO_BALANCE] },
  ]);
});

test("a payment given up, no periods yet, and a list that could not be read", async () => {
  const engine = build({ pays: "money" });
  const { unmount } = mount(engine, <CommissionPeriodsCard />, { pays: true });
  await screen.findByText(T.periods.empty);
  unmount();
  engine.approve("2026-11");
  const second = mount(engine, <CommissionPeriodsCard />, { pays: true });
  await screen.findByRole("button", { name: T.periods.pay });
  click(T.periods.pay);
  click("Vazgeç");
  await waitFor(() => {
    expect(screen.queryByText(T.periods.paySubmit)).toBeNull();
  });
  second.unmount();
  engine.fail("commission.period.list");
  mount(engine, <CommissionPeriodsCard />, { now: undefined as never });
  await screen.findByText(T.common.failed);
});

test("a screen outside its provider says what is missing", () => {
  const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
  expect(() => render(<CommissionTab staffId="x" />)).toThrow(
    "CommissionProvider"
  );
  quiet.mockRestore();
});
