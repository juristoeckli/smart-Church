import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ModuleServerContext } from "../module-sdk.js";

type EventRequest = FastifyRequest<{ Params: { eventId: string } }>;
type SourceCopy = { departmentId: string; instanceUrl: string; encryptedToken: string; sourceEventId: string; sourceFileId: string;
  title: string; date: string; time: string; name: string; bytes: Buffer };

const storageLimit = 64 * 1024 * 1024;
const accessibleCopies = `FROM churchtools_event_attachment_copies copy
  JOIN service_events event ON event.department_id=copy.department_id AND event.id=copy.event_id
  WHERE copy.department_id=$1 AND event.cancelled_at IS NULL AND ($3::boolean OR (copy.share_with_staff
    AND NOT EXISTS (SELECT 1 FROM churchtools_service_event_provenance proof
      WHERE proof.department_id=copy.department_id AND proof.event_id=copy.event_id
        AND (proof.instance_url<>copy.instance_url OR proof.source_event_id<>copy.source_event_id))
    AND NOT EXISTS (SELECT 1 FROM churchtools_sync_settings settings
      WHERE settings.department_id=copy.department_id AND event.source_system='churchtools' AND settings.instance_url<>copy.instance_url)
    AND EXISTS (
    SELECT 1 FROM department_memberships member
    JOIN contacts person ON person.id=member.contact_id AND person.department_id=member.department_id AND person.archived_at IS NULL
    JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(event.positions)='array' THEN event.positions ELSE '[]'::jsonb END)
      WITH ORDINALITY position(item,ordinal) ON lower(position.item->>'contactId')=person.id::text
    LEFT JOIN event_position_responses response ON response.event_id=event.id AND response.position_index=position.ordinal-1 AND response.contact_id=person.id
    WHERE member.department_id=event.department_id AND member.user_id=$2
      AND COALESCE(response.status,position.item->>'sourceResponseStatus','pending') IN ('pending','accepted')
  )))`;
const columns = 'id,name,bytes,share_with_staff AS "shareWithStaff"';

export async function churchToolsSavedAttachmentEvents(pool: Pick<Pool, "query">, departmentId: string, userId: string, admin: boolean) {
  const { rows } = await pool.query<{ event_id: string }>(`SELECT DISTINCT copy.event_id ${accessibleCopies}`, [departmentId, userId, admin]);
  return new Set(rows.map(row => row.event_id));
}

