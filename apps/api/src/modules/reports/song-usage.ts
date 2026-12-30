import { scheduleServicePlan, servicePlanHeadingDurations, type ServicePlanItem } from "@smart-church/contracts";
import { worshipSongCategoryAccessSql } from "../../worship-song-category-access.js";
import { eventCommunityCalendarLinksSql } from "./event-community-calendars.js";

function songEntries() {
  return `SELECT event.id AS event_id, event.event_date, song.id AS song_id, song.title
  FROM service_events event
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(event.time_plan)='array' THEN event.time_plan ELSE '[]'::jsonb END) item(value)
  JOIN worship_songs song ON song.department_id=event.department_id AND song.id=CASE
    WHEN item.value->>'songId' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN (item.value->>'songId')::uuid END
  WHERE event.department_id=$1 AND ($2::date IS NULL OR event.event_date >= $2::date)
    AND item.value->>'songRestricted' IS DISTINCT FROM 'true' AND item.value->>'isSectionHeading' IS DISTINCT FROM 'true'
    AND ($3::date IS NULL OR event.event_date <= $3::date)
    AND ${worshipSongCategoryAccessSql("song", "$1", "$4", "view")}`;
}

type CalendarTables = { appointments: boolean; generations: boolean };

function ccliEntries(includeUnused: boolean, filtered: boolean, calendar?: CalendarTables, singleSong = false) {
  // Seed the accessible active catalog with null event IDs. COUNT(DISTINCT event_id)
  // ignores these rows and still counts real uses of archived songs.
  const catalog = includeUnused ? `
    UNION ALL
    SELECT NULL::uuid, NULL::date, false, song.id, song.title, song.authors, song.ccli_number
    FROM worship_songs song
    WHERE song.department_id=$1 AND song.active
      AND ${worshipSongCategoryAccessSql("song", "$1", "$4", "view")}` : "";
  return `WITH entries AS (
    SELECT event.id AS event_id,event.event_date,event.song_usage_review IS NOT NULL AS reviewed,
      song.id AS song_id,song.title,song.authors,song.ccli_number
    FROM service_events event
    JOIN departments department ON department.id=event.department_id
    LEFT JOIN pg_timezone_names zone ON zone.name=department.time_zone
    CROSS JOIN LATERAL (
      SELECT item.value->>'songId' AS song_id
      FROM jsonb_array_elements(CASE WHEN event.song_usage_review IS NULL AND jsonb_typeof(event.time_plan)='array'
        THEN event.time_plan ELSE '[]'::jsonb END) item(value)
      WHERE item.value->>'songRestricted' IS DISTINCT FROM 'true' AND item.value->>'isSectionHeading' IS DISTINCT FROM 'true'
      UNION ALL
      SELECT reviewed.value AS song_id
      FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(event.song_usage_review->'songIds')='array'
        THEN event.song_usage_review->'songIds' ELSE '[]'::jsonb END) reviewed(value)
    ) selected
    JOIN worship_songs song ON song.department_id=event.department_id AND song.id=CASE
      WHEN selected.song_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN selected.song_id::uuid END
    WHERE event.department_id=$1 AND event.cancelled_at IS NULL
      AND ($2::date IS NULL OR event.event_date >= $2::date)
      AND ($3::date IS NULL OR event.event_date <= $3::date)
      AND CASE WHEN event.song_usage_review IS NULL OR event.is_all_day OR event.end_time IS NULL
        THEN event.event_date < (statement_timestamp() AT TIME ZONE COALESCE(zone.name,'UTC'))::date
        ELSE (event.event_date + event.end_time + CASE WHEN event.end_time < event.start_time
          THEN interval '1 day' ELSE interval '0' END) AT TIME ZONE COALESCE(zone.name,'UTC') <= statement_timestamp()
      END
      AND ${worshipSongCategoryAccessSql("song", "$1", "$4", "view")}
    ${singleSong ? (calendar ? "AND song.id=$9::uuid" : "AND song.id=$8::uuid") : ""}
    ${catalog}
  )${calendar ? `, relevant_events AS (SELECT DISTINCT event_id FROM entries WHERE event_id IS NOT NULL),
    calendar_links AS (${eventCommunityCalendarLinksSql(calendar.appointments, calendar.generations)})` : ""}
  , matches AS (SELECT * FROM entries
  ${filtered ? `WHERE ($5::text IS NULL OR strpos(lower(title), lower($5)) > 0
    OR strpos(lower(authors), lower($5)) > 0 OR strpos(lower(ccli_number), lower($5)) > 0)
    AND (NOT $6::boolean OR NULLIF(btrim(ccli_number),'') IS NULL)
    AND ($7::uuid IS NULL OR EXISTS (
      SELECT 1 FROM worship_song_category_assignments assignment
      WHERE assignment.department_id=$1 AND assignment.song_id=entries.song_id AND assignment.category_id=$7
    ))` : ""}
  ${calendar ? `${filtered ? "AND" : "WHERE"} (event_id IS NULL OR event_id IN (
    SELECT event_id FROM calendar_links WHERE calendar_id=$8::uuid))` : ""}
  )`;
}

