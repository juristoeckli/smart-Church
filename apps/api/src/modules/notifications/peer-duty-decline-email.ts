import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import type { UserLanguage } from "@smart-church/contracts";
import type { EmailConnector, ModuleServerContext } from "../module-sdk.js";
import { renderNotificationEmail } from "./email-templates.js";
import { eventStaffMailOrigin } from "./event-staff-mail.js";

type Db = Pick<PoolClient, "query">;
type DeliveryKey = { department_id: string; decline_id: string; recipient_user_id: string };
type Receipt = Omit<DeliveryKey, "department_id"> & {
  recipient_contact_id: string; queued_at: string; state: "pending" | "claimed" | "sent" | "uncertain" | "skipped";
};
type Snapshot = { enabled: boolean; receipts: Receipt[] };
const validStates: ReadonlySet<unknown> = new Set(["pending", "claimed", "sent", "uncertain", "skipped"]);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const queuedAt = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const receiptWhere = "department_id=$1 AND decline_id=$2 AND recipient_user_id=$3";

async function readSettings(db: Db, departmentId: string) {
  return Boolean((await db.query("SELECT 1 FROM module_notification_peer_duty_decline_settings WHERE department_id=$1", [departmentId])).rowCount);
}

async function writeSettings(db: Db, departmentId: string, enabled: boolean) {
  if (enabled) await db.query("INSERT INTO module_notification_peer_duty_decline_settings(department_id) VALUES($1) ON CONFLICT DO NOTHING", [departmentId]);
  else await db.query("DELETE FROM module_notification_peer_duty_decline_settings WHERE department_id=$1", [departmentId]);
}

export function registerPeerDutyDeclineSettings(app: FastifyInstance, deps: {
  getPool: () => Pool;
  department: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;
  validateMutation: ModuleServerContext["validateMutation"];
  lockDepartmentForWrite: ModuleServerContext["lockDepartmentForWrite"];
}) {
  const path = "/api/modules/notifications/duty-decline-peer-email-settings";
  async function adminScope(request: FastifyRequest, reply: FastifyReply) {
    reply.header("Cache-Control", "private, no-store");
    const site = await deps.department(request, reply);
    if (!site) return null;
    if (request.activeDepartmentRole !== "site_admin" || request.headers.authorization || request.authenticatedUser?.isServiceUser) {
      reply.code(403).send({ error: "A site administrator browser session is required to manage peer duty emails." });
      return null;
    }
    return site;
  }
  app.get(path, async (request, reply) => {
    const site = await adminScope(request, reply);
    return site ? { enabled: await readSettings(deps.getPool(), site) } : reply;
  });
  app.put<{ Body: { enabled: boolean } }>(path, { schema: { body: {
    type: "object", additionalProperties: false, required: ["enabled"], properties: { enabled: { enum: [true, false] } },
  } } }, async (request, reply) => {
    if (!deps.validateMutation(request, reply)) return reply;
    const site = await adminScope(request, reply);
    if (!site) return reply;
    const client = await deps.getPool().connect();
    try {
      await client.query("BEGIN");
      if (!await deps.lockDepartmentForWrite(client, site)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "Peer duty emails are read-only for this location." });
      }
      const currentAdmin = await client.query("SELECT 1 FROM department_memberships WHERE department_id=$1 AND user_id=$2 AND role='site_admin' FOR SHARE",
        [site, request.authenticatedUser!.id]);
      if (!currentAdmin.rowCount) {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "Your site administrator access changed." });
      }
      await writeSettings(client, site, request.body.enabled);
      if (!request.body.enabled) await client.query(
        "UPDATE module_notification_peer_duty_declines SET state='skipped' WHERE department_id=$1 AND state='pending'", [site],
      );
      await client.query("COMMIT");
      return { enabled: request.body.enabled };
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  });
}

const declineEvent = `
  FROM event_staffing_request_history decline
  JOIN service_events event ON event.id=decline.event_id AND event.department_id=decline.department_id
  JOIN departments department ON department.id=event.department_id
  LEFT JOIN pg_timezone_names zone ON zone.name=department.time_zone
  JOIN module_notification_peer_duty_decline_settings settings ON settings.department_id=event.department_id
  JOIN event_position_responses response ON response.event_id=event.id AND response.position_index=decline.position_index
    AND response.contact_id=decline.contact_id AND response.status='declined'`;
const currentDecline = `decline.status='declined' AND decline.origin='volunteer'
  AND event.source_system IS NULL AND event.cancelled_at IS NULL
  AND lower(event.positions->decline.position_index->>'contactId')=decline.contact_id::text
  AND event.positions->decline.position_index->>'churchToolsManaged' IS DISTINCT FROM 'true'
  AND event.positions->decline.position_index->>'churchToolsAgendaGroup' IS NULL
  AND NULLIF(event.positions->decline.position_index->>'sourceAssigneeName','') IS NULL
  AND NULLIF(event.positions->decline.position_index->>'sourcePastorName','') IS NULL
  AND NULLIF(event.positions->decline.position_index->>'sourceResponseStatus','') IS NULL
  AND ((event.is_all_day AND event.event_date>=(statement_timestamp() AT TIME ZONE COALESCE(zone.name,'UTC'))::date)
    OR (NOT event.is_all_day AND (event.event_date+event.start_time) AT TIME ZONE COALESCE(zone.name,'UTC')>statement_timestamp()))
  AND NOT EXISTS (SELECT 1 FROM event_staffing_request_history newer
    WHERE newer.department_id=decline.department_id AND newer.event_id=decline.event_id
      AND newer.position_index=decline.position_index AND (newer.recorded_at,newer.id)>(decline.recorded_at,decline.id))`;
