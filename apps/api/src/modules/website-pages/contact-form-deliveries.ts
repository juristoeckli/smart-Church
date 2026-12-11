import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { normalizeWebsiteContactEmail } from "./contact-forms.js";
import { websitePagesModuleId } from "./model.js";

type WorkerContext = Pick<ModuleServerContext, "pool" | "isDatabaseReady" | "lockDepartmentForWrite" | "activation" | "email">;
type Delivery = { department_id: string; submission_id: string; recipient_email: string };
type Claim = Delivery & { claimed_at: string };
type Payload = { email: string; first_name: string; last_name: string; message: string; predates_promotion: boolean };
type Outcome = "sent" | "failed" | "skipped" | "deferred";
type Storage = { redundancy: boolean; suppressions: boolean };

export const websiteContactFormMaxDeliveryAttempts = 5;
const batchSize = 12;
const pruningBatchSize = 200;
const intervalMs = 60_000;
const retryLimit = websiteContactFormMaxDeliveryAttempts;
const genericError = "The Website contact form queue could not be processed.";

async function fenced<T>(context: WorkerContext, departmentId: string, operation: (client: PoolClient) => Promise<T>) {
  if (!context.pool) return undefined;
  const client = await context.pool.connect();
  try {
    await client.query("BEGIN");
    if (!await context.lockDepartmentForWrite(client, departmentId)) {
      await client.query("ROLLBACK");
      return undefined;
    }
    const value = await operation(client);
    await client.query("COMMIT");
    return value;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally { client.release(); }
}

function deliveryKey(delivery: Delivery) {
  return [delivery.department_id, delivery.submission_id, delivery.recipient_email];
}

async function claimDelivery(context: WorkerContext, delivery: Delivery) {
  const claimedAt = await fenced(context, delivery.department_id, async client => {
    const { rows: [claim] } = await client.query<{ claimed_at: string }>(`
      UPDATE website_contact_form_deliveries delivery
         SET status='claimed',claimed_at=clock_timestamp(),attempt_count=attempt_count+1
       WHERE department_id=$1 AND submission_id=$2 AND recipient_email=$3
         AND status IN ('pending','failed') AND attempt_count<$4 AND next_attempt_at<=clock_timestamp()
      RETURNING claimed_at::text`,
    [...deliveryKey(delivery), retryLimit]);
    return claim?.claimed_at;
  });
  return claimedAt ? { ...delivery, claimed_at: claimedAt } : undefined;
}

async function readAuthorizedPayload(client: PoolClient, claim: Claim, storage: Storage) {
  const prePromotion = storage.redundancy ? `EXISTS (
    SELECT 1 FROM sync_site_redundancy state
     WHERE state.department_id=submission.department_id AND submission.created_at<=state.promoted_at
  )` : "false";
  const { rows: [payload] } = await client.query<Payload>(`
    SELECT submission.email,submission.first_name,submission.last_name,submission.message,
           ${prePromotion} AS predates_promotion
      FROM website_contact_submissions submission
      JOIN website_contact_forms form ON form.department_id=submission.department_id AND form.id=submission.form_id
      JOIN departments site ON site.id=submission.department_id
     WHERE submission.department_id=$1 AND submission.id=$2 AND submission.expires_at>clock_timestamp()
       AND form.archived_at IS NULL AND $3=ANY(form.email_recipients) AND $4=ANY(site.enabled_modules)
     FOR SHARE OF submission,form,site`,
  [...deliveryKey(claim), websitePagesModuleId]);
  return payload;
}

async function settleDelivery(context: WorkerContext, claim: Claim, storage: Storage, canContinue: () => boolean) {
  await fenced(context, claim.department_id, async client => {
    // Lock the submission before the job to preserve the cascade-delete lock order.
    const payload = await readAuthorizedPayload(client, claim, storage);
    const claimKey = [...deliveryKey(claim), claim.claimed_at];
    const { rows: [delivery] } = await client.query<{ subject: string }>(`
      SELECT subject FROM website_contact_form_deliveries
       WHERE department_id=$1 AND submission_id=$2 AND recipient_email=$3
         AND status='claimed' AND claimed_at=$4::timestamptz FOR UPDATE`, claimKey);
    if (!delivery) return;
    const outcome = await sendClaimedContactForm(client, context, claim, delivery.subject, payload, storage, canContinue);
    await client.query(`
      UPDATE website_contact_form_deliveries
         SET status=CASE WHEN $5::text='deferred' THEN 'pending' ELSE $5 END,
             attempt_count=attempt_count-CASE WHEN $5='deferred' THEN 1 ELSE 0 END,
             sent_at=CASE WHEN $5='sent' THEN clock_timestamp() END,
             claimed_at=NULL,
             next_attempt_at=CASE
               WHEN $5='deferred' THEN clock_timestamp()+interval '15 minutes'
               WHEN $5='failed' THEN clock_timestamp()+interval '5 minutes'*power(2,attempt_count-1)
               ELSE next_attempt_at
             END
       WHERE department_id=$1 AND submission_id=$2 AND recipient_email=$3
         AND status='claimed' AND claimed_at=$4::timestamptz`,
    [...claimKey, outcome]);
  });
}

async function sendClaimedContactForm(
  client: PoolClient, context: WorkerContext, claim: Claim, subject: string,
  payload: Payload | undefined, storage: Storage, canContinue: () => boolean,
): Promise<Outcome> {
  if (!payload || payload.predates_promotion) return "skipped";
  const replyTo = normalizeWebsiteContactEmail(payload.email);
  const recipientEmail = normalizeWebsiteContactEmail(claim.recipient_email);
  if (!replyTo || recipientEmail !== claim.recipient_email) return "skipped";
  if (!canContinue() || !await context.email.isConfigured(claim.department_id).catch(() => false)) return "deferred";
  const suppression = storage.suppressions
    ? "AND NOT EXISTS (SELECT 1 FROM module_notification_email_suppressions WHERE email=$3)"
    : "AND $3::text IS NOT NULL";
  const eligible = await client.query(`
    SELECT 1 FROM website_contact_submissions WHERE department_id=$1 AND id=$2
       AND expires_at>clock_timestamp() ${suppression}`, deliveryKey(claim));
  if (!eligible.rowCount) return "skipped";
  if (!canContinue()) return "deferred";
  try {
    await context.email.send({
      recipientEmail, subject, replyTo,
      text: `${payload.first_name} ${payload.last_name}\n${replyTo}\n\n${payload.message}`,
    }, claim.department_id);
    return "sent";
  } catch {
    // The connector cannot tell whether SMTP accepted DATA before a transport
    // failure. Retrying can duplicate mail in that specific situation.
    return "failed";
  }
}

async function pruneDepartment(context: WorkerContext, departmentId: string) {
  await fenced(context, departmentId, async client => {
    // A crashed claim may already have reached SMTP. Never automatically replay it.
    await client.query(`
      WITH stale AS (
        SELECT submission_id,recipient_email FROM website_contact_form_deliveries
         WHERE department_id=$1 AND status='claimed' AND (claimed_at IS NULL OR claimed_at<clock_timestamp()-interval '15 minutes')
         ORDER BY claimed_at NULLS FIRST,submission_id,recipient_email LIMIT $2 FOR UPDATE SKIP LOCKED
      )
      UPDATE website_contact_form_deliveries delivery SET status='skipped',claimed_at=NULL
        FROM stale WHERE delivery.department_id=$1 AND delivery.submission_id=stale.submission_id
          AND delivery.recipient_email=stale.recipient_email`, [departmentId, pruningBatchSize]);
    await client.query(`
      WITH discarded AS (
        SELECT submission.id FROM website_contact_submissions submission WHERE submission.department_id=$1
           AND (submission.expires_at<=clock_timestamp() OR (NOT submission.keep_inbox AND NOT EXISTS (
             SELECT 1 FROM website_contact_form_deliveries delivery WHERE delivery.department_id=$1
               AND delivery.submission_id=submission.id AND (delivery.status='claimed'
                 OR (delivery.status IN ('pending','failed') AND delivery.attempt_count<$2))
           )))
         ORDER BY submission.expires_at,submission.id LIMIT $3 FOR UPDATE OF submission SKIP LOCKED
      )
      DELETE FROM website_contact_submissions submission USING discarded
       WHERE submission.department_id=$1 AND submission.id=discarded.id`, [departmentId, retryLimit, pruningBatchSize]);
    await client.query(`
      WITH old AS (
        SELECT form_id,bucket,window_start FROM website_contact_form_rate_buckets
         WHERE department_id=$1 AND window_start<clock_timestamp()-interval '2 hours'
         ORDER BY window_start,form_id,bucket LIMIT $2 FOR UPDATE SKIP LOCKED
      )
      DELETE FROM website_contact_form_rate_buckets rate USING old
       WHERE rate.department_id=$1 AND rate.form_id=old.form_id AND rate.bucket=old.bucket
         AND rate.window_start=old.window_start`, [departmentId, pruningBatchSize]);
  });
}

export async function runWebsiteContactFormDeliveryCycle(
  context: WorkerContext, canContinue = () => context.activation.isEnabled(),
) {
  const { pool } = context;
  if (!pool || !context.isDatabaseReady() || !canContinue()) return;
  const { rows: [storage] } = await pool.query<Storage>(`
    SELECT to_regclass('public.sync_site_redundancy') IS NOT NULL AS redundancy,
           to_regclass('public.module_notification_email_suppressions') IS NOT NULL AS suppressions`);
  if (!storage) return;
  const primaryWhere = storage.redundancy
    ? "AND EXISTS (SELECT 1 FROM sync_site_redundancy state WHERE state.department_id=site.id AND state.role='primary')"
    : "";
  const { rows: sites } = await pool.query<{ id: string }>(`
    SELECT site.id FROM departments site WHERE (
      EXISTS (SELECT 1 FROM website_contact_submissions record WHERE record.department_id=site.id
        AND (record.expires_at<=statement_timestamp() OR NOT record.keep_inbox))
      OR EXISTS (SELECT 1 FROM website_contact_form_rate_buckets rate WHERE rate.department_id=site.id
        AND rate.window_start<statement_timestamp()-interval '2 hours')
      OR EXISTS (SELECT 1 FROM website_contact_form_deliveries delivery WHERE delivery.department_id=site.id
        AND delivery.status='claimed' AND (delivery.claimed_at IS NULL OR delivery.claimed_at<statement_timestamp()-interval '15 minutes'))
    ) ${primaryWhere} ORDER BY site.id`);
  for (const { id } of sites) {
    if (!canContinue()) return;
    await pruneDepartment(context, id);
  }
  const { rows } = await pool.query<Delivery>(`
    SELECT delivery.department_id,delivery.submission_id,delivery.recipient_email
      FROM website_contact_form_deliveries delivery
      JOIN website_contact_submissions submission ON submission.department_id=delivery.department_id AND submission.id=delivery.submission_id
      JOIN departments site ON site.id=delivery.department_id
     WHERE delivery.status IN ('pending','failed') AND delivery.attempt_count<$1 AND delivery.next_attempt_at<=statement_timestamp()
       AND submission.expires_at>statement_timestamp() AND $2=ANY(site.enabled_modules) ${primaryWhere}
     ORDER BY delivery.next_attempt_at,delivery.department_id,delivery.submission_id,delivery.recipient_email LIMIT $3`,
  [retryLimit, websitePagesModuleId, batchSize]);
  const processed = new Set<string>();
  for (const delivery of rows) {
    if (!canContinue()) return;
    const claim = await claimDelivery(context, delivery);
    if (!claim) continue;
    await settleDelivery(context, claim, storage, canContinue);
    processed.add(claim.department_id);
  }
  for (const departmentId of processed) {
    if (!canContinue()) return;
    await pruneDepartment(context, departmentId);
  }
}

export function startWebsiteContactFormDeliveryWorker(app: FastifyInstance, context: ModuleServerContext) {
  let started = false;
  let startedAt = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  let running: Promise<void> | undefined;
  let error: string | null = null;
  const canContinue = () => Boolean(timer) && context.activation.isEnabled();

  function tick() {
    if (running || !canContinue() || !context.isDatabaseReady()) return;
    running = runWebsiteContactFormDeliveryCycle(context, canContinue).then(() => { error = null; }).catch(() => {
      error = genericError;
      app.log.warn(genericError);
    }).finally(() => { running = undefined; });
  }

  function refresh(enabled: boolean) {
    if (!started || !enabled) {
      clearInterval(timer);
      timer = undefined;
      return;
    }
    if (!timer) {
      startedAt = Date.now();
      timer = setInterval(tick, intervalMs);
      timer.unref();
      tick();
    }
  }

  const unsubscribe = context.activation.onChange(refresh);
  const unregister = context.workers.register("contact-form-delivery", () => ({
    status: !context.activation.isEnabled() ? "disabled" : !timer ? "stopped" : !context.isDatabaseReady() ? "waiting for database"
      : running ? "processing" : error ? "degraded" : "ready",
    error, uptimeSeconds: timer ? Math.floor((Date.now() - startedAt) / 1000) : null, memory: null,
  }));
  app.addHook("onReady", async () => { started = true; refresh(context.activation.isEnabled()); });
  app.addHook("onClose", async () => {
    started = false;
    unsubscribe();
    refresh(false);
    await running;
    unregister();
  });
}
