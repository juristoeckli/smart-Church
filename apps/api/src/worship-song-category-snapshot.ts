export const worshipSongCategorySnapshotTables = [
  "worship_song_category_settings",
  "worship_song_categories",
  "worship_song_category_assignments",
  "worship_song_category_member_grants",
  "worship_song_category_group_grants",
] as const;

type Row = Record<string, unknown>;
type SnapshotTables = Partial<Record<typeof worshipSongCategorySnapshotTables[number] | "worship_songs" | "worship_song_arrangements" | "app_users" | "department_memberships" | "church_groups", Row[]>>;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function scopedIds(rows: Row[] | undefined, departmentId: string, idColumn = "id") {
  return new Set(rows?.filter(row => row?.department_id === departmentId).map(row => row[idColumn]));
}

function validRows(rows: Row[] | undefined, departmentId: string, columns: string[], key: (row: Row) => unknown[]) {
  if (!Array.isArray(rows)) return false;
  const keys = new Set<string>();
  for (const row of rows) {
    if (!row || Object.keys(row).length !== columns.length || row.department_id !== departmentId
      || columns.some(column => !Object.hasOwn(row, column))) return false;
    const parts = key(row);
    if (parts.some(part => typeof part !== "string" || !uuid.test(part))) return false;
    const id = parts.join(":");
    if (keys.has(id)) return false;
    keys.add(id);
  }
  return true;
}

export function validWorshipSongCategorySnapshot(tables: SnapshotTables, departmentId: string) {
  if (typeof departmentId !== "string" || !uuid.test(departmentId)) return false;
  const settings = tables.worship_song_category_settings;
  if (!validRows(settings, departmentId, ["department_id", "enabled"], row => [row.department_id])
    || settings!.some(row => typeof row.enabled !== "boolean")) return false;

  const categories = tables.worship_song_categories;
  if (!validRows(categories, departmentId, ["department_id", "id", "name"], row => [row.id])
    || categories!.some(({ name }) => typeof name !== "string" || !name.trim() || [...name].length > 80)) return false;
  const categoryIds = scopedIds(categories, departmentId);
  const songIds = scopedIds(tables.worship_songs, departmentId);
  if (tables.worship_songs?.some(row => row?.department_id !== departmentId)
    || tables.worship_song_arrangements?.some(row => !row || !songIds.has(row.song_id))) return false;
  const groupIds = scopedIds(tables.church_groups, departmentId);
  const memberIds = scopedIds(tables.department_memberships, departmentId, "user_id");
  const userIds = new Set(tables.app_users?.map(row => row?.id));

  const assignments = tables.worship_song_category_assignments;
  if (!validRows(assignments, departmentId, ["department_id", "song_id", "category_id"], row => [row.song_id, row.category_id])
    || assignments!.some(row => !categoryIds.has(row.category_id) || !songIds.has(row.song_id))) return false;

  const memberGrants = tables.worship_song_category_member_grants;
  if (!validRows(memberGrants, departmentId, ["department_id", "category_id", "user_id", "permission"], row => [row.category_id, row.user_id])
    || memberGrants!.some(row => !categoryIds.has(row.category_id) || !memberIds.has(row.user_id) || !userIds.has(row.user_id)
      || (row.permission !== "view" && row.permission !== "edit"))) return false;

  const groupGrants = tables.worship_song_category_group_grants;
  return validRows(groupGrants, departmentId, ["department_id", "category_id", "group_id", "permission"], row => [row.category_id, row.group_id])
    && groupGrants!.every(row => categoryIds.has(row.category_id) && groupIds.has(row.group_id)
      && (row.permission === "view" || row.permission === "edit"));
}
