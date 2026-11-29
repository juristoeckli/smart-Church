import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";

type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply, manage: boolean) => Promise<string | null>;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
};
type RoleInput = { name: string; category?: string; eventChatAllowed?: boolean; archived?: boolean };

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const path = "/api/events/staffing-roles";
const idParams = { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } as const;
const roleProperties = {
  name: { type: "string", minLength: 1, maxLength: 80 },
  category: { type: "string", maxLength: 80 },
  eventChatAllowed: { type: "boolean" },
} as const;
const roleBody = { type: "object", additionalProperties: false, required: ["name"], properties: roleProperties } as const;
const roleColumns = `id,name,NULLIF(category,'') AS category,event_chat_allowed AS "eventChatAllowed",archived_at AS "archivedAt"`;

export async function serviceStaffingRolesBelongToDepartment(
  db: Pick<PoolClient, "query">,
  departmentId: string,
  positions: readonly { staffingRoleId?: string }[] | undefined,
) {
  const ids = new Set<string>();
  for (const position of positions ?? []) {
    const id = position.staffingRoleId;
    if (id === undefined) continue;
    if (typeof id !== "string" || !uuid.test(id)) return false;
    ids.add(id.toLowerCase());
  }
  if (!ids.size) return true;
  const { rows } = await db.query(`SELECT id FROM service_staffing_roles WHERE department_id=$1 AND id=ANY($2::uuid[])`, [departmentId, [...ids]]);
  return rows.length === ids.size;
}

export function registerEventStaffingRoleRoutes(app: FastifyInstance, deps: Dependencies) {
  const { pool } = deps;
  async function scope(request: FastifyRequest, reply: FastifyReply, manage: boolean) {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !deps.available()) {
      reply.code(503).send({ error: "Staffing roles are unavailable." });
      return null;
    }
    return deps.resolveScope(request, reply, manage);
  }

  app.get(path, async (request, reply) => {
    const departmentId = await scope(request, reply, false);
    if (!departmentId) return reply;
    const { rows } = await pool!.query(`SELECT ${roleColumns} FROM service_staffing_roles
      WHERE department_id=$1 ORDER BY archived_at IS NOT NULL,lower(category),lower(name),id`, [departmentId]);
    return { roles: rows.map(({ category, ...row }) => ({ ...row, ...(category ? { category } : {}) })) };
  });

  async function save(request: FastifyRequest, reply: FastifyReply, id?: string, input?: RoleInput) {
    const departmentId = await scope(request, reply, true);
    if (!departmentId || !deps.validateMutation(request, reply)) return reply;
    const name = input?.name.trim();
    if (input && !name) return reply.code(400).send({ error: "Enter a staffing role name." });
    const db = await pool!.connect();
    try {
      await db.query("BEGIN");
      if (!await deps.lockDepartmentForWrite(db, departmentId)) {
        await db.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      let result;
      if (!id && input) {
        result = await db.query(`INSERT INTO service_staffing_roles(id,department_id,name,category,event_chat_allowed)
          VALUES($1,$2,$3,$4,$5) RETURNING ${roleColumns}`,
        [randomUUID(), departmentId, name, input.category?.trim() ?? "", input.eventChatAllowed ?? true]);
      } else if (input) {
        result = await db.query(`UPDATE service_staffing_roles SET name=$3,category=COALESCE($4,category),
          event_chat_allowed=COALESCE($5,event_chat_allowed),
          archived_at=CASE WHEN $6::boolean IS NULL THEN archived_at WHEN $6 THEN COALESCE(archived_at,now()) ELSE NULL END,
          updated_at=now() WHERE department_id=$1 AND id=$2 RETURNING ${roleColumns}`,
        [departmentId, id, name, input.category?.trim() ?? null, input.eventChatAllowed ?? null, input.archived ?? null]);
      } else {
        result = await db.query(`UPDATE service_staffing_roles SET archived_at=COALESCE(archived_at,now()),updated_at=now()
          WHERE department_id=$1 AND id=$2 RETURNING ${roleColumns}`, [departmentId, id]);
      }
      if (!result.rows.length) {
        await db.query("ROLLBACK");
        return reply.code(404).send({ error: "Staffing role not found." });
      }
      await db.query("COMMIT");
      const { category, ...row } = result.rows[0];
      return reply.code(id ? 200 : 201).send({ ...row, ...(category ? { category } : {}) });
    } catch (error) {
      await db.query("ROLLBACK");
      if (error && typeof error === "object" && "constraint" in error && error.constraint === "service_staffing_roles_active_key") {
        return reply.code(409).send({ error: "An active staffing role already has this name and category." });
      }
      throw error;
    } finally { db.release(); }
  }

  app.post<{ Body: RoleInput }>(path, { schema: { body: roleBody } },
    (request, reply) => save(request, reply, undefined, request.body));
  app.put<{ Params: { id: string }; Body: RoleInput }>(`${path}/:id`, {
    schema: { params: idParams, body: { ...roleBody, properties: { ...roleProperties, archived: { type: "boolean" } } } },
  }, (request, reply) => save(request, reply, request.params.id, request.body));
  app.delete<{ Params: { id: string } }>(`${path}/:id`, { schema: { params: idParams } },
    (request, reply) => save(request, reply, request.params.id));
}
