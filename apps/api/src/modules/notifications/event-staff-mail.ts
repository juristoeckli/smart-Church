import { dutyFeedStatusSql, identifiableAssignmentSql } from "../churchtools-sync/visible-staffing.js";
import { concealedChurchToolsAssigneeLabel, unresolvedChurchToolsAssigneeLabel } from "../churchtools-sync/event-assignee.js";
import type { PoolClient } from "pg";
import type { UserLanguage } from "@smart-church/contracts";

import { storedFileWikiAudienceFor, wikiFileAudienceSchema } from "../../stored-file-wiki-access.js";
import { worshipSongCategoryAccessSql } from "../../worship-song-category-access.js";

import type { StaffEmailRecipient } from "./staff-email-format.js";

// Existing drafts without an expected response always require a pending request.
export type PendingDuty = { expectedCategory?: string; expectedRoleId?: string; expectedResponse?: "accepted" | "pending"; eventId: string; contactId: string; index: number; name: string };
export type EventStaffMailScope = { pendingDuties?: PendingDuty[]; eventIds: string[]; includeAgendaLinks: boolean; includeAttachmentLinks?: boolean; includeSongList?: boolean; includeDuties?: boolean; includeDutyLinks?: boolean; format?: "rich" };

export async function loadStaffEmailRecipients(db: Pick<PoolClient, "query">, departmentId: string, contactIds: readonly string[]) {
  const { rows } = await db.query<StaffEmailRecipient & { id: string }>(
    `SELECT id,first_name AS "firstName",last_name AS "lastName"
       FROM contacts WHERE department_id=$1 AND id=ANY($2::uuid[]) AND archived_at IS NULL`,
    [departmentId, contactIds],
  );
  return new Map(rows.map(({ id, firstName, lastName }) => [id, { firstName, lastName }]));
}

const eligiblePositions = `
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(event.positions)='array' THEN event.positions ELSE '[]'::jsonb END)
       WITH ORDINALITY position(item,ordinal)
  JOIN contacts person ON person.id::text=lower(position.item->>'contactId')
    AND person.department_id=event.department_id AND person.archived_at IS NULL
  LEFT JOIN event_position_responses response ON response.event_id=event.id
    AND response.position_index=position.ordinal-1 AND response.contact_id=person.id
 WHERE ${dutyFeedStatusSql("position.item")}<>'declined'
   AND ${identifiableAssignmentSql("position.item", "$3", "$4")}`;

const eligibleStaffSql = `SELECT DISTINCT person.id ${eligiblePositions}`;
type StaffDuty = { category?: string | null; roleId?: string | null; index: number; pending: boolean; contactId: string; name: string | null; accepted: boolean; canRespond: boolean };
type EventStaffMail = { duties: StaffDuty[]; id: string; title: string; eventDate: string; startTime: string | null; endTime?: string | null; location?: string | null; room?: string | null; hasAgenda: boolean; staffIds: Set<string> };

