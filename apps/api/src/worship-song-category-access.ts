import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";

type Database = Pick<Pool, "query">;
type Actor = { departmentId: string; userId: string };
type SongActor = Actor & { songId: string };
export type WorshipSongCategoryPermission = "view" | "edit";
export type WorshipSongCategoryGrant = { subject: "member" | "group"; subjectId: string; permission: WorshipSongCategoryPermission };
export type WorshipSongCategory = { id: string; name: string; canEdit: boolean };

const maxCategoriesPerSong = 30;
const uuidPattern = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const membershipTables = `department_memberships membership
  JOIN app_users account ON account.id=membership.user_id AND account.is_enabled`;
const isManager = "(membership.role='site_admin' OR 'events_manage'=ANY(membership.permissions))";
// The community module adds group lifecycle status. Core-only installations treat their groups as active.
const activeGroup = "(COALESCE(to_jsonb(group_row)->>'status','active')='active')";

function categoryGrantSql(categoryId: string, permission: WorshipSongCategoryPermission) {
  const required = permission === "edit" ? "AND grant_row.permission='edit'" : "";
  return `(EXISTS (
    SELECT 1 FROM worship_song_category_member_grants grant_row
     WHERE grant_row.department_id=membership.department_id
       AND grant_row.category_id=${categoryId} AND grant_row.user_id=membership.user_id ${required}
  ) OR EXISTS (
    SELECT 1 FROM worship_song_category_group_grants grant_row
    JOIN church_groups group_row ON group_row.department_id=grant_row.department_id
      AND group_row.id=grant_row.group_id AND ${activeGroup}
    JOIN group_members member ON member.group_id=group_row.id AND member.status='active'
    JOIN contacts person ON person.id=member.contact_id AND person.department_id=group_row.department_id
      AND person.archived_at IS NULL
     WHERE grant_row.department_id=membership.department_id
       AND grant_row.category_id=${categoryId} AND member.contact_id=membership.contact_id ${required}
  ))`;
}

function hasCategoryGrant(categoryId: string, permission: WorshipSongCategoryPermission) {
  return `(membership.role='site_admin' OR ${categoryGrantSql(categoryId, permission)})`;
}

/** SQL identifiers and expressions here come from the caller's query, with request values bound as parameters. */
export function worshipSongCategoryAccessSql(
  songAlias: string, siteSql: string, actorSql: string, permission: WorshipSongCategoryPermission,
) {
  return `(${songAlias}.department_id=${siteSql} AND EXISTS (
    SELECT 1 FROM ${membershipTables}
     WHERE membership.department_id=${siteSql} AND membership.user_id=${actorSql}
       ${permission === "edit" ? `AND ${isManager}` : ""}
       AND (membership.role='site_admin'
         OR NOT EXISTS (
           SELECT 1 FROM worship_song_category_settings settings
            WHERE settings.department_id=membership.department_id AND settings.enabled
         )
         OR NOT EXISTS (
           SELECT 1 FROM worship_song_category_assignments assignment
            WHERE assignment.department_id=membership.department_id AND assignment.song_id=${songAlias}.id
              AND NOT ${categoryGrantSql("assignment.category_id", permission)}
         ))
  ))`;
}

export function worshipSongCategoryIdsSql(songAlias: string) {
  return `ARRAY(
    SELECT assignment.category_id FROM worship_song_category_assignments assignment
     WHERE assignment.department_id=${songAlias}.department_id AND assignment.song_id=${songAlias}.id
     ORDER BY assignment.category_id
  )`;
}

export async function listWorshipSongCategories(db: Database, { departmentId, userId }: Actor) {
  const { rows } = await db.query<WorshipSongCategory>(`
    SELECT category.id,category.name,${isManager} AND ${hasCategoryGrant("category.id", "edit")} AS "canEdit"
      FROM worship_song_categories category
      JOIN ${membershipTables} ON membership.department_id=category.department_id AND membership.user_id=$2
     WHERE category.department_id=$1 AND ${hasCategoryGrant("category.id", "view")}
     ORDER BY lower(category.name),category.id`, [departmentId, userId]);
  return rows;
}

export async function worshipSongCategoryAccessEnabled(db: Database, departmentId: string) {
  const { rows } = await db.query<{ enabled: boolean }>(
    "SELECT enabled FROM worship_song_category_settings WHERE department_id=$1", [departmentId],
  );
  return rows[0]?.enabled ?? false;
}

// Take this transaction lock before a song row lock. Missing settings keep legacy access.
export async function lockWorshipSongCategorySettings(client: PoolClient, departmentId: string, policyUpdate = false) {
  const lock = policyUpdate ? "pg_advisory_xact_lock" : "pg_advisory_xact_lock_shared";
  await client.query(`SELECT ${lock}(hashtextextended('worship-song-category:' || $1::uuid::text,0))`, [departmentId]);
}

