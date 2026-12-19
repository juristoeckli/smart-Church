import { createHash } from "node:crypto";
import type { ServicePlanItem } from "@smart-church/contracts";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { readWorshipAgendaSongAccess, sanitizeWorshipAgendaSongs } from "./worship-agenda-song-access.js";
import { lockWorshipSongCategorySettings } from "./worship-song-category-access.js";

type Database = Pick<Pool, "query">;
type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
};
type Scope = { departmentId: string; userId: string; eventId: string };
type Agenda = {
  id: string;
  source_system: string | null;
  cancelled_at: Date | null;
  shared_agenda_source_id: string | null;
  agenda_locked: boolean;
  agenda_title: string | null;
  agenda_group_columns: string[] | null;
  time_plan: ServicePlanItem[];
};
type Params = { id: string };
type Body = { expectedRevision: string };
type Issue = [status: number, error: string];

const params = { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } as const;
const body = { type: "object", additionalProperties: false, required: ["expectedRevision"],
  properties: { expectedRevision: { type: "string", pattern: "^[0-9a-f]{64}$" } } } as const;
const eventColumns = "event.id,event.source_system,event.cancelled_at,event.shared_agenda_source_id,event.agenda_locked,event.agenda_title,event.agenda_group_columns,COALESCE(event.time_plan,'[]'::jsonb) AS time_plan";
const linkedEvents = "SELECT id FROM service_events WHERE department_id=$1 AND shared_agenda_source_id=$2 ORDER BY id";
const groupNotesFingerprint = `SELECT encode(sha256(convert_to(COALESCE(
  jsonb_agg(jsonb_build_array(agenda_item_id,category_key,note,extract(epoch FROM updated_at))
    ORDER BY agenda_item_id,category_key)::text,'[]'),'UTF8')),'hex')
  FROM service_agenda_group_notes WHERE department_id=$1 AND event_id=$2`;

function agendaIssue(agenda?: Agenda): Issue | undefined {
  if (!agenda) return [404, "Event not found."];
  if (agenda.shared_agenda_source_id) return [409, "Delete the agenda on the source event."];
  if (agenda.source_system || agenda.cancelled_at) return [409, "Only active local agendas can be deleted."];
  if (agenda.agenda_locked) return [423, "Unlock the agenda before deleting it."];
  if (!Array.isArray(agenda.time_plan) || !(agenda.time_plan.length || agenda.agenda_title || agenda.agenda_group_columns !== null)) {
    return [409, "This event has no agenda to delete."];
  }
}

async function containsRestrictedSongs(db: Database, scope: Scope, agenda: Agenda, writeClient?: PoolClient) {
  if (writeClient && agenda.time_plan.some(item => item.songId || item.arrangementId)) {
    // Prevent category edits or assignment changes while checking the plan to be deleted.
    await lockWorshipSongCategorySettings(writeClient, scope.departmentId);
    const songIds = [...new Set(agenda.time_plan.flatMap(item =>
      typeof item.songId === "string" && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(item.songId) ? [item.songId.toLowerCase()] : []))];
    if (songIds.length) await writeClient.query(
      "SELECT id FROM worship_songs WHERE department_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR SHARE", [scope.departmentId, songIds],
    );
  }
  const access = await readWorshipAgendaSongAccess(db, scope.departmentId, scope.userId, [agenda.time_plan]);
  const visible = sanitizeWorshipAgendaSongs(agenda.time_plan, access, agenda.id);
  return visible.some(item => item.songRestricted);
}

const restrictedSongsError = { error: "You need access to every song in the agenda before deleting it." };

function preview(departmentId: string, agenda: Agenda, linkedIds: readonly string[], noteFingerprint: string) {
  const revision = createHash("sha256").update(JSON.stringify([
    departmentId, agenda.id, agenda.time_plan, agenda.agenda_title, agenda.agenda_group_columns, linkedIds, noteFingerprint,
  ])).digest("hex");
  return { revision, itemCount: agenda.time_plan.length, linkedEventCount: linkedIds.length };
}

