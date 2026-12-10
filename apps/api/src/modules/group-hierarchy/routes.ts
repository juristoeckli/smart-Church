import { createHash, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { isSafeGroupParent, lockGroupHierarchy } from "../../group-hierarchy-parent.js";

import { registerTypedMembershipFields } from "./typed-membership-fields.js";
import { registerGroupNotesReplication } from "./note-replication.js";

const groupLeaderRoleSql = "regexp_replace(lower(member.role),'[^a-z]','','g') IN ('leader','coleader','groupowner','groupmanager')";

type TreeRow = { id: string; name: string; description: string; parentId: string | null; memberCount: number; activeCount: number; subgroupCount: number; imported: boolean; status: string };

function cleanObject(value: unknown): Record<string, string | number | boolean | null> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > 40) return null;
  const output: Record<string, string | number | boolean | null> = {};
  for (const [rawKey, rawValue] of entries) {
    const key = rawKey.trim().slice(0, 60);
    if (!key || key.length > 60 || rawKey.length > 60) return null;
    if (typeof rawValue === "string") output[key] = rawValue.trim().slice(0, 500);
    else if (typeof rawValue === "boolean" || rawValue === null) output[key] = rawValue;
    else if (typeof rawValue === "number" && Number.isFinite(rawValue)) output[key] = rawValue;
    else return null;
  }
  return output;
}