async function lockCategoryAdministrator(client: PoolClient, { departmentId, userId }: Actor) {
  const { rowCount } = await client.query(
    `SELECT 1 FROM ${membershipTables} WHERE membership.department_id=$1 AND membership.user_id=$2
       AND membership.role='site_admin' FOR SHARE OF membership,account`,
    [departmentId, userId],
  );
  return Boolean(rowCount);
}

export async function setWorshipSongCategoryAccessEnabled(client: PoolClient, actor: Actor, enabled: boolean) {
  await lockWorshipSongCategorySettings(client, actor.departmentId, true);
  if (!await lockCategoryAdministrator(client, actor)) return "forbidden";
  await client.query(`INSERT INTO worship_song_category_settings(department_id,enabled) VALUES($1,$2)
    ON CONFLICT (department_id) DO UPDATE SET enabled=excluded.enabled`, [actor.departmentId, enabled]);
  return "saved";
}

export async function saveWorshipSongCategory(client: PoolClient, actor: Actor, input: { id?: string; name: string }) {
  const name = input.name.trim();
  if (!name || name.length > 80 || (input.id !== undefined && !uuidPattern.test(input.id))) {
    return { status: "invalid" } as const;
  }
  await lockWorshipSongCategorySettings(client, actor.departmentId, true);
  if (!await lockCategoryAdministrator(client, actor)) return { status: "forbidden" } as const;
  const { rowCount } = await client.query(
    "SELECT 1 FROM worship_song_categories WHERE department_id=$1 AND lower(name)=lower($2) AND id IS DISTINCT FROM $3::uuid",
    [actor.departmentId, name, input.id ?? null],
  );
  if (rowCount) return { status: "duplicate" } as const;
  const id = input.id ?? randomUUID();
  const { rows } = await client.query<WorshipSongCategory>(input.id
    ? `UPDATE worship_song_categories SET name=$3 WHERE department_id=$1 AND id=$2 RETURNING id,name,true AS "canEdit"`
    : `INSERT INTO worship_song_categories(department_id,id,name) VALUES($1,$2,$3) RETURNING id,name,true AS "canEdit"`,
  [actor.departmentId, id, name]);
  return rows[0] ? { status: "saved", category: rows[0] } as const : { status: "missing" } as const;
}

export async function deleteWorshipSongCategory(client: PoolClient, actor: Actor, categoryId: string) {
  if (!uuidPattern.test(categoryId)) return "invalid";
  await lockWorshipSongCategorySettings(client, actor.departmentId, true);
  if (!await lockCategoryAdministrator(client, actor)) return "forbidden";
  const values = [actor.departmentId, categoryId];
  const { rowCount } = await client.query(
    "SELECT 1 FROM worship_song_category_assignments WHERE department_id=$1 AND category_id=$2 LIMIT 1", values,
  );
  if (rowCount) return "in-use";
  const deleted = await client.query("DELETE FROM worship_song_categories WHERE department_id=$1 AND id=$2", values);
  return deleted.rowCount ? "deleted" : "missing";
}

export async function listWorshipSongCategoryGrants(db: Database, actor: Actor, categoryId: string) {
  if (!uuidPattern.test(categoryId)) return { status: "invalid" } as const;
  const { rows: [result] } = await db.query<{ allowed: boolean; found: boolean; grants: WorshipSongCategoryGrant[] }>(`
    WITH administrator AS (
      SELECT 1 FROM ${membershipTables} WHERE membership.department_id=$1 AND membership.user_id=$3 AND membership.role='site_admin'
    ), selected AS (
      SELECT 1 FROM worship_song_categories WHERE department_id=$1 AND id=$2 AND EXISTS (SELECT 1 FROM administrator)
    ), grants AS (
      SELECT 'member' AS subject,user_id AS "subjectId",permission FROM worship_song_category_member_grants
       WHERE department_id=$1 AND category_id=$2 AND EXISTS (SELECT 1 FROM selected)
      UNION ALL
      SELECT 'group' AS subject,group_id AS "subjectId",permission FROM worship_song_category_group_grants
       WHERE department_id=$1 AND category_id=$2 AND EXISTS (SELECT 1 FROM selected)
    )
    SELECT EXISTS (SELECT 1 FROM administrator) AS allowed, EXISTS (SELECT 1 FROM selected) AS found,
      COALESCE((SELECT jsonb_agg(grants ORDER BY subject,"subjectId") FROM grants),'[]'::jsonb) AS grants`,
  [actor.departmentId, categoryId, actor.userId]);
  if (!result.allowed) return { status: "forbidden" } as const;
  if (!result.found) return { status: "missing" } as const;
  return { status: "found", grants: result.grants } as const;
}

