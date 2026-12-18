import { websiteAppearanceColorKeys, websiteAppearanceColors, websiteAppearanceFonts, websiteExternalServices, websiteOverviewAxes, type WebsiteOverviewVisitorQuery, type WebsiteFormattedTextParagraph, type WebsiteFormattedTextInline } from "@smart-church/contracts";
import { normalizeOverviewVisitorQuery } from "./overview-filters.js";
import { registerPublicWebsitePageUnlock, sendWebsitePagePasswordChallenge } from "./public-page-password.js";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { addDays, startOfDay, wallDate } from "../../calendar-occurrences.js";
import type { WebsitePageCalendarOccurrence } from "./calendar-content.js";
import type { WebsiteSiteIdentity } from "./site-identity.js";
import { defaultWebsiteSiteAppearance, type WebsiteSiteAppearance } from "./site-appearance.js";
import { websiteRedirectRequestPath } from "./redirect-path.js";
import { readWebsitePageRedirect } from "./redirects.js";
import { websiteMediaConsentScript, websiteMediaPolicy, type MediaDirectiveSource } from "./media-consent.js";
import { flattenWebsitePageBlocks, isWebsitePageContainerType, walkWebsitePageBlocks } from "./page-containers.js";
import { renderWebsitePageContainer, websitePageContainerStyles, websitePageContainerNeedsScript,
  websitePageTabsScript, websitePageTabsScriptHash } from "./page-container-presentation.js";
import { renderWebsiteEditorialBlock, websiteEditorialNeedsScript, websiteEditorialStyles } from "./editorial-presentation.js";
import { renderWebsitePageHeader, websitePageHeaderNeedsScript, websitePageHeaderScript,
  websitePageHeaderScriptHash, websitePageHeaderStyles } from "./page-header-presentation.js";
import { websiteBrandingImageHref, websitePageImageHref } from "./public-image.js";
import type { ModuleServerContext } from "../module-sdk.js";
import { readPublishedWebsitePage, readPublishedNativeWebsitePage, type PublicWebsitePage, type ResolvedWebsiteSiteLink } from "./publication-source.js";
import { normalizeWebsiteNativeTarget, websiteNativeContentBase } from "./native-content-path.js";
import { readNativeSlugTarget } from "./native-content-slugs.js";
import { readWebsiteNativeSourceId } from "./native-content-links.js";
import { readEnabledWebsiteDepartment } from "./published-page-reference.js";
import { recordWebsiteAnalyticsView } from "./website-analytics-collect.js";
import { renderWebsiteSharing, websiteSharingScript, websiteSharingScriptHash, websiteSharingStyles } from "./site-sharing-presentation.js";
import { websiteCleanNativeBase, websiteReservedPageBase, websiteDomainPublicHref, websiteDomainStillScoped, type WebsiteDomainSession } from "./website-domain-routing.js";

const base = "/api/public/website-pages/";
const pagePolicy = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const messages = {
  en: { navigation: "Website navigation", unavailable: "This page is unavailable.", site: "Website" },
  de: { navigation: "Website-Navigation", unavailable: "Diese Seite ist nicht verfügbar.", site: "Website" },
  fr: { navigation: "Navigation du site", unavailable: "Cette page est indisponible.", site: "Site web" },
  it: { navigation: "Navigazione del sito", unavailable: "Questa pagina non è disponibile.", site: "Sito web" },
};
type Language = keyof typeof messages;
const sourceCopy = {
  en: { calendar: "Open calendar", groups: "Open group directory", event: "Event website", view: "Group details",
    groupSignup: "Sign up for the group", eventSignup: "Register for the event", allDay: "All day", aiImage: "AI-generated image",
    noEvents: "No events match this selection.", noGroups: "No groups match this selection." },
  de: { calendar: "Kalender öffnen", groups: "Gruppenverzeichnis öffnen", event: "Website zur Veranstaltung", view: "Gruppendetails",
    groupSignup: "Für die Gruppe anmelden", eventSignup: "Für die Veranstaltung anmelden", allDay: "Ganztägig", aiImage: "KI-generiertes Bild",
    noEvents: "Für diese Auswahl sind keine Veranstaltungen vorhanden.", noGroups: "Für diese Auswahl sind keine Gruppen vorhanden." },
  fr: { calendar: "Ouvrir le calendrier", groups: "Ouvrir l’annuaire des groupes", event: "Site de l’événement", view: "Détails du groupe",
    groupSignup: "S’inscrire au groupe", eventSignup: "S’inscrire à l’événement", allDay: "Toute la journée", aiImage: "Image générée par IA",
    noEvents: "Aucun événement ne correspond à cette sélection.", noGroups: "Aucun groupe ne correspond à cette sélection." },
  it: { calendar: "Apri il calendario", groups: "Apri l’elenco dei gruppi", event: "Sito dell’evento", view: "Dettagli del gruppo",
    groupSignup: "Iscriviti al gruppo", eventSignup: "Iscriviti all’evento", allDay: "Tutto il giorno", aiImage: "Immagine generata con IA",
    noEvents: "Nessun evento corrisponde a questa selezione.", noGroups: "Nessun gruppo corrisponde a questa selezione." },
};
const newsCopy = {
  en: { open: "Open News", article: "News item", empty: "No published news matches this selection." },
  de: { open: "Nachrichten öffnen", article: "Nachricht", empty: "Für diese Auswahl sind keine veröffentlichten Nachrichten vorhanden." },
  fr: { open: "Ouvrir les actualités", article: "Actualité", empty: "Aucune actualité publiée ne correspond à cette sélection." },
  it: { open: "Apri le notizie", article: "Notizia", empty: "Nessuna notizia pubblicata corrisponde a questa selezione." },
};
type PageBlock = PublicWebsitePage["page"]["blocks"][number];
type SourceBlock = Extract<PageBlock, { type: "calendar" | "groups" }>;
type Params = { siteId: string; "*"?: string };
type Context = Pick<ModuleServerContext, "activation" | "isDatabaseReady" | "pool" | "lockDepartmentForWrite">;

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

function appearanceStyles(appearance: WebsiteSiteAppearance) {
  const colors = websiteAppearanceColors(appearance);
  const typography = websiteAppearanceFonts(appearance.typography);
  const { radius, weight, leading } = {
    default: { radius: ".5rem", weight: 500, leading: 1.65 },
    modern: { radius: ".85rem", weight: 750, leading: 1.55 },
    classic: { radius: "0", weight: 500, leading: 1.7 },
  }[appearance.theme];
  const palette = (mode: "light" | "dark") => websiteAppearanceColorKeys.map(key => `--${key}:${colors[mode][key]}`).join(";");
  return `:root{color-scheme:light dark;--body-font:${typography.body};--heading-font:${typography.heading};--section-font:${appearance.typography === "default" ? typography.body : typography.heading};--card-radius:${radius};--heading-weight:${weight};--body-leading:${leading};${palette("light")}}
@media(prefers-color-scheme:dark){:root{${palette("dark")}}}`;
}

