import { calendarAppointmentLinkPath, eventDescriptionReferences } from "@smart-church/contracts";
import type { PoolClient } from "pg";
import { calendarOccurrenceExists, cleanLocalDateTime, type Recurrence } from "../../calendar-occurrences.js";
import { isServerModuleEnabled } from "../module-sdk.js";
import { effectiveCalendarDescription } from "./appointment-description.js";
import { calendarAppointmentEmailUrl } from "./appointment-email-url.js";
import { loadCalendarEmailPeopleGroupLabels } from "./calendar-email-people-group-labels.js";
import { loadCalendarEmailWikiSongLabels } from "./calendar-email-wiki-song-labels.js";
import { countedCalendarOccurrenceStarts } from "./counted-occurrences.js";

type CalendarChangeEmailInput = {
  notificationId: string;
  departmentId: string;
  userId: string;
  recipientEmail: string;
  webOrigin?: string | null;
};

type CalendarChangeAppointment = {
  starts_at: string;
  recurrence: Recurrence | null;
  title: string;
  description: string;
  description_markdown: string | null;
  tags: string[];
  scope: "community" | "personal" | "group";
  group_id: string | null;
  contact_id: string | null;
  responsible_contact_id: string | null;
  can_view_all_groups: boolean;
};

type CalendarChangeTarget = { appointmentId: string; originalStartAt: string };
type CalendarChangeTag = { key: string; name: string; description: string; descriptionMarkdown: string | null };

function changeTarget(departmentId: string, value: unknown): CalendarChangeTarget | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { appointmentId, originalStartAt } = value as Record<string, unknown>;
  if (typeof appointmentId !== "string" || typeof originalStartAt !== "string"
    || !calendarAppointmentLinkPath({ departmentId, appointmentId, originalStartAt })) return null;
  return { appointmentId, originalStartAt };
}

async function authorizedGroup(client: PoolClient, departmentId: string, appointment: CalendarChangeAppointment, userId: string) {
  if (!appointment.group_id) return false;
  const active = await client.query(
    `SELECT 1 FROM church_groups owning_group WHERE id=$1 AND department_id=$2
      AND COALESCE(to_jsonb(owning_group)->>'status','active')='active'
      AND smart_church_group_visible(owning_group.id,owning_group.department_id,$3) FOR SHARE`,
    [appointment.group_id, departmentId, userId],
  );
  if (!active.rowCount) return false;
  if (appointment.can_view_all_groups) return true;
  if (!appointment.contact_id) return false;
  const membership = await client.query(
    `SELECT 1 FROM group_members member
       JOIN contacts contact ON contact.id=member.contact_id AND contact.department_id=$2 AND contact.archived_at IS NULL
      WHERE member.group_id=$1 AND member.contact_id=$3 AND member.status='active' FOR SHARE OF contact,member`,
    [appointment.group_id, departmentId, appointment.contact_id],
  );
  return Boolean(membership.rowCount);
}

