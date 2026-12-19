import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";

const base = "/api/modules/people-records/website-people";
const maxRevision = 2_147_483_647;
const uuid = { type: "string", format: "uuid" } as const;
const revision = { type: "integer", minimum: 1, maximum: maxRevision } as const;
const idList = { type: "array", maxItems: 100, items: uuid } as const;
const slugPattern = "^[a-z0-9]+(-[a-z0-9]+)*$";
const tagFields = {
  label: { type: "string", minLength: 1, maxLength: 120 },
  sortOrder: { type: "integer", minimum: 0, maximum: 10_000 },
  visible: { enum: [true, false] },
} as const;
const idParams = { type: "object", required: ["id"], properties: { id: uuid } } as const;
const requiredTagFields = Object.keys(tagFields);
const columns = 'id,revision,label,slug,sort_order AS "sortOrder",visible';

const denied = { error: "Site administrator access is required to manage Website People tags." };
const unavailable = { error: "Website People tags are temporarily unavailable." };
const moduleDisabled = { error: "People Records is disabled for this location." };
const missingTag = { error: "Website People tag was not found." };
const missingCard = { error: "Website People card was not found." };
const staleTag = { error: "This Website People tag changed. Reload before saving." };
const staleSettings = { error: "Website People tag settings changed. Reload before saving." };
const staleCard = { error: "This Website People card changed. Reload before saving." };
const duplicateSlug = { error: "A Website People tag already uses this visitor slug." };
const invalidLabel = { error: "Enter a valid Website People tag label." };
const invalidTags = { error: "Choose valid Website People tags." };
const duplicateTags = { error: "Choose each Website People tag only once." };
const invalidPageTags = { error: "Choose available public Website People tags from this location." };
const invalidCardTags = { error: "Choose Website People tags from this location." };

type TagInput = { label: string; sortOrder: number; visible: boolean };
type Tag = TagInput & { id: string; revision: number; slug: string };
type Revision = { expectedRevision: number };
type Selection = { visitorTagIds: string[]; contentTagIds: string[] };
type Settings = Selection & { revision: number };
type Assignment = { revision: number; tagIds: string[] };
type Result = { status: number; body?: unknown };
type Action = (client: PoolClient, departmentId: string) => Promise<Result>;
type Db = Pick<PoolClient, "query">;

export type WebsitePeoplePublicTag = { id: string; slug: string; label: string };
type PublicSelection = { visitorTags: WebsitePeoplePublicTag[]; contentTags: WebsitePeoplePublicTag[]; contentRestricted: boolean };

const emptySettings: Settings = { revision: 0, visitorTagIds: [], contentTagIds: [] };

// The visitor still applies current card/publication eligibility before matching these approved tags.
export async function readWebsitePeoplePublicTagSelection(db: Db, departmentId: string): Promise<PublicSelection> {
  const { rows: [settings] } = await db.query<PublicSelection>(`
    SELECT COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id',tag.id,'slug',tag.slug,'label',tag.label) ORDER BY selected.position)
        FROM unnest(page.visitor_tag_ids) WITH ORDINALITY AS selected(id,position)
        JOIN people_website_tags tag ON tag.department_id=page.department_id AND tag.id=selected.id AND tag.visible
    ),'[]'::jsonb) AS "visitorTags",
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id',tag.id,'slug',tag.slug,'label',tag.label) ORDER BY selected.position)
        FROM unnest(page.content_tag_ids) WITH ORDINALITY AS selected(id,position)
        JOIN people_website_tags tag ON tag.department_id=page.department_id AND tag.id=selected.id AND tag.visible
    ),'[]'::jsonb) AS "contentTags",
    cardinality(page.content_tag_ids)>0 AS "contentRestricted"
      FROM people_website_public_settings page WHERE page.department_id=$1 AND page.enabled`, [departmentId]);
  return settings ?? { visitorTags: [], contentTags: [], contentRestricted: false };
}

async function noStore(_request: FastifyRequest, reply: FastifyReply, payload: unknown) {
  reply.header("Cache-Control", "private, no-store");
  return payload;
}

