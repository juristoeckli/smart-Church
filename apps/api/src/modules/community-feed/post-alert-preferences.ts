import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ModuleServerContext } from "../module-sdk.js";
import { postAlertOverrides, type PostAlertDefault, type PostAlertOverride } from "./post-alert-settings.js";

const feed = "/api/modules/community-feed";
const uuid = { type: "string", format: "uuid" } as const;
const signedInAccount = "account.is_enabled AND NOT account.is_service_user AND NOT (account.must_change_password AND account.can_change_password)";
const visibleActiveGroup = `grp.status='active' AND smart_church_group_visible(grp.id,grp.department_id,membership.user_id)`;

type AlertGroup = {
  id: string;
  name: string;
  postAlertDefault: PostAlertDefault;
  override: PostAlertOverride;
  isSubscribed: boolean;
  isMember: boolean;
};

export function registerPostAlertPreferences(app: FastifyInstance, context: ModuleServerContext) {
  const { pool, isDatabaseReady, resolveDepartmentId, validateMutation } = context;
  async function location(request: FastifyRequest, reply: FastifyReply) {
    if (!pool || !isDatabaseReady()) {
      reply.code(503).send({ error: "Post alert settings are unavailable." });
      return null;
    }
    reply.header("Cache-Control", "private, no-store");
    return resolveDepartmentId(request, reply);
  }

  app.get<{ Querystring: { q?: string } }>(feed + "/post-alert-groups", {
    schema: {
      querystring: { type: "object", additionalProperties: false, properties: { q: { type: "string", maxLength: 100 } } },
    },
  }, async (request, reply) => {
    const departmentId = await location(request, reply);
    if (!departmentId) return reply;
    const { rows } = await pool!.query<AlertGroup>(
      `SELECT grp.id,grp.name,policy.post_alert_default AS "postAlertDefault",
              COALESCE(preference.override,'inherit') AS override,
              (subscription.user_id IS NOT NULL) AS "isSubscribed",
              EXISTS (
                SELECT 1 FROM group_members member
                JOIN contacts person ON person.id=member.contact_id AND person.department_id=grp.department_id AND person.archived_at IS NULL
                WHERE member.group_id=grp.id
                  AND member.contact_id=membership.contact_id AND member.status='active'
              ) AS "isMember"
         FROM church_groups grp
         JOIN department_memberships membership ON membership.department_id=grp.department_id AND membership.user_id=$2
         JOIN app_users account ON account.id=membership.user_id AND ${signedInAccount}
         LEFT JOIN community_group_post_policies policy ON policy.department_id=grp.department_id AND policy.group_id=grp.id
         LEFT JOIN community_group_post_alert_preferences preference
           ON preference.department_id=grp.department_id AND preference.group_id=grp.id AND preference.user_id=membership.user_id
         LEFT JOIN community_post_subscriptions subscription
           ON subscription.department_id=grp.department_id AND subscription.group_id=grp.id AND subscription.user_id=membership.user_id
        WHERE grp.department_id=$1 AND ${visibleActiveGroup}
          AND ($3='' OR strpos(lower(grp.name),lower($3))>0)
        ORDER BY lower(grp.name),grp.id LIMIT 50`,
      [departmentId, request.authenticatedUser?.id, request.query.q?.trim() ?? ""],
    );
    return { groups: rows };
  });

  app.put<{ Params: { groupId: string }; Body: { override: PostAlertOverride } }>(feed + "/groups/:groupId/post-alerts", {
    config: { realtimeBroadcast: false },
    schema: {
      params: { type: "object", required: ["groupId"], properties: { groupId: uuid } },
      body: { type: "object", additionalProperties: false, required: ["override"],
        properties: { override: { type: "string", enum: postAlertOverrides } } },
    },
  }, async (request, reply) => {
    const departmentId = await location(request, reply);
    if (!departmentId || !validateMutation(request, reply)) return reply;
    const ids = [departmentId, request.params.groupId, request.authenticatedUser?.id];
    const { override } = request.body;
    const client = await pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const group = await client.query(
        `SELECT grp.id FROM church_groups grp
          JOIN department_memberships membership ON membership.department_id=grp.department_id AND membership.user_id=$3
          JOIN app_users account ON account.id=membership.user_id AND ${signedInAccount}
          WHERE grp.department_id=$1 AND grp.id=$2 AND ${visibleActiveGroup}
          FOR SHARE OF grp,membership,account`, ids,
      );
      if (!group.rowCount) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "Group not found." });
      }
      if (override === "inherit") {
        await client.query(
          "DELETE FROM community_group_post_alert_preferences WHERE department_id=$1 AND group_id=$2 AND user_id=$3", ids,
        );
      } else {
        await client.query(
          `INSERT INTO community_group_post_alert_preferences(department_id,group_id,user_id,override) VALUES($1,$2,$3,$4)
           ON CONFLICT(department_id,group_id,user_id) DO UPDATE SET override=EXCLUDED.override`,
          [...ids, override],
        );
      }
      await client.query("COMMIT");
      return { override };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
}
