export function unavailableSql(contact: "person.id", start: "$5" | "$7" | "$8", end: "$6" | "$8" | "$9", useReasonedAbsences: boolean) {
  const reasoned = useReasonedAbsences ? `
    OR EXISTS (SELECT 1 FROM event_person_absences personal
      WHERE personal.department_id=$1 AND personal.contact_id=${contact} AND personal.status='active'
        AND bounds.event_date BETWEEN personal.starts_on AND personal.ends_on)` : "";
  return `(EXISTS (
    SELECT 1 FROM event_volunteer_absences absence
     WHERE absence.department_id=$1 AND absence.contact_id=${contact}
       AND ((absence.starts_at IS NULL AND bounds.event_date BETWEEN absence.starts_on AND absence.ends_on)
         OR (absence.starts_at IS NOT NULL AND ${start}::timestamptz IS NOT NULL AND absence.ends_at>${start}
         AND (CASE WHEN ${end}::timestamptz IS NULL THEN absence.starts_at<=${start} ELSE absence.starts_at<${end} END)))
  ) ${reasoned})`;
}