function document(language: Language, title: string, content: string, head = "", appearance = defaultWebsiteSiteAppearance, pageStyles = "") {
  return `<!doctype html>
<html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
${head}
<style>
${appearanceStyles(appearance)}
${pageStyles}
*{box-sizing:border-box}body{margin:0;background:var(--canvas);color:var(--ink);font:1rem/var(--body-leading) var(--body-font)}
header,main,footer{width:min(100% - 2rem,76rem);margin:auto}
footer{padding:1.75rem 0 2.5rem;border-top:1px solid var(--line);overflow-wrap:anywhere}footer h2{margin:0 0 .65rem}footer address{font-style:normal}footer p{margin:.35rem 0}footer ul{list-style:none;margin:.35rem 0;padding:0}footer .public-social{display:flex;flex-wrap:wrap;gap:.3rem 1rem}
header{padding:1.75rem 0;border-bottom:1px solid var(--line)}main{padding:clamp(2rem,7vw,6rem) 0}
.site-header.is-sticky{position:sticky;top:0;z-index:2;background:var(--canvas)}
.site-header[data-layout=inline]{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.5rem 1rem}
.site-header[data-layout=centered]{text-align:center}.site-header[data-layout=centered] nav ul,.site-header[data-layout=centered] .header-actions{justify-content:center}
.site-header[data-layout=inline] nav ul{margin-top:0}
.site-header[data-tone=panel],main[data-tone=panel],footer[data-tone=panel]{background:var(--panel);padding-inline:1rem}
.site-header[data-tone=accent],main[data-tone=accent],footer[data-tone=accent]{background:var(--accent);color:var(--canvas);padding-inline:1rem}
main[data-tone=accent] .subtitle,main[data-tone=accent] .page-images figcaption,main[data-tone=accent] a{color:var(--canvas)}
main[data-tone=accent] a:focus-visible,main[data-tone=accent] .disclosure summary:focus-visible{outline-color:currentColor}
main[data-tone=accent] .source-items article,main[data-tone=accent] .portal .block{color:var(--ink)}
main[data-tone=accent] .source-items article a,main[data-tone=accent] .portal .block a,main[data-tone=accent] .portal a.block{color:var(--accent)}
.site-header[data-tone=accent] a,footer[data-tone=accent] a{color:inherit}
.site-header[data-tone=accent] a:focus-visible,footer[data-tone=accent] a:focus-visible{outline-color:var(--canvas)}
.header-actions,.footer-links{display:flex;flex-wrap:wrap;align-items:center;list-style:none;margin:.6rem 0 0;padding:0;gap:.5rem .85rem}
.site-action-button{display:inline-block;border:1px solid currentColor;border-radius:var(--card-radius);padding:.25rem .7rem}
.footer-brand{margin-bottom:.75rem}.footer-note{white-space:pre-wrap;overflow-wrap:anywhere}
.back-to-top{position:fixed;z-index:3;right:1rem;bottom:1rem;color:var(--ink);background:var(--panel);border:1px solid var(--line);border-radius:var(--card-radius);padding:.4rem .7rem}
.site{font-weight:700;letter-spacing:.01em}.site.branded{display:inline-flex;align-items:center;gap:.65rem}.site.branded img{display:block;width:auto;max-width:min(32vw,8rem);max-height:3rem;object-fit:contain}h1,h2,p{overflow-wrap:anywhere}h2,h3{font-family:var(--section-font)}h1{font-family:var(--heading-font);font-weight:var(--heading-weight);font-size:clamp(2.25rem,8vw,5.2rem);line-height:1.08;margin:0}
.subtitle{color:var(--muted);font-size:1.2rem;margin:.65rem 0 1.5rem}
a{color:var(--accent);text-underline-offset:.18em}a:focus-visible{outline:.16rem solid var(--accent);outline-offset:.2rem}
nav ul{list-style:none;margin:.55rem 0 0;padding:0;display:flex;flex-wrap:wrap;gap:.25rem .75rem}nav ul ul{margin-left:.65rem}
nav a{display:inline-block;padding:.18rem 0}nav a[aria-current=page]{font-weight:700}
.content{margin:clamp(1.2rem,4vw,3rem) 0}.content.standard,.content.overview{max-width:48rem}.content.portal{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(18rem,100%),1fr));gap:1rem}
.website-overview{margin:2rem 0}.website-overview-filters{display:flex;align-items:end;flex-wrap:wrap;gap:.8rem;margin:1rem 0}.website-overview-filters label{display:grid;gap:.3rem}.website-overview-filters select,.website-overview-filters button{font:inherit;color:var(--ink);background:var(--panel);border:1px solid var(--line);padding:.5rem;border-radius:.3rem}.website-overview-items{list-style:none;padding:0;display:grid;gap:1rem}.website-overview-items[data-presentation=cards]{grid-template-columns:repeat(auto-fit,minmax(min(17rem,100%),1fr))}.website-overview-items article{padding:1rem;background:var(--panel);border:1px solid var(--line);border-radius:var(--card-radius);min-width:0;height:100%}.website-overview-items h3{margin:0;overflow-wrap:anywhere}.website-overview-items figure{margin:0 0 .65rem}.website-overview-items img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:.35rem}.website-overview-items[data-presentation=list] article,.website-overview-items[data-presentation=compact] article{display:flex;align-items:start;gap:1rem}.website-overview-items[data-presentation=list] figure,.website-overview-items[data-presentation=compact] figure{flex:0 0 min(26%,12rem);margin:0}.website-overview-items[data-presentation=compact] article{padding:.65rem}.website-overview-items[data-presentation=compact] figure{flex-basis:5rem}.website-overview-items article>div{min-width:0}.website-overview-excerpt{overflow-wrap:anywhere;white-space:pre-wrap}\n.website-page-columns{display:grid;grid-template-columns:minmax(0,1fr);gap:1.5rem;margin:clamp(1.2rem,4vw,3rem) 0}.website-page-columns>.content{min-width:0;margin:0}.website-page-sidebar{min-width:0;display:grid;align-content:start;gap:1.25rem;overflow-wrap:anywhere}.website-page-sidebar>*{min-width:0;margin:0}.website-page-sidebar figure{max-width:100%}.website-page-sidebar .website-editorial-slide.has-picture-and-copy{display:flex;flex-direction:column}@media(min-width:52rem){.website-page-columns{grid-template-columns:minmax(0,1fr) minmax(15rem,22rem);gap:clamp(1.5rem,4vw,3rem);align-items:start}}
.website-sidebar-banner{margin:0}.website-sidebar-banner img{display:block;width:100%;height:auto;border-radius:var(--card-radius)}.website-sidebar-banner figcaption{font-size:.85em;margin-top:.35rem;color:var(--muted);overflow-wrap:anywhere}main[data-tone=accent] .website-sidebar-banner figcaption{color:var(--canvas)}
.people-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(13rem,100%),1fr));gap:1rem;padding:0;list-style:none}.people-cards figure{margin:0}.people-cards img{width:100%;max-width:15rem;height:auto;border-radius:.4rem}.people-cards p{white-space:pre-wrap}.people-block{grid-column:1/-1}
.source-block{grid-column:1/-1}.source-items{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(16rem,100%),1fr));gap:1rem;padding:0;list-style:none}.source-items article{height:100%;padding:1rem;background:var(--panel);border:1px solid var(--line);border-radius:var(--card-radius)}.source-items h3{margin:0;overflow-wrap:anywhere}.source-items p{white-space:pre-wrap}.source-items figure{margin:.5rem 0}.source-items img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:.35rem}.source-links{display:flex;flex-wrap:wrap;gap:.35rem .9rem}
.page-images{grid-column:1/-1}.page-images figure{margin:0}.page-images figure img{border-radius:.45rem;display:block;width:100%;aspect-ratio:16/9;object-fit:cover}.page-images figcaption{color:var(--muted);margin-top:.4rem;overflow-wrap:anywhere}.page-image-gallery{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(15rem,100%),1fr));gap:1rem;list-style:none;padding:0;margin:0}
.website-contact-form{grid-column:1/-1}.website-contact-form .contact-fields{display:grid;gap:.65rem}.website-contact-form label{display:grid;gap:.2rem}.website-contact-form :is(input,textarea,button){font:inherit;padding:.4rem .6rem;border:1px solid var(--line);border-radius:.25rem;color:var(--ink);background:var(--panel)}.website-contact-form textarea{resize:vertical}.website-contact-form button{justify-self:start;cursor:pointer}.website-contact-form p{white-space:pre-wrap}.website-contact-form img{width:100%;border-radius:var(--card-radius)}.website-contact-form .contact-trap,.website-contact-receipt:not(:target){display:none}.website-contact-receipt{border:1px solid var(--line);background:var(--panel);color:var(--ink);padding:.6rem 1rem}.website-contact-form[data-layout=split] .contact-body{display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(min(15rem,100%),1fr))}
.hosted-media video,.hosted-media audio,.external-media iframe,.external-media video,.external-media audio{width:100%;max-width:100%}.hosted-media video{display:block;max-height:75vh;background:#000}.external-media iframe{border:0;min-height:12rem}.external-media[data-format=video] iframe{aspect-ratio:16/9}.website-losungen blockquote{white-space:pre-wrap;margin:.5rem 0;padding-inline-start:1rem;border-inline-start:.2rem solid currentColor}.website-losungen h3{margin:1em 0 .35em}.website-losungen time,.website-losungen .source-credit{font-size:.9rem}.external-service iframe{height:clamp(22rem,65vh,42rem)}.external-service[data-media-category=map] iframe{height:clamp(18rem,50vh,32rem)}.external-media [data-media-player]{margin-top:1rem}.external-media button{font:inherit;padding:.36rem .8rem;color:var(--ink);background:var(--panel);border:1px solid var(--line);border-radius:.3rem;cursor:pointer}.external-media button:focus-visible{outline:.16rem solid var(--accent);outline-offset:.2rem}
.disclosure{margin:.75rem 0;overflow-wrap:anywhere}.disclosure summary{cursor:pointer;font-weight:700}.disclosure summary:focus-visible{outline:.16rem solid var(--accent);outline-offset:.2rem}.disclosure p{white-space:pre-wrap}
.block{white-space:pre-wrap;overflow-wrap:anywhere}.website-formatted-text{white-space:normal}.website-formatted-text :is(p,ul,ol,blockquote){margin:.65em 0}.website-formatted-text :is(h2,h3,h4){margin:1em 0 .4em}.website-formatted-text :is(ul,ol){padding-inline-start:1.6em}.website-formatted-text blockquote{padding-inline-start:1rem;border-inline-start:.2rem solid currentColor}.website-formatted-text>:first-child{margin-top:0}.website-formatted-text>:last-child{margin-bottom:0}details.disclosure{white-space:normal}.portal .block{margin:0;padding:1.25rem;background:var(--panel);border:1px solid var(--line);border-radius:var(--card-radius)}
</style></head><body id="website-top">${content}</body></html>`;
}

