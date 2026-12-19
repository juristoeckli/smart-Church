import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { groupCatalogWriter, type GroupCatalogDepartment } from "./group-directory-catalog.js";
import { groupTagIdsSchema, normalizeGroupTagIds } from "./group-tags.js";

type Kind = "target" | "age";
type Definition = { id: string; kind: Kind; name: string; sortOrder: number };
type Audience = { targetGroupId: string | null; ageGroupIds: string[] };
type SelectedGroup = { groupId: string; expectedTargetGroupId: string | null; expectedAgeGroupIds: string[] };
type AssignmentRow = Audience & { id: string };
type AssignmentInput = Audience & Omit<SelectedGroup, "groupId">;

const kindSchema = { type: "string", enum: ["target", "age"] } as const;
const uuid = { type: "string", format: "uuid" } as const;
export const targetGroupIdSchema = { type: ["string", "null"], format: "uuid" } as const;
export const ageGroupIdsSchema = groupTagIdsSchema;
const catalogOrderSchema = { type: "array", uniqueItems: true, maxItems: 10000, items: uuid } as const;
const nameSchema = { type: "string", minLength: 1, maxLength: 80 } as const;
const catalogParams = { type: "object", additionalProperties: false, required: ["id"], properties: { id: uuid } } as const;
const groupParams = { type: "object", additionalProperties: false, required: ["groupId"], properties: { groupId: uuid } } as const;

