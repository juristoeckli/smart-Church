import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import { projectPublishedWebsitePageGraph, readWebsitePageGraph } from "./publication-source.js";
import { readWebsiteNativeContentSiteId, isWebsiteNativeContentKind } from "./native-content-path.js";
import { readWebsiteNativeSourceId, resolveWebsiteNativeLink } from "./native-content-links.js";
export { beginWebsiteAudit } from "./website-audit-context.js";

export const websiteAuditCategories = ["page","native","sidebar-element","sidebar-group","redirect","image","asset","contact-form","settings"] as const;
export const websiteAuditActions = ["created","updated","published","withdrawn","deleted","archived","restored","cleared"] as const;
export const websiteAuditSettingsKinds = ["site","identity","appearance","branding","layout","sharing","sidebar-defaults","analytics","calendar-source","groups-source","news-source","news-import","news-tags"] as const;
type Category = typeof websiteAuditCategories[number] | "user";
type Action = typeof websiteAuditActions[number] | "granted" | "revoked";
type Query = { category?: Category; action?: Action; q?: string; offset?: number; limit?: number };
type Entry = {
  id: string; createdAt: Date; actorName: string | null; category: Category; action: Action;
  objectId: string | null; objectKind: string | null; title: string | null; publishedAtChange: boolean | null;
};
type Result = { status: number; body?: unknown };
type Operate = (request: FastifyRequest, reply: FastifyReply, write: boolean,
  run: (client: PoolClient, departmentId: string) => Promise<Result>) => Promise<FastifyReply>;

const maxLimit = 100;
const defaultLimit = 50;
// Site administrators manage this site. Reuse the existing authoritative location
// access history, exposing just the names and site-admin grant/revoke transition.
const scopedEntries = `
  SELECT id,created_at AS "createdAt",actor_name AS "actorName",category,action,
    object_id AS "objectId",object_kind AS "objectKind",title,published_at_change AS "publishedAtChange"
    FROM website_change_audit WHERE department_id=$1
  UNION ALL
  SELECT id,created_at,actor_name,'user',
    CASE WHEN after_access->>'role'='site_admin' THEN 'granted' ELSE 'revoked' END,
    target_user_id,NULL,target_name,NULL
    FROM location_access_audit WHERE department_id=$1
      AND (before_access->>'role' IS DISTINCT FROM 'site_admin') <> (after_access->>'role' IS DISTINCT FROM 'site_admin')
`;
const filtered = `
  WITH entries AS (${scopedEntries}), matching AS (
    SELECT * FROM entries WHERE ($2::text IS NULL OR category=$2) AND ($3::text IS NULL OR action=$3)
      AND ($4='' OR strpos(lower(coalesce(title,'')),lower($4))>0 OR strpos(lower(coalesce("actorName",'')),lower($4))>0
        OR strpos(lower(coalesce("objectKind",'')),lower($4))>0)
  )`;

async function addLivePaths(client: PoolClient, departmentId: string, entries: Entry[]) {
  const existingSiteId = entries.some(entry => entry.category === "page" || entry.category === "native") ? await readWebsiteNativeContentSiteId(client, departmentId) : null;
  if (!existingSiteId) return entries.map(entry => ({ ...entry, livePath: null }));
  const siteId = existingSiteId;
  const paths = entries.some(entry => entry.category === "page")
    ? projectPublishedWebsitePageGraph((await readWebsitePageGraph(client, departmentId)).values()).paths : null;
  const targetPaths = new Map<string, string | null>();
  const sources = new Map<string, string | null>();
  async function livePath(entry: Entry) {
    if (!entry.objectId) return null;
    if (entry.category === "page") {
      const path = paths?.get(entry.objectId)?.path;
      return path ? "/api/public/website-pages/" + siteId + path : null;
    }
    const kind = entry.objectKind;
    if (entry.category !== "native" || !isWebsiteNativeContentKind(kind)) return null;
    const key = kind + ":" + entry.objectId;
    if (targetPaths.has(key)) return targetPaths.get(key)!;
    const family = kind.startsWith("calendar-") ? "calendar" : kind.startsWith("group-") ? "groups" : "news";
    if (!sources.has(family)) sources.set(family, await readWebsiteNativeSourceId(client, departmentId, family));
    const sourceId = sources.get(family);
    let href: string | null = null;
    if (sourceId && kind === "calendar-imported") {
      // The authored presentation applies to the entire series. Resolve a current,
      // exact occurrence of the same appointment rather than linking to a stale ID.
      const { rows: [table] } = await client.query<{ available: boolean }>(
        "SELECT to_regclass('public.church_calendar_website_occurrences') IS NOT NULL AS available");
      if (table?.available) {
        const { rows } = await client.query<{ occurrence: string }>(`
          SELECT to_char(original_start,'YYYY-MM-DD"T"HH24:MI:SS') AS occurrence
            FROM church_calendar_website_occurrences WHERE department_id=$1 AND appointment_id=$2
            ORDER BY (starts_at<LOCALTIMESTAMP), CASE WHEN starts_at>=LOCALTIMESTAMP THEN starts_at END,
              CASE WHEN starts_at<LOCALTIMESTAMP THEN starts_at END DESC,original_start LIMIT 25`, [departmentId, entry.objectId]);
        for (const { occurrence } of rows) {
          href = await resolveWebsiteNativeLink(client, departmentId, siteId, { sourceId, kind, id: entry.objectId, occurrence });
          if (href) break;
        }
      }
    } else if (sourceId) {
      href = await resolveWebsiteNativeLink(client, departmentId, siteId, { sourceId, kind, id: entry.objectId, occurrence: null });
    }
    targetPaths.set(key, href);
    return href;
  }
  const result = [];
  for (const entry of entries) result.push({ ...entry, livePath: await livePath(entry) });
  return result;
}

export async function readWebsiteAudit(client: PoolClient, departmentId: string, query: Query) {
  const offset = query.offset ?? 0, limit = query.limit ?? defaultLimit;
  const args = [departmentId, query.category ?? null, query.action ?? null, query.q?.trim() ?? ""];
  const { rows: [count] } = await client.query<{ total: number }>(filtered + " SELECT count(*)::int AS total FROM matching", args);
  const { rows } = await client.query<Entry>(filtered + ' SELECT * FROM matching ORDER BY "createdAt" DESC,id DESC LIMIT $5 OFFSET $6', [...args, limit, offset]);
  return { entries: await addLivePaths(client, departmentId, rows), total: count?.total ?? 0, offset, limit };
}

export function registerWebsiteAudit(app: FastifyInstance, operate: Operate) {
  app.get<{ Querystring: Query }>("/api/modules/website-pages/audit-log", {
    schema: { querystring: { type: "object", additionalProperties: false, properties: {
      category: { enum: [...websiteAuditCategories, "user"] },
      action: { enum: [...websiteAuditActions, "granted", "revoked"] },
      q: { type: "string", maxLength: 120 },
      offset: { type: "integer", minimum: 0, maximum: 100000 },
      limit: { type: "integer", minimum: 1, maximum: maxLimit },
    } } },
  }, (request, reply) => operate(request, reply, false, async (client, departmentId) =>
    ({ status: 200, body: await readWebsiteAudit(client, departmentId, request.query) })));
}