const sidebarCopy = {
  en: { label: "Sidebar", bannerLink: "Open banner link" },
  de: { label: "Seitenleiste", bannerLink: "Banner-Link öffnen" },
  fr: { label: "Barre latérale", bannerLink: "Ouvrir le lien de la bannière" },
  it: { label: "Barra laterale", bannerLink: "Apri il collegamento al banner" },
};

const navigationCopy = {
  en: { home: "Home", top: "Back to top" },
  de: { home: "Startseite", top: "Nach oben" },
  fr: { home: "Accueil", top: "Retour en haut" },
  it: { home: "Home", top: "Torna in alto" },
};

function renderNavigation(language: Language, sitePath: string, view: PublicWebsitePage) {
  const navigation = new Map<string | null, PublicWebsitePage["navigation"]>();
  for (const link of view.navigation) {
    const siblings = navigation.get(link.parentId) ?? [];
    siblings.push(link);
    navigation.set(link.parentId, siblings);
  }
  function render(parent: string | null): string {
    const entries = navigation.get(parent) ?? [];
    const home = view.siteLayout.showHomeLink ? view.homePath : null;
    const extraHome = parent === null && home && !view.navigation.some(entry => entry.path === home)
      ? `<li><a href="${escapeHtml(sitePath + home)}"${!view.page.nativeDetail && view.page.path === home ? ' aria-current="page"' : ""}>${navigationCopy[language].home}</a></li>` : "";
    if (!entries.length && !extraHome) return "";
    return `<ul>${extraHome}${entries.map(entry => `<li><a href="${escapeHtml(sitePath + entry.path)}"${!view.page.nativeDetail && entry.id === view.page.id ? ' aria-current="page"' : ""}>
      ${escapeHtml(entry.path === home ? navigationCopy[language].home : entry.label)}</a>${render(entry.id)}</li>`).join("")}</ul>`;
  }
  const items = render(null);
  return items ? `<nav aria-label="${escapeHtml(messages[language].navigation)}">${items}</nav>` : "";
}

function renderFormattedInline(nodes: WebsiteFormattedTextInline[]): string {
  return nodes.map(node => {
    if (node.type === "text") return escapeHtml(node.value);
    const children = renderFormattedInline(node.children);
    if (node.type === "link") return node.href ? `<a href="${escapeHtml(node.href)}" rel="noopener noreferrer">${children}</a>` : children;
    if (node.type === "managed-link") return children;
    if (node.type === "strong") return `<strong>${children}</strong>`;
    if (node.type === "emphasis") return `<em>${children}</em>`;
    return `<s>${children}</s>`;
  }).join("");
}

function renderWebsiteFormattedText(paragraphs: WebsiteFormattedTextParagraph[]) {
  const blocks = paragraphs.map(block => {
    if (block.type === "list") {
      const tag = block.ordered ? "ol" : "ul";
      const start = block.ordered && block.start !== 1 ? ` start="${block.start}"` : "";
      return `<${tag}${start}>${block.items.map(item => `<li>${renderFormattedInline(item)}</li>`).join("")}</${tag}>`;
    }
    const lines = block.lines.map(renderFormattedInline).join("<br>");
    if (block.type === "quote") return `<blockquote><p>${lines}</p></blockquote>`;
    if (block.type === "heading") return `<h${block.level}>${lines}</h${block.level}>`;
    return `<p>${lines}</p>`;
  });
  return `<div class="block website-formatted-text">${blocks.join("")}</div>`;
}

function sourceLink(href: string | null, label: string) {
  return href ? `<a href="${escapeHtml(href)}" rel="noopener noreferrer">${escapeHtml(label)}</a>` : "";
}

