import type { PoolClient } from "pg";
import { canonicalTimeZone } from "../../calendar-time.js";
import { normalizeWebsiteContactEmail } from "../website-pages/contact-forms.js";
import { prepareWebsitePeopleSourceContacts, type WebsitePeopleSourceApproval } from "./website-people-source.js";

type Db = Pick<PoolClient, "query">;

export async function prepareWebsitePeoplePublication(db: Db, departmentId: string) {
  const { rows: [site] } = await db.query<{ timeZone: string | null; approvals: WebsitePeopleSourceApproval[] | null }>(
    `SELECT site.time_zone AS "timeZone", settings.approvals
       FROM departments site
       LEFT JOIN people_website_import_settings settings ON settings.department_id=site.id
      WHERE site.id=$1`,
    [departmentId],
  );
  const { cte, params } = await prepareWebsitePeopleSourceContacts(db, departmentId, site?.approvals ?? []);
  const timeZone = canonicalTimeZone(site?.timeZone ?? "") ?? "UTC";
  return {
    params: [...params, timeZone] as const,
    cte: `${cte}, website_publication_contacts AS (
      SELECT source.contact_id,source.first_name,source.last_name,person.email,person.phone
        FROM eligible_website_people source
        JOIN people_website_import_drafts draft ON draft.department_id=$1 AND draft.contact_id=source.contact_id
        JOIN contacts person ON person.department_id=$1 AND person.id=source.contact_id
        JOIN LATERAL (
          SELECT entry.status,entry.expires_at
            FROM people_record_consents entry
           WHERE entry.department_id=$1 AND entry.contact_id=source.contact_id
             AND lower(btrim(entry.purpose))='website publication' AND entry.captured_at<=now()
           ORDER BY entry.captured_at DESC,entry.created_at DESC,entry.id DESC LIMIT 1
        ) consent ON consent.status='granted'
          AND (consent.expires_at IS NULL OR consent.expires_at >= (now() AT TIME ZONE $4)::date)
    )`,
  };
}

export async function websitePersonCanBePublished(db: Db, departmentId: string, contactId: string) {
  const { cte, params } = await prepareWebsitePeoplePublication(db, departmentId);
  const result = await db.query(`${cte} SELECT 1 FROM website_publication_contacts WHERE contact_id=$5`, [...params, contactId]);
  return result.rowCount === 1;
}

export type WebsitePublicPersonCard = {
  cardId: string;
  firstName: string;
  lastName: string;
  roleTitle: string;
  description: string;
  email: string | null;
  phone: string | null;
  contactAvailable?: true;
};

type PersonCardFilters = {
  showEmail: boolean; showPhone: boolean; showContact?: boolean; search: string; limit: number; offset: number;
  visitorTagId?: string; contentTagIds?: readonly string[]; cardIds?: readonly string[]; roleContactIds?: readonly string[];
};

async function readPersonCardProjection(db: Db, departmentId: string, filters: PersonCardFilters) {
  const { cte, params } = await prepareWebsitePeoplePublication(db, departmentId);
  const { rows } = await db.query<WebsitePublicPersonCard & { contactCandidate: string | null }>(
    `${cte}, cards AS (
      SELECT COALESCE(person.first_name,card.first_name) AS "firstName",
             COALESCE(person.last_name,card.last_name) AS "lastName",
             card.role_title AS "roleTitle",
             card.description,
             CASE WHEN $5 AND card.show_email THEN COALESCE(person.email,card.email) END AS email,
             CASE WHEN $6 AND card.show_phone THEN COALESCE(person.phone,card.phone) END AS phone,
             CASE WHEN $14::boolean THEN COALESCE(person.email,card.email) END AS "contactCandidate",
             card.id, card.contact_id
        FROM people_website_cards card
        LEFT JOIN website_publication_contacts person ON person.contact_id=card.contact_id
       WHERE card.department_id=$1 AND card.published_at<=now()
         AND (person.contact_id IS NOT NULL OR (card.contact_id IS NULL AND card.manual_consent_at<=now()))
    )
    SELECT id AS "cardId","firstName","lastName","roleTitle",description,email,phone,"contactCandidate"
      FROM cards
     WHERE ($7='' OR strpos(lower(concat_ws(' ',"firstName","lastName","roleTitle",description)),lower($7))>0)
       AND ($10::uuid IS NULL OR EXISTS (
         SELECT 1 FROM people_website_card_tags tag WHERE tag.department_id=$1 AND tag.card_id=cards.id AND tag.tag_id=$10
       ))
       AND ($11::uuid[] IS NULL OR EXISTS (
         SELECT 1 FROM people_website_card_tags tag WHERE tag.department_id=$1 AND tag.card_id=cards.id AND tag.tag_id=ANY($11)
       ))
       AND ($12::uuid[] IS NULL OR cards.id=ANY($12))
       AND ($13::uuid[] IS NULL OR cards.contact_id=ANY($13))
     ORDER BY array_position($12::uuid[],id),lower("lastName"),lower("firstName"),id LIMIT $8 OFFSET $9`,
    [...params, filters.showEmail, filters.showPhone, filters.search, filters.limit, filters.offset,
      filters.visitorTagId ?? null, filters.contentTagIds ?? null, filters.cardIds ?? null, filters.roleContactIds ?? null, filters.showContact === true],
  );
  return rows;
}

export async function readWebsitePublicPersonCards(db: Db, departmentId: string, filters: PersonCardFilters): Promise<WebsitePublicPersonCard[]> {
  return (await readPersonCardProjection(db, departmentId, filters)).map(({ contactCandidate, ...card }) =>
    normalizeWebsiteContactEmail(contactCandidate) ? { ...card, contactAvailable: true } : card);
}

/** Server-only lookup. Keep the placement's original filter and limit so the requested card must be visible. */
export async function readWebsitePersonContactInCards(db: Db, departmentId: string, filters: PersonCardFilters, cardId: string) {
  const card = (await readPersonCardProjection(db, departmentId, filters)).find(row => row.cardId === cardId);
  const recipientEmail = normalizeWebsiteContactEmail(card?.contactCandidate);
  return card && recipientEmail ? { recipientEmail, title: [card.firstName, card.lastName].join(" ") } : null;
}
