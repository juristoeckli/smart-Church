import type { UserLanguage } from "@smart-church/contracts";
import type { Pool, PoolClient } from "pg";
import { staffingCategoryKey } from "../../event-staffing-categories.js";
import type { EmailConnector, ModuleServerContext } from "../module-sdk.js";
import { renderNotificationEmail } from "./email-templates.js";
import { eventStaffMailOrigin } from "./event-staff-mail.js";
import { churchToolsWatchSourceRef, type ChurchToolsStaffingWatchPosition } from "../../event-churchtools-staffing-watch.js";

type Batch = { department_id: string; user_id: string; staffing_role_id: string; mode: "instant" | "digest"; due_at: string };
type Recipient = { email: string; language: UserLanguage; manager: boolean; role_category: string };
type VisibleEvent = { event_id: string; title: string; total: number };
type LockDepartment = ModuleServerContext["lockDepartmentForWrite"];
const batchFilter = "job.department_id=$1 AND job.user_id=$2 AND job.staffing_role_id=$3 AND job.mode=$4 AND job.due_at=$5::timestamptz";
const claimFilter = batchFilter + " AND job.state='claimed' AND job.claimed_at=$6::timestamptz";

const copy: Record<UserLanguage, { title: string; body: string; event: string; more: string }> = {
  en: { title: "Event staffing update", body: "Staffing changed for a role you follow. Sign in to see the current schedule.",
    event: "Open event", more: "More affected events are listed in Services & Events." },
  de: { title: "Änderung der Eventbesetzung", body: "Bei einem abonnierten Dienst hat sich die Besetzung geändert. Melde dich an, um den aktuellen Dienstplan zu sehen.",
    event: "Anlass öffnen", more: "Weitere betroffene Anlässe findest du unter Gottesdienste und Events." },
  fr: { title: "Mise à jour des services", body: "L’affectation à un rôle que vous suivez a changé. Connectez-vous pour consulter le planning à jour.",
    event: "Ouvrir l’événement", more: "Les autres événements concernés figurent dans Services et événements." },
  it: { title: "Aggiornamento dei ruoli", body: "L’assegnazione di un ruolo che segui è cambiata. Accedi per vedere il programma attuale.",
    event: "Apri l’evento", more: "Gli altri eventi interessati sono elencati in Servizi ed eventi." },
};

const expired = `(job.state='pending' AND job.due_at<now()-interval '1 day')
  OR (job.state='claimed' AND job.claimed_at<now()-interval '15 minutes')`;
const terminal = "job.state IN ('sent','skipped','uncertain') AND job.created_at<now()-interval '14 days'";

async function cleanJobs(pool: Pool, siteIds: string[], lockDepartmentForWrite: LockDepartment) {
  if (!siteIds.length) return;
  const { rows: sites } = await pool.query<{ department_id: string }>(`
    SELECT DISTINCT department_id FROM service_staffing_role_watch_jobs job
    WHERE department_id=ANY($1::uuid[]) AND ((${expired}) OR (${terminal}))
    ORDER BY department_id LIMIT 20`, [siteIds]);
  for (const site of sites) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (await lockDepartmentForWrite(client, site.department_id)) {
        await client.query(`
          UPDATE service_staffing_role_watch_jobs job SET state=CASE WHEN job.state='claimed' THEN 'uncertain' ELSE 'skipped' END
          WHERE id IN (SELECT job.id FROM service_staffing_role_watch_jobs job WHERE job.department_id=$1 AND (${expired})
            ORDER BY job.due_at,job.id LIMIT 500 FOR UPDATE SKIP LOCKED)`, [site.department_id]);
        await client.query(`
          DELETE FROM service_staffing_role_watch_jobs
          WHERE id IN (SELECT job.id FROM service_staffing_role_watch_jobs job WHERE job.department_id=$1 AND (${terminal})
            ORDER BY job.created_at,job.id LIMIT 500 FOR UPDATE SKIP LOCKED)`, [site.department_id]);
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  }
}

