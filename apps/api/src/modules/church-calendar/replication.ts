import { eventDescriptionPlainText, parseCalendarTemplateCreationSettings, parseCalendarTemplateTiming } from "@smart-church/contracts";
import { normalizeCalendarImageMetadata } from "./image-metadata.js";
import { calendarImageContentMatches } from "./appointment-image-upload.js";
import { parseCalendarInfoScreenName, parseCalendarInfoScreenSettings } from "./info-screen-settings.js";
import { assertWebsiteCalendarManualReferences, protectExistingWebsiteCalendarManualAppointments,
  validateWebsiteCalendarManualSnapshot, websiteCalendarManualScopeError } from "./website-calendar-manual-replication.js";
import { validateWebsiteCalendarSnapshot } from "./website-calendar-snapshot.js";
import type { PoolClient } from "pg";
import { collectCalendarBookingEvidence, requireCalendarBookingModules, validateCalendarBookingSnapshots } from "../../calendar-booking-replication.js";
import type { ModuleServerContext, ReplicationExportContext, ReplicationRestoreContext } from "../module-sdk.js";

const tables = {
  calendars: { name: "church_calendar_calendars", key: "id", columns: "id name scope group_id owner_user_id color created_by created_at updated_at archived_at sort_order allow_member_appointments default_service_plan_template_id historical_actor_id historical_actor_name" },
  eventChatSettings: { name: "church_calendar_event_chat_settings", key: "department_id", columns: "calendar_ids activate_days_before deactivate_days_after updated_by" },
  appointments: { name: "church_calendar_appointments", key: "id", columns: "id calendar_id title subtitle description description_markdown starts_at ends_at all_day place url internal_only tags recurrence linked_event_id signup_group_id responsible_contact_id time_zone created_by created_at updated_at archived_at historical_actor_id historical_actor_name" },
  exceptions: { name: "church_calendar_appointment_exceptions", key: "appointment_id,original_start", columns: "appointment_id original_start cancelled overrides updated_by updated_at historical_actor_id historical_actor_name", child: true },
  signupSchedules: { name: "church_calendar_signup_schedules", key: "appointment_id", columns: "appointment_id lead_days template_group_id created_by auto_publish deactivate_after_days", child: true },
  signupDeactivations: { name: "church_calendar_signup_deactivations", key: "group_id", columns: "group_id deactivate_at signup_closes_at signup_token_hash" },
  dates: { name: "church_calendar_extra_dates", key: "appointment_id,starts_at", columns: "appointment_id starts_at ends_at created_by historical_actor_id historical_actor_name", child: true },
  images: { name: "church_calendar_appointment_images", key: "appointment_id", columns: "appointment_id content_type filename content uploaded_by updated_at historical_actor_id historical_actor_name image_metadata revision" },
  templates: { name: "church_calendar_appointment_templates", key: "id", columns: "id calendar_id name title subtitle description description_markdown place url internal_only tags responsible_contact_id creation_settings timing" },
  templateImages: { name: "church_calendar_appointment_template_images", key: "template_id", columns: "template_id filename content_type content image_metadata revision" },
  generations: { name: "church_calendar_event_generations", key: "id", columns: "id appointment_id occurrence_start service_event_id template_id actor_user_id created_at historical_actor_id historical_actor_name" },
  tags: { name: "church_calendar_tag_definitions", key: "tag_key", columns: "tag_key name color description description_markdown" },
  feeds: { name: "church_calendar_public_feeds", key: "calendar_id", columns: "calendar_id token_hash created_by created_at revoked_at historical_actor_id historical_actor_name" },
  agendaPublications: { name: "church_calendar_agenda_publications", key: "id", columns: "id name token_hash created_by created_at revoked_at historical_actor_id historical_actor_name" },
  agendaCalendars: { name: "church_calendar_agenda_calendars", key: "publication_id,position", columns: "publication_id calendar_id position" },
  subscriptions: { name: "church_calendar_subscriptions", key: "calendar_id,user_id", columns: "calendar_id user_id token_hash" },
  bookingLinks: { name: "church_calendar_resource_links", key: "appointment_id,resource_booking_id", child: true, columns: "appointment_id resource_booking_id occurrence_start created_by historical_actor_id historical_actor_name" },
  emailSubscriptions: { name: "church_calendar_email_subscriptions", key: "calendar_id,user_id", columns: "calendar_id user_id cadence checked_through next_check_at notice_id notice_since" },
  reminders: { name: "church_calendar_reminders", key: "id", columns: "id appointment_id user_id original_start minutes_before clock_time clock_time_zone next_check_at delivered_at" },
  infoScreens: { name: "church_calendar_info_screens", key: "id", columns: "id owner_user_id name settings created_at updated_at" },
  meetingRequests: { name: "church_calendar_meeting_requests", key: "appointment_id,original_start,recipient_user_id", columns: "appointment_id original_start recipient_user_id notice_id invited_by scheduled_start scheduled_end status invited_at responded_at historical_actor_id historical_actor_name", child: true },
  websiteSettings: { name: "church_calendar_website_settings", key: "department_id", columns: "page_id revision title calendar_ids horizon_days display_limit enabled last_import_at next_import_at import_complete show_registration_links show_appointment_images website_tag_keys" },
  websiteOccurrences: { name: "church_calendar_website_occurrences", key: "appointment_id,original_start", columns: "appointment_id original_start calendar_id starts_at projected" },
  websiteCustomizations: { name: "church_calendar_website_customizations", key: "appointment_id,original_start", columns: "appointment_id original_start revision preview_title preview_text hidden" },
  websiteManualAppointments: { name: "church_calendar_website_manual_appointments", key: "id", columns: "id revision title description place url all_day starts_at ends_at topic_keys group_id event_id published_at" },
} satisfies Record<string, { name: string; columns: string; key: string; child?: boolean }>;
type Table = keyof typeof tables;
type Row = Record<string, unknown>;
type Snapshot = { version: 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21; calendarBookingEvidence?: string } & Record<Table, Row[]>;
const keys = Object.keys(tables) as Table[];
const descriptionVersions: Partial<Record<Table, number>> = { appointments: 9, templates: 9, tags: 10 };
const wallTimes = new Set(["starts_at", "ends_at", "original_start", "occurrence_start"]);
const tokenTables = ["feeds", "agendaPublications", "subscriptions"] as const;
const jsonColumns = new Set(["recurrence", "overrides", "image_metadata", "settings", "projected"]);
const userColumns = new Set(["owner_user_id", "created_by", "updated_by", "uploaded_by", "actor_user_id", "invited_by", "user_id", "recipient_user_id"]);
const tokenHash = /^[0-9a-f]{64}$/;
const canonicalUuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const scopeBlocker = "Calendar contains an appointment linked to a calendar in a different location.";
const memberBlocker = "Church Calendar has a personal calendar or meeting request for an account outside the location.";

