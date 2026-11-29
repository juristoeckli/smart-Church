import { setTimeout as delay } from "node:timers/promises";
import type { Pool, PoolClient } from "pg";
import type { EmailConnector, ModuleServerContext } from "./modules/module-sdk.js";

export async function sendPublicRegistrationReceipt(email: EmailConnector, receipt: {
  departmentId: string;
  recipientEmail: string;
  title: string;
  date: string;
  status: "registered" | "waitlisted";
  origin: string | null;
  registrationToken: string;
  receiptTokens: string[];
}): Promise<"sent" | "unavailable" | "pending"> {
  const { origin } = receipt;
  if (!origin) return "unavailable";
  const timer = new AbortController();
  try {
    const links = receipt.receiptTokens.map((token) => new URL(
      `/register/${encodeURIComponent(receipt.registrationToken)}#receipt=${token}`, origin,
    ).href);
    const status = receipt.status === "registered" ? "Registration confirmed" : "Added to the waitlist";
    const delivery = email.send({
      recipientEmail: receipt.recipientEmail,
      subject: `${status} — ${receipt.title.replace(/[\r\n]+/g, " ")}`,
      text: `${status} for “${receipt.title}” on ${receipt.date}.\n\nEach link opens the receipt for one place. Keep these links private.\n\n${links.join("\n\n")}`,
    }, receipt.departmentId).then(() => "sent" as const);
    return await Promise.race([delivery, delay(3000, "pending" as const, { signal: timer.signal })]);
  } catch {
    // A delivery failure must leave the saved registration and its browser receipt intact.
    return "unavailable";
  } finally {
    timer.abort();
  }
}

export async function queueEventCancellationEmails(client: PoolClient, departmentId: string, cancellationIds: string[]) {
  await client.query(
    `INSERT INTO event_cancellation_emails(cancellation_id,department_id,recipient_email)
     SELECT DISTINCT audit.id,audit.department_id,lower(btrim(registration.email))
       FROM service_event_lifecycle_audit audit
       JOIN service_events event ON event.id=audit.event_id AND event.department_id=audit.department_id
       JOIN event_registrations registration ON registration.event_id=event.id
       JOIN departments department ON department.id=event.department_id
       LEFT JOIN pg_timezone_names zone ON zone.name=department.time_zone
      WHERE audit.department_id=$1 AND audit.id=ANY($2::uuid[]) AND audit.action='cancelled'
        AND registration.status IN ('registered','waitlisted')
        AND event.event_date >= (now() AT TIME ZONE COALESCE(zone.name,'UTC'))::date
        AND length(btrim(registration.email)) BETWEEN 3 AND 254
        AND NOT EXISTS (
          SELECT 1 FROM department_memberships membership
          JOIN app_users account ON account.id=membership.user_id
          WHERE membership.department_id=$1 AND lower(btrim(account.email))=lower(btrim(registration.email))
        )`,
    [departmentId, cancellationIds],
  );
}

type PendingRegistrationEmail = {
  notice_type: "cancellation" | "promotion";
  notice_id: string;
  department_id: string;
  recipient_email: string;
  event_id: string;
};

async function loadCancellationMessage(client: PoolClient, departmentId: string, eventId: string, noticeId: string) {
  const event = (await client.query<{ title: string; event_date: string; reason: string }>(
    `SELECT event.title,event.event_date::text,audit.reason
       FROM service_events event JOIN departments department ON department.id=event.department_id
       JOIN service_event_lifecycle_audit audit ON audit.event_id=event.id AND audit.department_id=department.id
       LEFT JOIN pg_timezone_names zone ON zone.name=department.time_zone
      WHERE event.id=$1 AND event.department_id=$2 AND audit.id=$3 AND audit.action='cancelled'
        AND event.cancelled_at=audit.created_at
        AND event.event_date >= (now() AT TIME ZONE COALESCE(zone.name,'UTC'))::date
      FOR SHARE OF event`, [eventId, departmentId, noticeId],
  )).rows[0];
  if (!event) return null;
  return {
    subject: `Event cancelled: ${event.title.replace(/[\r\n]+/g, " ")}`,
    text: `“${event.title}” on ${event.event_date} has been cancelled.\n\nReason: ${event.reason}`,
  };
}

