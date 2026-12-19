import type { PoolClient } from "pg";
import { validStaffingCalendarTitleAddition } from "./event-staffing-calendar-title.js";

export const staffingRoleDescriptionLimit = 500;
export const staffingRoleSortOrderLimit = 10_000;

export function validStaffingRoleDescription(value: unknown) {
  return typeof value === "string" && Array.from(value).length <= staffingRoleDescriptionLimit
    && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value);
}

export function validStaffingRoleSortOrder(value: unknown) {
  return value === null || (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= staffingRoleSortOrderLimit);
}

export function validStaffingRoleDetailsSnapshot(row: Record<string, unknown>) {
  return validStaffingRoleDescription(row.description) && validStaffingRoleSortOrder(row.sort_order)
    && typeof row.calendar_title_addition === "string" && validStaffingCalendarTitleAddition(row.calendar_title_addition);
}

export async function readStaffingRoleDescriptions(db: Pick<PoolClient, "query">, departmentId: string) {
  const { rows } = await db.query<{ id: string; category: string; description: string; sort_order: number | null; only_assign_from_groups: boolean; volunteer_swap_allowed: boolean }>(
    "SELECT id,category,description,sort_order,only_assign_from_groups,volunteer_swap_allowed FROM service_staffing_roles WHERE department_id=$1 AND (description<>'' OR sort_order IS NOT NULL OR only_assign_from_groups OR NOT volunteer_swap_allowed)",
    [departmentId],
  );
  return new Map(rows.map(row => [row.id, row]));
}
