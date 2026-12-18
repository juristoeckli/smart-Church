import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { canManagePeopleFields, customFieldVisibilities, type CustomFieldVisibility } from "./field-privacy.js";

const path = "/api/people-records/:contactId/private-notes";
const uuid = { type: "string", format: "uuid" } as const;
const contactParams = { type: "object", additionalProperties: false, required: ["contactId"], properties: { contactId: uuid } } as const;
const noteParams = { type: "object", additionalProperties: false, required: ["contactId", "noteId"], properties: { contactId: uuid, noteId: uuid } } as const;
const bodyField = { type: "string", minLength: 1, maxLength: 4000 } as const;
const maxRevision = 2_147_483_647;
const revisionField = { type: "integer", minimum: 1, maximum: maxRevision } as const;
const visibilityField = { type: "string", enum: customFieldVisibilities } as const;
// The generic location-wide realtime event includes the concrete note URL.
// Refresh only through the authorized note endpoint to avoid disclosing IDs or changes.
const mutationConfig = { realtimeBroadcast: false } as const;
type DepartmentResolver = (request: FastifyRequest, reply: FastifyReply, write?: boolean) => Promise<string | null>;
type NoteParams = { contactId: string; noteId: string };
type NoteInput = { body: string; visibility?: CustomFieldVisibility };

/** Access to the People record remains a prerequisite for both note audiences. */
async function noteAuthority(client: PoolClient, departmentId: string, actorId: string, write: boolean) {
  const { rows: [authority] } = await client.query<{ canManage: boolean; canRead: boolean }>(`
    SELECT (member.role='site_admin' OR 'people_manage'=ANY(COALESCE(member.permissions,ARRAY[]::text[]))) AS "canManage",
      (member.role='site_admin' OR member.permissions && ARRAY['people_manage','people_view_private']::text[]) AS "canRead"
      FROM department_memberships member JOIN app_users account ON account.id=member.user_id
      WHERE member.department_id=$1 AND member.user_id=$2 AND account.is_enabled
        AND NOT (account.must_change_password AND account.can_change_password)
      ${write ? "FOR SHARE OF member,account" : ""}`, [departmentId, actorId]);
  return authority;
}

