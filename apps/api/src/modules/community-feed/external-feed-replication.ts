import type { PoolClient } from "pg";
import { feedExternalSubscriptionVersion, maxExternalSubscriptions, normalizeExternalFeedOrigin } from "./external-feed-subscriptions.js";

type Db = Pick<PoolClient, "query">;
type ExternalSource = { department_id: string; group_id: string };
type ExternalSubscription = ExternalSource & { user_id: string; origin: string };
type ExternalFeedSettings = { externalFeedSources: ExternalSource[]; externalFeedSubscriptions: ExternalSubscription[] };

const maxSources = 100_000;
const maxSubscriptions = 1_000_000;
const invalidSnapshot = "The Community Feed external subscription snapshot is invalid.";
export const externalFeedRequiresCore = "Community Feed external sources and subscriptions require their groups and members in the Core site snapshot.";

function uuid(value: unknown): value is string {
  return typeof value === "string" && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(value);
}

function validSource(value: unknown, departmentId: string): value is ExternalSource {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Partial<ExternalSource>;
  return row.department_id === departmentId && uuid(row.group_id) && Object.keys(value).length === 2;
}

function validSubscription(value: unknown, departmentId: string): value is ExternalSubscription {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Partial<ExternalSubscription>;
  return row.department_id === departmentId && uuid(row.group_id) && uuid(row.user_id)
    && typeof row.origin === "string" && normalizeExternalFeedOrigin(row.origin) === row.origin
    && Object.keys(value).length === 4;
}

export function externalFeedSettingsFromSnapshot(input: unknown): ExternalFeedSettings {
  const snapshot = input as {
    version?: unknown; sourceDepartmentId?: unknown; externalFeedSources?: unknown; externalFeedSubscriptions?: unknown;
  } | null | undefined;
  const departmentId = snapshot?.sourceDepartmentId;
  const sources = snapshot?.externalFeedSources;
  const subscriptions = snapshot?.externalFeedSubscriptions;
  if (!(Number(snapshot?.version) >= feedExternalSubscriptionVersion)) {
    if (sources !== undefined || subscriptions !== undefined) throw new Error(invalidSnapshot);
    return { externalFeedSources: [], externalFeedSubscriptions: [] };
  }
  if (!uuid(departmentId)
    || !Array.isArray(sources) || sources.length > maxSources || !sources.every(row => validSource(row, departmentId))
    || !Array.isArray(subscriptions) || subscriptions.length > maxSubscriptions
    || !subscriptions.every(row => validSubscription(row, departmentId))
    || new Set(sources.map(row => row.group_id)).size !== sources.length) {
    throw new Error(invalidSnapshot);
  }
  const keys = new Set<string>();
  const counts = new Map<string, number>();
  for (const row of subscriptions) {
    const key = JSON.stringify([row.user_id, row.origin, row.group_id]);
    const count = (counts.get(row.user_id) ?? 0) + 1;
    if (keys.has(key) || count > maxExternalSubscriptions) throw new Error(invalidSnapshot);
    keys.add(key);
    counts.set(row.user_id, count);
  }
  return { externalFeedSources: sources, externalFeedSubscriptions: subscriptions };
}

export function assertExternalFeedSnapshotDependencies(input: unknown, dependencies: ReadonlyMap<string, unknown>) {
  const { externalFeedSources, externalFeedSubscriptions } = externalFeedSettingsFromSnapshot(input);
  const departmentId = externalFeedSources[0]?.department_id ?? externalFeedSubscriptions[0]?.department_id;
  if (!departmentId) return;
  const core = dependencies.get("core-site") as {
    sourceDepartmentId?: unknown;
    tables?: {
      church_groups?: Array<{ id?: unknown; department_id?: unknown }>;
      department_memberships?: Array<{ user_id?: unknown; department_id?: unknown }>;
      app_users?: Array<{ id?: unknown }>;
    };
  } | undefined;
  if (core?.sourceDepartmentId !== departmentId) throw new Error(externalFeedRequiresCore);
  const groups = new Set(Array.isArray(core.tables?.church_groups)
    ? core.tables.church_groups.filter(row => row?.department_id === departmentId).map(row => row.id) : []);
  const members = new Set(Array.isArray(core.tables?.department_memberships)
    ? core.tables.department_memberships.filter(row => row?.department_id === departmentId).map(row => row.user_id) : []);
  const accounts = new Set(Array.isArray(core.tables?.app_users) ? core.tables.app_users.map(row => row?.id) : []);
  if (externalFeedSources.some(row => !groups.has(row.group_id))
    || externalFeedSubscriptions.some(row => !members.has(row.user_id) || !accounts.has(row.user_id))) {
    throw new Error(externalFeedRequiresCore);
  }
}

export async function loadExternalFeedSettings(db: Db, departmentId: string): Promise<ExternalFeedSettings> {
  const { rows: externalFeedSources } = await db.query<ExternalSource>(
    `SELECT department_id,group_id FROM community_feed_external_sources WHERE department_id=$1 ORDER BY group_id`, [departmentId],
  );
  const { rows: externalFeedSubscriptions } = await db.query<ExternalSubscription>(
    `SELECT department_id,user_id,origin,group_id FROM community_feed_external_subscriptions
       WHERE department_id=$1 ORDER BY user_id,origin,group_id`, [departmentId],
  );
  return { externalFeedSources, externalFeedSubscriptions };
}

export async function hasExternalFeedSettings(db: Db, departmentId: string) {
  const { rows: [row] } = await db.query<{ present: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM community_feed_external_sources WHERE department_id=$1)
         OR EXISTS (SELECT 1 FROM community_feed_external_subscriptions WHERE department_id=$1) AS present`, [departmentId],
  );
  return row?.present === true;
}

export async function protectExternalFeedSettings(db: Db, departmentId: string, input: unknown) {
  externalFeedSettingsFromSnapshot(input);
  const version = Number((input as { version?: unknown } | null | undefined)?.version);
  if (!(version >= feedExternalSubscriptionVersion) && await hasExternalFeedSettings(db, departmentId)) {
    throw new Error("The incoming Community Feed snapshot omits existing external sources and subscriptions.");
  }
}

export async function restoreExternalFeedSettings(
  db: Db, departmentId: string, settings: ExternalFeedSettings, userIdMap: ReadonlyMap<string, string>,
) {
  const { externalFeedSources, externalFeedSubscriptions } = settings;
  await db.query("DELETE FROM community_feed_external_sources WHERE department_id=$1", [departmentId]);
  await db.query("DELETE FROM community_feed_external_subscriptions WHERE department_id=$1", [departmentId]);
  for (let first = 0; first < externalFeedSources.length; first += 500) {
    const ids = externalFeedSources.slice(first, first + 500).map(row => row.group_id);
    await db.query("INSERT INTO community_feed_external_sources(department_id,group_id) SELECT $1,unnest($2::uuid[])", [departmentId, ids]);
  }
  for (let first = 0; first < externalFeedSubscriptions.length; first += 500) {
    const batch = externalFeedSubscriptions.slice(first, first + 500).map(row => {
      const mappedUserId = userIdMap.get(row.user_id);
      if (!mappedUserId) throw new Error("An external Feed subscription owner could not be mapped in the restored location.");
      return { ...row, user_id: mappedUserId };
    });
    await db.query(
      `INSERT INTO community_feed_external_subscriptions(department_id,user_id,origin,group_id)
         SELECT $1,user_id,origin,group_id FROM jsonb_to_recordset($2::jsonb) AS subscription(user_id uuid,origin text,group_id uuid)`,
      [departmentId, JSON.stringify(batch)],
    );
  }
}