function sameIds(left: string[], right: string[]) {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

function normalizedName(input: string) {
  const name = input.trim();
  return name && !/\p{Cc}/u.test(name) ? name : null;
}

export async function groupAudienceChoicesExist(db: Pick<PoolClient, "query">, departmentId: string, kind: Kind, ids: string[]) {
  if (!ids.length) return true;
  const found = await db.query(
    "SELECT id FROM group_audience_definitions WHERE department_id=$1 AND kind=$2 AND id=ANY($3::uuid[])",
    [departmentId, kind, ids],
  );
  return found.rowCount === ids.length;
}

async function changeAssignments(
  db: PoolClient, reply: FastifyReply, departmentId: string, changes: Partial<Audience>, groups: SelectedGroup[],
) {
  if (changes.targetGroupId === undefined && changes.ageGroupIds === undefined) {
    reply.code(400);
    return { error: "Choose at least one audience field to change." };
  }
  const expected = new Map<string, Audience>();
  for (const group of groups) {
    const id = group.groupId.toLowerCase();
    const ages = normalizeGroupTagIds(group.expectedAgeGroupIds);
    if (!ages || expected.has(id)) {
      reply.code(400);
      return { error: "Choose each group and age group only once." };
    }
    expected.set(id, { targetGroupId: group.expectedTargetGroupId?.toLowerCase() ?? null, ageGroupIds: ages });
  }
  const targetGroupId = changes.targetGroupId?.toLowerCase() ?? changes.targetGroupId;
  const ageGroupIds = changes.ageGroupIds === undefined ? undefined : normalizeGroupTagIds(changes.ageGroupIds);
  if (ageGroupIds === null
    || (targetGroupId && !await groupAudienceChoicesExist(db, departmentId, "target", [targetGroupId]))
    || (ageGroupIds && !await groupAudienceChoicesExist(db, departmentId, "age", ageGroupIds))) {
    reply.code(400);
    return { error: "Choose distinct target and age groups from this location." };
  }
  const { rows } = await db.query<AssignmentRow>(
    `SELECT group_row.id,
            (SELECT definition_id FROM group_audience_assignments WHERE department_id=$1 AND group_id=group_row.id AND kind='target') AS "targetGroupId",
            ARRAY(SELECT definition_id FROM group_audience_assignments WHERE department_id=$1 AND group_id=group_row.id AND kind='age'
                  ORDER BY definition_id) AS "ageGroupIds"
       FROM church_groups group_row
      WHERE group_row.department_id=$1 AND group_row.id=ANY($2::uuid[])
      ORDER BY group_row.id FOR KEY SHARE OF group_row`,
    [departmentId, [...expected.keys()]],
  );
  if (rows.length !== expected.size) {
    reply.code(404);
    return { error: "A selected group was not found in this location." };
  }
  if (rows.some(({ id, targetGroupId: currentTarget, ageGroupIds: currentAges }) => {
    const original = expected.get(id)!;
    return original.targetGroupId !== currentTarget || !sameIds(original.ageGroupIds, currentAges);
  })) {
    reply.code(409);
    return { error: "The group audiences changed. Reload the groups before saving." };
  }

  const targetChanges = targetGroupId === undefined ? [] : rows.filter(row => row.targetGroupId !== targetGroupId).map(row => row.id);
  const ageChanges = ageGroupIds === undefined ? [] : rows.filter(row => !sameIds(row.ageGroupIds, ageGroupIds)).map(row => row.id);
  if (targetChanges.length || ageChanges.length) {
    await db.query(
      `DELETE FROM group_audience_assignments WHERE department_id=$1
        AND ((kind='target' AND group_id=ANY($2::uuid[])) OR (kind='age' AND group_id=ANY($3::uuid[])))`,
      [departmentId, targetChanges, ageChanges],
    );
    await db.query(
      `INSERT INTO group_audience_assignments(department_id,group_id,definition_id,kind)
       SELECT $1::uuid,id,$4::uuid,'target' FROM unnest($2::uuid[]) selected(id) WHERE $4::uuid IS NOT NULL
       UNION ALL
       SELECT $1::uuid,id,definition_id,'age' FROM unnest($3::uuid[]) selected(id) CROSS JOIN unnest($5::uuid[]) choices(definition_id)`,
      [departmentId, targetChanges, ageChanges, targetGroupId ?? null, ageGroupIds ?? []],
    );
  }
  return { updatedCount: new Set([...targetChanges, ...ageChanges]).size, targetGroupId, ageGroupIds };
}

export function registerGroupAudiences(routes: FastifyInstance, context: ModuleServerContext, department: GroupCatalogDepartment) {
  const path = "/api/groups/audiences";
  const write = groupCatalogWriter(context, department, "This audience catalog already uses that name.");
  routes.get(path, async (request, reply) => {
    const departmentId = await department(request, reply);
    if (!departmentId) return reply;
    const { rows } = await context.pool!.query<Definition>(
      'SELECT id,kind,name,sort_order AS "sortOrder" FROM group_audience_definitions WHERE department_id=$1 ORDER BY kind,sort_order,lower(name),id',
      [departmentId],
    );
    return reply.header("Cache-Control", "private, no-store").send(rows);
  });

  routes.post<{ Body: { kind: Kind; name: string } }>(path, {
    schema: { body: { type: "object", additionalProperties: false, required: ["kind", "name"], properties: { kind: kindSchema, name: nameSchema } } },
  }, (request, reply) => write(request, reply, async (db, departmentId) => {
    const { kind } = request.body;
    const name = normalizedName(request.body.name);
    if (!name) { reply.code(400); return { error: "Enter a valid audience name." }; }
    const { rows: [definition] } = await db.query<Definition>(
      `INSERT INTO group_audience_definitions(id,department_id,kind,name,sort_order)
       SELECT $1,$2,$3,$4,COALESCE(max(sort_order),-1)+1 FROM group_audience_definitions WHERE department_id=$2 AND kind=$3
       RETURNING id,kind,name,sort_order AS "sortOrder"`,
      [randomUUID(), departmentId, kind, name],
    );
    reply.code(201);
    return definition;
  }));

  routes.put<{ Params: { id: string }; Body: { name: string } }>(path + "/:id", {
    schema: { params: catalogParams, body: { type: "object", additionalProperties: false, required: ["name"], properties: { name: nameSchema } } },
  }, (request, reply) => write(request, reply, async (db, departmentId) => {
    const name = normalizedName(request.body.name);
    if (!name) { reply.code(400); return { error: "Enter a valid audience name." }; }
    const { rows: [definition] } = await db.query<Definition>(
      'UPDATE group_audience_definitions SET name=$3 WHERE department_id=$1 AND id=$2 RETURNING id,kind,name,sort_order AS "sortOrder"',
      [departmentId, request.params.id, name],
    );
    if (!definition) { reply.code(404); return { error: "Group audience not found." }; }
    return definition;
  }));

  routes.delete<{ Params: { id: string } }>(path + "/:id", { schema: { params: catalogParams } }, (request, reply) =>
    write(request, reply, async (db, departmentId) => {
      const id = request.params.id.toLowerCase();
      const result = await db.query("DELETE FROM group_audience_definitions WHERE department_id=$1 AND id=$2", [departmentId, id]);
      if (!result.rowCount) { reply.code(404); return { error: "Group audience not found." }; }
      await db.query(
        `UPDATE group_directory_views
            SET target_group_filter=CASE WHEN target_group_filter=$2::text THEN '' ELSE target_group_filter END,
                age_group_filter=array_remove(age_group_filter,$2::uuid),updated_at=now()
          WHERE department_id=$1 AND (target_group_filter=$2::text OR $2::uuid=ANY(age_group_filter))`,
        [departmentId, id],
      );
      reply.code(204);
      return undefined;
    }));

  routes.put<{ Body: { kind: Kind; ids: string[]; expectedIds: string[] } }>(path + "/order", {
    schema: { body: { type: "object", additionalProperties: false, required: ["kind", "ids", "expectedIds"],
      properties: { kind: kindSchema, ids: catalogOrderSchema, expectedIds: catalogOrderSchema } } },
  }, (request, reply) => write(request, reply, async (db, departmentId) => {
    const { kind, ids: requestedIds, expectedIds } = request.body;
    const ids = requestedIds.map(id => id.toLowerCase());
    const expected = expectedIds.map(id => id.toLowerCase());
    if (new Set(ids).size !== ids.length || new Set(expected).size !== expected.length) {
      reply.code(400);
      return { error: "Choose each audience option only once." };
    }
    const { rows } = await db.query<{ id: string }>(
      "SELECT id FROM group_audience_definitions WHERE department_id=$1 AND kind=$2 ORDER BY sort_order,lower(name),id",
      [departmentId, kind],
    );
    const current = rows.map(row => row.id);
    if (!sameIds(current, expected)) {
      reply.code(409);
      return { error: "The audience catalog changed. Reload it before reordering." };
    }
    if (!sameIds([...ids].sort(), [...current].sort())) {
      reply.code(400);
      return { error: "Include exactly the options from this audience catalog." };
    }
    if (!sameIds(ids, current)) {
      await db.query(
        `UPDATE group_audience_definitions definition SET sort_order=positions.position-1
           FROM unnest($3::uuid[]) WITH ORDINALITY positions(id,position)
          WHERE definition.department_id=$1 AND definition.kind=$2 AND definition.id=positions.id`,
        [departmentId, kind, ids],
      );
    }
    return { ids };
  }));

  const selection = { type: "object", additionalProperties: false, required: ["groupId", "expectedTargetGroupId", "expectedAgeGroupIds"],
    properties: { groupId: uuid, expectedTargetGroupId: targetGroupIdSchema, expectedAgeGroupIds: ageGroupIdsSchema } } as const;
  routes.put<{ Params: { groupId: string }; Body: AssignmentInput }>("/api/groups/:groupId/audiences", {
    schema: { params: groupParams, body: { type: "object", additionalProperties: false,
      required: ["targetGroupId", "ageGroupIds", "expectedTargetGroupId", "expectedAgeGroupIds"],
      properties: { targetGroupId: targetGroupIdSchema, ageGroupIds: ageGroupIdsSchema,
        expectedTargetGroupId: targetGroupIdSchema, expectedAgeGroupIds: ageGroupIdsSchema } } },
  }, (request, reply) => write(request, reply, async (db, departmentId) => {
    const { targetGroupId, ageGroupIds, expectedTargetGroupId, expectedAgeGroupIds } = request.body;
    const result = await changeAssignments(db, reply, departmentId, { targetGroupId, ageGroupIds },
      [{ groupId: request.params.groupId, expectedTargetGroupId, expectedAgeGroupIds }],
    );
    return "error" in result ? result : { targetGroupId: result.targetGroupId, ageGroupIds: result.ageGroupIds };
  }));

  routes.put<{ Body: Partial<Audience> & { groups: SelectedGroup[] } }>("/api/groups/bulk-audiences", {
    schema: { body: { type: "object", additionalProperties: false, required: ["groups"], properties: {
      targetGroupId: targetGroupIdSchema, ageGroupIds: ageGroupIdsSchema,
      groups: { type: "array", minItems: 1, maxItems: 100, items: selection },
    } } },
  }, (request, reply) => write(request, reply, async (db, departmentId) => {
    const { targetGroupId, ageGroupIds, groups } = request.body;
    const result = await changeAssignments(db, reply, departmentId, { targetGroupId, ageGroupIds }, groups);
    return "error" in result ? result : { updatedCount: result.updatedCount };
  }));
}
