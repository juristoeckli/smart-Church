import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { canViewStaffingPosition, readStaffingCategoryMap, staffingCategoryKey } from "./event-staffing-categories.js";

type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
};

type Role = { id: string; name: string; category: string };
type SubscriptionMode = "instant" | "digest";
type Mode = "off" | SubscriptionMode;
type Scope = { departmentId: string; userId: string };
const path = "/api/events/staffing-role-subscriptions";

async function readAccount(client: PoolClient, scope: Scope, lock = false) {
  const { rows: [membership] } = await client.query<{ manager: boolean }>(`
    SELECT (membership.role='site_admin' OR COALESCE('events_manage'=ANY(membership.permissions),false)) AS manager
      FROM department_memberships membership JOIN app_users account ON account.id=membership.user_id
     WHERE membership.department_id=$1 AND membership.user_id=$2 AND account.is_enabled AND NOT account.is_service_user
       AND NOT (account.must_change_password AND account.can_change_password)
     ${lock ? "FOR SHARE OF membership,account" : ""}`, [scope.departmentId, scope.userId]);
  return membership;
}

async function readVisibleRole(client: PoolClient, scope: Scope, roleId: string, manager: boolean) {
  const { rows: [role] } = await client.query<Role>(`
    SELECT id,name,category FROM service_staffing_roles
     WHERE department_id=$1 AND id=$2 AND archived_at IS NULL FOR SHARE`, [scope.departmentId, roleId]);
  if (!role || manager) return role;
  const { rows } = await client.query<{ key: string; memberVisible: boolean }>(`
    SELECT category_key AS key,member_visible AS "memberVisible" FROM service_staffing_categories
     WHERE department_id=$1 AND category_key=$2 FOR SHARE`, [scope.departmentId, staffingCategoryKey(role.category)]);
  return canViewStaffingPosition(new Map(rows.map(category => [category.key, category])), role) ? role : undefined;
}

export function registerEventStaffingSubscriptions(app: FastifyInstance, deps: Dependencies) {
  async function readScope(request: FastifyRequest, reply: FastifyReply, write = false): Promise<Scope | null> {
    reply.header("Cache-Control", "private, no-store");
    if (!deps.pool || !deps.available()) {
      reply.code(503).send({ error: "Staffing subscriptions are unavailable." });
      return null;
    }
    const user = request.authenticatedUser;
    if (!user || user.isServiceUser || request.headers.authorization) {
      reply.code(403).send({ error: "A personal sign-in is required to follow staffing roles." });
      return null;
    }
    if (write && !deps.validateMutation(request, reply)) return null;
    const departmentId = await deps.resolveScope(request, reply);
    return departmentId ? { departmentId: departmentId.toLowerCase(), userId: user.id } : null;
  }

  app.get(path, async (request, reply) => {
    const scope = await readScope(request, reply);
    if (!scope) return reply;
    const client = await deps.pool!.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const account = await readAccount(client, scope);
      if (!account) {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "You do not have access to this location." });
      }
      const categories = account.manager ? null : await readStaffingCategoryMap(client, scope.departmentId);
      const { rows } = await client.query<Role & { mode: Mode }>(`
        SELECT role.id,role.name,role.category,COALESCE(subscription.mode,'off') AS mode
          FROM service_staffing_roles role LEFT JOIN service_staffing_role_subscriptions subscription
            ON subscription.department_id=role.department_id AND subscription.staffing_role_id=role.id AND subscription.user_id=$2
         WHERE role.department_id=$1 AND role.archived_at IS NULL
         ORDER BY lower(role.category),role.sort_order NULLS LAST,lower(role.name),role.id`,
      [scope.departmentId, scope.userId]);
      const roles = rows.filter(role => !categories || canViewStaffingPosition(categories, role))
        .map(({ id, name, category, mode }) => ({ id, name, ...(category ? { category } : {}), mode }));
      await client.query("COMMIT");
      return { roles };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  });

  app.put<{ Params: { roleId: string }; Body: { mode: Mode } }>(path + "/:roleId", {
    config: { realtimeBroadcast: false },
    schema: {
      params: { type: "object", additionalProperties: false, required: ["roleId"], properties: { roleId: { type: "string", format: "uuid" } } },
      body: { type: "object", additionalProperties: false, required: ["mode"], properties: { mode: { enum: ["off", "instant", "digest"] } } },
    },
  }, async (request, reply) => {
    const scope = await readScope(request, reply, true);
    if (!scope) return reply;
    const roleId = request.params.roleId.toLowerCase();
    const { mode } = request.body;
    const key = [scope.departmentId, scope.userId, roleId];
    const client = await deps.pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await deps.lockDepartmentForWrite(client, scope.departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const account = await readAccount(client, scope, true);
      if (!account) {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "You do not have access to this location." });
      }
      // Serialize creation and off against one another even when the subscription is absent.
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", ["staffing-role-subscription:" + key.join(":")]);
      if (mode === "off") {
        await client.query(`DELETE FROM service_staffing_role_subscriptions
          WHERE department_id=$1 AND user_id=$2 AND staffing_role_id=$3`, key);
      } else {
        if (!await readVisibleRole(client, scope, roleId, account.manager)) {
          await client.query("ROLLBACK");
          return reply.code(404).send({ error: "This active staffing role was not found at this location." });
        }
        const { rows: [current] } = await client.query<{ mode: SubscriptionMode }>(`
          SELECT mode FROM service_staffing_role_subscriptions
           WHERE department_id=$1 AND user_id=$2 AND staffing_role_id=$3 FOR UPDATE`, key);
        if (!current) {
          await client.query(`INSERT INTO service_staffing_role_subscriptions(department_id,user_id,staffing_role_id,mode)
            VALUES($1,$2,$3,$4)`, [...key, mode]);
        } else if (current.mode !== mode) {
          await client.query(`UPDATE service_staffing_role_subscriptions SET mode=$4,updated_at=clock_timestamp()
            WHERE department_id=$1 AND user_id=$2 AND staffing_role_id=$3`, [...key, mode]);
          await client.query(`UPDATE service_staffing_role_watch_jobs SET state='skipped'
            WHERE department_id=$1 AND user_id=$2 AND staffing_role_id=$3 AND state IN ('pending','claimed')`, key);
        }
      }
      await client.query("COMMIT");
      return { mode };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  });
}
