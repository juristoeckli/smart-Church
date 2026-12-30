import { dutyFeedStatusSql, identifiableAssignmentSql, staffingPrivacyLabels } from "../churchtools-sync/visible-staffing.js";
import { canonicalTimeZone } from "../../calendar-time.js";
import { lastDutyDate } from "../../volunteer-availability-sql.js";
import { volunteerEventWindow } from "../../volunteer-absence-time.js";
import { readDutyConflicts } from "../../event-absence-conflicts.js";
import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";

const uuid = { type: "string", format: "uuid" };
const date = { type: "string", format: "date" };
type AbsenceReason = "holiday" | "illness" | "family" | "work" | "other";
type AbsenceRange = { startsOn: string; endsOn: string; reason: AbsenceReason };
type AbsenceInput = AbsenceRange & { privateNote?: string };
const absencePath = "/api/modules/event-absences/absences";
const peoplePath = "/api/modules/event-absences/people";
const managedAbsencePath = peoplePath + "/:contactId/absences";
const absenceParams = { type: "object", additionalProperties: false, required: ["id"], properties: { id: uuid } };
const personParams = { type: "object", additionalProperties: false, required: ["contactId"], properties: { contactId: uuid } };
const managedAbsenceParams = { ...personParams, required: ["contactId", "id"], properties: { contactId: uuid, id: uuid } };
const absenceRangeBody = { type: "object", additionalProperties: false, required: ["startsOn", "endsOn", "reason"], properties: {
  startsOn: date, endsOn: date, reason: { type: "string", enum: ["holiday", "illness", "family", "work", "other"] },
} };
const absenceBody = { ...absenceRangeBody, properties: {
  ...absenceRangeBody.properties, privateNote: { type: "string", maxLength: 1000 },
} };
const managedAbsenceBody = { ...absenceRangeBody, properties: { ...absenceRangeBody.properties, privateNote: false } };
const absenceColumns = `id,starts_on::text AS "startsOn",ends_on::text AS "endsOn",reason,status,
  created_at AS "createdAt",cancelled_at AS "cancelledAt"`;

function isIsoDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
    && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

