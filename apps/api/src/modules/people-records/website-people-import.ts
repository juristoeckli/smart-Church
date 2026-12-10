import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import {
  normalizeWebsitePeopleLegacyRoleKey, prepareWebsitePeopleSourceContacts, readWebsitePeopleSourceGroups,
  type WebsitePeopleSourceApproval, type WebsitePeopleSourceContact, type WebsitePeopleSourceGroup,
} from "./website-people-source.js";

const base = "/api/modules/people-records/website-people";
const pageSize = 50;
const groupBatchSize = 100;
const groupScanLimit = 1000;
const dueBatchSize = 50;
const interval = "30 minutes";
const maxRevision = 2_147_483_647;
const uuid = { type: "string", format: "uuid" } as const;
const expectedRevision = { type: "integer", minimum: 0, maximum: maxRevision } as const;
const settingsFields = {
  expectedRevision,
  automatic: { enum: [true, false] },
  approvals: { type: "array", maxItems: 100, items: {
    type: "object", additionalProperties: false, required: ["groupId", "kind"],
    properties: { groupId: uuid, kind: { enum: ["managed", "legacy"] }, roleId: uuid, roleKey: { type: "string" } },
  } },
} as const;
const listQuery = {
  type: "object", additionalProperties: false,
  properties: { q: { type: "string", maxLength: 120 }, offset: { type: "integer", minimum: 0, maximum: maxRevision - groupScanLimit } },
} as const;

const denied = { error: "Site administrator access is required to manage Website People imports." };
const unavailable = { error: "Website People import is temporarily unavailable." };
const moduleDisabled = { error: "People Records is disabled for this location." };
const stale = { error: "Website People import settings changed. Reload before saving." };
const invalidApprovals = { error: "Choose valid Website People group roles." };
const duplicateApprovals = { error: "Choose each Website People group role only once." };
const unknownApproval = { error: "Choose available group roles from this location." };
const invalidSearch = { error: "Enter valid search text." };

type Revision = { expectedRevision: number };
type Preferences = { approvals: WebsitePeopleSourceApproval[]; automatic: boolean };
type Settings = Preferences & { revision: number; lastImportAt: Date | null; nextImportAt: Date | null };
type AdminAccess = { pool: Pool; departmentId: string; userId: string };
type Change = { mode: "settings"; settings: Preferences } | { mode: "import" };
type ListQuery = { q?: string; offset?: number };
type GroupPageRow = { id: string; sort_key: string };
type DueImport = { department_id: string; due_at: string };
type WorkerContext = Pick<ModuleServerContext, "pool" | "activation" | "isDatabaseReady" | "lockDepartmentForWrite">;
type ReadResult = { status: number; body: unknown };

const columns = 'revision,approvals,automatic,last_import_at AS "lastImportAt",next_import_at AS "nextImportAt"';
const emptySettings: Settings = { revision: 0, approvals: [], automatic: false, lastImportAt: null, nextImportAt: null };

async function noStore(_request: FastifyRequest, reply: FastifyReply, payload: unknown) {
  reply.header("Cache-Control", "private, no-store");
  return payload;
}

function approvalKey(approval: WebsitePeopleSourceApproval) {
  const role = approval.kind === "managed" ? approval.roleId : approval.roleKey;
  return `${approval.groupId}:${approval.kind}:${role}`;
}

function isApprovalInput(value: unknown): value is WebsitePeopleSourceApproval {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 3) return false;
  const item = value as Record<string, unknown>;
  return typeof item.groupId === "string"
    && (item.kind === "managed" ? typeof item.roleId === "string" : item.kind === "legacy" && typeof item.roleKey === "string");
}

function normalizedApproval(value: WebsitePeopleSourceApproval): WebsitePeopleSourceApproval | null {
  const groupId = value.groupId.toLowerCase();
  if (value.kind === "managed") return { groupId, kind: value.kind, roleId: value.roleId.toLowerCase() };
  const roleKey = normalizeWebsitePeopleLegacyRoleKey(value.roleKey);
  return roleKey === null ? null : { groupId, kind: value.kind, roleKey };
}