export async function loadEventStaffMail(
  db: Pick<PoolClient, "query">,
  departmentId: string,
  eventIds: readonly string[],
  lock = false,
): Promise<Map<string, EventStaffMail>> {
  if (!eventIds.length) return new Map();
  if (lock) {
    // A fresh statement after locking observes responses committed by a writer
    // that held the event lock when this transaction reached it.
    const { rows } = await db.query<{ id: string }>(
      "SELECT id FROM service_events WHERE department_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR SHARE",
      [departmentId, eventIds],
    );
    eventIds = rows.map(row => row.id);
    if (!eventIds.length) return new Map();
  }
  const { rows } = await db.query<Omit<EventStaffMail, "staffIds">>(`
    SELECT event.id,event.title,event.location,event.room,
      CASE WHEN NOT event.is_all_day THEN to_char(event.end_time,'HH24:MI') END AS "endTime",
      to_char(event.event_date,'DD.MM.YYYY') AS "eventDate",
      CASE WHEN NOT event.is_all_day THEN to_char(event.start_time,'HH24:MI') END AS "startTime",
      CASE WHEN jsonb_typeof(event.time_plan)='array' THEN jsonb_array_length(event.time_plan)>0 ELSE false END AS "hasAgenda",
      (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'contactId',person.id,'name',position.item->>'name','index',position.ordinal-1,
        'category',position.item->>'category','roleId',position.item->>'staffingRoleId',
        'pending',${dutyFeedStatusSql("position.item")}='pending',
        'canRespond',event.source_system IS NULL AND COALESCE(position.item->>'churchToolsManaged','false')='false'
          AND ${dutyFeedStatusSql("position.item")}='pending',
        'accepted',${dutyFeedStatusSql("position.item")}='accepted'
      ) ORDER BY position.ordinal),'[]'::jsonb) ${eligiblePositions}) AS duties
      FROM service_events event
     WHERE event.department_id=$1 AND event.id=ANY($2::uuid[]) AND event.cancelled_at IS NULL
     ORDER BY event.id`, [departmentId, eventIds, concealedChurchToolsAssigneeLabel, unresolvedChurchToolsAssigneeLabel]);
  return new Map(rows.map(row => [row.id, { ...row, staffIds: new Set(row.duties.map(duty => duty.contactId)) }]));
}

export async function loadStaffAttachmentEvents(
  db: Pick<PoolClient, "query">,
  departmentId: string,
  eventIds: readonly string[],
  userIds: readonly string[],
): Promise<Map<string, Set<string>>> {
  if (!eventIds.length || !userIds.length || await wikiFileAudienceSchema(db) !== "complete") return new Map();
  const canManageWiki = "viewer.role='site_admin' OR (viewer.module_permissions->'wiki') @> '[\"manage\"]'::jsonb";
  const { rows } = await db.query<{ user_id: string; event_ids: string[] }>(`
    SELECT viewer.user_id,array_agg(event.id ORDER BY event.id) AS event_ids
      FROM department_memberships viewer
      JOIN service_events event ON event.department_id=viewer.department_id
        AND event.id=ANY($2::uuid[]) AND event.cancelled_at IS NULL AND event.source_system IS NULL
     WHERE viewer.department_id=$1 AND viewer.user_id=ANY($3::uuid[])
       AND EXISTS (
         SELECT 1 FROM service_event_files attachment
         JOIN stored_files stored ON stored.department_id=attachment.department_id AND stored.id=attachment.file_id
          AND stored.deleted_at IS NULL
         WHERE attachment.department_id=event.department_id AND attachment.event_id=event.id
           AND ${storedFileWikiAudienceFor("viewer.user_id", canManageWiki)}
       )
     GROUP BY viewer.user_id`, [departmentId, eventIds, userIds]);
  return new Map(rows.map(row => [row.user_id, new Set(row.event_ids)]));
}

const maximumSongLines = 40;
type StaffSongSection = { eventId: string; eventTitle: string; songs: string[] };
type StaffSongLists = Map<string, Map<string, string[]>>;
const staffSongActorKey = (contactId: string, userId: string | null) => contactId.toLowerCase() + ":" + (userId?.toLowerCase() ?? "");

function songListText(value: string | null | undefined, limit: number) {
  return value?.replace(/[\x00-\x1f\x7f]+/g, " ").trim().slice(0, limit) ?? "";
}

