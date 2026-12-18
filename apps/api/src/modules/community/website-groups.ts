import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { beginWebsiteAudit } from "../website-pages/website-audit-context.js";
import { listPublicWebsiteGroupIds, publicWebsiteGroupSourceCte } from "./website-groups-source.js";

const base = "/api/modules/community/website-groups";
const importInterval = "30 minutes";
const dueBatchSize = 50;
const maxRevision = 2_147_483_647;
const revisionRule = { type: "integer", minimum: 0, maximum: maxRevision } as const;
const uuidArray = { type: "array", items: { type: "string", format: "uuid" }, maxItems: 100 } as const;
const settingsFields = {
  expectedRevision: revisionRule,
  title: { type: "string", minLength: 1, maxLength: 120 },
  layout: { enum: ["cards", "list"] },
  displayLimit: { type: "integer", minimum: 1, maximum: 100 },
  categoryIds: uuidArray,
  targetGroupIds: uuidArray,
  ageGroupIds: uuidArray,
  enabled: { enum: [true, false] },
} as const;

const administratorRequired = { error: "Site administrator access is required to manage Website Groups." };
const unavailable = { error: "Website Groups is temporarily unavailable." };
const stale = { error: "Website Groups settings changed. Reload before saving." };
const pageDisabled = { error: "Enable Website Groups before importing groups." };
const invalidTitle = { error: "Enter a title for Website Groups." };
const duplicateFilters = { error: "Choose each Website Groups filter once." };
const invalidFilters = { error: "Choose Website Groups filters from this location." };

const filterFields = [
  { selection: "categoryIds", choices: "categories" },
  { selection: "targetGroupIds", choices: "targetGroups" },
  { selection: "ageGroupIds", choices: "ageGroups" },
] as const;

type Revision = { expectedRevision: number };
type Preferences = {
  title: string; layout: "cards" | "list"; displayLimit: number; enabled: boolean;
  categoryIds: string[]; targetGroupIds: string[]; ageGroupIds: string[];
};
type SavedSettings = Preferences & { pageId: string; revision: number; lastImportAt: Date | null; nextImportAt: Date | null };
type Settings = Omit<SavedSettings, "pageId"> & { pageId: string | null };
type Definition = { id: string; name: string };
type Choices = { categories: Definition[]; targetGroups: Definition[]; ageGroups: Definition[] };
type AdminAccess = { pool: Pool; departmentId: string; userId: string };
type Change = { mode: "settings"; settings: Preferences } | { mode: "import" };
type DueImport = { department_id: string; due_at: string };
type WorkerContext = Pick<ModuleServerContext, "pool" | "activation" | "isDatabaseReady" | "lockDepartmentForWrite">;

const columns = `page_id AS "pageId",revision,title,layout,display_limit AS "displayLimit",enabled,
  category_ids AS "categoryIds",target_group_ids AS "targetGroupIds",age_group_ids AS "ageGroupIds",
  last_import_at AS "lastImportAt",next_import_at AS "nextImportAt"`;
const emptySettings: Settings = {
  pageId: null, revision: 0, title: "Church Groups", layout: "cards", displayLimit: 20, enabled: false,
  categoryIds: [], targetGroupIds: [], ageGroupIds: [], lastImportAt: null, nextImportAt: null,
};

async function readSettings(client: PoolClient, departmentId: string, lock = false): Promise<Settings> {
  const { rows: [settings] } = await client.query<SavedSettings>(
    `SELECT ${columns} FROM community_website_groups_settings WHERE department_id=$1${lock ? " FOR UPDATE" : ""}`, [departmentId],
  );
  return settings ?? emptySettings;
}

