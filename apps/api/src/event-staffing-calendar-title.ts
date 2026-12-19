import { identifiableAssignmentSql, staffingPrivacyLabels } from "./modules/churchtools-sync/visible-staffing.js";
import type { Pool } from "pg";
import { canViewStaffingPosition, readStaffingCategoryMap } from "./event-staffing-categories.js";

const titleTokens = new Map([
  ["first name", "first"], ["vorname", "first"],
  ["last name", "last"], ["nachname", "last"],
  ["last initial", "initial"], ["nachname.1", "initial"],
]);
const placeholder = /\[([^\[\]]+)\]/g;

export function validStaffingCalendarTitleAddition(value: string) {
  if (Array.from(value).length > 120 || /[\x00-\x1f\x7f]/u.test(value)) return false;
  const remaining = value.replace(placeholder, (token, label: string) => titleTokens.has(label.trim().toLowerCase()) ? "" : token);
  return !/[\[\]]/.test(remaining);
}

export function renderStaffingCalendarTitleAddition(template: string, firstName: string, lastName: string) {
  if (!validStaffingCalendarTitleAddition(template)) return "";
  const first = firstName.replace(/\s+/gu, " ").trim();
  const last = lastName.replace(/\s+/gu, " ").trim();
  const firstGrapheme = new Intl.Segmenter().segment(last)[Symbol.iterator]().next().value?.segment;
  return template.replace(placeholder, (_token, label: string) => {
    const key = titleTokens.get(label.trim().toLowerCase());
    return key === "first" ? first : key === "last" ? last : firstGrapheme ? firstGrapheme + "." : "";
  }).replace(/\s+/gu, " ").trim();
}

export function renderGuestStaffingCalendarTitleAddition(template: string, guestName: string) {
  if (!validStaffingCalendarTitleAddition(template)) return "";
  // A free-text guest can be shown only when the format calls for a full name.
  const fullName = /\[\s*(?:first name|vorname)\s*\]\s+\[\s*(?:last name|nachname)\s*\]/iu;
  if (!fullName.test(template) || /[\[\]]/u.test(template.replace(fullName, ""))) return "";
  return template.replace(fullName, () => guestName).replace(/\s+/gu, " ").trim();
}

type StaffingAdditionRow = {
  eventId: string;
  template: string;
  firstName: string | null;
  lastName: string | null;
  contactId: string | null;
  guestName: string | null;
  category: string | null;
  viewerContactId: string | null;
};

export async function loadCalendarStaffingTitleAdditions(db: Pick<Pool, "query">, departmentId: string,
  eventIds: readonly string[], viewerId: string, canManage: boolean) {
  const byEvent = new Map<string, string>();
  if (!eventIds.length) return byEvent;
  const { rows } = await db.query<StaffingAdditionRow>(`
    SELECT event.id AS "eventId", role.calendar_title_addition AS template,
           person.first_name AS "firstName", person.last_name AS "lastName", person.id AS "contactId",
           guest.name AS "guestName",
           COALESCE(NULLIF(trim(slot.item->>'category'),''),role.category) AS category,
           viewer.contact_id AS "viewerContactId"
      FROM service_events event
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(event.positions)='array'
        THEN event.positions ELSE '[]'::jsonb END) WITH ORDINALITY slot(item,ordinal)
      JOIN service_staffing_roles role ON role.department_id=event.department_id
        AND role.id::text=lower(slot.item->>'staffingRoleId') AND role.archived_at IS NULL AND role.calendar_title_addition<>''
      LEFT JOIN contacts person ON person.department_id=event.department_id AND person.archived_at IS NULL
        AND person.id::text=lower(slot.item->>'contactId')
      CROSS JOIN LATERAL (SELECT CASE WHEN event.source_system IS NULL AND NULLIF(slot.item->>'contactId','') IS NULL
        THEN NULLIF(trim(slot.item->>'guestAssigneeName'),'') END AS name) guest
      LEFT JOIN event_position_responses response ON response.event_id=event.id AND response.position_index=slot.ordinal-1
        AND response.contact_id=person.id
      LEFT JOIN department_memberships viewer ON viewer.department_id=event.department_id AND viewer.user_id=$3
     WHERE event.department_id=$1 AND event.id=ANY($2::uuid[]) AND event.cancelled_at IS NULL
       AND (person.id IS NOT NULL OR guest.name IS NOT NULL)
       AND ${identifiableAssignmentSql("slot.item", "$4", "$5")}
       AND COALESCE(response.status,slot.item->>'sourceResponseStatus','pending')<>'declined'
     ORDER BY event.id,slot.ordinal`, [departmentId, eventIds, viewerId, ...staffingPrivacyLabels]);
  const categories = !canManage && rows.length ? await readStaffingCategoryMap(db, departmentId) : undefined;
  const additions = new Map<string, Set<string>>();
  for (const row of rows) {
    const position = { contactId: row.contactId ?? undefined, category: row.category ?? undefined };
    if (categories && !canViewStaffingPosition(categories, position, row.viewerContactId)) continue;
    const suffix = row.guestName ? renderGuestStaffingCalendarTitleAddition(row.template, row.guestName)
      : renderStaffingCalendarTitleAddition(row.template, row.firstName ?? "", row.lastName ?? "");
    if (!suffix) continue;
    const existing = additions.get(row.eventId) ?? new Set<string>();
    existing.add(suffix);
    additions.set(row.eventId, existing);
  }
  for (const [id, suffixes] of additions) byEvent.set(id, [...suffixes].join(" · "));
  return byEvent;
}
