import { linkedServiceTiming, myServiceDutiesSql, staffingPrivacyLabels, type CalendarDuty, type LinkedServiceTiming } from "./my-service-duties.js";
import { bookingCoverage, calendarBookingChoices, updateCalendarSeriesResources } from "./booking-choices.js";
import { searchCalendarEvents } from "./service-event-calendar-index.js";
import { buildServiceEventCalendarIndex, calendarLinksForService, loadServiceEventCalendarLinks } from "./service-event-calendar-index.js";
import { loadSelectedFactDefinitions } from "../../service-event-fact-selection.js";
import { activeTemplateResponsibleContactIds, normalizeEventTemplateDefaults } from "../../service-event-template-defaults.js";
import { registerCalendarGroupAttendance } from "./calendar-group-attendance.js";
import { registerSignupAssignment } from "./signup-assignment.js";
import { registerSignupAppointmentLinks } from "./signup-appointment-links.js";
import { registerCalendarEventChatSchedule, startCalendarEventChatSchedule } from "./event-chat-schedule.js";
import { registerCalendarSignupSchedule, setSignupSchedule, signupLeadDaysSchema, signupDeactivateDaysSchema, startCalendarSignupWorker } from "./signup-schedule.js";
import { loadCalendarSignupAvailability, loadRegistrationTemplates, lockRegistrationTemplate, copyRegistrationTemplate, createDraftRegistrationGroup } from "./registration-groups.js";
import { planCalendarSignupOccurrences } from "./signup-generation-plan.js";
import { registerCalendarRemoval } from "./remove-appointment.js";
import { registerCalendarBookingDecisions } from "./booking-decisions.js";
import { addResourcesToNewCalendarAppointment, type CalendarCreatedBooking } from "./new-appointment-resources.js";
import { newCalendarSeriesAdjustmentsSchema, normalizeNewCalendarSeriesAdjustments, type NewCalendarSeriesAdjustmentsInput } from "./new-series-adjustments.js";
import { appendDutyRequestHistory } from "../../event-staffing-request-history.js";
import { queueStaffingRoleWatchChanges } from "../../event-staffing-role-watch-changes.js";
import { publicRegistrationWindow, registrationStateSql, registrationTimeZoneJoinSql, registrationTimeZoneSql, type PublicRegistrationWindow } from "../../event-registration-window.js";
import { loadCalendarStaffingTitleAdditions } from "../../event-staffing-calendar-title.js";
import { resourceSelectionListSchema, type ResourceSelection } from "../../resource-booking-series-write.js";
import { calendarImageMetadataSchema, defaultCalendarImageMetadata, normalizeCalendarImageMetadata, type CalendarImageMetadata } from "./image-metadata.js";
import { calendarImageContentDisposition, calendarImageUploadBodyLimit, calendarImageUploadSchema, parseCalendarImageUpload, storeCalendarAppointmentImage,
  type CalendarImageUpload } from "./appointment-image-upload.js";
import { registerCalendarEmailSubscriptions } from "./email-subscriptions.js";
import { firstAssignedAppointmentOccurrence, queueAppointmentCreatedForYou } from "./appointment-created-for-you.js";
import { registerCalendarBookingDescriptions } from "./booking-descriptions.js";
import { loadPublicAgenda, registerCalendarAgendaPublications } from "./calendar-agenda-publications.js";
import { calendarEmbedContentPolicy, publicEmbedCalendarSelection, publicEmbedDateRange, publicEmbedCalendarWindow, renderCalendarEmbed, type EmbedAppointment, type EmbedSettings } from "./calendar-embed.js";
import { registerCalendarTagDefinitions } from "./tag-definitions.js";
import { calendarAppointmentAudienceSql, calendarOwningGroupVisibleSql, hasGroupVisibility } from "./appointment-audience.js";
import { loadOccurrenceRequestScope, occurrenceRequestKey, registerCalendarMeetingRequests } from "./meeting-requests.js";
import { foldIcsLine, hashFeedToken, icsEscape } from "../../calendar-feed-format.js";
import { isResourceBookingManager } from "../../resource-booking-policy.js";
import { prepareWorshipAgendaWrite } from "../../worship-agenda-song-access.js";
import { registerAppointmentTemplates } from "./appointment-templates.js";
import { loadCalendarInfoScreen, registerCalendarInfoScreens } from "./info-screens.js";
import { isCalendarInfoScreenId } from "./info-screen-settings.js";
import { calendarDescriptionForWrite, calendarDescriptionOverride, calendarDescriptionProperties, effectiveCalendarDescription,
  generatedCalendarEventDescription, normalizeCalendarDescription, type CalendarDescriptionInput } from "./appointment-description.js";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import { serviceStaffingRolesBelongToDepartment } from "../../event-staffing-roles.js";
import { validateStaffingGroupAssignments } from "../../event-staffing-role-group-requirement.js";
import type { ServicePlanItem, ServicePlanTemplate } from "@smart-church/contracts";
import { applyServiceRoleSlotCounts, serviceRoleSlotLimit, validServicePlanDuration, validServicePlanHeading, validServicePlanTiming,
  type StaffingRoleSlotCount, type StaffingRoleSlotDefinition } from "@smart-church/contracts";
import { registerCalendarReplication } from "./replication.js";
import { registerWebsiteCalendarSettings, runDueWebsiteCalendarImports } from "./website-calendar.js";
import { registerPublicWebsiteCalendar } from "./website-calendar-public.js";
import { registerWebsiteCalendarCustomizations } from "./website-calendar-customizations.js";
import { registerWebsiteCalendarManualAppointments } from "./website-calendar-manual.js";
import { registerPublicWebsiteCalendarImage } from "./website-calendar-image.js";
import { isServerModuleEnabled, type ModuleServerContext } from "../module-sdk.js";
import { calendarReminderOccurrence, calendarReminderWindow, type CalendarReminderSchedule } from "../../calendar-reminders.js";
import { appointmentInstants, appointmentWallTime, canonicalTimeZone } from "../../calendar-time.js";
import { servicePlanTemplateRevisionSql } from "../../service-plan-template-metadata.js";
import { staffingCategoryKey } from "../../event-staffing-categories.js";
import { servicePlanContactsBelongToLocation, servicePlanPositionsMatch } from "../../service-plan-responsibility.js";
import { addDays, calendarBookingWindow, calendarOccurrenceExists, cleanLocalDateTime, localDateTime, occurrenceStarts, startOfDay, wallDate, type Recurrence } from "../../calendar-occurrences.js";

import { planCalendarSeriesSplit, type ExplicitDate } from "../../calendar-series-split.js";

type CalendarScope = "community" | "group" | "personal";
type AppointmentInput = {
  calendarId: string; title: string; subtitle?: string; startsAt: string; endsAt: string; allDay?: boolean;
  place?: string; url?: string; internalOnly?: boolean; tags?: string[]; recurrence?: Recurrence | null; linkedEventId?: string | null;
  resourceBookingIds?: string[]; signupGroupId?: string | null; responsibleContactId?: string | null; timeZone?: string | null;
} & CalendarDescriptionInput;
type AppointmentRow = {
  id: string; calendar_id: string; title: string; subtitle: string; description: string; description_markdown?: string | null; starts_at: string; ends_at: string;
  all_day: boolean; place: string; url: string; internal_only: boolean; tags: string[]; recurrence: Recurrence | null;
  linked_event_id: string | null; created_by: string | null; calendar_scope: CalendarScope; calendar_name: string; responsible_contact_id?: string | null; responsible_name?: string | null;
  owner_user_id: string | null; group_id: string | null; signup_group_id?: string | null; has_image?: boolean;
  time_zone?: string | null; location_time_zone?: string;
  signup_group_calendar_active?: boolean;
};
type Occurrence = Record<string, unknown> & {
  appointmentId: string; occurrenceStartAt: string; occurrenceEndAt: string;
  startsAtUtc?: string | null; viewStartsAt?: string; viewEndsAt?: string; allDay?: boolean;
};

const calendarFields = ["title", "subtitle", "description", "descriptionMarkdown", "startsAt", "endsAt", "allDay", "place", "url", "internalOnly", "tags", "linkedEventId", "signupGroupId", "responsibleContactId"] as const;

function normalizeInput(input: AppointmentInput): AppointmentInput | string {
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const startsAt = cleanLocalDateTime(input.startsAt);
  const endsAt = cleanLocalDateTime(input.endsAt);
  if (!title || title.length > 160) return "Enter an appointment title up to 160 characters.";
  if (!startsAt || !endsAt || endsAt < startsAt) return "Choose valid start and end times.";
  const timeZone = input.timeZone == null ? input.timeZone : canonicalTimeZone(input.timeZone);
  if (input.timeZone != null && !timeZone) return "Choose a valid named time zone.";
  if (typeof input.calendarId !== "string") return "Choose a calendar.";
  if (input.signupGroupId != null && (typeof input.signupGroupId !== "string" || !/^[0-9a-f-]{36}$/i.test(input.signupGroupId))) return "Choose a valid public-signup group.";
  if (input.responsibleContactId != null && (typeof input.responsibleContactId !== "string" || !/^[0-9a-f-]{36}$/i.test(input.responsibleContactId))) return "Choose a valid responsible person.";
  const recurrence = input.recurrence ?? null;
  if (recurrence) {
    if (!["daily", "weekly", "monthly", "monthly_weekday", "yearly", "manual"].includes(recurrence.frequency)) return "Choose a supported repeat pattern.";
    if (recurrence.endsOn && !/^\d{4}-\d{2}-\d{2}$/.test(recurrence.endsOn)) return "Choose a valid recurrence end date.";
    if (recurrence.count !== undefined && (!Number.isInteger(recurrence.count) || recurrence.count < 1 || recurrence.count > 500)) return "Repeat count must be between 1 and 500.";
    if (recurrence.frequency === "manual" && (!Array.isArray(recurrence.dates) || recurrence.dates.length > 100 || recurrence.dates.some((date) => !/^\d{4}-\d{2}-\d{2}$/.test(date)))) return "Add up to 100 valid dates for a manual repeat.";
    if (recurrence.frequency === "monthly_weekday" && (!Number.isInteger(recurrence.weekday) || recurrence.weekday! < 0 || recurrence.weekday! > 6 || ![-1, 1, 2, 3, 4].includes(Number(recurrence.weekOfMonth)))) return "Choose a valid weekday and week of the month, including last.";
    if (recurrence.frequency === "monthly_weekday") {
      const initial = new Date(`${startsAt.slice(0, 10)}T00:00:00Z`);
      const ordinalMatches = recurrence.weekOfMonth === -1
        ? addDays(initial, 7).getUTCMonth() !== initial.getUTCMonth()
        : Math.floor((initial.getUTCDate() - 1) / 7) + 1 === recurrence.weekOfMonth;
      if (initial.getUTCDay() !== recurrence.weekday || !ordinalMatches) return "The appointment start date must match the selected monthly weekday.";
    }
  }
  const description = normalizeCalendarDescription(input);
  if (!description) return "Enter an appointment description up to 8,000 characters.";
  const tags = Array.isArray(input.tags) ? [...new Set(input.tags.map((tag) => String(tag).trim().slice(0, 40)).filter(Boolean))].slice(0, 30) : [];
  return {
    ...input, ...description, ...(input.timeZone !== undefined ? { timeZone } : {}), title, startsAt, endsAt, subtitle: String(input.subtitle ?? "").trim().slice(0, 240),
    place: String(input.place ?? "").trim().slice(0, 200), url: String(input.url ?? "").trim().slice(0, 1000), tags,
    recurrence: recurrence ? { frequency: recurrence.frequency, interval: Math.min(365, Math.max(1, Math.floor(Number(recurrence.interval) || 1))), weekdays: [...new Set((recurrence.weekdays ?? []).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))], ...(recurrence.frequency === "monthly_weekday" ? { weekday: recurrence.weekday, weekOfMonth: recurrence.weekOfMonth } : {}), endsOn: recurrence.endsOn, count: recurrence.count, dates: recurrence.dates } : null,
  };
}

function validAppointmentTimes(input: Pick<AppointmentInput, "startsAt" | "endsAt" | "allDay">, timeZone: string | null) {
  return !timeZone || input.allDay || appointmentInstants(input.startsAt, input.endsAt, timeZone)?.shifted === false;
}

const roleSlotCountsSchema = { type: "array", maxItems: serviceRoleSlotLimit, items: {
  type: "object", additionalProperties: false, required: ["staffingRoleId", "count"],
  // The shared helper validates count without Fastify coercing null or false to zero.
  properties: { staffingRoleId: { type: "string", format: "uuid" }, count: {} },
} } as const;

// Service events store one local date. An earlier end clock means the next day.
function fitsTimedService(start: string, end: string) {
  const date = start.slice(0, 10);
  const endDate = end.slice(0, 10);
  const from = start.slice(11, 16);
  const to = end.slice(11, 16);
  return (date === endDate && to > from) ||
    (to < from && endDate === localDateTime(addDays(startOfDay(start), 1)).slice(0, 10));
}

async function loadCalendarEventTemplate(client: PoolClient, departmentId: string, actorId: string, templateId: string, calendarId: string,
  roleSlotCounts: readonly StaffingRoleSlotCount[] = [], expectedRevision?: string,
) {
  const templateResult = await client.query<{ revision: string; positions: unknown; items: unknown; event_defaults: unknown }>(
    `SELECT positions,items,event_defaults,${servicePlanTemplateRevisionSql} FROM service_plan_templates WHERE id=$1 AND department_id=$2 AND active=true AND (calendar_id IS NULL OR calendar_id=$3) FOR SHARE`,
    [templateId, departmentId, calendarId],
  );
  const template = templateResult.rows[0];
  if (!template) { return { status: 404, error: "Active service-plan template not found for this calendar." } as const; }
  if (expectedRevision && expectedRevision !== template.revision) {
    return { status: 409, error: "The service template changed. Reload the calendar and review the staffing and run sheet again." } as const;
  }
  const validPosition = (item: unknown): item is ServicePlanTemplate["positions"][number] => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    const position = item as Record<string, unknown>;
    return typeof position.name === "string" && Boolean(position.name.trim()) && position.name.length <= 80
      && (position.category === undefined || (typeof position.category === "string" && position.category.length <= 80))
      && (position.swapAllowed === undefined || typeof position.swapAllowed === "boolean")
      && (position.staffingRoleId === undefined || (typeof position.staffingRoleId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(position.staffingRoleId)))
      && (position.qualificationIds === undefined || (Array.isArray(position.qualificationIds) && position.qualificationIds.length <= 20
        && position.qualificationIds.every((value) => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))));
  };
  const validItem = (item: unknown): item is ServicePlanItem => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    const value = item as Record<string, unknown>;
    const allowed = new Set(["agendaItemId", "title", "isSectionHeading", "sectionDurationSeconds", "startTime", "durationMinutes", "notes", "songId", "arrangementId", "position", "section", "responsiblePositions", "responsibleContactIds", "responsibilityText", "timing"]);
    if (Object.keys(value).some((key) => !allowed.has(key)) || !validServicePlanHeading(value)) return false;
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    return typeof value.title === "string" && value.title.trim().length > 0 && value.title.length <= 160
      && (value.agendaItemId === undefined || (typeof value.agendaItemId === "string" && uuid.test(value.agendaItemId)))
      && (value.startTime === undefined || (typeof value.startTime === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value.startTime)))
      && validServicePlanDuration({ durationMinutes: value.durationMinutes, songId: value.songId })
      && (value.notes === undefined || (typeof value.notes === "string" && value.notes.length <= 500))
      && (value.songId === undefined || (typeof value.songId === "string" && uuid.test(value.songId)))
      && (value.section === undefined || (typeof value.section === "string" && value.section.length <= 80))
      && (value.arrangementId === undefined || (typeof value.arrangementId === "string" && uuid.test(value.arrangementId)))
      && (value.position === undefined || (typeof value.position === "string" && value.position.length <= 80))
      && (value.responsiblePositions === undefined || (Array.isArray(value.responsiblePositions) && value.responsiblePositions.length <= 20
        && value.responsiblePositions.every(role => typeof role === "string" && role.trim() && role.length <= 80)
        && new Set(value.responsiblePositions).size === value.responsiblePositions.length))
      && (value.responsibleContactIds === undefined || (Array.isArray(value.responsibleContactIds) && value.responsibleContactIds.length <= 20
        && value.responsibleContactIds.every(id => typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
        && new Set(value.responsibleContactIds).size === value.responsibleContactIds.length))
      && (value.responsibilityText === undefined || (typeof value.responsibilityText === "string" && value.responsibilityText.length <= 1000))
      && (value.timing === undefined || value.timing === "before-service" || value.timing === "service");
  };
  if (!Array.isArray(template.positions) || template.positions.length > 40 || !template.positions.every(validPosition)
    || !Array.isArray(template.items) || template.items.length > 100 || !template.items.every(validItem)) {
    return { status: 409, error: "The selected service-plan template has invalid or unsupported content. Review and save the template before generating events." } as const;
  }
  const templatePositions = template.positions.map((item) => ({
    name: item.name.trim(),
    ...(item.category?.trim() ? { category: item.category.trim() } : {}),
    ...(item.swapAllowed === false ? { swapAllowed: false } : {}),
    ...(item.staffingRoleId ? { staffingRoleId: item.staffingRoleId.toLowerCase() } : {}),
    ...(item.qualificationIds?.length ? { qualificationIds: [...new Set(item.qualificationIds.map((id) => id.toLowerCase()))] } : {}),
  }));
  if (!await serviceStaffingRolesBelongToDepartment(client, departmentId, templatePositions)) {
    return { status: 409, error: "The selected template contains a staffing role outside this location." } as const;
  }
  const roleIds = [...new Set(roleSlotCounts.map(change => change.staffingRoleId.toLowerCase()))];
  const roles = roleIds.length ? await client.query<StaffingRoleSlotDefinition>(
    `SELECT id,name,NULLIF(category,'') AS category FROM service_staffing_roles
      WHERE department_id=$1 AND id=ANY($2::uuid[]) AND archived_at IS NULL ORDER BY id FOR SHARE`,
    [departmentId, roleIds],
  ) : { rows: [] };
  const positions = applyServiceRoleSlotCounts(templatePositions, roles.rows, roleSlotCounts);
  if (!positions) return { status: 409, error: "Choose active staffing roles once and use at most 40 event slots." } as const;
  const qualificationIds = [...new Set(positions.flatMap((position) => position.qualificationIds ?? []))];
  if (qualificationIds.length) {
    const available = await client.query(
      "SELECT id FROM service_volunteer_qualifications WHERE department_id=$1 AND active=true AND id=ANY($2::uuid[]) FOR SHARE",
      [departmentId, qualificationIds],
    );
    if (available.rowCount !== qualificationIds.length) {
      return { status: 409, error: "The template requires a volunteer qualification that is no longer active at this location. Update the template before generating events." } as const;
    }
  }
  const items = template.items;
  if (!validServicePlanTiming(items)) {
    return { status: 409, error: "The selected template has inconsistent run-sheet timing. Review and save it before generating events." } as const;
  }
  if (!servicePlanPositionsMatch(items, templatePositions)) {
    return { status: 409, error: "The selected template has plan items assigned to a role that is not present in the template." } as const;
  }
  if (!await servicePlanContactsBelongToLocation(client, departmentId, items, true)) {
    return { status: 409, error: "The selected template has plan items assigned to a person who is unavailable at this location." } as const;
  }
  const songPlan = await prepareWorshipAgendaWrite(client, departmentId, actorId, items);
  if (songPlan.error) return { status: 409, error: songPlan.error } as const;
  const remainingRoles = new Set(positions.map(position => staffingCategoryKey(position.name)));
  const copiedItems = items.map(({ agendaItemId: _id, position, responsiblePositions, ...item }) => {
    if (!roleSlotCounts.length) return { ...item, position, responsiblePositions };
    const retained = responsiblePositions?.filter(name => remainingRoles.has(staffingCategoryKey(name)));
    return { ...item, position: position && remainingRoles.has(staffingCategoryKey(position)) ? position : undefined,
      responsiblePositions: retained?.length ? retained : undefined };
  });
  const defaults = normalizeEventTemplateDefaults(template.event_defaults);
  if (defaults === undefined) return { status: 409, error: "The template contains invalid event defaults." } as const;
  const refs = defaults?.factDefinitionIds ?? null;
  const selectedFacts = refs && await loadSelectedFactDefinitions(client, departmentId, refs);
  if (selectedFacts === undefined) return { status: 409, error: "The template contains an unavailable event fact." } as const;
  const factDefinitionIds = selectedFacts?.filter(row => !row.archived_at).map(row => row.id) ?? null;
  const localResponsibleContactIds = await activeTemplateResponsibleContactIds(client, departmentId, defaults?.localResponsibleContactIds ?? []);
  return { positions, items: copiedItems, qualificationIds, factDefinitionIds, builtInFactKeys: defaults?.builtInFactKeys ?? null,
    localResponsibleContactIds, delegateStaffing: localResponsibleContactIds.length > 0 && defaults?.delegateStaffing === true };
}

const invalidAppointmentTime = "A start or end time does not exist in the selected time zone. Choose another clock time.";

function canManageCalendar(request: FastifyRequest, scope: CalendarScope, ownerId: string | null) {
  if (scope === "personal") return ownerId === request.authenticatedUser?.id;
  if (request.activeDepartmentRole === "site_admin") return true;
  if ((request.activeDepartmentModulePermissions?.["church-calendar"] ?? []).includes("manage")) return true;
  const permissions = request.activeDepartmentPermissions ?? [];
  return scope === "group" ? permissions.includes("groups_manage") || permissions.includes("events_manage") : permissions.includes("events_manage");
}

function canManageRegistrationGroups(request: FastifyRequest) {
  return request.activeDepartmentRole === "site_admin" || (request.activeDepartmentPermissions ?? []).includes("groups_manage");
}

function canManageServiceEvents(request: FastifyRequest) {
  return request.activeDepartmentRole === "site_admin" || (request.activeDepartmentPermissions ?? []).includes("events_manage");
}

function canSeePrivatePeople(request: FastifyRequest) {
  return request.activeDepartmentRole === "site_admin"
    || (request.activeDepartmentPermissions ?? []).some((permission) => permission === "people_view_private" || permission === "people_manage");
}

function responseError(reply: { code: (status: number) => { send: (body: object) => unknown } }, status: number, message: string) {
  return reply.code(status).send({ error: message });
}

function icsDateTime(value: string) { return value.replace(/[-:]/g, "").replace(/\.\d+$/, ""); }

const calendarSubscriptionAudience = `(
  (calendar.scope='personal' AND calendar.owner_user_id=membership.user_id)
  OR (calendar.scope='group' AND smart_church_group_visible(calendar.group_id,calendar.department_id,membership.user_id) AND EXISTS (
    SELECT 1 FROM church_groups church_group WHERE church_group.id=calendar.group_id
      AND church_group.department_id=calendar.department_id AND church_group.status='active'
  ) AND (
    membership.role='site_admin' OR membership.permissions && ARRAY['events_manage','groups_manage']
    OR COALESCE(membership.module_permissions->'church-calendar','[]'::jsonb) @> '["manage"]'::jsonb
    OR EXISTS (SELECT 1 FROM group_members member WHERE member.group_id=calendar.group_id
                  AND member.contact_id=membership.contact_id AND member.status='active')
  ))
)`;

const personalCalendarSubscriptionAudience = `(${calendarSubscriptionAudience} AND EXISTS (
  SELECT 1 FROM app_users subscriber WHERE subscriber.id=membership.user_id AND NOT subscriber.support_managed
))`;

async function notifyAppointmentCreator(client: PoolClient, departmentId: string, appointmentId: string, actorId: string,
  target: { appointmentId: string; originalStartAt: string } | null,
) {
  if (!isServerModuleEnabled("notifications")) return false;
  const { rows: [storage] } = await client.query<{ installed: boolean; storesContext: boolean }>(
    `SELECT to_regclass('public.module_notifications') IS NOT NULL AS installed,
       EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('public.module_notifications')
         AND attname='calendar_change_context' AND NOT attisdropped) AS "storesContext"`,
  );
  if (!storage?.installed) return false;
  const bindings = [appointmentId, departmentId, actorId, randomUUID(), ...(storage.storesContext ? [target && JSON.stringify(target)] : [])];
  const result = await client.query(
    `INSERT INTO module_notifications (id,department_id,recipient_user_id,sender_user_id,kind,title,body,in_app_enabled,email_enabled
       ${storage.storesContext ? ",calendar_change_context" : ""})
     SELECT $4,calendar.department_id,account.id,$3,'calendar_appointment_updated','Calendar appointment updated',
            'An appointment you created changed. Open Calendar to see current appointments.',true,true${storage.storesContext ? ",$5::jsonb" : ""}
       FROM church_calendar_appointments appointment
       JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id AND calendar.department_id=appointment.department_id
       JOIN department_memberships membership ON membership.department_id=calendar.department_id AND membership.user_id=appointment.created_by
       JOIN app_users account ON account.id=membership.user_id AND account.is_enabled AND NOT account.is_service_user
      WHERE appointment.id=$1 AND appointment.department_id=$2 AND appointment.archived_at IS NULL
        AND calendar.archived_at IS NULL AND account.id<>$3
        AND (calendar.scope='community' OR ${calendarSubscriptionAudience})`,
    bindings,
  );
  return Boolean(result.rowCount);
}