function occurrenceDate(language: Language, occurrence: WebsitePageCalendarOccurrence) {
  const date = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeZone: "UTC" });
  const clock = new Intl.DateTimeFormat(language, { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
  const cell = (datetime: string, value: string) => `<time datetime="${escapeHtml(datetime)}">${escapeHtml(value)}</time>`;
  if (occurrence.allDay && occurrence.startDate && occurrence.endDateExclusive) {
    const start = startOfDay(occurrence.startDate);
    const last = addDays(startOfDay(occurrence.endDateExclusive), -1);
    const through = last > start ? " – " + cell(last.toISOString().slice(0, 10), date.format(last)) : "";
    return cell(occurrence.startDate, date.format(start)) + through + " · " + sourceCopy[language].allDay;
  }
  const start = wallDate(occurrence.startsAt), end = wallDate(occurrence.endsAt);
  const first = cell(occurrence.startsAtUtc ?? occurrence.startsAt, date.format(start) + " · " + clock.format(start));
  if (occurrence.startsAt === occurrence.endsAt && occurrence.startsAtUtc === occurrence.endsAtUtc) return first;
  const last = (occurrence.startsAt.slice(0, 10) === occurrence.endsAt.slice(0, 10) ? "" : date.format(end) + " · ") + clock.format(end);
  return first + " – " + cell(occurrence.endsAtUtc ?? occurrence.endsAt, last);
}

const privateContactCopy = {
  en: { person: "Contact", leader: "Contact leader" },
  de: { person: "Kontaktieren", leader: "Gruppenleitung kontaktieren" },
  fr: { person: "Contacter", leader: "Contacter la personne responsable" },
  it: { person: "Contatta", leader: "Contatta il responsabile" },
};

type NativeContentImage = { href: string; altText: string; credit: string; focalX: number; focalY: number; aiGenerated?: boolean };

function renderNativeContentImage(language: Language, image: NativeContentImage | null | undefined) {
  if (!image) return "";
  const caption = [image.credit, image.aiGenerated ? sourceCopy[language].aiImage : ""].filter(Boolean).join(" · ");
  return `<figure><img src="${escapeHtml(image.href)}" alt="${escapeHtml(image.altText)}" loading="lazy" decoding="async"
    style="object-position:${image.focalX}% ${image.focalY}%">${caption ? `<figcaption>${escapeHtml(caption)}</figcaption>` : ""}</figure>`;
}

function renderSource(language: Language, block: SourceBlock) {
  const copy = sourceCopy[language];
  const notes = (values: (string | null)[]) => values.filter(Boolean).map(value => `<p>${escapeHtml(value!)}</p>`).join("");
  const links = (values: string[]) => values.some(Boolean) ? `<p class="source-links">${values.join("")}</p>` : "";
  const calendar = block.type === "calendar";
  const items = calendar ? block.occurrences.map(event => {
    return `<li><article><h3>${event.detailHref ? sourceLink(event.detailHref, event.title) : escapeHtml(event.title)}</h3><p>${occurrenceDate(language, event)}</p>
      ${renderNativeContentImage(language, event.image)}
      ${notes([event.subtitle, event.calendarName, event.place, event.description])}
      ${links([sourceLink(event.url, copy.event), sourceLink(event.groupHref, copy.groupSignup), sourceLink(event.eventHref, copy.eventSignup)])}
      </article></li>`;
  }) : block.groups.map(group => {
    const day = group.weekday ? new Intl.DateTimeFormat(language, { weekday: "long", timeZone: "UTC" })
      .format(new Date(Date.UTC(2024, 0, group.weekday))) : null;
    const meeting = [day, group.startTime, group.meetingName].filter(Boolean).join(" · ");
    return `<li><article><h3>${escapeHtml(group.name)}</h3>${renderNativeContentImage(language, group.image)}${notes([meeting, group.description])}
      ${links([sourceLink(group.detailHref, copy.view), sourceLink(group.signupHref, copy.groupSignup), sourceLink(group.contactHref, privateContactCopy[language].leader)])}</article></li>`;
  });
  return `<section class="source-block"><h2>${escapeHtml(block.title)}</h2>
    ${items.length ? `<ul class="source-items">${items.join("")}</ul>` : `<p>${calendar ? copy.noEvents : copy.noGroups}</p>`}
    <p>${calendar ? sourceLink(block.agendaHref, copy.calendar) : sourceLink(block.directoryHref, copy.groups)}</p></section>`;
}

function renderNews(language: Language, block: Extract<PageBlock, { type: "news" }>) {
  const copy = newsCopy[language];
  const format = new Intl.DateTimeFormat(language, { dateStyle: "long", timeZone: "UTC" });
  const items = block.articles.map(article => {
    const title = article.title || copy.article;
    const date = format.format(new Date(article.publishedAt));
    return `<li><article><h3>${article.href ? sourceLink(article.href, title) : escapeHtml(title)}</h3>
      <p>${article.groupName ? escapeHtml(article.groupName) + " · " : ""}
      <time datetime="${escapeHtml(article.publishedAt)}">${escapeHtml(date)}</time></p>
      ${renderNativeContentImage(language, article.image)}${article.summary ? `<p>${escapeHtml(article.summary)}</p>` : ""}</article></li>`;
  });
  return `<section class="source-block"><h2>${escapeHtml(block.title)}</h2>
    ${items.length ? `<ul class="source-items">${items.join("")}</ul>` : `<p>${copy.empty}</p>`}
    <p>${sourceLink(block.newsHref, copy.open)}</p></section>`;
}

const overviewCopy = {
  en: { filter: "Filter entries", all: "All", apply: "Apply filters", clear: "Clear filters", calendar: "Calendar", topic: "Topic", category: "Category", target: "Target group", age: "Age group", group: "Group" },
  de: { filter: "Einträge filtern", all: "Alle", apply: "Filter anwenden", clear: "Filter zurücksetzen", calendar: "Kalender", topic: "Thema", category: "Kategorie", target: "Zielgruppe", age: "Altersgruppe", group: "Gruppe" },
  fr: { filter: "Filtrer les entrées", all: "Tous", apply: "Appliquer les filtres", clear: "Effacer les filtres", calendar: "Calendrier", topic: "Thème", category: "Catégorie", target: "Public cible", age: "Tranche d’âge", group: "Groupe" },
  it: { filter: "Filtra le voci", all: "Tutti", apply: "Applica i filtri", clear: "Azzera i filtri", calendar: "Calendario", topic: "Argomento", category: "Categoria", target: "Destinatari", age: "Fascia d’età", group: "Gruppo" },
};

function renderOverview(language: Language, view: PublicWebsitePage) {
  if (!view.page.overview) return "";
  const { settings, result, filtered } = view.page.overview;
  const path = view.domainOrigin ? view.page.path : base + view.siteId + view.page.path;
  const copy = overviewCopy[language], source = sourceCopy[language], news = newsCopy[language];
  const choices = result?.choices ?? {};
  const fields = websiteOverviewAxes[settings.kind].flatMap(axis => {
    const allowed = choices[axis];
    if (!allowed?.length) return [];
    const options = allowed.map(option => `<option value="${escapeHtml(option.id)}"${result?.selected[axis] === option.id ? " selected" : ""}>${escapeHtml(option.name)}</option>`).join("");
    return [`<label>${copy[axis]}<select name="overview-${axis}"><option value="">${copy.all}</option>${options}</select></label>`];
  });
  const controls = fields.length ? `<form class="website-overview-filters" method="get" action="${escapeHtml(path)}" aria-label="${copy.filter}">${fields.join("")}
    <button type="submit">${copy.apply}</button>${sourceLink(path, copy.clear)}</form>`
    : filtered ? `<p>${sourceLink(path, copy.clear)}</p>` : "";

  const placeholder = result?.placeholder ? { ...result.placeholder,
    href: websitePageImageHref(view.siteId, view.page.id, result.placeholder.id), aiGenerated: false } : null;
  const photo = (image: NativeContentImage | null | undefined) =>
    renderNativeContentImage(language, settings.showImages ? image ?? placeholder : null);
  const excerpt = (value: string | null) => {
    if (!settings.showExcerpt || !value?.trim()) return "";
    const chars = Array.from(value.trim());
    return `<p class="website-overview-excerpt">${escapeHtml(chars.length > 320 ? chars.slice(0, 320).join("") + "…" : chars.join(""))}</p>`;
  };
  const notes = (values: (string | null)[]) => values.filter(Boolean).map(value => `<p>${escapeHtml(value!)}</p>`).join("");
  const links = (values: string[]) => values.some(Boolean) ? `<p class="source-links">${values.join("")}</p>` : "";
  const card = (heading: string, image: string, details: string) => `<li><article>${image}<div><h3>${heading}</h3>${details}</div></article></li>`;
  let items: string[] = [];
  if (result?.kind === "calendar") {
    items = result.content.occurrences.map(event => card(event.detailHref ? sourceLink(event.detailHref, event.title) : escapeHtml(event.title), photo(event.image),
      `<p>${occurrenceDate(language, event)}</p>` + notes([event.subtitle, event.calendarName, event.place]) + excerpt(event.description)
      + links([sourceLink(event.url, source.event), sourceLink(event.groupHref, source.groupSignup), sourceLink(event.eventHref, source.eventSignup)])));
  } else if (result?.kind === "groups") {
    items = result.content.groups.map(group => {
      const day = group.weekday ? new Intl.DateTimeFormat(language, { weekday: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, group.weekday))) : null;
      const meeting = [day, group.startTime, group.meetingName].filter(Boolean).join(" · ");
      return card(escapeHtml(group.name), photo(group.image), notes([meeting]) + excerpt(group.description)
        + links([sourceLink(group.detailHref, source.view), sourceLink(group.signupHref, source.groupSignup), sourceLink(group.contactHref, privateContactCopy[language].leader)]));
    });
  } else if (result?.kind === "news") {
    const format = new Intl.DateTimeFormat(language, { dateStyle: "long", timeZone: "UTC" });
    items = result.content.articles.map(article => card(article.href ? sourceLink(article.href, article.title || news.article) : escapeHtml(article.title || news.article), photo(article.image),
      `<p>${article.groupName ? escapeHtml(article.groupName) + " · " : ""}<time datetime="${escapeHtml(article.publishedAt)}">${escapeHtml(format.format(new Date(article.publishedAt)))}</time></p>`
      + excerpt(article.summary)));
  }
  const heading = settings.heading || result?.content.title || view.page.title;
  const empty = settings.emptyText || (settings.kind === "calendar" ? source.noEvents : settings.kind === "groups" ? source.noGroups : news.empty);
  return `<section class="website-overview"><h2>${escapeHtml(heading)}</h2>${controls}
    ${items.length ? `<ul class="website-overview-items" data-presentation="${settings.presentation}">${items.join("")}</ul>` : `<p>${escapeHtml(empty)}</p>`}</section>`;
}

function overviewRequestFilters(url: string) {
  const parameters = new URL(url, "http://localhost").searchParams;
  const selected: Record<string, string> = Object.create(null);
  for (const [key, value] of parameters) {
    if (!key.startsWith("overview-")) continue;
    const axis = key.slice("overview-".length);
    if (Object.hasOwn(selected, axis)) return null;
    selected[axis] = value;
  }
  return normalizeOverviewVisitorQuery(selected);
}

function renderImages(block: Extract<PageBlock, { type: "images" }>) {
  const images = block.images.map(image => `<figure><img src="${escapeHtml(image.href)}" alt="${escapeHtml(image.altText)}"
    loading="lazy" decoding="async" style="object-position:${image.focalX}% ${image.focalY}%">
    ${image.credit ? `<figcaption>${escapeHtml(image.credit)}</figcaption>` : ""}</figure>`);
  return `<section class="page-images">${block.title ? `<h2>${escapeHtml(block.title)}</h2>` : ""}
    ${block.gallery ? `<ul class="page-image-gallery">${images.map(image => `<li>${image}</li>`).join("")}</ul>` : images.join("")}</section>`;
}

function renderBanner(language: Language, block: Extract<PageBlock, { type: "banner" }>) {
  const { image } = block;
  const picture = `<img src="${escapeHtml(image.href)}" alt="${escapeHtml(image.altText || block.title)}" loading="lazy" decoding="async">`;
  const linkLabel = image.altText || block.title || sidebarCopy[language].bannerLink;
  return `<figure class="website-sidebar-banner">${block.href ? `<a href="${escapeHtml(block.href)}" aria-label="${escapeHtml(linkLabel)}" rel="noopener noreferrer">${picture}</a>` : picture}
    ${image.credit ? `<figcaption>${escapeHtml(image.credit)}</figcaption>` : ""}</figure>`;
}