export function ccliReportSql(includeUnused: boolean, filtered = false, calendar?: CalendarTables) {
  return `${ccliEntries(includeUnused, filtered, calendar)}
  SELECT song_id AS "songRef",title AS "songTitle", authors, ccli_number AS "ccliNumber",
    count(DISTINCT event_id)::int AS events,max(event_date)::text AS "latestUse",
    (count(DISTINCT event_id) FILTER (WHERE reviewed))::int AS "reviewedEvents"
  FROM matches GROUP BY song_id,title,authors,ccli_number ORDER BY lower(title),song_id LIMIT 5001`;
}

export function ccliEventsSql(calendar?: CalendarTables, reviewedOnly = false) {
  return `${ccliEntries(false, true, calendar, true)}
    SELECT event.id,event.title,event.event_date::text AS "eventDate",used.reviewed
    FROM (SELECT DISTINCT event_id,reviewed FROM matches ${reviewedOnly ? "WHERE reviewed" : ""}) used
    JOIN service_events event ON event.id=used.event_id AND event.department_id=$1
    ORDER BY event.event_date DESC,event.start_time DESC,event.id
    LIMIT 51 OFFSET ${calendar ? "$10" : "$9"}::int`;
}

export const ccliSongUsageSql = ccliReportSql(false);

export const overallSongUsageSql = `WITH entries AS (${songEntries()})
  SELECT song_id AS "songRef",title AS "songTitle",count(*)::int AS uses,max(event_date)::text AS "latestUse"
  FROM entries GROUP BY song_id,title ORDER BY uses DESC,title,song_id LIMIT 2000`;

interface PlanRow {
  songRef: string | null;
  missingArrangement: boolean | null;
  musicalKey: string | null;
  bpm: number | null;
  meter: string | null;
  matchesTeam: boolean;
  uncoveredRoles: string;
  eventRef: string;
  itemTitle: string;
  eventStart: string | null;
  phase: string | null;
  heading: boolean | null;
  planned: number | null;
  offsetMinutes: number | null;
  durationMinutes: number | null;
  section: string | null;
  startTime: string;
  instructions: string | null;
  roleNames: [string, string][] | null;
}

export const planSongFilters = ["songs", "incomplete", "unavailable", "key", "tempo", "meter", "ready"] as const;

