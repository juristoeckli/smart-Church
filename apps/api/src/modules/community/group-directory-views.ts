import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { GroupLifecycleStatus, GroupPublicSignupState } from "@smart-church/contracts";
import type { ModuleServerContext } from "../module-sdk.js";
import { groupTagIdsExist, groupTagIdsSchema, normalizeGroupTagIds } from "./group-tags.js";
import { groupCategoryExists } from "./group-categories.js";
import { ageGroupIdsSchema, groupAudienceChoicesExist } from "./group-audiences.js";
import { lockGroupDirectoryCatalog, normalizeGroupDirectoryFilter } from "./group-directory-catalog.js";

type ViewInput = {
  name: string; searchText?: string; statusFilter?: "all" | GroupLifecycleStatus; groupTypeFilter?: string;
  sourceFilter?: "all" | "local" | "churchtools" | "elvanto"; myGroupsOnly?: boolean;
  sortOrder?: "name_asc" | "name_desc" | "members_desc" | "start_desc" | "category_asc";
  displayMode?: "list" | "table" | "map"; visibleColumns?: string[]; tagIds?: string[]; categoryFilter?: string;
  targetGroupFilter?: string; ageGroupIds?: string[]; groupTypeIdFilter?: string | null;
  signupFilter?: "all" | GroupPublicSignupState;
};
const params = { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } } as const;
const body = {
  type: "object", additionalProperties: false, required: ["name"], properties: {
    name: { type: "string", minLength: 1, maxLength: 80 }, searchText: { type: "string", maxLength: 120 },
    statusFilter: { type: "string", enum: ["all", "active", "draft", "ended", "archived"] },
    groupTypeFilter: { type: "string", maxLength: 80 }, sourceFilter: { type: "string", enum: ["all", "local", "churchtools", "elvanto"] },
    myGroupsOnly: { type: "boolean" }, sortOrder: { type: "string", enum: ["name_asc", "name_desc", "members_desc", "start_desc", "category_asc"] },
    displayMode: { type: "string", enum: ["list", "table", "map"] },
    visibleColumns: { type: "array", maxItems: 5, uniqueItems: true, items: { type: "string", enum: ["type", "status", "members", "start", "end"] } },
    tagIds: groupTagIdsSchema, categoryFilter: { type: "string", maxLength: 36 },
    targetGroupFilter: { type: "string", maxLength: 36 }, ageGroupIds: ageGroupIdsSchema,
    groupTypeIdFilter: { anyOf: [{ type: "string", format: "uuid" }, { type: "null" }] },
    signupFilter: { type: "string", enum: ["all", "open", "scheduled", "closed", "disabled"] },
  },
} as const;
const viewColumns = `id,name,search_text AS "searchText",status_filter AS "statusFilter",group_type_filter AS "groupTypeFilter",
  source_filter AS "sourceFilter",my_groups_only AS "myGroupsOnly",sort_order AS "sortOrder",display_mode AS "displayMode",
  visible_columns AS "visibleColumns",tag_id_filter AS "tagIds",category_filter AS "categoryFilter",
  target_group_filter AS "targetGroupFilter",age_group_filter AS "ageGroupIds",signup_filter AS "signupFilter",group_type_id_filter AS "groupTypeIdFilter",created_at AS "createdAt",updated_at AS "updatedAt"`;

