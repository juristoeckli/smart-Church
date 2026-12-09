import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { groupCatalogWriter, type GroupCatalogDepartment } from "./group-directory-catalog.js";

type Category = { id: string; name: string };
type SelectedGroup = { groupId: string; expectedCategoryId: string | null };
type CategoryChange = { categoryId: string | null };
type AssignmentState = { id: string; categoryId: string | null };
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const uuid = { type: "string", format: "uuid" } as const;
const nullableUuid = { type: ["string", "null"], format: "uuid" } as const;
const categoryParams = { type: "object", additionalProperties: false, required: ["categoryId"], properties: { categoryId: uuid } } as const;
const groupParams = { type: "object", additionalProperties: false, required: ["groupId"], properties: { groupId: uuid } } as const;
const categoryName = { type: "object", additionalProperties: false, required: ["name"],
  properties: { name: { type: "string", minLength: 1, maxLength: 80 } },
} as const;
const groupsLimit = 100;

export function normalizeGroupCategoryFilter(value: string) {
  if (value === "" || value === "uncategorized") return value;
  return value.length === 36 && uuidPattern.test(value) ? value.toLowerCase() : null;
}

export async function groupCategoryExists(db: Pick<PoolClient, "query">, departmentId: string, categoryId: string) {
  const found = await db.query("SELECT 1 FROM group_category_definitions WHERE department_id=$1 AND id=$2", [departmentId, categoryId]);
  return found.rowCount === 1;
}

function normalizedName(input: string) {
  const name = input.trim();
  return name && !/\p{Cc}/u.test(name) ? name : null;
}

async function changeAssignments(
  db: PoolClient, reply: FastifyReply, departmentId: string, categoryId: string | null, selectedGroups: SelectedGroup[],
) {
  const expected = new Map(selectedGroups.map(group => [group.groupId.toLowerCase(), group.expectedCategoryId?.toLowerCase() ?? null]));
  if (expected.size !== selectedGroups.length) {
    reply.code(400);
    return { error: "Choose each group once." };
  }
  if (categoryId && !await groupCategoryExists(db, departmentId, categoryId)) {
    reply.code(400);
    return { error: "Choose a category from this location." };
  }
  const { rows } = await db.query<AssignmentState>(
    `SELECT group_row.id,assignment.category_id AS "categoryId"
       FROM church_groups group_row
       LEFT JOIN group_category_assignments assignment ON assignment.department_id=group_row.department_id AND assignment.group_id=group_row.id
      WHERE group_row.department_id=$1 AND group_row.id=ANY($2::uuid[])
      ORDER BY group_row.id FOR KEY SHARE OF group_row`,
    [departmentId, [...expected.keys()]],
  );
  if (rows.length !== expected.size) {
    reply.code(404);
    return { error: "A selected group was not found in this location." };
  }
  if (rows.some(row => expected.get(row.id) !== row.categoryId)) {
    reply.code(409);
    return { error: "The group categories have changed. Reload the groups before saving." };
  }
  const changed = rows.filter(row => row.categoryId !== categoryId).map(row => row.id);
  if (changed.length && categoryId) {
    await db.query(
      `INSERT INTO group_category_assignments(department_id,group_id,category_id)
       SELECT $1,id,$3 FROM unnest($2::uuid[]) selected(id)
       ON CONFLICT(department_id,group_id) DO UPDATE SET category_id=EXCLUDED.category_id`,
      [departmentId, changed, categoryId],
    );
  } else if (changed.length) {
    await db.query("DELETE FROM group_category_assignments WHERE department_id=$1 AND group_id=ANY($2::uuid[])", [departmentId, changed]);
  }
  return { updatedCount: changed.length };
}

export function registerGroupCategories(routes: FastifyInstance, context: ModuleServerContext, department: GroupCatalogDepartment) {
  const path = "/api/groups/categories";
  const write = groupCatalogWriter(context, department, "A group category already uses this name.");
  routes.get(path, async (request, reply) => {
    const departmentId = await department(request, reply);
    if (!departmentId) return reply;
    const result = await context.pool!.query<Category>(
      "SELECT id,name FROM group_category_definitions WHERE department_id=$1 ORDER BY lower(name),id", [departmentId],
    );
    return reply.header("Cache-Control", "private, no-store").send(result.rows);
  });

  routes.post<{ Body: { name: string } }>(path, { schema: { body: categoryName } }, (request, reply) =>
    write(request, reply, async (db, departmentId) => {
      const name = normalizedName(request.body.name);
      if (!name) { reply.code(400); return { error: "Enter a valid group category name." }; }
      const id = randomUUID();
      await db.query("INSERT INTO group_category_definitions (id,department_id,name) VALUES($1,$2,$3)", [id, departmentId, name]);
      reply.code(201);
      return { id, name };
    }));

  routes.put<{ Params: { categoryId: string }; Body: { name: string } }>(path + "/:categoryId", {
    schema: { params: categoryParams, body: categoryName },
  }, (request, reply) => write(request, reply, async (db, departmentId) => {
    const name = normalizedName(request.body.name);
    if (!name) { reply.code(400); return { error: "Enter a valid group category name." }; }
    const { rows: [category] } = await db.query<Category>(
      "UPDATE group_category_definitions SET name=$3 WHERE department_id=$1 AND id=$2 RETURNING id,name",
      [departmentId, request.params.categoryId, name],
    );
    if (!category) { reply.code(404); return { error: "Group category not found." }; }
    return category;
  }));

  routes.delete<{ Params: { categoryId: string } }>(path + "/:categoryId", { schema: { params: categoryParams } }, (request, reply) =>
    write(request, reply, async (db, departmentId) => {
      const categoryId = request.params.categoryId.toLowerCase();
      const result = await db.query("DELETE FROM group_category_definitions WHERE department_id=$1 AND id=$2", [departmentId, categoryId]);
      if (!result.rowCount) { reply.code(404); return { error: "Group category not found." }; }
      await db.query("UPDATE group_directory_views SET category_filter='',updated_at=now() WHERE department_id=$1 AND category_filter=$2",
        [departmentId, categoryId],
      );
      reply.code(204);
      return undefined;
    }));

  routes.put<{ Params: { groupId: string }; Body: CategoryChange & { expectedCategoryId: string | null } }>("/api/groups/:groupId/category", {
    schema: { params: groupParams, body: { type: "object", additionalProperties: false, required: ["categoryId", "expectedCategoryId"],
      properties: { categoryId: nullableUuid, expectedCategoryId: nullableUuid } } },
  }, (request, reply) => write(request, reply, async (db, departmentId) => {
    const categoryId = request.body.categoryId?.toLowerCase() ?? null;
    const result = await changeAssignments(db, reply, departmentId, categoryId,
      [{ groupId: request.params.groupId, expectedCategoryId: request.body.expectedCategoryId }],
    );
    return "error" in result ? result : { categoryId };
  }));

  routes.put<{ Body: CategoryChange & { groups: SelectedGroup[] } }>("/api/groups/bulk-category", {
    schema: { body: { type: "object", additionalProperties: false, required: ["categoryId", "groups"],
      properties: { categoryId: nullableUuid, groups: { type: "array", minItems: 1, maxItems: groupsLimit, items: {
        type: "object", additionalProperties: false, required: ["groupId", "expectedCategoryId"],
        properties: { groupId: uuid, expectedCategoryId: nullableUuid },
      } } } } },
  }, (request, reply) => write(request, reply, (db, departmentId) =>
    changeAssignments(db, reply, departmentId, request.body.categoryId?.toLowerCase() ?? null, request.body.groups)));
}
