import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { effectivePublicationSql } from "./feed-edit-settings.js";
import { groupAudienceFollowsVisibility, signedInPostAudienceSql } from "./post-audience.js";

export const postAlertTitle = "New community post";
const postAlertBody = "You have a new Community Feed notification. Open Smart Church to review it.";
const batchSize = 100;

const duePost = `post.group_id IS NOT NULL AND post.expired_at IS NULL
  AND (post.expires_at IS NULL OR post.expires_at>statement_timestamp())
  AND ${effectivePublicationSql("post")}<=statement_timestamp()`;

const recipientJoins = `JOIN church_groups grp ON grp.department_id=post.department_id AND grp.id=post.group_id AND grp.status='active'
  JOIN department_memberships membership ON membership.department_id=post.department_id
  JOIN app_users account ON account.id=membership.user_id AND account.is_enabled AND NOT account.is_service_user
    AND NOT (account.must_change_password AND account.can_change_password)
  LEFT JOIN community_group_post_policies policy ON policy.department_id=post.department_id AND policy.group_id=post.group_id
  LEFT JOIN community_group_post_alert_preferences alert_preference ON alert_preference.department_id=post.department_id
    AND alert_preference.group_id=post.group_id AND alert_preference.user_id=account.id
  LEFT JOIN community_post_notification_preferences preference ON preference.department_id=post.department_id AND preference.user_id=account.id
  LEFT JOIN module_notification_preferences consent ON consent.department_id=post.department_id AND consent.user_id=account.id`;

const activeGroupMember = `EXISTS (
  SELECT 1 FROM group_members member
  JOIN contacts person ON person.id=member.contact_id AND person.department_id=post.department_id AND person.archived_at IS NULL
  WHERE member.group_id=post.group_id AND member.contact_id=membership.contact_id AND member.status='active'
)`;
const followsGroup = `EXISTS (
  SELECT 1 FROM community_post_subscriptions subscription
  WHERE subscription.department_id=post.department_id AND subscription.group_id=post.group_id AND subscription.user_id=account.id
)`;

const recipientEligible = `account.id<>post.author_user_id
  AND ${signedInPostAudienceSql("post", "account.id", "membership.role='site_admin'")}
  AND NOT EXISTS (SELECT 1 FROM community_post_hidden hidden WHERE hidden.post_id=post.id AND hidden.user_id=account.id)
  AND CASE alert_preference.override
    WHEN 'mute' THEN FALSE
    WHEN 'notify' THEN TRUE
    ELSE CASE policy.post_alert_default
      WHEN 'none' THEN FALSE
      WHEN 'members' THEN ${activeGroupMember}
      WHEN 'audience' THEN TRUE
      ELSE CASE WHEN post.visibility='members' THEN ${activeGroupMember}
        WHEN ${groupAudienceFollowsVisibility("post")} THEN ${followsGroup} ELSE FALSE END
    END
  END`;
const inboxAllowed = "COALESCE(preference.notify_posts,TRUE)";
const emailAllowed = `COALESCE(preference.notify_email_posts,TRUE) AND COALESCE(consent.email_notifications_enabled,FALSE)
  AND NULLIF(btrim(account.email),'') IS NOT NULL`;