const serviceDays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const identityCopy = {
  en: { contact: "Contact", hours: "Service hours" },
  de: { contact: "Kontakt", hours: "Gottesdienstzeiten" },
  fr: { contact: "Contact", hours: "Horaires des cultes" },
  it: { contact: "Contatti", hours: "Orari delle funzioni" },
};

function siteIdentityHead(identity: WebsiteSiteIdentity | null, siteTitle: string) {
  if (!identity) return "";
  const { organizationName, address, email, phone, socialLinks, serviceHours, googleVerification, bingVerification } = identity;
  const fields = {
    streetAddress: [address.line1, address.line2].filter(Boolean).join(", "),
    postalCode: address.postalCode, addressLocality: address.city, addressRegion: address.region, addressCountry: address.country,
  };
  const addressFields = Object.fromEntries(Object.entries(fields).filter(([, value]) => value));
  const name = organizationName || siteTitle;
  const location = {
    "@type": "Church", name,
    ...(Object.keys(addressFields).length > 0 && { address: { "@type": "PostalAddress", ...addressFields } }),
    ...(serviceHours.length > 0 && { openingHoursSpecification: serviceHours.map(hours => ({
      "@type": "OpeningHoursSpecification", dayOfWeek: "https://schema.org/" + serviceDays[hours.day - 1],
      opens: hours.opens, closes: hours.closes,
    })) }),
  };
  const details = {
    "@context": "https://schema.org", "@type": "Organization", name,
    ...(email && { email }), ...(phone && { telephone: phone }),
    ...(socialLinks.length > 0 && { sameAs: socialLinks.map(link => link.href) }),
    ...((Object.keys(addressFields).length || serviceHours.length) > 0 && { location }),
  };
  const metadata = [
    ["google-site-verification", googleVerification], ["msvalidate.01", bingVerification],
  ].flatMap(([name, value]) => value ? [`<meta name="${name}" content="${escapeHtml(value)}">`] : []);
  if (organizationName || email || phone || Object.keys(addressFields).length || socialLinks.length || serviceHours.length) {
    metadata.push(`<script type="application/ld+json">${JSON.stringify(details).replaceAll("<", "\\u003c")}</script>`);
  }
  return metadata.join("\n");
}

function renderSiteIdentity(language: Language, identity: WebsiteSiteIdentity | null) {
  if (!identity) return "";
  const { organizationName, address, email, phone, socialLinks, serviceHours } = identity;
  const lines = [address.line1, address.line2, [address.postalCode, address.city].filter(Boolean).join(" "), address.region, address.country].filter(Boolean);
  if (!organizationName && !lines.length && !email && !phone && !socialLinks.length && !serviceHours.length) return "";
  const copy = identityCopy[language];
  const weekday = new Intl.DateTimeFormat(language, { weekday: "long", timeZone: "UTC" });
  const contacts = [
    ...lines.map(line => `<p>${escapeHtml(line)}</p>`),
    email ? `<p><a href="mailto:${escapeHtml(email.split("@").map(encodeURIComponent).join("@"))}">${escapeHtml(email)}</a></p>` : "",
    phone ? `<p><a href="tel:${escapeHtml(phone.replace(/[^+0-9]/g, ""))}">${escapeHtml(phone)}</a></p>` : "",
  ].join("");
  return `<h2>${escapeHtml(organizationName || copy.contact)}</h2>
    ${contacts ? `<address>${contacts}</address>` : ""}
    ${serviceHours.length ? `<h3>${copy.hours}</h3><ul>${serviceHours.map(({ day, opens, closes }) =>
      `<li>${escapeHtml(weekday.format(new Date(Date.UTC(2024, 0, day))))} <time datetime="${opens}">${opens}</time>–<time datetime="${closes}">${closes}</time></li>`,
    ).join("")}</ul>` : ""}
    ${socialLinks.length ? `<ul class="public-social">${socialLinks.map(({ href, label }) => `<li>${sourceLink(href, label)}</li>`).join("")}</ul>` : ""}`;
}

function websiteOrigin() {
  try {
    const origin = new URL(process.env.SMART_CHURCH_WEB_ORIGIN ?? "");
    return (origin.protocol === "http:" || origin.protocol === "https:") && !origin.username && !origin.password
      && origin.pathname === "/" && !origin.search && !origin.hash ? origin.origin : null;
  } catch {
    return null;
  }
}

function pageSeoHead(view: PublicWebsitePage) {
  const { page, siteId, siteTitle } = view;
  const { title } = page.seo;
  const description = page.seo.description || Array.from((page.nativeDetail?.description ?? "").replace(/\s+/g, " ").trim()).slice(0, 180).join("");
  const image = page.seo.image ?? page.nativeDetail?.image;
  const origin = view.domainOrigin ?? websiteOrigin();
  const canonical = origin ? origin + (page.canonicalHref ?? (view.domainOrigin ? page.path : base + siteId + page.path)) : null;
  const properties: [string, string][] = [["og:type", "website"], ["og:site_name", siteTitle], ["og:title", title]];
  if (description) properties.push(["og:description", description]);
  if (canonical) properties.push(["og:url", canonical]);
  if (origin && image) {
    properties.push(["og:image", origin + image.href]);
    if (image.altText) properties.push(["og:image:alt", image.altText]);
  }
  const metadata = properties.map(([property, value]) => `<meta property="${property}" content="${escapeHtml(value)}">`);
  if (description) metadata.push(`<meta name="description" content="${escapeHtml(description)}">`);
  if (canonical) metadata.push(`<link rel="canonical" href="${escapeHtml(canonical)}">`);
  if (origin && image) metadata.push('<meta name="twitter:card" content="summary_large_image">');
  return metadata.join("\n");
}

const mediaCopy = {
  en: { load: "Load player", hide: "Hide player", original: "Open original media", connect: "Loading this player connects to " },
  de: { load: "Player laden", hide: "Player ausblenden", original: "Originalmedium öffnen", connect: "Beim Laden des Players wird eine Verbindung hergestellt zu " },
  fr: { load: "Charger le lecteur", hide: "Masquer le lecteur", original: "Ouvrir le média original", connect: "Charger ce lecteur établit une connexion avec " },
  it: { load: "Carica il lettore", hide: "Nascondi il lettore", original: "Apri il contenuto originale", connect: "Caricare il lettore stabilisce una connessione con " },
};
const providers = { youtube: "YouTube", vimeo: "Vimeo", spotify: "Spotify", "apple-podcasts": "Apple Podcasts",
  soundcloud: "SoundCloud", podbean: "Podbean", podigee: "Podigee" };

function renderMedia(language: Language, block: Extract<PageBlock, { type: "media" }>, index: string) {
  const { source } = block;
  const provider = source.provider === "direct" ? new URL(source.origin).hostname : providers[source.provider];
  const title = block.title || provider;
  const copy = mediaCopy[language];
  const playerId = "website-media-" + index;
  const kind = source.transport === "iframe" ? "iframe" : source.mediaType;
  return `<section class="source-block external-media" data-website-media data-format="${source.mediaType}" data-media-provider="${source.provider}"
    data-media-kind="${kind}" data-media-url="${escapeHtml(source.embedUrl)}" data-media-title="${escapeHtml(title)}">
    <h2>${escapeHtml(title)}</h2><p>${escapeHtml(copy.connect + provider)}.</p>
    <div class="source-links"><button type="button" aria-expanded="false" aria-controls="${playerId}" data-media-toggle
      data-load-label="${copy.load}" data-hide-label="${copy.hide}">${copy.load}</button>
    ${sourceLink(source.sourceUrl, copy.original)}</div>
    <div id="${playerId}" data-media-player hidden></div></section>`;
}

const externalCopy = {
  en: { load: "Load service", hide: "Hide service", open: "Open service website", connect: "Loading this service connects to " },
  de: { load: "Dienst laden", hide: "Dienst ausblenden", open: "Website des Dienstes öffnen", connect: "Beim Laden dieses Dienstes wird eine Verbindung hergestellt zu " },
  fr: { load: "Charger le service", hide: "Masquer le service", open: "Ouvrir le site du service", connect: "Charger ce service établit une connexion avec " },
  it: { load: "Carica il servizio", hide: "Nascondi il servizio", open: "Apri il sito del servizio", connect: "Caricare questo servizio stabilisce una connessione con " },
};