const recipientJoins = `
  JOIN department_memberships member ON member.department_id=event.department_id
  JOIN contacts person ON person.department_id=member.department_id AND person.id=member.contact_id AND person.archived_at IS NULL
  JOIN app_users account ON account.id=member.user_id AND account.is_enabled AND NOT account.is_service_user
    AND NOT (account.must_change_password AND account.can_change_password)
  JOIN module_notification_preferences preference ON preference.department_id=member.department_id AND preference.user_id=member.user_id
    AND preference.email_notifications_enabled AND preference.service_requests_enabled`;
const currentPeer = `person.id<>decline.contact_id AND NULLIF(btrim(account.email),'') IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM module_notification_email_suppressions suppression WHERE suppression.email=lower(btrim(account.email)))
  AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(event.positions)='array' THEN event.positions ELSE '[]'::jsonb END)
      WITH ORDINALITY slot(item,ordinal)
    LEFT JOIN event_position_responses peer_response ON peer_response.event_id=event.id
      AND peer_response.position_index=slot.ordinal-1 AND peer_response.contact_id=person.id
    WHERE lower(slot.item->>'contactId')=person.id::text AND NULLIF(btrim(slot.item->>'name'),'') IS NOT NULL
      AND COALESCE(peer_response.status,NULLIF(slot.item->>'sourceResponseStatus',''),'pending') IN ('pending','accepted')
  )`;

export async function queuePeerDutyDecline(client: Db, departmentId: string, declineId: string) {
  const { rows: [storage] } = await client.query<{ ready: boolean }>(`SELECT
    to_regclass('public.module_notification_peer_duty_declines') IS NOT NULL
    AND to_regclass('public.module_notification_peer_duty_decline_settings') IS NOT NULL
    AND to_regclass('public.module_notification_preferences') IS NOT NULL
    AND to_regclass('public.module_notification_email_suppressions') IS NOT NULL AS ready`);
  if (!storage?.ready) return;
  const enabled = await client.query("SELECT 1 FROM module_notification_peer_duty_decline_settings WHERE department_id=$1 FOR SHARE", [departmentId]);
  if (!enabled.rowCount) return;
  await client.query(`
    INSERT INTO module_notification_peer_duty_declines(department_id,decline_id,recipient_user_id,recipient_contact_id,state)
    SELECT event.department_id,decline.id,member.user_id,person.id,'pending'
    ${declineEvent} ${recipientJoins}
    WHERE decline.department_id=$1 AND decline.id=$2 AND ${currentDecline} AND ${currentPeer}
    ON CONFLICT DO NOTHING`, [departmentId, declineId]);
}

const copy: Record<UserLanguage, [string, string, string]> = {
  en: ["Event staffing update", "Staffing has changed for “{event}”. Sign in to see the current schedule.", "Open event"],
  de: ["Änderung der Eventbesetzung", "Die Besetzung für «{event}» wurde aktualisiert. Melde dich an, um den aktuellen Dienstplan zu sehen.", "Anlass öffnen"],
  fr: ["Mise à jour des services", "L’équipe de « {event} » a changé. Connectez-vous pour consulter le planning à jour.", "Ouvrir l’événement"],
  it: ["Aggiornamento dei ruoli", "I ruoli per «{event}» sono stati aggiornati. Accedi per vedere il programma attuale.", "Apri evento"],
};