async function readAuthority(client: PoolClient, departmentId: string, userId: string, write: boolean): Promise<Result | null> {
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

async function readTags(client: PoolClient, departmentId: string) {
  const { rows } = await client.query<Tag>(
    `SELECT ${columns} FROM people_website_tags WHERE department_id=$1 ORDER BY sort_order,lower(label),id`, [departmentId],
  );
  return rows;
}

async function readSettings(client: PoolClient, departmentId: string, lock = false) {
  const { rows: [settings] } = await client.query<Settings>(`
    SELECT revision,visitor_tag_ids AS "visitorTagIds",content_tag_ids AS "contentTagIds"
      FROM people_website_public_settings WHERE department_id=$1${lock ? " FOR UPDATE" : ""}`, [departmentId]);
  return settings ?? emptySettings;
}

function normalizedLabel(value: string) {
  const label = value.trim();
  return label && !/\p{Cc}/u.test(label) ? label : null;
}

function normalizeIds(ids: string[]) {
  return ids.map(id => id.toLowerCase());
}

function strictIds(ids: unknown) {
  return Array.isArray(ids) && ids.every(id => typeof id === "string");
}

function sameIds(first: string[], second: string[]) {
  return first.length === second.length && first.every((id, index) => id === second[index]);
}

async function autoSlug(client: PoolClient, departmentId: string, label: string) {
  const baseSlug = label.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60).replace(/-$/g, "") || "tag";
  const { rows } = await client.query<{ slug: string }>(`
    SELECT slug FROM people_website_tags WHERE department_id=$1
      AND (slug=$2 OR (slug ~ '-[0-9]+$' AND starts_with($2,regexp_replace(slug,'-[0-9]+$',''))))`, [departmentId, baseSlug]);
  const reserved = new Set(rows.map(row => row.slug));
  let slug = baseSlug;
  for (let suffix = 2; reserved.has(slug); suffix += 1) {
    const ending = "-" + suffix;
    slug = baseSlug.slice(0, 60 - ending.length).replace(/-$/g, "") + ending;
  }
  return slug;
}

async function addTag(client: PoolClient, departmentId: string, input: TagInput & { slug?: string }): Promise<Result> {
  const label = normalizedLabel(input.label);
  if (!label) return { status: 400, body: invalidLabel };
  const slug = input.slug ?? await autoSlug(client, departmentId, label);
  await client.query(`
    INSERT INTO people_website_public_settings(department_id,page_id,revision,title)
      VALUES ($1,$2,1,'Church People') ON CONFLICT (department_id) DO NOTHING`, [departmentId, randomUUID()]);
  const { rows: [tag] } = await client.query<Tag>(`
    INSERT INTO people_website_tags(department_id,id,revision,label,slug,sort_order,visible)
      VALUES ($1,$2,1,$3,$4,$5,$6)
      ON CONFLICT (department_id,slug) DO NOTHING RETURNING ${columns}`,
  [departmentId, randomUUID(), label, slug, input.sortOrder, input.visible]);
  return tag ? { status: 201, body: tag } : { status: 409, body: duplicateSlug };
}

async function editTag(
  client: PoolClient, departmentId: string, id: string, expected: number, input?: TagInput,
): Promise<Result> {
  const { rows: [current] } = await client.query<Tag>(`
    SELECT ${columns} FROM people_website_tags WHERE department_id=$1 AND id=$2 FOR UPDATE`, [departmentId, id]);
  if (!current) return { status: 404, body: missingTag };
  if (current.revision !== expected) return { status: 409, body: staleTag };
  if (!input) {
    const { rows: cards } = await client.query<{ revision: number }>(`
      SELECT card.revision FROM people_website_cards card JOIN people_website_card_tags assignment
        ON assignment.department_id=card.department_id AND assignment.card_id=card.id
       WHERE card.department_id=$1 AND assignment.tag_id=$2 ORDER BY card.id FOR UPDATE OF card`, [departmentId, id]);
    if (cards.some(card => card.revision >= maxRevision)) return { status: 409, body: staleCard };
    await client.query(`
      UPDATE people_website_cards card SET revision=card.revision+1
       WHERE card.department_id=$1 AND EXISTS (SELECT 1 FROM people_website_card_tags assignment
         WHERE assignment.department_id=card.department_id AND assignment.card_id=card.id AND assignment.tag_id=$2)`,
    [departmentId, id]);
    // Site selections deliberately retain a deleted ID so a narrowed page cannot fall back to all people.
    await client.query("DELETE FROM people_website_tags WHERE department_id=$1 AND id=$2", [departmentId, id]);
    return { status: 204 };
  }

  const label = normalizedLabel(input.label);
  if (!label) return { status: 400, body: invalidLabel };
  if (label === current.label && input.sortOrder === current.sortOrder && input.visible === current.visible) {
    return { status: 200, body: current };
  }
  if (current.revision >= maxRevision) return { status: 409, body: staleTag };
  const { rows: [updated] } = await client.query<Tag>(`
    UPDATE people_website_tags SET label=$3,sort_order=$4,visible=$5,revision=revision+1
     WHERE department_id=$1 AND id=$2 RETURNING ${columns}`, [departmentId, id, label, input.sortOrder, input.visible]);
  return { status: 200, body: updated };
}

