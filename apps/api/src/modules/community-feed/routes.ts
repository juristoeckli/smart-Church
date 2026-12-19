import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { DIGEST_TITLE, queueDueCommunityDigests } from "./digests.js";
import { registerPublicCommunityPost } from "./public-post.js";
import { registerPublicWebsiteFeed } from "./website-feed.js";
import { registerWebsitePostImport } from "./website-post-import.js";
import { registerWebsiteNewsSettings, runDueWebsiteNewsImports } from "./website-news.js";
import { registerPublicWebsiteNews } from "./website-news-public.js";
import { registerWebsiteNewsTags } from "./website-news-tags.js";
import { registerWebsiteNewsManual } from "./website-news-manual.js";
import { feedWebsiteNewsImageVersion, hasWebsiteNewsImages, inspectWebsiteNewsImages, loadWebsiteNewsImages, protectWebsiteNewsImages, restoreWebsiteNewsImages, websiteNewsImagesFromSnapshot } from "./website-news-image-replication.js";
import {
  feedWebsiteNewsTagVersion, loadWebsiteNewsTags, protectWebsiteNewsTags, restoreWebsiteNewsTags, websiteNewsTagsFromSnapshot,
} from "./website-news-tag-replication.js";
import {
  feedWebsiteNewsManualVersion, loadWebsiteNewsManual, protectWebsiteNewsManual, restoreWebsiteNewsManual, websiteNewsManualFromSnapshot,
} from "./website-news-manual-replication.js";
import {
  assertWebsiteNewsSnapshotDependencies, feedWebsiteNewsVersion, hasWebsiteNews, loadWebsiteNews,
  protectWebsiteNews, restoreWebsiteNews, websiteNewsFromSnapshot, websiteNewsRequiresSource,
} from "./website-news-replication.js";
import {
  assertWebsitePostImportSnapshotDependencies, feedWebsitePostImportVersion, hasWebsitePostImport,
  loadWebsitePostImport, protectWebsitePostImport, restoreWebsitePostImport, websitePostImportFromSnapshot, websitePostImportRequiresSource,
} from "./website-post-import-replication.js";
import { registerExternalFeedSource } from "./external-feed-source.js";
import { feedDiscoveryVersion, registerFeedDiscovery } from "./feed-discovery.js";
import { feedPostDateBoundsSql, feedPostDateRangeError, feedPostFilterQueryProperties, registerFeedPostFilters, type FeedPostFilters } from "./feed-post-filters.js";
import {
  assertDiscoverySnapshotDependencies, discoverySettingsFromSnapshot, feedDiscoveryRequiresSource, hasDiscoverySettings,
  loadDiscoverySettings, protectDiscoverySettings, restoreDiscoverySettings,
} from "./feed-discovery-replication.js";
import { feedExternalSubscriptionVersion, registerExternalFeedSubscriptions } from "./external-feed-subscriptions.js";
import {
  assertExternalFeedSnapshotDependencies, externalFeedRequiresCore, externalFeedSettingsFromSnapshot,
  hasExternalFeedSettings, loadExternalFeedSettings, protectExternalFeedSettings, restoreExternalFeedSettings,
} from "./external-feed-replication.js";
import { feedWebsiteEmbedVersion, registerWebsiteFeedSettings } from "./website-feed-settings.js";
import {
  assertWebsiteFeedSnapshotDependencies, hasWebsiteFeeds, loadWebsiteFeeds, protectWebsiteFeeds,
  restoreWebsiteFeeds, websiteFeedRequiresSource, websiteFeedsFromSnapshot,
} from "./website-feed-replication.js";
import { readGroupPostCapabilities, registerGroupPostPolicies } from "./group-post-policy.js";
import { effectivePublicationSql, lockPostForEditing, registerFeedEditSettings } from "./feed-edit-settings.js";
import { feedPostingInvitationVersion } from "./posting-invitation.js";
import { feedPostAlertVersion } from "./post-alert-settings.js";
import { queuePostAlerts, runDuePostAlerts } from "./post-alerts.js";
import { registerPostAlertPreferences } from "./post-alert-preferences.js";
import {
  assertPostAlertSnapshotDependencies, hasPostAlertPreferences, loadPostAlertPreferences,
  postAlertPreferencesFromSnapshot, protectPostAlertPreferences, restorePostAlertPreferences,
} from "./post-alert-replication.js";
import { worshipSongCategoryAccessSql } from "../../worship-song-category-access.js";
import {
  assertInheritedFeedSnapshotDependencies, hasInheritedFeedAudiences, inheritedFeedSnapshotBlockers,
  protectInheritedFeedSnapshot, validateInheritedFeedSnapshot,
} from "./post-audience-replication.js";
import { feedGroupAudienceVersion, groupAudienceFollowsVisibility, postAudiences, signedInPostAudienceSql, type PostAudience, type PostAudienceLimit } from "./post-audience.js";

import {
  assertFeedPostingPolicySnapshotDependencies, countFeedPostingPolicies, feedPostingPoliciesFromSnapshot,
  feedPostingPolicyDependencyBlockers, feedPostingPolicyVersion, hasFeedPostingPolicies, loadFeedPostingPolicies,
  protectFeedPostingPolicies, restoreFeedPostingPolicies,
} from "./group-post-policy-replication.js";
import {
  feedAuthorEditWindowFromSnapshot, feedEditMetadataVersion, feedPostsSnapshotSql, feedPostsWithAlertMetadata, feedPostsWithEditMetadata,
  hasFeedEditMetadata, loadFeedAuthorEditWindow, protectFeedEditMetadata, restoreFeedAuthorEditWindow,
} from "./feed-edit-replication.js";

const newsImageSnapshotLimit = 1024 * 1024 * 1024;
const newsImageSnapshotTooLarge = "Website News images exceed the supported standby snapshot limit.";

const supportedFeedSnapshots = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, feedPostingPolicyVersion, feedEditMetadataVersion,
  feedGroupAudienceVersion, feedPostingInvitationVersion, feedPostAlertVersion, feedWebsiteEmbedVersion,
  feedExternalSubscriptionVersion, feedDiscoveryVersion, feedWebsitePostImportVersion, feedWebsiteNewsVersion, feedWebsiteNewsTagVersion, feedWebsiteNewsManualVersion, feedWebsiteNewsImageVersion,
];

function canonical(value: unknown): string {
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value as Record<string, unknown>).sort().map((key) => JSON.stringify(key) + ":" + canonical((value as Record<string, unknown>)[key])).join(",") + "}";
  return JSON.stringify(value);
}

