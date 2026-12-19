import type { FastifyInstance } from "fastify";
import type { ModuleServerContext } from "../module-sdk.js";
import { effectivePublicationSql } from "./feed-edit-settings.js";
import { postAudiences, signedInPostAudienceSql, type PostAudience } from "./post-audience.js";

export type FeedPostFilters = { from?: string; through?: string; authorId?: string; visibility?: PostAudience };
const date = { type: "string", format: "date", pattern: "^(?!0000)[0-9]{4}-[0-9]{2}-[0-9]{2}$" } as const;

export const feedPostFilterQueryProperties = {
  from: date,
  through: date,
  authorId: { type: "string", format: "uuid" },
  visibility: { type: "string", enum: postAudiences },
} as const;

export function feedPostDateRangeError(filters: Pick<FeedPostFilters, "from" | "through">): string | null {
  return filters.from && filters.through && filters.from > filters.through
    ? "The start date must be on or before the end date." : null;
}

export function feedPostDateBoundsSql(post: string, fromParameter: number, throughParameter: number, departmentParameter = 1) {
  const from = "$" + fromParameter + "::date";
  const through = "$" + throughParameter + "::date";
  const timezone = `COALESCE((SELECT site.time_zone FROM departments site WHERE site.id=$${departmentParameter}
    AND EXISTS (SELECT 1 FROM pg_timezone_names zone WHERE lower(zone.name)=lower(site.time_zone))), 'UTC')`;
  const localDate = `(${effectivePublicationSql(post)} AT TIME ZONE ${timezone})::date`;
  return `((${from} IS NULL OR ${localDate} >= ${from}) AND (${through} IS NULL OR ${localDate} <= ${through}))`;
}

type Context = Pick<ModuleServerContext, "pool" | "isDatabaseReady" | "resolveDepartmentId">;
type Author = { id: string; name: string };
const authorScopes = ["all", "mine", "groups", "following", "hidden", "expired"] as const;
type AuthorScope = typeof authorScopes[number];
const personallyHidden = "EXISTS (SELECT 1 FROM community_post_hidden hidden WHERE hidden.post_id=post.id AND hidden.user_id=$2)";

export function registerFeedPostFilters(app: FastifyInstance, { pool, isDatabaseReady, resolveDepartmentId }: Context) {
  app.get<{ Querystring: { q?: string; scope?: AuthorScope } }>("/api/modules/community-feed/post-authors", {
    schema: {
      querystring: { type: "object", additionalProperties: false, properties: {
        q: { type: "string", maxLength: 100 }, scope: { type: "string", enum: authorScopes },
      } },
    },
  }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const viewerId = request.authenticatedUser?.id;
    if (!viewerId) return reply.code(401).send({ error: "Sign in to search for post authors." });
    if (!pool || !isDatabaseReady()) return reply.code(503).send({ error: "Post author search is unavailable." });
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const administrator = request.activeDepartmentRole === "site_admin";
    const scope = request.query.scope ?? "all";
    const canReviewReports = administrator || (request.activeDepartmentModulePermissions?.["community-feed"] ?? []).includes("moderate");
    if (scope === "expired" && !canReviewReports) {
      return reply.code(403).send({ error: "Community Feed moderator access is required to review expired posts." });
    }
    const { rows: authors } = await pool.query<Author>(`
      SELECT author.id,author.display_name AS name
        FROM community_posts post JOIN app_users author ON author.id=post.author_user_id
       WHERE post.department_id=$1
         AND (CASE WHEN $5::text='expired' THEN post.expired_at IS NOT NULL
                   ELSE post.expired_at IS NULL AND (post.expires_at IS NULL OR post.expires_at>now()) END)
         AND (${effectivePublicationSql("post")}<=now() OR post.author_user_id=$2 OR $3::boolean)
         AND ${signedInPostAudienceSql("post", "$2", "$3::boolean")}
         AND ($5<>'mine' OR post.author_user_id=$2)
         AND ($5<>'groups' OR post.group_id IS NOT NULL)
         AND ($5<>'following' OR EXISTS (
           SELECT 1 FROM community_post_subscriptions subscription
           WHERE subscription.department_id=post.department_id AND subscription.group_id=post.group_id AND subscription.user_id=$2
         ))
         AND (CASE $5 WHEN 'hidden' THEN ${personallyHidden}
                      WHEN 'expired' THEN TRUE ELSE NOT ${personallyHidden} END)
         AND ($4::text='' OR strpos(lower(author.display_name),lower($4))>0)
       GROUP BY author.id,author.display_name
       ORDER BY lower(author.display_name),author.id LIMIT 50`,
    [departmentId, viewerId, administrator, request.query.q?.trim() ?? "", scope]);
    return { authors };
  });
}