export function scheduledReportRows(rows: PlanRow[], songFilter?: string) {
  const events = new Map<string, PlanRow[]>();
  for (const row of rows) {
    const id = String(row.eventRef);
    if (!events.has(id)) events.set(id, []);
    events.get(id)!.push(row);
  }
  return [...events.values()].flatMap(group => {
    const items = group.map((row): ServicePlanItem => ({
      title: String(row.itemTitle ?? ""),
      timing: row.phase === "service" || row.phase === "before-service" ? row.phase : undefined,
      isSectionHeading: row.heading ? true : undefined,
      sectionDurationSeconds: typeof row.planned === "number" ? row.planned : undefined,
      durationMinutes: typeof row.durationMinutes === "number" ? row.durationMinutes : undefined,
      sourceOffsetMinutes: typeof row.offsetMinutes === "number" ? row.offsetMinutes : undefined
    }));
    const times = scheduleServicePlan(items, String(group[0].eventStart ?? ""));
    const totals = servicePlanHeadingDurations(items);
    let number = 0;
    let section = "";
    return group.map(({ eventStart, heading, planned, offsetMinutes, phase, roleNames, ...row }, i) => {
      if (i && items[i - 1].timing !== items[i].timing) section = "";
      if (heading) section = items[i].title;
      const instructions = String(row.instructions ?? "").replace(/\[([^\[\]]+)\]\??/g, (token, role: string) => {
        const matches = (roleNames ?? []).filter(([name]) => name.toLowerCase() === role.trim().toLowerCase());
        return [...new Set(matches.map(([, person]) => person))].join(", ") || token;
      });
      const linkedSong = !heading && Boolean(row.songRef);
      const gaps = linkedSong && !row.missingArrangement ? [
        !row.musicalKey?.trim() && "key", !row.bpm && "tempo", !row.meter?.trim() && "meter"
      ].filter(Boolean) : [];
      const songReview = !linkedSong ? "" : row.missingArrangement ? "Arrangement unavailable"
        : gaps.length ? "Missing " + gaps.join(", ") : "Complete metadata";
      const matchesSong = !songFilter || (linkedSong && (songFilter === "songs"
        || (songFilter === "incomplete" && (row.missingArrangement || gaps.length > 0))
        || (songFilter === "ready" && !row.missingArrangement && !gaps.length)
        || (songFilter === "unavailable" && row.missingArrangement)
        || gaps.includes(songFilter)));
      const time = times?.[i];
      const prefix = time?.dayOffset ? (time.dayOffset > 0 ? "+" : "") + time.dayOffset + "d " : "";
      const seconds = totals.get(i) ?? 0;
      return {
        ...row, instructions, songReview, matchesSong, itemNumber: heading ? null : ++number,
        section: String(row.section || section),
        phase: phase === "before-service" ? "Before service" : phase === "service" ? "Service" : "",
        startTime: heading ? "" : time ? prefix + time.startTime : String(row.startTime ?? ""),
        sectionDuration: heading ? (planned == null ? "Total " : "Planned ") + Math.floor(seconds / 60) + " min"
          + (seconds % 60 ? " " + seconds % 60 + " sec" : "") : ""
      };
    });
  });
}

