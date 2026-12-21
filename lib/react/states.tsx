import type { PeriodStatus } from "@handijitcom/domain-commission";
import { StatusBadge } from "@handijitcom/ui";
import type { StatusTone } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { useCommissionScreens } from "./CommissionProvider";

const TONES: Readonly<Record<PeriodStatus, StatusTone>> = {
  open: "neutral",
  computed: "warning",
  in_approval: "warning",
  approved: "success",
  paid: "success",
};

/** A period's state, the same on every screen. */
const PeriodState = ({
  status,
}: {
  readonly status: PeriodStatus;
}): ReactElement => (
  <StatusBadge tone={TONES[status]}>
    {useCommissionScreens().texts.states[status]}
  </StatusBadge>
);

/** Whether a period is final: approved, and maybe paid. */
const isFinal = (status: PeriodStatus | undefined): boolean =>
  status === "approved" || status === "paid";

export { isFinal, PeriodState };