async function validateApprovals(client: PoolClient, departmentId: string, current: Settings, approvals: WebsitePeopleSourceApproval[]) {
  const existing = new Set(current.approvals.map(approvalKey));
  const proposed = new Set(approvals.map(approvalKey));
  if (proposed.size !== approvals.length) return duplicateApprovals;
  const additions = approvals.filter(approval => !existing.has(approvalKey(approval)));
  if (!additions.length) return null;

  const groups = await readWebsitePeopleSourceGroups(client, departmentId, additions.map(approval => approval.groupId));
  const available = new Set(groups.flatMap(group => group.roles.map(role => approvalKey({ ...role, groupId: group.groupId }))));
  return additions.some(approval => !available.has(approvalKey(approval))) ? unknownApproval : null;
}

async function readApprovalLabels(client: PoolClient, departmentId: string, approvals: WebsitePeopleSourceApproval[]) {
  const groups = await readWebsitePeopleSourceGroups(client, departmentId, approvals.map(approval => approval.groupId));
  const groupNames = new Map(groups.map(group => [group.groupId, group.name]));
  const roleLabels = new Map(groups.flatMap(group => group.roles.map(role => [
    approvalKey({ ...role, groupId: group.groupId }), role.label,
  ] as const)));
  return approvals.map(approval => ({
    approval, groupName: groupNames.get(approval.groupId) ?? null, roleLabel: roleLabels.get(approvalKey(approval)) ?? null,
  }));
}

const importedDrafts = `FROM eligible_website_people person
  JOIN people_website_import_drafts draft ON draft.department_id=$1 AND draft.contact_id=person.contact_id`;

async function countWebsitePeopleSourceDrafts(client: PoolClient, departmentId: string, approvals: WebsitePeopleSourceApproval[]) {
  if (!approvals.length) return 0;
  const { cte, params } = await prepareWebsitePeopleSourceContacts(client, departmentId, approvals);
  const { rows: [total] } = await client.query<{ count: number }>(`${cte}
    SELECT count(*)::int AS count ${importedDrafts}`, params);
  return total?.count ?? 0;
}

async function readDraftsPage(client: PoolClient, departmentId: string, approvals: WebsitePeopleSourceApproval[], q: string, offset: number) {
  if (!approvals.length) return { drafts: [], nextOffset: null };
  const { cte, params } = await prepareWebsitePeopleSourceContacts(client, departmentId, approvals);
  const { rows } = await client.query<WebsitePeopleSourceContact>(`${cte}
    SELECT person.contact_id AS "contactId",person.first_name AS "firstName",person.last_name AS "lastName" ${importedDrafts}
     WHERE $4='' OR strpos(lower(concat_ws(' ',person.first_name,person.last_name)),lower($4))>0
     ORDER BY lower(person.last_name),lower(person.first_name),person.contact_id LIMIT $5 OFFSET $6`, [...params, q, pageSize + 1, offset]);
  return { drafts: rows.slice(0, pageSize), nextOffset: rows.length > pageSize ? offset + pageSize : null };
}

async function readSettings(client: PoolClient, departmentId: string, lock = false): Promise<Settings> {
  const { rows: [settings] } = await client.query<Settings>(`
    SELECT ${columns} FROM people_website_import_settings WHERE department_id=$1${lock ? " FOR UPDATE" : ""}`, [departmentId]);
  return settings ?? emptySettings;
}

async function readAuthority(client: PoolClient, { departmentId, userId }: AdminAccess, write: boolean) {
  const { rows: [site] } = await client.query<{ module_enabled: boolean }>(`
    SELECT 'people-records'=ANY(site.enabled_modules) AS module_enabled
      FROM departments site
      JOIN department_memberships membership ON membership.department_id=site.id
      JOIN app_users account ON account.id=membership.user_id
     WHERE site.id=$1 AND membership.user_id=$2 AND membership.role='site_admin'
       AND account.is_enabled AND NOT account.is_service_user
       AND NOT (account.must_change_password AND account.can_change_password)
     ${write ? "FOR SHARE OF site,membership,account" : ""}`, [departmentId, userId]);
  if (!site) return { status: 403, body: denied };
  return site.module_enabled ? null : { status: 404, body: moduleDisabled };
}

