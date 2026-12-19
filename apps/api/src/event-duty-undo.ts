import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { appendDutyRequestHistory } from "./event-staffing-request-history.js";
import { queueStaffingRoleWatchChanges } from "./event-staffing-role-watch-changes.js";
import { isSourceManagedServicePosition, type StoredServicePosition } from "./event-multi-event-staffing.js";

type UndoResponse = { status: "accepted" | "declined"; event_id: string; position_index: number; id: string; expiresAt: string; title: string; date: string; time: string; positionName: string };
type Query = Pick<PoolClient, "query">;
type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
};

async function undoableResponses(db: Query, departmentId: string, contactId: string, eventId: string | null, index: number | null, limit: number | null = null) {
  return (await db.query<UndoResponse>(`
    SELECT response.event_id,response.position_index,latest.id,
      (latest.recorded_at+interval '10 minutes')::text AS "expiresAt",event.title,
      event.event_date::text AS date,to_char(event.start_time,'HH24:MI') AS time,latest.position_name AS "positionName",response.status
    FROM event_position_responses response
    JOIN service_events event ON event.id=response.event_id AND event.department_id=$1
    CROSS JOIN LATERAL (
      SELECT id,contact_id,status,origin,recorded_at,position_name FROM event_staffing_request_history
      WHERE department_id=$1 AND event_id=response.event_id AND position_index=response.position_index
      ORDER BY recorded_at DESC,id DESC LIMIT 1
    ) latest
    CROSS JOIN LATERAL (
      SELECT contact_id,status,recorded_at,position_name FROM event_staffing_request_history
      WHERE department_id=$1 AND event_id=response.event_id AND position_index=response.position_index
        AND (recorded_at,id)<(latest.recorded_at,latest.id)
      ORDER BY recorded_at DESC,id DESC LIMIT 1
    ) previous
    WHERE response.contact_id=$2 AND response.status IN ('accepted','declined')
      AND ($3::uuid IS NULL OR response.event_id=$3) AND ($4::integer IS NULL OR response.position_index=$4)
      AND event.source_system IS NULL AND event.cancelled_at IS NULL
      AND event.positions->response.position_index->>'contactId'=response.contact_id::text
      AND COALESCE(event.positions->response.position_index->>'churchToolsManaged','false')='false'
      AND COALESCE(event.positions->response.position_index->>'churchToolsAgendaGroup','')=''
      AND COALESCE(event.positions->response.position_index->>'sourceAssigneeName','')=''
      AND COALESCE(event.positions->response.position_index->>'sourcePastorName','')=''
      AND COALESCE(event.positions->response.position_index->>'sourceResponseStatus','')=''
      AND latest.contact_id=response.contact_id AND latest.status=response.status AND latest.origin='volunteer'
      AND latest.position_name=btrim(event.positions->response.position_index->>'name')
      AND previous.contact_id=latest.contact_id AND previous.position_name=latest.position_name
      AND previous.status IN ('pending','accepted','declined') AND previous.status<>latest.status
      AND previous.recorded_at <= response.responded_at AND response.responded_at <= latest.recorded_at
      AND latest.recorded_at BETWEEN clock_timestamp()-interval '10 minutes' AND clock_timestamp()
    ORDER BY latest.recorded_at DESC,latest.id DESC LIMIT $5::integer`,
  [departmentId, contactId, eventId, index, limit])).rows;
}

export async function readDutyResponseUndo(db: Query, departmentId: string, contactId: string, eventId: string | null = null, index: number | null = null) {
  const rows = await undoableResponses(db, departmentId, contactId, eventId, index);
  return new Map(rows.map(row => [row.event_id + ":" + row.position_index, { id: row.id, expiresAt: new Date(row.expiresAt).toISOString() }]));
}

export async function readHomeDutyResponseUndo(db: Query, departmentId: string, userId: string) {
  const { rows: [member] } = await db.query<{ id: string }>(`
    SELECT person.id FROM department_memberships member
    JOIN contacts person ON person.id=member.contact_id AND person.department_id=member.department_id AND person.archived_at IS NULL
    WHERE member.department_id=$1 AND member.user_id=$2`, [departmentId, userId]);
  if (!member) return [];
  const rows = await undoableResponses(db, departmentId, member.id, null, null, 20);
  return rows.map(({ event_id, position_index, id, expiresAt, status: _status, ...summary }) => ({
    ...summary, eventId: event_id, positionIndex: position_index, undo: { id, expiresAt: new Date(expiresAt).toISOString() },
  }));
}

