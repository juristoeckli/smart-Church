import type { PoolClient } from "pg";
import { normalizeExternalFeedOrigin } from "./external-feed-subscriptions.js";
import { discoveryLimits, feedDiscoveryVersion, validDiscoveryLabel, type DiscoverySite } from "./feed-discovery.js";

type Db = Pick<PoolClient, "query">;
type DiscoverySettings = { department_id: string; revision: number; sites: DiscoverySite[]; group_ids: string[] };

const invalidSnapshot = "The Community Feed discovery snapshot is invalid.";
export const feedDiscoveryRequiresSource = "Community Feed discovery requires its source location in the Core site snapshot.";

function uuid(value: unknown): value is string {
  return typeof value === "string" && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(value);
}

function validSite(value: unknown): value is DiscoverySite {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 2) return false;
  const site = value as Partial<DiscoverySite>;
  return typeof site.origin === "string" && normalizeExternalFeedOrigin(site.origin) === site.origin && validDiscoveryLabel(site.label);
}

export function discoverySettingsFromSnapshot(input: unknown): DiscoverySettings | null {
  const snapshot = input as { version?: unknown; sourceDepartmentId?: unknown; discoverySettings?: unknown } | null | undefined;
  const value = snapshot?.discoverySettings;
  if (!(Number(snapshot?.version) >= feedDiscoveryVersion)) {
    if (value !== undefined) throw new Error(invalidSnapshot);
    return null;
  }
  if (!uuid(snapshot?.sourceDepartmentId)) throw new Error(invalidSnapshot);
  if (value === null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 4) {
    throw new Error(invalidSnapshot);
  }
  const row = value as Partial<DiscoverySettings>;
  if (row.department_id !== snapshot.sourceDepartmentId || typeof row.revision !== "number" || !Number.isInteger(row.revision)
    || row.revision < 1 || row.revision > discoveryLimits.revision
    || !Array.isArray(row.sites) || row.sites.length > discoveryLimits.sites || !row.sites.every(validSite)
    || new Set(row.sites.map(site => site.origin)).size !== row.sites.length
    || !Array.isArray(row.group_ids) || row.group_ids.length > discoveryLimits.groups || !row.group_ids.every(uuid)
    || new Set(row.group_ids).size !== row.group_ids.length) {
    throw new Error(invalidSnapshot);
  }
  return { department_id: row.department_id, revision: row.revision, sites: row.sites, group_ids: row.group_ids };
}

export function assertDiscoverySnapshotDependencies(input: unknown, dependencies: ReadonlyMap<string, unknown>) {
  const settings = discoverySettingsFromSnapshot(input);
  if (!settings) return;
  const core = dependencies.get("core-site") as {
    sourceDepartmentId?: unknown; tables?: { church_groups?: Array<{ id?: unknown; department_id?: unknown }> };
  } | null | undefined;
  if (core?.sourceDepartmentId !== settings.department_id) throw new Error(feedDiscoveryRequiresSource);
  const recommendedIds = new Set<string>(settings.group_ids);
  const groups = Array.isArray(core.tables?.church_groups) ? core.tables.church_groups : [];
  if (groups.some(group => typeof group?.id === "string" && recommendedIds.has(group.id)
    && group.department_id !== settings.department_id)) {
    throw new Error(feedDiscoveryRequiresSource);
  }
}

export async function loadDiscoverySettings(db: Db, departmentId: string) {
  const { rows: [settings] } = await db.query<DiscoverySettings>(
    "SELECT department_id,revision,sites,group_ids FROM community_feed_discovery_settings WHERE department_id=$1", [departmentId],
  );
  return settings ?? null;
}

export async function hasDiscoverySettings(db: Db, departmentId: string) {
  const { rowCount } = await db.query("SELECT 1 FROM community_feed_discovery_settings WHERE department_id=$1", [departmentId]);
  return Boolean(rowCount);
}

export async function protectDiscoverySettings(db: Db, departmentId: string, input: unknown) {
  discoverySettingsFromSnapshot(input);
  const version = Number((input as { version?: unknown } | null | undefined)?.version);
  if (!(version >= feedDiscoveryVersion) && await hasDiscoverySettings(db, departmentId)) {
    throw new Error("The incoming Community Feed snapshot omits existing discovery settings.");
  }
}

export async function restoreDiscoverySettings(db: Db, departmentId: string, settings: DiscoverySettings | null) {
  await db.query("DELETE FROM community_feed_discovery_settings WHERE department_id=$1", [departmentId]);
  if (settings) await db.query(
    "INSERT INTO community_feed_discovery_settings(department_id,revision,sites,group_ids) VALUES($1,$2,$3::jsonb,$4::uuid[])",
    [departmentId, settings.revision, JSON.stringify(settings.sites), settings.group_ids],
  );
}
