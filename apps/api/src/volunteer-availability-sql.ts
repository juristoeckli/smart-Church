// A service ending exactly at midnight occupies only its starting date.
export function lastDutyDate(alias: "event" | "bounds" | "e") {
  const [allDay, start, end] = alias !== "bounds"
    ? [`${alias}.is_all_day`, `${alias}.start_time`, `${alias}.end_time`]
    : ["bounds.all_day", "bounds.event_start", "bounds.event_end"];
  return `(${alias}.event_date + CASE WHEN NOT ${allDay} AND ${end}<${start} AND ${end}>TIME '00:00' THEN 1 ELSE 0 END)`;
}

export function unavailableSql(contact: "person.id", start: "$5" | "$7" | "$8" | "bounds.starts", end: "$6" | "$8" | "$9" | "bounds.ends", useReasonedAbsences: boolean) {
  const reasoned = useReasonedAbsences ? `
    OR EXISTS (SELECT 1 FROM event_person_absences personal
      WHERE personal.department_id=$1 AND personal.contact_id=${contact} AND personal.status='active'
        AND bounds.event_date <= personal.ends_on AND ${lastDutyDate("bounds")} >= personal.starts_on)` : "";
  return `(EXISTS (
    SELECT 1 FROM event_volunteer_absences absence
     WHERE absence.department_id=$1 AND absence.contact_id=${contact}
       AND ((absence.starts_at IS NULL AND bounds.event_date <= absence.ends_on AND ${lastDutyDate("bounds")} >= absence.starts_on)
         OR (absence.starts_at IS NOT NULL AND ${start}::timestamptz IS NOT NULL AND absence.ends_at>${start}
         AND (CASE WHEN ${end}::timestamptz IS NULL THEN absence.starts_at<=${start} ELSE absence.starts_at<${end} END)))
  ) ${reasoned})`;
}

// Service times are local to one site. An open-ended duty is a point in time,
// while a finish earlier than the start belongs to the next calendar day.
function dutyWindow(date: string, allDay: string, start: string, end: string) {
  return `CASE WHEN ${allDay} THEN tsrange(${date}::timestamp, (${date}+1)::timestamp, '[)')
    WHEN ${start} IS NULL THEN 'empty'::tsrange
    WHEN ${end} IS NULL OR ${end}=${start} THEN tsrange(${date}+${start}, ${date}+${start}, '[]')
    ELSE tsrange(${date}+${start}, (${date} + (${end}<${start})::int) + ${end}, '[)') END`;
}

export const overlappingDuty = `(duty.event_date BETWEEN bounds.event_date-1 AND bounds.event_date+1
  AND (${dutyWindow("duty.event_date", "duty.is_all_day", "duty.start_time", "duty.end_time")})
   && (${dutyWindow("bounds.event_date", "bounds.all_day", "bounds.event_start", "bounds.event_end")}))`;
