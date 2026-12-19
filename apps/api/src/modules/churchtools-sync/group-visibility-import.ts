import type { PoolClient } from "pg";
import { groupSourceGuid, groupSourceId } from "./group-structure.js";

type Db = Pick<PoolClient, "query">;
type Visibility = "public" | "internal" | "restricted" | "hidden";
type Lifecycle = "active" | "draft" | "ended" | "archived";
type PublicProjection = { name: string; description: string };
type Observation = {
  sourceId: string;
  guid: string;
  visibility: Visibility | null;
  lifecycle: Lifecycle | null;
  publicProjection?: PublicProjection | null;
};
type Receipt = {
  instance_url: string;
  source_group_id: string;
  source_group_guid: string;
  source_visibility: Visibility | null;
  source_lifecycle: Lifecycle | null;
  public_name: string | null;
  public_description: string | null;
};

export function normalizeChurchToolsInstanceUrl(value: string) {
  let url: URL;
  try { url = new URL(value.trim()); } catch { throw new Error("Enter a valid ChurchTools URL."); }
  if (url.protocol !== "https:" || url.username || url.password
    || (url.hostname !== "church.tools" && !url.hostname.endsWith(".church.tools"))) {
    throw new Error("Use a secure ChurchTools cloud URL, such as https://my-church.church.tools.");
  }
  url.pathname = url.pathname.replace(/\/+$/, "");
  url.search = "";
  url.hash = "";
  return url.toString().replace(/\/$/, "");
}

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export function readChurchToolsGroupStatuses(payload: unknown) {
  const rows = object(object(payload)?.data)?.groupStatuses;
  const statuses = new Map<string, Lifecycle>();
  if (!Array.isArray(rows)) return statuses;
  const seen = new Set<string>();
  for (const entry of rows) {
    const row = object(entry);
    const id = groupSourceId(row?.id);
    if (!id) continue;
    if (seen.has(id)) {
      statuses.delete(id);
      continue;
    }
    seen.add(id);
    switch (row?.name) {
      case "active": statuses.set(id, "active"); break;
      case "pending": statuses.set(id, "draft"); break;
      case "finished": statuses.set(id, "ended"); break;
      case "archived": statuses.set(id, "archived"); break;
    }
  }
  return statuses;
}

export function readChurchToolsGroupVisibility(payload: unknown, statuses: ReadonlyMap<string, Lifecycle>): Observation | null {
  const row = object(payload);
  const sourceId = groupSourceId(row?.id);
  const guid = groupSourceGuid(row?.guid);
  if (!sourceId || !guid) return null;
  const mode = object(row?.settings)?.visibility;
  const visibility = mode === "intern" ? "internal" : mode === "public" || mode === "restricted" || mode === "hidden" ? mode : null;
  const statusId = groupSourceId(object(row?.information)?.groupStatusId);
  return { sourceId, guid, visibility, lifecycle: statusId ? statuses.get(statusId) ?? null : null };
}

