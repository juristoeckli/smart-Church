import type { PoolClient } from "pg";
import { isServerModuleEnabled } from "../module-sdk.js";
import { readWebsitePeoplePortraitMetadata, type WebsitePeoplePortraitMetadata } from "../people-records/website-people-portraits.js";
import { websitePersonContactHref } from "../people-records/website-people-public.js";
import { readWebsitePublicPersonCards, type WebsitePublicPersonCard } from "../people-records/website-people-publication-source.js";
import { prepareWebsitePeopleSectionSelection, readPublishedWebsitePeopleSection } from "../people-records/website-people-sections.js";
import { normalizeWebsitePageId } from "./model.js";

type Db = Pick<PoolClient, "query">;
type SectionChoice = { id: string; title: string };
type SupportedPeopleContent = { available: boolean; portraits: boolean };
type ComposedPeopleCard = Omit<WebsitePublicPersonCard, "cardId" | "contactAvailable"> & {
  contactHref: string | null;
  portrait: (WebsitePeoplePortraitMetadata & { href: string }) | null;
};

export type WebsitePagePeopleContent = { title: string; cards: ComposedPeopleCard[] };

const moduleId = "people-records";
const sectionPortraitBase = "/api/public/people-records/website-people/sections/";
const requiredTables = [
  "people_website_sections", "people_website_public_settings", "people_website_import_settings", "people_website_import_drafts",
  "people_website_cards", "people_website_tags", "people_website_card_tags", "people_record_consents",
  "contacts", "church_groups", "group_members", "group_type_definitions", "group_type_role_definitions", "group_member_type_roles",
];

async function availability(client: Db, departmentId: string): Promise<SupportedPeopleContent> {
  if (!isServerModuleEnabled(moduleId) || !normalizeWebsitePageId(departmentId)) return { available: false, portraits: false };
  const { rows: [capabilities] } = await client.query<SupportedPeopleContent>(`
    SELECT EXISTS(SELECT 1 FROM departments WHERE id=$1 AND $2=ANY(enabled_modules))
      AND NOT EXISTS (
        SELECT 1 FROM unnest($3::text[]) AS dependency(name) WHERE to_regclass('public.' || name) IS NULL
      ) AS available,
      to_regclass('public.people_website_portraits') IS NOT NULL AS portraits`,
  [departmentId, moduleId, requiredTables]);
  return capabilities ?? { available: false, portraits: false };
}

async function publishedSectionExists(client: Db, departmentId: string, sectionId: string) {
  const { rowCount } = await client.query(
    "SELECT 1 FROM people_website_sections WHERE department_id=$1 AND id=$2 AND published_at<=transaction_timestamp()",
    [departmentId, sectionId],
  );
  return rowCount === 1;
}

/** Call from the Website Pages settings scope after verifying the actor can administer this location. */
export async function listWebsitePagePeopleSections(
  client: Db, departmentId: string, options: { q?: string; limit?: number } = {},
): Promise<SectionChoice[]> {
  const q = options.q?.trim().slice(0, 120) ?? "";
  const limit = options.limit !== undefined && Number.isInteger(options.limit) ? Math.min(options.limit, 100) : 50;
  if (limit <= 0 || q.includes("\0") || !(await availability(client, departmentId)).available) return [];
  const { rows } = await client.query<SectionChoice>(`
    SELECT id,title FROM people_website_sections WHERE department_id=$1 AND published_at<=transaction_timestamp()
      AND strpos(lower(title),lower($2)) > 0 ORDER BY lower(title),id LIMIT $3`, [departmentId, q, limit]);
  return rows;
}

export async function isWebsitePagePeopleSectionSelectable(client: Db, departmentId: string, sectionId: string) {
  const id = normalizeWebsitePageId(sectionId);
  return Boolean(id && (await availability(client, departmentId)).available && await publishedSectionExists(client, departmentId, id));
}

/** Read the existing independently published People placement in the caller's repeatable read transaction. */
export async function readWebsitePagePeopleContent(
  client: Db, departmentId: string, sectionId: string,
): Promise<WebsitePagePeopleContent | null> {
  const id = normalizeWebsitePageId(sectionId);
  const scope = normalizeWebsitePageId(departmentId);
  if (!id || !scope) return null;
  const capabilities = await availability(client, scope);
  if (!capabilities.available || !await publishedSectionExists(client, scope, id)) return null;

  const section = await readPublishedWebsitePeopleSection(client, id);
  if (!section || section.departmentId !== scope) return null;
  const selection = await prepareWebsitePeopleSectionSelection(client, scope, section.selection);
  const cards = await readWebsitePublicPersonCards(client, scope, {
    showEmail: section.showEmail, showPhone: section.showPhone, showContact: section.showContact, search: "", limit: section.maxCards, offset: 0,
    visitorTagId: selection.tagId ?? undefined, cardIds: selection.cardIds ?? undefined,
    roleContactIds: selection.roleContactIds ?? undefined,
  });
  const portraits = section.showPortraits && capabilities.portraits
    ? await readWebsitePeoplePortraitMetadata(client, scope, cards.map(card => card.cardId))
    : new Map<string, WebsitePeoplePortraitMetadata>();
  return { title: section.title, cards: cards.map(card => {
    const { cardId, firstName, lastName, roleTitle, description, email, phone, contactAvailable } = card;
    const metadata = portraits.get(cardId);
    const portrait = metadata && normalizeWebsitePageId(cardId)
      ? { href: sectionPortraitBase + id + "/portraits/" + cardId, ...metadata } : null;
    return { firstName, lastName, roleTitle, description, email, phone, portrait,
      contactHref: contactAvailable ? websitePersonContactHref("section", id, cardId) : null };
  }) };
}