export async function loadStaffSongLists(
  db: Pick<PoolClient, "query">,
  departmentId: string,
  eventIds: readonly string[],
) {
  const lists: StaffSongLists = new Map();
  if (!eventIds.length) return lists;
  const { rows } = await db.query<{ event_id: string; contact_id: string; user_id: string | null; title: string; arrangement: string | null; key: string | null; bpm: number | null; meter: string | null }>(`
    WITH policy AS (
      SELECT EXISTS (SELECT 1 FROM worship_song_category_settings WHERE department_id=$1 AND enabled) AS governed
    )
    SELECT event.id AS event_id, staff.contact_id, staff.user_id, song_item.title, song_item.arrangement, song_item.key, song_item.bpm, song_item.meter
    FROM service_events event CROSS JOIN policy
    CROSS JOIN LATERAL (
      SELECT DISTINCT person.id AS contact_id, membership.user_id
      FROM (${eligibleStaffSql}) person
      LEFT JOIN department_memberships membership ON membership.department_id=event.department_id AND membership.contact_id=person.id
    ) staff
    CROSS JOIN LATERAL (
      SELECT song.title, arrangement.name AS arrangement,
             CASE WHEN item.value->>'arrangementUnavailable' IS DISTINCT FROM 'true'
                  AND (item.value->>'arrangementId' IS NULL OR arrangement.id IS NOT NULL) THEN COALESCE(NULLIF(arrangement.musical_key,''),song.default_key) END AS key,
             CASE WHEN item.value->>'arrangementUnavailable' IS DISTINCT FROM 'true'
                  AND (item.value->>'arrangementId' IS NULL OR arrangement.id IS NOT NULL) THEN COALESCE(arrangement.bpm,song.bpm) END AS bpm,
             CASE WHEN item.value->>'arrangementUnavailable' IS DISTINCT FROM 'true'
                  AND (item.value->>'arrangementId' IS NULL OR arrangement.id IS NOT NULL) THEN COALESCE(NULLIF(arrangement.time_signature,''),song.time_signature) END AS meter, item.ordinal
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(event.time_plan)='array' THEN event.time_plan ELSE '[]'::jsonb END)
           WITH ORDINALITY item(value,ordinal)
      JOIN worship_songs song ON song.department_id=event.department_id AND song.active
        AND song.id=CASE WHEN item.value->>'songId' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
          THEN (item.value->>'songId')::uuid END
      LEFT JOIN worship_song_arrangements arrangement ON arrangement.song_id=song.id AND arrangement.active
        AND item.value->>'arrangementUnavailable' IS DISTINCT FROM 'true'
        AND arrangement.id=CASE WHEN item.value->>'arrangementId' IS NULL THEN song.default_arrangement_id
          WHEN item.value->>'arrangementId' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
          THEN (item.value->>'arrangementId')::uuid END
      WHERE item.value->>'songRestricted' IS DISTINCT FROM 'true'
        AND item.value->>'isSectionHeading' IS DISTINCT FROM 'true'
        AND (NOT policy.governed OR ${worshipSongCategoryAccessSql("song", "$1", "staff.user_id", "view")})
      ORDER BY item.ordinal
      LIMIT ${maximumSongLines}
    ) song_item
    WHERE event.department_id=$1 AND event.id=ANY($2::uuid[]) AND event.cancelled_at IS NULL
    ORDER BY event.id, staff.contact_id, song_item.ordinal`, [departmentId, eventIds, concealedChurchToolsAssigneeLabel, unresolvedChurchToolsAssigneeLabel]);
  for (const row of rows) {
    const title = songListText(row.title, 160);
    if (!title) continue;
    const actor = staffSongActorKey(row.contact_id, row.user_id);
    const events = lists.get(actor) ?? new Map<string, string[]>();
    const list = events.get(row.event_id) ?? [];
    list.push([title, songListText(row.arrangement, 100), songListText(row.key, 16),
      row.bpm ? row.bpm + " BPM" : "", songListText(row.meter, 16)].filter(Boolean).join(" · "));
    events.set(row.event_id, list);
    lists.set(actor, events);
  }
  return lists;
}

function staffEventLabel(event: EventStaffMail) {
  const { startTime, endTime } = event;
  const time = startTime && endTime ? startTime + "–" + endTime + (endTime < startTime ? " (+1)" : "") : startTime;
  return [[event.eventDate, time].filter(Boolean).join(" "), songListText(event.title, 120),
    songListText(event.location, 120), songListText(event.room, 80)]
    .filter(Boolean).join(" · ");
}

