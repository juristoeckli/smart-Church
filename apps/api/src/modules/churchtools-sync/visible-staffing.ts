// Callers supply fixed SQL expressions and bind the two ChurchTools placeholder labels.
export function identifiableAssignmentSql(slot: "position.value" | "position.item", hidden: "$3" | "$6", unresolved: "$4" | "$7") {
  return `${slot}->>'churchToolsStaffingConcealed' IS DISTINCT FROM 'true'
   AND ${slot}->>'churchToolsUnresolvedAssignee' IS DISTINCT FROM 'true'
   AND NOT EXISTS (
     SELECT 1 FROM (VALUES (${slot}->>'sourceAssigneeName'), (${slot}->>'sourcePastorName'),
       (${slot}->>'assigneeName')) labels(name)
     WHERE trim(labels.name) IN (${hidden}::text,${unresolved}::text)
   )`;
}
