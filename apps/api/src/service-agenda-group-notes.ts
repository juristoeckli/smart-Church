import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";

type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply, manage: boolean) => Promise<string | null>;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
};
type Params = { id: string };
type Note = { itemId: string; category: string; note: string };
const path = "/api/events/:id/agenda-group-notes";
const uuid = { type: "string", format: "uuid" } as const;
const idParams = { type: "object", required: ["id"], properties: { id: uuid } } as const;

function managesEvents(request: FastifyRequest) {
  return request.activeDepartmentRole === "site_admin" || (request.activeDepartmentPermissions ?? []).includes("events_manage");
}

export function registerServiceAgendaGroupNotes(app: FastifyInstance, deps: Dependencies) {
  const { pool } = deps;
  app.get<{ Params: Params }>(path, { schema: { params: idParams } }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !deps.available()) return reply.code(503).send({ error: "Agenda group notes are unavailable." });
    const departmentId = await deps.resolveScope(request, reply, false);
    if (!departmentId) return reply;
    const manager = managesEvents(request);
    const { rows: [result] } = await pool.query<{ categories: string[]; notes: Note[]; importedNotes: Note[] | null; canManage: boolean }>(`
      WITH target AS (
        SELECT event.*, COALESCE(event.shared_agenda_source_id,event.id) AS owner_id
          FROM service_events event WHERE event.department_id=$1 AND event.id=$2
      ), categories AS (
        SELECT lower(btrim(role->>'category')) AS key, min(btrim(role->>'category')) AS label
          FROM target CROSS JOIN LATERAL jsonb_array_elements(target.positions) role
         WHERE btrim(role->>'category')<>'' AND ($4 OR EXISTS (
           SELECT 1 FROM department_memberships member
            WHERE member.department_id=$1 AND member.user_id=$3 AND member.contact_id::text=lower(role->>'contactId')
         ))
         GROUP BY lower(btrim(role->>'category'))
      )
      SELECT ARRAY(SELECT label FROM categories ORDER BY label) AS categories,
        COALESCE((
          SELECT jsonb_agg(jsonb_build_object('itemId',note.agenda_item_id,'category',category.label,'note',note.note)
            ORDER BY note.agenda_item_id,category.label)
            FROM service_agenda_group_notes note JOIN categories category ON category.key=note.category_key
           WHERE note.department_id=$1 AND note.event_id=owner.id
             AND EXISTS (SELECT 1 FROM jsonb_array_elements(target.time_plan) item WHERE item->>'agendaItemId'=note.agenda_item_id::text)
             AND EXISTS (SELECT 1 FROM jsonb_array_elements(owner.time_plan) item WHERE item->>'agendaItemId'=note.agenda_item_id::text)
        ),'[]'::jsonb) AS notes,
        (
          SELECT jsonb_agg(jsonb_build_object('itemId',note.agenda_item_id,'category',note.group_label,'note',note.note)
            ORDER BY note.agenda_item_id,note.group_label,note.source_group_id)
            FROM churchtools_migration_agenda_group_notes note
            JOIN churchtools_service_event_provenance event_proof
              ON event_proof.department_id=note.department_id AND event_proof.event_id=note.event_id
             AND event_proof.instance_url=note.instance_url AND event_proof.source_event_id=note.source_event_id
            JOIN churchtools_sync_settings settings
              ON settings.department_id=note.department_id AND settings.instance_url=note.instance_url AND settings.enabled
           WHERE note.department_id=$1 AND note.event_id=target.id AND target.shared_agenda_source_id IS NULL
             AND EXISTS (SELECT 1 FROM jsonb_array_elements(target.time_plan) item WHERE item->>'agendaItemId'=note.agenda_item_id::text)
             AND ($4 OR EXISTS (
               SELECT 1 FROM jsonb_array_elements(target.positions) role
               JOIN churchtools_migration_person_provenance person_proof
                 ON person_proof.department_id=note.department_id AND person_proof.instance_url=note.instance_url
                AND person_proof.source_person_id=role->'churchToolsAgendaGroup'->>'sourcePersonId'
                AND person_proof.contact_id::text=lower(role->'churchToolsAgendaGroup'->>'contactId')
               JOIN department_memberships member
                 ON member.department_id=person_proof.department_id AND member.contact_id=person_proof.contact_id AND member.user_id=$3
              WHERE role->'churchToolsAgendaGroup'->>'instanceUrl'=note.instance_url
                AND role->'churchToolsAgendaGroup'->>'groupId'=note.source_group_id
                AND lower(role->>'contactId')=person_proof.contact_id::text
             ))
        ) AS "importedNotes",
        ($4 AND NOT owner.agenda_locked AND target.cancelled_at IS NULL AND owner.cancelled_at IS NULL
          AND target.source_system IS NULL AND owner.source_system IS NULL) AS "canManage"
       FROM target JOIN service_events owner ON owner.id=target.owner_id AND owner.department_id=target.department_id`,
    [departmentId, request.params.id, request.authenticatedUser?.id ?? null, manager]);
    if (!result) return reply.code(404).send({ error: "Event not found." });
    const { importedNotes, ...nativeNotes } = result;
    return importedNotes?.length ? { ...nativeNotes, importedNotes } : nativeNotes;
  });

  app.put<{ Params: Params & { itemId: string }; Body: { category: string; note: string } }>(path + "/:itemId", { schema: {
    params: { type: "object", required: ["id", "itemId"], properties: { id: uuid, itemId: uuid } },
    body: { type: "object", required: ["category", "note"], additionalProperties: false,
      properties: { category: { type: "string", minLength: 1, maxLength: 80 }, note: { type: "string", maxLength: 4000 } } },
  } }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !deps.available()) return reply.code(503).send({ error: "Agenda group notes are unavailable." });
    const departmentId = await deps.resolveScope(request, reply, true);
    if (!departmentId || !deps.validateMutation(request, reply)) return reply;
    const eventId = request.params.id.toLowerCase();
    const itemId = request.params.itemId.toLowerCase();
    const category = request.body.category.trim();
    const note = request.body.note.trim();
    if (!category) return reply.code(400).send({ error: "Choose a staffing category." });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (!await deps.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const { rows: [target] } = await client.query<{ owner_id: string }>(`
        SELECT COALESCE(shared_agenda_source_id,id) AS owner_id FROM service_events WHERE department_id=$1 AND id=$2`, [departmentId, eventId]);
      if (!target) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "Event not found." });
      }
      // Shared agenda writes lock the source before the linked event.
      await client.query("SELECT id FROM service_events WHERE department_id=$1 AND id=$2 FOR UPDATE", [departmentId, target.owner_id]);
      const { rows: [valid] } = await client.query<{ category: string | null; locked: boolean }>(`
        SELECT (SELECT min(btrim(role->>'category')) FROM jsonb_array_elements(event.positions) role
                 WHERE lower(btrim(role->>'category'))=lower($4)) AS category, owner.agenda_locked AS locked
          FROM service_events event
          JOIN service_events owner ON owner.id=COALESCE(event.shared_agenda_source_id,event.id) AND owner.department_id=event.department_id
         WHERE event.department_id=$1 AND event.id=$2 AND owner.id=$5 AND owner.shared_agenda_source_id IS NULL
           AND event.cancelled_at IS NULL AND owner.cancelled_at IS NULL AND event.source_system IS NULL AND owner.source_system IS NULL
           AND EXISTS (SELECT 1 FROM jsonb_array_elements(event.time_plan) item WHERE item->>'agendaItemId'=$3)
           AND EXISTS (SELECT 1 FROM jsonb_array_elements(owner.time_plan) item WHERE item->>'agendaItemId'=$3)
         FOR UPDATE OF event`, [departmentId, eventId, itemId, category, target.owner_id]);
      if (!valid?.category) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "This agenda item or staffing category changed. Reload the event." });
      }
      if (valid.locked) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "Unlock the run sheet before changing group notes." });
      }
      if (note) await client.query(`
        INSERT INTO service_agenda_group_notes(department_id,event_id,agenda_item_id,category_key,note)
        VALUES($1,$2,$3,lower($4),$5)
        ON CONFLICT(event_id,agenda_item_id,category_key) DO UPDATE SET note=EXCLUDED.note,updated_at=now()`,
      [departmentId, target.owner_id, itemId, valid.category, note]);
      else await client.query(`DELETE FROM service_agenda_group_notes
        WHERE department_id=$1 AND event_id=$2 AND agenda_item_id=$3 AND category_key=lower($4)`,
      [departmentId, target.owner_id, itemId, valid.category]);
      await client.query("COMMIT");
      return { itemId, category: valid.category, note };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });
}
