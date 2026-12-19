import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { normalizeExternalFeedOrigin } from "./external-feed-subscriptions.js";

export const feedDiscoveryVersion = 21;
export const discoveryLimits = { sites: 12, groups: 20, label: 80, origin: 512, revision: 2_147_483_647 } as const;

const endpoint = "/api/modules/community-feed/discovery";
const settingsEndpoint = endpoint + "/settings";
const groupVisible = "grp.status='active' AND smart_church_group_visible(grp.id,grp.department_id,$2)";
const siteAdminRequired = { error: "Site administrator access is required to manage Feed discovery." };
const configurationChanged = { error: "Feed discovery settings changed. Reload and try again." };

export type DiscoverySite = { origin: string; label: string };
type DiscoveryGroup = { id: string; name: string };
type Configuration = { revision: number; sites: DiscoverySite[]; groupIds: string[] };
type ConfigurationUpdate = Omit<Configuration, "revision"> & { expectedRevision: number };
type Db = Pick<PoolClient, "query">;

const emptyConfiguration: Configuration = { revision: 0, sites: [], groupIds: [] };
const updateSchema = {
  type: "object", additionalProperties: false, required: ["expectedRevision", "sites", "groupIds"],
  properties: {
    expectedRevision: { type: "integer", minimum: 0, maximum: discoveryLimits.revision },
    sites: {
      type: "array", maxItems: discoveryLimits.sites, items: {
        type: "object", additionalProperties: false, required: ["origin", "label"],
        properties: {
          origin: { type: "string", minLength: 1, maxLength: discoveryLimits.origin },
          label: { type: "string", minLength: 1, maxLength: discoveryLimits.label },
        },
      },
    },
    groupIds: { type: "array", maxItems: discoveryLimits.groups, items: { type: "string", format: "uuid" } },
  },
} as const;

export function validDiscoveryLabel(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= discoveryLimits.label * 2
    && [...value].length <= discoveryLimits.label && value === value.trim() && !value.includes("\0");
}

function normalizeSites(sites: DiscoverySite[]) {
  const seen = new Set<string>();
  const result: DiscoverySite[] = [];
  for (const site of sites) {
    const origin = normalizeExternalFeedOrigin(site.origin);
    const label = site.label.trim();
    if (!origin || !validDiscoveryLabel(label) || seen.has(origin)) return null;
    seen.add(origin);
    result.push({ origin, label });
  }
  return result;
}

function sameConfiguration(current: Configuration, sites: DiscoverySite[], groupIds: string[]) {
  return current.sites.length === sites.length && current.groupIds.length === groupIds.length
    && current.sites.every((site, index) => site.origin === sites[index].origin && site.label === sites[index].label)
    && current.groupIds.every((groupId, index) => groupId === groupIds[index]);
}

async function readConfiguration(db: Db, departmentId: string) {
  const { rows: [saved] } = await db.query<Configuration>(
    'SELECT revision,sites,group_ids AS "groupIds" FROM community_feed_discovery_settings WHERE department_id=$1', [departmentId],
  );
  return saved ?? emptyConfiguration;
}

async function readAdminGroups(db: Db, departmentId: string, actor: string) {
  const { rows } = await db.query<DiscoveryGroup>(
    `SELECT grp.id,grp.name FROM church_groups grp WHERE grp.department_id=$1 AND ${groupVisible}
        ORDER BY lower(grp.name),grp.id`, [departmentId, actor],
  );
  return rows;
}

async function eligibleSelections(db: Db, departmentId: string, actor: string, groupIds: string[]) {
  if (!groupIds.length) return true;
  const result = await db.query(
    `SELECT grp.id FROM church_groups grp WHERE grp.department_id=$1 AND ${groupVisible}
        AND grp.id=ANY($3::uuid[]) ORDER BY grp.id FOR SHARE`, [departmentId, actor, groupIds],
  );
  return result.rowCount === groupIds.length;
}

