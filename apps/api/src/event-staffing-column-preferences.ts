import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { staffingCategoryKey } from "./event-staffing-categories.js";

const path = "/api/events/staffing-column-preferences";
const maxOverrides = 100;
const schema = { body: {
  type: "object", additionalProperties: false, required: ["overrides"], properties: {
    overrides: { type: "array", maxItems: maxOverrides, items: {
      type: "object", additionalProperties: false, required: ["key", "visible"],
      properties: { key: {}, visible: {} },
    } },
  },
} } as const;

type ColumnOverride = { key: string; visible: boolean };
type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
};

function normalizeOverrides(input: unknown): ColumnOverride[] | null {
  if (!Array.isArray(input) || input.length > maxOverrides) return null;
  const entries = new Map<string, boolean>();
  for (const item of input) {
    if (!item || typeof item !== "object" || Object.keys(item).length !== 2
      || typeof item.key !== "string" || typeof item.visible !== "boolean"
      || item.key !== staffingCategoryKey(item.key) || /[\p{Cc}\uD800-\uDFFF]/u.test(item.key)
      || Array.from(item.key).length > 160 || entries.has(item.key)) return null;
    entries.set(item.key, item.visible);
  }
  return [...entries.keys()].sort().map(key => ({ key, visible: entries.get(key)! }));
}

export function validStaffingColumnPreferenceSnapshot(rows: unknown, location: string, memberIds: ReadonlySet<unknown>) {
  if (!Array.isArray(rows)) return false;
  const users = new Set<string>();
  for (const row of rows) {
    if (!row || typeof row !== "object" || Object.keys(row).length !== 3 || row.department_id !== location
      || typeof row.user_id !== "string" || users.has(row.user_id) || !memberIds.has(row.user_id)
      || !normalizeOverrides(row.overrides)?.length) return false;
    users.add(row.user_id);
  }
  return true;
}

export function registerStaffingColumnPreferences(app: FastifyInstance, deps: Dependencies) {
  const { pool } = deps;
  async function scope(request: FastifyRequest, reply: FastifyReply) {
    reply.header("Cache-Control", "private, no-store");
    if (!deps.available() || !pool) {
      reply.code(503).send({ error: "The schedule database is unavailable." });
      return null;
    }
    const departmentId = await deps.resolveScope(request, reply);
    if (!departmentId) return null;
    if (!request.authenticatedUser || request.authenticatedUser.isServiceUser || request.headers.authorization) {
      reply.code(403).send({ error: "A browser session is required for personal roster settings." });
      return null;
    }
    return departmentId;
  }

  app.get(path, async (request, reply) => {
    const departmentId = await scope(request, reply);
    if (!departmentId) return reply;
    const { rows: [row] } = await pool!.query<{ overrides: unknown }>(
      "SELECT overrides FROM service_staffing_column_preferences WHERE department_id=$1 AND user_id=$2",
      [departmentId, request.authenticatedUser!.id],
    );
    return { overrides: normalizeOverrides(row?.overrides) ?? [] };
  });

  app.put<{ Body: { overrides: unknown } }>(path, { schema }, async (request, reply) => {
    const departmentId = await scope(request, reply);
    if (!departmentId || !deps.validateMutation(request, reply)) return reply;
    const overrides = normalizeOverrides(request.body.overrides);
    if (!overrides) return reply.code(400).send({ error: "Choose valid staffing columns once each." });
    const userId = request.authenticatedUser!.id;
    const client = await pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await deps.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const membership = await client.query(
        `SELECT member.user_id FROM department_memberships member JOIN app_users account ON account.id=member.user_id
          WHERE member.department_id=$1 AND member.user_id=$2 AND account.is_enabled AND NOT account.is_service_user
            AND NOT (account.must_change_password AND account.can_change_password) FOR SHARE OF member,account`,
        [departmentId, userId],
      );
      if (!membership.rowCount) {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "Your access to this location has changed." });
      }
      if (overrides.length) await client.query(
        `INSERT INTO service_staffing_column_preferences(department_id,user_id,overrides) VALUES($1,$2,$3::jsonb)
           ON CONFLICT(department_id,user_id) DO UPDATE SET overrides=EXCLUDED.overrides`,
        [departmentId, userId, JSON.stringify(overrides)],
      );
      else await client.query("DELETE FROM service_staffing_column_preferences WHERE department_id=$1 AND user_id=$2", [departmentId, userId]);
      await client.query("COMMIT");
      return { overrides };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });
}
