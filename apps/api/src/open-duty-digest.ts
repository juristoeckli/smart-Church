import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import type { ModuleServerContext } from "./modules/module-sdk.js";
import { canViewStaffingPosition, readStaffingCategoryMap } from "./event-staffing-categories.js";

const settingsPath = "/api/events/open-duty-digest";
const subscriptionGroupLimit = 20;
const managesEvents = "(member.role='site_admin' OR 'events_manage'=ANY(member.permissions))";
const activeGroup = "COALESCE(to_jsonb(candidate)->>'status','active')='active'";
const leadGroups = `FROM service_staffing_roles role
  JOIN church_groups candidate ON candidate.department_id=role.department_id AND ${activeGroup}
  JOIN service_staffing_role_candidate_groups link ON link.department_id=role.department_id
    AND link.staffing_role_id=role.id AND link.group_id=candidate.id
  JOIN group_members leadership ON leadership.group_id=candidate.id
    AND leadership.status='active' AND regexp_replace(lower(leadership.role),'[^a-z]','','g')
      IN ('leader','coleader','groupowner','groupmanager')
  JOIN contacts leader_contact ON leader_contact.id=leadership.contact_id AND leader_contact.department_id=candidate.department_id
    AND role.archived_at IS NULL`;
const ownContact = "leader_contact.id=member.contact_id AND leader_contact.department_id=member.department_id AND leader_contact.archived_at IS NULL";
type GroupChoice = { id: string; name: string };
type Query = Pick<PoolClient, "query">;

async function readLeaderGroups(db: Query, departmentId: string, userId: string, selected: readonly string[] | null = null, lock = false) {
  const { rows } = await db.query<GroupChoice>(`SELECT candidate.id,candidate.name ${leadGroups}
    JOIN department_memberships member ON ${ownContact}
    WHERE member.department_id=$1 AND member.user_id=$2 AND ($3::uuid[] IS NULL OR candidate.id=ANY($3))
      AND smart_church_group_visible(candidate.id,candidate.department_id,member.user_id)
    ORDER BY role.id,candidate.id ${lock ? "FOR SHARE OF role,candidate,link,leadership,leader_contact" : ""}`,
  [departmentId, userId, selected]);
  return [...new Map(rows.map(group => [group.id, group])).values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

async function readManagerGroups(db: Query, departmentId: string, userId: string) {
  return (await db.query<GroupChoice>(`SELECT candidate.id,candidate.name FROM church_groups candidate
    WHERE candidate.department_id=$1 AND ${activeGroup} AND smart_church_group_visible(candidate.id,candidate.department_id,$2)
    ORDER BY lower(candidate.name),candidate.id`, [departmentId, userId])).rows;
}

async function visibleDigestGroupIds(db: Query, departmentId: string, userId: string, groupIds: string[]) {
  const { rows } = await db.query<{ id: string }>(`SELECT id FROM unnest($3::uuid[]) AS selection(id)
    WHERE smart_church_group_visible(id,$1,$2)`, [departmentId, userId, groupIds]);
  return rows.map(row => row.id);
}

async function readDigestMembership(db: Query, departmentId: string, userId: string, lock = false) {
  const { rows: [membership] } = await db.query<{ manager: boolean }>(`SELECT ${managesEvents} AS manager
    FROM department_memberships member WHERE member.department_id=$1 AND member.user_id=$2 ${lock ? "FOR SHARE OF member" : ""}`, [departmentId, userId]);
  return membership;
}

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
    const userId = request.authenticatedUser!.id;
    const manager = (await readDigestMembership(context.pool!, departmentId, userId))?.manager === true;
    const eligibleGroups = manager ? await readManagerGroups(context.pool!, departmentId, userId) : await readLeaderGroups(context.pool!, departmentId, userId);
    if (!manager && !eligibleGroups.length) return { groupIds: [], emailAvailable: false, eligibleGroups };
    const { rows: [saved] } = await context.pool!.query<{ group_ids: string[] }>(
      "SELECT group_ids FROM open_duty_digest_subscriptions WHERE department_id=$1 AND user_id=$2", [departmentId, userId]);
    const eligible = new Set(eligibleGroups.map(group => group.id));
    const savedIds = saved?.group_ids ?? [];
    const groupIds = manager
      ? await visibleDigestGroupIds(context.pool!, departmentId, userId, savedIds)
      : savedIds.filter(groupId => eligible.has(groupId));
    return { groupIds, emailAvailable: await canDeliver(departmentId, userId), eligibleGroups };
  });

  app.put<{ Body: { groupIds: string[] } }>(settingsPath, {
    schema: { body: { type: "object", additionalProperties: false, required: ["groupIds"], properties: {
      groupIds: { type: "array", maxItems: subscriptionGroupLimit, uniqueItems: true, items: { type: "string", format: "uuid" } },
    } } },
  }, async (request, reply) => {
    const departmentId = await location(request, reply);
    if (!departmentId || !context.validateMutation(request, reply)) return reply;
    const userId = request.authenticatedUser!.id;
    const groupIds = request.body.groupIds.map(id => id.toLowerCase()).sort();
    if (new Set(groupIds).size !== groupIds.length) return reply.code(400).send({ error: "Select each group only once." });
    const client = await context.pool!.connect();
    let eligibleGroups: GroupChoice[];
    let manager: boolean;
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const membership = await readDigestMembership(client, departmentId, userId, true);
      if (!membership) {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "Access to this location is required." });
      }
      manager = membership.manager;
      if (groupIds.length) await client.query(`INSERT INTO open_duty_digest_subscriptions(department_id,user_id) VALUES($1,$2)
        ON CONFLICT DO NOTHING`, [departmentId, userId]);
      const saved = await client.query<{ group_ids: string[] }>(
        "SELECT group_ids FROM open_duty_digest_subscriptions WHERE department_id=$1 AND user_id=$2 FOR UPDATE", [departmentId, userId],
      );
      eligibleGroups = manager ? await readManagerGroups(client, departmentId, userId) : await readLeaderGroups(client, departmentId, userId, null, true);
      const savedIds = saved.rows[0]?.group_ids ?? [];
      const visibleSavedIds = new Set(await visibleDigestGroupIds(client, departmentId, userId, savedIds));
      if (manager) {
        const additions = groupIds.filter(id => !visibleSavedIds.has(id));
        const active = additions.length ? await client.query(`SELECT candidate.id FROM church_groups candidate
          WHERE candidate.department_id=$1 AND candidate.id=ANY($2::uuid[]) AND ${activeGroup}
            AND smart_church_group_visible(candidate.id,candidate.department_id,$3) ORDER BY candidate.id FOR SHARE`,
        [departmentId, additions, userId]) : { rowCount: 0 };
        if (active.rowCount !== additions.length) {
          await client.query("ROLLBACK");
          return reply.code(400).send({ error: "Select active groups from this location." });
        }
      } else {
        const eligible = new Set(eligibleGroups.map(group => group.id));
        if (groupIds.some(groupId => !eligible.has(groupId))) {
          await client.query("ROLLBACK");
          return reply.code(403).send({ error: "Select active groups you lead that are linked to a staffing role." });
        }
      }
      const hiddenIds = savedIds.filter(id => !visibleSavedIds.has(id)).slice(0, subscriptionGroupLimit - groupIds.length);
      await client.query("UPDATE open_duty_digest_subscriptions SET group_ids=$3 WHERE department_id=$1 AND user_id=$2",
        [departmentId, userId, [...hiddenIds, ...groupIds].sort()]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
    return { groupIds, emailAvailable: (manager || eligibleGroups.length > 0) && await canDeliver(departmentId, userId), eligibleGroups };
  });
}