export function registerGroupDirectoryViews(routes: FastifyInstance, context: ModuleServerContext,
  department: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>,
) {
  const path = "/api/groups/views";
  routes.get(path, async (request, reply) => {
    const departmentId = await department(request, reply);
    if (!departmentId) return reply;
    return (await context.pool!.query(
      `SELECT ${viewColumns} FROM group_directory_views WHERE department_id=$1 AND user_id=$2 ORDER BY lower(name),created_at`,
      [departmentId, request.authenticatedUser!.id],
    )).rows;
  });

  async function save(request: FastifyRequest<{ Body: ViewInput }>, reply: FastifyReply, id?: string) {
    if (!context.validateMutation(request, reply)) return reply;
    const departmentId = await department(request, reply);
    if (!departmentId) return reply;
    const { name: rawName, searchText, statusFilter, groupTypeFilter, sortOrder, displayMode, visibleColumns,
      sourceFilter, myGroupsOnly, tagIds: rawTags, categoryFilter: rawCategory,
      targetGroupFilter: rawTarget, ageGroupIds: rawAges, signupFilter, groupTypeIdFilter } = request.body;
    const name = rawName.trim();
    if (!name) return reply.code(400).send({ error: "Enter a name for this saved view." });
    const tagIds = rawTags === undefined ? null : normalizeGroupTagIds(rawTags);
    if (rawTags !== undefined && !tagIds) return reply.code(400).send({ error: "Choose distinct group tags." });
    const categoryFilter = rawCategory === undefined ? null : normalizeGroupDirectoryFilter(rawCategory);
    if (rawCategory !== undefined && categoryFilter === null) return reply.code(400).send({ error: "Choose a valid group category filter." });
    const targetGroupFilter = rawTarget === undefined ? null : normalizeGroupDirectoryFilter(rawTarget);
    const ageGroupIds = rawAges === undefined ? null : normalizeGroupTagIds(rawAges);
    if ((rawTarget !== undefined && targetGroupFilter === null) || (rawAges !== undefined && ageGroupIds === null)) {
      return reply.code(400).send({ error: "Choose valid target and distinct age group filters." });
    }
    const userId = request.authenticatedUser!.id;

    const apply = (db: Pick<PoolClient, "query">) => id
      ? db.query(
          `UPDATE group_directory_views SET name=$4,search_text=COALESCE($5,search_text),status_filter=COALESCE($6,status_filter),
                  group_type_filter=COALESCE($7,group_type_filter),sort_order=COALESCE($8,sort_order),
                  display_mode=COALESCE($9,display_mode),visible_columns=COALESCE($10,visible_columns),source_filter=COALESCE($11,source_filter),
                  my_groups_only=COALESCE($12,my_groups_only),tag_id_filter=COALESCE($13::uuid[],tag_id_filter),
                  category_filter=COALESCE($14,category_filter),target_group_filter=COALESCE($15,target_group_filter),
                  age_group_filter=COALESCE($16::uuid[],age_group_filter),signup_filter=COALESCE($17,signup_filter),
                  group_type_id_filter=CASE WHEN $19 THEN $18::uuid ELSE group_type_id_filter END,updated_at=now()
            WHERE id=$1 AND department_id=$2 AND user_id=$3 RETURNING ${viewColumns}`,
          [id, departmentId, userId, name, searchText?.trim() ?? null, statusFilter ?? null, groupTypeFilter?.trim() ?? null,
            sortOrder ?? null, displayMode ?? null, visibleColumns ?? null, sourceFilter ?? null, myGroupsOnly ?? null, tagIds, categoryFilter,
            targetGroupFilter, ageGroupIds, signupFilter ?? null, groupTypeIdFilter ?? null, groupTypeIdFilter !== undefined],
        )
      : db.query(
          `INSERT INTO group_directory_views(id,department_id,user_id,name,search_text,status_filter,group_type_filter,sort_order,display_mode,visible_columns,source_filter,my_groups_only,tag_id_filter,category_filter,target_group_filter,age_group_filter,signup_filter,group_type_id_filter)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,COALESCE($9,'list'),COALESCE($10,ARRAY['type','status','members','start','end']::TEXT[]),
                  COALESCE($11,'all'),COALESCE($12,false),COALESCE($13::uuid[],ARRAY[]::uuid[]),COALESCE($14,''),COALESCE($15,''),COALESCE($16::uuid[],ARRAY[]::uuid[]),COALESCE($17,'all'),$18::uuid)
           ON CONFLICT(department_id,user_id,(lower(name))) DO UPDATE
             SET name=EXCLUDED.name,search_text=EXCLUDED.search_text,status_filter=EXCLUDED.status_filter,group_type_filter=EXCLUDED.group_type_filter,
                 sort_order=EXCLUDED.sort_order,display_mode=COALESCE($9,group_directory_views.display_mode),visible_columns=COALESCE($10,group_directory_views.visible_columns),
                 source_filter=COALESCE($11,group_directory_views.source_filter),my_groups_only=COALESCE($12,group_directory_views.my_groups_only),
                 tag_id_filter=COALESCE($13::uuid[],group_directory_views.tag_id_filter),
                 category_filter=COALESCE($14,group_directory_views.category_filter),
                 target_group_filter=COALESCE($15,group_directory_views.target_group_filter),
                 age_group_filter=COALESCE($16::uuid[],group_directory_views.age_group_filter),
                 signup_filter=COALESCE($17,group_directory_views.signup_filter),
                 group_type_id_filter=CASE WHEN $19 THEN $18::uuid ELSE group_directory_views.group_type_id_filter END,updated_at=now()
           RETURNING ${viewColumns}`,
          [randomUUID(), departmentId, userId, name, (searchText ?? "").trim().slice(0, 120), statusFilter ?? "all", (groupTypeFilter ?? "").trim(),
            sortOrder ?? "name_asc", displayMode ?? null, visibleColumns ?? null, sourceFilter ?? null, myGroupsOnly ?? null, tagIds, categoryFilter,
            targetGroupFilter, ageGroupIds, signupFilter ?? null, groupTypeIdFilter ?? null, groupTypeIdFilter !== undefined],
        );

    // The catalog lock keeps a concurrent deletion from leaving a stale filter selection.
    const client = await context.pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      if (tagIds || categoryFilter !== null || targetGroupFilter !== null || ageGroupIds || groupTypeIdFilter) await lockGroupDirectoryCatalog(client, departmentId);
      if (groupTypeIdFilter && !(await client.query(
        "SELECT 1 FROM group_type_definitions WHERE department_id=$1 AND id=$2 FOR KEY SHARE", [departmentId, groupTypeIdFilter],
      )).rowCount) {
        await client.query("ROLLBACK");
        return reply.code(400).send({ error: "Choose a group type from this location." });
      }
      if (tagIds && !await groupTagIdsExist(client, departmentId, tagIds)) {
        await client.query("ROLLBACK");
        return reply.code(400).send({ error: "Choose tags from this location." });
      }
      if (categoryFilter && categoryFilter !== "uncategorized" && !await groupCategoryExists(client, departmentId, categoryFilter)) {
        await client.query("ROLLBACK");
        return reply.code(400).send({ error: "Choose a category from this location." });
      }
      if ((targetGroupFilter && targetGroupFilter !== "uncategorized" && !await groupAudienceChoicesExist(client, departmentId, "target", [targetGroupFilter]))
        || (ageGroupIds && !await groupAudienceChoicesExist(client, departmentId, "age", ageGroupIds))) {
        await client.query("ROLLBACK");
        return reply.code(400).send({ error: "Choose target and age groups from this location." });
      }
      const result = await apply(client);
      await client.query("COMMIT");
      if (!result.rowCount) return reply.code(404).send({ error: "Saved group view not found." });
      return result.rows[0];
    } catch (error) {
      await client.query("ROLLBACK");
      if ((error as { code?: string } | null)?.code === "23505") return reply.code(409).send({ error: "A saved view already uses this name." });
      throw error;
    } finally { client.release(); }
  }

  routes.post<{ Body: ViewInput }>(path, { schema: { body } }, (request, reply) => save(request, reply));
  routes.patch<{ Params: { id: string }; Body: ViewInput }>(path + "/:id", { schema: { params, body } },
    (request, reply) => save(request, reply, request.params.id));
  routes.delete<{ Params: { id: string } }>(path + "/:id", { schema: { params } }, async (request, reply) => {
    if (!context.validateMutation(request, reply)) return reply;
    const departmentId = await department(request, reply);
    if (!departmentId) return reply;
    const deleted = await context.pool!.query("DELETE FROM group_directory_views WHERE id=$1 AND department_id=$2 AND user_id=$3 RETURNING id",
      [request.params.id, departmentId, request.authenticatedUser!.id],
    );
    if (!deleted.rowCount) return reply.code(404).send({ error: "Saved group view not found." });
    return { deleted: true };
  });
}
