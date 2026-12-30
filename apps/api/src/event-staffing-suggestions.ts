import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import type { ServicePosition } from "@smart-church/contracts";
import { identifiableAssignmentSql } from "./modules/churchtools-sync/visible-staffing.js";
import { concealedChurchToolsAssigneeLabel, unresolvedChurchToolsAssigneeLabel } from "./modules/churchtools-sync/event-assignee.js";
import { canonicalTimeZone } from "./calendar-time.js";
import { isServerModuleEnabled } from "./modules/module-sdk.js";
import { overlappingDuty, unavailableSql } from "./volunteer-availability-sql.js";
import { volunteerEventWindow } from "./volunteer-absence-time.js";
import { staffingCategoryKey } from "./event-staffing-categories.js";
import { matchStaffingLineup } from "./staffing-lineup-matching.js";
import { canUseStaffingPeopleTags, staffingCandidateTagGate } from "./event-staffing-candidate-tags.js";
import { staffingGroupMembershipSql } from "./event-staffing-role-group-requirement.js";

type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;
};
type Event = {
  date: string; allDay: boolean; start: string; end: string | null; zone: string; cancelled: boolean;
  rosterRevision: string; source: string | null; positions: Array<ServicePosition & { churchToolsAgendaGroup?: unknown }>; reasonedAbsencesEnabled: boolean;
};
type Workload = { twoMonthsAgo: number; previousMonth: number; currentMonth: number; nextMonth: number };
type Signals = Workload & {
  contactId: string; name: string; absent: boolean; declined: boolean; overlap: boolean; closestDays: number | null;
  maxReached: boolean; outsideRequiredTime: boolean; outsidePreferredTime: boolean; partnerTogether: boolean; partnerApart: boolean;
  matchedGroups: number;
};
type Reason = { code: "absence" | "declined" | "monthly-limit" | "time-restricted" | "time-preferred"
  | "partner-together" | "partner-apart" | "duty-within-week" | "duty-within-two-weeks" | "overlapping-duty" | "candidate-group" | "workload";
  points: number; value?: number };
const uuid = { type: "string", format: "uuid" } as const;
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const topCandidates = 50;

export function rankStaffingCandidate(signals: Signals) {
  const { twoMonthsAgo, previousMonth, currentMonth, nextMonth } = signals;
  const workload = { twoMonthsAgo, previousMonth, currentMonth, nextMonth };
  const weightedWorkload = twoMonthsAgo + 2 * previousMonth + 3 * currentMonth + 2 * nextMonth;
  const reasons: Reason[] = [];
  if (signals.absent) reasons.push({ code: "absence", points: -1000 });
  if (signals.declined) reasons.push({ code: "declined", points: -500 });
  if (signals.overlap) reasons.push({ code: "overlapping-duty", points: -200 });
  if (signals.maxReached) reasons.push({ code: "monthly-limit", points: -100 });
  if (signals.outsideRequiredTime) reasons.push({ code: "time-restricted", points: -100 });
  else if (signals.outsidePreferredTime) reasons.push({ code: "time-preferred", points: -20 });
  if (signals.partnerApart) reasons.push({ code: "partner-apart", points: -100 });
  else if (signals.partnerTogether) reasons.push({ code: "partner-together", points: 10 });
  if (signals.closestDays !== null && signals.closestDays <= 7) reasons.push({ code: "duty-within-week", points: -50, value: signals.closestDays });
  else if (signals.closestDays !== null && signals.closestDays <= 14) reasons.push({ code: "duty-within-two-weeks", points: -10, value: signals.closestDays });
  if (signals.matchedGroups) reasons.push({ code: "candidate-group", points: 25, value: signals.matchedGroups });
  if (weightedWorkload) reasons.push({ code: "workload", points: -weightedWorkload });
  return { contactId: signals.contactId, score: reasons.reduce((total, reason) => total + reason.points, 0), reasons, workload };
}

function eventAvailability(event: Pick<Event, "date" | "allDay" | "start" | "end" | "zone" | "reasonedAbsencesEnabled">) {
  const zone = canonicalTimeZone(event.zone);
  return { window: zone ? volunteerEventWindow(event.date, event.allDay, event.start, event.end, zone) : undefined,
    reasoned: event.reasonedAbsencesEnabled && isServerModuleEnabled("event-absences") };
}

