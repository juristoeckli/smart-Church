import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";

export const churchToolsEventStaffingMappingsTable = "churchtools_event_staffing_role_mappings";
const path = "/api/modules/sync/churchtools/event-staffing-role-mappings";
const reviewTokenPattern = "^[0-9a-f]{64}$";
const sourceIdPattern = /^[1-9][0-9]{0,127}$/;
const maxSourceServices = 20_000;
const maxMappingChanges = 1000;
type Db = Pick<PoolClient, "query">;
type SourceRole = { sourceServiceId: string; name: string; category?: string };
type LocalRole = { id: string; name: string; category?: string };
type Provider = { instanceUrl: string; encryptedToken: string; readCatalog: () => Promise<readonly SourceRole[] | null> };
type MappingChange = { sourceServiceKey: string; staffingRoleId: string | null };
type ReviewUpdate = { reviewToken: string; mappings: MappingChange[] };

function fingerprint(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function churchToolsStaffingServiceRef(instanceUrl: string, sourceServiceId: string) {
  return sourceIdPattern.test(sourceServiceId) ? fingerprint([instanceUrl, sourceServiceId]) : null;
}

export async function lockChurchToolsEventStaffingMappings(db: Db, departmentId: string) {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended('churchtools-event-staffing-mappings:' || $1::uuid::text,0))", [departmentId]);
}

function validSourceCatalog(rows: readonly SourceRole[]) {
  if (rows.length > maxSourceServices) return null;
  const verified = new Map<string, SourceRole>();
  for (const { sourceServiceId, name, category } of rows) {
    if (!sourceIdPattern.test(sourceServiceId) || verified.has(sourceServiceId)) return null;
    const cleanName = name.replace(/\p{Cc}/gu, " ").trim();
    const cleanCategory = category?.replace(/\p{Cc}/gu, " ").trim();
    if (!cleanName) return null;
    verified.set(sourceServiceId, { sourceServiceId, name: Array.from(cleanName).slice(0, 160).join(""),
      ...(cleanCategory ? { category: Array.from(cleanCategory).slice(0, 160).join("") } : {}) });
  }
  return [...verified.values()].sort((left, right) => left.sourceServiceId.localeCompare(right.sourceServiceId, "en"));
}

async function canManage(client: Db, departmentId: string, userId: string, provider: Provider, write: boolean) {
  const selected = await client.query(`SELECT 1
    FROM churchtools_sync_settings config
    JOIN department_memberships member ON member.department_id=config.department_id
    JOIN app_users actor ON actor.id=member.user_id
    WHERE config.department_id=$1 AND member.user_id=$2 AND member.role='site_admin'
      AND actor.is_enabled AND NOT actor.is_service_user AND NOT (actor.must_change_password AND actor.can_change_password)
      AND config.enabled AND config.instance_url=$3 AND config.encrypted_login_token=$4
    ${write ? "FOR SHARE OF config,member,actor" : ""}`, [departmentId, userId, provider.instanceUrl, provider.encryptedToken]);
  return selected.rowCount === 1;
}

async function currentReview(client: Db, departmentId: string, provider: Provider, verifiedRoles: readonly SourceRole[], write: boolean) {
  const { rows: localRoles } = await client.query<LocalRole>(`
    SELECT id,name,category FROM service_staffing_roles
    WHERE department_id=$1 AND archived_at IS NULL ORDER BY lower(category),lower(name),id ${write ? "FOR SHARE" : ""}`,
    [departmentId],
  );
  const { rows: saved } = await client.query<{ sourceServiceId: string; staffingRoleId: string }>(`
    SELECT source_service_id AS "sourceServiceId",staffing_role_id AS "staffingRoleId"
      FROM churchtools_event_staffing_role_mappings WHERE department_id=$1 AND instance_url=$2
    ORDER BY source_service_id`, [departmentId, provider.instanceUrl]);
  const chosen = new Map(saved.map(row => [row.sourceServiceId, row.staffingRoleId]));
  const sources = new Map<string, string>();
  const sourceRoles = verifiedRoles.map(({ sourceServiceId, ...role }) => {
    const sourceServiceKey = fingerprint(["churchtools-event-staffing-review", departmentId, provider.instanceUrl, sourceServiceId]);
    sources.set(sourceServiceKey, sourceServiceId);
    return { sourceServiceKey, ...role, staffingRoleId: chosen.get(sourceServiceId) ?? null };
  });
  const normalizedLocalRoles = localRoles.map(({ id, name, category }) => ({ id, name, ...(category ? { category } : {}) }));
  const review = (roles = sourceRoles) => ({ reviewToken: fingerprint([
    departmentId, provider.instanceUrl, provider.encryptedToken, roles, normalizedLocalRoles,
  ]), sourceRoles: roles, localRoles: normalizedLocalRoles });
  return { sources, chosen, localRoles, review };
}