const devotionalCopy = {
  en: { watchword: "Daily watchword", teaching: "Teaching text" },
  de: { watchword: "Losungsvers", teaching: "Lehrtext" },
  fr: { watchword: "Mot d’ordre du jour", teaching: "Texte d’enseignement" },
  it: { watchword: "Parola del giorno", teaching: "Testo di insegnamento" },
};

function renderExternalService(language: Language, block: Extract<PageBlock, { type: "external-service" }>, index: string) {
  const { source } = block;
  const provider = websiteExternalServices[source.provider].name;
  const title = block.title || provider;
  const copy = externalCopy[language];
  if (block.devotional) {
    const day = block.devotional;
    const labels = devotionalCopy[language];
    const date = new Intl.DateTimeFormat(language, { dateStyle: "long", timeZone: "UTC" }).format(new Date(day.date + "T12:00:00Z"));
    return `<section class="source-block external-service website-losungen" lang="de"><h2>Die Losungen</h2>
      ${block.title && block.title !== "Die Losungen" ? `<p>${escapeHtml(block.title)}</p>` : ""}<time lang="${language}" datetime="${escapeHtml(day.date)}">${escapeHtml(date)}</time>
      <h3 lang="${language}">${labels.watchword}</h3><blockquote>${escapeHtml(day.losungText)}</blockquote><p>${escapeHtml(day.losungReference)}</p>
      <h3 lang="${language}">${labels.teaching}</h3><blockquote>${escapeHtml(day.teachingText)}</blockquote><p>${escapeHtml(day.teachingReference)}</p>
      <p class="source-credit">${sourceLink("https://www.herrnhuter.de/", "© Evangelische Brüder-Unität – Herrnhuter Brüdergemeine")}<br>
      ${sourceLink("https://www.losungen.de/", "Weitere Informationen finden Sie hier")}<br>
      ${sourceLink("https://www.die-bibel.de/", "Bibeltexte: Lutherbibel · Deutsche Bibelgesellschaft")}</p></section>`;
  }
  if (!source.embedUrl) return `<section class="source-block external-service"><h2>${escapeHtml(title)}</h2>
    <p>${sourceLink(source.sourceUrl, copy.open + " · " + provider)}</p></section>`;
  const playerId = "website-service-" + index;
  return `<section class="source-block external-media external-service" data-website-media data-media-category="${source.category}"
    data-media-kind="iframe" data-media-provider="${source.provider}" data-media-url="${escapeHtml(source.embedUrl)}" data-media-title="${escapeHtml(title)}">
    <h2>${escapeHtml(title)}</h2><p>${escapeHtml(copy.connect + provider)}.</p>
    <div class="source-links"><button type="button" aria-expanded="false" aria-controls="${playerId}" data-media-toggle
      data-load-label="${copy.load}" data-hide-label="${copy.hide}">${copy.load}</button>
    ${sourceLink(source.sourceUrl, copy.open)}</div><div id="${playerId}" data-media-player hidden></div></section>`;
}

const contactCopy = {
  en: { first: "First name", last: "Last name", email: "Email", message: "Message", send: "Send message", sent: "Thank you. Your message was received." },
  de: { first: "Vorname", last: "Nachname", email: "E-Mail", message: "Nachricht", send: "Nachricht senden", sent: "Vielen Dank. Ihre Nachricht ist eingegangen." },
  fr: { first: "Prénom", last: "Nom", email: "E-mail", message: "Message", send: "Envoyer le message", sent: "Merci. Votre message a été reçu." },
  it: { first: "Nome", last: "Cognome", email: "E-mail", message: "Messaggio", send: "Invia messaggio", sent: "Grazie. Il messaggio è stato ricevuto." },
};

function renderContactForm(language: Language, block: Extract<PageBlock, { type: "contact-form" }>) {
  const copy = contactCopy[language];
  const image = block.image;
  const description = (block.description ? `<p>${escapeHtml(block.description)}</p>` : "")
    + (image ? `<figure><img src="${escapeHtml(image.href)}" alt="${escapeHtml(image.altText)}" loading="lazy" decoding="async">
      ${image.credit ? `<figcaption>${escapeHtml(image.credit)}</figcaption>` : ""}</figure>` : "");
  return `<section class="block website-contact-form" data-layout="${block.layout}">
    <h2>${escapeHtml(block.title)}</h2><div class="contact-body">${description ? `<div>${description}</div>` : ""}
    <form class="contact-fields" method="post" action="${escapeHtml(block.action)}">
      <label>${copy.first}<input type="text" name="firstName" autocomplete="given-name" maxlength="80" required></label>
      <label>${copy.last}<input type="text" name="lastName" autocomplete="family-name" maxlength="80" required></label>
      <label>${copy.email}<input type="email" name="email" autocomplete="email" maxlength="254" required></label>
      <label>${copy.message}<textarea name="message" maxlength="4000" rows="6" required></textarea></label>
      <label class="contact-trap" aria-hidden="true">Website<input type="text" name="website" autocomplete="off" tabindex="-1" maxlength="254"></label>
      <button type="submit">${copy.send}</button>
    </form></div></section>`;
}

function renderHostedAsset(block: Extract<PageBlock, { type: "asset" }>) {
  const { kind } = block;
  const title = escapeHtml(block.title);
  const href = escapeHtml(block.href);
  if (kind === "download") return `<p class="block"><a href="${href}" download>${title}</a></p>`;
  const player = kind === "audio"
    ? `<audio controls preload="none" src="${href}" aria-label="${title}"></audio>`
    : `<video controls playsinline preload="none" src="${href}" aria-label="${title}"></video>`;
  return `<section class="block hosted-media"><h2>${title}</h2>${player}</section>`;
}

function renderSiteBrand(view: PublicWebsitePage, sitePath: string, showLogo: boolean) {
  const light = showLogo ? view.branding?.lightLogo : null;
  const dark = showLogo ? view.branding?.darkLogo : null;
  const logo = light ?? dark;
  const href = (id: string) => escapeHtml(websiteBrandingImageHref(view.siteId, id));
  const picture = logo ? `<picture>${
    light && dark && light.id !== dark.id ? `<source media="(prefers-color-scheme: dark)" srcset="${href(dark.id)}">` : ""
  }<img src="${href(logo.id)}" alt=""></picture>` : "";
  const label = picture + escapeHtml(view.siteTitle);
  const css = logo ? "site branded" : "site";
  return view.homePath
    ? `<a class="${css}" href="${escapeHtml(sitePath + view.homePath)}">${label}</a>`
    : `<span class="${css}">${label}</span>`;
}

function renderSiteLinks(links: ResolvedWebsiteSiteLink[], className: "header-actions" | "footer-links") {
  if (!links.length) return "";
  const items = links.map(({ label, href, style }) => `<li><a href="${escapeHtml(href)}" rel="noopener noreferrer"${style === "button" ? ' class="site-action-button"' : ""}>${escapeHtml(label)}</a></li>`);
  return `<ul class="${className}">${items.join("")}</ul>`;
}

function renderSiteFooter(language: Language, view: PublicWebsitePage, sitePath: string) {
  const settings = view.siteLayout;
  const brand = settings.showFooterLogo && (view.branding?.lightLogo || view.branding?.darkLogo)
    ? `<div class="footer-brand">${renderSiteBrand(view, sitePath, true)}</div>` : "";
  const identity = renderSiteIdentity(language, view.identity);
  const text = settings.footerDisplay === "expanded" && settings.footerText
    ? `<p class="footer-note">${escapeHtml(settings.footerText)}</p>` : "";
  const links = renderSiteLinks(settings.footerLinks, "footer-links");
  const override = view.page.tones?.footer;
  const tone = override && override !== "inherit" ? override : settings.footerTone;
  return brand || identity || text || links ? `<footer data-tone="${tone}">${brand}${identity}${text}${links}</footer>` : "";
}

function siteBrandingHead(view: PublicWebsitePage) {
  const icon = view.branding?.favicon;
  const touch = view.branding?.appleTouchIcon;
  const href = (id: string) => escapeHtml(websiteBrandingImageHref(view.siteId, id));
  return (icon ? `<link rel="icon" href="${href(icon.id)}">` : "")
    + (touch ? `<link rel="apple-touch-icon" href="${href(touch.id)}">` : "");
}

const overlappingHeaderStyles = `
body:has(>.over-page-header){display:grid;grid-template-columns:minmax(0,1fr)}
body>.over-page-header,body>.over-page-header+.page-header-slides{grid-area:1/1}
body>.over-page-header{align-self:start;margin-block:0;z-index:2;position:relative;background:var(--canvas);padding-inline:1rem}
body>.over-page-header.is-sticky{position:sticky}
body>.over-page-header[data-tone=canvas]{background:color-mix(in srgb,var(--canvas) 88%,transparent)}
body>.over-page-header[data-tone=panel]{background:color-mix(in srgb,var(--panel) 88%,transparent)}
body>.over-page-header[data-tone=accent]{background:color-mix(in srgb,var(--accent) 92%,transparent)}
`;

