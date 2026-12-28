import { AppKitProvider } from "@handijitcom/app-kit/react";
import { ToastPortal } from "@handijitcom/ui";
import {
  fireEvent,
  render as renderBare,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactElement } from "react";

import { CommissionError } from "../../lib/index";
import { CommissionProvider } from "../../lib/react";
import type { CommissionProviderProps } from "../../lib/react";
import { openEngine } from "./engine";
import type { EngineOptions } from "./engine";

/** Tuesday 15 December 2026, noon in Istanbul. */
const START = Date.parse("2026-12-15T09:00:00.000Z");

/**
 * The small engine behind the screens, answered as a program's bridge does: a promise, a copy of
 * the value, a rejection for a refusal. `fail` makes the next call of a channel reject.
 */
const screenEngine = (options: EngineOptions = {}) => {
  const engine = openEngine({ start: START, ...options });
  const calls: string[] = [];
  const failures = new Map<string, unknown>();
  const call = async <T,>(channel: string, input?: unknown): Promise<T> => {
    calls.push(channel);
    await Promise.resolve();
    if (failures.has(channel)) {
      const error = failures.get(channel);
      failures.delete(channel);
      throw error as Error;
    }
    const answer = engine.answer(channel, input);
    if (!answer.ok)
      throw new CommissionError(answer.message, answer.code as never, {
        fields: answer.fields,
        details: answer.details,
      });
    return structuredClone(answer.value) as T;
  };
  return {
    ...engine,
    calls,
    call,
    fail: (channel: string, error: unknown = new Error("lost")): void => {
      failures.set(channel, error);
    },
  };
};

type ScreenEngine = ReturnType<typeof screenEngine>;

/** A screen inside the program's providers, in its main landmark. */
const mount = (
  engine: ScreenEngine,
  ui: ReactElement,
  options: Partial<CommissionProviderProps> = {}
) =>
  renderBare(
    <AppKitProvider>
      <CommissionProvider call={engine.call} now={() => START} {...options}>
        <main>{ui}</main>
        <ToastPortal />
      </CommissionProvider>
    </AppKitProvider>
  );

const click = (name: RegExp | string): void => {
  fireEvent.click(screen.getByRole("button", { name }));
};

/** Picks an option of a ui `Select` by its name. */
const choose = async (name: string, option: string): Promise<void> => {
  await waitFor(() => {
    const box = screen.getByRole("combobox", { name });
    if (box.getAttribute("aria-expanded") !== "true") fireEvent.click(box);
    screen.getByRole("option", { name: option });
  });
  fireEvent.click(screen.getByRole("option", { name: option }));
};

/** The text of a table's rows, cell by cell. */
const cells = (table: string): string[][] =>
  within(screen.getByRole("table", { name: table }))
    .getAllByRole("row")
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole("cell")
        .map((cell) => cell.textContent)
    );

export { cells, choose, click, mount, screenEngine, START };
export type { ScreenEngine };
