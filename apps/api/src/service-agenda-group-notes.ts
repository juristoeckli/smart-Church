import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import type { ServicePlanItem } from "@smart-church/contracts";
import { isRestricted as isRestrictedSong, readWorshipAgendaSongAccess } from "./worship-agenda-song-access.js";

type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply, manage: boolean) => Promise<string | null>;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
};
type Params = { id: string };
type Note = { itemId: string; category: string; note: string };
type Column = { key: string; label: string };
type AgendaWriteContext = { owner_id: string; locked: boolean; columns: string[] | null; target_plan: ServicePlanItem[]; owner_plan: ServicePlanItem[] };
const maximumColumns = 20;
const columnArray = { type: "array", maxItems: maximumColumns, uniqueItems: true,
  items: { type: "string", minLength: 1, maxLength: 80 } } as const;
const nullableColumnArray = { ...columnArray, type: ["array", "null"] } as const;

export function validAgendaGroupColumns(value: unknown): value is string[] | null {
  if (value === null) return true;
  return Array.isArray(value) && value.length <= maximumColumns && new Set(value).size === value.length
    && value.every(key => typeof key === "string" && key.trim() === key && key.length > 0
      && !key.includes("\0") && Array.from(key).length <= 80);
}
const path = "/api/events/:id/agenda-group-notes";
const uuid = { type: "string", format: "uuid" } as const;
const idParams = { type: "object", required: ["id"], properties: { id: uuid } } as const;

function managesEvents(request: FastifyRequest) {
  return request.activeDepartmentRole === "site_admin" || (request.activeDepartmentPermissions ?? []).includes("events_manage");
}

const agendaCategories = `
  WITH target AS (
    SELECT event.*, COALESCE(event.shared_agenda_source_id,event.id) AS owner_id
      FROM service_events event WHERE event.department_id=$1 AND event.id=$2
  ), owner AS (
    SELECT event.* FROM service_events event JOIN target ON target.owner_id=event.id AND event.department_id=$1
  ), labels AS (
    SELECT btrim(assignment.position->>'category') AS label, 0 AS priority FROM target
      CROSS JOIN LATERAL jsonb_array_elements(target.positions) AS assignment(position)
     WHERE $4 OR EXISTS (
       SELECT 1 FROM department_memberships member
        WHERE member.department_id=$1 AND member.user_id=$3 AND member.contact_id::text=lower(assignment.position->>'contactId')
     )
    UNION ALL
    SELECT btrim(assignment.position->>'category'), 0 FROM owner CROSS JOIN LATERAL jsonb_array_elements(owner.positions) AS assignment(position) WHERE $4
    UNION ALL
    SELECT name, 0 FROM service_staffing_categories WHERE $4 AND department_id=$1
    UNION ALL
    SELECT btrim(category), 0 FROM service_staffing_roles WHERE $4 AND department_id=$1 AND archived_at IS NULL
    UNION ALL
    SELECT note.category_key, 1 FROM service_agenda_group_notes note JOIN owner ON owner.id=note.event_id
      WHERE $4 AND note.department_id=$1
    UNION ALL
    SELECT unnest(owner.agenda_group_columns), 1 FROM owner WHERE $4
  ), categories AS (
    SELECT lower(label) AS key, COALESCE(min(label) FILTER (WHERE priority=0), min(label)) AS label
      FROM labels WHERE label<>'' GROUP BY lower(label)
  )`;

async function lockAgendaForNotes(client: PoolClient, departmentId: string, eventId: string) {
  const { rows: [target] } = await client.query<{ owner_id: string }>(
    "SELECT COALESCE(shared_agenda_source_id,id) AS owner_id FROM service_events WHERE department_id=$1 AND id=$2",
    [departmentId, eventId],
  );
  if (!target) return null;
  // Shared agenda writes lock the source before the linked event.
  await client.query("SELECT id FROM service_events WHERE department_id=$1 AND id=$2 FOR UPDATE", [departmentId, target.owner_id]);
  const { rows: [result] } = await client.query<AgendaWriteContext>(`
    SELECT owner.id AS owner_id,owner.agenda_locked AS locked,owner.agenda_group_columns AS columns,
           event.time_plan AS target_plan,owner.time_plan AS owner_plan
      FROM service_events event
      JOIN service_events owner ON owner.id=COALESCE(event.shared_agenda_source_id,event.id) AND owner.department_id=event.department_id
     WHERE event.department_id=$1 AND event.id=$2 AND owner.id=$3 AND owner.shared_agenda_source_id IS NULL
       AND event.cancelled_at IS NULL AND owner.cancelled_at IS NULL AND event.source_system IS NULL AND owner.source_system IS NULL
     FOR UPDATE OF event`, [departmentId, eventId, target.owner_id]);
  return result ?? null;
}

async function readAgendaCategoryKeys(client: PoolClient, departmentId: string, eventId: string) {
  const { rows } = await client.query<{ key: string }>(agendaCategories + " SELECT key FROM categories",
    [departmentId, eventId, null, true]);
  return new Set(rows.map(row => row.key));
}

