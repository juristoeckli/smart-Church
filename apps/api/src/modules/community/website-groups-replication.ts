import type { PoolClient } from "pg";

type Db = Pick<PoolClient, "query">;

export const communityWebsiteGroupsVersion = 21;
const invalidSnapshot = "The Website Groups snapshot contains invalid settings or cached group IDs.";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const utcTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3,6}Z$/;

type WebsiteGroupsSettings = {
  page_id: string; revision: number; title: string; layout: "cards" | "list"; display_limit: number;
  category_ids: string[]; target_group_ids: string[]; age_group_ids: string[];
  enabled: boolean; last_import_at: string | null; next_import_at: string | null;
};
export type WebsiteGroupsSnapshot = { websiteGroups: WebsiteGroupsSettings | null; websiteGroupIds: string[] };
type Input = { version: number; websiteGroups?: unknown; websiteGroupIds?: unknown };

const selectedColumns = `page_id,revision,title,layout,display_limit,category_ids,target_group_ids,age_group_ids,enabled,
  to_char(last_import_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS last_import_at,
  to_char(next_import_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS next_import_at`;

function isId(value: unknown): value is string {
  return typeof value === "string" && uuid.test(value);
}

function isIdList(value: unknown, max: number): value is string[] {
  return Array.isArray(value) && value.length <= max && value.every(isId) && new Set(value).size === value.length;
}

function isNumber(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function isTimestamp(value: unknown): value is string | null {
  if (value === null) return true;
  if (typeof value !== "string" || !utcTimestamp.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 23) === value.slice(0, 23);
}

function isSettings(value: unknown): value is WebsiteGroupsSettings {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 11) return false;
  const row = value as Record<string, unknown>;
  return isId(row.page_id) && isNumber(row.revision, 1, 2_147_483_647)
    && typeof row.title === "string" && row.title.length > 0 && row.title.trim() === row.title
    && !row.title.includes("\0") && [...row.title].length <= 120
    && (row.layout === "cards" || row.layout === "list") && isNumber(row.display_limit, 1, 100)
    && isIdList(row.category_ids, 100) && isIdList(row.target_group_ids, 100) && isIdList(row.age_group_ids, 100)
    && typeof row.enabled === "boolean" && isTimestamp(row.last_import_at) && isTimestamp(row.next_import_at)
    && row.enabled === (row.next_import_at !== null);
}

export function websiteGroupsFromSnapshot(snapshot: Input): WebsiteGroupsSnapshot {
  if (snapshot.version < communityWebsiteGroupsVersion) {
    if (snapshot.websiteGroups !== undefined || snapshot.websiteGroupIds !== undefined) throw new Error(invalidSnapshot);
    return { websiteGroups: null, websiteGroupIds: [] };
  }
  const { websiteGroups, websiteGroupIds } = snapshot;
  if (!isIdList(websiteGroupIds, 100_000)
      || (websiteGroups !== null && !isSettings(websiteGroups))
      || (websiteGroupIds.length && (!websiteGroups || websiteGroups.last_import_at === null))) {
    throw new Error(invalidSnapshot);
  }
  return { websiteGroups, websiteGroupIds: [...websiteGroupIds].sort() };
}

export async function hasWebsiteGroups(db: Db, departmentId: string) {
  const result = await db.query("SELECT 1 FROM community_website_groups_settings WHERE department_id=$1", [departmentId]);
  return Boolean(result.rowCount);
}

export async function protectExistingWebsiteGroups(db: Db, departmentId: string) {
  if (await hasWebsiteGroups(db, departmentId)) {
    throw new Error("The older or missing Community snapshot omits Website Groups already configured at the standby location.");
  }
}

export async function loadWebsiteGroups(db: Db, departmentId: string, includeOrphaned = false): Promise<WebsiteGroupsSnapshot> {
  const { rows: [settings] } = await db.query<WebsiteGroupsSettings>(
    `SELECT ${selectedColumns} FROM community_website_groups_settings WHERE department_id=$1`, [departmentId],
  );
  if (!settings) return { websiteGroups: null, websiteGroupIds: [] };
  // A group deleted since the last refresh has no corresponding Core source row to restore.
  const { rows: cache } = await db.query<{ group_id: string }>(`
    SELECT cached.group_id FROM community_website_group_ids cached
     WHERE cached.department_id=$1
       ${includeOrphaned ? "" : `AND EXISTS (
         SELECT 1 FROM church_groups group_row WHERE group_row.department_id=cached.department_id AND group_row.id=cached.group_id
       )`}
     ORDER BY cached.group_id`, [departmentId]);
  return { websiteGroups: settings, websiteGroupIds: cache.map(row => row.group_id) };
}

export async function restoreWebsiteGroups(client: PoolClient, departmentId: string, snapshot: WebsiteGroupsSnapshot) {
  const { websiteGroups: settings, websiteGroupIds } = snapshot;
  if (settings) {
    // Missing facet definitions are retained, including definitions deleted on the source.
    const incompatibleDefinitions = await client.query(`
      SELECT 1 FROM group_category_definitions WHERE id=ANY($2::uuid[]) AND department_id<>$1
      UNION ALL
      SELECT 1 FROM group_audience_definitions WHERE (id=ANY($3::uuid[]) AND (department_id<>$1 OR kind<>'target'))
        OR (id=ANY($4::uuid[]) AND (department_id<>$1 OR kind<>'age'))
      LIMIT 1`, [departmentId, settings.category_ids, settings.target_group_ids, settings.age_group_ids]);
    if (incompatibleDefinitions.rowCount) throw new Error("The Website Groups snapshot references incompatible filter definitions.");
  }
  if (websiteGroupIds.length) {
    const groups = await client.query(`
      SELECT id FROM church_groups WHERE department_id=$1 AND id=ANY($2::uuid[])`, [departmentId, websiteGroupIds]);
    if (groups.rowCount !== websiteGroupIds.length) throw new Error("The Website Groups snapshot references groups outside the restored location.");
  }
  await client.query("DELETE FROM community_website_groups_settings WHERE department_id=$1", [departmentId]);
  if (!settings) return;
  await client.query(`
    INSERT INTO community_website_groups_settings(
      department_id,page_id,revision,title,layout,display_limit,category_ids,target_group_ids,age_group_ids,enabled,last_import_at,next_import_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
  [departmentId, settings.page_id, settings.revision, settings.title, settings.layout, settings.display_limit,
    settings.category_ids, settings.target_group_ids, settings.age_group_ids, settings.enabled, settings.last_import_at, settings.next_import_at]);
  if (websiteGroupIds.length) {
    await client.query(`
      INSERT INTO community_website_group_ids(department_id,group_id) SELECT $1,id FROM unnest($2::uuid[]) AS cached(id)`,
    [departmentId, websiteGroupIds]);
  }
}
