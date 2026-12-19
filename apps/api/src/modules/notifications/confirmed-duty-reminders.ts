import type { Pool, PoolClient } from "pg";
import type { UserLanguage } from "@smart-church/contracts";

export const defaultConfirmedDutyReminderHours = 24;
export const maxConfirmedDutyReminderHours = 168;
export const confirmedDutyReminderSettingsTableSql = `
  CREATE TABLE IF NOT EXISTS module_notification_confirmed_duty_settings (
    department_id uuid PRIMARY KEY REFERENCES departments(id) ON DELETE CASCADE,
    lead_hours integer NOT NULL CHECK (lead_hours BETWEEN 1 AND ${maxConfirmedDutyReminderHours})
  )`;
const maxCalendarDays = Math.ceil(maxConfirmedDutyReminderHours / 24) + 2;

type Database = Pick<Pool, "query">;

export function validConfirmedDutyReminderLead(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= maxConfirmedDutyReminderHours;
}

export async function readConfirmedDutyReminderLead(db: Database, departmentId: string) {
  const { rows: [row] } = await db.query<{ lead_hours: number }>(
    "SELECT lead_hours FROM module_notification_confirmed_duty_settings WHERE department_id=$1", [departmentId],
  );
  return row?.lead_hours ?? defaultConfirmedDutyReminderHours;
}

export async function lockConfirmedDutyReminderSettings(client: Pick<PoolClient, "query">, departmentId: string, write = false) {
  const lock = write ? "pg_advisory_xact_lock" : "pg_advisory_xact_lock_shared";
  await client.query(`SELECT ${lock}(hashtextextended('confirmed-duty-reminder:' || $1::uuid::text,0))`, [departmentId]);
}

export async function writeConfirmedDutyReminderLead(db: Database, departmentId: string, leadHours: number) {
  if (leadHours === defaultConfirmedDutyReminderHours) {
    await db.query("DELETE FROM module_notification_confirmed_duty_settings WHERE department_id=$1", [departmentId]);
  } else {
    await db.query(`INSERT INTO module_notification_confirmed_duty_settings(department_id,lead_hours) VALUES($1,$2)
      ON CONFLICT(department_id) DO UPDATE SET lead_hours=EXCLUDED.lead_hours`, [departmentId, leadHours]);
  }
}

const confirmedAssignments = (responseSlots = false) => `
  SELECT event.id,event.department_id,member.user_id,event.title,event.event_date::text AS date,
    CASE WHEN event.is_all_day THEN NULL ELSE to_char(event.start_time,'HH24:MI') END AS time,
    NULLIF(event.room,'') AS room,
    string_agg(DISTINCT btrim(position.item->>'name'),', ' ORDER BY btrim(position.item->>'name')) AS roles
    ${responseSlots ? `,COALESCE(jsonb_agg(jsonb_build_object('positionIndex',response.position_index,'contactId',response.contact_id)
      ORDER BY response.position_index) FILTER (WHERE event.source_system IS NULL AND response.status='accepted'
        AND position.item->'churchToolsManaged' IS DISTINCT FROM 'true'::jsonb
        AND NULLIF(position.item->>'churchToolsAgendaGroup','') IS NULL
        AND NULLIF(position.item->>'sourceAssigneeName','') IS NULL
        AND NULLIF(position.item->>'sourcePastorName','') IS NULL
        AND NULLIF(position.item->>'sourceResponseStatus','') IS NULL),'[]'::jsonb) AS response_slots` : ""}
  FROM service_events event
  JOIN departments department ON department.id=event.department_id
  LEFT JOIN module_notification_confirmed_duty_settings settings ON settings.department_id=event.department_id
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
    AND (event.event_date+event.start_time) AT TIME ZONE COALESCE(zone.name,'UTC') > statement_timestamp()
    AND (event.event_date+event.start_time) AT TIME ZONE COALESCE(zone.name,'UTC')
      <= statement_timestamp()+make_interval(hours => COALESCE(settings.lead_hours,${defaultConfirmedDutyReminderHours}))`;
const groupAssignments = "GROUP BY event.id,member.user_id";

