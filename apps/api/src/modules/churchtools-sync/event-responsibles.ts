import type { PoolClient } from "pg";
import { churchToolsAgendaSourceId } from "./event-agenda.js";

const adminFields = ["adminIds", "eventAdminIds", "admin_ids", "event_admin_ids"];

export function hasChurchToolsEventResponsibles(event: Record<string, unknown>) {
  return adminFields.some(key => Object.hasOwn(event, key) && event[key] != null);
}

export function churchToolsEventResponsibleIds(event: Record<string, unknown>): string[] | undefined {
  const fields = adminFields.filter(key => Object.hasOwn(event, key));
  let result: string[] | undefined;
  for (const key of fields) {
    const ids = normalizeChurchToolsResponsibleIds(event[key]);
    if (!ids || (result && (result.length !== ids.length || ids.some((id, i) => id !== result![i])))) return undefined;
    result = ids;
  }
  return result;
}

export function normalizeChurchToolsResponsibleIds(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const ids = value.map(id => typeof id === "string" && /^[1-9][0-9]{0,15}$/.test(id) ? churchToolsAgendaSourceId(Number(id)) : churchToolsAgendaSourceId(id));
  return ids.every(id => id !== null) ? [...new Set(ids)] : undefined;
}

export async function saveChurchToolsEventResponsibles(
  db: Pick<PoolClient, "query">,
  departmentId: string,
  eventId: string,
  instanceUrl: string,
  sourceIds: readonly string[] | undefined,
  syncedContacts?: ReadonlyMap<string, string>,
) {
  if (sourceIds === undefined) return;
  await db.query(`
    WITH resolved AS (
      SELECT person.id,min(source.ordinal) AS sequence
      FROM unnest($4::text[],$5::uuid[]) WITH ORDINALITY source(person_id,synced_contact_id,ordinal)
      LEFT JOIN churchtools_migration_person_provenance proof ON proof.department_id=$1
        AND proof.instance_url=$3 AND proof.source_person_id=source.person_id
      JOIN contacts person ON person.department_id=$1 AND person.id=COALESCE(proof.contact_id,source.synced_contact_id)
        AND person.archived_at IS NULL
      GROUP BY person.id
    ), roster AS (
      SELECT COALESCE(array_agg(id ORDER BY sequence),'{}'::uuid[]) AS ids FROM resolved
    )
    UPDATE service_events event SET churchtools_responsible_contact_ids=roster.ids,updated_at=now()
    FROM roster WHERE event.department_id=$1 AND event.id=$2 AND event.churchtools_responsible_contact_ids IS DISTINCT FROM roster.ids`,
  [departmentId, eventId, instanceUrl, sourceIds, sourceIds.map(id => syncedContacts?.get(id) ?? null)]);
}
