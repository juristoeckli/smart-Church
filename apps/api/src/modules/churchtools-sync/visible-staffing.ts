import { concealedChurchToolsAssigneeLabel, unresolvedChurchToolsAssigneeLabel } from "./event-assignee.js";

export const staffingPrivacyLabels = [concealedChurchToolsAssigneeLabel, unresolvedChurchToolsAssigneeLabel] as const;

// Callers match response to the assigned contact using the event and response aliases.
export function dutyFeedStatusSql(slot: "slot.item" | "position.item" | "role_item.value" | "position.value") {
  return `COALESCE(response.status,NULLIF(${slot}->>'sourceResponseStatus',''),
    CASE WHEN event.source_system='churchtools' OR ${slot}->>'churchToolsManaged'='true'
      THEN 'assigned' ELSE 'pending' END)`;
}

export function identifiableAssignment(slot: unknown): boolean {
  if (!slot || typeof slot !== "object") return false;
  const item = slot as Record<string, unknown>;
  return String(item.churchToolsStaffingConcealed) !== "true"
    && String(item.churchToolsUnresolvedAssignee) !== "true"
    && ![item.sourceAssigneeName, item.sourcePastorName, item.assigneeName].some(
      name => typeof name === "string" && staffingPrivacyLabels.some(label => name.trim() === label));
}

// Callers supply fixed SQL expressions and bind the two ChurchTools placeholder labels.
export function identifiableAssignmentSql(slot: "position.value" | "position.item" | "slot.item" | "role_item.value",
  hidden: "$2" | "$4" | "$3" | "$6" | "$10" | "$15", unresolved: "$3" | "$5" | "$4" | "$7" | "$11" | "$16") {
  return `${slot}->>'churchToolsStaffingConcealed' IS DISTINCT FROM 'true'
   AND ${slot}->>'churchToolsUnresolvedAssignee' IS DISTINCT FROM 'true'
   AND NOT EXISTS (
     SELECT 1 FROM (VALUES (${slot}->>'sourceAssigneeName'), (${slot}->>'sourcePastorName'),
       (${slot}->>'assigneeName')) labels(name)
     WHERE trim(labels.name) IN (${hidden}::text,${unresolved}::text)
   )`;
}