const pendingRecipients = `
  SELECT subscription.department_id,subscription.user_id,subscription.group_ids,${managesEvents} AS manager,member.contact_id,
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
    AND (${managesEvents} OR EXISTS (SELECT 1 ${leadGroups} WHERE ${ownContact} AND candidate.id=ANY(subscription.group_ids)
      AND smart_church_group_visible(candidate.id,candidate.department_id,member.user_id)))
    AND account.is_enabled AND NOT account.must_change_password AND NOT account.is_service_user AND NULLIF(btrim(account.email),'') IS NOT NULL`;

type DigestRecipient = {
  department_id: string; user_id: string; group_ids: string[]; email: string; language: string;
  week: string; local_now: string; time_zone: string; attempts: number; manager: boolean; contact_id: string | null;
};
type DutyActivity = { title: string; date: string; time: string; role: string; status: "open" | "declined" | "swapped";
  category: string | null; own_assignment: boolean | null };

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
    btrim(position.item->>'name') AS role, activity.status, position.item->>'category' AS category,
    lower(position.item->>'contactId')=$6::text AS own_assignment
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
      JOIN church_groups candidate ON candidate.department_id=link.department_id AND candidate.id=link.group_id AND ${activeGroup}
      JOIN service_staffing_roles role ON role.department_id=link.department_id AND role.id=link.staffing_role_id
      WHERE link.department_id=$1 AND link.group_id=ANY($2::uuid[])
        AND ($7::boolean OR role.archived_at IS NULL)
        AND link.staffing_role_id::text=lower(position.item->>'staffingRoleId'))
  ORDER BY event.event_date,event.start_time,event.id,position.ordinal LIMIT 101 OFFSET $5`;

async function loadDigestDuties(client: PoolClient, recipient: DigestRecipient, groupIds: string[]) {
  if (!groupIds.length) return [];
  const categories = recipient.manager ? null : await readStaffingCategoryMap(client, recipient.department_id);
  const duties: DutyActivity[] = [];
  for (let offset = 0; duties.length < 101; offset += 101) {
    const { rows } = await client.query<DutyActivity>(openDuties, [recipient.department_id, groupIds,
      recipient.local_now, recipient.time_zone, offset, recipient.contact_id, recipient.manager]);
    duties.push(...rows.filter(row => !categories || row.own_assignment || canViewStaffingPosition(categories, { category: row.category ?? undefined })));
    if (rows.length < 101) break;
  }
  return duties;
}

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
      const groupIds = suppressed.rowCount ? [] : recipient.manager
        ? await visibleDigestGroupIds(client, departmentId, userId, recipient.group_ids)
        : (await readLeaderGroups(client, departmentId, userId, recipient.group_ids, true)).map(group => group.id);
      const duties = await loadDigestDuties(client, recipient, groupIds);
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
