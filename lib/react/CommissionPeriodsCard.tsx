import {
  Reference,
  TableCard,
  useAcceptQuestion,
} from "@handijitcom/app-kit/react";
import type { PayPeriodInput, Period } from "@handijitcom/domain-commission";
import {
  Button,
  ChipGroup,
  DataTable,
  DateField,
  Field,
  FormDialog,
  FormGrid,
  FormGridItem,
  formatMoney,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import { useState } from "react";
import type { ReactElement, ReactNode } from "react";

import { useCommissionScreens } from "./CommissionProvider";
import { messageOf, useLoad } from "./requests";
import { PeriodState } from "./states";

type Method = PayPeriodInput["method"];

/** Primi öde: how and on which day an approved period is paid. */
const PayDialog = ({
  period,
  onClose,
  onSettled,
}: {
  readonly period: Period;
  readonly onClose: () => void;
  readonly onSettled: () => void;
}): ReactElement => {
  const { call, channels, texts, say, today } = useCommissionScreens();
  const t = texts.periods;
  const write = useAcceptQuestion();
  const [method, setMethod] = useState<Method>("transfer");
  const [paidOn, setPaidOn] = useState(today);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setSaving] = useState(false);
  const pay = async (): Promise<void> => {
    setSaving(true);
    setError(null);
    try {
      // A till without the money asks; "Düzelt" answers null and leaves the form as it is.
      const paid = await write((yes) =>
        call<Period>(channels.pay, {
          id: period.id,
          version: period.version,
          paidOn,
          method,
          ...yes,
        })
      );
      if (paid === null) {
        setSaving(false);
        return;
      }
      toast.success(say(t.paid, { month: period.label }));
      onSettled();
    } catch (cause) {
      setError(messageOf(cause, texts.common.failed));
      setSaving(false);
    }
  };
  const isDayMissing = paidOn === "";
  return (
    <FormDialog
      isOpen
      onClose={onClose}
      title={say(t.payTitle, { month: period.label })}
      submitLabel={t.paySubmit}
      onSubmit={() => (isDayMissing ? undefined : pay())}
      isSubmitting={isSaving}
      error={error}
      size="compact"
      testId="commission-pay"
    >
      <p>{say(t.payHint, { amount: formatMoney(period.totalAmount) })}</p>
      <FormGrid>
        <FormGridItem span={12}>
          <Field label={t.method} isRequired>
            {(props) => (
              <ChipGroup<Method>
                id={props.id}
                label={t.method}
                options={(["transfer", "cash"] as const).map((value) => ({
                  value,
                  label: t.methods[value],
                }))}
                value={method}
                onChange={(chosen) => {
                  // Pressing the chosen one again keeps it.
                  if (chosen !== null) setMethod(chosen);
                }}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <Field
            label={t.day}
            isRequired
            {...(isDayMissing ? { error: t.dayMissing } : {})}
          >
            {(props) => (
              <DateField
                {...props}
                value={paidOn}
                onChange={(event) => {
                  setPaidOn(event.target.value);
                }}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </FormDialog>
  );
};

type CommissionPeriodsCardProps = {
  /** Opens a period (the wizard on its month); without it a name is plain text. */
  readonly onOpen?: (period: Period) => void;
  /** Over the table ("Ayın primini hesapla"). */
  readonly toolbar?: ReactNode;
};

/** The company's prim periods, newest first; "Öde" on an approved one when the engine pays it. */
const CommissionPeriodsCard = ({
  onOpen,
  toolbar,
}: CommissionPeriodsCardProps): ReactElement => {
  const { call, channels, texts, pays } = useCommissionScreens();
  const t = texts.periods;
  const [paying, setPaying] = useState<Period | null>(null);
  const periods = useLoad("periods", () =>
    call<readonly Period[]>(channels.list, {})
  );
  return (
    <>
      <TableCard title={t.title} toolbar={toolbar} testId="commission-periods">
        <DataTable<Period>
          label={t.title}
          rows={[...(periods.data ?? [])]}
          getRowKey={(row) => row.id}
          emptyMessage={periods.error ?? t.empty}
          columns={[
            {
              key: "label",
              label: texts.common.month,
              isAlwaysVisible: true,
              render: (row) => (
                <Reference
                  text={row.label}
                  onOpen={
                    onOpen === undefined
                      ? undefined
                      : () => {
                          onOpen(row);
                        }
                  }
                />
              ),
            },
            {
              key: "total",
              label: texts.common.amount,
              isMoney: true,
              readOnly: "computed",
              isAlwaysVisible: true,
              render: (row) => formatMoney(row.totalAmount),
            },
            {
              key: "status",
              label: texts.common.state,
              render: (row) => <PeriodState status={row.status} />,
            },
            ...(pays
              ? [
                  {
                    key: "pay",
                    label: t.actions,
                    isPrintHidden: true,
                    render: (row: Period) =>
                      row.status === "approved" ? (
                        <Button
                          type="button"
                          variant={UIVariant.SECONDARY}
                          size={UISize.SMALL}
                          onClick={() => {
                            setPaying(row);
                          }}
                        >
                          {t.pay}
                        </Button>
                      ) : null,
                  },
                ]
              : []),
          ]}
        />
      </TableCard>
      {paying === null ? null : (
        <PayDialog
          period={paying}
          onClose={() => {
            setPaying(null);
            // After a refusal the period may have changed meanwhile.
            periods.reload();
          }}
          onSettled={() => {
            setPaying(null);
            periods.reload();
          }}
        />
      )}
    </>
  );
};

export { CommissionPeriodsCard };
export type { CommissionPeriodsCardProps };
