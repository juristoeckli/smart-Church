import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { mfaKeyAvailable } from "../../auth-mfa.js";
import { canManagePeopleFields } from "./field-privacy.js";

export const peopleMfaStatuses = ["enabled", "not_enabled", "no_account"] as const;
export type PeopleMfaStatus = typeof peopleMfaStatuses[number];
export const peopleMfaStatusSchema = { type: "string", enum: peopleMfaStatuses } as const;

export function canManagePeopleMfa(request: FastifyRequest) {
  const user = request.authenticatedUser;
  return Boolean(user && !user.isServiceUser && canManagePeopleFields(request)
    && (user.role === "server_admin" || user.serverPermissions.includes("server_manage")));
}

export const peopleMfaJoin = `
  LEFT JOIN person_mfa_policies person_policy ON person_policy.department_id=c.department_id AND person_policy.contact_id=c.id
  LEFT JOIN LATERAL (
    SELECT u.id, u.mfa_secret IS NOT NULL AS enabled,
      (u.mfa_required OR account_group_mfa_required(u.id) OR account_person_mfa_required(u.id)) AS required
    FROM department_memberships member JOIN app_users u ON u.id=member.user_id
    WHERE member.department_id=c.department_id AND member.contact_id=c.id AND NOT u.is_service_user AND NOT u.is_demo_account
  ) account_mfa ON true`;
const peopleMfaStatusSql = "CASE WHEN account_mfa.id IS NULL THEN 'no_account' WHEN account_mfa.enabled THEN 'enabled' ELSE 'not_enabled' END";
export const peopleMfaColumns = `
  ${peopleMfaStatusSql} AS "mfaStatus",
  (COALESCE(person_policy.required,false) OR COALESCE(account_mfa.required,false)) AS "mfaRequired",
  COALESCE(person_policy.required,false) AS "mfaPersonRequired",
  COALESCE(person_policy.revision,0) AS "mfaPolicyRevision"`;
export function peopleMfaFilterSql(canManage: boolean, parameter: "$16" | "$18") {
  return canManage ? `(${parameter}::text IS NULL OR (${peopleMfaStatusSql})=${parameter})` : `${parameter}::text IS NULL`;
}

type PersonPolicyInput = { contactId: string; expectedRevision: number };
type PersonPolicyRow = { id: string; required: boolean; revision: number };
type AccountRow = { id: string; role: string; server_permissions: string[]; is_enabled: boolean; is_demo_account: boolean; is_service_user: boolean };
const maxRevision = 2147483647;

/** A merge must preserve the most restrictive person policy, even when the source had no account. */
export async function mergePersonMfaPolicy(client: PoolClient, departmentId: string, keeperId: string, sourceId: string, actorId: string) {
  const { rows } = await client.query<{contact_id:string;required:boolean;revision:number}>(
    "SELECT contact_id,required,revision FROM person_mfa_policies WHERE department_id=$1 AND contact_id=ANY($2::uuid[]) ORDER BY contact_id FOR UPDATE",
    [departmentId,[keeperId,sourceId]],
  );
  const source = rows.find(row => row.contact_id === sourceId);
  if (!source) return true;
  const keeper = rows.find(row => row.contact_id === keeperId);
  if (!keeper) {
    await client.query("UPDATE person_mfa_policies SET contact_id=$3 WHERE department_id=$1 AND contact_id=$2", [departmentId,sourceId,keeperId]);
    await client.query("INSERT INTO person_mfa_policy_audit(department_id,contact_id,actor_user_id,required,revision) VALUES($1,$2,$3,$4,$5)", [departmentId,keeperId,actorId,source.required,source.revision]);
    return true;
  }
  if (source.required && !keeper.required) {
    if (keeper.revision >= maxRevision) return false;
    await client.query("UPDATE person_mfa_policies SET required=true,revision=revision+1 WHERE department_id=$1 AND contact_id=$2", [departmentId,keeperId]);
    await client.query("INSERT INTO person_mfa_policy_audit(department_id,contact_id,actor_user_id,required,revision) VALUES($1,$2,$3,true,$4)", [departmentId,keeperId,actorId,keeper.revision+1]);
  }
  await client.query("DELETE FROM person_mfa_policies WHERE department_id=$1 AND contact_id=$2", [departmentId,sourceId]);
  return true;
}

