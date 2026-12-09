import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { LocationPermission } from "@smart-church/contracts";
import type { ModuleServerContext } from "../module-sdk.js";

type Department = (request: FastifyRequest, reply: FastifyReply, permission?: LocationPermission) => Promise<string | null>;
type TagInput = { name: string; color: string; description?: string };
type Tag = Required<TagInput> & { id: string };
type GroupTagAssignment = { tagIds: string[]; expectedTagIds: string[] };

const uuid = { type: "string", format: "uuid" } as const;
const definition = { name: { type: "string", minLength: 1, maxLength: 80 }, color: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
  description: { type: "string", maxLength: 500 } } as const;
const tagParams = { type: "object", additionalProperties: false, required: ["tagId"], properties: { tagId: uuid } } as const;
const groupParams = { type: "object", additionalProperties: false, required: ["groupId"], properties: { groupId: uuid } } as const;

export const groupTagIdsSchema = { type: "array", maxItems: 50, uniqueItems: true, items: uuid } as const;

export function normalizeGroupTagIds(input: string[]) {
  const ids = input.map(id => id.toLowerCase()).sort();
  return new Set(ids).size === ids.length ? ids : null;
}

export async function lockGroupTagCatalog(client: Pick<PoolClient, "query">, departmentId: string) {
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`group-tags:${departmentId}`]);
}

export async function groupTagIdsExist(client: Pick<PoolClient, "query">, departmentId: string, ids: string[]) {
  if (!ids.length) return true;
  const result = await client.query(
    "SELECT id FROM group_tag_definitions WHERE department_id=$1 AND id=ANY($2::uuid[])", [departmentId, ids],
  );
  return result.rowCount === ids.length;
}

async function lockGroup(client: PoolClient, departmentId: string, groupId: string) {
  const found = await client.query("SELECT 1 FROM church_groups WHERE department_id=$1 AND id=$2 FOR KEY SHARE", [departmentId, groupId]);
  return found.rowCount === 1;
}

async function groupTags(client: PoolClient, departmentId: string, groupId: string) {
  const { rows } = await client.query<{ tagId: string }>(
    'SELECT tag_id AS "tagId" FROM group_tag_assignments WHERE department_id=$1 AND group_id=$2 ORDER BY tag_id',
    [departmentId, groupId],
  );
  return rows.map(row => row.tagId);
}

