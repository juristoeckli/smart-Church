import type { FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { LocationPermission } from "@smart-church/contracts";
import type { ModuleServerContext } from "../module-sdk.js";
import { isRequiredGroupLeaderError, requiredGroupLeaderMessage } from "./group-type-leadership.js";

const filterId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function normalizeGroupDirectoryFilter(value: string) {
  if (value === "" || value === "uncategorized") return value;
  return value.length === 36 && filterId.test(value) ? value.toLowerCase() : null;
}

export type GroupCatalogDepartment = (request: FastifyRequest, reply: FastifyReply, permission?: LocationPermission) => Promise<string | null>;

export async function lockGroupDirectoryCatalog(client: Pick<PoolClient, "query">, departmentId: string) {
  // Keep the lock key used by Group Tags so older writers share the same lock.
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`group-tags:${departmentId}`]);
}

export function groupCatalogWriter(context: ModuleServerContext, department: GroupCatalogDepartment, duplicateMessage: string) {
  return async (request: FastifyRequest, reply: FastifyReply, apply: (client: PoolClient, departmentId: string) => Promise<unknown>) => {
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
      await lockGroupDirectoryCatalog(client, departmentId);
      const result = await apply(client, departmentId);
      await client.query(reply.statusCode >= 400 ? "ROLLBACK" : "COMMIT");
      return reply.header("Cache-Control", "private, no-store").send(result);
    } catch (error) {
      await client.query("ROLLBACK");
      if (isRequiredGroupLeaderError(error)) return reply.code(409).send({ error: requiredGroupLeaderMessage });
      if ((error as { code?: string } | null)?.code === "23505") return reply.code(409).send({ error: duplicateMessage });
      throw error;
    } finally { client.release(); }
  };
}
