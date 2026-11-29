import type { ServicePosition } from "./index.js";

export const serviceRoleSlotLimit = 40;
export type StaffingRoleSlotCount = { staffingRoleId: string; count: number };
export type StaffingRoleSlotDefinition = { id: string; name: string; category?: string | null };

export function applyServiceRoleSlotCounts(
  positions: readonly ServicePosition[],
  roles: readonly StaffingRoleSlotDefinition[],
  counts: readonly StaffingRoleSlotCount[],
  isProtected: (position: ServicePosition) => boolean = () => false,
): ServicePosition[] | null {
  const rolesById = new Map(roles.map(role => [role.id.toLowerCase(), role]));
  const desired = new Map<string, number>();
  for (const change of counts) {
    const id = change.staffingRoleId.toLowerCase();
    if (!rolesById.has(id) || desired.has(id) || !Number.isInteger(change.count) || change.count < 0 || change.count > serviceRoleSlotLimit) return null;
    desired.set(id, change.count);
  }

  const matchingSlots = new Map<string, number[]>();
  positions.forEach((position, index) => {
    const id = position.staffingRoleId?.toLowerCase();
    if (!id || !desired.has(id)) return;
    const matches = matchingSlots.get(id) ?? [];
    matches.push(index);
    matchingSlots.set(id, matches);
  });
  const removed = new Set<number>();
  const appended: ServicePosition[] = [];
  for (const id of [...desired.keys()].sort()) {
    const count = desired.get(id)!;
    const matches = matchingSlots.get(id) ?? [];
    if (count < matches.length) {
      const candidates = matches.filter(index => !isProtected(positions[index]));
      const remove = matches.length - count;
      if (remove > candidates.length) return null;
      for (const index of candidates.slice(-remove)) removed.add(index);
    } else if (count > matches.length) {
      const source = positions[matches[0]];
      const role = rolesById.get(id)!;
      for (let index = matches.length; index < count; index++) {
        appended.push({
          name: source?.name ?? role.name,
          category: source ? source.category : role.category ?? undefined,
          staffingRoleId: id, swapAllowed: source?.swapAllowed, qualificationIds: source?.qualificationIds?.slice(),
        });
      }
    }
  }
  if (positions.length - removed.size + appended.length > serviceRoleSlotLimit) return null;
  return [...positions.filter((_, index) => !removed.has(index)), ...appended];
}
