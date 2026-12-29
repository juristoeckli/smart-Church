import { identifiableAssignmentSql, staffingPrivacyLabels } from "./modules/churchtools-sync/visible-staffing.js";
import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { canManageStoredFileWikiAudience, wikiFileAudienceSchema, storedFileWikiAudienceSql } from "./stored-file-wiki-access.js";

type Context = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply, manage?: boolean) => Promise<string | null>;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
};
type EventFile = { id: string; title: string; fileName: string; fileSize: number; attached: boolean };
type SameDayEvent = { id: string; title: string; date: string; kind: string; startTime: string; allDay: boolean };
const uuid = { type: "string", format: "uuid" };
const eventParams = { type: "object", additionalProperties: false, required: ["id"], properties: { id: uuid } };
const fileParams = { type: "object", additionalProperties: false, required: ["id", "fileId"], properties: { id: uuid, fileId: uuid } };
const activeLocalEvent = "SELECT id FROM service_events WHERE department_id=$1 AND id=$2 AND cancelled_at IS NULL AND source_system IS NULL";

const sameDayEventsQuery = `
  SELECT event.id,event.title,event.event_date::text AS date,event.kind,to_char(event.start_time,'HH24:MI') AS "startTime",event.is_all_day AS "allDay"
  FROM service_events anchor
  JOIN service_events event ON event.department_id=anchor.department_id AND event.event_date=anchor.event_date AND event.kind=anchor.kind
  WHERE anchor.department_id=$1 AND anchor.id=$2 AND anchor.cancelled_at IS NULL AND anchor.source_system IS NULL
    AND event.cancelled_at IS NULL AND event.source_system IS NULL
  ORDER BY event.start_time,event.id`;

function attachmentReviewHash(events: SameDayEvent[]) {
  return createHash("sha256").update(JSON.stringify(events)).digest("hex");
}

function canManageEventFiles(request: FastifyRequest) {
  return request.activeDepartmentRole === "site_admin" || (request.activeDepartmentPermissions ?? []).includes("events_manage");
}

// Read scopes use the viewer at $3 and events_manage grant at $5.
const readableEvent = `
  SELECT event.id FROM service_events event
  WHERE event.department_id=$1 AND event.id=$4 AND event.cancelled_at IS NULL AND event.source_system IS NULL
    AND ($5::boolean OR EXISTS (
      SELECT 1 FROM department_memberships membership
      JOIN contacts person ON person.id=membership.contact_id AND person.department_id=membership.department_id AND person.archived_at IS NULL
      JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(event.positions)='array' THEN event.positions ELSE '[]'::jsonb END)
        WITH ORDINALITY position(item,ordinal) ON person.id::text=lower(position.item->>'contactId')
      LEFT JOIN event_position_responses response ON response.event_id=event.id
        AND response.position_index=position.ordinal-1 AND response.contact_id=person.id
      WHERE membership.department_id=event.department_id AND membership.user_id=$3
        AND ${identifiableAssignmentSql("position.item", "$6", "$7")}
        AND COALESCE(response.status,position.item->>'sourceResponseStatus','pending')<>'declined'
    ))`;

