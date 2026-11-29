import { createHash } from "node:crypto";
import type { ServicePlanItem } from "@smart-church/contracts";
import type { PoolClient } from "pg";
import { churchToolsAgendaSourceId } from "./event-agenda.js";

type Source = Record<string, unknown>;
function record(value: unknown): Source | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Source : undefined;
}
export type AgendaSourceItem = { sourceAgendaId: string; sourceItemId: string; planIndex: number };
export type AgendaSourceGroupNote = AgendaSourceItem & { sourceGroupId: string; note: string };
export type AgendaGroupGrant = { assignmentId: string; sourceGroupId: string; sourcePersonId: string };
export type StoredAgendaGroupNote = AgendaSourceGroupNote & { groupLabel: string };
type AgendaCatalog = { groups: Map<string, string>; services: Map<string, string> };

export function churchToolsAgendaGroupCatalog(groups: Source[], services: Source[]): AgendaCatalog {
  function uniqueMap(rows: Source[], valueOf: (row: Source) => string | null) {
    const ids = new Set<string>();
    const map = new Map<string, string>();
    for (const row of rows) {
      const id = churchToolsAgendaSourceId(row.id);
      if (!id) continue;
      if (ids.has(id)) { map.delete(id); continue; }
      ids.add(id);
      const value = valueOf(row);
      if (value) map.set(id, value);
    }
    return map;
  }
  return {
    groups: uniqueMap(groups, row => {
      const label = typeof row.nameTranslated === "string" && row.nameTranslated.trim() ? row.nameTranslated.trim() : typeof row.name === "string" ? row.name.trim() : "";
      return label && !label.includes("\0") && label.length <= 160 ? label : null;
    }),
    services: uniqueMap(services, row => churchToolsAgendaSourceId(row.serviceGroupId)),
  };
}

export function churchToolsAgendaGroupGrants(assignments: Source[], catalog: AgendaCatalog): Map<string, AgendaGroupGrant> {
  const grants = new Map<string, AgendaGroupGrant>();
  const seen = new Set<string>();
  for (const row of assignments) {
    const assignmentId = churchToolsAgendaSourceId(row.id);
    if (!assignmentId) continue;
    if (seen.has(assignmentId)) { grants.delete(assignmentId); continue; }
    seen.add(assignmentId);
    const serviceId = churchToolsAgendaSourceId(row.serviceId);
    const sourceGroupId = serviceId ? catalog.services.get(serviceId) : undefined;
    const person = record(row.person);
    const sourcePersonId = person?.domainIdentifier;
    if (!sourceGroupId || !catalog.groups.has(sourceGroupId) || row.isValid !== true
      || person?.domainType !== "person" || person.icon === "user-shield" || typeof sourcePersonId !== "string"
      || !/^[1-9][0-9]{0,15}$/.test(sourcePersonId)
      || (row.personId != null && churchToolsAgendaSourceId(row.personId) !== sourcePersonId)) continue;
    grants.set(assignmentId, { assignmentId, sourceGroupId, sourcePersonId });
  }
  return grants;
}

export async function verifiedAgendaGroupContacts(db: Pick<PoolClient, "query">, departmentId: string, instanceUrl: string, grants: AgendaGroupGrant[]) {
  const ids = [...new Set(grants.map(grant => grant.sourcePersonId))];
  if (!ids.length) return new Map<string, string>();
  const { rows } = await db.query<{ source_person_id: string; contact_id: string }>(`
    SELECT proof.source_person_id,proof.contact_id FROM churchtools_migration_person_provenance proof
      JOIN contacts contact ON contact.id=proof.contact_id AND contact.department_id=proof.department_id
     WHERE proof.department_id=$1 AND proof.instance_url=$2 AND proof.source_person_id=ANY($3::text[])`,
  [departmentId, instanceUrl, ids]);
  return new Map(rows.map(row => [row.source_person_id, row.contact_id]));
}

export function agendaGroupProof(grant: AgendaGroupGrant | undefined, instanceUrl: string, sourcePersonId: unknown, contactId?: string) {
  if (!grant || grant.sourcePersonId !== sourcePersonId || !contactId) return {};
  return { churchToolsAgendaGroup: { instanceUrl, groupId: grant.sourceGroupId, assignmentId: grant.assignmentId, sourcePersonId, contactId } };
}

export function assignChurchToolsAgendaItemIds(plan: ServicePlanItem[], instanceUrl: string, eventId: string, sourceItems: AgendaSourceItem[]) {
  for (const { sourceAgendaId, sourceItemId, planIndex } of sourceItems) {
    if (!plan[planIndex]) continue;
    const hex = createHash("sha256").update(JSON.stringify([instanceUrl, eventId, sourceAgendaId, sourceItemId])).digest("hex");
    plan[planIndex] = { ...plan[planIndex], agendaItemId: [hex.slice(0, 8), hex.slice(8, 12), "5" + hex.slice(13, 16), "8" + hex.slice(17, 20), hex.slice(20, 32)].join("-") };
  }
}

export async function saveChurchToolsAgendaGroupNotes(
  db: Pick<PoolClient, "query">, departmentId: string, eventId: string, instanceUrl: string,
  sourceEventId: string, plan: ServicePlanItem[], notes: StoredAgendaGroupNote[],
) {
  const rows = notes.flatMap(note => {
    const itemId = plan[note.planIndex]?.agendaItemId;
    return itemId ? [{ ...note, itemId }] : [];
  });
  if (!rows.length) return;
  await db.query(`INSERT INTO churchtools_migration_agenda_group_notes
    (department_id,event_id,instance_url,source_event_id,source_agenda_id,source_item_id,source_group_id,agenda_item_id,group_label,note)
    SELECT $1,$2,$3,$4,row."sourceAgendaId",row."sourceItemId",row."sourceGroupId",row."itemId",row."groupLabel",row.note
    FROM jsonb_to_recordset($5::jsonb) row("sourceAgendaId" text,"sourceItemId" text,"sourceGroupId" text,"itemId" uuid,"groupLabel" text,note text)
    ON CONFLICT(department_id,instance_url,source_event_id,source_agenda_id,source_item_id,source_group_id)
    DO UPDATE SET agenda_item_id=EXCLUDED.agenda_item_id,group_label=EXCLUDED.group_label,note=EXCLUDED.note
    WHERE churchtools_migration_agenda_group_notes.event_id=EXCLUDED.event_id`,
  [departmentId, eventId, instanceUrl, sourceEventId, JSON.stringify(rows)]);
}