export async function deliverPeerDutyDeclines(pool: Pool, departmentIds: string[], email: EmailConnector,
  lockDepartmentForWrite: ModuleServerContext["lockDepartmentForWrite"], webOrigin?: string) {
  if (!departmentIds.length) return;
  const { rows: candidates } = await pool.query<DeliveryKey>(`SELECT department_id,decline_id,recipient_user_id
    FROM module_notification_peer_duty_declines WHERE department_id=ANY($1::uuid[]) AND state='pending'
    ORDER BY queued_at,decline_id,recipient_user_id LIMIT 20`, [departmentIds]);
  if (!candidates.length) return;
  const { rows: [storage] } = await pool.query<{ present: boolean }>(
    "SELECT to_regclass('public.sync_site_redundancy') IS NOT NULL AS present",
  );
  const origin = eventStaffMailOrigin(webOrigin);
  for (const candidate of candidates) {
    const key = [candidate.department_id, candidate.decline_id, candidate.recipient_user_id];
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (!await lockDepartmentForWrite(client, candidate.department_id)) { await client.query("ROLLBACK"); continue; }
      // Commit before SMTP to avoid retrying an ambiguously accepted message.
      const claimed = await client.query(`UPDATE module_notification_peer_duty_declines SET state='claimed'
        WHERE ${receiptWhere} AND state='pending'`, key);
      await client.query("COMMIT");
      if (!claimed.rowCount) continue;

      await client.query("BEGIN");
      if (!await lockDepartmentForWrite(client, candidate.department_id)) { await client.query("ROLLBACK"); continue; }
      const { rows: [current] } = await client.query<{ event_id: string; title: string; email: string; language: UserLanguage }>(`
        SELECT event.id AS event_id,event.title,btrim(account.email) AS email,account.language
        ${declineEvent} ${recipientJoins}
        JOIN module_notification_peer_duty_declines queued ON queued.department_id=event.department_id AND queued.decline_id=decline.id
          AND queued.recipient_user_id=account.id AND queued.recipient_contact_id=person.id
        ${storage?.present ? "LEFT JOIN sync_site_redundancy redundancy ON redundancy.department_id=event.department_id" : ""}
        WHERE decline.department_id=$1 AND decline.id=$2 AND account.id=$3 AND queued.state='claimed'
          AND ${currentDecline} AND ${currentPeer}
          ${storage?.present ? "AND (redundancy.promoted_at IS NULL OR decline.recorded_at>=redundancy.promoted_at)" : ""}
        FOR SHARE OF settings,event,account,preference,member,person`, key);
      let state: Receipt["state"] = "skipped";
      if (current) {
        const language = Object.hasOwn(copy, current.language) ? current.language : "en";
        const [subject, body, action] = copy[language];
        const message = renderNotificationEmail(subject, body.replace("{event}", () => current.title), webOrigin, language, undefined,
          origin ? [{ label: action, url: origin + "/#services-events/" + candidate.department_id + "/" + current.event_id }] : []);
        try {
          await email.send({ recipientEmail: current.email, ...message }, candidate.department_id);
          state = "sent";
        } catch { state = "uncertain"; }
      }
      await client.query(`UPDATE module_notification_peer_duty_declines SET state=$4 WHERE ${receiptWhere}`, [...key, state]);
      await client.query("COMMIT");
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  }
}

export async function readPeerDutyDeclineSnapshot(db: Db, departmentId: string): Promise<Snapshot> {
  const enabled = await readSettings(db, departmentId);
  const { rows: receipts } = await db.query<Receipt>(`
    SELECT decline_id,recipient_user_id,recipient_contact_id,
      to_char(queued_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS queued_at,state
    FROM module_notification_peer_duty_declines WHERE department_id=$1 ORDER BY decline_id,recipient_user_id`, [departmentId]);
  return { enabled, receipts };
}

export function validatePeerDutyDeclineSnapshot(value: unknown): value is Snapshot {
  if (!value || typeof value !== "object") return false;
  const state = value as Partial<Snapshot>;
  const seen = new Set<string>();
  return typeof state.enabled === "boolean" && Array.isArray(state.receipts) && state.receipts.length <= 250000 && state.receipts.every(row => {
    if (!row || Object.keys(row).length !== 5 || typeof row.decline_id !== "string" || !uuid.test(row.decline_id)
      || typeof row.recipient_user_id !== "string" || !uuid.test(row.recipient_user_id)
      || typeof row.recipient_contact_id !== "string" || !uuid.test(row.recipient_contact_id)
      || typeof row.queued_at !== "string" || !queuedAt.test(row.queued_at) || !Number.isFinite(Date.parse(row.queued_at))
      || !validStates.has(row.state)) return false;
    const key = row.decline_id + ":" + row.recipient_user_id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function remapPeerDutyDeclineSnapshot(snapshot: Snapshot, userIds: ReadonlyMap<string, string>): Snapshot {
  return { enabled: snapshot.enabled, receipts: snapshot.receipts.map(row => {
    const recipient = userIds.get(row.recipient_user_id);
    if (!recipient) throw new Error("A peer duty email recipient has no matching standby account.");
    return { ...row, recipient_user_id: recipient };
  }).sort((a, b) => a.decline_id.localeCompare(b.decline_id) || a.recipient_user_id.localeCompare(b.recipient_user_id)) };
}

export async function restorePeerDutyDeclineSnapshot(db: Db, departmentId: string, snapshot: Snapshot) {
  await writeSettings(db, departmentId, snapshot.enabled);
  await db.query("DELETE FROM module_notification_peer_duty_declines WHERE department_id=$1", [departmentId]);
  if (snapshot.receipts.length) await db.query(`
    INSERT INTO module_notification_peer_duty_declines(department_id,decline_id,recipient_user_id,recipient_contact_id,queued_at,state)
    SELECT $1,decline_id,recipient_user_id,recipient_contact_id,queued_at,state
    FROM jsonb_to_recordset($2::jsonb) row(decline_id uuid,recipient_user_id uuid,recipient_contact_id uuid,queued_at timestamptz,state text)`,
  [departmentId, JSON.stringify(snapshot.receipts)]);
}
