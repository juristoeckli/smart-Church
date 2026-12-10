import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { readPublishedWebsitePage, type PublicWebsitePage } from "./publication-source.js";

const base = "/api/public/website-pages/";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const messages = {
  en: { navigation: "Website navigation", unavailable: "This page is unavailable.", site: "Website" },
  de: { navigation: "Website-Navigation", unavailable: "Diese Seite ist nicht verfügbar.", site: "Website" },
  fr: { navigation: "Navigation du site", unavailable: "Cette page est indisponible.", site: "Site web" },
  it: { navigation: "Navigazione del sito", unavailable: "Questa pagina non è disponibile.", site: "Sito web" },
};
type Language = keyof typeof messages;
type Params = { siteId: string; "*"?: string };
type Context = Pick<ModuleServerContext, "activation" | "isDatabaseReady" | "pool">;

function parseLanguage(value: string | undefined): Language {
  const choices = value?.split(",").flatMap(raw => {
    const match = /^\s*([a-z]{2})(?:-[a-z0-9]+)*\s*(?:;\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?\s*$/i.exec(raw);
    if (!match) return [];
    const language = match[1]!.toLowerCase();
    const quality = Number(match[2] ?? 1);
    return quality > 0 && Object.hasOwn(messages, language) ? [{ language: language as Language, quality }] : [];
  });
  return choices?.sort((left, right) => right.quality - left.quality)[0]?.language ?? "en";
}

function escapeHtml(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function document(language: Language, title: string, content: string) {
  return `<!doctype html>
<html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
:root{color-scheme:light dark;--canvas:#f8f6f0;--panel:#fffdf8;--ink:#24261e;--line:#dedacd;--accent:#42685b;--muted:#51594b}
@media(prefers-color-scheme:dark){:root{--canvas:#18211d;--panel:#222c25;--ink:#edf3e8;--line:#4c5b51;--accent:#a6d4b9;--muted:#c6d0c3}}
*{box-sizing:border-box}body{margin:0;background:var(--canvas);color:var(--ink);font:1rem/1.65 system-ui,sans-serif}
header,main{width:min(100% - 2rem,76rem);margin:auto}
header{padding:1.75rem 0;border-bottom:1px solid var(--line)}main{padding:clamp(2rem,7vw,6rem) 0}
.site{font-weight:700;letter-spacing:.01em}h1,h2,p{overflow-wrap:anywhere}h1{font:500 clamp(2.25rem,8vw,5.2rem)/1.08 Georgia,serif;margin:0}
.subtitle{color:var(--muted);font-size:1.2rem;margin:.65rem 0 1.5rem}
a{color:var(--accent);text-underline-offset:.18em}a:focus-visible{outline:.16rem solid var(--accent);outline-offset:.2rem}
nav ul{list-style:none;margin:.55rem 0 0;padding:0;display:flex;flex-wrap:wrap;gap:.25rem .75rem}nav ul ul{margin-left:.65rem}
nav a{display:inline-block;padding:.18rem 0}nav a[aria-current=page]{font-weight:700}
.content{margin:clamp(1.2rem,4vw,3rem) 0}.content.standard{max-width:48rem}.content.portal{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(18rem,100%),1fr));gap:1rem}
.people-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(13rem,100%),1fr));gap:1rem;padding:0;list-style:none}.people-cards figure{margin:0}.people-cards img{width:100%;max-width:15rem;height:auto;border-radius:.4rem}.people-cards p{white-space:pre-wrap}.people-block{grid-column:1/-1}
.block{white-space:pre-wrap;overflow-wrap:anywhere}.portal .block{margin:0;padding:1.25rem;background:var(--panel);border:1px solid var(--line);border-radius:.5rem}
</style></head><body>${content}</body></html>`;
}

function renderNavigation(language: Language, sitePath: string, view: PublicWebsitePage) {
  const navigation = new Map<string | null, PublicWebsitePage["navigation"]>();
  for (const link of view.navigation) {
    const siblings = navigation.get(link.parentId) ?? [];
    siblings.push(link);
    navigation.set(link.parentId, siblings);
  }
  function render(parent: string | null): string {
    const entries = navigation.get(parent) ?? [];
    return entries.length ? `<ul>${entries.map(entry => `<li><a href="${escapeHtml(sitePath + entry.path)}"${entry.id === view.page.id ? ' aria-current="page"' : ""}>
      ${escapeHtml(entry.label)}</a>${render(entry.id)}</li>`).join("")}</ul>` : "";
  }
  const items = render(null);
  return items ? `<nav aria-label="${escapeHtml(messages[language].navigation)}">${items}</nav>` : "";
}

function renderPage(language: Language, view: PublicWebsitePage) {
  const { page } = view;
  const sitePath = base + view.siteId;
  const siteHeader = view.homePath
    ? `<a class="site" href="${escapeHtml(sitePath + view.homePath)}">${escapeHtml(view.siteTitle)}</a>`
    : `<span class="site">${escapeHtml(view.siteTitle)}</span>`;
  const blocks = page.blocks.map(block => {
    if (block.type === "text") return `<p class="block">${escapeHtml(block.text)}</p>`;
    if (block.type === "people") return `<section class="people-block"><h2>${escapeHtml(block.title)}</h2><ul class="people-cards">${block.cards.map(card => `<li><article>
      ${card.portrait ? `<figure><img src="${escapeHtml(card.portrait.href)}" alt="${escapeHtml(card.portrait.altText)}" loading="lazy">${card.portrait.credit ? `<figcaption>${escapeHtml(card.portrait.credit)}</figcaption>` : ""}</figure>` : ""}
      <h3>${escapeHtml(card.firstName)} ${escapeHtml(card.lastName)}</h3>
      ${[card.roleTitle, card.description, card.email, card.phone].filter(Boolean).map(value => `<p>${escapeHtml(value!)}</p>`).join("")}</article></li>`).join("")}</ul></section>`;
    const href = block.href.startsWith("/") && !block.href.startsWith("//") ? sitePath + block.href : block.href;
    return `<p class="block"><a href="${escapeHtml(href)}" rel="noopener noreferrer">${escapeHtml(block.label)}</a></p>`;
  }).join("");
  return document(language, page.title, `<header>${siteHeader}${renderNavigation(language, sitePath, view)}</header>
    <main><h1>${escapeHtml(page.title)}</h1>${page.subtitle ? `<p class="subtitle">${escapeHtml(page.subtitle)}</p>` : ""}
      ${blocks ? `<div class="content ${page.layout}">${blocks}</div>` : ""}</main>`);
}

async function readPage(pool: Pool, siteId: string, segments: string[]) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const result = await readPublishedWebsitePage(client, siteId, segments);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export function registerPublicWebsitePages(app: FastifyInstance, context: Context) {
  async function visit(request: FastifyRequest<{ Params: Params }>, reply: FastifyReply) {
    reply.type("text/html; charset=utf-8").header("Cache-Control", "no-store")
      .header("Referrer-Policy", "no-referrer").header("X-Content-Type-Options", "nosniff").header("Vary", "Accept-Language")
      .header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    const language = parseLanguage(request.headers["accept-language"]);
    const copy = messages[language];
    const unavailable = () => reply.code(404).send(document(language, copy.site, `<main><h1>${escapeHtml(copy.unavailable)}</h1></main>`));
    const { pool, activation, isDatabaseReady } = context;
    const { siteId } = request.params;
    const path = request.params["*"]?.replace(/\/$/, "") ?? "";
    const segments = path ? path.split("/") : [];
    if (!pool || !isDatabaseReady() || !activation.isEnabled() || !uuid.test(siteId) || segments.length > 16
        || segments.some(segment => segment.length > 80 || !slug.test(segment))) return unavailable();
    try {
      const view = await readPage(pool, siteId.toLowerCase(), segments);
      return view ? reply.send(renderPage(language, view)) : unavailable();
    } catch (error) {
      request.log.error({ err: error }, "Could not read the public website page.");
      return unavailable();
    }
  }
  app.get<{ Params: Params }>(base + ":siteId", visit);
  app.get<{ Params: Params }>(base + ":siteId/*", visit);
}
