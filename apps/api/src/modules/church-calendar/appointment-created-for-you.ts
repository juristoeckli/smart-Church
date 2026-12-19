import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { cleanLocalDateTime, type Recurrence } from "../../calendar-occurrences.js";
import { isServerModuleEnabled } from "../module-sdk.js";
import { countedCalendarOccurrenceStarts } from "./counted-occurrences.js";

type AppointmentOccurrenceInput = {
  startsAt: string;
  recurrence?: Recurrence | null;
  excludedStarts: readonly string[];
  extraDates: readonly { startsAt: string }[];
};

export function firstAssignedAppointmentOccurrence({ startsAt, recurrence, excludedStarts, extraDates }: AppointmentOccurrenceInput) {
  const start = cleanLocalDateTime(startsAt);
  if (!start || !recurrence) return start;
  const excluded = new Set(excludedStarts);
  const count = Math.min(recurrence.count ?? Infinity, excluded.size + 1);
  const regular = countedCalendarOccurrenceStarts({ starts_at: start, recurrence: { ...recurrence, count } }, "9999-12-31T23:59:59")
    .find(candidate => !excluded.has(candidate));
  const extra = extraDates[0]?.startsAt;
  return regular && (!extra || regular < extra) ? regular : extra ?? null;
}

export async function queueAppointmentCreatedForYou(client: PoolClient, input: {
  departmentId: string; appointmentId: string; originalStartAt: string; actorId: string;
}) {
  if (!isServerModuleEnabled("notifications")) return false;
  const { departmentId, appointmentId, originalStartAt, actorId } = input;
  const { rows: [storage] } = await client.query<{ ready: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('public.module_notifications')
        AND conname='module_notifications_calendar_created_for_you_context' AND convalidated) AS ready`,
  );
  if (!storage?.ready) return false;
  const queued = await client.query(
    `INSERT INTO module_notifications(id,department_id,recipient_user_id,sender_user_id,kind,title,body,
                                     in_app_enabled,email_enabled,calendar_change_context)
     SELECT $4,appointment.department_id,recipient.id,$3,'calendar_appointment_created_for_you',
            'Calendar appointment created for you','An appointment was created on your behalf. Open Calendar to see it.',
            false,true,$5::jsonb
       FROM church_calendar_appointments appointment
       JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id AND calendar.department_id=appointment.department_id
       JOIN departments site ON site.id=appointment.department_id
       JOIN contacts person ON person.id=appointment.responsible_contact_id AND person.department_id=site.id AND person.archived_at IS NULL
       JOIN department_memberships membership ON membership.department_id=site.id AND membership.contact_id=person.id
       JOIN app_users recipient ON recipient.id=membership.user_id AND recipient.is_enabled AND NOT recipient.is_service_user
         AND NOT (recipient.must_change_password AND recipient.can_change_password)
       JOIN module_notification_preferences preference ON preference.department_id=site.id AND preference.user_id=recipient.id
         AND preference.email_notifications_enabled
      WHERE appointment.id=$1 AND appointment.department_id=$2 AND appointment.archived_at IS NULL
        AND recipient.id<>$3 AND btrim(recipient.email)<>''
        AND church_calendar_can_receive_email(site.id,calendar.id,recipient.id)
        AND NOT EXISTS (SELECT 1 FROM module_notification_email_suppressions suppressed
                         WHERE suppressed.email=lower(btrim(recipient.email)))
      FOR SHARE OF calendar,site,person,membership,recipient,preference`,
    [appointmentId, departmentId, actorId, randomUUID(), JSON.stringify({ appointmentId, originalStartAt })],
  );
  return Boolean(queued.rowCount);
}
