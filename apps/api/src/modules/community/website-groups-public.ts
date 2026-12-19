import type { FastifyInstance, FastifyReply } from "fastify";
import type { Pool, PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { signupState } from "./signup-policy.js";
import { readPublicGroupContactHrefs } from "./public-group-contact.js";
import { publicWebsiteGroupSourceCte } from "./website-groups-source.js";
import { readWebsiteNativeContentSiteId, websiteNativeContentHref } from "../website-pages/native-content-path.js";
import { readPublishedNativeSlug, readPublishedNativeSlugs } from "../website-pages/native-content-slugs.js";
import { websiteManualGroupsCte } from "./website-groups-manual.js";
import { readPublishedWebsiteGroupImage, readWebsiteGroupImages, websiteGroupImage, websiteGroupImageTarget, type WebsiteGroupImage } from "./website-groups-images.js";

const base = "/api/public/community/website-groups/";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const contentPolicy = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
const copy = {
  en: { title: "Website groups", unavailable: "This group directory is unavailable.", search: "Search groups", submit: "Search",
    category: "Category", target: "Target group", age: "Age group", all: "All", clear: "Clear filters", signup: "Sign up", contactLeader: "Contact leader",
    meeting: "Meeting", back: "Back to groups", empty: "No groups match this selection.", pagination: "Group directory pages", previous: "Previous page", next: "Next page" },
  de: { title: "Website-Gruppen", unavailable: "Dieses Gruppenverzeichnis ist nicht verfügbar.", search: "Gruppen suchen", submit: "Suchen",
    category: "Kategorie", target: "Zielgruppe", age: "Altersgruppe", all: "Alle", clear: "Filter zurücksetzen", signup: "Anmelden", contactLeader: "Leitung kontaktieren",
    meeting: "Treffen", back: "Zurück zu den Gruppen", empty: "Für diese Auswahl sind keine Gruppen vorhanden.", pagination: "Seiten des Gruppenverzeichnisses", previous: "Vorherige Seite", next: "Nächste Seite" },
  fr: { title: "Groupes du site", unavailable: "Cet annuaire des groupes est indisponible.", search: "Rechercher des groupes", submit: "Rechercher",
    category: "Catégorie", target: "Public cible", age: "Tranche d’âge", all: "Tous", clear: "Effacer les filtres", signup: "S’inscrire", contactLeader: "Contacter le responsable",
    meeting: "Rencontre", back: "Retour aux groupes", empty: "Aucun groupe ne correspond à cette sélection.", pagination: "Pages de l’annuaire des groupes", previous: "Page précédente", next: "Page suivante" },
  it: { title: "Gruppi del sito", unavailable: "Questo elenco di gruppi non è disponibile.", search: "Cerca gruppi", submit: "Cerca",
    category: "Categoria", target: "Gruppo di riferimento", age: "Fascia d’età", all: "Tutti", clear: "Azzera i filtri", signup: "Iscriviti", contactLeader: "Contatta il responsabile",
    meeting: "Incontro", back: "Torna ai gruppi", empty: "Nessun gruppo corrisponde a questa selezione.", pagination: "Pagine dell’elenco dei gruppi", previous: "Pagina precedente", next: "Pagina successiva" },
};
type Db = Pick<PoolClient, "query">;
type Language = keyof typeof copy;
const axes = ["category", "target", "age"] as const;
type Axis = typeof axes[number];
type Filters = { q: string; page: number } & Partial<Record<Axis, string>>;
type Choice = { id: string; name: string };
type Choices = Record<Axis, Choice[]>;
type Settings = {
  departmentId: string; pageId: string; title: string; layout: "cards" | "list"; displayLimit: number;
  categoryIds: string[]; targetGroupIds: string[]; ageGroupIds: string[]; clock: Date;
};
type Group = {
  id: string; name: string; description: string; manual: boolean; weekday: number | null; startTime: string | null;
  meetingName: string | null; signupGroupId: string | null;
};
type ManualGroup = Group & { meetingAddress: string | null };
type Directory = { title: string; layout: Settings["layout"]; groups: Group[]; choices: Choices; hasNext: boolean; signupLinks: Map<string, string>; contactLinks: Map<string, string>; images: Map<string, WebsiteGroupImage>; managedSiteId: string | null; slugs: Map<string, string> };
type NativeGroupKind = "group-linked" | "group-manual";
export type WebsiteGroupNativeContentChoice = { kind: NativeGroupKind; id: string; title: string };

function visitorLanguage(header: string | undefined): Language {
  const preferences = header?.split(",").flatMap(preference => {
    const match = /^\s*([a-z]{2})(?:-[a-z0-9]+)*\s*(?:;\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?\s*$/i.exec(preference);
    if (!match) return [];
    const language = match[1]!.toLowerCase();
    const quality = Number(match[2] ?? 1);
    return quality > 0 && Object.hasOwn(copy, language) ? [{ language: language as Language, quality }] : [];
  });
  return preferences?.sort((left, right) => right.quality - left.quality)[0]?.language ?? "en";
}

function parseFilters(query: Record<string, unknown>): Filters | null {
  const { q = "", page = "" } = query;
  if (typeof q !== "string" || q.length > 120 || /[\x00-\x1f\x7f]/.test(q)
    || typeof page !== "string" || (page !== "" && !/^[1-9]\d{0,13}$/.test(page))) return null;
  const filters: Filters = { q: q.trim(), page: Number(page || "1") };
  for (const axis of axes) {
    const value = query[axis];
    if (value === undefined || value === "") continue;
    if (typeof value !== "string" || !uuid.test(value)) return null;
    filters[axis] = value.toLowerCase();
  }
  return filters;
}

function escapeHtml(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function documentHtml(language: Language, title: string, body: string) {
  return `<!doctype html>
<html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
:root{color-scheme:light dark;--canvas:#f8f4ec;--sheet:#fffdf9;--text:#232520;--subtle:#55554a;--edge:#d7d3c5;--green:#21523b;--focus:#345f9e}
@media(prefers-color-scheme:dark){:root{--canvas:#19201b;--sheet:#243028;--text:#f1f1e7;--subtle:#c4cdc0;--edge:#536052;--green:#aee1be;--focus:#afccff}}
*{box-sizing:border-box}body{margin:0;background:var(--canvas);color:var(--text);font:1rem/1.55 system-ui,sans-serif}
main{width:min(74rem,100% - 2rem);margin:auto;padding-block:clamp(1.5rem,5vw,4rem)}
header{border-bottom:.24rem solid var(--green);padding:0 0 1.15rem;margin-bottom:1.35rem}
h1,h2,p{overflow-wrap:anywhere}h1{font-family:Georgia,serif;font-size:clamp(2.1rem,7vw,4rem);font-weight:500;line-height:1.1;margin:0}
h2{font-size:1.3rem;line-height:1.3;margin:0}.search,.filters,nav{display:flex;flex-wrap:wrap;gap:.7rem;align-items:end;margin:.75rem 0}
.search label{flex:1;min-width:min(12rem,100%)}label{display:grid;gap:.18rem;color:var(--subtle);min-width:0}
.filters{margin:0}form{margin-bottom:1.7rem}input,select,button,.button{color:var(--text);background:var(--sheet);border:1px solid var(--edge);border-radius:.35rem;min-height:2.6rem;padding:.35rem .65rem;font:inherit;max-width:100%}
button{font-weight:700;cursor:pointer}a{color:var(--green);text-underline-offset:.18em}a:focus-visible,input:focus-visible,select:focus-visible,button:focus-visible{outline:.16rem solid var(--focus);outline-offset:.17rem}
.groups{list-style:none;padding:0;margin:0}.groups.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(18rem,100%),1fr));gap:1rem}
.groups li{background:var(--sheet);border:1px solid var(--edge);border-radius:.38rem;padding:clamp(.85rem,2.5vw,1.45rem)}
.groups.list li{margin-bottom:.55rem}.group-image{margin:0 0 .7rem}.group-image img{display:block;width:100%;max-width:36rem;aspect-ratio:16/9;object-fit:cover;border-radius:.35rem}.group-image figcaption{font-size:.85rem;color:var(--subtle)}.description{white-space:pre-wrap;margin:.55rem 0 0}.signup{margin:.75rem 0 0}.empty{color:var(--subtle)}
nav{justify-content:space-between;margin-top:1.5rem}nav a,.clear{padding:.35rem .15rem}.button{display:inline-flex;align-items:center}
</style></head><body><main><header><h1>${escapeHtml(title)}</h1></header>${body}</main></body></html>`;
}

function directoryHref(pageId: string, filters: Filters, page: number) {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  for (const axis of axes) if (filters[axis]) params.set(axis, filters[axis]);
  if (page > 1) params.set("page", String(page));
  return base + pageId + (params.size ? "?" + params : "");
}

function groupDetailHref(pageId: string, group: Group, directory: Directory) {
  const kind = group.manual ? "group-manual" : "group-linked";
  return directory.managedSiteId ? websiteNativeContentHref(directory.managedSiteId, pageId, kind, group.id, null, directory.slugs.get(kind + ":" + group.id))
    : group.manual ? base + pageId + "/groups/" + group.id : "/group/" + group.id;
}

function meetingText(language: Language, group: Group) {
  const day = group.weekday ? new Intl.DateTimeFormat(language, { weekday: "long", timeZone: "UTC" })
    .format(new Date(Date.UTC(2024, 0, group.weekday))) : null;
  return [day, group.startTime, group.meetingName].filter(Boolean).join(" · ");
}

function meetingLine(language: Language, group: Group) {
  const terms = meetingText(language, group);
  return terms ? `<p class="description">${escapeHtml(copy[language].meeting)} · ${escapeHtml(terms)}</p>` : "";
}

function renderGroupImage(language: Language, image: WebsiteGroupImage | undefined) {
  if (!image) return "";
  const aiLabel = { en: "AI-generated image", de: "KI-generiertes Bild", fr: "Image générée par IA", it: "Immagine generata con IA" }[language];
  const caption = [image.credit, image.aiGenerated ? aiLabel : ""].filter(Boolean).join(" · ");
  return `<figure class="group-image"><img loading="lazy" decoding="async" src="${escapeHtml(image.href)}"
    alt="${escapeHtml(image.altText)}" style="object-position:${image.focalX}% ${image.focalY}%">${caption ? `<figcaption>${escapeHtml(caption)}</figcaption>` : ""}</figure>`;
}

function renderDirectory(language: Language, pageId: string, filters: Filters, directory: Directory) {
  const languageCopy = copy[language];
  const route = base + pageId;
  const facets = axes.map(axis => {
    const choices = directory.choices[axis];
    if (!choices.length) return "";
    const options = choices.map(({ id, name }) => `<option value="${id}"${id === filters[axis] ? " selected" : ""}>${escapeHtml(name)}</option>`).join("");
    return `<label>${escapeHtml(languageCopy[axis])}<select name="${axis}"><option value="">${escapeHtml(languageCopy.all)}</option>${options}</select></label>`;
  }).join("");
  const form = `<form method="get" action="${route}"><div class="search"><label>${escapeHtml(languageCopy.search)}
    <input type="search" name="q" maxlength="120" value="${escapeHtml(filters.q)}"></label><button type="submit">${escapeHtml(languageCopy.submit)}</button>
    <a href="${route}" class="clear">${escapeHtml(languageCopy.clear)}</a></div>${facets ? `<div class="filters">${facets}</div>` : ""}</form>`;
  const groups = directory.groups.map(group => {
    const signup = group.signupGroupId ? directory.signupLinks.get(group.signupGroupId) : undefined;
    const link = groupDetailHref(pageId, group, directory);
    const contact = group.manual ? undefined : directory.contactLinks.get(group.id);
    return `<li><article>${renderGroupImage(language, websiteGroupImage(directory.images, group))}<h2><a href="${link}">${escapeHtml(group.name)}</a></h2>
      ${group.description ? `<p class="description">${escapeHtml(group.description)}</p>` : ""}
      ${meetingLine(language, group)}
      ${signup ? `<p class="signup"><a class="button" href="${escapeHtml(signup)}">${escapeHtml(languageCopy.signup)}</a></p>` : ""}
      ${contact ? `<p class="signup"><a class="button" href="${escapeHtml(contact)}">${escapeHtml(languageCopy.contactLeader)}</a></p>` : ""}</article></li>`;
  }).join("");
  const results = groups ? `<ul class="groups ${directory.layout}">${groups}</ul>`
    : `<p class="empty">${escapeHtml(languageCopy.empty)}</p>`;
  const pageFilters = { ...filters };
  for (const axis of axes) {
    if (!directory.choices[axis].some(choice => choice.id === filters[axis])) delete pageFilters[axis];
  }
  const previous = filters.page > 1
    ? `<a rel="prev" href="${escapeHtml(directoryHref(pageId, pageFilters, filters.page - 1))}">${escapeHtml(languageCopy.previous)}</a>` : "";
  const next = directory.hasNext
    ? `<a rel="next" href="${escapeHtml(directoryHref(pageId, pageFilters, filters.page + 1))}">${escapeHtml(languageCopy.next)}</a>` : "";
  const pages = previous || next
    ? `<nav aria-label="${escapeHtml(languageCopy.pagination)}">${previous}${next}</nav>` : "";
  return documentHtml(language, directory.title, form + results + pages);
}

async function readOpenSignupLinks(client: Db, settings: Settings, groups: Group[]) {
  const signupLinks = new Map<string, string>();
  const nativeIds = [...new Set(groups.flatMap(group => group.signupGroupId ?? []))];
  if (!nativeIds.length) return signupLinks;
  const { rows } = await client.query<{ id: string; token: string; opensAt: Date | null; closesAt: Date | null }>(
    `SELECT grp.id,grp.public_signup_token AS token,form.opens_at AS "opensAt",form.closes_at AS "closesAt"
      FROM church_groups grp LEFT JOIN group_signup_forms form ON form.department_id=grp.department_id AND form.group_id=grp.id
     WHERE grp.department_id=$1 AND grp.id=ANY($2::uuid[]) AND grp.source_system IS NULL AND grp.status='active'
       AND grp.visibility='public' AND grp.public_signup_enabled AND grp.public_signup_token IS NOT NULL`,
    [settings.departmentId, nativeIds],
  );
  for (const { id, token, opensAt, closesAt } of rows) {
    if (uuid.test(token) && signupState(opensAt, closesAt, settings.clock.getTime()) === "open") signupLinks.set(id, "/join-group/" + token);
  }
  return signupLinks;
}

async function readGroupRows(client: Db, settings: Settings, filters: Filters, selected?: Partial<Record<Axis, string[]>>) {
  const { rows: [result] } = await client.query<{ groups: Group[]; choices: Choices }>(
    `${await publicWebsiteGroupSourceCte(client)}, ${websiteManualGroupsCte}, eligible AS MATERIALIZED (
      SELECT source.id,COALESCE(preview.preview_title,source.name) AS name,
        COALESCE(preview.preview_summary,source.description) AS description,
        false AS manual,NULL::integer AS weekday,NULL::text AS "startTime",NULL::text AS "meetingName",source.id AS "signupGroupId",
        (SELECT assignment.category_id FROM group_category_assignments assignment
          WHERE assignment.department_id=$1 AND assignment.group_id=source.id) AS "categoryId",
        (SELECT assignment.definition_id FROM group_audience_assignments assignment
          WHERE assignment.department_id=$1 AND assignment.group_id=source.id AND assignment.kind='target') AS "targetGroupId",
        ARRAY(SELECT assignment.definition_id FROM group_audience_assignments assignment
          WHERE assignment.department_id=$1 AND assignment.group_id=source.id AND assignment.kind='age') AS "ageGroupIds"
      FROM public_website_groups source
      JOIN community_website_group_ids cached ON cached.department_id=$1 AND cached.group_id=source.id
      LEFT JOIN community_website_group_previews preview ON preview.department_id=$1 AND preview.group_id=source.id
      WHERE NOT COALESCE(preview.hidden,false)
      UNION ALL
      SELECT id,name,description,true,weekday,"startTime","meetingName","signupGroupId","categoryId","targetGroupId","ageGroupIds"
        FROM manual_website_groups
    ), categories AS MATERIALIZED (
      SELECT definition.id,definition.name,eligible.id AS group_id,eligible.manual
        FROM eligible JOIN group_category_definitions definition
          ON definition.department_id=$1 AND definition.id=eligible."categoryId"
       WHERE definition.id=ANY($7::uuid[])
    ), audiences AS MATERIALIZED (
      SELECT definition.id,definition.kind,definition.name,eligible.id AS group_id,eligible.manual
        FROM eligible JOIN group_audience_definitions definition ON definition.department_id=$1
          AND ((definition.kind='target' AND definition.id=eligible."targetGroupId" AND definition.id=ANY($8::uuid[]))
            OR (definition.kind='age' AND definition.id=ANY(eligible."ageGroupIds") AND definition.id=ANY($9::uuid[])))
    ), matched AS (
      SELECT id,name,description,manual,weekday,"startTime","meetingName","signupGroupId" FROM eligible
      WHERE ($3='' OR strpos(lower(eligible.name),lower($3))>0 OR strpos(lower(eligible.description),lower($3))>0)
        AND ($4::uuid[] IS NULL OR EXISTS (SELECT 1 FROM categories item
          WHERE item.group_id=eligible.id AND item.manual=eligible.manual AND item.id=ANY($4)))
        AND ($5::uuid[] IS NULL OR EXISTS (SELECT 1 FROM audiences item
          WHERE item.group_id=eligible.id AND item.manual=eligible.manual AND item.kind='target' AND item.id=ANY($5)))
        AND ($6::uuid[] IS NULL OR EXISTS (SELECT 1 FROM audiences item
          WHERE item.group_id=eligible.id AND item.manual=eligible.manual AND item.kind='age' AND item.id=ANY($6)))
      ORDER BY lower(eligible.name),eligible.id,eligible.manual LIMIT $10 OFFSET $11
    )
    SELECT COALESCE((SELECT jsonb_agg(to_jsonb(matched) ORDER BY lower(matched.name),matched.id,matched.manual) FROM matched),'[]'::jsonb) AS groups,
      jsonb_build_object(
        'category',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'name',name) ORDER BY array_position($7::uuid[],id))
          FROM (SELECT DISTINCT id,name FROM categories) choices),'[]'::jsonb),
        'target',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'name',name) ORDER BY array_position($8::uuid[],id))
          FROM (SELECT DISTINCT id,name FROM audiences WHERE kind='target') choices),'[]'::jsonb),
        'age',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'name',name) ORDER BY array_position($9::uuid[],id))
          FROM (SELECT DISTINCT id,name FROM audiences WHERE kind='age') choices),'[]'::jsonb)
      ) AS choices`,
    [settings.departmentId, null, filters.q, ...axes.map(axis => selected?.[axis] ?? (filters[axis] ? [filters[axis]] : null)),
      settings.categoryIds, settings.targetGroupIds, settings.ageGroupIds, settings.displayLimit + 1, (filters.page - 1) * settings.displayLimit],
  );
  return result!;
}

async function readDirectorySettings(client: Db, pageId: string, departmentId?: string) {
  const { rows: [settings] } = await client.query<Settings>(
    `SELECT department_id AS "departmentId",page_id AS "pageId",title,layout,display_limit AS "displayLimit",category_ids AS "categoryIds",
            target_group_ids AS "targetGroupIds",age_group_ids AS "ageGroupIds",now() AS clock
       FROM community_website_groups_settings WHERE page_id=$1 AND enabled AND ($2::uuid IS NULL OR department_id=$2)`,
    [pageId, departmentId ?? null],
  );
  return settings;
}

async function websiteGroupsRead<T>(pool: Pool, pageId: string, get: (client: PoolClient, settings: Settings) => Promise<T>) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const settings = await readDirectorySettings(client, pageId);
    const result = settings ? await get(client, settings) : null;
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function directoryRows(client: Db, settings: Settings, filters: Filters, selected?: Partial<Record<Axis, string[]>>): Promise<Directory> {
  const { groups: matched, choices } = await readGroupRows(client, settings, filters, selected);
  const groups = matched.slice(0, settings.displayLimit);
  const signupLinks = await readOpenSignupLinks(client, settings, groups);
  const contactLinks = await readPublicGroupContactHrefs(client, settings.departmentId, groups.filter(group => !group.manual).map(group => group.id));
  const images = await readWebsiteGroupImages(client, settings.departmentId, settings.pageId, groups);
  const managedSiteId = await readWebsiteNativeContentSiteId(client, settings.departmentId);
  const slugs = managedSiteId ? await readPublishedNativeSlugs(client, settings.departmentId, groups.map(group => ({ kind: group.manual ? "group-manual" as const : "group-linked" as const, id: group.id }))) : new Map<string, string>();
  return { title: settings.title, layout: settings.layout, groups, choices, hasNext: matched.length > groups.length, signupLinks, contactLinks, images, managedSiteId, slugs };
}

function readDirectory(pool: Pool, pageId: string, filters: Filters): Promise<Directory | null> {
  return websiteGroupsRead(pool, pageId, (client, settings) => directoryRows(client, settings, filters));
}

/** Read public fields only, under the caller's repeatable-read snapshot and exact location. */
export async function readWebsiteGroupsDirectorySlice(
  client: Db, departmentId: string, pageId: string, selected: Partial<Record<Axis, string>>, limit: number,
  preselection?: Partial<Record<Axis, string[]>>,
) {
  const settings = await readDirectorySettings(client, pageId, departmentId);
  if (!settings) return null;
  const filters = { ...selected, q: "", page: 1 };
  const directory = await directoryRows(client, { ...settings, displayLimit: Math.min(settings.displayLimit, limit) }, filters, preselection);
  return {
    title: directory.title, directoryHref: directoryHref(pageId, filters, 1),
    groups: directory.groups.map(group => ({
      name: group.name, description: group.description, weekday: group.weekday, startTime: group.startTime, meetingName: group.meetingName,
      detailHref: groupDetailHref(pageId, group, directory),
      signupHref: group.signupGroupId ? directory.signupLinks.get(group.signupGroupId) ?? null : null,
      contactHref: !group.manual ? directory.contactLinks.get(group.id) ?? null : null,
      image: websiteGroupImage(directory.images, group) ?? null,
    })),
  };
}

type NativeGroupDetail = { group: ManualGroup; image: WebsiteGroupImage | undefined; signup: string | undefined; contact?: string; locationName?: string };

async function readManualGroupDetails(client: Db, settings: Settings, groupId: string): Promise<NativeGroupDetail | null> {
  const { rows: [group] } = await client.query<ManualGroup>(
    `${await publicWebsiteGroupSourceCte(client)}, ${websiteManualGroupsCte}
     SELECT id,name,description,true AS manual,weekday,"startTime","meetingName","meetingAddress","signupGroupId"
       FROM manual_website_groups WHERE id=$3`, [settings.departmentId, null, groupId],
  );
  if (!group) return null;
  const links = await readOpenSignupLinks(client, settings, [group]);
  const images = await readWebsiteGroupImages(client, settings.departmentId, settings.pageId, [group]);
  return { group, image: websiteGroupImage(images, group), signup: group.signupGroupId ? links.get(group.signupGroupId) : undefined };
}

async function readLinkedGroupDetails(client: Db, settings: Settings, groupId: string): Promise<NativeGroupDetail | null> {
  const { rows: [group] } = await client.query<ManualGroup & { locationName: string }>(`
    ${await publicWebsiteGroupSourceCte(client)}
    SELECT source.id,COALESCE(preview.preview_title,source.name) AS name,source.description,false AS manual,
      NULL::integer AS weekday,NULL::text AS "startTime",NULL::text AS "meetingName",NULL::text AS "meetingAddress",source.id AS "signupGroupId",location.name AS "locationName"
      FROM public_website_groups source
      JOIN community_website_group_ids cached ON cached.department_id=$1 AND cached.group_id=source.id
      JOIN departments location ON location.id=cached.department_id
      LEFT JOIN community_website_group_previews preview ON preview.department_id=$1 AND preview.group_id=source.id
      WHERE source.id=$3 AND NOT COALESCE(preview.hidden,false)`, [settings.departmentId, [groupId], groupId]);
  if (!group) return null;
  const links = await readOpenSignupLinks(client, settings, [group]);
  const images = await readWebsiteGroupImages(client, settings.departmentId, settings.pageId, [group]);
  const contacts = await readPublicGroupContactHrefs(client, settings.departmentId, [groupId]);
  return { group, image: websiteGroupImage(images, group), signup: links.get(groupId), contact: contacts.get(groupId), locationName: group.locationName };
}

/** Managed website detail uses the native directory's live eligibility in the caller's read snapshot. */
export async function readWebsiteGroupNativeDetail(
  client: Db, departmentId: string, sourceId: string, kind: NativeGroupKind, id: string, language: Language = "en",
) {
  if (!uuid.test(departmentId) || !uuid.test(sourceId) || !uuid.test(id) || (kind !== "group-linked" && kind !== "group-manual")) return null;
  const settings = await readDirectorySettings(client, sourceId.toLowerCase(), departmentId.toLowerCase());
  if (!settings) return null;
  const groupId = id.toLowerCase();
  const detail = kind === "group-manual" ? await readManualGroupDetails(client, settings, groupId) : await readLinkedGroupDetails(client, settings, groupId);
  if (!detail) return null;
  const { group, image, signup, contact } = detail;
  const messages = copy[language];
  const meeting = meetingText(language, group);
  const facts = meeting ? [{ label: messages.meeting, value: meeting }] : [];
  const addressLabel = { en: "Meeting address", de: "Treffpunkt", fr: "Lieu de rencontre", it: "Luogo di incontro" }[language];
  if (group.meetingAddress) facts.push({ label: addressLabel, value: group.meetingAddress });
  const links = [{ label: messages.back, href: base + settings.pageId }];
  if (signup) links.push({ label: messages.signup, href: signup });
  if (contact) links.push({ label: messages.contactLeader, href: contact });
  return { title: group.name, subtitle: detail.locationName ?? "", description: group.description, image, links, facts };
}

/** Listing native owner references is available only through an authorized site-admin caller. */
export async function listWebsiteGroupNativeContent(client: Db, departmentId: string, q: string, offset: number) {
  if (!uuid.test(departmentId) || typeof q !== "string" || q.length > 120 || !Number.isInteger(offset) || offset < 0 || offset > 2_147_483_596) return { items: [], nextOffset: null };
  const { rows } = await client.query<WebsiteGroupNativeContentChoice>(`
    ${await publicWebsiteGroupSourceCte(client)}, choices AS (
      SELECT 'group-linked' AS kind,source.id,COALESCE(preview.preview_title,source.name) AS title
      FROM public_website_groups source LEFT JOIN community_website_group_previews preview ON preview.department_id=$1 AND preview.group_id=source.id
      UNION ALL
      SELECT 'group-manual',entry.id,entry.title FROM community_website_manual_groups entry WHERE entry.department_id=$1
    )
    SELECT kind,id,title FROM choices WHERE $3='' OR strpos(lower(title),lower($3))>0 OR id::text=lower($3)
    ORDER BY lower(title),id,kind LIMIT 51 OFFSET $4`, [departmentId, null, q.trim(), offset]);
  return { items: rows.slice(0, 50), nextOffset: rows.length > 50 ? offset + 50 : null };
}

export async function isWebsiteGroupNativeContentSelectable(client: Db, departmentId: string, kind: NativeGroupKind, id: string) {
  if (!uuid.test(departmentId) || !uuid.test(id)) return false;
  if (kind === "group-manual") {
    const result = await client.query("SELECT 1 FROM community_website_manual_groups WHERE department_id=$1 AND id=$2", [departmentId, id]);
    return result.rowCount === 1;
  }
  if (kind !== "group-linked") return false;
  const result = await client.query(`${await publicWebsiteGroupSourceCte(client)} SELECT 1 FROM public_website_groups WHERE id=$3`, [departmentId, [id], id]);
  return result.rowCount === 1;
}

function readManualGroup(pool: Pool, pageId: string, groupId: string) {
  return websiteGroupsRead(pool, pageId, async (client, settings) => {
    const detail = await readManualGroupDetails(client, settings, groupId);
    if (!detail) return null;
    const managedSiteId = await readWebsiteNativeContentSiteId(client, settings.departmentId);
    const slug = managedSiteId ? await readPublishedNativeSlug(client, settings.departmentId, "group-manual", groupId) : null;
    return { ...detail, managedSiteId, slug };
  });
}

function groupResponseHeaders(reply: FastifyReply) {
  reply.type("text/html; charset=utf-8")
    .header("Content-Security-Policy", contentPolicy).header("Cache-Control", "no-store")
    .header("Referrer-Policy", "no-referrer").header("X-Content-Type-Options", "nosniff").header("Vary", "Accept-Language");
}

export function registerPublicWebsiteGroups(
  app: FastifyInstance, context: Pick<ModuleServerContext, "pool" | "isDatabaseReady" | "activation">,
) {
  app.get<{ Params: { pageId: string }; Querystring: Record<string, unknown> }>(base + ":pageId", async (request, reply) => {
    groupResponseHeaders(reply);
    const { pool, activation, isDatabaseReady } = context;
    const { pageId } = request.params;
    const language = visitorLanguage(request.headers["accept-language"]);
    const messages = copy[language];
    const unavailable = () => reply.code(404).send(documentHtml(language, messages.title, `<p class="empty">${escapeHtml(messages.unavailable)}</p>`));
    const filters = parseFilters(request.query);
    if (!pool || !isDatabaseReady() || !activation.isEnabled() || !uuid.test(pageId) || !filters) return unavailable();
    try {
      const id = pageId.toLowerCase();
      const directory = await readDirectory(pool, id, filters);
      return directory ? reply.send(renderDirectory(language, id, filters, directory)) : unavailable();
    } catch (error) {
      request.log.error({ err: error }, "Could not read the public Website Groups directory.");
      return unavailable();
    }
  });

  app.get<{ Params: { pageId: string; kind: string; id: string } }>(base + ":pageId/images/:kind/:id", async (request, reply) => {
    reply.header("Cache-Control", "no-store").header("X-Content-Type-Options", "nosniff").header("Referrer-Policy", "no-referrer").header("Content-Security-Policy", "default-src 'none'; sandbox");
    const { pool, activation, isDatabaseReady } = context;
    const { pageId, kind, id } = request.params;
    if (!pool || !isDatabaseReady() || !activation.isEnabled() || !uuid.test(pageId) || !websiteGroupImageTarget(kind, id)) return reply.code(404).send();
    try {
      const image = await websiteGroupsRead(pool, pageId.toLowerCase(), (client, settings) =>
        readPublishedWebsiteGroupImage(client, settings.departmentId, kind, id.toLowerCase()));
      return image ? reply.type(image.contentType).header("Content-Disposition", "inline").send(image.content) : reply.code(404).send();
    } catch (error) {
      request.log.error({ err: error }, "Could not read the public Website Group image.");
      return reply.code(404).send();
    }
  });

  app.get<{ Params: { pageId: string; groupId: string } }>(base + ":pageId/groups/:groupId", async (request, reply) => {
    groupResponseHeaders(reply);
    const { pool, activation, isDatabaseReady } = context;
    const { pageId, groupId } = request.params;
    const language = visitorLanguage(request.headers["accept-language"]);
    const messages = copy[language];
    const unavailable = () => reply.code(404).send(documentHtml(language, messages.title, `<p class="empty">${escapeHtml(messages.unavailable)}</p>`));
    if (!pool || !isDatabaseReady() || !activation.isEnabled() || !uuid.test(pageId) || !uuid.test(groupId)) return unavailable();
    try {
      const id = pageId.toLowerCase();
      const detail = await readManualGroup(pool, id, groupId.toLowerCase());
      if (!detail) return unavailable();
      const { group, signup, image, managedSiteId, slug } = detail;
      if (managedSiteId) return reply.redirect(websiteNativeContentHref(managedSiteId, id, "group-manual", group.id, null, slug));
      return reply.send(documentHtml(language, group.name,
        `<a href="${base + id}">${escapeHtml(messages.back)}</a>
         ${renderGroupImage(language, image)}
         ${group.description ? `<p class="description">${escapeHtml(group.description)}</p>` : ""}
         ${meetingLine(language, group)}
         ${group.meetingAddress ? `<address class="description">${escapeHtml(group.meetingAddress)}</address>` : ""}
         ${signup ? `<p><a class="button" href="${escapeHtml(signup)}">${escapeHtml(messages.signup)}</a></p>` : ""}`));
    } catch (error) {
      request.log.error({ err: error }, "Could not read the standalone Website Group.");
      return unavailable();
    }
  });
}