async function loadRankingEvent(client: PoolClient, departmentId: string, eventId: string) {
  const { rows: [event] } = await client.query<Event>(`
    SELECT extract(epoch FROM event.updated_at)::text AS "rosterRevision",event.event_date::text AS date,event.is_all_day AS "allDay",to_char(event.start_time,'HH24:MI:SS') AS start,
           to_char(event.end_time,'HH24:MI:SS') AS end,site.time_zone AS zone,event.positions,event.source_system AS source,
           event.cancelled_at IS NOT NULL AS cancelled,
           'event-absences'=ANY(site.enabled_modules) AND to_regclass('public.event_person_absences') IS NOT NULL AS "reasonedAbsencesEnabled"
      FROM service_events event JOIN departments site ON site.id=event.department_id
     WHERE event.department_id=$1 AND event.id=$2`, [departmentId, eventId]);
  return event;
}

function dutyOverlapSql(eventId: "$2" | "bounds.id", hidden: "$4" | "$10", unresolved: "$5" | "$11") {
  return `EXISTS (
        SELECT 1 FROM service_events duty
        CROSS JOIN LATERAL jsonb_array_elements(duty.positions) WITH ORDINALITY slot(item,ordinal)
        LEFT JOIN event_position_responses response ON response.event_id=duty.id AND response.position_index=slot.ordinal-1
          AND response.contact_id=person.id
        WHERE duty.department_id=$1 AND duty.id<>${eventId} AND duty.cancelled_at IS NULL
          AND LOWER(slot.item->>'contactId')=person.id::text
          AND COALESCE(response.status,slot.item->>'sourceResponseStatus','pending')<>'declined'
          AND ${identifiableAssignmentSql("slot.item", hidden, unresolved)}
          AND ${overlappingDuty}
      )`;
}

// Only return ids. Never include the reason or the conflicting service in a public roster.
export async function availableClaimEvents(pool: Pool, departmentId: string, contactId: string, ids: string[]) {
  if (!ids.length) return new Set<string>();
  const { rows } = await pool.query<Pick<Event, "date" | "allDay" | "start" | "end" | "zone" | "reasonedAbsencesEnabled"> & {id:string}>(`
    SELECT event.id,event.event_date::text AS date,event.is_all_day AS "allDay",
      to_char(event.start_time,'HH24:MI:SS') AS start,to_char(event.end_time,'HH24:MI:SS') AS end,site.time_zone AS zone,
      'event-absences'=ANY(site.enabled_modules) AND to_regclass('public.event_person_absences') IS NOT NULL AS "reasonedAbsencesEnabled"
    FROM service_events event JOIN departments site ON site.id=event.department_id
    WHERE event.department_id=$1 AND event.id=ANY($2::uuid[]) AND event.cancelled_at IS NULL AND event.source_system IS NULL`,
    [departmentId, ids]);
  if (!rows.length) return new Set<string>();
  const windows = rows.map(row => {
    const { window } = eventAvailability(row);
    return { id:row.id, event_date:row.date, all_day:row.allDay, event_start:row.start, event_end:row.end,
      starts:window?.startsAtUtc, ends:window?.endsAtUtc };
  });
  const available = await pool.query<{id:string}>(`
    SELECT bounds.id FROM jsonb_to_recordset($3::jsonb)
      AS bounds(id uuid,event_date date,event_start time,event_end time,all_day boolean,starts timestamptz,ends timestamptz)
    CROSS JOIN contacts person
    WHERE person.id=$2 AND person.department_id=$1 AND person.archived_at IS NULL
      AND NOT ${unavailableSql("person.id", "bounds.starts", "bounds.ends", eventAvailability(rows[0]!).reasoned)}
      AND NOT ${dutyOverlapSql("bounds.id", "$4", "$5")}`, [departmentId, contactId, JSON.stringify(windows), concealedChurchToolsAssigneeLabel, unresolvedChurchToolsAssigneeLabel]);
  return new Set(available.rows.map(row=>row.id));
}

