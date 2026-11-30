import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import type { ModuleServerContext } from "./modules/module-sdk.js";

const settingsPath = "/api/events/open-duty-digest";

type Context = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;
  validateMutation: ModuleServerContext["validateMutation"];
  lockDepartmentForWrite: ModuleServerContext["lockDepartmentForWrite"];
  emailAvailable: (departmentId: string) => Promise<boolean>;
};

export function registerOpenDutyDigest(app: FastifyInstance, context: Context) {
  async function location(request: FastifyRequest, reply: FastifyReply) {
    reply.header("Cache-Control", "private, no-store");
    if (!context.pool || !context.available()) {
      reply.code(503).send({ error: "Open duty email settings are unavailable." });
      return null;
    }
    return context.resolveScope(request, reply);
  }

  async function canDeliver(departmentId: string, userId: string) {
    if (!await context.emailAvailable(departmentId).catch(() => false)) return false;
    const account = await context.pool!.query(`SELECT 1 FROM app_users account WHERE account.id=$1
      AND account.is_enabled AND NOT account.must_change_password AND NOT account.is_service_user
      AND NULLIF(btrim(account.email),'') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM module_notification_email_suppressions WHERE email=lower(btrim(account.email)))`, [userId]).catch(() => undefined);
    return Boolean(account?.rowCount);
  }

  app.get(settingsPath, async (request, reply) => {
    const departmentId = await location(request, reply);
    if (!departmentId) return reply;
    const result = await context.pool!.query<{ group_ids: string[] }>(
      "SELECT group_ids FROM open_duty_digest_subscriptions WHERE department_id=$1 AND user_id=$2",
      [departmentId, request.authenticatedUser!.id],
    );
    return { groupIds: result.rows[0]?.group_ids ?? [], emailAvailable: await canDeliver(departmentId, request.authenticatedUser!.id) };
  });

  app.put<{ Body: { groupIds: string[] } }>(settingsPath, {
    schema: { body: { type: "object", additionalProperties: false, required: ["groupIds"], properties: {
      groupIds: { type: "array", maxItems: 20, uniqueItems: true, items: { type: "string", format: "uuid" } },
    } } },
  }, async (request, reply) => {
    const departmentId = await location(request, reply);
    if (!departmentId || !context.validateMutation(request, reply)) return reply;
    const userId = request.authenticatedUser!.id;
    const groupIds = request.body.groupIds.map(id => id.toLowerCase()).sort();
    if (new Set(groupIds).size !== groupIds.length) return reply.code(400).send({ error: "Select each group only once." });
    const client = await context.pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const manager = await client.query(`SELECT user_id FROM department_memberships WHERE department_id=$1 AND user_id=$2
        AND (role='site_admin' OR 'events_manage'=ANY(permissions)) FOR SHARE`, [departmentId, userId]);
      if (!manager.rowCount) {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "Event management access is required." });
      }
      await client.query(`INSERT INTO open_duty_digest_subscriptions(department_id,user_id) VALUES($1,$2)
        ON CONFLICT DO NOTHING`, [departmentId, userId]);
      const saved = await client.query<{ group_ids: string[] }>(
        "SELECT group_ids FROM open_duty_digest_subscriptions WHERE department_id=$1 AND user_id=$2 FOR UPDATE", [departmentId, userId],
      );
      const additions = groupIds.filter(id => !saved.rows[0].group_ids.includes(id));
      if (additions.length) {
        const eligible = await client.query(`SELECT id FROM church_groups WHERE department_id=$1 AND id=ANY($2::uuid[])
          AND status='active' ORDER BY id FOR SHARE`, [departmentId, additions]);
        if (eligible.rowCount !== additions.length) {
          await client.query("ROLLBACK");
          return reply.code(400).send({ error: "Select active groups from this location." });
        }
      }
      await client.query("UPDATE open_duty_digest_subscriptions SET group_ids=$3 WHERE department_id=$1 AND user_id=$2", [departmentId, userId, groupIds]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
    return { groupIds, emailAvailable: await canDeliver(departmentId, userId) };
  });
}