export function registerServiceEventFilesRoutes(app: FastifyInstance, context: Context) {
  async function department(request: FastifyRequest, reply: FastifyReply, manage = false) {
    reply.header("Cache-Control", "private, no-store");
    if (!context.pool || !context.available()) { reply.code(503).send({ error: "Event attachments are unavailable." }); return null; }
    const id = await context.resolveScope(request, reply, manage);
    if (!id) return null;
    if (await wikiFileAudienceSchema(context.pool) !== "complete") {
      reply.code(503).send({ error: "File sharing permissions are unavailable." });
      return null;
    }
    return id;
  }

  app.get<{ Params: { id: string }; Querystring: { search?: string; page?: number } }>("/api/events/:id/files", {
    schema: { params: eventParams, querystring: { type: "object", additionalProperties: false, properties: {
      search: { type: "string", maxLength: 120 }, page: { type: "integer", minimum: 1, maximum: 21474836 },
    } } },
  }, async (request, reply) => {
    const dept = await department(request, reply);
    if (!dept) return reply;
    const { rows: [visible] } = await context.pool!.query<{ files: EventFile[] }>(`WITH readable AS (${readableEvent}), eligible AS (
      SELECT stored.id,stored.title,stored.file_name AS "fileName",stored.file_size AS "fileSize",(link.file_id IS NOT NULL) AS attached
      FROM readable
      JOIN stored_files stored ON stored.department_id=$1
      LEFT JOIN service_event_files link ON link.department_id=stored.department_id AND link.file_id=stored.id AND link.event_id=readable.id
      WHERE stored.deleted_at IS NULL AND ${storedFileWikiAudienceSql}
        AND (link.file_id IS NOT NULL OR ($5::boolean AND ($8::text='' OR strpos(lower(stored.title),lower($8))>0 OR strpos(lower(stored.file_name),lower($8))>0)))
    ), selected AS (
      SELECT * FROM eligible WHERE attached
      UNION ALL
      (SELECT * FROM eligible WHERE NOT attached ORDER BY title,id LIMIT 101 OFFSET $9)
    )
    SELECT COALESCE((SELECT jsonb_agg(selected ORDER BY title,id) FROM selected),'[]'::jsonb) AS files FROM readable`,
    [dept, canManageStoredFileWikiAudience(request), request.authenticatedUser!.id, request.params.id, canManageEventFiles(request), ...staffingPrivacyLabels, request.query.search?.trim() ?? "", ((request.query.page ?? 1) - 1) * 100]);
    if (!visible) return reply.code(404).send({ error: "Active local event not found." });
    const available = visible.files.filter(file => !file.attached);
    return { attached: visible.files.filter(file => file.attached), available: available.slice(0, 100), hasMore: available.length > 100 };
  });

  app.get<{ Params: { id: string }; Querystring: { fileId?: string } }>("/api/events/:id/files/same-day-events", {
    schema: { params: eventParams, querystring: { type: "object", properties: { fileId: uuid } } }
  }, async (request, reply) => {
    const dept = await department(request, reply, true);
    if (!dept) return reply;
    const { rows: events } = await context.pool!.query<SameDayEvent>(sameDayEventsQuery, [dept, request.params.id]);
    if (!events.length) return reply.code(404).send({ error: "Active local event not found." });
    const reviewHash = attachmentReviewHash(events);
    if (!request.query.fileId) return { events, reviewHash };
    const { rows } = await context.pool!.query<{ event_id: string | null }>(`
      SELECT link.event_id FROM stored_files stored
      LEFT JOIN service_event_files link ON link.department_id=stored.department_id
        AND link.file_id=stored.id AND link.event_id=ANY($5::uuid[])
      WHERE stored.department_id=$1 AND stored.id=$4 AND stored.deleted_at IS NULL AND ${storedFileWikiAudienceSql}`,
    [dept, canManageStoredFileWikiAudience(request), request.authenticatedUser!.id, request.query.fileId, events.map(event => event.id)]);
    if (!rows.length) return reply.code(404).send({ error: "File not found or unavailable." });
    const linked = new Set(rows.map(row => row.event_id));
    return { events: events.map(event => ({ ...event, alreadyAttached: linked.has(event.id) })), reviewHash };
  });

  app.get<{ Params: { id: string; fileId: string } }>("/api/events/:id/files/:fileId/download", { schema: { params: fileParams } }, async (request, reply) => {
    const dept = await department(request, reply);
    if (!dept) return reply;
    const { id, fileId } = request.params;
    const { rows: [file] } = await context.pool!.query<{ file_name: string; file_data: Buffer }>(`
      WITH readable AS (${readableEvent})
      SELECT stored.file_name,stored.file_data FROM readable
      JOIN service_event_files link ON link.department_id=$1 AND link.event_id=readable.id AND link.file_id=$8
      JOIN stored_files stored ON stored.department_id=link.department_id AND stored.id=link.file_id
      WHERE stored.deleted_at IS NULL AND ${storedFileWikiAudienceSql}`,
    [dept, canManageStoredFileWikiAudience(request), request.authenticatedUser!.id, id, canManageEventFiles(request), ...staffingPrivacyLabels, fileId]);
    if (!file) return reply.code(404).send({ error: "File not found or unavailable." });
    const filename = encodeURIComponent(file.file_name).replace(/[!'()*]/g, char => "%" + char.charCodeAt(0).toString(16).toUpperCase());
    return reply.type("application/octet-stream").header("X-Content-Type-Options", "nosniff")
      .header("Content-Disposition", `attachment; filename*=UTF-8''${filename}`).send(file.file_data);
  });

  async function changeAttachment(request: FastifyRequest<{ Params: { id: string; fileId: string } }>, reply: FastifyReply, attach: boolean, reviewHash?: string, selectedIds?: string[]) {
    if (!context.validateMutation(request, reply)) return reply;
    const dept = await department(request, reply, true);
    if (!dept) return reply;
    const { id, fileId } = request.params;
    const client = await context.pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, dept)) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "This location is read-only." });
      }
      let eventIds = [id];
      if (reviewHash !== undefined) {
        const { rows: events } = await client.query<SameDayEvent>(`${sameDayEventsQuery} FOR SHARE OF anchor,event`, [dept, id]);
        if (events.length < 2 || attachmentReviewHash(events) !== reviewHash) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "The matching events changed. Review the current list before attaching the file." });
        }
        eventIds = events.map((event) => event.id);
        if (selectedIds) {
          const selected = new Set(selectedIds);
          eventIds = eventIds.filter(eventId => selected.has(eventId));
          if (!eventIds.length || eventIds.length !== selectedIds.length) {
            await client.query("ROLLBACK");
            return reply.code(400).send({ error: "Select only events from the reviewed list." });
          }
        }
      } else if (!(await client.query(`${activeLocalEvent} FOR SHARE`, [dept, id])).rowCount) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "Active local event not found." });
      }
      const file = await client.query(`SELECT id FROM stored_files stored WHERE stored.department_id=$1 AND stored.id=$4
        AND stored.deleted_at IS NULL AND ${storedFileWikiAudienceSql} FOR SHARE OF stored`,
      [dept, canManageStoredFileWikiAudience(request), request.authenticatedUser!.id, fileId]);
      if (!file.rowCount) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "File not found or unavailable." });
      }
      const result = attach ? await client.query(`INSERT INTO service_event_files(department_id,event_id,file_id,attached_by)
        SELECT $1,event_id,$3,$4 FROM unnest($2::uuid[]) AS selected(event_id)
        ORDER BY event_id ON CONFLICT DO NOTHING`, [dept, eventIds, fileId, request.authenticatedUser!.id])
        : await client.query("DELETE FROM service_event_files WHERE department_id=$1 AND event_id=$2 AND file_id=$3", [dept, id, fileId]);
      await client.query("COMMIT");
      return { attached: attach, ...(reviewHash !== undefined ? { eventCount: eventIds.length, addedCount: result.rowCount } : {}) };
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  }

  app.put<{ Params: { id: string; fileId: string } }>("/api/events/:id/files/:fileId", { schema: { params: fileParams } },
    (request, reply) => changeAttachment(request, reply, true));
  app.post<{ Params: { id: string; fileId: string }; Body: { reviewHash: string } }>("/api/events/:id/files/:fileId/same-day", {
    schema: { params: fileParams, body: { type: "object", additionalProperties: false, required: ["reviewHash"], properties: {
      reviewHash: { type: "string", pattern: "^[0-9a-f]{64}$" },
    } } },
  }, (request, reply) => changeAttachment(request, reply, true, request.body.reviewHash));
  // A distinct route prevents older servers from silently ignoring the selection.
  app.post<{ Params: { id: string; fileId: string }; Body: { reviewHash: string; eventIds: string[] } }>(
    "/api/events/:id/files/:fileId/same-day/selected", {
      schema: { params: fileParams, body: { type: "object", additionalProperties: false, required: ["reviewHash", "eventIds"], properties: {
        reviewHash: { type: "string", pattern: "^[0-9a-f]{64}$" },
        eventIds: { type: "array", minItems: 1, uniqueItems: true, items: uuid },
      } } },
    }, (request, reply) => changeAttachment(request, reply, true, request.body.reviewHash, request.body.eventIds));
  app.delete<{ Params: { id: string; fileId: string } }>("/api/events/:id/files/:fileId", { schema: { params: fileParams } },
    (request, reply) => changeAttachment(request, reply, false));
}