// The caller holds the site's write fence in the publication transaction.
export async function queuePostAlerts(client: PoolClient, departmentId: string, postId: string) {
  const processed = await client.query(`
    WITH ready AS MATERIALIZED (
      SELECT post.id,post.department_id,post.group_id,post.author_user_id,post.visibility
        FROM community_posts post WHERE post.department_id=$1 AND post.id=$2
          AND post.post_alerts_processed_at IS NULL AND ${duePost}
        FOR UPDATE OF post SKIP LOCKED
    ), recipients AS (
      SELECT post.id AS post_id,post.department_id,post.author_user_id,account.id AS user_id,
             ${inboxAllowed} AS in_app_enabled,(${emailAllowed}) AS email_enabled
        FROM ready post ${recipientJoins}
       WHERE ${recipientEligible}
    ), created AS (
      INSERT INTO community_post_notifications(id,department_id,post_id,recipient_user_id,actor_user_id,kind,in_app_enabled,email_enabled)
        SELECT gen_random_uuid(),department_id,post_id,user_id,author_user_id,'post',in_app_enabled,email_enabled
          FROM recipients WHERE in_app_enabled OR email_enabled
        ON CONFLICT DO NOTHING
        RETURNING id,department_id,recipient_user_id,in_app_enabled,email_enabled
    ), mirrored AS (
      INSERT INTO module_notifications(id,department_id,recipient_user_id,kind,title,body,in_app_enabled,email_enabled)
        SELECT id,department_id,recipient_user_id,'community_feed',$3,$4,in_app_enabled,email_enabled FROM created
        ON CONFLICT (id) DO NOTHING
    )
    UPDATE community_posts post SET post_alerts_processed_at=clock_timestamp()
      FROM ready WHERE post.department_id=ready.department_id AND post.id=ready.id`,
  [departmentId, postId, postAlertTitle, postAlertBody]);
  return Boolean(processed.rowCount);
}

type WorkerContext = Pick<ModuleServerContext, "pool" | "lockDepartmentForWrite">;
type WorkerCallbacks = {
  onProcessed?: (departmentId: string) => void;
  onError?: (error: unknown, postId: string) => void;
};
type DueAlert = { id: string; department_id: string; publication: string };

export async function runDuePostAlerts(context: WorkerContext, callbacks: WorkerCallbacks = {}) {
  const { pool } = context;
  if (!pool) return;
  const cursor: { last?: DueAlert } = {};
  while (true) {
    const { rows }: { rows: DueAlert[] } = await pool.query<DueAlert>(`
      SELECT post.id,post.department_id,${effectivePublicationSql("post")}::text AS publication
        FROM community_posts post WHERE post.post_alerts_processed_at IS NULL AND ${duePost}
          AND ($1::timestamptz IS NULL OR (${effectivePublicationSql("post")},post.id)>($1::timestamptz,$2::uuid))
        ORDER BY ${effectivePublicationSql("post")},post.id LIMIT $3`,
    [cursor.last?.publication ?? null, cursor.last?.id ?? null, batchSize]);
    for (const candidate of rows) {
      cursor.last = candidate;
      const client = await pool.connect();
      let processed = false;
      try {
        await client.query("BEGIN");
        if (!await context.lockDepartmentForWrite(client, candidate.department_id)) {
          await client.query("ROLLBACK");
          continue;
        }
        processed = await queuePostAlerts(client, candidate.department_id, candidate.id);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        callbacks.onError?.(error, candidate.id);
        continue;
      } finally {
        client.release();
      }
      if (processed) callbacks.onProcessed?.(candidate.department_id);
    }
    if (rows.length < batchSize) return;
  }
}

export async function canDeliverPostAlertEmail(client: PoolClient, notificationId: string, departmentId: string, userId: string) {
  const { rows: [storage] } = await client.query<{ present: boolean }>(
    "SELECT to_regclass('public.community_group_post_alert_preferences') IS NOT NULL AS present",
  );
  if (!storage?.present) return false;
  const allowed = await client.query(`
    SELECT 1 FROM community_post_notifications alert
      JOIN community_posts post ON post.department_id=alert.department_id AND post.id=alert.post_id
      ${recipientJoins}
     WHERE alert.id=$1 AND alert.department_id=$2 AND alert.recipient_user_id=$3
       AND alert.kind='post' AND alert.email_enabled AND account.id=alert.recipient_user_id
       AND ${duePost} AND ${recipientEligible} AND ${emailAllowed}`,
  [notificationId, departmentId, userId]);
  return Boolean(allowed.rowCount);
}
