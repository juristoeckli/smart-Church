import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import type { PostAudience } from "./post-audience.js";

type AuthorEditSettings = { authorEditWindowMinutes: 10 | null };
type Query = Pick<PoolClient, "query">;

export const effectivePublicationSql = (post: string) =>
  `COALESCE(${post}.published_at,${post}.publish_at,${post}.created_at)`;

async function lockEditSettings(db: Query, departmentId: string, exclusive = false) {
  const lock = exclusive ? "pg_advisory_xact_lock" : "pg_advisory_xact_lock_shared";
  await db.query(`SELECT ${lock}(hashtextextended('community-feed-edit-window:' || $1::text,0))`, [departmentId]);
}

async function readEditSettings(db: Query, departmentId: string): Promise<AuthorEditSettings> {
  const { rows: [settings] } = await db.query<AuthorEditSettings>(
    'SELECT author_edit_window_minutes AS "authorEditWindowMinutes" FROM community_feed_edit_settings WHERE department_id=$1',
    [departmentId],
  );
  return settings ?? { authorEditWindowMinutes: null };
}

type EditablePost = {
  id: string;
  authorId: string;
  groupId: string | null;
  visibility: PostAudience;
  editedAt: Date | null;
  publishAt: Date | null;
  expiresAt: Date | null;
  expiredAt: Date | null;
  deadline: Date | null;
};

export async function lockPostForEditing(
  client: PoolClient, departmentId: string, postId: string, actorId: string, isAdmin: boolean,
): Promise<{ post: EditablePost } | { status: 404 | 409; error: string }> {
  await lockEditSettings(client, departmentId);
  const { rows: [post] } = await client.query<EditablePost>(
    `SELECT post.id,post.author_user_id AS "authorId",post.group_id AS "groupId",post.visibility,
            post.edited_at AS "editedAt",post.publish_at AS "publishAt",post.expires_at AS "expiresAt",post.expired_at AS "expiredAt",
            ${effectivePublicationSql("post")} + settings.author_edit_window_minutes * interval '1 minute' AS deadline
       FROM community_posts post LEFT JOIN community_feed_edit_settings settings ON settings.department_id=post.department_id
      WHERE post.id=$1 AND post.department_id=$2 AND (post.author_user_id=$3 OR $4::boolean)
        AND (post.group_id IS NULL OR smart_church_group_visible(post.group_id,post.department_id,$3))
      FOR UPDATE OF post`,
    [postId, departmentId, actorId, isAdmin],
  );
  if (!post) return { status: 404, error: "This post could not be found or you cannot edit it." };
  if (isAdmin) return { post };
  const { rows: [time] } = await client.query<{ now: Date }>("SELECT clock_timestamp() AS now");
  if (post.expiredAt || (post.expiresAt && post.expiresAt <= time.now)) return { status: 409, error: "This post has expired." };
  if (post.deadline && post.deadline <= time.now) return { status: 409, error: "The author editing window for this post has ended." };
  return { post };
}

export function registerFeedEditSettings(app: FastifyInstance, context: ModuleServerContext) {
  const { pool, isDatabaseReady, resolveDepartmentId, validateMutation, realtime } = context;
  const endpoint = "/api/modules/community-feed/edit-settings";
  app.get(endpoint, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return reply.code(503).send({ error: "The community feed is unavailable." });
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    return reply.header("Cache-Control", "private, no-store").send(await readEditSettings(pool, departmentId));
  });

  app.put<{ Body: AuthorEditSettings }>(endpoint, {
    schema: { body: {
      type: "object", additionalProperties: false, required: ["authorEditWindowMinutes"],
      properties: { authorEditWindowMinutes: { type: ["integer", "null"], enum: [10, null] } },
    } },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return reply.code(503).send({ error: "The community feed is unavailable." });
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    if (request.activeDepartmentRole !== "site_admin") {
      return reply.code(403).send({ error: "Only a site administrator can change the author editing window." });
    }

    const client = await pool.connect();
    const { authorEditWindowMinutes } = request.body;
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      await lockEditSettings(client, departmentId, true);
      const access = await client.query(
        `SELECT 1 FROM department_memberships membership JOIN app_users actor ON actor.id=membership.user_id
          WHERE membership.department_id=$1 AND membership.user_id=$2 AND membership.role='site_admin'
            AND actor.is_enabled AND NOT (actor.must_change_password AND actor.can_change_password)
          FOR SHARE OF membership,actor`,
        [departmentId, request.authenticatedUser!.id],
      );
      if (!access.rowCount) {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "Only a site administrator can change the author editing window." });
      }
      if (authorEditWindowMinutes === null) {
        await client.query("DELETE FROM community_feed_edit_settings WHERE department_id=$1", [departmentId]);
      } else {
        await client.query(
          `INSERT INTO community_feed_edit_settings(department_id,author_edit_window_minutes) VALUES($1,$2)
           ON CONFLICT (department_id) DO UPDATE SET author_edit_window_minutes=EXCLUDED.author_edit_window_minutes`,
          [departmentId, authorEditWindowMinutes],
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    realtime.publish("module:community-feed:changed", departmentId, { action: "author-edit-window" });
    return reply.header("Cache-Control", "private, no-store").send({ authorEditWindowMinutes });
  });
}
