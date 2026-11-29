import type { Pool, PoolClient } from "pg";
import type { UserLanguage } from "@smart-church/contracts";

const confirmedAssignments = `
  SELECT event.id,event.department_id,member.user_id,event.title,event.event_date::text AS date,
    CASE WHEN event.is_all_day THEN NULL ELSE to_char(event.start_time,'HH24:MI') END AS time,
    NULLIF(event.room,'') AS room,
    string_agg(DISTINCT btrim(position.item->>'name'),', ' ORDER BY btrim(position.item->>'name')) AS roles
  FROM service_events event
  JOIN departments department ON department.id=event.department_id
  LEFT JOIN pg_timezone_names zone ON zone.name=department.time_zone
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(event.positions)='array' THEN event.positions ELSE '[]'::jsonb END)
    WITH ORDINALITY position(item,ordinal)
  JOIN service_staffing_roles role ON role.department_id=event.department_id AND role.id::text=lower(position.item->>'staffingRoleId')
    AND role.duty_reminder_email_enabled
  JOIN contacts person ON person.department_id=event.department_id AND person.id::text=lower(position.item->>'contactId')
    AND person.archived_at IS NULL
  JOIN department_memberships member ON member.department_id=event.department_id AND member.contact_id=person.id
  JOIN app_users account ON account.id=member.user_id AND account.is_enabled AND NOT account.must_change_password AND NOT account.is_service_user
    AND NULLIF(btrim(account.email),'') IS NOT NULL
  JOIN module_notification_preferences preference ON preference.department_id=event.department_id AND preference.user_id=member.user_id
    AND preference.confirmed_duty_reminders_enabled AND preference.email_notifications_enabled
  LEFT JOIN event_position_responses response ON response.event_id=event.id AND response.position_index=position.ordinal-1 AND response.contact_id=person.id
  WHERE event.cancelled_at IS NULL AND NULLIF(btrim(position.item->>'name'),'') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM module_notification_email_suppressions WHERE email=lower(btrim(account.email)))
    AND COALESCE(response.status,position.item->>'sourceResponseStatus')='accepted'
    AND (event.event_date+event.start_time) AT TIME ZONE COALESCE(zone.name,'UTC') > now()
    AND (event.event_date+event.start_time) AT TIME ZONE COALESCE(zone.name,'UTC') <= now()+interval '24 hours'`;
const groupAssignments = "GROUP BY event.id,member.user_id";

export async function queueConfirmedDutyReminders(pool: Pick<Pool, "query">, departmentIds: string[]) {
  await pool.query(`
    INSERT INTO module_notifications(id,department_id,recipient_user_id,kind,title,body,event_id,in_app_enabled)
    SELECT gen_random_uuid(),duty.department_id,duty.user_id,'confirmed_duty_reminder',
      left('Confirmed duty reminder: ' || duty.title,120),
      left(duty.roles || ' · ' || duty.date || COALESCE(' · ' || duty.time,'') || ' · ' || duty.title,2000),
      duty.id,false
    FROM (${confirmedAssignments} AND event.department_id=ANY($1::uuid[])
          AND event.event_date BETWEEN CURRENT_DATE-1 AND CURRENT_DATE+2 ${groupAssignments}) duty
    ON CONFLICT DO NOTHING`, [departmentIds],
  );
}

type ConfirmedDuty = { title: string; date: string; time: string | null; room: string | null; roles: string };
const copy: Record<UserLanguage, { reminder: string; allDay: string; action: string }> = {
  en: { reminder: "Confirmed duty reminder", allDay: "All day", action: "Open event" },
  de: { reminder: "Erinnerung an deinen bestätigten Dienst", allDay: "Ganztägig", action: "Veranstaltung öffnen" },
  fr: { reminder: "Rappel de service confirmé", allDay: "Toute la journée", action: "Ouvrir l’événement" },
  it: { reminder: "Promemoria del servizio confermato", allDay: "Tutto il giorno", action: "Apri evento" },
};

export async function loadConfirmedDutyReminder(client: Pick<PoolClient, "query">, departmentId: string, eventId: string, userId: string, language: UserLanguage) {
  const lock = await client.query("SELECT id FROM service_events WHERE department_id=$1 AND id=$2 FOR SHARE", [departmentId,eventId]);
  if (!lock.rowCount) return null;
  const { rows: [duty] } = await client.query<ConfirmedDuty>(
    `${confirmedAssignments} AND event.department_id=$1 AND event.id=$2 AND member.user_id=$3 ${groupAssignments}`,
    [departmentId,eventId,userId],
  );
  if (!duty) return null;
  const labels = Object.hasOwn(copy, language) ? copy[language] : copy.en;
  return { title: `${labels.reminder} · ${duty.title}`.slice(0, 120),
    body: [duty.title, [duty.date, duty.time ?? labels.allDay, duty.room].filter(Boolean).join(" · "), duty.roles].join("\n").slice(0, 2000),
    action: labels.action };
}
