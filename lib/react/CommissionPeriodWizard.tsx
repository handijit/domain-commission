import {
  PatternState,
  Reference,
  useOnScreen,
  Wizard,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { addMonths } from "@handijitcom/date";
import { monthDays, periodLabel } from "@handijitcom/domain-commission";
import type {
  CommissionBasis,
  CommissionMonth,
  CommissionPreview,
  ComputeWarning,
} from "@handijitcom/domain-commission";
import {
  Alert,
  DataTable,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  Select,
  toast,
  TotalsList,
  UIVariant,
} from "@handijitcom/ui";
import { Fragment, useEffect, useRef, useState } from "react";
import type { ReactElement } from "react";

import { useCommissionScreens } from "./CommissionProvider";
import { openerOf } from "./CommissionTab";
import { messageOf } from "./requests";
import { isFinal } from "./states";

type CommissionPeriodWizardProps = {
  /** The month to start with (`YYYY-MM`); default the last one that ended. */
  readonly month?: string;
  /**
   * Leaves the page: given up, approved, or an approved month looked at. Not called for an
   * approval that ends after the user left the page.
   */
  readonly onClose: () => void;
};

/** The sources written out beside a person; the rest are counted. */
const SHOWN_SOURCES = 5;

/** The month `by` months from a day's. */
const shift = (day: string, by: number): string =>
  addMonths(`${day.slice(0, 7)}-01`, by).slice(0, 7);

/** The months offered: next month and the two years before it, newest first. */
const monthOptions = (today: string): { value: string; label: string }[] =>
  Array.from({ length: 25 }, (_, index) => {
    const value = shift(today, 1 - index);
    return { value, label: periodLabel(monthDays(value)) };
  });

/** What a person's prim comes from, a job after the other. */
const Sources = ({
  sources,
}: Pick<CommissionBasis, "sources">): ReactElement => {
  const { texts, say, onOpenSource } = useCommissionScreens();
  const rest = sources.length - SHOWN_SOURCES;
  return (
    <>
      {sources.slice(0, SHOWN_SOURCES).map((source, index) => (
        <Fragment key={`${source.reference}-${String(index)}`}>
          {index === 0 ? null : ", "}
          <Reference
            text={source.reference}
            onOpen={openerOf(source.recordId, onOpenSource)}
          />
          {` (${formatMoney(source.amount)})`}
        </Fragment>
      ))}
      {rest > 0 ? ` ${say(texts.wizard.more, { count: rest })}` : null}
    </>
  );
};

/** What the compute left out, each reason once with how many records it holds. */
const Warnings = ({
  warnings,
}: {
  readonly warnings: readonly ComputeWarning[];
}): ReactElement | null => {
  const { texts, warnings: reasons, say } = useCommissionScreens();
  if (warnings.length === 0) return null;
  const counts = new Map<ComputeWarning["code"], number>();
  for (const { code } of warnings)
    counts.set(code, (counts.get(code) ?? 0) + 1);
  return (
    <Alert
      tone="warning"
      title={texts.wizard.warnings}
      testId="commission-warnings"
    >
      {[...counts]
        .map(([code, count]) =>
          say(texts.wizard.warning, { reason: reasons[code], count })
        )
        .join(" · ")}
    </Alert>
  );
};

/** The people of a month, each with what the prim comes from. */
const People = ({
  entries,
}: Pick<CommissionMonth, "entries">): ReactElement => {
  const { texts, words, onOpenPerson } = useCommissionScreens();
  const t = texts.wizard;
  return (
    <DataTable<CommissionBasis>
      label={t.people}
      rows={[...entries]}
      getRowKey={(row) => row.staffId}
      emptyMessage={t.empty}
      columns={[
        {
          // A long name and many jobs take a second line: the amounts after them stay in sight.
          key: "name",
          isWrapped: true,
          label: words.person,
          isAlwaysVisible: true,
          render: (row) => (
            <Reference
              text={row.name}
              onOpen={openerOf(row.staffId, onOpenPerson)}
            />
          ),
        },
        {
          key: "sources",
          isWrapped: true,
          label: words.jobs,
          render: (row) => <Sources sources={row.sources} />,
        },
        {
          key: "base",
          label: words.base,
          isMoney: true,
          readOnly: "computed",
          render: (row) => formatMoney(row.baseAmount),
        },
        {
          key: "deduction",
          label: t.deduction,
          isMoney: true,
          readOnly: "computed",
          render: (row) => formatMoney(row.deductionAmount),
        },
        {
          key: "payable",
          label: texts.common.amount,
          isMoney: true,
          readOnly: "computed",
          isAlwaysVisible: true,
          render: (row) => formatMoney(row.payableAmount),
        },
      ]}
    />
  );
};

/** A month as it would be approved now, or why it could not be worked out. */
type Answer = {
  readonly month: string;
  readonly result: CommissionPreview | null;
  readonly error: string | null;
};

/** The month on screen, read again when another is chosen or by `renew`; nothing is written. */
const useMonth = (month: string) => {
  const { call, channels, texts } = useCommissionScreens();
  const isOnScreen = useOnScreen();
  const [answer, setAnswer] = useState<Answer | null>(null);
  /** The latest question: an answer to an earlier one is dropped. */
  const asked = useRef(0);
  const renew = async (): Promise<Answer | null> => {
    asked.current += 1;
    const question = asked.current;
    const next: Answer = await call<CommissionPreview>(channels.preview, {
      month,
    }).then(
      (result) => ({ month, result, error: null }),
      (error: unknown) => ({
        month,
        result: null,
        error: messageOf(error, texts.common.failed),
      })
    );
    if (question !== asked.current || !isOnScreen()) return null;
    setAnswer(next);
    return next;
  };
  const latest = useRef(renew);
  useEffect(() => {
    latest.current = renew;
  });
  useEffect(() => {
    void latest.current();
  }, [month]);

  return {
    // Another month's prim is never shown, or approved, under this one's name.
    answer: answer?.month === month ? answer : null,
    renew,
    isOnScreen,
  };
};

/**
 * Ayın primini hesapla, one screen: the month, each person's prim with what it comes from, the
 * total, and the approval that computes the month and makes it final. Nothing is written before
 * it. A final month is shown as it was, can be printed, and its approval can be taken back until
 * it is paid.
 */
const CommissionPeriodWizard = ({
  month: first,
  onClose,
}: CommissionPeriodWizardProps): ReactElement => {
  const { call, channels, texts, say, today, pays, onPrint } =
    useCommissionScreens();
  const t = texts.wizard;
  const [month, setMonth] = useState(() => first ?? shift(today(), -1));
  const { answer, renew, isOnScreen } = useMonth(month);
  const result = answer?.result ?? null;
  const period = result?.period ?? null;
  const isLocked = isFinal(period?.status);

  /** Why the month was not approved; the figures are read again for the next try. */
  const refusal = async (reason: string): Promise<string> => {
    const next = (await renew())?.result ?? null;
    const canRetry = next !== null && !isFinal(next.period?.status);
    return canRetry ? `${reason} ${t.renewed}` : reason;
  };

  /** Only what is on screen is approved. */
  const check = async (): Promise<string | null> => {
    if (answer === null) return t.computing;
    return result === null ? await refusal(t.notComputed) : null;
  };

  const finish = async (): Promise<void> => {
    if (result !== null && !isLocked) {
      try {
        await call(channels.approve, {
          startsOn: result.startsOn,
          endsOn: result.endsOn,
          shown: result.entries.map(({ staffId, payableAmount }) => ({
            staffId,
            amount: payableAmount,
          })),
        });
      } catch (error) {
        // The wizard says it, in a notice when it is gone with its page.
        throw new Error(await refusal(messageOf(error, texts.common.failed)), {
          cause: error,
        });
      }
      toast.success(
        say(pays ? t.approvedPays : t.approvedAccount, {
          month: result.label,
        })
      );
    }
    // Whoever left while the approval was being written stays where they went.
    if (isOnScreen()) onClose();
  };

  const reopen = async (id: string, version: number): Promise<void> => {
    try {
      await call(channels.reopen, { id, version });
      toast.success(say(t.reopened, { month: periodLabel(monthDays(month)) }));
    } catch (error) {
      toast.error(messageOf(error, texts.common.failed));
    }
    await renew();
  };

  const locks = pays ? t.approvePays : t.approveAccount;
  const locked = pays ? t.lockedPays : t.lockedAccount;
  return (
    <Wizard
      title={t.title}
      finishLabel={isLocked ? t.close : t.approve}
      footerNote={isLocked ? locked : locks}
      isWrite={!isLocked}
      onCancel={onClose}
      onFinish={finish}
      testId="commission-wizard"
      steps={[
        {
          id: "month",
          label: t.title,
          validate: check,
          render: () => (
            <>
              <FormGrid>
                <FormGridItem span={6}>
                  <Field
                    label={texts.common.month}
                    hint={t.monthHint}
                    isRequired
                  >
                    {(props) => (
                      <Select<string>
                        {...props}
                        label={texts.common.month}
                        options={monthOptions(today())}
                        value={month}
                        onChange={setMonth}
                      />
                    )}
                  </Field>
                </FormGridItem>
              </FormGrid>
              <PatternState
                isLoading={result === null}
                error={answer?.error ?? null}
                onRetry={() => void renew()}
              >
                {result === null ? null : (
                  <>
                    <p>{isLocked ? t.lockedHint : t.peopleHint}</p>
                    {result.isOver || isLocked ? null : (
                      <Alert tone="info" testId="commission-running">
                        {t.running}
                      </Alert>
                    )}
                    {result.leftOut > 0 ? (
                      <Alert tone="warning" testId="commission-left-out">
                        {say(
                          period?.status === "paid" ? t.leftOutPaid : t.leftOut,
                          { count: result.leftOut }
                        )}
                      </Alert>
                    ) : null}
                    <Warnings warnings={result.warnings} />
                    <People entries={result.entries} />
                    <FormGrid>
                      <FormGridItem span={6}>
                        <TotalsList
                          items={[
                            {
                              term: t.peopleCount,
                              description: String(
                                result.entries.filter(
                                  (entry) => entry.payableAmount > 0
                                ).length
                              ),
                            },
                            {
                              term: t.total,
                              description: formatMoney(result.totalAmount),
                              isTotal: true,
                            },
                          ]}
                        />
                      </FormGridItem>
                      {period?.status === "approved" ? (
                        <FormGridItem span={6}>
                          <WriteButton
                            type="button"
                            variant={UIVariant.SECONDARY}
                            onClick={() => reopen(period.id, period.version)}
                          >
                            {t.reopen}
                          </WriteButton>
                        </FormGridItem>
                      ) : null}
                      {period === null ||
                      !isLocked ||
                      onPrint === undefined ? null : (
                        <FormGridItem span={6}>
                          <WriteButton
                            type="button"
                            variant={UIVariant.SECONDARY}
                            isWrite={false}
                            onClick={() => onPrint(period.id)}
                          >
                            {t.print}
                          </WriteButton>
                        </FormGridItem>
                      )}
                    </FormGrid>
                  </>
                )}
              </PatternState>
            </>
          ),
        },
      ]}
    />
  );
};

export { CommissionPeriodWizard };
export type { CommissionPeriodWizardProps };