const pendingRecipients = `
  SELECT subscription.department_id,subscription.user_id,subscription.group_ids,
    lower(btrim(account.email)) AS email, account.language,
    clock.week::text AS week, clock.local_now::text AS local_now, COALESCE(zone.name,'UTC') AS time_zone,
    CASE WHEN subscription.attempt_week=clock.week THEN subscription.attempt_count ELSE 0 END AS attempts
  FROM open_duty_digest_subscriptions subscription
  JOIN department_memberships member USING (department_id,user_id)
  JOIN app_users account ON account.id=member.user_id
  JOIN departments department ON department.id=subscription.department_id
  LEFT JOIN pg_timezone_names zone ON zone.name=department.time_zone
  CROSS JOIN LATERAL (SELECT now() AT TIME ZONE COALESCE(zone.name,'UTC') AS local_now) time
  CROSS JOIN LATERAL (SELECT time.local_now,date_trunc('week',time.local_now)::date AS week) clock
  WHERE cardinality(subscription.group_ids)>0 AND subscription.processed_week IS DISTINCT FROM clock.week
    AND clock.local_now >= clock.week + time '08:00'
    AND (subscription.attempt_week IS DISTINCT FROM clock.week OR subscription.next_attempt_at <= now())
    AND (member.role='site_admin' OR 'events_manage'=ANY(member.permissions))
    AND account.is_enabled AND NOT account.must_change_password AND NOT account.is_service_user AND NULLIF(btrim(account.email),'') IS NOT NULL`;

type DigestRecipient = {
  department_id: string; user_id: string; group_ids: string[]; email: string; language: string;
  week: string; local_now: string; time_zone: string; attempts: number;
};
type DutyActivity = { title: string; date: string; time: string; role: string; status: "open" | "declined" | "swapped" };

const openDuties = `
  WITH accepted_swap_assignments AS MATERIALIZED (
    SELECT assignment.event_id,assignment.position_index,assignment.contact_id
    FROM event_position_swap_requests swap
    JOIN service_events source ON source.id=swap.event_id AND source.department_id=$1
      AND source.source_system IS NULL
    JOIN service_events target ON target.id=COALESCE(swap.target_event_id,swap.event_id) AND target.department_id=$1
      AND target.source_system IS NULL
    JOIN contacts requester ON requester.id=swap.requester_contact_id AND requester.department_id=$1
    JOIN contacts partner ON partner.id=swap.target_contact_id AND partner.department_id=$1
    CROSS JOIN LATERAL (VALUES
      (source.id,swap.from_position_index,partner.id,partner.archived_at IS NULL),
      (target.id,swap.to_position_index,requester.id,requester.archived_at IS NULL)
    ) assignment(event_id,position_index,contact_id,contact_active)
    WHERE swap.status='accepted' AND requester.id<>partner.id AND assignment.contact_active
      AND swap.responded_at>=swap.created_at
      AND swap.responded_at BETWEEN (($3::timestamp - interval '7 days') AT TIME ZONE $4) AND now()
      -- The swap records a departure for the previous assignee, so check only the incoming assignee's history.
      AND NOT EXISTS (
        SELECT 1 FROM event_staffing_request_history history
        WHERE history.department_id=$1 AND history.event_id=assignment.event_id
          AND history.position_index=assignment.position_index AND history.contact_id=assignment.contact_id
          AND history.recorded_at>swap.responded_at AND history.status IN ('cleared','reassigned')
      )
  )
  SELECT event.title,event.event_date::text AS date,
    CASE WHEN event.is_all_day THEN '' ELSE to_char(event.start_time,'HH24:MI') END AS time,
    btrim(position.item->>'name') AS role, activity.status
  FROM service_events event
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(event.positions)='array' THEN event.positions ELSE '[]'::jsonb END)
    WITH ORDINALITY position(item,ordinal)
  LEFT JOIN event_position_responses response ON response.event_id=event.id AND response.position_index=position.ordinal-1
    AND response.contact_id::text=lower(position.item->>'contactId')
  CROSS JOIN LATERAL (SELECT CASE
    WHEN COALESCE(response.status,position.item->>'sourceResponseStatus','')='declined' THEN 'declined'
    WHEN NULLIF(position.item->>'contactId','') IS NULL
      AND NULLIF(btrim(position.item->>'guestAssigneeName'),'') IS NULL
      AND NULLIF(btrim(position.item->>'sourceAssigneeName'),'') IS NULL
      AND NULLIF(btrim(position.item->>'sourcePastorName'),'') IS NULL THEN 'open'
    WHEN event.source_system IS NULL
      AND position.item->>'churchToolsManaged' IS DISTINCT FROM 'true'
      AND position.item->>'churchToolsAgendaGroup' IS NULL
      AND NULLIF(position.item->>'sourceAssigneeName','') IS NULL
      AND NULLIF(position.item->>'sourcePastorName','') IS NULL
      AND NULLIF(position.item->>'sourceResponseStatus','') IS NULL
      AND EXISTS (SELECT 1 FROM accepted_swap_assignments assignment
        WHERE assignment.event_id=event.id AND assignment.position_index=position.ordinal-1
          AND assignment.contact_id::text=lower(position.item->>'contactId')) THEN 'swapped'
  END AS status) activity
  WHERE event.department_id=$1 AND event.cancelled_at IS NULL
    AND event.event_date BETWEEN $3::timestamp::date AND $3::timestamp::date+6
    AND (event.is_all_day OR event.event_date+event.start_time>$3::timestamp)
    AND NULLIF(btrim(position.item->>'name'),'') IS NOT NULL
    AND activity.status IS NOT NULL
    AND EXISTS (SELECT 1 FROM service_staffing_role_candidate_groups link
      JOIN church_groups candidate ON candidate.department_id=link.department_id AND candidate.id=link.group_id AND candidate.status='active'
      WHERE link.department_id=$1 AND link.group_id=ANY($2::uuid[])
        AND link.staffing_role_id::text=lower(position.item->>'staffingRoleId'))
  ORDER BY event.event_date,event.start_time,event.id,position.ordinal LIMIT 101`;