export function registerPrivatePersonNotes(routes: FastifyInstance, context: ModuleServerContext, department: DepartmentResolver) {
  const { pool, validateMutation, lockDepartmentForWrite } = context;

  async function changeNote(
    request: FastifyRequest<{ Params: { contactId: string } }>,
    reply: FastifyReply,
    apply: (client: PoolClient, departmentId: string, contactId: string, actorId: string) => Promise<boolean>,
    success: number,
  ) {
    const departmentId = await department(request, reply, true);
    if (!departmentId || !validateMutation(request, reply)) return reply;
    const actor = request.authenticatedUser;
    if (!actor || !canManagePeopleFields(request)) return reply.code(403).send({ error: "People management access is required to change notes." });
    const { contactId } = request.params;
    const client = await pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      // Lock the current membership/account before any note mutation, so a concurrent
      // permission revocation cannot race an audience change.
      if (!(await noteAuthority(client, departmentId, actor.id, true))?.canManage) {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "People management access is required to change notes." });
      }
      const person = await client.query<{ archived_at: Date | null }>(
        "SELECT archived_at FROM contacts WHERE department_id=$1 AND id=$2 FOR UPDATE", [departmentId, contactId],
      );
      if (!person.rows[0] || person.rows[0].archived_at) {
        await client.query("ROLLBACK");
        return person.rows[0]
          ? reply.code(409).send({ error: "Restore this person before changing their notes." })
          : reply.code(404).send({ error: "Person not found." });
      }
      const applied = await apply(client, departmentId, contactId, actor.id);
      if (!applied) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "This note changed or is no longer available. Refresh the notes and try again." });
      }
      await client.query("COMMIT");
      return reply.code(success).send({ saved: true });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally { client.release(); }
  }

  routes.get<{ Params: { contactId: string }; Querystring: { archived?: boolean; offset?: number } }>(path, {
    schema: {
      params: contactParams,
      querystring: { type: "object", additionalProperties: false, properties: { archived: { type: "boolean" }, offset: { type: "integer", minimum: 0, maximum: maxRevision } } },
    },
  }, async (request, reply) => {
    reply.header("cache-control", "private, no-store");
    const departmentId = await department(request, reply);
    if (!departmentId) return reply;
    const actor = request.authenticatedUser;
    if (!actor) return reply.code(403).send({ error: "Private People access is required to view notes." });
    const { contactId } = request.params;
    const { archived = false, offset = 0 } = request.query;
    const client = await pool!.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const authority = await noteAuthority(client, departmentId, actor.id, false);
      if (!authority?.canRead) {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "Private People access is required to view notes." });
      }
      const person = await client.query("SELECT 1 FROM contacts WHERE department_id=$1 AND id=$2", [departmentId, contactId]);
      if (!person.rowCount) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "Person not found." });
      }
      const notes = await client.query(`
        SELECT note.id,note.body,note.revision,note.visibility,note.created_at AS "createdAt",COALESCE(note.created_actor_name,author.display_name) AS "createdBy",
          note.edited_at AS "editedAt",COALESCE(note.edited_actor_name,editor.display_name) AS "editedBy",
          note.archived_at AS "archivedAt",CASE WHEN note.archived_at IS NOT NULL THEN COALESCE(note.archived_actor_name,archiver.display_name) END AS "archivedBy"
        FROM people_record_private_notes note
        LEFT JOIN app_users author ON author.id=note.created_by
        LEFT JOIN app_users editor ON editor.id=note.edited_by
        LEFT JOIN app_users archiver ON archiver.id=note.archived_by
        WHERE note.department_id=$1 AND note.contact_id=$2 AND (note.archived_at IS NOT NULL)=$3
          AND ($5::boolean OR note.visibility='private_people')
        ORDER BY note.created_at DESC,note.id DESC LIMIT 21 OFFSET $4`, [departmentId, contactId, archived, offset, authority.canManage]);
      await client.query("COMMIT");
      return reply.send({ notes: notes.rows.slice(0, 20), hasMore: notes.rows.length > 20, canManage: authority.canManage });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally { client.release(); }
  });

  routes.post<{ Params: { contactId: string }; Body: NoteInput }>(path, {
    config: mutationConfig,
    schema: { params: contactParams, body: { type: "object", additionalProperties: false, required: ["body"], properties: { body: bodyField, visibility: visibilityField } } },
  }, async (request, reply) => {
    const body = request.body.body.trim();
    if (!body || body.includes("\u0000")) return reply.code(400).send({ error: "Enter a valid note." });
    const visibility = request.body.visibility ?? "people_managers";
    return changeNote(request, reply, async (client, departmentId, contactId, actorId) => {
      await client.query(
        "INSERT INTO people_record_private_notes(id,department_id,contact_id,body,created_by,visibility) VALUES($1,$2,$3,$4,$5,$6)",
        [randomUUID(), departmentId, contactId, body, actorId, visibility],
      );
      return true;
    }, 201);
  });

  routes.put<{ Params: NoteParams; Body: NoteInput & { revision: number } }>(`${path}/:noteId`, {
    config: mutationConfig,
    schema: { params: noteParams, body: { type: "object", additionalProperties: false, required: ["body", "revision"], properties: { body: bodyField, revision: revisionField, visibility: visibilityField } } },
  }, async (request, reply) => {
    const body = request.body.body.trim();
    if (!body || body.includes("\u0000")) return reply.code(400).send({ error: "Enter a valid note." });
    return changeNote(request, reply, async (client, departmentId, contactId, actorId) => {
      const result = await client.query(
        `UPDATE people_record_private_notes SET body=$6,visibility=COALESCE($7,visibility),revision=revision+1,edited_at=now(),edited_by=$5
          WHERE department_id=$1 AND contact_id=$2 AND id=$3 AND revision=$4 AND revision<$8 AND archived_at IS NULL`,
        [departmentId, contactId, request.params.noteId, request.body.revision, actorId, body, request.body.visibility ?? null, maxRevision],
      );
      return Boolean(result.rowCount);
    }, 200);
  });

  for (const action of ["archive", "restore"] as const) {
    routes.post<{ Params: NoteParams; Body: { revision: number } }>(`${path}/:noteId/${action}`, {
      config: mutationConfig,
      schema: { params: noteParams, body: { type: "object", additionalProperties: false, required: ["revision"], properties: { revision: revisionField } } },
    }, async (request, reply) => changeNote(request, reply, async (client, departmentId, contactId, actorId) => {
      const result = await client.query(
        `UPDATE people_record_private_notes
            SET revision=revision+1,archived_at=CASE WHEN $6 THEN now() END,
                archived_by=CASE WHEN $6 THEN $5::uuid END
          WHERE department_id=$1 AND contact_id=$2 AND id=$3 AND revision=$4 AND revision<$7
            AND (archived_at IS NOT NULL)<>$6`,
        [departmentId, contactId, request.params.noteId, request.body.revision, actorId, action === "archive", maxRevision],
      );
      return Boolean(result.rowCount);
    }, 200));
  }
}
