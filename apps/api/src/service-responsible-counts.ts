import type { PoolClient } from "pg";
import type { CreateServiceEvent } from "@smart-church/contracts";

// Only counts leave the query. A person listed by both sources counts once, as local.
export const archivedResponsiblesSql = `(
  SELECT json_build_object(
    'local', count(*) FILTER (WHERE assigned.local),
    'synced', count(*) FILTER (WHERE NOT assigned.local)
  )
  FROM (
    SELECT contact_id, bool_or(is_local) AS local
    FROM (
      SELECT unnest(array_prepend(service_events.responsible_contact_id,
        service_events.additional_responsible_contact_ids)) AS contact_id, true AS is_local
      UNION ALL
      SELECT unnest(service_events.churchtools_responsible_contact_ids), false
    ) sources GROUP BY contact_id
  ) assigned
  JOIN contacts person ON person.id=assigned.contact_id AND person.department_id=service_events.department_id
  WHERE person.archived_at IS NOT NULL
)`;

// Called with the affected events locked. Never accept a confirmation from a different gathering.
export async function confirmedResponsibleChanges(client: Pick<PoolClient, "query">, departmentId: string,
  eventIds: string[], change: Pick<CreateServiceEvent, "localResponsibleContactIds" | "responsibleContactId" | "confirmedArchivedRemovals">) {
  if (change.localResponsibleContactIds === undefined && change.responsibleContactId === undefined) return true;
  const { rows } = await client.query<{ id: string; count: number }>(`
    SELECT service_events.id, count(DISTINCT person.id)::int AS count
    FROM service_events
    JOIN contacts person ON person.department_id=service_events.department_id AND person.archived_at IS NOT NULL
      AND person.id=ANY(CASE WHEN $3::boolean THEN array_prepend(service_events.responsible_contact_id,
        service_events.additional_responsible_contact_ids) ELSE ARRAY[service_events.responsible_contact_id] END)
    WHERE service_events.department_id=$1 AND service_events.id=ANY($2::uuid[])
    GROUP BY service_events.id`, [departmentId, eventIds, change.localResponsibleContactIds !== undefined]);
  const confirmed = change.confirmedArchivedRemovals ?? [];
  const counts = new Map(confirmed.map(item => [item.eventId.toLowerCase(), item.count]));
  return confirmed.length === rows.length && rows.every(row => counts.get(row.id) === row.count);
}
