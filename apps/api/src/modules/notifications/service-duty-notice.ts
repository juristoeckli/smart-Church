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
const emailEnabledRole = "COALESCE(duty_role.send_service_request_emails,true)";

function noticeTextSql(emailOnly: boolean) {
  return `left('Please respond: ' || e.title,120) AS title,
  concat_ws(E'\\n\\n', left('You are assigned to ' ||
    string_agg(DISTINCT p.position->>'name', ', ' ORDER BY p.position->>'name')${emailOnly ? ` FILTER (WHERE ${emailEnabledRole})` : ""} ||
    ' for ' || to_char(e.event_date,'FMDay, FMDD FMMonth') || ' at ' || to_char(e.start_time,'HH24:MI') ||
    CASE WHEN COALESCE(e.room,'')<>'' THEN ' in ' || e.room ELSE '' END,1100) ||
    '. Open Services & events to accept or decline.',
    left(string_agg(DISTINCT ${descriptionLine}, E'\\n' ORDER BY ${descriptionLine})
      FILTER (WHERE duty_role.description<>''${emailOnly ? ` AND ${emailEnabledRole}` : ""}),800)) AS body`;
}

export const dutyNoticeTextSql = noticeTextSql(false);

type NoticeAudience = "in-app" | "initial-email" | "unanswered-reminder";

export function currentServiceDutyNoticeSql(departmentSql: string, eventSql: string, recipientSql: string, audience: NoticeAudience = "in-app") {
  const emailOnly = audience !== "in-app";
  return `SELECT ${noticeTextSql(emailOnly)},e.source_system IS NULL AS action_available
    ,array_agg(p.ordinal::integer ORDER BY p.ordinal) FILTER (
      WHERE p.ordinal BETWEEN 1 AND 40 AND COALESCE(p.position->>'churchToolsManaged','false')='false'
        ${emailOnly ? ` AND ${emailEnabledRole}` : ""}) AS duty_numbers
    ${emailOnly ? ",max(response.updated_at) AS assigned_at" : ""}
    ${audience === "unanswered-reminder" ? `,jsonb_agg(jsonb_build_object(
      'positionIndex',response.position_index,'contactId',response.contact_id,'updatedAt',response.updated_at)
      ORDER BY response.position_index) FILTER (WHERE ${emailEnabledRole}) AS response_slots` : ""}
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
      ${audience === "unanswered-reminder" ? `AND p.position->'churchToolsManaged' IS DISTINCT FROM 'true'::jsonb
        AND p.position->>'churchToolsAgendaGroup' IS NULL
        AND NULLIF(p.position->>'sourceAssigneeName','') IS NULL AND NULLIF(p.position->>'sourcePastorName','') IS NULL
        AND NULLIF(p.position->>'sourceResponseStatus','') IS NULL` : ""}
    GROUP BY e.id,e.title,e.event_date,e.start_time,e.room
    ${emailOnly ? `HAVING bool_or(${emailEnabledRole})` : ""}`;
}

export async function lockServiceDutyEmailRoles(client: Pick<PoolClient, "query">, departmentId: string, eventId: string) {
  await client.query(`SELECT role.id FROM service_staffing_roles role
    JOIN service_events event ON event.id=$2 AND event.department_id=role.department_id
    WHERE role.department_id=$1 AND EXISTS (
      SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(event.positions)='array'
        THEN event.positions ELSE '[]'::jsonb END) slot(item)
      WHERE lower(slot.item->>'staffingRoleId')=role.id::text
    ) ORDER BY role.id FOR SHARE OF role`, [departmentId, eventId]);
}

export async function loadCurrentServiceDutyNotice(
  client: Pick<PoolClient, "query">, departmentId: string, eventId: string, recipientId: string, notificationId?: string,
) {
  // Serialize against staffing changes, then read a fresh roster after waiting for the active writer.
  const event = await client.query("SELECT id FROM service_events WHERE department_id=$1 AND id=$2 FOR SHARE", [departmentId, eventId]);
  if (!event.rowCount) return null;
  await lockServiceDutyEmailRoles(client, departmentId, eventId);
  const { rows: [notice] } = await client.query<{ title: string; body: string; action_available: boolean; duty_numbers: number[] | null }>(
    `SELECT duty.title,duty.body,duty.action_available,duty.duty_numbers FROM (${currentServiceDutyNoticeSql("$1", "$2", "$3", "initial-email")}) duty
      WHERE $4::uuid IS NULL OR EXISTS (
        SELECT 1 FROM module_notifications notification
        WHERE notification.id=$4 AND notification.department_id=$1 AND (${serviceDutyNoticeEventId})=$2
          AND notification.recipient_user_id=$3 AND ${ordinaryServiceDutyNotice} AND ${latestServiceDutyNotice}
          AND (notification.duty_request_assigned_at IS NULL OR duty.assigned_at<=notification.duty_request_assigned_at)
      )`, [departmentId, eventId, recipientId, notificationId ?? null]);
  return notice ?? null;
}