function allPublicBlocks(page: PublicWebsitePage["page"]) {
  return [...page.blocks, ...page.sidebar];
}

function websitePageHasSlideControls(page: PublicWebsitePage["page"]) {
  return !!page.header && websitePageHeaderNeedsScript(page.header)
    || flattenWebsitePageBlocks(allPublicBlocks(page)).some(block => block.type === "slider" && websiteEditorialNeedsScript(block));
}

function pageHasTabs(page: PublicWebsitePage["page"]) {
  return [...walkWebsitePageBlocks(allPublicBlocks(page))].some(block => block.type === "tabs" && websitePageContainerNeedsScript(block));
}

function renderPage(language: Language, view: PublicWebsitePage) {
  const { page } = view;
  const sitePath = view.domainOrigin ? "" : base + view.siteId;
  const settings = view.siteLayout;
  const siteHeader = renderSiteBrand(view, sitePath, settings.showHeaderLogo);
  const headerTone = page.tones?.header && page.tones.header !== "inherit" ? page.tones.header : settings.headerTone;
  const contentTone = page.tones?.content && page.tones.content !== "inherit" ? page.tones.content : null;
  const leaves = flattenWebsitePageBlocks(allPublicBlocks(page));
  function renderBlock(block: PageBlock, path: readonly number[]): string {
    if (block.type === "disclosure" || block.type === "section" || block.type === "tabs")
      return renderWebsitePageContainer(language, block, path, renderBlock);
    if (block.type === "text") return `<p class="block">${escapeHtml(block.text)}</p>`;
    if (block.type === "formatted-text") return renderWebsiteFormattedText(block.paragraphs);
    if (block.type === "native-link") return `<p class="block">${sourceLink(block.href, block.label)}</p>`;
    if (block.type === "expandable") return `<details class="block disclosure"${block.open ? " open" : ""}><summary>${escapeHtml(block.label)}</summary><p>${escapeHtml(block.text)}</p></details>`;
    if (block.type === "people") return `<section class="people-block"><h2>${escapeHtml(block.title)}</h2><ul class="people-cards">${block.cards.map(card => `<li><article>
      ${card.portrait ? `<figure><img src="${escapeHtml(card.portrait.href)}" alt="${escapeHtml(card.portrait.altText)}" loading="lazy">${card.portrait.credit ? `<figcaption>${escapeHtml(card.portrait.credit)}</figcaption>` : ""}</figure>` : ""}
      <h3>${escapeHtml(card.firstName)} ${escapeHtml(card.lastName)}</h3>
      ${[card.roleTitle, card.description, card.email, card.phone].filter(Boolean).map(value => `<p>${escapeHtml(value!)}</p>`).join("")}
      ${card.contactHref ? `<p>${sourceLink(card.contactHref, privateContactCopy[language].person)}</p>` : ""}</article></li>`).join("")}</ul></section>`;
    if (block.type === "calendar" || block.type === "groups") return renderSource(language, block);
    if (block.type === "news") return renderNews(language, block);
    if (block.type === "images") return renderImages(block);
    if (block.type === "banner") return renderBanner(language, block);
    if (block.type === "media") return renderMedia(language, block, path.join("-"));
    if (block.type === "external-service") return renderExternalService(language, block, path.join("-"));
    if (block.type === "asset") return renderHostedAsset(block);
    if (block.type === "contact-form") return renderContactForm(language, block);
    if (block.type === "button" || block.type === "teaser" || block.type === "slider") return renderWebsiteEditorialBlock(language, block);
    const href = block.href.startsWith("/") && !block.href.startsWith("//") ? sitePath + block.href : block.href;
    return `<p class="block"><a href="${escapeHtml(href)}" rel="noopener noreferrer">${escapeHtml(block.label)}</a></p>`;
  }
  const native = page.nativeDetail;
  const nativeBody = native && (native.image || native.facts?.length || native.description) ? `<article class="native-content-detail">${renderNativeContentImage(language, native.image)}${native.facts?.length ? `<dl>${native.facts.map(fact => `<div><dt>${escapeHtml(fact.label)}</dt><dd>${escapeHtml(fact.value)}</dd></div>`).join("")}</dl>` : ""}${native.description ? `<p class="block" style="white-space:pre-wrap">${escapeHtml(native.description)}</p>` : ""}</article>` : "";
  const nativeLinks = native?.links.length ? `<p class="source-links">${native.links.map(link => sourceLink(link.href, link.label)).join("")}</p>` : "";
  const sharing = native && page.canonicalHref && page.shareChannels?.length
    ? renderWebsiteSharing(language, page.shareChannels, page.title, page.canonicalHref, view.domainOrigin ?? websiteOrigin()) : "";
  const blocks = nativeBody + page.blocks.map((block, index) => renderBlock(block, [index])).join("") + nativeLinks + sharing;
  const sidebar = page.sidebar.map((block, index) => renderBlock(block, [-1, index])).join("");
  const content = `<div class="content ${page.layout}">${blocks}</div>`;
  const columns = sidebar ? `<div class="website-page-columns">${content}<aside class="website-page-sidebar" aria-label="${sidebarCopy[language].label}">${sidebar}</aside></div>`
    : blocks ? content : "";
  const headerSlide = page.header ? renderWebsitePageHeader(language, page.header) : "";
  const overlapping = page.header?.placement === "behind";
  return document(language, page.seo.title, `<header class="site-header${overlapping ? " over-page-header" : ""}${settings.stickyHeader ? " is-sticky" : ""}" data-layout="${settings.headerLayout}" data-tone="${headerTone}">
    ${siteHeader}${renderNavigation(language, sitePath, view)}${renderSiteLinks(settings.headerActions, "header-actions")}</header>
    ${headerSlide}
    <main${contentTone ? ` data-tone="${contentTone}"` : ""}><h1>${escapeHtml(page.title)}</h1>${page.subtitle ? `<p class="subtitle">${escapeHtml(page.subtitle)}</p>` : ""}
      ${leaves.some(block => block.type === "contact-form") ? `<p class="website-contact-receipt" id="website-contact-sent" role="status">${contactCopy[language].sent}</p>` : ""}
      ${columns}${renderOverview(language, view)}</main>
    ${renderSiteFooter(language, view, sitePath)}
    ${settings.backToTop ? `<a class="back-to-top" href="#website-top">${navigationCopy[language].top}</a>` : ""}
    ${leaves.some(block => block.type === "media" || (block.type === "external-service" && block.source.embedUrl)) ? `<script>${websiteMediaConsentScript}</script>` : ""}
    ${websitePageHasSlideControls(page) ? `<script>${websitePageHeaderScript}</script>` : ""}
    ${pageHasTabs(page) ? `<script>${websitePageTabsScript}</script>` : ""}
    ${sharing ? `<script>${websiteSharingScript}</script>` : ""}`,
    siteBrandingHead(view) + pageSeoHead(view) + siteIdentityHead(view.identity, view.siteTitle),
    view.appearance ?? defaultWebsiteSiteAppearance, (sharing ? websiteSharingStyles : "") + (page.nativeDetail ? ".native-content-detail figure{margin:1rem 0}.native-content-detail figure img{width:100%;max-height:32rem;object-fit:cover}.native-content-detail dl{margin:1rem 0}.native-content-detail dl div{display:grid;grid-template-columns:minmax(7rem,1fr) 2fr;gap:1rem;margin:.35rem 0}.native-content-detail dt{font-weight:600}.native-content-detail dd{margin:0;overflow-wrap:anywhere}" : "") + (page.header ? websitePageHeaderStyles + overlappingHeaderStyles : "")
      + (leaves.some(block => block.type === "button" || block.type === "teaser" || block.type === "slider") ? websiteEditorialStyles : "")
      + (allPublicBlocks(page).some(block => isWebsitePageContainerType(block.type)) ? websitePageContainerStyles : ""));

}

async function readPage(pool: Pool, siteId: string, segments: string[] | null, redirectPath: string | null, requested: WebsiteOverviewVisitorQuery, cookieHeader: string | undefined, domain?: WebsiteDomainSession) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    if (domain && !await websiteDomainStillScoped(client, domain, domain.departmentId, siteId)) {
      await client.query("COMMIT");
      return { page: null, redirect: null };
    }
    const page = segments ? await readPublishedWebsitePage(client, siteId, segments, requested, cookieHeader, domain) : null;
    const redirect = !page && redirectPath ? await readWebsitePageRedirect(client, siteId, redirectPath) : null;
    await client.query("COMMIT");
    return { page, redirect };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

