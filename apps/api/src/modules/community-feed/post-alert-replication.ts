import type { PoolClient } from "pg";
import { feedPostAlertVersion, isSavedPostAlertOverride, type SavedPostAlertOverride } from "./post-alert-settings.js";

type Db = Pick<PoolClient, "query">;
type Preference = { department_id: string; group_id: string; user_id: string; override: SavedPostAlertOverride };
const maxPreferences = 1_000_000;
const missingCoreData = "Community Feed post alert preferences require their groups and location members in the Core site snapshot.";

function uuid(value: unknown): value is string {
  return typeof value === "string" && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(value);
}

function isPreference(value: unknown): value is Preference {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 4) return false;
  const row = value as Partial<Preference>;
  return uuid(row.department_id) && uuid(row.group_id) && uuid(row.user_id) && isSavedPostAlertOverride(row.override);
}

export function postAlertPreferencesFromSnapshot(input: unknown): Preference[] {
  const snapshot = input as { version?: unknown; postAlertPreferences?: unknown } | null | undefined;
  const rows = snapshot?.postAlertPreferences;
  if (!(Number(snapshot?.version) >= feedPostAlertVersion)) {
    if (rows !== undefined) throw new Error("The older Community Feed snapshot contains unsupported post alert preferences.");
    return [];
  }
  if (!Array.isArray(rows) || rows.length > maxPreferences || !rows.every(isPreference)
    || new Set(rows.map(row => row.group_id + ":" + row.user_id)).size !== rows.length) {
    throw new Error("The Community Feed post alert preferences snapshot is invalid.");
  }
  return rows;
}

export async function loadPostAlertPreferences(db: Db, departmentId: string) {
  return (await db.query<Preference>(
    `SELECT department_id,group_id,user_id,override FROM community_group_post_alert_preferences
      WHERE department_id=$1 ORDER BY group_id,user_id`, [departmentId],
  )).rows;
}

export async function hasPostAlertPreferences(db: Db, departmentId: string) {
  const { rowCount } = await db.query("SELECT 1 FROM community_group_post_alert_preferences WHERE department_id=$1 LIMIT 1", [departmentId]);
  return Boolean(rowCount);
}

export async function protectPostAlertPreferences(db: Db, departmentId: string, input: unknown) {
  postAlertPreferencesFromSnapshot(input);
  const version = Number((input as { version?: unknown } | null | undefined)?.version);
  if (!(version >= feedPostAlertVersion) && await hasPostAlertPreferences(db, departmentId)) {
    throw new Error("The incoming Community Feed snapshot omits existing post alert preferences.");
  }
}

export function assertPostAlertSnapshotDependencies(input: unknown, dependencies: ReadonlyMap<string, unknown>) {
  const rows = postAlertPreferencesFromSnapshot(input);
  if (!rows.length) return;
  const core = dependencies.get("core-site") as {
    tables?: {
      church_groups?: Array<{ id?: unknown }>;
      department_memberships?: Array<{ user_id?: unknown }>;
      app_users?: Array<{ id?: unknown }>;
    };
  } | undefined;
  const groups = new Set(Array.isArray(core?.tables?.church_groups) ? core.tables.church_groups.map(row => row?.id) : []);
  const users = new Set(Array.isArray(core?.tables?.department_memberships) ? core.tables.department_memberships.map(row => row?.user_id) : []);
  const accounts = new Set(Array.isArray(core?.tables?.app_users) ? core.tables.app_users.map(row => row?.id) : []);
  if (rows.some(row => !groups.has(row.group_id) || !users.has(row.user_id) || !accounts.has(row.user_id))) {
    throw new Error(missingCoreData);
  }
}

export async function restorePostAlertPreferences(db: Db, departmentId: string, rows: Preference[], userIdMap: ReadonlyMap<string, string>) {
  await db.query("DELETE FROM community_group_post_alert_preferences WHERE department_id=$1", [departmentId]);
  for (let first = 0; first < rows.length; first += 500) {
    const batch = rows.slice(first, first + 500).map(row => {
      const userId = userIdMap.get(row.user_id);
      if (!userId) throw new Error("A Community Feed post alert account could not be mapped in the restored location.");
      return { ...row, user_id: userId };
    });
    await db.query(
      `INSERT INTO community_group_post_alert_preferences(department_id,group_id,user_id,override)
       SELECT $1,group_id,user_id,override FROM jsonb_to_recordset($2::jsonb) AS preference(group_id uuid,user_id uuid,override text)`,
      [departmentId, JSON.stringify(batch)],
    );
  }
}