async function lockImport(client: PoolClient, departmentId: string, wait: boolean) {
  if (wait) {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('website-people:' || $1::text,0))", [departmentId]);
    return true;
  }
  const { rows: [lock] } = await client.query<{ acquired: boolean }>(
    "SELECT pg_try_advisory_xact_lock(hashtextextended('website-people:' || $1::text,0)) AS acquired", [departmentId],
  );
  return lock?.acquired === true;
}

async function saveSettings(
  client: PoolClient, departmentId: string, current: Settings, desired: Preferences, scopeChanged: boolean,
) {
  const args = [departmentId, JSON.stringify(desired.approvals), desired.automatic];
  const { rows: [saved] } = current.revision
    ? await client.query<Settings>(`
        UPDATE people_website_import_settings SET approvals=$2::jsonb,automatic=$3,revision=revision+1,
          next_import_at=CASE WHEN NOT $3 THEN NULL WHEN NOT automatic OR $5 THEN statement_timestamp() ELSE next_import_at END
         WHERE department_id=$1 AND revision=$4 RETURNING ${columns}`, [...args, current.revision, scopeChanged])
    : await client.query<Settings>(`
        INSERT INTO people_website_import_settings(department_id,revision,approvals,automatic,next_import_at)
        VALUES ($1,1,$2::jsonb,$3,CASE WHEN $3 THEN statement_timestamp() END)
        ON CONFLICT (department_id) DO NOTHING RETURNING ${columns}`, args);
  return saved;
}

async function refreshImport(client: PoolClient, departmentId: string, approvals: WebsitePeopleSourceApproval[]) {
  const { cte, params } = await prepareWebsitePeopleSourceContacts(client, departmentId, approvals);
  const { rows: [saved] } = await client.query<Settings & { draftCount: number }>(`${cte}, imported AS (
      INSERT INTO people_website_import_drafts(department_id,contact_id)
        SELECT $1,contact_id FROM eligible_website_people
      ON CONFLICT DO NOTHING
    ), pruned AS (
      DELETE FROM people_website_import_drafts draft WHERE draft.department_id=$1
        AND NOT EXISTS (SELECT 1 FROM eligible_website_people person WHERE person.contact_id=draft.contact_id)
    )
    UPDATE people_website_import_settings SET last_import_at=statement_timestamp(),
      next_import_at=CASE WHEN automatic THEN statement_timestamp()+interval '${interval}' ELSE NULL END
     WHERE department_id=$1 RETURNING ${columns},(SELECT count(*)::int FROM eligible_website_people) AS "draftCount"`, params);
  if (!saved) throw new Error("Website People import settings disappeared while refreshing drafts.");
  const { draftCount, ...settings } = saved;
  return { settings, draftCount };
}

async function pruneRemovedApprovals(client: PoolClient, departmentId: string, approvals: WebsitePeopleSourceApproval[]) {
  const { cte, params } = await prepareWebsitePeopleSourceContacts(client, departmentId, approvals);
  await client.query(`${cte}
    DELETE FROM people_website_import_drafts draft WHERE draft.department_id=$1
      AND NOT EXISTS (SELECT 1 FROM eligible_website_people person WHERE person.contact_id=draft.contact_id)`, params);
}

async function readGroupsPage(client: PoolClient, departmentId: string, q: string, offset: number) {
  const groups: WebsitePeopleSourceGroup[] = [];
  let cursor: GroupPageRow | undefined;
  let consumed = 0;
  while (consumed < groupScanLimit) {
    const { rows }: { rows: GroupPageRow[] } = await client.query<GroupPageRow>(`
      SELECT id,lower(name) AS sort_key FROM church_groups
       WHERE department_id=$1 AND status='active' AND ($2='' OR strpos(lower(name),lower($2))>0)
         AND ($3::text IS NULL OR (lower(name),id)>($3::text,$4::uuid))
       ORDER BY lower(name),id LIMIT $5 OFFSET $6`,
    [departmentId, q, cursor?.sort_key ?? null, cursor?.id ?? null, groupBatchSize, cursor ? 0 : offset]);
    if (!rows.length) return { groups, nextOffset: null };
    const choices = await readWebsitePeopleSourceGroups(client, departmentId, rows.map(row => row.id));
    const byId = new Map(choices.map(group => [group.groupId, group]));
    for (const row of rows) {
      const position = offset + consumed;
      consumed += 1;
      const group = byId.get(row.id);
      if (!group?.roles.length) continue;
      if (groups.length === pageSize) return { groups, nextOffset: position };
      groups.push(group);
    }
    if (rows.length < groupBatchSize) return { groups, nextOffset: null };
    cursor = rows[rows.length - 1];
  }
  return { groups, nextOffset: offset + consumed };
}