function validDefinition(input: TagInput) {
  const name = input.name.trim();
  const description = (input.description ?? "").trim().replace(/\r\n?/g, "\n");
  if (!name || /\p{Cc}/u.test(name) || /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/u.test(description)
    || input.color.length !== 7 || !/^#[0-9a-f]{6}$/i.test(input.color)) return null;
  return { name, description, color: input.color.toLowerCase() };
}

export function registerGroupTags(routes: FastifyInstance, context: ModuleServerContext, department: Department) {
  const path = "/api/groups/tags";
  routes.get(path, async (request, reply) => {
    const departmentId = await department(request, reply);
    if (!departmentId) return reply;
    const { rows } = await context.pool!.query<Tag>(
      "SELECT id,name,color,description FROM group_tag_definitions WHERE department_id=$1 ORDER BY lower(name),id", [departmentId],
    );
    return reply.header("Cache-Control", "private, no-store").send(rows);
  });

  async function write(request: FastifyRequest, reply: FastifyReply, apply: (client: PoolClient, departmentId: string) => Promise<unknown>) {
    if (!context.validateMutation(request, reply)) return reply;
    const departmentId = await department(request, reply, "groups_manage");
    if (!departmentId) return reply;
    const client = await context.pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      await lockGroupTagCatalog(client, departmentId);
      const result = await apply(client, departmentId);
      await client.query(reply.statusCode >= 400 ? "ROLLBACK" : "COMMIT");
      return reply.header("Cache-Control", "private, no-store").send(result);
    } catch (error) {
      await client.query("ROLLBACK");
      if ((error as { code?: string } | null)?.code === "23505") return reply.code(409).send({ error: "A group tag already uses this name." });
      throw error;
    } finally { client.release(); }
  }

  routes.post<{ Body: TagInput & { groupId?: string } }>(path, {
    schema: { body: { type: "object", additionalProperties: false, required: ["name", "color"], properties: { ...definition, groupId: uuid } } },
  }, (request, reply) => write(request, reply, async (client, departmentId) => {
    const tag = validDefinition(request.body);
    if (!tag) { reply.code(400); return { error: "Enter a valid group tag name and description." }; }
    const groupId = request.body.groupId;
    if (groupId) {
      if (!await lockGroup(client, departmentId, groupId)) { reply.code(404); return { error: "Group not found." }; }
      if ((await groupTags(client, departmentId, groupId)).length >= groupTagIdsSchema.maxItems) {
        reply.code(409);
        return { error: "This group already has 50 tags." };
      }
    }
    const id = randomUUID();
    await client.query("INSERT INTO group_tag_definitions (id,department_id,name,color,description) VALUES($1,$2,$3,$4,$5)",
      [id, departmentId, tag.name, tag.color, tag.description]);
    if (groupId) await client.query("INSERT INTO group_tag_assignments (department_id,group_id,tag_id) VALUES($1,$2,$3)", [departmentId, groupId, id]);
    reply.code(201);
    return { id, ...tag };
  }));

  routes.put<{ Params: { tagId: string }; Body: TagInput }>(path + "/:tagId", {
    schema: { params: tagParams, body: { type: "object", additionalProperties: false, required: ["name", "color"], properties: definition } },
  }, (request, reply) => write(request, reply, async (client, departmentId) => {
    const tag = validDefinition(request.body);
    if (!tag) { reply.code(400); return { error: "Enter a valid group tag name and description." }; }
    const { rows: [updated] } = await client.query<Tag>(
      "UPDATE group_tag_definitions SET name=$3,color=$4,description=$5 WHERE department_id=$1 AND id=$2 RETURNING id,name,color,description",
      [departmentId, request.params.tagId, tag.name, tag.color, tag.description],
    );
    if (!updated) { reply.code(404); return { error: "Group tag not found." }; }
    return updated;
  }));

  routes.delete<{ Params: { tagId: string } }>(path + "/:tagId", { schema: { params: tagParams } }, (request, reply) =>
    write(request, reply, async (client, departmentId) => {
      const { tagId } = request.params;
      const result = await client.query("DELETE FROM group_tag_definitions WHERE department_id=$1 AND id=$2", [departmentId, tagId]);
      if (!result.rowCount) { reply.code(404); return { error: "Group tag not found." }; }
      await client.query("UPDATE group_directory_views SET tag_id_filter=array_remove(tag_id_filter,$2::uuid),updated_at=now() WHERE department_id=$1 AND $2::uuid=ANY(tag_id_filter)", [departmentId, tagId]);
      reply.code(204);
      return undefined;
    }));

  routes.put<{ Params: { groupId: string }; Body: GroupTagAssignment }>("/api/groups/:groupId/tags", {
    schema: { params: groupParams, body: { type: "object", additionalProperties: false, required: ["tagIds", "expectedTagIds"],
      properties: { tagIds: groupTagIdsSchema, expectedTagIds: groupTagIdsSchema } } },
  }, (request, reply) => write(request, reply, async (client, departmentId) => {
    const { groupId } = request.params;
    const tagIds = normalizeGroupTagIds(request.body.tagIds);
    const expectedTagIds = normalizeGroupTagIds(request.body.expectedTagIds);
    if (!tagIds || !expectedTagIds) { reply.code(400); return { error: "Choose distinct group tags." }; }
    if (!await lockGroup(client, departmentId, groupId)) { reply.code(404); return { error: "Group not found." }; }
    const current = await groupTags(client, departmentId, groupId);
    if (current.length !== expectedTagIds.length || current.some((id, index) => id !== expectedTagIds[index])) {
      reply.code(409);
      return { error: "The group tags have changed. Reload the group before saving." };
    }
    if (!await groupTagIdsExist(client, departmentId, tagIds)) { reply.code(400); return { error: "Choose tags from this location." }; }
    await client.query("DELETE FROM group_tag_assignments WHERE department_id=$1 AND group_id=$2 AND NOT (tag_id=ANY($3::uuid[]))",
      [departmentId, groupId, tagIds]);
    await client.query(
      `INSERT INTO group_tag_assignments (department_id,group_id,tag_id)
       SELECT $1,$2,id FROM unnest($3::uuid[]) selected(id) ON CONFLICT DO NOTHING`, [departmentId, groupId, tagIds],
    );
    return { tagIds };
  }));
}
