import { createHash, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { readWorshipAgendaSongAccess, sanitizeWorshipAgendaSongs } from "./worship-agenda-song-access.js";
import { isZeroDurationSong, timedRunSheet, type LiveRunSheetAction, type LiveRunSheetStatus, type ServicePlanItem } from "@smart-church/contracts";
import { canonicalTimeZone, resolveAppointmentWallTime } from "./calendar-time.js";
import { hasLocationPermission } from "./location-grants.js";

type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
  now?: () => number;
};
type StoredState = {
  revision: string;
  planHash: string;
  active: { mode: "running" | "paused"; index: number; remainingMs: number | null; startedAt: number; itemStartedAt?: number } | null;
};
type EventRow = {
  time_plan: ServicePlanItem[] | null;
  live_run_sheet: StoredState | null;
  source_system: string | null;
  cancelled_at: Date | null;
  event_date: string;
  start_time: string;
  end_time: string | null;
  is_all_day: boolean;
  time_zone: string;
  can_control: boolean;
  shared_agenda_source_id: string | null;
  agenda_locked: boolean;
};
type Params = { id: string };
type Command = { action: LiveRunSheetAction; expectedRevision: string | null };
const path = "/api/events/:id/live-run-sheet";
const maxDurationMs = 86_400_000;
const params = { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } as const;
const body = { type: "object", additionalProperties: false, required: ["action", "expectedRevision"], properties: {
  action: { type: "string", enum: ["start", "previous", "next", "pause", "resume", "stop"] },
  expectedRevision: { anyOf: [{ type: "string", format: "uuid" }, { type: "null" }] },
} } as const;
const eventQuery = `SELECT event.time_plan, event.live_run_sheet, event.source_system, event.cancelled_at,
  event.shared_agenda_source_id,
  CASE WHEN event.shared_agenda_source_id IS NULL THEN event.agenda_locked
    ELSE COALESCE(owner.agenda_locked AND owner.shared_agenda_source_id IS NULL
      AND owner.source_system IS NULL AND owner.cancelled_at IS NULL, false) END AS agenda_locked,
  event.event_date::text, to_char(event.start_time, 'HH24:MI') AS start_time,
  to_char(event.end_time, 'HH24:MI') AS end_time, event.is_all_day, department.time_zone,
  ($4::boolean OR EXISTS (
    SELECT 1
      FROM department_memberships membership
      JOIN app_users actor ON actor.id=membership.user_id AND actor.is_enabled AND NOT actor.is_service_user
      JOIN contacts person ON person.id=membership.contact_id
        AND person.department_id=membership.department_id AND person.archived_at IS NULL
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(event.positions)='array' THEN event.positions ELSE '[]'::jsonb END)
        WITH ORDINALITY AS slot(position,ordinal)
      JOIN service_staffing_roles role ON role.department_id=event.department_id
        AND role.id::text=lower(slot.position->>'staffingRoleId') AND role.archived_at IS NULL AND role.live_run_sheet_allowed
      LEFT JOIN event_position_responses response ON response.event_id=event.id
        AND response.position_index=slot.ordinal-1 AND response.contact_id=person.id
      WHERE membership.department_id=event.department_id AND membership.user_id=$3
        AND person.id::text=lower(slot.position->>'contactId')
        AND COALESCE(response.status,slot.position->>'sourceResponseStatus','pending')<>'declined'
  )) AS can_control
  FROM service_events event JOIN departments department ON department.id=event.department_id
  LEFT JOIN service_events owner ON owner.department_id=event.department_id AND owner.id=event.shared_agenda_source_id
  WHERE event.department_id=$1 AND event.id=$2`;

function agenda(row: EventRow) {
  const plan = !row.source_system && !row.cancelled_at && Array.isArray(row.time_plan) && row.time_plan.length <= 100
    ? row.time_plan : [];
  const planHash = createHash("sha256").update(JSON.stringify(plan)).digest("hex");
  // Existing live sessions can predate stable agenda item IDs.
  const previousPlanHash = () => createHash("sha256").update(JSON.stringify(plan.map(({ agendaItemId: _id, ...item }) => item))).digest("hex");
  const saved = row.live_run_sheet;
  const active = saved?.active;
  const state = saved && (saved.planHash === planHash || saved.planHash === previousPlanHash()) && typeof saved.revision === "string" && (!active
    || ((active.mode === "running" || active.mode === "paused") && Number.isInteger(active.index)
    && Boolean(plan[active.index]) && !plan[active.index].isSectionHeading && Number.isFinite(active.startedAt)
    && (active.itemStartedAt === undefined || Number.isFinite(active.itemStartedAt))
    && (active.remainingMs === null || (Number.isFinite(active.remainingMs) && Math.abs(active.remainingMs) <= maxDurationMs))))
    ? saved : null;
  return { plan, planHash, state };
}

