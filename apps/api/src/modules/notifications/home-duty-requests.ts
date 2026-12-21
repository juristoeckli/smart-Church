import type { Pool } from "pg";
import { dutySwapPositionPolicySql } from "../../duty-swap-policy.js";

type Assignment = { eventId: string; title: string; date: string; time: string; positionIndex: number; positionName: string; category: string | null; canDecline: boolean; canCommentOnConfirmation?: boolean };
type Swap = { id: string; eventId: string; title: string; date: string; time: string; requesterName: string; sourceEventId: string; sourceTime: string; sourceTitle: string; sourceDate: string; fromPositionName: string; toPositionName: string; canAccept: boolean };

const myUpcomingEvents = `SELECT event.*, person.id AS my_contact_id
  FROM department_memberships member
  JOIN contacts person ON person.id=member.contact_id AND person.department_id=member.department_id AND person.archived_at IS NULL
  JOIN service_events event ON event.department_id=member.department_id
 WHERE member.department_id=$1 AND member.user_id=$2 AND event.cancelled_at IS NULL
   AND event.source_system IS NULL AND event.event_date >= (now() AT TIME ZONE 'UTC')::date`;

export async function getHomeDutyRequests(pool: Pick<Pool, "query">, departmentId: string, userId: string, allowPrivateComments = false, page = 1) {
  const size = 20;
  const { rows } = await pool.query<{ item: Assignment | Swap }>(
    `WITH assignments AS (
       SELECT event.id AS "eventId", event.title, to_char(event.event_date,'YYYY-MM-DD') AS date, to_char(event.start_time,'HH24:MI') AS time,
              (position.number - 1)::integer AS "positionIndex", position.item->>'name' AS "positionName", position.item->>'category' AS category,
              COALESCE(role.self_decline_allowed,true) AS "canDecline",
              ($3::boolean AND role.archived_at IS NULL AND COALESCE(role.allow_comment_on_confirmation,false)
                AND COALESCE(position.item->>'churchToolsManaged','false')='false'
                AND COALESCE(position.item->>'churchToolsAgendaGroup','')=''
                AND COALESCE(position.item->>'sourceAssigneeName','')=''
                AND COALESCE(position.item->>'sourcePastorName','')=''
                AND COALESCE(position.item->>'sourceResponseStatus','')='') AS "canCommentOnConfirmation"
         FROM (${myUpcomingEvents}) event
         CROSS JOIN LATERAL jsonb_array_elements(
           CASE WHEN jsonb_typeof(event.positions)='array' THEN event.positions ELSE '[]'::jsonb END
         ) WITH ORDINALITY position(item, number)
         LEFT JOIN service_staffing_roles role ON role.department_id=event.department_id AND role.id::text=lower(position.item->>'staffingRoleId')
         LEFT JOIN event_position_responses response ON response.event_id=event.id AND response.position_index=position.number - 1 AND response.contact_id=event.my_contact_id
        WHERE position.item->>'contactId'=event.my_contact_id::text
          AND COALESCE(position.item->>'churchToolsManaged','false')='false'
          AND COALESCE(response.status,position.item->>'sourceResponseStatus','pending')='pending'
     ), swaps AS (
       SELECT swap.id, event.id AS "eventId", event.title, to_char(event.event_date,'YYYY-MM-DD') AS date, to_char(event.start_time,'HH24:MI') AS time,
              concat_ws(' ', requester.first_name, requester.last_name) AS "requesterName",
              source_event.id AS "sourceEventId", to_char(source_event.start_time,'HH24:MI') AS "sourceTime",
              source_event.title AS "sourceTitle", to_char(source_event.event_date,'YYYY-MM-DD') AS "sourceDate",
              source_event.positions->swap.from_position_index->>'name' AS "fromPositionName",
              event.positions->swap.to_position_index->>'name' AS "toPositionName",
              (${dutySwapPositionPolicySql("source_event.positions->swap.from_position_index", "event.department_id")}
               AND ${dutySwapPositionPolicySql("event.positions->swap.to_position_index", "event.department_id")}) AS "canAccept"
         FROM (${myUpcomingEvents}) event
         JOIN event_position_swap_requests swap ON COALESCE(swap.target_event_id,swap.event_id)=event.id AND swap.target_contact_id=event.my_contact_id
         JOIN service_events source_event ON source_event.id=swap.event_id AND source_event.department_id=event.department_id
           AND source_event.cancelled_at IS NULL AND source_event.source_system IS NULL AND source_event.event_date >= (now() AT TIME ZONE 'UTC')::date
         JOIN contacts requester ON requester.id=swap.requester_contact_id AND requester.department_id=event.department_id AND requester.archived_at IS NULL
        WHERE swap.status='pending'
          AND source_event.positions->swap.from_position_index->>'contactId'=requester.id::text
          AND event.positions->swap.to_position_index->>'contactId'=event.my_contact_id::text
     )
     SELECT item FROM (
       SELECT date, time, "eventId", "positionIndex", NULL::text AS offer, to_jsonb(a) AS item FROM assignments a
       UNION ALL
       SELECT date, time, "eventId", NULL::integer, id::text, to_jsonb(s) FROM swaps s
     ) pending
     ORDER BY date, time, "eventId", "positionIndex" NULLS LAST, offer
     LIMIT $4 OFFSET $5`,
    [departmentId, userId, allowPrivateComments, size + 1, (page - 1) * size],
  );
  const assignments: Assignment[] = [];
  const swaps: Swap[] = [];
  for (const { item } of rows.slice(0, size)) {
    if ("id" in item) swaps.push(item);
    else assignments.push(item);
  }
  return { assignments, swaps, hasMore: rows.length > size };
}