export function registerModuleRoutes(app: FastifyInstance, context: ModuleServerContext) {
  const { pool, isDatabaseReady, resolveDepartmentId, validateMutation, realtime } = context;
  const unavailable = (reply: FastifyReply) => reply.code(503).send({ error: "Group administration is unavailable." });
  const locationGroupManager = (request: FastifyRequest) => request.activeDepartmentRole === "site_admin"
    || (request.activeDepartmentPermissions ?? []).includes("groups_manage");
  const managerGrant = (request: FastifyRequest) => locationGroupManager(request)
    || (request.activeDepartmentModulePermissions?.["group-hierarchy"] ?? []).includes("manage");

  async function canManageGroup(request: FastifyRequest, groupId: string, departmentId: string, db: Pick<PoolClient, "query"> = pool!) {
    if (locationGroupManager(request)) return true;
    const result = await db.query(
      `SELECT 1 WHERE smart_church_group_visible($1, $3, $2) AND ($4::boolean OR EXISTS (
        SELECT 1 FROM department_memberships account
          JOIN group_members member ON member.contact_id=account.contact_id AND member.group_id=$1
         WHERE account.user_id=$2 AND account.department_id=$3 AND member.status='active' AND ${groupLeaderRoleSql}
      ))`,
      [groupId, request.authenticatedUser!.id, departmentId, managerGrant(request)],
    );
    return Boolean(result.rowCount);
  }

  registerGroupNotesReplication(context);
  registerTypedMembershipFields(app, context, canManageGroup);

  app.get("/api/modules/group-hierarchy/leaders", async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    if (!managerGrant(request)) return reply.code(403).send({ error: "Group management access is required." });
    const canSeePrivatePeople = request.activeDepartmentRole === "site_admin"
      || (request.activeDepartmentPermissions ?? []).some((permission) => permission === "people_view_private" || permission === "people_manage");
    const result = await pool.query(
      `SELECT group_row.id AS "groupId",group_row.name AS "groupName",group_row.description AS "groupDescription",
              parent.name AS "parentGroupName",person.id AS "contactId",person.first_name AS "firstName",person.last_name AS "lastName",
              CASE WHEN $2::boolean THEN person.email ELSE NULL END AS email,member.role,member.joined_on AS "joinedOn"
         FROM group_members member
         JOIN church_groups group_row ON group_row.id=member.group_id AND group_row.department_id=$1
         JOIN contacts person ON person.id=member.contact_id AND person.department_id=$1
         LEFT JOIN church_groups parent ON parent.id=group_row.parent_group_id AND parent.department_id=$1
           AND smart_church_group_visible(parent.id, parent.department_id, $3)
        WHERE smart_church_group_visible(group_row.id, group_row.department_id, $3) AND member.status='active'
          AND regexp_replace(lower(member.role),'[^a-z]','','g') IN ('leader','coleader','groupowner','groupmanager')
        ORDER BY lower(group_row.name),lower(member.role),lower(person.last_name),lower(person.first_name),person.id
        LIMIT 5000`,
      [departmentId, canSeePrivatePeople, request.authenticatedUser!.id],
    );
    return result.rows;
  });

  async function setActor(client: PoolClient, departmentId: string, userId: string) {
    await client.query("SELECT set_config('smart_church.actor_id',$1,true)", [userId]);
    await client.query("SELECT set_config('smart_church.department_id',$1,true)", [departmentId]);
  }

  app.get("/api/modules/group-hierarchy/tree", async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const result = await pool.query<TreeRow>(
      `SELECT g.id,g.name,g.description,parent.id AS "parentId",
              count(member.contact_id)::int AS "memberCount",
              count(member.contact_id) FILTER (WHERE member.status='active')::int AS "activeCount",
              (SELECT count(*)::int FROM church_groups child WHERE child.parent_group_id=g.id AND child.department_id=g.department_id
                AND smart_church_group_visible(child.id, child.department_id, $2)) AS "subgroupCount",
              COALESCE(to_jsonb(g)->>'status','active') AS status,
              (g.source_system IN ('churchtools','elvanto')) AS imported
         FROM church_groups g LEFT JOIN group_members member ON member.group_id=g.id
         LEFT JOIN church_groups parent ON parent.id=g.parent_group_id AND parent.department_id=g.department_id
           AND smart_church_group_visible(parent.id, parent.department_id, $2)
        WHERE g.department_id=$1 AND smart_church_group_visible(g.id, g.department_id, $2)
        GROUP BY g.id,parent.id ORDER BY parent.id NULLS FIRST,lower(g.name),g.id`,
      [departmentId, request.authenticatedUser!.id],
    );
    return reply.header("Cache-Control", "private, no-store").send(result.rows);
  });

  app.put<{ Params: { id: string }; Body: { parentId: string | null } }>("/api/modules/group-hierarchy/groups/:id/parent", {
    schema: {
      params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
      body: { type: "object", additionalProperties: false, required: ["parentId"], properties: { parentId: { anyOf: [{ type: "string", format: "uuid" }, { type: "null" }] } } },
    },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId) || !await lockGroupHierarchy(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "This location is read-only." });
      }
      if (!await canManageGroup(request, request.params.id, departmentId, client)) {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "Group management access is required." });
      }
      const id = request.params.id.toLowerCase();
      const parentId = request.body.parentId?.toLowerCase() ?? null;
      const groups = await client.query<{ id: string; source_system: string | null }>(
        `SELECT id,source_system FROM church_groups WHERE department_id=$1 AND id=ANY($2::uuid[])
          AND smart_church_group_visible(id, department_id, $3) ORDER BY id FOR UPDATE`,
        [departmentId, parentId ? [id, parentId] : [id], request.authenticatedUser!.id],
      );
      const group = groups.rows.find((candidate) => candidate.id === id);
      const parent = parentId ? groups.rows.find((candidate) => candidate.id === parentId) : null;
      if (!group || (parentId && !parent)) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: group ? "Parent group not found in this location." : "Group not found." });
      }
      if (group.source_system === "churchtools" || group.source_system === "elvanto"
        || parent?.source_system === "churchtools" || parent?.source_system === "elvanto") {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "Choose locally managed groups." });
      }
      if (parentId && !await isSafeGroupParent(client, departmentId, id, parentId)) {
        await client.query("ROLLBACK");
        return reply.code(400).send({ error: "That parent would create a circular or invalid group hierarchy." });
      }
      await setActor(client, departmentId, request.authenticatedUser!.id);
      await client.query("UPDATE church_groups SET parent_group_id=$1,updated_at=now() WHERE id=$2 AND department_id=$3", [request.body.parentId, request.params.id, departmentId]);
      await client.query("COMMIT");
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
    realtime.publish("core:groups:changed", departmentId, { action: "hierarchy-updated" });
    return { updated: true, parentId: request.body.parentId };
  });

  app.get<{ Params: { id: string }; Querystring: { entityKind?: "membership" } }>("/api/modules/group-hierarchy/groups/:id/history", {
    schema: {
      params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
      querystring: { type: "object", properties: { entityKind: { type: "string", enum: ["membership"] } } },
    },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const group = await pool.query("SELECT 1 WHERE smart_church_group_visible($1, $2, $3)",
      [request.params.id, departmentId, request.authenticatedUser!.id]);
    if (!group.rowCount) return reply.code(404).send({ error: "Group not found." });
    const result = await pool.query(
      `SELECT history.id,history.entity_kind AS "entityKind",history.entity_id AS "entityId",history.action,
              CASE WHEN history.entity_kind='group' THEN
                (CASE WHEN $5::boolean THEN history.before_data ELSE history.before_data - 'public_signup_token' END)
                  - CASE WHEN smart_church_group_visible((history.before_data->>'parent_group_id')::uuid,$1,$4)
                    THEN ARRAY[]::text[] ELSE ARRAY['parent_group_id'] END
                ELSE history.before_data END AS "beforeData",
              CASE WHEN history.entity_kind='group' THEN
                (CASE WHEN $5::boolean THEN history.after_data ELSE history.after_data - 'public_signup_token' END)
                  - CASE WHEN smart_church_group_visible((history.after_data->>'parent_group_id')::uuid,$1,$4)
                    THEN ARRAY[]::text[] ELSE ARRAY['parent_group_id'] END
                ELSE history.after_data END AS "afterData",history.created_at AS "createdAt",
              COALESCE(actor.display_name,'System or imported update') AS "actorName"
         FROM group_hierarchy_history history LEFT JOIN app_users actor ON actor.id=history.actor_user_id
        WHERE history.department_id=$1 AND history.group_id=$2
          AND smart_church_group_visible(history.group_id, history.department_id, $4)
          AND ($3::text IS NULL OR history.entity_kind=$3)
        ORDER BY history.created_at DESC,history.id DESC LIMIT 200`,
      [departmentId, request.params.id, request.query.entityKind ?? null, request.authenticatedUser!.id, locationGroupManager(request)],
    );
    reply.header("Cache-Control", "private, no-store");
    return result.rows;
  });

  const noteAudiences = ["group_members", "group_leaders", "group_managers"] as const;
  const noteAudienceSchema = { type: "string", enum: noteAudiences } as const;
  type NoteAudience = typeof noteAudiences[number];
  const noteRevision = `to_char(note.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
  const notePath = "/api/modules/group-hierarchy/groups/:id/notes";
  const noteWriteConfig = { realtimeBroadcast: false } as const;
  const noteEditParams = { type: "object", additionalProperties: false, required: ["id", "noteId"],
    properties: { id: { type: "string", format: "uuid" }, noteId: { type: "string", format: "uuid" } },
  } as const;
  type NoteParams = { id: string; noteId: string };
  type NoteReadRow = {
    id: string; title: string; body: string; audience: NoteAudience; createdAt: string;
    updatedAt: string; revision: string; authorName: string; createdBy: string | null;
  };

  async function readGroupNotes(request: FastifyRequest<{ Params: { id: string; noteId?: string } }>, reply: FastifyReply) {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    reply.header("Cache-Control", "private, no-store");
    if (!request.authenticatedUser) return reply.code(401).send({ error: "Sign in to view group notes." });
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const { id, noteId } = request.params;
    const actorId = request.authenticatedUser.id;
    const manager = managerGrant(request);
    const result = await pool.query<{ canManage: boolean; canViewMembers: boolean; note: NoteReadRow | null }>(
      `WITH viewer AS (
          SELECT group_row.id,($4::boolean OR COALESCE(membership.leader,false)) AS can_manage,
                 (group_row.status='active' AND COALESCE(membership.active_profile,false)) AS can_view_members
            FROM church_groups group_row
            LEFT JOIN LATERAL (
              SELECT ${groupLeaderRoleSql} AS leader, person.archived_at IS NULL AS active_profile
                FROM department_memberships account
                JOIN group_members member ON member.contact_id=account.contact_id AND member.group_id=group_row.id
                JOIN contacts person ON person.id=account.contact_id AND person.department_id=group_row.department_id
               WHERE account.user_id=$3 AND account.department_id=group_row.department_id AND member.status='active'
            ) membership ON true
           WHERE group_row.department_id=$1 AND group_row.id=$2
             AND smart_church_group_visible(group_row.id, group_row.department_id, $3)
         )
         SELECT viewer.can_manage AS "canManage",viewer.can_view_members AS "canViewMembers",to_jsonb(detail) AS note
           FROM viewer LEFT JOIN LATERAL (
             SELECT note.id,note.title,note.body,note.audience,note.created_at AS "createdAt",note.updated_at AS "updatedAt",
                    ${noteRevision} AS revision,COALESCE(actor.display_name,'Former user') AS "authorName",note.created_by AS "createdBy"
               FROM group_notes note LEFT JOIN app_users actor ON actor.id=note.created_by
              WHERE note.department_id=$1 AND note.group_id=viewer.id AND note.archived_at IS NULL
                AND ($5::uuid IS NULL OR note.id=$5)
                AND ($4::boolean OR (viewer.can_manage AND note.audience<>'group_managers')
                  OR (viewer.can_view_members AND note.audience='group_members'))
              ORDER BY note.created_at DESC,note.id DESC LIMIT 200
           ) detail ON true
           ORDER BY detail."createdAt" DESC,detail.id DESC`,
      [departmentId, id, actorId, manager, noteId ?? null],
    );
    const viewer = result.rows[0];
    if (!viewer) return reply.code(404).send({ error: noteId ? "Group note not found." : "Group not found." });
    const notes = result.rows.flatMap(({ note }) => {
      if (!note) return [];
      const { createdBy, ...details } = note;
      const canChange = manager || (viewer.canManage && createdBy === actorId);
      return [{ ...details, ...(viewer.canManage ? { createdBy } : {}), canEdit: canChange, canArchive: canChange }];
    });
    if (noteId) return notes[0] ?? reply.code(404).send({ error: "Group note not found." });
    return { notes, canView: viewer.canManage || viewer.canViewMembers, canManage: viewer.canManage, canManageAudience: manager };
  }

  app.get<{ Params: { id: string } }>(notePath, {
    schema: { params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } } },
  }, readGroupNotes);
  app.get<{ Params: NoteParams }>(notePath + "/:noteId", { schema: { params: noteEditParams } }, readGroupNotes);

  app.post<{ Params: { id: string }; Body: { title: string; body: string; audience?: NoteAudience } }>(notePath, {
    config: noteWriteConfig,
    schema: {
      params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
      body: { type: "object", additionalProperties: false, required: ["title", "body"], properties: {
        title: { type: "string", minLength: 1, maxLength: 160 }, body: { type: "string", minLength: 1, maxLength: 10000 }, audience: noteAudienceSchema,
      } },
    },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const { id: groupId } = request.params;
    const { audience = "group_leaders" } = request.body;
    const title = request.body.title.trim(), body = request.body.body.trim();
    if (!title || !body || title.includes("\u0000") || body.includes("\u0000")) return reply.code(400).send({ error: "Enter a valid title and note." });
    if (audience === "group_managers" && !managerGrant(request)) {
      return reply.code(403).send({ error: "Only group managers can set a manager-only audience." });
    }
    const client = await pool.connect();
    let note;
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const group = await client.query("SELECT id FROM church_groups WHERE id=$1 AND department_id=$2 FOR SHARE", [groupId, departmentId]);
      if (!group.rowCount) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "Group not found." }); }
      if (!await canManageGroup(request, groupId, departmentId, client)) {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "Group leader access is required to add group notes." });
      }
      const result = await client.query(
        `INSERT INTO group_notes AS note(id,department_id,group_id,title,body,created_by,audience)
         VALUES($1,$2,$3,$4,$5,$6,$7)
         RETURNING id,title,body,audience,created_at AS "createdAt",updated_at AS "updatedAt",${noteRevision} AS revision`,
        [randomUUID(), departmentId, groupId, title, body, request.authenticatedUser!.id, audience],
      );
      note = result.rows[0];
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally { client.release(); }
    if (audience !== "group_managers") realtime.publish("module:group-hierarchy:notes-changed", departmentId);
    return reply.header("Cache-Control", "private, no-store").code(201)
      .send({ ...note, authorName: request.authenticatedUser?.displayName ?? "You", canEdit: true, canArchive: true });
  });

  type NoteEdit = { title: string; body: string; revision: string; audience?: NoteAudience };

  async function changeGroupNote(request: FastifyRequest<{ Params: NoteParams }>, reply: FastifyReply, edit?: NoteEdit) {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const { id: groupId, noteId } = request.params;
    const actorId = request.authenticatedUser!.id;
    const isManager = managerGrant(request);
    const title = edit?.title.trim(), body = edit?.body.trim();
    if (edit && (!title || !body || title.includes("\u0000") || body.includes("\u0000"))) {
      return reply.code(400).send({ error: "Enter a valid title and note." });
    }
    if (edit?.audience === "group_managers" && !isManager) {
      return reply.code(403).send({ error: "Only group managers can set a manager-only audience." });
    }
    const client = await pool.connect();
    let notifyViewers = false;
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const group = await client.query("SELECT id FROM church_groups WHERE id=$1 AND department_id=$2 FOR SHARE", [groupId, departmentId]);
      if (!group.rowCount) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "Group not found." }); }
      if (!await canManageGroup(request, groupId, departmentId, client)) {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "Group leader access is required to change group notes." });
      }
      const values = [noteId, groupId, departmentId, actorId, isManager];
      const note = await client.query<{ revision: string; audience: NoteAudience }>(
        `SELECT ${noteRevision} AS revision,note.audience FROM group_notes note
          WHERE note.id=$1 AND note.group_id=$2 AND note.department_id=$3 AND note.archived_at IS NULL
            AND (note.audience<>'group_managers' OR $5::boolean)
            AND (note.created_by=$4 OR $5::boolean) FOR UPDATE`,
        values,
      );
      if (!note.rowCount) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "Note not found or you cannot change it." });
      }
      if (edit && edit.revision !== note.rows[0].revision) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "This note changed. Reload it and try your edit again." });
      }
      const previousAudience = note.rows[0].audience;
      const audience = edit?.audience ?? previousAudience;
      notifyViewers = previousAudience !== "group_managers" || audience !== "group_managers";
      if (edit) {
        await client.query(
          `UPDATE group_notes SET title=$4,body=$5,audience=$6,updated_at=GREATEST(clock_timestamp(),updated_at+interval '1 microsecond')
            WHERE id=$1 AND group_id=$2 AND department_id=$3`,
          [noteId, groupId, departmentId, title, body, audience],
        );
      } else {
        await client.query(
          "UPDATE group_notes SET archived_at=now(),archived_by=$4,updated_at=now() WHERE id=$1 AND group_id=$2 AND department_id=$3",
          [noteId, groupId, departmentId, actorId],
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally { client.release(); }
    if (notifyViewers) realtime.publish("module:group-hierarchy:notes-changed", departmentId);
    return edit ? { edited: true } : { archived: true };
  }

  app.put<{ Params: NoteParams; Body: NoteEdit }>(notePath + "/:noteId", {
    config: noteWriteConfig,
    schema: { params: noteEditParams, body: {
      type: "object", additionalProperties: false, required: ["title", "body", "revision"],
      properties: {
        title: { type: "string", minLength: 1, maxLength: 160 }, body: { type: "string", minLength: 1, maxLength: 10000 },
        audience: noteAudienceSchema,
        revision: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{6}Z$" },
      },
    } },
  }, (request, reply) => changeGroupNote(request, reply, request.body));

  app.delete<{ Params: NoteParams }>(notePath + "/:noteId", {
    config: noteWriteConfig,
    schema: { params: noteEditParams },
  }, (request, reply) => changeGroupNote(request, reply));

  app.get<{ Params: { id: string } }>("/api/modules/group-hierarchy/groups/:id/members", {
    schema: { params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } } },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const group = await pool.query("SELECT 1 WHERE smart_church_group_visible($1, $2, $3)",
      [request.params.id, departmentId, request.authenticatedUser!.id]);
    if (!group.rowCount) return reply.code(404).send({ error: "Group not found." });
    const result = await pool.query(
      `SELECT person.id AS "contactId",person.first_name AS "firstName",person.last_name AS "lastName",person.email,
              member.role,member.status,member.joined_on AS "joinedOn",COALESCE(custom.custom_fields,'{}'::jsonb) AS "customFields"
         FROM group_members member JOIN contacts person ON person.id=member.contact_id AND person.department_id=$1
         LEFT JOIN group_membership_custom_fields custom ON custom.group_id=member.group_id AND custom.contact_id=member.contact_id AND custom.department_id=$1
        WHERE member.group_id=$2 AND smart_church_group_visible(member.group_id, $1, $3)
        ORDER BY lower(person.last_name),lower(person.first_name),person.id`,
      [departmentId, request.params.id, request.authenticatedUser!.id],
    );
    return reply.header("Cache-Control", "private, no-store").send(result.rows);
  });

  app.put<{ Params: { groupId: string; contactId: string }; Body: { role: string; status: "active" | "paused" | "waitlist"; joinedOn?: string | null; customFields?: Record<string, unknown> } }>("/api/modules/group-hierarchy/groups/:groupId/members/:contactId", {
    schema: {
      params: { type: "object", additionalProperties: false, required: ["groupId", "contactId"], properties: { groupId: { type: "string", format: "uuid" }, contactId: { type: "string", format: "uuid" } } },
      body: { type: "object", additionalProperties: false, required: ["role", "status"], properties: { role: { type: "string", minLength: 1, maxLength: 80 }, status: { type: "string", enum: ["active", "paused", "waitlist"] }, joinedOn: { anyOf: [{ type: "string", format: "date" }, { type: "null" }] }, customFields: { type: "object", maxProperties: 40 } } },
    },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    if (!await canManageGroup(request, request.params.groupId, departmentId)) return reply.code(403).send({ error: "Group management access is required." });
    const group = await pool.query<{ source_system: string | null }>("SELECT source_system FROM church_groups WHERE id=$1 AND department_id=$2", [request.params.groupId, departmentId]);
    if (!group.rowCount) return reply.code(404).send({ error: "Group not found." });
    if (group.rows[0].source_system === "churchtools" || group.rows[0].source_system === "elvanto") return reply.code(403).send({ error: "This membership is managed by an external sync." });
    const fields = cleanObject(request.body.customFields ?? {});
    if (!fields) return reply.code(400).send({ error: "Custom fields must be a small object of text, number, or yes/no values." });
    const client = await pool.connect();
    let result;
    try {
      await client.query("BEGIN");
      await setActor(client, departmentId, request.authenticatedUser!.id);
      const before = await client.query(
        `SELECT member.group_id AS "groupId",member.contact_id AS "contactId",member.role,member.status,member.joined_on AS "joinedOn",COALESCE(custom.custom_fields,'{}'::jsonb) AS "customFields"
           FROM group_members member LEFT JOIN group_membership_custom_fields custom ON custom.group_id=member.group_id AND custom.contact_id=member.contact_id AND custom.department_id=$3
          WHERE member.group_id=$1 AND member.contact_id=$2 FOR UPDATE OF member`,
        [request.params.groupId, request.params.contactId, departmentId],
      );
      if (!before.rowCount) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "Group membership not found." }); }
      result = await client.query(
        `UPDATE group_members membership SET role=$4,status=$5,joined_on=$6,auto_managed=FALSE
          FROM contacts person WHERE membership.group_id=$1 AND membership.contact_id=$2 AND person.id=membership.contact_id AND person.department_id=$3
          RETURNING membership.group_id AS "groupId",membership.contact_id AS "contactId",membership.role,membership.status,membership.joined_on AS "joinedOn"`,
        [request.params.groupId, request.params.contactId, departmentId, request.body.role.trim(), request.body.status, request.body.joinedOn ?? null],
      );
      if (!result.rowCount) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "Group membership not found." }); }
      await client.query(
        `INSERT INTO group_membership_custom_fields(department_id,group_id,contact_id,custom_fields,updated_by,updated_at)
         VALUES($1,$2,$3,$4::jsonb,$5,now())
         ON CONFLICT(group_id,contact_id) DO UPDATE SET custom_fields=EXCLUDED.custom_fields,updated_by=EXCLUDED.updated_by,updated_at=now()`,
        [departmentId, request.params.groupId, request.params.contactId, JSON.stringify(fields), request.authenticatedUser!.id],
      );
      await client.query(
        `INSERT INTO group_hierarchy_history(id,department_id,group_id,actor_user_id,entity_kind,entity_id,action,before_data,after_data)
         VALUES($1,$2,$3,$4,'membership',$5,'updated',$6::jsonb,$7::jsonb)`,
        [randomUUID(), departmentId, request.params.groupId, request.authenticatedUser!.id, request.params.contactId, JSON.stringify(before.rows[0]), JSON.stringify({ ...result.rows[0], customFields: fields })],
      );
      await client.query("COMMIT");
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
    realtime.publish("core:groups:changed", departmentId, { action: "membership-updated" });
    return { ...result.rows[0], customFields: fields };
  });

  app.patch<{ Params: { groupId: string }; Body: { contactIds: string[]; role?: string; status?: "active" | "paused" | "waitlist" } }>("/api/modules/group-hierarchy/groups/:groupId/members", {
    schema: {
      params: { type: "object", required: ["groupId"], properties: { groupId: { type: "string", format: "uuid" } } },
      body: { type: "object", additionalProperties: false, required: ["contactIds"], properties: {
        contactIds: { type: "array", minItems: 1, maxItems: 100, uniqueItems: true, items: { type: "string", format: "uuid" } },
        role: { type: "string", minLength: 1, maxLength: 80 },
        status: { type: "string", enum: ["active", "paused", "waitlist"] },
      } },
    },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const { groupId } = request.params;
    const { contactIds, status } = request.body;
    const role = request.body.role?.trim();
    if (role === "" || (role === undefined && status === undefined)) {
      return reply.code(400).send({ error: "Choose a role, a status, or both." });
    }
    if (!await canManageGroup(request, groupId, departmentId)) {
      return reply.code(403).send({ error: "Group management access is required." });
    }
    const client = await pool.connect();
    let updated = 0;
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "This location is not available for writing." });
      }
      const group = await client.query<{ source_system: string | null }>(
        "SELECT source_system FROM church_groups WHERE id=$1 AND department_id=$2 FOR SHARE",
        [groupId, departmentId],
      );
      if (!group.rowCount || group.rows[0].source_system === "churchtools" || group.rows[0].source_system === "elvanto") {
        await client.query("ROLLBACK");
        return reply.code(group.rowCount ? 403 : 404).send({ error: group.rowCount ? "This group is managed by an external sync." : "Group not found." });
      }
      const members = await client.query(
        `SELECT member.contact_id FROM group_members member JOIN contacts person ON person.id=member.contact_id
          WHERE member.group_id=$1 AND person.department_id=$2 AND member.contact_id=ANY($3::uuid[])
          ORDER BY member.contact_id FOR UPDATE OF member`,
        [groupId, departmentId, contactIds],
      );
      if (members.rowCount !== contactIds.length) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "Some selected memberships are no longer in this group. Refresh the roster and try again." });
      }
      // The membership audit trigger captures each changed row and the transaction actor.
      await setActor(client, departmentId, request.authenticatedUser!.id);
      const result = await client.query(
        `UPDATE group_members SET role=COALESCE($3::text,role),status=COALESCE($4::text,status),auto_managed=FALSE
          WHERE group_id=$1 AND contact_id=ANY($2::uuid[])
            AND (($3::text IS NOT NULL AND role IS DISTINCT FROM $3::text)
              OR ($4::text IS NOT NULL AND status IS DISTINCT FROM $4::text))`,
        [groupId, contactIds, role ?? null, status ?? null],
      );
      updated = result.rowCount ?? 0;
      await client.query("COMMIT");
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
    if (updated) realtime.publish("core:groups:changed", departmentId, { action: "membership-bulk-updated" });
    return { updated };
  });

  app.put<{ Params: { id: string }; Body: { rules: Array<{ contactStatus: "member" | "visitor"; enabled: boolean }> } }>("/api/modules/group-hierarchy/groups/:id/membership-rules", {
    schema: {
      params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
      body: { type: "object", additionalProperties: false, required: ["rules"], properties: { rules: { type: "array", maxItems: 2, items: { type: "object", additionalProperties: false, required: ["contactStatus", "enabled"], properties: { contactStatus: { type: "string", enum: ["member", "visitor"] }, enabled: { type: "boolean" } } } } } },
    },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    if (!await canManageGroup(request, request.params.id, departmentId)) return reply.code(403).send({ error: "Group management access is required." });
    if (new Set(request.body.rules.map((rule) => rule.contactStatus)).size !== request.body.rules.length) return reply.code(400).send({ error: "Only one rule per person status is allowed." });
    const group = await pool.query<{ source_system: string | null }>("SELECT source_system FROM church_groups WHERE id=$1 AND department_id=$2", [request.params.id, departmentId]);
    if (!group.rowCount) return reply.code(404).send({ error: "Group not found." });
    if (group.rows[0].source_system === "churchtools" || group.rows[0].source_system === "elvanto") return reply.code(403).send({ error: "Automatic membership is disabled for externally managed groups." });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('smart_church.actor_id',$1,true)", [request.authenticatedUser!.id]);
      await client.query("DELETE FROM group_membership_rules WHERE department_id=$1 AND group_id=$2", [departmentId, request.params.id]);
      for (const rule of request.body.rules) {
        await client.query("INSERT INTO group_membership_rules(id,department_id,group_id,contact_status,enabled,created_by) VALUES($1,$2,$3,$4,$5,$6)", [randomUUID(), departmentId, request.params.id, rule.contactStatus, rule.enabled, request.authenticatedUser!.id]);
      }
      await client.query(
        `DELETE FROM group_members member WHERE member.group_id=$1 AND member.auto_managed=TRUE
          AND NOT EXISTS (SELECT 1 FROM contacts person JOIN group_membership_rules rule ON rule.department_id=person.department_id AND rule.group_id=member.group_id AND rule.enabled=TRUE AND rule.contact_status=person.status WHERE person.id=member.contact_id)`,
        [request.params.id],
      );
      await client.query(
        `INSERT INTO group_members(group_id,contact_id,role,status,joined_on,auto_managed)
         SELECT $1,person.id,'Member','active',CURRENT_DATE,TRUE FROM contacts person JOIN group_membership_rules rule ON rule.department_id=person.department_id AND rule.group_id=$1 AND rule.enabled=TRUE AND rule.contact_status=person.status
         WHERE person.department_id=$2 ON CONFLICT(group_id,contact_id) DO NOTHING`,
        [request.params.id, departmentId],
      );
      await client.query("COMMIT");
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
    realtime.publish("core:groups:changed", departmentId, { action: "membership-rules-updated" });
    return { rules: request.body.rules };
  });

  app.get<{ Params: { id: string } }>("/api/modules/group-hierarchy/groups/:id/membership-rules", {
    schema: { params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } } },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const group = await pool.query("SELECT 1 WHERE smart_church_group_visible($1, $2, $3)",
      [request.params.id, departmentId, request.authenticatedUser!.id]);
    if (!group.rowCount) return reply.code(404).send({ error: "Group not found." });
    const result = await pool.query(`SELECT contact_status AS "contactStatus",enabled FROM group_membership_rules
      WHERE department_id=$1 AND group_id=$2 AND smart_church_group_visible(group_id, department_id, $3) ORDER BY contact_status`,
      [departmentId, request.params.id, request.authenticatedUser!.id]);
    return reply.header("Cache-Control", "private, no-store").send(result.rows);
  });

  app.get<{ Params: { groupId: string } }>("/api/modules/group-hierarchy/groups/:groupId/invitations", {
    schema: { params: { type: "object", additionalProperties: false, required: ["groupId"], properties: { groupId: { type: "string", format: "uuid" } } } },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const group = await pool.query("SELECT 1 WHERE smart_church_group_visible($1, $2, $3)",
      [request.params.groupId, departmentId, request.authenticatedUser!.id]);
    if (!group.rowCount) return reply.code(404).send({ error: "Group not found." });
    if (!await canManageGroup(request, request.params.groupId, departmentId)) return { invitations: [], canManage: false };
    const result = await pool.query(
      `SELECT invitation.id,invitation.contact_id AS "contactId",
              person.first_name AS "firstName",person.last_name AS "lastName",
              invitation.created_at AS "createdAt",invitation.expires_at AS "expiresAt",
              invitation.accepted_at AS "acceptedAt",invitation.revoked_at AS "revokedAt",
              CASE WHEN invitation.accepted_at IS NOT NULL THEN 'accepted'
                   WHEN invitation.revoked_at IS NOT NULL THEN 'revoked'
                   WHEN invitation.expires_at<=now() THEN 'expired' ELSE 'pending' END AS status
         FROM group_hierarchy_invitations invitation
         JOIN contacts person ON person.id=invitation.contact_id AND person.department_id=invitation.department_id
        WHERE invitation.department_id=$1 AND invitation.group_id=$2
          AND smart_church_group_visible(invitation.group_id, invitation.department_id, $3)
        ORDER BY invitation.created_at DESC,invitation.id DESC LIMIT 200`,
      [departmentId, request.params.groupId, request.authenticatedUser!.id],
    );
    return reply.header("Cache-Control", "private, no-store").send({ invitations: result.rows, canManage: true });
  });

  app.post<{ Params: { groupId: string }; Body: { contactId: string } }>("/api/modules/group-hierarchy/groups/:groupId/invitations", {
    schema: {
      params: { type: "object", additionalProperties: false, required: ["groupId"], properties: { groupId: { type: "string", format: "uuid" } } },
      body: { type: "object", additionalProperties: false, required: ["contactId"], properties: { contactId: { type: "string", format: "uuid" } } },
    },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    if (!await canManageGroup(request, request.params.groupId, departmentId)) return reply.code(403).send({ error: "Group management access is required." });
    const candidate = await pool.query("SELECT person.id FROM contacts person JOIN church_groups g ON g.department_id=person.department_id WHERE person.id=$1 AND person.department_id=$2 AND g.id=$3", [request.body.contactId, departmentId, request.params.groupId]);
    if (!candidate.rowCount) return reply.code(404).send({ error: "Choose a person in this location and group." });
    const token = randomUUID();
    const result = await pool.query(
      `INSERT INTO group_hierarchy_invitations(id,department_id,group_id,contact_id,token_hash,created_by,expires_at)
       VALUES($1,$2,$3,$4,$5,$6,now()+interval '14 days') RETURNING id,expires_at AS "expiresAt"`,
      [randomUUID(), departmentId, request.params.groupId, request.body.contactId, createHash("sha256").update(token).digest("hex"), request.authenticatedUser!.id],
    );
    return reply.code(201).send({ id: result.rows[0].id, expiresAt: result.rows[0].expiresAt, invitationToken: token });
  });

  app.post<{ Params: { token: string } }>("/api/modules/group-hierarchy/invitations/:token/accept", {
    schema: { params: { type: "object", additionalProperties: false, required: ["token"], properties: { token: { type: "string", format: "uuid" } } } },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const tokenHash = createHash("sha256").update(request.params.token).digest("hex");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const invitation = await client.query<{ id: string; group_id: string; contact_id: string }>(
        "SELECT id,group_id,contact_id FROM group_hierarchy_invitations WHERE token_hash=$1 AND department_id=$2 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>now() FOR UPDATE",
        [tokenHash, departmentId],
      );
      if (!invitation.rowCount) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "This invitation is unavailable or has expired." }); }
      const account = await client.query("SELECT 1 FROM department_memberships WHERE user_id=$1 AND department_id=$2 AND contact_id=$3", [request.authenticatedUser!.id, departmentId, invitation.rows[0].contact_id]);
      if (!account.rowCount) { await client.query("ROLLBACK"); return reply.code(403).send({ error: "Sign in with the account linked to the invited person." }); }
      await client.query("SELECT set_config('smart_church.actor_id',$1,true)", [request.authenticatedUser!.id]);
      await client.query("INSERT INTO group_members(group_id,contact_id,role,status,joined_on) VALUES($1,$2,'Member','active',CURRENT_DATE) ON CONFLICT(group_id,contact_id) DO NOTHING", [invitation.rows[0].group_id, invitation.rows[0].contact_id]);
      await client.query("UPDATE group_hierarchy_invitations SET accepted_at=now() WHERE id=$1", [invitation.rows[0].id]);
      await client.query("COMMIT");
      realtime.publish("core:groups:changed", departmentId, { action: "invitation-accepted" });
      return { accepted: true, groupId: invitation.rows[0].group_id };
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  });

  app.delete<{ Params: { groupId: string; invitationId: string } }>("/api/modules/group-hierarchy/groups/:groupId/invitations/:invitationId", {
    schema: { params: { type: "object", additionalProperties: false, required: ["groupId", "invitationId"], properties: { groupId: { type: "string", format: "uuid" }, invitationId: { type: "string", format: "uuid" } } } },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    if (!await canManageGroup(request, request.params.groupId, departmentId)) return reply.code(403).send({ error: "Group management access is required." });
    const result = await pool.query("UPDATE group_hierarchy_invitations SET revoked_at=now() WHERE id=$1 AND group_id=$2 AND department_id=$3 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING id", [request.params.invitationId, request.params.groupId, departmentId]);
    if (!result.rowCount) return reply.code(404).send({ error: "Pending invitation not found." });
    return { revoked: true };
  });
}
