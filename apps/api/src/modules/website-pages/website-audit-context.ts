import type { PoolClient } from "pg";

/** Bind an authorized transaction to the website activity log. No request data is stored. */
export async function beginWebsiteAudit(client: Pick<PoolClient, "query">, departmentId: string, actorId: string, action?: "cleared") {
  await client.query(`
    SELECT set_config('smart_church.website_audit_department',$1,true),
      set_config('smart_church.website_audit_actor',$2,true),
      set_config('smart_church.website_audit_action',$3,true)
    FROM departments WHERE id=$1::uuid AND 'website-pages'=ANY(enabled_modules)
      AND to_regclass('public.website_change_audit') IS NOT NULL`, [departmentId, actorId, action ?? ""]);
}

/** Tag-list writes atomically replace many rows. Record one authored change, not one entry per tag. */
export async function recordWebsiteNewsTagAssignment(client: Pick<PoolClient, "query">, departmentId: string, postId: string, title: string) {
  const { rows: [actor] } = await client.query<{ id: string; displayName: string }>(`
    SELECT id,display_name AS "displayName" FROM app_users
      WHERE id=nullif(current_setting('smart_church.website_audit_actor',true),'')::uuid
        AND $1=nullif(current_setting('smart_church.website_audit_department',true),'')::uuid
        AND to_regclass('public.website_change_audit') IS NOT NULL`, [departmentId]);
  if (!actor) return;
  const { rows: [publication] } = await client.query<{ live: boolean }>(`
    SELECT EXISTS (
      SELECT 1 FROM community_website_news_settings settings
      JOIN community_website_post_import_settings imports USING(department_id)
      JOIN community_website_news_posts cached ON cached.department_id=settings.department_id AND cached.publication_id=imports.publication_id
      WHERE settings.department_id=$1 AND settings.enabled AND imports.token_hash IS NOT NULL
        AND cached.post_id=$2 AND cached.group_id=ANY(settings.group_ids) AND cached.published_at<=statement_timestamp()
    ) AS live`, [departmentId, postId]);
  const label = (value: string, max: number) => Array.from(value.replace(/[\p{Cc}\p{Cs}]/gu, "").trim()).slice(0,max).join("").trim();
  await client.query(`
    INSERT INTO website_change_audit(department_id,actor_user_id,actor_name,category,action,object_id,object_kind,title,published_at_change)
      VALUES($1,$2,$3,'native','updated',$4,'news-imported',$5,$6)`,
    [departmentId, actor.id, label(actor.displayName,100) || "Administrator", postId, label(title,160) || null, publication?.live === true]);
}
