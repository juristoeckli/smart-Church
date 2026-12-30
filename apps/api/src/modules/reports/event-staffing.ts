import { concealedChurchToolsAssigneeLabel, unresolvedChurchToolsAssigneeLabel } from "../churchtools-sync/event-assignee.js";

export const dutyStates = ["cover", "unfilled", "requested", "confirmed", "declined", "assigned", "unresolved", "cancelled"];
export const staffingLabels = [concealedChurchToolsAssigneeLabel, unresolvedChurchToolsAssigneeLabel];

export const eventStaffingSql = `
  SELECT event.id AS "eventRef", event.event_date::text AS "eventDate", event.title AS "eventTitle",
    CASE WHEN event.is_all_day THEN 'All day' ELSE concat_ws(' - ',to_char(event.start_time,'HH24:MI'),to_char(event.end_time,'HH24:MI'))
      || CASE WHEN event.end_time < event.start_time THEN ' (+1 day)' ELSE '' END END AS time,
    event.location, event.room, event.cancelled_at IS NOT NULL AS cancelled,
    slot.num::int AS "roleNumber", trim(slot.value->>'category') AS category, slot.value->>'name' AS role,
    COALESCE(identity.name,'') AS person,
    duty.response
  FROM service_events event
  CROSS JOIN LATERAL jsonb_array_elements(event.positions) WITH ORDINALITY AS slot(value,num)
  LEFT JOIN contacts c ON c.id::text=lower(slot.value->>'contactId') AND c.department_id=event.department_id AND c.archived_at IS NULL
  LEFT JOIN event_position_responses r ON r.event_id=event.id AND r.position_index=slot.num-1 AND r.contact_id=c.id
  CROSS JOIN LATERAL (
    SELECT CASE
      WHEN slot.value->>'churchToolsStaffingConcealed'='true'
        OR $6::text IN (trim(slot.value->>'sourceAssigneeName'),trim(slot.value->>'sourcePastorName'),
          trim(slot.value->>'assigneeName'),trim(slot.value->>'guestAssigneeName')) THEN $6
      WHEN slot.value->>'churchToolsUnresolvedAssignee'='true'
        OR $7::text IN (trim(slot.value->>'sourceAssigneeName'),trim(slot.value->>'sourcePastorName'),
          trim(slot.value->>'assigneeName'),trim(slot.value->>'guestAssigneeName')) THEN $7::text
      ELSE COALESCE(NULLIF(trim(concat_ws(' ',c.first_name,c.last_name)),''),
        NULLIF(trim(slot.value->>'guestAssigneeName'),''),NULLIF(trim(slot.value->>'sourceAssigneeName'),''),
        NULLIF(trim(slot.value->>'sourcePastorName'),''),
        CASE WHEN NULLIF(slot.value->>'contactId','') IS NOT NULL THEN 'Assigned person unavailable' END)
      END AS name
  ) identity
  CROSS JOIN LATERAL (
    SELECT COALESCE(CASE WHEN identity.name NOT IN ($6,$7) THEN r.status END,
      NULLIF(slot.value->>'sourceResponseStatus','')) AS status
  ) reply
  CROSS JOIN LATERAL (
    SELECT CASE WHEN identity.name IS NULL THEN 'unfilled'
      WHEN reply.status='accepted' THEN 'confirmed'
      WHEN reply.status='declined' THEN 'declined'
      WHEN reply.status='pending' THEN 'requested'
      WHEN identity.name IN ($6,$7) OR event.source_system='churchtools'
        OR slot.value->>'churchToolsManaged'='true' THEN 'assigned'
      WHEN NULLIF(slot.value->>'contactId','') IS NOT NULL THEN 'requested'
      ELSE 'assigned' END AS response
  ) duty
  WHERE event.department_id=$1 AND ($2::date IS NULL OR event.event_date >= $2::date)
    AND ($3::date IS NULL OR event.event_date <= $3::date)
    AND ($9::text IS NULL OR lower(trim(slot.value->>'name'))=lower($9))
    AND ($4::text IS NULL OR lower(trim(slot.value->>'category'))=lower($4))
    AND ($5::text IS NULL OR (identity.name NOT IN ($6,$7,'Assigned person unavailable')
      AND strpos(lower(identity.name),lower($5))>0))
    AND ($8::text IS NULL OR CASE
      WHEN $8='cancelled' THEN event.cancelled_at IS NOT NULL
      WHEN event.cancelled_at IS NOT NULL THEN false
      WHEN $8='cover' THEN duty.response IN ('unfilled','declined')
      WHEN $8='unresolved' THEN identity.name=$7
      ELSE duty.response=$8 END)
  ORDER BY event.event_date DESC,event.start_time DESC,event.id,slot.num LIMIT 10001`;