function record(value: unknown): value is Row {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validRichDescription(markdown: unknown, plaintext: unknown, limit = 8000) {
  return typeof markdown === "string" && !!markdown.trim() && Array.from(markdown).length <= limit
    && !/[\0\r]/.test(markdown) && typeof plaintext === "string" && Array.from(plaintext).length <= limit
    && plaintext === eventDescriptionPlainText(markdown).trim();
}

function normalizeTemplateSettings(row: Row, timingSupported: boolean): Row {
  const settings = parseCalendarTemplateCreationSettings(row.creation_settings);
  if (!settings) throw new Error("A Church Calendar snapshot template has invalid creation settings.");
  const template = { ...row, creation_settings: settings };
  if (!timingSupported || row.timing === null) return template;
  const timing = parseCalendarTemplateTiming(row.timing);
  if (!timing) throw new Error("A Church Calendar snapshot template has invalid timing.");
  return { ...template, timing };
}

function snapshotImageBytes(data: unknown): Buffer | null {
  if (typeof data !== "string" || !data.length || data.length > Math.ceil(1048576 / 3) * 4
    || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return null;
  const bytes = Buffer.from(data, "base64");
  return bytes.length <= 1048576 && bytes.toString("base64") === data ? bytes : null;
}

function validateTemplateImages(snapshot: Snapshot) {
  const templates = new Set(snapshot.templates.map(row => row.id));
  const owners = new Set<string>();
  for (const image of snapshot.templateImages) {
    const { template_id, image_metadata, revision, filename, content_type, content } = image;
    if (typeof template_id !== "string" || !canonicalUuid.test(template_id) || !templates.has(template_id) || owners.has(template_id)) {
      throw new Error("A Church Calendar template image has an invalid or duplicate owner.");
    }
    owners.add(template_id);
    if (!record(image_metadata) || Object.keys(image_metadata).length !== 6 || !normalizeCalendarImageMetadata(image_metadata)
      || typeof revision !== "string" || !canonicalUuid.test(revision) || typeof filename !== "string" || filename.length > 180
      || !filename.trim() || /[\\/\u0000-\u001f\u007f]/.test(filename)) {
      throw new Error("A Church Calendar template image has invalid metadata, filename or revision.");
    }
    const bytes = snapshotImageBytes(content);
    if (typeof content_type !== "string" || !bytes || !calendarImageContentMatches(content_type, bytes)) {
      throw new Error("A Church Calendar template image has invalid binary content or image type.");
    }
  }
}

function normalizeInfoScreens(rows: Row[]) {
  const ids = new Set<string>();
  return rows.map(row => {
    const { id, owner_user_id, name } = row;
    const settings = parseCalendarInfoScreenSettings(row.settings);
    if (typeof id !== "string" || id.length !== 36 || !canonicalUuid.test(id) || ids.has(id)
      || typeof owner_user_id !== "string" || owner_user_id.length !== 36 || !canonicalUuid.test(owner_user_id)
      || typeof name !== "string" || parseCalendarInfoScreenName(name) !== name || !settings) {
      throw new Error("A Church Calendar Info Screen has invalid or duplicate snapshot data.");
    }
    ids.add(id);
    return { ...row, settings };
  });
}

function readSnapshot(input: unknown): Snapshot {
  if (!record(input) || (input.version !== 7 && input.version !== 8 && input.version !== 9 && input.version !== 10 && input.version !== 11 && input.version !== 12 && input.version !== 13 && input.version !== 14 && input.version !== 15 && input.version !== 16 && input.version !== 17 && input.version !== 18 && input.version !== 19 && input.version !== 20 && input.version !== 21)) {
    throw new Error("The Church Calendar snapshot is invalid.");
  }
  const version = input.version;
  const rowsByTable: Partial<Record<Table, Row[]>> = {};
  for (const key of keys) {
    const columns = tables[key].columns.split(" ").filter(column =>
      (column !== "description_markdown" || version >= (descriptionVersions[key] ?? 0))
      && (column !== "responsible_contact_id" || key !== "templates" || version >= 11)
      && (column !== "creation_settings" || version >= 12)
      && (column !== "timing" || version >= 14)
      && (column !== "show_registration_links" || version >= 18)
      && (column !== "show_appointment_images" || version >= 19)
      && (column !== "website_tag_keys" || version >= 20));
    const legacyMissingTable = (version < 13 && key === "templateImages") || (version < 15 && key === "infoScreens")
      || (version < 16 && (key === "websiteSettings" || key === "websiteOccurrences")) || (version < 17 && key === "websiteCustomizations")
      || (version < 21 && key === "websiteManualAppointments");
    const rows = (version === 7 && key === "eventChatSettings") || (legacyMissingTable && !Object.hasOwn(input, key)) ? [] : input[key];
    if (!Array.isArray(rows) || (legacyMissingTable && rows.length !== 0) || !rows.every((row) => record(row) &&
      Object.keys(row).length === columns.length && columns.every((column) => Object.hasOwn(row, column)))) {
      throw new Error(`Church Calendar snapshot rows for ${key} are invalid.`);
    }
    rowsByTable[key] = key === "infoScreens" ? normalizeInfoScreens(rows)
      : key === "websiteSettings" && version < 20 ? rows.map(row => ({
        ...row, ...(version < 18 ? { show_registration_links: false } : {}),
        ...(version < 19 ? { show_appointment_images: false } : {}), website_tag_keys: [],
      })) : rows;
  }
  const snapshot = { ...input, ...rowsByTable, version } as Snapshot;
  if (version >= 9 && [...snapshot.appointments, ...snapshot.templates].some(row =>
    row.description_markdown !== null && !validRichDescription(row.description_markdown, row.description))) {
    throw new Error("A Church Calendar snapshot appointment or template has an invalid formatted description.");
  }
  if (version >= 10 && snapshot.tags.some(row =>
    row.description_markdown !== null && !validRichDescription(row.description_markdown, row.description, 500))) {
    throw new Error("A Church Calendar snapshot tag has an invalid formatted description.");
  }
  if (snapshot.exceptions.some(row => record(row.overrides) && Object.hasOwn(row.overrides, "descriptionMarkdown")
    && (version < 9 || (row.overrides.descriptionMarkdown !== null && !validRichDescription(row.overrides.descriptionMarkdown, row.overrides.description))))) {
    throw new Error("A Church Calendar snapshot occurrence has an invalid formatted description override.");
  }
  validateTemplateImages(snapshot);
  validateWebsiteCalendarSnapshot(snapshot.websiteSettings, snapshot.websiteOccurrences, snapshot.websiteCustomizations);
  validateWebsiteCalendarManualSnapshot(snapshot.websiteManualAppointments);
  return version >= 12 ? { ...snapshot, templates: snapshot.templates.map(row => normalizeTemplateSettings(row, version >= 14)) } : snapshot;
}

async function rejectSnapshotDowngrade(client: Pick<PoolClient, "query">, departmentId: string, snapshot: Snapshot) {
  if (snapshot.version >= 21) return;
  await protectExistingWebsiteCalendarManualAppointments(client, departmentId);
  if (snapshot.version >= 20) return;
  const websiteTopics = await client.query(
    "SELECT 1 FROM church_calendar_website_settings WHERE department_id=$1 AND cardinality(website_tag_keys)>0", [departmentId],
  );
  if (websiteTopics.rowCount) throw new Error("The older Church Calendar snapshot omits this location’s approved Website Calendar topics.");
  if (snapshot.version >= 19) return;
  const appointmentImages = await client.query(
    "SELECT 1 FROM church_calendar_website_settings WHERE department_id=$1 AND show_appointment_images", [departmentId],
  );
  if (appointmentImages.rowCount) throw new Error("The older Church Calendar snapshot omits this location’s Website Calendar image setting.");
  if (snapshot.version >= 18) return;
  const registrationLinks = await client.query(
    "SELECT 1 FROM church_calendar_website_settings WHERE department_id=$1 AND show_registration_links", [departmentId],
  );
  if (registrationLinks.rowCount) throw new Error("The older Church Calendar snapshot omits this location’s Website Calendar registration link setting.");
  if (snapshot.version >= 17) return;
  const customizations = await client.query("SELECT 1 FROM church_calendar_website_customizations WHERE department_id=$1 LIMIT 1", [departmentId]);
  if (customizations.rowCount) throw new Error("The older Church Calendar snapshot omits this location’s Website Calendar previews.");
  if (snapshot.version >= 16) return;
  const website = await client.query("SELECT 1 FROM church_calendar_website_settings WHERE department_id=$1", [departmentId]);
  if (website.rowCount) throw new Error("The older Church Calendar snapshot omits this location’s Website Calendar.");
  if (snapshot.version >= 15) return;
  const protectedInfoScreens = await client.query(
    "SELECT 1 FROM church_calendar_info_screens WHERE department_id=$1 LIMIT 1", [departmentId],
  );
  if (protectedInfoScreens.rowCount) throw new Error("The older Church Calendar snapshot omits this location's Info Screens.");
  if (snapshot.version >= 14) return;
  const protectedTiming = await client.query(
    "SELECT 1 FROM church_calendar_appointment_templates WHERE department_id=$1 AND timing IS NOT NULL LIMIT 1",
    [departmentId],
  );
  if (protectedTiming.rowCount) throw new Error("The older Church Calendar snapshot omits this location's appointment template timing.");
  if (snapshot.version >= 13) return;
  const protectedTemplateImages = await client.query(
    "SELECT 1 FROM church_calendar_appointment_template_images WHERE department_id=$1 LIMIT 1", [departmentId],
  );
  if (protectedTemplateImages.rowCount) throw new Error("The older Church Calendar snapshot omits this location's appointment template images.");
  if (snapshot.version >= 12) return;
  const protectedCreationSettings = await client.query(
    "SELECT 1 FROM church_calendar_appointment_templates WHERE department_id=$1 AND creation_settings<>'{}'::jsonb LIMIT 1",
    [departmentId],
  );
  if (protectedCreationSettings.rowCount) throw new Error("The older Church Calendar snapshot omits this location's appointment template creation settings.");
  if (snapshot.version >= 11) return;
  const protectedTemplateContacts = await client.query(
    "SELECT 1 FROM church_calendar_appointment_templates WHERE department_id=$1 AND responsible_contact_id IS NOT NULL LIMIT 1",
    [departmentId],
  );
  if (protectedTemplateContacts.rowCount) throw new Error("The older Church Calendar snapshot omits this location's appointment template contacts.");
  if (snapshot.version >= 10) return;
  const protectedTags = await client.query(
    "SELECT 1 FROM church_calendar_tag_definitions WHERE department_id=$1 AND description_markdown IS NOT NULL LIMIT 1",
    [departmentId],
  );
  if (protectedTags.rowCount) throw new Error("The older Church Calendar snapshot omits this location's formatted tag descriptions.");
  if (snapshot.version >= 9) return;
  const { rowCount } = await client.query(
    `SELECT 1 FROM church_calendar_appointments WHERE department_id=$1 AND description_markdown IS NOT NULL
     UNION ALL
     SELECT 1 FROM church_calendar_appointment_templates WHERE department_id=$1 AND description_markdown IS NOT NULL
     UNION ALL
     SELECT 1 FROM church_calendar_appointment_exceptions exception
       JOIN church_calendar_appointments appointment ON appointment.id=exception.appointment_id
      WHERE appointment.department_id=$1 AND exception.overrides ? 'descriptionMarkdown'
     LIMIT 1`, [departmentId],
  );
  if (rowCount) throw new Error("The older Church Calendar snapshot omits this location's formatted appointment descriptions.");
}


async function linkBlocker(client: Pick<PoolClient, "query">, departmentId: string, replication?: ReplicationExportContext) {
  try {
    requireCalendarBookingModules(await collectCalendarBookingEvidence(client, departmentId), replication);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : "The Calendar booking links could not be verified.";
  }
}

async function blockers(client: Pick<PoolClient, "query">, departmentId: string, replication?: ReplicationExportContext) {
  const state = await client.query<{ stale_member: boolean; invalid_scope: boolean; invalid_manual_scope: boolean }>(`SELECT
    EXISTS (SELECT 1 FROM church_calendar_calendars calendar WHERE calendar.department_id=$1 AND calendar.scope='personal'
      AND NOT EXISTS (SELECT 1 FROM department_memberships member WHERE member.department_id=$1 AND member.user_id=calendar.owner_user_id))
    OR EXISTS (SELECT 1 FROM church_calendar_meeting_requests request JOIN church_calendar_appointments appointment ON appointment.id=request.appointment_id
      WHERE appointment.department_id=$1
      AND NOT EXISTS (SELECT 1 FROM department_memberships member WHERE member.department_id=$1 AND member.user_id=request.recipient_user_id)) AS stale_member,
    EXISTS (SELECT 1 FROM church_calendar_appointments appointment JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id
      WHERE calendar.department_id<>appointment.department_id AND (calendar.department_id=$1 OR appointment.department_id=$1)) AS invalid_scope,
    EXISTS (SELECT 1 FROM church_calendar_website_manual_appointments manual
      LEFT JOIN church_groups grp ON grp.id=manual.group_id
      LEFT JOIN service_events event ON event.id=manual.event_id
      WHERE manual.department_id=$1 AND (grp.department_id<>$1 OR event.department_id<>$1)) AS invalid_manual_scope`, [departmentId]);
  const local = state.rows[0];
  return [await linkBlocker(client, departmentId, replication), local.stale_member ? memberBlocker : null,
    local.invalid_scope ? scopeBlocker : null, local.invalid_manual_scope ? websiteCalendarManualScopeError : null].filter((value): value is string => !!value);
}

function assertDependencies(snapshot: Snapshot, core: unknown) {
  if (!record(core) || !record(core.tables)) throw new Error("Church Calendar standby requires a corresponding Core snapshot.");
  const ids = (name: string, key = "id") => {
    const value = (core.tables as Row)[name];
    return new Set(Array.isArray(value) ? value.filter(record).map((row) => row[key]) : []);
  };
  const groups = ids("church_groups"), people = ids("contacts"), events = ids("service_events"), serviceTemplates = ids("service_plan_templates");
  const members = ids("department_memberships", "user_id");
  // Selected calendars and resources are preferences. Access and availability are checked when a screen is opened.
  if (snapshot.infoScreens.some(row => !members.has(row.owner_user_id))) {
    throw new Error("A Church Calendar Info Screen owner is outside the Core location.");
  }
  const calendars = new Set(snapshot.calendars.map((row) => row.id));
  const sharedCalendars = new Set(snapshot.calendars.filter(row => row.scope === "community" || row.scope === "group").map(row => row.id));
  const validScheduleDays = (days: unknown) => Number.isInteger(days) && Number(days) >= 0 && Number(days) <= 365;
  if (snapshot.eventChatSettings.length > 1 || snapshot.eventChatSettings.some(row =>
    !Array.isArray(row.calendar_ids) || row.calendar_ids.length > 100 || new Set(row.calendar_ids).size !== row.calendar_ids.length
    || row.calendar_ids.some(id => !sharedCalendars.has(id)) || !validScheduleDays(row.activate_days_before)
    || !validScheduleDays(row.deactivate_days_after) || (row.updated_by !== null &&
      (typeof row.updated_by !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(row.updated_by))))) {
    throw new Error("A Church Calendar event chat schedule has invalid settings or references a calendar outside the location.");
  }
  const appointments = new Set(snapshot.appointments.map((row) => row.id));
  const publications = new Set(snapshot.agendaPublications.map((row) => row.id));
  if ([...snapshot.calendars.filter((row) => row.scope === "personal").map((row) => row.owner_user_id),
    ...snapshot.meetingRequests.map((row) => row.recipient_user_id),
    ...snapshot.reminders.map((row) => row.user_id), ...snapshot.subscriptions.map((row) => row.user_id),
    ...snapshot.emailSubscriptions.map((row) => row.user_id),
  ].some((id) => !members.has(id))) throw new Error(memberBlocker);
  if (snapshot.calendars.some((row) => (row.group_id !== null && !groups.has(row.group_id)) ||
        (row.default_service_plan_template_id !== null && !serviceTemplates.has(row.default_service_plan_template_id))) ||
      [...snapshot.appointments, ...snapshot.templates, ...snapshot.feeds, ...snapshot.agendaCalendars, ...snapshot.subscriptions, ...snapshot.emailSubscriptions].some((row) => !calendars.has(row.calendar_id)) ||
      [...snapshot.exceptions, ...snapshot.signupSchedules, ...snapshot.dates, ...snapshot.images, ...snapshot.reminders, ...snapshot.meetingRequests].some((row) => !appointments.has(row.appointment_id)) ||
      snapshot.agendaCalendars.some((row) => !publications.has(row.publication_id))) {
    throw new Error("Church Calendar references missing calendars, appointments, group audiences, service templates or agenda publications.");
  }
  if (snapshot.signupSchedules.some((row) => !Number.isInteger(row.lead_days) || Number(row.lead_days) < 0
      || Number(row.lead_days) > 365 || typeof row.auto_publish !== "boolean" || (row.template_group_id !== null && !groups.has(row.template_group_id)))) {
    throw new Error("A Church Calendar signup schedule has an invalid lead time or references a template outside the Core location.");
  }
  if (snapshot.signupSchedules.some((row) => row.deactivate_after_days !== null &&
        (!row.auto_publish || !Number.isInteger(row.deactivate_after_days) || Number(row.deactivate_after_days) < 0 || Number(row.deactivate_after_days) > 365)) ||
      snapshot.signupDeactivations.some((row) => !groups.has(row.group_id) || typeof row.signup_token_hash !== "string" ||
        !tokenHash.test(row.signup_token_hash) || !Number.isFinite(Date.parse(String(row.deactivate_at))) || !Number.isFinite(Date.parse(String(row.signup_closes_at))) ||
        Date.parse(String(row.signup_closes_at)) > Date.parse(String(row.deactivate_at)))) {
    throw new Error("A Church Calendar signup deactivation has an invalid schedule or references a group outside the Core location.");
  }
  const fields = [
    ["linked_event_id", "linkedEventId", events], ["signup_group_id", "signupGroupId", groups],
    ["responsible_contact_id", "responsibleContactId", people],
  ] as const;
  for (const [column, override, known] of fields) {
    if (snapshot.appointments.some((row) => row[column] !== null && !known.has(row[column])) ||
        snapshot.exceptions.some((row) => record(row.overrides) && row.overrides[override] != null && !known.has(row.overrides[override]))) {
      throw new Error("A Church Calendar appointment or exception references a record outside the Core location.");
    }
  }
  // Creation settings are draft preferences. Their references are resolved again when applied.
  if (snapshot.templates.some((row) => row.responsible_contact_id != null && !people.has(row.responsible_contact_id))) {
    throw new Error("A Church Calendar template contact is outside the Core location.");
  }
  for (const key of tokenTables) if (snapshot[key].some((row) => typeof row.token_hash !== "string" || !tokenHash.test(row.token_hash))) {
    throw new Error("A Church Calendar feed or subscription hash is invalid.");
  }
  for (const image of snapshot.images) {
    if (!normalizeCalendarImageMetadata(image.image_metadata) || typeof image.revision !== "string"
      || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(image.revision)) {
      throw new Error("A Church Calendar image has invalid metadata or revision.");
    }
    if (!snapshotImageBytes(image.content)) throw new Error("A Church Calendar image has invalid binary content.");
  }
}

async function collect(client: Pick<PoolClient, "query">, departmentId: string): Promise<Snapshot> {
  const snapshot = { version: 21 } as Snapshot;
  for (const key of keys) {
    const table = tables[key];
    const columns = table.columns.split(" ").map((column) => {
      if (wallTimes.has(column)) return `to_char(item.${column},'YYYY-MM-DD HH24:MI:SS.US') AS ${column}`;
      if (column === "last_import_at" || column === "next_import_at" || column === "published_at") {
        return `to_char(item.${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ${column}`;
      }
      if (column === "content") return "replace(encode(item.content,'base64'),chr(10),'') AS content";
      return `item.${column}`;
    }).join(",");
    const scope = "child" in table
      ? "JOIN church_calendar_appointments appointment ON appointment.id=item.appointment_id WHERE appointment.department_id=$1"
      : "WHERE item.department_id=$1";
    const order = table.key.split(",").map((column) => `item.${column}`).join(",");
    const { rows } = await client.query(`SELECT ${columns} FROM ${table.name} item ${scope} ORDER BY ${order}`, [departmentId]);
    snapshot[key] = key === "templates" ? rows.map(row => normalizeTemplateSettings(row, true))
      : key === "infoScreens" ? normalizeInfoScreens(rows) : rows;
  }
  validateWebsiteCalendarManualSnapshot(snapshot.websiteManualAppointments);
  return snapshot;
}

function mappedRow(row: Row, context: ReplicationRestoreContext) {
  return Object.fromEntries(Object.entries(row).map(([column, value]) => [
    column, userColumns.has(column) && value != null ? context.userIdMap.get(String(value)) ?? null : value,
  ]));
}

async function insert(client: PoolClient, departmentId: string, key: Table, rows: Row[], context: ReplicationRestoreContext) {
  if (key === "websiteOccurrences") {
    if (rows.length) await client.query(`
      INSERT INTO church_calendar_website_occurrences(department_id,appointment_id,original_start,calendar_id,starts_at,projected)
      SELECT $1,appointment_id,original_start,calendar_id,starts_at,projected
        FROM jsonb_to_recordset($2::jsonb) AS item(
          appointment_id uuid,original_start timestamp,calendar_id uuid,starts_at timestamp,projected jsonb)`,
    [departmentId, JSON.stringify(rows)]);
    return;
  }
  const table = tables[key];
  const columns = table.columns.split(" ");
  if (!("child" in table)) columns.unshift("department_id");
  const sql = `INSERT INTO ${table.name}(${columns.join(",")}) VALUES(${columns.map((_, index) => "$" + (index + 1)).join(",")})`;
  for (const source of rows) {
    const row = { ...mappedRow(source, context), department_id: departmentId };
    const result = await client.query(sql, columns.map((column) => {
      const value = (row as Row)[column];
      if (column === "content") return Buffer.from(String(value), "base64");
      if (column === "description_markdown") return value ?? null;
      if (key === "templates" && column === "responsible_contact_id") return value ?? null;
      if (column === "creation_settings") return JSON.stringify(value ?? {});
      if (column === "timing") return value == null ? null : JSON.stringify(value);
      return jsonColumns.has(column) && value != null ? JSON.stringify(value) : value;
    }));
    if (result.rowCount !== 1) throw new Error("A Church Calendar snapshot record could not be restored.");
  }
}

function canonical(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(canonical);
  if (record(value)) return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  return value;
}

export function registerCalendarReplication(context: ModuleServerContext) {
  const { pool, isDatabaseReady } = context;
  const count = async (db: Pick<PoolClient, "query">, departmentId: string) => {
    const totals = await db.query<{ count: number }>(`SELECT sum(record_count)::int AS count FROM (
      ${keys.map((key) => {
        const table = tables[key];
        const scope = "child" in table ? "JOIN church_calendar_appointments appointment ON appointment.id=item.appointment_id WHERE appointment.department_id=$1" : "WHERE item.department_id=$1";
        return `SELECT count(*) AS record_count FROM ${table.name} item ${scope}`;
      }).join(" UNION ALL ")}
    ) counts`, [departmentId]);
    return totals.rows[0].count;
  };
  context.replication.register({
    schemaVersion: "21",
    async requiresSnapshot(departmentId) {
      if (!pool || !isDatabaseReady()) return false;
      return Boolean(await count(pool, departmentId) || (await blockers(pool, departmentId)).length);
    },
    async inspect(departmentId, replication) {
      if (!pool || !isDatabaseReady()) return { ready: false, blockers: ["The Church Calendar database is unavailable."], recordCount: 0 };
      const problems = await blockers(pool, departmentId, replication);
      return { ready: problems.length === 0, blockers: problems, recordCount: await count(pool, departmentId) };
    },
    async exportSnapshot(client, departmentId, replication) {
      const problems = await blockers(client, departmentId, replication);
      if (problems.length) throw new Error(problems.join(" "));
      const snapshot = await collect(client, departmentId);
      const evidence = await collectCalendarBookingEvidence(client, departmentId);
      return evidence ? { ...snapshot, calendarBookingEvidence: evidence } : snapshot;
    },
    prepareSnapshotForPeer: async (input, seal) => {
      const snapshot = readSnapshot(input);
      return { ...snapshot, ...Object.fromEntries(tokenTables.map((key) => [key,
        snapshot[key].map((row) => ({ ...row, token_hash: { sealed: seal(String(row.token_hash)) } })),
      ])) };
    },
    restoreSnapshotFromPeer: async (input, open) => {
      const snapshot = readSnapshot(input);
      return { ...snapshot, ...Object.fromEntries(tokenTables.map((key) => [key, snapshot[key].map((row) => {
        if (!record(row.token_hash) || typeof row.token_hash.sealed !== "string") throw new Error("A Church Calendar feed or subscription was not protected for this standby.");
        const hash = open(row.token_hash.sealed);
        if (!tokenHash.test(hash)) throw new Error("A Church Calendar subscription hash is invalid.");
        return { ...row, token_hash: hash };
      })])) };
    },
    restoreDependencies: {
      moduleIds: ["core-site", "resource-scheduler"],
      validate(input, dependencies) {
        const core = dependencies.get("core-site");
        assertDependencies(readSnapshot(input), core);
        validateCalendarBookingSnapshots(input, dependencies.get("resource-scheduler"), core);
      },
    },
    async validateRestoreTarget(client, departmentId, input, replication) {
      const problems = await blockers(client, departmentId, replication);
      const blocker = problems.find((problem) => problem !== memberBlocker);
      if (blocker) throw new Error(blocker);
      if (input === undefined) {
        if (await count(client, departmentId)) throw new Error("The incoming standby snapshot omits existing Church Calendar data.");
        return;
      }
      const snapshot = readSnapshot(input);
      await rejectSnapshotDowngrade(client, departmentId, snapshot);
      await assertWebsiteCalendarManualReferences(client, departmentId, snapshot.websiteManualAppointments);
      const pageId = snapshot.websiteSettings[0]?.page_id;
      if (pageId) {
        const collision = await client.query(
          "SELECT 1 FROM church_calendar_website_settings WHERE department_id<>$1 AND page_id=$2", [departmentId, pageId],
        );
        if (collision.rowCount) throw new Error("The Website Calendar page belongs to another location.");
      }
    },
    async prepareRestore(client, departmentId, input) {
      if (input === undefined) return;
      if (record(input) && input.version === 21) {
        await client.query("DELETE FROM church_calendar_website_manual_appointments WHERE department_id=$1", [departmentId]);
      }
      for (const key of ["websiteSettings", "infoScreens", "eventChatSettings", "calendars", "generations", "tags", "agendaPublications", "signupDeactivations"] as const) {
        await client.query(`DELETE FROM ${tables[key].name} WHERE department_id=$1`, [departmentId]);
      }
    },
    async restoreSnapshot(client, departmentId, input, restoreContext) {
      const snapshot = readSnapshot(input);
      await assertWebsiteCalendarManualReferences(client, departmentId, snapshot.websiteManualAppointments);
      // Restore exceptions and extra dates before reminders and meeting requests.
      for (const key of keys) await insert(client, departmentId, key, snapshot[key], restoreContext);
      return { recordCount: keys.reduce((sum, key) => sum + snapshot[key].length, 0) };
    },
    async verifySnapshot(client, departmentId, input, restoreContext) {
      const snapshot = readSnapshot(input);
      const actual = await collect(client, departmentId);
      if (snapshot.calendarBookingEvidence !== await collectCalendarBookingEvidence(client, departmentId)) {
        return { ready: false, blockers: ["Restored Calendar and Scheduler booking links differ from the signed snapshot."] };
      }
      for (const key of keys) {
        const rows = snapshot[key].map(row => {
          const normalized = {
            ...row,
            ...(snapshot.version < (descriptionVersions[key] ?? 0) ? { description_markdown: null } : {}),
            ...(key === "templates" && snapshot.version < 11 ? { responsible_contact_id: null } : {}),
            ...(key === "templates" && snapshot.version < 12 ? { creation_settings: {} } : {}),
            ...(key === "templates" && snapshot.version < 14 ? { timing: null } : {}),
          };
          return restoreContext ? mappedRow(normalized, restoreContext) : normalized;
        });
        const signature = (items: Row[]) => items.map((row) => JSON.stringify(canonical(row))).sort();
        if (JSON.stringify(signature(rows)) !== JSON.stringify(signature(actual[key]))) {
          return { ready: false, blockers: [`Church Calendar ${key} differs from the signed snapshot.`] };
        }
      }
      return { ready: true, blockers: [] };
    },
  });
}
