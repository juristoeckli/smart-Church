import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { scheduleServicePlan, servicePlanHeadingDurations, type ServicePlanItem } from "@smart-church/contracts";
import { prepareWorshipAgendaWrite, readWorshipAgendaSongAccess, sanitizeWorshipAgendaSongs } from "./worship-agenda-song-access.js";

type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
};
type AgendaEvent = { source_system: string | null; cancelled_at: Date | null; recurrence_id: string | null;
  event_date: string; is_all_day: boolean; shared_agenda_source_id: string | null; agenda_locked: boolean; items: number; time_plan: ServicePlanItem[] };
type Params = { id: string };
type Body = { sourceId: string | null; expectedSourceId: string | null };
const path = "/api/events/:id/shared-agenda";
type VisibilityParams = { id: string; itemId: string };
type VisibilityBody = { expectedSourceId: string; hidden: boolean };
type VisibilityRow = { sourceId: string; sourcePlan: ServicePlanItem[]; hiddenIds: string[]; locked: boolean; startTime: string; allDay: boolean };
const visibilityPath = path + "/visibility";
const visibilityQuery = `SELECT source.id AS "sourceId",source.time_plan AS "sourcePlan",target.shared_agenda_hidden_item_ids AS "hiddenIds",source.agenda_locked AS locked,to_char(target.start_time,'HH24:MI') AS "startTime",target.is_all_day AS "allDay"
  FROM service_events target JOIN service_events source
    ON source.id=target.shared_agenda_source_id AND source.department_id=target.department_id
  WHERE target.department_id=$1 AND target.id=$2 AND target.cancelled_at IS NULL AND source.cancelled_at IS NULL`;
function visibilityData(row: VisibilityRow) {
  const hiddenIds = new Set(row.hiddenIds);
  const visible = row.sourcePlan.filter(item => !item.agendaItemId || !hiddenIds.has(item.agendaItemId));
  const schedule = scheduleServicePlan(visible.map(({ sourceOffsetMinutes: _sourceOffset, ...item }) => item), row.allDay ? undefined : row.startTime);
  const timings = new Map(visible.map((item, index) => [item.agendaItemId, schedule?.[index]]));
  const durations = servicePlanHeadingDurations(visible);
  const headings = new Map(visible.map((item, index) => [item.agendaItemId, durations.get(index)]));
  return { sourceId: row.sourceId, locked: row.locked, items: row.sourcePlan.flatMap(({ agendaItemId, title, startTime, timing, isSectionHeading }) => {
    if (!agendaItemId) return [];
    const computed = isSectionHeading ? undefined : timings.get(agendaItemId);
    const headingDuration = headings.get(agendaItemId);
    return [{
      id: agendaItemId, title, hidden: hiddenIds.has(agendaItemId),
      startTime: computed?.startTime ?? (timing ? undefined : startTime),
      ...(computed?.dayOffset ? { dayOffset: computed.dayOffset } : {}),
      ...(headingDuration === undefined ? {} : { headingDuration }),
    }];
  }) };
}
const uuid = { type: "string", format: "uuid" } as const;
const optionalId = { anyOf: [uuid, { type: "null" }] } as const;
const schema = { params: { type: "object", required: ["id"], properties: { id: uuid } },
  body: { type: "object", additionalProperties: false, required: ["sourceId", "expectedSourceId"],
    properties: { sourceId: optionalId, expectedSourceId: optionalId } } } as const;

function canShare(event?: AgendaEvent) {
  return event && !event.source_system && !event.cancelled_at && !event.recurrence_id;
}

