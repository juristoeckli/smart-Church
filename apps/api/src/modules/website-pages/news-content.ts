import type { PoolClient } from "pg";
import type { WebsiteContentImageMetadata } from "../../website-content-image.js";
import {
  publicWebsiteNewsArticleHref, publicWebsiteNewsHref, readWebsiteNewsChoices, readWebsiteNewsForBlock,
} from "../community-feed/website-news-public.js";
import { isServerModuleEnabled } from "../module-sdk.js";
import { normalizeWebsitePageId } from "./model.js";

export type WebsitePageNewsOptions = { groupId?: string | null; topicId?: string | null; limit?: number };
export type WebsitePageNewsContent = {
  title: string;
  newsHref: string;
  articles: { title: string; summary: string; publishedAt: string; groupName: string | null; href: string | null; image: (WebsiteContentImageMetadata & { href: string }) | null }[];
};

const moduleId = "community-feed";
const defaultLimit = 6;
const maxLimit = 12;
const importedSummaryLength = 320;
const requiredTables = [
  "community_website_news_settings", "community_website_post_import_settings", "community_website_news_posts",
  "community_website_news_post_tags", "community_website_news_tags", "community_website_news_manual_articles",
  "community_posts", "church_groups",
];

async function isAvailable(client: PoolClient, departmentId: string) {
  if (!isServerModuleEnabled(moduleId)) return false;
  const { rows: [result] } = await client.query<{ available: boolean }>(`
    SELECT EXISTS(SELECT 1 FROM departments WHERE id=$1 AND $2=ANY(enabled_modules))
      AND NOT EXISTS (
        SELECT 1 FROM unnest($3::text[]) AS dependency(name) WHERE to_regclass('public.' || name) IS NULL
      ) AS available`, [departmentId, moduleId, requiredTables]);
  return result?.available === true;
}

function normalizedOptions(options: WebsitePageNewsOptions) {
  const groupId = options.groupId == null ? undefined : normalizeWebsitePageId(options.groupId);
  const topicId = options.topicId == null ? undefined : normalizeWebsitePageId(options.topicId);
  const limit = options.limit ?? defaultLimit;
  return groupId === null || topicId === null || !Number.isInteger(limit) || limit <= 0
    ? null : { groupId, topicId, limit: Math.min(limit, maxLimit) };
}

export async function listWebsitePageNews(client: PoolClient, departmentId: string) {
  const scope = normalizeWebsitePageId(departmentId);
  if (!scope || !await isAvailable(client, scope)) return [];
  const choice = await readWebsiteNewsChoices(client, scope);
  return choice ? [choice] : [];
}

export async function isWebsitePageNewsSelectable(
  client: PoolClient, departmentId: string, pageId: string, options: WebsitePageNewsOptions = {},
) {
  const scope = normalizeWebsitePageId(departmentId);
  const id = normalizeWebsitePageId(pageId);
  const filters = normalizedOptions(options);
  if (!scope || !id || !filters || !await isAvailable(client, scope)) return false;
  const source = await readWebsiteNewsChoices(client, scope, id);
  return Boolean(source
    && (!filters.groupId || source.groups.some(group => group.id === filters.groupId))
    && (!filters.topicId || source.topics.some(topic => topic.id === filters.topicId)));
}

/** Read live News using the surrounding website page's database snapshot. */
export async function readWebsitePageNewsContent(
  client: PoolClient, departmentId: string, pageId: string, options: WebsitePageNewsOptions = {},
): Promise<WebsitePageNewsContent | null> {
  const scope = normalizeWebsitePageId(departmentId);
  const id = normalizeWebsitePageId(pageId);
  const filters = normalizedOptions(options);
  if (!scope || !id || !filters || !await isAvailable(client, scope)) return null;
  const source = await readWebsiteNewsForBlock(client, scope, id, filters);
  return source ? projectWebsitePageNews(id, source) : null;
}

export function projectWebsitePageNews(id: string, source: NonNullable<Awaited<ReturnType<typeof readWebsiteNewsForBlock>>>): WebsitePageNewsContent {
  const groupNames = new Map(source.groups.map(group => [group.id, group.name]));
  const articles = source.articles.map(({ id: articleId, standalone, title, body, publishedAt, groupId, image, detailHref }) => ({
    title,
    summary: standalone ? body : Array.from(body).slice(0, importedSummaryLength).join(""),
    publishedAt,
    groupName: groupId ? groupNames.get(groupId) ?? null : null,
    href: detailHref ?? (standalone ? publicWebsiteNewsArticleHref(id, articleId) : null),
    image: image ?? null,
  }));
  return { title: source.title, newsHref: publicWebsiteNewsHref(id, source.filters), articles };
}