export function registerEventAgendaDeleteRoutes(app: FastifyInstance, {
  pool, available, resolveScope, validateMutation, lockDepartmentForWrite,
}: Dependencies) {
  async function scope(request: FastifyRequest<{ Params: Params }>, reply: FastifyReply): Promise<Scope | null> {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !available()) {
      reply.code(503).send({ error: "The agenda is unavailable." });
      return null;
    }
    const departmentId = await resolveScope(request, reply);
    if (!departmentId) return null;
    return { departmentId: departmentId.toLowerCase(), userId: request.authenticatedUser!.id, eventId: request.params.id.toLowerCase() };
  }

  app.get<{ Params: Params }>("/api/events/:id/agenda-delete-preview", { schema: { params } }, async (request, reply) => {
    const session = await scope(request, reply);
    if (!session) return reply;
    const { rows: [agenda] } = await pool!.query<Agenda & { linked_ids: string[]; note_fingerprint: string }>(
      `SELECT ${eventColumns},ARRAY(${linkedEvents}) AS linked_ids,(${groupNotesFingerprint}) AS note_fingerprint FROM service_events event
        WHERE event.department_id=$1 AND event.id=$2`, [session.departmentId, session.eventId],
    );
    const problem = agendaIssue(agenda);
    if (problem) return reply.code(problem[0]).send({ error: problem[1] });
    if (await containsRestrictedSongs(pool!, session, agenda)) return reply.code(403).send(restrictedSongsError);
    return preview(session.departmentId, agenda, agenda.linked_ids, agenda.note_fingerprint);
  });

  app.delete<{ Params: Params; Body: Body }>("/api/events/:id/agenda", { schema: { params, body } }, async (request, reply) => {
    const session = await scope(request, reply);
    if (!session || !validateMutation(request, reply)) return reply;
    const { departmentId, eventId } = session;
    const client = await pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      // Lock the source before its linked events, matching agenda linking and propagation.
      const { rows: [agenda] } = await client.query<Agenda>(
        `SELECT ${eventColumns} FROM service_events event WHERE event.department_id=$1 AND event.id=$2 FOR UPDATE`,
        [departmentId, eventId],
      );
      const problem = agendaIssue(agenda);
      if (problem) {
        await client.query("ROLLBACK");
        return reply.code(problem[0]).send({ error: problem[1] });
      }
      const { rows: linked } = await client.query<{ id: string }>(linkedEvents + " FOR UPDATE", [departmentId, eventId]);
      const linkedIds = linked.map(({ id }) => id);
      if (await containsRestrictedSongs(client, session, agenda, client)) {
        await client.query("ROLLBACK");
        return reply.code(403).send(restrictedSongsError);
      }
      // Group note edits take the same owner lock, including edits via linked events.
      const { rows: [notes] } = await client.query<{ fingerprint: string }>(
        `SELECT (${groupNotesFingerprint}) AS fingerprint`, [departmentId, eventId],
      );
      const details = preview(departmentId, agenda, linkedIds, notes.fingerprint);
      if (request.body.expectedRevision !== details.revision) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "The agenda changed. Reload the event and review the deletion again." });
      }
      await client.query(
        `UPDATE service_events SET time_plan='[]'::jsonb,agenda_title=NULL,agenda_group_columns=NULL,live_run_sheet=NULL,updated_at=now()
          WHERE department_id=$1 AND id=$2`, [departmentId, eventId],
      );
      if (linkedIds.length) await client.query(
        `UPDATE service_events SET live_run_sheet=NULL,updated_at=now()
          WHERE department_id=$1 AND id=ANY($2::uuid[])`, [departmentId, linkedIds],
      );
      await client.query("COMMIT");
      request.log.info({ departmentId, eventId, actorUserId: session.userId, itemCount: details.itemCount,
        linkedEventCount: details.linkedEventCount }, "Service event agenda deleted");
      return { deleted: true };
    } catch (error) {
      await client.query("ROLLBACK");
      if ((error as { code?: string }).code === "40P01") {
        return reply.code(409).send({ error: "The agenda changed concurrently. Reload the event and try again." });
      }
      throw error;
    } finally {
      client.release();
    }
  });
}
