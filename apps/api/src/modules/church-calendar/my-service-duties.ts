export type CalendarDuty = { name: string; status: "accepted" | "declined" | "pending" };

// Correlated with the linked event, scoped to the signed-in department member.
export const myServiceDutiesSql = `(
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'name',trim(slot.item->>'name'),
    'status',COALESCE(response.status,slot.item->>'sourceResponseStatus','pending')
  ) ORDER BY slot.ordinal),'[]'::jsonb)
  FROM department_memberships viewer
  JOIN contacts person ON person.id=viewer.contact_id AND person.department_id=viewer.department_id AND person.archived_at IS NULL
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(event.positions)='array'
    THEN event.positions ELSE '[]'::jsonb END) WITH ORDINALITY slot(item,ordinal)
  LEFT JOIN event_position_responses response ON response.event_id=event.id
    AND response.position_index=slot.ordinal-1 AND response.contact_id=person.id
  WHERE viewer.department_id=event.department_id AND viewer.user_id=$3
    AND event.cancelled_at IS NULL AND lower(slot.item->>'contactId')=person.id::text
    AND NULLIF(trim(slot.item->>'name'),'') IS NOT NULL
)`;
