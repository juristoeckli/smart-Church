import type { FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import { isServerModuleEnabled } from "./modules/module-sdk.js";

export const servicePlanTemplateRevisionSql = "encode(sha256(convert_to(id::text || ':' || xmin::text || ':' || extract(epoch FROM updated_at)::text,'UTF8')),'hex') AS revision";

type Database = Pick<PoolClient, "query">;
type TemplateCalendar = { id: string; name: string };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function validTemplateSermonSeries(value: unknown): value is string {
  return typeof value === "string" && !value.includes("\0") && Array.from(value).length <= 160;
}

export function validTemplateMetadataSnapshot(row: Record<string, unknown>) {
  return (row.calendar_id === null || (typeof row.calendar_id === "string" && uuid.test(row.calendar_id)))
    && validTemplateSermonSeries(row.sermon_series) && row.sermon_series.trim() === row.sermon_series;
}

export async function listAgendaTemplateCalendars(db: Database, departmentId: string, request: FastifyRequest,
  calendarId?: string, lock = false): Promise<TemplateCalendar[]> {
  if (!isServerModuleEnabled("church-calendar")) return [];
  const { rows: [site] } = await db.query<{ available: boolean }>(
    `SELECT 'church-calendar'=ANY(enabled_modules) AND to_regclass('public.church_calendar_calendars') IS NOT NULL AS available
       FROM departments WHERE id=$1`, [departmentId],
  );
  if (!site?.available) return [];
  const permissions = request.activeDepartmentPermissions ?? [];
  const privileged = request.activeDepartmentRole === "site_admin" || permissions.includes("events_manage")
    || permissions.includes("groups_manage") || (request.activeDepartmentModulePermissions?.["church-calendar"] ?? []).includes("manage");
  const { rows } = await db.query<TemplateCalendar>(`
    SELECT calendar.id,calendar.name FROM church_calendar_calendars calendar
     WHERE calendar.department_id=$1 AND calendar.archived_at IS NULL AND ($4::uuid IS NULL OR calendar.id=$4)
       AND (calendar.scope='community' OR (calendar.scope='group' AND EXISTS (
         SELECT 1 FROM church_groups church_group
          WHERE church_group.id=calendar.group_id AND church_group.department_id=calendar.department_id AND church_group.status='active'
       ) AND ($3::boolean OR EXISTS (
         SELECT 1 FROM department_memberships membership JOIN group_members member ON member.contact_id=membership.contact_id
          WHERE membership.user_id=$2 AND membership.department_id=$1 AND member.group_id=calendar.group_id AND member.status='active'
       ))))
     ORDER BY calendar.sort_order,lower(calendar.name),calendar.id` + (lock ? " FOR SHARE OF calendar" : ""),
    [departmentId, request.authenticatedUser?.id ?? null, privileged, calendarId ?? null],
  );
  return rows;
}