async function claimBatch(client: PoolClient, batch: Batch, lockDepartmentForWrite: LockDepartment) {
  await client.query("BEGIN");
  if (!await lockDepartmentForWrite(client, batch.department_id)) {
    await client.query("ROLLBACK");
    return null;
  }
  const key = [batch.department_id, batch.user_id, batch.staffing_role_id, batch.mode, batch.due_at];
  const { rows: [lock] } = await client.query<{ acquired: boolean }>(
    "SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS acquired", ["staffing-role-watch-batch:" + key.join(":")]);
  if (!lock?.acquired) {
    await client.query("ROLLBACK");
    return null;
  }
  // Committing before the email prevents retrying a provider request with an unknown outcome.
  const { rows: [claim] } = await client.query<{ claimed_at: string }>(`
    WITH changed AS (
      UPDATE service_staffing_role_watch_jobs job SET state='claimed',claimed_at=statement_timestamp()
      WHERE ${batchFilter} AND job.state='pending' AND job.due_at<=now() AND job.due_at>=now()-interval '1 day'
      RETURNING job.claimed_at
    )
    SELECT to_char(claimed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS claimed_at FROM changed LIMIT 1`, key);
  await client.query("COMMIT");
  return claim ? [...key, claim.claimed_at] : null;
}

async function readRecipient(client: PoolClient, batch: Batch) {
  const { rows: [recipient] } = await client.query<Recipient>(`
    SELECT btrim(account.email) AS email,account.language,
      (member.role='site_admin' OR COALESCE('events_manage'=ANY(member.permissions),false)) AS manager,
      role.category AS role_category
    FROM service_staffing_role_subscriptions subscription
    JOIN department_memberships member ON member.department_id=subscription.department_id AND member.user_id=subscription.user_id
    JOIN service_staffing_roles role ON role.department_id=subscription.department_id AND role.id=subscription.staffing_role_id
    JOIN app_users account ON account.id=member.user_id
    JOIN module_notification_preferences preference ON preference.department_id=member.department_id AND preference.user_id=member.user_id
    WHERE subscription.department_id=$1 AND subscription.user_id=$2 AND subscription.staffing_role_id=$3 AND subscription.mode=$4
      AND role.archived_at IS NULL AND account.is_enabled AND NOT account.is_service_user
      AND NOT (account.must_change_password AND account.can_change_password)
      AND preference.email_notifications_enabled AND NULLIF(btrim(account.email),'') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM module_notification_email_suppressions suppression WHERE suppression.email=lower(btrim(account.email)))
    FOR SHARE OF subscription,member,role,account,preference`,
  [batch.department_id, batch.user_id, batch.staffing_role_id, batch.mode]);
  return recipient;
}

async function eventsWithOnlyHiddenPositions(client: PoolClient, key: string[], hidden: ReadonlySet<string>) {
  const { rows } = await client.query<{ id: string; categories: Array<string | null> }>(`
    SELECT event.id,ARRAY(
      SELECT slot.item->>'category'
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(event.positions)='array' THEN event.positions ELSE '[]'::jsonb END) slot(item)
      WHERE lower(slot.item->>'staffingRoleId')=$3::uuid::text
        AND slot.item->>'churchToolsManaged' IS DISTINCT FROM 'true'
        AND NULLIF(slot.item->>'churchToolsAgendaGroup','') IS NULL
        AND NULLIF(slot.item->>'sourceAssigneeName','') IS NULL
        AND NULLIF(slot.item->>'sourcePastorName','') IS NULL
        AND NULLIF(slot.item->>'sourceResponseStatus','') IS NULL
    ) AS categories
    FROM service_events event
    WHERE event.department_id=$1 AND EXISTS (
      SELECT FROM service_staffing_role_watch_jobs job WHERE ${claimFilter} AND job.event_id=event.id
    )
    ORDER BY event.id FOR SHARE OF event`, key);
  return rows.filter(event => event.categories.length && event.categories.every(category => hidden.has(staffingCategoryKey(category))))
    .map(event => event.id);
}