function serializationFailure(error: unknown) {
  return (error as { code?: string } | null)?.code === "40001";
}

export function registerWebsitePeopleImport(app: FastifyInstance, context: ModuleServerContext) {
  const { pool, activation, isDatabaseReady, resolveDepartmentId, validateMutation } = context;

  async function adminScope(request: FastifyRequest, reply: FastifyReply): Promise<AdminAccess | null> {
    if (!activation.isEnabled() || !pool || !isDatabaseReady()) {
      reply.code(503).send(unavailable);
      return null;
    }
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return null;
    const user = request.authenticatedUser;
    if (!user || user.isServiceUser || request.activeDepartmentRole !== "site_admin") {
      reply.code(403).send(denied);
      return null;
    }
    return { pool, departmentId, userId: user.id };
  }

  async function read(
    request: FastifyRequest, reply: FastifyReply, handler: (client: PoolClient, departmentId: string) => Promise<ReadResult>,
  ) {
    const access = await adminScope(request, reply);
    if (!access) return reply;
    const client = await access.pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const rejected = await readAuthority(client, access, false);
      const result = rejected ?? await handler(client, access.departmentId);
      await client.query(result.status < 400 ? "COMMIT" : "ROLLBACK");
      return reply.code(result.status).send(result.body);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async function mutate(request: FastifyRequest, reply: FastifyReply, revision: number, change: Change) {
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
          await lockImport(client, departmentId, true);
          const rejected = await readAuthority(client, access, true);
          if (rejected) return await reject(rejected.status, rejected.body);
          const current = await readSettings(client, departmentId, true);
          if (revision !== current.revision) return await reject(409, stale);

          let saved = current;
          let draftCount: number;
          if (change.mode === "import") {
            if (!current.revision) return await reject(409, { error: "Save Website People import settings before importing drafts." });
            const imported = await refreshImport(client, departmentId, current.approvals);
            saved = imported.settings;
            draftCount = imported.draftCount;
          } else {
            const approvals = change.settings.approvals.map(normalizedApproval).filter(approval => approval !== null);
            if (approvals.length !== change.settings.approvals.length) return await reject(400, invalidApprovals);
            const invalid = await validateApprovals(client, departmentId, current, approvals);
            if (invalid) return await reject(400, invalid);
            const former = current.approvals.map(approvalKey);
            const next = approvals.map(approvalKey);
            const orderChanged = former.length !== next.length || former.some((key, index) => next[index] !== key);
            const choices = new Set(next);
            const scopeRemoved = former.some(key => !choices.has(key));
            const scopeChanged = scopeRemoved || former.length !== next.length;
            if (!current.revision || orderChanged || current.automatic !== change.settings.automatic) {
              if (current.revision >= maxRevision) return await reject(409, stale);
              const changed = await saveSettings(client, departmentId, current, { ...change.settings, approvals }, scopeChanged);
              if (!changed) return await reject(409, stale);
              saved = changed;
              if (scopeRemoved) await pruneRemovedApprovals(client, departmentId, saved.approvals);
            }
            draftCount = await countWebsitePeopleSourceDrafts(client, departmentId, saved.approvals);
          }

          const approvalLabels = await readApprovalLabels(client, departmentId, saved.approvals);
          await client.query("COMMIT");
          return { ...saved, draftCount, approvalLabels };
        } catch (error) {
          await client.query("ROLLBACK").catch(() => undefined);
          if (!serializationFailure(error)) throw error;
        }
      }
      return reply.code(409).send(stale);
    } finally {
      client.release();
    }
  }

  app.get(base + "/import-settings", { onSend: noStore }, (request, reply) => read(request, reply, async (client, departmentId) => {
    const settings = await readSettings(client, departmentId);
    const draftCount = await countWebsitePeopleSourceDrafts(client, departmentId, settings.approvals);
    const approvalLabels = await readApprovalLabels(client, departmentId, settings.approvals);
    return { status: 200, body: { ...settings, draftCount, approvalLabels } };
  }));

  app.get<{ Querystring: ListQuery }>(base + "/source-groups", {
    onSend: noStore, schema: { querystring: listQuery },
  }, (request, reply) => read(request, reply, async (client, departmentId) => {
    const q = request.query.q?.trim() ?? "";
    if (q.includes("\0")) return { status: 400, body: invalidSearch };
    return { status: 200, body: await readGroupsPage(client, departmentId, q, request.query.offset ?? 0) };
  }));

  app.get<{ Querystring: ListQuery }>(base + "/import-drafts", {
    onSend: noStore, schema: { querystring: listQuery },
  }, (request, reply) => read(request, reply, async (client, departmentId) => {
    const q = request.query.q?.trim() ?? "";
    if (q.includes("\0")) return { status: 400, body: invalidSearch };
    const settings = await readSettings(client, departmentId);
    return { status: 200, body: await readDraftsPage(client, departmentId, settings.approvals, q, request.query.offset ?? 0) };
  }));

  app.put<{ Body: Revision & Preferences }>(base + "/import-settings", {
    onSend: noStore, config: { realtimeBroadcast: false },
    schema: { body: { type: "object", additionalProperties: false, required: Object.keys(settingsFields), properties: settingsFields } },
    preValidation: async (request, reply) => {
      const values = request.body?.approvals;
      if (!Array.isArray(values) || !values.every(isApprovalInput)) return reply.code(400).send(invalidApprovals);
    },
  }, (request, reply) => {
    const { expectedRevision: revision, ...settings } = request.body;
    return mutate(request, reply, revision, { mode: "settings", settings });
  });

  app.post<{ Body: Revision }>(base + "/import", {
    onSend: noStore, config: { realtimeBroadcast: false },
    schema: { body: { type: "object", additionalProperties: false, required: ["expectedRevision"], properties: { expectedRevision } } },
  }, (request, reply) => mutate(request, reply, request.body.expectedRevision, { mode: "import" }));
}