async function hasFreshAuthority(client: PoolClient, { departmentId, userId }: AdminAccess, write: boolean) {
  const result = await client.query(`
    SELECT 1 FROM departments site
      JOIN department_memberships membership ON membership.department_id=site.id
      JOIN app_users account ON account.id=membership.user_id
     WHERE site.id=$1 AND membership.user_id=$2 AND membership.role='site_admin'
       AND account.is_enabled AND NOT account.is_service_user
       AND NOT (account.must_change_password AND account.can_change_password)
     ${write ? "FOR SHARE OF site,membership,account" : ""}`, [departmentId, userId]);
  return result.rowCount === 1;
}

async function lockWebsiteGroups(client: PoolClient, departmentId: string, wait: boolean) {
  if (wait) {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('website-groups:' || $1::text,0))", [departmentId]);
    return true;
  }
  const { rows: [lock] } = await client.query<{ acquired: boolean }>(
    "SELECT pg_try_advisory_xact_lock(hashtextextended('website-groups:' || $1::text,0)) AS acquired", [departmentId],
  );
  return lock?.acquired === true;
}

async function readChoices(client: PoolClient, departmentId: string): Promise<Choices> {
  const { rows: categories } = await client.query<Definition>(`
    SELECT id,name FROM group_category_definitions WHERE department_id=$1 ORDER BY lower(name),id`, [departmentId]);
  const { rows: audiences } = await client.query<Definition & { kind: "target" | "age" }>(`
    SELECT id,name,kind FROM group_audience_definitions WHERE department_id=$1 ORDER BY sort_order,lower(name),id`, [departmentId]);
  return {
    categories,
    targetGroups: audiences.filter(row => row.kind === "target").map(({ id, name }) => ({ id, name })),
    ageGroups: audiences.filter(row => row.kind === "age").map(({ id, name }) => ({ id, name })),
  };
}

function normalizeSettings(settings: Preferences): Preferences {
  return {
    ...settings, title: settings.title.trim(),
    categoryIds: settings.categoryIds.map(id => id.toLowerCase()),
    targetGroupIds: settings.targetGroupIds.map(id => id.toLowerCase()),
    ageGroupIds: settings.ageGroupIds.map(id => id.toLowerCase()),
  };
}

function validateSettings(current: Settings, desired: Preferences, options: Choices) {
  if (!desired.title || desired.title.includes("\0")) return invalidTitle;
  for (const { selection, choices } of filterFields) {
    const ids = desired[selection];
    if (new Set(ids).size !== ids.length) return duplicateFilters;
    const allowed = new Set([...options[choices].map(item => item.id), ...current[selection]]);
    if (ids.some(id => !allowed.has(id))) return invalidFilters;
  }
  return null;
}

function sameSettings(current: Settings, desired: Preferences) {
  return current.title === desired.title && current.layout === desired.layout
    && current.displayLimit === desired.displayLimit && current.enabled === desired.enabled
    && filterFields.every(({ selection }) => current[selection].length === desired[selection].length
      && current[selection].every((id, index) => id === desired[selection][index]));
}

async function saveSettings(client: PoolClient, departmentId: string, current: Settings, desired: Preferences) {
  const args = [departmentId, desired.title, desired.layout, desired.displayLimit,
    desired.categoryIds, desired.targetGroupIds, desired.ageGroupIds, desired.enabled];
  const { rows: [settings] } = current.pageId
    ? await client.query<SavedSettings>(`
        UPDATE community_website_groups_settings SET title=$2,layout=$3,display_limit=$4,
          category_ids=$5,target_group_ids=$6,age_group_ids=$7,enabled=$8,revision=revision+1,
          next_import_at=CASE WHEN NOT $8 THEN NULL WHEN NOT enabled THEN statement_timestamp() ELSE next_import_at END
        WHERE department_id=$1 AND revision=$9 RETURNING ${columns}`, [...args, current.revision])
    : await client.query<SavedSettings>(`
        INSERT INTO community_website_groups_settings(
          department_id,title,layout,display_limit,category_ids,target_group_ids,age_group_ids,enabled,page_id,revision,next_import_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,1,CASE WHEN $8 THEN statement_timestamp() END)
        ON CONFLICT (department_id) DO NOTHING RETURNING ${columns}`, [...args, randomUUID()]);
  return settings;
}

