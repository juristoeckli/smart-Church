import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Pool, PoolClient } from "pg";
import { churchToolsPublicGroupProjectionSql } from "../churchtools-sync/group-visibility-import.js";
import type { ModuleServerContext } from "../module-sdk.js";
import { effectivePublicationSql } from "./feed-edit-settings.js";

const contentPolicy = "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors *; sandbox; base-uri 'none'; form-action 'none'";
const tokenPattern = /^[a-f0-9]{64}$/;

type FeedSettings = { department_id: string; label: string; group_ids: string[]; max_posts: number };
type FeedPost = { title: string; body: string; publishedAt: Date; groupName: string };
type PublicWebsitePost = FeedPost & { id: string; groupId: string };
type PublicWebsiteGroup = { id: string; name: string };

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

const publishedDate = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });

function feedHtml(label: string, posts: readonly FeedPost[], emptyMessage = "No published posts.") {
  const entries = posts.map(post => `
    <article>
      <h2>${escapeHtml(post.title || "Community post")}</h2>
      <p class="details">${escapeHtml(post.groupName)} · <time datetime="${post.publishedAt.toISOString()}">${escapeHtml(publishedDate.format(post.publishedAt))}</time></p>
      <p class="body">${escapeHtml(post.body)}</p>
    </article>`).join("");
  const title = escapeHtml(label);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>
  :root{color-scheme:light dark}
  body{font:1rem/1.5 system-ui,sans-serif;margin:0;color:CanvasText;background:Canvas}
  main{max-width:46rem;margin:auto;padding:1rem 1.25rem;overflow-wrap:anywhere}
  h1{font-size:1.5rem;margin-top:0}h2{font-size:1.15rem;margin:.75rem 0 .25rem}
  article{border-top:1px solid GrayText}.details{font-size:.875rem;margin:0}
  .body{white-space:pre-wrap}
</style></head><body><main><h1>${title}</h1>${entries || `<p>${escapeHtml(emptyMessage)}</p>`}</main></body></html>`;
}

async function publicWebsiteGroupsCte(client: PoolClient) {
  const verifiedGroup = await churchToolsPublicGroupProjectionSql(client);
  return `WITH verified_sources AS MATERIALIZED (
      SELECT verified.group_id,verified.name FROM (${verifiedGroup}) verified WHERE verified.department_id=$1
    ), selected_groups AS MATERIALIZED (
      SELECT grp.id,CASE WHEN grp.visibility_local_override THEN grp.name ELSE verified.name END AS name
        FROM church_groups grp LEFT JOIN verified_sources verified ON verified.group_id=grp.id
       WHERE grp.department_id=$1 AND grp.status='active' AND grp.visibility='public'
         AND ($2::uuid[] IS NULL OR grp.id=ANY($2))
         AND (grp.visibility_local_override OR verified.name IS NOT NULL)
    ), visible_groups AS MATERIALIZED (
      SELECT id,name FROM selected_groups WHERE smart_church_group_visible(id,$1,NULL)
    )`;
}

export async function readPublicWebsiteGroups(client: PoolClient, departmentId: string, groupIds: readonly string[] | null) {
  return (await client.query<PublicWebsiteGroup>(`
    ${await publicWebsiteGroupsCte(client)} SELECT id,name FROM visible_groups ORDER BY lower(name),id
  `, [departmentId, groupIds])).rows;
}

export async function publicWebsitePostsCte(client: PoolClient) {
  const published = effectivePublicationSql("post");
  return `${await publicWebsiteGroupsCte(client)}, eligible_posts AS (
    SELECT post.id,owner.id AS "groupId",post.title,post.body,${published} AS "publishedAt",owner.name AS "groupName"
      FROM community_posts post JOIN visible_groups owner ON owner.id=post.group_id
     WHERE post.department_id=$1 AND post.visibility='group'
       AND post.expired_at IS NULL AND (post.expires_at IS NULL OR post.expires_at>now())
       AND ${published}<=now()
  )`;
}

export async function readPublicWebsitePosts(client: PoolClient, departmentId: string, groupIds: readonly string[] | null, limit: number) {
  const { rows } = await client.query<PublicWebsitePost>(`
    ${await publicWebsitePostsCte(client)}
    SELECT * FROM eligible_posts ORDER BY "publishedAt" DESC,id DESC LIMIT $3
  `, [departmentId, groupIds, limit]);
  return rows;
}

async function readWebsiteFeed(pool: Pool, token: string) {
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const { rows: [feed] } = await client.query<FeedSettings>(`
      SELECT feed.department_id,feed.label,feed.group_ids,feed.max_posts
        FROM community_website_feeds feed JOIN departments location ON location.id=feed.department_id
       WHERE feed.token_hash=$1 AND feed.is_enabled AND 'community-feed'=ANY(location.enabled_modules)
    `, [tokenHash]);
    const posts = feed ? await readPublicWebsitePosts(client, feed.department_id, feed.group_ids.length ? feed.group_ids : null, feed.max_posts) : [];
    await client.query("COMMIT");
    return feed ? { label: feed.label, posts } : null;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export function registerPublicWebsiteFeed(
  app: FastifyInstance, context: Pick<ModuleServerContext, "pool" | "isDatabaseReady" | "activation">,
) {
  app.get<{ Params: { token: string } }>("/api/public/community-feed/embed/:token", async (request, reply) => {
    reply.removeHeader("X-Frame-Options");
    reply.type("text/html; charset=utf-8")
      .header("Content-Security-Policy", contentPolicy)
      .header("Cache-Control", "no-store")
      .header("Referrer-Policy", "no-referrer")
      .header("X-Content-Type-Options", "nosniff")
      .header("X-Robots-Tag", "noindex, nofollow");
    const { pool, activation, isDatabaseReady } = context;
    const { token } = request.params;
    const unavailable = () => reply.code(404).send(feedHtml("Community feed", [], "This website feed is unavailable."));
    if (!activation.isEnabled() || !pool || !isDatabaseReady() || !tokenPattern.test(token)) return unavailable();
    try {
      const feed = await readWebsiteFeed(pool, token);
      return feed ? reply.send(feedHtml(feed.label, feed.posts)) : unavailable();
    } catch (error) {
      request.log.error({ err: error }, "Could not read a public community website feed.");
      return unavailable();
    }
  });
}