async function lockCalendarSeries(db: PoolClient, id: string, departmentId: string) {
  const { rows: [row] } = await db.query<{ starts_at: string; ends_at: string; recurrence: Recurrence | null }>(
    `SELECT to_char(starts_at,'YYYY-MM-DD"T"HH24:MI:SS') AS starts_at,to_char(ends_at,'YYYY-MM-DD"T"HH24:MI:SS') AS ends_at,recurrence
       FROM church_calendar_appointments WHERE id=$1 AND department_id=$2 AND archived_at IS NULL FOR UPDATE`, [id, departmentId],
  );
  return row?.recurrence ? { ...row, recurrence: row.recurrence } : null;
}



async function moveCalendarOccurrenceLinks(db: PoolClient, oldId: string, newId: string, boundary: string, selectedOverrides: Record<string, unknown>,
  targetOccurrence: (value: string) => string | null,
) {
  const { rows } = await db.query<{ original: string }>(
    `SELECT DISTINCT to_char(original,'YYYY-MM-DD"T"HH24:MI:SS') AS original FROM (
       SELECT original_start AS original FROM church_calendar_appointment_exceptions WHERE appointment_id=$1 AND original_start >= $2::timestamp
       UNION ALL SELECT occurrence_start FROM church_calendar_resource_links WHERE appointment_id=$1 AND occurrence_start >= $2::timestamp
       UNION ALL SELECT original_start FROM church_calendar_reminders WHERE appointment_id=$1 AND original_start >= $2::timestamp
       UNION ALL SELECT occurrence_start FROM church_calendar_event_generations WHERE appointment_id=$1 AND occurrence_start >= $2::timestamp
     ) attached`, [oldId, boundary],
  );
  const linked = rows.flatMap(({ original }) => {
    const nextOriginal = targetOccurrence(original);
    return nextOriginal ? [{ original, nextOriginal }] : [];
  });
  if (!linked.length) return;
  const positions = `jsonb_to_recordset($3::jsonb) AS positions(original timestamp,"nextOriginal" timestamp)`;
  const bindings = [oldId, newId, JSON.stringify(linked)];
  await db.query(`UPDATE church_calendar_appointment_exceptions e SET appointment_id=$2,original_start=positions."nextOriginal",
    overrides=CASE WHEN e.original_start=$4::timestamp THEN $5::jsonb ELSE e.overrides END
    FROM ${positions} WHERE e.appointment_id=$1 AND e.original_start=positions.original`, [...bindings, boundary, JSON.stringify(selectedOverrides)]);
  await db.query(`UPDATE church_calendar_resource_links link SET appointment_id=$2,occurrence_start=positions."nextOriginal"
    FROM ${positions} WHERE link.appointment_id=$1 AND link.occurrence_start=positions.original`, bindings);
  await db.query(`UPDATE church_calendar_reminders reminder SET appointment_id=$2,original_start=positions."nextOriginal",
    next_check_at=LEAST(reminder.next_check_at,now()) FROM ${positions}
    WHERE reminder.appointment_id=$1 AND reminder.original_start=positions.original`, bindings);
  await db.query(`UPDATE church_calendar_event_generations generation SET appointment_id=$2,occurrence_start=positions."nextOriginal"
    FROM ${positions} WHERE generation.appointment_id=$1 AND generation.occurrence_start=positions.original`, bindings);
}

function startWebsiteCalendarWorker(app: FastifyInstance, context: ModuleServerContext) {
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> | undefined;
  app.addHook("onReady", async () => {
    const onError = (error: unknown, departmentId?: string) =>
      app.log.error({ err: error, departmentId }, "Could not refresh Website Calendar imports.");
    timer = setInterval(() => {
      if (running) return;
      running = runDueWebsiteCalendarImports(context, onError).catch(onError).finally(() => { running = undefined; });
    }, 60_000);
    timer.unref();
  });
  app.addHook("onClose", async () => {
    clearInterval(timer);
    await running;
  });
}

