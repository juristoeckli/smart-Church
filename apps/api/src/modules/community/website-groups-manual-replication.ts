import type { PoolClient } from "pg";

type Db = Pick<PoolClient, "query">;

export const communityWebsiteManualGroupsVersion = 23;
const invalid = "The standalone Website Groups snapshot contains invalid or duplicate entries.";
const incompatibleReferences = "The standalone Website Groups snapshot references groups or definitions outside the restored location.";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const time = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;
const timestamp = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{6}Z$/;

type ManualGroup = {
  id: string; revision: number; title: string; summary: string; weekday: number | null; start_time: string | null;
  meeting_name: string | null; meeting_address: string | null; category_id: string | null; target_group_id: string | null;
  age_group_ids: string[]; signup_group_id: string | null; published_at: string | null;
};
export type WebsiteManualGroupsSnapshot = { websiteManualGroups: ManualGroup[] };
type SnapshotInput = { version: number; websiteGroups?: unknown; websiteManualGroups?: unknown };

function plainText(value: unknown, minLength: number, maxLength: number, multiline = false) {
  if (typeof value !== "string" || value.trim() !== value || [...value].length < minLength || [...value].length > maxLength) return false;
  return !/\p{Cc}/u.test(multiline ? value.replace(/[\t\n]/g, "") : value);
}

function optionalId(value: unknown) {
  return value === null || (typeof value === "string" && uuid.test(value));
}

function validTimestamp(value: unknown) {
  if (value === null) return true;
  if (typeof value !== "string" || !timestamp.test(value) || value.startsWith("0000")) return false;
  const milliseconds = value.slice(0, 23) + "Z";
  const parsed = new Date(milliseconds);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === milliseconds;
}

function isManualGroup(value: unknown): value is ManualGroup {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 13) return false;
  const item = value as Record<string, unknown>;
  return typeof item.id === "string" && uuid.test(item.id)
    && typeof item.revision === "number" && Number.isInteger(item.revision) && item.revision > 0 && item.revision <= 2_147_483_647
    && plainText(item.title, 1, 120) && plainText(item.summary, 0, 1000, true)
    && (item.weekday === null || (typeof item.weekday === "number" && Number.isInteger(item.weekday) && item.weekday >= 1 && item.weekday <= 7))
    && (item.start_time === null || (typeof item.start_time === "string" && time.test(item.start_time)))
    && (item.meeting_name === null || plainText(item.meeting_name, 1, 120))
    && (item.meeting_address === null || plainText(item.meeting_address, 1, 500, true))
    && optionalId(item.category_id) && optionalId(item.target_group_id)
    && Array.isArray(item.age_group_ids) && item.age_group_ids.length <= 100 && new Set(item.age_group_ids).size === item.age_group_ids.length
    && item.age_group_ids.every(id => typeof id === "string" && uuid.test(id))
    && optionalId(item.signup_group_id) && validTimestamp(item.published_at);
}

export function websiteManualGroupsFromSnapshot(snapshot: SnapshotInput): ManualGroup[] {
  if (snapshot.version < communityWebsiteManualGroupsVersion) {
    if (snapshot.websiteManualGroups !== undefined) throw new Error(invalid);
    return [];
  }
  const { websiteManualGroups: groups } = snapshot;
  if (!Array.isArray(groups) || groups.length > 100_000 || !groups.every(isManualGroup)
      || (groups.length && !snapshot.websiteGroups)
      || new Set(groups.map(group => group.id)).size !== groups.length) throw new Error(invalid);
  return [...groups].sort((first, second) => first.id.localeCompare(second.id));
}

function referenceIds(groups: ManualGroup[], field: "category_id" | "target_group_id" | "signup_group_id") {
  return [...new Set(groups.flatMap(group => group[field] ?? []))];
}

async function checkReferenceLocations(db: Db, departmentId: string, groups: ManualGroup[]) {
  if (!groups.length) return;
  // Unavailable local references are retained for the editor. A reference known to belong elsewhere is incompatible.
  const result = await db.query(`
    SELECT 1 FROM group_category_definitions WHERE id=ANY($2::uuid[]) AND department_id<>$1
    UNION ALL SELECT 1 FROM group_audience_definitions
     WHERE (id=ANY($3::uuid[]) AND (department_id<>$1 OR kind<>'target'))
       OR (id=ANY($4::uuid[]) AND (department_id<>$1 OR kind<>'age'))
    UNION ALL SELECT 1 FROM church_groups WHERE id=ANY($5::uuid[]) AND department_id<>$1
    LIMIT 1`, [departmentId, referenceIds(groups, "category_id"), referenceIds(groups, "target_group_id"),
    [...new Set(groups.flatMap(group => group.age_group_ids))], referenceIds(groups, "signup_group_id")]);
  if (result.rowCount) throw new Error(incompatibleReferences);
}

export async function loadWebsiteManualGroups(db: Db, departmentId: string) {
  const { rows } = await db.query<ManualGroup>(`
    SELECT id,revision,title,summary,weekday,left(start_time::text,5) AS start_time,meeting_name,meeting_address,
           category_id,target_group_id,age_group_ids,signup_group_id,
           to_char(published_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS published_at
      FROM community_website_manual_groups WHERE department_id=$1 ORDER BY id`, [departmentId]);
  await checkReferenceLocations(db, departmentId, rows);
  return rows;
}

export async function protectExistingWebsiteManualGroups(db: Db, departmentId: string) {
  const result = await db.query("SELECT 1 FROM community_website_manual_groups WHERE department_id=$1 LIMIT 1", [departmentId]);
  if (result.rowCount) throw new Error("The older or missing Community snapshot omits standalone Website Groups already configured at the standby location.");
}

export async function restoreWebsiteManualGroups(client: PoolClient, departmentId: string, groups: ManualGroup[]) {
  await checkReferenceLocations(client, departmentId, groups);
  await client.query("DELETE FROM community_website_manual_groups WHERE department_id=$1", [departmentId]);
  if (!groups.length) return;
  await client.query(`
    INSERT INTO community_website_manual_groups(department_id,id,revision,title,summary,weekday,start_time,meeting_name,
      meeting_address,category_id,target_group_id,age_group_ids,signup_group_id,published_at)
    SELECT $1,id,revision,title,summary,weekday,start_time,meeting_name,meeting_address,category_id,target_group_id,age_group_ids,signup_group_id,published_at
      FROM jsonb_to_recordset($2::jsonb) AS entry(id uuid,revision integer,title text,summary text,weekday integer,start_time time without time zone,
        meeting_name text,meeting_address text,category_id uuid,target_group_id uuid,age_group_ids uuid[],signup_group_id uuid,published_at timestamptz)`, [departmentId, JSON.stringify(groups)]);
}