async function candidateAvailability(client: PoolClient, departmentId: string, eventId: string, event: Event,
  contactIds: readonly string[],
) {
  const { window, reasoned } = eventAvailability(event);
  const { rows } = await client.query<{ absent: boolean; overlap: boolean }>(`
    WITH bounds AS (
      SELECT $3::date AS event_date,$5::boolean AS all_day,$6::time AS event_start,$7::time AS event_end
    )
    SELECT ${unavailableSql("person.id", "$8", "$9", reasoned)} AS absent,
      ${dutyOverlapSql("$2", "$10", "$11")} AS overlap
      FROM contacts person CROSS JOIN bounds
     WHERE person.department_id=$1 AND person.id=ANY($4::uuid[]) AND person.archived_at IS NULL`,
    [departmentId, eventId, event.date, contactIds, event.allDay, event.start, event.end,
      window?.startsAtUtc ?? null, window?.endsAtUtc ?? null, concealedChurchToolsAssigneeLabel, unresolvedChurchToolsAssigneeLabel]);
  return rows;
}

export async function staffingLineupHasUnavailableCandidates(client: PoolClient, departmentId: string, eventId: string,
  contactIds: readonly string[],
) {
  const event = await loadRankingEvent(client, departmentId, eventId);
  if (!event || event.cancelled || event.source) return true;
  const availability = await candidateAvailability(client, departmentId, eventId, event, contactIds);
  return availability.length !== contactIds.length || availability.some(candidate => candidate.absent || candidate.overlap);
}

export async function staffingAssignmentAvailability(client: PoolClient, departmentId: string, eventId: string, contactId: string) {
  const event = await loadRankingEvent(client, departmentId, eventId);
  if (!event || event.cancelled || event.source) return undefined;
  const [availability] = await candidateAvailability(client, departmentId, eventId, event, [contactId]);
  return availability;
}