export async function readChurchToolsGroupPublicProjection(instanceUrl: string, sourceId: string, statuses?: ReadonlyMap<string, Lifecycle>): Promise<PublicProjection | null | undefined> {
  try {
    const baseUrl = normalizeChurchToolsInstanceUrl(instanceUrl);
    if (baseUrl !== instanceUrl) return undefined;
    const response = await fetch(baseUrl + "/api/publicgroups/" + encodeURIComponent(sourceId), {
      credentials: "omit", redirect: "error", signal: AbortSignal.timeout(20_000), headers: { Accept: "application/json" },
    });
    if ([401, 403, 404, 410].includes(response.status)) return null;
    if (!response.ok) return undefined;
    const group = object(object(await response.json())?.data);
    if (groupSourceId(group?.id) !== sourceId) return undefined;
    if (group?.showPublicCannotViewGroup === true) return null;
    const information = object(group?.information);
    const statusId = groupSourceId(information?.groupStatusId);
    const lifecycle = statusId ? statuses?.get(statusId) : undefined;
    if (lifecycle && lifecycle !== "active") return null;
    if (group?.showPublicCannotViewGroup !== false || lifecycle !== "active" || typeof group.name !== "string") return undefined;
    const name = group.name.trim();
    if (!name || name.length > 120 || /[\p{Cc}\p{Cf}]/u.test(name)) return undefined;
    const note = information?.note;
    if (typeof note !== "string" && note !== null) return undefined;
    const description = (note ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;|&#160;/gi, " ")
      .replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim().slice(0, 1000);
    return { name, description };
  } catch {
    return undefined;
  }
}

function effectiveMode(row: Pick<Receipt, "source_visibility" | "source_lifecycle" | "public_name" | "public_description">): Visibility | null {
  if (row.source_visibility === "public") {
    return row.source_lifecycle === "active" && row.public_name !== null && row.public_description !== null ? "public" : "restricted";
  }
  if (row.source_visibility === "internal" && row.source_lifecycle && row.source_lifecycle !== "active") return "restricted";
  return row.source_visibility;
}

const receiptTable = "churchtools_migration_group_visibility";

const boundReceiptRows = `FROM ${receiptTable} source
  JOIN church_groups grp ON grp.department_id=source.department_id AND grp.id=source.group_id
  JOIN churchtools_sync_settings settings ON settings.department_id=source.department_id AND settings.instance_url=source.instance_url
  WHERE ((grp.source_system='churchtools' AND grp.source_id=source.source_group_id)
    OR (grp.source_system IS NULL AND EXISTS (
      SELECT 1 FROM churchtools_migration_links link
      JOIN churchtools_migration_group_structure structure ON structure.department_id=link.department_id
        AND structure.group_id=link.local_record_id AND structure.source_group_id=link.source_id
      WHERE link.department_id=source.department_id AND link.area='group' AND link.local_record_id=source.group_id
        AND link.source_id=source.source_group_id AND structure.instance_url=source.instance_url
        AND structure.source_group_guid=source.source_group_guid
    )))`;

async function receiptStorageIsInstalled(db: Db) {
  const { rows: [installed] } = await db.query<{ present: boolean }>(
    "SELECT to_regclass('public.churchtools_migration_group_visibility') IS NOT NULL AS present",
  );
  return installed?.present === true;
}

export async function churchToolsPublicGroupProjectionSql(db: Db) {
  if (!await receiptStorageIsInstalled(db)) {
    return "SELECT NULL::uuid AS department_id,NULL::uuid AS group_id,NULL::text AS name,NULL::text AS description WHERE false";
  }
  return `SELECT source.department_id,source.group_id,source.public_name AS name,source.public_description AS description
    ${boundReceiptRows}
    AND grp.status='active' AND grp.visibility='public' AND NOT grp.visibility_local_override
    AND source.source_visibility='public' AND source.source_lifecycle='active'
    AND source.public_name IS NOT NULL AND source.public_description IS NOT NULL`;
}

async function readBoundReceipt(db: Db, departmentId: string, groupId: string) {
  if (!await receiptStorageIsInstalled(db)) return null;
  const { rows: [receipt] } = await db.query<Receipt>(
    `SELECT source.* ${boundReceiptRows} AND source.department_id=$1 AND source.group_id=$2`, [departmentId, groupId],
  );
  return receipt ?? null;
}

export async function readChurchToolsPublicGroup(db: Db, departmentId: string, groupId: string): Promise<PublicProjection | null> {
  const projection = await churchToolsPublicGroupProjectionSql(db);
  const { rows: [group] } = await db.query<PublicProjection>(`
    SELECT name,description FROM (${projection}) verified
    WHERE verified.department_id=$1 AND verified.group_id=$2
  `, [departmentId, groupId]);
  return group ?? null;
}

export async function readChurchToolsFollowSourceVisibility(db: Db, departmentId: string, groupId: string): Promise<Visibility | null> {
  const receipt = await readBoundReceipt(db, departmentId, groupId);
  return receipt ? effectiveMode(receipt) : null;
}

export async function importChurchToolsGroupVisibility(db: Db, departmentId: string, groupId: string, instanceUrl: string, observation: Observation) {
  if (!observation.visibility && !observation.lifecycle && observation.publicProjection === undefined) return false;
  try {
    if (normalizeChurchToolsInstanceUrl(instanceUrl) !== instanceUrl) return false;
  } catch {
    return false;
  }

  const { rows: [previous] } = await db.query<Receipt>(
    `SELECT * FROM ${receiptTable} WHERE department_id=$1 AND group_id=$2 FOR UPDATE`, [departmentId, groupId],
  );
  if (previous && (previous.instance_url !== instanceUrl || previous.source_group_id !== observation.sourceId || previous.source_group_guid !== observation.guid)) return false;

  const visibility = observation.visibility ?? previous?.source_visibility ?? null;
  const lifecycle = observation.lifecycle ?? previous?.source_lifecycle ?? null;
  const retainsPublicProof = visibility === "public" && lifecycle === "active" && observation.publicProjection !== null;
  const name = retainsPublicProof ? observation.publicProjection?.name ?? previous?.public_name ?? null : null;
  const description = retainsPublicProof ? observation.publicProjection?.description ?? previous?.public_description ?? null : null;
  const saved = previous
    ? await db.query(`UPDATE ${receiptTable} SET source_visibility=$3,source_lifecycle=$4,public_name=$5,public_description=$6
        WHERE department_id=$1 AND group_id=$2 AND
          (source_visibility,source_lifecycle,public_name,public_description) IS DISTINCT FROM ($3,$4,$5,$6)`,
        [departmentId, groupId, visibility, lifecycle, name, description])
    : await db.query(`INSERT INTO ${receiptTable}
        (department_id,group_id,instance_url,source_group_id,source_group_guid,source_visibility,source_lifecycle,public_name,public_description)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING`,
      [departmentId, groupId, instanceUrl, observation.sourceId, observation.guid, visibility, lifecycle, name, description]);
  if (!saved.rowCount && !previous) return false;
  const mode = effectiveMode({ source_visibility: visibility, source_lifecycle: lifecycle, public_name: name, public_description: description });
  const updated = mode ? await db.query(`UPDATE church_groups SET visibility=$3
    WHERE department_id=$1 AND id=$2 AND NOT visibility_local_override AND visibility IS DISTINCT FROM $3`, [departmentId, groupId, mode]) : null;
  return Boolean(saved.rowCount || updated?.rowCount);
}
