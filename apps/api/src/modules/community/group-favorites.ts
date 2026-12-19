import type { FastifyInstance } from "fastify";
import type { ModuleServerContext } from "../module-sdk.js";
import type { GroupCatalogDepartment } from "./group-directory-catalog.js";

export function registerGroupFavorites(routes: FastifyInstance, context: ModuleServerContext, department: GroupCatalogDepartment) {
  routes.get("/api/groups/favorites", async (request, reply) => {
    const departmentId = await department(request, reply);
    if (!departmentId) return reply;
    const { rows } = await context.pool!.query<{ group_id: string }>(
      `SELECT group_id FROM group_directory_favorites
       WHERE department_id=$1 AND user_id=$2 AND smart_church_group_visible(group_id, department_id, $2)
       ORDER BY created_at DESC,group_id`,
      [departmentId, request.authenticatedUser!.id],
    );
    return reply.header("Cache-Control", "private, no-store").send({ groupIds: rows.map(row => row.group_id) });
  });

  routes.put<{ Params: { groupId: string }; Body: { favorite: boolean } }>("/api/groups/:groupId/favorite", {
    config: { realtimeBroadcast: false },
    schema: {
      params: { type: "object", additionalProperties: false, required: ["groupId"], properties: {
        groupId: { type: "string", format: "uuid" },
      } },
      body: { type: "object", additionalProperties: false, required: ["favorite"], properties: {
        favorite: { enum: [true, false] },
      } },
    },
  }, async (request, reply) => {
    if (!context.validateMutation(request, reply)) return reply;
    const departmentId = await department(request, reply);
    if (!departmentId) return reply;
    const userId = request.authenticatedUser!.id;
    const { groupId } = request.params;
    const { favorite } = request.body;
    const client = await context.pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const membership = await client.query(
        "SELECT 1 FROM department_memberships WHERE department_id=$1 AND user_id=$2 FOR KEY SHARE", [departmentId, userId],
      );
      if (!membership.rowCount) {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "You do not have access to this location." });
      }
      const group = await client.query(
        "SELECT 1 FROM church_groups WHERE department_id=$1 AND id=$2 AND smart_church_group_visible(id, department_id, $3) FOR KEY SHARE",
        [departmentId, groupId, userId],
      );
      if (!group.rowCount) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "Group not found at this location." });
      }

      if (favorite) {
        await client.query(
          `INSERT INTO group_directory_favorites(department_id,user_id,group_id)
           VALUES($1,$2,$3) ON CONFLICT(department_id,user_id,group_id) DO NOTHING`, [departmentId, userId, groupId],
        );
      } else {
        await client.query(
          "DELETE FROM group_directory_favorites WHERE department_id=$1 AND user_id=$2 AND group_id=$3", [departmentId, userId, groupId],
        );
      }
      await client.query("COMMIT");
      return reply.header("Cache-Control", "private, no-store").send({ favorite });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  });
}
