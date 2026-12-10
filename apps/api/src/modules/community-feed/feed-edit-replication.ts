import type { PoolClient } from "pg";
import { feedPostAlertVersion } from "./post-alert-settings.js";

type Db = Pick<PoolClient, "query">;
type AuthorEditWindow = 10 | null;

export const feedEditMetadataVersion = 15;

export const feedPostsSnapshotSql = `
  SELECT post.*,
         to_char(post.published_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS published_at,
         to_char(post.edited_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS edited_at,
         to_char(post.post_alerts_processed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS post_alerts_processed_at
    FROM community_posts post WHERE post.department_id=$1 ORDER BY post.id`;

export function feedAuthorEditWindowFromSnapshot(input: unknown): AuthorEditWindow {
  const snapshot = input as { version?: unknown; authorEditWindowMinutes?: unknown } | null | undefined;
  const value = snapshot?.authorEditWindowMinutes;
  if (!snapshot || Number(snapshot.version) < feedEditMetadataVersion) {
    if (value !== undefined && value !== null) {
      throw new Error("The older Community Feed snapshot contains an unsupported author edit setting.");
    }
    return null;
  }
  if (value !== null && value !== 10) throw new Error("The Community Feed author edit setting is invalid.");
  return value;
}

function timestamp(value: unknown): value is string | null {
  if (value === null) return true;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(value)
    || value.startsWith("0000-")) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString() === value.slice(0, 23) + "Z";
}

export function feedPostsWithEditMetadata(posts: Array<Record<string, unknown>>, version: number): Array<Record<string, unknown>> {
  return posts.map(post => {
    if (!post || typeof post !== "object" || Array.isArray(post)) throw new Error("The Community Feed snapshot contains an invalid post.");
    if (version < feedEditMetadataVersion) {
      if (post.published_at != null || post.edited_at != null) {
        throw new Error("The older Community Feed snapshot contains unsupported post publication or edit times.");
      }
      return { ...post, published_at: null, edited_at: null };
    }
    if (!timestamp(post.published_at) || !timestamp(post.edited_at)) {
      throw new Error("The Community Feed post publication or edit time is invalid.");
    }
    return post;
  });
}

function legacyPostAlertTime(post: Record<string, unknown>) {
  if (!post.group_id) return null;
  const published = post.published_at ?? post.mentions_notified_at ?? (post.publish_at == null ? post.created_at : null);
  if (timestamp(published)) return published;
  const date = published instanceof Date ? published : typeof published === "string" ? new Date(published) : null;
  return date && Number.isFinite(date.getTime()) ? date.toISOString().slice(0, -1) + "000Z" : null;
}

export function feedPostsWithAlertMetadata(posts: Array<Record<string, unknown>>, version: number) {
  return posts.map(post => {
    if (version < feedPostAlertVersion) {
      if (post.post_alerts_processed_at != null) throw new Error("The older Community Feed snapshot contains unsupported post alert times.");
      return { ...post, post_alerts_processed_at: legacyPostAlertTime(post) };
    }
    if (!timestamp(post.post_alerts_processed_at) || (!post.group_id && post.post_alerts_processed_at !== null)) {
      throw new Error("The Community Feed post alert time is invalid.");
    }
    return post;
  });
}

export async function loadFeedAuthorEditWindow(db: Db, departmentId: string): Promise<AuthorEditWindow> {
  const { rows: [row] } = await db.query<{ author_edit_window_minutes: 10 }>(
    "SELECT author_edit_window_minutes FROM community_feed_edit_settings WHERE department_id=$1",
    [departmentId],
  );
  return row?.author_edit_window_minutes ?? null;
}

export async function restoreFeedAuthorEditWindow(db: Db, departmentId: string, minutes: AuthorEditWindow) {
  await db.query("DELETE FROM community_feed_edit_settings WHERE department_id=$1", [departmentId]);
  if (minutes !== null) await db.query(
    "INSERT INTO community_feed_edit_settings(department_id,author_edit_window_minutes) VALUES($1,$2)",
    [departmentId, minutes],
  );
}

export async function hasFeedEditMetadata(db: Db, departmentId: string) {
  const { rows: [row] } = await db.query<{ present: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM community_feed_edit_settings WHERE department_id=$1)
          OR EXISTS (SELECT 1 FROM community_posts WHERE department_id=$1
                      AND (published_at IS NOT NULL OR edited_at IS NOT NULL)) AS present`,
    [departmentId],
  );
  return row?.present === true;
}

export async function protectFeedEditMetadata(db: Db, departmentId: string, input: unknown) {
  const version = Number((input as { version?: unknown } | null | undefined)?.version);
  if (!(version >= feedEditMetadataVersion) && await hasFeedEditMetadata(db, departmentId)) {
    throw new Error("The incoming Community Feed snapshot omits existing author edit settings or post publication and edit times.");
  }
}