async function saveSelection(client: PoolClient, departmentId: string, input: Selection & Revision): Promise<Result> {
  const current = await readSettings(client, departmentId, true);
  if (current.revision !== input.expectedRevision) return { status: 409, body: staleSettings };
  const visitorTagIds = normalizeIds(input.visitorTagIds);
  const contentTagIds = normalizeIds(input.contentTagIds);
  if (new Set(visitorTagIds).size !== visitorTagIds.length || new Set(contentTagIds).size !== contentTagIds.length) {
    return { status: 400, body: duplicateTags };
  }
  const tags = await readTags(client, departmentId);
  const publicIds = tags.filter(tag => tag.visible).map(tag => tag.id);
  const allowedVisitor = new Set([...publicIds, ...current.visitorTagIds]);
  const allowedContent = new Set([...publicIds, ...current.contentTagIds]);
  if (visitorTagIds.some(id => !allowedVisitor.has(id)) || contentTagIds.some(id => !allowedContent.has(id))) {
    return { status: 400, body: invalidPageTags };
  }
  if (sameIds(current.visitorTagIds, visitorTagIds) && sameIds(current.contentTagIds, contentTagIds)) {
    return { status: 200, body: { ...current, tags } };
  }
  if (current.revision >= maxRevision) return { status: 409, body: staleSettings };
  const { rows: [saved] } = await client.query<Settings>(`
    UPDATE people_website_public_settings SET visitor_tag_ids=$2,content_tag_ids=$3,revision=revision+1
     WHERE department_id=$1 AND revision=$4
     RETURNING revision,visitor_tag_ids AS "visitorTagIds",content_tag_ids AS "contentTagIds"`,
  [departmentId, visitorTagIds, contentTagIds, current.revision]);
  return saved ? { status: 200, body: { ...saved, tags } } : { status: 409, body: staleSettings };
}

async function readAssignment(client: PoolClient, departmentId: string, cardId: string, lock = false) {
  const { rows: [current] } = await client.query<Assignment>(`
    SELECT card.revision,
           ARRAY(SELECT tag_id FROM people_website_card_tags assignment
                  WHERE assignment.department_id=card.department_id AND assignment.card_id=card.id ORDER BY tag_id) AS "tagIds"
      FROM people_website_cards card WHERE card.department_id=$1 AND card.id=$2${lock ? " FOR UPDATE OF card" : ""}`,
  [departmentId, cardId]);
  return current;
}

async function saveAssignment(client: PoolClient, departmentId: string, cardId: string, input: Revision & { tagIds: string[] }): Promise<Result> {
  const current = await readAssignment(client, departmentId, cardId, true);
  if (!current) return { status: 404, body: missingCard };
  if (current.revision !== input.expectedRevision) return { status: 409, body: staleCard };
  const tagIds = normalizeIds(input.tagIds).sort();
  if (new Set(tagIds).size !== tagIds.length) return { status: 400, body: duplicateTags };
  if (sameIds(current.tagIds, tagIds)) return { status: 200, body: current };
  const allowed = await client.query("SELECT id FROM people_website_tags WHERE department_id=$1 AND id=ANY($2::uuid[])", [departmentId, tagIds]);
  if (allowed.rowCount !== tagIds.length) return { status: 400, body: invalidCardTags };
  if (current.revision >= maxRevision) return { status: 409, body: staleCard };

  await client.query(`
    WITH removed AS (
      DELETE FROM people_website_card_tags WHERE department_id=$1 AND card_id=$2 AND NOT (tag_id=ANY($3::uuid[]))
    ), added AS (
      INSERT INTO people_website_card_tags(department_id,card_id,tag_id)
        SELECT $1,$2,id FROM unnest($3::uuid[]) AS selected(id) ON CONFLICT DO NOTHING
    )
    UPDATE people_website_cards SET revision=revision+1 WHERE department_id=$1 AND id=$2`, [departmentId, cardId, tagIds]);
  return { status: 200, body: { revision: current.revision + 1, tagIds } };
}