export function registerChurchToolsEventStaffingRoleMappings(app: FastifyInstance, context: ModuleServerContext,
  getSource: (departmentId: string) => Promise<Provider | null>,
) {
  async function handle(request: FastifyRequest, reply: FastifyReply, update?: ReviewUpdate) {
    reply.header("Cache-Control", "private, no-store");
    if (!context.pool || !context.isDatabaseReady()) return reply.code(503).send({ error: "The database is unavailable." });
    const user = request.authenticatedUser;
    if (!user || user.isServiceUser || request.headers.authorization) return reply.code(403).send({ error: "Sign in as a location administrator." });
    if (update && !context.validateMutation(request, reply)) return reply;
    const chosenDepartmentId = await context.resolveDepartmentId(request, reply, true);
    if (!chosenDepartmentId) return reply;
    const departmentId = chosenDepartmentId.toLowerCase();
    let provider: Provider | null;
    let catalog: SourceRole[] | null;
    try {
      provider = await getSource(departmentId);
      if (!provider) return reply.code(409).send({ error: "Configure and enable the ChurchTools connection first." });
      const supplied = await provider.readCatalog();
      catalog = supplied && validSourceCatalog(supplied);
    } catch {
      return reply.code(502).send({ error: "ChurchTools staffing definitions could not be loaded." });
    }
    if (!catalog) return reply.code(409).send({ error: "A complete ChurchTools staffing catalog could not be verified." });
    const client = await context.pool.connect();
    try {
      await client.query(update ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      if (update && !await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      if (update) await lockChurchToolsEventStaffingMappings(client, departmentId);
      if (!await canManage(client, departmentId, user.id, provider, Boolean(update))) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "The ChurchTools connection or location permissions changed. Reload before continuing." });
      }
      const { sources, chosen, localRoles, review } = await currentReview(client, departmentId, provider, catalog, Boolean(update));
      const current = review();
      if (!update) {
        await client.query("COMMIT");
        return current;
      }
      if (update.reviewToken !== current.reviewToken) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "The staffing mappings or role choices changed. Reload before saving." });
      }
      const available = new Set(localRoles.map(role => role.id));
      const changes = new Map<string, string | null>();
      const visibleUpdates = new Map<string, string | null>();
      for (const { sourceServiceKey, staffingRoleId } of update.mappings) {
        const sourceId = sources.get(sourceServiceKey);
        const roleId = staffingRoleId?.toLowerCase() ?? null;
        if (!sourceId || changes.has(sourceId) || (roleId && !available.has(roleId))) {
          await client.query("ROLLBACK");
          return reply.code(400).send({ error: "Choose each verified ChurchTools service once and an active staffing role from this location." });
        }
        changes.set(sourceId, roleId);
        visibleUpdates.set(sourceServiceKey, roleId);
      }
      const saved = [...changes].filter(([sourceId, roleId]) => roleId && chosen.get(sourceId) !== roleId).map(([sourceId, roleId]) => ({
        source_service_id: sourceId, source_service_ref: churchToolsStaffingServiceRef(provider.instanceUrl, sourceId), staffing_role_id: roleId,
      }));
      const removed = [...changes].filter(([sourceId, roleId]) => !roleId && chosen.has(sourceId)).map(([sourceId]) => sourceId);
      if (saved.length) await client.query(`INSERT INTO churchtools_event_staffing_role_mappings
        (department_id,instance_url,source_service_id,source_service_ref,staffing_role_id)
        SELECT $1,$2,source_service_id,source_service_ref,staffing_role_id
        FROM jsonb_to_recordset($3::jsonb) AS changed(source_service_id text,source_service_ref text,staffing_role_id uuid)
        ON CONFLICT (department_id,instance_url,source_service_id) DO UPDATE
          SET staffing_role_id=EXCLUDED.staffing_role_id,updated_at=clock_timestamp()`, [departmentId, provider.instanceUrl, JSON.stringify(saved)]);
      if (removed.length) await client.query(`DELETE FROM churchtools_event_staffing_role_mappings
        WHERE department_id=$1 AND instance_url=$2 AND source_service_id=ANY($3::text[])`, [departmentId, provider.instanceUrl, removed]);
      const next = current.sourceRoles.map(role => visibleUpdates.has(role.sourceServiceKey)
        ? { ...role, staffingRoleId: visibleUpdates.get(role.sourceServiceKey) ?? null } : role);
      await client.query("COMMIT");
      return review(next);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  }

  app.get(path, (request, reply) => handle(request, reply));
  app.put<{ Body: ReviewUpdate }>(path, { config: { realtimeBroadcast: false }, schema: {
    body: { type: "object", additionalProperties: false, required: ["reviewToken", "mappings"], properties: {
      reviewToken: { type: "string", pattern: reviewTokenPattern },
      mappings: { type: "array", maxItems: maxMappingChanges, items: {
        type: "object", additionalProperties: false, required: ["sourceServiceKey", "staffingRoleId"], properties: {
          sourceServiceKey: { type: "string", pattern: reviewTokenPattern }, staffingRoleId: { type: ["string", "null"], format: "uuid" },
        },
      } },
    } },
  } }, (request, reply) => handle(request, reply, request.body));
}