function recipientEventLabels(events: ReadonlyMap<string, EventStaffMail>, eventIds: readonly string[], contactId: string) {
  const groups = new Map<string, string[]>();
  for (const id of new Set(eventIds.map(value => value.toLowerCase()))) {
    const event = events.get(id);
    if (!event?.staffIds.has(contactId.toLowerCase())) continue;
    const label = staffEventLabel(event);
    const ids = groups.get(label) ?? [];
    ids.push(id);
    groups.set(label, ids);
  }
  const labels = new Map<string, string>();
  for (const [label, ids] of groups) {
    ids.sort().forEach((id, index) => labels.set(id, ids.length > 1 ? label + " · #" + (index + 1) : label));
  }
  return labels;
}

export function matchesSelectedDuty(slot: PendingDuty, duty: Omit<StaffDuty, "canRespond" | "accepted"> & { accepted?: boolean }) {
  return slot.contactId === duty.contactId && slot.index === duty.index && slot.name === duty.name &&
    (slot.expectedCategory === undefined || slot.expectedCategory === (duty.category ?? "").trim()) &&
    (slot.expectedRoleId === undefined || slot.expectedRoleId === (duty.roleId ?? "")) &&
    (slot.expectedResponse === "accepted" ? duty.accepted === true : duty.pending);
}

function includedDuty(duty: StaffDuty, eventId: string, contactId: string, selection?: readonly PendingDuty[]) {
  return duty.contactId === contactId && (!selection || selection.some(slot =>
    slot.eventId === eventId && matchesSelectedDuty(slot, duty)));
}

export function staffDutyText(events: ReadonlyMap<string, EventStaffMail>, eventIds: readonly string[], contactId: string, language: UserLanguage,
  selection?: readonly PendingDuty[]) {
  const assigned = { en: "Assigned", de: "Eingeteilt", fr: "Affecté", it: "Assegnato" }[language];
  const [heading, accepted, pending] = {
    en: ["Your duties", "Confirmed", "Awaiting response"],
    de: ["Deine Dienste", "Bestätigt", "Antwort ausstehend"],
    fr: ["Vos services", "Confirmé", "En attente de réponse"],
    it: ["I tuoi servizi", "Confermato", "In attesa di risposta"],
  }[language];
  const labels = recipientEventLabels(events, eventIds, contactId);
  const sections: string[] = [];
  for (const id of eventIds) {
    const event = events.get(id);
    if (!event) continue;
    const lines = event.duties.flatMap(duty => {
      if (!includedDuty(duty, id, contactId.toLowerCase(), selection)) return [];
      const name = songListText(duty.name, 120);
      if (!name) return [];
      const repeated = event.duties.some(other => other.index !== duty.index && other.contactId === duty.contactId
        && songListText(other.name, 120).normalize("NFC").toLowerCase() === name.normalize("NFC").toLowerCase());
      const label = repeated ? name + " · #" + (duty.index + 1) : name;
      return ["• " + label + " · " + (duty.accepted ? accepted : duty.pending === false ? assigned : pending)];
    });
    if (lines.length) sections.push([labels.get(id) ?? staffEventLabel(event), ...lines].join("\n"));
  }
  return sections.length ? [heading, ...sections].join("\n\n") : "";
}

export function staffSongSections(
  events: ReadonlyMap<string, EventStaffMail>,
  eventIds: readonly string[],
  contactId: string,
  recipientUserId: string | null,
  songLists: StaffSongLists,
): StaffSongSection[] {
  const labels = recipientEventLabels(events, eventIds, contactId);
  const sections: StaffSongSection[] = [];
  const recipientSongs = songLists.get(staffSongActorKey(contactId, recipientUserId));
  let remaining = maximumSongLines;
  for (const id of eventIds) {
    const event = events.get(id);
    if (!event?.staffIds.has(contactId.toLowerCase())) continue;
    const songs = recipientSongs?.get(id)?.slice(0, remaining);
    if (!songs?.length) continue;
    sections.push({ eventId: id, eventTitle: labels.get(id) ?? staffEventLabel(event), songs });
    remaining -= songs.length;
    if (!remaining) break;
  }
  return sections;
}