export function registerModuleRoutes(app: FastifyInstance, context: ModuleServerContext) {
  registerCalendarGroupAttendance(app, context);
  registerCalendarEmailSubscriptions(app, context);
  registerCalendarReplication(context);
  registerWebsiteCalendarSettings(app, context);
  registerWebsiteCalendarCustomizations(app, context);
  registerWebsiteCalendarManualAppointments(app, context);
  registerPublicWebsiteCalendar(app, context);
  registerPublicWebsiteCalendarImage(app, context);
  startWebsiteCalendarWorker(app, context);
  registerAppointmentTemplates(app, context, canManageCalendar);
  registerCalendarInfoScreens(app, context);
  registerSignupAppointmentLinks(app, context, hasGroupVisibility);
  registerSignupAssignment(app, context, canManageCalendar);
  registerCalendarSignupSchedule(app, context, (request) => canManageCalendar(request, "community", null)
    && (request.activeDepartmentRole === "site_admin" || (request.activeDepartmentPermissions ?? []).includes("groups_manage")));
  registerCalendarEventChatSchedule(app, context, (request) => canManageCalendar(request, "community", null) && canManageServiceEvents(request));
  startCalendarEventChatSchedule(app, context);
  startCalendarSignupWorker(app, context);
  registerCalendarTagDefinitions(app, context, (request) => canManageCalendar(request, "community", null));
  registerCalendarMeetingRequests(app, context, canManageCalendar);
  registerCalendarBookingDescriptions(app, context, canManageCalendar);
  registerCalendarBookingDecisions(app, context, canManageCalendar);
  registerCalendarRemoval(app, context, canManageCalendar);
  registerCalendarAgendaPublications(app, context, (request) => canManageCalendar(request, "community", null), hashFeedToken);
  const unavailable = (reply: Parameters<typeof responseError>[0]) => responseError(reply, 503, "The calendar is unavailable.");
  const userId = (request: FastifyRequest) => request.authenticatedUser!.id;

  app.post<{ Params: { id: string } }>("/api/modules/church-calendar/calendars/:id/public-feed", { schema: {
    params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
  } }, async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    if (!context.validateMutation(request, reply)) return reply;
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const calendar = await context.pool.query<{ scope: CalendarScope; owner_user_id: string | null }>(`SELECT scope,owner_user_id FROM church_calendar_calendars calendar
      WHERE id=$1 AND department_id=$2 AND archived_at IS NULL AND ${calendarOwningGroupVisibleSql("$3")}`, [request.params.id, departmentId, userId(request)]);
    const row = calendar.rows[0];
    if (!row) return responseError(reply, 404, "Calendar not found.");
    if (row.scope !== "community") return responseError(reply, 400, "Only community calendars can have a public feed.");
    if (!canManageCalendar(request, row.scope, row.owner_user_id)) return responseError(reply, 403, "You cannot manage this calendar feed.");
    const token = randomBytes(32).toString("base64url");
    await context.pool.query(
      `INSERT INTO church_calendar_public_feeds(calendar_id,department_id,token_hash,created_by,revoked_at)
       VALUES($1,$2,$3,$4,NULL) ON CONFLICT(calendar_id) DO UPDATE SET department_id=EXCLUDED.department_id,token_hash=EXCLUDED.token_hash,created_by=EXCLUDED.created_by,created_at=now(),revoked_at=NULL`,
      [request.params.id, departmentId, hashFeedToken(token), userId(request)],
    );
    context.realtime.publish("module:church-calendar:changed", departmentId, { action: "public-feed-rotated" });
    return { url: `/api/public/church-calendar/feed/${token}.ics`, embedUrl: `/api/public/church-calendar/embed/${token}` };
  });

  app.delete<{ Params: { id: string } }>("/api/modules/church-calendar/calendars/:id/public-feed", { schema: {
    params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
  } }, async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    if (!context.validateMutation(request, reply)) return reply;
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const calendar = await context.pool.query<{ scope: CalendarScope; owner_user_id: string | null }>(`SELECT scope,owner_user_id FROM church_calendar_calendars calendar
      WHERE id=$1 AND department_id=$2 AND archived_at IS NULL AND ${calendarOwningGroupVisibleSql("$3")}`, [request.params.id, departmentId, userId(request)]);
    const row = calendar.rows[0];
    if (!row) return responseError(reply, 404, "Calendar not found.");
    if (row.scope !== "community" || !canManageCalendar(request, row.scope, row.owner_user_id)) return responseError(reply, 403, "You cannot manage this calendar feed.");
    await context.pool.query("UPDATE church_calendar_public_feeds SET revoked_at=now() WHERE calendar_id=$1 AND department_id=$2 AND revoked_at IS NULL", [request.params.id, departmentId]);
    context.realtime.publish("module:church-calendar:changed", departmentId, { action: "public-feed-revoked" });
    return { revoked: true };
  });

  app.post<{ Params: { id: string } }>("/api/modules/church-calendar/calendars/:id/subscription", { schema: {
    params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
  } }, async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    if (!context.validateMutation(request, reply)) return reply;
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const token = randomBytes(32).toString("base64url");
    const result = await context.pool.query(
      `INSERT INTO church_calendar_subscriptions(calendar_id,department_id,user_id,token_hash)
       SELECT calendar.id,calendar.department_id,membership.user_id,$4
         FROM church_calendar_calendars calendar JOIN department_memberships membership
           ON membership.department_id=calendar.department_id AND membership.user_id=$3
        WHERE calendar.id=$1 AND calendar.department_id=$2 AND calendar.archived_at IS NULL AND ${personalCalendarSubscriptionAudience}
       ON CONFLICT(calendar_id,user_id) DO UPDATE SET token_hash=EXCLUDED.token_hash`,
      [request.params.id, departmentId, userId(request), hashFeedToken(token)],
    );
    if (!result.rowCount) return responseError(reply, 404, "This calendar is unavailable for personal subscriptions.");
    return reply.header("Cache-Control", "private, no-store").code(201).send({ url: `/api/public/church-calendar/subscription.ics?key=${token}` });
  });

  app.delete<{ Params: { id: string } }>("/api/modules/church-calendar/calendars/:id/subscription", { schema: {
    params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
  } }, async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    if (!context.validateMutation(request, reply)) return reply;
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    await context.pool.query("DELETE FROM church_calendar_subscriptions WHERE calendar_id=$1 AND department_id=$2 AND user_id=$3", [request.params.id, departmentId, userId(request)]);
    return { revoked: true };
  });

  async function serveCalendarFeed(reply: FastifyReply, token: string, audience: "community" | "subscription" | "agenda", embed?: EmbedSettings) {
    reply.header("Cache-Control", "private, no-store").header("Referrer-Policy", "no-referrer");
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    const sourceTable = audience === "subscription" ? "church_calendar_subscriptions" : "church_calendar_public_feeds";
    const accessJoin = audience === "subscription" ? `JOIN department_memberships membership
      ON membership.department_id=feed.department_id AND membership.user_id=feed.user_id` : "";
    const accessPredicate = audience === "subscription" ? personalCalendarSubscriptionAudience : "feed.revoked_at IS NULL AND calendar.scope='community'";
    const tokenHash = hashFeedToken(token);
    const source = audience === "agenda" ? await loadPublicAgenda(context.pool, tokenHash) : (await context.pool.query<{ department_id: string; calendar_ids: string[]; calendar_choices: { id: string; name: string }[]; calendar_name: string; calendar_scope: CalendarScope; time_zone: string; local_today: string }>(
      `SELECT feed.department_id,ARRAY[feed.calendar_id] AS calendar_ids,
              jsonb_build_array(jsonb_build_object('id',calendar.id,'name',calendar.name)) AS calendar_choices,calendar.name AS calendar_name,calendar.scope AS calendar_scope,
              COALESCE(zone.name,'UTC') AS time_zone,to_char(now() AT TIME ZONE COALESCE(zone.name,'UTC'),'YYYY-MM-DD') AS local_today
         FROM ${sourceTable} feed
         JOIN departments department ON department.id=feed.department_id
         JOIN church_calendar_calendars calendar ON calendar.id=feed.calendar_id AND calendar.department_id=feed.department_id
         LEFT JOIN pg_timezone_names zone ON zone.name=department.time_zone
         ${accessJoin}
        WHERE feed.token_hash=$1 AND calendar.archived_at IS NULL AND ${accessPredicate}`, [tokenHash])).rows[0];
    if (!source) return responseError(reply, 404, "Calendar feed not found.");
    if (embed?.startdate && embed.enddate && embed.startdate > embed.enddate) {
      return responseError(reply, 400, "The embed end date must be on or after the start date.");
    }
    const window = publicEmbedCalendarWindow(source.local_today, embed);
    if (embed?.viewname === "calView" && !window) return responseError(reply, 400, "Choose a date within the public calendar range.");
    const calendarSelection = embed ? publicEmbedCalendarSelection(source.calendar_choices, embed) : undefined;
    const range = window ?? (embed ? publicEmbedDateRange(source.local_today, embed) : null);
    const from = range?.from ?? source.local_today;
    const to = range?.to ?? localDateTime(addDays(wallDate(`${from}T00:00:00`), 366)).slice(0, 10);
    const sendEmbed = (settings: EmbedSettings, appointments: EmbedAppointment[]) => reply.type("text/html; charset=utf-8")
      .header("Content-Security-Policy", calendarEmbedContentPolicy)
      .header("X-Robots-Tag", "noindex, nofollow")
      .send(renderCalendarEmbed(source.calendar_name, appointments, source.time_zone, settings, window ?? undefined, calendarSelection));
    if (embed && from > to) return sendEmbed(embed, []);
    // An authored clock time can cross the public calendar's local date boundary.
    const fromDay = embed ? localDateTime(addDays(wallDate(`${from}T00:00`), -2)).slice(0, 10) : from;
    const throughDay = embed ? localDateTime(addDays(wallDate(`${to}T00:00`), 2)).slice(0, 10) : to;
    const fromTimestamp = `${fromDay}T00:00:00`;
    const throughTimestamp = `${throughDay}T23:59:59`;
    const alteredStart = `left(exception.overrides->>'startsAt',10)
      BETWEEN to_char($3::timestamp,'YYYY-MM-DD') AND to_char($4::timestamp,'YYYY-MM-DD')`;
    const events = await context.pool.query<AppointmentRow>(
      `SELECT appointment.id,appointment.calendar_id,appointment.title,appointment.subtitle,appointment.description,
              to_char(appointment.starts_at,'YYYY-MM-DD"T"HH24:MI:SS') AS starts_at,to_char(appointment.ends_at,'YYYY-MM-DD"T"HH24:MI:SS') AS ends_at,
              appointment.all_day,appointment.place,appointment.url,appointment.internal_only,appointment.tags,appointment.recurrence,appointment.time_zone,
              appointment.linked_event_id,appointment.created_by,calendar.scope AS calendar_scope,calendar.name AS calendar_name,
              calendar.owner_user_id,calendar.group_id
         FROM church_calendar_appointments appointment JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id AND calendar.department_id=appointment.department_id
        WHERE appointment.department_id=$1 AND appointment.calendar_id=ANY($2::uuid[]) AND appointment.archived_at IS NULL AND calendar.archived_at IS NULL
          AND calendar.scope=$5 AND appointment.internal_only=false
          ${audience === "agenda" ? `AND EXISTS (SELECT 1 FROM church_calendar_agenda_publications publication
            JOIN church_calendar_agenda_calendars membership ON membership.department_id=publication.department_id AND membership.publication_id=publication.id
            JOIN church_calendar_public_feeds feed ON feed.department_id=membership.department_id AND feed.calendar_id=membership.calendar_id AND feed.revoked_at IS NULL
            WHERE publication.department_id=$1 AND publication.token_hash=$6 AND publication.revoked_at IS NULL AND membership.calendar_id=appointment.calendar_id)` : ""}
          AND ((appointment.starts_at <= $4::timestamp AND ((appointment.recurrence IS NULL AND appointment.ends_at >= $3::timestamp)
            OR (appointment.recurrence IS NOT NULL AND COALESCE(appointment.recurrence->>'endsOn','9999-12-31')::date >= $3::date)))
            ${embed ? `OR EXISTS (SELECT 1 FROM church_calendar_appointment_exceptions exception
              WHERE exception.appointment_id=appointment.id AND NOT exception.cancelled AND ${alteredStart})
               OR EXISTS (SELECT 1 FROM church_calendar_extra_dates extra WHERE extra.appointment_id=appointment.id AND extra.starts_at BETWEEN $3::timestamp AND $4::timestamp)` : ""})
        ORDER BY appointment.starts_at,appointment.title,appointment.id LIMIT 2000`, [source.department_id, calendarSelection?.selectedIds ?? source.calendar_ids, fromTimestamp, throughTimestamp, source.calendar_scope, ...(audience === "agenda" ? [tokenHash] : [])]);
    const ids = events.rows.map((item) => item.id);
    const exceptionRows = ids.length ? await context.pool.query<{ appointment_id: string; original_start: string; cancelled: boolean; overrides: Record<string, unknown> }>(
      `SELECT appointment_id,to_char(original_start,'YYYY-MM-DD"T"HH24:MI:SS') AS original_start,cancelled,overrides FROM church_calendar_appointment_exceptions WHERE appointment_id=ANY($1::uuid[])`, [ids]) : { rows: [] };
    const extraRows = ids.length ? await context.pool.query<{ appointment_id: string; starts_at: string; ends_at: string }>(
      `SELECT extra.appointment_id,to_char(extra.starts_at,'YYYY-MM-DD"T"HH24:MI:SS') AS starts_at,
              to_char(extra.ends_at,'YYYY-MM-DD"T"HH24:MI:SS') AS ends_at
         FROM church_calendar_extra_dates extra WHERE extra.appointment_id=ANY($1::uuid[])
           AND (extra.starts_at BETWEEN $2::timestamp AND $3::timestamp
             ${embed ? `OR EXISTS (SELECT 1 FROM church_calendar_appointment_exceptions exception
               WHERE exception.appointment_id=extra.appointment_id AND exception.original_start=extra.starts_at AND NOT exception.cancelled
                 AND left(exception.overrides->>'startsAt',10) BETWEEN to_char($2::timestamp,'YYYY-MM-DD') AND to_char($3::timestamp,'YYYY-MM-DD'))` : ""})`,
      [ids, fromTimestamp, throughTimestamp]) : { rows: [] };
    const exceptions = new Map(exceptionRows.rows.map((item) => [`${item.appointment_id}:${item.original_start.replace(" ", "T")}`, item]));
    const extraOccurrences = new Map<string, Map<string, string>>();
    for (const item of extraRows.rows) {
      const dates = extraOccurrences.get(item.appointment_id) ?? new Map<string, string>();
      dates.set(item.starts_at.replace(" ", "T"), item.ends_at.replace(" ", "T"));
      extraOccurrences.set(item.appointment_id, dates);
    }
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Smart-Church//Calendar//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", `X-WR-CALNAME:${icsEscape(source.calendar_name)}`];
    const stamp = icsDateTime(`${localDateTime(new Date())}Z`);
    const movedOccurrences = new Map<string, string[]>();
    if (embed) for (const exception of exceptionRows.rows) {
      const startsAt = cleanLocalDateTime(exception.overrides.startsAt);
      if (exception.cancelled || !startsAt || startsAt < fromTimestamp || startsAt > throughTimestamp) continue;
      const originals = movedOccurrences.get(exception.appointment_id) ?? [];
      originals.push(exception.original_start);
      movedOccurrences.set(exception.appointment_id, originals);
    }
    const publicAgenda: EmbedAppointment[] = [];
    const timedOccurrences: Array<{ line: number; startsAt: string; endsAt: string; timeZone: string }> = [];
    for (const row of events.rows) {
      const start = wallDate(row.starts_at);
      const duration = Math.max(0, wallDate(row.ends_at).getTime() - start.getTime());
      const additionalDates = [...(extraOccurrences.get(row.id)?.keys() ?? [])].map(wallDate);
      const moved = (movedOccurrences.get(row.id) ?? []).filter((original) => calendarOccurrenceExists(row, original)).map(wallDate);
      const starts = [...new Map([...occurrenceStarts(row, `${fromDay}T00:00`, `${throughDay}T23:59`), ...additionalDates, ...moved]
        .map((date) => [localDateTime(date), date])).values()];
      for (const occurrence of starts) {
        const original = localDateTime(occurrence);
        const exception = exceptions.get(`${row.id}:${original}`);
        if (exception?.cancelled || exception?.overrides?.internalOnly === true) continue;
        const override = exception?.overrides ?? {};
        const startsAt = cleanLocalDateTime(override.startsAt) ?? original;
        const endsAt = cleanLocalDateTime(override.endsAt) ?? extraOccurrences.get(row.id)?.get(original) ?? localDateTime(new Date(occurrence.getTime() + duration));
        const title = String(override.title ?? row.title);
        const allDay = (override.allDay ?? row.all_day) === true;
        if (embed) {
          const timed = allDay ? null : appointmentInstants(startsAt, endsAt, row.time_zone ?? source.time_zone);
          if (!allDay && !timed) continue;
          const displayStart = timed ? appointmentWallTime(Date.parse(timed.startsAtUtc), source.time_zone) : startsAt;
          const displayEnd = timed ? appointmentWallTime(Date.parse(timed.endsAtUtc), source.time_zone) : endsAt;
          const displayDate = displayStart.slice(0, 10);
          if (displayDate < from || displayDate > to) continue;
          publicAgenda.push({ originalStart: original, startsAt: displayStart, endsAt: displayEnd, allDay, title,
            subtitle: String(override.subtitle ?? row.subtitle), place: String(override.place ?? row.place),
            ...(audience === "agenda" ? { calendarName: row.calendar_name, calendarOrder: source.calendar_ids.indexOf(row.calendar_id) } : {}), id: row.id });
          continue;
        }
        const description = String(override.description ?? row.description);
        const place = String(override.place ?? row.place);
        const url = String(override.url ?? row.url);
        lines.push("BEGIN:VEVENT", `UID:${row.id}-${icsDateTime(original)}@smart-church`, `DTSTAMP:${stamp}`);
        if (allDay) {
          const startDate = startsAt.slice(0, 10);
          const endDate = endsAt.slice(0, 10);
          const endMidnight = wallDate(`${endDate}T00:00:00`);
          const nextStartDay = wallDate(`${startDate}T00:00:00`).getTime() + 86_400_000;
          const roundedEnd = endMidnight.getTime() + (wallDate(endsAt).getTime() > endMidnight.getTime() ? 86_400_000 : 0);
          const exclusiveEnd = localDateTime(new Date(Math.max(nextStartDay, roundedEnd))).slice(0, 10).replaceAll("-", "");
          lines.push(`DTSTART;VALUE=DATE:${startDate.replaceAll("-", "")}`, `DTEND;VALUE=DATE:${exclusiveEnd}`);
        } else {
          timedOccurrences.push({ line: lines.length, startsAt, endsAt, timeZone: row.time_zone ?? source.time_zone });
          lines.push("", "");
        }
        lines.push(`SUMMARY:${icsEscape(title)}`);
        if (description) lines.push(`DESCRIPTION:${icsEscape(description)}`);
        if (place) lines.push(`LOCATION:${icsEscape(place)}`);
        if (/^https:\/\/[^\u0000-\u001f\u007f]+$/i.test(url)) lines.push(`URL:${url}`);
        lines.push("END:VEVENT");
      }
    }
    if (embed) return sendEmbed(embed, publicAgenda);
    // Expand wall times using each appointment's time zone before exporting UTC instants.
    // Batch conversions to keep query size bounded even for large feeds.
    for (let offset = 0; offset < timedOccurrences.length; offset += 2000) {
      const batch = timedOccurrences.slice(offset, offset + 2000);
      const { rows } = await context.pool.query<{ line: number; starts_at: string; ends_at: string }>(
        `SELECT line,
                to_char(start_instant AT TIME ZONE 'UTC','YYYYMMDD"T"HH24MISS"Z"') AS starts_at,
                to_char((CASE WHEN local_end > local_start AND (end_instant <= start_instant OR start_instant AT TIME ZONE time_zone <> local_start)
                              THEN start_instant + (local_end - local_start)
                              ELSE end_instant END) AT TIME ZONE 'UTC','YYYYMMDD"T"HH24MISS"Z"') AS ends_at
           FROM (
             SELECT line,local_start,local_end,time_zone,
                    local_start AT TIME ZONE time_zone AS start_instant,
                    local_end AT TIME ZONE time_zone AS end_instant
               FROM unnest($1::int[],$2::timestamp[],$3::timestamp[],$4::text[]) occurrence(line,local_start,local_end,time_zone)
           ) converted`,
        [batch.map((item) => item.line), batch.map((item) => item.startsAt), batch.map((item) => item.endsAt), batch.map((item) => item.timeZone)],
      );
      for (const row of rows) {
        lines[row.line] = `DTSTART:${row.starts_at}`;
        lines[row.line + 1] = `DTEND:${row.ends_at}`;
      }
    }
    lines.push("END:VCALENDAR");
    const filename = encodeURIComponent(`${source.calendar_name}.ics`).replace(/['()*]/g, (character) => `%${character.charCodeAt(0).toString(16)}`);
    return reply.type("text/calendar; charset=utf-8")
      .header("Content-Disposition", `inline; filename="calendar.ics"; filename*=UTF-8''${filename}`)
      .send(lines.map(foldIcsLine).join("\r\n") + "\r\n");
  }

  app.get<{ Params: { token: string } }>("/api/public/church-calendar/feed/:token.ics", { schema: {
    params: { type: "object", additionalProperties: false, required: ["token"], properties: { token: { type: "string", minLength: 40, maxLength: 80, pattern: "^[A-Za-z0-9_-]+$" } } },
  } }, (request, reply) => serveCalendarFeed(reply, request.params.token, "community"));

  const calendarIdPattern = "[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}";
  const calendarIdsPattern = calendarIdPattern + "(?:," + calendarIdPattern + "){0,7}";
  const publicAgendaSchema = {
    params: { type: "object", additionalProperties: false, required: ["token"], properties: { token: { type: "string", minLength: 40, maxLength: 80, pattern: "^[A-Za-z0-9_-]+$" } } },
    querystring: { type: "object", additionalProperties: false, properties: {
      days: { type: "integer", minimum: 1, maximum: 120 }, entries: { type: "integer", minimum: 1, maximum: 50 },
      searchEntry: { type: "string", maxLength: 240 }, title: { type: "string", maxLength: 120 }, darkmode: { type: "boolean" },
      viewname: { type: "string", enum: ["eventView", "calView"] }, period: { type: "string", enum: ["day", "week", "month"] }, date: { type: "string", format: "date" },
      startdate: { type: "string", format: "date" }, enddate: { type: "string", format: "date" },
      category_id: { type: "string", pattern: "^" + calendarIdsPattern + "$" },
      category_select: { type: "string", pattern: "^(?:" + calendarIdsPattern + ")?$" },
    } },
  } as const;
  app.get<{ Params: { token: string }; Querystring: EmbedSettings }>("/api/public/church-calendar/embed/:token", { schema: publicAgendaSchema },
    (request, reply) => serveCalendarFeed(reply, request.params.token, "community", request.query));
  app.get<{ Params: { token: string }; Querystring: EmbedSettings }>("/api/public/church-calendar/agenda/:token", { schema: publicAgendaSchema },
    (request, reply) => serveCalendarFeed(reply, request.params.token, "agenda", request.query));

  app.get<{ Querystring: { key: string } }>("/api/public/church-calendar/subscription.ics", { schema: {
    querystring: { type: "object", additionalProperties: false, required: ["key"], properties: { key: { type: "string", minLength: 43, maxLength: 43, pattern: "^[A-Za-z0-9_-]+$" } } },
  } }, (request, reply) => serveCalendarFeed(reply, request.query.key, "subscription"));

  app.get<{ Querystring: { q?: string; offset?: string; selected?: string } }>("/api/modules/church-calendar/event-choices", async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const { q = "", offset = "0", selected = "" } = request.query;
    if (typeof q !== "string" || q.length > 160 || typeof selected !== "string" || selected.length > 36 ||
        typeof offset !== "string" || !/^\d{1,9}$/.test(offset)) return reply.code(400).send({ error: "Invalid event search" });
    return searchCalendarEvents(context.pool, departmentId, q, Number(offset), selected);
  });

  app.get<{ Querystring: { q?: string; offset?: string } }>("/api/modules/church-calendar/booking-choices", async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const { q = "", offset = "0" } = request.query;
    if (typeof q !== "string" || q.length > 160 || typeof offset !== "string" || !/^\d{1,9}$/.test(offset))
      return responseError(reply, 400, "Invalid booking search");
    return calendarBookingChoices(context.pool, departmentId, userId(request),
      isResourceBookingManager(request, isServerModuleEnabled("resource-scheduler")), q, Number(offset));
  });

  app.get("/api/modules/church-calendar/choices", async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const canSeeAllGroups = hasGroupVisibility(request);
    const availability = await loadCalendarSignupAvailability(context.pool);
    const groups = await context.pool.query(
      `SELECT church_group.id,church_group.name FROM church_groups church_group
        WHERE church_group.department_id=$1 AND COALESCE(to_jsonb(church_group)->>'status','active')='active' AND smart_church_group_visible(church_group.id,church_group.department_id,$2)
          AND ($3 OR EXISTS (SELECT 1 FROM department_memberships membership JOIN group_members member ON member.contact_id=membership.contact_id WHERE membership.user_id=$2 AND membership.department_id=$1 AND member.group_id=church_group.id AND member.status='active'))
        ORDER BY church_group.name LIMIT 500`, [departmentId, userId(request), canSeeAllGroups]);
    const signupGroups = availability.signupGroupsAvailable ? (await context.pool.query(
      `SELECT church_group.id,church_group.name,church_group.public_signup_token AS token FROM church_groups church_group
        WHERE church_group.department_id=$1 AND church_group.status='active' AND church_group.public_signup_enabled=true AND church_group.public_signup_token IS NOT NULL AND church_group.source_system IS NULL
           AND smart_church_group_visible(church_group.id,church_group.department_id,$2)
         ORDER BY church_group.name LIMIT 500`, [departmentId, userId(request)])).rows : [];
    const events = await context.pool.query<{ id: string; title: string; event_date: string }>(
      "SELECT id,title,event_date::text,to_char(start_time,'HH24:MI') AS time,location,cancelled_at IS NOT NULL AS cancelled FROM service_events WHERE department_id=$1 ORDER BY event_date DESC,start_time,title,id LIMIT 250", [departmentId]);
    const canSeeAllBookings = isResourceBookingManager(request, isServerModuleEnabled("resource-scheduler"));
    const bookings = await calendarBookingChoices(context.pool, departmentId, userId(request), canSeeAllBookings);
    const templatesInstalled = await context.pool.query<{ present: boolean }>("SELECT to_regclass('public.service_plan_templates') IS NOT NULL AS present");
    const canManageEvents = canManageServiceEvents(request);
    const servicePlanTemplates = canManageEvents && templatesInstalled.rows[0]?.present
      ? (await context.pool.query<Pick<ServicePlanTemplate, "id" | "revision" | "name" | "positions" | "calendarId" | "sermonSeries">>(
        `SELECT id,name,positions,${servicePlanTemplateRevisionSql},calendar_id AS "calendarId",NULLIF(sermon_series,'') AS "sermonSeries"
          FROM service_plan_templates WHERE department_id=$1 AND active=true ORDER BY lower(name),id LIMIT 250`, [departmentId],
      )).rows
      : [];
    const staffingRoles = canManageEvents ? (await context.pool.query<StaffingRoleSlotDefinition>(
      `SELECT id,name,NULLIF(category,'') AS category,only_assign_from_groups AS "onlyAssignFromGroups" FROM service_staffing_roles
        WHERE department_id=$1 AND archived_at IS NULL ORDER BY sort_order NULLS LAST,lower(category),lower(name),id`, [departmentId],
    )).rows : [];
    const canSelectPeople = canSeePrivatePeople(request);
    const canManageGroups = request.activeDepartmentRole === "site_admin" || (request.activeDepartmentPermissions ?? []).includes("groups_manage");
    const registrationFormTemplates = canManageGroups && availability.signupGroupsAvailable
      ? await loadRegistrationTemplates(context.pool, departmentId) : [];
    return { ...availability, registrationFormTemplates, groups: groups.rows, signupGroups, events: events.rows, resourceBookings: bookings.items, moreBookings: bookings.more, servicePlanTemplates, staffingRoles, canSelectPeople };
  });

  app.get<{ Querystring: { q?: string; staffing?: boolean } }>("/api/modules/church-calendar/people", { schema: {
    querystring: { type: "object", additionalProperties: false, required: ["q"], properties: { q: { type: "string", minLength: 2, maxLength: 80 }, staffing: { type: "boolean" } } },
  } }, async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const canSelectPeople = canSeePrivatePeople(request);
    if (!canSelectPeople) return responseError(reply, 403, "Private People access is required to select an appointment contact.");
    const query = (request.query.q ?? "").trim().replace(/[\\%_]/g, "").slice(0, 80);
    if (query.length < 2) return [];
    if (request.query.staffing) {
      const canManageEvents = canManageServiceEvents(request);
      if (!canManageEvents) return responseError(reply, 403, "Event management access is required to search staffing qualifications.");
      return (await context.pool.query<{ id: string; name: string; qualificationIds: string[] }>(
        `SELECT person.id,concat_ws(' ',person.first_name,person.last_name) AS name,
                COALESCE(array_agg(DISTINCT qualification.id::text) FILTER (WHERE qualification.id IS NOT NULL),'{}'::text[]) AS "qualificationIds"
           FROM contacts person
           LEFT JOIN contact_service_qualifications assignment ON assignment.department_id=person.department_id AND assignment.contact_id=person.id AND person.status='member'
           LEFT JOIN service_volunteer_qualifications qualification ON qualification.id=assignment.qualification_id AND qualification.department_id=person.department_id AND qualification.active=true
             AND (NOT qualification.requires_verification OR assignment.verified_at IS NOT NULL)
          WHERE person.department_id=$1 AND person.archived_at IS NULL
            AND (person.first_name ILIKE $2 OR person.last_name ILIKE $2 OR concat_ws(' ',person.first_name,person.last_name) ILIKE $2)
          GROUP BY person.id ORDER BY lower(person.last_name),lower(person.first_name),person.id LIMIT 50`,
        [departmentId, `%${query}%`],
      )).rows;
    }
    return (await context.pool.query<{ id: string; name: string }>(
      `SELECT id,concat_ws(' ',first_name,last_name) AS name FROM contacts
        WHERE department_id=$1 AND archived_at IS NULL
          AND (first_name ILIKE $2 OR last_name ILIKE $2 OR concat_ws(' ',first_name,last_name) ILIKE $2)
        ORDER BY lower(last_name),lower(first_name),id LIMIT 50`, [departmentId, `%${query}%`],
    )).rows;
  });

  const calendarGroupContributors = `FROM church_calendar_calendars calendar
    JOIN church_groups church_group ON church_group.id=calendar.group_id AND church_group.department_id=calendar.department_id
    JOIN department_memberships membership ON membership.department_id=calendar.department_id
    JOIN group_members member ON member.group_id=church_group.id AND member.contact_id=membership.contact_id
    WHERE calendar.id=$1 AND calendar.department_id=$2 AND membership.user_id=$3
      AND calendar.scope='group' AND calendar.archived_at IS NULL AND calendar.allow_member_appointments
      AND smart_church_group_visible(church_group.id,church_group.department_id,$3)
      AND church_group.status='active' AND member.status='active'`;

  const calendarSortOrder = { type: "integer", minimum: 0, maximum: 2_147_483_647 } as const;

  app.get("/api/modules/church-calendar/calendars", async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const result = await context.pool.query<{ scope: CalendarScope; ownerUserId: string | null; memberCanCreate: boolean; defaultServicePlanTemplateId: string | null }>(
      `SELECT calendar.id,calendar.name,calendar.scope,calendar.group_id AS "groupId",calendar.owner_user_id AS "ownerUserId",calendar.color,calendar.sort_order AS "sortOrder",
              calendar.allow_member_appointments AS "allowMemberAppointments",
              calendar.default_service_plan_template_id AS "defaultServicePlanTemplateId",
              (calendar.scope='group' AND calendar.allow_member_appointments AND church_group.status='active' AND EXISTS (
                SELECT 1 FROM group_members member WHERE member.group_id=calendar.group_id AND member.contact_id=membership.contact_id AND member.status='active'
              )) AS "memberCanCreate",
              EXISTS(SELECT 1 FROM church_calendar_public_feeds feed WHERE feed.calendar_id=calendar.id AND feed.department_id=calendar.department_id AND feed.revoked_at IS NULL) AS "hasPublicFeed",
              EXISTS(SELECT 1 FROM church_calendar_subscriptions subscription JOIN app_users subscriber ON subscriber.id=subscription.user_id AND NOT subscriber.support_managed WHERE subscription.calendar_id=calendar.id AND subscription.user_id=$2) AS "hasSubscription",
              (membership.user_id IS NOT NULL AND ${personalCalendarSubscriptionAudience}) AS "canSubscribe",
              church_group.name AS "groupName",(calendar.owner_user_id=$2) AS "isOwner"
         FROM church_calendar_calendars calendar
         LEFT JOIN church_groups church_group ON church_group.id=calendar.group_id AND church_group.department_id=calendar.department_id
         LEFT JOIN department_memberships membership ON membership.department_id=calendar.department_id AND membership.user_id=$2
        WHERE calendar.department_id=$1 AND calendar.archived_at IS NULL
          AND ${calendarAppointmentAudienceSql("$1", "$2", "$3")}
        ORDER BY CASE calendar.scope WHEN 'community' THEN 0 WHEN 'group' THEN 1 ELSE 2 END,calendar.sort_order,calendar.name,calendar.id`,
      [departmentId, userId(request), hasGroupVisibility(request)],
    );
    return result.rows.map(({ memberCanCreate, defaultServicePlanTemplateId, ...calendar }) => {
      const canManage = canManageCalendar(request, calendar.scope, calendar.ownerUserId);
      return {
        ...calendar, canManage, canCreateAppointment: canManage || memberCanCreate === true,
        ...(calendar.scope !== "personal" && canManage && canManageServiceEvents(request) ? { defaultServicePlanTemplateId } : {}),
      };
    });
  });

  // One-off appointments only. Series and exceptions require the calendar's occurrence editor.
  const linkCandidateSql = (linked: boolean) => `
    SELECT a.id,a.title,a.place,a.all_day AS "allDay",a.internal_only AS "internalOnly",
           to_char(local.start_at,'YYYY-MM-DD') AS date,to_char(local.start_at,'HH24:MI') AS time,
           to_char(local.end_at,'YYYY-MM-DD') AS "endDate",to_char(local.end_at,'HH24:MI') AS "endTime",
           a.xmin::text AS version
      FROM church_calendar_appointments a
      JOIN church_calendar_calendars calendar ON calendar.id=a.calendar_id AND calendar.department_id=a.department_id
      JOIN service_events e ON e.id=$2 AND e.department_id=a.department_id AND e.cancelled_at IS NULL
      JOIN departments d ON d.id=e.department_id
      CROSS JOIN LATERAL (
        SELECT CASE WHEN a.all_day OR a.time_zone IS NULL THEN a.starts_at
                    ELSE a.starts_at AT TIME ZONE a.time_zone AT TIME ZONE COALESCE(d.time_zone,'UTC') END AS start_at,
               CASE WHEN a.all_day OR a.time_zone IS NULL THEN a.ends_at
                    ELSE a.ends_at AT TIME ZONE a.time_zone AT TIME ZONE COALESCE(d.time_zone,'UTC') END AS end_at
      ) local
     WHERE a.department_id=$1 AND a.calendar_id=$3 AND a.archived_at IS NULL AND calendar.archived_at IS NULL
       AND ${linked ? "a.linked_event_id=e.id" : "local.start_at>=e.event_date AND local.start_at<e.event_date+1 AND a.linked_event_id IS NULL"}
       AND a.recurrence IS NULL AND NOT EXISTS (SELECT 1 FROM church_calendar_appointment_exceptions x WHERE x.appointment_id=a.id)
       AND NOT EXISTS (SELECT 1 FROM church_calendar_extra_dates x WHERE x.appointment_id=a.id)
       AND NOT EXISTS (SELECT 1 FROM church_calendar_event_generations g WHERE g.appointment_id=a.id)
       AND ${calendarAppointmentAudienceSql("$1", "$4", "$5")}`;
  const linkPath = "/api/modules/church-calendar/service-events/:id/calendars/:calendarId/candidates";
  const linkId = { type: "string", format: "uuid" };
  const linkParams = { type: "object", required: ["id", "calendarId"], properties: { id: linkId, calendarId: linkId } };
  type LinkParams = { id: string; calendarId: string };
  app.get<{ Params: LinkParams; Querystring: { mode?: "linked" } }>(linkPath, { schema: { params: linkParams,
    querystring: { type: "object", properties: { mode: { type: "string", enum: ["linked"] } } } } }, async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    const dept = await context.resolveDepartmentId(request, reply);
    if (!dept) return reply;
    if (!canManageServiceEvents(request)) return responseError(reply, 403, "Event management access required.");
    const { id, calendarId } = request.params;
    const candidates = await context.pool.query(linkCandidateSql(request.query.mode === "linked") + " ORDER BY local.start_at,a.title,a.id",
      [dept,id,calendarId,userId(request),hasGroupVisibility(request)]);
    return reply.header("Cache-Control", "private, no-store").send(candidates.rows);
  });
  app.put<{ Params: LinkParams; Body: { appointmentId: string; version: string; action?: "unlink" } }>(linkPath, {
    schema: { params: linkParams, body: { type: "object", additionalProperties: false, required: ["appointmentId","version"],
      properties: { action: { type: "string", enum: ["unlink"] }, appointmentId: linkId, version: { type: "string", pattern: "^[0-9]{1,10}$" } } } },
  }, async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    if (!context.validateMutation(request, reply)) return reply;
    const dept = await context.resolveDepartmentId(request, reply);
    if (!dept) return reply;
    if (!canManageServiceEvents(request)) return responseError(reply, 403, "Event management access required.");
    const { id, calendarId } = request.params;
    const { appointmentId, version } = request.body;
    const unlink = request.body.action === "unlink";
    const client = await context.pool.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, dept)) {
        await client.query("ROLLBACK");
        return responseError(reply, 409, "This location is read-only.");
      }
      const event = await client.query("SELECT id FROM service_events WHERE department_id=$1 AND id=$2 AND cancelled_at IS NULL FOR NO KEY UPDATE", [dept,id]);
      const candidate = await client.query(linkCandidateSql(unlink) + " AND a.id=$6 AND a.xmin::text=$7 FOR UPDATE OF a FOR SHARE OF calendar",
        [dept,id,calendarId,userId(request),hasGroupVisibility(request),appointmentId,version]);
      if (!event.rowCount || !candidate.rowCount) {
        await client.query("ROLLBACK");
        return responseError(reply, 409, "The event or appointment changed. Refresh the list and try again.");
      }
      const links = unlink ? [] : await loadServiceEventCalendarLinks(client, dept, id, userId(request), hasGroupVisibility(request));
      if (links.some(link => link.calendarId === calendarId.toLowerCase())) {
        await client.query("ROLLBACK");
        return responseError(reply, 409, "This event is already linked to the selected calendar.");
      }
      await client.query("UPDATE church_calendar_appointments SET linked_event_id=$1,updated_at=now() WHERE id=$2 AND department_id=$3",
        [unlink ? null : id,appointmentId,dept]);
      await client.query("COMMIT");
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
    context.realtime.publish("module:church-calendar:changed", dept, { action: "appointment-updated" });
    return { id: appointmentId };
  });

  app.get("/api/modules/church-calendar/service-events/calendar-index", async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const rows = await loadServiceEventCalendarLinks(context.pool, departmentId, null, userId(request), hasGroupVisibility(request));
    return reply.header("Cache-Control", "private, no-store").send(buildServiceEventCalendarIndex(rows));
  });

  app.get<{ Params: { id: string } }>("/api/modules/church-calendar/service-events/:id/calendar-links", {
    schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } },
  }, async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const canManageSignupGroups = request.activeDepartmentRole === "site_admin" || (request.activeDepartmentPermissions ?? []).includes("groups_manage");
    const rows = await loadServiceEventCalendarLinks(context.pool, departmentId, request.params.id, userId(request), hasGroupVisibility(request), canManageSignupGroups);
    const links = calendarLinksForService(rows);
    return reply.header("Cache-Control", "private, no-store").send(links);
  });
  app.post<{ Body: { name: string; scope: CalendarScope; groupId?: string; color?: string; sortOrder?: number; allowMemberAppointments?: boolean } }>("/api/modules/church-calendar/calendars", { schema: {
    body: { type: "object", additionalProperties: false, required: ["name", "scope"], properties: { name: { type: "string", minLength: 1, maxLength: 120 }, scope: { type: "string", enum: ["community", "group", "personal"] }, groupId: { type: "string", format: "uuid" }, color: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" }, sortOrder: calendarSortOrder, allowMemberAppointments: { type: "boolean" } } },
  } }, async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    if (!context.validateMutation(request, reply)) return reply;
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const scope = request.body.scope;
    if (scope !== "group" && request.body.allowMemberAppointments === true) return responseError(reply, 400, "Only group calendars can allow member appointments.");
    const name = request.body.name.trim();
    if (!name) return responseError(reply, 400, "Enter a calendar name.");
    const ownerId = scope === "personal" ? userId(request) : null;
    if (scope !== "personal" && !canManageCalendar(request, scope, ownerId)) return responseError(reply, 403, "You do not have permission to create a shared calendar.");
    if (scope === "group") {
      if (!request.body.groupId) return responseError(reply, 400, "Choose a group for this calendar.");
      const group = await context.pool.query("SELECT id FROM church_groups WHERE id=$1 AND department_id=$2 AND smart_church_group_visible(id,department_id,$3)", [request.body.groupId, departmentId, userId(request)]);
      if (!group.rowCount) return responseError(reply, 404, "The selected group was not found.");
    }
    const id = randomUUID();
    const client = await context.pool.connect();
    let created: unknown;
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return responseError(reply, 409, "This location is read-only on this installation.");
      }
      const result = await client.query(
        `INSERT INTO church_calendar_calendars(id,department_id,name,scope,group_id,owner_user_id,color,created_by,sort_order,allow_member_appointments)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id,name,scope,group_id AS "groupId",owner_user_id AS "ownerUserId",color,sort_order AS "sortOrder",allow_member_appointments AS "allowMemberAppointments"`,
        [id, departmentId, name, scope, scope === "group" ? request.body.groupId : null, ownerId, request.body.color ?? "#3b82f6", userId(request), request.body.sortOrder ?? 0, scope === "group" && request.body.allowMemberAppointments === true],
      );
      created = result.rows[0];
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    context.realtime.publish("module:church-calendar:changed", departmentId, { action: "calendar-created" });
    return reply.code(201).send(created);
  });

  app.patch<{ Params: { id: string }; Body: { name: string; color: string; sortOrder?: number; allowMemberAppointments?: boolean; defaultServicePlanTemplateId?: string | null } }>("/api/modules/church-calendar/calendars/:id", {
    schema: {
      params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
      body: { type: "object", additionalProperties: false, required: ["name", "color"], properties: {
        name: { type: "string", minLength: 1, maxLength: 120 },
        color: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
        sortOrder: calendarSortOrder,
        allowMemberAppointments: { type: "boolean" },
        defaultServicePlanTemplateId: { anyOf: [{ type: "string", format: "uuid" }, { type: "null" }] },
      } },
    },
  }, async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    if (!context.validateMutation(request, reply)) return reply;
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const name = request.body.name.trim();
    if (!name) return responseError(reply, 400, "Enter a calendar name.");

    const client = await context.pool.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return responseError(reply, 409, "This location is read-only on this installation.");
      }
      const { id } = request.params;
      const { rows: [calendar] } = await client.query<{ scope: CalendarScope; owner_user_id: string | null }>(
        `SELECT scope,owner_user_id FROM church_calendar_calendars calendar WHERE id=$1 AND department_id=$2 AND archived_at IS NULL AND ${calendarOwningGroupVisibleSql("$3")} FOR UPDATE`,
        [id, departmentId, userId(request)],
      );
      if (!calendar || !canManageCalendar(request, calendar.scope, calendar.owner_user_id)) {
        await client.query("ROLLBACK");
        return responseError(reply, 404, "Editable calendar not found.");
      }
      if (calendar.scope !== "group" && request.body.allowMemberAppointments === true) {
        await client.query("ROLLBACK");
        return responseError(reply, 400, "Only group calendars can allow member appointments.");
      }
      const defaultTemplateId = request.body.defaultServicePlanTemplateId;
      if (defaultTemplateId !== undefined) {
        if (calendar.scope === "personal" || !canManageServiceEvents(request)) {
          await client.query("ROLLBACK");
          return responseError(reply, 403, "Event management access is required to configure a shared calendar's service-plan template.");
        }
        if (defaultTemplateId) {
          const { rows: [availability] } = await client.query<{ present: boolean }>("SELECT to_regclass('public.service_plan_templates') IS NOT NULL AS present");
          if (!availability?.present) {
            await client.query("ROLLBACK");
            return responseError(reply, 409, "Service-plan templates are unavailable.");
          }
          const template = await client.query(
            "SELECT id FROM service_plan_templates WHERE id=$1 AND department_id=$2 AND active=true AND (calendar_id IS NULL OR calendar_id=$3) FOR SHARE",
            [defaultTemplateId, departmentId, id],
          );
          if (!template.rowCount) {
            await client.query("ROLLBACK");
            return responseError(reply, 400, "Choose an active service-plan template available for this calendar.");
          }
        }
      }
      const { rows: [updated] } = await client.query<{ sortOrder: number; allowMemberAppointments: boolean }>(
        `UPDATE church_calendar_calendars SET name=$3,color=$4,sort_order=COALESCE($5::integer,sort_order),
          allow_member_appointments=COALESCE($6::boolean,allow_member_appointments),
          default_service_plan_template_id=CASE WHEN $7 THEN $8::uuid ELSE default_service_plan_template_id END,updated_at=now()
          WHERE id=$1 AND department_id=$2 RETURNING sort_order AS "sortOrder",allow_member_appointments AS "allowMemberAppointments"`,
        [id, departmentId, name, request.body.color, request.body.sortOrder ?? null, request.body.allowMemberAppointments ?? null, defaultTemplateId !== undefined, defaultTemplateId ?? null],
      );
      await client.query("COMMIT");
      context.realtime.publish("module:church-calendar:changed", departmentId, { action: "calendar-updated" });
      return { id, name, color: request.body.color, ...updated, ...(defaultTemplateId !== undefined ? { defaultServicePlanTemplateId: defaultTemplateId } : {}) };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });

  const reminderParams = { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } } as const;
  const reminderOccurrenceSchema = { type: "string", pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}$" } as const;
  app.route<{ Params: { id: string; originalStart: string } }>({
    method: ["GET", "POST"],
    url: "/api/modules/church-calendar/appointments/:id/group-meetings/:originalStart",
    schema: { params: {
      type: "object", additionalProperties: false, required: ["id", "originalStart"], properties: {
        id: { type: "string", format: "uuid" }, originalStart: reminderOccurrenceSchema,
      },
    } },
    async handler(request, reply) {
      if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
      const create = request.method === "POST";
      if (create && !context.validateMutation(request, reply)) return reply;
      const departmentId = await context.resolveDepartmentId(request, reply);
      if (!departmentId) return reply;
      if (request.activeDepartmentRole !== "site_admin" && !(request.activeDepartmentPermissions ?? []).includes("groups_manage")) {
        return responseError(reply, 403, "Managing group attendance requires Groups management access.");
      }
      const original = cleanLocalDateTime(request.params.originalStart);
      if (!original) return responseError(reply, 400, "Choose a valid saved occurrence.");

      const client = await context.pool.connect();
      try {
        await client.query("BEGIN");
        const source = await client.query<{
          group_id: string; source_system: string | null; title: string; starts_at: string; recurrence: Recurrence | null;
        }>(
          `SELECT church_group.id AS group_id, church_group.source_system, appointment.title, appointment.recurrence,
                  to_char(appointment.starts_at,'YYYY-MM-DD"T"HH24:MI:SS') AS starts_at
             FROM church_calendar_appointments appointment
             JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id AND calendar.department_id=appointment.department_id
             JOIN church_groups church_group ON church_group.id=calendar.group_id AND church_group.department_id=calendar.department_id
            WHERE appointment.id=$1 AND appointment.department_id=$2 AND appointment.archived_at IS NULL
              AND calendar.archived_at IS NULL AND calendar.scope='group'
              AND smart_church_group_visible(church_group.id,church_group.department_id,$3)
            ${create ? "FOR UPDATE OF appointment, church_group" : ""}`,
          [request.params.id, departmentId, userId(request)],
        );
        const row = source.rows[0];
        if (!row) { await client.query("ROLLBACK"); return responseError(reply, 404, "Group appointment not found."); }
        if (row.source_system === "churchtools" || row.source_system === "elvanto") {
          await client.query("ROLLBACK");
          return responseError(reply, 403, "Imported group attendance is managed in the source system.");
        }
        const exception = (await client.query<{ cancelled: boolean; overrides: Record<string, unknown> }>(
          "SELECT cancelled,overrides FROM church_calendar_appointment_exceptions WHERE appointment_id=$1 AND original_start=$2::timestamp",
          [request.params.id, original],
        )).rows[0];
        const regular = calendarOccurrenceExists(row, original);
        const extra = !regular && (await client.query(
          "SELECT 1 FROM church_calendar_extra_dates WHERE appointment_id=$1 AND starts_at=$2::timestamp",
          [request.params.id, original],
        )).rowCount;
        if (exception?.cancelled || (!regular && !extra)) {
          await client.query("ROLLBACK");
          return responseError(reply, 404, "This group appointment occurrence is unavailable.");
        }

        // A one-off keeps its link when rescheduled. A series or added date uses its original wall start.
        const occurrenceKey = !row.recurrence && regular ? "single" : original;
        type LinkedMeeting = { id: string; groupId: string; date: string; title: string };
        const matching = await client.query<LinkedMeeting>(
          `SELECT id,group_id AS "groupId",meeting_date::text AS date,title FROM group_meetings
            WHERE department_id=$1 AND group_id=$2 AND calendar_appointment_id=$3 AND calendar_occurrence_key=$4`,
          [departmentId, row.group_id, request.params.id, occurrenceKey],
        );
        let meeting = matching.rows[0] ?? null;
        const created = !meeting && create;
        if (created) {
          const start = cleanLocalDateTime(exception?.overrides?.startsAt) ?? original;
          const title = typeof exception?.overrides?.title === "string" ? exception.overrides.title : row.title;
          const inserted = await client.query<LinkedMeeting>(
            `INSERT INTO group_meetings (id,department_id,group_id,meeting_date,title,calendar_appointment_id,calendar_occurrence_key)
             VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,group_id AS "groupId",meeting_date::text AS date,title`,
            [randomUUID(), departmentId, row.group_id, start.slice(0, 10), title, request.params.id, occurrenceKey],
          );
          meeting = inserted.rows[0];
          await client.query(
            `INSERT INTO group_meeting_attendance (meeting_id,contact_id)
             SELECT $1,member.contact_id FROM group_members member
             JOIN contacts contact ON contact.id=member.contact_id AND contact.department_id=$2
             WHERE member.group_id=$3 AND member.status='active'`,
            [meeting.id, departmentId, row.group_id],
          );
        }
        await client.query("COMMIT");
        if (created) context.realtime.publish("core:groups:changed", departmentId, { action: "meeting-created" });
        return reply.code(created ? 201 : 200).send({ meeting });
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
  });


  app.put<{ Params: { id: string }; Body: { occurrenceStartAt: string; minutesBefore?: number; clockTime?: string; clockTimeZone?: string } }>("/api/modules/church-calendar/appointments/:id/reminder", {
    schema: { params: reminderParams, body: { type: "object", additionalProperties: false, required: ["occurrenceStartAt"],
      properties: { occurrenceStartAt: reminderOccurrenceSchema, minutesBefore: { type: "integer", enum: [5,15,30,60,1440] },
        clockTime: { type: "string", pattern: "^(?:[01][0-9]|2[0-3]):[0-5][0-9]$" }, clockTimeZone: { type: "string", maxLength: 80 } } } },
  }, async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    if (!context.validateMutation(request, reply)) return reply;
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    if (!isServerModuleEnabled("notifications")) return responseError(reply, 409, "Enable Notifications to schedule Calendar reminders.");
    const original = cleanLocalDateTime(request.body.occurrenceStartAt);
    if (!original) return responseError(reply, 400, "Choose a valid saved occurrence.");
    const { minutesBefore, clockTime, clockTimeZone } = request.body;
    const zone = canonicalTimeZone(clockTimeZone);
    let schedule: CalendarReminderSchedule;
    if (minutesBefore !== undefined && clockTime === undefined && clockTimeZone === undefined) schedule = { minutesBefore };
    else if (minutesBefore === undefined && clockTime && zone) schedule = { clockTime, clockTimeZone: zone };
    else return responseError(reply, 400, "Choose either a lead time or a local clock time and named time zone.");
    const user = userId(request);
    const reminder = await calendarReminderOccurrence(context.pool, departmentId, user, request.params.id, original);
    if (!reminder) return responseError(reply, 404, "This occurrence is unavailable.");
    const preference = await context.pool.query<{ event_reminders_enabled: boolean }>(
      "SELECT event_reminders_enabled FROM module_notification_preferences WHERE department_id=$1 AND user_id=$2", [departmentId, user],
    );
    if (preference.rows[0]?.event_reminders_enabled === false) return responseError(reply, 409, "Enable event reminders in Notifications first.");
    const window = calendarReminderWindow(reminder, schedule);
    if (!window) return responseError(reply, 400, reminder.allDay ? "Choose a valid clock time and time zone for the all-day appointment date." : "Choose a lead time for this timed appointment.");
    if (window.dueAt <= Date.now()) return responseError(reply, 400, "Choose a reminder time that has not passed.");
    await context.pool.query(
      `INSERT INTO church_calendar_reminders(appointment_id,department_id,user_id,original_start,minutes_before,clock_time,clock_time_zone,next_check_at)
       VALUES($1,$2,$3,$4::timestamp,$5,$6::time,$7,$8)
       ON CONFLICT(appointment_id,user_id,original_start) DO UPDATE SET minutes_before=EXCLUDED.minutes_before,
         clock_time=EXCLUDED.clock_time,clock_time_zone=EXCLUDED.clock_time_zone,next_check_at=EXCLUDED.next_check_at,delivered_at=NULL`,
      [request.params.id, departmentId, user, original, "minutesBefore" in schedule ? schedule.minutesBefore : null,
        "clockTime" in schedule ? schedule.clockTime : null, "clockTime" in schedule ? schedule.clockTimeZone : null, new Date(window.dueAt)],
    );
    return { ...schedule, delivered: false };
  });
  app.delete<{ Params: { id: string }; Querystring: { occurrenceStartAt: string } }>("/api/modules/church-calendar/appointments/:id/reminder", {
    schema: { params: reminderParams, querystring: { type: "object", additionalProperties: false, required: ["occurrenceStartAt"], properties: { occurrenceStartAt: reminderOccurrenceSchema } } },
  }, async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    if (!context.validateMutation(request, reply)) return reply;
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const original = cleanLocalDateTime(request.query.occurrenceStartAt);
    if (!original) return responseError(reply, 400, "Choose a valid saved occurrence.");
    await context.pool.query(
      "DELETE FROM church_calendar_reminders WHERE appointment_id=$1 AND department_id=$2 AND user_id=$3 AND original_start=$4::timestamp",
      [request.params.id, departmentId, userId(request), original],
    );
    return { removed: true };
  });

  app.get<{ Querystring: { from?: string; to?: string; displayTimeZone?: string; appointmentId?: string; includeOverlapping?: string; meetingRequests?: "mine" | "invitations"; infoScreenId?: string } }>("/api/modules/church-calendar/appointments", async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const infoScreenId = request.query.infoScreenId;
    if (infoScreenId !== undefined && (typeof infoScreenId !== "string" || !isCalendarInfoScreenId(infoScreenId))) {
      return responseError(reply, 400, "Invalid Calendar info screen identifier.");
    }
    if (infoScreenId && !request.authenticatedUser) return responseError(reply, 401, "Sign in to open Calendar info screens.");
    if (infoScreenId) reply.header("Cache-Control", "private, no-store");
    const infoScreen = infoScreenId ? await loadCalendarInfoScreen(context.pool, departmentId, infoScreenId) : null;
    if (infoScreenId && !infoScreen) return responseError(reply, 404, "Calendar info screen not found.");
    const appointmentId = infoScreen ? undefined : request.query.appointmentId;
    if (appointmentId !== undefined && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(appointmentId)) {
      return responseError(reply, 400, "Invalid appointment identifier.");
    }
    const meetingRequests = infoScreen ? undefined : request.query.meetingRequests;
    if (meetingRequests !== undefined && meetingRequests !== "mine" && meetingRequests !== "invitations") {
      return responseError(reply, 400, "Choose a valid meeting request filter.");
    }
    if (meetingRequests) reply.header("Cache-Control", "private, no-store");
    const preference = request.query.displayTimeZone;
    const projected = Boolean(infoScreen) || preference !== undefined;
    const overlapping = Boolean(infoScreen) || (projected && request.query.includeOverlapping === "true");
    let displayZone = infoScreen?.locationTimeZone ?? (preference === "appointments" || preference === undefined ? null : canonicalTimeZone(preference));
    if (!infoScreen && preference === "location") {
      const location = await context.pool.query<{ time_zone: string }>("SELECT time_zone FROM departments WHERE id=$1", [departmentId]);
      displayZone = canonicalTimeZone(location.rows[0]?.time_zone) ?? "UTC";
    } else if (!infoScreen && projected && preference !== "appointments" && !displayZone) {
      return responseError(reply, 400, "Choose a valid display time zone.");
    }
    const when = (instant: number) => displayZone ? appointmentWallTime(instant, displayZone) : localDateTime(new Date(instant));
    const now = Date.now();
    const localNow = when(now);
    const today = localNow.slice(0, 10);
    const screenEnd = infoScreen ? localDateTime(addDays(startOfDay(today), infoScreen.settings.days - 1)).slice(0, 10) : null;
    const visibleFrom = cleanLocalDateTime((infoScreen ? undefined : request.query.from) ?? `${today}T00:00`);
    const visibleTo = cleanLocalDateTime(screenEnd ? `${screenEnd}T23:59:59` : request.query.to ?? `${when(now + 31 * 86_400_000).slice(0, 10)}T23:59:59`);
    if (!visibleFrom || !visibleTo || visibleTo < visibleFrom || ((projected || meetingRequests) && wallDate(visibleTo).getTime() - wallDate(visibleFrom).getTime() > 400 * 86_400_000)) {
      return responseError(reply, 400, "Choose a valid calendar date range of up to 400 days.");
    }
    // Authored and viewer zones can be more than one calendar date apart.
    const pad = projected ? 2 : 0;
    const from = pad ? localDateTime(addDays(startOfDay(visibleFrom), -pad)) : visibleFrom;
    const to = pad ? `${localDateTime(addDays(startOfDay(visibleTo), pad)).slice(0, 10)}T23:59:59` : visibleTo;
    const overrideWindow = `left(exception.overrides->>'startsAt',10)
      BETWEEN to_char($2::timestamp,'YYYY-MM-DD') AND to_char($3::timestamp,'YYYY-MM-DD')
      ${overlapping ? "OR (left(exception.overrides->>'endsAt',10) >= to_char($2::timestamp,'YYYY-MM-DD') AND COALESCE(left(exception.overrides->>'startsAt',10),to_char(exception.original_start,'YYYY-MM-DD')) <= to_char($3::timestamp,'YYYY-MM-DD'))" : ""}`;
    const result = await context.pool.query<AppointmentRow>(
      `SELECT appointment.id,appointment.calendar_id,appointment.title,appointment.subtitle,appointment.description,appointment.description_markdown,
              to_char(appointment.starts_at,'YYYY-MM-DD"T"HH24:MI:SS') AS starts_at,
              to_char(appointment.ends_at,'YYYY-MM-DD"T"HH24:MI:SS') AS ends_at,
              appointment.all_day,appointment.place,appointment.url,appointment.internal_only,appointment.tags,appointment.recurrence,appointment.time_zone,department.time_zone AS location_time_zone,
              appointment.linked_event_id,appointment.responsible_contact_id,appointment.created_by,calendar.scope AS calendar_scope,calendar.name AS calendar_name,
              calendar.owner_user_id,calendar.group_id,appointment.signup_group_id,
              (calendar.scope<>'group' OR EXISTS (SELECT 1 FROM church_groups owning_group
                WHERE owning_group.id=calendar.group_id AND owning_group.department_id=calendar.department_id
                  AND COALESCE(to_jsonb(owning_group)->>'status','active')='active')) AS signup_group_calendar_active,
              EXISTS(SELECT 1 FROM church_calendar_appointment_images image WHERE image.appointment_id=appointment.id AND image.department_id=appointment.department_id) AS has_image
         FROM church_calendar_appointments appointment
         JOIN departments department ON department.id=appointment.department_id
         JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id AND calendar.department_id=appointment.department_id
        WHERE appointment.department_id=$1 AND appointment.archived_at IS NULL AND calendar.archived_at IS NULL
          AND ($7::uuid IS NULL OR appointment.id=$7)
          AND ($8::uuid[] IS NULL OR calendar.id=ANY($8::uuid[]))
          AND ((appointment.starts_at <= $3::timestamp
            AND ((appointment.recurrence IS NULL AND appointment.ends_at >= $2::timestamp)
              OR (appointment.recurrence IS NOT NULL AND COALESCE(appointment.recurrence->>'endsOn','9999-12-31')::date >= $2::timestamp::date ${overlapping ? ' - (appointment.ends_at - appointment.starts_at)' : ''})))
            OR ($6::boolean AND (
              EXISTS (SELECT 1 FROM church_calendar_appointment_exceptions exception
                       WHERE exception.appointment_id=appointment.id AND NOT exception.cancelled AND (${overrideWindow}))
              OR EXISTS (SELECT 1 FROM church_calendar_extra_dates extra WHERE extra.appointment_id=appointment.id AND extra.starts_at <= $3::timestamp AND ${overlapping ? 'extra.ends_at' : 'extra.starts_at'} >= $2::timestamp)
            )))
          AND ${calendarAppointmentAudienceSql("$1", "$4", "$5")}
        ORDER BY appointment.starts_at,appointment.title LIMIT 2000`,
      [departmentId, from, to, userId(request), hasGroupVisibility(request), projected, appointmentId ?? null, infoScreen?.settings.calendarIds ?? null],
    );
    const appointments = result.rows;
    if (!appointments.length) return [];
    const signupGroupsAvailable = !infoScreen && (await loadCalendarSignupAvailability(context.pool)).signupGroupsAvailable;
    const ids = appointments.map((row) => row.id);
    const reminders = new Map((infoScreen ? [] : (await context.pool.query<{ appointment_id: string; original: string; minutes_before: number | null; clock_time: string | null; clock_time_zone: string | null; delivered: boolean }>(
      `SELECT appointment_id,to_char(original_start,'YYYY-MM-DD"T"HH24:MI:SS') AS original,minutes_before,
              left(clock_time::text,5) AS clock_time,clock_time_zone,delivered_at IS NOT NULL AS delivered
         FROM church_calendar_reminders WHERE department_id=$1 AND user_id=$2 AND appointment_id=ANY($3::uuid[])`, [departmentId, userId(request), ids],
    )).rows).map((reminder) => [`${reminder.appointment_id}:${reminder.original}`, {
      ...(reminder.minutes_before != null ? { minutesBefore: reminder.minutes_before } : { clockTime: reminder.clock_time, clockTimeZone: reminder.clock_time_zone }),
      delivered: reminder.delivered,
    }]));
    const exceptions = await context.pool.query<{ appointment_id: string; original_start: string; cancelled: boolean; overrides: Record<string, unknown> }>(
      `SELECT appointment_id,to_char(original_start,'YYYY-MM-DD"T"HH24:MI:SS') AS original_start,cancelled,overrides
         FROM church_calendar_appointment_exceptions WHERE appointment_id=ANY($1::uuid[])`, [ids],
    );
    const extraDates = await context.pool.query<{ appointment_id: string; starts_at: string; ends_at: string }>(
      `SELECT extra.appointment_id,to_char(extra.starts_at,'YYYY-MM-DD"T"HH24:MI:SS') AS starts_at,to_char(extra.ends_at,'YYYY-MM-DD"T"HH24:MI:SS') AS ends_at
         FROM church_calendar_extra_dates extra
        WHERE extra.appointment_id=ANY($1::uuid[]) AND ((extra.starts_at <= $3::timestamp AND extra.ends_at >= $2::timestamp)
          OR ($4::boolean AND EXISTS (SELECT 1 FROM church_calendar_appointment_exceptions exception
                 WHERE exception.appointment_id=extra.appointment_id AND exception.original_start=extra.starts_at
                   AND NOT exception.cancelled AND (${overrideWindow}))))`, [ids, from, to, projected],
    );
    const resourceSchedulerEnabled = isServerModuleEnabled("resource-scheduler");
    const screenResources = infoScreen?.settings.resourceIds;
    type OccurrenceResourceLink = {
      appointment_id: string; resource_booking_id: string; occurrence_start: string | null; name: string; status: string;
      lead_in_minutes: number; cleanup_minutes: number; starts_at: Date; ends_at: Date; can_manage_status: boolean; can_edit_link: boolean;
    };
    const resourceLinks = infoScreen && (!resourceSchedulerEnabled || !screenResources?.length) ? [] : (await context.pool.query<OccurrenceResourceLink>(
      `SELECT link.appointment_id,link.resource_booking_id,to_char(link.occurrence_start,'YYYY-MM-DD"T"HH24:MI:SS') AS occurrence_start,
              resource.name,booking.status,
              COALESCE((to_jsonb(booking)->>'lead_in_minutes')::int,0) AS lead_in_minutes,
              COALESCE((to_jsonb(booking)->>'cleanup_minutes')::int,0) AS cleanup_minutes,
              booking.starts_at,booking.ends_at,
              COALESCE(booking.status='approved' AND ($4 OR booking.requested_by=$3),false) AS can_edit_link,
              ($4 AND booking.source_system IS NULL AND link.occurrence_start IS NOT NULL AND booking.ends_at>now() AND booking.status IN ('requested','approved')
                AND NOT COALESCE((to_jsonb(booking)->>'is_intake_request')::boolean,false)
                AND NOT EXISTS (SELECT 1 FROM church_calendar_resource_links other WHERE other.resource_booking_id=booking.id
                  AND (other.appointment_id<>link.appointment_id OR other.occurrence_start IS DISTINCT FROM link.occurrence_start))) AS can_manage_status
         FROM church_calendar_resource_links link
         JOIN resource_bookings booking ON booking.id=link.resource_booking_id AND booking.department_id=$2
         JOIN bookable_resources resource ON resource.id=booking.resource_id AND resource.department_id=$2
        WHERE link.appointment_id=ANY($1::uuid[])
          AND (booking.requested_by=$3 OR can_view_bookable_resource(resource.department_id,resource.visibility_group_id,$3,$4))
          AND ($5::uuid[] IS NULL OR (resource.id=ANY($5::uuid[]) AND resource.active AND booking.status='approved'
            AND can_view_bookable_resource(resource.department_id,resource.visibility_group_id,$3,$4)))
        ORDER BY resource.name,booking.starts_at,link.resource_booking_id`, [
          ids, departmentId, userId(request), isResourceBookingManager(request, resourceSchedulerEnabled), screenResources ?? null,
        ],
    )).rows;
    const exceptionMap = new Map(exceptions.rows.map((row) => [`${row.appointment_id}:${row.original_start}`, row]));
    const movedStarts = new Map<string, string[]>();
    if (projected) for (const exception of exceptions.rows) {
      const start = cleanLocalDateTime(exception.overrides?.startsAt);
      const end = overlapping ? cleanLocalDateTime(exception.overrides?.endsAt) : null;
      if (exception.cancelled || (start ?? exception.original_start) > to
        || !((start && start >= from) || (end && end >= from))) continue;
      const list = movedStarts.get(exception.appointment_id);
      if (list) list.push(exception.original_start); else movedStarts.set(exception.appointment_id, [exception.original_start]);
    }
    const canViewResponsiblePeople = !infoScreen && canSeePrivatePeople(request);
    const responsibleIds = [...new Set([
      ...appointments.map((row) => row.responsible_contact_id).filter((id): id is string => Boolean(id && /^[0-9a-f-]{36}$/i.test(id))),
      ...exceptions.rows.map((row) => typeof row.overrides?.responsibleContactId === "string" && /^[0-9a-f-]{36}$/i.test(row.overrides.responsibleContactId) ? row.overrides.responsibleContactId : null).filter((id): id is string => Boolean(id)),
    ])];
    const responsiblePeople = canViewResponsiblePeople && responsibleIds.length
      ? await context.pool.query<{ id: string; name: string }>("SELECT id,concat_ws(' ',first_name,last_name) AS name FROM contacts WHERE department_id=$1 AND archived_at IS NULL AND id=ANY($2::uuid[])", [departmentId, responsibleIds])
      : { rows: [] as Array<{ id: string; name: string }> };
    const responsibleNames = new Map(responsiblePeople.rows.map((person) => [person.id, person.name]));
    const signupGroupIds = [...new Set([
      ...appointments.map((row) => row.signup_group_id).filter((id): id is string => Boolean(id)),
      ...exceptions.rows.map((row) => typeof row.overrides?.signupGroupId === "string" ? row.overrides.signupGroupId : null).filter((id): id is string => Boolean(id)),
    ])];
    const signupGroups = signupGroupsAvailable && signupGroupIds.length ? await context.pool.query<{ id: string; name: string; group_visible: boolean; public_signup_enabled: boolean; public_signup_token: string | null }>(
      "SELECT id,name,public_signup_enabled,public_signup_token,smart_church_group_visible(id,department_id,$3) AS group_visible FROM church_groups WHERE department_id=$1 AND id=ANY($2::uuid[])", [departmentId, signupGroupIds, userId(request)],
    ) : { rows: [] as Array<{ id: string; name: string; group_visible: boolean; public_signup_enabled: boolean; public_signup_token: string | null }> };
    const signupGroupsById = new Map(signupGroups.rows.map((group) => [group.id, group]));
    const eventIds = [...new Set([
      ...appointments.map((row) => row.linked_event_id),
      ...exceptions.rows.filter((row) => !row.cancelled).map((row) => row.overrides?.linkedEventId),
    ].filter((id): id is string => typeof id === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)).map((id) => id.toLowerCase()))];
    const linkedEvents = new Map(!infoScreen && eventIds.length ? (await context.pool.query<PublicRegistrationWindow & LinkedServiceTiming & {
      id: string; cancelled: boolean; token: string | null; waitlist_count: number; my_duties: CalendarDuty[];
    }>(
      `SELECT event.id,event.cancelled_at IS NOT NULL AS cancelled,${myServiceDutiesSql} AS my_duties,
              event.event_date::text AS service_date,event.is_all_day AS service_all_day,
              to_char(event.start_time,'HH24:MI') AS service_start,to_char(event.end_time,'HH24:MI') AS service_end,
              CASE WHEN event.registration_enabled AND event.cancelled_at IS NULL THEN event.registration_token END AS token,
              event.registration_capacity,event.registration_waitlist_mode,event.registration_opens_at,event.registration_closes_at,
              ${registrationStateSql} AS registration_state,${registrationTimeZoneSql} AS registration_time_zone,
              counts.registered_count,counts.waitlist_count
         FROM service_events event ${registrationTimeZoneJoinSql}
         CROSS JOIN LATERAL (
           SELECT count(*) FILTER (WHERE status='registered')::int AS registered_count,
                  count(*) FILTER (WHERE status='waitlisted')::int AS waitlist_count
             FROM event_registrations WHERE event_id=event.id AND event.registration_enabled AND event.cancelled_at IS NULL
         ) counts
        WHERE event.department_id=$1 AND event.id=ANY($2::uuid[])`, [departmentId, eventIds, userId(request), ...staffingPrivacyLabels],
    )).rows.map((event) => [event.id, event] as const) : []);
    const staffingTitleAdditions = infoScreen && !infoScreen.settings.showStaffing ? new Map<string, string>()
      : await loadCalendarStaffingTitleAdditions(context.pool, departmentId, eventIds, userId(request), canManageServiceEvents(request));
    const extraMap = new Map<string, Array<{ startsAt: string; endsAt: string }>>();
    for (const row of extraDates.rows) extraMap.set(row.appointment_id, [...(extraMap.get(row.appointment_id) ?? []), { startsAt: row.starts_at.replace(" ", "T"), endsAt: row.ends_at.replace(" ", "T") }]);
    const links = new Map<string, OccurrenceResourceLink[]>();
    for (const row of resourceLinks) {
      const key = row.occurrence_start ? `${row.appointment_id}:${row.occurrence_start}` : row.appointment_id;
      const existing = links.get(key);
      if (existing) existing.push(row); else links.set(key, [row]);
    }
    const requestScope = meetingRequests ? await loadOccurrenceRequestScope(
      context.pool, departmentId, userId(request), appointments.filter((row) => row.calendar_scope === "group").map((row) => row.id),
      visibleFrom, visibleTo,
    ) : undefined;
    const output: Occurrence[] = [];
    const screenOutput: Array<{
      id: string; startsAt: string; endsAt: string; allDay: boolean; title: string;
      subtitle: string; description: string; calendarName: string; staffing: string[]; resources: string[];
      startsAtUtc: string | null;
    }> = [];
    const groupPermission = canManageRegistrationGroups(request);
    for (const row of appointments) {
      const canManage = canManageCalendar(request, row.calendar_scope, row.owner_user_id);
      const signupGenerationUnavailable = !canManage ? "unmanaged_calendar" : !groupPermission ? "group_permission"
        : !signupGroupsAvailable ? "groups_disabled"
        : !row.signup_group_calendar_active ? "inactive_group"
        : row.internal_only ? "internal_appointment" : null;
      const seriesTimeZone = row.time_zone ?? null;
      const timeZone = seriesTimeZone ?? canonicalTimeZone(row.location_time_zone) ?? "UTC";
      const baseStart = wallDate(row.starts_at);
      const baseEnd = wallDate(row.ends_at);
      const duration = Math.max(0, baseEnd.getTime() - baseStart.getTime());
      const firstCandidate = overlapping ? localDateTime(new Date(wallDate(from).getTime() - duration)) : from;
      const starts = occurrenceStarts(row, firstCandidate, to);
      const extraEnds = new Map((extraMap.get(row.id) ?? []).map((extra) => [extra.startsAt, extra.endsAt]));
      const originals = new Set([...starts.map(localDateTime), ...extraEnds.keys()]);
      for (const original of movedStarts.get(row.id) ?? []) {
        if (!originals.has(original) && calendarOccurrenceExists(row, original)) originals.add(original);
      }
      for (const original of originals) {
        const exception = exceptionMap.get(`${row.id}:${original}`);
        if (exception?.cancelled) continue;
        const override = exception?.overrides ?? {};
        const signupGroupId = Object.prototype.hasOwnProperty.call(override, "signupGroupId") ? override.signupGroupId as string | null : row.signup_group_id;
        const rawEventId = Object.prototype.hasOwnProperty.call(override, "linkedEventId") ? override.linkedEventId : row.linked_event_id;
        const effectiveEventId = typeof rawEventId === "string" ? rawEventId.toLowerCase() : null;
        const linkedEvent = effectiveEventId ? linkedEvents.get(effectiveEventId) : undefined;
        const internalOnly = (override.internalOnly ?? row.internal_only) === true;
        if (infoScreen && !infoScreen.settings.includeInternal && internalOnly) continue;
        const title = override.title ?? row.title;
        const subtitle = override.subtitle ?? row.subtitle;
        const staffingAddition = effectiveEventId ? staffingTitleAdditions.get(effectiveEventId) : undefined;
        const registrationWindow = linkedEvent?.token && row.calendar_scope === "community" && !row.internal_only && !internalOnly
          ? publicRegistrationWindow(linkedEvent)
          : null;
        const eventRegistration = registrationWindow && linkedEvent?.token
          ? { token: linkedEvent.token, capacity: linkedEvent.registration_capacity, open: registrationWindow.registrationState === "open",
              registered: linkedEvent.registered_count, waitlisted: linkedEvent.waitlist_count, ...registrationWindow }
          : null;
        const rawResponsibleContactId = Object.prototype.hasOwnProperty.call(override, "responsibleContactId") ? override.responsibleContactId : row.responsible_contact_id;
        const responsibleContactId = typeof rawResponsibleContactId === "string" && /^[0-9a-f-]{36}$/i.test(rawResponsibleContactId) ? rawResponsibleContactId : null;
        const signupGroup = signupGroupId ? signupGroupsById.get(signupGroupId) : undefined;
        const startAt = cleanLocalDateTime(override.startsAt) ?? original;
        const endAt = cleanLocalDateTime(override.endsAt) ?? extraEnds.get(original) ?? localDateTime(new Date(wallDate(original).getTime() + duration));
        if (!projected && (endAt < from || startAt > to)) continue;
        const allDay = (override.allDay ?? row.all_day) === true;
        const instants = allDay ? null : appointmentInstants(startAt, endAt, timeZone);
        if (infoScreen && !allDay && (instants ? Date.parse(instants.endsAtUtc) <= now : endAt <= localNow)) continue;
        const viewTimeZone = displayZone ?? timeZone;
        const viewStartsAt = instants ? appointmentWallTime(Date.parse(instants.startsAtUtc), viewTimeZone) : startAt;
        const resourceWindow = allDay ? calendarBookingWindow(startAt, endAt, true, timeZone) : instants;
        const viewEndsAt = resourceWindow ? appointmentWallTime(Date.parse(resourceWindow.endsAtUtc), allDay ? timeZone : viewTimeZone) : endAt;
        const inRange = viewStartsAt <= visibleTo && (viewStartsAt >= visibleFrom || (overlapping && viewEndsAt > visibleFrom));
        if (projected && !inRange) continue;
        const requestKey = requestScope && row.calendar_scope === "group" && resourceWindow
          ? occurrenceRequestKey(row.id, original, resourceWindow.startsAtUtc, resourceWindow.endsAtUtc)
          : null;
        const myMeetingResponse = requestKey ? requestScope?.get(requestKey) : undefined;
        if (requestScope && (meetingRequests === "invitations" ? !myMeetingResponse : myMeetingResponse === null)) continue;

        const seriesBookings = links.get(row.id) ?? [];
        const bookings = [...seriesBookings, ...(links.get(`${row.id}:${original}`) ?? [])];
        if (infoScreen) {
          const start = resourceWindow ? Date.parse(resourceWindow.startsAtUtc) : Number.NaN;
          const end = resourceWindow ? Date.parse(resourceWindow.endsAtUtc) : Number.NaN;
          const bookingNames = bookings.filter((booking) => booking.ends_at.getTime() > start
            && (start === end ? booking.starts_at.getTime() <= start : booking.starts_at.getTime() < end)).map((booking) => booking.name);
          screenOutput.push({
            id: `${row.id}:${original}`, startsAt: viewStartsAt, endsAt: viewEndsAt, allDay, startsAtUtc: instants?.startsAtUtc ?? null,
            title: typeof title === "string" ? title : row.title,
            subtitle: infoScreen.settings.showSubtitle && typeof subtitle === "string" ? subtitle : "",
            description: infoScreen.settings.showDescription ? effectiveCalendarDescription(row, override).description : "",
            calendarName: row.calendar_name,
            staffing: staffingAddition ? [staffingAddition] : [],
            resources: [...new Set(bookingNames)],
          });
          continue;
        }
        const resourceBookings = bookings.map((booking) => ({
          id: booking.resource_booking_id, name: booking.name, status: booking.status,
          coverage: bookingCoverage(booking, resourceWindow),
          startsAt: booking.starts_at.toISOString(), endsAt: booking.ends_at.toISOString(),
          locationZone: canonicalTimeZone(row.location_time_zone) ?? "UTC",
          leadInMinutes: booking.lead_in_minutes, cleanupMinutes: booking.cleanup_minutes,
          ...(booking.occurrence_start ? { scope: "occurrence", canManageStatus: booking.can_manage_status, timeMismatch: !resourceWindow
            || booking.starts_at.getTime() !== Date.parse(resourceWindow.startsAtUtc) || booking.ends_at.getTime() !== Date.parse(resourceWindow.endsAtUtc) } : { scope: "series", canEditLink: booking.can_edit_link }),
        }));
        output.push({
          appointmentId: row.id, occurrenceStartAt: startAt, occurrenceEndAt: endAt, originalOccurrenceStartAt: original, seriesTimeZone, timeZone,
          ...(projected ? { viewStartsAt, viewEndsAt, viewTimeZone } : {}),
          reminder: reminders.get(`${row.id}:${original}`) ?? null,
          startsAtUtc: instants?.startsAtUtc ?? null, endsAtUtc: instants?.endsAtUtc ?? null, timeShifted: instants?.shifted ?? false, seriesStartsAt: row.starts_at, calendarId: row.calendar_id,
          calendarName: row.calendar_name, calendarScope: row.calendar_scope, groupId: row.group_id,
          title, ...(staffingAddition ? { displayTitle: title + " · " + staffingAddition } : {}),
          subtitle, ...effectiveCalendarDescription(row, override),
          allDay, place: override.place ?? row.place, url: override.url ?? row.url,
          internalOnly, tags: override.tags ?? row.tags,
          recurrence: row.recurrence, linkedEventId: linkedEvent?.id ?? null, linkedEventCancelled: linkedEvent?.cancelled ?? false, eventRegistration,
          ...(linkedEvent ? { serviceTiming: linkedServiceTiming(linkedEvent,startAt,allDay,instants) } : {}),
          ...(linkedEvent?.my_duties?.length ? { myDuties: linkedEvent.my_duties } : {}),
          ...(myMeetingResponse ? { myMeetingResponse } : {}),
          resourceBookingIds: seriesBookings.filter(booking => booking.can_edit_link).map((booking) => booking.resource_booking_id), resourceBookings,
          resourceWindow: resourceWindow && { startsAt: resourceWindow.startsAtUtc, endsAt: resourceWindow.endsAtUtc },
          signupGroupId: signupGroup?.group_visible ? signupGroupId : null,
           signupGroupName: signupGroup?.group_visible ? signupGroup.name : null,
          signupToken: signupGroup?.public_signup_enabled ? signupGroup.public_signup_token : null,
          responsibleContactId: canViewResponsiblePeople && responsibleContactId && responsibleNames.has(responsibleContactId) ? responsibleContactId : null,
          responsiblePersonName: canViewResponsiblePeople && responsibleContactId ? responsibleNames.get(responsibleContactId) ?? null : null,
          imageUrl: row.has_image ? `/api/modules/church-calendar/appointments/${row.id}/image` : null,
          canManage, ...(row.recurrence ? { signupGenerationUnavailable } : {}),
        });
      }
    }
    if (infoScreen) {
      return screenOutput.sort((left, right) => left.startsAt.slice(0, 10).localeCompare(right.startsAt.slice(0, 10))
        || Number(right.allDay) - Number(left.allDay)
        || (left.startsAtUtc && right.startsAtUtc ? left.startsAtUtc.localeCompare(right.startsAtUtc) : left.startsAt.localeCompare(right.startsAt))
        || left.title.localeCompare(right.title)).slice(0, 2500).map(({ startsAtUtc, ...entry }) => entry);
    }
    return output.sort((left, right) => {
      if (!projected) return left.occurrenceStartAt.localeCompare(right.occurrenceStartAt);
      const leftTime = left.viewStartsAt ?? left.occurrenceStartAt;
      const rightTime = right.viewStartsAt ?? right.occurrenceStartAt;
      return leftTime.slice(0, 10).localeCompare(rightTime.slice(0, 10))
        || Number(Boolean(right.allDay)) - Number(Boolean(left.allDay))
        || (displayZone && left.startsAtUtc && right.startsAtUtc ? left.startsAtUtc.localeCompare(right.startsAtUtc) : leftTime.localeCompare(rightTime));
    }).slice(0, 2500);
  });

  // A dedicated preview URL cannot trigger a write against an older server.
  for (const operation of ["", "/preview", "/selected"]) app.post<{ Params: { id: string }; Body: { throughDate: string; templateGroupId?: string; expectedDates?: string[] } }>(
    "/api/modules/church-calendar/appointments/:id/registration-groups" + operation, { schema: {
    params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
    body: { type: "object", additionalProperties: false, required: operation === "/selected" ? ["throughDate", "expectedDates"] : ["throughDate"], properties: { expectedDates: { type: "array", maxItems: 500, items: { type: "string", maxLength: 39 } }, throughDate: { type: "string", format: "date" }, templateGroupId: { type: "string", format: "uuid" } } },
  } }, async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    if (!context.validateMutation(request, reply)) return reply;
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    if (!canManageRegistrationGroups(request)) return responseError(reply, 403, "Group management access is required to create registration groups.");
    const client = await context.pool.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return responseError(reply, 409, "This location is read-only on this installation.");
      }
      const found = await client.query<AppointmentRow>(
        `SELECT appointment.id,appointment.title,to_char(appointment.starts_at,'YYYY-MM-DD"T"HH24:MI:SS') AS starts_at,
                appointment.ends_at::text AS ends_at,appointment.recurrence,appointment.all_day,appointment.subtitle,appointment.description,
                appointment.place,appointment.url,appointment.internal_only,appointment.tags,appointment.linked_event_id,appointment.created_by,
                appointment.signup_group_id,calendar.scope AS calendar_scope,calendar.name AS calendar_name,calendar.owner_user_id,calendar.group_id
           FROM church_calendar_appointments appointment JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id AND calendar.department_id=appointment.department_id
          WHERE appointment.id=$1 AND appointment.department_id=$2 AND appointment.archived_at IS NULL AND calendar.archived_at IS NULL
            AND ${calendarOwningGroupVisibleSql("$3")}
          FOR UPDATE OF appointment FOR SHARE OF calendar`,
        [request.params.id, departmentId, userId(request)],
      );
      const row = found.rows[0];
      if (!row) { await client.query("ROLLBACK"); return responseError(reply, 404, "Appointment not found."); }
      if (!canManageCalendar(request, row.calendar_scope, row.owner_user_id)) { await client.query("ROLLBACK"); return responseError(reply, 403, "You cannot change this appointment."); }
      if (!(await loadCalendarSignupAvailability(client)).signupGroupsAvailable) {
        await client.query("ROLLBACK");
        return responseError(reply, 409, "Calendar registration group creation is unavailable on this installation.");
      }
      if (!row.recurrence) { await client.query("ROLLBACK"); return responseError(reply, 400, "Registration groups can be generated only for a recurring appointment."); }
      if (row.internal_only) {
        await client.query("ROLLBACK");
        return responseError(reply, 400, "Use a calendar appointment with registration visibility to generate groups.");
      }
      if (row.calendar_scope === "group") {
        const active = await client.query("SELECT 1 FROM church_groups WHERE id=$1 AND department_id=$2 AND status='active' FOR SHARE", [row.group_id, departmentId]);
        if (!active.rowCount) { await client.query("ROLLBACK"); return responseError(reply, 409, "Registration groups require an active group calendar."); }
      }
      const templateGroupId = request.body.templateGroupId;
      if (templateGroupId) {
        const problem = await lockRegistrationTemplate(client, departmentId, templateGroupId);
        if (problem) { await client.query("ROLLBACK"); return responseError(reply, problem.status, problem.error); }
      }
      const startDate = row.starts_at.slice(0, 10);
      const throughDate = request.body.throughDate;
      const maximum = new Date(`${startDate}T00:00:00Z`); maximum.setUTCFullYear(maximum.getUTCFullYear() + 5);
      if (throughDate < startDate || throughDate > maximum.toISOString().slice(0, 10)) { await client.query("ROLLBACK"); return responseError(reply, 400, "Choose an end date from the series start through five years ahead."); }
      const recurrenceStarts = occurrenceStarts(row, `${startDate}T00:00`, `${throughDate}T23:59`, 501).map(localDateTime);
      const extraDates = await client.query<{ starts_at: string }>(
        "SELECT to_char(starts_at,'YYYY-MM-DD\"T\"HH24:MI:SS') AS starts_at FROM church_calendar_extra_dates WHERE appointment_id=$1 AND starts_at < ($2::date + 1)::timestamp ORDER BY starts_at LIMIT 501",
        [row.id, throughDate],
      );
      const starts = [...new Set([...recurrenceStarts, ...extraDates.rows.map((extra) => extra.starts_at.replace(" ", "T"))])].sort();
      if (starts.length > 500) { await client.query("ROLLBACK"); return responseError(reply, 400, "That date range contains more than 500 occurrences. Choose an earlier end date."); }
      if (!starts.length) { await client.query("ROLLBACK"); return responseError(reply, 400, "No generated occurrences fall within that date range."); }
      const existing = await client.query<{ original_start: string; cancelled: boolean; overrides: Record<string, unknown> }>(
        `SELECT to_char(original_start,'YYYY-MM-DD"T"HH24:MI:SS') AS original_start,cancelled,overrides
           FROM church_calendar_appointment_exceptions WHERE appointment_id=$1 AND original_start=ANY($2::timestamp[]) FOR UPDATE`,
        [row.id, starts],
      );
      const byStart = new Map(existing.rows.map((item) => [item.original_start.replace(" ", "T"), item]));
      const { eligible, alreadyLinked, skippedCancelled, skippedInternal } = planCalendarSignupOccurrences(starts, {
        signupGroupId: row.signup_group_id, internalOnly: row.internal_only,
      }, byStart);
      if (operation === "/preview") {
        await client.query("ROLLBACK");
        return { eligible, alreadyLinked, skippedCancelled, skippedInternal, throughDate };
      }
      const expected = request.body.expectedDates;
      const selection = operation === "/selected" ? new Set(expected) : undefined;
      if (selection && (!selection.size || selection.size !== expected?.length)) {
        await client.query("ROLLBACK");
        return responseError(reply, 400, "Select at least one date and include each date only once.");
      }
      const planned = selection ? eligible.filter(item => selection.has(item.original + "/" + item.startsAt)) : eligible;
      if (expected && (expected.length !== planned.length ||
          planned.some(({ original, startsAt }, i) => expected[i] !== original + "/" + startsAt))) {
        await client.query("ROLLBACK");
        return responseError(reply, 409, "Registration dates changed. Preview the groups again.");
      }
      await client.query("SELECT set_config('smart_church.actor_id',$1,true)", [userId(request)]);
      const createdGroupIds: string[] = [];
      for (const { original, startsAt } of planned) {
        const occurrenceTitle = byStart.get(original)?.overrides.title;
        const title = typeof occurrenceTitle === "string" && occurrenceTitle.trim() ? occurrenceTitle : row.title;
        let groupId: string;
        try {
          groupId = await createDraftRegistrationGroup(client, departmentId, row.id, row.calendar_scope === "personal" ? null : title, startsAt, original);
        } catch (error) {
          if ((error as { code?: string } | null)?.code !== "23505") throw error;
          await client.query("ROLLBACK");
          return responseError(reply, 409, "A registration group for " + startsAt.slice(0, 10) + " already exists. Review the existing groups before trying again.");
        }
        await client.query(
          `INSERT INTO church_calendar_appointment_exceptions(appointment_id,original_start,cancelled,overrides,updated_by)
           VALUES($1,$2::timestamp,false,jsonb_build_object('signupGroupId',$3::text),$4)
           ON CONFLICT(appointment_id,original_start) DO UPDATE SET cancelled=false,overrides=church_calendar_appointment_exceptions.overrides || EXCLUDED.overrides,updated_by=EXCLUDED.updated_by,updated_at=now()`,
          [row.id, original, groupId, userId(request)],
        );
        createdGroupIds.push(groupId);
      }
      if (templateGroupId && createdGroupIds.length) await copyRegistrationTemplate(client, departmentId, templateGroupId, createdGroupIds);
      const created = createdGroupIds.length;
      await client.query("COMMIT");
      if (created) {
        context.realtime.publish("module:church-calendar:changed", departmentId, { action: "registration-groups-generated" });
        context.realtime.publish("core:groups:changed", departmentId, { action: "registration-group-created" });
      }
      return { created, alreadyLinked, skippedCancelled, skippedInternal, throughDate,
        generated: planned.map(({ original, startsAt }, index) => ({ original, startsAt, groupId: createdGroupIds[index] })) };
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  });

  app.post<{ Params: { id: string }; Body: { originalStartAt?: string; expectedSchedule?: string; selectedSchedules?: string[]; throughDate: string; templateId: string; templateRevision?: string; kind: "service" | "meeting" | "community" | "other"; preview?: boolean; registrationEnabled?: boolean; registrationCapacity?: number; roleSlotCounts?: StaffingRoleSlotCount[]; staffAssignments?: Array<{ positionIndex: number; positionName: string; contactId: string; expectedStaffingRoleId?: string | null }> } }>("/api/modules/church-calendar/appointments/:id/service-events", { schema: {
    params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
    body: { type: "object", additionalProperties: false, required: ["throughDate", "templateId", "kind"], properties: { originalStartAt: { type: "string", minLength: 16, maxLength: 19 }, expectedSchedule: { type: "string", maxLength: 100 }, selectedSchedules: { type: "array", minItems: 1, maxItems: 500, uniqueItems: true, items: { type: "string", maxLength: 100 } }, throughDate: { type: "string", format: "date" }, templateId: { type: "string", format: "uuid" }, templateRevision: { type: "string", pattern: "^[0-9a-f]{64}$" }, kind: { type: "string", enum: ["service", "meeting", "community", "other"] }, preview: { type: "boolean" }, registrationEnabled: { type: "boolean" }, registrationCapacity: { type: "integer", minimum: 1, maximum: 100000 }, roleSlotCounts: roleSlotCountsSchema, staffAssignments: { type: "array", maxItems: 40, items: { type: "object", additionalProperties: false, required: ["positionIndex", "positionName", "contactId"], properties: { positionIndex: { type: "integer", minimum: 0, maximum: 39 }, positionName: { type: "string", minLength: 1, maxLength: 80 }, contactId: { type: "string", format: "uuid" }, expectedStaffingRoleId: { type: ["string", "null"], format: "uuid" } } } } } },
  } }, async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    if (!context.validateMutation(request, reply)) return reply;
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const canManageEvents = canManageServiceEvents(request);
    if (!canManageEvents) return responseError(reply, 403, "Event management access is required to generate service events.");
    const client = await context.pool.connect();
    try {
      await client.query("BEGIN");
      const found = await client.query<AppointmentRow>(
        `SELECT appointment.id,appointment.title,to_char(appointment.starts_at,'YYYY-MM-DD"T"HH24:MI:SS') AS starts_at,
                to_char(appointment.ends_at,'YYYY-MM-DD"T"HH24:MI:SS') AS ends_at,appointment.recurrence,appointment.all_day,
                appointment.time_zone,department.time_zone AS location_time_zone,
                appointment.subtitle,appointment.description,appointment.description_markdown,appointment.place,appointment.url,appointment.internal_only,appointment.tags,
                appointment.linked_event_id,appointment.created_by,appointment.calendar_id,calendar.scope AS calendar_scope,calendar.name AS calendar_name,
                calendar.owner_user_id,calendar.group_id
           FROM church_calendar_appointments appointment JOIN departments department ON department.id=appointment.department_id
           JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id AND calendar.department_id=appointment.department_id
          WHERE appointment.id=$1 AND appointment.department_id=$2 AND appointment.archived_at IS NULL AND calendar.archived_at IS NULL
            AND ${calendarOwningGroupVisibleSql("$3")} FOR UPDATE OF appointment`,
        [request.params.id, departmentId, userId(request)],
      );
      const row = found.rows[0];
      if (!row) { await client.query("ROLLBACK"); return responseError(reply, 404, "Appointment not found."); }
      if (!canManageCalendar(request, row.calendar_scope, row.owner_user_id)) { await client.query("ROLLBACK"); return responseError(reply, 403, "You cannot change this appointment."); }
      if (!row.recurrence) { await client.query("ROLLBACK"); return responseError(reply, 400, "Service events can be generated only for a recurring appointment."); }
      const startDate = row.starts_at.slice(0, 10);
      const throughDate = request.body.throughDate;
      const maximum = new Date(`${startDate}T00:00:00Z`); maximum.setUTCFullYear(maximum.getUTCFullYear() + 5);
      if (throughDate < startDate || throughDate > maximum.toISOString().slice(0, 10)) { await client.query("ROLLBACK"); return responseError(reply, 400, "Choose an end date from the series start through five years ahead."); }
      const single = cleanLocalDateTime(request.body.originalStartAt);
      if (request.body.originalStartAt !== undefined && (!single || single.slice(0,10) !== throughDate)) {
        await client.query("ROLLBACK"); return responseError(reply, 400, "Select a valid original occurrence.");
      }
      const template = await loadCalendarEventTemplate(client, departmentId, userId(request), request.body.templateId, row.calendar_id, request.body.roleSlotCounts, request.body.templateRevision);
      if (template.error !== undefined) { await client.query("ROLLBACK"); return responseError(reply, template.status, template.error); }
      const { positions, items, qualificationIds, factDefinitionIds, builtInFactKeys, localResponsibleContactIds, delegateStaffing } = template;
      const requestedAssignments = request.body.staffAssignments ?? [];
      if (requestedAssignments.length && !canSeePrivatePeople(request)) { await client.query("ROLLBACK"); return responseError(reply, 403, "Private People access is required to assign volunteers during generation."); }
      const assignmentsByIndex = new Map<number, string>();
      for (const assignment of requestedAssignments) {
        if (!Number.isInteger(assignment.positionIndex) || assignment.positionIndex < 0 || assignment.positionIndex >= positions.length
          || assignmentsByIndex.has(assignment.positionIndex)) {
          await client.query("ROLLBACK"); return responseError(reply, 400, "Choose each template role at most once for staff assignments.");
        }
        if (assignment.positionName.trim().toLocaleLowerCase() !== positions[assignment.positionIndex].name.trim().toLocaleLowerCase()
          || assignment.expectedStaffingRoleId !== undefined
            && (assignment.expectedStaffingRoleId?.toLowerCase() ?? null) !== (positions[assignment.positionIndex].staffingRoleId ?? null)) {
          await client.query("ROLLBACK"); return responseError(reply, 409, "The template roles changed after the assignment form loaded. Refresh the calendar and choose the assignments again.");
        }
        assignmentsByIndex.set(assignment.positionIndex, assignment.contactId.toLowerCase());
      }
      const assignedContactIds = [...new Set(requestedAssignments.map((assignment) => assignment.contactId.toLowerCase()))];
      if (assignedContactIds.length) {
        const contacts = await client.query("SELECT id FROM contacts WHERE department_id=$1 AND archived_at IS NULL AND id=ANY($2::uuid[]) FOR SHARE", [departmentId, assignedContactIds]);
        if (contacts.rowCount !== assignedContactIds.length) { await client.query("ROLLBACK"); return responseError(reply, 400, "Every assigned volunteer must be a People record in this location."); }
      }
      const expirations = new Map<string, string | null>();
      if (assignedContactIds.length && qualificationIds.length) {
        const { rows } = await client.query<{ contact_id: string; qualification_id: string; expires_on: string | null }>(
          `SELECT assignment.contact_id,assignment.qualification_id,assignment.expires_on::text
             FROM contact_service_qualifications assignment
             JOIN service_volunteer_qualifications qualification ON qualification.id=assignment.qualification_id AND qualification.department_id=assignment.department_id
             JOIN contacts person ON person.id=assignment.contact_id AND person.department_id=assignment.department_id
            WHERE assignment.department_id=$1 AND assignment.contact_id=ANY($2::uuid[]) AND assignment.qualification_id=ANY($3::uuid[])
              AND (NOT qualification.requires_verification OR assignment.verified_at IS NOT NULL)
              AND person.status='member' AND person.archived_at IS NULL FOR SHARE OF assignment`,
          [departmentId, assignedContactIds, qualificationIds],
        );
        for (const row of rows) expirations.set(`${row.contact_id}:${row.qualification_id}`, row.expires_on);
        for (const [index, contactId] of assignmentsByIndex) {
          const role = positions[index];
          if (role.qualificationIds?.some((id) => !expirations.has(`${contactId}:${id}`))) {
            await client.query("ROLLBACK"); return responseError(reply, 409, `The assigned volunteer does not have every required qualification for ${role.name}.`);
          }
        }
      }
      const positionsWithAssignments = positions.map((position, index) => {
        const contactId = assignmentsByIndex.get(index);
        return contactId ? { ...position, contactId } : position;
      });
      const groupError = await validateStaffingGroupAssignments(client, departmentId, positionsWithAssignments, true);
      if (groupError) { await client.query("ROLLBACK"); return responseError(reply, 409, groupError); }
      const recurrenceStarts = single ? (calendarOccurrenceExists(row, single) ? [single] : [])
        : occurrenceStarts(row, `${startDate}T00:00`, `${throughDate}T23:59`, 501).map(localDateTime);
      const extraDates = await client.query<{ starts_at: string; ends_at: string }>(
        `SELECT to_char(starts_at,'YYYY-MM-DD"T"HH24:MI:SS') AS starts_at,to_char(ends_at,'YYYY-MM-DD"T"HH24:MI:SS') AS ends_at
           FROM church_calendar_extra_dates WHERE appointment_id=$1 AND starts_at >= $2::timestamp AND starts_at < ($3::date + 1)::timestamp ORDER BY starts_at LIMIT 501`,
        [row.id, single ?? `${startDate}T00:00:00`, throughDate],
      );
      const starts = [...new Set([...recurrenceStarts, ...extraDates.rows.map((extra) => extra.starts_at.replace(" ", "T"))])].filter(start => !single || start === single).sort();
      if (starts.length > 500) { await client.query("ROLLBACK"); return responseError(reply, 400, "That date range contains more than 500 occurrences. Choose an earlier end date."); }
      if (!starts.length) { await client.query("ROLLBACK"); return responseError(reply, 400, "No generated occurrences fall within that date range."); }
      const exceptions = await client.query<{ original_start: string; cancelled: boolean; overrides: Record<string, unknown> }>(
        `SELECT to_char(original_start,'YYYY-MM-DD"T"HH24:MI:SS') AS original_start,cancelled,overrides FROM church_calendar_appointment_exceptions
          WHERE appointment_id=$1 AND original_start >= $2::timestamp AND original_start < ($3::date + 1)::timestamp FOR UPDATE`,
        [row.id, single ?? `${startDate}T00:00:00`, throughDate],
      );
      const byStart = new Map(exceptions.rows.map((item) => [item.original_start.replace(" ", "T"), item]));
      const effectiveLink = (start: string) => {
        const override = byStart.get(start)?.overrides ?? {};
        return Object.prototype.hasOwnProperty.call(override, "linkedEventId") ? override.linkedEventId : row.linked_event_id;
      };
      const requestedSchedules = request.body.selectedSchedules;
      const selectedStarts = new Set<string>();
      if (requestedSchedules) {
        for (const value of requestedSchedules) {
          let record: unknown;
          try { record = JSON.parse(value); } catch { record = null; }
          if (single || !Array.isArray(record) || typeof record[0] !== "string" || selectedStarts.has(record[0])) {
            await client.query("ROLLBACK");
            return responseError(reply, 400, "Select valid service dates only once.");
          }
          selectedStarts.add(record[0]);
        }
      }
      const pending = starts.filter(start => (!requestedSchedules || selectedStarts.has(start)) &&
        !byStart.get(start)?.cancelled && !effectiveLink(start));
      const registrationEnabled = request.body.registrationEnabled === true;
      const registrationCapacity = request.body.registrationCapacity ?? null;
      if (!registrationEnabled && registrationCapacity !== null) {
        await client.query("ROLLBACK");
        return responseError(reply, 400, "Enable public registration to set a capacity.");
      }
      const allowsPublicSignup = (original: string) => row.calendar_scope === "community" && !row.internal_only
        && byStart.get(original)?.overrides.internalOnly !== true;
      if (registrationEnabled && pending.some(start => !allowsPublicSignup(start))) {
        await client.query("ROLLBACK");
        return responseError(reply, 400, "Public registration requires a community appointment with no internal occurrences to generate.");
      }
      const duration = wallDate(row.ends_at).getTime() - wallDate(row.starts_at).getTime();
      const locationZone = canonicalTimeZone(row.location_time_zone) ?? "UTC";
      const appointmentZone = row.time_zone ?? locationZone;
      const extraEnds = new Map(extraDates.rows.map((date) => [date.starts_at, date.ends_at]));
      const planned: Array<{ original: string; title: string; location: string; date: string; startTime: string; endTime: string | null; allDay: boolean }> = [];
      for (const original of pending) {
        const override = byStart.get(original)?.overrides ?? {};
        const allDay = (override.allDay ?? row.all_day) === true;
        const start = cleanLocalDateTime(override.startsAt) ?? original;
        const title = typeof override.title === "string" && override.title.trim() ? override.title.trim() : row.title;
        const place = typeof override.place === "string" ? override.place.trim() : row.place;
        const location = (place || row.calendar_name || "Church").slice(0, 160);
        if (allDay) { planned.push({ original, title, location, date: start.slice(0, 10), startTime: "00:00", endTime: null, allDay }); continue; }
        const end = cleanLocalDateTime(override.endsAt) ?? extraEnds.get(original) ?? localDateTime(new Date(wallDate(original).getTime() + duration));
        const instants = appointmentInstants(start, end, appointmentZone);
        if (!instants) { await client.query("ROLLBACK"); return responseError(reply, 400, "The appointment duration is not valid for a service event."); }
        const localStart = appointmentWallTime(Date.parse(instants.startsAtUtc), locationZone);
        const localEnd = appointmentWallTime(Date.parse(instants.endsAtUtc), locationZone);
        const date = localStart.slice(0, 10);
        if (!fitsTimedService(localStart, localEnd)) { await client.query("ROLLBACK"); return responseError(reply, 400, "A timed service must span less than 24 hours in local time."); }
        const startTime = localStart.slice(11, 16);
        const endTime = localEnd.slice(11, 16);

        planned.push({ original, title, location, date, startTime, endTime, allDay });
      }
      const schedules = planned.map(item => JSON.stringify([item.original,
        createHash("sha256").update(JSON.stringify(item)).digest("base64url")]));
      if (requestedSchedules && (requestedSchedules.length !== schedules.length || schedules.some((value, i) => requestedSchedules[i] !== value))) {
        await client.query("ROLLBACK");
        return responseError(reply, 409, "Selected service dates changed. Preview the dates again.");
      }
      const schedule = single ? schedules[0] : undefined;
      if (!request.body.preview && ((schedule && schedule !== request.body.expectedSchedule) || (!single && request.body.expectedSchedule))) {
        await client.query("ROLLBACK");
        return responseError(reply, 409, "The appointment schedule changed. Preview the occurrence again.");
      }
      const latestDate = planned.reduce((latest, occurrence) => occurrence.date > latest ? occurrence.date : latest, "");
      for (const [index, contactId] of assignmentsByIndex) {
        const role = positions[index];
        if (role.qualificationIds?.some((id) => {
          const expiration = expirations.get(`${contactId}:${id}`);
          return expiration != null && expiration < latestDate;
        })) {
          await client.query("ROLLBACK");
          return responseError(reply, 409, `A required qualification for ${role.name} expires before the final planned service on ${latestDate}.`);
        }
      }
      if (request.body.preview) {
        await client.query("ROLLBACK");
        return { preview: true, occurrences: starts.length, planned: planned.length,
          ...(single ? { originalStartAt: single, schedule, occurrence: planned[0] ?? null }
            : { dates: planned.map((item, i) => ({ ...item, schedule: schedules[i], allowsPublicSignup: allowsPublicSignup(item.original) })) }), staffingSlotCount: positions.length,
          alreadyLinked: starts.filter((start) => Boolean(effectiveLink(start))).length, skippedCancelled: starts.filter((start) => Boolean(byStart.get(start)?.cancelled)).length, throughDate };
      }
      const generated: { original: string; title: string; location: string; eventId: string; date: string; startTime: string; allDay: boolean }[] = [];
      const staffedPositions = [...assignmentsByIndex];
      const staffedIndexes = staffedPositions.map(([index]) => index);
      const staffedContacts = staffedPositions.map(([, contactId]) => contactId);
      for (const { original: start, title, location: eventLocation, date, startTime, endTime, allDay } of planned) {
        const eventId = randomUUID();
        const description = generatedCalendarEventDescription(effectiveCalendarDescription(row, byStart.get(start)?.overrides));
        await client.query(
          `INSERT INTO service_events(id,department_id,title,kind,event_date,is_all_day,start_time,end_time,location,description,room,asset_ids,positions,time_plan,recurrence_id,registration_enabled,registration_capacity,registration_token,fact_definition_ids,built_in_fact_keys,responsible_contact_id,additional_responsible_contact_ids,delegate_staffing,description_markdown)
           VALUES($1,$2,$3,$4,$5::date,$6,$7::time,$8::time,$9,$10,'',ARRAY[]::uuid[],$11::jsonb,$12::jsonb,$13,$14,$15,$16,$17::uuid[],$18::text[],$19::uuid,$20::uuid[],$21,$22)`,
          [eventId, departmentId, title, request.body.kind, date, allDay, startTime, endTime, eventLocation, description.description, JSON.stringify(positionsWithAssignments), JSON.stringify(items), row.id, registrationEnabled, registrationCapacity, registrationEnabled ? randomUUID() : null, factDefinitionIds, builtInFactKeys, localResponsibleContactIds[0] ?? null, localResponsibleContactIds.slice(1), delegateStaffing, description.descriptionMarkdown],
        );
        if (staffedPositions.length) {
          await client.query(
            `INSERT INTO event_position_responses(event_id,position_index,contact_id,status)
             SELECT $1, staff.position_index, staff.contact_id, 'pending'
             FROM unnest($2::integer[], $3::uuid[]) AS staff(position_index, contact_id)`,
            [eventId, staffedIndexes, staffedContacts],
          );
          await appendDutyRequestHistory(client, departmentId, eventId, staffedPositions.map(([positionIndex, contactId]) => ({
            contactId, positionIndex, positionName: positions[positionIndex].name, status: "pending",
          })), "roster");
        }
        await queueStaffingRoleWatchChanges(client, departmentId, eventId, { positions: [] }, { positions: positionsWithAssignments });
        await client.query(
          `INSERT INTO church_calendar_appointment_exceptions(appointment_id,original_start,cancelled,overrides,updated_by)
           VALUES($1,$2::timestamp,false,jsonb_build_object('linkedEventId',$3::text),$4)
           ON CONFLICT(appointment_id,original_start) DO UPDATE SET overrides=church_calendar_appointment_exceptions.overrides || EXCLUDED.overrides,updated_by=EXCLUDED.updated_by,updated_at=now()`,
          [row.id, start, eventId, userId(request)],
        );
        await client.query(
          "INSERT INTO church_calendar_event_generations(id,department_id,appointment_id,occurrence_start,service_event_id,template_id,actor_user_id) VALUES($1,$2,$3,$4::timestamp,$5,$6,$7)",
          [randomUUID(), departmentId, row.id, start, eventId, request.body.templateId, userId(request)],
        );
        generated.push({ original: start, title, location: eventLocation, eventId, date, startTime, allDay });
      }
      await client.query("COMMIT");
      context.realtime.publish("module:church-calendar:changed", departmentId, { action: "service-events-generated" });
      return { preview: false, created: generated.length, generated, alreadyLinked: starts.filter((start) => Boolean(effectiveLink(start))).length, skippedCancelled: starts.filter((start) => Boolean(byStart.get(start)?.cancelled)).length, throughDate };
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  });

  app.put<{ Params: { id: string }; Body: CalendarImageUpload }>("/api/modules/church-calendar/appointments/:id/image", { bodyLimit: calendarImageUploadBodyLimit, schema: {
    params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
    body: calendarImageUploadSchema,
  } }, async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    if (!context.validateMutation(request, reply)) return reply;
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const appointment = await context.pool.query<{ scope: CalendarScope; owner_user_id: string | null }>(
      `SELECT calendar.scope,calendar.owner_user_id FROM church_calendar_appointments appointment JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id
        WHERE appointment.id=$1 AND appointment.department_id=$2 AND appointment.archived_at IS NULL AND calendar.archived_at IS NULL AND ${calendarOwningGroupVisibleSql("$3")}`, [request.params.id, departmentId, userId(request)]);
    const row = appointment.rows[0];
    if (!row) return responseError(reply, 404, "Appointment not found.");
    if (!canManageCalendar(request, row.scope, row.owner_user_id)) return responseError(reply, 403, "You cannot change this appointment image.");
    const image = parseCalendarImageUpload(request.body);
    if (typeof image === "string") return responseError(reply, 400, image);
    await storeCalendarAppointmentImage(context.pool, { appointmentId: request.params.id, departmentId, actorId: userId(request), image });
    context.realtime.publish("module:church-calendar:changed", departmentId, { action: "appointment-image-updated" });
    return { imageUrl: `/api/modules/church-calendar/appointments/${request.params.id}/image` };
  });

  app.delete<{ Params: { id: string } }>("/api/modules/church-calendar/appointments/:id/image", { schema: {
    params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
  } }, async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    if (!context.validateMutation(request, reply)) return reply;
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const appointment = await context.pool.query<{ scope: CalendarScope; owner_user_id: string | null }>(
      `SELECT calendar.scope,calendar.owner_user_id FROM church_calendar_appointments appointment JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id WHERE appointment.id=$1 AND appointment.department_id=$2 AND appointment.archived_at IS NULL AND ${calendarOwningGroupVisibleSql("$3")}`, [request.params.id, departmentId, userId(request)]);
    if (!appointment.rows[0]) return responseError(reply, 404, "Appointment not found.");
    if (!canManageCalendar(request, appointment.rows[0].scope, appointment.rows[0].owner_user_id)) return responseError(reply, 403, "You cannot change this appointment image.");
    await context.pool.query("DELETE FROM church_calendar_appointment_images WHERE appointment_id=$1 AND department_id=$2", [request.params.id, departmentId]);
    context.realtime.publish("module:church-calendar:changed", departmentId, { action: "appointment-image-removed" });
    return { removed: true };
  });

  const imageAudience = `WHERE appointment.id=$1 AND appointment.department_id=$2 AND appointment.archived_at IS NULL AND calendar.archived_at IS NULL
         AND ${calendarAppointmentAudienceSql("$2", "$3", "$4")}`;

  app.get<{ Params: { id: string } }>("/api/modules/church-calendar/appointments/:id/image/metadata", {
    schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } },
  }, async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const result = await context.pool.query<{ image_metadata: unknown; revision: string }>(
      `SELECT image.image_metadata,image.revision FROM church_calendar_appointment_images image
        JOIN church_calendar_appointments appointment ON appointment.id=image.appointment_id AND appointment.department_id=image.department_id
        JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id AND calendar.department_id=appointment.department_id
        ${imageAudience}`, [request.params.id, departmentId, userId(request), hasGroupVisibility(request)],
    );
    const image = result.rows[0];
    if (!image) return responseError(reply, 404, "Appointment image not found.");
    return reply.header("Cache-Control", "private, no-store").send({
      metadata: normalizeCalendarImageMetadata(image.image_metadata) ?? defaultCalendarImageMetadata, revision: image.revision,
    });
  });

  app.patch<{ Params: { id: string }; Body: { revision: string; metadata: CalendarImageMetadata } }>(
    "/api/modules/church-calendar/appointments/:id/image/metadata", { schema: {
      params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
      body: { type: "object", additionalProperties: false, required: ["revision", "metadata"],
        properties: { revision: { type: "string", format: "uuid" }, metadata: calendarImageMetadataSchema } },
    } }, async (request, reply) => {
      if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
      if (!context.validateMutation(request, reply)) return reply;
      const departmentId = await context.resolveDepartmentId(request, reply);
      if (!departmentId) return reply;
      const metadata = normalizeCalendarImageMetadata(request.body.metadata);
      if (!metadata) return responseError(reply, 400, "Use plain image credit and alternative text and an HTTP or HTTPS source link without credentials.");
      const client = await context.pool.connect();
      try {
        await client.query("BEGIN");
        if (!await context.lockDepartmentForWrite(client, departmentId)) {
          await client.query("ROLLBACK");
          return responseError(reply, 409, "This location is read-only on this installation.");
        }
        const selected = await client.query<{ scope: CalendarScope; owner_user_id: string | null }>(
          `SELECT calendar.scope,calendar.owner_user_id FROM church_calendar_appointments appointment
            JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id AND calendar.department_id=appointment.department_id
            ${imageAudience} FOR SHARE OF appointment,calendar`, [request.params.id, departmentId, userId(request), hasGroupVisibility(request)],
        );
        const owner = selected.rows[0];
        if (!owner || !canManageCalendar(request, owner.scope, owner.owner_user_id)) {
          await client.query("ROLLBACK");
          return responseError(reply, owner ? 403 : 404, owner ? "You cannot change this appointment image." : "Appointment image not found.");
        }
        const revision = randomUUID();
        const updated = await client.query(
          `UPDATE church_calendar_appointment_images SET image_metadata=$4::jsonb,revision=$5,updated_at=now()
            WHERE appointment_id=$1 AND department_id=$2 AND revision=$3`,
          [request.params.id, departmentId, request.body.revision, JSON.stringify(metadata), revision],
        );
        if (!updated.rowCount) {
          await client.query("ROLLBACK");
          return responseError(reply, 409, "This image was changed or removed. Reload the image and try again.");
        }
        await client.query("COMMIT");
        context.realtime.publish("module:church-calendar:changed", departmentId, { action: "appointment-image-metadata-updated" });
        return { metadata, revision };
      } catch (error) { await client.query("ROLLBACK"); throw error; }
      finally { client.release(); }
    },
  );

  app.get<{ Params: { id: string } }>("/api/modules/church-calendar/appointments/:id/image", async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const image = await context.pool.query<{ content: Buffer; content_type: string; filename: string; revision: string }>(
      `SELECT image.content,image.content_type,image.filename,image.revision FROM church_calendar_appointment_images image
        JOIN church_calendar_appointments appointment ON appointment.id=image.appointment_id AND appointment.department_id=image.department_id
        JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id AND calendar.department_id=appointment.department_id
        ${imageAudience}`,
      [request.params.id, departmentId, userId(request), hasGroupVisibility(request)]);
    const file = image.rows[0];
    if (!file) return responseError(reply, 404, "Appointment image not found.");
    return reply.type(file.content_type).header("Content-Disposition", calendarImageContentDisposition(file.filename))
      .header("Cache-Control", "private, no-store").header("X-Content-Type-Options", "nosniff")
      .header("X-Calendar-Image-Revision", file.revision).send(file.content);
  });

  app.post<{ Body: AppointmentInput & { requireUnlinkedCalendar?: boolean; newImage?: CalendarImageUpload; seriesAdjustments?: NewCalendarSeriesAdjustmentsInput; createEventTemplateId?: string; templateRevision?: string; roleSlotCounts?: StaffingRoleSlotCount[]; newResourceBookings?: ResourceSelection[]; newSignupGroup?: { templateGroupId?: string; throughDate?: string; leadDays?: number; autoPublish?: boolean; deactivateAfterDays?: number } } }>("/api/modules/church-calendar/appointments", { bodyLimit: calendarImageUploadBodyLimit, schema: { body: {
    type: "object", additionalProperties: false, required: ["calendarId", "title", "startsAt", "endsAt"],
    properties: { requireUnlinkedCalendar: { type: "boolean" }, newImage: calendarImageUploadSchema, seriesAdjustments: newCalendarSeriesAdjustmentsSchema, newSignupGroup: { type: "object", additionalProperties: false, properties: { templateGroupId: { type: "string", format: "uuid" }, throughDate: { type: "string", format: "date" }, leadDays: signupLeadDaysSchema, autoPublish: { type: "boolean" }, deactivateAfterDays: signupDeactivateDaysSchema } }, newResourceBookings: resourceSelectionListSchema, roleSlotCounts: roleSlotCountsSchema, createEventTemplateId: { type: "string", format: "uuid" }, templateRevision: { type: "string", pattern: "^[0-9a-f]{64}$" }, calendarId: { type: "string", format: "uuid" }, title: { type: "string", minLength: 1, maxLength: 160 }, subtitle: { type: "string", maxLength: 240 }, ...calendarDescriptionProperties, startsAt: { type: "string", minLength: 16, maxLength: 25 }, endsAt: { type: "string", minLength: 16, maxLength: 25 }, allDay: { type: "boolean" }, place: { type: "string", maxLength: 200 }, url: { type: "string", maxLength: 1000 }, internalOnly: { type: "boolean" }, tags: { type: "array", maxItems: 30, items: { type: "string", maxLength: 40 } }, recurrence: { type: ["object", "null"] }, linkedEventId: { type: ["string", "null"], format: "uuid" }, resourceBookingIds: { type: "array", maxItems: 10, items: { type: "string", format: "uuid" } }, signupGroupId: { type: ["string", "null"], format: "uuid" }, responsibleContactId: { type: ["string", "null"], format: "uuid" }, timeZone: { type: ["string", "null"], maxLength: 80 } },
  } } }, async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    if (!context.validateMutation(request, reply)) return reply;
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const normalized = normalizeInput(request.body);
    if (typeof normalized === "string") return responseError(reply, 400, normalized);
    const description = calendarDescriptionForWrite(normalized);
    if ("responsibleContactId" in request.body && !canSeePrivatePeople(request)) {
      return responseError(reply, 403, "Private People access is required to set an appointment contact.");
    }
    const calendarResult = await context.pool.query<{ scope: CalendarScope; owner_user_id: string | null; time_zone: string }>(
      `SELECT calendar.scope,calendar.owner_user_id,department.time_zone
         FROM church_calendar_calendars calendar JOIN departments department ON department.id=calendar.department_id
        WHERE calendar.id=$1 AND calendar.department_id=$2 AND calendar.archived_at IS NULL
          AND ${calendarOwningGroupVisibleSql("$3")}`,
      [normalized.calendarId, departmentId, userId(request)],
    );
    const calendar = calendarResult.rows[0];
    if (!calendar) return responseError(reply, 404, "The calendar was not found.");
    const seriesAdjustments = normalizeNewCalendarSeriesAdjustments(request.body.seriesAdjustments, normalized,
      normalized.timeZone ?? canonicalTimeZone(calendar.time_zone) ?? "UTC");
    if (typeof seriesAdjustments === "string") return responseError(reply, 400, seriesAdjustments);
    const hasSeriesAdjustments = seriesAdjustments.excludedStarts.length > 0 || seriesAdjustments.extraDates.length > 0;
    const isContributor = !canManageCalendar(request, calendar.scope, calendar.owner_user_id);
    if (request.body.newImage && isContributor) return responseError(reply, 403, "Calendar management access is required to add an appointment image.");
    const newImage = request.body.newImage && parseCalendarImageUpload(request.body.newImage);
    if (typeof newImage === "string") return responseError(reply, 400, newImage);
    const createEventTemplateId = request.body.createEventTemplateId;
    if (request.body.roleSlotCounts?.length && !createEventTemplateId) return responseError(reply, 400, "Choose a service-plan template before changing staffing counts.");
    const newSignupGroup = request.body.newSignupGroup;
    let signupOccurrenceStarts: string[] = [];
    if (newSignupGroup) {
      if (isContributor || !(request.activeDepartmentRole === "site_admin" || (request.activeDepartmentPermissions ?? []).includes("groups_manage"))) {
        return responseError(reply, 403, "Calendar and group management access is required to create a registration group.");
      }
      if (normalized.internalOnly || normalized.signupGroupId) {
        return responseError(reply, 400, "Create registration groups from an appointment without an existing signup link or internal visibility.");
      }
      if (calendar.scope !== "community" && newSignupGroup.leadDays !== undefined) {
        return responseError(reply, 400, "Scheduled registration group creation requires a community calendar.");
      }
      const throughDate = newSignupGroup.throughDate;
      if (newSignupGroup.deactivateAfterDays !== undefined && !newSignupGroup.autoPublish) {
        return responseError(reply, 400, "Automatic group ending requires automatic public signup.");
      }
      if (newSignupGroup.autoPublish && newSignupGroup.leadDays === undefined) {
        return responseError(reply, 400, "Automatic public signup requires a lead-day schedule.");
      }
      if (newSignupGroup.leadDays !== undefined && throughDate) {
        return responseError(reply, 400, "Choose either scheduled draft creation or immediate creation through a date.");
      }
      if (normalized.recurrence && newSignupGroup.leadDays === undefined) {
        const startDate = normalized.startsAt.slice(0, 10);
        const last = wallDate(startDate + "T00:00:00");
        last.setUTCFullYear(last.getUTCFullYear() + 5);
        if (!throughDate || !cleanLocalDateTime(throughDate + "T00:00:00") || throughDate < startDate || throughDate > localDateTime(last).slice(0, 10)) {
          return responseError(reply, 400, "Choose a registration end date from the series start through five years ahead.");
        }
        const excluded = new Set(seriesAdjustments.excludedStarts);
        const through = throughDate + "T23:59:59";
        const recurringStarts = occurrenceStarts(
          { starts_at: normalized.startsAt, recurrence: normalized.recurrence },
          startDate + "T00:00:00", through, 501 + excluded.size,
        ).map(localDateTime).filter(start => !excluded.has(start));
        const additionalStarts = seriesAdjustments.extraDates.map(date => date.startsAt).filter(start => start <= through);
        signupOccurrenceStarts = [...recurringStarts, ...additionalStarts].sort();
        if (signupOccurrenceStarts.length > 500) {
          return responseError(reply, 400, "Choose a registration range containing at most 500 occurrences.");
        }
        if (!signupOccurrenceStarts.length) {
          return responseError(reply, 400, "No occurrences fall within the registration range.");
        }
      } else if (throughDate) {
        return responseError(reply, 400, "A registration end date applies only to a repeating appointment.");
      }
    }
    const newResourceBookings = request.body.newResourceBookings;
    if (newResourceBookings && isContributor) {
      return responseError(reply, 403, "Calendar management access is required to book resources with an appointment.");
    }
    if (createEventTemplateId) {
      if (isContributor || !canManageServiceEvents(request)) {
        return responseError(reply, 403, "Calendar and event management access is required to create a linked event.");
      }
      if (calendar.scope !== "community" || normalized.internalOnly || normalized.recurrence || normalized.linkedEventId) {
        return responseError(reply, 400, "Create a linked event from a one-time community appointment without an existing event link or internal visibility.");
      }
    }
    if (isContributor) {
      const contribution = await context.pool.query(`SELECT 1 ${calendarGroupContributors} LIMIT 1`, [normalized.calendarId, departmentId, userId(request)]);
      if (!contribution.rowCount) return responseError(reply, 403, "You do not have permission to add appointments to this calendar.");
      if (normalized.linkedEventId || normalized.signupGroupId || normalized.resourceBookingIds?.length || normalized.responsibleContactId) {
        return responseError(reply, 403, "Calendar managers must add event, signup, resource and contact links.");
      }
    }
    if (normalized.timeZone !== undefined && !validAppointmentTimes(normalized, normalized.timeZone ?? canonicalTimeZone(calendar.time_zone))) return responseError(reply, 400, invalidAppointmentTime);
    if (normalized.linkedEventId) {
      const event = await context.pool.query("SELECT id FROM service_events WHERE id=$1 AND department_id=$2", [normalized.linkedEventId, departmentId]);
      if (!event.rowCount) return responseError(reply, 400, "The linked event does not belong to this location.");
    }
    if (normalized.signupGroupId) {
      const group = await context.pool.query("SELECT id FROM church_groups WHERE id=$1 AND department_id=$2 AND status='active' AND public_signup_enabled=true AND public_signup_token IS NOT NULL AND source_system IS NULL AND smart_church_group_visible(id,department_id,$3)", [normalized.signupGroupId, departmentId, userId(request)]);
      if (!group.rowCount) return responseError(reply, 400, "Choose an active public-signup group in this location.");
    }
    const resourceIds = [...new Set(normalized.resourceBookingIds ?? [])];
    if (resourceIds.length) {
      const canManageResources = isResourceBookingManager(request, isServerModuleEnabled("resource-scheduler"));
      const found = await context.pool.query("SELECT id FROM resource_bookings WHERE id=ANY($1::uuid[]) AND department_id=$2 AND status='approved' AND ($3 OR requested_by=$4)", [resourceIds, departmentId, canManageResources, userId(request)]);
      if (found.rowCount !== resourceIds.length) return responseError(reply, 400, "One or more resource bookings are outside this location or unavailable.");
    }
    const id = randomUUID();
    let linkedEventId = normalized.linkedEventId ?? null;
    let signupGroupId = normalized.signupGroupId ?? null;
    const createdSignupGroupIds: string[] = [];
    let bookings: CalendarCreatedBooking[] | undefined;
    let responsibleNotificationQueued = false;
    const client = await context.pool.connect();
    try {
      await client.query("BEGIN");
      if ((isContributor || normalized.linkedEventId || newImage || createEventTemplateId || newResourceBookings || newSignupGroup || hasSeriesAdjustments || normalized.responsibleContactId)
        && !await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return responseError(reply, 409, "This location is read-only on this installation.");
      }
      if (newImage || normalized.linkedEventId) {
        const { rows: [target] } = await client.query<{ scope: CalendarScope; owner_user_id: string | null }>(
          `SELECT scope,owner_user_id FROM church_calendar_calendars calendar WHERE id=$1 AND department_id=$2 AND archived_at IS NULL AND ${calendarOwningGroupVisibleSql("$3")} FOR SHARE`,
          [normalized.calendarId, departmentId, userId(request)],
        );
        if (!target || !canManageCalendar(request, target.scope, target.owner_user_id)) {
          await client.query("ROLLBACK");
          return responseError(reply, 409, "The calendar changed. Reopen the appointment draft before saving.");
        }
      }
      if (normalized.linkedEventId) {
        const activeEvent = await client.query(
          // Serialize editor requests before checking for an existing link in a fresh statement.
          `SELECT title,location,is_all_day,
                  to_char(CASE WHEN is_all_day THEN event_date::timestamp ELSE event_date + start_time END,
                          'YYYY-MM-DD"T"HH24:MI:00') AS starts_at,
                  to_char(CASE WHEN is_all_day THEN (event_date + 1)::timestamp
                               WHEN end_time IS NULL THEN event_date + start_time + interval '1 hour'
                               WHEN end_time <= start_time THEN (event_date + 1) + end_time
                               ELSE event_date + end_time END, 'YYYY-MM-DD"T"HH24:MI:00') AS ends_at
             FROM service_events WHERE id=$1 AND department_id=$2 AND cancelled_at IS NULL FOR NO KEY UPDATE`,
          [normalized.linkedEventId, departmentId],
        );
        if (!activeEvent.rowCount) {
          await client.query("ROLLBACK");
          return responseError(reply, 409, "The linked event is no longer available.");
        }
        if (request.body.requireUnlinkedCalendar) {
          // Only the event editor copies the saved schedule. Calendar drafts can intentionally differ.
          const saved = activeEvent.rows[0];
          if (saved.title.trim() !== normalized.title || (saved.location ?? "").trim() !== normalized.place
            || Boolean(saved.is_all_day) !== Boolean(normalized.allDay)
            || saved.starts_at !== normalized.startsAt || saved.ends_at !== normalized.endsAt) {
            await client.query("ROLLBACK");
            return responseError(reply, 409, "The saved event changed. Reload the event and review its details before creating an appointment.");
          }
          const links = await loadServiceEventCalendarLinks(client, departmentId, normalized.linkedEventId,
            userId(request), hasGroupVisibility(request));
          if (links.some(link => link.calendarId === normalized.calendarId.toLowerCase())) {
            await client.query("ROLLBACK");
            return responseError(reply, 409, "This event is already linked to the selected calendar.");
          }
        }
      }
      if (normalized.responsibleContactId) {
        const activePerson = await client.query(
          "SELECT 1 FROM contacts WHERE id=$1 AND department_id=$2 AND archived_at IS NULL FOR SHARE",
          [normalized.responsibleContactId, departmentId],
        );
        if (!activePerson.rowCount) {
          await client.query("ROLLBACK");
          return responseError(reply, 400, "Choose an active People record from this location.");
        }
      }
      if (isContributor) {
        const contribution = await client.query(
          `SELECT 1 ${calendarGroupContributors} FOR SHARE OF calendar,church_group,membership,member`,
          [normalized.calendarId, departmentId, userId(request)],
        );
        if (!contribution.rowCount) {
          await client.query("ROLLBACK");
          return responseError(reply, 403, "You no longer have permission to add appointments to this calendar.");
        }
      }
      if (newSignupGroup) {
        const availability = await loadCalendarSignupAvailability(client);
        const isScheduled = newSignupGroup.leadDays !== undefined;
        if (isScheduled ? !availability.signupSchedulesAvailable : !availability.signupGroupsAvailable) {
          await client.query("ROLLBACK");
          return responseError(reply, 409, "Calendar registration group creation is unavailable on this installation.");
        }
        const target = await client.query(
          `SELECT 1 FROM church_calendar_calendars calendar
            WHERE calendar.id=$1 AND calendar.department_id=$2 AND calendar.archived_at IS NULL
              AND (calendar.scope='community' OR ($3 AND (
                (calendar.scope='personal' AND calendar.owner_user_id=$4)
                OR (calendar.scope='group' AND ${calendarOwningGroupVisibleSql("$4")} AND EXISTS (
                   SELECT 1 FROM church_groups owning_group WHERE owning_group.id=calendar.group_id
                    AND owning_group.department_id=calendar.department_id AND owning_group.status='active' FOR SHARE
                ))
              ))) FOR SHARE OF calendar`, [normalized.calendarId, departmentId, !isScheduled, userId(request)],
        );
        if (!target.rowCount) {
          await client.query("ROLLBACK");
          return responseError(reply, 409, "An editable calendar that supports this signup mode is required.");
        }
        const templateGroupId = newSignupGroup.templateGroupId;
        if (templateGroupId) {
          const problem = await lockRegistrationTemplate(client, departmentId, templateGroupId);
          if (problem) { await client.query("ROLLBACK"); return responseError(reply, problem.status, problem.error); }
        }
        await client.query("SELECT set_config('smart_church.actor_id',$1,true)", [userId(request)]);
        if (!normalized.recurrence && newSignupGroup.leadDays === undefined) {
          signupGroupId = await createDraftRegistrationGroup(client, departmentId, id, calendar.scope === "personal" ? null : normalized.title, normalized.startsAt);
          createdSignupGroupIds.push(signupGroupId);
        }
      }
      if (createEventTemplateId) {
        const eligible = await client.query<{ name: string; time_zone: string }>(
          `SELECT calendar.name,department.time_zone
             FROM church_calendar_calendars calendar JOIN departments department ON department.id=calendar.department_id
            WHERE calendar.id=$1 AND calendar.department_id=$2 AND calendar.scope='community' AND calendar.archived_at IS NULL
             FOR SHARE OF calendar`, [normalized.calendarId, departmentId],
        );
        const target = eligible.rows[0];
        if (!target) {
          await client.query("ROLLBACK");
          return responseError(reply, 409, "An active community calendar is required to create a linked service event.");
        }
        const locationZone = canonicalTimeZone(target.time_zone) ?? "UTC";
        const authoredZone = normalized.timeZone ?? locationZone;
        const instants = normalized.allDay ? null : appointmentInstants(normalized.startsAt, normalized.endsAt, authoredZone);
        const localStart = instants ? appointmentWallTime(Date.parse(instants.startsAtUtc), locationZone) : normalized.startsAt;
        const localEnd = instants ? appointmentWallTime(Date.parse(instants.endsAtUtc), locationZone) : normalized.endsAt;
        const eventDate = localStart.slice(0, 10);
        const startTime = normalized.allDay ? "00:00" : localStart.slice(11, 16);
        const endTime = normalized.allDay ? null : localEnd.slice(11, 16);
        const allDayEndsOnNextMidnight = normalized.allDay
          && localEnd === localDateTime(addDays(startOfDay(localStart), 1));
        if ((!normalized.allDay && (!instants || instants.shifted || !fitsTimedService(localStart, localEnd)))
          || (normalized.allDay && localEnd.slice(0, 10) !== eventDate && !allDayEndsOnNextMidnight)) {
          await client.query("ROLLBACK");
          return responseError(reply, 400, normalized.allDay ? "Choose one calendar day for an all-day service." : "Choose valid local times less than 24 hours apart for the linked service.");
        }
        const template = await loadCalendarEventTemplate(client, departmentId, userId(request), createEventTemplateId, normalized.calendarId, request.body.roleSlotCounts, request.body.templateRevision);
        if (template.error !== undefined) {
          await client.query("ROLLBACK");
          return responseError(reply, template.status, template.error);
        }
        linkedEventId = randomUUID();
        const eventDescription = generatedCalendarEventDescription(description);
        await client.query(
          `INSERT INTO service_events(id,department_id,title,kind,event_date,is_all_day,start_time,end_time,location,description,room,asset_ids,positions,time_plan,fact_definition_ids,built_in_fact_keys,responsible_contact_id,additional_responsible_contact_ids,delegate_staffing,description_markdown)
           VALUES($1,$2,$3,'service',$4::date,$5,$6::time,$7::time,$8,$9,'',ARRAY[]::uuid[],$10::jsonb,$11::jsonb,$12::uuid[],$13::text[],$14::uuid,$15::uuid[],$16,$17)`,
          [linkedEventId, departmentId, normalized.title, eventDate, normalized.allDay ?? false, startTime, endTime,
            (normalized.place || target.name || "Church").slice(0, 160), eventDescription.description,
            JSON.stringify(template.positions), JSON.stringify(template.items), template.factDefinitionIds, template.builtInFactKeys,
            template.localResponsibleContactIds[0] ?? null, template.localResponsibleContactIds.slice(1), template.delegateStaffing, eventDescription.descriptionMarkdown],
        );
      }
      await client.query(
        `INSERT INTO church_calendar_appointments(id,department_id,calendar_id,title,subtitle,description,starts_at,ends_at,all_day,place,url,internal_only,tags,recurrence,linked_event_id,signup_group_id,responsible_contact_id,created_by,time_zone,description_markdown)
         VALUES($1,$2,$3,$4,$5,$6,$7::timestamp,$8::timestamp,$9,$10,$11,$12,$13,$14::jsonb,$15,$16,$17,$18,$19,$20)`,
        [id, departmentId, normalized.calendarId, normalized.title, normalized.subtitle, description.description, normalized.startsAt, normalized.endsAt, normalized.allDay ?? false, normalized.place, normalized.url, normalized.internalOnly ?? false, normalized.tags, normalized.recurrence ? JSON.stringify(normalized.recurrence) : null, linkedEventId, signupGroupId, canSeePrivatePeople(request) ? normalized.responsibleContactId ?? null : null, userId(request), normalized.timeZone ?? null, description.descriptionMarkdown],
      );
      if (newImage) await storeCalendarAppointmentImage(client, { appointmentId: id, departmentId, actorId: userId(request), image: newImage });
      if (seriesAdjustments.excludedStarts.length) {
        await client.query(
          `INSERT INTO church_calendar_appointment_exceptions(appointment_id,original_start,cancelled,overrides,updated_by)
           SELECT $1,start,true,'{}'::jsonb,$3 FROM unnest($2::timestamp[]) AS cancelled(start)`,
          [id, seriesAdjustments.excludedStarts, userId(request)],
        );
      }
      if (seriesAdjustments.extraDates.length) {
        await client.query(
          `INSERT INTO church_calendar_extra_dates(appointment_id,starts_at,ends_at,created_by)
           SELECT $1,date."startsAt",date."endsAt",$3
             FROM jsonb_to_recordset($2::jsonb) AS date("startsAt" timestamp,"endsAt" timestamp)`,
          [id, JSON.stringify(seriesAdjustments.extraDates), userId(request)],
        );
      }
      for (const start of signupOccurrenceStarts) {
        const groupId = await createDraftRegistrationGroup(client, departmentId, id, calendar.scope === "personal" ? null : normalized.title, start);
        await client.query(
          `INSERT INTO church_calendar_appointment_exceptions(appointment_id,original_start,cancelled,overrides,updated_by)
           VALUES($1,$2::timestamp,false,jsonb_build_object('signupGroupId',$3::text),$4)`,
          [id, start, groupId, userId(request)],
        );
        createdSignupGroupIds.push(groupId);
      }
      if (newSignupGroup?.leadDays !== undefined) {
        await setSignupSchedule(client, id, userId(request), { leadDays: newSignupGroup.leadDays, templateGroupId: newSignupGroup.templateGroupId, autoPublish: newSignupGroup.autoPublish, deactivateAfterDays: newSignupGroup.deactivateAfterDays });
      }
      if (newSignupGroup?.templateGroupId && createdSignupGroupIds.length) {
        await copyRegistrationTemplate(client, departmentId, newSignupGroup.templateGroupId, createdSignupGroupIds);
      }
      if (createEventTemplateId && linkedEventId) {
        await client.query(
          "INSERT INTO church_calendar_event_generations(id,department_id,appointment_id,occurrence_start,service_event_id,template_id,actor_user_id) VALUES($1,$2,$3,$4,$5,$6,$7)",
          [randomUUID(), departmentId, id, normalized.startsAt, linkedEventId, createEventTemplateId, userId(request)],
        );
      }
      if (newResourceBookings) {
        const result = await addResourcesToNewCalendarAppointment(client, {
          departmentId, calendarId: normalized.calendarId, appointmentId: id, userId: userId(request),
          canManageResources: isResourceBookingManager(request, isServerModuleEnabled("resource-scheduler")),
          startsAt: normalized.startsAt, endsAt: normalized.endsAt, authoredTimeZone: normalized.timeZone,
          allDay: normalized.allDay ?? false, privateTitle: calendar.scope === "group" || normalized.internalOnly === true,
          title: normalized.title, selections: newResourceBookings, recurrence: normalized.recurrence, seriesAdjustments,
        });
        if (result.error !== undefined) {
          await client.query("ROLLBACK");
          if ("conflicts" in result && result.conflicts) {
            return reply.code(result.status).send({ error: result.error, conflicts: result.conflicts });
          }
          return responseError(reply, result.status, result.error);
        }
        bookings = result.bookings;
      }
      for (const resourceId of resourceIds) await client.query("INSERT INTO church_calendar_resource_links(appointment_id,resource_booking_id,created_by) VALUES($1,$2,$3)", [id, resourceId, userId(request)]);
      if (normalized.responsibleContactId) {
        const originalStartAt = firstAssignedAppointmentOccurrence({
          startsAt: normalized.startsAt, recurrence: normalized.recurrence, ...seriesAdjustments,
        });
        if (originalStartAt) {
          responsibleNotificationQueued = await queueAppointmentCreatedForYou(client, { departmentId, appointmentId: id,
            originalStartAt, actorId: userId(request) });
        }
      }
      await client.query("COMMIT");
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
    context.realtime.publish("module:church-calendar:changed", departmentId, { action: "appointment-created" });
    if (createdSignupGroupIds.length) context.realtime.publish("core:groups:changed", departmentId, {
      action: "registration-group-created",
    });
    if (bookings?.length) context.realtime.publish("module:resource-scheduler:changed", departmentId, {});
    return reply.code(201).send({ id, ...(normalized.responsibleContactId ? { responsibleNotificationQueued } : {}),
      ...(createEventTemplateId ? { linkedEventId } : {}), ...(bookings ? { bookings } : {}), ...(newSignupGroup ? { ...(signupGroupId ? { signupGroupId } : {}), signupGroupCount: createdSignupGroupIds.length, ...(newSignupGroup.leadDays !== undefined ? { signupScheduled: true } : {}) } : {}) });
  });

  app.get("/api/modules/church-calendar/archive", async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const result = await context.pool.query(
      `SELECT appointment.id AS "appointmentId",appointment.title,to_char(appointment.starts_at,'YYYY-MM-DD"T"HH24:MI:SS') AS "startsAt",
              calendar.id AS "calendarId",calendar.name AS "calendarName",calendar.scope AS "calendarScope",calendar.owner_user_id AS "ownerUserId"
         FROM church_calendar_appointments appointment JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id
        WHERE appointment.department_id=$1 AND appointment.archived_at IS NOT NULL AND calendar.archived_at IS NULL
          AND ${calendarAppointmentAudienceSql("$1", "$2", "$3")}
        ORDER BY appointment.archived_at DESC LIMIT 250`, [departmentId, userId(request), hasGroupVisibility(request)]);
    return result.rows.filter((row) => canManageCalendar(request, row.calendarScope, row.ownerUserId));
  });

  app.post<{ Params: { id: string } }>("/api/modules/church-calendar/appointments/:id/restore", { schema: {
    params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
  } }, async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    if (!context.validateMutation(request, reply)) return reply;
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const result = await context.pool.query<{ calendar_scope: CalendarScope; owner_user_id: string | null }>(
      `SELECT calendar.scope AS calendar_scope,calendar.owner_user_id FROM church_calendar_appointments appointment JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id
        WHERE appointment.id=$1 AND appointment.department_id=$2 AND appointment.archived_at IS NOT NULL AND ${calendarOwningGroupVisibleSql("$3")}`, [request.params.id, departmentId, userId(request)]);
    const row = result.rows[0];
    if (!row) return responseError(reply, 404, "The archived appointment was not found.");
    if (!canManageCalendar(request, row.calendar_scope, row.owner_user_id)) return responseError(reply, 403, "You do not have permission to restore this appointment.");
    await context.pool.query("UPDATE church_calendar_appointments SET archived_at=NULL,updated_at=now() WHERE id=$1 AND department_id=$2", [request.params.id, departmentId]);
    context.realtime.publish("module:church-calendar:changed", departmentId, { action: "appointment-restored" });
    return { restored: true };
  });

  app.put<{ Params: { id: string }; Querystring: { scope?: "occurrence" | "future" | "series" }; Body: AppointmentInput & { occurrenceStartAt?: string; notifyCreator?: boolean } }>("/api/modules/church-calendar/appointments/:id", { schema: {
    params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
    querystring: { type: "object", additionalProperties: false, properties: { scope: { type: "string", enum: ["occurrence", "future", "series"] } } },
  } }, async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    if (!context.validateMutation(request, reply)) return reply;
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    if (request.body.notifyCreator !== undefined && typeof request.body.notifyCreator !== "boolean") {
      return responseError(reply, 400, "Choose whether to notify the appointment creator.");
    }
    const normalized = normalizeInput(request.body);
    if (typeof normalized === "string") return responseError(reply, 400, normalized);
    const found = await context.pool.query<AppointmentRow>(
      `SELECT appointment.id,appointment.calendar_id,appointment.title,appointment.subtitle,appointment.description,to_char(appointment.starts_at,'YYYY-MM-DD"T"HH24:MI:SS') AS starts_at,to_char(appointment.ends_at,'YYYY-MM-DD"T"HH24:MI:SS') AS ends_at,appointment.all_day,appointment.place,appointment.url,appointment.internal_only,appointment.tags,appointment.recurrence,appointment.linked_event_id,appointment.signup_group_id,appointment.responsible_contact_id,appointment.time_zone,department.time_zone AS location_time_zone,appointment.created_by,calendar.scope AS calendar_scope,calendar.name AS calendar_name,calendar.owner_user_id,calendar.group_id FROM church_calendar_appointments appointment JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id JOIN departments department ON department.id=appointment.department_id WHERE appointment.id=$1 AND appointment.department_id=$2 AND appointment.archived_at IS NULL AND calendar.archived_at IS NULL AND ${calendarOwningGroupVisibleSql("$3")}`, [request.params.id, departmentId, userId(request)]);
    const row = found.rows[0];
    if (!row) return responseError(reply, 404, "The appointment was not found.");
    if (!canManageCalendar(request, row.calendar_scope, row.owner_user_id)) return responseError(reply, 403, "You do not have permission to edit this appointment.");
    if ("responsibleContactId" in request.body) {
      if (!canSeePrivatePeople(request)) return responseError(reply, 403, "Private People access is required to set an appointment contact.");
      if (normalized.responsibleContactId) {
        const person = await context.pool.query("SELECT 1 FROM contacts WHERE id=$1 AND department_id=$2 AND archived_at IS NULL", [normalized.responsibleContactId, departmentId]);
        if (!person.rowCount) return responseError(reply, 400, "Choose a People record from this location.");
      }
    }
    if (normalized.linkedEventId) {
      const event = await context.pool.query("SELECT id FROM service_events WHERE id=$1 AND department_id=$2", [normalized.linkedEventId, departmentId]);
      if (!event.rowCount) return responseError(reply, 400, "The linked event does not belong to this location.");
    }
    const scope = request.query.scope ?? "series";
    const occurrenceStart = cleanLocalDateTime(request.body.occurrenceStartAt);
    if (normalized.signupGroupId) {
      const group = await context.pool.query(`SELECT id FROM church_groups WHERE id=$1 AND department_id=$2
        AND (status='active' OR (status='draft' AND (id=$3 OR ($4::boolean AND EXISTS (
          SELECT 1 FROM church_calendar_appointment_exceptions
           WHERE appointment_id=$5 AND original_start=$6::timestamp AND NOT cancelled
             AND overrides->>'signupGroupId'=church_groups.id::text
        ))))) AND source_system IS NULL AND smart_church_group_visible(id,department_id,$7)`,
        [normalized.signupGroupId, departmentId, row.signup_group_id ?? null,
          Boolean(row.recurrence && scope !== "series" && occurrenceStart), row.id, occurrenceStart, userId(request)]);
      if (!group.rowCount) return responseError(reply, 400, "Choose a local group in this location.");
    }
    const values = { ...normalized };
    const updateSeriesLinks = normalized.resourceBookingIds !== undefined && !(scope === "occurrence" && row.recurrence);
    const timeZone = normalized.timeZone === undefined ? row.time_zone ?? null : normalized.timeZone;
    const effectiveZone = timeZone ?? (normalized.timeZone === null ? canonicalTimeZone(row.location_time_zone) : null);
    if (!validAppointmentTimes(normalized, effectiveZone)) return responseError(reply, 400, invalidAppointmentTime);
    if (scope === "occurrence" && row.recurrence && normalized.timeZone !== undefined && timeZone !== (row.time_zone ?? null)) {
      return responseError(reply, 400, "Change the time zone for the whole series or future occurrences.");
    }
    const resourceIds = [...new Set(normalized.resourceBookingIds ?? [])];
    if (updateSeriesLinks && resourceIds.length) {
      const canManageResources = isResourceBookingManager(request, isServerModuleEnabled("resource-scheduler"));
      const resourceRows = await context.pool.query("SELECT id FROM resource_bookings WHERE id=ANY($1::uuid[]) AND department_id=$2 AND status='approved' AND ($3 OR requested_by=$4)", [resourceIds, departmentId, canManageResources, userId(request)]);
      if (resourceRows.rowCount !== resourceIds.length) return responseError(reply, 400, "One or more resource bookings are outside this location or unavailable.");
    }
    if (scope === "occurrence" && row.recurrence && !occurrenceStart) return responseError(reply, 400, "Choose which occurrence to edit.");
    if (scope === "future" && row.recurrence && (!occurrenceStart || occurrenceStart <= row.starts_at)) {
      return responseError(reply, 400, "Choose an occurrence after the first appointment to split the series.");
    }
    const client = await context.pool.connect();
    let futureAppointmentId: string | undefined;
    let noticeOriginalStart: string | null = normalized.startsAt;
    let creatorNotificationQueued = false;
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return responseError(reply, 423, "This location is read-only.");
      }
      const { rows: [current] } = await client.query<{ scope: CalendarScope; owner_user_id: string | null; description: string; description_markdown: string | null; signup_group_id: string | null }>(
        `SELECT calendar.scope,calendar.owner_user_id,appointment.description,appointment.description_markdown,appointment.signup_group_id
         FROM church_calendar_appointments appointment
         JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id AND calendar.department_id=appointment.department_id
         WHERE appointment.id=$1 AND appointment.department_id=$2 AND appointment.archived_at IS NULL AND calendar.archived_at IS NULL
           AND ${calendarOwningGroupVisibleSql("$3")}
         FOR UPDATE OF appointment FOR SHARE OF calendar`, [row.id, departmentId, userId(request)],
      );
      if (!current || !canManageCalendar(request, current.scope, current.owner_user_id)) {
        await client.query("ROLLBACK");
        return responseError(reply, 409, "The appointment changed. Open it again before saving.");
      }
      const selected = row.recurrence && occurrenceStart ? (await client.query<{ cancelled: boolean; overrides: Record<string, unknown> }>(
        "SELECT cancelled,overrides FROM church_calendar_appointment_exceptions WHERE appointment_id=$1 AND original_start=$2::timestamp FOR UPDATE",
        [row.id, occurrenceStart],
      )).rows[0] : undefined;
      const selectedSignup = scope !== "series" && selected?.overrides && Object.hasOwn(selected.overrides, "signupGroupId")
        ? selected.overrides.signupGroupId : current.signup_group_id;
      const { rows: hiddenSignup } = typeof selectedSignup === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(selectedSignup)
        ? await client.query(`SELECT 1 FROM church_groups
             WHERE id=$1 AND department_id=$2 AND NOT smart_church_group_visible(id,department_id,$3)`,
          [selectedSignup, departmentId, userId(request)])
        : { rows: [] };
      if (hiddenSignup.length) {
        if (values.signupGroupId) {
          await client.query("ROLLBACK");
          return responseError(reply, 403, "You cannot change this registration link.");
        }
        delete values.signupGroupId;
      }
      const selectedDescription = effectiveCalendarDescription(current, selected?.overrides);
      if (scope === "occurrence" && row.recurrence) {
        noticeOriginalStart = occurrenceStart;
        const overrides = Object.fromEntries(calendarFields.filter(field => field !== "description" && field !== "descriptionMarkdown" && field in values)
          .map(field => [field, values[field]]));
        Object.assign(overrides, calendarDescriptionOverride(values, current, selected?.overrides));
        if (hiddenSignup.length && typeof selectedSignup === "string" && Object.hasOwn(selected?.overrides ?? {}, "signupGroupId")) {
          overrides.signupGroupId = selectedSignup;
        }
        if (!canSeePrivatePeople(request) && !("responsibleContactId" in request.body)
          && selected?.overrides && Object.hasOwn(selected.overrides, "responsibleContactId")) {
          const retainedResponsibleContactId = selected.overrides.responsibleContactId;
          overrides.responsibleContactId = typeof retainedResponsibleContactId === "string" && /^[0-9a-f-]{36}$/i.test(retainedResponsibleContactId) ? retainedResponsibleContactId : null;
        }
        await client.query(
          `INSERT INTO church_calendar_appointment_exceptions(appointment_id,original_start,cancelled,overrides,updated_by) VALUES($1,$2::timestamp,false,$3::jsonb,$4)
           ON CONFLICT(appointment_id,original_start) DO UPDATE SET cancelled=false,overrides=EXCLUDED.overrides,updated_by=EXCLUDED.updated_by,updated_at=now()`,
          [row.id, occurrenceStart, JSON.stringify(overrides), userId(request)],
        );
      } else if (scope === "future" && row.recurrence) {
        const next = { startsAt: normalized.startsAt, endsAt: normalized.endsAt };
        futureAppointmentId = randomUUID();
        const newId = futureAppointmentId;
        const locked = await lockCalendarSeries(client, row.id, departmentId);
        if (!locked || locked.starts_at !== row.starts_at || locked.ends_at !== row.ends_at
          || JSON.stringify(locked.recurrence) !== JSON.stringify(row.recurrence)) {
          await client.query("ROLLBACK");
          return responseError(reply, 409, "The series changed. Open the occurrence again before splitting it.");
        }
        const { rows: extras } = await client.query<ExplicitDate>(
          `SELECT to_char(starts_at,'YYYY-MM-DD"T"HH24:MI:SS') AS "startsAt",to_char(ends_at,'YYYY-MM-DD"T"HH24:MI:SS') AS "endsAt"
             FROM church_calendar_extra_dates WHERE appointment_id=$1 FOR UPDATE`, [row.id],
        );
        const plan = planCalendarSeriesSplit(locked, occurrenceStart!, next, normalized.recurrence ?? row.recurrence, extras);
        if (!plan) {
          await client.query("ROLLBACK");
          return responseError(reply, 409, "Choose an existing occurrence and a new start time that does not duplicate a neighboring occurrence.");
        }
        if (selected?.cancelled) {
          await client.query("ROLLBACK");
          return responseError(reply, 409, "Choose an active occurrence to split the series.");
        }
        const baseDescription = effectiveCalendarDescription(current);
        const preserveDescription = values.descriptionMarkdown === undefined
          && (values.description === undefined || values.description === selectedDescription.description);
        const description = preserveDescription ? baseDescription : calendarDescriptionForWrite(values, selectedDescription);
        const selectedOverrides = { ...selected?.overrides };
        function resolveSeriesLink(key: "linkedEventId" | "signupGroupId" | "responsibleContactId", original: string | null) {
          const proposed = values[key];
          if (proposed === undefined || (Object.hasOwn(selectedOverrides, key) && proposed === selectedOverrides[key])) return original;
          delete selectedOverrides[key];
          return proposed;
        }
        const eventId = resolveSeriesLink("linkedEventId", row.linked_event_id);
        const signupGroupId = resolveSeriesLink("signupGroupId", row.signup_group_id ?? null);
        const responsibleContactId = resolveSeriesLink("responsibleContactId", row.responsible_contact_id ?? null);
        for (const field of calendarFields) {
          if (field === "linkedEventId" || field === "signupGroupId" || field === "responsibleContactId"
            || (preserveDescription && (field === "description" || field === "descriptionMarkdown"))) continue;
          delete selectedOverrides[field];
        }
        await client.query("UPDATE church_calendar_appointments SET recurrence=$2::jsonb,updated_at=now() WHERE id=$1", [row.id, JSON.stringify(plan.previousRule)]);
        await client.query("DELETE FROM church_calendar_meeting_requests WHERE appointment_id=$1 AND original_start >= $2::timestamp", [row.id, occurrenceStart]);
        await client.query(
          `INSERT INTO church_calendar_appointments(id,department_id,calendar_id,title,subtitle,description,starts_at,ends_at,all_day,place,url,internal_only,tags,recurrence,linked_event_id,signup_group_id,responsible_contact_id,created_by,time_zone,description_markdown)
           VALUES($1,$2,$3,$4,$5,$6,$7::timestamp,$8::timestamp,$9,$10,$11,$12,$13,$14::jsonb,$15,$16,$17,$18,$19,$20)`,
          [newId, departmentId, row.calendar_id, values.title, values.subtitle, description.description, next.startsAt, next.endsAt, values.allDay ?? false, values.place, values.url, values.internalOnly ?? false, values.tags, JSON.stringify(plan.futureRule), eventId, signupGroupId, responsibleContactId, userId(request), timeZone, description.descriptionMarkdown],
        );
        await client.query(
          `INSERT INTO church_calendar_signup_schedules(appointment_id,lead_days,template_group_id,created_by,auto_publish,deactivate_after_days)
            SELECT $2,lead_days,template_group_id,created_by,auto_publish,deactivate_after_days FROM church_calendar_signup_schedules WHERE appointment_id=$1`,
          [row.id, newId],
        );
        await client.query("UPDATE church_calendar_extra_dates SET appointment_id=$2 WHERE appointment_id=$1 AND starts_at>$3::timestamp", [row.id, newId, occurrenceStart]);
        await client.query("DELETE FROM church_calendar_extra_dates WHERE appointment_id=$1 AND starts_at=$2::timestamp", [row.id, occurrenceStart]);
        if (plan.addedExtras.length) await client.query(
          `INSERT INTO church_calendar_extra_dates(appointment_id,starts_at,ends_at,created_by)
           SELECT $1,dates."startsAt",dates."endsAt",$2 FROM jsonb_to_recordset($3::jsonb) AS dates("startsAt" timestamp,"endsAt" timestamp)`,
          [newId, userId(request), JSON.stringify(plan.addedExtras)],
        );
        await moveCalendarOccurrenceLinks(client, row.id, newId, occurrenceStart!, selectedOverrides, plan.targetOccurrence);
        noticeOriginalStart = plan.targetOccurrence(occurrenceStart!) ?? next.startsAt;
        await client.query(
          `INSERT INTO church_calendar_resource_links(appointment_id,resource_booking_id,created_by,historical_actor_id,historical_actor_name)
           SELECT $2,resource_booking_id,created_by,historical_actor_id,historical_actor_name FROM church_calendar_resource_links WHERE appointment_id=$1 AND occurrence_start IS NULL`, [row.id, newId],
        );
      } else {
        const baseDescription = effectiveCalendarDescription(current);
        // An older editor can submit the selected occurrence's plain override while changing unrelated series fields.
        const description = values.descriptionMarkdown === undefined && selected && values.description === selectedDescription.description
          ? baseDescription : calendarDescriptionForWrite(values, baseDescription);
        const currentOccurrenceStart = cleanLocalDateTime(request.body.occurrenceStartAt);
        const seriesStart = currentOccurrenceStart ? new Date(wallDate(row.starts_at).getTime() + wallDate(normalized.startsAt).getTime() - wallDate(currentOccurrenceStart).getTime()) : wallDate(normalized.startsAt);
        const seriesStartAt = localDateTime(seriesStart);
        const seriesDuration = Math.max(0, wallDate(normalized.endsAt).getTime() - wallDate(normalized.startsAt).getTime());
        const seriesEndAt = localDateTime(new Date(seriesStart.getTime() + seriesDuration));
        if (request.body.notifyCreator && (row.recurrence || normalized.recurrence)) {
          // A series rule can start later than its authored anchor or replace the previously selected date.
          const updatedRule = normalized.recurrence ?? null;
          const updatedStart = row.recurrence ? seriesStartAt : normalized.startsAt;
          const updatedSeries = { starts_at: updatedStart, recurrence: updatedRule };
          const preferred = currentOccurrenceStart ? normalized.startsAt : updatedStart;
          const through = updatedRule?.frequency === "manual" ? updatedRule.dates?.slice().sort().at(-1)
            : localDateTime(addDays(startOfDay(updatedStart), 366)).slice(0, 10);
          const first = through ? occurrenceStarts(updatedSeries, updatedStart, through + "T23:59:59", 1)[0] : undefined;
          noticeOriginalStart = calendarOccurrenceExists(updatedSeries, preferred) ? preferred : first ? localDateTime(first) : null;
        }
        await client.query(
          "DELETE FROM church_calendar_meeting_requests WHERE appointment_id=$1 AND EXISTS (SELECT 1 FROM church_calendar_appointments WHERE id=$1 AND recurrence IS DISTINCT FROM $2::jsonb)",
          [row.id, normalized.recurrence ? JSON.stringify(normalized.recurrence) : null],
        );
        await client.query(
          `WITH changed AS (
             UPDATE church_calendar_appointments SET title=$3,subtitle=$4,description=$5,starts_at=$6::timestamp,ends_at=$7::timestamp,all_day=$8,place=$9,url=$10,internal_only=$11,tags=$12,recurrence=$13::jsonb,linked_event_id=$14,signup_group_id=$15,responsible_contact_id=$16,time_zone=$17,description_markdown=$19,updated_at=now()
              WHERE id=$1 AND department_id=$2 RETURNING id
           ) UPDATE church_calendar_resource_links link SET occurrence_start=$6::timestamp
              FROM changed WHERE link.appointment_id=changed.id AND link.occurrence_start=$18::timestamp`,
          [row.id, departmentId, values.title, values.subtitle, description.description, row.recurrence ? seriesStartAt : values.startsAt, row.recurrence ? seriesEndAt : values.endsAt, values.allDay ?? false, values.place, values.url, values.internalOnly ?? false, values.tags, normalized.recurrence ? JSON.stringify(normalized.recurrence) : null, values.linkedEventId ?? null, values.signupGroupId === undefined ? row.signup_group_id ?? null : values.signupGroupId, "responsibleContactId" in request.body ? normalized.responsibleContactId ?? null : row.responsible_contact_id ?? null, timeZone, row.recurrence ? null : row.starts_at, description.descriptionMarkdown],
        );
      }
      if (updateSeriesLinks) await updateCalendarSeriesResources(client, futureAppointmentId ?? row.id, resourceIds, userId(request), isResourceBookingManager(request, isServerModuleEnabled("resource-scheduler")));
      if (request.body.notifyCreator) creatorNotificationQueued = await notifyAppointmentCreator(client, departmentId, row.id, userId(request),
        noticeOriginalStart ? { appointmentId: futureAppointmentId ?? row.id, originalStartAt: noticeOriginalStart } : null);
      await client.query("COMMIT");
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
    context.realtime.publish("module:church-calendar:changed", departmentId, { action: "appointment-updated" });
    return { updated: true, ...(futureAppointmentId ? { futureAppointmentId } : {}), ...(request.body.notifyCreator ? { creatorNotificationQueued } : {}) };
  });

  app.get<{ Params: { id: string } }>("/api/modules/church-calendar/appointments/:id/extra-dates", { schema: {
    params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
  } }, async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const result = await context.pool.query<{ scope: CalendarScope; owner_user_id: string | null }>(
      `SELECT calendar.scope,calendar.owner_user_id FROM church_calendar_appointments appointment JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id WHERE appointment.id=$1 AND appointment.department_id=$2 AND appointment.archived_at IS NULL AND ${calendarOwningGroupVisibleSql("$3")}`, [request.params.id, departmentId, userId(request)]);
    const calendar = result.rows[0];
    if (!calendar) return responseError(reply, 404, "The appointment was not found.");
    if (!canManageCalendar(request, calendar.scope, calendar.owner_user_id)) return responseError(reply, 403, "You do not have permission to view extra dates for this appointment.");
    const dates = await context.pool.query<{ startsAt: string; endsAt: string }>(
      `SELECT to_char(starts_at,'YYYY-MM-DD\"T\"HH24:MI:SS') AS "startsAt",to_char(ends_at,'YYYY-MM-DD\"T\"HH24:MI:SS') AS "endsAt" FROM church_calendar_extra_dates WHERE appointment_id=$1 ORDER BY starts_at LIMIT 501`, [request.params.id]);
    return dates.rows;
  });

  app.post<{ Params: { id: string }; Body: { startsAt: string; endsAt: string } }>("/api/modules/church-calendar/appointments/:id/extra-dates", { schema: {
    params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
    body: { type: "object", additionalProperties: false, required: ["startsAt", "endsAt"], properties: { startsAt: { type: "string", minLength: 16, maxLength: 25 }, endsAt: { type: "string", minLength: 16, maxLength: 25 } } },
  } }, async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    if (!context.validateMutation(request, reply)) return reply;
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const result = await context.pool.query<{ scope: CalendarScope; owner_user_id: string | null; time_zone: string; all_day: boolean }>(
      `SELECT calendar.scope,calendar.owner_user_id,COALESCE(appointment.time_zone,department.time_zone) AS time_zone,appointment.all_day
         FROM church_calendar_appointments appointment JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id
         JOIN departments department ON department.id=appointment.department_id
        WHERE appointment.id=$1 AND appointment.department_id=$2 AND appointment.archived_at IS NULL AND ${calendarOwningGroupVisibleSql("$3")}`, [request.params.id, departmentId, userId(request)]);
    const calendar = result.rows[0];
    if (!calendar) return responseError(reply, 404, "The appointment was not found.");
    if (!canManageCalendar(request, calendar.scope, calendar.owner_user_id)) return responseError(reply, 403, "You do not have permission to edit this appointment.");
    const startsAt = cleanLocalDateTime(request.body.startsAt);
    const endsAt = cleanLocalDateTime(request.body.endsAt);
    if (!startsAt || !endsAt || endsAt < startsAt) return responseError(reply, 400, "Choose valid start and end times.");
    if (!validAppointmentTimes({ startsAt, endsAt, allDay: calendar.all_day }, canonicalTimeZone(calendar.time_zone))) return responseError(reply, 400, invalidAppointmentTime);
    const saved = await context.pool.query(
      `INSERT INTO church_calendar_extra_dates(appointment_id,starts_at,ends_at,created_by)
       SELECT id,$2::timestamp,$3::timestamp,$4 FROM church_calendar_appointments
        WHERE id=$1 AND department_id=$5 AND archived_at IS NULL FOR UPDATE
       ON CONFLICT(appointment_id,starts_at) DO UPDATE SET ends_at=EXCLUDED.ends_at`, [request.params.id, startsAt, endsAt, userId(request), departmentId],
    );
    if (!saved.rowCount) return responseError(reply, 404, "The appointment was not found.");
    context.realtime.publish("module:church-calendar:changed", departmentId, { action: "extra-date-added" });
    return reply.code(201).send({ added: true });
  });

  app.delete<{ Params: { id: string }; Querystring: { startsAt: string } }>("/api/modules/church-calendar/appointments/:id/extra-dates", { schema: {
    params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
    querystring: { type: "object", additionalProperties: false, required: ["startsAt"], properties: { startsAt: { type: "string", minLength: 16, maxLength: 25 } } },
  } }, async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return unavailable(reply);
    if (!context.validateMutation(request, reply)) return reply;
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const result = await context.pool.query<{ scope: CalendarScope; owner_user_id: string | null }>(
      `SELECT calendar.scope,calendar.owner_user_id FROM church_calendar_appointments appointment JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id WHERE appointment.id=$1 AND appointment.department_id=$2 AND appointment.archived_at IS NULL AND ${calendarOwningGroupVisibleSql("$3")}`, [request.params.id, departmentId, userId(request)]);
    const calendar = result.rows[0];
    if (!calendar) return responseError(reply, 404, "The appointment was not found.");
    if (!canManageCalendar(request, calendar.scope, calendar.owner_user_id)) return responseError(reply, 403, "You do not have permission to edit extra dates for this appointment.");
    const startsAt = cleanLocalDateTime(request.query.startsAt);
    if (!startsAt) return responseError(reply, 400, "Choose a valid extra-date start time.");
    const client = await context.pool.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return responseError(reply, 423, "This location is read-only.");
      }
      const { rows: [locked] } = await client.query<{ starts_at: string; recurrence: Recurrence | null }>(
        `SELECT to_char(starts_at,'YYYY-MM-DD"T"HH24:MI:SS') AS starts_at,recurrence
           FROM church_calendar_appointments WHERE id=$1 AND department_id=$2 AND archived_at IS NULL FOR UPDATE`,
        [request.params.id, departmentId],
      );
      if (!locked) {
        await client.query("ROLLBACK");
        return responseError(reply, 404, "The appointment was not found.");
      }
      const activeReservation = await client.query(
        `SELECT 1 FROM church_calendar_resource_links link JOIN resource_bookings booking
            ON booking.id=link.resource_booking_id AND booking.department_id=$3
          WHERE link.appointment_id=$1 AND link.occurrence_start=$2::timestamp
            AND booking.status IN ('requested','approved') AND booking.ends_at>now() LIMIT 1`,
        [request.params.id, startsAt, departmentId],
      );
      if (activeReservation.rowCount) {
        await client.query("ROLLBACK");
        return responseError(reply, 409, "Open this extra occurrence in Calendar to review its reservations before removal.");
      }
      const deleted = await client.query(
        `WITH appointment AS (
           SELECT id FROM church_calendar_appointments WHERE id=$1 AND department_id=$3 AND archived_at IS NULL FOR UPDATE
         ) DELETE FROM church_calendar_extra_dates extra USING appointment
             WHERE extra.appointment_id=appointment.id AND extra.starts_at=$2::timestamp`, [request.params.id, startsAt, departmentId],
      );
      if (!deleted.rowCount) {
        await client.query("ROLLBACK");
        return responseError(reply, 404, "The extra date was not found.");
      }
      await client.query(
        `DELETE FROM church_calendar_appointment_exceptions exception WHERE appointment_id=$1 AND original_start=$2::timestamp
          AND NOT (exception.cancelled AND EXISTS (SELECT 1 FROM church_calendar_resource_links link
            WHERE link.appointment_id=exception.appointment_id AND link.occurrence_start=exception.original_start))`,
        [request.params.id, startsAt],
      );
      if (!calendarOccurrenceExists(locked, startsAt)) await client.query(
        `INSERT INTO church_calendar_appointment_exceptions(appointment_id,original_start,cancelled,overrides,updated_by)
         SELECT $1,$2::timestamp,true,'{}',$3 WHERE EXISTS (SELECT 1 FROM church_calendar_resource_links
           WHERE appointment_id=$1 AND occurrence_start=$2::timestamp)
         ON CONFLICT(appointment_id,original_start) DO NOTHING`,
        [request.params.id, startsAt, userId(request)],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
    context.realtime.publish("module:church-calendar:changed", departmentId, { action: "extra-date-removed" });
    return { deleted: true };
  });
}