async function staffingSignals(client: PoolClient, departmentId: string, eventId: string, event: Event, indices: number[],
  groupId: string | undefined, useTags: boolean, viewerId: string,
) {
  const roleCounts = new Map<string, number>();
  const requiredQualifications = new Set<string>();
  const replacedVolunteers = new Set<string>();
  for (const index of indices) {
    const position = event.positions[index];
    if (position.contactId && uuidPattern.test(position.contactId)) replacedVolunteers.add(position.contactId.toLowerCase());
    const roleId = position.staffingRoleId?.toLowerCase();
    if (roleId && uuidPattern.test(roleId)) roleCounts.set(roleId, (roleCounts.get(roleId) ?? 0) + 1);
    for (const id of position.qualificationIds ?? []) requiredQualifications.add(id.toLowerCase());
  }
  const { window, reasoned } = eventAvailability(event);
  const { rows } = await client.query<Signals>(`
    WITH bounds AS (
      SELECT $3::date AS event_date,date_trunc('month',$3::date)::date AS month_start,
             $9::boolean AS all_day,$10::time AS event_start,$11::time AS event_end
    ), roles AS (
      SELECT selection.role_id,selection.amount,role.only_assign_from_groups FROM jsonb_to_recordset($5::jsonb) selection(role_id uuid,amount int)
      JOIN service_staffing_roles role ON role.department_id=$1 AND role.id=selection.role_id
    ), candidates AS MATERIALIZED (
      SELECT person.id,btrim(concat_ws(' ',person.first_name,person.last_name)) AS name
       FROM contacts person
       WHERE person.department_id=$1 AND person.archived_at IS NULL AND person.id<>ALL($13::uuid[])
        AND NOT EXISTS (SELECT 1 FROM roles required_role WHERE required_role.only_assign_from_groups
          AND NOT ${staffingGroupMembershipSql("$1", "required_role.role_id", "person.id", "$14")})
        AND ($6::uuid IS NULL OR EXISTS (
          SELECT 1 FROM group_members member JOIN church_groups group_record ON group_record.id=member.group_id
           WHERE group_record.department_id=$1 AND group_record.id=$6 AND group_record.status='active'
             AND smart_church_group_visible(group_record.id,group_record.department_id,$14)
             AND member.contact_id=person.id AND member.status='active'
        ))
        AND (cardinality($4::uuid[])=0 OR (person.status='member' AND NOT EXISTS (
          SELECT 1 FROM unnest($4::uuid[]) need(id)
          WHERE NOT EXISTS (
            SELECT 1 FROM service_volunteer_qualifications qualification
            JOIN contact_service_qualifications credential ON credential.department_id=qualification.department_id
             AND credential.qualification_id=qualification.id AND credential.contact_id=person.id
            WHERE qualification.department_id=$1 AND qualification.id=need.id AND qualification.active
              AND (NOT qualification.requires_verification OR credential.verified_at IS NOT NULL)
              AND (credential.expires_on IS NULL OR credential.expires_on>=$3::date)
          )
        )))
    ), duties AS MATERIALIZED (
      SELECT other.id AS event_id,other.event_date,other.is_all_day,other.start_time,other.end_time,
             LOWER(slot.item->>'contactId') AS person_id,LOWER(slot.item->>'staffingRoleId') AS role_id
        FROM bounds JOIN service_events other ON other.department_id=$1
         AND other.event_date>=bounds.month_start-INTERVAL '2 months' AND other.event_date<bounds.month_start+INTERVAL '2 months'
        CROSS JOIN LATERAL jsonb_array_elements(other.positions) WITH ORDINALITY slot(item,ordinal)
        LEFT JOIN event_position_responses response ON response.event_id=other.id AND response.position_index=slot.ordinal-1
         AND response.contact_id::text=LOWER(slot.item->>'contactId')
       WHERE other.cancelled_at IS NULL AND NULLIF(slot.item->>'contactId','') IS NOT NULL
         AND COALESCE(response.status,slot.item->>'sourceResponseStatus','pending')<>'declined'
         AND ${identifiableAssignmentSql("slot.item", "$15", "$16")}
         AND NOT (other.id=$2 AND (slot.ordinal-1)=ANY($12::int[]))
    ), workloads AS (
      SELECT duty.person_id,
        COUNT(*) FILTER(WHERE duty.event_date<bounds.month_start-INTERVAL '1 month')::int AS earlier,
        COUNT(*) FILTER(WHERE duty.event_date>=bounds.month_start-INTERVAL '1 month' AND duty.event_date<bounds.month_start)::int AS previous,
        COUNT(*) FILTER(WHERE duty.event_date>=bounds.month_start AND duty.event_date<bounds.month_start+INTERVAL '1 month')::int AS current,
        COUNT(*) FILTER(WHERE duty.event_date>=bounds.month_start+INTERVAL '1 month')::int AS later,
        MIN(abs(duty.event_date-bounds.event_date)) FILTER(WHERE duty.event_id<>$2) AS closest,
        bool_or(duty.event_id<>$2 AND ${overlappingDuty}) AS overlaps
      FROM duties duty CROSS JOIN bounds GROUP BY duty.person_id
    ), role_counts AS (
      SELECT duty.person_id,duty.role_id,COUNT(*)::int AS total FROM duties duty CROSS JOIN bounds
       WHERE duty.event_date>=bounds.month_start AND duty.event_date<bounds.month_start+INTERVAL '1 month'
         AND duty.role_id IN (SELECT role_id::text FROM roles)
       GROUP BY duty.person_id,duty.role_id
    ), relevant_preferences AS (
      SELECT preference.*,roles.amount FROM service_duty_preferences preference
        JOIN roles ON roles.role_id=preference.staffing_role_id
        JOIN candidates ON candidates.id=preference.contact_id
       WHERE preference.department_id=$1
    ), paired_today AS (
      SELECT DISTINCT candidate.contact_id FROM (
        SELECT DISTINCT contact_id FROM relevant_preferences WHERE spouse_preference<>'either'
      ) candidate
      JOIN department_memberships home ON home.department_id=$1 AND home.contact_id=candidate.contact_id
      JOIN user_relationships spouse ON spouse.relationship='spouse' AND (spouse.user_id=home.user_id OR spouse.related_user_id=home.user_id)
      JOIN department_memberships partner ON partner.department_id=$1
        AND partner.user_id=CASE WHEN spouse.user_id=home.user_id THEN spouse.related_user_id ELSE spouse.user_id END
      JOIN contacts partner_contact ON partner_contact.department_id=$1 AND partner_contact.id=partner.contact_id AND partner_contact.archived_at IS NULL
      JOIN duties duty ON duty.person_id=partner.contact_id::text AND duty.event_date=$3::date
    ), preference_flags AS (
      SELECT preference.contact_id,
             bool_or(COALESCE(counts.total,0)+preference.amount>preference.maximum_per_month) AS max_reached,
             bool_or(NOT bounds.all_day AND ((preference.time_preference='mornings_only' AND bounds.event_start>=TIME '12:00')
               OR (preference.time_preference='evenings_only' AND bounds.event_start<TIME '17:00'))) AS outside_required_time,
             bool_or(NOT bounds.all_day AND ((preference.time_preference='prefer_mornings' AND bounds.event_start>=TIME '12:00')
               OR (preference.time_preference='prefer_evenings' AND bounds.event_start<TIME '17:00'))) AS outside_preferred_time,
             bool_or(paired_today.contact_id IS NOT NULL AND preference.spouse_preference='together') AS partner_together,
             bool_or(paired_today.contact_id IS NOT NULL AND preference.spouse_preference='apart') AS partner_apart
        FROM relevant_preferences preference CROSS JOIN bounds
        LEFT JOIN role_counts counts ON counts.person_id=preference.contact_id::text AND counts.role_id=preference.staffing_role_id::text
        LEFT JOIN paired_today ON paired_today.contact_id=preference.contact_id
       GROUP BY preference.contact_id
    ), candidate_groups AS (
      SELECT member.contact_id,COUNT(DISTINCT link.staffing_role_id)::int AS matched
        FROM roles JOIN service_staffing_role_candidate_groups link ON link.department_id=$1 AND link.staffing_role_id=roles.role_id
        JOIN church_groups group_record ON group_record.id=link.group_id AND group_record.department_id=$1 AND group_record.status='active'
        JOIN group_members member ON member.group_id=link.group_id AND member.status='active'
        JOIN candidates ON candidates.id=member.contact_id
       WHERE smart_church_group_visible(group_record.id,group_record.department_id,$14)
         AND ${staffingCandidateTagGate(useTags, "roles.role_id", "member.contact_id")}
       GROUP BY member.contact_id
    ), declines AS (
      SELECT contact_id FROM event_staffing_request_history WHERE department_id=$1 AND event_id=$2 AND status='declined'
      UNION SELECT contact_id FROM event_position_responses WHERE event_id=$2 AND status='declined'
    )
    SELECT person.id AS "contactId",person.name,
           COALESCE(load.earlier,0) AS "twoMonthsAgo",COALESCE(load.previous,0) AS "previousMonth",
           COALESCE(load.current,0) AS "currentMonth",COALESCE(load.later,0) AS "nextMonth",
           load.closest AS "closestDays",COALESCE(load.overlaps,false) AS overlap,
           EXISTS (SELECT 1 FROM declines WHERE contact_id=person.id) AS declined,
           ${unavailableSql("person.id", "$7", "$8", reasoned)} AS absent,
           COALESCE(preference.max_reached,false) AS "maxReached",
           COALESCE(preference.outside_required_time,false) AS "outsideRequiredTime",
           COALESCE(preference.outside_preferred_time,false) AS "outsidePreferredTime",
           COALESCE(preference.partner_together,false) AS "partnerTogether",COALESCE(preference.partner_apart,false) AS "partnerApart",
           COALESCE(groups.matched,0) AS "matchedGroups"
      FROM candidates person CROSS JOIN bounds
      LEFT JOIN workloads load ON load.person_id=person.id::text
      LEFT JOIN preference_flags preference ON preference.contact_id=person.id
      LEFT JOIN candidate_groups groups ON groups.contact_id=person.id`, [
    departmentId, eventId, event.date, [...requiredQualifications],
    JSON.stringify([...roleCounts].map(([role_id, amount]) => ({ role_id, amount }))), groupId ?? null,
    window?.startsAtUtc ?? null, window?.endsAtUtc ?? null, event.allDay, event.start, event.end, indices, [...replacedVolunteers], viewerId,
    concealedChurchToolsAssigneeLabel, unresolvedChurchToolsAssigneeLabel,
  ]);
  return rows;
}