export function registerWebsitePeopleTags(app: FastifyInstance, context: ModuleServerContext) {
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
            await client.query("SELECT pg_advisory_xact_lock(hashtextextended('website-people:' || $1::text,0))", [departmentId]);
          }
          const forbidden = await readAuthority(client, departmentId, user.id, write);
          const result = forbidden ?? await action(client, departmentId);
          await client.query(result.status < 400 ? "COMMIT" : "ROLLBACK");
          return reply.code(result.status).send(result.body);
        } catch (error) {
          await client.query("ROLLBACK").catch(() => undefined);
          if (!write || (error as { code?: string } | null)?.code !== "40001") throw error;
        }
      }
      return reply.code(409).send({ error: "Website People tags changed. Reload before saving." });
    } finally {
      client.release();
    }
  }

  const mutation = { onSend: noStore, config: { realtimeBroadcast: false as const } };
  app.get(base + "/tags", { onSend: noStore }, (request, reply) => run(request, reply, false, async (client, departmentId) => ({
    status: 200, body: { tags: await readTags(client, departmentId) },
  })));

  app.post<{ Body: TagInput & { slug?: string } }>(base + "/tags", {
    ...mutation, schema: { body: {
      type: "object", additionalProperties: false, required: requiredTagFields,
      properties: { ...tagFields, slug: { type: "string", minLength: 1, maxLength: 60, pattern: slugPattern } },
    } },
  }, (request, reply) => run(request, reply, true, (client, departmentId) => addTag(client, departmentId, request.body)));

  app.put<{ Params: { id: string }; Body: TagInput & Revision }>(base + "/tags/:id", {
    ...mutation, schema: { params: idParams, body: {
      type: "object", additionalProperties: false, required: [...requiredTagFields, "expectedRevision"],
      properties: { ...tagFields, expectedRevision: revision },
    } },
  }, (request, reply) => run(request, reply, true, (client, departmentId) =>
    editTag(client, departmentId, request.params.id, request.body.expectedRevision, request.body)));

  app.delete<{ Params: { id: string }; Body: Revision }>(base + "/tags/:id", {
    ...mutation, schema: { params: idParams, body: {
      type: "object", additionalProperties: false, required: ["expectedRevision"], properties: { expectedRevision: revision },
    } },
  }, (request, reply) => run(request, reply, true, (client, departmentId) =>
    editTag(client, departmentId, request.params.id, request.body.expectedRevision)));

  app.get(base + "/tag-settings", { onSend: noStore }, (request, reply) => run(request, reply, false, async (client, departmentId) => ({
    status: 200, body: { ...await readSettings(client, departmentId), tags: await readTags(client, departmentId) },
  })));

  app.put<{ Body: Selection & Revision }>(base + "/tag-settings", {
    ...mutation, schema: { body: {
      type: "object", additionalProperties: false, required: ["expectedRevision", "visitorTagIds", "contentTagIds"],
      properties: { expectedRevision: { ...revision, minimum: 0 }, visitorTagIds: idList, contentTagIds: idList },
    } },
    preValidation: async (request, reply) => {
      if (!strictIds(request.body?.visitorTagIds) || !strictIds(request.body?.contentTagIds)) {
        return reply.code(400).send(invalidTags);
      }
    },
  }, (request, reply) => run(request, reply, true, (client, departmentId) => saveSelection(client, departmentId, request.body)));

  app.get<{ Params: { id: string } }>(base + "/cards/:id/tags", {
    onSend: noStore, schema: { params: idParams },
  }, (request, reply) => run(request, reply, false, async (client, departmentId) => {
    const current = await readAssignment(client, departmentId, request.params.id);
    return current ? { status: 200, body: current } : { status: 404, body: missingCard };
  }));

  app.put<{ Params: { id: string }; Body: Revision & { tagIds: string[] } }>(base + "/cards/:id/tags", {
    ...mutation, schema: {
      params: idParams,
      body: { type: "object", additionalProperties: false, required: ["expectedRevision", "tagIds"], properties: { expectedRevision: revision, tagIds: idList } },
    },
    preValidation: async (request, reply) => {
      if (!strictIds(request.body?.tagIds)) return reply.code(400).send(invalidTags);
    },
  }, (request, reply) => run(request, reply, true, (client, departmentId) => saveAssignment(client, departmentId, request.params.id, request.body)));
}
