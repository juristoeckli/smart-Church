import type { UserLanguage } from "@smart-church/contracts";
import type { Pool } from "pg";
import type { EmailConnector, ModuleServerContext } from "../module-sdk.js";
import { eventStaffMailOrigin } from "./event-staff-mail.js";
import { renderNotificationEmail } from "./email-templates.js";
import { currentServiceDutyNoticeSql, latestServiceDutyNotice, lockServiceDutyEmailRoles } from "./service-duty-notice.js";

type Database = Pick<Pool, "query">;
type Candidate = {
  notification_id: string; department_id: string; event_id: string; recipient_user_id: string; assigned_at: string;
  email: string; language: UserLanguage; title: string; body: string; subject_template: string | null; body_template: string | null;
};
type RecheckedCandidate = Candidate & { duty_numbers: number[] | null; response_slots: { positionIndex: number; contactId: string; updatedAt: string }[] };
type Receipt = Pick<Candidate, "event_id" | "recipient_user_id" | "assigned_at"> & { state: "claimed" | "sent" | "uncertain" };
type ReminderSnapshot = { delayHours: number | null; receipts: Receipt[] };

export const maxDutyRequestReminderHours = 720;
const utcTimestamp = (column: string) => `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const assignmentTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

export async function readDutyRequestReminderDelay(db: Database, departmentId: string) {
  const { rows: [row] } = await db.query<{ delay_hours: number }>(
    "SELECT delay_hours FROM module_notification_duty_request_settings WHERE department_id=$1", [departmentId],
  );
  return row?.delay_hours ?? null;
}

export async function writeDutyRequestReminderDelay(db: Database, departmentId: string, delayHours: number | null) {
  if (delayHours === null) {
    await db.query("DELETE FROM module_notification_duty_request_settings WHERE department_id=$1", [departmentId]);
  } else {
    await db.query(`INSERT INTO module_notification_duty_request_settings(department_id,delay_hours) VALUES($1,$2)
      ON CONFLICT (department_id) DO UPDATE SET delay_hours=EXCLUDED.delay_hours`, [departmentId, delayHours]);
  }
}

export async function readDutyRequestReminderSnapshot(db: Database, departmentId: string): Promise<ReminderSnapshot> {
  const delayHours = await readDutyRequestReminderDelay(db, departmentId);
  const { rows: receipts } = await db.query<Receipt>(`
    SELECT event_id,recipient_user_id,${utcTimestamp("assigned_at")} AS assigned_at,state
    FROM module_notification_duty_request_reminders WHERE department_id=$1 ORDER BY event_id,recipient_user_id,assigned_at`,
  [departmentId]);
  return { delayHours, receipts };
}

export function validateDutyRequestReminderSnapshot(value: unknown): value is ReminderSnapshot {
  if (!value || typeof value !== "object") return false;
  const state = value as Partial<ReminderSnapshot>;
  return (state.delayHours === null || typeof state.delayHours === "number" && Number.isInteger(state.delayHours)
    && state.delayHours >= 1 && state.delayHours <= maxDutyRequestReminderHours)
    && Array.isArray(state.receipts) && state.receipts.length <= 250000 && state.receipts.every(row =>
      row && typeof row.event_id === "string" && uuid.test(row.event_id)
      && typeof row.recipient_user_id === "string" && uuid.test(row.recipient_user_id)
      && typeof row.assigned_at === "string" && assignmentTime.test(row.assigned_at) && Number.isFinite(Date.parse(row.assigned_at))
      && ["claimed","sent","uncertain"].includes(row.state));
}

export function remapDutyRequestReminderSnapshot(snapshot: ReminderSnapshot, userIdMap: ReadonlyMap<string, string>): ReminderSnapshot {
  return {
    delayHours: snapshot.delayHours,
    receipts: snapshot.receipts.map((row) => {
      const recipient = userIdMap.get(row.recipient_user_id);
      if (!recipient) throw new Error("A duty request reminder recipient has no matching account on the standby server.");
      return { ...row, recipient_user_id: recipient };
    }).sort((a, b) => a.event_id.localeCompare(b.event_id) || a.recipient_user_id.localeCompare(b.recipient_user_id)
      || a.assigned_at.localeCompare(b.assigned_at)),
  };
}

export async function restoreDutyRequestReminderSnapshot(db: Database, departmentId: string, snapshot: ReminderSnapshot) {
  await writeDutyRequestReminderDelay(db, departmentId, snapshot.delayHours);
  await db.query("DELETE FROM module_notification_duty_request_reminders WHERE department_id=$1", [departmentId]);
  await db.query(`INSERT INTO module_notification_duty_request_reminders(department_id,event_id,recipient_user_id,assigned_at,state)
    SELECT $1,event_id,recipient_user_id,assigned_at,state
    FROM jsonb_to_recordset($2::jsonb) AS receipt(event_id uuid,recipient_user_id uuid,assigned_at timestamptz,state text)`,
  [departmentId, JSON.stringify(snapshot.receipts)]);
}

const receiptKey = "department_id=$1 AND event_id=$2 AND recipient_user_id=$3 AND assigned_at=$4::timestamptz";
function candidateSql(checkPromotion: boolean, mode: "scan" | "recheck") {
  return `
    SELECT notification.id AS notification_id,notification.department_id,event.id AS event_id,notification.recipient_user_id,
      ${utcTimestamp("duty.assigned_at")} AS assigned_at,trim(account.email) AS email,account.language,
      duty.title,duty.body,template.subject_template,template.body_template
      ${mode === "recheck" ? ",duty.response_slots,duty.duty_numbers" : ""}
    FROM module_notifications notification
    JOIN module_notification_duty_request_settings settings ON settings.department_id=notification.department_id
    JOIN module_notification_email_deliveries initial ON initial.notification_id=notification.id AND initial.status IN ('sent','delivered')
    JOIN departments department ON department.id=notification.department_id
    JOIN service_events event ON event.id=notification.related_event_id AND event.department_id=notification.department_id
    JOIN app_users account ON account.id=notification.recipient_user_id AND account.is_enabled AND NOT account.is_service_user
    JOIN module_notification_preferences preference ON preference.department_id=notification.department_id
      AND preference.user_id=account.id AND preference.email_notifications_enabled AND preference.service_requests_enabled
    LEFT JOIN module_notification_email_suppressions suppression ON suppression.email=lower(trim(account.email))
    LEFT JOIN module_notification_email_templates template ON template.department_id=notification.department_id AND template.kind='service_request'
    ${checkPromotion ? "LEFT JOIN sync_site_redundancy redundancy ON redundancy.department_id=notification.department_id" : ""}
    JOIN LATERAL (${currentServiceDutyNoticeSql("notification.department_id", "event.id", "account.id", "unanswered-reminder")}) duty
      ON duty.assigned_at<=notification.duty_request_assigned_at
    WHERE notification.kind='service_request' AND notification.related_swap_id IS NULL
      AND notification.duty_request_assigned_at IS NOT NULL AND notification.email_enabled
      AND event.source_system IS NULL AND event.cancelled_at IS NULL
      AND ((event.event_date+event.start_time) AT TIME ZONE department.time_zone)>clock_timestamp()
      AND NULLIF(trim(account.email),'') IS NOT NULL AND lower(trim(account.email))=lower(trim(initial.recipient_email))
      AND suppression.email IS NULL AND initial.sent_at+settings.delay_hours*interval '1 hour'<=clock_timestamp()
      AND ${latestServiceDutyNotice}
      ${checkPromotion ? `AND COALESCE(redundancy.role,'primary')='primary'
        AND (redundancy.promoted_at IS NULL OR duty.assigned_at>=redundancy.promoted_at)` : ""}
      ${mode === "scan" ? `AND notification.department_id=ANY($1::uuid[]) AND NOT EXISTS (
        SELECT 1 FROM module_notification_duty_request_reminders receipt WHERE receipt.department_id=notification.department_id
          AND receipt.event_id=event.id AND receipt.recipient_user_id=account.id AND receipt.assigned_at>=duty.assigned_at
      ) ORDER BY initial.sent_at,notification.id LIMIT 20`
        : "AND notification.department_id=$1 AND notification.id=$2"}`;
}

const prefixes: Record<UserLanguage, string> = { en: "Reminder", de: "Erinnerung", fr: "Rappel", it: "Promemoria" };

export async function deliverDutyRequestReminders(pool: Pool, departmentIds: string[], email: EmailConnector,
  lockDepartmentForWrite: ModuleServerContext["lockDepartmentForWrite"], webOrigin?: string) {
  if (!departmentIds.length) return;
  const enabled = await pool.query("SELECT 1 FROM module_notification_duty_request_settings WHERE department_id=ANY($1::uuid[]) LIMIT 1", [departmentIds]);
  if (!enabled.rowCount) return;
  const { rows: [storage] } = await pool.query<{ present: boolean }>(
    "SELECT to_regclass('public.sync_site_redundancy') IS NOT NULL AS present");
  const { rows: candidates } = await pool.query<Candidate>(candidateSql(storage.present, "scan"), [departmentIds]);
  const origin = eventStaffMailOrigin(webOrigin);
  for (const candidate of candidates) {
    const placeholders = [candidate.department_id, candidate.event_id, candidate.recipient_user_id, candidate.assigned_at];
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (!await lockDepartmentForWrite(client, candidate.department_id)) { await client.query("ROLLBACK"); continue; }
      // If a later slot was answered, an earlier pending slot is still covered by a reminder for that later cycle.
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('duty-request-reminder:' || $1 || ':' || $2 || ':' || $3,0))",
        placeholders.slice(0, 3));
      // Commit the claim before contacting SMTP. A transport error or process loss can follow recipient acceptance.
      const claim = await client.query(`INSERT INTO module_notification_duty_request_reminders(department_id,event_id,recipient_user_id,assigned_at,state)
        SELECT $1,$2,$3,$4,'claimed' WHERE NOT EXISTS (
          SELECT 1 FROM module_notification_duty_request_reminders
          WHERE department_id=$1 AND event_id=$2 AND recipient_user_id=$3 AND assigned_at>=$4::timestamptz
        ) ON CONFLICT DO NOTHING`, placeholders);
      await client.query("COMMIT");
      if (!claim.rowCount) continue;

      await client.query("BEGIN");
      if (!await lockDepartmentForWrite(client, candidate.department_id)) { await client.query("ROLLBACK"); continue; }
      const stable = await client.query(`
        SELECT 1 FROM module_notification_duty_request_settings settings
        JOIN service_events event ON event.department_id=settings.department_id AND event.id=$2
        JOIN app_users account ON account.id=$3
        JOIN module_notification_preferences preference ON preference.department_id=settings.department_id AND preference.user_id=account.id
        JOIN department_memberships member ON member.department_id=settings.department_id AND member.user_id=account.id
        JOIN contacts person ON person.id=member.contact_id AND person.department_id=member.department_id AND person.archived_at IS NULL
        WHERE settings.department_id=$1 FOR SHARE OF settings,event,account,preference,member,person`, placeholders.slice(0, 3));
      if (stable.rowCount) await lockServiceDutyEmailRoles(client, candidate.department_id, candidate.event_id);
      const { rows: [current] } = stable.rowCount ? await client.query<RecheckedCandidate>(candidateSql(storage.present, "recheck"),
        [candidate.department_id, candidate.notification_id]) : { rows: [] };
      if (!current || current.assigned_at !== candidate.assigned_at || current.recipient_user_id !== candidate.recipient_user_id
        || current.event_id !== candidate.event_id) {
        // No transport attempt occurred, so a new scan can reconsider under the current setting.
        await client.query(`DELETE FROM module_notification_duty_request_reminders WHERE ${receiptKey} AND state='claimed'`, placeholders);
        await client.query("COMMIT");
        continue;
      }
      let state: Receipt["state"] = "uncertain";
      try {
        const message = renderNotificationEmail(
          `${prefixes[current.language] ?? prefixes.en}: ${current.title}`, current.body, webOrigin, current.language,
          { subjectTemplate: current.subject_template, bodyTemplate: current.body_template },
          origin ? [{ label: "Review and respond", url: origin + "/#services-events/" + current.department_id + "/" + current.event_id + "/duties"
            + (current.duty_numbers?.length ? "/" + current.duty_numbers.join(",") : "") }] : [],
        );
        await email.send({ recipientEmail: current.email, ...message }, current.department_id);
        state = "sent";
      } catch {
        // An ambiguous SMTP outcome must not cause another attempt for the same assignment.
      }
      if (state === "sent") {
        await client.query(`
          WITH accepted_reminder AS (
            UPDATE module_notification_duty_request_reminders SET state='sent'
            WHERE ${receiptKey} AND state='claimed'
            RETURNING event_id,statement_timestamp() AS sent_at
          )
          UPDATE event_position_responses AS response
            SET last_unanswered_reminder_email_sent_at=GREATEST(response.last_unanswered_reminder_email_sent_at,sent.sent_at)
          FROM accepted_reminder AS sent,
            jsonb_to_recordset($5::jsonb) AS covered("positionIndex" integer,"contactId" uuid,"updatedAt" timestamptz)
          WHERE response.event_id=sent.event_id AND response.position_index=covered."positionIndex"
            AND response.contact_id=covered."contactId" AND response.updated_at=covered."updatedAt" AND response.status='pending'`,
        [...placeholders, JSON.stringify(current.response_slots)]);
      } else {
        await client.query(`UPDATE module_notification_duty_request_reminders SET state='uncertain'
          WHERE ${receiptKey} AND state='claimed'`, placeholders);
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  }
}