type EventPosition = Event["positions"][number];
type RankingScope = { client: PoolClient; departmentId: string; eventId: string; event: Event; useTags: boolean; viewerId: string };

function localSuggestionRole(role?: EventPosition): role is EventPosition {
  return Boolean(role?.name?.trim() && !role.churchToolsManaged && !role.churchToolsAgendaGroup && !role.sourceAssigneeName
    && !role.sourcePastorName && !(role.contactId && role.sourceResponseStatus));
}

function rankCandidates(candidates: readonly Signals[]) {
  return candidates.map(person => ({ name: person.name, ...rankStaffingCandidate(person) }))
    .sort((first, second) => second.score - first.score || first.name.localeCompare(second.name) || first.contactId.localeCompare(second.contactId));
}

async function suggestCategoryLineup({ client, departmentId, eventId, event, useTags, viewerId }: RankingScope, category: string, groupId?: string) {
  const wantedCategory = staffingCategoryKey(category);
  const positions = event.positions.flatMap((role, index) => localSuggestionRole(role) && !role.contactId && !role.guestAssigneeName
      && staffingCategoryKey(role.category) === wantedCategory ? [{ role, index }] : []);
  if (positions.length > 40) return null;
  const assigned = new Set(event.positions.flatMap(role => role.contactId ? [role.contactId.toLowerCase()] : []));
  const roleIds = [...new Set(positions.flatMap(({ role }) => role.staffingRoleId && uuidPattern.test(role.staffingRoleId)
    ? [role.staffingRoleId.toLowerCase()] : []))];
  const { rows: linkedRoles } = await client.query<{ id: string }>(`
    SELECT DISTINCT link.staffing_role_id AS id FROM service_staffing_role_candidate_groups link
    JOIN church_groups candidate_group ON candidate_group.id=link.group_id AND candidate_group.department_id=link.department_id
      AND candidate_group.status='active'
    WHERE link.department_id=$1 AND link.staffing_role_id=ANY($2::uuid[])
      AND smart_church_group_visible(link.group_id,link.department_id,$3)`, [departmentId, roleIds, viewerId]);
  const linked = new Set(linkedRoles.map(row => row.id));
  const byRole = new Map<string, Signals[]>();
  const plans = [];
  for (const { role, index } of positions) {
    const roleId = role.staffingRoleId?.toLowerCase() ?? null;
    const signature = JSON.stringify([roleId, [...(role.qualificationIds ?? [])].sort()]);
    let signals = byRole.get(signature);
    if (!signals) {
      signals = await staffingSignals(client, departmentId, eventId, event, [index], groupId, useTags, viewerId);
      byRole.set(signature, signals);
    }
    const excluded = { alreadyAssigned: 0, absence: 0, overlap: 0 };
    const safe = signals.filter(candidate => {
      if (assigned.has(candidate.contactId)) excluded.alreadyAssigned++;
      else if (candidate.absent) excluded.absence++;
      else if (candidate.overlap) excluded.overlap++;
      else return true;
      return false;
    });
    const ranked = rankCandidates(safe);
    const candidateGroupsConfigured = roleId !== null && linked.has(roleId);
    const automatic = candidateGroupsConfigured
      ? ranked.filter(candidate => candidate.reasons.some(reason => reason.code === "candidate-group")).slice(0, positions.length) : [];
    plans.push({ index, role, roleId, alternatives: ranked.slice(0, topCandidates), automatic, excluded,
      eligibleCount: ranked.length, candidateGroupsConfigured });
  }

  const suggestions = matchStaffingLineup(plans.map(plan => plan.automatic));
  return {
    category: positions[0]?.role.category?.trim() ?? category,
    positions: plans.map(({ index, role, roleId, alternatives, automatic, eligibleCount, excluded, candidateGroupsConfigured }, offset) => {
      const suggestedContactId = suggestions[offset];
      const entry = automatic.find(candidate => candidate.contactId === suggestedContactId);
      if (entry && !alternatives.some(candidate => candidate.contactId === suggestedContactId)) alternatives[alternatives.length - 1] = entry;
      return { index, name: role.name, staffingRoleId: roleId, suggestedContactId, eligibleCount, excluded,
        candidateGroupsConfigured, candidates: alternatives.map(({ name: _name, ...candidate }) => candidate) };
    }),
  };
}