type LiveSegment = { start: number; anchor: number; end: number };

function liveSegments(plan: ServicePlanItem[]): LiveSegment[] {
  const segments: LiveSegment[] = [];
  for (const [index, item] of plan.entries()) {
    if (item.isSectionHeading || isZeroDurationSong(item)) continue;
    const previous = segments.at(-1);
    if (previous) previous.end = index;
    segments.push({ start: previous ? index : 0, anchor: index, end: plan.length });
  }
  // An all-zero-song agenda still has one untimed live segment.
  const firstContent = plan.findIndex(item => !item.isSectionHeading);
  if (firstContent >= 0 && !segments.length) segments.push({ start: 0, anchor: firstContent, end: plan.length });
  return segments;
}

function segmentPosition(segments: LiveSegment[], itemIndex: number) {
  return segments.findIndex(segment => itemIndex >= segment.start && itemIndex < segment.end);
}

function remainingTime(active: NonNullable<StoredState["active"]>, now: number) {
  if (active.remainingMs === null) return null;
  const elapsed = active.mode === "running" ? Math.max(0, now - active.startedAt) : 0;
  return Math.max(-maxDurationMs, active.remainingMs - elapsed);
}

function scheduleOffset(row: EventRow, plan: ServicePlanItem[], active: NonNullable<StoredState["active"]>) {
  if (active.itemStartedAt === undefined) return null;
  const scheduled = timedRunSheet({ timePlan: plan, startTime: row.start_time, endTime: row.end_time ?? undefined, isAllDay: row.is_all_day })
    .find(entry => entry.item === plan[active.index]);
  if (!scheduled) return null;
  const day = Date.parse(row.event_date + "T00:00:00Z");
  if (!Number.isFinite(day)) return null;
  const wallClock = new Date(day + scheduled.start * 60_000).toISOString().slice(0, 19);
  const zone = canonicalTimeZone(row.time_zone) ?? "UTC";
  const plannedStart = resolveAppointmentWallTime(wallClock, zone);
  return plannedStart ? active.itemStartedAt - plannedStart.instant : null;
}

function canControlAgenda(row: EventRow, canManage: boolean, active: StoredState["active"]) {
  // An existing session can be finished by a manager if its agenda is reopened.
  return row.agenda_locked || (canManage && Boolean(active));
}

function status(row: EventRow, plan: ServicePlanItem[], segments: LiveSegment[], state: StoredState | null, now: number, canManage: boolean): LiveRunSheetStatus {
  const active = state?.active ?? null;
  const eligible = row.can_control && segments.length > 0;
  const canControl = eligible && canControlAgenda(row, canManage, active);
  const position = active ? segmentPosition(segments, active.index) : -1;
  const segment = segments[position];
  const next = segments[position + 1];
  function cues(group?: LiveSegment) {
    if (!group) return [];
    return plan.slice(group.start, group.end).flatMap((item, offset) => {
      const index = group.start + offset;
      if (index === group.anchor || item.isSectionHeading) return [];
      return [item.songRestricted ? { title: item.title } : { title: item.title, index, agendaItemId: item.agendaItemId }];
    });
  }
  const songCues = cues(segment);
  const nextSongCues = cues(next);
  return { revision: state?.revision ?? null, canControl, requiresFinalization: eligible && !canControl, active: active && segment ? {
    mode: active.mode, index: segment.anchor, title: plan[segment.anchor].title,
    ...(songCues.length ? { includedSongs: songCues.map(song => song.title), songCues } : {}),
    ...(nextSongCues.length ? { nextSongCues } : {}),
    previous: position > 0, nextTitle: next ? plan[next.anchor].title : null,
    agendaItemId: plan[segment.anchor].agendaItemId,
    ...(next ? { nextIndex: next.anchor, nextAgendaItemId: plan[next.anchor].agendaItemId } : {}),
    remainingMs: remainingTime(active, now),
    scheduleOffsetMs: active.index === segment.anchor ? scheduleOffset(row, plan, active) : null,
  } : null };
}

function startItem(plan: ServicePlanItem[], index: number, now: number): NonNullable<StoredState["active"]> {
  const minutes = plan[index].durationMinutes;
  return { mode: "running", index, startedAt: now, itemStartedAt: now,
    remainingMs: typeof minutes === "number" && Number.isInteger(minutes) && minutes > 0 && minutes <= 1440 ? minutes * 60_000 : null };
}

