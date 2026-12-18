import type { PoolClient } from "pg";
import {
  hasWebsiteContentImages, inspectWebsiteContentImages, normalizeWebsiteContentImageSnapshot,
  readWebsiteContentImageSnapshot, restoreWebsiteContentImages, type WebsiteContentImageSnapshotRow,
} from "../../website-content-image.js";

type Db = Pick<PoolClient, "query">;
const table = "community_website_group_images";
const kinds = ["linked", "manual"] as const;
const canonicalUuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const invalid = "The Website Groups image snapshot contains invalid or duplicate images.";
const foreign = "A Website Groups image references an owner outside the restored location.";
export const communityWebsiteGroupImagesVersion = 25;

export type WebsiteGroupImagesSnapshot = { websiteGroupImages: WebsiteContentImageSnapshotRow[] };
type Input = { version: number; websiteGroupImages?: unknown; websiteManualGroups?: unknown; groupJoinRequests?: unknown; signupForms?: unknown };

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export function websiteGroupImagesFromSnapshot(snapshot: Input, signedSourceDepartmentId?: unknown) {
  if (snapshot.version < communityWebsiteGroupImagesVersion) {
    if (snapshot.websiteGroupImages !== undefined) throw new Error(invalid);
    return [];
  }
  const input = snapshot.websiteGroupImages;
  if (!Array.isArray(input)) throw new Error(invalid);
  if (!input.length) return [];
  const source = object(input[0])?.department_id;
  if (typeof source !== "string" || !canonicalUuid.test(source)
      || (signedSourceDepartmentId !== undefined && signedSourceDepartmentId !== source)) throw new Error(invalid);
  for (const rows of [snapshot.groupJoinRequests, snapshot.signupForms]) {
    if (Array.isArray(rows) && rows.some(row => {
      const departmentId = object(row)?.department_id;
      return typeof departmentId === "string" && departmentId !== source;
    })) throw new Error(invalid);
  }
  const images = normalizeWebsiteContentImageSnapshot(input, source, kinds);
  const manualIds = new Set(Array.isArray(snapshot.websiteManualGroups)
    ? snapshot.websiteManualGroups.map(group => object(group)?.id) : []);
  if (images.some(image => image.item_kind === "manual" && !manualIds.has(image.item_id))) throw new Error(foreign);
  return images;
}

async function checkOwners(db: Db, departmentId: string, rows: WebsiteContentImageSnapshotRow[]) {
  if (!rows.length) return;
  const linked = rows.filter(item => item.item_kind === "linked").map(item => item.item_id);
  const manual = rows.filter(item => item.item_kind === "manual").map(item => item.item_id);
  // Missing linked IDs are dormant editorial settings. Never restore a reference known to belong to another location.
  const { rowCount } = await db.query(`
    SELECT 1 FROM church_groups WHERE id=ANY($2::uuid[]) AND department_id<>$1
    UNION ALL SELECT 1 FROM community_website_manual_groups WHERE id=ANY($3::uuid[]) AND department_id<>$1
    LIMIT 1`, [departmentId, linked, manual]);
  if (rowCount) throw new Error(foreign);
}

export async function loadWebsiteGroupImages(db: Db, departmentId: string) {
  const rows = await readWebsiteContentImageSnapshot(db, table, departmentId);
  await checkOwners(db, departmentId, rows);
  return rows;
}

export function inspectWebsiteGroupImages(db: Db, departmentId: string) {
  return inspectWebsiteContentImages(db, table, departmentId);
}

export function hasWebsiteGroupImages(db: Db, departmentId: string) {
  return hasWebsiteContentImages(db, table, departmentId);
}

export async function protectExistingWebsiteGroupImages(db: Db, departmentId: string) {
  if (await hasWebsiteGroupImages(db, departmentId)) {
    throw new Error("The older or missing Community snapshot omits Website Group images already configured at the standby location.");
  }
}

export async function restoreWebsiteGroupImages(db: Db, departmentId: string, rows: WebsiteContentImageSnapshotRow[]) {
  await checkOwners(db, departmentId, rows);
  await restoreWebsiteContentImages(db, table, departmentId, rows);
}