export function registerModuleRoutes(app: FastifyInstance, context: ModuleServerContext) {
  const { pool, isDatabaseReady, resolveDepartmentId, validateMutation, lockDepartmentForWrite, realtime } = context;
  const isManager = (request: FastifyRequest) => request.activeDepartmentRole === "site_admin"
    || (request.activeDepartmentPermissions ?? []).includes("events_manage")
    || (request.activeDepartmentModulePermissions?.["event-absences"] ?? []).includes("manage");

  async function site(request: FastifyRequest, reply: FastifyReply) {
    if (!pool || !isDatabaseReady()) { reply.code(503).send({ error: "Volunteer absences are unavailable while the database is offline." }); return null; }
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return null;
    return departmentId;
  }

  async function managerSite(request: FastifyRequest, reply: FastifyReply) {
    const departmentId = await site(request, reply);
    if (!departmentId) return null;
    if (!isManager(request)) {
      reply.code(403).send({ error: "Event manager access is required to manage team absences." });
      return null;
    }
    return departmentId;
  }

  async function linkedContact(request: FastifyRequest, departmentId: string, client?: PoolClient) {
    const result = await (client ?? pool!).query<{ contact_id: string }>(
      `SELECT membership.contact_id FROM department_memberships membership
        JOIN contacts person ON person.id=membership.contact_id AND person.department_id=membership.department_id
       WHERE membership.user_id=$1 AND membership.department_id=$2 AND membership.contact_id IS NOT NULL
       LIMIT 1${client ? " FOR SHARE OF membership,person" : ""}`,
      [request.authenticatedUser!.id, departmentId],
    );
    return result.rows[0]?.contact_id ?? null;
  }

  async function lockContact(client: PoolClient, departmentId: string, contactId: string) {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`absence:${departmentId.toLowerCase()}:${contactId.toLowerCase()}`]);
  }

  async function audit(client: PoolClient, departmentId: string, absenceId: string, actorId: string,
    action: "created" | "updated" | "cancelled", details: object) {
    await client.query("INSERT INTO event_person_absence_audit(id,department_id,absence_id,actor_user_id,action,details) VALUES($1,$2,$3,$4,$5,$6::jsonb)",
      [randomUUID(), departmentId, absenceId, actorId, action, JSON.stringify(details)]);
  }

  // Same absence source as manager People search. Volunteer-only availability is
  // visible to managers only in the separate role-conflicts workflow.
  app.get<{ Querystring: { page?: number } }>("/api/modules/event-absences/home", {
    schema: { querystring: { type: "object", additionalProperties: false, properties: {
      page: { type: "integer", minimum: 1, maximum: 2147483647 },
    } } },
  }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const departmentId = await managerSite(request, reply);
    if (!departmentId) return reply;
    const limit = 6;
    const { rows: [data] } = await pool!.query<{
      from: string; through: string; entries: { displayName: string; startsOn: string; endsOn: string }[];
    }>(`WITH local_day AS (
         SELECT (current_timestamp AT TIME ZONE time_zone)::date AS today FROM departments WHERE id=$1
       )
       SELECT today::text AS "from", (today+13)::text AS through,
         ARRAY(SELECT json_build_object('displayName',concat_ws(' ',person.first_name,person.last_name),
                    'startsOn',absence.starts_on::text,'endsOn',absence.ends_on::text)
           FROM event_person_absences absence
           JOIN contacts person ON person.department_id=absence.department_id AND person.id=absence.contact_id
           WHERE absence.department_id=$1 AND person.archived_at IS NULL AND absence.status='active'
             AND absence.starts_on<=today+13 AND absence.ends_on>=today
           ORDER BY absence.starts_on,absence.ends_on,person.last_name,person.first_name,absence.id
           LIMIT $2 OFFSET $3) AS entries
       FROM local_day`, [departmentId, limit+1, ((request.query.page ?? 1)-1)*limit]);
    if (!data) return reply.code(404).send({error:"Location not found."});
    return { from: data.from, through: data.through, hasMore: data.entries.length>limit, rows: data.entries.slice(0,limit) };
  });

  app.get("/api/modules/event-absences/bootstrap", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const departmentId = await site(request, reply);
    if (!departmentId) return reply;
    const contactId = await linkedContact(request, departmentId);
    if (!contactId && !isManager(request)) return reply.code(409).send({ error: "Link your user account to a People record before recording availability." });
    if (!contactId) return { absences: [], canManage: true };
    const absences = await pool!.query(
      `SELECT ${absenceColumns},private_note AS "privateNote"
         FROM event_person_absences WHERE department_id=$1 AND contact_id=$2 ORDER BY starts_on DESC,id DESC LIMIT 300`,
      [departmentId, contactId],
    );
    return { absences: absences.rows, canManage: isManager(request) };
  });

  app.get<{ Querystring: { q: string } }>(peoplePath, {
    schema: { querystring: { type: "object", additionalProperties: false, required: ["q"], properties: {
      q: { type: "string", minLength: 2, maxLength: 120 },
    } } },
  }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const departmentId = await managerSite(request, reply);
    if (!departmentId) return reply;
    const q = request.query.q.trim();
    if (q.length < 2) return reply.code(400).send({ error: "Enter at least two characters to search for people." });
    const people = await pool!.query(
      `SELECT id,concat_ws(' ',first_name,last_name) AS "displayName" FROM contacts
        WHERE department_id=$1 AND archived_at IS NULL
          AND strpos(lower(concat_ws(' ',first_name,last_name)),lower($2))>0
        ORDER BY last_name,first_name,id LIMIT 30`,
      [departmentId, q]);
    return { people: people.rows };
  });

  app.get<{ Params: { contactId: string } }>(managedAbsencePath, { schema: { params: personParams } }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const departmentId = await managerSite(request, reply);
    if (!departmentId) return reply;
    const { rows: [person] } = await pool!.query<{ absences: unknown[] }>(
      `SELECT COALESCE(
          (SELECT jsonb_agg(absence ORDER BY absence."startsOn" DESC,absence.id DESC) FROM (
            SELECT ${absenceColumns} FROM event_person_absences
             WHERE department_id=person.department_id AND contact_id=person.id
             ORDER BY starts_on DESC,id DESC LIMIT 300
          ) absence), '[]'::jsonb
        ) AS absences
        FROM contacts person WHERE person.department_id=$1 AND person.id=$2 AND person.archived_at IS NULL`,
      [departmentId, request.params.contactId]);
    return person ?? reply.code(404).send({ error: "Active People record not found." });
  });

  async function saveAbsence(request: FastifyRequest, reply: FastifyReply, input: AbsenceInput, existingId?: string, managedContactId?: string) {
    reply.header("Cache-Control", "private, no-store");
    const departmentId = await (managedContactId ? managerSite(request, reply) : site(request, reply));
    if (!departmentId || !validateMutation(request, reply)) return reply;
    const { startsOn, endsOn, reason, privateNote } = input;
    if (!isIsoDate(startsOn) || !isIsoDate(endsOn) || endsOn < startsOn) return reply.code(400).send({ error: "Choose a valid absence date range." });

    const client = await pool!.connect();
    const actorId = request.authenticatedUser!.id;
    const id = existingId ?? randomUUID();
    const range = { startsOn, endsOn, reason };
    try {
      await client.query("BEGIN");
      if (!await lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const contactId = managedContactId
        ? (await client.query<{ id: string }>(
          "SELECT id FROM contacts WHERE department_id=$1 AND id=$2 AND archived_at IS NULL FOR SHARE",
          [departmentId, managedContactId])).rows[0]?.id
        : await linkedContact(request, departmentId, client);
      if (!contactId) {
        await client.query("ROLLBACK");
        return managedContactId ? reply.code(404).send({ error: "Active People record not found." })
          : reply.code(409).send({ error: "Link your user account to a People record before recording availability." });
      }
      await lockContact(client, departmentId, contactId);
      const previous = existingId ? (await client.query<AbsenceRange>(
        `SELECT starts_on::text AS "startsOn",ends_on::text AS "endsOn",reason FROM event_person_absences
          WHERE department_id=$1 AND contact_id=$2 AND id=$3 AND status='active' FOR UPDATE`,
        [departmentId, contactId, id])).rows[0] : undefined;
      if (existingId && !previous) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "Active absence not found." });
      }
      const overlap = await client.query(
        `SELECT 1 FROM event_person_absences WHERE department_id=$1 AND contact_id=$2 AND status='active'
          AND starts_on<=$4::date AND ends_on>=$3::date AND id<>$5 LIMIT 1`,
        [departmentId, contactId, startsOn, endsOn, id]);
      if (overlap.rowCount) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "This date range overlaps an active absence. Edit the existing range or cancel it first." });
      }
      if (previous) {
        await client.query(
          `UPDATE event_person_absences SET starts_on=$4,ends_on=$5,reason=$6,private_note=COALESCE($7,private_note)
            WHERE department_id=$1 AND contact_id=$2 AND id=$3 AND status='active'`,
          [departmentId, contactId, id, startsOn, endsOn, reason, privateNote?.trim() ?? null]);
        await audit(client, departmentId, id, actorId, "updated", { before: previous, after: range });
      } else {
        await client.query(
          "INSERT INTO event_person_absences(id,department_id,contact_id,starts_on,ends_on,reason,private_note,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
          [id, departmentId, contactId, startsOn, endsOn, reason, privateNote?.trim() ?? "", actorId]);
        await audit(client, departmentId, id, actorId, "created", range);
      }
      await client.query("COMMIT");
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
    realtime.publish("module:event-absences:changed", departmentId, { action: existingId ? "absence-updated" : "absence-created", absenceId: id });
    return reply.code(existingId ? 200 : 201).send({ id });
  }

  app.post<{ Body: AbsenceInput }>(absencePath, { schema: { body: absenceBody } },
    (request, reply) => saveAbsence(request, reply, request.body));
  app.put<{ Params: { id: string }; Body: AbsenceInput }>(absencePath + "/:id", { schema: { params: absenceParams, body: absenceBody } },
    (request, reply) => saveAbsence(request, reply, request.body, request.params.id));

  app.post<{ Params: { contactId: string }; Body: AbsenceRange }>(managedAbsencePath, {
    schema: { params: personParams, body: managedAbsenceBody },
  }, (request, reply) => saveAbsence(request, reply, request.body, undefined, request.params.contactId));
  app.put<{ Params: { contactId: string; id: string }; Body: AbsenceRange }>(managedAbsencePath + "/:id", {
    schema: { params: managedAbsenceParams, body: managedAbsenceBody },
  }, (request, reply) => saveAbsence(request, reply, request.body, request.params.id, request.params.contactId));

  app.post<{ Params: { id: string } }>(absencePath + "/:id/cancel", { schema: { params: absenceParams } }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const departmentId = await site(request, reply);
    if (!departmentId || !validateMutation(request, reply)) return reply;
    const manager = isManager(request);
    const { id } = request.params;
    const actorId = request.authenticatedUser!.id;
    const client = await pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const contactId = manager
        ? (await client.query<{ contact_id: string }>(
          "SELECT contact_id FROM event_person_absences WHERE department_id=$1 AND id=$2 AND status='active'",
          [departmentId, id])).rows[0]?.contact_id
        : await linkedContact(request, departmentId, client);
      if (!contactId) {
        await client.query("ROLLBACK");
        return manager ? reply.code(404).send({ error: "Active absence not found." })
          : reply.code(409).send({ error: "Link your user account to a People record before managing availability." });
      }
      await lockContact(client, departmentId, contactId);
      const result = await client.query(
        `UPDATE event_person_absences SET status='cancelled',cancelled_by=$4,cancelled_at=now()
          WHERE department_id=$1 AND contact_id=$2 AND id=$3 AND status='active' RETURNING id`,
        [departmentId, contactId, id, actorId]);
      if (!result.rowCount) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "Active absence not found." });
      }
      await audit(client, departmentId, id, actorId, "cancelled", { contactId });
      await client.query("COMMIT");
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
    realtime.publish("module:event-absences:changed", departmentId, { action: "absence-cancelled", absenceId: id });
    return { cancelled: true };
  });

  const calendarPageSize = 25;
  app.get<{ Querystring: { from: string; to: string; category?: string; role?: string; response?: "accepted" | "pending" | "assigned"; q?: string; page?: number; eventId?: string; overlaps?: boolean; awayOn?: string; conflicts?: boolean } }>("/api/modules/event-absences/team-calendar", {
    schema: { querystring: { type: "object", additionalProperties: false, required: ["from", "to"], properties: {
      from: date, to: date, category: { type: "string", maxLength: 80 }, role: { type: "string", maxLength: 160 }, response: { type: "string", enum: ["accepted", "pending", "assigned"] }, q: { type: "string", maxLength: 120 },
      awayOn: date, eventId: uuid, conflicts: { type: "boolean" }, overlaps: { type: "boolean" },
      page: { type: "integer", minimum: 1, maximum: Math.floor(Number.MAX_SAFE_INTEGER / calendarPageSize) },
    } } },
  }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const departmentId = await site(request, reply);
    if (!departmentId) return reply;
    if (!isManager(request)) return reply.code(403).send({ error: "Event manager access is required to view team absences." });
    const { from, to, category, q, awayOn, page = 1 } = request.query;
    if (!isIsoDate(from) || !isIsoDate(to) || to < from || Date.parse(to) - Date.parse(from) >= 31 * 86_400_000)
      return reply.code(400).send({ error: "Choose a date range of 31 days or fewer." });

    if (awayOn !== undefined && (!isIsoDate(awayOn) || awayOn < from || awayOn > to))
      return reply.code(400).send({ error: "Select a day within the calendar period." });

    let through = to;
    let window: ReturnType<typeof volunteerEventWindow> | undefined;
    if (request.query.overlaps) {
      if (!request.query.eventId || from !== to) return reply.code(400).send({ error: "Select one event and its date." });
      const { rows: [service] } = await pool!.query(`SELECT e.is_all_day, d.time_zone, ${lastDutyDate("e")}::text AS through,
          to_char(e.start_time,'HH24:MI:SS') AS start, to_char(e.end_time,'HH24:MI:SS') AS finish
        FROM service_events e JOIN departments d ON d.id=e.department_id
        WHERE e.department_id=$1 AND e.id=$2 AND e.event_date=$3::date AND e.cancelled_at IS NULL`,
        [departmentId, request.query.eventId, from]);
      if (!service) return reply.code(404).send({ error: "Event not found for this date." });
      through = service.through;
      const zone = canonicalTimeZone(service.time_zone);
      if (zone) window = volunteerEventWindow(from, service.is_all_day, service.start, service.finish, zone);
      if (!window?.startsAtUtc) return reply.code(409).send({ error: "Service time is unavailable." });
    }

    // Include only confirmed overlaps for services that extend beyond the last
    // calendar day. Never expose the next day's absence periods in this query.
    const boundary = request.query.conflicts && !awayOn && !request.query.overlaps
      ? await readDutyConflicts(pool!, departmentId, to, to, {
          category, q, role: request.query.role, response: request.query.response, eventId: request.query.eventId,
          calendar: true, overnightOnly: true, limit: 5001, offset: 0,
        }) : [];
    const boundaryIds = boundary.length > 5000 ? [] : [...new Set(boundary.map(row => row.contactId))];

    // UNION collapses duplicate all-day records across the two absence sources.
    // Timed absences use a half-open window in the location's time zone.
    const { rows: [result] } = await pool!.query<{ people: { dayKeys: Record<string, string>; priorDays: Record<string, string> | null }[]; absentTotal: number; roles: string[]; categories: string[]; daily: Record<string, number>; total: number }>(`
      WITH periods AS (
        SELECT contact_id, starts_on, ends_on, NULL::timestamptz AS starts_at, NULL::timestamptz AS ends_at
          FROM event_person_absences
         WHERE department_id=$1 AND status='active' AND starts_on <= $16::date AND ends_on >= $2::date
        UNION
        SELECT a.contact_id,
               COALESCE((a.starts_at AT TIME ZONE d.time_zone)::date,a.starts_on),
               COALESCE(((a.ends_at - interval '1 microsecond') AT TIME ZONE d.time_zone)::date,a.ends_on),
               a.starts_at, a.ends_at
          FROM event_volunteer_absences a JOIN departments d ON d.id=a.department_id
         WHERE a.department_id=$1 AND (
           (a.starts_at IS NULL AND a.starts_on <= $16::date AND a.ends_on >= $2::date)
           OR (a.ends_at > ($2::date::timestamp AT TIME ZONE d.time_zone)
             AND a.starts_at < (($16::date + 1)::timestamp AT TIME ZONE d.time_zone)
             AND ($12::timestamptz IS NULL OR (a.ends_at > $12 AND
               CASE WHEN $13::timestamptz IS NULL THEN a.starts_at <= $12 ELSE a.starts_at < $13 END))))
      ), ranges AS (
        -- Index overnight conflicts by service date while retaining actual absence dates.
        SELECT periods.*, least(starts_on,$3::date) AS display_start FROM periods
      ), duties AS (
        SELECT person.id, lower(trim(slot.item->>'category')) AS key, trim(slot.item->>'category') AS label,
               slot.num, trim(slot.item->>'name') AS role,
               ${dutyFeedStatusSql("slot.item")} AS status
          FROM service_events event
          CROSS JOIN LATERAL jsonb_array_elements(event.positions) WITH ORDINALITY AS slot(item, num)
          JOIN contacts person ON person.department_id=event.department_id AND person.archived_at IS NULL
           AND person.id::text=slot.item->>'contactId'
          LEFT JOIN event_position_responses response ON response.event_id=event.id
           AND response.position_index=(slot.num-1)::int AND response.contact_id=person.id
         WHERE event.department_id=$1 AND event.cancelled_at IS NULL AND event.event_date BETWEEN $2::date AND $3::date
           AND ($9::uuid IS NULL OR event.id=$9)
           AND ${identifiableAssignmentSql("slot.item", "$10", "$11")}
           AND ${dutyFeedStatusSql("slot.item")} <> 'declined'
      ), assignments AS (
        SELECT id, key, min(label) AS label FROM duties GROUP BY id, key
      ), matching AS (
        SELECT person.id, person.first_name, person.last_name
          FROM contacts person
         WHERE person.department_id=$1 AND person.archived_at IS NULL
           AND (person.id=ANY($18::uuid[]) OR EXISTS (SELECT 1 FROM ranges WHERE contact_id=person.id))
           AND ($9::uuid IS NULL OR EXISTS (SELECT 1 FROM assignments WHERE id=person.id))
           AND (($4::text IS NULL AND $14::text IS NULL AND $15::text IS NULL) OR EXISTS (
             SELECT 1 FROM duties WHERE id=person.id AND ($4::text IS NULL OR key=lower($4))
               AND ($14::text IS NULL OR lower(role)=lower($14)) AND ($15::text IS NULL OR status=$15)))
           AND ($5::text IS NULL OR strpos(lower(concat_ws(' ',person.first_name,person.last_name)),lower($5))>0)
      ), selected AS (
        SELECT * FROM matching person
         WHERE $8::date IS NULL OR EXISTS (SELECT 1 FROM ranges r
           WHERE r.contact_id=person.id AND $8::date BETWEEN r.display_start AND r.ends_on)
         ORDER BY last_name, first_name, id LIMIT $6 OFFSET $7
      ), daily AS (
        SELECT ($2::date + day_offset)::text AS day, count(DISTINCT person.id)::int AS away
          FROM matching person JOIN ranges r ON r.contact_id=person.id
          CROSS JOIN LATERAL generate_series(greatest(0,r.display_start-$2::date),
            least($3::date,r.ends_on)-$2::date) AS day_offset
         GROUP BY day_offset
      )
      SELECT (SELECT count(*)::int FROM matching) AS total,
        (SELECT count(*)::int FROM matching m WHERE EXISTS (SELECT 1 FROM ranges r WHERE r.contact_id=m.id)) AS "absentTotal",
        COALESCE((SELECT json_object_agg(day,away) FROM daily),'{}'::json) AS daily,
        ARRAY(SELECT min(role) FROM duties WHERE role <> '' AND ($4::text IS NULL OR key=lower($4))
          GROUP BY lower(role) ORDER BY lower(role)) AS roles,
        ARRAY(SELECT min(label) FROM assignments WHERE key <> '' GROUP BY key ORDER BY key) AS categories,
        ARRAY(SELECT json_build_object(
          'displayName',concat_ws(' ',person.first_name,person.last_name),
          'dayKeys',COALESCE((SELECT json_object_agg(day::text,encode(sha256(convert_to($1::uuid::text || ':' || person.id::text || ':' || day::text,'UTF8')),'hex'))
            FROM (SELECT $2::date + n AS day FROM generate_series(0,$3::date-$2::date) n) days
            WHERE EXISTS (SELECT 1 FROM ranges r WHERE r.contact_id=person.id AND day BETWEEN r.display_start AND r.ends_on)),'{}'::json),
          'priorDays',CASE WHEN $17::boolean THEN (
            SELECT json_object_agg(day::text,encode(sha256(convert_to($1::uuid::text || ':' || person.id::text || ':' || day::text,'UTF8')),'hex'))
            FROM (SELECT DISTINCT starts_on - 1 AS day FROM ranges
              WHERE contact_id=person.id AND starts_on > $2::date AND starts_on <= $3::date
              UNION SELECT $3::date WHERE person.id=ANY($18::uuid[])) prior
          ) END,
          'duties',ARRAY(SELECT json_build_object('role',role,'category',label,'accepted',status='accepted')::jsonb || CASE WHEN status='assigned' THEN '{"assigned":true}'::jsonb ELSE '{}'::jsonb END
            FROM duties WHERE $9::uuid IS NOT NULL AND id=person.id AND role <> ''
              AND ($4::text IS NULL OR key=lower($4)) AND ($14::text IS NULL OR lower(role)=lower($14)) AND ($15::text IS NULL OR status=$15) ORDER BY num),
          'categories',ARRAY(SELECT label FROM assignments WHERE id=person.id AND key <> '' ORDER BY key),
          'matchingCategories',ARRAY(SELECT min(label) FROM duties WHERE id=person.id AND key <> ''
            AND ($4::text IS NULL OR key=lower($4)) AND ($14::text IS NULL OR lower(role)=lower($14))
            AND ($15::text IS NULL OR status=$15) GROUP BY key ORDER BY key),
          'matchingRoles',ARRAY(SELECT json_build_object('category',min(label),'role',min(role))
            FROM duties WHERE id=person.id AND role <> ''
            AND ($4::text IS NULL OR key=lower($4)) AND ($14::text IS NULL OR lower(role)=lower($14))
            AND ($15::text IS NULL OR status=$15) GROUP BY key,lower(role) ORDER BY key,lower(role)),
          'absences',ARRAY(SELECT json_build_object('startsOn',starts_on::text,'endsOn',ends_on::text,
            'startsAtUtc',starts_at,'endsAtUtc',ends_at) FROM ranges WHERE contact_id=person.id
            ORDER BY starts_on,ends_on,starts_at,ends_at)
        ) FROM selected person ORDER BY person.last_name,person.first_name,person.id) AS people`,
      [departmentId, from, to, category?.trim() || null, q?.trim() || null, calendarPageSize + 1, (page - 1) * calendarPageSize, awayOn ?? null,
        request.query.eventId ?? null, ...staffingPrivacyLabels, window?.startsAtUtc ?? null, window?.endsAtUtc ?? null, request.query.role?.trim() || null, request.query.response ?? null, through, Boolean(request.query.conflicts), boundaryIds]);
    const pageRows = result.people.slice(0, calendarPageSize);
    // The day before an absence can contain an overnight service. Keep these
    // candidate keys private and separate from actual absence dates and totals.
    const people = pageRows.map(({ priorDays: _priorDays, ...person }) => person);
    const calendar = { ...(through !== to ? { overnightDate: through } : {}), daily: result.daily, total: result.total,
      ...(result.absentTotal !== result.total ? { absentTotal: result.absentTotal } : {}), roles: result.roles, categories: result.categories,
      people, hasMore: result.people.length > calendarPageSize };
    if (boundary.length > 5000) return { ...calendar, conflictsTruncated: true };
    if (!request.query.conflicts || !people.length) return calendar;
    const calendarKeys = pageRows.flatMap(person => Object.values({ ...person.priorDays, ...person.dayKeys }));
    const rows = await readDutyConflicts(pool!, departmentId, from, to, {
      calendarKeys, category, q, role: request.query.role, response: request.query.response,
      eventId: request.query.eventId, calendar: true, limit: 5001, offset: 0,
    });
    if (rows.length > 5000) return { ...calendar, conflictsTruncated: true };
    const conflicts: Record<string, { role: string; category: string | null; start: string | null; end?: string; assigned?: boolean; accepted: boolean }[]> = {};
    for (const row of rows) {
      if (!row.calendarKey) continue;
      (conflicts[row.calendarKey] ??= []).push({ role: row.role, category: row.category,
        start: row.startTime, ...(row.endTime ? { end: row.endTime } : {}), ...(row.responseStatus === "assigned" ? { assigned: true } : {}), accepted: row.responseStatus === "accepted" });
    }
    return { ...calendar, conflicts, people: people.map((person, index) => {
      const matches = Object.entries(pageRows[index].priorDays ?? {}).filter(([day, key]) => !person.dayKeys[day] && conflicts[key]?.length);
      return matches.length ? { ...person, conflictDayKeys: Object.fromEntries(matches) } : person;
    }) };
  });

  const conflictPageSize = 50;
  const legacyConflictLimit = 5000;
  app.get<{ Querystring: { from: string; to: string; category?: string; role?: string; response?: "accepted" | "pending" | "assigned"; q?: string; page?: number; exportDuties?: boolean; previewLinks?: boolean; eventId?: string; calendar?: boolean; dayKey?: string } }>("/api/modules/event-absences/role-conflicts", {
    schema: { querystring: { type: "object", additionalProperties: false, required: ["from", "to"], properties: {
      from: date, to: date, category: { type: "string", maxLength: 80 }, role: { type: "string", maxLength: 160 }, response: { type: "string", enum: ["accepted", "pending", "assigned"] }, q: { type: "string", maxLength: 120 },
      eventId: uuid, calendar: { type: "boolean" }, dayKey: { type: "string", pattern: "^[0-9a-f]{64}$" },
      exportDuties: { type: "boolean" }, previewLinks: { type: "boolean" },
      page: { type: "integer", minimum: 1, maximum: Math.floor(Number.MAX_SAFE_INTEGER / conflictPageSize) },
    } } },
  }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const departmentId = await site(request, reply);
    if (!departmentId) return reply;
    if (!isManager(request)) return reply.code(403).send({ error: "Event manager access is required to view team absence conflicts." });
    const { from, to, category, q, page } = request.query;
    if (page !== undefined && (!Number.isSafeInteger(page) || page < 1)) return reply.code(400).send({ error: "Choose a valid page." });
    if (!isIsoDate(from) || !isIsoDate(to) || to < from) return reply.code(400).send({ error: "Choose a valid date range." });
    const daysBetween = (Date.parse(to) - Date.parse(from)) / 86_400_000;
    if (daysBetween >= 366) return reply.code(400).send({ error: "Choose a date range of 366 days or fewer." });
    if (request.query.dayKey && (from !== to || !request.query.calendar)) {
      return reply.code(400).send({ error: "Choose one calendar day for this person." });
    }
    const filters = { eventId: request.query.eventId, dayKey: request.query.dayKey, role: request.query.role,
      response: request.query.response, category, q, calendar: request.query.calendar === true };
    if (request.query.exportDuties) {
      if (page !== undefined) return reply.code(400).send({ error: "Choose a page or a full duty export." });
      const client = await pool!.connect();
      try {
        await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
        const duties = await readDutyConflicts(client, departmentId, from, to,
          { ...filters, dutiesOnly: true, limit: null, offset: 0 });
        await client.query("COMMIT");
        return { duties: duties.map(({ eventId, contactId, eventDate, eventTitle, isAllDay, startTime, endTime, location, room,
          roleNumber, role, category, personName, responseStatus }) => ({
          ...(request.query.previewLinks ? { eventId, contactId } : {}),
          eventDate, eventTitle, isAllDay, startTime, endTime, location, room, roleNumber, role, category, personName, responseStatus
        })) };
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally { client.release(); }
    }
    const limit = page === undefined ? legacyConflictLimit : conflictPageSize;
    const offset = page === undefined ? 0 : (page - 1) * conflictPageSize;
    const rows = await readDutyConflicts(pool!, departmentId, from, to,
      { ...filters, limit: limit + 1, offset });
    reply.header(page === undefined ? "X-Smart-Church-Results-Truncated" : "X-Smart-Church-Has-More", String(rows.length > limit));
    return rows.slice(0, limit);
  });
}