function transition(plan: ServicePlanItem[], segments: LiveSegment[], active: StoredState["active"], action: LiveRunSheetAction, now: number) {
  if (!segments.length) return undefined;
  if (action === "start") return active ? undefined : startItem(plan, segments[0].anchor, now);
  if (!active) return undefined;
  if (action === "stop") return null;
  if (action === "pause" && active.mode === "running") {
    return { ...active, mode: "paused" as const, remainingMs: remainingTime(active, now) };
  }
  if (action === "resume" && active.mode === "paused") return { ...active, mode: "running" as const, startedAt: now };
  if (action === "previous" || action === "next") {
    const position = segmentPosition(segments, active.index);
    const segment = segments[position + (action === "previous" ? -1 : 1)];
    if (!segment) return undefined;
    return { ...startItem(plan, segment.anchor, now), mode: active.mode };
  }
  return undefined;
}

export function registerLiveRunSheetRoutes(app: FastifyInstance, { pool, available, resolveScope, validateMutation, lockDepartmentForWrite, now = Date.now }: Dependencies) {
  async function scope(request: FastifyRequest, reply: FastifyReply) {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !available()) {
      reply.code(503).send({ error: "The live run sheet is unavailable." });
      return null;
    }
    return resolveScope(request, reply);
  }

  function eventParams(request: FastifyRequest<{ Params: Params }>, departmentId: string): [string, string, string | null, boolean] {
    return [departmentId, request.params.id, request.authenticatedUser?.id ?? null,
      hasLocationPermission(request.activeDepartmentRole, request.activeDepartmentPermissions, "events_manage")];
  }

  app.get<{ Params: Params }>(path, { schema: { params } }, async (request, reply) => {
    const departmentId = await scope(request, reply);
    if (!departmentId) return reply;
    const values = eventParams(request, departmentId);
    const { rows: [row] } = await pool!.query<EventRow>(eventQuery, values);
    if (!row) return reply.code(404).send({ error: "Event not found." });
    const { plan, state } = agenda(row);
    const access = await readWorshipAgendaSongAccess(pool!, departmentId, request.authenticatedUser!.id, [plan]);
    return status(row, sanitizeWorshipAgendaSongs(plan, access, request.params.id), liveSegments(plan), state, now(), values[3]);
  });

  app.put<{ Params: Params; Body: Command }>(path, { schema: { params, body } }, async (request, reply) => {
    const departmentId = await scope(request, reply);
    if (!departmentId || !validateMutation(request, reply)) return reply;
    const client = await pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const values = eventParams(request, departmentId);
      const { rows: [link] } = await client.query<Pick<EventRow, "shared_agenda_source_id">>(
        "SELECT shared_agenda_source_id FROM service_events WHERE department_id=$1 AND id=$2",
        [departmentId, request.params.id],
      );
      // Match agenda writes by locking the owner before the linked event.
      if (link?.shared_agenda_source_id) {
        await client.query("SELECT id FROM service_events WHERE department_id=$1 AND id=$2 FOR SHARE",
          [departmentId, link.shared_agenda_source_id]);
      }
      const { rows: [row] } = await client.query<EventRow>(eventQuery + " FOR UPDATE OF event", values);
      if (!row) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "Event not found." });
      }
      if (!row.can_control) {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "You do not have permission to control this live run sheet." });
      }
      if (row.shared_agenda_source_id !== link?.shared_agenda_source_id) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "The shared agenda changed. Reload the event and try again." });
      }
      const { plan, planHash, state } = agenda(row);
      if (plan.length > 0 && !canControlAgenda(row, values[3], state?.active ?? null)) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "Finalize the agenda before controlling the live run sheet." });
      }
      const timestamp = now();
      const segments = liveSegments(plan);
      const active = transition(plan, segments, state?.active ?? null, request.body.action, timestamp);
      if (row.cancelled_at || row.source_system || active === undefined
        || request.body.expectedRevision !== (state?.revision ?? null)) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "Live run-sheet controls changed or are unavailable. The view will refresh." });
      }
      const next: StoredState = { revision: randomUUID(), planHash, active };
      await client.query("UPDATE service_events SET live_run_sheet=$3::jsonb WHERE department_id=$1 AND id=$2",
        [departmentId, request.params.id, JSON.stringify(next)]);
      const access = await readWorshipAgendaSongAccess(client, departmentId, request.authenticatedUser!.id, [plan]);
      await client.query("COMMIT");
      return status(row, sanitizeWorshipAgendaSongs(plan, access, request.params.id), segments, next, timestamp, values[3]);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });
}
