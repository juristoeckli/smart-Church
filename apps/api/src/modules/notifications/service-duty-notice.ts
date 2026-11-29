import type { PoolClient } from "pg";

// These expressions use the module_notifications alias "notification".
export const serviceDutyNoticeEventId = "CASE WHEN notification.duty_request_assigned_at IS NOT NULL THEN notification.related_event_id ELSE notification.event_id END";
export const ordinaryServiceDutyNotice = `(notification.kind='service_request' AND notification.related_swap_id IS NULL
  AND (${serviceDutyNoticeEventId}) IS NOT NULL)`;

export const latestServiceDutyNotice = `NOT EXISTS (
  SELECT 1 FROM module_notifications existing
  WHERE existing.department_id=notification.department_id AND existing.recipient_user_id=notification.recipient_user_id
    AND existing.kind='service_request' AND existing.related_swap_id IS NULL
    AND (existing.event_id=(${serviceDutyNoticeEventId})
      OR (existing.duty_request_assigned_at IS NOT NULL AND existing.related_event_id=(${serviceDutyNoticeEventId})))
    AND (COALESCE(existing.duty_request_assigned_at,existing.created_at),existing.id)
      > (COALESCE(notification.duty_request_assigned_at,notification.created_at),notification.id)
)`;

export const serviceDutyRoleDetailsJoinSql = `LEFT JOIN service_staffing_roles duty_role
  ON duty_role.department_id=e.department_id AND duty_role.id::text=lower(p.position->>'staffingRoleId')`;
const descriptionLine = "(p.position->>'name') || ' — ' || duty_role.description";

export const dutyNoticeTextSql = `left('Please respond: ' || e.title,120) AS title,
  concat_ws(E'\\n\\n', left('You are assigned to ' ||
    string_agg(DISTINCT p.position->>'name', ', ' ORDER BY p.position->>'name') ||
    ' for ' || to_char(e.event_date,'FMDay, FMDD FMMonth') || ' at ' || to_char(e.start_time,'HH24:MI') ||
    CASE WHEN COALESCE(e.room,'')<>'' THEN ' in ' || e.room ELSE '' END,1100) ||
    '. Open Services & events to accept or decline.',
    left(string_agg(DISTINCT ${descriptionLine}, E'\\n' ORDER BY ${descriptionLine})
      FILTER (WHERE duty_role.description<>''),800)) AS body`;

export function currentServiceDutyNoticeSql(departmentSql: string, eventSql: string, recipientSql: string, nativePendingOnly = false) {
  return `SELECT ${dutyNoticeTextSql},e.source_system IS NULL AS action_available
    ${nativePendingOnly ? ",max(response.updated_at) AS assigned_at" : ""}
    FROM service_events e JOIN departments d ON d.id=e.department_id
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.positions)='array' THEN e.positions ELSE '[]'::jsonb END)
      WITH ORDINALITY p(position,ordinal)
    ${serviceDutyRoleDetailsJoinSql}
    JOIN event_position_responses response ON response.event_id=e.id AND response.position_index=p.ordinal-1
      AND response.status='pending' AND response.contact_id::text=lower(p.position->>'contactId')
    JOIN department_memberships member ON member.contact_id=response.contact_id AND member.department_id=e.department_id
    JOIN contacts person ON person.id=member.contact_id AND person.department_id=member.department_id AND person.archived_at IS NULL
    WHERE e.department_id=${departmentSql} AND e.id=${eventSql} AND member.user_id=${recipientSql}
      AND e.cancelled_at IS NULL AND ((e.event_date+e.start_time) AT TIME ZONE d.time_zone)>now()
      AND NULLIF(trim(p.position->>'name'),'') IS NOT NULL
      ${nativePendingOnly ? `AND p.position->'churchToolsManaged' IS DISTINCT FROM 'true'::jsonb
        AND p.position->>'churchToolsAgendaGroup' IS NULL
        AND NULLIF(p.position->>'sourceAssigneeName','') IS NULL AND NULLIF(p.position->>'sourcePastorName','') IS NULL
        AND NULLIF(p.position->>'sourceResponseStatus','') IS NULL` : ""}
    GROUP BY e.id,e.title,e.event_date,e.start_time,e.room`;
}

export async function loadCurrentServiceDutyNotice(
  client: Pick<PoolClient, "query">, departmentId: string, eventId: string, recipientId: string, notificationId?: string,
) {
  // Serialize against staffing changes, then read a fresh roster after waiting for the active writer.
  const event = await client.query("SELECT id FROM service_events WHERE department_id=$1 AND id=$2 FOR SHARE", [departmentId, eventId]);
  if (!event.rowCount) return null;
  if (notificationId) {
    const current = await client.query(`SELECT 1 FROM module_notifications notification
      WHERE notification.id=$4 AND notification.department_id=$1 AND (${serviceDutyNoticeEventId})=$2
        AND notification.recipient_user_id=$3 AND ${ordinaryServiceDutyNotice} AND ${latestServiceDutyNotice}`,
    [departmentId, eventId, recipientId, notificationId]);
    if (!current.rowCount) return null;
  }
  const { rows: [notice] } = await client.query<{ title: string; body: string; action_available: boolean }>(
    currentServiceDutyNoticeSql("$1", "$2", "$3"), [departmentId, eventId, recipientId]);
  return notice ?? null;
}