export function sendChurchToolsAttachment(reply: FastifyReply, name: string, bytes: Buffer) {
  const filename = encodeURIComponent(name).replace(/[!'()*]/g, char => "%" + char.charCodeAt(0).toString(16).toUpperCase());
  return reply.header("Content-Disposition", `attachment; filename*=UTF-8''${filename}`)
    .header("X-Content-Type-Options", "nosniff").type("application/octet-stream").send(bytes);
}

export function registerChurchToolsAttachmentCopies(routes: FastifyInstance, path: string, context: ModuleServerContext,
  location: (request: FastifyRequest, reply: FastifyReply, manage?: boolean) => Promise<string | null>,
  download: (request: FastifyRequest<{ Params: { eventId: string; fileId: string } }>, reply: FastifyReply) => Promise<SourceCopy | null>,
) {
  const uuid = { type: "string", format: "uuid" } as const;
  const eventParams = { type: "object", required: ["eventId"], properties: { eventId: uuid } } as const;
  const copyParams = { type: "object", required: ["eventId", "copyId"], properties: { eventId: uuid, copyId: uuid } } as const;
  const shareBody = { type: "object", additionalProperties: false, required: ["shareWithStaff"],
    properties: { shareWithStaff: { type: "boolean" } } } as const;

  function readParams(departmentId: string, request: EventRequest) {
    return [departmentId, request.authenticatedUser!.id, request.activeDepartmentRole === "site_admin", request.params.eventId];
  }

  routes.get<{ Params: { eventId: string } }>(`${path}/saved`, { schema: { params: eventParams } }, async (request, reply) => {
    const departmentId = await location(request, reply);
    if (!departmentId) return reply;
    const result = await context.pool!.query(
      `SELECT copy.id,copy.name,copy.bytes,copy.share_with_staff AS "shareWithStaff" ${accessibleCopies}
        AND copy.event_id=$4 ORDER BY lower(copy.name),copy.id`, readParams(departmentId, request),
    );
    return { attachments: result.rows };
  });

  routes.get<{ Params: { eventId: string; copyId: string } }>(`${path}/saved/:copyId/download`, {
    schema: { params: copyParams },
  }, async (request, reply) => {
    const departmentId = await location(request, reply);
    if (!departmentId) return reply;
    const { rows: [file] } = await context.pool!.query<{ name: string; file_data: Buffer }>(
      `SELECT copy.name,copy.file_data ${accessibleCopies} AND copy.event_id=$4 AND copy.id=$5`,
      [...readParams(departmentId, request), request.params.copyId],
    );
    if (!file) return reply.code(404).send({ error: "Saved attachment not found." });
    return sendChurchToolsAttachment(reply, file.name, file.file_data);
  });

  routes.post<{ Params: { eventId: string; fileId: string }; Body: { shareWithStaff: boolean } }>(`${path}/:fileId/save`, {
    schema: { params: { type: "object", required: ["eventId", "fileId"], properties: {
      eventId: uuid, fileId: { type: "string", pattern: "^[1-9][0-9]{0,15}$" },
    } }, body: shareBody },
  }, async (request, reply) => {
    if (!context.validateMutation(request, reply)) return reply;
    let file;
    try { file = await download(request, reply); }
    catch { return reply.code(502).send({ error: "Could not download the ChurchTools attachment. It may have changed or exceed 10 MB." }); }
    if (!file) return reply;
    const { departmentId, instanceUrl, encryptedToken, sourceEventId, sourceFileId } = file;
    const { eventId } = request.params;
    const client = await context.pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('ChurchTools attachment copies:' || $1::text,0))", [departmentId]);
      const linked = await client.query(`SELECT event.id FROM service_events event
        JOIN churchtools_sync_settings settings ON settings.department_id=event.department_id
          AND settings.instance_url=$3 AND settings.encrypted_login_token=$4 AND settings.enabled
        LEFT JOIN churchtools_service_event_provenance proof ON proof.department_id=event.department_id AND proof.event_id=event.id
        WHERE event.department_id=$1 AND event.id=$2 AND event.cancelled_at IS NULL
          AND ((proof.instance_url=$3 AND proof.source_event_id=$5)
            OR (proof.event_id IS NULL AND event.source_system='churchtools' AND event.source_id=$5
              AND event.title=$6 AND event.event_date=$7::date AND to_char(event.start_time,'HH24:MI')=$8))
        FOR SHARE OF event,settings`, [departmentId, eventId, instanceUrl, encryptedToken, sourceEventId, file.title, file.date, file.time]);
      if (!linked.rowCount) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "The linked event changed in ChurchTools. Sync it again before opening attachments." });
      }
      const identity = [departmentId, eventId, instanceUrl, sourceEventId, sourceFileId];
      const { rows: [existing] } = await client.query(`SELECT ${columns} FROM churchtools_event_attachment_copies
        WHERE department_id=$1 AND event_id=$2 AND instance_url=$3 AND source_event_id=$4 AND source_file_id=$5`, identity);
      if (existing) {
        await client.query("COMMIT");
        return existing;
      }
      const { rows: [usage] } = await client.query<{ bytes: string }>(
        "SELECT COALESCE(sum(bytes),0)::text AS bytes FROM churchtools_event_attachment_copies WHERE department_id=$1", [departmentId],
      );
      if (Number(usage.bytes) + file.bytes.length > storageLimit) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "Saved ChurchTools attachments have reached the 64 MiB location limit." });
      }
      const { rows: [saved] } = await client.query(`INSERT INTO churchtools_event_attachment_copies
        (department_id,event_id,instance_url,source_event_id,source_file_id,id,name,bytes,file_data,share_with_staff)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING ${columns}`,
      [...identity, randomUUID(), file.name, file.bytes.length, file.bytes, request.body.shareWithStaff]);
      await client.query("COMMIT");
      return reply.code(201).send(saved);
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  });

  async function changeCopy(request: FastifyRequest<{ Params: { eventId: string; copyId: string } }>, reply: FastifyReply, shareWithStaff?: boolean) {
    if (!context.validateMutation(request, reply)) return reply;
    const departmentId = await location(request, reply, true);
    if (!departmentId) return reply;
    const client = await context.pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const identity = [departmentId, request.params.eventId, request.params.copyId];
      const { rows: [file] } = shareWithStaff === undefined
        ? await client.query("DELETE FROM churchtools_event_attachment_copies WHERE department_id=$1 AND event_id=$2 AND id=$3 RETURNING id", identity)
        : await client.query(`UPDATE churchtools_event_attachment_copies copy SET share_with_staff=$4
          WHERE copy.department_id=$1 AND copy.event_id=$2 AND copy.id=$3 AND EXISTS (
            SELECT 1 FROM service_events event WHERE event.id=copy.event_id AND event.department_id=copy.department_id AND event.cancelled_at IS NULL FOR SHARE
          ) RETURNING ${columns}`, [...identity, shareWithStaff]);
      await client.query("COMMIT");
      if (!file) return reply.code(404).send({ error: "Saved attachment not found." });
      return shareWithStaff === undefined ? { removed: true } : file;
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  }

  routes.patch<{ Params: { eventId: string; copyId: string }; Body: { shareWithStaff: boolean } }>(`${path}/saved/:copyId`, {
    schema: { params: copyParams, body: shareBody },
  }, (request, reply) => changeCopy(request, reply, request.body.shareWithStaff));
  routes.delete<{ Params: { eventId: string; copyId: string } }>(`${path}/saved/:copyId`, {
    schema: { params: copyParams },
  }, (request, reply) => changeCopy(request, reply));
}
