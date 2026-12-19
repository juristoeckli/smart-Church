import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { beginWebsiteAudit } from "../website-pages/website-audit-context.js";
import { publicWebsiteGroupSourceCte } from "./website-groups-source.js";

const base = "/api/modules/community/website-groups";
const pageSize = 50;
const maxRevision = 2_147_483_647;
const uuid = { type: "string", format: "uuid" } as const;
const optionalId = { type: ["string", "null"], format: "uuid" } as const;
const revision = { type: "integer", minimum: 1, maximum: maxRevision } as const;
const idParams = { type: "object", required: ["id"], properties: { id: uuid } } as const;
const revisionBody = {
  type: "object", additionalProperties: false, required: ["expectedRevision"], properties: { expectedRevision: revision },
} as const;
const listQuery = {
  type: "object", additionalProperties: false,
  properties: { q: { type: "string", maxLength: 120 }, offset: { type: "integer", minimum: 0, maximum: maxRevision - pageSize } },
} as const;
const fields = {
  title: { type: "string", minLength: 1, maxLength: 120 },
  summary: { type: "string", maxLength: 1000 },
  weekday: { enum: [null, 1, 2, 3, 4, 5, 6, 7] },
  startTime: { type: ["string", "null"], pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$" },
  meetingName: { type: ["string", "null"], maxLength: 120 },
  meetingAddress: { type: ["string", "null"], maxLength: 500 },
  categoryId: optionalId, targetGroupId: optionalId, signupGroupId: optionalId,
  ageGroupIds: { type: "array", maxItems: 100, items: uuid },
} as const;

const denied = { error: "Site administrator access is required to manage standalone Website Groups." };
const unavailable = { error: "Standalone Website Groups are temporarily unavailable." };
const missing = { error: "Standalone Website Group was not found." };
const stale = { error: "This Website Group changed. Reload before saving." };
const invalidSearch = { error: "Enter valid search text." };

type EditorInput = {
  title: string; summary: string; weekday: number | null; startTime: string | null;
  meetingName: string | null; meetingAddress: string | null; categoryId: string | null; targetGroupId: string | null;
  ageGroupIds: string[]; signupGroupId: string | null;
};
type StoredEntry = EditorInput & { id: string; revision: number; publishedAt: Date | null };
type AdminEntry = StoredEntry & { signupGroupName: string | null };
type Result = { status: number; body?: unknown };
type Action = (client: PoolClient, departmentId: string) => Promise<Result>;
type Revision = { expectedRevision: number };
type Update = { mode: "save"; input: EditorInput } | { mode: "publish" | "withdraw" | "duplicate" | "delete" };
type ListQuery = { q?: string; offset?: number };
type Choice = { id: string; name: string };
type Definitions = { category: string | null; target: string | null; ages: string[] };

const signupSourcesCte = `website_manual_signup_sources AS (
  SELECT source.id,source.name FROM public_website_groups source
  JOIN church_groups group_row ON group_row.department_id=$1 AND group_row.id=source.id
  WHERE group_row.source_system IS NULL AND group_row.public_signup_enabled AND group_row.public_signup_token IS NOT NULL
)`;

const liveFacets = `LEFT JOIN group_category_definitions category ON category.department_id=entry.department_id AND category.id=entry.category_id
  LEFT JOIN group_audience_definitions target ON target.department_id=entry.department_id AND target.id=entry.target_group_id AND target.kind='target'`;

const liveAges = `ARRAY(SELECT selected.id FROM unnest(entry.age_group_ids) WITH ORDINALITY selected(id,position)
   JOIN group_audience_definitions definition ON definition.department_id=entry.department_id AND definition.id=selected.id AND definition.kind='age'
  ORDER BY selected.position)`;

/** Append after publicWebsiteGroupSourceCte. Every row is an explicitly published, same-location website entry. */
export const websiteManualGroupsCte = `${signupSourcesCte}, manual_website_groups AS (
  SELECT entry.id,entry.title AS name,entry.summary AS description,entry.weekday,
         left(entry.start_time::text,5) AS "startTime",entry.meeting_name AS "meetingName",entry.meeting_address AS "meetingAddress",
         category.id AS "categoryId",target.id AS "targetGroupId",${liveAges} AS "ageGroupIds",signup.id AS "signupGroupId"
    FROM community_website_manual_groups entry
    JOIN community_website_groups_settings page ON page.department_id=entry.department_id AND page.enabled
    ${liveFacets}
    LEFT JOIN website_manual_signup_sources signup ON signup.id=entry.signup_group_id
   WHERE entry.department_id=$1 AND entry.published_at<=now()
)`;

const columns = `entry.id,entry.revision,entry.title,entry.summary,entry.weekday,left(entry.start_time::text,5) AS "startTime",
  entry.meeting_name AS "meetingName",entry.meeting_address AS "meetingAddress",entry.category_id AS "categoryId",
  entry.target_group_id AS "targetGroupId",entry.age_group_ids AS "ageGroupIds",entry.signup_group_id AS "signupGroupId",
  entry.published_at AS "publishedAt"`;

async function noStore(_request: FastifyRequest, reply: FastifyReply, payload: unknown) {
  reply.header("Cache-Control", "private, no-store");
  return payload;
}

async function validateAgeGroups(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as { ageGroupIds?: unknown } | null;
  if (body?.ageGroupIds !== undefined && !Array.isArray(body.ageGroupIds)) {
    return reply.code(400).send(fieldError("ageGroupIds", "Choose age groups from this location.").body);
  }
}

async function readAuthority(client: PoolClient, departmentId: string, userId: string, write: boolean) {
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

function normalized(entry: EditorInput): EditorInput {
  return {
    title: entry.title.trim(), summary: entry.summary.replace(/\r\n?/g, "\n").trim(),
    weekday: entry.weekday, startTime: entry.startTime,
    meetingName: entry.meetingName?.trim() || null, meetingAddress: entry.meetingAddress?.replace(/\r\n?/g, "\n").trim() || null,
    categoryId: entry.categoryId?.toLowerCase() ?? null, targetGroupId: entry.targetGroupId?.toLowerCase() ?? null,
    ageGroupIds: entry.ageGroupIds.map(id => id.toLowerCase()), signupGroupId: entry.signupGroupId?.toLowerCase() ?? null,
  };
}

function fieldError(field: keyof EditorInput, error: string): Result {
  return { status: 400, body: { error, field } };
}

function textError(entry: EditorInput) {
  if (!entry.title || /\p{Cc}/u.test(entry.title)) return fieldError("title", "Enter a valid Website Group title.");
  if (/\p{Cc}/u.test(entry.summary.replace(/[\t\n]/g, ""))) return fieldError("summary", "Enter a valid plain-text group summary.");
  if (entry.meetingName && /\p{Cc}/u.test(entry.meetingName)) return fieldError("meetingName", "Enter a valid public meeting name.");
  if (entry.meetingAddress && /\p{Cc}/u.test(entry.meetingAddress.replace(/[\t\n]/g, ""))) {
    return fieldError("meetingAddress", "Enter a valid public meeting address.");
  }
  return null;
}

async function liveDefinitions(client: PoolClient, departmentId: string, entry: EditorInput) {
  const { rows: [found] } = await client.query<Definitions>(`
    SELECT (SELECT id FROM group_category_definitions WHERE department_id=$1 AND id=$2) AS category,
           (SELECT id FROM group_audience_definitions WHERE department_id=$1 AND kind='target' AND id=$3) AS target,
           ARRAY(SELECT selected.id FROM unnest($4::uuid[]) WITH ORDINALITY selected(id,position)
                   JOIN group_audience_definitions definition ON definition.department_id=$1 AND definition.id=selected.id AND definition.kind='age'
                  ORDER BY selected.position) AS ages`, [departmentId, entry.categoryId, entry.targetGroupId, entry.ageGroupIds]);
  return found!;
}

async function liveSignupGroup(client: PoolClient, departmentId: string, id: string) {
  const { rows: [source] } = await client.query<Choice>(`
    ${await publicWebsiteGroupSourceCte(client)}, ${signupSourcesCte}
    SELECT id,name FROM website_manual_signup_sources WHERE id=$3`, [departmentId, [id], id]);
  return source;
}

async function validateChoices(client: PoolClient, departmentId: string, desired: EditorInput, current?: StoredEntry) {
  if (new Set(desired.ageGroupIds).size !== desired.ageGroupIds.length) return fieldError("ageGroupIds", "Choose each age group only once.");
  const present = await liveDefinitions(client, departmentId, desired);
  if (desired.categoryId && desired.categoryId !== current?.categoryId && desired.categoryId !== present.category) {
    return fieldError("categoryId", "Choose a group category from this location.");
  }
  if (desired.targetGroupId && desired.targetGroupId !== current?.targetGroupId && desired.targetGroupId !== present.target) {
    return fieldError("targetGroupId", "Choose a target group from this location.");
  }
  const ages = new Set([...present.ages, ...(current?.ageGroupIds ?? [])]);
  if (desired.ageGroupIds.some(id => !ages.has(id))) return fieldError("ageGroupIds", "Choose age groups from this location.");
  if (desired.signupGroupId && desired.signupGroupId !== current?.signupGroupId
      && !await liveSignupGroup(client, departmentId, desired.signupGroupId)) {
    return fieldError("signupGroupId", "Choose a current public native signup group from this location.");
  }
  return null;
}

function values(entry: EditorInput) {
  return [entry.title, entry.summary, entry.weekday, entry.startTime, entry.meetingName, entry.meetingAddress,
    entry.categoryId, entry.targetGroupId, entry.ageGroupIds, entry.signupGroupId] as const;
}

function matches(current: StoredEntry, desired: EditorInput) {
  return JSON.stringify(values(current)) === JSON.stringify(values(desired));
}

async function readEntry(client: PoolClient, departmentId: string, id: string): Promise<AdminEntry> {
  const { rows: [entry] } = await client.query<StoredEntry>(`
    SELECT ${columns} FROM community_website_manual_groups entry WHERE entry.department_id=$1 AND entry.id=$2`, [departmentId, id]);
  if (!entry) throw new Error("The saved Website Group entry could not be read.");
  const source = entry.signupGroupId ? await liveSignupGroup(client, departmentId, entry.signupGroupId) : null;
  return { ...entry, signupGroupName: source?.name ?? null };
}

async function insertDraft(client: PoolClient, departmentId: string, entry: EditorInput, copyImageFrom?: string): Promise<Result> {
  const id = randomUUID();
  await client.query(`
    INSERT INTO community_website_manual_groups(department_id,id,revision,title,summary,weekday,start_time,meeting_name,meeting_address,
      category_id,target_group_id,age_group_ids,signup_group_id)
    VALUES ($1,$2,1,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, [departmentId, id, ...values(entry)]);
  if (copyImageFrom) await client.query(`INSERT INTO community_website_group_images(department_id,item_kind,item_id,revision,content_type,content,metadata)
    SELECT $1,\'manual\',$2,1,content_type,content,metadata FROM community_website_group_images
     WHERE department_id=$1 AND item_kind=\'manual\' AND item_id=$3 AND content IS NOT NULL`, [departmentId, id, copyImageFrom]);
  return { status: 201, body: await readEntry(client, departmentId, id) };
}

async function createEntry(client: PoolClient, departmentId: string, input: EditorInput): Promise<Result> {
  const entry = normalized(input);
  const invalid = textError(entry) ?? await validateChoices(client, departmentId, entry);
  if (invalid) return invalid;
  await client.query(`
    INSERT INTO community_website_groups_settings(department_id,page_id,revision,title,layout,display_limit,category_ids,target_group_ids,age_group_ids,enabled)
      VALUES ($1,$2,1,'Church Groups','cards',20,'{}','{}','{}',false)
    ON CONFLICT (department_id) DO NOTHING`, [departmentId, randomUUID()]);
  return insertDraft(client, departmentId, entry);
}

async function updateEntry(client: PoolClient, departmentId: string, id: string, expected: number, update: Update): Promise<Result> {
  const { rows: [current] } = await client.query<StoredEntry>(`
    SELECT ${columns} FROM community_website_manual_groups entry WHERE entry.department_id=$1 AND entry.id=$2 FOR UPDATE`, [departmentId, id]);
  if (!current) return { status: 404, body: missing };
  if (current.revision !== expected) return { status: 409, body: stale };
  if (update.mode === "delete") {
    await client.query("DELETE FROM community_website_group_images WHERE department_id=$1 AND item_kind='manual' AND item_id=$2", [departmentId, id]);
    await client.query("DELETE FROM community_website_manual_groups WHERE department_id=$1 AND id=$2", [departmentId, id]);
    return { status: 204 };
  }
  if (update.mode === "duplicate") {
    const present = await liveDefinitions(client, departmentId, current);
    const signup = current.signupGroupId ? await liveSignupGroup(client, departmentId, current.signupGroupId) : null;
    return insertDraft(client, departmentId, {
      ...current, categoryId: present.category, targetGroupId: present.target, ageGroupIds: present.ages, signupGroupId: signup?.id ?? null,
    }, id);
  }
  if (update.mode === "save") {
    const entry = normalized(update.input);
    const invalid = textError(entry) ?? await validateChoices(client, departmentId, entry, current);
    if (invalid) return invalid;
    if (matches(current, entry)) return { status: 200, body: await readEntry(client, departmentId, id) };
    if (current.revision >= maxRevision) return { status: 409, body: stale };
    await client.query(`
      UPDATE community_website_manual_groups SET title=$3,summary=$4,weekday=$5,start_time=$6,meeting_name=$7,meeting_address=$8,
        category_id=$9,target_group_id=$10,age_group_ids=$11,signup_group_id=$12,published_at=NULL,revision=revision+1
      WHERE department_id=$1 AND id=$2`, [departmentId, id, ...values(entry)]);
    return { status: 200, body: await readEntry(client, departmentId, id) };
  }
  const publish = update.mode === "publish";
  if (publish === Boolean(current.publishedAt)) return { status: 200, body: await readEntry(client, departmentId, id) };
  if (current.revision >= maxRevision) return { status: 409, body: stale };
  await client.query(`
    UPDATE community_website_manual_groups SET published_at=CASE WHEN $3 THEN statement_timestamp() END,revision=revision+1
    WHERE department_id=$1 AND id=$2`, [departmentId, id, publish]);
  return { status: 200, body: await readEntry(client, departmentId, id) };
}

export function registerWebsiteGroupsManual(app: FastifyInstance, context: ModuleServerContext) {
  const { pool, activation, isDatabaseReady, resolveDepartmentId, validateMutation } = context;

  async function run(request: FastifyRequest, reply: FastifyReply, write: boolean, action: Action) {
    if (!activation.isEnabled() || !pool || !isDatabaseReady()) return reply.code(503).send(unavailable);
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const user = request.authenticatedUser;
    if (!user || user.isServiceUser || request.activeDepartmentRole !== "site_admin") return reply.code(403).send(denied);
    if (write && !validateMutation(request, reply)) return reply;
    const client = await pool.connect();
    try {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          await client.query(write ? "BEGIN ISOLATION LEVEL REPEATABLE READ" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
          if (write) {
            if (!await context.lockDepartmentForWrite(client, departmentId)) {
              await client.query("ROLLBACK");
              return reply.code(423).send({ error: "This location is read-only." });
            }
            await client.query("SELECT pg_advisory_xact_lock(hashtextextended('website-groups:' || $1::text,0))", [departmentId]);
          }
          if (!await readAuthority(client, departmentId, user.id, write)) {
            await client.query("ROLLBACK");
            return reply.code(403).send(denied);
          }
          if (write) await beginWebsiteAudit(client, departmentId, user.id);
          const result = await action(client, departmentId);
          await client.query(result.status < 400 ? "COMMIT" : "ROLLBACK");
          return reply.code(result.status).send(result.body);
        } catch (error) {
          await client.query("ROLLBACK").catch(() => undefined);
          if (!write || (error as { code?: string } | null)?.code !== "40001") throw error;
        }
      }
      return reply.code(409).send(stale);
    } finally {
      client.release();
    }
  }

  const mutation = { onSend: noStore, config: { realtimeBroadcast: false as const } };
  const listOptions = { onSend: noStore, schema: { querystring: listQuery } };

  app.get<{ Querystring: ListQuery }>(base + "/manual-groups", listOptions, (request, reply) => run(request, reply, false, async (client, departmentId) => {
    const q = request.query.q?.trim() ?? "";
    const offset = request.query.offset ?? 0;
    if (q.includes("\0")) return { status: 400, body: invalidSearch };
    const { rows } = await client.query<AdminEntry>(`
      ${await publicWebsiteGroupSourceCte(client)}, ${signupSourcesCte}
      SELECT ${columns},signup.name AS "signupGroupName" FROM community_website_manual_groups entry
      LEFT JOIN website_manual_signup_sources signup ON signup.id=entry.signup_group_id
      WHERE entry.department_id=$1 AND ($3='' OR strpos(lower(concat_ws(' ',entry.title,entry.summary,entry.meeting_name)),lower($3))>0)
      ORDER BY lower(entry.title),entry.id LIMIT $4 OFFSET $5`, [departmentId, null, q, pageSize + 1, offset]);
    return { status: 200, body: { groups: rows.slice(0, pageSize), nextOffset: rows.length > pageSize ? offset + pageSize : null } };
  }));

  app.get<{ Querystring: ListQuery }>(base + "/manual-signup-groups", listOptions, (request, reply) => run(request, reply, false, async (client, departmentId) => {
    const q = request.query.q?.trim() ?? "";
    const offset = request.query.offset ?? 0;
    if (q.includes("\0")) return { status: 400, body: invalidSearch };
    const { rows } = await client.query<Choice>(`
      ${await publicWebsiteGroupSourceCte(client)}, ${signupSourcesCte}
      SELECT id,name FROM website_manual_signup_sources WHERE $3='' OR strpos(lower(name),lower($3))>0
      ORDER BY lower(name),id LIMIT $4 OFFSET $5`, [departmentId, null, q, pageSize + 1, offset]);
    return { status: 200, body: { groups: rows.slice(0, pageSize), nextOffset: rows.length > pageSize ? offset + pageSize : null } };
  }));

  app.post<{ Body: EditorInput }>(base + "/manual-groups", {
    ...mutation, preValidation: validateAgeGroups,
    schema: { body: { type: "object", additionalProperties: false, required: Object.keys(fields), properties: fields } },
  }, (request, reply) => run(request, reply, true, (client, departmentId) => createEntry(client, departmentId, request.body)));

  app.put<{ Params: { id: string }; Body: EditorInput & Revision }>(base + "/manual-groups/:id", {
    ...mutation, preValidation: validateAgeGroups,
    schema: { params: idParams, body: {
      type: "object", additionalProperties: false, required: [...Object.keys(fields), "expectedRevision"],
      properties: { ...fields, expectedRevision: revision },
    } },
  }, (request, reply) => run(request, reply, true, (client, departmentId) =>
    updateEntry(client, departmentId, request.params.id, request.body.expectedRevision, { mode: "save", input: request.body })));

  for (const mode of ["publish", "withdraw", "duplicate", "delete"] as const) {
    app.route<{ Params: { id: string }; Body: Revision }>({
      ...mutation, method: mode === "delete" ? "DELETE" : "POST",
      url: base + "/manual-groups/:id" + (mode === "delete" ? "" : "/" + mode),
      schema: { params: idParams, body: revisionBody },
      handler: (request, reply) => run(request, reply, true, (client, departmentId) =>
        updateEntry(client, departmentId, request.params.id, request.body.expectedRevision, { mode })),
    });
  }
}