export async function setWorshipSongCategoryGrant(
  client: PoolClient, actor: Actor, categoryId: string,
  { subject, subjectId, permission }: Omit<WorshipSongCategoryGrant, "permission"> & { permission: WorshipSongCategoryPermission | null },
) {
  if (!uuidPattern.test(categoryId) || !uuidPattern.test(subjectId)
    || (subject !== "member" && subject !== "group")
    || (permission !== null && permission !== "view" && permission !== "edit")) return "invalid";
  await lockWorshipSongCategorySettings(client, actor.departmentId, true);
  if (!await lockCategoryAdministrator(client, actor)) return "forbidden";
  const { rowCount } = await client.query(
    "SELECT 1 FROM worship_song_categories WHERE department_id=$1 AND id=$2", [actor.departmentId, categoryId],
  );
  if (!rowCount) return "missing";
  const table = subject === "member" ? "worship_song_category_member_grants" : "worship_song_category_group_grants";
  const column = subject === "member" ? "user_id" : "group_id";
  const values = [actor.departmentId, categoryId, subjectId];
  if (permission === null) {
    await client.query(`DELETE FROM ${table} WHERE department_id=$1 AND category_id=$2 AND ${column}=$3`, values);
    return "saved";
  }
  const subjectExists = subject === "member"
    ? `SELECT 1 FROM ${membershipTables} WHERE membership.department_id=$1 AND membership.user_id=$3 FOR KEY SHARE OF membership`
    : `SELECT 1 FROM church_groups group_row
       WHERE group_row.department_id=$1 AND group_row.id=$3 AND ${activeGroup} FOR KEY SHARE`;
  const saved = await client.query(
    `INSERT INTO ${table}(department_id,category_id,${column},permission)
      SELECT $1,$2,$3,$4 WHERE EXISTS (${subjectExists})
      ON CONFLICT (department_id,category_id,${column}) DO UPDATE SET permission=excluded.permission`, [...values, permission],
  );
  return saved.rowCount ? "saved" : "unknown-subject";
}

export async function lockWorshipSongForCategoryEdit(client: PoolClient, { departmentId, userId, songId }: SongActor) {
  await lockWorshipSongCategorySettings(client, departmentId);
  // Re-evaluate the policy in a new statement after waiting for another song update.
  const locked = await client.query("SELECT 1 FROM worship_songs WHERE department_id=$1 AND id=$2 FOR NO KEY UPDATE", [departmentId, songId]);
  if (!locked.rowCount) return false;
  const permitted = await client.query(
    `SELECT 1 FROM worship_songs song WHERE song.id=$2 AND ${worshipSongCategoryAccessSql("song", "$1", "$3", "edit")}`,
    [departmentId, songId, userId],
  );
  return Boolean(permitted.rowCount);
}

export async function setWorshipSongCategories(
  client: PoolClient, actor: SongActor & { categoryIds: readonly string[] },
) {
  if (actor.categoryIds.length > maxCategoriesPerSong || actor.categoryIds.some(id => !uuidPattern.test(id))) return "invalid";
  const categoryIds = [...new Set(actor.categoryIds.map(id => id.toLowerCase()))];
  if (!await lockWorshipSongForCategoryEdit(client, actor)) return "forbidden";
  const { departmentId, songId, userId } = actor;
  const { rows } = await client.query<{ allExist: boolean; allEditable: boolean }>(`
    WITH relevant_categories AS (
      SELECT unnest($4::uuid[]) AS id
      UNION
      SELECT category_id FROM worship_song_category_assignments WHERE department_id=$1 AND song_id=$2
    )
    SELECT NOT EXISTS (
      SELECT 1 FROM unnest($4::uuid[]) value(id)
      WHERE NOT EXISTS (SELECT 1 FROM worship_song_categories category WHERE category.department_id=$1 AND category.id=value.id)
    ) AS "allExist", NOT EXISTS (
      SELECT 1 FROM relevant_categories category
      WHERE NOT EXISTS (
        SELECT 1 FROM ${membershipTables} WHERE membership.department_id=$1 AND membership.user_id=$3
           AND ${isManager} AND ${hasCategoryGrant("category.id", "edit")}
      )
    ) AS "allEditable"`, [departmentId, songId, userId, categoryIds]);
  if (!rows[0]?.allExist) return "unknown-category";
  if (!rows[0].allEditable) return "forbidden";
  await client.query(
    "DELETE FROM worship_song_category_assignments WHERE department_id=$1 AND song_id=$2 AND NOT (category_id=ANY($3::uuid[]))",
    [departmentId, songId, categoryIds],
  );
  await client.query(
    `INSERT INTO worship_song_category_assignments(department_id,song_id,category_id)
      SELECT $1,$2,id FROM unnest($3::uuid[]) value(id) ON CONFLICT DO NOTHING`, [departmentId, songId, categoryIds],
  );
  return "saved";
}
