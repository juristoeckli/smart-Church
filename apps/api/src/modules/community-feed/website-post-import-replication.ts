import type { PoolClient } from "pg";

type Db = Pick<PoolClient, "query">;

export type WebsitePostImportRow = {
  department_id: string;
  publication_id: string;
  revision: number;
  group_ids: string[];
  token_hash: string | null;
};

export const feedWebsitePostImportVersion = 22;
export const websitePostImportRequiresSource = "Community Feed Website post import requires its source location in the Core site snapshot.";

const invalidSnapshot = "The Community Feed Website post import snapshot is invalid.";
const conflictingPublication = "The Website post import publication or credential already belongs to another location.";

function uuid(value: unknown): value is string {
  return typeof value === "string" && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(value);
}

export function websitePostImportFromSnapshot(input: unknown): WebsitePostImportRow | null {
  const snapshot = input as { version?: unknown; sourceDepartmentId?: unknown; websitePostImport?: unknown } | null | undefined;
  const value = snapshot?.websitePostImport;
  if (!(Number(snapshot?.version) >= feedWebsitePostImportVersion)) {
    if (value !== undefined) throw new Error(invalidSnapshot);
    return null;
  }
  if (!uuid(snapshot?.sourceDepartmentId)) throw new Error(invalidSnapshot);
  if (value === null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 5) {
    throw new Error(invalidSnapshot);
  }
  const row = value as Partial<WebsitePostImportRow>;
  if (row.department_id !== snapshot.sourceDepartmentId || !uuid(row.publication_id)
    || typeof row.revision !== "number" || !Number.isInteger(row.revision) || row.revision < 1 || row.revision > 2_147_483_647
    || !Array.isArray(row.group_ids) || row.group_ids.length > 100 || !row.group_ids.every(uuid)
    || new Set(row.group_ids).size !== row.group_ids.length
    || (row.token_hash !== null && (typeof row.token_hash !== "string" || !/^[0-9a-f]{64}$/.test(row.token_hash)))) {
    throw new Error(invalidSnapshot);
  }
  return {
    department_id: row.department_id, publication_id: row.publication_id, revision: row.revision,
    group_ids: row.group_ids, token_hash: row.token_hash,
  };
}

export function assertWebsitePostImportSnapshotDependencies(input: unknown, dependencies: ReadonlyMap<string, unknown>) {
  const settings = websitePostImportFromSnapshot(input);
  if (!settings) return;
  const core = dependencies.get("core-site") as {
    sourceDepartmentId?: unknown;
    tables?: { church_groups?: Array<{ id?: unknown; department_id?: unknown }> };
  } | null | undefined;
  if (core?.sourceDepartmentId !== settings.department_id) throw new Error(websitePostImportRequiresSource);
  const groups = Array.isArray(core.tables?.church_groups) ? core.tables.church_groups : [];
  const selected = new Set<string>(settings.group_ids);
  if (groups.some(group => typeof group?.id === "string" && selected.has(group.id) && group.department_id !== settings.department_id)) {
    throw new Error(websitePostImportRequiresSource);
  }
}

export async function loadWebsitePostImport(db: Db, departmentId: string) {
  const { rows: [row] } = await db.query<WebsitePostImportRow>(
    `SELECT department_id,publication_id,revision,group_ids,token_hash
       FROM community_website_post_import_settings WHERE department_id=$1`, [departmentId],
  );
  return row ?? null;
}

export async function hasWebsitePostImport(db: Db, departmentId: string) {
  const { rowCount } = await db.query("SELECT 1 FROM community_website_post_import_settings WHERE department_id=$1", [departmentId]);
  return Boolean(rowCount);
}

export async function protectWebsitePostImport(db: Db, departmentId: string, input: unknown) {
  const settings = websitePostImportFromSnapshot(input);
  const version = Number((input as { version?: unknown } | null | undefined)?.version);
  if (!(version >= feedWebsitePostImportVersion) && await hasWebsitePostImport(db, departmentId)) {
    throw new Error("The incoming Community Feed snapshot omits existing Website post import settings.");
  }
  if (settings) {
    const otherLocation = await db.query(
      `SELECT 1 FROM community_website_post_import_settings
        WHERE department_id<>$1 AND (publication_id=$2 OR token_hash=$3) LIMIT 1`,
      [departmentId, settings.publication_id, settings.token_hash],
    );
    if (otherLocation.rowCount) throw new Error(conflictingPublication);
  }
}

export async function restoreWebsitePostImport(db: Db, departmentId: string, settings: WebsitePostImportRow | null) {
  if (!settings) {
    await db.query("DELETE FROM community_website_post_import_settings WHERE department_id=$1", [departmentId]);
    return;
  }
  await db.query(
    `INSERT INTO community_website_post_import_settings(department_id,publication_id,revision,group_ids,token_hash)
       VALUES($1,$2,$3,$4,$5)
       ON CONFLICT (department_id) DO UPDATE SET publication_id=EXCLUDED.publication_id,revision=EXCLUDED.revision,
         group_ids=EXCLUDED.group_ids,token_hash=EXCLUDED.token_hash`,
    [departmentId, settings.publication_id, settings.revision, settings.group_ids, settings.token_hash],
  );
}