async function unavailableNoteItems(db: Pool | PoolClient, departmentId: string, userId: string,
  plans: ServicePlanItem[][]) {
  const access = await readWorshipAgendaSongAccess(db, departmentId, userId, plans);
  return new Set(plans.flatMap(plan => plan.flatMap(item =>
    item.agendaItemId && (item.isSectionHeading || item.songRestricted || isRestrictedSong(item, access))
      ? [item.agendaItemId.toLowerCase()] : [])));
}

export function registerServiceAgendaGroupNotes(app: FastifyInstance, deps: Dependencies) {
  const { pool } = deps;
  app.get<{ Params: Params }>(path, { schema: { params: idParams } }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !deps.available()) return reply.code(503).send({ error: "Agenda group notes are unavailable." });
    const departmentId = await deps.resolveScope(request, reply, false);
    if (!departmentId) return reply;
    const manager = managesEvents(request);
    const { rows: [result] } = await pool.query<{ target_plan: ServicePlanItem[]; owner_plan: ServicePlanItem[]; categories: string[]; notes: Note[]; importedNotes: Note[] | null;
      canManage: boolean; columns: Column[]; columnOptions: Column[]; columnSelection: string[] | null; ownerId: string }>(agendaCategories + `
      , visible_notes AS (
        SELECT note.agenda_item_id,category.key,category.label,note.note
          FROM target JOIN owner ON owner.id=target.owner_id
          JOIN service_agenda_group_notes note ON note.department_id=$1 AND note.event_id=owner.id
          JOIN categories category ON category.key=note.category_key
         WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(target.time_plan) item WHERE item->>'agendaItemId'=note.agenda_item_id::text)
           AND EXISTS (SELECT 1 FROM jsonb_array_elements(owner.time_plan) item WHERE item->>'agendaItemId'=note.agenda_item_id::text)
      )
      SELECT target.time_plan AS target_plan, owner.time_plan AS owner_plan,
        ARRAY(SELECT label FROM categories ORDER BY label) AS categories,
        COALESCE((
          SELECT jsonb_agg(jsonb_build_object('key',category.key,'label',category.label) ORDER BY selected.ordinal)
            FROM unnest(COALESCE(owner.agenda_group_columns,
              ARRAY(SELECT DISTINCT note.key FROM visible_notes note ORDER BY note.key))) WITH ORDINALITY selected(key,ordinal)
            JOIN categories category ON category.key=selected.key
        ),'[]'::jsonb) AS columns,
        CASE WHEN $4 THEN COALESCE((
          SELECT jsonb_agg(jsonb_build_object('key',key,'label',label) ORDER BY label,key) FROM categories
        ),'[]'::jsonb) ELSE '[]'::jsonb END AS "columnOptions",
        CASE WHEN $4 THEN owner.agenda_group_columns END AS "columnSelection",
        owner.id AS "ownerId",
        COALESCE((
          SELECT jsonb_agg(jsonb_build_object('itemId',agenda_item_id,'category',label,'categoryKey',key,'note',note)
            ORDER BY agenda_item_id,label) FROM visible_notes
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
               SELECT 1 FROM jsonb_array_elements(target.positions) AS assignment(position)
               JOIN churchtools_migration_person_provenance person_proof
                 ON person_proof.department_id=note.department_id AND person_proof.instance_url=note.instance_url
                AND person_proof.source_person_id=assignment.position->'churchToolsAgendaGroup'->>'sourcePersonId'
                AND person_proof.contact_id::text=lower(assignment.position->'churchToolsAgendaGroup'->>'contactId')
               JOIN department_memberships member
                 ON member.department_id=person_proof.department_id AND member.contact_id=person_proof.contact_id AND member.user_id=$3
              WHERE assignment.position->'churchToolsAgendaGroup'->>'instanceUrl'=note.instance_url
                AND assignment.position->'churchToolsAgendaGroup'->>'groupId'=note.source_group_id
                AND lower(assignment.position->>'contactId')=person_proof.contact_id::text
             ))
        ) AS "importedNotes",
        ($4 AND NOT owner.agenda_locked AND target.cancelled_at IS NULL AND owner.cancelled_at IS NULL
          AND target.source_system IS NULL AND owner.source_system IS NULL) AS "canManage"
       FROM target JOIN owner ON owner.id=target.owner_id`,
    [departmentId, request.params.id, request.authenticatedUser?.id ?? null, manager]);
    if (!result) return reply.code(404).send({ error: "Event not found." });
    const { target_plan, owner_plan, importedNotes, notes, ...metadata } = result;
    const denied = await unavailableNoteItems(pool, departmentId, request.authenticatedUser!.id, [target_plan, owner_plan]);
    const visible = (note: Note) => !denied.has(note.itemId.toLowerCase());
    const imported = importedNotes?.filter(visible);
    return { ...metadata, notes: notes.filter(visible), ...(imported?.length ? { importedNotes: imported } : {}) };
  });

  app.put<{ Params: Params; Body: { columns: string[] | null; expectedColumns: string[] | null; expectedOwnerId: string } }>(path + "/columns", { schema: {
    params: idParams,
    body: { type: "object", required: ["columns", "expectedColumns", "expectedOwnerId"], additionalProperties: false,
      properties: { columns: nullableColumnArray, expectedColumns: nullableColumnArray, expectedOwnerId: uuid } },
  } }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !deps.available()) return reply.code(503).send({ error: "Agenda group notes are unavailable." });
    const departmentId = await deps.resolveScope(request, reply, true);
    if (!departmentId || !deps.validateMutation(request, reply)) return reply;
    const { columns, expectedColumns, expectedOwnerId } = request.body;
    if (!validAgendaGroupColumns(columns) || !validAgendaGroupColumns(expectedColumns)) {
      return reply.code(400).send({ error: "Select distinct staffing categories for the run sheet." });
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (!await deps.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const eventId = request.params.id.toLowerCase();
      const context = await lockAgendaForNotes(client, departmentId, eventId);
      if (!context || context.owner_id !== expectedOwnerId.toLowerCase() || JSON.stringify(context.columns) !== JSON.stringify(expectedColumns)) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "The run sheet changed. Reload and try again." });
      }
      if (context.locked) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "Unlock the run sheet before changing columns." });
      }
      const available = await readAgendaCategoryKeys(client, departmentId, eventId);
      if (columns?.some(key => !available.has(key))) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "The selected staffing categories changed. Reload and try again." });
      }
      await client.query("UPDATE service_events SET agenda_group_columns=$3::text[] WHERE department_id=$1 AND id=$2",
        [departmentId, context.owner_id, columns]);
      await client.query("COMMIT");
      return { columns };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  });

  app.put<{ Params: Params & { itemId: string }; Body: { category: string; note: string; expectedNote?: string | null; expectedOwnerId?: string } }>(path + "/:itemId", { schema: {
    params: { type: "object", required: ["id", "itemId"], properties: { id: uuid, itemId: uuid } },
    body: { type: "object", required: ["category", "note"], additionalProperties: false,
      properties: { category: { type: "string", minLength: 1, maxLength: 80 }, note: { type: "string", maxLength: 4000 },
        expectedNote: { type: ["string", "null"], maxLength: 4000 }, expectedOwnerId: uuid } },
  } }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !deps.available()) return reply.code(503).send({ error: "Agenda group notes are unavailable." });
    const departmentId = await deps.resolveScope(request, reply, true);
    if (!departmentId || !deps.validateMutation(request, reply)) return reply;
    const eventId = request.params.id.toLowerCase();
    const itemId = request.params.itemId.toLowerCase();
    const category = request.body.category.trim();
    const note = request.body.note.trim();
    if (!category || category.includes("\0") || note.includes("\0") || request.body.expectedNote?.includes("\0")) {
      return reply.code(400).send({ error: "Choose a staffing category and enter valid note text." });
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (!await deps.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const context = await lockAgendaForNotes(client, departmentId, eventId);
      if (!context || (request.body.expectedOwnerId && context.owner_id !== request.body.expectedOwnerId.toLowerCase())
        || !context.target_plan.some(item => item.agendaItemId === itemId && !item.isSectionHeading)
        || !context.owner_plan.some(item => item.agendaItemId === itemId && !item.isSectionHeading)) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "This agenda item or staffing category changed. Reload the event." });
      }
      if (context.locked) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "Unlock the run sheet before changing group notes." });
      }
      const denied = await unavailableNoteItems(client, departmentId, request.authenticatedUser!.id,
        [context.target_plan.filter(item => item.agendaItemId === itemId), context.owner_plan.filter(item => item.agendaItemId === itemId)]);
      if (denied.has(itemId)) {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "This run-sheet item is unavailable." });
      }
      const { rows: [valid] } = await client.query<Column>(agendaCategories + " SELECT key,label FROM categories WHERE key=lower($5)",
        [departmentId, eventId, null, true, category]);
      if (!valid) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "This agenda item or staffing category changed. Reload the event." });
      }
      if (request.body.expectedNote !== undefined) {
        const { rows: [current] } = await client.query<{ note: string }>(
          "SELECT note FROM service_agenda_group_notes WHERE department_id=$1 AND event_id=$2 AND agenda_item_id=$3 AND category_key=$4",
          [departmentId, context.owner_id, itemId, valid.key],
        );
        if ((current?.note ?? null) !== request.body.expectedNote) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "This note changed. Reload the run sheet before editing it.", currentNote: current?.note ?? null });
        }
      }
      if (note) await client.query(`
        INSERT INTO service_agenda_group_notes(department_id,event_id,agenda_item_id,category_key,note)
        VALUES($1,$2,$3,$4,$5)
        ON CONFLICT(event_id,agenda_item_id,category_key) DO UPDATE SET note=EXCLUDED.note,updated_at=now()`,
      [departmentId, context.owner_id, itemId, valid.key, note]);
      else await client.query(`DELETE FROM service_agenda_group_notes
        WHERE department_id=$1 AND event_id=$2 AND agenda_item_id=$3 AND category_key=$4`,
      [departmentId, context.owner_id, itemId, valid.key]);
      await client.query("COMMIT");
      return { itemId, category: valid.label, note };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });
}
