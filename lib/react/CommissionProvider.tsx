import {
  DEFAULT_TIME_ZONE,
  fillText,
  mergeTexts,
  todayIso,
} from "@handijitcom/app-kit";
import {
  COMMISSION_TEXTS,
  commissionPeriodChannels,
} from "@handijitcom/domain-commission";
import type {
  CommissionPeriodAction,
  CommissionTextOverrides,
  CommissionTexts,
} from "@handijitcom/domain-commission";
import { createContext, useContext, useMemo } from "react";
import type { ReactElement, ReactNode } from "react";

import { COMMISSION_SCREEN_TEXTS } from "./texts";
import type {
  CommissionScreenTextOverrides,
  CommissionScreenTexts,
} from "./texts";

/** An operation's value over the program's bridge; a refusal rejects with its error. */
type CommissionCall = <T>(channel: string, input?: unknown) => Promise<T>;

type CommissionProviderProps = {
  readonly call: CommissionCall;
  /** What the program calls one of its staff at work. Default "Usta". */
  readonly person?: string;
  /** What a prim comes from, one and several. Default "İş", "İşler". */
  readonly job?: string;
  readonly jobs?: string;
  /** The heading of the amount a prim is taken from. Default "Matrah". */
  readonly base?: string;
  /** The prefix of the period channels (`commissionPeriodOps`). Default `commission`. */
  readonly channel?: string;
  /**
   * The engine pays its periods itself (`commissionPeriods`' `money`): adds "Öde" to the periods.
   * Default false: an approved prim goes to the staff account and is paid from there.
   */
  readonly pays?: boolean;
  /** Opens a person's page; without it a name is plain text. */
  readonly onOpenPerson?: (staffId: string) => void;
  /** Opens the record a prim comes from (`CommissionSource.recordId`). */
  readonly onOpenSource?: (recordId: string) => void;
  /**
   * Prints a period's statement; without it there is no print button. When it answers a promise
   * the button is at work until then and takes no second press.
   */
  readonly onPrint?: (periodId: string) => void | Promise<void>;
  /** The company's time zone, where today is taken. Default `Europe/Istanbul`. */
  readonly timeZone?: string;
  /** The clock; default the computer's. */
  readonly now?: () => number;
  readonly texts?: CommissionScreenTextOverrides;
  /** The module's words (`COMMISSION_TEXTS`), for the reasons of a compute's warnings. */
  readonly moduleTexts?: CommissionTextOverrides;
  readonly children: ReactNode;
};

/** What the commission screens share. */
type CommissionScreens = Pick<
  CommissionProviderProps,
  "call" | "onOpenPerson" | "onOpenSource" | "onPrint"
> & {
  readonly channels: Readonly<Record<CommissionPeriodAction, string>>;
  readonly words: {
    readonly person: string;
    readonly job: string;
    readonly jobs: string;
    readonly base: string;
  };
  readonly pays: boolean;
  /** Today in the company's time zone. */
  readonly today: () => string;
  readonly texts: CommissionScreenTexts;
  readonly warnings: CommissionTexts["warnings"];
  /** A sentence with its values and the program's words filled in. */
  readonly say: (
    text: string,
    values?: Readonly<Record<string, string | number>>
  ) => string;
};

const Screens = createContext<CommissionScreens | null>(null);
const lower = (word: string): string => word.toLocaleLowerCase("tr-TR");
const systemClock = (): number => Date.now();

/** Gives the commission screens under it the program's bridge, words and clock. */
const CommissionProvider = ({
  call,
  person = "Usta",
  job = "İş",
  jobs = "İşler",
  base = "Matrah",
  channel = "commission",
  pays = false,
  onOpenPerson,
  onOpenSource,
  onPrint,
  timeZone = DEFAULT_TIME_ZONE,
  now = systemClock,
  texts,
  moduleTexts,
  children,
}: CommissionProviderProps): ReactElement => {
  const value = useMemo<CommissionScreens>(() => {
    const words = { person, job, jobs, base };
    return {
      call,
      channels: commissionPeriodChannels(channel),
      words,
      pays,
      ...(onOpenPerson === undefined ? {} : { onOpenPerson }),
      ...(onOpenSource === undefined ? {} : { onOpenSource }),
      ...(onPrint === undefined ? {} : { onPrint }),
      today: () => todayIso(now(), timeZone),
      texts: mergeTexts(COMMISSION_SCREEN_TEXTS, texts),
      warnings: mergeTexts(COMMISSION_TEXTS, moduleTexts).warnings,
      say: (text, values = {}) =>
        fillText(text, {
          ...words,
          personLower: lower(person),
          jobLower: lower(job),
          ...values,
        }),
    };
  }, [
    call,
    channel,
    person,
    job,
    jobs,
    base,
    pays,
    onOpenPerson,
    onOpenSource,
    onPrint,
    timeZone,
    now,
    texts,
    moduleTexts,
  ]);
  return <Screens.Provider value={value}>{children}</Screens.Provider>;
};

const useCommissionScreens = (): CommissionScreens => {
  const screens = useContext(Screens);
  if (screens === null)
    throw new Error(
      "The commission screens must be inside a CommissionProvider"
    );
  return screens;
};

export { CommissionProvider, useCommissionScreens };
export type { CommissionCall, CommissionProviderProps, CommissionScreens };