const copy = {
  en: { subject: "Open volunteer duties this week", open: "Unfilled", declined: "Declined", swapped: "Swapped", allDay: "All day", more: "Open Services & Events to see additional duties." },
  de: { subject: "Offene Dienste in dieser Woche", open: "Unbesetzt", declined: "Abgesagt", swapped: "Getauscht", allDay: "Ganztägig", more: "Öffne Gottesdienste & Veranstaltungen für weitere Dienste." },
  fr: { subject: "Services à pourvoir cette semaine", open: "À pourvoir", declined: "Refusé", swapped: "Échangé", allDay: "Toute la journée", more: "Ouvrez Services et événements pour voir les autres services." },
  it: { subject: "Ruoli da coprire questa settimana", open: "Da coprire", declined: "Rifiutato", swapped: "Scambiato", allDay: "Tutto il giorno", more: "Apri Servizi ed eventi per vedere gli altri ruoli." },
} as const;

export async function deliverOpenDutyDigests(pool: Pool, departmentIds: string[], email: ModuleServerContext["email"],
  lockDepartment: ModuleServerContext["lockDepartmentForWrite"], webOrigin?: string) {
  if (!departmentIds.length) return;
  let eventsUrl: string | undefined;
  try { if (webOrigin) eventsUrl = new URL("/#services-events", webOrigin).href; } catch { /* The digest can be delivered without a website link. */ }
  const candidates = await pool.query<Pick<DigestRecipient, "department_id" | "user_id">>(
    `${pendingRecipients} AND subscription.department_id=ANY($1::uuid[])
      ORDER BY subscription.processed_week NULLS FIRST,subscription.department_id,subscription.user_id LIMIT 20`, [departmentIds],
  );
  for (const candidate of candidates.rows) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { department_id: departmentId, user_id: userId } = candidate;
      if (!await lockDepartment(client, departmentId)) {
        await client.query("ROLLBACK");
        continue;
      }
      const { rows: [recipient] } = await client.query<DigestRecipient>(
        `${pendingRecipients} AND subscription.department_id=$1 AND subscription.user_id=$2
          FOR UPDATE OF subscription SKIP LOCKED FOR SHARE OF member,account`, [departmentId, userId],
      );
      if (!recipient) {
        await client.query("ROLLBACK");
        continue;
      }
      const suppressed = await client.query("SELECT 1 FROM module_notification_email_suppressions WHERE email=$1", [recipient.email]);
      const duties = suppressed.rowCount ? [] : (await client.query<DutyActivity>(
        openDuties, [departmentId, recipient.group_ids, recipient.local_now, recipient.time_zone],
      )).rows;
      let retry = false;
      if (duties.length) {
        const language = Object.hasOwn(copy, recipient.language) ? recipient.language as keyof typeof copy : "en";
        const labels = copy[language];
        const lines = duties.slice(0, 100).map(duty =>
          `${duty.date} · ${duty.time || labels.allDay} · ${duty.title} · ${duty.role} (${labels[duty.status]})`);
        if (duties.length > lines.length) lines.push("", labels.more);
        if (eventsUrl) lines.push("", eventsUrl);
        try {
          await email.send({ recipientEmail: recipient.email, subject: labels.subject, text: lines.join("\n") }, departmentId);
        } catch {
          retry = recipient.attempts + 1 < 5;
        }
      }
      await client.query(`UPDATE open_duty_digest_subscriptions
        SET attempt_week=$3,attempt_count=$4,
          processed_week=CASE WHEN $5::boolean THEN processed_week ELSE $3 END,
          next_attempt_at=CASE WHEN $5 THEN now()+interval '30 minutes' ELSE NULL END
        WHERE department_id=$1 AND user_id=$2`, [departmentId, userId, recipient.week, recipient.attempts + 1, retry]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  }
}
