import type { FastifyInstance, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import { addDays, calendarOccurrenceExists, cleanLocalDateTime, localDateTime, wallDate, type Recurrence } from "../../calendar-occurrences.js";
import { appointmentWallTime, canonicalTimeZone } from "../../calendar-time.js";
import { applyScheduledEventChat } from "../chat/event-chat.js";
import { isServerModuleEnabled, type ModuleServerContext } from "../module-sdk.js";

import { calendarOwningGroupVisibleSql } from "./appointment-audience.js";

type Settings = { calendarIds: string[]; activateDaysBefore: number; deactivateDaysAfter: number };
type Candidate = {
  event_id: string; original_start: string; starts_at: string; recurrence: Recurrence | null;
  override_start: string | null; extra: boolean; time_zone: string | null;
};
const emptySettings: Settings = { calendarIds: [], activateDaysBefore: 0, deactivateDaysAfter: 0 };
const daysSchema = { type: "integer", minimum: 0, maximum: 365 } as const;
const settingsSchema = {
  type: "object", additionalProperties: false, required: ["calendarIds", "activateDaysBefore", "deactivateDaysAfter"],
  properties: { calendarIds: { type: "array", maxItems: 100, uniqueItems: true, items: { type: "string", format: "uuid" } },
    activateDaysBefore: daysSchema, deactivateDaysAfter: daysSchema },
} as const;
const path = "/api/modules/church-calendar/event-chat-settings";
const settingsColumns = 'calendar_ids AS "calendarIds",activate_days_before AS "activateDaysBefore",deactivate_days_after AS "deactivateDaysAfter"';
const wallFormat = `'YYYY-MM-DD"T"HH24:MI:SS'`;

async function chatAvailable(db: Pick<PoolClient, "query">, departmentId: string) {
  if (!isServerModuleEnabled("chat")) return false;
  const { rows: [row] } = await db.query<{ available: boolean }>(`
    SELECT 'chat'=ANY(enabled_modules) AND 'church-calendar'=ANY(enabled_modules)
      AND to_regclass('public.module_chat_event_links') IS NOT NULL AS available
    FROM departments WHERE id=$1`, [departmentId]);
  return row?.available === true;
}

export function registerCalendarEventChatSchedule(
  app: FastifyInstance, context: ModuleServerContext, canManage: (request: FastifyRequest) => boolean,
) {
  app.get(path, async (request, reply) => {
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    if (!canManage(request)) return reply.code(403).send({ error: "Calendar and event management access is required." });
    if (!context.pool || !context.isDatabaseReady()) return reply.code(503).send({ error: "Church Calendar is unavailable." });
    reply.header("Cache-Control", "private, no-store");
    if (!await chatAvailable(context.pool, departmentId)) return reply.code(409).send({ error: "Chat is unavailable at this location." });
    const { rows } = await context.pool.query<Settings>(`SELECT ${settingsColumns}
      FROM church_calendar_event_chat_settings WHERE department_id=$1`, [departmentId]);
    const settings = rows[0];
    if (!settings?.calendarIds.length) return settings ?? emptySettings;
    const { rows: calendars } = await context.pool.query<{ id: string }>(`SELECT calendar.id FROM church_calendar_calendars calendar
      WHERE calendar.department_id=$1 AND calendar.id=ANY($2::uuid[]) AND ${calendarOwningGroupVisibleSql("$3")}`,
    [departmentId, settings.calendarIds, request.authenticatedUser!.id]);
    const visible = new Set(calendars.map(calendar => calendar.id));
    return { ...settings, calendarIds: settings.calendarIds.filter(id => visible.has(id)) };
  });

  app.put<{ Body: Settings }>(path, { schema: { body: settingsSchema } }, async (request, reply) => {
    if (!context.validateMutation(request, reply)) return reply;
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    if (!canManage(request)) return reply.code(403).send({ error: "Calendar and event management access is required." });
    if (!context.pool || !context.isDatabaseReady()) return reply.code(503).send({ error: "Church Calendar is unavailable." });
    const calendarIds = [...new Set(request.body.calendarIds.map(id => id.toLowerCase()))];
    const settings = { ...request.body, calendarIds };
    const client = await context.pool.connect();
    try {
      await client.query("BEGIN");
      const stop = async (status: number, error: string) => {
        await client.query("ROLLBACK");
        return reply.code(status).send({ error });
      };
      if (!await context.lockDepartmentForWrite(client, departmentId)) return await stop(423, "This location is read-only.");
      if (!await chatAvailable(client, departmentId)) return await stop(409, "Chat is unavailable at this location.");
      const actor = request.authenticatedUser!.id;
      if (!await authorizedManager(client, departmentId, actor)) return await stop(403, "Calendar and event management access is required.");
      const calendars = await client.query(`SELECT id FROM church_calendar_calendars calendar
        WHERE department_id=$1 AND id=ANY($2::uuid[]) AND scope IN ('community','group') AND archived_at IS NULL
          AND ${calendarOwningGroupVisibleSql("$3")} FOR SHARE`, [departmentId, calendarIds, actor]);
      if (calendars.rowCount !== calendarIds.length) return await stop(400, "Choose active shared calendars from this location.");
      await client.query(`
        INSERT INTO church_calendar_event_chat_settings(department_id,calendar_ids,activate_days_before,deactivate_days_after,updated_by)
        VALUES($1,$2,$3,$4,$5) ON CONFLICT(department_id) DO UPDATE SET calendar_ids=EXCLUDED.calendar_ids,
          activate_days_before=EXCLUDED.activate_days_before,deactivate_days_after=EXCLUDED.deactivate_days_after,updated_by=EXCLUDED.updated_by`,
      [departmentId, calendarIds, settings.activateDaysBefore, settings.deactivateDaysAfter, actor]);
      await client.query("COMMIT");
      return reply.header("Cache-Control", "private, no-store").send(settings);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  });
}

async function authorizedManager(client: PoolClient, departmentId: string, actorId: string | null) {
  if (!actorId) return false;
  const { rowCount } = await client.query(`
    SELECT 1 FROM department_memberships membership JOIN app_users actor ON actor.id=membership.user_id
     WHERE membership.department_id=$1 AND membership.user_id=$2 AND actor.is_enabled AND NOT actor.is_service_user
       AND (membership.role='site_admin' OR 'events_manage'=ANY(membership.permissions))
     FOR SHARE OF membership,actor`, [departmentId, actorId]);
  return rowCount === 1;
}

export function activeCalendarOccurrence(row: Candidate, locationZone: string, now: number, settings: Settings) {
  if (!row.extra && !calendarOccurrenceExists(row, row.original_start)) return false;
  const zone = canonicalTimeZone(row.time_zone ?? locationZone) ?? "UTC";
  const today = appointmentWallTime(now, zone).slice(0, 10);
  const day = wallDate((cleanLocalDateTime(row.override_start) ?? row.original_start).slice(0, 10) + "T00:00:00");
  return today >= localDateTime(addDays(day, -settings.activateDaysBefore)).slice(0, 10)
    && today <= localDateTime(addDays(day, settings.deactivateDaysAfter)).slice(0, 10);
}

async function activeEventIds(client: PoolClient, departmentId: string, settings: Settings, locationZone: string, now: number, actor: string) {
  if (!settings.calendarIds.length) return new Set<string>();
  // Candidate identity follows Calendar's reverse links. The effective exception can remove or replace the inherited link.
  const { rows } = await client.query<Candidate>(`
    WITH selected AS (
      SELECT appointment.* FROM church_calendar_appointments appointment
      JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id AND calendar.department_id=appointment.department_id
      WHERE appointment.department_id=$1 AND calendar.id=ANY($2::uuid[]) AND calendar.scope IN ('community','group')
        AND appointment.archived_at IS NULL AND calendar.archived_at IS NULL AND ${calendarOwningGroupVisibleSql("$5")}
    ), candidates AS (
      SELECT id AS appointment_id,starts_at AS occurrence_start FROM selected WHERE linked_event_id IS NOT NULL
      UNION SELECT generation.appointment_id,generation.occurrence_start FROM church_calendar_event_generations generation
        JOIN selected ON selected.id=generation.appointment_id WHERE generation.department_id=$1
      UNION SELECT exception.appointment_id,exception.original_start FROM church_calendar_appointment_exceptions exception
        JOIN selected ON selected.id=exception.appointment_id WHERE exception.overrides ? 'linkedEventId'
    )
    SELECT event.id AS event_id,to_char(candidate.occurrence_start,${wallFormat}) AS original_start,
      to_char(appointment.starts_at,${wallFormat}) AS starts_at,appointment.recurrence,
      exception.overrides->>'startsAt' AS override_start,extra.starts_at IS NOT NULL AS extra,appointment.time_zone
    FROM candidates candidate JOIN selected appointment ON appointment.id=candidate.appointment_id
    LEFT JOIN church_calendar_appointment_exceptions exception
      ON exception.appointment_id=appointment.id AND exception.original_start=candidate.occurrence_start
    LEFT JOIN church_calendar_extra_dates extra ON extra.appointment_id=appointment.id AND extra.starts_at=candidate.occurrence_start
    JOIN service_events event ON event.department_id=$1 AND event.id::text=lower(CASE WHEN exception.overrides ? 'linkedEventId'
      THEN exception.overrides->>'linkedEventId' ELSE appointment.linked_event_id::text END)
    WHERE NOT COALESCE(exception.cancelled,false) AND event.cancelled_at IS NULL AND event.source_system IS NULL
      AND COALESCE(exception.overrides->>'startsAt',to_char(candidate.occurrence_start,${wallFormat})) >= $3
      AND COALESCE(exception.overrides->>'startsAt',to_char(candidate.occurrence_start,${wallFormat})) < $4`,
  [departmentId, settings.calendarIds,
    localDateTime(addDays(new Date(now), -settings.deactivateDaysAfter - 2)).slice(0, 10),
    localDateTime(addDays(new Date(now), settings.activateDaysBefore + 3)).slice(0, 10), actor]);
  return new Set(rows.filter(row => activeCalendarOccurrence(row, locationZone, now, settings)).map(row => row.event_id));
}

export async function runCalendarEventChatSchedule(context: ModuleServerContext, now: number, onError: (error: unknown) => void) {
  if (!context.pool || !context.isDatabaseReady() || !context.activation.isEnabled() || !isServerModuleEnabled("chat")) return;
  const { rows: locations } = await context.pool.query<{ department_id: string }>(`
    SELECT settings.department_id FROM church_calendar_event_chat_settings settings
    JOIN departments site ON site.id=settings.department_id
    WHERE 'church-calendar'=ANY(site.enabled_modules) AND 'chat'=ANY(site.enabled_modules) ORDER BY settings.department_id`);
  for (const { department_id: departmentId } of locations) {
    const client = await context.pool.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId) || !await chatAvailable(client, departmentId)) {
        await client.query("ROLLBACK");
        continue;
      }
      const { rows: [settings] } = await client.query<Settings & { actor: string | null; zone: string }>(`
        SELECT ${settingsColumns},settings.updated_by AS actor,site.time_zone AS zone
        FROM church_calendar_event_chat_settings settings JOIN departments site ON site.id=settings.department_id
        WHERE settings.department_id=$1 FOR UPDATE OF settings`, [departmentId]);
      if (!settings) {
        await client.query("ROLLBACK");
        continue;
      }
      const canActivate = await authorizedManager(client, departmentId, settings.actor);
      const desired = canActivate && settings.actor ? await activeEventIds(client, departmentId, settings, settings.zone, now, settings.actor) : new Set<string>();
      const { rows: active } = await client.query<{ event_id: string }>(`SELECT event_id FROM module_chat_event_links
        WHERE department_id=$1 AND managed_by_schedule AND active`, [departmentId]);
      const existing = new Set(active.map(row => row.event_id));
      const changes = [...new Set([...existing, ...desired])].filter(id => existing.has(id) !== desired.has(id)).sort();
      let changed = false;
      for (const id of changes) {
        changed = await applyScheduledEventChat(client, departmentId, id, settings.actor ?? "", desired.has(id)) || changed;
      }
      await client.query("COMMIT");
      if (changed) context.realtime.publish("module:chat:changed", departmentId);
    } catch (error) {
      await client.query("ROLLBACK");
      onError(error);
    } finally { client.release(); }
  }
}

export function startCalendarEventChatSchedule(app: FastifyInstance, context: ModuleServerContext) {
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> | undefined;
  const onError = (err: unknown) => app.log.error({ err }, "Calendar could not reconcile scheduled event chat.");
  app.addHook("onReady", async () => {
    const tick = () => {
      if (running) return;
      running = runCalendarEventChatSchedule(context, Date.now(), onError).catch(onError).finally(() => { running = undefined; });
    };
    tick();
    timer = setInterval(tick, 60_000);
    timer.unref();
  });
  app.addHook("onClose", async () => { clearInterval(timer); await running; });
}