async function loadPromotionMessage(client: PoolClient, departmentId: string, eventId: string, noticeId: string, address: string) {
  const event = (await client.query<{ title: string; event_date: string; attendee: string }>(
    `SELECT event.title,event.event_date::text,concat_ws(' ',registration.first_name,registration.last_name) AS attendee
       FROM service_events event JOIN departments department ON department.id=event.department_id
       JOIN event_registrations registration ON registration.event_id=event.id
       LEFT JOIN pg_timezone_names zone ON zone.name=department.time_zone
      WHERE event.id=$1 AND event.department_id=$2 AND registration.id=$3 AND registration.status='registered'
        AND registration.promotion_email_opted_in_at IS NOT NULL AND lower(btrim(registration.email))=$4
        AND event.cancelled_at IS NULL
        AND event.event_date >= (now() AT TIME ZONE COALESCE(zone.name,'UTC'))::date
      FOR SHARE OF event,registration`, [eventId, departmentId, noticeId, address],
  )).rows[0];
  if (!event) return null;
  return {
    subject: `Waitlist place confirmed: ${event.title.replace(/[\r\n]+/g, " ")}`,
    text: `A place for ${event.attendee} at “${event.title}” on ${event.event_date} has been confirmed.\n\nYou can check your registration using the private receipt link you saved.`,
  };
}

export async function deliverEventRegistrationEmails(pool: Pool, departmentIds: string[], email: EmailConnector,
  lockDepartment: ModuleServerContext["lockDepartmentForWrite"]) {
  if (!departmentIds.length) return;
  for (let processed = 0; processed < 20; processed += 1) {
    const candidate = (await pool.query<PendingRegistrationEmail>(
      `SELECT * FROM (
         SELECT 'cancellation' AS notice_type,queue.cancellation_id AS notice_id,queue.department_id,queue.recipient_email,audit.event_id,queue.next_attempt_at
           FROM event_cancellation_emails queue JOIN service_event_lifecycle_audit audit ON audit.id=queue.cancellation_id
          WHERE queue.department_id=ANY($1::uuid[]) AND queue.status IN ('pending','failed')
            AND queue.attempt_count<8 AND queue.next_attempt_at<=now()
         UNION ALL
         SELECT 'promotion',queue.registration_id,queue.department_id,queue.recipient_email,registration.event_id,queue.next_attempt_at
           FROM event_waitlist_promotion_emails queue JOIN event_registrations registration ON registration.id=queue.registration_id
          WHERE queue.department_id=ANY($1::uuid[]) AND queue.status IN ('pending','failed')
            AND queue.attempt_count<8 AND queue.next_attempt_at<=now()
       ) due ORDER BY next_attempt_at,notice_id,recipient_email LIMIT 1`,
      [departmentIds],
    )).rows[0];
    if (!candidate) return;
    const { notice_type: noticeType, notice_id: noticeId, department_id: departmentId, recipient_email: address, event_id: eventId } = candidate;
    const cancellation = noticeType === "cancellation";
    const table = cancellation ? "event_cancellation_emails" : "event_waitlist_promotion_emails";
    const idColumn = cancellation ? "cancellation_id" : "registration_id";
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (!await lockDepartment(client, departmentId)) {
        await client.query("ROLLBACK");
        return;
      }
      // Hold the event and registration state until the delivery attempt finishes.
      const message = cancellation
        ? await loadCancellationMessage(client, departmentId, eventId, noticeId)
        : await loadPromotionMessage(client, departmentId, eventId, noticeId, address);
      const pending = (await client.query<{ suppressed: boolean }>(
        `SELECT EXISTS(SELECT 1 FROM module_notification_email_suppressions WHERE email=queue.recipient_email) AS suppressed
           FROM ${table} queue WHERE ${idColumn}=$1 AND recipient_email=$2 AND department_id=$3
            AND status IN ('pending','failed') AND attempt_count<8 AND next_attempt_at<=now()
          FOR UPDATE SKIP LOCKED`, [noticeId, address, departmentId],
      )).rows[0];
      if (pending) {
        let status = "skipped";
        if (message && !pending.suppressed) {
          try {
            await email.send({ recipientEmail: address, ...message }, departmentId);
            status = "sent";
          } catch {
            status = "failed";
          }
        }
        await client.query(
          `UPDATE ${table} SET status=$3,attempt_count=attempt_count+CASE WHEN $3='skipped' THEN 0 ELSE 1 END,
             next_attempt_at=CASE WHEN $3='skipped' THEN next_attempt_at ELSE now()+interval '1 minute' * power(2,attempt_count) END
           WHERE ${idColumn}=$1 AND recipient_email=$2`, [noticeId, address, status],
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  }
}
