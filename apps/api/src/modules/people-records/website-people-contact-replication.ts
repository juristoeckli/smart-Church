import type { PoolClient } from "pg";
import type { WebsitePeoplePublicationSnapshot } from "./website-people-cards-replication.js";
import type { WebsitePeopleSectionSnapshot } from "./website-people-sections-replication.js";

type Db = Pick<PoolClient, "query">;
export type WebsitePeopleContactSnapshot = { showContact: boolean; hiddenSectionIds: string[] };
export const websitePeopleContactPayloadVersion = 7;
export const websitePeopleContactAdapterVersion = "15";
const missing = "The incoming standby snapshot omits existing Website People contact settings.";

export function websitePeopleContactFromSnapshot(input: unknown, publication: WebsitePeoplePublicationSnapshot,
  sections: WebsitePeopleSectionSnapshot[]): WebsitePeopleContactSnapshot {
  const invalid = () => new Error("The Website People contact settings snapshot is invalid.");
  if (!input || typeof input !== "object" || Array.isArray(input)) throw invalid();
  const { showContact, hiddenSectionIds } = input as Record<string, unknown>;
  const ids = new Set(sections.map(section => section.id));
  if (Object.keys(input).length !== 2 || typeof showContact !== "boolean" || (showContact && !publication.settings)
    || !Array.isArray(hiddenSectionIds) || hiddenSectionIds.length > sections.length
    || !hiddenSectionIds.every((id): id is string => typeof id === "string" && ids.has(id))
    || new Set(hiddenSectionIds).size !== hiddenSectionIds.length) throw invalid();
  return { showContact, hiddenSectionIds: [...hiddenSectionIds].sort() };
}

export async function loadWebsitePeopleContact(db: Db, departmentId: string): Promise<WebsitePeopleContactSnapshot> {
  const { rows: [row] } = await db.query<WebsitePeopleContactSnapshot>(`
    SELECT COALESCE((SELECT show_contact FROM people_website_public_settings WHERE department_id=$1),false) AS "showContact",
           ARRAY(SELECT id::text FROM people_website_sections WHERE department_id=$1 AND hide_contact ORDER BY id) AS "hiddenSectionIds"`, [departmentId]);
  return row!;
}

export async function protectWebsitePeopleContact(db: Db, departmentId: string) {
  const settings = await loadWebsitePeopleContact(db, departmentId);
  if (settings.showContact || settings.hiddenSectionIds.length) throw new Error(missing);
}

export async function insertWebsitePeopleContact(db: Db, departmentId: string, snapshot: WebsitePeopleContactSnapshot) {
  if (snapshot.showContact) await db.query("UPDATE people_website_public_settings SET show_contact=true WHERE department_id=$1", [departmentId]);
  if (snapshot.hiddenSectionIds.length) await db.query(
    "UPDATE people_website_sections SET hide_contact=true WHERE department_id=$1 AND id=ANY($2::uuid[])", [departmentId, snapshot.hiddenSectionIds]);
}