async function readCurrentGroupCount(client: PoolClient, departmentId: string, pageId: string | null) {
  if (!pageId) return 0;
  const { rows: [total] } = await client.query<{ count: number }>(`
    ${await publicWebsiteGroupSourceCte(client)}
    SELECT count(*)::int AS count FROM public_website_groups source JOIN community_website_group_ids cached
      ON cached.department_id=$1 AND cached.group_id=source.id`, [departmentId, null]);
  return total?.count ?? 0;
}

async function refreshWebsiteGroups(client: PoolClient, departmentId: string) {
  const ids = await listPublicWebsiteGroupIds(client, departmentId);
  const { rows: [settings] } = await client.query<SavedSettings>(`
    WITH inserted AS (
      INSERT INTO community_website_group_ids(department_id,group_id)
        SELECT $1,group_id FROM unnest($2::uuid[]) AS imported(group_id)
      ON CONFLICT DO NOTHING
    ), pruned AS (
      DELETE FROM community_website_group_ids WHERE department_id=$1 AND NOT (group_id=ANY($2::uuid[]))
    )
    UPDATE community_website_groups_settings SET last_import_at=statement_timestamp(),
      next_import_at=statement_timestamp()+interval '${importInterval}'
     WHERE department_id=$1 RETURNING ${columns}`, [departmentId, ids]);
  if (!settings) throw new Error("Website Groups settings disappeared while importing groups.");
  return { settings, groupCount: ids.length };
}

function isSerializationFailure(error: unknown) {
  return (error as { code?: string } | null)?.code === "40001";
}

