import type { PoolClient } from "pg";

// This predicate uses the module_notifications alias "notification".
export const ordinaryServiceDutyNotice = "(notification.kind='service_request' AND notification.event_id IS NOT NULL AND notification.related_swap_id IS NULL)";

export const dutyNoticeTextSql = `left('Please respond: ' || e.title,120) AS title,
  left('You are assigned to ' || string_agg(DISTINCT p.position->>'name', ', ' ORDER BY p.position->>'name') ||
    ' for ' || to_char(e.event_date,'FMDay, FMDD FMMonth') || ' at ' || to_char(e.start_time,'HH24:MI') ||
    CASE WHEN COALESCE(e.room,'')<>'' THEN ' in ' || e.room ELSE '' END ||
    '. Open Services & events to accept or decline.',2000) AS body`;

export function currentServiceDutyNoticeSql(departmentSql: string, eventSql: string, recipientSql: string) {
  return `SELECT ${dutyNoticeTextSql}
    FROM service_events e JOIN departments d ON d.id=e.department_id
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.positions)='array' THEN e.positions ELSE '[]'::jsonb END)
      WITH ORDINALITY p(position,ordinal)
    JOIN event_position_responses response ON response.event_id=e.id AND response.position_index=p.ordinal-1
      AND response.status='pending' AND response.contact_id::text=lower(p.position->>'contactId')
    JOIN department_memberships member ON member.contact_id=response.contact_id AND member.department_id=e.department_id
    JOIN contacts person ON person.id=member.contact_id AND person.department_id=member.department_id AND person.archived_at IS NULL
    WHERE e.department_id=${departmentSql} AND e.id=${eventSql} AND member.user_id=${recipientSql}
      AND e.cancelled_at IS NULL AND ((e.event_date+e.start_time) AT TIME ZONE d.time_zone)>now()
      AND NULLIF(trim(p.position->>'name'),'') IS NOT NULL
    GROUP BY e.id,e.title,e.event_date,e.start_time,e.room`;
}

export async function loadCurrentServiceDutyNotice(
  client: Pick<PoolClient, "query">, departmentId: string, eventId: string, recipientId: string,
) {
  // Serialize against staffing changes, then read a fresh roster after waiting for the active writer.
  const event = await client.query("SELECT id FROM service_events WHERE department_id=$1 AND id=$2 FOR SHARE", [departmentId, eventId]);
  if (!event.rowCount) return null;
  const { rows: [notice] } = await client.query<{ title: string; body: string }>(
    currentServiceDutyNoticeSql("$1", "$2", "$3"), [departmentId, eventId, recipientId]);
  return notice ?? null;
}
