import type { FastifyInstance, FastifyReply } from "fastify";
import type { Pool, PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { isServerModuleEnabled } from "../module-sdk.js";
import { readWebsitePublicPersonCards, readWebsitePersonContactInCards, type WebsitePublicPersonCard } from "./website-people-publication-source.js";
import { isWebsitePeoplePortrait, maxWebsitePeoplePortraitBytes, readWebsitePeoplePortraitMetadata,
  type WebsitePeoplePortraitMetadata } from "./website-people-portraits.js";
import { prepareWebsitePeopleSectionSelection, readPublishedWebsitePeopleSection } from "./website-people-sections.js";
import { readWebsitePeoplePublicTagSelection, type WebsitePeoplePublicTag } from "./website-people-tags.js";

const base = "/api/public/people-records/website-people/";
const sectionBase = base + "sections/";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const pageSize = 24;
const contactLabels = { en: "Contact", de: "Kontaktieren", fr: "Contacter", it: "Contatta" } as const;
type PersonPlacement = "directory" | "section";

export function websitePersonContactHref(kind: PersonPlacement, placementId: string, cardId: string) {
  return "/api/public/website-contact/person/" + kind + "/" + placementId + "/" + cardId;
}
const phrases = {
  en: { title: "Website People", unavailable: "This People page is unavailable.", search: "Search people", submit: "Search", clear: "Clear filters",
    topic: "Topic", allTopics: "All topics", empty: "No people match this search.", email: "Email", phone: "Phone", pages: "People pages", previous: "Previous page", next: "Next page" },
  de: { title: "Personen auf der Website", unavailable: "Diese Personenseite ist nicht verfügbar.", search: "Personen suchen", submit: "Suchen", clear: "Filter zurücksetzen",
    topic: "Thema", allTopics: "Alle Themen", empty: "Keine Personen entsprechen dieser Suche.", email: "E-Mail", phone: "Telefon", pages: "Personenseiten", previous: "Vorherige Seite", next: "Nächste Seite" },
  fr: { title: "Personnes sur le site", unavailable: "Cette page de personnes est indisponible.", search: "Rechercher des personnes", submit: "Rechercher", clear: "Effacer les filtres",
    topic: "Thème", allTopics: "Tous les thèmes", empty: "Aucune personne ne correspond à cette recherche.", email: "E-mail", phone: "Téléphone", pages: "Pages de l’annuaire", previous: "Page précédente", next: "Page suivante" },
  it: { title: "Persone sul sito", unavailable: "Questa pagina delle persone non è disponibile.", search: "Cerca persone", submit: "Cerca", clear: "Azzera i filtri",
    topic: "Argomento", allTopics: "Tutti gli argomenti", empty: "Nessuna persona corrisponde alla ricerca.", email: "Email", phone: "Telefono", pages: "Pagine dell’elenco", previous: "Pagina precedente", next: "Pagina successiva" },
};
type Language = keyof typeof phrases;
type Page = { departmentId: string; title: string; showEmail: boolean; showPhone: boolean; showPortraits: boolean; showContact: boolean };
type Filters = { q: string; page: number; tag: string };

function languagePreference(header: string | undefined): Language {
  const choices = header?.split(",").flatMap(value => {
    const match = /^\s*([a-z]{2})(?:-[a-z0-9]+)*\s*(?:;\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?\s*$/i.exec(value);
    if (!match) return [];
    const language = match[1]!.toLowerCase();
    const quality = Number(match[2] ?? 1);
    return quality > 0 && Object.hasOwn(phrases, language) ? [{ language: language as Language, quality }] : [];
  });
  return choices?.sort((a, b) => b.quality - a.quality)[0]?.language ?? "en";
}

function parseFilters(query: Record<string, unknown>): Filters | null {
  const { q = "", page = "", tag = "" } = query;
  if (typeof q !== "string" || q.length > 120 || /[\x00-\x1f\x7f]/.test(q)
    || typeof page !== "string" || (page !== "" && !/^[1-9]\d{0,8}$/.test(page))
    || typeof tag !== "string" || tag.length > 60 || (tag !== "" && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(tag))) return null;
  return { q: q.trim(), page: Number(page || "1"), tag };
}

function escapeHtml(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function pageHtml(language: Language, title: string, body: string) {
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title>
  <style>
  :root{color-scheme:light dark;--ink:#1d2730;--quiet:#39515e;--paper:#f8f6f0;--card:#fffefa;--line:#bbc8cc;--accent:#265568}
  @media(prefers-color-scheme:dark){:root{--ink:#f0f5f5;--quiet:#bbd0d9;--paper:#162329;--card:#203238;--line:#4b626c;--accent:#a4d9ef}}
  *{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:1rem/1.55 system-ui,sans-serif}
  main{width:min(72rem,100% - 2rem);margin:auto;padding-block:clamp(1.5rem,5vw,4.5rem)}
  h1,h2,p,dd{overflow-wrap:anywhere}h1{font:500 clamp(2.25rem,7vw,4rem)/1.12 Georgia,serif;padding-bottom:1rem;border-bottom:.22rem solid var(--accent)}
  h2{font-size:1.35rem;line-height:1.25;margin:0}.role{color:var(--quiet);margin:.15rem 0 0}.bio{white-space:pre-wrap}
  form,nav{display:flex;flex-wrap:wrap;align-items:end;gap:.75rem}form{margin-bottom:1.35rem}
  label{display:grid;gap:.25rem;flex:1;min-width:min(12rem,100%)}a{color:var(--accent);text-underline-offset:.18em}
  input,select,button{background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:.4rem;min-height:2.65rem;padding:.45rem .65rem;font:inherit}
  button{font-weight:650}form a,nav a{padding:.5rem .15rem}.people{list-style:none;margin:0;padding:0;display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(min(17rem,100%),1fr))}
  figure{margin:0 0 .8rem}figure img{display:block;width:min(100%,13rem);height:auto;border-radius:.45rem}figcaption{font-size:.85rem;color:var(--quiet)}
  .people li{background:var(--card);border:1px solid var(--line);border-radius:.6rem;padding:clamp(.85rem,2vw,1.45rem)}
  dl{display:grid;grid-template-columns:max-content 1fr;gap:.2rem .65rem}dd{margin:0}dt{color:var(--quiet)}nav{margin-top:1.5rem;justify-content:space-between}
  :focus-visible{outline:.18rem solid var(--accent);outline-offset:.16rem}
  </style></head><body><main><h1>${escapeHtml(title)}</h1>${body}</main></body></html>`;
}

function contactLinks(card: WebsitePublicPersonCard, language: Language) {
  const entries: string[] = [];
  if (card.email && /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9.-]*[A-Z0-9])?\.[A-Z]{2,}$/i.test(card.email)) {
    const [local, domain] = card.email.split("@");
    entries.push(`<dt>${escapeHtml(phrases[language].email)}</dt><dd><a href="mailto:${encodeURIComponent(local!)}@${domain}">${escapeHtml(card.email)}</a></dd>`);
  }
  if (card.phone) {
    const number = card.phone.replace(/[ .()-]/g, "");
    if (/^\+?[0-9]{3,20}$/.test(number)) {
      entries.push(`<dt>${escapeHtml(phrases[language].phone)}</dt><dd><a href="tel:${number}">${escapeHtml(card.phone)}</a></dd>`);
    }
  }
  return entries.length ? "<dl>" + entries.join("") + "</dl>" : "";
}

function renderPage(language: Language, path: string, title: string, filters: Filters, entries: WebsitePublicPersonCard[],
  portraits: ReadonlyMap<string, WebsitePeoplePortraitMetadata>, tags: readonly WebsitePeoplePublicTag[],
) {
  const copy = phrases[language];
  const activeTag = tags.some(item => item.slug === filters.tag) ? filters.tag : "";
  const tagSelect = tags.length ? `<label>${escapeHtml(copy.topic)}<select name="tag">
    <option value="">${escapeHtml(copy.allTopics)}</option>
    ${tags.map(tag => `<option value="${escapeHtml(tag.slug)}"${tag.slug === activeTag ? " selected" : ""}>${escapeHtml(tag.label)}</option>`).join("")}
  </select></label>` : "";
  const form = `<form method="get" action="${path}"><label>${escapeHtml(copy.search)}
    <input type="search" name="q" maxlength="120" value="${escapeHtml(filters.q)}"></label>${tagSelect}
    <button type="submit">${escapeHtml(copy.submit)}</button><a href="${path}">${escapeHtml(copy.clear)}</a></form>`;
  const directory = renderCards(language, path, entries.slice(0, pageSize), portraits);
  function link(page: number, rel: "prev" | "next", label: string) {
    const params = new URLSearchParams();
    if (filters.q) params.set("q", filters.q);
    if (activeTag) params.set("tag", activeTag);
    if (page > 1) params.set("page", String(page));
    return `<a rel="${rel}" href="${escapeHtml(path + (params.size ? "?" + params : ""))}">${escapeHtml(label)}</a>`;
  }
  const previous = filters.page > 1 ? link(filters.page - 1, "prev", copy.previous) : "";
  const next = entries.length > pageSize ? link(filters.page + 1, "next", copy.next) : "";
  const nav = previous || next ? `<nav aria-label="${escapeHtml(copy.pages)}">${previous}${next}</nav>` : "";
  return pageHtml(language, title, form + directory + nav);
}

function renderCards(language: Language, path: string, entries: readonly WebsitePublicPersonCard[], portraits: ReadonlyMap<string, WebsitePeoplePortraitMetadata>) {
  const people = entries.map(card => {
    const portrait = portraits.get(card.cardId);
    const picture = portrait ? `<figure><img src="${path}/portraits/${card.cardId}" alt="${escapeHtml(portrait.altText)}" loading="lazy">
      ${portrait.credit ? `<figcaption>${escapeHtml(portrait.credit)}</figcaption>` : ""}</figure>` : "";
    return `<li><article>${picture}
    <h2>${escapeHtml(card.firstName)} ${escapeHtml(card.lastName)}</h2>
    ${card.roleTitle ? `<p class="role">${escapeHtml(card.roleTitle)}</p>` : ""}
    ${card.description ? `<p class="bio">${escapeHtml(card.description)}</p>` : ""}
    ${contactLinks(card, language)}
    ${card.contactAvailable ? `<p><a href="${websitePersonContactHref(path.startsWith(sectionBase) ? "section" : "directory", path.split("/").at(-1)!, card.cardId)}">${contactLabels[language]}</a></p>` : ""}
  </article></li>`;
  });
  return people.length ? `<ul class="people">${people.join("")}</ul>` : `<p>${escapeHtml(phrases[language].empty)}</p>`;
}

async function websitePeopleRead<T>(pool: Pool, get: (client: PoolClient) => Promise<T>) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const result = await get(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function readPublicPage(pool: Pool, pageId: string, filters: Filters) {
  return websitePeopleRead(pool, async client => {
    const { rows: [page] } = await client.query<Page>(
      `SELECT site.id AS "departmentId", settings.title, settings.show_email AS "showEmail", settings.show_phone AS "showPhone",settings.show_portraits AS "showPortraits",settings.show_contact AS "showContact"
         FROM people_website_public_settings settings
         JOIN departments site ON site.id=settings.department_id AND 'people-records'=ANY(site.enabled_modules)
        WHERE settings.page_id=$1 AND settings.enabled`,
      [pageId],
    );
    const tags = page ? await readWebsitePeoplePublicTagSelection(client, page.departmentId) : undefined;
    const selectedTag = tags?.visitorTags.find(item => item.slug === filters.tag);
    const cards = page && tags && (!filters.tag || selectedTag) ? await readWebsitePublicPersonCards(client, page.departmentId, {
      showEmail: page.showEmail, showPhone: page.showPhone, showContact: page.showContact, search: filters.q, limit: pageSize + 1, offset: (filters.page - 1) * pageSize,
      visitorTagId: selectedTag?.id, contentTagIds: tags.contentRestricted ? tags.contentTags.map(item => item.id) : undefined,
    }) : [];
    const portraits = page?.showPortraits
      ? await readWebsitePeoplePortraitMetadata(client, page.departmentId, cards.slice(0, pageSize).map(card => card.cardId)) : new Map();
    return page ? { title: page.title, cards, portraits, tags: tags?.visitorTags ?? [] } : null;
  });
}

async function readSectionCards(client: PoolClient, sectionId: string) {
  const section = await readPublishedWebsitePeopleSection(client, sectionId);
  if (!section) return null;
  const selection = await prepareWebsitePeopleSectionSelection(client, section.departmentId, section.selection);
  const cards = await readWebsitePublicPersonCards(client, section.departmentId, {
    showEmail: section.showEmail, showPhone: section.showPhone, showContact: section.showContact, search: "", limit: section.maxCards, offset: 0,
    visitorTagId: selection.tagId ?? undefined, cardIds: selection.cardIds ?? undefined,
    roleContactIds: selection.roleContactIds ?? undefined,
  });
  return { section, cards };
}

/** Resolve the exact public placement without putting a recipient address into any public projection. */
export async function resolveWebsitePersonContact(
  client: PoolClient, kind: PersonPlacement, rawPlacementId: string, rawCardId: string,
): Promise<{ departmentId: string; recipientEmail: string; title: string; returnPath: string } | null> {
  if (!isServerModuleEnabled("people-records") || !uuid.test(rawPlacementId) || !uuid.test(rawCardId)) return null;
  const placementId = rawPlacementId.toLowerCase(), cardId = rawCardId.toLowerCase();
  if (kind === "section") {
    const section = await readPublishedWebsitePeopleSection(client, placementId);
    if (!section?.showContact) return null;
    const selection = await prepareWebsitePeopleSectionSelection(client, section.departmentId, section.selection);
    const result = await readWebsitePersonContactInCards(client, section.departmentId, {
      showContact: true, showEmail: false, showPhone: false, search: "", limit: section.maxCards, offset: 0,
      visitorTagId: selection.tagId ?? undefined, cardIds: selection.cardIds ?? undefined,
      roleContactIds: selection.roleContactIds ?? undefined,
    }, cardId);
    return result ? { ...result, departmentId: section.departmentId, returnPath: sectionBase + placementId } : null;
  }
  if (kind !== "directory") return null;
  const { rows: [page] } = await client.query<{ departmentId: string }>(`
    SELECT site.id AS "departmentId" FROM people_website_public_settings settings
      JOIN departments site ON site.id=settings.department_id AND 'people-records'=ANY(site.enabled_modules)
     WHERE settings.page_id=$1 AND settings.enabled AND settings.show_contact`, [placementId]);
  if (!page) return null;
  const tags = await readWebsitePeoplePublicTagSelection(client, page.departmentId);
  const result = await readWebsitePersonContactInCards(client, page.departmentId, {
    showContact: true, showEmail: false, showPhone: false, search: "", limit: 1, offset: 0, cardIds: [cardId],
    contentTagIds: tags.contentRestricted ? tags.contentTags.map(item => item.id) : undefined,
  }, cardId);
  return result ? { ...result, departmentId: page.departmentId, returnPath: base + placementId } : null;
}

function websitePeoplePageHeaders(reply: FastifyReply) {
  reply.type("text/html; charset=utf-8")
    .header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
    .header("Cache-Control", "no-store").header("Referrer-Policy", "no-referrer").header("Vary", "Accept-Language");
}

export function registerPublicWebsitePeople(
  app: FastifyInstance, context: Pick<ModuleServerContext, "activation" | "pool" | "isDatabaseReady">,
) {
  app.get<{ Params: { pageId: string }; Querystring: Record<string, unknown> }>(base + ":pageId", async (request, reply) => {
    websitePeoplePageHeaders(reply);
    const language = languagePreference(request.headers["accept-language"]);
    const unavailable = () => reply.code(404).send(pageHtml(language, phrases[language].title, `<p>${escapeHtml(phrases[language].unavailable)}</p>`));
    const filters = parseFilters(request.query);
    if (!context.pool || !context.isDatabaseReady() || !context.activation.isEnabled() || !filters || !uuid.test(request.params.pageId)) return unavailable();
    const id = request.params.pageId.toLowerCase();
    try {
      const page = await readPublicPage(context.pool, id, filters);
      return page ? reply.send(renderPage(language, base + id, page.title, filters, page.cards, page.portraits, page.tags)) : unavailable();
    } catch (error) {
      request.log.error({ err: error }, "Could not read the public Website People page.");
      return unavailable();
    }
  });

  app.get<{ Params: { sectionId: string } }>(sectionBase + ":sectionId", async (request, reply) => {
    websitePeoplePageHeaders(reply);
    const language = languagePreference(request.headers["accept-language"]);
    const copy = phrases[language];
    const unavailable = () => reply.code(404).send(pageHtml(language, copy.title, `<p>${escapeHtml(copy.unavailable)}</p>`));
    const { sectionId } = request.params;
    if (!context.pool || !context.isDatabaseReady() || !context.activation.isEnabled() || !uuid.test(sectionId)) return unavailable();
    const id = sectionId.toLowerCase();
    try {
      const page = await websitePeopleRead(context.pool, async client => {
        const scope = await readSectionCards(client, id);
        if (!scope) return null;
        const { section, cards } = scope;
        const portraits = section.showPortraits
          ? await readWebsitePeoplePortraitMetadata(client, section.departmentId, cards.map(card => card.cardId)) : new Map();
        return { title: section.title, cards, portraits };
      });
      return page ? reply.send(pageHtml(language, page.title, renderCards(language, sectionBase + id, page.cards, page.portraits))) : unavailable();
    } catch (error) {
      request.log.error({ err: error }, "Could not read this public Website People section.");
      return unavailable();
    }
  });

  app.get<{ Params: { sectionId: string; cardId: string } }>(sectionBase + ":sectionId/portraits/:cardId", async (request, reply) => {
    reply.header("Cache-Control", "no-store").header("Referrer-Policy", "no-referrer").header("X-Content-Type-Options", "nosniff");
    const unavailable = () => reply.code(404).type("text/plain; charset=utf-8").send("This Website People portrait is unavailable.");
    const { sectionId, cardId } = request.params;
    if (!context.pool || !context.isDatabaseReady() || !context.activation.isEnabled() || !uuid.test(sectionId) || !uuid.test(cardId)) return unavailable();
    const id = cardId.toLowerCase();
    try {
      const image = await websitePeopleRead(context.pool, async client => {
        const scope = await readSectionCards(client, sectionId.toLowerCase());
        if (!scope?.section.showPortraits || !scope.cards.some(card => card.cardId === id)) return undefined;
        const { rows: [portrait] } = await client.query<{ contentType: string; content: Buffer }>(
          `SELECT content_type AS "contentType",content FROM people_website_portraits
            WHERE department_id=$1 AND card_id=$2 AND octet_length(content) BETWEEN 1 AND $3`,
          [scope.section.departmentId, id, maxWebsitePeoplePortraitBytes],
        );
        return portrait && isWebsitePeoplePortrait(portrait.contentType, portrait.content) ? portrait : undefined;
      });
      return image ? reply.type(image.contentType).header("Content-Disposition", "inline").send(image.content) : unavailable();
    } catch (error) {
      request.log.error({ err: error }, "Could not read this public Website People section portrait.");
      return unavailable();
    }
  });
}
