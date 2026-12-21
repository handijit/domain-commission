import { endOfMonth, MONTH_NAMES } from "@handijitcom/date";

import type { PeriodDays } from "../types/periods";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Whether a value is a month (`2026-12`). */
const isPeriodMonth = (value: unknown): value is string =>
  typeof value === "string" && MONTH.test(value);

/** A month's first and last day (`2026-12`: 2026-12-01, 2026-12-31). */
const monthDays = (month: string): PeriodDays => {
  if (!isPeriodMonth(month))
    throw new TypeError(`monthDays: expected YYYY-MM, received ${month}`);
  const startsOn = `${month}-01`;
  return { startsOn, endsOn: endOfMonth(startsOn) };
};

const inWords = (day: string): string => day.split("-").reverse().join(".");

/** A period's name when none is given: "Aralık 2026" for a whole month, else its days. */
const periodLabel = ({ startsOn, endsOn }: PeriodDays): string =>
  startsOn.endsWith("-01") && endsOn === endOfMonth(startsOn)
    ? `${MONTH_NAMES[Number(startsOn.slice(5, 7)) - 1] as string} ${startsOn.slice(0, 4)}`
    : `${inWords(startsOn)} – ${inWords(endsOn)}`;

export { isPeriodMonth, monthDays, periodLabel };
