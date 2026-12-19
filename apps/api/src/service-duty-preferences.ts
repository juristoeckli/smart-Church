import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { canViewStaffingPosition, readStaffingCategoryMap } from "./event-staffing-categories.js";
import { hasLocationPermission } from "./location-grants.js";

const maximumMonthlyAssignments = 100;
const timePreferences = ["any", "prefer_mornings", "prefer_evenings", "mornings_only", "evenings_only"] as const;
const spousePreferences = ["either", "together", "apart"] as const;
const validTimePreferences: ReadonlySet<unknown> = new Set(timePreferences);
const validSpousePreferences: ReadonlySet<unknown> = new Set(spousePreferences);
const path = "/api/events/duty-preferences";
const uuid = { type: "string", format: "uuid" } as const;
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const targetQuery = { type: "object", properties: { contactId: uuid } } as const;
const roleParams = { type: "object", required: ["roleId"], properties: { roleId: uuid } } as const;
const fields = 'staffing_role_id AS "staffingRoleId", maximum_per_month AS "maximumPerMonth", time_preference AS "timePreference", spouse_preference AS "spousePreference"';

type Db = Pick<PoolClient, "query">;
type PreferenceQuery = { contactId?: string };
type PreferenceScope = { departmentId: string; userId: string; targetContactId?: string; canManage: boolean };
type DutyRole = { id: string; name: string; category?: string };
type DutyPreferenceInput = {
  maximumPerMonth: number | null;
  timePreference: typeof timePreferences[number];
  spousePreference: typeof spousePreferences[number];
};
type DutyPreference = DutyPreferenceInput & { staffingRoleId: string };
type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply, manage: boolean) => Promise<string | null>;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
};

export function validDutyPreferenceSnapshot(rows: unknown, sourceDepartmentId: string,
  contacts: ReadonlyArray<Record<string, unknown>>, roles: ReadonlyArray<Record<string, unknown>>) {
  if (!Array.isArray(rows)) return false;
  const contactIds = new Set(contacts.filter(row => row?.department_id === sourceDepartmentId).map(row => row.id));
  const roleIds = new Set(roles.filter(row => row?.department_id === sourceDepartmentId).map(row => row.id));
  const keys = new Set<string>();
  for (const row of rows) {
    if (!row || Object.keys(row).length !== 6 || row.department_id !== sourceDepartmentId ||
      typeof row.contact_id !== "string" || !uuidPattern.test(row.contact_id) || !contactIds.has(row.contact_id) ||
      typeof row.staffing_role_id !== "string" || !uuidPattern.test(row.staffing_role_id) || !roleIds.has(row.staffing_role_id) ||
      (row.maximum_per_month !== null && (!Number.isInteger(row.maximum_per_month) || row.maximum_per_month < 0 || row.maximum_per_month > maximumMonthlyAssignments)) ||
      !validTimePreferences.has(row.time_preference) || !validSpousePreferences.has(row.spouse_preference)) return false;
    const key = row.contact_id + ":" + row.staffing_role_id;
    if (keys.has(key)) return false;
    keys.add(key);
  }
  return true;
}

async function scopedContactId(db: Db, scope: PreferenceScope, lock = false) {
  const { rows: [contact] } = await (scope.targetContactId ? db.query<{ id: string }>(
    "SELECT id FROM contacts WHERE department_id=$1 AND id=$2 AND archived_at IS NULL" + (lock ? " FOR SHARE" : ""),
    [scope.departmentId, scope.targetContactId],
  ) : db.query<{ id: string }>(`
    SELECT person.id FROM department_memberships member
    JOIN contacts person ON person.department_id=member.department_id AND person.id=member.contact_id
    WHERE member.department_id=$1 AND member.user_id=$2 AND person.archived_at IS NULL` + (lock ? " FOR SHARE OF person,member" : ""),
    [scope.departmentId, scope.userId],
  ));
  return contact?.id ?? null;
}

function contactScopeError(reply: FastifyReply, managerTarget: boolean) {
  return managerTarget
    ? reply.code(404).send({ error: "This active contact was not found at this location." })
    : reply.code(409).send({ error: "Link your account to an active person record at this location to manage duty preferences." });
}

async function visibleDutyRoles(db: Db, scope: PreferenceScope, roleId?: string) {
  const { rows: roles } = await db.query<DutyRole>(`
    SELECT id,name,category FROM service_staffing_roles
    WHERE department_id=$1 AND archived_at IS NULL AND ($2::uuid IS NULL OR id=$2)
    ORDER BY lower(category),lower(name),id` + (roleId ? " FOR SHARE" : ""),
    [scope.departmentId, roleId ?? null],
  );
  const categories = scope.canManage ? null : await readStaffingCategoryMap(db, scope.departmentId);
  return roles.filter(role => !categories || canViewStaffingPosition(categories, role))
    .map(({ category, ...role }) => ({ ...role, ...(category ? { category } : {}) }));
}