// The Notifications worker retains the location write fence and this transaction until delivery is recorded.
export async function loadCalendarChangeEmail(client: PoolClient, {
  notificationId, departmentId, userId, recipientEmail, webOrigin,
}: CalendarChangeEmailInput) {
  if (!isServerModuleEnabled("church-calendar") || !isServerModuleEnabled("notifications") || !recipientEmail.trim()) return null;
  const { rows: [notice] } = await client.query<{ context: unknown; kind: string }>(
    `SELECT calendar_change_context AS context,kind FROM module_notifications
      WHERE id=$1 AND department_id=$2 AND recipient_user_id=$3 AND email_enabled
        AND kind IN ('calendar_appointment_updated','calendar_appointment_created_for_you')`,
    [notificationId, departmentId, userId],
  );
  if (!notice) return null;
  const target = changeTarget(departmentId, notice.context);
  if (!target) return null;
  const originalStartAt = cleanLocalDateTime(target.originalStartAt);
  if (!originalStartAt) return null;
  const storedTarget = JSON.stringify(notice.context);
  const { rows: [appointment] } = await client.query<CalendarChangeAppointment>(
    `SELECT to_char(appointment.starts_at,'YYYY-MM-DD"T"HH24:MI:SS') AS starts_at,
            appointment.recurrence,appointment.title,appointment.description,appointment.description_markdown,appointment.tags,
            calendar.scope,calendar.group_id,membership.contact_id,appointment.responsible_contact_id,
            (membership.role='site_admin' OR membership.permissions && ARRAY['events_manage','groups_manage']
             OR COALESCE(membership.module_permissions->'church-calendar','[]'::jsonb) @> '["manage"]'::jsonb) AS can_view_all_groups
       FROM church_calendar_appointments appointment
       JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id AND calendar.department_id=appointment.department_id
       JOIN departments site ON site.id=appointment.department_id
       JOIN department_memberships membership ON membership.department_id=site.id AND membership.user_id=$3
       JOIN app_users account ON account.id=membership.user_id AND account.is_enabled AND NOT account.is_service_user
         AND NOT (account.must_change_password AND account.can_change_password)
       JOIN module_notification_preferences preference ON preference.department_id=site.id AND preference.user_id=account.id
         AND preference.email_notifications_enabled
       JOIN module_notifications notification ON notification.id=$1 AND notification.department_id=site.id
         AND notification.recipient_user_id=account.id AND notification.kind=$7
         AND notification.email_enabled AND notification.calendar_change_context=$5::jsonb
      WHERE appointment.id=$4 AND appointment.department_id=$2 AND appointment.archived_at IS NULL
        AND calendar.archived_at IS NULL AND (calendar.scope<>'personal' OR calendar.owner_user_id=account.id)
        AND site.enabled_modules @> ARRAY['church-calendar','notifications']::text[]
        AND btrim(account.email)=btrim($6)
        AND NOT EXISTS (SELECT 1 FROM module_notification_email_suppressions suppressed
                         WHERE suppressed.email=lower(btrim(account.email)))
      FOR SHARE OF appointment,calendar,site,membership,account,preference,notification`,
    [notificationId, departmentId, userId, target.appointmentId, storedTarget, recipientEmail, notice.kind],
  );
  if (!appointment || (appointment.scope === "group" && !await authorizedGroup(client, departmentId, appointment, userId))) return null;

  const { rows: [exception] } = await client.query<{ cancelled: boolean; overrides: Record<string, unknown> }>(
    `SELECT cancelled,overrides FROM church_calendar_appointment_exceptions
      WHERE appointment_id=$1 AND original_start=$2::timestamp FOR SHARE`,
    [target.appointmentId, originalStartAt],
  );
  if (exception?.cancelled) return null;
  const extra = await client.query(
    "SELECT 1 FROM church_calendar_extra_dates WHERE appointment_id=$1 AND starts_at=$2::timestamp FOR SHARE",
    [target.appointmentId, originalStartAt],
  );
  if (!extra.rowCount) {
    const recurrence = appointment.recurrence;
    const exists = recurrence?.count && recurrence.frequency !== "manual"
      ? countedCalendarOccurrenceStarts({ starts_at: appointment.starts_at, recurrence }, originalStartAt).includes(originalStartAt)
      : calendarOccurrenceExists(appointment, originalStartAt);
    if (!exists) return null;
  }

  const overrides = exception?.overrides;
  if (notice.kind === "calendar_appointment_created_for_you") {
    const responsible = overrides && Object.hasOwn(overrides, "responsibleContactId")
      ? overrides.responsibleContactId : appointment.responsible_contact_id;
    if (typeof responsible !== "string" || responsible.toLowerCase() !== appointment.contact_id) return null;
    const activeContact = await client.query(
      "SELECT 1 FROM contacts WHERE id=$1 AND department_id=$2 AND archived_at IS NULL FOR SHARE",
      [appointment.contact_id, departmentId],
    );
    if (!activeContact.rowCount) return null;
  }
  const effectiveStart = cleanLocalDateTime(overrides?.startsAt) ?? originalStartAt;
  const appointmentUrl = calendarAppointmentEmailUrl({ departmentId, appointmentId: target.appointmentId,
    originalStartAt, date: effectiveStart.slice(0, 10) }, webOrigin);
  const effectiveTags = Array.isArray(overrides?.tags) ? overrides.tags : appointment.tags;
  const keys = [...new Set(effectiveTags.flatMap((tag: unknown) => typeof tag === "string" ? [tag.toLowerCase()] : []))].slice(0, 30);
  const tagRows = keys.length ? (await client.query<CalendarChangeTag>(
    `SELECT tag_key AS key,name,description,description_markdown AS "descriptionMarkdown"
       FROM church_calendar_tag_definitions WHERE department_id=$1 AND tag_key=ANY($2::text[])
      ORDER BY tag_key FOR SHARE`, [departmentId, keys],
  )).rows : [];
  const byKey = new Map(tagRows.map(({ key, ...details }) => [key, details]));
  const tags = keys.flatMap(key => byKey.get(key) ?? []);
  const appointmentTitle = typeof overrides?.title === "string" ? overrides.title : appointment.title;
  const description = effectiveCalendarDescription(appointment, overrides);
  const peopleIds = new Set<string>();
  const groupIds = new Set<string>();
  const songIds = new Set<string>();
  const wikiIds = new Set<string>();
  const idsByKind = { person: peopleIds, group: groupIds, song: songIds, wiki: wikiIds };
  for (const { descriptionMarkdown } of [description, ...tags]) {
    if (!descriptionMarkdown) continue;
    for (const reference of eventDescriptionReferences(descriptionMarkdown)) {
      idsByKind[reference.kind].add(reference.id);
    }
  }
  const peopleGroupLabels = await loadCalendarEmailPeopleGroupLabels(client, {
    departmentId, userId, peopleIds: [...peopleIds], groupIds: [...groupIds],
  });
  const wikiSongLabels = await loadCalendarEmailWikiSongLabels(client, {
    departmentId, userId, wikiIds: [...wikiIds], songIds: [...songIds],
  });
  const referenceLabels = new Map([...peopleGroupLabels, ...wikiSongLabels]);
  return { appointmentUrl, appointmentTitle, ...description, tags, referenceLabels };
}
