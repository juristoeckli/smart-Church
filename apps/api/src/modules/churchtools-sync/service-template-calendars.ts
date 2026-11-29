import { createHash } from "node:crypto";
import type { PoolClient } from "pg";

type Db = Pick<PoolClient, "query">;
type Scope = { departmentId: string; instanceUrl: string };
type SharedCalendar = { id: string; name: string; scope: "community" | "group" };
export type TemplateCalendarMapping = { sourceCalendarKey: string; calendarId: string };
export class ServiceTemplateReviewError extends Error {}

export function churchToolsTemplateCalendarKey(scope: Scope, sourceCalendarId: string) {
  return createHash("sha256").update(JSON.stringify(["churchtools-template-calendar", scope.departmentId, scope.instanceUrl, sourceCalendarId])).digest("hex");
}

async function sharedCalendarChoices(db: Db, departmentId: string, selectedIds: string[], lock: boolean) {
  if (lock && !selectedIds.length) return [];
  const { isServerModuleEnabled } = await import("../module-sdk.js");
  if (!isServerModuleEnabled("church-calendar")) return [];
  const { rows: [site] } = await db.query<{ available: boolean }>(
    `SELECT 'church-calendar'=ANY(enabled_modules) AND to_regclass('public.church_calendar_calendars') IS NOT NULL AS available
      FROM departments WHERE id=$1 ${lock ? "FOR SHARE" : ""}`, [departmentId],
  );
  if (!site?.available) return [];
  // The ChurchTools template import route requires a site administrator for both phases.
  const { rows } = await db.query<SharedCalendar>(`
    SELECT calendar.id,calendar.name,calendar.scope FROM church_calendar_calendars calendar
    WHERE calendar.department_id=$1 AND calendar.archived_at IS NULL AND ($2::uuid[] IS NULL OR calendar.id=ANY($2))
      AND (calendar.scope='community' OR (calendar.scope='group' AND EXISTS (
        SELECT 1 FROM church_groups church_group
        WHERE church_group.id=calendar.group_id AND church_group.department_id=calendar.department_id
          AND COALESCE(to_jsonb(church_group)->>'status','active')='active'
        ${lock ? "FOR SHARE OF church_group" : ""}
      )))
    ORDER BY ${lock ? "calendar.id FOR SHARE OF calendar" : "calendar.sort_order,lower(calendar.name),calendar.id"}`,
    [departmentId, lock ? selectedIds : null],
  );
  return rows;
}

export async function reviewChurchToolsTemplateCalendars(db: Db, scope: Scope, sourceIds: readonly string[],
  mappings: readonly TemplateCalendarMapping[], lock: boolean) {
  const sourceKeys = new Set(sourceIds.map(id => churchToolsTemplateCalendarKey(scope, id)));
  const chosen = new Map<string, string>();
  for (const { sourceCalendarKey, calendarId } of mappings) {
    if (!sourceKeys.has(sourceCalendarKey) || chosen.has(sourceCalendarKey)) {
      throw new ServiceTemplateReviewError("A ChurchTools calendar choice changed or was entered twice. Open a fresh review.");
    }
    chosen.set(sourceCalendarKey, calendarId.toLowerCase());
  }
  const choices = sourceKeys.size ? await sharedCalendarChoices(db, scope.departmentId, [...new Set(chosen.values())], lock) : [];
  const available = new Map(choices.map(calendar => [calendar.id, calendar]));
  const selected = new Map<string, SharedCalendar>();
  for (const [key, id] of chosen) {
    const calendar = available.get(id);
    if (!calendar) throw new ServiceTemplateReviewError("Choose an active shared calendar from this location and open a fresh review.");
    selected.set(key, calendar);
  }
  return { choices, selected };
}
