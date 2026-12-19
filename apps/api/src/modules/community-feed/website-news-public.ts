import type { FastifyInstance, FastifyReply } from "fastify";
import type { Pool, PoolClient } from "pg";
import { isServerModuleEnabled, type ModuleServerContext } from "../module-sdk.js";
import { readWebsiteNativeContentSiteId, websiteNativeContentHref } from "../website-pages/native-content-path.js";
import { readPublishedNativeSlug, readPublishedNativeSlugs } from "../website-pages/native-content-slugs.js";
import { effectivePublicationSql } from "./feed-edit-settings.js";
import { readPublicWebsiteGroups } from "./website-feed.js";
import { websiteManualNewsCte } from "./website-news-manual.js";
import { readWebsiteContentImageBytes, readWebsiteContentImageMetadata, websiteContentImageKey, type WebsiteContentImageMetadata } from "../../website-content-image.js";

const base = "/api/public/community-feed/website-news/";
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const topicSlug = /^(?=.{1,60}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
const contentPolicy = "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
const messages = {
  en: { title: "Website news", unavailable: "This news page is unavailable.", filter: "Filter news by group", all: "All news", topicFilter: "Filter news by topic", allTopics: "All topics",
    article: "News item", more: "Article website", empty: "No published news matches this selection." },
  de: { title: "Website-Nachrichten", unavailable: "Diese Nachrichtenseite ist nicht verfügbar.", filter: "Nachrichten nach Gruppe filtern", all: "Alle Nachrichten", topicFilter: "Nachrichten nach Thema filtern", allTopics: "Alle Themen",
    article: "Nachricht", more: "Website zum Artikel", empty: "Für diese Auswahl sind keine veröffentlichten Nachrichten vorhanden." },
  fr: { title: "Actualités du site", unavailable: "Cette page d’actualités est indisponible.", filter: "Filtrer les actualités par groupe", all: "Toutes les actualités", topicFilter: "Filtrer les actualités par sujet", allTopics: "Tous les sujets",
    article: "Actualité", more: "Site de l’article", empty: "Aucune actualité publiée ne correspond à cette sélection." },
  it: { title: "Notizie del sito", unavailable: "Questa pagina delle notizie non è disponibile.", filter: "Filtra le notizie per gruppo", all: "Tutte le notizie", topicFilter: "Filtra le notizie per argomento", allTopics: "Tutti gli argomenti",
    article: "Notizia", more: "Sito dell’articolo", empty: "Nessuna notizia pubblicata corrisponde a questa selezione." },
};
type NewsLanguage = keyof typeof messages;
const dateFormats = new Map(Object.keys(messages).map(language =>
  [language, new Intl.DateTimeFormat(language, { dateStyle: "long", timeZone: "UTC" })],
));

function visitorLanguage(header: string | undefined): NewsLanguage {
  const preferences = header?.split(",").flatMap(preference => {
    const match = /^\s*([a-z]{2})(?:-[a-z0-9]+)*\s*(?:;\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?\s*$/i.exec(preference);
    if (!match) return [];
    const language = match[1]!.toLowerCase();
    const quality = Number(match[2] ?? 1);
    return quality > 0 && Object.hasOwn(messages, language) ? [{ language: language as NewsLanguage, quality }] : [];
  });
  return preferences?.sort((a, b) => b.quality - a.quality)[0]?.language ?? "en";
}

type NewsPage = {
  id: string; departmentId: string; publicationId: string | null; title: string; displayLimit: number;
  pageGroupIds: string[]; sourceGroupIds: string[];
};
type PublicNewsImage = WebsiteContentImageMetadata & { href: string };
type CachedArticle = { id: string; standalone: boolean; title: string; body: string; publishedAt: string; groupId: string | null; detailHref?: string | null; image?: PublicNewsImage };
type ManualDetail = { title: string; body: string; summary: string; url: string | null; image?: PublicNewsImage };
type GroupCount = { id: string; count: number };
type NewsTag = GroupCount & { name: string };
type NewsTopic = { slug: string; name: string; count: number };
type NewsFilters = { tag?: string; topic?: string };
type NewsContent = { title: string; articles: CachedArticle[]; tags: NewsTag[]; topics: NewsTopic[]; total: number; groups: Map<string, string> };
type TopicChoice = { id: string; slug: string; name: string };

function escapeHtml(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function html(language: NewsLanguage, title: string, content: string) {
  return `<!doctype html>
<html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  :root{color-scheme:light dark;--background:#f8f6f0;--surface:#fffdf8;--text:#222822;--muted:#535a50;--edge:#dcded2;--accent:#215846;--active:#e0eee6}
  @media (prefers-color-scheme:dark){:root{--background:#171e19;--surface:#212b24;--text:#edf2e9;--muted:#bbc8bd;--edge:#3c4b40;--accent:#9ed5ba;--active:#2f4b3b}}
  *{box-sizing:border-box}body{margin:0;background:var(--background);color:var(--text);font:1rem/1.6 system-ui,sans-serif}
  main{max-width:56rem;margin:auto;padding:clamp(1rem,5vw,3.5rem)}header{padding-block:clamp(1rem,5vw,2.75rem);border-bottom:.2rem solid var(--accent)}
  h1,h2{font-family:Georgia,serif;font-weight:600;line-height:1.18;overflow-wrap:anywhere}h1{font-size:clamp(2.15rem,8vw,4.5rem);margin:0}
  h2{font-size:clamp(1.45rem,5vw,2.1rem);margin:0 0 .35rem}nav{display:flex;flex-wrap:wrap;gap:.55rem;margin:1.35rem 0 1.8rem}
  nav a{display:flex;gap:.5rem;align-items:center;color:var(--accent);border:1px solid var(--edge);border-radius:1.2rem;padding:.4rem .72rem;text-underline-offset:.18rem;overflow-wrap:anywhere}
  nav a[aria-current]{background:var(--active);border-color:var(--accent);font-weight:700}a:focus-visible{outline:.15rem solid var(--accent);outline-offset:.18rem}
  article{background:var(--surface);border:1px solid var(--edge);border-radius:.65rem;padding:clamp(1rem,4vw,2.15rem);margin:0 0 1rem;overflow-wrap:anywhere}
  figure{margin:1rem 0}figure img{width:100%;max-height:30rem;object-fit:cover}figcaption{font-size:.85rem;color:var(--muted)}
  .details{font-size:.95rem;color:var(--muted);margin:.25rem 0 .85rem}.body{white-space:pre-wrap;margin:0}.empty{color:var(--muted);margin:1.2rem 0}
</style></head><body><main><header><h1>${escapeHtml(title)}</h1></header>${content}</main></body></html>`;
}

export function publicWebsiteNewsHref(pageId: string, filters: NewsFilters = {}) {
  const parameters = new URLSearchParams();
  if (filters.tag) parameters.set("tag", filters.tag);
  if (filters.topic) parameters.set("topic", filters.topic);
  return base + pageId + (parameters.size ? "?" + parameters : "");
}

export function publicWebsiteNewsArticleHref(pageId: string, articleId: string) {
  return publicWebsiteNewsHref(pageId) + "/articles/" + articleId;
}

function newsLink(pageId: string, filters: NewsFilters) {
  return escapeHtml(publicWebsiteNewsHref(pageId, filters));
}

const imageTable = "community_website_news_images" as const;
function newsImageHref(pageId: string, kind: "imported" | "manual", id: string) {
  return base + pageId + "/images/" + kind + "/" + id;
}

function renderImage(image: PublicNewsImage | undefined, language: NewsLanguage) {
  if (!image) return "";
  const ai = { en: "AI-generated image", de: "KI-generiertes Bild", fr: "Image générée par IA", it: "Immagine generata dall’IA" }[language];
  const caption = [image.credit, image.aiGenerated ? ai : ""].filter(Boolean).map(escapeHtml).join(" · ");
  return `<figure><img src="${escapeHtml(image.href)}" alt="${escapeHtml(image.altText)}" loading="lazy" decoding="async" style="object-position:${image.focalX}% ${image.focalY}%">${caption ? `<figcaption>${caption}</figcaption>` : ""}</figure>`;
}

function renderNews(language: NewsLanguage, pageId: string, filters: NewsFilters, page: NewsContent) {
  const copy = messages[language];
  const publicationDate = dateFormats.get(language)!;
  const total = page.total;
  const choices = page.tags.map(tag =>
    `<a href="${newsLink(pageId, { ...filters, tag: tag.id })}"${tag.id === filters.tag ? ' aria-current="page"' : ""}>${escapeHtml(tag.name)} <span>(${tag.count})</span></a>`,
  ).join("");
  const navigation = page.tags.length || filters.tag
    ? `<nav aria-label="${escapeHtml(copy.filter)}"><a href="${newsLink(pageId, { topic: filters.topic })}"${filters.tag ? "" : ' aria-current="page"'}>${escapeHtml(copy.all)} <span>(${total})</span></a>${choices}</nav>` : "";
  const topicChoices = page.topics.map(topic =>
    `<a href="${newsLink(pageId, { ...filters, topic: topic.slug })}"${topic.slug === filters.topic ? ' aria-current="page"' : ""}>${escapeHtml(topic.name)} <span>(${topic.count})</span></a>`,
  ).join("");
  const topicNavigation = page.topics.length || filters.topic
    ? `<nav aria-label="${escapeHtml(copy.topicFilter)}"><a href="${newsLink(pageId, { tag: filters.tag })}"${filters.topic ? "" : ' aria-current="page"'}>${escapeHtml(copy.allTopics)}</a>${topicChoices}</nav>` : "";
  const articles = page.articles.map(article => {
    const group = article.groupId ? page.groups.get(article.groupId) : null;
    const date = new Date(article.publishedAt);
    const title = escapeHtml(article.title || copy.article);
    return `<article><h2>${article.detailHref ? `<a href="${escapeHtml(article.detailHref)}">${title}</a>` : title}</h2>
      <p class="details">${group ? escapeHtml(group) + " · " : ""}<time datetime="${escapeHtml(article.publishedAt)}">${escapeHtml(publicationDate.format(date))}</time></p>
      ${renderImage(article.image, language)}<p class="body">${escapeHtml(article.body)}</p></article>`;
  }).join("");
  return html(language, page.title, navigation + topicNavigation + (articles || `<p class="empty">${escapeHtml(copy.empty)}</p>`));
}

const eligibleImportedNewsCte = `eligible_imported AS MATERIALIZED (
       SELECT cached.post_id,cached.group_id,cached.published_at
         FROM community_website_news_posts cached
         JOIN community_posts post ON post.department_id=cached.department_id AND post.id=cached.post_id AND post.group_id=cached.group_id
        WHERE cached.department_id=$1 AND cached.publication_id=$2 AND cached.group_id=ANY($3::uuid[])
          AND post.visibility='group' AND post.expired_at IS NULL AND (post.expires_at IS NULL OR post.expires_at>now())
          AND ${effectivePublicationSql("post")}<=now() AND cached.published_at<=now()
     )`;

async function readEligibleNews(client: PoolClient, page: NewsPage, groupIds: string[], filters: NewsFilters, limit = 50,
  selected?: { groupIds?: string[]; topicSlugs?: string[] },
) {
  const { rows: [result] } = await client.query<{ articles: CachedArticle[]; counts: GroupCount[]; topics: NewsTopic[]; total: number; hasManual: boolean }>(
    `WITH ${websiteManualNewsCte}, ${eligibleImportedNewsCte}, eligible AS MATERIALIZED (
       SELECT post_id,group_id,published_at,false AS standalone FROM eligible_imported
       UNION ALL SELECT id,NULL::uuid,published_at,true FROM manual_website_news_articles
     ), visible_topics AS MATERIALIZED (
       SELECT saved.post_id,false AS standalone,tag.slug,COALESCE(tag.label,tag.name) AS name,tag.sort_order
         FROM community_website_news_post_tags saved
         JOIN community_website_news_tags tag ON tag.department_id=saved.department_id AND tag.id=saved.tag_id AND tag.visible
         JOIN eligible_imported ON eligible_imported.post_id=saved.post_id
        WHERE saved.department_id=$1 AND saved.publication_id=$2
       UNION ALL SELECT article_id,true,slug,name,sort_order FROM manual_website_news_topics
     ), topic_filtered AS MATERIALIZED (
       SELECT * FROM eligible WHERE $6::text[] IS NULL OR EXISTS (
         SELECT 1 FROM visible_topics topic WHERE topic.post_id=eligible.post_id AND topic.standalone=eligible.standalone AND topic.slug=ANY($6)
       )
     )
     SELECT EXISTS(SELECT 1 FROM manual_website_news_articles) AS "hasManual", (SELECT count(*)::int FROM topic_filtered) AS total,
       COALESCE((
         SELECT jsonb_agg(jsonb_build_object('id',latest.post_id,'standalone',latest.standalone,
                   'title',COALESCE(manual.title,article.title),'body',COALESCE(manual.summary,article.body),'groupId',latest.group_id,
                   'publishedAt',to_char(latest.published_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))
                   ORDER BY latest.published_at DESC,latest.post_id DESC,latest.standalone)
           FROM (
             SELECT * FROM topic_filtered WHERE ($4::uuid[] IS NULL OR group_id=ANY($4))
             ORDER BY published_at DESC,post_id DESC,standalone LIMIT $5
           ) latest LEFT JOIN community_website_news_posts article
             ON NOT latest.standalone AND article.department_id=$1 AND article.publication_id=$2 AND article.post_id=latest.post_id
           LEFT JOIN manual_website_news_articles manual ON latest.standalone AND manual.id=latest.post_id
       ),'[]'::jsonb) AS articles,
       COALESCE((
         SELECT jsonb_agg(jsonb_build_object('id',groups.group_id,'count',groups.count))
           FROM (SELECT group_id,count(*)::int AS count FROM topic_filtered WHERE group_id IS NOT NULL GROUP BY group_id) groups
       ),'[]'::jsonb) AS counts,
       COALESCE((
         SELECT jsonb_agg(jsonb_build_object('slug',topics.slug,'name',topics.name,'count',topics.count)
                   ORDER BY topics.sort_order,lower(topics.name),topics.slug)
           FROM (
             SELECT topic.slug,topic.name,topic.sort_order,count(*)::int AS count
               FROM visible_topics topic JOIN eligible ON eligible.post_id=topic.post_id AND eligible.standalone=topic.standalone
              WHERE $4::uuid[] IS NULL OR eligible.group_id=ANY($4)
              GROUP BY topic.slug,topic.name,topic.sort_order
           ) topics
       ),'[]'::jsonb) AS topics`,
    [page.departmentId, page.publicationId, groupIds, selected?.groupIds ?? (filters.tag ? [filters.tag] : null),
      Math.min(page.displayLimit, limit), selected?.topicSlugs ?? (filters.topic ? [filters.topic] : null)],
  );
  const entries = result!.articles.map(article => ({ kind: article.standalone ? "manual" as const : "imported" as const, id: article.id }));
  const images = await readWebsiteContentImageMetadata(client, imageTable, page.departmentId, entries);
  const siteId = await readWebsiteNativeContentSiteId(client, page.departmentId);
  const slugs = siteId ? await readPublishedNativeSlugs(client, page.departmentId, entries.map(entry => ({ kind: entry.kind === "manual" ? "news-manual" as const : "news-imported" as const, id: entry.id }))) : new Map<string, string>();
  result!.articles = result!.articles.map((article, i) => {
    const { kind, id } = entries[i];
    const image = images.get(websiteContentImageKey(kind, id));
    const nativeKind = article.standalone ? "news-manual" : "news-imported";
    const detailHref = siteId ? websiteNativeContentHref(siteId, page.id, nativeKind, id, null, slugs.get(nativeKind + ":" + id))
      : article.standalone ? publicWebsiteNewsArticleHref(page.id, id) : null;
    return { ...article, detailHref, ...(image ? { image: { ...image, href: newsImageHref(page.id, kind, id) } } : {}) };
  });
  return result!;
}

async function readNewsSource(client: PoolClient, pageId: string | null, departmentId: string | null, includeDisabled = false) {
  const { rows: [page] } = await client.query<NewsPage>(
    `SELECT news.page_id AS id,news.department_id AS "departmentId",source.publication_id AS "publicationId",news.title,
            news.display_limit AS "displayLimit",news.group_ids AS "pageGroupIds",COALESCE(source.group_ids,'{}'::uuid[]) AS "sourceGroupIds"
       FROM community_website_news_settings news JOIN departments site ON site.id=news.department_id
       LEFT JOIN community_website_post_import_settings source ON source.department_id=news.department_id AND source.token_hash IS NOT NULL
      WHERE ($1::uuid IS NULL OR news.page_id=$1) AND ($2::uuid IS NULL OR news.department_id=$2)
        AND (news.enabled OR $3::boolean) AND 'community-feed'=ANY(site.enabled_modules)`,
    [pageId, departmentId, includeDisabled],
  );
  if (!page) return null;
  const pageGroups = new Set(page.pageGroupIds);
  const allowed = pageGroups.size ? page.sourceGroupIds.filter(id => pageGroups.has(id)) : page.sourceGroupIds;
  const groups = allowed.length ? await readPublicWebsiteGroups(client, page.departmentId, allowed) : [];
  return { page, groups };
}

/** Resolve the exact native approved publication before any image bytes or editor row are read. */
export async function websiteNewsImageScope(
  client: PoolClient, pageId: string | null, departmentId: string | null, kind: "imported" | "manual", id: string,
) {
  const result = await readNewsSource(client, pageId, departmentId);
  if (!result) return null;
  const { page, groups } = result;
  const match = kind === "manual"
    ? await client.query(`WITH ${websiteManualNewsCte} SELECT id FROM manual_website_news_articles WHERE id=$2`, [page.departmentId, id])
    : await client.query(`WITH ${eligibleImportedNewsCte} SELECT post_id FROM eligible_imported WHERE post_id=$4`,
      [page.departmentId, page.publicationId, groups.map(group => group.id), id]);
  return match.rowCount ? page.departmentId : null;
}

export async function listWebsiteNewsImageItems(client: PoolClient, departmentId: string, q: string, offset: number) {
  const result = await readNewsSource(client, null, departmentId);
  if (!result) return { items: [], nextOffset: null };
  const { page, groups } = result;
  const limit = 50;
  const { rows } = await client.query<{ id: string; title: string }>(`WITH ${eligibleImportedNewsCte}
    SELECT cached.post_id AS id,cached.title FROM eligible_imported eligible
    JOIN community_website_news_posts cached ON cached.department_id=$1 AND cached.publication_id=$2 AND cached.post_id=eligible.post_id
    WHERE ($4='' OR strpos(lower(cached.title),lower($4))>0)
    ORDER BY eligible.published_at DESC,cached.post_id DESC LIMIT $5 OFFSET $6`,
    [departmentId, page.publicationId, groups.map(group => group.id), q, limit + 1, offset]);
  return { items: rows.slice(0, limit), nextOffset: rows.length > limit ? offset + limit : null };
}

type NativeNewsKind = "news-imported" | "news-manual";
type NativeNewsChoice = { kind: NativeNewsKind; id: string; title: string };

async function nativeNewsAvailable(client: PoolClient, departmentId: string) {
  if (!isServerModuleEnabled("community-feed") || !uuid.test(departmentId)) return false;
  const { rows: [availability] } = await client.query<{ ready: boolean }>(`
    SELECT EXISTS(SELECT 1 FROM departments WHERE id=$1 AND 'community-feed'=ANY(enabled_modules))
      AND NOT EXISTS(SELECT 1 FROM unnest($2::text[]) dependency(name) WHERE to_regclass('public.' || name) IS NULL) AS ready`,
    [departmentId, ["community_website_news_settings", "community_website_post_import_settings",
      "community_website_news_posts", "community_website_news_manual_articles", "community_website_news_tags",
      "community_website_news_images", "community_posts", "church_groups"]]);
  return availability?.ready === true;
}

/** Admin-only inventory, including standalone drafts and imported items from the current approved source. */
async function nativeNewsChoices(client: PoolClient, departmentId: string, q: string, offset: number,
  target?: { kind: NativeNewsKind; id: string },
) {
  const result = await readNewsSource(client, null, departmentId, true);
  if (!result) return [];
  const { page, groups } = result;
  const { rows } = await client.query<NativeNewsChoice>(`WITH ${eligibleImportedNewsCte}, choices AS (
      SELECT 'news-imported' AS kind,cached.post_id AS id,COALESCE(NULLIF(cached.title,''),'News item') AS title FROM eligible_imported eligible
        JOIN community_website_news_posts cached ON cached.department_id=$1 AND cached.publication_id=$2 AND cached.post_id=eligible.post_id
      UNION ALL
      SELECT 'news-manual',id,title FROM community_website_news_manual_articles WHERE department_id=$1
    )
    SELECT kind,id,title FROM choices
     WHERE ($4='' OR strpos(lower(title),lower($4))>0 OR id::text=lower($4))
       AND ($5::text IS NULL OR (kind=$5 AND id=$6::uuid))
     ORDER BY lower(title),kind,id LIMIT $7 OFFSET $8`,
    [departmentId, page.publicationId, groups.map(group => group.id), q, target?.kind ?? null, target?.id ?? null, target ? 1 : 51, offset]);
  return rows;
}

export async function listWebsiteNewsNativeContent(client: PoolClient, departmentId: string, q: string, offset: number) {
  if (!await nativeNewsAvailable(client, departmentId)) return { items: [], nextOffset: null };
  const rows = await nativeNewsChoices(client, departmentId, q, offset);
  return { items: rows.slice(0, 50), nextOffset: rows.length > 50 ? offset + 50 : null };
}

export async function isWebsiteNewsNativeContentSelectable(client: PoolClient, departmentId: string, kind: NativeNewsKind, id: string) {
  if (!uuid.test(id) || (kind !== "news-manual" && kind !== "news-imported") || !await nativeNewsAvailable(client, departmentId)) return false;
  return (await nativeNewsChoices(client, departmentId, "", 0, { kind, id })).length === 1;
}

/** Resolve the current public detail in the caller's repeatable-read snapshot, regardless of listing display limits. */
export async function readWebsiteNewsNativeDetail(client: PoolClient, departmentId: string, sourceId: string, kind: NativeNewsKind, id: string,
  language: NewsLanguage = "en",
) {
  if (!uuid.test(sourceId) || !uuid.test(id) || (kind !== "news-manual" && kind !== "news-imported")
    || !await nativeNewsAvailable(client, departmentId)) return null;
  const source = await readNewsSource(client, sourceId, departmentId);
  if (!source) return null;
  const { page, groups } = source;
  type DetailRow = { title: string; body: string; summary: string; url: string | null; publishedAt: Date; groupId: string | null };
  const { rows: [detail] } = kind === "news-manual"
    ? await client.query<DetailRow>(`WITH ${websiteManualNewsCte}
        SELECT title,body,summary,url,published_at AS "publishedAt",NULL::uuid AS "groupId" FROM manual_website_news_articles WHERE id=$2`,
      [departmentId, id])
    : await client.query<DetailRow>(`WITH ${eligibleImportedNewsCte}
        SELECT cached.title,cached.body,'' AS summary,NULL::text AS url,eligible.published_at AS "publishedAt",eligible.group_id AS "groupId"
          FROM eligible_imported eligible
          JOIN community_website_news_posts cached ON cached.department_id=$1 AND cached.publication_id=$2 AND cached.post_id=eligible.post_id
         WHERE eligible.post_id=$4`, [departmentId, page.publicationId, groups.map(group => group.id), id]);
  if (!detail) return null;
  const imageKind = kind === "news-manual" ? "manual" : "imported";
  const images = await readWebsiteContentImageMetadata(client, imageTable, departmentId, [{ kind: imageKind, id }]);
  const metadata = images.get(websiteContentImageKey(imageKind, id));
  const copy = messages[language];
  const date = dateFormats.get(language)!.format(detail.publishedAt);
  const groupName = groups.find(group => group.id === detail.groupId)?.name;
  const links = [{ label: copy.all, href: publicWebsiteNewsHref(sourceId) }];
  if (detail.url) links.push({ label: copy.more, href: detail.url });
  return { title: detail.title || copy.article, subtitle: detail.summary, description: detail.body,
    image: metadata ? { ...metadata, href: newsImageHref(sourceId, imageKind, id) } : undefined,
    links, facts: [{ label: { en: "Published", de: "Veröffentlicht", fr: "Publié", it: "Pubblicato" }[language], value: date },
      ...(groupName ? [{ label: { en: "Group", de: "Gruppe", fr: "Groupe", it: "Gruppo" }[language], value: groupName }] : [])] };
}

async function readVisibleTopics(client: PoolClient, departmentId: string, topicId: string | null) {
  const { rows } = await client.query<TopicChoice>(`
    SELECT id,slug,COALESCE(label,name) AS name FROM community_website_news_tags
     WHERE department_id=$1 AND visible AND ($2::uuid IS NULL OR id=$2)
     ORDER BY sort_order,lower(COALESCE(label,name)),slug`, [departmentId, topicId]);
  return rows;
}

/** Return currently selectable source and filter definitions in the caller's location snapshot. */
export async function readWebsiteNewsChoices(client: PoolClient, departmentId: string, pageId?: string) {
  const source = await readNewsSource(client, pageId ?? null, departmentId);
  if (!source) return null;
  const { page, groups } = source;
  return { id: page.id, title: page.title, groups, topics: await readVisibleTopics(client, departmentId, null) };
}

/** Resolve the current public filter slug and run the same article projection as the native News page. */
export async function readWebsiteNewsForBlock(client: PoolClient, departmentId: string, pageId: string, options: {
  groupId?: string; topicId?: string; limit: number; groupIds?: string[]; topicIds?: string[]; allowEmpty?: boolean;
}) {
  const source = await readNewsSource(client, pageId, departmentId);
  if (!source) return null;
  const { page, groups } = source;
  if (options.groupId && !groups.some(group => group.id === options.groupId)) return null;
  const topic = options.topicId ? (await readVisibleTopics(client, departmentId, options.topicId))[0] : undefined;
  if (options.topicId && !topic) return null;
  const filters = { tag: options.groupId, topic: topic?.slug };
  const groupIds = options.groupIds;
  if (groupIds?.some(id => !groups.some(group => group.id === id))) return null;
  const visibleTopics = options.topicIds === undefined ? undefined : await readVisibleTopics(client, departmentId, null);
  if (options.topicIds?.some(id => !visibleTopics?.some(topic => topic.id === id))) return null;
  const topicSlugs = options.topicIds?.map(id => visibleTopics!.find(topic => topic.id === id)!.slug);
  const result = await readEligibleNews(client, page, groups.map(group => group.id), filters, options.limit, { groupIds, topicSlugs });
  return options.allowEmpty || groups.length || result.hasManual ? { title: page.title, articles: result.articles, filters, groups } : null;
}

async function readNewsPage(pool: Pool, pageId: string, filters: NewsFilters): Promise<NewsContent | null> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const source = await readNewsSource(client, pageId, null);
    if (!source) {
      await client.query("COMMIT");
      return null;
    }
    const { page, groups: available } = source;
    const groups = new Map(available.map(group => [group.id, group.name]));
    const { articles, counts, topics, total, hasManual } = await readEligibleNews(client, page, [...groups.keys()], filters);
    const countByGroup = new Map(counts.map(group => [group.id, group.count]));
    const tags = available.flatMap(group => {
      const count = countByGroup.get(group.id);
      return count ? [{ ...group, count }] : [];
    });
    await client.query("COMMIT");
    return page.publicationId || hasManual ? { title: page.title, articles, tags, topics, groups, total } : null;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function readManualArticle(pool: Pool, pageId: string, articleId: string) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const page = await client.query<{ departmentId: string }>(
      "SELECT department_id AS \"departmentId\" FROM community_website_news_settings WHERE page_id=$1 AND enabled", [pageId],
    );
    const departmentId = page.rows[0]?.departmentId;
    const article = departmentId ? await client.query<ManualDetail>(
      `WITH ${websiteManualNewsCte} SELECT title,body,summary,url FROM manual_website_news_articles WHERE id=$2`,
      [departmentId, articleId],
    ) : null;
    const detail = article?.rows[0];
    if (detail && departmentId) {
      const images = await readWebsiteContentImageMetadata(client, imageTable, departmentId, [{ kind: "manual", id: articleId }]);
      const metadata = images.get(websiteContentImageKey("manual", articleId));
      if (metadata) detail.image = { ...metadata, href: newsImageHref(pageId, "manual", articleId) };
    }
    const siteId = detail && departmentId ? await readWebsiteNativeContentSiteId(client, departmentId) : null;
    const slug = siteId && departmentId ? await readPublishedNativeSlug(client, departmentId, "news-manual", articleId) : null;
    await client.query("COMMIT");
    return detail ? { ...detail, managedHref: siteId ? websiteNativeContentHref(siteId, pageId, "news-manual", articleId, null, slug) : null } : null;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

function newsHeaders(reply: FastifyReply) {
  reply.type("text/html; charset=utf-8").header("Content-Security-Policy", contentPolicy)
    .header("Cache-Control", "no-store").header("Referrer-Policy", "no-referrer")
    .header("Vary", "Accept-Language").header("X-Content-Type-Options", "nosniff");
}

export function registerPublicWebsiteNews(
  app: FastifyInstance, context: Pick<ModuleServerContext, "pool" | "isDatabaseReady" | "activation">,
) {
  app.get<{ Params: { pageId: string }; Querystring: NewsFilters }>(base + ":pageId", async (request, reply) => {
    reply.type("text/html; charset=utf-8")
      .header("Content-Security-Policy", contentPolicy)
      .header("Cache-Control", "no-store")
      .header("Referrer-Policy", "no-referrer")
      .header("Vary", "Accept-Language")
      .header("X-Content-Type-Options", "nosniff");
    const { pool, activation, isDatabaseReady } = context;
    const { pageId } = request.params;
    const { tag, topic } = request.query;
    const language = visitorLanguage(request.headers["accept-language"]);
    const copy = messages[language];
    const unavailable = () => reply.code(404).send(html(language, copy.title, `<p class="empty">${escapeHtml(copy.unavailable)}</p>`));
    if (!activation.isEnabled() || !pool || !isDatabaseReady() || !uuid.test(pageId)
      || (tag !== undefined && (typeof tag !== "string" || !uuid.test(tag)))
      || (topic !== undefined && (typeof topic !== "string" || !topicSlug.test(topic)))) return unavailable();
    try {
      const id = pageId.toLowerCase();
      const filters = { tag: tag?.toLowerCase(), topic };
      const page = await readNewsPage(pool, id, filters);
      return page ? reply.send(renderNews(language, id, filters, page)) : unavailable();
    } catch (error) {
      request.log.error({ err: error }, "Could not read the public Website news page.");
      return unavailable();
    }
  });
  app.get<{ Params: { pageId: string; kind: string; id: string } }>(base + ":pageId/images/:kind/:id", async (request, reply) => {
    reply.header("Cache-Control", "no-store").header("Referrer-Policy", "no-referrer")
      .header("X-Content-Type-Options", "nosniff").header("Content-Security-Policy", "default-src 'none'; sandbox");
    const { pool, activation, isDatabaseReady } = context;
    const { pageId, kind, id } = request.params;
    if (!pool || !activation.isEnabled() || !isDatabaseReady() || !uuid.test(pageId) || !uuid.test(id)
      || (kind !== "manual" && kind !== "imported")) return reply.code(404).send();
    const client = await pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const departmentId = await websiteNewsImageScope(client, pageId.toLowerCase(), null, kind, id.toLowerCase());
      const image = departmentId ? await readWebsiteContentImageBytes(client, imageTable, departmentId, kind, id.toLowerCase()) : null;
      await client.query("COMMIT");
      return image ? reply.type(image.contentType).header("Content-Disposition", "inline").send(image.content) : reply.code(404).send();
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      request.log.error({ err: error }, "Could not read the public Website News image.");
      return reply.code(404).send();
    } finally { client.release(); }
  });
  app.get<{ Params: { pageId: string; articleId: string } }>(base + ":pageId/articles/:articleId", async (request, reply) => {
    newsHeaders(reply);
    const language = visitorLanguage(request.headers["accept-language"]);
    const copy = messages[language];
    const unavailable = () => reply.code(404).send(html(language, copy.title, `<p class="empty">${escapeHtml(copy.unavailable)}</p>`));
    const { pool, activation, isDatabaseReady } = context;
    const { pageId, articleId } = request.params;
    if (!activation.isEnabled() || !pool || !isDatabaseReady() || !uuid.test(pageId) || !uuid.test(articleId)) return unavailable();
    try {
      const article = await readManualArticle(pool, pageId.toLowerCase(), articleId.toLowerCase());
      if (!article) return unavailable();
      if (article.managedHref) return reply.redirect(article.managedHref, 302);
      const summary = article.summary ? `<p class="details">${escapeHtml(article.summary)}</p>` : "";
      const link = article.url ? `<p><a rel="noopener noreferrer" href="${escapeHtml(article.url)}">${escapeHtml(copy.more)}</a></p>` : "";
      return reply.send(html(language, article.title, `<p><a href="${base + pageId.toLowerCase()}">${escapeHtml(copy.all)}</a></p>${summary}${renderImage(article.image, language)}<p class="body">${escapeHtml(article.body)}</p>${link}`));
    } catch (error) {
      request.log.error({ err: error }, "Could not read the standalone Website news article.");
      return unavailable();
    }
  });
}