export async function queueConfirmedDutyReminders(pool: Pick<Pool, "query">, departmentIds: string[]) {
  await pool.query(`
    INSERT INTO module_notifications(id,department_id,recipient_user_id,kind,title,body,event_id,in_app_enabled)
    SELECT gen_random_uuid(),duty.department_id,duty.user_id,'confirmed_duty_reminder',
      left('Confirmed duty reminder: ' || duty.title,120),
      left(duty.roles || ' · ' || duty.date || COALESCE(' · ' || duty.time,'') || ' · ' || duty.title,2000),
      duty.id,false
    FROM (${confirmedAssignments()} AND event.department_id=ANY($1::uuid[])
          AND event.event_date BETWEEN CURRENT_DATE-2 AND CURRENT_DATE+${maxCalendarDays} ${groupAssignments}) duty
    ON CONFLICT DO NOTHING`, [departmentIds],
  );
}

type ConfirmedResponseSlot = { positionIndex: number; contactId: string };
type ConfirmedDuty = { title: string; date: string; time: string | null; room: string | null; roles: string; response_slots: ConfirmedResponseSlot[] };
const copy: Record<UserLanguage, { reminder: string; allDay: string; action: string }> = {
  en: { reminder: "Confirmed duty reminder", allDay: "All day", action: "Open event" },
  de: { reminder: "Erinnerung an deinen bestätigten Dienst", allDay: "Ganztägig", action: "Veranstaltung öffnen" },
  fr: { reminder: "Rappel de service confirmé", allDay: "Toute la journée", action: "Ouvrir l’événement" },
  it: { reminder: "Promemoria del servizio confermato", allDay: "Tutto il giorno", action: "Apri evento" },
};

export async function loadConfirmedDutyReminder(client: Pick<PoolClient, "query">, departmentId: string, eventId: string, userId: string, language: UserLanguage) {
  await lockConfirmedDutyReminderSettings(client, departmentId);
  const lock = await client.query("SELECT id FROM service_events WHERE department_id=$1 AND id=$2 FOR SHARE", [departmentId,eventId]);
  if (!lock.rowCount) return null;
  const { rows: [duty] } = await client.query<ConfirmedDuty>(
    `${confirmedAssignments(true)} AND event.department_id=$1 AND event.id=$2 AND member.user_id=$3 ${groupAssignments}`,
    [departmentId,eventId,userId],
  );
  if (!duty) return null;
  const labels = Object.hasOwn(copy, language) ? copy[language] : copy.en;
  return { title: `${labels.reminder} · ${duty.title}`.slice(0, 120),
    body: [duty.title, [duty.date, duty.time ?? labels.allDay, duty.room].filter(Boolean).join(" · "), duty.roles].join("\n").slice(0, 2000),
    action: labels.action, responseSlots: duty.response_slots };
}

export async function recordConfirmedDutyReminderSent(client: Pick<PoolClient, "query">, delivery: {
  notificationId: string; recipientEmail: string; providerMessageId: string; attempts: number;
  departmentId: string; eventId: string; responseSlots: ConfirmedResponseSlot[];
}) {
  await client.query(`
    WITH accepted_delivery AS (
      UPDATE module_notification_email_deliveries SET recipient_email=$2,provider_email_id=$3,status='sent',
        attempt_count=$4,sent_at=statement_timestamp(),last_error=NULL,updated_at=statement_timestamp()
      WHERE notification_id=$1 RETURNING sent_at
    )
    UPDATE event_position_responses AS response
      SET last_confirmed_reminder_email_sent_at=GREATEST(response.last_confirmed_reminder_email_sent_at,sent.sent_at)
    FROM accepted_delivery AS sent,
      jsonb_to_recordset($7::jsonb) AS covered("positionIndex" integer,"contactId" uuid)
    WHERE response.event_id=$6 AND response.position_index=covered."positionIndex" AND response.contact_id=covered."contactId"
      AND response.status='accepted' AND EXISTS (SELECT 1 FROM service_events event WHERE event.id=$6 AND event.department_id=$5)`,
  [delivery.notificationId, delivery.recipientEmail, delivery.providerMessageId, delivery.attempts,
    delivery.departmentId, delivery.eventId, JSON.stringify(delivery.responseSlots)]);
}
