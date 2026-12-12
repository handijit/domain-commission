import type {
  GoalTarget,
  Target,
  TargetMapping,
  TargetMappingInput,
  UnusedTarget,
} from "../types/model";
import { TARGET_SUBJECT_TYPES } from "./constants";

// The bridge between `domain-goal`'s targets and a plan period's: a goal names a subject (a
// staff member, or a unit of the organisation tree), a plan period pays staff members. The
// engine resolves the goal's targets for the period's window (`goals.resolve`), hands them in
// here with the period's participants and gives the result to `periods.compute`.
//
// - An individual plan takes the staff members' targets as they are; a unit's target pays nobody
//   there.
// - A team plan pays its managers: a unit's target is the target of each participant whose
//   `unitId` names it, and a staff member's target counts only when they are a participant (a
//   manager's target written on themselves). When a participant has both for one product group,
//   the unit's wins and their own is listed as a `duplicate`.
// - A manager over two units is handed in as two participants with one `staffId`, and `compute`
//   credits them the members of both: their target for a product group is then the sum of the
//   units' targets, so that the achievement is the members' sales over the units' targets
//   together. The same unit's target twice for one product group is a `duplicate`, as is a staff
//   member's second own target.
//
// Otherwise nothing is split: a target is a period's total for its subject already.

/** A goal target's product group, null for the subject's whole target. */
const groupOf = (entry: GoalTarget): string | null =>
  typeof entry.productGroup === "string" ? entry.productGroup : null;

/** The targets a plan period's `compute` takes, from the goal targets of its window. */
const targetsFromGoal = (
  entries: readonly GoalTarget[],
  input: TargetMappingInput
): TargetMapping => {
  const participants = input.participants ?? [];
  const team = input.scope === "team";
  const unused: UnusedTarget[] = [];
  // Keyed by staff member and product group; a unit's target replaces a staff member's own, and
  // the targets of a manager's different units add up.
  const chosen = new Map<
    string,
    {
      target: Target;
      entry: GoalTarget;
      /** The units whose targets the target sums; empty for a staff member's own. */
      units: Set<string>;
    }
  >();
  const put = (
    target: Target,
    entry: GoalTarget,
    unitId: string | null
  ): void => {
    const key = `${target.staffId}|${target.productGroup ?? ""}`;
    const earlier = chosen.get(key);
    if (
      earlier === undefined ||
      (unitId !== null && earlier.units.size === 0)
    ) {
      if (earlier !== undefined)
        unused.push({ entry: earlier.entry, reason: "duplicate" });
      chosen.set(key, {
        target,
        entry,
        units: new Set(unitId === null ? [] : [unitId]),
      });
    } else if (unitId !== null && !earlier.units.has(unitId)) {
      const value = earlier.target.value + target.value;
      if (!Number.isSafeInteger(value))
        throw new TypeError(
          `targetsFromGoal: the units' targets of ${key} add up beyond a safe integer`
        );
      earlier.target = { ...earlier.target, value };
      earlier.units.add(unitId);
    } else unused.push({ entry, reason: "duplicate" });
  };

  for (const entry of entries) {
    const productGroup = groupOf(entry);
    const { type, id } = entry.subject;
    if (type === TARGET_SUBJECT_TYPES.staff) {
      if (team && !participants.some((item) => item.staffId === id))
        unused.push({ entry, reason: "no_participant" });
      else put({ staffId: id, productGroup, value: entry.value }, entry, null);
    } else if (type === TARGET_SUBJECT_TYPES.unit && team) {
      // A participant named twice with one unit takes the unit's target once.
      const managers = new Set(
        participants
          .filter((item) => item.unitId === id)
          .map((item) => item.staffId)
      );
      if (managers.size === 0) unused.push({ entry, reason: "no_participant" });
      for (const staffId of managers)
        put({ staffId, productGroup, value: entry.value }, entry, id);
    } else unused.push({ entry, reason: "subject_type" });
  }

  return {
    targets: [...chosen.values()].map((item) => item.target),
    unused,
  };
};

export { targetsFromGoal };