export async function runDueWebsitePeopleImports(context: WorkerContext, onError?: (error: unknown, departmentId: string) => void) {
  const { pool, activation, isDatabaseReady, lockDepartmentForWrite } = context;
  if (!pool || !activation.isEnabled() || !isDatabaseReady()) return;
  let cursor: DueImport | undefined;
  for (;;) {
    const { rows }: { rows: DueImport[] } = await pool.query<DueImport>(`
      SELECT settings.department_id,settings.next_import_at::text AS due_at
        FROM people_website_import_settings settings
        JOIN departments site ON site.id=settings.department_id AND 'people-records'=ANY(site.enabled_modules)
       WHERE settings.automatic AND settings.next_import_at<=now()
         AND ($1::timestamptz IS NULL OR (settings.next_import_at,settings.department_id)>($1::timestamptz,$2::uuid))
       ORDER BY settings.next_import_at,settings.department_id LIMIT $3`, [cursor?.due_at ?? null, cursor?.department_id ?? null, dueBatchSize]);
    for (const candidate of rows) {
      cursor = candidate;
      const departmentId = candidate.department_id;
      const client = await pool.connect();
      try {
        await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
        if (!await lockDepartmentForWrite(client, departmentId) || !await lockImport(client, departmentId, false)) {
          await client.query("ROLLBACK");
          continue;
        }
        const { rows: [current] } = await client.query<{ approvals: WebsitePeopleSourceApproval[] }>(`
          SELECT settings.approvals FROM people_website_import_settings settings JOIN departments site ON site.id=settings.department_id
           WHERE settings.department_id=$1 AND settings.automatic AND settings.next_import_at=$2::timestamptz
             AND settings.next_import_at<=now() AND 'people-records'=ANY(site.enabled_modules)
           FOR UPDATE OF settings FOR SHARE OF site`, [departmentId, candidate.due_at]);
        if (current) await refreshImport(client, departmentId, current.approvals);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        if (!serializationFailure(error)) onError?.(error, departmentId);
      } finally {
        client.release();
      }
    }
    if (rows.length < dueBatchSize) return;
  }
}
