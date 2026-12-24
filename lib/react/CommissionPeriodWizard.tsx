import { Reference, Wizard } from "@handijitcom/app-kit/react";
import { addMonths } from "@handijitcom/date";
import { monthDays, periodLabel } from "@handijitcom/domain-commission";
import type {
  CommissionBasis,
  CommissionMonth,
  ComputeResult,
  ComputeWarning,
} from "@handijitcom/domain-commission";
import {
  Alert,
  Button,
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
   * Leaves the wizard: given up, approved, or an approved month looked at. Not called for an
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

/**
 * Ayın primini hesapla: the month, each person's prim with what it comes from, and the approval
 * that makes the month final. A final month is shown as it was; it is never computed again.
 */
const CommissionPeriodWizard = ({
  month: first,
  onClose,
}: CommissionPeriodWizardProps): ReactElement => {
  const {
    call,
    channels,
    words,
    texts,
    say,
    today,
    pays,
    onOpenPerson,
    onPrint,
  } = useCommissionScreens();
  const t = texts.wizard;
  const [month, setMonth] = useState(() => first ?? shift(today(), -1));
  const [step, setStep] = useState(0);
  const [result, setResult] = useState<CommissionMonth | null>(null);
  const [warnings, setWarnings] = useState<readonly ComputeWarning[]>([]);
  // Whoever left while the approval was being written stays where they went.
  const isOnScreen = useRef(false);
  useEffect(() => {
    isOnScreen.current = true;
    return () => {
      isOnScreen.current = false;
    };
  }, []);
  // Until it is computed the month has nobody in it.
  const shown: CommissionMonth = result ?? {
    month,
    ...monthDays(month),
    label: periodLabel(monthDays(month)),
    isOver: true,
    period: null,
    entries: [],
  };
  const { period, entries } = shown;
  const isLocked = isFinal(period?.status);

  const compute = async (): Promise<string | null> => {
    const read = (): Promise<CommissionMonth> =>
      call<CommissionMonth>(channels.month, { month });
    try {
      const found = await read();
      if (isFinal(found.period?.status)) {
        setWarnings([]);
        setResult(found);
        return null;
      }
      const computed = await call<ComputeResult>(
        channels.compute,
        found.period === null
          ? { startsOn: found.startsOn, endsOn: found.endsOn }
          : { id: found.period.id, version: found.period.version }
      );
      setWarnings(computed.warnings);
      setResult(await read());
      return null;
    } catch (error) {
      return messageOf(error, texts.common.failed);
    }
  };

  const finish = async (): Promise<void> => {
    // Taken back (Geri al) while it was on screen.
    if (period === null) throw new Error(t.notComputed);
    if (!isLocked) {
      try {
        await call(channels.approve, {
          id: period.id,
          version: period.version,
        });
      } catch (error) {
        // The wizard says it, in a notice when it is gone with its page.
        throw new Error(messageOf(error, texts.common.failed), {
          cause: error,
        });
      }
      toast.success(
        say(pays ? t.approvedPays : t.approvedAccount, { month: shown.label })
      );
    }
    if (isOnScreen.current) onClose();
  };

  return (
    <Wizard
      title={t.title}
      finishLabel={isLocked ? t.close : t.approve}
      stepIndex={step}
      onStepChange={setStep}
      onCancel={onClose}
      onFinish={finish}
      testId="commission-wizard"
      steps={[
        {
          id: "month",
          label: texts.common.month,
          description: t.monthHint,
          validate: compute,
          render: () => (
            <FormGrid>
              <FormGridItem span={6}>
                <Field label={texts.common.month} isRequired>
                  {(props) => (
                    <Select<string>
                      {...props}
                      label={texts.common.month}
                      options={monthOptions(today())}
                      value={month}
                      onChange={(chosen) => {
                        setMonth(chosen);
                        // Another month's prim is never approved by what is on screen.
                        setResult(null);
                      }}
                    />
                  )}
                </Field>
              </FormGridItem>
            </FormGrid>
          ),
        },
        {
          id: "people",
          label: t.people,
          description: isLocked ? t.lockedHint : t.peopleHint,
          render: () => (
            <>
              <Warnings warnings={warnings} />
              <DataTable<CommissionBasis>
                label={t.people}
                rows={[...entries]}
                getRowKey={(row) => row.staffId}
                emptyMessage={t.empty}
                columns={[
                  {
                    key: "name",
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
            </>
          ),
        },
        {
          id: "approve",
          label: t.approval,
          render: () => (
            <FormGrid>
              <FormGridItem span={6}>
                <TotalsList
                  items={[
                    {
                      term: texts.common.month,
                      description: shown.label,
                    },
                    {
                      term: t.peopleCount,
                      description: String(
                        entries.filter((entry) => entry.payableAmount > 0)
                          .length
                      ),
                    },
                    {
                      term: t.total,
                      description: formatMoney(period?.totalAmount ?? 0),
                      isTotal: true,
                    },
                  ]}
                />
              </FormGridItem>
              <FormGridItem span={6}>
                {period === null || onPrint === undefined ? null : (
                  <Button
                    type="button"
                    variant={UIVariant.SECONDARY}
                    onClick={() => {
                      onPrint(period.id);
                    }}
                  >
                    {t.print}
                  </Button>
                )}
                <p>
                  {isLocked
                    ? pays
                      ? t.lockedPays
                      : t.lockedAccount
                    : pays
                      ? t.approvePays
                      : t.approveAccount}
                </p>
                {shown.isOver || isLocked ? null : (
                  <Alert tone="info" testId="commission-running">
                    {t.running}
                  </Alert>
                )}
              </FormGridItem>
            </FormGrid>
          ),
        },
      ]}
    />
  );
};

export { CommissionPeriodWizard };
export type { CommissionPeriodWizardProps };
