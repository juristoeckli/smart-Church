import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { beginWebsiteAudit, recordWebsiteNewsTagAssignment } from "../website-pages/website-audit-context.js";
import { publicWebsitePostsCte } from "./website-feed.js";

const base = "/api/modules/community-feed/website-news";
const pageSize = 50;
const maxRevision = 2_147_483_647;
const uuid = { type: "string", format: "uuid" } as const;
const expectedRevision = { type: "integer", minimum: 1, maximum: maxRevision } as const;
const tagIds = { type: "array", items: uuid, maxItems: 100 } as const;
const tagFields = {
  name: { type: "string", minLength: 1, maxLength: 120 },
  label: { anyOf: [{ type: "string", maxLength: 120 }, { type: "null" }] },
  slug: { type: "string", minLength: 1, maxLength: 60, pattern: "^[a-z0-9]+(-[a-z0-9]+)*$" },
  sortOrder: { type: "integer", minimum: 0, maximum: 10_000 },
  visible: { type: "boolean" },
} as const;
const requiredTagFields = ["name", "slug", "sortOrder", "visible"];
const columns = 'id,revision,name,label,slug,sort_order AS "sortOrder",visible';

const administratorRequired = { error: "Site administrator access is required to manage Website News tags." };
const unavailable = { error: "Website News tags are temporarily unavailable." };
const moduleDisabled = { error: "Community Feed is disabled for this location." };
const missingTag = { error: "Website News tag was not found." };
const missingPost = { error: "An eligible imported post was not found." };
const duplicateSlug = { error: "A Website News tag already uses this slug." };
const staleTag = { error: "This tag changed. Reload before saving." };
const staleAssignment = { error: "This post's tags changed. Reload before saving." };

type TagInput = { name: string; label?: string | null; slug: string; sortOrder: number; visible: boolean };
type Tag = Omit<TagInput, "label"> & { id: string; revision: number; label: string | null };
type Source = { publicationId: string; groupIds: string[] };
type TaggablePost = { id: string; publicationId: string; title: string; groupName: string; publishedAt: Date; tagIds: string[] };
type Revision = { expectedRevision: number };
type Assignment = { publicationId: string; expectedTagIds: string[]; tagIds: string[] };
type Result = { status: number; body?: unknown };
type Action = (client: PoolClient, departmentId: string) => Promise<Result>;

async function readAuthority(client: PoolClient, departmentId: string, userId: string, write: boolean) {
  const { rows: [row] } = await client.query<{ module_enabled: boolean }>(`
    SELECT 'community-feed'=ANY(site.enabled_modules) AS module_enabled
      FROM departments site
      JOIN department_memberships membership ON membership.department_id=site.id
      JOIN app_users account ON account.id=membership.user_id
     WHERE site.id=$1 AND membership.user_id=$2 AND membership.role='site_admin'
       AND account.is_enabled AND NOT account.is_service_user
       AND NOT (account.must_change_password AND account.can_change_password)
     ${write ? "FOR SHARE OF site,membership,account" : ""}`, [departmentId, userId]);
  if (!row) return { status: 403, body: administratorRequired };
  return row.module_enabled ? null : { status: 404, body: moduleDisabled };
}

async function readSource(client: PoolClient, departmentId: string): Promise<Source | undefined> {
  const { rows: [source] } = await client.query<Source>(`
    SELECT publication_id AS "publicationId",group_ids AS "groupIds"
      FROM community_website_post_import_settings WHERE department_id=$1 AND token_hash IS NOT NULL`, [departmentId]);
  return source;
}

async function taggablePostsQuery(client: PoolClient) {
  return `${await publicWebsitePostsCte(client)}
    SELECT live.id,cached.publication_id AS "publicationId",cached.title,live."groupName",cached.published_at AS "publishedAt",
      ARRAY(SELECT tag_id FROM community_website_news_post_tags assignment
        WHERE assignment.department_id=cached.department_id AND assignment.publication_id=cached.publication_id
          AND assignment.post_id=cached.post_id ORDER BY tag_id) AS "tagIds"
      FROM community_website_news_posts cached
      JOIN eligible_posts live ON live.id=cached.post_id AND live."groupId"=cached.group_id
     WHERE cached.department_id=$1 AND cached.publication_id=$3 AND cached.published_at<=now()`;
}

function sortedTagIds(ids: string[]) {
  return ids.map(id => id.toLowerCase()).sort();
}

function sameIds(first: string[], second: string[]) {
  return first.length === second.length && first.every((id, index) => id === second[index]);
}

