import type { Pool, PoolClient } from "pg";
import type { EmailConnector, ModuleServerContext } from "./modules/module-sdk.js";

export async function queueEventCancellationEmails(client: PoolClient, departmentId: string, eventId: string, cancellationId: string) {
  await client.query(
    `INSERT INTO event_cancellation_emails(cancellation_id,department_id,recipient_email)
     SELECT DISTINCT $3::uuid,$1::uuid,lower(btrim(registration.email))
       FROM event_registrations registration
       JOIN service_events event ON event.id=registration.event_id
       JOIN departments department ON department.id=event.department_id
       LEFT JOIN pg_timezone_names zone ON zone.name=department.time_zone
      WHERE event.department_id=$1 AND event.id=$2 AND registration.status IN ('registered','waitlisted')
        AND event.event_date >= (now() AT TIME ZONE COALESCE(zone.name,'UTC'))::date
        AND length(btrim(registration.email)) BETWEEN 3 AND 254
        AND NOT EXISTS (
          SELECT 1 FROM department_memberships membership
          JOIN app_users account ON account.id=membership.user_id
          WHERE membership.department_id=$1 AND lower(btrim(account.email))=lower(btrim(registration.email))
        )`,
    [departmentId, eventId, cancellationId],
  );
}

type PendingCancellation = {
  cancellation_id: string;
  department_id: string;
  recipient_email: string;
  event_id: string;
};

export async function deliverEventCancellationEmails(pool: Pool, departmentIds: string[], email: EmailConnector,
  lockDepartment: ModuleServerContext["lockDepartmentForWrite"]) {
  if (!departmentIds.length) return;
  for (let processed = 0; processed < 20; processed += 1) {
    const candidate = (await pool.query<PendingCancellation>(
      `SELECT queue.cancellation_id,queue.department_id,queue.recipient_email,audit.event_id
         FROM event_cancellation_emails queue
         JOIN service_event_lifecycle_audit audit ON audit.id=queue.cancellation_id
        WHERE queue.department_id=ANY($1::uuid[]) AND queue.status IN ('pending','failed')
          AND queue.attempt_count<8 AND queue.next_attempt_at<=now()
        ORDER BY queue.next_attempt_at,queue.cancellation_id,queue.recipient_email LIMIT 1`,
      [departmentIds],
    )).rows[0];
    if (!candidate) return;
    const { cancellation_id: cancellationId, department_id: departmentId, recipient_email: address, event_id: eventId } = candidate;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (!await lockDepartment(client, departmentId)) {
        await client.query("ROLLBACK");
        return;
      }
      // Take the event lock before the queue lock so restoration and delivery are ordered.
      const event = (await client.query<{ title: string; event_date: string; reason: string }>(
        `SELECT event.title,event.event_date::text,audit.reason
           FROM service_events event JOIN departments department ON department.id=event.department_id
           JOIN service_event_lifecycle_audit audit ON audit.event_id=event.id AND audit.department_id=department.id
           LEFT JOIN pg_timezone_names zone ON zone.name=department.time_zone
          WHERE event.id=$1 AND event.department_id=$2 AND audit.id=$3 AND audit.action='cancelled'
            AND event.cancelled_at=audit.created_at
            AND event.event_date >= (now() AT TIME ZONE COALESCE(zone.name,'UTC'))::date
          FOR SHARE OF event`, [eventId, departmentId, cancellationId],
      )).rows[0];
      const pending = (await client.query<{ attempt_count: number; suppressed: boolean }>(
        `SELECT queue.attempt_count,EXISTS(
           SELECT 1 FROM module_notification_email_suppressions WHERE email=queue.recipient_email
         ) AS suppressed
           FROM event_cancellation_emails queue
          WHERE cancellation_id=$1 AND recipient_email=$2 AND department_id=$3 AND status IN ('pending','failed')
            AND attempt_count<8 AND next_attempt_at<=now()
          FOR UPDATE SKIP LOCKED`, [cancellationId, address, departmentId],
      )).rows[0];
      if (pending) {
        if (!event || pending.suppressed) {
          await client.query("UPDATE event_cancellation_emails SET status='skipped' WHERE cancellation_id=$1 AND recipient_email=$2", [cancellationId, address]);
        } else {
          let status = "sent";
          try {
            await email.send({
              recipientEmail: address,
              subject: `Event cancelled: ${event.title.replace(/[\r\n]+/g, " ")}`,
              text: `“${event.title}” on ${event.event_date} has been cancelled.\n\nReason: ${event.reason}`,
            }, departmentId);
          } catch {
            status = "failed";
          }
          await client.query(
            `UPDATE event_cancellation_emails SET status=$3,attempt_count=attempt_count+1,
               next_attempt_at=now()+interval '1 minute' * power(2,attempt_count)
             WHERE cancellation_id=$1 AND recipient_email=$2`, [cancellationId, address, status],
          );
        }
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  }
}