export function registerFeedDiscovery(app: FastifyInstance, context: ModuleServerContext) {
  const { pool, isDatabaseReady, resolveDepartmentId, validateMutation, realtime } = context;

  async function scope(request: FastifyRequest, reply: FastifyReply, administrator = false) {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !isDatabaseReady()) {
      reply.code(503).send({ error: "Feed discovery is unavailable." });
      return null;
    }
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return null;
    const user = request.authenticatedUser;
    if (!user || (administrator && (request.activeDepartmentRole !== "site_admin" || user.isServiceUser))) {
      reply.code(403).send(siteAdminRequired);
      return null;
    }
    return { departmentId, actor: user.id };
  }

  app.get(endpoint, async (request, reply) => {
    const selection = await scope(request, reply);
    if (!selection) return reply;
    const { departmentId, actor } = selection;
    const { rows: [result] } = await pool!.query<{ sites: DiscoverySite[]; groups: DiscoveryGroup[] }>(
      `SELECT settings.sites, COALESCE((
          SELECT jsonb_agg(jsonb_build_object('id',grp.id,'name',grp.name) ORDER BY saved.position)
          FROM unnest(settings.group_ids) WITH ORDINALITY AS saved(id,position)
          JOIN church_groups grp ON grp.id=saved.id AND grp.department_id=settings.department_id
          WHERE ${groupVisible}
        ),'[]'::jsonb) AS groups
       FROM community_feed_discovery_settings settings WHERE settings.department_id=$1`, [departmentId, actor],
    );
    return result ?? { sites: [], groups: [] };
  });

  app.get(settingsEndpoint, async (request, reply) => {
    const selection = await scope(request, reply, true);
    if (!selection) return reply;
    const { departmentId, actor } = selection;
    const [settings, groups] = await Promise.all([readConfiguration(pool!, departmentId), readAdminGroups(pool!, departmentId, actor)]);
    return { ...settings, groups };
  });

  app.put<{ Body: ConfigurationUpdate }>(settingsEndpoint, {
    config: { realtimeBroadcast: false },
    schema: { body: updateSchema },
  }, async (request, reply) => {
    const selection = await scope(request, reply, true);
    if (!selection || !validateMutation(request, reply)) return reply;
    const sites = normalizeSites(request.body.sites);
    if (!sites) return reply.code(400).send({ error: "Enter a different secure site origin and a label for each recommendation." });
    const groupIds = request.body.groupIds.map(id => id.toLowerCase());
    if (new Set(groupIds).size !== groupIds.length) return reply.code(400).send({ error: "Choose each recommended group only once." });
    const { departmentId, actor } = selection;
    const client = await pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const authority = await client.query(
        `SELECT 1 FROM department_memberships membership JOIN app_users account ON account.id=membership.user_id
         WHERE membership.department_id=$1 AND membership.user_id=$2 AND membership.role='site_admin'
           AND account.is_enabled AND NOT account.is_service_user
           AND NOT (account.must_change_password AND account.can_change_password)
         FOR SHARE OF membership,account`, [departmentId, actor],
      );
      if (!authority.rowCount) {
        await client.query("ROLLBACK");
        return reply.code(403).send(siteAdminRequired);
      }
      const current = await readConfiguration(client, departmentId);
      if (current.revision !== request.body.expectedRevision || current.revision >= discoveryLimits.revision) {
        await client.query("ROLLBACK");
        return reply.code(409).send(configurationChanged);
      }
      const added = groupIds.filter(groupId => !current.groupIds.includes(groupId));
      if (!await eligibleSelections(client, departmentId, actor, added)) {
        await client.query("ROLLBACK");
        return reply.code(400).send({ error: "Choose active groups from this location." });
      }
      let saved = current;
      const changed = !sameConfiguration(current, sites, groupIds);
      if (changed) {
        const result = current.revision === 0
          ? await client.query<Configuration>(
            `INSERT INTO community_feed_discovery_settings(department_id,revision,sites,group_ids)
             VALUES($1,1,$2::jsonb,$3::uuid[]) ON CONFLICT(department_id) DO NOTHING
             RETURNING revision,sites,group_ids AS "groupIds"`, [departmentId, JSON.stringify(sites), groupIds],
          )
          : await client.query<Configuration>(
            `UPDATE community_feed_discovery_settings SET revision=revision+1,sites=$2::jsonb,group_ids=$3::uuid[]
              WHERE department_id=$1 AND revision=$4 RETURNING revision,sites,group_ids AS "groupIds"`,
            [departmentId, JSON.stringify(sites), groupIds, current.revision],
          );
        if (!result.rowCount) {
          await client.query("ROLLBACK");
          return reply.code(409).send(configurationChanged);
        }
        saved = result.rows[0]!;
      }
      const groups = await readAdminGroups(client, departmentId, actor);
      await client.query("COMMIT");
      if (changed) realtime.publish("module:community-feed:changed", departmentId, { action: "feed-discovery-changed" });
      return { ...saved, groups };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
}
