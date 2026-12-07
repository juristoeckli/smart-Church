import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";

type Database = Pick<Pool, "query">;
type Scope = { departmentId: string; eventId: string; userId: string };
type Audience = "registered" | "waitlisted" | "both";
type PreviewBody = { subject: string; body: string; audience: Audience };
type QueueBody = PreviewBody & { previewToken: string };
type Params = { id: string };
type Details = { id: string; recipientCount: number };

type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
  emailAvailable: (departmentId: string) => Promise<boolean>;
};

const route = "/api/events/:id/participant-updates";
const maxRecipients = 1000;
const previewSecret = randomBytes(32);
const params = { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } as const;
const draftProperties = {
  subject: { type: "string", minLength: 1, maxLength: 120 },
  body: { type: "string", minLength: 1, maxLength: 2000 },
  audience: { type: "string", enum: ["registered", "waitlisted", "both"] },
} as const;
const draftRequired = ["subject", "body", "audience"];

function cleanDraft(draft: PreviewBody): PreviewBody | null {
  if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029\uD800-\uDFFF]/u.test(draft.subject)
    || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\uD800-\uDFFF]/u.test(draft.body)) return null;
  const subject = draft.subject.trim();
  const body = draft.body.replace(/\r\n?/g, "\n").trim();
  return subject && body ? { subject, body, audience: draft.audience } : null;
}

function signature(scope: Scope, draft: PreviewBody, recipients: string[], nonce: string) {
  return createHmac("sha256", previewSecret).update(JSON.stringify([scope, draft, recipients, nonce])).digest();
}

function receiptKey(scope: Scope, draft: PreviewBody, previewToken: string) {
  return createHash("sha256").update(JSON.stringify([scope, draft, previewToken])).digest("hex");
}

async function nativeEvent(db: Database, { departmentId, eventId }: Scope, lock = false) {
  const { rows: [event] } = await db.query<{ available: boolean }>(
    "SELECT cancelled_at IS NULL AS available FROM service_events WHERE department_id=$1 AND id=$2 AND source_system IS NULL"
     + (lock ? " FOR UPDATE" : ""), [departmentId, eventId],
  );
  return event;
}

async function recipientsFor(db: Database, { departmentId, eventId }: Scope, audience: Audience) {
  const { rows } = await db.query<{ email: string }>(`
    SELECT DISTINCT lower(btrim(registration.email)) AS email
    FROM event_registrations registration
    JOIN service_events event ON event.id=registration.event_id
    WHERE event.department_id=$1 AND event.id=$2
      AND registration.status=ANY($3::text[])
      AND length(btrim(registration.email)) BETWEEN 3 AND 254
      AND btrim(registration.email) ~ '^[^[:space:][:cntrl:]@<>,;]+@[^[:space:][:cntrl:]@<>,;]+[.][^[:space:][:cntrl:]@<>,;]+$'
      AND NOT EXISTS (SELECT 1 FROM module_notification_email_suppressions suppression
        WHERE suppression.email=lower(btrim(registration.email)))
    ORDER BY email LIMIT $4`, [departmentId, eventId, audience === "both" ? ["registered", "waitlisted"] : [audience], maxRecipients + 1]);
  return rows.map(row => row.email);
}

async function findBatch(db: Database, scope: Scope, key: string) {
  const { rows: [batch] } = await db.query<Details>(`
    SELECT batch.id,count(delivery.recipient_email)::int AS "recipientCount"
    FROM event_participant_update_batches batch
    LEFT JOIN event_participant_update_deliveries delivery ON delivery.batch_id=batch.id AND delivery.department_id=batch.department_id
    WHERE batch.department_id=$1 AND batch.event_id=$2 AND batch.preview_key=$3 GROUP BY batch.id`,
    [scope.departmentId, scope.eventId, key]);
  return batch;
}

