import type { PoolClient } from "pg";
import { lockWorshipSongCategorySettings, worshipSongCategoryAccessSql } from "../../worship-song-category-access.js";
import { isServerModuleEnabled } from "../module-sdk.js";

type CalendarEmailLabelInput = {
  departmentId: string;
  userId: string;
  wikiIds: readonly string[];
  songIds: readonly string[];
};
type RecipientScope = { contactId: string | null; wikiManager: boolean; wikiReady: boolean; songsReady: boolean };
type Label = { id: string; title: string };

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function exactIds(ids: readonly string[]) {
  return [...new Set(ids.filter(id => uuid.test(id)).map(id => id.toLowerCase()))];
}

async function loadWikiLabels(client: PoolClient, departmentId: string, ids: string[], scope: RecipientScope, userId: string) {
  const { rows } = await client.query<Label>(
    `SELECT page.id,page.title FROM wiki_pages page
      WHERE page.department_id=$1 AND page.id=ANY($2::uuid[]) AND page.status='active'
        AND (page.audience<>'group' OR smart_church_group_visible(page.audience_group_id,page.department_id,$5))
        AND ($3::boolean OR page.audience='location' OR (page.audience='group' AND EXISTS (
          SELECT 1 FROM church_groups audience_group
          JOIN group_members member ON member.group_id=audience_group.id AND member.status='active'
          JOIN contacts person ON person.id=member.contact_id AND person.department_id=audience_group.department_id AND person.archived_at IS NULL
          WHERE audience_group.id=page.audience_group_id AND audience_group.department_id=page.department_id
            AND COALESCE(to_jsonb(audience_group)->>'status','active')='active' AND person.id=$4
          FOR SHARE OF audience_group,member,person
        )))
      ORDER BY page.id FOR SHARE OF page`, [departmentId, ids, scope.wikiManager, scope.contactId, userId],
  );
  return rows;
}

async function loadSongLabels(client: PoolClient, departmentId: string, userId: string, ids: string[], contactId: string | null) {
  await lockWorshipSongCategorySettings(client, departmentId);
  if (contactId) {
    // Category writes share the advisory policy lock. Group membership and People changes have their own row locks.
    await client.query(
      `SELECT 1 FROM group_members member
        JOIN church_groups audience_group ON audience_group.id=member.group_id AND audience_group.department_id=$1
        JOIN contacts person ON person.id=member.contact_id AND person.department_id=$1
        WHERE person.id=$2 AND person.archived_at IS NULL AND member.status='active'
          AND COALESCE(to_jsonb(audience_group)->>'status','active')='active'
          AND EXISTS (
            SELECT 1 FROM worship_song_category_group_grants grant_row
            JOIN worship_song_category_assignments assignment
              ON assignment.department_id=grant_row.department_id AND assignment.category_id=grant_row.category_id
            WHERE grant_row.department_id=$1 AND grant_row.group_id=audience_group.id AND assignment.song_id=ANY($3::uuid[])
          )
        ORDER BY audience_group.id FOR SHARE OF member,audience_group,person`, [departmentId, contactId, ids],
    );
  }
  const { rows } = await client.query<Label>(
    `SELECT song.id,song.title FROM worship_songs song
      WHERE song.id=ANY($3::uuid[]) AND song.active
        AND ${worshipSongCategoryAccessSql("song", "$1", "$2", "view")}
      ORDER BY song.id FOR SHARE OF song`, [departmentId, userId, ids],
  );
  return rows;
}

// Use the delivery transaction so the resolved labels stay scoped to the recipient until the send completes.
export async function loadCalendarEmailWikiSongLabels(client: PoolClient, {
  departmentId, userId, wikiIds, songIds,
}: CalendarEmailLabelInput): Promise<Map<string, string>> {
  const pages = isServerModuleEnabled("wiki") ? exactIds(wikiIds) : [];
  const songs = exactIds(songIds);
  const labels = new Map<string, string>();
  if (!pages.length && !songs.length) return labels;
  const { rows: [scope] } = await client.query<RecipientScope>(
    `SELECT membership.contact_id AS "contactId",
            (membership.role='site_admin' OR COALESCE(membership.module_permissions->'wiki','[]'::jsonb) @> '["manage"]'::jsonb) AS "wikiManager",
            ($3::boolean AND 'wiki'=ANY(site.enabled_modules) AND (
              SELECT count(*)=2 FROM pg_attribute WHERE attrelid=to_regclass('public.wiki_pages')
                AND attname IN ('audience','audience_group_id') AND NOT attisdropped
            )) AS "wikiReady",
            ($4::boolean AND to_regclass('public.worship_songs') IS NOT NULL
                         AND to_regclass('public.worship_song_category_settings') IS NOT NULL) AS "songsReady"
       FROM department_memberships membership
       JOIN departments site ON site.id=membership.department_id
       JOIN app_users account ON account.id=membership.user_id AND account.is_enabled AND NOT account.is_service_user
         AND NOT (account.must_change_password AND account.can_change_password)
      WHERE membership.department_id=$1 AND membership.user_id=$2 FOR SHARE OF membership,site,account`,
    [departmentId, userId, pages.length > 0, songs.length > 0],
  );
  if (!scope) return labels;
  if (scope.wikiReady) {
    for (const { id, title } of await loadWikiLabels(client, departmentId, pages, scope, userId)) labels.set("wiki:" + id, title);
  }
  if (scope.songsReady) {
    for (const { id, title } of await loadSongLabels(client, departmentId, userId, songs, scope.contactId)) labels.set("song:" + id, title);
  }
  return labels;
}
