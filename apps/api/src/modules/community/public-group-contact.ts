import type { PoolClient } from "pg";
import { getRegisteredServerModuleIds } from "../module-sdk.js";
import { normalizeWebsiteContactEmail } from "../website-pages/contact-forms.js";
import { publicWebsiteGroupSourceCte } from "./website-groups-source.js";

type Db = Pick<PoolClient, "query">;
type GroupContact = { departmentId: string; name: string; recipientEmails: string[] };
type Candidate = { id: string; name: string; email: string | null };
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function href(groupId: string) {
  return "/api/public/website-contact/group/" + groupId;
}

/** Recipient addresses are for the contact transport only. Public page callers use the href projection. */
async function readContacts(db: Db, departmentId: string, groupIds: readonly string[]) {
  const contacts = new Map<string, GroupContact>();
  const ids = [...new Set(groupIds.filter(id => uuidPattern.test(id)).map(id => id.toLowerCase()))];
  if (!ids.length || !getRegisteredServerModuleIds().includes("community") || !uuidPattern.test(departmentId)) return contacts;
  const { rows } = await db.query<Candidate>(`
    ${await publicWebsiteGroupSourceCte(db)}
    SELECT source.id,source.name,leader.email FROM public_website_groups source
      JOIN community_group_public_contact setting ON setting.department_id=$1 AND setting.group_id=source.id
      JOIN group_members member ON member.group_id=source.id AND member.status='active'
        AND lower(btrim(member.role))='leader'
      JOIN contacts leader ON leader.id=member.contact_id AND leader.department_id=$1 AND leader.archived_at IS NULL
    ORDER BY source.id,leader.id`, [departmentId, ids]);
  for (const row of rows) {
    const email = normalizeWebsiteContactEmail(row.email);
    if (!email) continue;
    const contact = contacts.get(row.id) ?? { departmentId, name: row.name, recipientEmails: [] };
    if (!contact.recipientEmails.includes(email)) contact.recipientEmails.push(email);
    contacts.set(row.id, contact);
  }
  return contacts;
}

export async function resolvePublicGroupContact(db: Db, groupId: string): Promise<GroupContact | null> {
  if (!uuidPattern.test(groupId) || !getRegisteredServerModuleIds().includes("community")) return null;
  const id = groupId.toLowerCase();
  const { rows: [group] } = await db.query<{ department_id: string }>(
    "SELECT department_id FROM church_groups WHERE id=$1", [id],
  );
  return group ? (await readContacts(db, group.department_id, [id])).get(id) ?? null : null;
}

export async function readPublicGroupContactHrefs(db: Db, departmentId: string, groupIds: readonly string[]) {
  const contacts = await readContacts(db, departmentId, groupIds);
  return new Map([...contacts.keys()].map(id => [id, href(id)]));
}