export function registerStaffingSuggestions(app: FastifyInstance, deps: Dependencies) {
  const { pool } = deps;
  const params = { type: "object", required: ["id"], properties: { id: uuid } } as const;

  async function withRankingScope(request: FastifyRequest, reply: FastifyReply, id: string,
    action: (scope: RankingScope) => Promise<unknown>,
  ) {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !deps.available()) return reply.code(503).send({ error: "Staffing suggestions are unavailable." });
    const departmentId = await deps.resolveScope(request, reply);
    if (!departmentId) return reply;
    if (request.activeDepartmentRole !== "site_admin" && !(request.activeDepartmentPermissions ?? []).includes("events_manage")) {
      return reply.code(403).send({ error: "Event management access is required to suggest staffing." });
    }
    const viewerId = request.authenticatedUser?.id;
    if (!viewerId) return reply.code(403).send({ error: "Sign in to view staffing suggestions." });
    const eventId = id.toLowerCase();
    const client = await pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const event = await loadRankingEvent(client, departmentId, eventId);
      if (!event || event.cancelled || event.source) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "This event is unavailable for staffing suggestions." });
      }
      const useTags = await canUseStaffingPeopleTags(client, departmentId, request);
      const result = await action({ client, departmentId, eventId, event, useTags, viewerId });
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  }

  app.get<{ Params: { id: string; contactId: string } }>("/api/events/:id/staffing-availability/:contactId", {
    schema: { params: { type: "object", required: ["id", "contactId"], properties: { id: uuid, contactId: uuid } } },
  }, async (request, reply) => withRankingScope(request, reply, request.params.id, async ({ client, departmentId, eventId, event }) => {
    const [availability] = await candidateAvailability(client, departmentId, eventId, event, [request.params.contactId]);
    return availability ?? reply.code(404).send({ error: "This active volunteer could not be found at this location." });
  }));

  app.get<{ Params: { id: string }; Querystring: { positions: string; groupId?: string } }>("/api/events/:id/staffing-suggestions", {
    schema: { params,
      querystring: { type: "object", additionalProperties: false, required: ["positions"], properties: {
        positions: { type: "string", maxLength: 159, pattern: "^(?:0|[1-9][0-9]{0,2})(?:,(?:0|[1-9][0-9]{0,2})){0,39}$" }, groupId: uuid,
      } } },
  }, (request, reply) => withRankingScope(request, reply, request.params.id, async ({ client, departmentId, eventId, event, useTags, viewerId }) => {
    const indices = request.query.positions.split(",").map(Number);
    if (new Set(indices).size !== indices.length) return reply.code(400).send({ error: "Choose each staffing role only once." });
    if (indices.some(index => !localSuggestionRole(event.positions?.[index]))) {
      return reply.code(409).send({ error: "One or more staffing roles changed. Refresh the event and choose again." });
    }
    const ranked = rankCandidates(await staffingSignals(client, departmentId, eventId, event, indices, request.query.groupId, useTags, viewerId));
    return { positions: indices.map(index => ({ index, name: event.positions[index].name })), total: ranked.length,
      candidates: ranked.slice(0, topCandidates).map(({ name: _name, ...person }) => person) };
  }));

  app.get<{ Params: { id: string }; Querystring: { category: string; groupId?: string } }>("/api/events/:id/staffing-lineup", {
    schema: { params,
      querystring: { type: "object", additionalProperties: false, required: ["category"], properties: {
        category: { type: "string", minLength: 1, maxLength: 80 }, groupId: uuid,
      } } },
  }, (request, reply) => withRankingScope(request, reply, request.params.id, async scope => {
    const category = request.query.category.trim();
    if (!category || category.includes("\0")) return reply.code(400).send({ error: "Choose a staffing category." });
    const lineup = await suggestCategoryLineup(scope, category, request.query.groupId);
    if (!lineup) return reply.code(400).send({ error: "Suggest up to 40 roles at a time." });
    return { ...lineup, rosterRevision: scope.event.rosterRevision };
  }));
}