const songListHeadings: Record<UserLanguage, string> = {
  en: "Songs by event",
  de: "Lieder pro Anlass",
  fr: "Chants par événement",
  it: "Canti per evento",
};

export function staffSongListText(sections: readonly StaffSongSection[], language: UserLanguage) {
  if (!sections.length) return "";
  return [songListHeadings[language], ...sections.map(({ eventTitle, songs }) =>
    [eventTitle, ...songs.map(song => "• " + song)].join("\n"))].join("\n\n");
}

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function eventStaffMailOrigin(configuredOrigin?: string | null) {
  const value = configuredOrigin?.trim();
  if (!value || !/^https?:\/\/[^/?#\\\s@\u0000-\u001f\u007f]+\/?$/i.test(value)) return null;
  try {
    const url = new URL(value);
    return url.href === url.origin + "/" ? url.origin : null;
  } catch {
    return null;
  }
}

/** Use the generated actions, so a missing origin or access restriction never promises a link. */
export function staffEventLinkPreview(eventIds: readonly string[], actions: readonly { url: string }[], sections?: readonly StaffSongSection[]) {
  return eventIds.map(eventId => {
    const suffix = "/" + eventId.toLowerCase();
    return {
      eventId,
      ...(sections && { songCount: sections.find(section => section.eventId === eventId)?.songs.length ?? 0 }),
      ...(actions.some(action => action.url.replace(/\/duties\/[0-9,]+$/, "/duties").endsWith(suffix + "/duties")) && { duties: true }),
      agenda: actions.some(action => action.url.endsWith(suffix)),
      attachments: actions.some(action => action.url.endsWith(suffix + "/attachments")),
    };
  });
}

export function staffMailActions(
  events: ReadonlyMap<string, EventStaffMail>,
  eventIds: readonly string[],
  contactId: string,
  includeAgendaLinks: boolean,
  configuredOrigin: string | null | undefined,
  departmentId: string,
  attachmentEvents?: ReadonlySet<string>,
  language: UserLanguage = "en",
  includeDutyLinks = false,
  selection?: readonly PendingDuty[],
): Array<{ label: string; url: string }> {
  if ((!includeAgendaLinks && !attachmentEvents?.size && !includeDutyLinks) || !uuid.test(departmentId)) return [];
  const origin = eventStaffMailOrigin(configuredOrigin);
  if (!origin) return [];
  const contactKey = contactId.toLowerCase();
  const locationKey = departmentId.toLowerCase();
  const respond = { en: "Review and respond", de: "Dienste prüfen und beantworten", fr: "Consulter et répondre", it: "Controlla e rispondi" }[language];
  const [agenda, attachments] = {
    en: ["View run sheet", "View event attachments"],
    de: ["Ablaufplan öffnen", "Anhänge zum Anlass öffnen"],
    fr: ["Voir le déroulé", "Voir les pièces jointes de l’événement"],
    it: ["Apri la scaletta", "Apri gli allegati dell’evento"],
  }[language];
  const labels = recipientEventLabels(events, eventIds, contactId);
  return [...new Set(eventIds.map(id => id.toLowerCase()))].flatMap(id => {
    const event = events.get(id);
    if (!uuid.test(id) || !event?.staffIds.has(contactKey)) return [];
    const label = labels.get(id) ?? staffEventLabel(event);
    const eventUrl = origin + "/#services-events/" + locationKey + "/" + id;
    const requests = includeDutyLinks ? event.duties.filter(duty => duty.canRespond && includedDuty(duty, id, contactKey, selection)) : [];
    const numbers = selection ? requests.map(duty => duty.index + 1).join(",") : "";
    return [
      ...(requests.length
        ? [{ label: respond + ": " + label, url: eventUrl + "/duties" + (numbers ? "/" + numbers : "") }] : []),
      ...(includeAgendaLinks && event.hasAgenda ? [{ label: agenda + ": " + label, url: eventUrl }] : []),
      ...(attachmentEvents?.has(id) ? [{ label: attachments + ": " + label, url: eventUrl + "/attachments" }] : []),
    ];
  });
}
