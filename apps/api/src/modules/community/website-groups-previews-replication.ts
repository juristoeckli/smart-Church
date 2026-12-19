import type { PoolClient } from "pg";

type Db = Pick<PoolClient, "query">;

export const communityWebsiteGroupPreviewsVersion = 22;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const invalid = "The Website Groups preview snapshot contains invalid or duplicate previews.";
const foreign = "The Website Groups preview snapshot references a group at another location.";

type Preview = {
  group_id: string; revision: number; preview_title: string | null; preview_summary: string | null; hidden: boolean;
};
export type WebsiteGroupPreviewsSnapshot = { websiteGroupPreviews: Preview[] };
type SnapshotInput = { version: number; websiteGroups?: unknown; websiteGroupPreviews?: unknown };

function isPreviewText(value: unknown, maxLength: number, multiline = false) {
  if (value === null) return true;
  return typeof value === "string" && value.length > 0 && value.trim() === value
    && [...value].length <= maxLength && !/\p{Cc}/u.test(multiline ? value.replace(/[\t\n]/g, "") : value);
}

function isPreview(value: unknown): value is Preview {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 5) return false;
  const item = value as Record<string, unknown>;
  return typeof item.group_id === "string" && uuid.test(item.group_id)
    && typeof item.revision === "number" && Number.isInteger(item.revision) && item.revision > 0 && item.revision <= 2_147_483_647
    && isPreviewText(item.preview_title, 120) && isPreviewText(item.preview_summary, 1000, true)
    && typeof item.hidden === "boolean";
}

export function websiteGroupPreviewsFromSnapshot(snapshot: SnapshotInput): Preview[] {
  if (snapshot.version < communityWebsiteGroupPreviewsVersion) {
    if (snapshot.websiteGroupPreviews !== undefined) throw new Error(invalid);
    return [];
  }
  const { websiteGroupPreviews: previews } = snapshot;
  if (!Array.isArray(previews) || previews.length > 100_000 || !previews.every(isPreview)
      || (previews.length && !snapshot.websiteGroups)
      || new Set(previews.map(item => item.group_id)).size !== previews.length) throw new Error(invalid);
  return [...previews].sort((first, second) => first.group_id.localeCompare(second.group_id));
}

async function checkGroupLocations(db: Db, departmentId: string, ids: string[]) {
  if (!ids.length) return;
  const result = await db.query(`
    SELECT 1 FROM church_groups WHERE id=ANY($2::uuid[]) AND department_id<>$1 LIMIT 1`, [departmentId, ids]);
  if (result.rowCount) throw new Error(foreign);
}

export async function loadWebsiteGroupPreviews(db: Db, departmentId: string) {
  const { rows } = await db.query<Preview>(`
    SELECT group_id,revision,preview_title,preview_summary,hidden FROM community_website_group_previews
      WHERE department_id=$1 ORDER BY group_id`, [departmentId]);
  await checkGroupLocations(db, departmentId, rows.map(item => item.group_id));
  return rows;
}

export async function protectExistingWebsiteGroupPreviews(db: Db, departmentId: string) {
  const result = await db.query("SELECT 1 FROM community_website_group_previews WHERE department_id=$1 LIMIT 1", [departmentId]);
  if (result.rowCount) throw new Error("The older or missing Community snapshot omits Website Groups previews already configured at the standby location.");
}

export async function restoreWebsiteGroupPreviews(client: PoolClient, departmentId: string, previews: Preview[]) {
  // Source IDs that no longer exist belong to the private editorial settings of this snapshot's location.
  await checkGroupLocations(client, departmentId, previews.map(item => item.group_id));
  await client.query("DELETE FROM community_website_group_previews WHERE department_id=$1", [departmentId]);
  if (!previews.length) return;
  await client.query(`
    INSERT INTO community_website_group_previews(department_id,group_id,revision,preview_title,preview_summary,hidden)
      SELECT $1,group_id,revision,preview_title,preview_summary,hidden
        FROM jsonb_to_recordset($2::jsonb) AS preview(group_id uuid,revision integer,preview_title text,preview_summary text,hidden boolean)`,
  [departmentId, JSON.stringify(previews)]);
}