function sendPublicPage(request: FastifyRequest, reply: FastifyReply, language: Language, page: PublicWebsitePage, context: Context) {
  const { header } = page.page;
  const blocks = flattenWebsitePageBlocks(allPublicBlocks(page.page));
  const localVideo = header?.slides.some(slide => slide.type === "video");
  const hash = [
    ...(websitePageHasSlideControls(page.page) ? [websitePageHeaderScriptHash] : []),
    ...(pageHasTabs(page.page) ? [websitePageTabsScriptHash] : []),
    ...(page.page.nativeDetail && page.page.shareChannels?.length ? [websiteSharingScriptHash] : []),
  ];
  const media = websiteMediaPolicy(blocks.flatMap<MediaDirectiveSource>(block => block.type === "media" ? [block.source]
    : block.type === "external-service" && block.source.embedUrl ? [{ origin: new URL(block.source.embedUrl).origin, transport: "iframe" }] : []),
    localVideo || blocks.some(block => block.type === "asset" && block.kind !== "download"), hash);
  const formPolicy = page.page.overview || blocks.some(block => block.type === "contact-form") ? pagePolicy.replace("form-action 'none'", "form-action 'self'") : pagePolicy;
  reply.header("Content-Security-Policy", media ? formPolicy + "; " + media : formPolicy);
  if (media || blocks.some(block => block.type === "external-service")) reply.header("X-DNS-Prefetch-Control", "off");
  const response = reply.send(renderPage(language, page));
  if (request.method === "GET") void recordWebsiteAnalyticsView(context, request, page.analytics).catch(() => {
    request.log.warn("Website analytics could not record a public page view.");
  });
  return response;
}

async function visitPublicWebsitePage(request: FastifyRequest, reply: FastifyReply, context: Context, params: Params, routeUrl: string) {
  reply.type("text/html; charset=utf-8").header("Cache-Control", "no-store")
    .header("Referrer-Policy", "no-referrer").header("X-Content-Type-Options", "nosniff").header("Vary", "Accept-Language")
    .header("Content-Security-Policy", pagePolicy);
  const language = parseLanguage(request.headers["accept-language"]);
  const copy = messages[language];
  const unavailable = () => reply.code(404).send(document(language, copy.site, `<main><h1>${escapeHtml(copy.unavailable)}</h1></main>`));
  const { pool, activation, isDatabaseReady } = context;
  const { siteId } = params;
  const path = params["*"]?.replace(/\/$/, "") ?? "";
  const segments = path ? path.split("/") : [];
  if (!pool || !isDatabaseReady() || !activation.isEnabled() || !uuid.test(siteId)) return unavailable();
  const normalizedSiteId = siteId.toLowerCase();
  const legacy = websiteRedirectRequestPath(routeUrl);
  const redirectPath = legacy?.siteId === normalizedSiteId ? legacy.sourcePath : null;
  const canonical = segments.length <= 16 && segments.every(segment => segment.length <= 80 && slug.test(segment));
  if (!canonical && !redirectPath) return unavailable();
  const requested = overviewRequestFilters(routeUrl);
  if (!requested) return unavailable();
  try {
    const { page, redirect } = await readPage(pool, normalizedSiteId, canonical ? segments : null, redirectPath, requested, request.headers.cookie, request.websiteDomain);
    if (page && "locked" in page) return sendWebsitePagePasswordChallenge(request, reply, page.siteId, page.pageId);
    if (page) return sendPublicPage(request, reply, language, page, context);
    if (redirect) return reply.redirect(request.websiteDomain ? websiteDomainPublicHref(redirect.location, normalizedSiteId) : redirect.location, redirect.status);
    return unavailable();
  } catch (error) {
    request.log.error({ err: error }, "Could not read the public website page.");
    return unavailable();
  }
}
type NativeRoute = { Params: { siteId: string; sourceId?: string; kind?: string; id?: string; slug?: string }; Querystring: Record<string, unknown> };
async function visitPublicNativeWebsitePage(request: FastifyRequest, reply: FastifyReply, context: Context, params: NativeRoute["Params"], query: NativeRoute["Querystring"]) {
  reply.type("text/html; charset=utf-8").header("Cache-Control", "no-store")
    .header("Referrer-Policy", "no-referrer").header("X-Content-Type-Options", "nosniff").header("Vary", "Accept-Language")
    .header("Content-Security-Policy", pagePolicy);
  const language = parseLanguage(request.headers["accept-language"]);
  const unavailable = () => reply.code(404).send(document(language, messages[language].site, `<main><h1>${escapeHtml(messages[language].unavailable)}</h1></main>`));
  const { pool, activation, isDatabaseReady } = context;
  const { siteId, sourceId, kind, id, slug: requestedSlug } = params;
  if (!pool || !activation.isEnabled() || !isDatabaseReady() || !uuid.test(siteId)
    || Object.keys(query).some(key => key !== "occurrence")
    || (requestedSlug !== undefined && (requestedSlug.length > 80 || !slug.test(requestedSlug)))) return unavailable();
  const normalizedSiteId = siteId.toLowerCase();
  const client = await pool.connect().catch(() => null);
  if (!client) return unavailable();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    let target = normalizeWebsiteNativeTarget(sourceId, kind, id, query.occurrence);
    if (requestedSlug !== undefined) {
      const departmentId = await readEnabledWebsiteDepartment(client, normalizedSiteId);
      const owner = departmentId ? await readNativeSlugTarget(client, departmentId, requestedSlug) : null;
      if (departmentId && owner) {
        const family = owner.kind.startsWith("calendar-") ? "calendar" : owner.kind.startsWith("group-") ? "groups" : "news";
        const source = await readWebsiteNativeSourceId(client, departmentId, family);
        target = normalizeWebsiteNativeTarget(source, owner.kind, owner.id, query.occurrence);
      }
    }
    const page = target ? await readPublishedNativeWebsitePage(client, normalizedSiteId, target, language, request.websiteDomain) : null;
    await client.query("COMMIT");
    if (!page) return unavailable();
    const canonical = page.page.canonicalHref;
    if (canonical && canonical !== request.url) return reply.redirect(canonical, 302);
    return sendPublicPage(request, reply, language, page, context);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    request.log.error({ err: error }, "Could not read the public native website detail.");
    return unavailable();
  } finally {
    client.release();
  }
}
export function registerPublicWebsitePages(app: FastifyInstance, context: Context) {
  registerPublicWebsitePageUnlock(app, context);
  const visit = (request: FastifyRequest<{ Params: Params }>, reply: FastifyReply) => visitPublicWebsitePage(request, reply, context, request.params, request.url);
  const visitNative = (request: FastifyRequest<NativeRoute>, reply: FastifyReply) => visitPublicNativeWebsitePage(request, reply, context, request.params, request.query);
  app.get<NativeRoute>(websiteNativeContentBase + ":siteId/:sourceId/:kind/:id", visitNative);
  app.get<NativeRoute>(websiteNativeContentBase + ":siteId/:slug", visitNative);
  app.get<{ Params: Params }>(base + ":siteId", visit);
  app.get<{ Params: Params }>(base + ":siteId/*", visit);
}

/** The host gate has already resolved an exact verified primary domain. */
export function serveWebsiteDomainPage(request: FastifyRequest, reply: FastifyReply, context: Context, path: string) {
  const domain = request.websiteDomain;
  if (!domain) return reply.code(404).send();
  const search = request.url.slice(path.length);
  if (path.startsWith(websiteCleanNativeBase)) {
    const parts = path.slice(websiteCleanNativeBase.length).split("/");
    const params: NativeRoute["Params"] = parts.length === 1 ? { siteId: domain.siteId, slug: parts[0] }
      : { siteId: domain.siteId, sourceId: parts[0], kind: parts[1], id: parts[2] };
    const fields = new URLSearchParams(search);
    if (fields.size > 1 || [...fields.keys()].some(key => key !== "occurrence")) return reply.code(404).send();
    return visitPublicNativeWebsitePage(request, reply, context, params, Object.fromEntries(fields));
  }
  const originalPath = path.startsWith(websiteReservedPageBase + "/") ? path.slice(websiteReservedPageBase.length) : path;
  return visitPublicWebsitePage(request, reply, context, { siteId: domain.siteId, "*": originalPath.slice(1) }, base + domain.siteId + originalPath + search);
}
