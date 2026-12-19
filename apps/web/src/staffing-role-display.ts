import type { ServicePosition } from "@smart-church/contracts";

export function orderStaffingPositions(positions: readonly ServicePosition[]) {
  const slots = positions.map((position, index) => ({ position, index }));
  const groups = new Map<string, typeof slots>();
  for (const slot of slots) {
    const key = slot.position.category?.trim().toLocaleLowerCase() ?? "";
    const group = groups.get(key);
    if (group) group.push(slot);
    else groups.set(key, [slot]);
  }
  for (const group of groups.values()) {
    const slotIndices = group.map(slot => slot.index);
    group.sort((a, b) => (a.position.staffingRoleSortOrder ?? Number.MAX_SAFE_INTEGER)
      - (b.position.staffingRoleSortOrder ?? Number.MAX_SAFE_INTEGER) || a.index - b.index);
    for (const [order, slotIndex] of slotIndices.entries()) slots[slotIndex] = group[order];
  }
  return slots;
}
