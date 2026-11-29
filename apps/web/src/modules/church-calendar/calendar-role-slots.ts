import type { ServicePosition, StaffingRoleSlotCount } from "@smart-church/contracts";

export function calendarRoleCounts(
  template: readonly ServicePosition[], current: readonly StaffingRoleSlotCount[], staffingRoleId: string, count: number,
) {
  const defaultCount = template.filter(position => position.staffingRoleId?.toLowerCase() === staffingRoleId).length;
  const next = current.filter(change => change.staffingRoleId !== staffingRoleId);
  if (count !== defaultCount) next.push({ staffingRoleId, count });
  return next;
}

export function calendarSlotKeys(slots: readonly ServicePosition[]) {
  const occurrences = new Map<string, number>();
  return slots.map(slot => {
    const role = slot.staffingRoleId?.toLowerCase() ?? "";
    const index = occurrences.get(role) ?? 0;
    occurrences.set(role, index + 1);
    return role + ":" + index;
  });
}