export function registerSharedEventAgenda(app: FastifyInstance, {
  pool, available, resolveScope, validateMutation, lockDepartmentForWrite,
}: Dependencies) {
  app.get<{ Params: Params }>(visibilityPath, { schema: { params: schema.params } }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !available()) return reply.code(503).send({ error: "Shared agendas are unavailable." });
    const departmentId = await resolveScope(request, reply);
    if (!departmentId) return reply;
    const { rows: [row] } = await pool.query<VisibilityRow>(visibilityQuery, [departmentId, request.params.id]);
    if (!row) return reply.code(404).send({ error: "This event has no linked agenda." });
    const access = await readWorshipAgendaSongAccess(pool, departmentId, request.authenticatedUser!.id, [row.sourcePlan]);
    return visibilityData({ ...row, sourcePlan: sanitizeWorshipAgendaSongs(row.sourcePlan, access, row.sourceId) });
  });

  app.put<{ Params: VisibilityParams; Body: VisibilityBody }>(visibilityPath + "/:itemId", { schema: {
    params: { type: "object", required: ["id", "itemId"], properties: { id: uuid, itemId: uuid } },
    body: { type: "object", additionalProperties: false, required: ["expectedSourceId", "hidden"],
      properties: { expectedSourceId: uuid, hidden: { type: "boolean" } } },
  } }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !available()) return reply.code(503).send({ error: "Shared agendas are unavailable." });
    const departmentId = await resolveScope(request, reply);
    if (!departmentId || !validateMutation(request, reply)) return reply;
    const id = request.params.id.toLowerCase();
    const itemId = request.params.itemId.toLowerCase();
    const expectedSourceId = request.body.expectedSourceId.toLowerCase();
    const { hidden } = request.body;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (!await lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      await client.query("SELECT id FROM service_events WHERE department_id=$1 AND id=$2 FOR UPDATE", [departmentId, expectedSourceId]);
      const { rows: [row] } = await client.query<VisibilityRow>(visibilityQuery + " AND source.id=$3 FOR UPDATE OF target",
        [departmentId, id, expectedSourceId]);
      if (!row || !row.sourcePlan.some((item) => item.agendaItemId === itemId)) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "The shared agenda changed. Reload the event and try again." });
      }
      if (row.locked) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "Unlock the shared run sheet before changing item visibility.", locked: true });
      }
      const ids = new Set(row.hiddenIds);
      if (hidden) ids.add(itemId);
      else ids.delete(itemId);
      const hiddenIds = [...ids];
      const { rows: [updated] } = await client.query<{ timePlan: ServicePlanItem[] }>(`UPDATE service_events target SET shared_agenda_hidden_item_ids=$4::uuid[],
        time_plan=shared_event_agenda_plan(source.time_plan,
          (extract(epoch FROM (target.start_time - source.start_time))/60)::integer, $4::uuid[])
        FROM service_events source WHERE target.department_id=$1 AND target.id=$2 AND source.department_id=$1 AND source.id=$3
        RETURNING target.time_plan AS "timePlan"`,
      [departmentId, id, expectedSourceId, hiddenIds]);
      const access = await readWorshipAgendaSongAccess(client, departmentId, request.authenticatedUser!.id, [row.sourcePlan, updated.timePlan]);
      await client.query("COMMIT");
      return { ...visibilityData({ ...row, hiddenIds, sourcePlan: sanitizeWorshipAgendaSongs(row.sourcePlan, access, row.sourceId) }),
        timePlan: sanitizeWorshipAgendaSongs(updated.timePlan, access, id) };
    } catch (error) {
      await client.query("ROLLBACK");
      if ((error as { code?: string }).code === "40P01") return reply.code(409).send({ error: "The agendas changed concurrently. Try again." });
      throw error;
    } finally {
      client.release();
    }
  });

  app.put<{ Params: Params; Body: Body }>(path, { schema }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !available()) return reply.code(503).send({ error: "Shared agendas are unavailable." });
    const departmentId = await resolveScope(request, reply);
    if (!departmentId || !validateMutation(request, reply)) return reply;
    const sourceId = request.body.sourceId?.toLowerCase() ?? null;
    const expectedSourceId = request.body.expectedSourceId?.toLowerCase() ?? null;
    const targetId = request.params.id.toLowerCase();
    if (sourceId === targetId) return reply.code(400).send({ error: "Choose a different event as the agenda source." });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (!await lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const readEvent = async (id: string) => (await client.query<AgendaEvent>(
        "SELECT source_system,cancelled_at,recurrence_id,event_date::text,is_all_day,shared_agenda_source_id,agenda_locked," +
        "jsonb_array_length(time_plan) AS items,time_plan FROM service_events WHERE department_id=$1 AND id=$2 FOR UPDATE",
        [departmentId, id],
      )).rows[0];
      // Take the source lock before the target, matching propagation order.
      const source = sourceId ? await readEvent(sourceId) : undefined;
      if (sourceId && (!source || !canShare(source) || source.shared_agenda_source_id || !source.items || source.items > 100)) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "The agenda source is unavailable for linking." });
      }
      const target = await readEvent(targetId);
      if (!target) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "Event not found." });
      }
      if (!canShare(target) || expectedSourceId !== target.shared_agenda_source_id
        || (source && (source.event_date !== target.event_date || source.is_all_day !== target.is_all_day))) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "Choose active events of the same schedule type and date, then try again." });
      }
      if (sourceId && target.agenda_locked) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "Unlock this event’s run sheet before replacing it with a shared run sheet." });
      }
      if (source && sourceId !== target.shared_agenda_source_id) {
        const plan = await prepareWorshipAgendaWrite(client, departmentId, request.authenticatedUser!.id, source.time_plan);
        if (plan.error) {
          await client.query("ROLLBACK");
          return reply.code(400).send({ error: plan.error });
        }
      }
      if (sourceId) {
        const { rows: [limits] } = await client.query<{ targetIsSource: boolean; linkedCount: number }>(
          `SELECT EXISTS(SELECT 1 FROM service_events WHERE department_id=$1 AND shared_agenda_source_id=$2) AS "targetIsSource",
            (SELECT count(*)::integer FROM service_events WHERE department_id=$1 AND shared_agenda_source_id=$3) AS "linkedCount"`,
          [departmentId, targetId, sourceId],
        );
        if (limits.targetIsSource || (limits.linkedCount >= 30 && sourceId !== target.shared_agenda_source_id)) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "This link would join two shared agendas or exceed the 30 linked-event limit." });
        }
        await client.query("UPDATE service_events SET time_plan=identify_shared_agenda_items(time_plan) WHERE department_id=$1 AND id=$2",
          [departmentId, sourceId]);
        await client.query(`UPDATE service_events target SET shared_agenda_source_id=source.id,
          time_plan=shared_event_agenda_plan(source.time_plan, (extract(epoch FROM (target.start_time - source.start_time))/60)::integer,
            CASE WHEN target.shared_agenda_source_id=source.id THEN target.shared_agenda_hidden_item_ids ELSE '{}' END)
          FROM service_events source WHERE target.id=$2 AND target.department_id=$1 AND source.id=$3 AND source.department_id=$1`,
        [departmentId, targetId, sourceId]);
      } else {
        await client.query("UPDATE service_events SET shared_agenda_source_id=NULL WHERE department_id=$1 AND id=$2",
          [departmentId, targetId]);
      }
      await client.query("COMMIT");
      return { sharedAgendaSourceId: sourceId };
    } catch (error) {
      await client.query("ROLLBACK");
      if ((error as { code?: string }).code === "40P01") return reply.code(409).send({ error: "The agendas changed concurrently. Try again." });
      throw error;
    } finally {
      client.release();
    }
  });
}