async function eligibleChurchToolsJobs(client: PoolClient, key: string[], hidden: ReadonlySet<string>) {
  const { rows: [storage] } = await client.query<{ ready: boolean }>(`
    SELECT to_regclass('public.churchtools_event_staffing_role_mappings') IS NOT NULL
       AND EXISTS (SELECT 1 FROM service_staffing_role_watch_jobs job
         WHERE ${claimFilter} AND job.source_service_ref IS NOT NULL) AS ready`, key);
  if (!storage?.ready) return [];
  const { rows } = await client.query<{
    id: string; source_service_ref: string; category_key: string; positions: ChurchToolsStaffingWatchPosition[] | null;
  }>(`
    SELECT job.id,job.source_service_ref,job.category_key,event.positions
    FROM service_staffing_role_watch_jobs job
    JOIN churchtools_event_staffing_role_mappings mapping ON mapping.department_id=job.department_id
      AND mapping.staffing_role_id=job.staffing_role_id AND mapping.source_service_ref=job.source_service_ref
      AND mapping.updated_at<=job.created_at
    JOIN churchtools_sync_settings settings ON settings.department_id=mapping.department_id
      AND settings.instance_url=mapping.instance_url AND settings.enabled
    JOIN service_events event ON event.department_id=job.department_id AND event.id=job.event_id
    WHERE ${claimFilter} AND (event.source_system IS NULL OR event.source_system='churchtools')
    ORDER BY event.id,job.id FOR SHARE OF settings,mapping,event`, key);
  return rows.filter(job => !hidden.has(job.category_key)
    && Array.isArray(job.positions) && job.positions.some(position =>
      churchToolsWatchSourceRef(position) === job.source_service_ref && staffingCategoryKey(position.category) === job.category_key))
    .map(job => job.id);
}

async function readEligibleEvents(client: PoolClient, key: string[], recipient: Recipient, hasRedundancy: boolean) {
  const siteId = key[0];
  const { rows: [site] } = await client.query<{ zone: string }>(`
    SELECT COALESCE(zone.name,'UTC') AS zone FROM departments site
    LEFT JOIN pg_timezone_names zone ON zone.name=site.time_zone WHERE site.id=$1 FOR SHARE OF site`, [siteId]);
  if (!site) return [];
  const hidden = new Set<string>();
  if (!recipient.manager) {
    const { rows } = await client.query<{ category_key: string; member_visible: boolean }>(
      "SELECT category_key,member_visible FROM service_staffing_categories WHERE department_id=$1 FOR SHARE", [siteId]);
    for (const row of rows) if (!row.member_visible) hidden.add(row.category_key);
    if (hidden.has(staffingCategoryKey(recipient.role_category))) return [];
  }
  const hiddenEvents = hidden.size ? await eventsWithOnlyHiddenPositions(client, key, hidden) : [];
  const churchToolsJobs = await eligibleChurchToolsJobs(client, key, hidden);
  const { rows: events } = await client.query<VisibleEvent>(`
    WITH eligible AS MATERIALIZED (
      SELECT job.id,event.id AS event_id,event.title,event.event_date,event.start_time
      FROM service_staffing_role_watch_jobs job
      JOIN service_events event ON event.department_id=job.department_id AND event.id=job.event_id
      ${hasRedundancy ? "LEFT JOIN sync_site_redundancy redundancy ON redundancy.department_id=job.department_id" : ""}
      WHERE ${claimFilter}
        AND event.cancelled_at IS NULL
        AND ((job.source_service_ref IS NULL AND event.source_system IS NULL
               AND job.category_key<>ALL($8::text[]) AND event.id<>ALL($9::uuid[])) OR job.id=ANY($10::uuid[]))
        AND ((event.is_all_day AND event.event_date>=(statement_timestamp() AT TIME ZONE $7)::date)
          OR (NOT event.is_all_day AND (event.event_date+event.start_time) AT TIME ZONE $7>statement_timestamp()))
        ${hasRedundancy ? "AND (redundancy.promoted_at IS NULL OR job.created_at>=redundancy.promoted_at)" : ""}
      FOR UPDATE OF job FOR SHARE OF event
    ), skipped AS (
      UPDATE service_staffing_role_watch_jobs job SET state='skipped'
      WHERE ${claimFilter} AND NOT EXISTS(SELECT FROM eligible WHERE eligible.id=job.id)
    ), events AS (
      SELECT DISTINCT event_id,title,event_date,start_time FROM eligible
    )
    SELECT event_id,title,count(*) OVER()::int AS total FROM events ORDER BY event_date,start_time,event_id LIMIT 12`,
  [...key, site.zone, [...hidden], hiddenEvents, churchToolsJobs]);
  return events;
}

