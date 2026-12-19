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