export function registerDutyPreferenceRoutes(app: FastifyInstance, deps: Dependencies) {
  const { pool } = deps;
  async function scopeFor(request: FastifyRequest<{ Querystring: PreferenceQuery }>, reply: FastifyReply, mutation = false): Promise<PreferenceScope | null> {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !deps.available()) {
      reply.code(503).send({ error: "Duty preferences are unavailable." });
      return null;
    }
    const user = request.authenticatedUser;
    if (!user || user.isServiceUser) {
      reply.code(403).send({ error: "A personal account is required to use duty preferences." });
      return null;
    }
    if (mutation && !deps.validateMutation(request, reply)) return null;
    const targetContactId = request.query.contactId;
    const departmentId = await deps.resolveScope(request, reply, Boolean(targetContactId));
    if (!departmentId) return null;
    const canManage = hasLocationPermission(request.activeDepartmentRole ?? null, request.activeDepartmentPermissions ?? null, "events_manage");
    return { departmentId, userId: user.id, targetContactId, canManage };
  }

  app.get<{ Querystring: PreferenceQuery }>(path, { schema: { querystring: targetQuery } }, async (request, reply) => {
    const scope = await scopeFor(request, reply);
    if (!scope) return reply;
    const contactId = await scopedContactId(pool!, scope);
    if (!contactId) return contactScopeError(reply, Boolean(scope.targetContactId));
    const roles = await visibleDutyRoles(pool!, scope);
    const { rows: preferences } = await pool!.query<DutyPreference>(`
      SELECT ${fields} FROM service_duty_preferences
      WHERE department_id=$1 AND contact_id=$2 AND staffing_role_id=ANY($3::uuid[]) ORDER BY staffing_role_id`,
      [scope.departmentId, contactId, roles.map(role => role.id)],
    );
    return { roles, preferences };
  });

  async function mutate(request: FastifyRequest<{ Querystring: PreferenceQuery; Params: { roleId: string } }>,
    reply: FastifyReply, input?: DutyPreferenceInput) {
    const scope = await scopeFor(request, reply, true);
    if (!scope) return reply;
    const client = await pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await deps.lockDepartmentForWrite(client, scope.departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only while it is a redundancy standby or fenced site." });
      }
      const contactId = await scopedContactId(client, scope, true);
      if (!contactId) {
        await client.query("ROLLBACK");
        return contactScopeError(reply, Boolean(scope.targetContactId));
      }
      const { roleId } = request.params;
      if (!(await visibleDutyRoles(client, scope, roleId)).length) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "This active staffing role was not found at this location." });
      }
      let saved: DutyPreference | undefined;
      if (input) {
        ({ rows: [saved] } = await client.query<DutyPreference>(`
          INSERT INTO service_duty_preferences(department_id,contact_id,staffing_role_id,maximum_per_month,time_preference,spouse_preference)
          VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(department_id,contact_id,staffing_role_id) DO UPDATE SET
            maximum_per_month=EXCLUDED.maximum_per_month,time_preference=EXCLUDED.time_preference,spouse_preference=EXCLUDED.spouse_preference
          RETURNING ${fields}`, [scope.departmentId, contactId, roleId, input.maximumPerMonth, input.timePreference, input.spousePreference]));
      } else {
        await client.query("DELETE FROM service_duty_preferences WHERE department_id=$1 AND contact_id=$2 AND staffing_role_id=$3",
          [scope.departmentId, contactId, roleId]);
      }
      await client.query("COMMIT");
      return saved ? saved : reply.code(204).send();
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  app.put<{ Querystring: PreferenceQuery; Params: { roleId: string }; Body: DutyPreferenceInput }>(path + "/:roleId", {
    schema: { params: roleParams, querystring: targetQuery, body: {
      type: "object", additionalProperties: false, required: ["maximumPerMonth", "timePreference", "spousePreference"],
      properties: {
        maximumPerMonth: { type: ["integer", "null"], minimum: 0, maximum: maximumMonthlyAssignments },
        timePreference: { type: "string", enum: timePreferences },
        spousePreference: { type: "string", enum: spousePreferences },
      },
    } },
  }, async (request, reply) => mutate(request, reply, request.body));

  app.delete<{ Querystring: PreferenceQuery; Params: { roleId: string } }>(path + "/:roleId", {
    schema: { params: roleParams, querystring: targetQuery },
  }, async (request, reply) => mutate(request, reply));
}
