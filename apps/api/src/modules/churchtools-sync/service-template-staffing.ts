import { createHash } from "node:crypto";
import type { ServicePosition } from "@smart-church/contracts";
import type { PoolClient } from "pg";
import { ServiceTemplateReviewError } from "./service-template-calendars.js";

type Db = Pick<PoolClient, "query">;
type Scope = { departmentId: string; instanceUrl: string };
type TemplateStaffingPosition = Pick<ServicePosition, "name" | "category" | "staffingRoleId">;
export type TemplateStaffingRoleChoice = { id: string; name: string; category: string };
export type TemplateStaffingRoleMapping = { sourceStaffingRoleKey: string; staffingRoleId: string };
export type TemplateStaffingSourceSlot = { sourceServiceId: string; sourceName: string; category?: string; missingTeam?: boolean; count: number };
export type TemplateStaffingRoleReview = {
  sourceStaffingRoleKey: string;
  sourceName: string;
  sourceCategory?: string;
  count: number;
  staffingRoleId: string | null;
  staffingRoleName: string | null;
  staffingRoleCategory: string | null;
};

const staffingRoleIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const maxVolunteerSlots = 40;

export function churchToolsTemplateStaffingRoleKey(scope: Scope, sourceServiceId: string) {
  return createHash("sha256").update(JSON.stringify([
    "churchtools-template-staffing-role", scope.departmentId, scope.instanceUrl, sourceServiceId,
  ])).digest("hex");
}

async function staffingRoleChoices(db: Db, departmentId: string, selectedIds: string[], lock: boolean) {
  if (lock && !selectedIds.length) return [];
  const { rows } = await db.query<TemplateStaffingRoleChoice>(`
    SELECT role.id,role.name,role.category FROM service_staffing_roles role
    WHERE role.department_id=$1 AND role.archived_at IS NULL AND ($2::uuid[] IS NULL OR role.id=ANY($2))
    ORDER BY ${lock ? "role.id FOR SHARE OF role" : "lower(role.category),lower(role.name),role.id"}`,
  [departmentId, lock ? selectedIds : null]);
  return rows;
}

export async function reviewChurchToolsTemplateStaffing(db: Db, scope: Scope, sourceServiceIds: readonly string[],
  mappings: readonly TemplateStaffingRoleMapping[], lock: boolean) {
  const sourceKeys = new Set(sourceServiceIds.map(id => churchToolsTemplateStaffingRoleKey(scope, id)));
  const chosen = new Map<string, string>();
  for (const { sourceStaffingRoleKey, staffingRoleId } of mappings) {
    if (!sourceKeys.has(sourceStaffingRoleKey) || chosen.has(sourceStaffingRoleKey)) {
      throw new ServiceTemplateReviewError("A ChurchTools staffing role choice changed or was entered twice. Open a fresh review.");
    }
    if (!staffingRoleIdPattern.test(staffingRoleId)) {
      throw new ServiceTemplateReviewError("Choose an active staffing role from this location and open a fresh review.");
    }
    chosen.set(sourceStaffingRoleKey, staffingRoleId.toLowerCase());
  }
  const choices = sourceKeys.size ? await staffingRoleChoices(db, scope.departmentId, [...new Set(chosen.values())], lock) : [];
  const available = new Map(choices.map(role => [role.id, role]));
  const selected = new Map<string, TemplateStaffingRoleChoice>();
  for (const [key, id] of chosen) {
    const role = available.get(id);
    if (!role) throw new ServiceTemplateReviewError("Choose an active staffing role from this location and open a fresh review.");
    selected.set(key, role);
  }
  return { choices, selected };
}

export function resolveChurchToolsTemplateStaffingPositions(scope: Scope, slots: readonly TemplateStaffingSourceSlot[],
  selected: ReadonlyMap<string, TemplateStaffingRoleChoice>) {
  const positions: TemplateStaffingPosition[] = [];
  const sourceRoles: TemplateStaffingRoleReview[] = [];
  let unavailableRoleNames = false;
  let unavailableTeams = false;
  let requestedSlots = 0;
  for (const { sourceServiceId, sourceName, category, missingTeam, count } of slots) {
    if (!Number.isSafeInteger(count) || count <= 0) continue;
    requestedSlots += count;
    const sourceStaffingRoleKey = churchToolsTemplateStaffingRoleKey(scope, sourceServiceId);
    const role = selected.get(sourceStaffingRoleKey);
    if (!role && missingTeam) unavailableTeams = true;
    sourceRoles.push({
      sourceStaffingRoleKey, ...(category ? { sourceCategory: category } : {}), sourceName: Array.from(sourceName).slice(0, 160).join(""), count,
      staffingRoleId: role?.id ?? null, staffingRoleName: role?.name ?? null, staffingRoleCategory: role?.category ?? null,
    });
    if (!role && (!sourceName || sourceName.length > 80)) {
      unavailableRoleNames = true;
      continue;
    }
    if (requestedSlots > maxVolunteerSlots) continue;
    const position = {
      name: role?.name ?? sourceName,
      ...(role ? { staffingRoleId: role.id, ...(role.category ? { category: role.category } : {}) } : category ? { category } : {}),
    };
    positions.push(...Array.from({ length: count }, () => ({ ...position })));
  }
  return { positions, sourceRoles, unavailableRoleNames, unavailableTeams };
}