function normalizeTag(input: TagInput) {
  const name = input.name.trim();
  const label = input.label?.trim() || null;
  return name && !name.includes("\0") && !label?.includes("\0") ? { ...input, name, label } : null;
}

export function registerWebsiteNewsTags(app: FastifyInstance, context: ModuleServerContext) {
  const { pool, activation, isDatabaseReady, resolveDepartmentId, validateMutation } = context;

  async function run(request: FastifyRequest, reply: FastifyReply, write: boolean, action: Action) {
    reply.header("Cache-Control", "private, no-store");
    if (!activation.isEnabled() || !pool || !isDatabaseReady()) return reply.code(503).send(unavailable);
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const user = request.authenticatedUser;
    if (!user || user.isServiceUser || request.activeDepartmentRole !== "site_admin") {
      return reply.code(403).send(administratorRequired);
    }
    if (write && !validateMutation(request, reply)) return reply;

    const client = await pool.connect();
    try {
      await client.query(write ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      if (write) {
        if (!await context.lockDepartmentForWrite(client, departmentId)) {
          await client.query("ROLLBACK");
          return reply.code(423).send({ error: "This location is read-only." });
        }
        // Serialize tag changes with each other, publisher approval changes and the native cache refresh.
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended('website-post-import:' || $1::text,0))", [departmentId]);
      }
      const denied = await readAuthority(client, departmentId, user.id, write);
      if (!denied && write) await beginWebsiteAudit(client, departmentId, user.id);
      const result = denied ?? await action(client, departmentId);
      await client.query(result.status < 400 ? "COMMIT" : "ROLLBACK");
      return reply.code(result.status).send(result.body);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      if ((error as { code?: string; constraint?: string }).code === "23505"
          && (error as { constraint?: string }).constraint === "community_website_news_tags_department_id_slug_key") {
        return reply.code(409).send(duplicateSlug);
      }
      throw error;
    } finally {
      client.release();
    }
  }

  app.get(base + "/tags", (request, reply) => run(request, reply, false, async (client, departmentId) => {
    const { rows: tags } = await client.query<Tag>(`
      SELECT ${columns} FROM community_website_news_tags WHERE department_id=$1 ORDER BY sort_order,lower(name),id`, [departmentId]);
    return { status: 200, body: { tags } };
  }));

  app.post<{ Body: TagInput }>(base + "/tags", {
    config: { realtimeBroadcast: false },
    schema: { body: { type: "object", additionalProperties: false, required: requiredTagFields, properties: tagFields } },
  }, (request, reply) => run(request, reply, true, async (client, departmentId) => {
    const tag = normalizeTag(request.body);
    if (!tag) return { status: 400, body: { error: "Provide a valid tag name and label." } };
    const { rows: [created] } = await client.query<Tag>(`
      INSERT INTO community_website_news_tags(department_id,id,revision,name,label,slug,sort_order,visible)
        SELECT department_id,$2,1,$3,$4,$5,$6,$7 FROM community_website_news_settings WHERE department_id=$1
      RETURNING ${columns}`, [departmentId, randomUUID(), tag.name, tag.label, tag.slug, tag.sortOrder, tag.visible]);
    if (!created) return { status: 409, body: { error: "Configure Website News before adding tags." } };
    return { status: 201, body: created };
  }));

  async function updateTag(client: PoolClient, departmentId: string, id: string, revision: number, input?: TagInput): Promise<Result> {
    const { rows: [current] } = await client.query<{ revision: number }>(`
      SELECT revision FROM community_website_news_tags WHERE department_id=$1 AND id=$2 FOR UPDATE`, [departmentId, id]);
    if (!current) return { status: 404, body: missingTag };
    if (current.revision !== revision) return { status: 409, body: staleTag };
    if (!input) {
      await client.query("DELETE FROM community_website_news_tags WHERE department_id=$1 AND id=$2", [departmentId, id]);
      return { status: 204 };
    }
    const tag = normalizeTag(input);
    if (!tag) return { status: 400, body: { error: "Provide a valid tag name and label." } };
    if (revision >= maxRevision) return { status: 409, body: staleTag };
    const { rows: [saved] } = await client.query<Tag>(`
      UPDATE community_website_news_tags SET revision=revision+1,name=$3,label=$4,slug=$5,sort_order=$6,visible=$7
       WHERE department_id=$1 AND id=$2 RETURNING ${columns}`, [departmentId, id, tag.name, tag.label, tag.slug, tag.sortOrder, tag.visible]);
    return { status: 200, body: saved };
  }

  const tagParams = { type: "object", required: ["id"], properties: { id: uuid } } as const;
  app.put<{ Params: { id: string }; Body: TagInput & Revision }>(base + "/tags/:id", {
    config: { realtimeBroadcast: false },
    schema: {
      params: tagParams,
      body: {
        type: "object", additionalProperties: false, required: [...requiredTagFields, "expectedRevision"],
        properties: { ...tagFields, expectedRevision },
      },
    },
  }, (request, reply) => run(request, reply, true,
    (client, departmentId) => updateTag(client, departmentId, request.params.id, request.body.expectedRevision, request.body)));

  app.delete<{ Params: { id: string }; Body: Revision }>(base + "/tags/:id", {
    config: { realtimeBroadcast: false },
    schema: {
      params: tagParams,
      body: { type: "object", additionalProperties: false, required: ["expectedRevision"], properties: { expectedRevision } },
    },
  }, (request, reply) => run(request, reply, true,
    (client, departmentId) => updateTag(client, departmentId, request.params.id, request.body.expectedRevision)));

  app.get<{ Querystring: { q?: string; offset?: number } }>(base + "/taggable-posts", {
    schema: { querystring: {
      type: "object", additionalProperties: false,
      properties: { q: { type: "string", maxLength: 120 }, offset: { type: "integer", minimum: 0, maximum: maxRevision } },
    } },
  }, (request, reply) => run(request, reply, false, async (client, departmentId) => {
    const source = await readSource(client, departmentId);
    if (!source?.groupIds.length) return { status: 200, body: { posts: [], nextOffset: null } };
    const q = request.query.q?.trim() ?? "";
    if (q.includes("\0")) return { status: 400, body: { error: "Enter valid search text." } };
    const offset = request.query.offset ?? 0;
    const { rows } = await client.query<TaggablePost>(`
      ${await taggablePostsQuery(client)}
       AND ($4='' OR strpos(lower(cached.title),lower($4))>0 OR strpos(lower(live."groupName"),lower($4))>0)
       ORDER BY cached.published_at DESC,live.id DESC LIMIT $5 OFFSET $6`,
    [departmentId, source.groupIds, source.publicationId, q, pageSize + 1, offset]);
    return { status: 200, body: { posts: rows.slice(0, pageSize), nextOffset: rows.length > pageSize ? offset + pageSize : null } };
  }));

  app.put<{ Params: { postId: string }; Body: Assignment }>(base + "/taggable-posts/:postId", {
    config: { realtimeBroadcast: false },
    schema: {
      params: { type: "object", required: ["postId"], properties: { postId: uuid } },
      body: {
        type: "object", additionalProperties: false, required: ["publicationId", "expectedTagIds", "tagIds"],
        properties: { publicationId: uuid, expectedTagIds: tagIds, tagIds },
      },
    },
  }, (request, reply) => run(request, reply, true, async (client, departmentId) => {
    const source = await readSource(client, departmentId);
    if (!source?.groupIds.length || source.publicationId !== request.body.publicationId.toLowerCase()) {
      return { status: 404, body: missingPost };
    }
    const postId = request.params.postId.toLowerCase();
    const { rows: [post] } = await client.query<TaggablePost>(`
      ${await taggablePostsQuery(client)} AND live.id=$4`, [departmentId, source.groupIds, source.publicationId, postId]);
    if (!post) return { status: 404, body: missingPost };
    const expected = sortedTagIds(request.body.expectedTagIds);
    const desired = sortedTagIds(request.body.tagIds);
    if (new Set(desired).size !== desired.length || new Set(expected).size !== expected.length) {
      return { status: 400, body: { error: "Choose each tag only once." } };
    }
    if (!sameIds(post.tagIds, expected)) return { status: 409, body: staleAssignment };
    if (sameIds(expected, desired)) return { status: 200, body: { tagIds: desired } };

    const { rowCount } = await client.query("SELECT id FROM community_website_news_tags WHERE department_id=$1 AND id=ANY($2::uuid[])", [departmentId, desired]);
    if (rowCount !== desired.length) return { status: 400, body: { error: "Choose tags from this location." } };
    const args = [departmentId, source.publicationId, postId, desired];
    await client.query(`
      DELETE FROM community_website_news_post_tags WHERE department_id=$1 AND publication_id=$2 AND post_id=$3
      AND NOT (tag_id=ANY($4::uuid[]))`, args);
    await client.query(`
      INSERT INTO community_website_news_post_tags(department_id,publication_id,post_id,tag_id)
      SELECT $1,$2,$3,id FROM unnest($4::uuid[]) id ON CONFLICT DO NOTHING`, args);
    await recordWebsiteNewsTagAssignment(client, departmentId, postId, post.title);
    return { status: 200, body: { tagIds: desired } };
  }));
}
