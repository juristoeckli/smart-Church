import type { FastifyInstance, FastifyReply } from "fastify";
import type { Pool, PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { effectivePublicationSql } from "./feed-edit-settings.js";
import { readPublicWebsiteGroups } from "./website-feed.js";
import { websiteManualNewsCte } from "./website-news-manual.js";

const base = "/api/public/community-feed/website-news/";
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const topicSlug = /^(?=.{1,60}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
const contentPolicy = "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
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
type CachedArticle = { id: string; standalone: boolean; title: string; body: string; publishedAt: string; groupId: string | null };
type ManualDetail = { title: string; body: string; summary: string; url: string | null };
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
    return `<article><h2>${article.standalone ? `<a href="${publicWebsiteNewsArticleHref(pageId, article.id)}">${title}</a>` : title}</h2>
      <p class="details">${group ? escapeHtml(group) + " · " : ""}<time datetime="${escapeHtml(article.publishedAt)}">${escapeHtml(publicationDate.format(date))}</time></p>
      <p class="body">${escapeHtml(article.body)}</p></article>`;
  }).join("");
  return html(language, page.title, navigation + topicNavigation + (articles || `<p class="empty">${escapeHtml(copy.empty)}</p>`));
}

async function readEligibleNews(client: PoolClient, page: NewsPage, groupIds: string[], filters: NewsFilters, limit = 50,
  selected?: { groupIds?: string[]; topicSlugs?: string[] },
) {
  const { rows: [result] } = await client.query<{ articles: CachedArticle[]; counts: GroupCount[]; topics: NewsTopic[]; total: number; hasManual: boolean }>(
    `WITH ${websiteManualNewsCte}, eligible_imported AS MATERIALIZED (
       SELECT cached.post_id,cached.group_id,cached.published_at
         FROM community_website_news_posts cached
         JOIN community_posts post ON post.department_id=cached.department_id AND post.id=cached.post_id AND post.group_id=cached.group_id
        WHERE cached.department_id=$1 AND cached.publication_id=$2 AND cached.group_id=ANY($3::uuid[])
          AND post.visibility='group' AND post.expired_at IS NULL AND (post.expires_at IS NULL OR post.expires_at>now())
          AND ${effectivePublicationSql("post")}<=now() AND cached.published_at<=now()
     ), eligible AS MATERIALIZED (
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
  return result!;
}

async function readNewsSource(client: PoolClient, pageId: string | null, departmentId: string | null) {
  const { rows: [page] } = await client.query<NewsPage>(
    `SELECT news.page_id AS id,news.department_id AS "departmentId",source.publication_id AS "publicationId",news.title,
            news.display_limit AS "displayLimit",news.group_ids AS "pageGroupIds",COALESCE(source.group_ids,'{}'::uuid[]) AS "sourceGroupIds"
       FROM community_website_news_settings news JOIN departments site ON site.id=news.department_id
       LEFT JOIN community_website_post_import_settings source ON source.department_id=news.department_id AND source.token_hash IS NOT NULL
      WHERE ($1::uuid IS NULL OR news.page_id=$1) AND ($2::uuid IS NULL OR news.department_id=$2)
        AND news.enabled AND 'community-feed'=ANY(site.enabled_modules)`,
    [pageId, departmentId],
  );
  if (!page) return null;
  const pageGroups = new Set(page.pageGroupIds);
  const allowed = pageGroups.size ? page.sourceGroupIds.filter(id => pageGroups.has(id)) : page.sourceGroupIds;
  const groups = allowed.length ? await readPublicWebsiteGroups(client, page.departmentId, allowed) : [];
  return { page, groups };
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
    await client.query("COMMIT");
    return article?.rows[0];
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
      const summary = article.summary ? `<p class="details">${escapeHtml(article.summary)}</p>` : "";
      const link = article.url ? `<p><a rel="noopener noreferrer" href="${escapeHtml(article.url)}">${escapeHtml(copy.more)}</a></p>` : "";
      return reply.send(html(language, article.title, `<p><a href="${base + pageId.toLowerCase()}">${escapeHtml(copy.all)}</a></p>${summary}<p class="body">${escapeHtml(article.body)}</p>${link}`));
    } catch (error) {
      request.log.error({ err: error }, "Could not read the standalone Website news article.");
      return unavailable();
    }
  });
}
