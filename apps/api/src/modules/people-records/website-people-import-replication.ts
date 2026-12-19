import type { PoolClient } from "pg";
import { isWebsitePeopleLegacyRoleKey, type WebsitePeopleSourceApproval } from "./website-people-source.js";

type Db = Pick<PoolClient, "query">;
type Row = Record<string, unknown>;

type SettingsRow = {
  department_id: string;
  revision: number;
  approvals: WebsitePeopleSourceApproval[];
  automatic: boolean;
  last_import_at: string | null;
  next_import_at: string | null;
};
type DraftRow = { department_id: string; contact_id: string; imported_at: string };
export type WebsitePeopleImportSnapshot = { settings: SettingsRow | null; drafts: DraftRow[] };

export const websitePeoplePayloadVersion = 2;
export const websitePeopleAdapterVersion = "10";
const invalid = "The Website People import snapshot is invalid.";
const foreignReference = "A Website People import approval or draft refers to another location.";
const legacyOmission = "The incoming standby snapshot omits existing Website People import settings.";
const invalidContact = "A Website People draft refers to a missing or out-of-location Core contact.";
const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const utc = (column: string) => `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

function object(value: unknown): value is Row {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
}

function isTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || !timestamp.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 23) === value.slice(0, 23);
}

function parseApprovals(input: unknown): WebsitePeopleSourceApproval[] {
  if (!Array.isArray(input) || input.length > 100) throw new Error(invalid);
  const seen = new Set<string>();
  return input.map((item: unknown) => {
    if (!object(item) || Object.keys(item).length !== 3 || !isUuid(item.groupId)) throw new Error(invalid);
    let approval: WebsitePeopleSourceApproval;
    if (item.kind === "managed" && isUuid(item.roleId)) approval = { groupId: item.groupId, kind: "managed", roleId: item.roleId };
    else if (item.kind === "legacy" && isWebsitePeopleLegacyRoleKey(item.roleKey)) approval = { groupId: item.groupId, kind: "legacy", roleKey: item.roleKey };
    else throw new Error(invalid);

    const key = JSON.stringify(approval);
    if (seen.has(key)) throw new Error(invalid);
    seen.add(key);
    return approval;
  });
}

export function websitePeopleImportFromSnapshot(input: unknown, sourceDepartmentId: unknown): WebsitePeopleImportSnapshot {
  if (!isUuid(sourceDepartmentId) || !object(input) || Object.keys(input).length !== 2 || !Array.isArray(input.drafts)) throw new Error(invalid);
  const { settings: raw, drafts } = input;
  if (raw === null) {
    if (drafts.length) throw new Error(invalid);
    return { settings: null, drafts: [] };
  }

  if (!object(raw) || Object.keys(raw).length !== 6 || raw.department_id !== sourceDepartmentId
    || typeof raw.revision !== "number" || !Number.isInteger(raw.revision) || raw.revision < 1 || raw.revision > 2_147_483_647
    || typeof raw.automatic !== "boolean" || (raw.last_import_at !== null && !isTimestamp(raw.last_import_at))
    || (raw.next_import_at !== null && !isTimestamp(raw.next_import_at))
    || raw.automatic !== (raw.next_import_at !== null) || (drafts.length && raw.last_import_at === null)) throw new Error(invalid);

  const settings: SettingsRow = {
    department_id: sourceDepartmentId, revision: raw.revision, approvals: parseApprovals(raw.approvals), automatic: raw.automatic,
    last_import_at: raw.last_import_at, next_import_at: raw.next_import_at,
  };
  const seen = new Set<string>();
  const cache = drafts.map((item: unknown): DraftRow => {
    if (!object(item) || Object.keys(item).length !== 3 || item.department_id !== sourceDepartmentId
      || !isUuid(item.contact_id) || !isTimestamp(item.imported_at) || seen.has(item.contact_id)) throw new Error(invalid);
    seen.add(item.contact_id);
    return { department_id: sourceDepartmentId, contact_id: item.contact_id, imported_at: item.imported_at };
  });
  return { settings, drafts: cache };
}

function approvalIds(settings: SettingsRow) {
  return {
    groupIds: [...new Set(settings.approvals.map(approval => approval.groupId))],
    roleIds: [...new Set(settings.approvals.flatMap(approval => approval.kind === "managed" ? [approval.roleId] : []))],
  };
}

export function assertWebsitePeopleImportDependencies(
  { settings, drafts }: WebsitePeopleImportSnapshot, sourceDepartmentId: string, core: Row, community: unknown,
) {
  if (core.sourceDepartmentId !== sourceDepartmentId || !object(core.tables)) throw new Error(foreignReference);
  if (!settings) return;
  const { groupIds, roleIds } = approvalIds(settings);
  const scopedIds = new Set(groupIds);
  const matchingGroups = Array.isArray(core.tables.church_groups) ? core.tables.church_groups : [];
  if (matchingGroups.some(row => object(row) && isUuid(row.id) && scopedIds.has(row.id) && row.department_id !== sourceDepartmentId)) {
    throw new Error(foreignReference);
  }
  const roleRows = object(community) && Array.isArray(community.groupTypeRoleDefinitions) ? community.groupTypeRoleDefinitions : [];
  const scopedRoles = new Set(roleIds);
  if (roleRows.some(row => object(row) && isUuid(row.id) && scopedRoles.has(row.id)
    && Object.hasOwn(row, "department_id") && row.department_id !== sourceDepartmentId)) throw new Error(foreignReference);

  const contacts = Array.isArray(core.tables.contacts) ? core.tables.contacts : [];
  const draftIds = new Set(drafts.map(draft => draft.contact_id));
  const inside = new Set<string>();
  for (const person of contacts) {
    if (!object(person) || !isUuid(person.id) || !draftIds.has(person.id)) continue;
    if (person.department_id !== sourceDepartmentId || inside.has(person.id)) throw new Error(invalidContact);
    inside.add(person.id);
  }
  if (inside.size !== draftIds.size) throw new Error(invalidContact);
}

export async function checkWebsitePeopleImportScope(db: Db, departmentId: string, incoming: WebsitePeopleImportSnapshot) {
  if (!incoming.settings) return;
  const { groupIds, roleIds } = approvalIds(incoming.settings);
  const { rowCount } = await db.query(
    `SELECT 1 FROM church_groups WHERE id=ANY($2::uuid[]) AND department_id<>$1
      UNION ALL
      SELECT 1 FROM group_type_role_definitions WHERE id=ANY($3::uuid[]) AND department_id<>$1
      UNION ALL
      SELECT 1 FROM contacts WHERE id=ANY($4::uuid[]) AND department_id<>$1
      LIMIT 1`,
    [departmentId, groupIds, roleIds, incoming.drafts.map(draft => draft.contact_id)],
  );
  if (rowCount) throw new Error(foreignReference);
}

export async function protectWebsitePeopleImport(db: Db, departmentId: string) {
  const { rowCount } = await db.query("SELECT 1 FROM people_website_import_settings WHERE department_id=$1", [departmentId]);
  if (rowCount) throw new Error(legacyOmission);
}

export async function loadWebsitePeopleImport(db: Db, departmentId: string): Promise<WebsitePeopleImportSnapshot> {
  const { rows: [settings] } = await db.query<SettingsRow>(
    `SELECT department_id,revision,approvals,automatic,${utc("last_import_at")} AS last_import_at,
            ${utc("next_import_at")} AS next_import_at FROM people_website_import_settings WHERE department_id=$1`,
    [departmentId],
  );
  if (!settings) return { settings: null, drafts: [] };
  const { rows: drafts } = await db.query<DraftRow>(
    `SELECT department_id,contact_id,${utc("imported_at")} AS imported_at FROM people_website_import_drafts
      WHERE department_id=$1 ORDER BY contact_id`,
    [departmentId],
  );
  return { settings, drafts };
}

export async function clearWebsitePeopleImport(db: Db, departmentId: string) {
  await db.query("DELETE FROM people_website_import_settings WHERE department_id=$1", [departmentId]);
}

export async function insertWebsitePeopleImport(db: Db, departmentId: string, { settings, drafts }: WebsitePeopleImportSnapshot) {
  if (!settings) return;
  await db.query(
    `INSERT INTO people_website_import_settings(department_id,revision,approvals,automatic,last_import_at,next_import_at)
      VALUES($1,$2,$3::jsonb,$4,$5,$6)`,
    [departmentId, settings.revision, JSON.stringify(settings.approvals), settings.automatic, settings.last_import_at, settings.next_import_at],
  );
  if (!drafts.length) return;
  await db.query(
    `INSERT INTO people_website_import_drafts(department_id,contact_id,imported_at)
      SELECT $1,item.contact_id,item.imported_at
        FROM jsonb_to_recordset($2::jsonb) AS item(contact_id uuid,imported_at timestamptz)`,
    [departmentId, JSON.stringify(drafts)],
  );
}