export function registerEventParticipantUpdateRoutes(app: FastifyInstance, {
  pool, available, resolveScope, validateMutation, lockDepartmentForWrite, emailAvailable,
}: Dependencies) {
  async function requestScope(request: FastifyRequest<{ Params: Params }>, reply: FastifyReply): Promise<Scope | null> {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !available()) {
      reply.code(503).send({ error: "Participant updates are unavailable." });
      return null;
    }
    const departmentId = await resolveScope(request, reply);
    if (!departmentId) return null;
    const actor = request.authenticatedUser;
    if (!actor || actor.isServiceUser) {
      reply.code(403).send({ error: "A manager account is required for participant updates." });
      return null;
    }
    return { departmentId: departmentId.toLowerCase(), eventId: request.params.id.toLowerCase(), userId: actor.id };
  }

  app.get<{ Params: Params }>(route, { schema: { params } }, async (request, reply) => {
    const scope = await requestScope(request, reply);
    if (!scope) return reply;
    if (!await nativeEvent(pool!, scope)) return reply.code(404).send({ error: "Event not found." });
    const { rows: updates } = await pool!.query(`
      SELECT batch.id,batch.subject,batch.audience,batch.created_at AS "createdAt",
        count(delivery.recipient_email)::int AS "recipientCount",
        count(*) FILTER (WHERE delivery.status='sent')::int AS sent,
        count(*) FILTER (WHERE delivery.status='skipped')::int AS skipped,
        count(*) FILTER (WHERE delivery.status IN ('claimed','uncertain'))::int AS uncertain,
        count(*) FILTER (WHERE delivery.status='pending')::int AS pending
      FROM (
        SELECT id,subject,audience,created_at,department_id FROM event_participant_update_batches
        WHERE department_id=$1 AND event_id=$2 ORDER BY created_at DESC,id DESC LIMIT 50
      ) batch
      LEFT JOIN event_participant_update_deliveries delivery ON delivery.batch_id=batch.id AND delivery.department_id=batch.department_id
      GROUP BY batch.id,batch.subject,batch.audience,batch.created_at ORDER BY batch.created_at DESC,batch.id DESC`,
      [scope.departmentId, scope.eventId]);
    return { updates };
  });

  app.post<{ Params: Params; Body: PreviewBody }>(route + "/preview", {
    schema: { params, body: { type: "object", additionalProperties: false, required: draftRequired, properties: draftProperties } },
  }, async (request, reply) => {
    const scope = await requestScope(request, reply);
    if (!scope || !validateMutation(request, reply)) return reply;
    const draft = cleanDraft(request.body);
    if (!draft) return reply.code(400).send({ error: "Enter a subject on one line and a message." });
    const event = await nativeEvent(pool!, scope);
    if (!event) return reply.code(404).send({ error: "Event not found." });
    if (!event.available) return reply.code(409).send({ error: "The event is cancelled." });
    if (!await emailAvailable(scope.departmentId)) return { recipientCount: 0, emailConfigured: false, previewToken: "" };
    const recipients = await recipientsFor(pool!, scope, draft.audience);
    if (recipients.length > maxRecipients) return reply.code(409).send({ error: "This audience has more than 1,000 email addresses." });
    const nonce = randomBytes(16).toString("hex");
    const previewToken = recipients.length ? nonce + "." + signature(scope, draft, recipients, nonce).toString("hex") : "";
    return { recipientCount: recipients.length, emailConfigured: true, previewToken };
  });

  app.post<{ Params: Params; Body: QueueBody }>(route, {
    schema: { params, body: {
      type: "object", additionalProperties: false, required: [...draftRequired, "previewToken"],
      properties: { ...draftProperties, previewToken: { type: "string", pattern: "^[0-9a-f]{32}\\.[0-9a-f]{64}$" } },
    } },
  }, async (request, reply) => {
    const scope = await requestScope(request, reply);
    if (!scope || !validateMutation(request, reply)) return reply;
    const draft = cleanDraft(request.body);
    if (!draft) return reply.code(400).send({ error: "Enter a subject on one line and a message." });
    const key = receiptKey(scope, draft, request.body.previewToken);
    const configured = await emailAvailable(scope.departmentId);
    const client = await pool!.connect();
    let committed = false;
    try {
      await client.query("BEGIN");
      if (!await lockDepartmentForWrite(client, scope.departmentId)) return reply.code(423).send({ error: "This location is read-only." });
      const event = await nativeEvent(client, scope, true);
      if (!event) return reply.code(404).send({ error: "Event not found." });
      const prior = await findBatch(client, scope, key);
      if (prior) {
        await client.query("COMMIT");
        committed = true;
        return reply.code(200).send(prior);
      }
      if (!event.available) return reply.code(409).send({ error: "The event is cancelled." });
      if (!configured) return reply.code(409).send({ error: "Email delivery is unavailable at this location." });
      const recipients = await recipientsFor(client, scope, draft.audience);
      const [nonce, hash] = request.body.previewToken.split(".");
      const valid = recipients.length > 0 && recipients.length <= maxRecipients
        && timingSafeEqual(signature(scope, draft, recipients, nonce), Buffer.from(hash, "hex"));
      if (!valid) return reply.code(409).send({ error: "The message or recipient list changed. Preview the email again." });
      const id = randomUUID();
      await client.query(`
        INSERT INTO event_participant_update_batches(id,department_id,event_id,subject,body,audience,preview_key)
        VALUES ($1,$2,$3,$4,$5,$6,$7)`, [id, scope.departmentId, scope.eventId, draft.subject, draft.body, draft.audience, key]);
      await client.query(`
        INSERT INTO event_participant_update_deliveries(batch_id,department_id,recipient_email)
        SELECT $1,$2,recipient FROM unnest($3::text[]) AS addresses(recipient)`, [id, scope.departmentId, recipients]);
      await client.query("COMMIT");
      committed = true;
      return reply.code(201).send({ id, recipientCount: recipients.length });
    } finally {
      try {
        if (!committed) await client.query("ROLLBACK");
      } finally {
        client.release();
      }
    }
  });
}