export async function deliverStaffingRoleWatchEmails(pool: Pool, departmentIds: string[], email: EmailConnector,
  lockDepartmentForWrite: LockDepartment, webOrigin?: string, maintenanceDepartmentIds = departmentIds) {
  await cleanJobs(pool, maintenanceDepartmentIds, lockDepartmentForWrite);
  const origin = eventStaffMailOrigin(webOrigin);
  if (!departmentIds.length || !origin) return;
  const { rows: batches } = await pool.query<Batch>(`
    SELECT department_id,user_id,staffing_role_id,mode,
      to_char(due_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS due_at
    FROM service_staffing_role_watch_jobs
    WHERE department_id=ANY($1::uuid[]) AND state='pending' AND due_at BETWEEN now()-interval '1 day' AND now()
    GROUP BY department_id,user_id,staffing_role_id,mode,service_staffing_role_watch_jobs.due_at
    ORDER BY service_staffing_role_watch_jobs.due_at,department_id,user_id,staffing_role_id,mode LIMIT 20`, [departmentIds]);
  if (!batches.length) return;
  const { rows: [storage] } = await pool.query<{ redundancy: boolean }>(
    "SELECT to_regclass('public.sync_site_redundancy') IS NOT NULL AS redundancy");

  for (const batch of batches) {
    const client = await pool.connect();
    try {
      const key = await claimBatch(client, batch, lockDepartmentForWrite);
      if (!key) continue;
      await client.query("BEGIN");
      if (!await lockDepartmentForWrite(client, batch.department_id)) {
        await client.query("ROLLBACK");
        continue;
      }
      const recipient = await readRecipient(client, batch);
      const events = recipient ? await readEligibleEvents(client, key, recipient, storage.redundancy) : [];
      let state = "skipped";
      if (recipient && events.length) {
        const language = Object.hasOwn(copy, recipient.language) ? recipient.language : "en";
        const text = copy[language];
        const body = events[0].total > events.length ? text.body + "\n\n" + text.more : text.body;
        const links = events.map(event => ({
          label: text.event + " · " + event.title,
          url: origin + "/#services-events/" + batch.department_id + "/" + event.event_id,
        }));
        const message = renderNotificationEmail(text.title, body, origin, language, undefined, links);
        // Read suppression again after any waits for current roles, preferences or events.
        const suppressed = await client.query("SELECT 1 FROM module_notification_email_suppressions WHERE email=lower($1)", [recipient.email]);
        if (!suppressed.rowCount) {
          try {
            await email.send({ recipientEmail: recipient.email, ...message }, batch.department_id);
            state = "sent";
          } catch { state = "uncertain"; }
        }
      }
      await client.query(`UPDATE service_staffing_role_watch_jobs job SET state=$7 WHERE ${claimFilter}`, [...key, state]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  }
}
