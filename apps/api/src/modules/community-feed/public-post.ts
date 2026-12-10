import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { readChurchToolsPublicGroup } from "../churchtools-sync/group-visibility-import.js";
import type { ModuleServerContext } from "../module-sdk.js";
import { effectivePublicationSql } from "./feed-edit-settings.js";

const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const unavailable = { error: "This community post link is unavailable." };

type PublicPost = { title: string; body: string; publishedAt: string; groupName: string };
type PostRow = {
  title: string;
  body: string;
  publishedAt: Date;
  localGroupName: string | null;
  groupId: string;
  departmentId: string;
};

async function readPublicPost(pool: Pool, postId: string): Promise<PublicPost | null> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const { rows: [post] } = await client.query<PostRow>(`
      SELECT post.title,post.body,${effectivePublicationSql("post")} AS "publishedAt",
             CASE WHEN owner.visibility_local_override THEN owner.name END AS "localGroupName",
             owner.id AS "groupId",owner.department_id AS "departmentId"
        FROM community_posts post
        JOIN departments location ON location.id=post.department_id
        JOIN church_groups owner ON owner.id=post.group_id AND owner.department_id=post.department_id
       WHERE post.id=$1 AND post.visibility='group' AND 'community-feed'=ANY(location.enabled_modules)
         AND post.expired_at IS NULL AND (post.expires_at IS NULL OR post.expires_at>now())
         AND ${effectivePublicationSql("post")}<=now()
         AND owner.status='active' AND owner.visibility='public'
         AND smart_church_group_visible(owner.id,owner.department_id,NULL)
    `, [postId]);
    const groupName = post && (post.localGroupName
      ?? (await readChurchToolsPublicGroup(client, post.departmentId, post.groupId))?.name);
    await client.query("COMMIT");
    if (!post || !groupName) return null;
    return { title: post.title, body: post.body, publishedAt: post.publishedAt.toISOString(), groupName };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export function registerPublicCommunityPost(
  routes: FastifyInstance, context: Pick<ModuleServerContext, "pool" | "isDatabaseReady" | "activation">,
) {
  routes.get<{ Params: { id: string } }>("/api/public/community-posts/:id", {
    schema: {
      response: {
        200: {
          type: "object", additionalProperties: false, required: ["title", "body", "publishedAt", "groupName"],
          properties: { title: { type: "string" }, body: { type: "string" }, publishedAt: { type: "string" }, groupName: { type: "string" } },
        },
      },
    },
  }, async (request, reply) => {
    reply.header("Cache-Control", "no-store").header("X-Robots-Tag", "noindex, nofollow");
    const { pool, activation, isDatabaseReady } = context;
    if (!activation.isEnabled() || !pool || !isDatabaseReady() || !uuidPattern.test(request.params.id)) {
      return reply.code(404).send(unavailable);
    }
    try {
      const post = await readPublicPost(pool, request.params.id);
      return post ?? reply.code(404).send(unavailable);
    } catch (error) {
      request.log.error({ err: error }, "Could not read a public community post.");
      return reply.code(404).send(unavailable);
    }
  });
}
