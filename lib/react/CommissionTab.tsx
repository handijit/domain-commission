import { Reference, TableCard } from "@handijitcom/app-kit/react";
import type {
  CommissionBasisSource,
  PeriodStatus,
  StaffCommission,
} from "@handijitcom/domain-commission";
import { DataTable, formatMoney } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { useCommissionScreens } from "./CommissionProvider";
import { useLoad } from "./requests";
import { PeriodState } from "./states";

type Row = CommissionBasisSource & {
  readonly key: string;
  readonly period: string;
  readonly status: PeriodStatus;
};

/** What opens a source's record; none when it has none or the program opens none. */
const openerOf = (
  recordId: string | null,
  open: ((recordId: string) => void) | undefined
): (() => void) | undefined =>
  recordId === null || open === undefined
    ? undefined
    : () => {
        open(recordId);
      };

/** Prim: what a person's last periods paid, source by source; a tab of the person's page. */
const CommissionTab = ({
  staffId,
}: {
  readonly staffId: string;
}): ReactElement => {
  const { call, channels, words, texts, say, pays, onOpenSource } =
    useCommissionScreens();
  const t = texts.tab;
  const periods = useLoad(staffId, () =>
    call<readonly StaffCommission[]>(channels.ofStaff, { staff: staffId })
  );
  const rows = (periods.data ?? []).flatMap((period) =>
    period.sources.map((source, index): Row => ({
      ...source,
      key: `${period.periodId}-${String(index)}`,
      period: period.label,
      status: period.status,
    }))
  );
  return (
    <TableCard
      title={say(t.title)}
      footer={pays ? t.footerPays : t.footerAccount}
      testId="commission-tab"
    >
      <DataTable<Row>
        label={say(t.title)}
        rows={rows}
        getRowKey={(row) => row.key}
        emptyMessage={periods.error ?? t.empty}
        columns={[
          {
            key: "period",
            label: texts.common.month,
            render: (row) => row.period,
          },
          {
            // A long job takes a second line: the amounts after it stay in sight.
            key: "source",
            isWrapped: true,
            label: words.job,
            isAlwaysVisible: true,
            render: (row) => (
              <Reference
                text={row.reference}
                onOpen={openerOf(row.recordId, onOpenSource)}
              />
            ),
          },
          {
            key: "base",
            label: words.base,
            isMoney: true,
            readOnly: "computed",
            render: (row) => formatMoney(row.baseAmount),
          },
          {
            key: "amount",
            label: texts.common.amount,
            isMoney: true,
            readOnly: "computed",
            isAlwaysVisible: true,
            render: (row) => formatMoney(row.amount),
          },
          {
            key: "status",
            label: texts.common.state,
            render: (row) => <PeriodState status={row.status} />,
          },
        ]}
      />
    </TableCard>
  );
};

export { CommissionTab, openerOf };