export const servicePlanReportSql = `WITH policy AS (
    SELECT EXISTS (SELECT 1 FROM worship_song_category_settings WHERE department_id=$1 AND enabled) AS governed
  )
  SELECT event.id AS "eventRef",event.event_date::text AS "eventDate",event.title AS "eventTitle",event.location,
    CASE WHEN NOT event.is_all_day THEN to_char(event.start_time,'HH24:MI') END AS "eventStart",
    plan.value->>'timing' AS phase, plan.value->>'isSectionHeading'='true' AS heading,
    CASE WHEN plan.value->>'sectionDurationSeconds' ~ '^[0-9]{1,9}$' THEN (plan.value->>'sectionDurationSeconds')::int END AS planned,
    CASE WHEN plan.value->>'sourceOffsetMinutes' ~ '^-?[0-9]{1,6}$' THEN (plan.value->>'sourceOffsetMinutes')::int END AS "offsetMinutes",
    CASE WHEN NOT scope.restricted THEN plan.value->>'section' END AS section,
    COALESCE(plan.value->>'startTime','') AS "startTime",
    CASE WHEN plan.value->>'durationMinutes' ~ '^[0-9]{1,4}$' THEN (plan.value->>'durationMinutes')::int END AS "durationMinutes",
    CASE WHEN NOT scope.restricted AND plan.value->>'isSectionHeading' IS DISTINCT FROM 'true'
      THEN NULLIF(plan.value->>'agendaItemId','') END AS "cueRef",
    CASE WHEN scope.restricted THEN 'Restricted song' ELSE plan.value->>'title' END AS "itemTitle",
    CASE WHEN scope.restricted OR NULLIF(plan.value->>'songId','') IS NULL THEN ''
      ELSE COALESCE(song.title,plan.value->>'title') END AS "songTitle",
    CASE WHEN NOT scope.restricted THEN song.id END AS "songRef",
    CASE WHEN NOT scope.restricted AND song.id IS NOT NULL THEN arrangement.id END AS "arrangementRef",
    CASE WHEN NOT scope.restricted AND song.id IS NOT NULL AND arrangement.id IS NULL THEN
      (plan.value->>'arrangementUnavailable'='true' OR plan.value->>'arrangementId' IS NOT NULL) END AS "missingArrangement",
    CASE WHEN NOT scope.restricted THEN arrangement.name END AS arrangement,
    CASE WHEN NOT scope.restricted AND plan.value->>'arrangementUnavailable' IS DISTINCT FROM 'true'
                  AND (plan.value->>'arrangementId' IS NULL OR arrangement.id IS NOT NULL) THEN COALESCE(NULLIF(trim(arrangement.musical_key),''),song.default_key) END AS "musicalKey",
    CASE WHEN NOT scope.restricted AND plan.value->>'arrangementUnavailable' IS DISTINCT FROM 'true'
                  AND (plan.value->>'arrangementId' IS NULL OR arrangement.id IS NOT NULL) THEN COALESCE(arrangement.bpm,song.bpm) END AS bpm,
    CASE WHEN NOT scope.restricted AND plan.value->>'arrangementUnavailable' IS DISTINCT FROM 'true'
                  AND (plan.value->>'arrangementId' IS NULL OR arrangement.id IS NOT NULL) THEN COALESCE(NULLIF(trim(arrangement.time_signature),''),song.time_signature) END AS meter,
    CASE WHEN NOT scope.restricted THEN plan.value->>'responsibilityText' END AS instructions,
    CASE WHEN NOT scope.restricted AND plan.value ? 'responsibilityText' THEN team.names END AS "roleNames",
    (($7::text IS NULL AND $8::text IS NULL AND $9::text IS NULL)
      OR (NOT scope.restricted AND team.matches)) AS "matchesTeam",
    CASE WHEN scope.restricted OR event.cancelled_at IS NOT NULL OR plan.value->>'isSectionHeading'='true'
      THEN '' ELSE COALESCE(team.uncovered,'') END AS "uncoveredRoles",
    CASE WHEN scope.restricted THEN '' ELSE COALESCE(team.roles,'') END AS position,
    CASE WHEN scope.restricted THEN '' ELSE COALESCE(team.people,'') END AS responsible, CASE WHEN scope.restricted THEN '' ELSE COALESCE(plan.value->>'notes','') END AS notes
  FROM service_events event CROSS JOIN policy
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(event.time_plan)='array' THEN event.time_plan ELSE '[]'::jsonb END)
    WITH ORDINALITY AS plan(value,position_number)
  LEFT JOIN worship_songs song ON song.department_id=event.department_id AND song.id=CASE
    WHEN plan.value->>'songId' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN (plan.value->>'songId')::uuid END
  LEFT JOIN worship_song_arrangements arrangement ON arrangement.song_id=song.id
    AND plan.value->>'arrangementUnavailable' IS DISTINCT FROM 'true'
    AND CASE WHEN plan.value->>'arrangementId' IS NULL THEN arrangement.active AND arrangement.id=song.default_arrangement_id
      ELSE arrangement.id::text=lower(plan.value->>'arrangementId') END
  CROSS JOIN LATERAL (
    SELECT COALESCE(plan.value->>'songRestricted'='true',false) OR (policy.governed AND (NULLIF(plan.value->>'songId','') IS NOT NULL OR NULLIF(plan.value->>'arrangementId','') IS NOT NULL)
      AND (song.id IS NULL OR NOT ${worshipSongCategoryAccessSql("song", "$1", "$4", "view")})) AS restricted
  ) scope
  CROSS JOIN LATERAL (
    WITH roles AS (
      SELECT DISTINCT ON (lower(trim(label))) trim(label) AS role, seq
      FROM jsonb_array_elements_text(jsonb_build_array(plan.value->>'position') ||
        CASE WHEN jsonb_typeof(plan.value->'responsiblePositions')='array'
          THEN plan.value->'responsiblePositions' ELSE '[]'::jsonb END) WITH ORDINALITY AS names(label,seq)
      WHERE trim(label)<>'' ORDER BY lower(trim(label)),seq
    ), people AS (
      SELECT NULL::text AS role, NULL::text AS category, 0 AS priority, direct.seq, c.id::text AS key, trim(concat_ws(' ',c.first_name,c.last_name)) AS name
      FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(plan.value->'responsibleContactIds')='array'
        THEN plan.value->'responsibleContactIds' ELSE '[]'::jsonb END) WITH ORDINALITY AS direct(id,seq)
      JOIN contacts c ON c.department_id=event.department_id AND c.id::text=lower(direct.id) AND c.archived_at IS NULL
      UNION ALL
      SELECT roles.role,trim(slot.value->>'category'),roles.seq,slot.num,COALESCE(c.id::text,'slot-'||slot.num),
        CASE WHEN slot.value->>'churchToolsStaffingConcealed'='true'
            OR $5::text IN (trim(slot.value->>'sourceAssigneeName'),trim(slot.value->>'sourcePastorName'),
              trim(slot.value->>'guestAssigneeName'),trim(slot.value->>'assigneeName')) THEN $5
          WHEN slot.value->>'churchToolsUnresolvedAssignee'='true'
            OR $6::text IN (trim(slot.value->>'sourceAssigneeName'),trim(slot.value->>'sourcePastorName'),
              trim(slot.value->>'guestAssigneeName'),trim(slot.value->>'assigneeName')) THEN $6
          ELSE COALESCE(NULLIF(trim(concat_ws(' ',c.first_name,c.last_name)),''),
            NULLIF(trim(slot.value->>'guestAssigneeName'),''),NULLIF(trim(slot.value->>'sourceAssigneeName'),''),
            trim(slot.value->>'sourcePastorName')) END
      FROM jsonb_array_elements(event.positions) WITH ORDINALITY AS slot(value,num)
      JOIN roles ON lower(roles.role)=lower(trim(slot.value->>'name'))
      LEFT JOIN contacts c ON c.department_id=event.department_id AND c.id::text=lower(slot.value->>'contactId')
      LEFT JOIN event_position_responses r ON r.event_id=event.id AND r.position_index=slot.num-1 AND r.contact_id=c.id
      WHERE COALESCE(r.status,slot.value->>'sourceResponseStatus','')<>'declined'
        AND (NULLIF(slot.value->>'contactId','') IS NULL OR (c.id IS NOT NULL AND c.archived_at IS NULL))
    )
    SELECT (SELECT string_agg(role,', ' ORDER BY seq) FROM roles) AS roles,
      (SELECT string_agg(role,', ' ORDER BY seq) FROM roles
        WHERE ($7::text IS NULL OR lower(role)=lower($7))
          AND ($8::text IS NULL OR EXISTS (
            SELECT 1 FROM jsonb_array_elements(event.positions) slot
            WHERE lower(trim(slot->>'name'))=lower(roles.role) AND lower(trim(slot->>'category'))=lower($8)
          ))
          AND NOT EXISTS (
            SELECT 1 FROM people p WHERE p.role=roles.role AND NULLIF(trim(p.name),'') IS NOT NULL
              AND ($8::text IS NULL OR lower(p.category)=lower($8))
          )) AS uncovered,
      CASE WHEN $9::text IS NOT NULL THEN EXISTS (
        SELECT 1 FROM people p WHERE p.name NOT IN ($5,$6) AND strpos(lower(p.name),lower($9)) > 0
          AND ($7::text IS NULL OR lower(p.role)=lower($7))
          AND ($8::text IS NULL OR lower(p.category)=lower($8))
      ) ELSE EXISTS (
        SELECT 1 FROM roles WHERE ($7::text IS NULL OR lower(role)=lower($7))
          AND ($8::text IS NULL OR EXISTS (
            SELECT 1 FROM jsonb_array_elements(event.positions) slot
            WHERE lower(trim(slot->>'name'))=lower(roles.role) AND lower(trim(slot->>'category'))=lower($8)
          ))
      ) END AS matches,
      (SELECT jsonb_agg(jsonb_build_array(role,name) ORDER BY priority,seq)
         FROM people WHERE role IS NOT NULL AND name<>'') AS names,
      string_agg(name,', ' ORDER BY priority,seq) AS people
    FROM (SELECT DISTINCT ON (key) * FROM people WHERE name<>'' ORDER BY key,priority,seq) unique_people
  ) team
  WHERE event.department_id=$1 AND ($2::date IS NULL OR event.event_date >= $2::date) AND ($3::date IS NULL OR event.event_date <= $3::date)
  ORDER BY event.event_date DESC,event.start_time DESC,event.title,event.id,plan.position_number LIMIT 10001`;

export function calendarSongUsageSql(appointments: boolean, generations: boolean) {
  const calendarLinks = eventCommunityCalendarLinksSql(appointments, generations);
  return `WITH entries AS (${songEntries()}), relevant_events AS (SELECT DISTINCT event_id FROM entries),
    calendar_links AS (${calendarLinks})
    SELECT entries.song_id AS "songRef",entries.title AS "songTitle",COALESCE(calendar_links.calendar_name,'No community calendar') AS "calendar",
      location.name AS campus,count(*)::int AS uses,max(entries.event_date)::text AS "latestUse"
    FROM entries JOIN departments location ON location.id=$1
    LEFT JOIN calendar_links ON calendar_links.event_id=entries.event_id
    GROUP BY entries.song_id,entries.title,calendar_links.calendar_id,calendar_links.calendar_name,location.name
    ORDER BY uses DESC,entries.title,calendar_links.calendar_name,entries.song_id,calendar_links.calendar_id LIMIT 2000`;
}