export function registerPeopleMfaPolicyRoutes(routes: FastifyInstance, context: ModuleServerContext,
  department: (request: FastifyRequest, reply: FastifyReply, write?: boolean) => Promise<string | null>) {
  routes.post<{ Body: { people: PersonPolicyInput[]; required: boolean } }>("/api/people-records/bulk-mfa", {
    config: { realtimeBroadcast: false },
    schema: { body: { type: "object", additionalProperties: false, required: ["people", "required"], properties: {
      required: { type: "boolean" },
      people: { type: "array", minItems: 1, maxItems: 500, items: {
        type: "object", additionalProperties: false, required: ["contactId", "expectedRevision"], properties: {
          contactId: { type: "string", format: "uuid" }, expectedRevision: { type: "integer", minimum: 0, maximum: maxRevision },
        },
      } },
    } } },
  }, async (request, reply) => {
    const departmentId = await department(request, reply, true);
    if (!departmentId || !context.validateMutation(request, reply)) return reply;
    if (!canManagePeopleMfa(request)) return reply.code(403).send({ error: "Account security and People management access are required." });
    const actorId = request.authenticatedUser!.id;
    const { people, required } = request.body;
    const selection = new Map(people.map(person => [person.contactId.toLowerCase(), person.expectedRevision]));
    if (selection.size !== people.length) return reply.code(400).send({ error: "Select distinct People records." });
    if (required && !mfaKeyAvailable()) return reply.code(503).send({ error: "Two-factor authentication is unavailable." });
    const client = await context.pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const { rows: contacts } = await client.query<PersonPolicyRow>(
        `SELECT c.id,COALESCE(policy.required,false) AS required,COALESCE(policy.revision,0) AS revision
         FROM contacts c LEFT JOIN person_mfa_policies policy ON policy.department_id=c.department_id AND policy.contact_id=c.id
         WHERE c.department_id=$1 AND c.id=ANY($2::uuid[]) ORDER BY c.id FOR UPDATE OF c`,
        [departmentId, [...selection.keys()]],
      );
      if (contacts.length !== selection.size) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "One or more People records could not be found at this location." });
      }
      const { rows: accounts } = await client.query<AccountRow>(
        `SELECT u.id,u.role,u.server_permissions,u.is_enabled,u.is_demo_account,u.is_service_user FROM app_users u
         WHERE u.id=$1 OR EXISTS(SELECT 1 FROM department_memberships member WHERE member.user_id=u.id AND member.department_id=$2 AND member.contact_id=ANY($3::uuid[]))
         ORDER BY u.id FOR UPDATE`, [actorId, departmentId, [...selection.keys()]],
      );
      const actor = accounts.find(account => account.id === actorId);
      if (!actor || !actor.is_enabled || actor.is_service_user || actor.is_demo_account
        || (actor.role !== "server_admin" && !actor.server_permissions.includes("server_manage"))
        || (actor.role !== "server_admin" && accounts.some(account => account.role === "server_admin"))) {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "Your permission to manage the selected account security policies changed." });
      }
      if (!await context.validateAccountSecuritySession?.(request, client, departmentId, "people_manage")) {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "A current account security management browser session is required." });
      }
      if (contacts.some(person => selection.get(person.id) !== person.revision
        || (person.required !== required && person.revision >= maxRevision))) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "One or more MFA policies have changed. Refresh the selected People records." });
      }
      const changed = contacts.filter(person => person.required !== required);
      for (const person of changed) {
        await client.query(
          `INSERT INTO person_mfa_policies(department_id,contact_id,required,revision) VALUES($1,$2,$3,$4)
           ON CONFLICT(department_id,contact_id) DO UPDATE SET required=EXCLUDED.required,revision=EXCLUDED.revision`,
          [departmentId, person.id, required, person.revision + 1],
        );
        await client.query(
          "INSERT INTO person_mfa_policy_audit(department_id,contact_id,actor_user_id,required,revision) VALUES($1,$2,$3,$4,$5)",
          [departmentId, person.id, actorId, required, person.revision + 1],
        );
      }
      await client.query("COMMIT");
      return reply.header("Cache-Control", "private, no-store").send({ updated: changed.length, unchanged: contacts.length - changed.length });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      if ((error as {code?: string})?.code === "55000") return reply.code(423).send({ error: "A linked account is read-only." });
      throw error;
    } finally { client.release(); }
  });
}