export function registerWebsiteGroupsSettings(app: FastifyInstance, context: ModuleServerContext) {
  const { pool, activation, isDatabaseReady, resolveDepartmentId, validateMutation } = context;

  async function adminScope(request: FastifyRequest, reply: FastifyReply): Promise<AdminAccess | null> {
    reply.header("Cache-Control", "private, no-store");
    if (!activation.isEnabled() || !pool || !isDatabaseReady()) {
      reply.code(503).send(unavailable);
      return null;
    }
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return null;
    const user = request.authenticatedUser;
    if (!user || user.isServiceUser || request.activeDepartmentRole !== "site_admin") {
      reply.code(403).send(administratorRequired);
      return null;
    }
    return { pool, departmentId, userId: user.id };
  }

  async function mutate(request: FastifyRequest, reply: FastifyReply, expectedRevision: number, change: Change) {
    const access = await adminScope(request, reply);
    if (!access || !validateMutation(request, reply)) return reply;
    const { departmentId } = access;
    const client = await access.pool.connect();
    const reject = async (status: number, body: { error: string }) => {
      await client.query("ROLLBACK");
      return reply.code(status).send(body);
    };

    try {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
          if (!await context.lockDepartmentForWrite(client, departmentId)) {
            return await reject(423, { error: "This location is read-only." });
          }
          await lockWebsiteGroups(client, departmentId, true);
          if (!await hasFreshAuthority(client, access, true)) return await reject(403, administratorRequired);
          await beginWebsiteAudit(client, departmentId, access.userId);
          const current = await readSettings(client, departmentId, true);
          if (current.revision !== expectedRevision) return await reject(409, stale);
          const choices = await readChoices(client, departmentId);
          let saved = current;
          let groupCount: number;
          if (change.mode === "import") {
            if (!current.pageId || !current.enabled) return await reject(409, pageDisabled);
            const imported = await refreshWebsiteGroups(client, departmentId);
            saved = imported.settings;
            groupCount = imported.groupCount;
          } else {
            const desired = normalizeSettings(change.settings);
            const invalid = validateSettings(current, desired, choices);
            if (invalid) return await reject(400, invalid);
            if (!current.pageId || !sameSettings(current, desired)) {
              if (current.revision >= maxRevision) return await reject(409, stale);
              const changed = await saveSettings(client, departmentId, current, desired);
              if (!changed) return await reject(409, stale);
              saved = changed;
            }
            groupCount = await readCurrentGroupCount(client, departmentId, saved.pageId);
          }
          const result = { ...saved, ...choices, groupCount };
          await client.query("COMMIT");
          return result;
        } catch (error) {
          await client.query("ROLLBACK").catch(() => undefined);
          if (!isSerializationFailure(error)) throw error;
        }
      }
      return reply.code(409).send(stale);
    } finally {
      client.release();
    }
  }

  app.get(base + "/settings", async (request, reply) => {
    const access = await adminScope(request, reply);
    if (!access) return reply;
    const client = await access.pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      if (!await hasFreshAuthority(client, access, false)) {
        await client.query("ROLLBACK");
        return reply.code(403).send(administratorRequired);
      }
      const settings = await readSettings(client, access.departmentId);
      const choices = await readChoices(client, access.departmentId);
      const groupCount = await readCurrentGroupCount(client, access.departmentId, settings.pageId);
      await client.query("COMMIT");
      return { ...settings, ...choices, groupCount };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.put<{ Body: Revision & Preferences }>(base + "/settings", {
    config: { realtimeBroadcast: false },
    schema: { body: { type: "object", additionalProperties: false, required: Object.keys(settingsFields), properties: settingsFields } },
    preValidation: async (request, reply) => {
      for (const { selection } of filterFields) {
        const ids = request.body?.[selection];
        if (ids !== undefined && (!Array.isArray(ids) || ids.some(id => typeof id !== "string"))) {
          return reply.code(400).send(invalidFilters);
        }
      }
    },
  }, (request, reply) => {
    const { expectedRevision, ...settings } = request.body;
    return mutate(request, reply, expectedRevision, { mode: "settings", settings });
  });
  app.post<{ Body: Revision }>(base + "/import", {
    config: { realtimeBroadcast: false },
    schema: { body: { type: "object", additionalProperties: false, required: ["expectedRevision"], properties: { expectedRevision: revisionRule } } },
  }, (request, reply) => mutate(request, reply, request.body.expectedRevision, { mode: "import" }));
}

export async function runDueWebsiteGroupsImports(context: WorkerContext, onError?: (error: unknown, departmentId: string) => void) {
  const { pool, activation, isDatabaseReady, lockDepartmentForWrite } = context;
  if (!pool || !activation.isEnabled() || !isDatabaseReady()) return;
  let cursor: DueImport | undefined;
  for (;;) {
    const { rows }: { rows: DueImport[] } = await pool.query<DueImport>(`
      SELECT department_id,next_import_at::text AS due_at FROM community_website_groups_settings
       WHERE enabled AND next_import_at<=now()
         AND ($1::timestamptz IS NULL OR (next_import_at,department_id)>($1::timestamptz,$2::uuid))
       ORDER BY next_import_at,department_id LIMIT $3`, [cursor?.due_at ?? null, cursor?.department_id ?? null, dueBatchSize]);
    for (const candidate of rows) {
      cursor = candidate;
      const departmentId = candidate.department_id;
      const client = await pool.connect();
      try {
        await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
        if (!await lockDepartmentForWrite(client, departmentId) || !await lockWebsiteGroups(client, departmentId, false)) {
          await client.query("ROLLBACK");
          continue;
        }
        const { rows: [due] } = await client.query(`
          SELECT 1 FROM community_website_groups_settings
           WHERE department_id=$1 AND enabled AND next_import_at=$2::timestamptz AND next_import_at<=now() FOR UPDATE`,
        [departmentId, candidate.due_at]);
        if (due) await refreshWebsiteGroups(client, departmentId);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        if (!isSerializationFailure(error)) onError?.(error, departmentId);
      } finally {
        client.release();
      }
    }
    if (rows.length < dueBatchSize) return;
  }
}