export function registerModuleRoutes(app: FastifyInstance, context: ModuleServerContext) {
  registerPublicCommunityPost(app, context);
  registerPublicWebsiteFeed(app, context);
  registerWebsiteFeedSettings(app, context);
  registerWebsitePostImport(app, context);
  registerWebsiteNewsSettings(app, context);
  registerWebsiteNewsTags(app, context);
  registerWebsiteNewsManual(app, context);
  registerPublicWebsiteNews(app, context);
  registerExternalFeedSource(app, context);
  registerExternalFeedSubscriptions(app, context);
  registerFeedDiscovery(app, context);
  registerFeedPostFilters(app, context);
  const { pool, isDatabaseReady, resolveDepartmentId, validateMutation, realtime } = context;
  let scheduledMentionTimer: ReturnType<typeof setInterval> | undefined;
  let scheduledMentionJobRunning = false;
  let scheduledPostAlertJobRunning = false;
  let scheduledExpiryJobRunning = false;
  let scheduledDigestJobRunning = false;
  let scheduledWebsiteNewsJobRunning = false;
  context.replication.register({
    schemaVersion: String(feedWebsiteNewsImageVersion),
    requiresSnapshot: async departmentId => Boolean(pool && isDatabaseReady()
      && (await hasFeedPostingPolicies(pool, departmentId) || await hasFeedEditMetadata(pool, departmentId) || await hasInheritedFeedAudiences(pool, departmentId)
        || await hasPostAlertPreferences(pool, departmentId) || await hasWebsiteFeeds(pool, departmentId) || await hasExternalFeedSettings(pool, departmentId) || await hasDiscoverySettings(pool, departmentId)
        || await hasWebsitePostImport(pool, departmentId) || await hasWebsiteNews(pool, departmentId) || await hasWebsiteNewsImages(pool, departmentId))),
    inspect: async (departmentId, replication) => {
      if (!pool || !isDatabaseReady()) return { ready: false, blockers: ["The Community Feed database is unavailable."], recordCount: 0 };
      const result = await pool.query<{ posts: string; likes: string; comments: string; commentMentions: string; lifecycleAudit: string; attachments: string; links: string; notifications: string; reports: string; preferences: string; postAlertPreferences: string; websiteFeeds: string; externalFeedSources: string; externalFeedSubscriptions: string; discoverySettings: string; websitePostImport: string; websiteNews: string }>(
        `SELECT (SELECT count(*) FROM community_posts WHERE department_id=$1)::text AS posts,
                (SELECT count(*) FROM community_post_likes WHERE post_id IN (SELECT id FROM community_posts WHERE department_id=$1))::text AS likes,
                (SELECT count(*) FROM community_post_comments WHERE post_id IN (SELECT id FROM community_posts WHERE department_id=$1))::text AS comments,
                (SELECT count(*) FROM community_comment_mentions WHERE department_id=$1)::text AS "commentMentions",
                (SELECT count(*) FROM community_post_lifecycle_audit WHERE department_id=$1)::text AS "lifecycleAudit",
                (SELECT count(*) FROM community_post_attachments WHERE department_id=$1)::text AS attachments,
                (SELECT count(*) FROM community_post_links WHERE department_id=$1)::text AS links,
                (SELECT count(*) FROM community_post_notifications WHERE department_id=$1)::text AS notifications,
                (SELECT count(*) FROM community_post_reports WHERE department_id=$1)::text AS reports,
                (SELECT count(*) FROM community_post_notification_preferences WHERE department_id=$1)::text AS preferences,
                (SELECT count(*) FROM community_group_post_alert_preferences WHERE department_id=$1)::text AS "postAlertPreferences",
                (SELECT count(*) FROM community_website_feeds WHERE department_id=$1)::text AS "websiteFeeds",
                (SELECT count(*) FROM community_feed_external_sources WHERE department_id=$1)::text AS "externalFeedSources",
                (SELECT count(*) FROM community_feed_external_subscriptions WHERE department_id=$1)::text AS "externalFeedSubscriptions",
                (SELECT count(*) FROM community_feed_discovery_settings WHERE department_id=$1)::text AS "discoverySettings",
                (SELECT count(*) FROM community_website_post_import_settings WHERE department_id=$1)::text AS "websitePostImport",
                ((SELECT count(*) FROM community_website_news_settings WHERE department_id=$1) +
                 (SELECT count(*) FROM community_website_news_posts WHERE department_id=$1) +
                 (SELECT count(*) FROM community_website_news_tags WHERE department_id=$1) +
                 (SELECT count(*) FROM community_website_news_post_tags WHERE department_id=$1) +
                 (SELECT count(*) FROM community_website_news_manual_articles WHERE department_id=$1))::text AS "websiteNews"`, [departmentId],
      );
      const policies = await loadFeedPostingPolicies(pool, departmentId);
      const newsImages = await inspectWebsiteNewsImages(pool, departmentId);
      const editWindowCount = await loadFeedAuthorEditWindow(pool, departmentId) === null ? 0 : 1;
      const externalRecords = Number(result.rows[0].externalFeedSources) + Number(result.rows[0].externalFeedSubscriptions);
      const blockers = [
        ...(newsImages.recordCount > 100_000 || newsImages.base64Bytes + newsImages.metadataBytes > newsImageSnapshotLimit ? [newsImageSnapshotTooLarge] : []),
        ...await feedPostingPolicyDependencyBlockers(pool, departmentId, policies, replication?.moduleIds),
        ...await inheritedFeedSnapshotBlockers(pool, departmentId, replication?.moduleIds),
        ...(Number(result.rows[0].websiteFeeds) && replication?.moduleIds && !replication.moduleIds.has("core-site") ? [websiteFeedRequiresSource] : []),
        ...(externalRecords && replication?.moduleIds && !replication.moduleIds.has("core-site") ? [externalFeedRequiresCore] : []),
        ...(Number(result.rows[0].discoverySettings) && replication?.moduleIds && !replication.moduleIds.has("core-site") ? [feedDiscoveryRequiresSource] : []),
        ...(Number(result.rows[0].websitePostImport) && replication?.moduleIds && !replication.moduleIds.has("core-site") ? [websitePostImportRequiresSource] : []),
        ...(Number(result.rows[0].websiteNews) && replication?.moduleIds && !replication.moduleIds.has("core-site") ? [websiteNewsRequiresSource] : []),
      ];
      return { ready: blockers.length === 0, blockers, recordCount: Number(result.rows[0].posts) + Number(result.rows[0].likes) + Number(result.rows[0].comments) + Number(result.rows[0].commentMentions) + Number(result.rows[0].lifecycleAudit) + Number(result.rows[0].attachments) + Number(result.rows[0].links) + Number(result.rows[0].notifications) + Number(result.rows[0].reports)+ Number(result.rows[0].preferences) + Number(result.rows[0].postAlertPreferences) + Number(result.rows[0].websiteFeeds) + externalRecords + Number(result.rows[0].discoverySettings) + Number(result.rows[0].websitePostImport) + Number(result.rows[0].websiteNews) + countFeedPostingPolicies(policies) + editWindowCount + newsImages.recordCount };
    },
    exportSnapshot: async (client: PoolClient, departmentId, replication) => {
      const posts = feedPostsWithAlertMetadata(
        feedPostsWithEditMetadata((await client.query(feedPostsSnapshotSql, [departmentId])).rows, feedEditMetadataVersion), feedPostAlertVersion,
      );
      const likes = await client.query("SELECT * FROM community_post_likes WHERE post_id IN (SELECT id FROM community_posts WHERE department_id=$1) ORDER BY post_id,user_id", [departmentId]);
      const comments = await client.query("SELECT * FROM community_post_comments WHERE post_id IN (SELECT id FROM community_posts WHERE department_id=$1) ORDER BY id", [departmentId]);
      const commentMentions = await client.query("SELECT * FROM community_comment_mentions WHERE department_id=$1 ORDER BY comment_id,contact_id", [departmentId]);
      const lifecycleAudit = await client.query("SELECT * FROM community_post_lifecycle_audit WHERE department_id=$1 ORDER BY created_at,id", [departmentId]);
      const attachments = await client.query("SELECT id,post_id,department_id,uploaded_by,filename,content_type,encode(content,'base64') AS data,created_at FROM community_post_attachments WHERE department_id=$1 ORDER BY id", [departmentId]);
      const links = await client.query("SELECT * FROM community_post_links WHERE department_id=$1 ORDER BY post_id,link_type,entity_id", [departmentId]);
      const notifications = await client.query("SELECT * FROM community_post_notifications WHERE department_id=$1 ORDER BY id", [departmentId]);
      const reports = await client.query("SELECT * FROM community_post_reports WHERE department_id=$1 ORDER BY id", [departmentId]);
      const preferences = await client.query("SELECT * FROM community_post_notification_preferences WHERE department_id=$1 ORDER BY user_id", [departmentId]);
      const postAlertPreferences = await loadPostAlertPreferences(client, departmentId);
      const websiteFeeds = await loadWebsiteFeeds(client, departmentId);
      const externalFeed = await loadExternalFeedSettings(client, departmentId);
      const discoverySettings = await loadDiscoverySettings(client, departmentId);
      const websitePostImport = await loadWebsitePostImport(client, departmentId);
      const websiteNews = await loadWebsiteNews(client, departmentId);
      const websiteNewsTags = await loadWebsiteNewsTags(client, departmentId);
      const websiteNewsManual = await loadWebsiteNewsManual(client, departmentId);
      const newsImageSize = await inspectWebsiteNewsImages(client, departmentId);
      if (newsImageSize.recordCount > 100_000 || newsImageSize.base64Bytes + newsImageSize.metadataBytes > newsImageSnapshotLimit) throw new Error(newsImageSnapshotTooLarge);
      const websiteNewsImages = await loadWebsiteNewsImages(client, departmentId);
      const policies = feedPostingPoliciesFromSnapshot({ version: feedWebsiteNewsTagVersion, ...await loadFeedPostingPolicies(client, departmentId) });
      const blockers = [
        ...await feedPostingPolicyDependencyBlockers(client, departmentId, policies, replication?.moduleIds),
        ...await inheritedFeedSnapshotBlockers(client, departmentId, replication?.moduleIds),
        ...(websiteFeeds.length && replication?.moduleIds && !replication.moduleIds.has("core-site") ? [websiteFeedRequiresSource] : []),
        ...(externalFeed.externalFeedSources.length + externalFeed.externalFeedSubscriptions.length
          && replication?.moduleIds && !replication.moduleIds.has("core-site") ? [externalFeedRequiresCore] : []),
        ...(discoverySettings && replication?.moduleIds && !replication.moduleIds.has("core-site") ? [feedDiscoveryRequiresSource] : []),
        ...(websitePostImport && replication?.moduleIds && !replication.moduleIds.has("core-site") ? [websitePostImportRequiresSource] : []),
        ...(websiteNews.settings && replication?.moduleIds && !replication.moduleIds.has("core-site") ? [websiteNewsRequiresSource] : []),
      ];
      if (blockers.length) throw new Error(blockers.join(" "));
      const authorEditWindowMinutes = await loadFeedAuthorEditWindow(client, departmentId);
      websiteNewsManualFromSnapshot({ version: feedWebsiteNewsManualVersion, sourceDepartmentId: departmentId, websiteNews, websiteNewsManual });
      websiteNewsImagesFromSnapshot({ version: feedWebsiteNewsImageVersion, sourceDepartmentId: departmentId, websiteNewsManual, websiteNewsImages, posts });
      return { version: feedWebsiteNewsImageVersion, sourceDepartmentId: departmentId, authorEditWindowMinutes, postAlertPreferences, websiteFeeds, ...externalFeed, discoverySettings, websitePostImport, websiteNews, websiteNewsTags, websiteNewsManual, websiteNewsImages, posts, likes: likes.rows, comments: comments.rows, commentMentions: commentMentions.rows, lifecycleAudit: lifecycleAudit.rows, attachments: attachments.rows, links: links.rows, notifications: notifications.rows, reports: reports.rows, preferences: preferences.rows, ...policies };
    },
    restoreDependencies: {
      moduleIds: ["core-site", "community"],
      validate(input, dependencies) {
        assertFeedPostingPolicySnapshotDependencies(feedPostingPoliciesFromSnapshot(input), dependencies);
        assertInheritedFeedSnapshotDependencies(input, dependencies);
        assertPostAlertSnapshotDependencies(input, dependencies);
        assertWebsiteFeedSnapshotDependencies(input, dependencies);
        assertExternalFeedSnapshotDependencies(input, dependencies);
        assertDiscoverySnapshotDependencies(input, dependencies);
        assertWebsitePostImportSnapshotDependencies(input, dependencies);
        assertWebsiteNewsSnapshotDependencies(input, dependencies);
        websiteNewsTagsFromSnapshot(input);
        websiteNewsManualFromSnapshot(input);
        websiteNewsImagesFromSnapshot(input);
      },
    },
    validateRestoreTarget: async (client, departmentId, input) => {
      await protectFeedPostingPolicies(client, departmentId, input);
      await protectFeedEditMetadata(client, departmentId, input);
      await protectInheritedFeedSnapshot(client, departmentId, input);
      await protectPostAlertPreferences(client, departmentId, input);
      await protectWebsiteFeeds(client, departmentId, input);
      await protectExternalFeedSettings(client, departmentId, input);
      await protectDiscoverySettings(client, departmentId, input);
      await protectWebsitePostImport(client, departmentId, input);
      await protectWebsiteNewsManual(client, departmentId, input);
      await protectWebsiteNewsImages(client, departmentId, input);
      await protectWebsiteNews(client, departmentId, input);
      await protectWebsiteNewsTags(client, departmentId, input);
      validateInheritedFeedSnapshot(input);
      if (input) {
        feedPostingPoliciesFromSnapshot(input);
        feedAuthorEditWindowFromSnapshot(input);
      }
    },
    restoreSnapshot: async (client: PoolClient, departmentId, input, restoreContext) => {
      if (!input || typeof input !== "object" || !supportedFeedSnapshots.includes(Number((input as { version?: unknown }).version)) || !Array.isArray((input as { posts?: unknown }).posts) || !Array.isArray((input as { likes?: unknown }).likes) || !Array.isArray((input as { comments?: unknown }).comments)) throw new Error("The Community Feed snapshot is invalid.");
      const snapshot = input as { posts: Array<Record<string, unknown>>; likes: Array<Record<string, unknown>>; comments: Array<Record<string, unknown>>; commentMentions?: Array<Record<string, unknown>>; lifecycleAudit?: Array<Record<string, unknown>>; attachments?: Array<Record<string, unknown>>; links?: Array<Record<string, unknown>>; notifications?: Array<Record<string, unknown>>; reports?: Array<Record<string, unknown>>; preferences?: Array<Record<string, unknown>> };
      const policies = feedPostingPoliciesFromSnapshot(input);
      const authorEditWindowMinutes = feedAuthorEditWindowFromSnapshot(input);
      const version = Number((input as { version?: unknown }).version);
      const posts = feedPostsWithAlertMetadata(feedPostsWithEditMetadata(snapshot.posts, version), version);
      const postAlertPreferences = postAlertPreferencesFromSnapshot(input);
      const websiteFeeds = websiteFeedsFromSnapshot(input);
      const externalFeed = externalFeedSettingsFromSnapshot(input);
      const discoverySettings = discoverySettingsFromSnapshot(input);
      const websitePostImport = websitePostImportFromSnapshot(input);
      const websiteNews = websiteNewsFromSnapshot(input);
      const websiteNewsTags = websiteNewsTagsFromSnapshot(input);
      const websiteNewsManual = websiteNewsManualFromSnapshot(input);
      const websiteNewsImages = websiteNewsImagesFromSnapshot(input);
      await protectWebsiteNewsImages(client, departmentId, input, websiteNewsImages);
      await protectWebsiteNewsManual(client, departmentId, input, websiteNewsManual);
      await protectFeedPostingPolicies(client, departmentId, input);
      await protectFeedEditMetadata(client, departmentId, input);
      await protectInheritedFeedSnapshot(client, departmentId, input);
      await protectPostAlertPreferences(client, departmentId, input);
      await protectWebsiteFeeds(client, departmentId, input);
      await protectExternalFeedSettings(client, departmentId, input);
      await protectDiscoverySettings(client, departmentId, input);
      await protectWebsitePostImport(client, departmentId, input);
      await protectWebsiteNews(client, departmentId, input);
      await protectWebsiteNewsTags(client, departmentId, input);
      validateInheritedFeedSnapshot(input);
      await restoreFeedPostingPolicies(client, departmentId, policies);
      await restoreFeedAuthorEditWindow(client, departmentId, authorEditWindowMinutes);
      await restorePostAlertPreferences(client, departmentId, postAlertPreferences, restoreContext.userIdMap);
      await restoreWebsiteFeeds(client, departmentId, websiteFeeds);
      await restoreExternalFeedSettings(client, departmentId, externalFeed, restoreContext.userIdMap);
      await restoreDiscoverySettings(client, departmentId, discoverySettings);
      await restoreWebsitePostImport(client, departmentId, websitePostImport);
      await restoreWebsiteNews(client, departmentId, websiteNews);
      await restoreWebsiteNewsTags(client, departmentId, websiteNewsTags);
      await restoreWebsiteNewsManual(client, departmentId, websiteNewsManual);
      await client.query("DELETE FROM community_post_reports WHERE department_id=$1", [departmentId]);
      await client.query("DELETE FROM community_post_notification_preferences WHERE department_id=$1", [departmentId]);
      await client.query("DELETE FROM community_post_notifications WHERE department_id=$1", [departmentId]);
      await client.query("DELETE FROM community_post_likes WHERE post_id IN (SELECT id FROM community_posts WHERE department_id=$1)", [departmentId]);
      await client.query("DELETE FROM community_post_comments WHERE post_id IN (SELECT id FROM community_posts WHERE department_id=$1)", [departmentId]);
      await client.query("DELETE FROM community_post_attachments WHERE department_id=$1", [departmentId]);
      await client.query("DELETE FROM community_post_links WHERE department_id=$1", [departmentId]);
      await client.query("DELETE FROM community_posts WHERE department_id=$1", [departmentId]);
      for (const post of posts) await client.query(
        `INSERT INTO community_posts(id,department_id,author_user_id,title,body,created_at,updated_at,
             publish_at,comments_enabled,group_id,visibility,mentions_notified_at,expires_at,expired_at,body_format,published_at,edited_at,post_alerts_processed_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
        [post.id, departmentId, restoreContext.userIdMap.get(String(post.author_user_id)) ?? post.author_user_id,
          post.title, post.body, post.created_at, post.updated_at, post.publish_at ?? null, post.comments_enabled ?? true,
          post.group_id ?? null, post.visibility ?? "location", post.mentions_notified_at ?? null, post.expires_at ?? null,
          post.expired_at ?? null, post.body_format ?? "plain", post.published_at, post.edited_at, post.post_alerts_processed_at],
      );
      for (const like of snapshot.likes) await client.query("INSERT INTO community_post_likes(post_id,user_id,created_at,reaction_type) VALUES($1,$2,$3,$4)", [like.post_id, restoreContext.userIdMap.get(String(like.user_id)) ?? like.user_id, like.created_at, like.reaction_type ?? "like"]);
      for (const comment of snapshot.comments) await client.query("INSERT INTO community_post_comments(id,post_id,author_user_id,body,created_at) VALUES($1,$2,$3,$4,$5)", [comment.id, comment.post_id, restoreContext.userIdMap.get(String(comment.author_user_id)) ?? comment.author_user_id, comment.body, comment.created_at]);
      const commentMentions = snapshot.commentMentions ?? [];
      for (const mention of commentMentions) await client.query("INSERT INTO community_comment_mentions(department_id,post_id,comment_id,contact_id,created_at) VALUES($1,$2,$3,$4,$5)", [departmentId, mention.post_id, mention.comment_id, mention.contact_id, mention.created_at]);
      for (const audit of snapshot.lifecycleAudit ?? []) await client.query("INSERT INTO community_post_lifecycle_audit(id,department_id,post_id,actor_user_id,action,details,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)", [audit.id, departmentId, audit.post_id, audit.actor_user_id == null ? null : restoreContext.userIdMap.get(String(audit.actor_user_id)) ?? audit.actor_user_id, audit.action, JSON.stringify(audit.details ?? {}), audit.created_at]);
      const attachments = snapshot.attachments ?? [];
      const links = snapshot.links ?? [];
      for (const file of attachments) await client.query("INSERT INTO community_post_attachments(id,post_id,department_id,uploaded_by,filename,content_type,content,created_at) VALUES($1,$2,$3,$4,$5,$6,decode($7,'base64'),$8)", [file.id, file.post_id, departmentId, restoreContext.userIdMap.get(String(file.uploaded_by)) ?? file.uploaded_by, file.filename, file.content_type, file.data, file.created_at]);
      for (const link of links) await client.query("INSERT INTO community_post_links(post_id,department_id,link_type,entity_id,label,created_at) VALUES($1,$2,$3,$4,$5,$6)", [link.post_id, departmentId, link.link_type, link.entity_id, link.label, link.created_at]);
      const notifications = snapshot.notifications ?? [];
      for (const notification of notifications) await client.query("INSERT INTO community_post_notifications(id,department_id,post_id,recipient_user_id,actor_user_id,kind,comment_id,in_app_enabled,email_enabled,created_at,read_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)", [notification.id, departmentId, notification.post_id, restoreContext.userIdMap.get(String(notification.recipient_user_id)) ?? notification.recipient_user_id, notification.actor_user_id == null ? null : restoreContext.userIdMap.get(String(notification.actor_user_id)) ?? notification.actor_user_id, notification.kind, notification.comment_id ?? null, notification.in_app_enabled ?? true, notification.email_enabled ?? true, notification.created_at, notification.read_at ?? null]);
      const reports = snapshot.reports ?? [];
      for (const report of reports) await client.query("INSERT INTO community_post_reports(id,department_id,post_id,reporter_user_id,reason,details,status,reviewed_by,reviewed_at,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)", [report.id, departmentId, report.post_id, restoreContext.userIdMap.get(String(report.reporter_user_id)) ?? report.reporter_user_id, report.reason, report.details ?? "", report.status ?? "open", report.reviewed_by == null ? null : restoreContext.userIdMap.get(String(report.reviewed_by)) ?? report.reviewed_by, report.reviewed_at ?? null, report.created_at]);
      const preferences = snapshot.preferences ?? [];
      for (const preference of preferences) await client.query("INSERT INTO community_post_notification_preferences(department_id,user_id,notify_posts,notify_reactions,notify_comments,notify_email_posts,notify_email_reactions,notify_email_comments,updated_at,digest_weekday,digest_next_at,digest_window_start) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)", [departmentId, restoreContext.userIdMap.get(String(preference.user_id)) ?? preference.user_id, preference.notify_posts ?? true, preference.notify_reactions ?? true, preference.notify_comments ?? true, preference.notify_email_posts ?? true, preference.notify_email_reactions ?? true, preference.notify_email_comments ?? true, preference.updated_at ?? new Date(), preference.digest_weekday ?? null, preference.digest_next_at ?? null, preference.digest_window_start ?? null]);
      await restoreWebsiteNewsImages(client, departmentId, websiteNewsImages);
      const lifecycleAudit = snapshot.lifecycleAudit ?? [];
      return { recordCount: snapshot.posts.length + snapshot.likes.length + snapshot.comments.length + commentMentions.length + lifecycleAudit.length + attachments.length + links.length + notifications.length + reports.length + preferences.length + postAlertPreferences.length + websiteFeeds.length + externalFeed.externalFeedSources.length + externalFeed.externalFeedSubscriptions.length + Number(Boolean(discoverySettings)) + Number(Boolean(websitePostImport)) + Number(Boolean(websiteNews.settings)) + websiteNews.posts.length + websiteNewsTags.tags.length + websiteNewsTags.assignments.length + websiteNewsManual.length + websiteNewsImages.length + countFeedPostingPolicies(policies) + (authorEditWindowMinutes === null ? 0 : 1) };
    },
    verifySnapshot: async (client: PoolClient, departmentId, input, restoreContext) => {
      if (!input || typeof input !== "object" || !supportedFeedSnapshots.includes(Number((input as { version?: unknown }).version))) return { ready: false, blockers: ["No verified Community Feed snapshot is available."] };
      const snapshot = input as { posts?: Array<Record<string, unknown>>; likes?: Array<Record<string, unknown>>; comments?: Array<Record<string, unknown>>; commentMentions?: Array<Record<string, unknown>>; lifecycleAudit?: Array<Record<string, unknown>>; attachments?: Array<Record<string, unknown>>; links?: Array<Record<string, unknown>>; notifications?: Array<Record<string, unknown>>; reports?: Array<Record<string, unknown>>; preferences?: Array<Record<string, unknown>> };
      let expectedPolicies;
      let expectedAlerts;
      let expectedWebsiteFeeds;
      let expectedExternalFeed;
      let expectedDiscoverySettings;
      let expectedWebsitePostImport;
      let expectedWebsiteNews;
      let expectedWebsiteNewsTags;
      let expectedWebsiteNewsManual;
      let expectedWebsiteNewsImages;
      try {
        expectedPolicies = feedPostingPoliciesFromSnapshot(input);
        validateInheritedFeedSnapshot(input);
        expectedAlerts = postAlertPreferencesFromSnapshot(input);
        expectedWebsiteFeeds = websiteFeedsFromSnapshot(input);
        expectedExternalFeed = externalFeedSettingsFromSnapshot(input);
        expectedDiscoverySettings = discoverySettingsFromSnapshot(input);
        expectedWebsitePostImport = websitePostImportFromSnapshot(input);
        expectedWebsiteNews = websiteNewsFromSnapshot(input);
        expectedWebsiteNewsTags = websiteNewsTagsFromSnapshot(input);
        expectedWebsiteNewsManual = websiteNewsManualFromSnapshot(input);
        expectedWebsiteNewsImages = websiteNewsImagesFromSnapshot(input);
      } catch {
        return { ready: false, blockers: ["The Community Feed posting policy snapshot is invalid."] };
      }
      const actualPolicies = await loadFeedPostingPolicies(client, departmentId);
      const actualAlerts = await loadPostAlertPreferences(client, departmentId);
      const actualWebsiteFeeds = await loadWebsiteFeeds(client, departmentId);
      const actualExternalFeed = await loadExternalFeedSettings(client, departmentId);
      const actualDiscoverySettings = await loadDiscoverySettings(client, departmentId);
      const actualWebsitePostImport = await loadWebsitePostImport(client, departmentId);
      const actualWebsiteNews = await loadWebsiteNews(client, departmentId);
      const actualWebsiteNewsTags = await loadWebsiteNewsTags(client, departmentId);
      const actualWebsiteNewsManual = await loadWebsiteNewsManual(client, departmentId);
      const actualWebsiteNewsImages = await loadWebsiteNewsImages(client, departmentId);
      const policyBlockers = [
        ...await feedPostingPolicyDependencyBlockers(client, departmentId, actualPolicies),
        ...await inheritedFeedSnapshotBlockers(client, departmentId),
      ];
      const actualPosts = (await client.query(feedPostsSnapshotSql, [departmentId])).rows as Array<Record<string, unknown>>;
      const actualLikes = (await client.query("SELECT * FROM community_post_likes WHERE post_id IN (SELECT id FROM community_posts WHERE department_id=$1) ORDER BY post_id,user_id", [departmentId])).rows as Array<Record<string, unknown>>;
      const actualComments = (await client.query("SELECT * FROM community_post_comments WHERE post_id IN (SELECT id FROM community_posts WHERE department_id=$1) ORDER BY id", [departmentId])).rows as Array<Record<string, unknown>>;
      const actualCommentMentions = (await client.query("SELECT * FROM community_comment_mentions WHERE department_id=$1 ORDER BY comment_id,contact_id", [departmentId])).rows as Array<Record<string, unknown>>;
      const actualLifecycleAudit = (await client.query("SELECT * FROM community_post_lifecycle_audit WHERE department_id=$1 ORDER BY created_at,id", [departmentId])).rows as Array<Record<string, unknown>>;
      const actualAttachments = (await client.query("SELECT id,post_id,department_id,uploaded_by,filename,content_type,encode(content,'base64') AS data,created_at FROM community_post_attachments WHERE department_id=$1 ORDER BY id", [departmentId])).rows as Array<Record<string, unknown>>;
      const actualLinks = (await client.query("SELECT * FROM community_post_links WHERE department_id=$1 ORDER BY post_id,link_type,entity_id", [departmentId])).rows as Array<Record<string, unknown>>;
      const actualNotifications = (await client.query("SELECT * FROM community_post_notifications WHERE department_id=$1 ORDER BY id", [departmentId])).rows as Array<Record<string, unknown>>;
      const actualReports = (await client.query("SELECT * FROM community_post_reports WHERE department_id=$1 ORDER BY id", [departmentId])).rows as Array<Record<string, unknown>>;
      const actualPreferences = (await client.query("SELECT * FROM community_post_notification_preferences WHERE department_id=$1 ORDER BY user_id", [departmentId])).rows as Array<Record<string, unknown>>;
      const mapping = restoreContext?.userIdMap ?? new Map<string, string>();
      if (Number((input as { version?: unknown }).version) < 3) {
        for (const post of snapshot.posts ?? []) { post.publish_at ??= null; post.comments_enabled ??= true; post.group_id ??= null; post.visibility ??= "location"; }
      }
      if (Number((input as { version?: unknown }).version) < 2) {
        for (const like of snapshot.likes ?? []) like.reaction_type ??= "like";
      }
      if (Number((input as { version?: unknown }).version) < 8) {
        for (const notification of snapshot.notifications ?? []) { notification.in_app_enabled ??= true; notification.email_enabled ??= true; }
        for (const preference of snapshot.preferences ?? []) { preference.notify_email_posts ??= true; preference.notify_email_reactions ??= true; preference.notify_email_comments ??= true; }
      }
      if (Number((input as { version?: unknown }).version) < 9) {
        for (const post of snapshot.posts ?? []) post.mentions_notified_at ??= null;
      }
      const snapshotVersion = Number((input as { version?: unknown }).version);
      if (snapshotVersion < 11) {
        for (const post of snapshot.posts ?? []) { post.expires_at ??= null; post.expired_at ??= null; }
      }
      if (snapshotVersion < 12) {
        for (const post of snapshot.posts ?? []) post.body_format ??= "plain";
      }
      if (snapshotVersion < 13) {
        for (const preference of snapshot.preferences ?? []) {
          preference.digest_weekday ??= null;
          preference.digest_next_at ??= null;
          preference.digest_window_start ??= null;
        }
      }
      let expectedPosts;
      let expectedEditWindow;
      try {
        expectedPosts = feedPostsWithAlertMetadata(feedPostsWithEditMetadata(snapshot.posts ?? [], snapshotVersion), snapshotVersion);
        expectedEditWindow = feedAuthorEditWindowFromSnapshot(input);
      } catch (error) {
        return { ready: false, blockers: [error instanceof Error ? error.message : "The Community Feed edit metadata is invalid."] };
      }
      const actualEditWindow = await loadFeedAuthorEditWindow(client, departmentId);
      const compare = (name: string, source: Array<Record<string, unknown>>, actual: Array<Record<string, unknown>>, userColumns: string[]) => {
        if (source.length !== actual.length) return `${name} row count differs.`;
        const expectedRows = source.map((row) => {
          const copy = { ...row };
          if (typeof copy.department_id === "string") copy.department_id = departmentId;
          for (const key of userColumns) if (typeof copy[key] === "string") copy[key] = mapping.get(String(copy[key])) ?? copy[key];
          return canonical(copy);
        }).sort();
        const actualRows = actual.map(canonical).sort();
        return expectedRows.some((row, index) => row !== actualRows[index]) ? `${name} content differs.` : null;
      };
      const blockers = [
        ...policyBlockers,
        expectedEditWindow === actualEditWindow ? null : "The Community Feed author edit setting differs.",
        compare("Group type posting policies", expectedPolicies.groupTypePostPolicies, actualPolicies.groupTypePostPolicies, []),
        compare("Group posting policies", expectedPolicies.groupPostPolicies, actualPolicies.groupPostPolicies, []),
        compare("Post alert preferences", expectedAlerts, actualAlerts, ["user_id"]),
        compare("Website feeds", expectedWebsiteFeeds, actualWebsiteFeeds, []),
        compare("External Feed sources", expectedExternalFeed.externalFeedSources, actualExternalFeed.externalFeedSources, []),
        compare("External Feed subscriptions", expectedExternalFeed.externalFeedSubscriptions, actualExternalFeed.externalFeedSubscriptions, ["user_id"]),
        compare("Feed discovery settings", expectedDiscoverySettings ? [expectedDiscoverySettings] : [], actualDiscoverySettings ? [actualDiscoverySettings] : [], []),
        compare("Website post import", expectedWebsitePostImport ? [expectedWebsitePostImport] : [], actualWebsitePostImport ? [actualWebsitePostImport] : [], []),
        compare("Website News settings", expectedWebsiteNews.settings ? [expectedWebsiteNews.settings] : [], actualWebsiteNews.settings ? [actualWebsiteNews.settings] : [], []),
        compare("Website News posts", expectedWebsiteNews.posts, actualWebsiteNews.posts, []),
        compare("Website News tags", expectedWebsiteNewsTags.tags, actualWebsiteNewsTags.tags, []),
        compare("Website News post tags", expectedWebsiteNewsTags.assignments, actualWebsiteNewsTags.assignments, []),
        compare("Standalone Website News articles", expectedWebsiteNewsManual, actualWebsiteNewsManual, []),
        compare("Website News images", expectedWebsiteNewsImages, actualWebsiteNewsImages, []),
        compare("Posts", expectedPosts, actualPosts, ["author_user_id"]),
        compare("Likes", snapshot.likes ?? [], actualLikes, ["user_id"]),
        compare("Comments", snapshot.comments ?? [], actualComments, ["author_user_id"]),
        ...(snapshotVersion >= 10 ? [compare("Comment mentions", snapshot.commentMentions ?? [], actualCommentMentions, [])] : []),
        ...(snapshotVersion >= 11 ? [compare("Post lifecycle audit", snapshot.lifecycleAudit ?? [], actualLifecycleAudit, ["actor_user_id"])] : []),
        ...(snapshotVersion >= 4 ? [compare("Attachments", snapshot.attachments ?? [], actualAttachments, ["uploaded_by"]), compare("Links", snapshot.links ?? [], actualLinks, [])] : []),
        ...(snapshotVersion >= 5 ? [compare("Notifications", snapshot.notifications ?? [], actualNotifications, ["recipient_user_id", "actor_user_id"])] : []),
        ...(snapshotVersion >= 6 ? [compare("Reports", snapshot.reports ?? [], actualReports, ["reporter_user_id", "reviewed_by"])] : []),
        ...(snapshotVersion >= 7 ? [compare("Notification preferences", snapshot.preferences ?? [], actualPreferences, ["user_id"])] : []),
      ].filter((message): message is string => Boolean(message));
      return { ready: blockers.length === 0, blockers };
    },
  });
  registerGroupPostPolicies(app, context);
  registerPostAlertPreferences(app, context);
  registerFeedEditSettings(app, context);

  const unavailable = (reply: { code: (status: number) => { send: (body: object) => unknown } }) => reply.code(503).send({ error: "The community feed is unavailable." });
  const groupAccess = (postAlias: string, userParameter: number, adminParameter: number) =>
    signedInPostAudienceSql(postAlias, `$${userParameter}`, `$${adminParameter}`);

  const publicPostAudience = (post: string) => `(
    ${post}.visibility='group' AND smart_church_group_visible(${post}.group_id,${post}.department_id,NULL)
    AND ${effectivePublicationSql(post)}<=now() AND ${post}.expired_at IS NULL
    AND (${post}.expires_at IS NULL OR ${post}.expires_at>now())
  )`;

  type PostForEditing = Extract<Awaited<ReturnType<typeof lockPostForEditing>>, { post: object }>["post"];
  type AudienceLimit = { groupId: string; canPost: boolean; maximumVisibility: PostAudienceLimit };

  async function withPostEdit<T>(
    request: FastifyRequest, reply: FastifyReply, departmentId: string, postId: string,
    edit: (client: PoolClient, post: PostForEditing, audience: AudienceLimit | null) => Promise<T>,
    checkAudience = false,
  ) {
    const client = await pool!.connect();
    const actorId = request.authenticatedUser!.id;
    const administrator = request.activeDepartmentRole === "site_admin";
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      let audience: AudienceLimit | null = null;
      if (checkAudience) {
        const { rows: [preflight] } = await client.query<{ group_id: string | null }>(
          "SELECT group_id FROM community_posts WHERE id=$1 AND department_id=$2 AND (author_user_id=$3 OR $4::boolean)",
          [postId, departmentId, actorId, administrator],
        );
        if (preflight?.group_id) {
          // Policy writes lock the owning group before modifying its settings.
          const groups = await readGroupPostCapabilities(client, departmentId, actorId, [preflight.group_id], true);
          const capability = groups.get(preflight.group_id);
          audience = { groupId: preflight.group_id, canPost: capability?.canPost === true,
            maximumVisibility: capability?.policy.maxVisibility ?? "members" };
        }
      }
      const current = await lockPostForEditing(client, departmentId, postId, actorId, administrator);
      if ("error" in current) {
        await client.query("ROLLBACK");
        return reply.code(current.status).send({ error: current.error });
      }
      const result = await edit(client, current.post, audience);
      await client.query(reply.statusCode >= 400 ? "ROLLBACK" : "COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  const editedPostTime = `CASE WHEN ${effectivePublicationSql("community_posts")}<=clock_timestamp()
    THEN clock_timestamp() ELSE edited_at END`;

  async function createFeedNotifications(
    postId: string, departmentId: string, actorId: string, kind: "reaction" | "comment",
    commentId: string | null = null,
  ) {
    if (!pool) return;
    const created = await pool.query<{ id: string }>(
      `WITH post AS (
         SELECT id,department_id,author_user_id,group_id,visibility FROM community_posts
         WHERE id=$1 AND department_id=$2 AND expired_at IS NULL AND (expires_at IS NULL OR expires_at>now()) AND (publish_at IS NULL OR publish_at<=now())
       ), recipients AS (
         SELECT post.author_user_id AS user_id FROM post
         UNION
         SELECT membership.user_id FROM post
           JOIN department_memberships membership ON membership.department_id=post.department_id
           LEFT JOIN group_members group_member ON group_member.contact_id=membership.contact_id AND group_member.group_id=post.group_id AND group_member.status='active'
           LEFT JOIN community_post_subscriptions subscription ON subscription.department_id=post.department_id AND subscription.group_id=post.group_id AND subscription.user_id=membership.user_id
          WHERE post.group_id IS NOT NULL AND (
            (post.visibility='members' AND group_member.group_id IS NOT NULL) OR
            (${groupAudienceFollowsVisibility("post")} AND subscription.user_id IS NOT NULL)
          )
       )
       INSERT INTO community_post_notifications(id,department_id,post_id,recipient_user_id,actor_user_id,kind,comment_id,in_app_enabled,email_enabled)
         SELECT gen_random_uuid(),post.department_id,post.id,recipients.user_id,$3,$4,$5,
                CASE $4 WHEN 'reaction' THEN COALESCE(preference.notify_reactions,true) ELSE COALESCE(preference.notify_comments,true) END,
                CASE $4 WHEN 'reaction' THEN COALESCE(preference.notify_email_reactions,true) ELSE COALESCE(preference.notify_email_comments,true) END
         FROM post JOIN recipients ON TRUE
         LEFT JOIN community_post_notification_preferences preference
           ON preference.department_id=post.department_id AND preference.user_id=recipients.user_id
         LEFT JOIN module_notification_preferences email_preference
           ON email_preference.department_id=post.department_id AND email_preference.user_id=recipients.user_id
        WHERE recipients.user_id<>$3
          AND (post.group_id IS NULL OR smart_church_group_visible(post.group_id,post.department_id,recipients.user_id))
          AND (
          CASE $4 WHEN 'reaction' THEN COALESCE(preference.notify_reactions,true) ELSE COALESCE(preference.notify_comments,true) END
          OR (COALESCE(email_preference.email_notifications_enabled,false) AND CASE $4 WHEN 'reaction' THEN COALESCE(preference.notify_email_reactions,true) ELSE COALESCE(preference.notify_email_comments,true) END)
        )
       ON CONFLICT DO NOTHING
       RETURNING id`, [postId, departmentId, actorId, kind, commentId],
    );
    // Notifications is a required module and owns email consent, suppression, delivery
    // retries, and provider status. Keep this email copy deliberately generic so a
    // delayed email cannot expose a post after the recipient loses group access.
    if (created.rowCount) {
      try {
        await pool.query(
          `INSERT INTO module_notifications(id,department_id,recipient_user_id,kind,title,body,in_app_enabled,email_enabled)
           SELECT notification.id,notification.department_id,notification.recipient_user_id,'community_feed',
                  CASE notification.kind
                    WHEN 'reaction' THEN 'New reaction to a community post'
                    ELSE 'New comment on a community post'
                  END,
                  'You have a new Community Feed notification. Open Smart Church to review it.',
                  notification.in_app_enabled,notification.email_enabled
             FROM community_post_notifications notification
            WHERE notification.id=ANY($1::uuid[])
           ON CONFLICT (id) DO NOTHING`,
          [created.rows.map((row) => row.id)],
        );
      } catch (error) {
        // In-app feed delivery remains available if email notification storage is temporarily unavailable.
        app.log.warn({ err: error }, "Could not enqueue Community Feed email notifications.");
      }
    }
  }

  async function createMentionNotifications(postId: string, departmentId: string, actorId: string, contactIds: string[], client?: PoolClient) {
    const queryable = client ?? pool;
    if (!queryable || contactIds.length === 0) return;
    await queryable.query(
      `WITH post AS (
         SELECT id,department_id,group_id,visibility FROM community_posts
          WHERE id=$1 AND department_id=$2 AND expired_at IS NULL AND (expires_at IS NULL OR expires_at>now())
       ), recipients AS (
         SELECT DISTINCT membership.user_id
           FROM unnest($3::uuid[]) mentioned(contact_id)
           JOIN contacts contact ON contact.id=mentioned.contact_id AND contact.department_id=$2 AND contact.status='member'
           JOIN department_memberships membership ON membership.contact_id=contact.id AND membership.department_id=$2
           JOIN post ON TRUE
          WHERE post.group_id IS NULL OR (
            smart_church_group_visible(post.group_id,post.department_id,membership.user_id)
            AND (${groupAudienceFollowsVisibility("post")} OR EXISTS (
              SELECT 1 FROM group_members group_member
               WHERE group_member.group_id=post.group_id AND group_member.contact_id=contact.id AND group_member.status='active'
            ))
          )
       )
       INSERT INTO community_post_notifications(id,department_id,post_id,recipient_user_id,actor_user_id,kind,in_app_enabled,email_enabled)
       SELECT gen_random_uuid(),post.department_id,post.id,recipient.user_id,$4,'mention',true,false
         FROM post JOIN recipients recipient ON recipient.user_id<>$4
       ON CONFLICT DO NOTHING`,
      [postId, departmentId, contactIds, actorId],
    );
  }

  async function createCommentMentionNotifications(postId: string, commentId: string, departmentId: string, actorId: string, contactIds: string[], body: string) {
    if (!pool || !contactIds.length) return;
    await pool.query(
      `WITH post AS (
         SELECT id,department_id,group_id,visibility FROM community_posts
          WHERE id=$1 AND department_id=$2 AND expired_at IS NULL AND (expires_at IS NULL OR expires_at>now()) AND comments_enabled=TRUE AND (publish_at IS NULL OR publish_at<=now())
       ), mentioned AS (
         SELECT DISTINCT contact.id AS contact_id
           FROM unnest($3::uuid[]) requested(contact_id)
           JOIN contacts contact ON contact.id=requested.contact_id AND contact.department_id=$2 AND contact.status='member'
           JOIN post ON TRUE
          WHERE position('@'||trim(contact.first_name||' '||contact.last_name) IN $6)>0
            AND (post.visibility<>'members' OR EXISTS (
            SELECT 1 FROM group_members group_member
             WHERE group_member.group_id=post.group_id AND group_member.contact_id=contact.id AND group_member.status='active'
          ))
       ), saved AS (
         INSERT INTO community_comment_mentions(department_id,post_id,comment_id,contact_id)
         SELECT $2,$1,$4,mentioned.contact_id FROM mentioned
         ON CONFLICT(department_id,comment_id,contact_id) DO NOTHING
         RETURNING contact_id
       )
       INSERT INTO community_post_notifications(id,department_id,post_id,recipient_user_id,actor_user_id,kind,comment_id,in_app_enabled,email_enabled)
       SELECT gen_random_uuid(),post.department_id,post.id,membership.user_id,$5,'mention',$4,true,false
         FROM post JOIN mentioned ON TRUE
         JOIN department_memberships membership ON membership.department_id=post.department_id AND membership.contact_id=mentioned.contact_id
        WHERE membership.user_id<>$5
          AND (post.group_id IS NULL OR smart_church_group_visible(post.group_id,post.department_id,membership.user_id))
          AND (post.visibility<>'members' OR EXISTS (
            SELECT 1 FROM group_members group_member
             WHERE group_member.group_id=post.group_id AND group_member.contact_id=mentioned.contact_id AND group_member.status='active'
          ))
       ON CONFLICT DO NOTHING`,
      [postId, departmentId, contactIds, commentId, actorId, body],
    );
  }

  async function runScheduledMentionNotifications() {
    if (!pool || !isDatabaseReady() || !context.activation.isEnabled() || scheduledMentionJobRunning) return;
    scheduledMentionJobRunning = true;
    try {
      let cursor: { publishAt: string; id: string } | null = null;
      while (true) {
        const due: { rows: Array<{ id: string; department_id: string; author_user_id: string; publishAt: string }> } = await pool.query<{ id: string; department_id: string; author_user_id: string; publishAt: string }>(
          `SELECT post.id,post.department_id,post.author_user_id,post.publish_at::text AS "publishAt"
             FROM community_posts post
            WHERE post.publish_at IS NOT NULL AND post.publish_at<=now() AND post.mentions_notified_at IS NULL AND post.expired_at IS NULL AND (post.expires_at IS NULL OR post.expires_at>now())
              AND EXISTS (SELECT 1 FROM community_post_mentions mention WHERE mention.department_id=post.department_id AND mention.post_id=post.id)
              AND ($1::timestamptz IS NULL OR (post.publish_at,post.id)>($1::timestamptz,$2::uuid))
            ORDER BY post.publish_at,post.id LIMIT 100`,
          [cursor?.publishAt ?? null, cursor?.id ?? null],
        );
        if (!due.rows.length) break;
        for (const candidate of due.rows) {
          cursor = { publishAt: candidate.publishAt, id: candidate.id };
          const client = await pool.connect();
          try {
            await client.query("BEGIN");
            if (!await context.lockDepartmentForWrite(client, candidate.department_id)) { await client.query("ROLLBACK"); continue; }
            const locked = await client.query<{ id: string; department_id: string; author_user_id: string }>(
              `SELECT id,department_id,author_user_id FROM community_posts
                WHERE id=$1 AND publish_at IS NOT NULL AND publish_at<=now() AND mentions_notified_at IS NULL AND expired_at IS NULL AND (expires_at IS NULL OR expires_at>now())
                FOR UPDATE SKIP LOCKED`, [candidate.id],
            );
            if (!locked.rowCount) { await client.query("ROLLBACK"); continue; }
            const post = locked.rows[0]!;
            const mentions = await client.query<{ contact_id: string }>(
              "SELECT contact_id::text FROM community_post_mentions WHERE department_id=$1 AND post_id=$2 ORDER BY contact_id",
              [post.department_id, post.id],
            );
            await createMentionNotifications(post.id, post.department_id, post.author_user_id, mentions.rows.map((mention) => mention.contact_id), client);
            await client.query("UPDATE community_posts SET mentions_notified_at=now() WHERE id=$1 AND department_id=$2", [post.id, post.department_id]);
            await client.query("COMMIT");
            realtime.publish("module:community-feed:changed", post.department_id, { action: "published" });
          } catch (error) {
            await client.query("ROLLBACK").catch(() => undefined);
            app.log.error({ err: error, postId: candidate.id }, "Could not deliver scheduled Community Feed mention notifications.");
          } finally {
            client.release();
          }
        }
        if (due.rows.length < 100) break;
      }
    } catch (error) {
      app.log.error({ err: error }, "Could not process scheduled Community Feed mention notifications.");
    } finally {
      scheduledMentionJobRunning = false;
    }
  }

  async function runScheduledPostExpirations() {
    if (!pool || !isDatabaseReady() || !context.activation.isEnabled() || scheduledExpiryJobRunning) return;
    scheduledExpiryJobRunning = true;
    try {
      while (true) {
        const due = await pool.query<{ id: string; department_id: string; expires_at: Date | string }>(
          `SELECT id,department_id,expires_at FROM community_posts
            WHERE expires_at IS NOT NULL AND expires_at<=now() AND expired_at IS NULL
            ORDER BY expires_at,id LIMIT 100`,
        );
        if (!due.rowCount) break;
        let expiredCount = 0;
        for (const candidate of due.rows) {
          const client = await pool.connect();
          try {
            await client.query("BEGIN");
            if (!await context.lockDepartmentForWrite(client, candidate.department_id)) { await client.query("ROLLBACK"); continue; }
            const locked = await client.query<{ id: string; expires_at: Date | string }>(
              `SELECT id,expires_at FROM community_posts
                WHERE id=$1 AND department_id=$2 AND expires_at<=now() AND expired_at IS NULL
                FOR UPDATE SKIP LOCKED`, [candidate.id, candidate.department_id],
            );
            if (!locked.rowCount) { await client.query("ROLLBACK"); continue; }
            const expired = await client.query<{ expired_at: Date | string }>(
              "UPDATE community_posts SET expired_at=now(),updated_at=now() WHERE id=$1 AND department_id=$2 AND expired_at IS NULL RETURNING expired_at",
              [candidate.id, candidate.department_id],
            );
            if (!expired.rowCount) { await client.query("ROLLBACK"); continue; }
            await client.query(
              `INSERT INTO community_post_lifecycle_audit(id,department_id,post_id,action,details)
               VALUES($1,$2,$3,'expired',$4::jsonb)`,
              [randomUUID(), candidate.department_id, candidate.id, JSON.stringify({ expiresAt: new Date(locked.rows[0]!.expires_at).toISOString() })],
            );
            await client.query("COMMIT");
            expiredCount += 1;
            realtime.publish("module:community-feed:changed", candidate.department_id, { action: "expired" });
          } catch (error) {
            await client.query("ROLLBACK").catch(() => undefined);
            app.log.error({ err: error, postId: candidate.id }, "Could not expire a Community Feed post.");
          } finally { client.release(); }
        }
        if (due.rows.length < 100 || expiredCount === 0) break;
      }
    } catch (error) {
      app.log.error({ err: error }, "Could not process Community Feed post expirations.");
    } finally { scheduledExpiryJobRunning = false; }
  }

  async function runScheduledDigests() {
    if (!pool || !isDatabaseReady() || !context.activation.isEnabled() || scheduledDigestJobRunning) return;
    scheduledDigestJobRunning = true;
    try {
      const due = await pool.query<{ department_id: string }>(
        "SELECT DISTINCT department_id FROM community_post_notification_preferences WHERE digest_next_at<=now()",
      );
      for (const { department_id: departmentId } of due.rows) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          if (await context.lockDepartmentForWrite(client, departmentId)) await queueDueCommunityDigests(client, departmentId);
          await client.query("COMMIT");
        } catch (error) {
          await client.query("ROLLBACK").catch(() => undefined);
          app.log.error({ err: error, departmentId }, "Could not queue Community Feed email digests.");
        } finally { client.release(); }
      }
    } catch (error) {
      app.log.error({ err: error }, "Could not check scheduled Community Feed email digests.");
    } finally { scheduledDigestJobRunning = false; }
  }

  async function runScheduledGroupPostAlerts() {
    if (!pool || !isDatabaseReady() || !context.activation.isEnabled() || scheduledPostAlertJobRunning) return;
    scheduledPostAlertJobRunning = true;
    try {
      await runDuePostAlerts(context, {
        onProcessed: departmentId => realtime.publish("module:community-feed:changed", departmentId, { action: "published" }),
        onError: (error, postId) => app.log.error({ err: error, postId }, "Could not queue a scheduled Community Feed post alert."),
      });
    } catch (error) {
      app.log.error({ err: error }, "Could not process scheduled Community Feed post alerts.");
    } finally {
      scheduledPostAlertJobRunning = false;
    }
  }

  async function runScheduledWebsiteNewsImports() {
    if (scheduledWebsiteNewsJobRunning) return;
    scheduledWebsiteNewsJobRunning = true;
    try {
      await runDueWebsiteNewsImports(context, (error, departmentId) => {
        app.log.error({ err: error, departmentId }, "Could not import scheduled Website News posts.");
      });
    } catch (error) {
      app.log.error({ err: error }, "Could not refresh scheduled Website News imports.");
    } finally {
      scheduledWebsiteNewsJobRunning = false;
    }
  }

  function runScheduledFeedJobs() {
    return Promise.all([
      runScheduledMentionNotifications(), runScheduledGroupPostAlerts(), runScheduledPostExpirations(),
      runScheduledDigests(), runScheduledWebsiteNewsImports(),
    ]);
  }

  app.addHook("onReady", async () => {
    if (!pool || !isDatabaseReady()) return;
    await runScheduledFeedJobs();
    scheduledMentionTimer = setInterval(() => void runScheduledFeedJobs(), 60_000);
    scheduledMentionTimer.unref?.();
  });
  app.addHook("onClose", async () => { if (scheduledMentionTimer) clearInterval(scheduledMentionTimer); });

  app.get("/api/modules/community-feed/digest-preferences", async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const result = await pool.query<{ digest_weekday: number | null }>(
      "SELECT digest_weekday FROM community_post_notification_preferences WHERE department_id=$1 AND user_id=$2",
      [departmentId, request.authenticatedUser!.id],
    );
    return { weekday: result.rows[0]?.digest_weekday ?? null };
  });

  app.get("/api/modules/community-feed/email-history", async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const result = await pool.query(
      `SELECT notification.id, CASE WHEN notification.title=$3 AND NOT notification.in_app_enabled THEN 'digest' ELSE 'alert' END AS kind,
              delivery.status, delivery.created_at AS "queuedAt", delivery.updated_at AS "updatedAt"
         FROM module_notifications notification
         JOIN module_notification_email_deliveries delivery ON delivery.notification_id=notification.id
        WHERE notification.department_id=$1 AND notification.recipient_user_id=$2 AND notification.kind='community_feed'
        ORDER BY notification.created_at DESC,notification.id DESC LIMIT 30`,
      [departmentId, request.authenticatedUser!.id, DIGEST_TITLE],
    );
    return reply.header("Cache-Control", "private, no-store").send(result.rows);
  });

  app.put<{ Body: { weekday: number | null } }>("/api/modules/community-feed/digest-preferences", {
    schema: { body: { type: "object", additionalProperties: false, required: ["weekday"], properties: { weekday: { anyOf: [{ type: "integer", minimum: 1, maximum: 7 }, { type: "null" }] } } } },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const weekday = request.body.weekday;
    const userId = request.authenticatedUser!.id;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      await client.query(
        `INSERT INTO community_post_notification_preferences AS preference(department_id,user_id,digest_weekday,digest_next_at,digest_window_start)
         SELECT id,$2,$3::smallint,community_feed_next_digest($3,time_zone,now()),CASE WHEN $3 IS NOT NULL THEN now() END
         FROM departments WHERE id=$1
         ON CONFLICT (department_id,user_id) DO UPDATE SET digest_weekday=EXCLUDED.digest_weekday,
           digest_next_at=CASE WHEN preference.digest_weekday IS NOT DISTINCT FROM EXCLUDED.digest_weekday THEN preference.digest_next_at ELSE EXCLUDED.digest_next_at END,
           digest_window_start=CASE WHEN EXCLUDED.digest_weekday IS NULL THEN NULL ELSE COALESCE(preference.digest_window_start,EXCLUDED.digest_window_start) END,
           updated_at=now()`, [departmentId, userId, weekday],
      );
      if (weekday === null) {
        await client.query(
          `UPDATE module_notifications SET email_enabled=false WHERE department_id=$1 AND recipient_user_id=$2
             AND kind='community_feed' AND title=$3 AND NOT in_app_enabled AND email_enabled`,
          [departmentId, userId, DIGEST_TITLE],
        );
      }
      await client.query("COMMIT");
      return { weekday };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally { client.release(); }
  });

  app.get("/api/modules/community-feed/notification-preferences", async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const result = await pool.query<{ notify_posts: boolean; notify_reactions: boolean; notify_comments: boolean; notify_email_posts: boolean; notify_email_reactions: boolean; notify_email_comments: boolean }>(
      "SELECT notify_posts,notify_reactions,notify_comments,notify_email_posts,notify_email_reactions,notify_email_comments FROM community_post_notification_preferences WHERE department_id=$1 AND user_id=$2",
      [departmentId, request.authenticatedUser!.id],
    );
    const preferences = result.rows[0];
    return { posts: preferences?.notify_posts ?? true, reactions: preferences?.notify_reactions ?? true, comments: preferences?.notify_comments ?? true, emailPosts: preferences?.notify_email_posts ?? true, emailReactions: preferences?.notify_email_reactions ?? true, emailComments: preferences?.notify_email_comments ?? true };
  });

  app.put<{ Body: { posts: boolean; reactions: boolean; comments: boolean; emailPosts?: boolean; emailReactions?: boolean; emailComments?: boolean } }>("/api/modules/community-feed/notification-preferences", {
    schema: { body: { type: "object", additionalProperties: false, required: ["posts", "reactions", "comments"], properties: { posts: { type: "boolean" }, reactions: { type: "boolean" }, comments: { type: "boolean" }, emailPosts: { type: "boolean" }, emailReactions: { type: "boolean" }, emailComments: { type: "boolean" } } } },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const current = await pool.query<{ notify_email_posts: boolean; notify_email_reactions: boolean; notify_email_comments: boolean }>(
      "SELECT notify_email_posts,notify_email_reactions,notify_email_comments FROM community_post_notification_preferences WHERE department_id=$1 AND user_id=$2",
      [departmentId, request.authenticatedUser!.id],
    );
    const emailPosts = request.body.emailPosts ?? current.rows[0]?.notify_email_posts ?? true;
    const emailReactions = request.body.emailReactions ?? current.rows[0]?.notify_email_reactions ?? true;
    const emailComments = request.body.emailComments ?? current.rows[0]?.notify_email_comments ?? true;
    await pool.query(
      `INSERT INTO community_post_notification_preferences(department_id,user_id,notify_posts,notify_reactions,notify_comments,notify_email_posts,notify_email_reactions,notify_email_comments)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT(department_id,user_id) DO UPDATE SET notify_posts=EXCLUDED.notify_posts,notify_reactions=EXCLUDED.notify_reactions,
         notify_comments=EXCLUDED.notify_comments,notify_email_posts=EXCLUDED.notify_email_posts,notify_email_reactions=EXCLUDED.notify_email_reactions,
         notify_email_comments=EXCLUDED.notify_email_comments,updated_at=now()`,
      [departmentId, request.authenticatedUser!.id, request.body.posts, request.body.reactions, request.body.comments, emailPosts, emailReactions, emailComments],
    );
    return { posts: request.body.posts, reactions: request.body.reactions, comments: request.body.comments, emailPosts, emailReactions, emailComments };
  });

  app.get("/api/modules/community-feed/notifications", async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const userId = request.authenticatedUser!.id;
    const result = await pool.query(
      `SELECT notification.id,notification.post_id AS "postId",notification.kind,notification.created_at AS "createdAt",notification.read_at AS "readAt",
              actor.display_name AS "actorName",post.title AS "postTitle",
              CASE notification.kind WHEN 'post' THEN 'posted an update' WHEN 'reaction' THEN 'reacted to your post' WHEN 'mention' THEN CASE WHEN notification.comment_id IS NULL THEN 'mentioned you in a post' ELSE 'mentioned you in a comment' END ELSE 'commented on a post' END AS summary
         FROM community_post_notifications notification
         JOIN community_posts post ON post.id=notification.post_id AND post.department_id=notification.department_id
         LEFT JOIN app_users actor ON actor.id=notification.actor_user_id
        WHERE notification.department_id=$1 AND notification.recipient_user_id=$2 AND notification.in_app_enabled=true AND post.expired_at IS NULL AND (post.expires_at IS NULL OR post.expires_at>now())
          AND (post.publish_at IS NULL OR post.publish_at<=now()) AND ${groupAccess("post", 2, 3)}
        ORDER BY notification.created_at DESC LIMIT 50`,
      [departmentId, userId, request.activeDepartmentRole === "site_admin"],
    );
    return reply.header("Cache-Control", "private, no-store").send({
      items: result.rows, unreadCount: result.rows.filter((row) => !row.readAt).length,
    });
  });

  app.post<{ Params: { id: string } }>("/api/modules/community-feed/notifications/:id/read", {
    schema: { params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } } },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    await pool.query("UPDATE community_post_notifications SET read_at=COALESCE(read_at,now()) WHERE id=$1 AND department_id=$2 AND recipient_user_id=$3 AND in_app_enabled=true", [request.params.id, departmentId, request.authenticatedUser!.id]);
    return { read: true };
  });

  app.post("/api/modules/community-feed/notifications/read-all", async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    await pool.query("UPDATE community_post_notifications SET read_at=now() WHERE department_id=$1 AND recipient_user_id=$2 AND in_app_enabled=true AND read_at IS NULL", [departmentId, request.authenticatedUser!.id]);
    return { read: true };
  });

  app.get("/api/modules/community-feed/groups", async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const result = await pool.query<{ id: string; name: string; isSubscribed: boolean; publicAudience: boolean }>(
      `SELECT DISTINCT church_group.id,church_group.name,(subscription.group_id IS NOT NULL) AS "isSubscribed",
              smart_church_group_visible(church_group.id,church_group.department_id,NULL) AS "publicAudience"
         FROM church_groups church_group
         LEFT JOIN department_memberships member_access ON member_access.department_id=church_group.department_id AND member_access.user_id=$2
         LEFT JOIN group_members group_access ON group_access.group_id=church_group.id AND group_access.contact_id=member_access.contact_id AND group_access.status='active'
         LEFT JOIN community_post_subscriptions subscription ON subscription.group_id=church_group.id AND subscription.department_id=church_group.department_id AND subscription.user_id=$2
        WHERE church_group.department_id=$1 AND church_group.status='active' AND ($3 OR group_access.group_id IS NOT NULL)
          AND smart_church_group_visible(church_group.id,church_group.department_id,$2)
        ORDER BY church_group.name`,
      [departmentId, request.authenticatedUser!.id, request.activeDepartmentRole === "site_admin"],
    );
    const capabilities = await readGroupPostCapabilities(pool, departmentId, request.authenticatedUser!.id, result.rows.map(group => group.id));
    reply.header("Cache-Control", "private, no-store");
    return result.rows.map(group => {
      const capability = capabilities.get(group.id);
      const policy = capability?.policy;
      return {
        ...group,
        canPost: capability?.canPost === true,
        canManagePostPolicy: capability?.canManagePostPolicy === true,
        ...(policy ? { postPolicy: {
          enabled: policy.enabled,
          defaultVisibility: policy.defaultVisibility,
          maxVisibility: policy.maxVisibility,
          defaultCommentsEnabled: policy.defaultCommentsEnabled,
          postingInvitation: policy.postingInvitation,
          postAlertDefault: policy.postAlertDefault,
        } } : {}),
      };
    });
  });

  app.post<{ Params: { groupId: string } }>("/api/modules/community-feed/groups/:groupId/subscription", {
    schema: { params: { type: "object", required: ["groupId"], properties: { groupId: { type: "string", format: "uuid" } } } },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const membership = await pool.query(
      `SELECT 1 FROM church_groups church_group WHERE church_group.id=$1 AND church_group.department_id=$2 AND church_group.status='active'
        AND smart_church_group_visible(church_group.id,church_group.department_id,$3) AND ($4 OR EXISTS (
        SELECT 1 FROM department_memberships member_access JOIN group_members group_access ON group_access.contact_id=member_access.contact_id
         WHERE member_access.department_id=$2 AND member_access.user_id=$3 AND group_access.group_id=church_group.id AND group_access.status='active'
      ))`,
      [request.params.groupId, departmentId, request.authenticatedUser!.id, request.activeDepartmentRole === "site_admin"],
    );
    if (!membership.rowCount) return reply.code(403).send({ error: "You can follow only a group you belong to." });
    await pool.query("INSERT INTO community_post_subscriptions(user_id,department_id,group_id) VALUES($1,$2,$3) ON CONFLICT(user_id,group_id) DO NOTHING", [request.authenticatedUser!.id, departmentId, request.params.groupId]);
    return { subscribed: true };
  });

  app.delete<{ Params: { groupId: string } }>("/api/modules/community-feed/groups/:groupId/subscription", {
    schema: { params: { type: "object", required: ["groupId"], properties: { groupId: { type: "string", format: "uuid" } } } },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    await pool.query("DELETE FROM community_post_subscriptions WHERE user_id=$1 AND department_id=$2 AND group_id=$3", [request.authenticatedUser!.id, departmentId, request.params.groupId]);
    return { subscribed: false };
  });

  app.get("/api/modules/community-feed/home-posts", async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const { rows } = await pool.query(
      `SELECT post.id,post.title,${effectivePublicationSql("post")} AS "publishedAt",linked_group.name AS "groupName",
              ${publicPostAudience("post")} AS "publicAudience"
         FROM community_posts post
         LEFT JOIN church_groups linked_group ON linked_group.id=post.group_id AND linked_group.department_id=post.department_id
        WHERE post.department_id=$1 AND post.expired_at IS NULL AND (post.expires_at IS NULL OR post.expires_at>now())
          AND ${effectivePublicationSql("post")}<=now() AND ${groupAccess("post", 2, 3)}
          AND NOT EXISTS (SELECT 1 FROM community_post_hidden hidden_row WHERE hidden_row.post_id=post.id AND hidden_row.user_id=$2)
        ORDER BY ${effectivePublicationSql("post")} DESC,post.id DESC LIMIT 5`,
      [departmentId, request.authenticatedUser!.id, request.activeDepartmentRole === "site_admin"],
    );
    return reply.header("Cache-Control", "private, no-store").send({ posts: rows });
  });

  app.get<{ Querystring: { scope?: "all" | "mine" | "groups" | "following" | "hidden" | "expired"; groupId?: string; postId?: string; q?: string } & FeedPostFilters }>("/api/modules/community-feed/posts", {
    schema: { querystring: { type: "object", additionalProperties: false, properties: { scope: { type: "string", enum: ["all", "mine", "groups", "following", "hidden", "expired"] }, groupId: { type: "string", format: "uuid" }, postId: { type: "string", format: "uuid" }, q: { type: "string", maxLength: 100 }, ...feedPostFilterQueryProperties } } },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const { from, through, authorId, visibility } = request.query;
    const dateRangeError = feedPostDateRangeError(request.query);
    if (dateRangeError) return reply.code(400).send({ error: dateRangeError });
    const currentUserId = request.authenticatedUser!.id;
    const canReviewReports = request.activeDepartmentRole === "site_admin" || (request.activeDepartmentModulePermissions?.["community-feed"] ?? []).includes("moderate");
    if (request.query.scope === "expired" && !canReviewReports) return reply.code(403).send({ error: "Community Feed moderator access is required to review expired posts." });
    const wikiSchema = await pool.query<{ present: boolean }>("SELECT to_regclass('public.wiki_pages') IS NOT NULL AS present");
    const canReadRestrictedWiki = request.activeDepartmentRole === "site_admin" || (request.activeDepartmentModulePermissions?.wiki ?? []).includes("manage");
    const visibleSongLink = `(link.link_type<>'song' OR NOT EXISTS (
      SELECT 1 FROM worship_song_category_settings settings WHERE settings.department_id=post.department_id AND settings.enabled
    ) OR EXISTS (
      SELECT 1 FROM worship_songs song WHERE song.id=link.entity_id AND song.active
        AND ${worshipSongCategoryAccessSql("song", "post.department_id", "$2", "view")}
    ))`;
    const visibleGroupLink = "(link.link_type<>'group' OR smart_church_group_visible(link.entity_id,post.department_id,$2))";
    const visibleLinks = wikiSchema.rows[0]?.present
      ? `COALESCE((SELECT json_agg(json_build_object('type',link.link_type,'id',link.entity_id,'label',link.label) ORDER BY link.created_at,link.link_type)
          FROM community_post_links link LEFT JOIN wiki_pages wiki_page
            ON link.link_type='wiki' AND wiki_page.id=link.entity_id AND wiki_page.department_id=post.department_id
         WHERE link.post_id=post.id AND link.department_id=post.department_id AND ${visibleSongLink} AND ${visibleGroupLink}
           AND (link.link_type<>'wiki' OR (wiki_page.id IS NOT NULL AND wiki_page.status='active' AND (
             $12::boolean OR wiki_page.audience='location' OR (wiki_page.audience='group'
               AND smart_church_group_visible(wiki_page.audience_group_id,wiki_page.department_id,$2) AND EXISTS (
               SELECT 1 FROM group_members wiki_member JOIN department_memberships wiki_membership ON wiki_membership.contact_id=wiki_member.contact_id AND wiki_membership.department_id=post.department_id
                WHERE wiki_member.group_id=wiki_page.audience_group_id AND wiki_member.status='active' AND wiki_membership.user_id=$2
             ))
           )))), '[]'::json)`
      : `COALESCE((SELECT json_agg(json_build_object('type',link.link_type,'id',link.entity_id,'label',link.label) ORDER BY link.created_at,link.link_type) FROM community_post_links link WHERE link.post_id=post.id AND link.department_id=post.department_id AND link.link_type<>'wiki' AND ${visibleSongLink} AND ${visibleGroupLink}), '[]'::json)`;
    const result = await pool.query<{ id: string; groupId: string | null; canEdit: boolean }>(
      `SELECT post.id,post.title,post.body,post.body_format AS "bodyFormat",post.created_at AS "createdAt",post.author_user_id AS "authorId",author.display_name AS "authorName",
              CASE WHEN ${effectivePublicationSql("post")}<=now() THEN ${effectivePublicationSql("post")} END AS "publishedAt",
              post.edited_at AS "editedAt",
              CASE WHEN post.author_user_id=$2 AND NOT $3::boolean
                   THEN ${effectivePublicationSql("post")} + edit_settings.author_edit_window_minutes * interval '1 minute' END AS "editableUntil",
              ($3::boolean OR (post.author_user_id=$2 AND post.expired_at IS NULL
                 AND (post.expires_at IS NULL OR post.expires_at>now())
                 AND (edit_settings.author_edit_window_minutes IS NULL OR
                   ${effectivePublicationSql("post")} + edit_settings.author_edit_window_minutes * interval '1 minute'>now()))) AS "canEdit",
              ((post.author_user_id=$2 OR $3::boolean) AND COALESCE(post.publish_at>now(),false)
                 AND post.expired_at IS NULL AND (post.expires_at IS NULL OR post.expires_at>now())) AS "canPublish",
              (SELECT count(*)::int FROM community_post_likes like_row WHERE like_row.post_id=post.id AND like_row.reaction_type='like') AS "likeCount",
              EXISTS (SELECT 1 FROM community_post_likes like_row WHERE like_row.post_id=post.id AND like_row.user_id=$2 AND like_row.reaction_type='like') AS "likedByMe",
              (SELECT reaction_type FROM community_post_likes like_row WHERE like_row.post_id=post.id AND like_row.user_id=$2) AS "myReaction",
              COALESCE((SELECT json_object_agg(reaction_type,reaction_count) FROM (SELECT reaction_type,count(*)::int AS reaction_count FROM community_post_likes WHERE post_id=post.id GROUP BY reaction_type) reaction_rows), '{}'::json) AS reactions,
              post.publish_at AS "publishAt",post.expires_at AS "expiresAt",post.expired_at AS "expiredAt",post.comments_enabled AS "commentsEnabled",post.group_id AS "groupId",post.visibility,
              linked_group.name AS "groupName",${publicPostAudience("post")} AS "publicAudience",
              COALESCE((SELECT json_agg(json_build_object('id',attachment.id,'filename',attachment.filename,'contentType',attachment.content_type,'url','/api/modules/community-feed/attachments/'||attachment.id) ORDER BY attachment.created_at,attachment.id) FROM community_post_attachments attachment WHERE attachment.post_id=post.id AND attachment.department_id=post.department_id), '[]'::json) AS attachments,
              ${visibleLinks} AS links,
              (post.author_user_id=$2 OR $3) AS "canDelete",
              COALESCE((SELECT json_agg(json_build_object(
                'id',comment.id,'body',comment.body,'authorId',comment.author_user_id,
                'authorName',comment_author.display_name,'createdAt',comment.created_at
              ) ORDER BY comment.created_at,comment.id)
                FROM community_post_comments comment JOIN app_users comment_author ON comment_author.id=comment.author_user_id
               WHERE comment.post_id=post.id), '[]'::json) AS comments
         FROM community_posts post JOIN app_users author ON author.id=post.author_user_id
         LEFT JOIN church_groups linked_group ON linked_group.id=post.group_id AND linked_group.department_id=post.department_id
         LEFT JOIN community_feed_edit_settings edit_settings ON edit_settings.department_id=post.department_id
        WHERE post.department_id=$1 AND (COALESCE($4,'all')='expired' AND post.expired_at IS NOT NULL OR COALESCE($4,'all')<>'expired' AND post.expired_at IS NULL AND (post.expires_at IS NULL OR post.expires_at>now()))
          AND (post.publish_at IS NULL OR post.publish_at<=now() OR post.author_user_id=$2 OR $3)
          AND ${groupAccess("post", 2, 3)}
          AND (COALESCE($4,'all')<>'mine' OR post.author_user_id=$2)
          AND (COALESCE($4,'all')<>'groups' OR post.group_id IS NOT NULL)
          AND (COALESCE($4,'all')<>'following' OR EXISTS (SELECT 1 FROM community_post_subscriptions subscription WHERE subscription.user_id=$2 AND subscription.department_id=$1 AND subscription.group_id=post.group_id))
          AND ($5::uuid IS NULL OR post.group_id=$5)
          AND (CASE WHEN $4='hidden' THEN EXISTS (SELECT 1 FROM community_post_hidden hidden_row WHERE hidden_row.post_id=post.id AND hidden_row.user_id=$2) WHEN $4='expired' THEN TRUE ELSE NOT EXISTS (SELECT 1 FROM community_post_hidden hidden_row WHERE hidden_row.post_id=post.id AND hidden_row.user_id=$2) END)
          AND (post.id=$6::uuid OR (
            ($7::text IS NULL OR strpos(lower(post.title),lower($7))>0 OR strpos(lower(post.body),lower($7))>0)
            AND ${feedPostDateBoundsSql("post", 8, 9)}
            AND ($10::uuid IS NULL OR post.author_user_id=$10)
            AND ($11::text IS NULL OR post.visibility=$11)
          ))
        ORDER BY (post.id=$6::uuid) DESC NULLS LAST,${effectivePublicationSql("post")} DESC,post.id DESC LIMIT 100`,
      [departmentId, currentUserId, request.activeDepartmentRole === "site_admin", request.query.scope ?? "all", request.query.groupId ?? null, request.query.postId ?? null, request.query.q?.trim() || null,
        from ?? null, through ?? null, authorId ?? null, visibility ?? null, ...(wikiSchema.rows[0]?.present ? [canReadRestrictedWiki] : [])],
    );
    const editableGroups = [...new Set(result.rows.flatMap(post => post.canEdit && post.groupId ? [post.groupId] : []))];
    const capabilities = await readGroupPostCapabilities(pool, departmentId, currentUserId, editableGroups);
    reply.header("Cache-Control", "private, no-store");
    return result.rows.map(post => {
      const capability = post.groupId ? capabilities.get(post.groupId) : undefined;
      return {
        ...post,
        canChangeVisibility: post.canEdit && post.groupId !== null,
        maximumVisibility: !post.groupId || (capability?.canPost && capability.policy.maxVisibility === "location")
          ? "location" : "members",
      };
    });
  });

  app.get<{ Querystring: { type: "person" | "group" | "wiki" | "song"; q?: string } }>("/api/modules/community-feed/entities", {
    schema: { querystring: { type: "object", additionalProperties: false, required: ["type"], properties: { type: { type: "string", enum: ["person", "group", "wiki", "song"] }, q: { type: "string", maxLength: 80 } } } },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    reply.header("Cache-Control", "private, no-store");
    const term = `%${(request.query.q ?? "").trim().replace(/[%_\\]/g, "\\$&")}%`;
    const peoplePermissions = request.activeDepartmentPermissions ?? [];
    if (request.query.type === "person" && request.activeDepartmentRole !== "site_admin" && !peoplePermissions.includes("people_view_private") && !peoplePermissions.includes("people_manage")) return reply.code(403).send({ error: "Private People access is required to search people for Community Feed mentions." });
    const isWikiManager = request.activeDepartmentRole === "site_admin" || (request.activeDepartmentModulePermissions?.wiki ?? []).includes("manage");
    if (request.query.type === "wiki") {
      try {
        return (await pool.query(
          `SELECT page.id,page.title AS label FROM wiki_pages page
            WHERE page.department_id=$1 AND page.status='active' AND page.title ILIKE $2
              AND ($3::boolean OR page.audience='location' OR (page.audience='group'
                AND smart_church_group_visible(page.audience_group_id,page.department_id,$4) AND EXISTS (
                SELECT 1 FROM group_members member JOIN department_memberships membership ON membership.contact_id=member.contact_id AND membership.department_id=page.department_id
                 WHERE member.group_id=page.audience_group_id AND member.status='active' AND membership.user_id=$4
              )))
            ORDER BY page.title LIMIT 12`, [departmentId, term, isWikiManager, request.authenticatedUser!.id],
        )).rows;
      } catch { return []; }
    }
    const queries = {
      person: `SELECT id, trim(first_name||' '||last_name) AS label FROM contacts WHERE department_id=$1 AND status='member' AND (first_name ILIKE $2 OR last_name ILIKE $2) ORDER BY last_name,first_name LIMIT 12`,
      group: `SELECT id,name AS label FROM church_groups
        WHERE department_id=$1 AND status='active' AND name ILIKE $2
          AND smart_church_group_visible(id,department_id,$3) ORDER BY name LIMIT 12`,
      song: `SELECT song.id,song.title AS label FROM worship_songs song WHERE song.active AND song.title ILIKE $2 AND ${worshipSongCategoryAccessSql("song", "$1", "$3", "view")} ORDER BY song.title LIMIT 12`,
    };
    const bindings = request.query.type === "person" ? [departmentId, term] : [departmentId, term, request.authenticatedUser!.id];
    try { return (await pool.query(queries[request.query.type], bindings)).rows; }
    catch (error) {
      if (request.query.type === "song") return [];
      throw error;
    }
  });

  app.post<{ Params: { postId: string }; Body: { type: "person" | "group" | "wiki" | "song"; entityId: string } }>("/api/modules/community-feed/posts/:postId/links", {
    schema: { params: { type: "object", required: ["postId"], properties: { postId: { type: "string", format: "uuid" } } }, body: { type: "object", additionalProperties: false, required: ["type", "entityId"], properties: { type: { type: "string", enum: ["person", "group", "wiki", "song"] }, entityId: { type: "string", format: "uuid" } } } },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const lookups = {
      person: "SELECT trim(first_name||' '||last_name) AS label FROM contacts WHERE id=$1 AND department_id=$2 AND status='member'",
      group: "SELECT name AS label FROM church_groups WHERE id=$1 AND department_id=$2 AND status='active' AND smart_church_group_visible(id,department_id,$3)",
      song: `SELECT song.title AS label FROM worship_songs song WHERE song.id=$1 AND song.active AND ${worshipSongCategoryAccessSql("song", "$2", "$3", "view")}`,
    };
    const isWikiManager = request.activeDepartmentRole === "site_admin" || (request.activeDepartmentModulePermissions?.wiki ?? []).includes("manage");
    const lookup = request.body.type === "wiki"
      ? `SELECT page.title AS label FROM wiki_pages page WHERE page.id=$1 AND page.department_id=$2 AND page.status='active'
          AND ($3::boolean OR page.audience='location' OR (page.audience='group'
            AND smart_church_group_visible(page.audience_group_id,page.department_id,$4) AND EXISTS (
            SELECT 1 FROM group_members member JOIN department_memberships membership ON membership.contact_id=member.contact_id AND membership.department_id=page.department_id
             WHERE member.group_id=page.audience_group_id AND member.status='active' AND membership.user_id=$4
          )))`
      : lookups[request.body.type as "person" | "group" | "song"];
    const lookupParams: Array<string | boolean> = [request.body.entityId, departmentId];
    if (request.body.type === "wiki") lookupParams.push(isWikiManager, request.authenticatedUser!.id);
    if (request.body.type === "song" || request.body.type === "group") lookupParams.push(request.authenticatedUser!.id);
    const entity = await pool.query<{ label: string }>(lookup, lookupParams);
    if (!entity.rowCount) return reply.code(404).send({ error: "Choose an active item from this location." });
    return withPostEdit(request, reply, departmentId, request.params.postId, async client => {
      const result = await client.query(
        `INSERT INTO community_post_links(post_id,department_id,link_type,entity_id,label)
         VALUES($1,$2,$3,$4,$5)
         ON CONFLICT(post_id,link_type,entity_id) DO NOTHING RETURNING post_id`,
        [request.params.postId, departmentId, request.body.type, request.body.entityId, entity.rows[0].label],
      );
      if (!result.rowCount) {
        reply.code(404);
        return { error: "This post could not be found or you cannot edit it." };
      }
      reply.code(201);
      return { type: request.body.type, id: request.body.entityId, label: entity.rows[0].label };
    });
  });

  app.post<{ Params: { postId: string }; Body: { filename: string; contentType: string; data: string } }>("/api/modules/community-feed/posts/:postId/attachments", {
    bodyLimit: 1_500_000,
    schema: { params: { type: "object", required: ["postId"], properties: { postId: { type: "string", format: "uuid" } } }, body: { type: "object", additionalProperties: false, required: ["filename", "contentType", "data"], properties: { filename: { type: "string", minLength: 1, maxLength: 180 }, contentType: { type: "string", enum: ["image/jpeg", "image/png", "image/gif", "image/webp", "application/pdf", "text/plain"] }, data: { type: "string", maxLength: 1_400_000 } } } },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const safeName = request.body.filename.replace(/[\\/\u0000-\u001f]/g, "_").trim().slice(0, 180) || "attachment";
    const data = request.body.data.replace(/^data:[^;,]+;base64,/, "");
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(data) || data.length % 4 !== 0) return reply.code(400).send({ error: "The attachment data is invalid." });
    const bytes = Buffer.from(data, "base64");
    if (!bytes.length || bytes.length > 1_048_576) return reply.code(413).send({ error: "Attachments must be 1 MiB or smaller." });
    const type = request.body.contentType;
    const signatures: Record<string, boolean> = {
      "image/jpeg": bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
      "image/png": bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
      "image/gif": bytes.subarray(0, 3).toString("ascii") === "GIF",
      "image/webp": bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP",
      "application/pdf": bytes.subarray(0, 5).toString("ascii") === "%PDF-",
      "text/plain": !bytes.includes(0),
    };
    if (!signatures[type]) return reply.code(400).send({ error: "The file contents do not match an allowed file type." });
    return withPostEdit(request, reply, departmentId, request.params.postId, async (client, post) => {
      if (post.expiredAt || (post.expiresAt && post.expiresAt <= new Date())) {
        reply.code(409);
        return { error: "This post has expired." };
      }
      const count = await client.query("SELECT count(*)::int AS count FROM community_post_attachments WHERE department_id=$1 AND post_id=$2",
        [departmentId, request.params.postId]);
      if (count.rows[0].count >= 5) {
        reply.code(400);
        return { error: "A post can have up to five attachments." };
      }
      const id = randomUUID();
      await client.query(
        "INSERT INTO community_post_attachments(id,post_id,department_id,uploaded_by,filename,content_type,content) VALUES($1,$2,$3,$4,$5,$6,$7)",
        [id, request.params.postId, departmentId, request.authenticatedUser!.id, safeName, type, bytes],
      );
      reply.code(201);
      return { id, filename: safeName, contentType: type, url: `/api/modules/community-feed/attachments/${id}` };
    });
  });

  app.get<{ Params: { attachmentId: string } }>("/api/modules/community-feed/attachments/:attachmentId", {
    schema: { params: { type: "object", required: ["attachmentId"], properties: { attachmentId: { type: "string", format: "uuid" } } } },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const result = await pool.query<{ content: Buffer; content_type: string; filename: string }>(
      `SELECT attachment.content,attachment.content_type,attachment.filename FROM community_post_attachments attachment JOIN community_posts post ON post.id=attachment.post_id
       WHERE attachment.id=$1 AND attachment.department_id=$2 AND post.expired_at IS NULL AND (post.expires_at IS NULL OR post.expires_at>now()) AND (post.publish_at IS NULL OR post.publish_at<=now() OR post.author_user_id=$3 OR $4) AND ${groupAccess("post", 3, 4)}`,
      [request.params.attachmentId, departmentId, request.authenticatedUser!.id, request.activeDepartmentRole === "site_admin"],
    );
    if (!result.rowCount) return reply.code(404).send({ error: "Attachment not found." });
    reply.header("content-type", result.rows[0].content_type).header("content-disposition", `inline; filename*=UTF-8''${encodeURIComponent(result.rows[0].filename)}`).header("x-content-type-options", "nosniff").header("cache-control", "private, no-store");
    return reply.send(result.rows[0].content);
  });

  app.post<{ Params: { postId: string } }>("/api/modules/community-feed/posts/:postId/hide", {
    schema: { params: { type: "object", required: ["postId"], properties: { postId: { type: "string", format: "uuid" } } } },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const result = await pool.query(
      `INSERT INTO community_post_hidden(post_id,user_id)
       SELECT post.id,$3 FROM community_posts post WHERE post.id=$1 AND post.department_id=$2 AND ${groupAccess("post", 3, 4)}
       ON CONFLICT(post_id,user_id) DO UPDATE SET hidden_at=now() RETURNING post_id`,
      [request.params.postId, departmentId, request.authenticatedUser!.id, request.activeDepartmentRole === "site_admin"],
    );
    if (!result.rowCount) return reply.code(404).send({ error: "This post could not be found." });
    return { hidden: true };
  });

  app.delete<{ Params: { postId: string } }>("/api/modules/community-feed/posts/:postId/hide", {
    schema: { params: { type: "object", required: ["postId"], properties: { postId: { type: "string", format: "uuid" } } } },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    await pool.query(
      `DELETE FROM community_post_hidden hidden_row USING community_posts post
        WHERE hidden_row.post_id=post.id AND hidden_row.post_id=$1 AND post.department_id=$2 AND hidden_row.user_id=$3`,
      [request.params.postId, departmentId, request.authenticatedUser!.id],
    );
    return { hidden: false };
  });

  app.post<{ Params: { postId: string }; Body: { reason: "spam" | "inappropriate" | "harmful" | "other"; details?: string } }>("/api/modules/community-feed/posts/:postId/reports", {
    schema: {
      params: { type: "object", required: ["postId"], properties: { postId: { type: "string", format: "uuid" } } },
      body: { type: "object", additionalProperties: false, required: ["reason"], properties: { reason: { type: "string", enum: ["spam", "inappropriate", "harmful", "other"] }, details: { type: "string", maxLength: 500 } } },
    },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const result = await pool.query(
      `INSERT INTO community_post_reports(id,department_id,post_id,reporter_user_id,reason,details)
       SELECT $1,post.department_id,post.id,$3,$5,$6 FROM community_posts post
        WHERE post.id=$2 AND post.department_id=$4 AND post.author_user_id<>$3
          AND (post.publish_at IS NULL OR post.publish_at<=now()) AND ${groupAccess("post", 3, 7)}
       ON CONFLICT(post_id,reporter_user_id) DO NOTHING RETURNING id`,
      [randomUUID(), request.params.postId, request.authenticatedUser!.id, departmentId, request.body.reason, request.body.details?.trim() ?? "", request.activeDepartmentRole === "site_admin"],
    );
    if (!result.rowCount) return reply.code(409).send({ error: "This post cannot be reported again." });
    realtime.publish("module:community-feed:changed", departmentId, { action: "reported" });
    return reply.code(201).send({ submitted: true });
  });

  app.get<{ Querystring: { status?: "open" | "dismissed" | "actioned" } }>("/api/modules/community-feed/reports", {
    schema: { querystring: { type: "object", additionalProperties: false, properties: { status: { type: "string", enum: ["open", "dismissed", "actioned"] } } } },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    if (request.activeDepartmentRole !== "site_admin" && !(request.activeDepartmentModulePermissions?.["community-feed"] ?? []).includes("moderate")) return reply.code(403).send({ error: "Community Feed moderator access is required to review post reports." });
    const result = await pool.query(
      `SELECT report.id,report.post_id AS "postId",post.title,post.body,post.author_user_id AS "authorId",author.display_name AS "authorName",
              report.reporter_user_id AS "reporterId",reporter.display_name AS "reporterName",report.reason,report.details,report.status,
              report.created_at AS "createdAt",report.reviewed_at AS "reviewedAt"
         FROM community_post_reports report JOIN community_posts post ON post.id=report.post_id AND post.department_id=report.department_id
         JOIN app_users author ON author.id=post.author_user_id JOIN app_users reporter ON reporter.id=report.reporter_user_id
        WHERE report.department_id=$1 AND ($2::text IS NULL OR report.status=$2)
          AND ${groupAccess("post", 3, 4)}
        ORDER BY (report.status='open') DESC,report.created_at DESC LIMIT 300`,
      [departmentId, request.query.status ?? null, request.authenticatedUser!.id, request.activeDepartmentRole === "site_admin"],
    );
    return reply.header("Cache-Control", "private, no-store").send(result.rows);
  });

  app.patch<{ Params: { reportId: string }; Body: { status: "dismissed" | "actioned" } }>("/api/modules/community-feed/reports/:reportId", {
    schema: {
      params: { type: "object", required: ["reportId"], properties: { reportId: { type: "string", format: "uuid" } } },
      body: { type: "object", additionalProperties: false, required: ["status"], properties: { status: { type: "string", enum: ["dismissed", "actioned"] } } },
    },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    if (request.activeDepartmentRole !== "site_admin" && !(request.activeDepartmentModulePermissions?.["community-feed"] ?? []).includes("moderate")) return reply.code(403).send({ error: "Community Feed moderator access is required to review post reports." });
    const result = await pool.query(
      `UPDATE community_post_reports report SET status=$3,reviewed_by=$4,reviewed_at=now()
         FROM community_posts post
        WHERE report.id=$1 AND report.department_id=$2 AND post.id=report.post_id AND post.department_id=report.department_id
          AND ${groupAccess("post", 5, 6)}
        RETURNING report.post_id`,
      [request.params.reportId, departmentId, request.body.status, request.authenticatedUser!.id, request.authenticatedUser!.id, request.activeDepartmentRole === "site_admin"],
    );
    if (!result.rowCount) return reply.code(404).send({ error: "Post report not found." });
    realtime.publish("module:community-feed:changed", departmentId, { action: "report-reviewed" });
    return { reviewed: true, status: request.body.status };
  });

  app.post<{ Body: { title?: string; body: string; bodyFormat?: "plain" | "formatted"; mentions?: string[]; publishAt?: string | null; expiresAt?: string | null; commentsEnabled?: boolean; groupId?: string | null; visibility?: PostAudience } }>("/api/modules/community-feed/posts", {
    schema: { body: { type: "object", additionalProperties: false, required: ["body"], properties: { title: { type: "string", maxLength: 120 }, body: { type: "string", minLength: 1, maxLength: 4000 }, bodyFormat: { type: "string", enum: ["plain", "formatted"] }, mentions: { type: "array", uniqueItems: true, maxItems: 20, items: { type: "string", format: "uuid" } }, publishAt: { type: ["string", "null"], format: "date-time" }, expiresAt: { type: ["string", "null"], format: "date-time" }, commentsEnabled: { type: "boolean" }, groupId: { type: ["string", "null"], format: "uuid" }, visibility: { type: "string", enum: postAudiences } } } },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const body = request.body.body.trim();
    if (!body) return reply.code(400).send({ error: "Write something before publishing." });
    const publishAt = request.body.publishAt ? new Date(request.body.publishAt) : null;
    if (publishAt && !Number.isFinite(publishAt.getTime())) return reply.code(400).send({ error: "Choose a valid publication date and time." });
    const expiresAt = request.body.expiresAt ? new Date(request.body.expiresAt) : null;
    if (expiresAt && (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Math.max(Date.now(), publishAt?.getTime() ?? 0))) return reply.code(400).send({ error: "Choose an expiry time after publication." });
    const groupId = request.body.groupId ?? null;
    const mentionIds = request.body.mentions ?? [];
    if (mentionIds.length) {
      const peoplePermissions = request.activeDepartmentPermissions ?? [];
      if (request.activeDepartmentRole !== "site_admin" && !peoplePermissions.includes("people_view_private") && !peoplePermissions.includes("people_manage")) return reply.code(403).send({ error: "Private People access is required to mention people in Community Feed posts." });
      const mentionedPeople = await pool.query<{ id: string; label: string }>("SELECT id,trim(first_name||' '||last_name) AS label FROM contacts WHERE department_id=$1 AND status='member' AND id=ANY($2::uuid[])", [departmentId, mentionIds]);
      if (mentionedPeople.rowCount !== mentionIds.length || mentionedPeople.rows.some((person) => !body.includes(`@${person.label}`))) return reply.code(400).send({ error: "Choose active location members and include each selected name in the post text." });
    }
    if (!groupId && request.body.visibility && request.body.visibility !== "location") {
      return reply.code(400).send({ error: "Choose a group for this post audience." });
    }
    const authorId = request.authenticatedUser!.id;
    const postId = randomUUID();
    const client = await pool.connect();
    let saved: {
      id: string; title: string; body: string; bodyFormat: "plain" | "formatted"; createdAt: Date; authorId: string;
      publishAt: Date | null; expiresAt: Date | null; commentsEnabled: boolean; groupId: string | null;
      visibility: PostAudience; publicAudience: boolean; authorName: string;
    };
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "This location is currently read-only." });
      }
      let visibility = request.body.visibility ?? "location";
      let commentsEnabled = request.body.commentsEnabled ?? true;
      if (groupId) {
        const capabilities = await readGroupPostCapabilities(client, departmentId, authorId, [groupId], true);
        const capability = capabilities.get(groupId.toLowerCase());
        if (!capability?.canPost) {
          await client.query("ROLLBACK");
          return reply.code(403).send({ error: "You cannot create posts in this group." });
        }
        visibility = request.body.visibility ?? capability.policy.defaultVisibility;
        commentsEnabled = request.body.commentsEnabled ?? capability.policy.defaultCommentsEnabled;
        if (visibility !== "members" && capability.policy.maxVisibility === "members") {
          await client.query("ROLLBACK");
          return reply.code(400).send({ error: "This group's posts can only be shared with group members." });
        }
      }
      const { rows: [post] } = await client.query<Omit<typeof saved, "authorName">>(
        `INSERT INTO community_posts (id,department_id,author_user_id,title,body,publish_at,expires_at,comments_enabled,group_id,visibility,body_format)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         RETURNING id,title,body,body_format AS "bodyFormat",created_at AS "createdAt",author_user_id AS "authorId",
                   publish_at AS "publishAt",expires_at AS "expiresAt",comments_enabled AS "commentsEnabled",group_id AS "groupId",visibility,
                   ${publicPostAudience("community_posts")} AS "publicAudience"`,
        [postId, departmentId, authorId, request.body.title?.trim() ?? "", body, publishAt, expiresAt, commentsEnabled,
          groupId, visibility, request.body.bodyFormat ?? "plain"],
      );
      if (expiresAt) await client.query(
        "INSERT INTO community_post_lifecycle_audit(id,department_id,post_id,actor_user_id,action,details) VALUES($1,$2,$3,$4,'expiry_scheduled',$5::jsonb)",
        [randomUUID(), departmentId, postId, authorId, JSON.stringify({ expiresAt: expiresAt.toISOString() })],
      );
      if (mentionIds.length) await client.query(
        "INSERT INTO community_post_mentions(department_id,post_id,contact_id) SELECT $1,$2,contact_id FROM unnest($3::uuid[]) AS mentions(contact_id) ON CONFLICT DO NOTHING",
        [departmentId, postId, mentionIds],
      );
      if (groupId) await queuePostAlerts(client, departmentId, postId);
      const { rows: [author] } = await client.query<{ display_name: string }>("SELECT display_name FROM app_users WHERE id=$1", [authorId]);
      saved = { ...post, authorName: author.display_name };
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    const post = { ...saved, likeCount: 0, likedByMe: false, myReaction: null, reactions: {}, canDelete: true, comments: [] };
    if (!publishAt || publishAt.getTime() <= Date.now()) {
      await createMentionNotifications(String(post.id), departmentId, request.authenticatedUser!.id, mentionIds);
      if (publishAt && mentionIds.length) await pool.query("UPDATE community_posts SET mentions_notified_at=now() WHERE id=$1 AND department_id=$2", [post.id, departmentId]);
    }
    realtime.publish("module:community-feed:changed", departmentId, { action: "created" });
    return reply.code(201).send(post);
  });

  app.patch<{ Params: { postId: string }; Body: { expiresAt: string | null } }>("/api/modules/community-feed/posts/:postId/expiration", {
    schema: { params: { type: "object", required: ["postId"], properties: { postId: { type: "string", format: "uuid" } } }, body: { type: "object", additionalProperties: false, required: ["expiresAt"], properties: { expiresAt: { anyOf: [{ type: "string", format: "date-time" }, { type: "null" }] } } } },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const expiresAt = request.body.expiresAt ? new Date(request.body.expiresAt) : null;
    if (expiresAt && (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now())) return reply.code(400).send({ error: "Choose a future expiry time." });
    const response = await withPostEdit(request, reply, departmentId, request.params.postId, async (client, post) => {
      if (post.expiredAt) {
        reply.code(404);
        return { error: "This post could not be found or you cannot edit it." };
      }
      if (expiresAt && post.publishAt && expiresAt <= post.publishAt) {
        reply.code(400);
        return { error: "Expiry must be after the scheduled publication time." };
      }
      const previous = post.expiresAt?.toISOString() ?? null;
      const next = expiresAt?.toISOString() ?? null;
      if (previous === next) return { expiresAt: next };
      await client.query(
        `UPDATE community_posts SET expires_at=$3,edited_at=${editedPostTime},updated_at=clock_timestamp() WHERE id=$1 AND department_id=$2`,
        [request.params.postId, departmentId, expiresAt],
      );
      await client.query(
        "INSERT INTO community_post_lifecycle_audit(id,department_id,post_id,actor_user_id,action,details) VALUES($1,$2,$3,$4,$5,$6::jsonb)",
        [randomUUID(), departmentId, request.params.postId, request.authenticatedUser!.id,
          !next ? "expiry_cancelled" : !previous ? "expiry_scheduled" : "expiry_changed",
          JSON.stringify({ previousExpiresAt: previous, expiresAt: next })],
      );
      return { expiresAt: next };
    });
    if (reply.statusCode < 400) realtime.publish("module:community-feed:changed", departmentId, {
      action: "expiry-updated",
    });
    return response;
  });

  app.post<{ Params: { postId: string } }>("/api/modules/community-feed/posts/:postId/publish", {
    schema: { params: { type: "object", required: ["postId"], properties: { postId: { type: "string", format: "uuid" } } } },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const response = await withPostEdit(request, reply, departmentId, request.params.postId, async (client, post) => {
      const { rows: [published] } = await client.query<{ published_at: Date }>(
        `UPDATE community_posts SET publish_at=NULL,published_at=clock_timestamp(),updated_at=clock_timestamp()
          WHERE id=$1 AND department_id=$2 AND publish_at>clock_timestamp()
            AND expired_at IS NULL AND (expires_at IS NULL OR expires_at>clock_timestamp()) RETURNING published_at`,
        [post.id, departmentId],
      );
      if (!published) {
        reply.code(409);
        return { error: "Only a scheduled post can be published early." };
      }
      const mentions = await client.query<{ contact_id: string }>(
        "SELECT contact_id::text FROM community_post_mentions WHERE department_id=$1 AND post_id=$2",
        [departmentId, post.id],
      );
      await createMentionNotifications(post.id, departmentId, post.authorId, mentions.rows.map(mention => mention.contact_id), client);
      if (post.groupId) await queuePostAlerts(client, departmentId, post.id);
      return { published: true, publishedAt: published.published_at };
    });
    if (reply.statusCode < 400) realtime.publish("module:community-feed:changed", departmentId, {
      action: "published",
    });
    return response;
  });

  app.patch<{ Params: { postId: string }; Body: { title: string; body: string; bodyFormat?: "plain" | "formatted" } }>("/api/modules/community-feed/posts/:postId", {
    schema: {
      params: { type: "object", required: ["postId"], properties: { postId: { type: "string", format: "uuid" } } },
      body: { type: "object", additionalProperties: false, required: ["title", "body"], properties: { title: { type: "string", maxLength: 120 }, body: { type: "string", minLength: 1, maxLength: 4000 }, bodyFormat: { type: "string", enum: ["plain", "formatted"] } } },
    },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const body = request.body.body.trim();
    if (!body) return reply.code(400).send({ error: "Write something before saving the post." });
    const response = await withPostEdit(request, reply, departmentId, request.params.postId, async client => {
      await client.query(
        `UPDATE community_posts SET title=$3,body=$4,body_format=COALESCE($5,body_format),
                edited_at=${editedPostTime},updated_at=clock_timestamp()
          WHERE id=$1 AND department_id=$2
            AND (title,body,body_format) IS DISTINCT FROM ($3,$4,COALESCE($5,body_format))`,
        [request.params.postId, departmentId, request.body.title.trim(), body, request.body.bodyFormat ?? null],
      );
      return { updated: true };
    });
    if (reply.statusCode < 400) realtime.publish("module:community-feed:changed", departmentId, {
      action: "edited",
    });
    return response;
  });

  app.patch<{ Params: { postId: string }; Body: { visibility: PostAudience } }>(
    "/api/modules/community-feed/posts/:postId/visibility",
    { schema: {
      params: { type: "object", required: ["postId"], properties: { postId: { type: "string", format: "uuid" } } },
      body: { type: "object", additionalProperties: false, required: ["visibility"],
        properties: { visibility: { type: "string", enum: postAudiences } } },
    } },
    async (request, reply) => {
      if (!pool || !isDatabaseReady()) return unavailable(reply);
      if (!validateMutation(request, reply)) return reply;
      const departmentId = await resolveDepartmentId(request, reply);
      if (!departmentId) return reply;
      const { postId } = request.params;
      const { visibility } = request.body;
      const response = await withPostEdit(request, reply, departmentId, postId, async (client, post, audience) => {
        if (!post.groupId) {
          reply.code(400);
          return { error: "Only a group post can change its audience." };
        }
        if (post.visibility === visibility) return { visibility, editedAt: post.editedAt };
        if (visibility !== "members") {
          if (audience?.groupId !== post.groupId || !audience.canPost) {
            reply.code(403);
            return { error: "You need permission to post in this group to choose a wider post audience." };
          }
          if (audience.maximumVisibility !== "location") {
            reply.code(400);
            return { error: "This group's posts can only be shared with group members." };
          }
        }
        const { rows: [updated] } = await client.query<{ edited_at: Date | null }>(
          `UPDATE community_posts SET visibility=$3,edited_at=${editedPostTime},updated_at=clock_timestamp()
            WHERE id=$1 AND department_id=$2 RETURNING edited_at`,
          [postId, departmentId, visibility],
        );
        return { visibility, editedAt: updated.edited_at };
      }, visibility !== "members");
      if (reply.statusCode < 400) realtime.publish("module:community-feed:changed", departmentId, {
        action: "visibility-updated",
      });
      return response;
    },
  );

  app.patch<{ Params: { postId: string }; Body: { commentsEnabled: boolean } }>("/api/modules/community-feed/posts/:postId/comments", {
    schema: {
      params: { type: "object", required: ["postId"], properties: { postId: { type: "string", format: "uuid" } } },
      body: { type: "object", additionalProperties: false, required: ["commentsEnabled"], properties: { commentsEnabled: { type: "boolean" } } },
    },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const response = await withPostEdit(request, reply, departmentId, request.params.postId, async client => {
      await client.query(
        `UPDATE community_posts SET comments_enabled=$3,edited_at=${editedPostTime},updated_at=clock_timestamp()
          WHERE id=$1 AND department_id=$2 AND comments_enabled IS DISTINCT FROM $3`,
        [request.params.postId, departmentId, request.body.commentsEnabled],
      );
      return { commentsEnabled: request.body.commentsEnabled };
    });
    if (reply.statusCode < 400) realtime.publish("module:community-feed:changed", departmentId, {
      action: "edited",
    });
    return response;
  });

  app.post<{ Params: { postId: string } }>("/api/modules/community-feed/posts/:postId/likes", {
    schema: { params: { type: "object", required: ["postId"], properties: { postId: { type: "string", format: "uuid" } } } },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const result = await pool.query(
      `INSERT INTO community_post_likes (post_id,user_id,reaction_type)
       SELECT post.id,$3,'like' FROM community_posts post WHERE post.id=$1 AND post.department_id=$2 AND post.expired_at IS NULL AND (post.expires_at IS NULL OR post.expires_at>now()) AND (post.publish_at IS NULL OR post.publish_at<=now()) AND ${groupAccess("post", 3, 4)}
       ON CONFLICT (post_id,user_id) DO UPDATE SET reaction_type='like',created_at=now() RETURNING post_id`,
      [request.params.postId, departmentId, request.authenticatedUser!.id, request.activeDepartmentRole === "site_admin"],
    );
    if (!result.rowCount) return reply.code(404).send({ error: "This post could not be found or is not published yet." });
    await createFeedNotifications(request.params.postId, departmentId, request.authenticatedUser!.id, "reaction");
    return { liked: true };
  });

  app.delete<{ Params: { postId: string } }>("/api/modules/community-feed/posts/:postId/likes", {
    schema: { params: { type: "object", required: ["postId"], properties: { postId: { type: "string", format: "uuid" } } } },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    await pool.query(
      `DELETE FROM community_post_likes like_row USING community_posts post
        WHERE like_row.post_id=post.id AND post.id=$1 AND post.department_id=$2 AND like_row.user_id=$3 AND like_row.reaction_type='like' AND ${groupAccess("post", 3, 4)}`,
      [request.params.postId, departmentId, request.authenticatedUser!.id, request.activeDepartmentRole === "site_admin"],
    );
    return { liked: false };
  });

  app.post<{ Params: { postId: string }; Body: { reaction: "like" | "love" | "pray" | "celebrate" } }>("/api/modules/community-feed/posts/:postId/reactions", {
    schema: {
      params: { type: "object", required: ["postId"], properties: { postId: { type: "string", format: "uuid" } } },
      body: { type: "object", additionalProperties: false, required: ["reaction"], properties: { reaction: { type: "string", enum: ["like", "love", "pray", "celebrate"] } } },
    },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const result = await pool.query(
      `INSERT INTO community_post_likes(post_id,user_id,reaction_type)
       SELECT post.id,$3,$4 FROM community_posts post
        WHERE post.id=$1 AND post.department_id=$2 AND post.expired_at IS NULL AND (post.expires_at IS NULL OR post.expires_at>now()) AND (post.publish_at IS NULL OR post.publish_at<=now()) AND ${groupAccess("post", 3, 5)}
       ON CONFLICT(post_id,user_id) DO UPDATE SET reaction_type=EXCLUDED.reaction_type,created_at=now()
       RETURNING post_id`,
      [request.params.postId, departmentId, request.authenticatedUser!.id, request.body.reaction, request.activeDepartmentRole === "site_admin"],
    );
    if (!result.rowCount) return reply.code(404).send({ error: "This post could not be found." });
    await createFeedNotifications(request.params.postId, departmentId, request.authenticatedUser!.id, "reaction");
    return { reaction: request.body.reaction };
  });

  app.delete<{ Params: { postId: string } }>("/api/modules/community-feed/posts/:postId/reactions", {
    schema: { params: { type: "object", required: ["postId"], properties: { postId: { type: "string", format: "uuid" } } } },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    await pool.query(
      `DELETE FROM community_post_likes reaction USING community_posts post
        WHERE reaction.post_id=post.id AND post.id=$1 AND post.department_id=$2 AND reaction.user_id=$3 AND ${groupAccess("post", 3, 4)}`,
      [request.params.postId, departmentId, request.authenticatedUser!.id, request.activeDepartmentRole === "site_admin"],
    );
    return { reaction: null };
  });

  app.post<{ Params: { postId: string }; Body: { body: string; mentions?: string[] } }>("/api/modules/community-feed/posts/:postId/comments", {
    schema: {
      params: { type: "object", required: ["postId"], properties: { postId: { type: "string", format: "uuid" } } },
      body: { type: "object", additionalProperties: false, required: ["body"], properties: { body: { type: "string", minLength: 1, maxLength: 1000 }, mentions: { type: "array", maxItems: 20, uniqueItems: true, items: { type: "string", format: "uuid" } } } },
    },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const body = request.body.body.trim();
    if (!body) return reply.code(400).send({ error: "Write a comment before posting." });
    const mentionIds = [...new Set(request.body.mentions ?? [])];
    const peoplePermissions = request.activeDepartmentPermissions ?? [];
    if (mentionIds.length && request.activeDepartmentRole !== "site_admin" && !peoplePermissions.includes("people_view_private") && !peoplePermissions.includes("people_manage")) return reply.code(403).send({ error: "Private People access is required to mention people in Community Feed comments." });
    const result = await pool.query(
      `INSERT INTO community_post_comments (id,post_id,author_user_id,body)
       SELECT $1,post.id,$4,$5 FROM community_posts post WHERE post.id=$2 AND post.department_id=$3 AND post.expired_at IS NULL AND (post.expires_at IS NULL OR post.expires_at>now()) AND post.comments_enabled=TRUE AND (post.publish_at IS NULL OR post.publish_at<=now()) AND ${groupAccess("post", 4, 6)}
       RETURNING id,post_id AS "postId",body,author_user_id AS "authorId",created_at AS "createdAt"`,
      [randomUUID(), request.params.postId, departmentId, request.authenticatedUser!.id, body, request.activeDepartmentRole === "site_admin"],
    );
    if (!result.rowCount) return reply.code(404).send({ error: "This post could not be found." });
    if (mentionIds.length) await createCommentMentionNotifications(request.params.postId, String(result.rows[0].id), departmentId, request.authenticatedUser!.id, mentionIds, body);
    const author = await pool.query("SELECT display_name FROM app_users WHERE id=$1", [request.authenticatedUser!.id]);
    const comment = { ...result.rows[0], authorName: author.rows[0].display_name };
    await createFeedNotifications(request.params.postId, departmentId, request.authenticatedUser!.id, "comment", String(comment.id));
    realtime.publish("module:community-feed:changed", departmentId, { action: "commented" });
    return reply.code(201).send(comment);
  });

  app.delete<{ Params: { postId: string } }>("/api/modules/community-feed/posts/:postId", {
    schema: { params: { type: "object", required: ["postId"], properties: { postId: { type: "string", format: "uuid" } } } },
  }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const canModerate = request.activeDepartmentRole === "site_admin";
    const result = await pool.query(
      `DELETE FROM community_posts WHERE id=$1 AND department_id=$2 AND ($3 OR author_user_id=$4)
        AND (group_id IS NULL OR smart_church_group_visible(group_id,department_id,$4)) RETURNING id`,
      [request.params.postId, departmentId, canModerate, request.authenticatedUser!.id],
    );
    if (!result.rowCount) return reply.code(404).send({ error: "This post could not be found or you cannot remove it." });
    realtime.publish("module:community-feed:changed", departmentId, { action: "deleted" });
    return { deleted: true };
  });
}