const uuid = { type: "string", format: "uuid" } as const;

export function registerDutyResponseUndo(app: FastifyInstance, deps: Dependencies) {
  app.post<{ Params: { id: string; positionIndex: string }; Body: { responseId: string } }>(
    "/api/events/:id/positions/:positionIndex/response/undo", {
      schema: {
        params: { type: "object", required: ["id", "positionIndex"], properties: { id: uuid, positionIndex: { type: "string", pattern: "^([0-9]|[1-3][0-9])$" } } },
        body: { type: "object", additionalProperties: false, required: ["responseId"], properties: { responseId: uuid } },
      },
    }, async (request, reply) => {
      reply.header("Cache-Control", "private, no-store");
      if (!deps.pool || !deps.available()) return reply.code(503).send({ error: "The schedule database is unavailable." });
      const user = request.authenticatedUser;
      if (!user || user.isServiceUser || request.headers.authorization) return reply.code(403).send({ error: "A personal sign-in is required." });
      const departmentId = await deps.resolveScope(request, reply);
      if (!departmentId || !deps.validateMutation(request, reply)) return reply;
      const eventId = request.params.id;
      const index = Number(request.params.positionIndex);
      const stale = () => reply.code(409).send({ error: "The response changed or the ten-minute undo window has expired." });
      const client = await deps.pool.connect();
      let committed = false;
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL lock_timeout = '5s'");
        if (!await deps.lockDepartmentForWrite(client, departmentId)) return reply.code(423).send({ error: "This location is read-only." });
        const { rows: [member] } = await client.query<{ contact_id: string }>(`
          SELECT person.id AS contact_id FROM department_memberships membership
          JOIN contacts person ON person.id=membership.contact_id AND person.department_id=membership.department_id AND person.archived_at IS NULL
          JOIN app_users account ON account.id=membership.user_id AND account.is_enabled AND NOT account.is_service_user
          WHERE membership.department_id=$1 AND membership.user_id=$2 FOR SHARE OF membership,person,account`, [departmentId,user.id]);
        if (!member) return reply.code(403).send({ error: "An active person record linked to your account is required." });
        const { rows: [event] } = await client.query<{ positions: StoredServicePosition[]; source_system: string | null; cancelled_at: Date | null }>(
          "SELECT positions,source_system,cancelled_at FROM service_events WHERE department_id=$1 AND id=$2 FOR UPDATE", [departmentId,eventId],
        );
        const position = event?.positions?.[index];
        if (!position || position.contactId !== member.contact_id || event.source_system || event.cancelled_at || isSourceManagedServicePosition(position)) {
          return stale();
        }
        const [response] = await undoableResponses(client, departmentId, member.contact_id, eventId, index);
        if (!response || response.id !== request.body.responseId.toLowerCase()) return stale();
        const changed = await client.query(`
          UPDATE event_position_responses SET status='pending',responded_at=NULL,updated_at=now()
          WHERE event_id=$1 AND position_index=$2 AND contact_id=$3
            AND clock_timestamp() <= $4::timestamptz`, [eventId,index,member.contact_id,response.expiresAt]);
        if (!changed.rowCount) return stale();
        await appendDutyRequestHistory(client, departmentId, eventId, [{
          contactId: member.contact_id, positionIndex: index, positionName: position.name, status: "pending",
        }], "volunteer");
        await queueStaffingRoleWatchChanges(client, departmentId, eventId, {
          positions: [position], responses: new Map([[0, { contactId: member.contact_id, status: response.status }]]),
        }, { positions: [position] });
        await client.query("COMMIT");
        committed = true;
        return { status: "pending" };
      } catch (error) {
        if (error && typeof error === "object" && "code" in error && ["40001","40P01","55P03"].includes(String(error.code))) return stale();
        throw error;
      } finally {
        if (!committed) await client.query("ROLLBACK").catch(() => {});
        client.release();
      }
    });
}
