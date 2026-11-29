import type { PoolClient } from "pg";

import { storedFileWikiAudienceFor, wikiFileAudienceSchema } from "../../stored-file-wiki-access.js";

export type EventStaffMailScope = { eventIds: string[]; includeAgendaLinks: boolean; includeAttachmentLinks?: boolean };

type EventStaffMail = { id: string; title: string; hasAgenda: boolean; staffIds: Set<string> };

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
  const { rows } = await db.query<Omit<EventStaffMail, "staffIds"> & { staffIds: string[] }>(`
    SELECT event.id,event.title,
      CASE WHEN jsonb_typeof(event.time_plan)='array' THEN jsonb_array_length(event.time_plan)>0 ELSE false END AS "hasAgenda",
      ARRAY(
        SELECT DISTINCT person.id
          FROM jsonb_array_elements(CASE WHEN jsonb_typeof(event.positions)='array' THEN event.positions ELSE '[]'::jsonb END)
               WITH ORDINALITY position(item,ordinal)
          JOIN contacts person ON person.id::text=lower(position.item->>'contactId')
            AND person.department_id=event.department_id AND person.archived_at IS NULL
          LEFT JOIN event_position_responses response ON response.event_id=event.id
            AND response.position_index=position.ordinal-1 AND response.contact_id=person.id
         WHERE COALESCE(response.status,position.item->>'sourceResponseStatus','pending')<>'declined'
         ORDER BY person.id
      ) AS "staffIds"
      FROM service_events event
     WHERE event.department_id=$1 AND event.id=ANY($2::uuid[]) AND event.cancelled_at IS NULL
     ORDER BY event.id`, [departmentId, eventIds]);
  return new Map(rows.map(row => [row.id, { ...row, staffIds: new Set(row.staffIds) }]));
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

export function staffMailActions(
  events: ReadonlyMap<string, EventStaffMail>,
  eventIds: readonly string[],
  contactId: string,
  includeAgendaLinks: boolean,
  configuredOrigin: string | null | undefined,
  departmentId: string,
  attachmentEvents?: ReadonlySet<string>,
): Array<{ label: string; url: string }> {
  if ((!includeAgendaLinks && !attachmentEvents?.size) || !uuid.test(departmentId)) return [];
  const origin = eventStaffMailOrigin(configuredOrigin);
  if (!origin) return [];
  const contactKey = contactId.toLowerCase();
  const locationKey = departmentId.toLowerCase();
  return [...new Set(eventIds.map(id => id.toLowerCase()))].flatMap(id => {
    const event = events.get(id);
    if (!uuid.test(id) || !event?.staffIds.has(contactKey)) return [];
    const eventUrl = origin + "/#services-events/" + locationKey + "/" + id;
    return [
      ...(includeAgendaLinks && event.hasAgenda ? [{ label: "View run sheet: " + event.title, url: eventUrl }] : []),
      ...(attachmentEvents?.has(id) ? [{ label: "View event attachments: " + event.title, url: eventUrl + "/attachments" }] : []),
    ];
  });
}
