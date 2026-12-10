import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";

export const feedExternalSubscriptionVersion = 20;
export const maxExternalSubscriptions = 30;
const maxOriginLength = 512;
const feed = "/api/modules/community-feed";
const personalEndpoint = feed + "/external-subscriptions";
const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
const usableAccount = "account.is_enabled AND NOT account.is_service_user AND NOT (account.must_change_password AND account.can_change_password)";
const denyPersonal = { error: "A personal Smart-Church account is required to manage external subscriptions." };

export type ExternalFeedSubscription = { origin: string; groupId: string };
type Db = Pick<PoolClient, "query">;

export function normalizeExternalFeedOrigin(input: unknown) {
  if (typeof input !== "string" || input.length > maxOriginLength) return null;
  const origin = input.trim();
  if (!/^https?:\/\/[^/?#@\\\s]+\/?$/i.test(origin)) return null;
  try {
    const url = new URL(origin);
    if (!url.hostname || url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
    const loopback = url.protocol === "http:" && process.env.NODE_ENV === "test" && localHosts.has(url.hostname);
    if (url.protocol !== "https:" && !loopback) return null;
    return url.origin.length <= maxOriginLength ? url.origin : null;
  } catch {
    return null;
  }
}

const subscriptionSchema = {
  type: "object", additionalProperties: false, required: ["origin", "groupId"],
  properties: { origin: { type: "string", minLength: 1, maxLength: maxOriginLength }, groupId: { type: "string", format: "uuid" } },
} as const;

async function loadSubscriptions(db: Db, departmentId: string, userId: string) {
  return (await db.query<ExternalFeedSubscription>(
    `SELECT origin,group_id AS "groupId" FROM community_feed_external_subscriptions
       WHERE department_id=$1 AND user_id=$2 ORDER BY origin,group_id`, [departmentId, userId],
  )).rows;
}

export function registerExternalFeedSubscriptions(app: FastifyInstance, context: ModuleServerContext) {
  const { pool, isDatabaseReady, resolveDepartmentId, validateMutation } = context;

  async function scope(request: FastifyRequest, reply: FastifyReply) {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !isDatabaseReady()) {
      reply.code(503).send({ error: "External Feed subscriptions are unavailable." });
      return null;
    }
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return null;
    const user = request.authenticatedUser;
    if (!user || user.isServiceUser) {
      reply.code(403).send(denyPersonal);
      return null;
    }
    return { departmentId, userId: user.id };
  }

  app.get(personalEndpoint, async (request, reply) => {
    const selection = await scope(request, reply);
    if (!selection) return reply;
    return { subscriptions: await loadSubscriptions(pool!, selection.departmentId, selection.userId) };
  });

  for (const method of ["PUT", "DELETE"] as const) {
    app.route<{ Body: ExternalFeedSubscription }>({
      method, url: personalEndpoint, config: { realtimeBroadcast: false }, schema: { body: subscriptionSchema },
      handler: async (request, reply) => {
        const selection = await scope(request, reply);
        if (!selection || !validateMutation(request, reply)) return reply;
        const origin = normalizeExternalFeedOrigin(request.body.origin);
        if (!origin) return reply.code(400).send({ error: "Enter a secure HTTPS origin for the external Smart-Church site." });
        const groupId = request.body.groupId.toLowerCase();
        const { departmentId, userId } = selection;
        const ids = [departmentId, userId, origin, groupId];
        const client = await pool!.connect();
        try {
          await client.query("BEGIN");
          if (!await context.lockDepartmentForWrite(client, departmentId)) {
            await client.query("ROLLBACK");
            return reply.code(423).send({ error: "This location is read-only." });
          }
          // Serialize changes to this person's list so simultaneous follows respect the same limit.
          const account = await client.query(
            `SELECT 1 FROM department_memberships membership
               JOIN app_users account ON account.id=membership.user_id AND ${usableAccount}
              WHERE membership.department_id=$1 AND membership.user_id=$2
              FOR NO KEY UPDATE OF membership FOR SHARE OF account`, [departmentId, userId],
          );
          if (!account.rowCount) {
            await client.query("ROLLBACK");
            return reply.code(403).send(denyPersonal);
          }
          if (method === "DELETE") {
            await client.query(
              `DELETE FROM community_feed_external_subscriptions WHERE department_id=$1 AND user_id=$2 AND origin=$3 AND group_id=$4`,
              ids,
            );
          } else {
            const current = await loadSubscriptions(client, departmentId, userId);
            if (current.some(row => row.origin === origin && row.groupId === groupId)) {
              await client.query("COMMIT");
              return { subscriptions: current };
            }
            if (current.length >= maxExternalSubscriptions) {
              await client.query("ROLLBACK");
              return reply.code(409).send({ error: "Remove an external subscription before following another group." });
            }
            await client.query(
              `INSERT INTO community_feed_external_subscriptions(department_id,user_id,origin,group_id) VALUES($1,$2,$3,$4)`,
              ids,
            );
          }
          const subscriptions = await loadSubscriptions(client, departmentId, userId);
          await client.query("COMMIT");
          return { subscriptions };
        } catch (error) {
          await client.query("ROLLBACK").catch(() => undefined);
          throw error;
        } finally {
          client.release();
        }
      },
    });
  }
}
