import { canDeliverCalendarEmail, queueCalendarEmailUpdates } from "../church-calendar/email-subscriptions.js";
import { loadCalendarMeetingRequestEmail } from "../church-calendar/meeting-requests.js";
import { loadCalendarChangeEmail } from "../church-calendar/change-notice-email.js";
import { canDeliverPostAlertEmail, postAlertTitle } from "../community-feed/post-alerts.js";
import { activeResourceBookingRequestNotice } from "../../resource-booking-notices.js";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { Readable } from "node:stream";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { UserLanguage } from "@smart-church/contracts";
import { isServerModuleEnabled, type ModuleServerContext } from "../module-sdk.js";
import { deliverEventParticipantUpdates, deliverEventRegistrationEmails } from "../../event-registration-emails.js";
import { deliverOpenDutyDigests } from "../../open-duty-digest.js";
import { deliverStaffingRoleWatchEmails } from "./staffing-role-watch-email.js";
import { deliverPeerDutyDeclines, readPeerDutyDeclineSnapshot, registerPeerDutyDeclineSettings,
  remapPeerDutyDeclineSnapshot, restorePeerDutyDeclineSnapshot, validatePeerDutyDeclineSnapshot } from "./peer-duty-decline-email.js";
import { confirmedDutyReminderSettingsTableSql, defaultConfirmedDutyReminderHours, loadConfirmedDutyReminder,
  lockConfirmedDutyReminderSettings, queueConfirmedDutyReminders, readConfirmedDutyReminderLead, recordConfirmedDutyReminderSent,
  validConfirmedDutyReminderLead, writeConfirmedDutyReminderLead } from "./confirmed-duty-reminders.js";
import { deliverDutyRequestReminders, maxDutyRequestReminderHours, readDutyRequestReminderDelay, readDutyRequestReminderSnapshot,
  remapDutyRequestReminderSnapshot, restoreDutyRequestReminderSnapshot, validateDutyRequestReminderSnapshot,
  writeDutyRequestReminderDelay } from "./duty-request-reminders.js";
import { deliverCalendarReminders } from "../../calendar-reminders.js";
import { cleanLocalDateTime } from "../../calendar-occurrences.js";
import type { PoolClient } from "pg";
import { calendarAppointmentActionLabel, renderNotificationEmail, type NotificationEmailTemplate } from "./email-templates.js";
import { getAnnouncementAudienceCounts, getAnnouncementRecipientIds, type AnnouncementAudience } from "./announcement-audience.js";
import { eventStaffMailOrigin, loadEventStaffMail, loadStaffAttachmentEvents, loadStaffEmailRecipients, loadStaffSongLists, staffMailActions, staffEventLinkPreview, staffDutyText, staffSongListText, staffSongSections, type EventStaffMailScope } from "./event-staff-mail.js";
import type { StaffEmailRecipient } from "./staff-email-format.js";
import { previewLifetimeMs, createStaffPreviewToken, matchesStaffPreviewToken, normalizeStaffEmailScope, staffPreviewReceipt, selectStaffSample, staffRecipientEvents, pendingDutiesCurrent, type RecipientEvents } from "./event-staff-preview.js";
import { currentServiceDutyNoticeSql, dutyNoticeTextSql, latestServiceDutyNotice, loadCurrentServiceDutyNotice,
  ordinaryServiceDutyNotice, serviceDutyNoticeEventId, serviceDutyRoleDetailsJoinSql } from "./service-duty-notice.js";
import { getHomeDutyRequests } from "./home-duty-requests.js";
import { readHomeDutyResponseUndo } from "../../event-duty-undo.js";
import { normalizeHomeFeeds, normalizeHomeLinks, normalizeHomeNotice, registerHomeWelcome } from "./home-welcome.js";
import { createChurchToolsNews } from "./churchtools-news.js";
import { registerHomeLayout, validColumnBreaks } from "./home-layout.js";

function activeCalendarMeetingRequestNotice() {
  return isServerModuleEnabled("church-calendar")
    ? "(notification.kind<>'calendar_meeting_request' OR active_calendar_meeting_request_notice(notification.id,notification.department_id,notification.recipient_user_id))"
    : "notification.kind<>'calendar_meeting_request'";
}

type NotificationRow = {
  id: string;
  kind: "announcement" | "event_reminder" | "confirmed_duty_reminder" | "service_request" | "follow_up_assignment" | "follow_up_reminder" | "community_feed" | "report_ready" | "resource_booking" | "resource_booking_request" | "calendar_appointment_updated" | "calendar_appointment_created_for_you" | "calendar_meeting_request" | "calendar_new_appointments";
  title: string;
  body: string;
  event_id: string | null;
  duty_request: boolean | null;
  duty_numbers: number[] | null;
  related_contact_id: string | null;
  email_delivery_status: "pending" | "sent" | "delayed" | "delivered" | "bounced" | "complained" | "suppressed" | "failed" | "skipped" | null;
  created_at: Date | string;
  read_at: Date | string | null;
};

export type CalendarChangeContext = { appointmentId: string; originalStartAt: string };

export function validCalendarChangeContext(value: unknown): value is CalendarChangeContext {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const context = value as Record<string, unknown>;
  return Object.keys(context).length === 2 && Object.hasOwn(context, "appointmentId") && Object.hasOwn(context, "originalStartAt")
    && typeof context.appointmentId === "string" && context.appointmentId.length === 36
    && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(context.appointmentId)
    && typeof context.originalStartAt === "string" && !context.originalStartAt.startsWith("0000")
    && cleanLocalDateTime(context.originalStartAt) === context.originalStartAt;
}

function validCalendarChangeSnapshotRow(row: Record<string, unknown>, version: number) {
  if (!row || typeof row !== "object" || Array.isArray(row)) return false;
  const value = row.calendar_change_context;
  if (row.kind === "calendar_appointment_created_for_you") {
    return version >= 23 && row.in_app_enabled === false && validCalendarChangeContext(value);
  }
  return version < 22
    ? value === undefined || value === null
    : value === null || (row.kind === "calendar_appointment_updated" && validCalendarChangeContext(value));
}

const calendarCreatedForYouText: Record<UserLanguage, { title: string; body: string }> = {
  en: { title: "Calendar appointment created for you", body: "An appointment was created on your behalf. Open Calendar to see it." },
  de: { title: "Kalendertermin für dich erstellt", body: "In deinem Namen wurde ein Termin erstellt. Öffne den Kalender, um ihn anzusehen." },
  fr: { title: "Rendez-vous créé pour vous", body: "Un rendez-vous a été créé en votre nom. Ouvrez le calendrier pour le consulter." },
  it: { title: "Appuntamento creato per te", body: "È stato creato un appuntamento a tuo nome. Apri il calendario per visualizzarlo." },
};

type PendingEmail = { feed_post_alert: boolean; calendar_created_for_you: boolean; duty_request_event_id: string | null; confirmed_duty_event_id: string | null; staff_email_context: unknown; related_contact_id: string | null; calendar_email_update: boolean; calendar_meeting_request: boolean; calendar_change_context: unknown; notification_id: string; department_id: string; recipient_user_id: string; recipient_email: string; current_email: string | null; recipient_language: UserLanguage; email_enabled: boolean; notification_email_enabled: boolean; email_suppressed: boolean; personal_announcement: boolean; personal_recipient_current: boolean; title: string; body: string; template_subject: string | null; template_body: string | null; attempt_count: number };
type ResendWebhookPayload = { type?: string; data?: { email_id?: string; to?: string[]; [key: string]: unknown } };
type StoredResendEvent = { provider_event_id: string; event_type: string; provider_email_id: string };
type StoredWebhookEvent = { provider_event_id: string; event_type: string; provider_email_id: string; received_at: Date | string; processed_at: Date | string | null };

const resendWebhookBodies = new WeakMap<FastifyRequest, Buffer>();

function canonical(value: unknown): string {
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value as Record<string, unknown>).sort().map((key) => JSON.stringify(key) + ":" + canonical((value as Record<string, unknown>)[key])).join(",") + "}";
  return JSON.stringify(value);
}

function verifyResendWebhook(payload: Buffer, id: string, timestamp: string, signatures: string, secret: string) {
  const timestampSeconds = Number(timestamp);
  if (!Number.isInteger(timestampSeconds) || Math.abs(Date.now() / 1000 - timestampSeconds) > 300) return false;
  const signingSecret = secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret;
  let key: Buffer;
  try { key = Buffer.from(signingSecret, "base64"); } catch { return false; }
  if (!key.length) return false;
  const signedContent = `${id}.${timestamp}.${payload.toString("utf8")}`;
  const expected = createHmac("sha256", key).update(signedContent).digest();
  return signatures.split(" ").some((part) => {
    const [version, encoded] = part.split(",", 2);
    if (version !== "v1" || !encoded) return false;
    let received: Buffer;
    try { received = Buffer.from(encoded, "base64"); } catch { return false; }
    return received.length === expected.length && timingSafeEqual(received, expected);
  });
}

const announcementSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["title", "body", "audience", "groupIds"],
    properties: {
      title: { type: "string", minLength: 1, maxLength: 120 },
      body: { type: "string", minLength: 1, maxLength: 2000 },
      audience: { type: "string", enum: ["location", "groups", "people"] },
      groupIds: { type: "array", maxItems: 100, uniqueItems: true, items: { type: "string", format: "uuid" } },
      personIds: { type: "array", maxItems: 100, uniqueItems: true, items: { type: "string", format: "uuid" } },
      eventStaff: { type: "object", additionalProperties: false, required: ["eventIds", "includeAgendaLinks"], properties: {
        eventIds: { type: "array", minItems: 1, maxItems: 10, uniqueItems: true, items: { type: "string", format: "uuid" } },
        sampleContactId: { type: "string", format: "uuid" },
        pendingDuties: { type: "array", minItems: 1, maxItems: 400, items: {
          type: "object", required: ["eventId", "contactId", "index", "name"], additionalProperties: false, properties: {
            eventId: { type: "string", format: "uuid" }, contactId: { type: "string", format: "uuid" },
            index: { type: "integer", minimum: 0 }, name: { type: "string", minLength: 1, maxLength: 512 },
            expectedCategory: { type: "string", maxLength: 512 }, expectedRoleId: { type: "string", maxLength: 128 },
            expectedResponse: { enum: ["accepted", "pending"] },
          },
        } },
        recipientEvents: { type: "array", minItems: 1, maxItems: 100, items: {
          type: "object", additionalProperties: false, required: ["contactId", "eventIds"], properties: {
            contactId: { type: "string", format: "uuid" },
            eventIds: { type: "array", minItems: 1, maxItems: 10, uniqueItems: true, items: { type: "string", format: "uuid" } },
          },
        } },
        includeAgendaLinks: { type: "boolean" },
        includeAttachmentLinks: { type: "boolean" },
        includeDutyLinks: { type: "boolean" },
        includeDuties: { type: "boolean" },
        includeSongList: { type: "boolean" },
        format: { type: "string", enum: ["rich"] },
        previewToken: { type: "string", minLength: 1, maxLength: 110 },
      } },
    },
  },
};

type Announcement = { title: string; body: string; audience: AnnouncementAudience; groupIds: string[]; personIds?: string[]; eventStaff?: EventStaffMailScope & { previewToken?: string; sampleContactId?: string; recipientEvents?: RecipientEvents[] } };

const configurableEmailKinds = ["announcement", "event_reminder", "service_request", "follow_up_assignment", "follow_up_reminder", "community_feed"] as const;
const emailTemplatePlaceholders = new Set(["title", "body", "open_url"]);

function validateEmailTemplate(value: string, maxLength: number) {
  const cleaned = value.replace(/\u0000/g, "").slice(0, maxLength);
  const placeholders = cleaned.matchAll(/\{([^{}]+)\}/g);
  for (const match of placeholders) if (!emailTemplatePlaceholders.has(match[1]!)) return null;
  return cleaned;
}

export function registerModuleRoutes(app: FastifyInstance, context: ModuleServerContext) {
  const { pool, isDatabaseReady, resolveDepartmentId, validateMutation } = context;
  let reminderTimer: ReturnType<typeof setInterval> | undefined;
  let reminderJobRunning = false;
  let storageReady = false;

  async function writableDepartmentIds() {
    if (!pool) return [];
    try {
      const result = await pool.query<{ id: string }>(`SELECT department.id FROM departments department
        LEFT JOIN sync_site_redundancy redundancy ON redundancy.department_id=department.id
        WHERE COALESCE(redundancy.role,'primary')='primary'`);
      return result.rows.map((row) => row.id);
    } catch (error) {
      // Older installations without the Sync migration cannot have configured
      // redundancy. Any other database error must stop the worker fail-closed.
      if ((error as { code?: string })?.code !== "42P01") throw error;
      const result = await pool.query<{ id: string }>("SELECT id FROM departments");
      return result.rows.map((row) => row.id);
    }
  }

  function validDutyRequestSnapshotRow(row: Record<string, unknown>) {
    if (!row) return false;
    const value = row.duty_request_assigned_at;
    if (value === null) return true;
    const timestamp = value instanceof Date ? value.getTime()
      : typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/i.test(value)
        ? Date.parse(value) : NaN;
    return Number.isFinite(timestamp) && row.kind === "service_request" && row.event_id === null && row.related_swap_id === null
      && typeof row.related_event_id === "string" && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(row.related_event_id);
  }


  context.replication.register({
    schemaVersion: "27",
    inspect: async (departmentId) => {
      if (!pool || !isDatabaseReady()) return { ready: false, blockers: ["Notifications database is unavailable."], recordCount: 0 };
      try {
        const result = await pool.query<{ notifications: string; preferences: string; dashboardPreferences: string; deliveries: string; webhookEvents: string; emailTemplates: string; announcementBatches: string; homeWelcome: string; homeLayout: string; dutyRequestReminders: string; confirmedDutySettings: string; peerDutyDeclines: string; emailEnabled: boolean }>(
          `SELECT (SELECT count(*) FROM module_notifications WHERE department_id=$1)::text notifications,
                  (SELECT count(*) FROM module_notification_preferences WHERE department_id=$1)::text preferences,
                  (SELECT count(*) FROM overview_widget_preferences WHERE department_id=$1)::text "dashboardPreferences",
                  (SELECT count(*) FROM module_notification_email_deliveries d JOIN module_notifications n ON n.id=d.notification_id WHERE n.department_id=$1)::text deliveries,
                  (SELECT count(*) FROM module_notification_webhook_events event JOIN module_notification_email_deliveries d ON d.provider_email_id=event.provider_email_id JOIN module_notifications n ON n.id=d.notification_id WHERE n.department_id=$1)::text "webhookEvents",
                  (SELECT count(*) FROM module_notification_email_templates WHERE department_id=$1)::text "emailTemplates",
                  (SELECT count(*) FROM module_notification_announcement_batches WHERE department_id=$1)::text "announcementBatches",
                  (SELECT count(*) FROM overview_location_welcome WHERE department_id=$1)::text "homeWelcome",
                  (SELECT count(*) FROM overview_location_layouts WHERE department_id=$1)::text "homeLayout",
                  ((SELECT count(*) FROM module_notification_duty_request_settings WHERE department_id=$1)
                    + (SELECT count(*) FROM module_notification_duty_request_reminders WHERE department_id=$1))::text "dutyRequestReminders",
                  (SELECT count(*) FROM module_notification_confirmed_duty_settings WHERE department_id=$1)::text "confirmedDutySettings",
                  ((SELECT count(*) FROM module_notification_peer_duty_decline_settings WHERE department_id=$1)
                    + (SELECT count(*) FROM module_notification_peer_duty_declines WHERE department_id=$1))::text "peerDutyDeclines",
                  EXISTS(SELECT 1 FROM module_notification_preferences WHERE department_id=$1 AND email_notifications_enabled) "emailEnabled"`, [departmentId]);
        const row = result.rows[0];
        const blockers: string[] = [];
        const ready = !row.emailEnabled || await context.email.isConfigured(departmentId);
        if (!ready) blockers.push("Email notifications are enabled for this site but the email connector is not configured on this server.");
        return { ready: !blockers.length, blockers, recordCount: Number(row.notifications) + Number(row.preferences) + Number(row.dashboardPreferences) + Number(row.deliveries) + Number(row.webhookEvents) + Number(row.emailTemplates) + Number(row.announcementBatches) + Number(row.homeWelcome) + Number(row.homeLayout) + Number(row.dutyRequestReminders) + Number(row.confirmedDutySettings) + Number(row.peerDutyDeclines) };
      } catch {
        return { ready: false, blockers: ["Notifications storage is not initialized on this server."], recordCount: 0 };
      }
    },
    exportSnapshot: async (client: PoolClient, departmentId) => {
      const notifications = await client.query("SELECT id,recipient_user_id,sender_user_id,kind,title,body,event_id,related_event_id,related_contact_id,in_app_enabled,email_enabled,created_at,read_at,announcement_batch_id,related_swap_id,swap_notice_state,resource_request_booking_ids,staff_email_context,duty_request_assigned_at,calendar_change_context FROM module_notifications WHERE department_id=$1 ORDER BY created_at,id", [departmentId]);
      const preferences = await client.query("SELECT user_id,event_reminders_enabled,service_requests_enabled,follow_ups_enabled,email_notifications_enabled,confirmed_duty_reminders_enabled,updated_at FROM module_notification_preferences WHERE department_id=$1 ORDER BY user_id", [departmentId]);
      const homeWidgetPreferences = await client.query("SELECT user_id,widget_order,visible_widgets,column_breaks,updated_at FROM overview_widget_preferences WHERE department_id=$1 ORDER BY user_id", [departmentId]);
      const deliveries = await client.query("SELECT d.notification_id,d.recipient_email,d.provider_email_id,d.status,d.attempt_count,d.next_attempt_at,d.last_error,d.sent_at,d.created_at,d.updated_at FROM module_notification_email_deliveries d JOIN module_notifications n ON n.id=d.notification_id WHERE n.department_id=$1 ORDER BY d.notification_id", [departmentId]);
      const suppressions = await client.query("SELECT email,reason,provider_event_id,created_at FROM module_notification_email_suppressions ORDER BY email");
      const webhookEvents = await client.query("SELECT event.provider_event_id,event.event_type,event.provider_email_id,event.received_at,event.processed_at FROM module_notification_webhook_events event WHERE event.provider_email_id IN (SELECT delivery.provider_email_id FROM module_notification_email_deliveries delivery JOIN module_notifications notification ON notification.id=delivery.notification_id WHERE notification.department_id=$1 AND delivery.provider_email_id IS NOT NULL) ORDER BY event.provider_event_id", [departmentId]);
      const emailTemplates = await client.query("SELECT kind,subject_template,body_template,updated_by,updated_at FROM module_notification_email_templates WHERE department_id=$1 ORDER BY kind", [departmentId]);
      const announcementBatches = await client.query("SELECT id,sent_at,sender_name,title,audience,group_names,recipient_count,email_queued_count,sender_user_id,staff_preview_key FROM module_notification_announcement_batches WHERE department_id=$1 ORDER BY sent_at,id", [departmentId]);
      const homeWelcome = await client.query("SELECT heading,subtitle,links,notice,feeds FROM overview_location_welcome WHERE department_id=$1", [departmentId]);
      const homeLayout = await client.query("SELECT widget_order,visible_widgets,column_breaks FROM overview_location_layouts WHERE department_id=$1", [departmentId]);
      const dutyRequestReminders = await readDutyRequestReminderSnapshot(client, departmentId);
      const confirmedDutyReminderLeadHours = await readConfirmedDutyReminderLead(client, departmentId);
      const peerDutyDeclines = await readPeerDutyDeclineSnapshot(client, departmentId);
      return { version: 25, dutyRequestReminders, confirmedDutyReminderLeadHours, peerDutyDeclines, homeLayout: homeLayout.rows, homeWelcome: homeWelcome.rows, announcementBatches: announcementBatches.rows, notifications: notifications.rows, preferences: preferences.rows, homeWidgetPreferences: homeWidgetPreferences.rows, deliveries: deliveries.rows, suppressions: suppressions.rows, webhookEvents: webhookEvents.rows, emailTemplates: emailTemplates.rows };
    },
    restoreSnapshot: async (client: PoolClient, departmentId, input, restoreContext) => {
      const snapshot = input as { version?: unknown; notifications?: Array<Record<string, unknown>>; preferences?: Array<Record<string, unknown>>; homeWidgetPreferences?: Array<Record<string, unknown>>; deliveries?: Array<Record<string, unknown>>; suppressions?: Array<Record<string, unknown>>; webhookEvents?: Array<Record<string, unknown>>; emailTemplates?: Array<Record<string, unknown>>; announcementBatches?: Array<Record<string, unknown>>; homeWelcome?: Array<Record<string, unknown>>; homeLayout?: Array<Record<string, unknown>>; dutyRequestReminders?: unknown; confirmedDutyReminderLeadHours?: unknown; peerDutyDeclines?: unknown };
      if (!snapshot || ![2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25].includes(Number(snapshot.version)) || !Array.isArray(snapshot.notifications) || snapshot.notifications.length > 250000 || !Array.isArray(snapshot.preferences) || snapshot.preferences.length > 250000 || (Number(snapshot.version) >= 4 && (!Array.isArray(snapshot.homeWidgetPreferences) || snapshot.homeWidgetPreferences.length > 250000)) || !Array.isArray(snapshot.deliveries) || snapshot.deliveries.length > 250000 || !Array.isArray(snapshot.suppressions) || snapshot.suppressions.length > 250000 || !Array.isArray(snapshot.webhookEvents) || snapshot.webhookEvents.length > 250000 || (Number(snapshot.version) >= 5 && (!Array.isArray(snapshot.emailTemplates) || snapshot.emailTemplates.length > 100)) || (Number(snapshot.version) >= 6 && (!Array.isArray(snapshot.announcementBatches) || snapshot.announcementBatches.length > 250000)) || (Number(snapshot.version) >= 7 && (!Array.isArray(snapshot.homeWelcome) || snapshot.homeWelcome.length > 1)) || (Number(snapshot.version) >= 8 && (!Array.isArray(snapshot.homeLayout) || snapshot.homeLayout.length > 1))) throw new Error("The Notifications snapshot is invalid or exceeds supported limits.");
      const layoutRows = [...(snapshot.homeLayout ?? []), ...(snapshot.homeWidgetPreferences ?? [])];
      if (layoutRows.some(row => !row || (Number(snapshot.version) >= 24
          ? !validColumnBreaks(row.widget_order, row.column_breaks)
          : row.column_breaks !== undefined)))
        throw new Error("The Home layout contains invalid column boundaries.");
      if (Number(snapshot.version) < 25 && ((snapshot.homeWelcome ?? []).some(row => row?.feeds !== undefined)
        || (await client.query("SELECT 1 FROM overview_location_welcome WHERE department_id=$1 AND feeds <> '[]'::jsonb", [departmentId])).rowCount))
        throw new Error("An older Notifications snapshot cannot replace Home RSS settings.");
      if (Number(snapshot.version) < 24 && (await client.query(`SELECT 1 FROM overview_location_layouts WHERE department_id=$1 AND column_breaks <> '[]'::jsonb
        UNION ALL SELECT 1 FROM overview_widget_preferences WHERE department_id=$1 AND column_breaks <> '[]'::jsonb LIMIT 1`, [departmentId])).rowCount)
        throw new Error("An older Notifications snapshot cannot replace a multi-column Home layout.");
      if (snapshot.notifications.some(row => !validCalendarChangeSnapshotRow(row, Number(snapshot.version))))
        throw new Error("The Calendar change context in this Notifications snapshot is invalid.");
      if (Number(snapshot.version) < 22 && (await client.query(
        "SELECT 1 FROM module_notifications WHERE department_id=$1 AND calendar_change_context IS NOT NULL LIMIT 1", [departmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's Calendar change context.");
      if (Number(snapshot.version) < 23 && (await client.query(
        "SELECT 1 FROM module_notifications WHERE department_id=$1 AND kind='calendar_appointment_created_for_you' LIMIT 1", [departmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's Calendar appointments created on behalf of someone.");
      if (Number(snapshot.version) >= 18 && snapshot.preferences.some(row => typeof row?.confirmed_duty_reminders_enabled !== "boolean"))
        throw new Error("The Notifications snapshot is missing confirmed duty reminder preferences.");
      if (Number(snapshot.version) < 18 && (await client.query(
        "SELECT 1 FROM module_notification_preferences WHERE department_id=$1 AND confirmed_duty_reminders_enabled LIMIT 1", [departmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's confirmed duty reminder preferences.");
      const confirmedDutyReminderLeadHours = snapshot.confirmedDutyReminderLeadHours;
      const peerDutyDeclines = snapshot.peerDutyDeclines;
      if (Number(snapshot.version) >= 21) {
        if (!validatePeerDutyDeclineSnapshot(peerDutyDeclines)) throw new Error("The peer duty email snapshot is invalid.");
        await restorePeerDutyDeclineSnapshot(client, departmentId, remapPeerDutyDeclineSnapshot(peerDutyDeclines, restoreContext.userIdMap));
      } else {
        const actual = await readPeerDutyDeclineSnapshot(client, departmentId);
        if (actual.enabled || actual.receipts.length) throw new Error("The older snapshot omits this location's peer duty email settings or receipts.");
      }
      if (Number(snapshot.version) >= 20) {
        if (!validConfirmedDutyReminderLead(confirmedDutyReminderLeadHours)) throw new Error("The confirmed duty reminder lead time is invalid.");
        await writeConfirmedDutyReminderLead(client, departmentId, confirmedDutyReminderLeadHours);
      } else if (await readConfirmedDutyReminderLead(client, departmentId) !== defaultConfirmedDutyReminderHours) {
        throw new Error("The older snapshot omits this location's confirmed duty reminder lead time.");
      }
      const dutyRequestReminders = snapshot.dutyRequestReminders;
      if (Number(snapshot.version) >= 19) {
        if (!validateDutyRequestReminderSnapshot(dutyRequestReminders)) throw new Error("The duty request reminder snapshot is invalid.");
        await restoreDutyRequestReminderSnapshot(client, departmentId,
          remapDutyRequestReminderSnapshot(dutyRequestReminders, restoreContext.userIdMap));
      } else {
        const actual = await readDutyRequestReminderSnapshot(client, departmentId);
        if (actual.delayHours !== null || actual.receipts.length) {
          throw new Error("The older snapshot omits this location's duty request reminder settings or receipts.");
        }
      }
      if (Number(snapshot.version) >= 17 && snapshot.notifications.some(row => !validDutyRequestSnapshotRow(row))) throw new Error("The duty request assignment in this Notifications snapshot is invalid.");
      if (Number(snapshot.version) >= 12 && (snapshot.homeWelcome ?? []).some((row) => !normalizeHomeLinks(row?.links))) throw new Error("The Home links snapshot is invalid.");
      if (Number(snapshot.version) >= 25 && (snapshot.homeWelcome ?? []).some(row => !normalizeHomeFeeds(row?.feeds))) throw new Error("The Home feed snapshot is invalid.");
      if (Number(snapshot.version) >= 13 && (snapshot.homeWelcome ?? []).some((row) => normalizeHomeNotice(row?.notice) === null)) throw new Error("The Home notice snapshot is invalid.");
      if (Number(snapshot.version) >= 16) {
        if (snapshot.notifications.some(row => row.staff_email_context !== null &&
          (!normalizeStaffEmailScope(row.staff_email_context) || row.kind !== "announcement" || row.in_app_enabled !== false))) {
          throw new Error("The staff email context in this Notifications snapshot is invalid.");
        }
        if ((snapshot.announcementBatches ?? []).some(row => row.staff_preview_key !== null &&
          (typeof row.staff_preview_key !== "string" || !/^[a-f0-9]{64}$/.test(row.staff_preview_key)))) {
          throw new Error("The staff email receipt in this Notifications snapshot is invalid.");
        }
      }
      await client.query("DELETE FROM module_notification_webhook_events WHERE provider_email_id IN (SELECT d.provider_email_id FROM module_notification_email_deliveries d JOIN module_notifications n ON n.id=d.notification_id WHERE n.department_id=$1 AND d.provider_email_id IS NOT NULL)", [departmentId]);
      await client.query("DELETE FROM module_notification_preferences WHERE department_id=$1", [departmentId]);
      await client.query("DELETE FROM overview_widget_preferences WHERE department_id=$1", [departmentId]);
      await client.query("DELETE FROM overview_location_layouts WHERE department_id=$1", [departmentId]);
      for (const row of snapshot.homeLayout ?? []) {
        await client.query("INSERT INTO overview_location_layouts(department_id,widget_order,visible_widgets,column_breaks) VALUES($1,$2::jsonb,$3::jsonb,$4::jsonb)", [departmentId,JSON.stringify(row.widget_order),JSON.stringify(row.visible_widgets),JSON.stringify(row.column_breaks ?? [])]);
      }
      await client.query("DELETE FROM overview_location_welcome WHERE department_id=$1", [departmentId]);
      for (const row of snapshot.homeWelcome ?? []) {
        await client.query("INSERT INTO overview_location_welcome(department_id,heading,subtitle,links,notice,feeds) VALUES($1,$2,$3,$4::jsonb,$5,$6::jsonb)", [departmentId,row.heading,row.subtitle,JSON.stringify(normalizeHomeLinks(row.links) ?? []),normalizeHomeNotice(row.notice) ?? "",JSON.stringify(Number(snapshot.version) >= 25 ? normalizeHomeFeeds(row.feeds) : [])]);
      }
      await client.query("DELETE FROM module_notification_email_templates WHERE department_id=$1", [departmentId]);
      await client.query("DELETE FROM module_notifications WHERE department_id=$1", [departmentId]);
      await client.query("DELETE FROM module_notification_announcement_batches WHERE department_id=$1", [departmentId]);
      for (const batch of snapshot.announcementBatches ?? []) {
        const senderId = batch.sender_user_id == null ? null : restoreContext.userIdMap.get(String(batch.sender_user_id)) ?? null;
        await client.query(`INSERT INTO module_notification_announcement_batches (department_id,id,sent_at,sender_name,title,audience,group_names,recipient_count,email_queued_count,sender_user_id,staff_preview_key)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [departmentId,batch.id,batch.sent_at,batch.sender_name,batch.title,batch.audience,batch.group_names,batch.recipient_count,batch.email_queued_count,senderId,Number(snapshot.version) >= 16 ? batch.staff_preview_key ?? null : null]);
      }
      for (const row of snapshot.notifications) {
        const recipientId = restoreContext.userIdMap.get(String(row.recipient_user_id));
        const senderId = row.sender_user_id == null ? null : restoreContext.userIdMap.get(String(row.sender_user_id)) ?? null;
        if (!recipientId) throw new Error("A notification recipient has no matching account on the standby server.");
        await client.query("INSERT INTO module_notifications(id,department_id,recipient_user_id,sender_user_id,kind,title,body,event_id,related_event_id,related_contact_id,in_app_enabled,email_enabled,created_at,read_at,announcement_batch_id,related_swap_id,swap_notice_state,resource_request_booking_ids,staff_email_context,duty_request_assigned_at,calendar_change_context) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19::jsonb,$20,$21::jsonb)", [row.id, departmentId, recipientId, senderId, row.kind, row.title, row.body, row.event_id, row.related_event_id, row.related_contact_id, row.in_app_enabled ?? true, row.email_enabled ?? true, row.created_at, row.read_at, row.announcement_batch_id ?? null, row.related_swap_id ?? null, row.swap_notice_state ?? null, row.resource_request_booking_ids ?? null, Number(snapshot.version) >= 16 && row.staff_email_context ? JSON.stringify(row.staff_email_context) : null, Number(snapshot.version) >= 17 ? row.duty_request_assigned_at : null, row.calendar_change_context == null ? null : JSON.stringify(row.calendar_change_context)]);
      }
      for (const row of snapshot.preferences) {
        const userId = restoreContext.userIdMap.get(String(row.user_id));
        if (!userId) throw new Error("A notification preference has no matching account on the standby server.");
        await client.query("INSERT INTO module_notification_preferences(department_id,user_id,event_reminders_enabled,service_requests_enabled,follow_ups_enabled,email_notifications_enabled,confirmed_duty_reminders_enabled,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)", [departmentId, userId, row.event_reminders_enabled, row.service_requests_enabled, row.follow_ups_enabled, row.email_notifications_enabled, row.confirmed_duty_reminders_enabled ?? false, row.updated_at]);
      }
      for (const row of snapshot.homeWidgetPreferences ?? []) {
        const userId = restoreContext.userIdMap.get(String(row.user_id));
        if (!userId) throw new Error("A home widget preference has no matching account on the standby server.");
        await client.query("INSERT INTO overview_widget_preferences(department_id,user_id,widget_order,visible_widgets,updated_at,column_breaks) VALUES($1,$2,$3::jsonb,$4::jsonb,$5,$6::jsonb)", [departmentId, userId, JSON.stringify(row.widget_order), JSON.stringify(row.visible_widgets), row.updated_at, JSON.stringify(row.column_breaks ?? [])]);
      }
      for (const row of snapshot.emailTemplates ?? []) await client.query("INSERT INTO module_notification_email_templates(department_id,kind,subject_template,body_template,updated_by,updated_at) VALUES($1,$2,$3,$4,$5,$6)", [departmentId, row.kind, row.subject_template, row.body_template, row.updated_by == null ? null : restoreContext.userIdMap.get(String(row.updated_by)) ?? null, row.updated_at]);
      for (const row of snapshot.deliveries) await client.query("INSERT INTO module_notification_email_deliveries(notification_id,recipient_email,provider_email_id,status,attempt_count,next_attempt_at,last_error,sent_at,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(notification_id) DO UPDATE SET recipient_email=EXCLUDED.recipient_email,provider_email_id=EXCLUDED.provider_email_id,status=EXCLUDED.status,attempt_count=EXCLUDED.attempt_count,next_attempt_at=EXCLUDED.next_attempt_at,last_error=EXCLUDED.last_error,sent_at=EXCLUDED.sent_at,updated_at=EXCLUDED.updated_at", [row.notification_id, row.recipient_email, row.provider_email_id, row.status, row.attempt_count, row.next_attempt_at, row.last_error, row.sent_at, row.created_at, row.updated_at]);
      // Suppressions are installation-wide by design. Merge them during a
      // per-location restore so syncing one location never removes entries
      // created by another location on this server.
      for (const row of snapshot.suppressions) await client.query(`INSERT INTO module_notification_email_suppressions(email,reason,provider_event_id,created_at)
        VALUES($1,$2,$3,$4)
        ON CONFLICT(email) DO UPDATE SET
          reason=CASE WHEN module_notification_email_suppressions.reason='email.complained' THEN module_notification_email_suppressions.reason ELSE EXCLUDED.reason END,
          provider_event_id=EXCLUDED.provider_event_id,
          created_at=LEAST(module_notification_email_suppressions.created_at,EXCLUDED.created_at)`, [row.email, row.reason, row.provider_event_id, row.created_at]);
      for (const row of snapshot.webhookEvents) await client.query("INSERT INTO module_notification_webhook_events(provider_event_id,event_type,provider_email_id,received_at,processed_at) VALUES($1,$2,$3,$4,$5)", [row.provider_event_id,row.event_type,row.provider_email_id,row.received_at,row.processed_at]);
      return { recordCount: snapshot.notifications.length + snapshot.preferences.length + (snapshot.homeWidgetPreferences?.length ?? 0) + (snapshot.emailTemplates?.length ?? 0) + snapshot.deliveries.length + snapshot.webhookEvents.length + (snapshot.announcementBatches?.length ?? 0) + (snapshot.homeWelcome?.length ?? 0) + (snapshot.homeLayout?.length ?? 0) +
        (Number(snapshot.version) >= 19 && validateDutyRequestReminderSnapshot(dutyRequestReminders)
          ? dutyRequestReminders.receipts.length + Number(dutyRequestReminders.delayHours !== null) : 0) +
        Number(Number(snapshot.version) >= 20 && confirmedDutyReminderLeadHours !== defaultConfirmedDutyReminderHours) +
        (Number(snapshot.version) >= 21 && validatePeerDutyDeclineSnapshot(peerDutyDeclines) ? peerDutyDeclines.receipts.length + Number(peerDutyDeclines.enabled) : 0) };
    },
    verifySnapshot: async (client: PoolClient, departmentId, input, restoreContext) => {
      const snapshot = input as { version?: unknown; notifications?: Array<Record<string, unknown>>; preferences?: Array<Record<string, unknown>>; homeWidgetPreferences?: Array<Record<string, unknown>>; deliveries?: Array<Record<string, unknown>>; suppressions?: Array<Record<string, unknown>>; webhookEvents?: Array<Record<string, unknown>>; emailTemplates?: Array<Record<string, unknown>>; announcementBatches?: Array<Record<string, unknown>>; homeWelcome?: Array<Record<string, unknown>>; homeLayout?: Array<Record<string, unknown>>; dutyRequestReminders?: unknown; confirmedDutyReminderLeadHours?: unknown; peerDutyDeclines?: unknown };
      if (!snapshot || ![2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25].includes(Number(snapshot.version)) || !Array.isArray(snapshot.notifications) || !Array.isArray(snapshot.preferences) || (Number(snapshot.version) >= 4 && !Array.isArray(snapshot.homeWidgetPreferences)) || !Array.isArray(snapshot.deliveries) || !Array.isArray(snapshot.suppressions) || !Array.isArray(snapshot.webhookEvents) || (Number(snapshot.version) >= 5 && !Array.isArray(snapshot.emailTemplates)) || (Number(snapshot.version) >= 6 && !Array.isArray(snapshot.announcementBatches)) || (Number(snapshot.version) >= 7 && (!Array.isArray(snapshot.homeWelcome) || snapshot.homeWelcome.length > 1)) || (Number(snapshot.version) >= 8 && (!Array.isArray(snapshot.homeLayout) || snapshot.homeLayout.length > 1))) return { ready: false, blockers: ["No verified Notifications snapshot is available."] };
      if (snapshot.notifications.some(row => !validCalendarChangeSnapshotRow(row, Number(snapshot.version))))
        return { ready: false, blockers: ["The Notifications snapshot contains an invalid Calendar change context."] };
      if ((snapshot.homeWelcome ?? []).some(row => !row || (Number(snapshot.version) >= 25 ? !normalizeHomeFeeds(row.feeds) : row.feeds !== undefined)))
        return { ready: false, blockers: ["The Home feed snapshot is invalid."] };
      if (Number(snapshot.version) >= 18 && snapshot.preferences.some(row => typeof row?.confirmed_duty_reminders_enabled !== "boolean"))
        return { ready: false, blockers: ["The Notifications snapshot is missing confirmed duty reminder preferences."] };
      if (Number(snapshot.version) >= 17 && snapshot.notifications.some(row => !validDutyRequestSnapshotRow(row))) return { ready: false, blockers: ["The Notifications snapshot contains an invalid duty request assignment."] };
      const peerDutyDeclines = snapshot.peerDutyDeclines;
      const actualPeerDutyDeclines = await readPeerDutyDeclineSnapshot(client, departmentId);
      if (Number(snapshot.version) >= 21 ? !validatePeerDutyDeclineSnapshot(peerDutyDeclines)
        || canonical(restoreContext ? remapPeerDutyDeclineSnapshot(peerDutyDeclines, restoreContext.userIdMap) : peerDutyDeclines) !== canonical(actualPeerDutyDeclines)
        : actualPeerDutyDeclines.enabled || actualPeerDutyDeclines.receipts.length > 0) {
        return { ready: false, blockers: ["Peer duty email settings or receipts differ from the source snapshot."] };
      }
      const expectedConfirmedLead = Number(snapshot.version) >= 20 ? snapshot.confirmedDutyReminderLeadHours : defaultConfirmedDutyReminderHours;
      if (!validConfirmedDutyReminderLead(expectedConfirmedLead) || await readConfirmedDutyReminderLead(client, departmentId) !== expectedConfirmedLead) {
        return { ready: false, blockers: ["The confirmed duty reminder lead time differs from the source snapshot."] };
      }
      const actualDutyRequestReminders = await readDutyRequestReminderSnapshot(client, departmentId);
      if (Number(snapshot.version) >= 19 ? !validateDutyRequestReminderSnapshot(snapshot.dutyRequestReminders) ||
        canonical(restoreContext ? remapDutyRequestReminderSnapshot(snapshot.dutyRequestReminders, restoreContext.userIdMap)
          : snapshot.dutyRequestReminders) !== canonical(actualDutyRequestReminders)
        : actualDutyRequestReminders.delayHours !== null || actualDutyRequestReminders.receipts.length > 0) {
        return { ready: false, blockers: ["Duty request reminder settings or receipts differ from the source snapshot."] };
      }
      const actualNotifications = (await client.query("SELECT id,recipient_user_id,sender_user_id,kind,title,body,event_id,related_event_id,related_contact_id,in_app_enabled,email_enabled,created_at,read_at,announcement_batch_id,related_swap_id,swap_notice_state,resource_request_booking_ids,staff_email_context,duty_request_assigned_at,calendar_change_context FROM module_notifications WHERE department_id=$1 ORDER BY created_at,id", [departmentId])).rows as Array<Record<string, unknown>>;
      const actualPreferences = (await client.query("SELECT user_id,event_reminders_enabled,service_requests_enabled,follow_ups_enabled,email_notifications_enabled,confirmed_duty_reminders_enabled,updated_at FROM module_notification_preferences WHERE department_id=$1 ORDER BY user_id", [departmentId])).rows as Array<Record<string, unknown>>;
      const actualHomeWidgetPreferences = (await client.query("SELECT user_id,widget_order,visible_widgets,column_breaks,updated_at FROM overview_widget_preferences WHERE department_id=$1 ORDER BY user_id", [departmentId])).rows as Array<Record<string, unknown>>;
      const actualEmailTemplates = (await client.query("SELECT kind,subject_template,body_template,updated_by,updated_at FROM module_notification_email_templates WHERE department_id=$1 ORDER BY kind", [departmentId])).rows as Array<Record<string, unknown>>;
      const actualDeliveries = (await client.query("SELECT d.notification_id,d.recipient_email,d.provider_email_id,d.status,d.attempt_count,d.next_attempt_at,d.last_error,d.sent_at,d.created_at,d.updated_at FROM module_notification_email_deliveries d JOIN module_notifications n ON n.id=d.notification_id WHERE n.department_id=$1 ORDER BY d.notification_id", [departmentId])).rows as Array<Record<string, unknown>>;
      const actualWebhookEvents = (await client.query("SELECT event.provider_event_id,event.event_type,event.provider_email_id,event.received_at,event.processed_at FROM module_notification_webhook_events event WHERE event.provider_email_id IN (SELECT delivery.provider_email_id FROM module_notification_email_deliveries delivery JOIN module_notifications notification ON notification.id=delivery.notification_id WHERE notification.department_id=$1 AND delivery.provider_email_id IS NOT NULL) ORDER BY event.provider_event_id", [departmentId])).rows as Array<Record<string, unknown>>;
      const actualAnnouncementBatches = (await client.query("SELECT id,sent_at,sender_name,title,audience,group_names,recipient_count,email_queued_count,sender_user_id,staff_preview_key FROM module_notification_announcement_batches WHERE department_id=$1 ORDER BY sent_at,id", [departmentId])).rows as Array<Record<string, unknown>>;
      const actualHomeWelcome = (await client.query("SELECT heading,subtitle,links,notice,feeds FROM overview_location_welcome WHERE department_id=$1", [departmentId])).rows as Array<Record<string, unknown>>;
      const actualHomeLayout = (await client.query("SELECT widget_order,visible_widgets,column_breaks FROM overview_location_layouts WHERE department_id=$1", [departmentId])).rows as Array<Record<string, unknown>>;
      const mapping = restoreContext?.userIdMap ?? new Map<string, string>();
      const remap = (rows: Array<Record<string, unknown>>, fields: string[]) => rows.map((source) => {
        const row = { ...source };
        for (const field of fields) if (typeof row[field] === "string") row[field] = mapping.get(String(row[field])) ?? (field === "sender_user_id" ? null : row[field]);
        return row;
      });
      const same = (expected: Array<Record<string, unknown>>, actual: Array<Record<string, unknown>>) => {
        if (expected.length !== actual.length) return false;
        const left = expected.map(canonical).sort(); const right = actual.map(canonical).sort();
        return left.every((row, index) => row === right[index]);
      };
      if (Number(snapshot.version) < 3) for (const row of snapshot.notifications) { row.in_app_enabled ??= true; row.email_enabled ??= true; }
      const layoutRows = [...(snapshot.homeLayout ?? []), ...(snapshot.homeWidgetPreferences ?? [])];
      if (layoutRows.some(row => !row || (Number(snapshot.version) >= 24
          ? !validColumnBreaks(row.widget_order, row.column_breaks)
          : row.column_breaks !== undefined)))
        return { ready: false, blockers: ["The Home layout contains invalid column boundaries."] };
      const withColumns = (row: Record<string, unknown>) => ({ ...row, column_breaks: row.column_breaks ?? [] });
      const expectedNotifications = remap(snapshot.notifications, ["recipient_user_id", "sender_user_id"])
        .map((row) => ({ ...row, announcement_batch_id: row.announcement_batch_id ?? null, related_swap_id: row.related_swap_id ?? null, swap_notice_state: row.swap_notice_state ?? null, resource_request_booking_ids: row.resource_request_booking_ids ?? null, staff_email_context: Number(snapshot.version) >= 16 ? row.staff_email_context ?? null : null, duty_request_assigned_at: Number(snapshot.version) >= 17 && row.duty_request_assigned_at != null ? new Date(row.duty_request_assigned_at as string | Date) : null, calendar_change_context: row.calendar_change_context ?? null }));
      const expectedBatches = remap(snapshot.announcementBatches ?? [], ["sender_user_id"])
        .map((row) => ({ ...row, sender_user_id: row.sender_user_id ?? null, staff_preview_key: Number(snapshot.version) >= 16 ? row.staff_preview_key ?? null : null }));
      if (!same(expectedNotifications, actualNotifications)
        || !same(expectedBatches, actualAnnouncementBatches)
        || !same((snapshot.homeWelcome ?? []).map((row) => ({ ...row, links: normalizeHomeLinks(row.links) ?? [], notice: normalizeHomeNotice(row.notice) ?? "", feeds: Number(snapshot.version) >= 25 ? normalizeHomeFeeds(row.feeds) : [] })), actualHomeWelcome)
        || !same((snapshot.homeLayout ?? []).map(withColumns), actualHomeLayout)
        || !same(remap(snapshot.preferences, ["user_id"]).map(row => ({ ...row, confirmed_duty_reminders_enabled: row.confirmed_duty_reminders_enabled ?? false })), actualPreferences)
        || !same(remap(snapshot.homeWidgetPreferences ?? [], ["user_id"]).map(withColumns), actualHomeWidgetPreferences)
        || (Number(snapshot.version) >= 5 && !same(remap(snapshot.emailTemplates ?? [], ["updated_by"]), actualEmailTemplates))
        || !same(snapshot.deliveries, actualDeliveries)
        || !same(snapshot.webhookEvents, actualWebhookEvents)) return { ready: false, blockers: ["Notification, email delivery, or webhook records differ from the source snapshot after restore."] };
      const actualSuppressions = (await client.query("SELECT email,reason,provider_event_id,created_at FROM module_notification_email_suppressions ORDER BY email")).rows as Array<Record<string, unknown>>;
      const actualSuppressionByEmail = new Map(actualSuppressions.map((row) => [String(row.email), row]));
      const suppressionStrength = (reason: unknown) => reason === "email.complained" ? 2 : ["email.bounced", "email.suppressed"].includes(String(reason)) ? 1 : 0;
      if (snapshot.suppressions.some((row) => {
        const actual = actualSuppressionByEmail.get(String(row.email));
        if (!actual) return true;
        // A stronger suppression from another location satisfies the source
        // entry; provider event IDs and timestamps may legitimately differ.
        return suppressionStrength(actual.reason) < suppressionStrength(row.reason);
      })) return { ready: false, blockers: ["Email bounce suppressions from the source are missing or weaker on the standby."] };
      return { ready: true, blockers: [] };
    },
  });

  async function createUpcomingReminders() {
    if (!pool || !isDatabaseReady()) return;
    const writableIds = await writableDepartmentIds();
    if (!writableIds.length) return;
    try { await queueConfirmedDutyReminders(pool, writableIds); }
    catch (error) { app.log.error({ err: error }, "Could not queue confirmed duty reminder emails."); }
    await pool.query(
      `INSERT INTO module_notifications (id, department_id, recipient_user_id, kind, title, body, event_id)
       SELECT gen_random_uuid(), e.department_id, m.user_id, 'event_reminder',
              'Coming up tomorrow: ' || e.title,
              '“' || e.title || '” is scheduled for ' || to_char(e.event_date, 'FMDay, FMDD FMMonth') || ' at ' || to_char(e.start_time, 'HH24:MI') ||
                CASE WHEN COALESCE(e.room, '') <> '' THEN ' in ' || e.room ELSE '' END || '.',
              e.id
         FROM service_events e
         JOIN departments d ON d.id = e.department_id
         JOIN department_memberships m ON m.department_id = e.department_id
         LEFT JOIN module_notification_preferences p ON p.department_id = e.department_id AND p.user_id = m.user_id
        WHERE ((e.event_date + e.start_time) AT TIME ZONE d.time_zone) BETWEEN now() + interval '23 hours 50 minutes' AND now() + interval '24 hours 10 minutes'
          AND e.cancelled_at IS NULL
          AND e.department_id = ANY($1::uuid[])
          AND COALESCE(p.event_reminders_enabled, true)
       ON CONFLICT DO NOTHING`, [writableIds],
    );
    await pool.query(
      `INSERT INTO module_notifications (id,department_id,recipient_user_id,kind,title,body,related_event_id,related_contact_id)
       SELECT gen_random_uuid(),e.department_id,m.user_id,'follow_up_assignment',
              'Visitor follow-up: ' || c.first_name || ' ' || c.last_name,
              'You are assigned to follow up with ' || c.first_name || ' ' || c.last_name || ' after their first visit to ' || e.title ||
                CASE WHEN f.follow_up_due_date IS NULL THEN '.' ELSE '. Due ' || to_char(f.follow_up_due_date,'FMDD FMMonth YYYY') || '.' END,
              e.id,c.id
         FROM event_attendance_checkins f
         JOIN service_events e ON e.id=f.event_id
         JOIN contacts c ON c.id=f.contact_id AND c.department_id=e.department_id
         JOIN departments d ON d.id=e.department_id
         JOIN department_memberships m ON m.department_id=e.department_id AND m.contact_id=f.assigned_contact_id
         LEFT JOIN module_notification_preferences preference ON preference.department_id=e.department_id AND preference.user_id=m.user_id
        WHERE f.first_time_visitor=true AND f.follow_up_status='needed' AND f.assigned_contact_id IS NOT NULL
          AND e.cancelled_at IS NULL
          AND e.department_id = ANY($1::uuid[])
          AND COALESCE(preference.follow_ups_enabled,true)
       ON CONFLICT DO NOTHING`, [writableIds],
    );
    await pool.query(
      `INSERT INTO module_notifications (id,department_id,recipient_user_id,kind,title,body,related_event_id,related_contact_id)
       SELECT gen_random_uuid(),e.department_id,m.user_id,'follow_up_reminder',
              'Follow-up due soon: ' || c.first_name || ' ' || c.last_name,
              'Your follow-up with ' || c.first_name || ' ' || c.last_name || ' after their first visit to ' || e.title ||
                ' is due ' || to_char(f.follow_up_due_date,'FMDay, FMDD FMMonth') || '.',
              e.id,c.id
         FROM event_attendance_checkins f
         JOIN service_events e ON e.id=f.event_id
         JOIN contacts c ON c.id=f.contact_id AND c.department_id=e.department_id
         JOIN departments d ON d.id=e.department_id
         JOIN department_memberships m ON m.department_id=e.department_id AND m.contact_id=f.assigned_contact_id
         LEFT JOIN module_notification_preferences preference ON preference.department_id=e.department_id AND preference.user_id=m.user_id
        WHERE f.first_time_visitor=true AND f.follow_up_status='needed' AND f.assigned_contact_id IS NOT NULL
          AND e.cancelled_at IS NULL
          AND e.department_id = ANY($1::uuid[])
          AND f.follow_up_due_date BETWEEN (now() AT TIME ZONE d.time_zone)::date AND ((now() AT TIME ZONE d.time_zone)::date + 1)
          AND COALESCE(preference.follow_ups_enabled,true)
       ON CONFLICT DO NOTHING`, [writableIds],
    );
    await pool.query(
      `WITH pending AS (
       SELECT e.department_id,m.user_id,${dutyNoticeTextSql},e.id AS event_id,max(r.updated_at) AS assigned_at
         FROM service_events e
         JOIN departments d ON d.id=e.department_id
         CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.positions)='array' THEN e.positions ELSE '[]'::jsonb END)
           WITH ORDINALITY p(position,ordinal)
         ${serviceDutyRoleDetailsJoinSql}
         JOIN event_position_responses r ON r.event_id=e.id AND r.position_index=p.ordinal-1 AND r.status='pending'
           AND r.contact_id::text=lower(p.position->>'contactId')
         JOIN department_memberships m ON m.department_id=e.department_id AND m.contact_id=r.contact_id
         JOIN contacts person ON person.id=m.contact_id AND person.department_id=m.department_id AND person.archived_at IS NULL
         JOIN app_users account ON account.id=m.user_id AND account.is_enabled AND NOT account.is_service_user
         LEFT JOIN module_notification_preferences preference ON preference.department_id=e.department_id AND preference.user_id=m.user_id
        WHERE ((e.event_date+e.start_time) AT TIME ZONE d.time_zone) > now()
          AND e.cancelled_at IS NULL
          AND e.department_id = ANY($1::uuid[])
          AND ((e.event_date+e.start_time) AT TIME ZONE d.time_zone) < now()+interval '30 days'
          AND COALESCE(preference.service_requests_enabled,true) AND NULLIF(trim(p.position->>'name'),'') IS NOT NULL
        GROUP BY e.department_id,m.user_id,e.id,e.title,e.event_date,e.start_time,e.room
       )
       INSERT INTO module_notifications(id,department_id,recipient_user_id,kind,title,body,related_event_id,duty_request_assigned_at)
       SELECT gen_random_uuid(),pending.department_id,pending.user_id,'service_request',pending.title,pending.body,pending.event_id,pending.assigned_at
       FROM pending
       WHERE NOT EXISTS (
         SELECT 1 FROM module_notifications prior
         WHERE prior.department_id=pending.department_id AND prior.recipient_user_id=pending.user_id
           AND prior.kind='service_request' AND prior.related_swap_id IS NULL
           AND (prior.event_id=pending.event_id OR (prior.duty_request_assigned_at IS NOT NULL AND prior.related_event_id=pending.event_id))
           AND COALESCE(prior.duty_request_assigned_at,prior.created_at)>=pending.assigned_at
       )
       ON CONFLICT DO NOTHING`, [writableIds],
    );
  }

  async function deliverPendingEmails() {
    if (!pool || !isDatabaseReady()) return;
    const writableIds = await writableDepartmentIds();
    if (!writableIds.length) return;
    const configuredIds: string[] = [];
    for (const departmentId of writableIds) if (await context.email.isConfigured(departmentId)) configuredIds.push(departmentId);
    try {
      await deliverStaffingRoleWatchEmails(pool, configuredIds, context.email, context.lockDepartmentForWrite,
        process.env.SMART_CHURCH_WEB_ORIGIN, writableIds);
    } catch (error) { app.log.error({ err: error }, "Could not deliver staffing role watch emails."); }
    if (!configuredIds.length) return;
    try {
      await deliverEventRegistrationEmails(pool, configuredIds, context.email, context.lockDepartmentForWrite);
    } catch (error) { app.log.error({ err: error }, "Could not deliver event registration emails."); }
    try {
      await deliverEventParticipantUpdates(pool, configuredIds, context.email, context.lockDepartmentForWrite);
    } catch (error) { app.log.error({ err: error }, "Could not deliver event participant updates."); }
    for (let sent = 0; sent < 20; sent += 1) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await client.query<PendingEmail>(
          `SELECT delivery.notification_id,notification.department_id,notification.recipient_user_id,delivery.recipient_email,account.email AS current_email,account.language AS recipient_language,
                  (COALESCE(preference.email_notifications_enabled,false)
                   AND (notification.kind<>'service_request' OR (COALESCE(preference.service_requests_enabled,true)
                     AND account.is_enabled AND NOT account.is_service_user))
                   AND ${activeResourceBookingRequestNotice}
                   AND ${activeCalendarMeetingRequestNotice()}
                   AND (notification.kind<>'resource_booking' OR (account.is_enabled AND NOT account.is_service_user AND EXISTS (
                     SELECT 1 FROM department_memberships member
                     WHERE member.department_id=notification.department_id AND member.user_id=notification.recipient_user_id
                   )))
                   AND (notification.related_swap_id IS NULL OR EXISTS (
                     SELECT 1 FROM event_position_swap_requests swap
                     JOIN department_memberships member ON member.department_id=notification.department_id AND member.user_id=notification.recipient_user_id
                     JOIN contacts person ON person.id=member.contact_id AND person.department_id=member.department_id AND person.archived_at IS NULL
                     WHERE swap.id=notification.related_swap_id AND notification.related_event_id=CASE
                       WHEN swap.status IN ('pending','cancelled') THEN COALESCE(swap.target_event_id,swap.event_id) ELSE swap.event_id END
                       AND swap.status=notification.swap_notice_state AND account.is_enabled AND NOT account.is_service_user
                       AND person.id=CASE WHEN swap.status IN ('pending','cancelled') THEN swap.target_contact_id ELSE swap.requester_contact_id END
                   ))) AS email_enabled,
                  notification.email_enabled AS notification_email_enabled,
                  CASE WHEN ${ordinaryServiceDutyNotice} THEN ${serviceDutyNoticeEventId} END AS duty_request_event_id,
                  CASE WHEN notification.kind='confirmed_duty_reminder' THEN notification.event_id END AS confirmed_duty_event_id,
                  notification.kind='calendar_new_appointments' AS calendar_email_update,
                  notification.kind='calendar_meeting_request' AS calendar_meeting_request,
                  notification.kind='calendar_appointment_created_for_you' AS calendar_created_for_you,
                  notification.calendar_change_context,
                  (notification.kind='community_feed' AND notification.title=$2) AS feed_post_alert,
                  (suppressed.email IS NOT NULL) AS email_suppressed,
                  COALESCE(batch.audience='people',false) AS personal_announcement,
                  (account.is_enabled AND NOT account.is_service_user AND trim(account.email)=trim(delivery.recipient_email) AND EXISTS (
                    SELECT 1 FROM department_memberships m JOIN contacts c ON c.id=m.contact_id AND c.department_id=m.department_id
                     WHERE m.department_id=notification.department_id AND m.user_id=notification.recipient_user_id
                       AND c.id=notification.related_contact_id AND c.archived_at IS NULL
                  )) AS personal_recipient_current,
                   notification.title,notification.body,notification.staff_email_context,notification.related_contact_id,template.subject_template,template.body_template,delivery.attempt_count
             FROM module_notification_email_deliveries delivery
             JOIN module_notifications notification ON notification.id=delivery.notification_id
             JOIN app_users account ON account.id=notification.recipient_user_id
             LEFT JOIN module_notification_announcement_batches batch ON batch.id=notification.announcement_batch_id AND batch.department_id=notification.department_id
             LEFT JOIN module_notification_preferences preference ON preference.department_id=notification.department_id AND preference.user_id=notification.recipient_user_id
             LEFT JOIN module_notification_email_suppressions suppressed ON suppressed.email=lower(trim(account.email))
              LEFT JOIN module_notification_email_templates template ON template.department_id=notification.department_id AND template.kind=notification.kind
            WHERE notification.department_id = ANY($1::uuid[]) AND delivery.status IN ('pending','failed') AND delivery.attempt_count < 8 AND delivery.next_attempt_at <= now()
            ORDER BY delivery.created_at
            LIMIT 1 FOR UPDATE OF delivery SKIP LOCKED`, [configuredIds, postAlertTitle],
        );
        if (!result.rowCount) { await client.query("COMMIT"); break; }
        const delivery = result.rows[0];
        const includesCalendarChange = delivery.calendar_created_for_you || delivery.calendar_change_context != null;
        if ((delivery.personal_announcement || delivery.calendar_email_update || delivery.calendar_meeting_request || includesCalendarChange || delivery.duty_request_event_id || delivery.confirmed_duty_event_id || delivery.feed_post_alert)
          && !await context.lockDepartmentForWrite(client, delivery.department_id)) {
          await client.query("ROLLBACK");
          break;
        }
        if (!delivery.email_enabled || !delivery.notification_email_enabled || !delivery.current_email || delivery.email_suppressed
            || (delivery.personal_announcement && !delivery.personal_recipient_current)
            || (delivery.feed_post_alert && (!isServerModuleEnabled("community-feed")
              || !await canDeliverPostAlertEmail(client, delivery.notification_id, delivery.department_id, delivery.recipient_user_id)))
            || (delivery.calendar_email_update && !await canDeliverCalendarEmail(client, delivery.notification_id,
              delivery.department_id, delivery.recipient_user_id, delivery.recipient_email))) {
          if (delivery.confirmed_duty_event_id) await client.query("DELETE FROM module_notifications WHERE id=$1", [delivery.notification_id]);
          else await client.query("UPDATE module_notification_email_deliveries SET status='skipped',last_error=CASE WHEN $2 THEN 'Address suppressed after a bounce or complaint.' ELSE NULL END,updated_at=now() WHERE notification_id=$1", [delivery.notification_id, delivery.email_suppressed]);
          await client.query("COMMIT");
          continue;
        }
        const attempts = delivery.attempt_count + 1;
        try {
          let actions: ReturnType<typeof staffMailActions> = [];
          let dutyText = "";
          let songText = "";
          let staffRecipient: StaffEmailRecipient | undefined;
          if (delivery.staff_email_context != null) {
            const scope = normalizeStaffEmailScope(delivery.staff_email_context);
            const contactId = delivery.related_contact_id;
            const events = scope ? await loadEventStaffMail(client, delivery.department_id, scope.eventIds, true) : null;
            if (!scope || !contactId || !events || ![...events.values()].some(event => event.staffIds.has(contactId)) ||
                !pendingDutiesCurrent(scope.pendingDuties, new Map([[contactId, scope.eventIds]]), events)) {
              await client.query("UPDATE module_notification_email_deliveries SET status='skipped',last_error=NULL,updated_at=now() WHERE notification_id=$1", [delivery.notification_id]);
              await client.query("COMMIT");
              continue;
            }
            if ((scope.includeDutyLinks || scope.includeAgendaLinks || scope.includeAttachmentLinks) && !eventStaffMailOrigin(process.env.SMART_CHURCH_WEB_ORIGIN)) {
              throw new Error("Configure the public Smart-Church origin to send event links.");
            }
            const attachmentEvents = scope.includeAttachmentLinks
              ? await loadStaffAttachmentEvents(client, delivery.department_id, scope.eventIds, [delivery.recipient_user_id]) : null;
            actions = staffMailActions(events, scope.eventIds, contactId, scope.includeAgendaLinks,
              process.env.SMART_CHURCH_WEB_ORIGIN, delivery.department_id, attachmentEvents?.get(delivery.recipient_user_id), delivery.recipient_language, scope.includeDutyLinks, scope.pendingDuties);
            if (scope.format === "rich") {
              staffRecipient = (await loadStaffEmailRecipients(client, delivery.department_id, [contactId])).get(contactId);
              if (!staffRecipient) {
                await client.query("UPDATE module_notification_email_deliveries SET status='skipped',last_error=NULL,updated_at=now() WHERE notification_id=$1", [delivery.notification_id]);
                await client.query("COMMIT");
                continue;
              }
            }
            if (scope.includeDuties) dutyText = staffDutyText(events, scope.eventIds, contactId, delivery.recipient_language, scope.pendingDuties);
            if (scope.includeSongList) {
              const eventIds = scope.eventIds.filter(id => events.get(id)?.staffIds.has(contactId));
              const lists = await loadStaffSongLists(client, delivery.department_id, eventIds);
              songText = staffSongListText(staffSongSections(events, eventIds, contactId, delivery.recipient_user_id, lists), delivery.recipient_language);
            }
          }
          const duty = delivery.duty_request_event_id
            ? await loadCurrentServiceDutyNotice(client, delivery.department_id, delivery.duty_request_event_id, delivery.recipient_user_id, delivery.notification_id) : null;
          if (delivery.duty_request_event_id && !duty) {
            await client.query("UPDATE module_notification_email_deliveries SET status='skipped',last_error=NULL,updated_at=now() WHERE notification_id=$1", [delivery.notification_id]);
            await client.query("COMMIT");
            continue;
          }
          const dutyOrigin = duty?.action_available ? eventStaffMailOrigin(process.env.SMART_CHURCH_WEB_ORIGIN) : null;
          if (dutyOrigin && delivery.duty_request_event_id) {
            actions.push({ label: "Review my duty requests",
              url: dutyOrigin + "/#services-events/" + delivery.department_id + "/" + delivery.duty_request_event_id + "/duties"
                + (duty?.duty_numbers?.length ? "/" + duty.duty_numbers.join(",") : "") });
          }
          const confirmed = delivery.confirmed_duty_event_id
            ? await loadConfirmedDutyReminder(client, delivery.department_id, delivery.confirmed_duty_event_id, delivery.recipient_user_id, delivery.recipient_language)
            : null;
          if (delivery.confirmed_duty_event_id && !confirmed) {
            // An unsent reminder must not prevent a new reminder after rescheduling.
            await client.query("DELETE FROM module_notifications WHERE id=$1", [delivery.notification_id]);
            await client.query("COMMIT");
            continue;
          }
          const confirmedOrigin = confirmed ? eventStaffMailOrigin(process.env.SMART_CHURCH_WEB_ORIGIN) : null;
          if (confirmed && confirmedOrigin && delivery.confirmed_duty_event_id)
            actions.push({ label: confirmed.action, url: confirmedOrigin + "/#services-events/" + delivery.department_id + "/" + delivery.confirmed_duty_event_id });
          const meeting = delivery.calendar_meeting_request
            ? await loadCalendarMeetingRequestEmail(client, {
              notificationId: delivery.notification_id, departmentId: delivery.department_id, userId: delivery.recipient_user_id,
              recipientEmail: delivery.recipient_email, webOrigin: process.env.SMART_CHURCH_WEB_ORIGIN,
            }) : null;
          if (delivery.calendar_meeting_request && !meeting) {
            await client.query("UPDATE module_notification_email_deliveries SET status='skipped',last_error=NULL,updated_at=now() WHERE notification_id=$1", [delivery.notification_id]);
            await client.query("COMMIT");
            continue;
          }
          const calendarChange = includesCalendarChange && validCalendarChangeContext(delivery.calendar_change_context)
            ? await loadCalendarChangeEmail(client, {
              notificationId: delivery.notification_id, departmentId: delivery.department_id, userId: delivery.recipient_user_id,
              recipientEmail: delivery.recipient_email, webOrigin: process.env.SMART_CHURCH_WEB_ORIGIN,
            }) : null;
          if (includesCalendarChange && !calendarChange) {
            await client.query("UPDATE module_notification_email_deliveries SET status='skipped',last_error=NULL,updated_at=now() WHERE notification_id=$1", [delivery.notification_id]);
            await client.query("COMMIT");
            continue;
          }
          const appointmentUrl = meeting?.appointmentUrl ?? calendarChange?.appointmentUrl;
          if (appointmentUrl) actions.push({ label: calendarAppointmentActionLabel[delivery.recipient_language], url: appointmentUrl });
          const assigned = delivery.calendar_created_for_you ? calendarCreatedForYouText[delivery.recipient_language] : undefined;
          const emailContent = renderNotificationEmail(confirmed?.title ?? duty?.title ?? assigned?.title ?? delivery.title,
            confirmed?.body ?? duty?.body ?? assigned?.body ?? delivery.body,
            process.env.SMART_CHURCH_WEB_ORIGIN, delivery.recipient_language, { subjectTemplate: delivery.template_subject, bodyTemplate: delivery.template_body },
            actions, [dutyText, songText].filter(Boolean).join("\n\n"), staffRecipient, calendarChange ?? undefined);
          const recipient = delivery.personal_announcement || delivery.calendar_email_update || delivery.calendar_meeting_request || includesCalendarChange
            ? { recipientEmail: delivery.recipient_email.trim() } : { recipientUserId: delivery.recipient_user_id };
          const sent = await context.email.send({ ...recipient, ...emailContent,
            ...(meeting ? { attachments: [meeting.attachment] } : {}),
          }, delivery.department_id);
          if (confirmed?.responseSlots.length && delivery.confirmed_duty_event_id) {
            await recordConfirmedDutyReminderSent(client, { notificationId: delivery.notification_id, recipientEmail: delivery.current_email,
              providerMessageId: sent.messageId, attempts, departmentId: delivery.department_id, eventId: delivery.confirmed_duty_event_id,
              responseSlots: confirmed.responseSlots });
          } else {
            await client.query("UPDATE module_notification_email_deliveries SET recipient_email=$2,provider_email_id=$3,status='sent',attempt_count=$4,sent_at=now(),last_error=NULL,updated_at=now() WHERE notification_id=$1", [delivery.notification_id, delivery.current_email, sent.messageId, attempts]);
          }
        } catch (error) {
          const message = error instanceof Error ? error.message.slice(0, 500) : "Email delivery failed.";
          await client.query(
            `UPDATE module_notification_email_deliveries
                SET recipient_email=$2,status='failed',attempt_count=$3,
                    next_attempt_at=CASE WHEN $3 < 8 THEN now() + LEAST($3 * 2,60) * interval '1 minute' ELSE NULL END,
                    last_error=$4,updated_at=now()
              WHERE notification_id=$1`,
            [delivery.notification_id, delivery.current_email, attempts, message],
          );
        }
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally { client.release(); }
    }
    await processPendingWebhookEvents(writableIds);
    try {
      await deliverDutyRequestReminders(pool, configuredIds, context.email, context.lockDepartmentForWrite, process.env.SMART_CHURCH_WEB_ORIGIN);
    } catch (error) { app.log.error({ err: error }, "Could not send unanswered duty request reminders."); }
    try {
      await deliverPeerDutyDeclines(pool, configuredIds, context.email, context.lockDepartmentForWrite, process.env.SMART_CHURCH_WEB_ORIGIN);
    } catch (error) { app.log.error({ err: error }, "Could not deliver peer duty emails."); }
    try {
      await deliverOpenDutyDigests(pool, configuredIds, context.email, context.lockDepartmentForWrite, process.env.SMART_CHURCH_WEB_ORIGIN);
    } catch (error) { app.log.error({ err: error }, "Could not deliver weekly open duty emails."); }
  }

  async function processPendingWebhookEvents(writableIds?: string[]) {
    if (!pool || !isDatabaseReady()) return;
    const allowedDepartmentIds = writableIds ?? await writableDepartmentIds();
    if (!allowedDepartmentIds.length) return;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const events = await client.query<StoredResendEvent>(
        `SELECT webhook_event.provider_event_id,webhook_event.event_type,webhook_event.provider_email_id
           FROM module_notification_webhook_events webhook_event
           JOIN module_notification_email_deliveries delivery ON delivery.provider_email_id=webhook_event.provider_email_id
           JOIN module_notifications notification ON notification.id=delivery.notification_id
          WHERE notification.department_id=ANY($1::uuid[]) AND webhook_event.processed_at IS NULL AND webhook_event.received_at >= now() - interval '1 day'
          ORDER BY webhook_event.received_at LIMIT 100 FOR UPDATE OF webhook_event SKIP LOCKED`,
        [allowedDepartmentIds],
      );
      const statusByType: Record<string, "sent" | "delayed" | "delivered" | "bounced" | "complained" | "suppressed" | "failed"> = {
        "email.sent": "sent", "email.delivery_delayed": "delayed", "email.delivered": "delivered",
        "email.bounced": "bounced", "email.complained": "complained", "email.suppressed": "suppressed", "email.failed": "failed",
      };
      for (const event of events.rows) {
        const status = statusByType[event.event_type];
        if (!status) {
          await client.query("UPDATE module_notification_webhook_events SET processed_at=now() WHERE provider_event_id=$1", [event.provider_event_id]);
          continue;
        }
        const updated = await client.query<{ recipient_email: string }>(
          `UPDATE module_notification_email_deliveries
              SET status=CASE
                    WHEN status='complained' THEN status
                    WHEN status IN ('bounced','suppressed') AND $2 NOT IN ('bounced','complained','suppressed') THEN status
                    WHEN status='delivered' AND $2 IN ('sent','delayed','failed') THEN status
                    ELSE $2 END,
                  attempt_count=CASE WHEN $2='failed' THEN 8 ELSE attempt_count END,
                  next_attempt_at=CASE WHEN $2='failed' THEN NULL ELSE next_attempt_at END,
                  last_error=CASE WHEN $2 IN ('bounced','complained','suppressed','failed','delayed') THEN $3 ELSE NULL END,
                  updated_at=now()
            WHERE provider_email_id=$1
            RETURNING recipient_email`,
          [event.provider_email_id, status, null],
        );
        if (!updated.rowCount) continue;
        if (status === "bounced" || status === "complained" || status === "suppressed") {
          await client.query(
            `INSERT INTO module_notification_email_suppressions (email,reason,provider_event_id)
             VALUES (lower(trim($1)),$2,$3)
             ON CONFLICT (email) DO UPDATE SET
               reason=CASE WHEN module_notification_email_suppressions.reason='email.complained' THEN module_notification_email_suppressions.reason ELSE EXCLUDED.reason END,
               provider_event_id=EXCLUDED.provider_event_id`,
            [updated.rows[0].recipient_email, event.event_type, event.provider_event_id],
          );
        }
        await client.query("UPDATE module_notification_webhook_events SET processed_at=now() WHERE provider_event_id=$1", [event.provider_event_id]);
      }
      await client.query("UPDATE module_notification_webhook_events SET processed_at=now() WHERE processed_at IS NULL AND received_at < now() - interval '1 day'");
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  }

  async function runReminderJobs() {
    if (reminderJobRunning || !storageReady) return;
    reminderJobRunning = true;
    try {
      await createUpcomingReminders();
      if (pool && isServerModuleEnabled("church-calendar")) {
        try {
          await deliverCalendarReminders(pool, await writableDepartmentIds(), context.lockDepartmentForWrite);
        } catch (error) { app.log.error({ err: error }, "Could not deliver Calendar reminders."); }
      }
      if (pool && isServerModuleEnabled("church-calendar")) {
        try {
          await queueCalendarEmailUpdates(pool, await writableDepartmentIds(), context.lockDepartmentForWrite);
        } catch (error) { app.log.error({ err: error }, "Could not queue Calendar email updates."); }
      }
      await deliverPendingEmails();
      await processPendingWebhookEvents();
    } finally {
      reminderJobRunning = false;
    }
  }

  app.register(async (routes) => {
    routes.addHook("preParsing", async (request, _reply, payload) => {
      if (request.url.split("?", 1)[0] !== "/api/webhooks/resend") return payload;
      const chunks: Buffer[] = [];
      for await (const chunk of payload) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      const rawBody = Buffer.concat(chunks);
      resendWebhookBodies.set(request, rawBody);
      return Readable.from([rawBody]);
    });
    routes.addHook("onReady", async () => {
      if (!pool || !isDatabaseReady()) return;
      try {
        await pool.query(`
        CREATE TABLE IF NOT EXISTS module_notifications (
          id UUID PRIMARY KEY,
          department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
          recipient_user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          sender_user_id UUID REFERENCES app_users(id) ON DELETE SET NULL,
          kind TEXT NOT NULL CHECK (kind IN ('announcement', 'event_reminder', 'service_request', 'follow_up_assignment', 'follow_up_reminder', 'community_feed', 'report_ready', 'resource_booking', 'resource_booking_request','calendar_appointment_updated','calendar_appointment_created_for_you','calendar_meeting_request','calendar_new_appointments','confirmed_duty_reminder')),
          title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
          body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
          event_id UUID REFERENCES service_events(id) ON DELETE CASCADE,
          related_event_id UUID REFERENCES service_events(id) ON DELETE CASCADE,
          related_contact_id UUID REFERENCES contacts(id) ON DELETE CASCADE,
          in_app_enabled BOOLEAN NOT NULL DEFAULT true,
          email_enabled BOOLEAN NOT NULL DEFAULT true,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          read_at TIMESTAMPTZ,
          UNIQUE (department_id, recipient_user_id, event_id, kind)
        );
        CREATE INDEX IF NOT EXISTS module_notifications_recipient_created_idx
          ON module_notifications (department_id, recipient_user_id, created_at DESC);
        CREATE TABLE IF NOT EXISTS module_notification_preferences (
          department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
          user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          event_reminders_enabled BOOLEAN NOT NULL DEFAULT true,
          service_requests_enabled BOOLEAN NOT NULL DEFAULT true,
          follow_ups_enabled BOOLEAN NOT NULL DEFAULT true,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (department_id, user_id)
        );
        CREATE TABLE IF NOT EXISTS module_notification_email_templates (
          department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
          kind TEXT NOT NULL CHECK (kind IN ('announcement','event_reminder','service_request','follow_up_assignment','follow_up_reminder','community_feed')),
          subject_template TEXT,
          body_template TEXT,
          updated_by UUID REFERENCES app_users(id) ON DELETE SET NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (department_id,kind),
          CHECK (subject_template IS NULL OR char_length(subject_template)<=240),
          CHECK (body_template IS NULL OR char_length(body_template)<=4000)
        );
        ALTER TABLE module_notifications DROP CONSTRAINT IF EXISTS module_notifications_kind_check;
        ALTER TABLE module_notifications ADD COLUMN IF NOT EXISTS related_contact_id UUID REFERENCES contacts(id) ON DELETE CASCADE;
        ALTER TABLE module_notifications ADD COLUMN IF NOT EXISTS related_event_id UUID REFERENCES service_events(id) ON DELETE CASCADE;
        ALTER TABLE module_notifications ADD COLUMN IF NOT EXISTS in_app_enabled BOOLEAN NOT NULL DEFAULT true;
        ALTER TABLE module_notifications ADD COLUMN IF NOT EXISTS email_enabled BOOLEAN NOT NULL DEFAULT true;
        ALTER TABLE module_notifications ADD COLUMN IF NOT EXISTS announcement_batch_id UUID;
        ALTER TABLE module_notifications ADD COLUMN IF NOT EXISTS related_swap_id UUID REFERENCES event_position_swap_requests(id) ON DELETE CASCADE;
        ALTER TABLE module_notifications ADD COLUMN IF NOT EXISTS duty_request_assigned_at TIMESTAMPTZ;
        DO $notification_schema$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint WHERE conrelid='module_notifications'::regclass
              AND conname='module_notifications_duty_request_assignment_shape'
          ) THEN
            ALTER TABLE module_notifications ADD CONSTRAINT module_notifications_duty_request_assignment_shape
              CHECK (duty_request_assigned_at IS NULL OR
                (kind='service_request' AND event_id IS NULL AND related_event_id IS NOT NULL AND related_swap_id IS NULL));
          END IF;
        END
        $notification_schema$;
        CREATE UNIQUE INDEX IF NOT EXISTS module_notifications_duty_request_assignment_unique
          ON module_notifications(department_id,recipient_user_id,related_event_id,duty_request_assigned_at)
          WHERE duty_request_assigned_at IS NOT NULL;
        ALTER TABLE module_notifications ADD COLUMN IF NOT EXISTS resource_request_booking_ids UUID[];
        ALTER TABLE module_notifications ADD COLUMN IF NOT EXISTS staff_email_context JSONB;
        DO $$
        BEGIN
          ALTER TABLE module_notifications ADD CONSTRAINT module_notifications_staff_email_context_check
            CHECK (staff_email_context IS NULL OR
              (kind='announcement' AND NOT in_app_enabled AND jsonb_typeof(staff_email_context)='object'));
        EXCEPTION WHEN duplicate_object THEN NULL;
        END $$;
        CREATE OR REPLACE FUNCTION valid_notification_calendar_change_context(value JSONB)
        RETURNS BOOLEAN LANGUAGE plpgsql IMMUTABLE AS $calendar_change_context$
        DECLARE
          original_start TEXT;
        BEGIN
          IF jsonb_typeof(value) IS DISTINCT FROM 'object' THEN
            RETURN false;
          END IF;
          IF NOT (value ?& ARRAY['appointmentId', 'originalStartAt'])
            OR (value - ARRAY['appointmentId', 'originalStartAt']) <> '{}'::JSONB
            OR jsonb_typeof(value->'appointmentId') <> 'string'
            OR jsonb_typeof(value->'originalStartAt') <> 'string'
            OR length(value->>'appointmentId') <> 36
            OR value->>'appointmentId' !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
          THEN
            RETURN false;
          END IF;
          original_start := value->>'originalStartAt';
          IF length(original_start) <> 19 OR left(original_start, 4) = '0000'
            OR original_start !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}$'
          THEN
            RETURN false;
          END IF;
          RETURN to_char(original_start::TIMESTAMP, 'YYYY-MM-DD"T"HH24:MI:SS') = original_start;
        EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN
          RETURN false;
        END
        $calendar_change_context$;
        DO $notification_calendar_context_schema$
        BEGIN
          ALTER TABLE module_notifications ADD COLUMN IF NOT EXISTS calendar_change_context JSONB;
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint WHERE conrelid='module_notifications'::regclass
              AND conname='module_notifications_calendar_created_for_you_context'
          ) THEN
            ALTER TABLE module_notifications DROP CONSTRAINT IF EXISTS module_notifications_calendar_change_context_shape;
            ALTER TABLE module_notifications ADD CONSTRAINT module_notifications_calendar_change_context_shape
              CHECK (calendar_change_context IS NULL OR
                (kind IN ('calendar_appointment_updated','calendar_appointment_created_for_you')
                 AND valid_notification_calendar_change_context(calendar_change_context)));
            ALTER TABLE module_notifications ADD CONSTRAINT module_notifications_calendar_created_for_you_context
              CHECK (kind<>'calendar_appointment_created_for_you' OR (calendar_change_context IS NOT NULL AND NOT in_app_enabled));
          END IF;
        END
        $notification_calendar_context_schema$;
        ALTER TABLE module_notifications ADD COLUMN IF NOT EXISTS swap_notice_state TEXT CHECK (swap_notice_state IN ('pending','accepted','declined','cancelled'));
        DO $$
        BEGIN
          ALTER TABLE module_notifications ADD CONSTRAINT module_notifications_announcement_batch_fk
            FOREIGN KEY (department_id, announcement_batch_id) REFERENCES module_notification_announcement_batches(department_id,id);
        EXCEPTION WHEN duplicate_object THEN NULL;
        END $$;
        CREATE INDEX IF NOT EXISTS idx_module_notifications_announcement_batch
          ON module_notifications (department_id, announcement_batch_id) WHERE announcement_batch_id IS NOT NULL;
        ALTER TABLE module_notifications ADD CONSTRAINT module_notifications_kind_check CHECK (kind IN ('announcement','event_reminder','service_request','follow_up_assignment','follow_up_reminder','community_feed','report_ready','resource_booking','resource_booking_request','calendar_appointment_updated','calendar_appointment_created_for_you','calendar_meeting_request','calendar_new_appointments','confirmed_duty_reminder'));
        DROP INDEX IF EXISTS module_notifications_follow_up_unique_idx;
        CREATE UNIQUE INDEX IF NOT EXISTS module_notifications_follow_up_unique_idx
          ON module_notifications (department_id,recipient_user_id,kind,related_event_id,related_contact_id)
          WHERE kind IN ('follow_up_assignment','follow_up_reminder') AND related_event_id IS NOT NULL AND related_contact_id IS NOT NULL;
        ALTER TABLE module_notification_preferences ADD COLUMN IF NOT EXISTS service_requests_enabled BOOLEAN NOT NULL DEFAULT true;
        ALTER TABLE module_notification_preferences ADD COLUMN IF NOT EXISTS follow_ups_enabled BOOLEAN NOT NULL DEFAULT true;
        ALTER TABLE module_notification_preferences ADD COLUMN IF NOT EXISTS email_notifications_enabled BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE module_notification_preferences ADD COLUMN IF NOT EXISTS confirmed_duty_reminders_enabled BOOLEAN NOT NULL DEFAULT false;
        CREATE TABLE IF NOT EXISTS module_notification_email_deliveries (
          notification_id UUID PRIMARY KEY REFERENCES module_notifications(id) ON DELETE CASCADE,
          recipient_email TEXT NOT NULL,
          provider_email_id TEXT,
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','delayed','delivered','bounced','complained','suppressed','failed','skipped')),
          attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
          next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          last_error TEXT,
          sent_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        ALTER TABLE module_notification_email_deliveries DROP CONSTRAINT IF EXISTS module_notification_email_deliveries_status_check;
        ALTER TABLE module_notification_email_deliveries ADD CONSTRAINT module_notification_email_deliveries_status_check CHECK (status IN ('pending','sent','delayed','delivered','bounced','complained','suppressed','failed','skipped'));
        CREATE INDEX IF NOT EXISTS module_notification_email_pending_idx
          ON module_notification_email_deliveries (next_attempt_at,created_at)
          WHERE status IN ('pending','failed');
        ALTER TABLE module_notification_email_deliveries ADD COLUMN IF NOT EXISTS provider_email_id TEXT;
        CREATE UNIQUE INDEX IF NOT EXISTS module_notification_email_provider_id_idx
          ON module_notification_email_deliveries (provider_email_id) WHERE provider_email_id IS NOT NULL;
        CREATE TABLE IF NOT EXISTS module_notification_email_suppressions (
          email TEXT PRIMARY KEY,
          reason TEXT NOT NULL,
          provider_event_id TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE TABLE IF NOT EXISTS module_notification_webhook_events (
          provider_event_id TEXT PRIMARY KEY,
          event_type TEXT NOT NULL,
          provider_email_id TEXT NOT NULL,
          received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          processed_at TIMESTAMPTZ
        );
        ALTER TABLE module_notification_webhook_events ADD COLUMN IF NOT EXISTS processed_at TIMESTAMPTZ;
        CREATE OR REPLACE FUNCTION queue_module_notification_email() RETURNS trigger AS $$
        BEGIN
          INSERT INTO module_notification_email_deliveries (notification_id,recipient_email)
          SELECT NEW.id,account.email
            FROM app_users account
            JOIN module_notification_preferences preference ON preference.user_id=account.id AND preference.department_id=NEW.department_id
           WHERE account.id=NEW.recipient_user_id AND account.email IS NOT NULL AND preference.email_notifications_enabled=true AND NEW.email_enabled=true
             AND NOT EXISTS (SELECT 1 FROM module_notification_email_suppressions suppressed WHERE suppressed.email=lower(trim(account.email)))
          ON CONFLICT (notification_id) DO NOTHING;
          RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
        DROP TRIGGER IF EXISTS module_notifications_queue_email ON module_notifications;
        CREATE TRIGGER module_notifications_queue_email AFTER INSERT ON module_notifications
          FOR EACH ROW EXECUTE FUNCTION queue_module_notification_email();
      `);
        await pool.query(`
CREATE TABLE IF NOT EXISTS module_notification_duty_request_settings (
  department_id uuid PRIMARY KEY REFERENCES departments(id) ON DELETE CASCADE,
  delay_hours integer NOT NULL CHECK (delay_hours BETWEEN 1 AND 720)
);

CREATE TABLE IF NOT EXISTS module_notification_duty_request_reminders (
  department_id uuid NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  event_id uuid NOT NULL,
  recipient_user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  assigned_at timestamptz NOT NULL,
  state text NOT NULL CHECK (state IN ('claimed','sent','uncertain')),
  PRIMARY KEY (department_id,event_id,recipient_user_id,assigned_at)
);
        `);
        await pool.query(confirmedDutyReminderSettingsTableSql);
        storageReady = true;
        await runReminderJobs();
        reminderTimer = setInterval(() => { void runReminderJobs().catch((error) => routes.log.error({ err: error }, "Could not process notification jobs.")); }, 60_000);
        reminderTimer.unref?.();
      } catch (error) {
        storageReady = false;
        routes.log.error({ err: error }, "Optional Notifications storage could not be initialized; the rest of Smart-Church will continue.");
      }
    });
    routes.addHook("onClose", async () => { if (reminderTimer) clearInterval(reminderTimer); });

    async function department(request: FastifyRequest, reply: FastifyReply) {
      if (!pool || !isDatabaseReady() || !storageReady) {
        reply.code(503).send({ error: "Notifications are temporarily unavailable because their storage could not be initialized." });
        return null;
      }
      return resolveDepartmentId(request, reply);
    }

    registerHomeWelcome(routes, { getPool: () => pool!, department, validateMutation, lockDepartmentForWrite: context.lockDepartmentForWrite });

    routes.get<{ Querystring: { page?: number } }>("/api/modules/notifications/home-duty-requests", {
      schema: { querystring: { type: "object", additionalProperties: false, properties: {
        page: { type: "integer", minimum: 1, maximum: 1000000 },
      } } },
    }, async (request, reply) => {
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      const user = request.authenticatedUser!;
      const [result, recentResponses] = await Promise.all([
        getHomeDutyRequests(pool!, departmentId, user.id, !user.isServiceUser && !request.headers.authorization, request.query.page),
        user.isServiceUser || request.headers.authorization ? [] : readHomeDutyResponseUndo(pool!, departmentId, user.id),
      ]);
      return reply.header("Cache-Control", "private, no-store").send({ ...result, recentResponses });
    });

    const churchToolsNews = createChurchToolsNews();
    routes.get("/api/modules/notifications/churchtools-news", async (request, reply) => {
      if (!await department(request, reply)) return reply;
      const items = await churchToolsNews();
      if (!items) return reply.code(503).send({ error: "ChurchTools news is temporarily unavailable." });
      return { items };
    });

    registerHomeLayout(routes, { getPool: () => pool!, department, validateMutation, lockDepartmentForWrite: context.lockDepartmentForWrite });
    registerPeerDutyDeclineSettings(routes, { getPool: () => pool!, department, validateMutation, lockDepartmentForWrite: context.lockDepartmentForWrite });

    routes.post("/api/webhooks/resend", async (request, reply) => {
      if (!pool || !isDatabaseReady() || !storageReady) return reply.code(503).send({ error: "Email delivery storage is unavailable." });
      const secret = process.env.SMART_CHURCH_RESEND_WEBHOOK_SECRET?.trim();
      if (!secret) return reply.code(503).send({ error: "Resend webhook verification is not configured." });
      const rawBody = resendWebhookBodies.get(request);
      const id = request.headers["svix-id"];
      const timestamp = request.headers["svix-timestamp"];
      const signature = request.headers["svix-signature"];
      if (!rawBody || typeof id !== "string" || typeof timestamp !== "string" || typeof signature !== "string" || !verifyResendWebhook(rawBody, id, timestamp, signature, secret)) {
        return reply.code(400).send({ error: "Invalid Resend webhook signature." });
      }
      const payload = request.body as ResendWebhookPayload;
      const emailId = payload?.data?.email_id;
      const type = payload?.type;
      const supportedEvents = new Set(["email.sent", "email.delivery_delayed", "email.delivered", "email.bounced", "email.complained", "email.suppressed", "email.failed"]);
      if (typeof type !== "string" || !supportedEvents.has(type) || typeof emailId !== "string" || !emailId) return { received: true, ignored: true };
      const client = await pool.connect();
      let duplicate = false;
      try {
        await client.query("BEGIN");
        const logged = await client.query(
          "INSERT INTO module_notification_webhook_events (provider_event_id,event_type,provider_email_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING provider_event_id",
          [id, type, emailId],
        );
        duplicate = !logged.rowCount;
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally { client.release(); }
      await processPendingWebhookEvents();
      return { received: true, duplicate };
    });

    routes.get("/api/modules/notifications", async (request, reply) => {
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      const result = await pool!.query<NotificationRow>(
        `SELECT notification.id, notification.kind, COALESCE(duty.title,notification.title) AS title,
                COALESCE(duty.body,notification.body) AS body, COALESCE(notification.event_id,notification.related_event_id) AS event_id,
                duty.action_available AS duty_request,duty.duty_numbers,notification.related_contact_id,delivery.status AS email_delivery_status,notification.created_at,notification.read_at
           FROM module_notifications notification
           LEFT JOIN module_notification_email_deliveries delivery ON delivery.notification_id=notification.id
           LEFT JOIN LATERAL (
             SELECT current_duty.* FROM (${currentServiceDutyNoticeSql("notification.department_id", serviceDutyNoticeEventId, "notification.recipient_user_id")}) current_duty
             WHERE ${ordinaryServiceDutyNotice}
           ) duty ON true
          WHERE notification.department_id = $1 AND notification.recipient_user_id = $2 AND notification.in_app_enabled=true
            AND (NOT ${ordinaryServiceDutyNotice} OR (duty.title IS NOT NULL AND ${latestServiceDutyNotice}))
            AND ${activeResourceBookingRequestNotice}
            AND ${activeCalendarMeetingRequestNotice()}
          ORDER BY notification.created_at DESC LIMIT 100`,
        [departmentId, request.authenticatedUser!.id],
      );
      const preferences = await pool!.query(
        `SELECT event_reminders_enabled,service_requests_enabled,follow_ups_enabled,email_notifications_enabled,confirmed_duty_reminders_enabled FROM module_notification_preferences WHERE department_id = $1 AND user_id = $2`,
        [departmentId, request.authenticatedUser!.id],
      );
      const account = await pool!.query<{ email: string | null }>("SELECT email FROM app_users WHERE id=$1", [request.authenticatedUser!.id]);
      const suppression = account.rows[0]?.email ? await pool!.query("SELECT email FROM module_notification_email_suppressions WHERE email=lower(trim($1))", [account.rows[0].email]) : { rowCount: 0 };
      const notifications = result.rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        title: row.title,
        body: row.body,
        ...(row.event_id ? { eventId: row.event_id } : {}),
        ...(row.related_contact_id ? { contactId: row.related_contact_id } : {}),
        ...(row.duty_request ? { dutyRequest: true, dutyNumbers: row.duty_numbers ?? undefined } : {}),
        ...(row.email_delivery_status ? { emailDeliveryStatus: row.email_delivery_status } : {}),
        createdAt: new Date(row.created_at).toISOString(),
        ...(row.read_at ? { readAt: new Date(row.read_at).toISOString() } : {}),
      }));
      return {
        notifications,
        unreadCount: notifications.filter((item) => !item.readAt).length,
        eventRemindersEnabled: preferences.rows[0]?.event_reminders_enabled ?? true,
        confirmedDutyRemindersEnabled: preferences.rows[0]?.confirmed_duty_reminders_enabled ?? false,
        serviceRequestsEnabled: preferences.rows[0]?.service_requests_enabled ?? true,
        followUpsEnabled: preferences.rows[0]?.follow_ups_enabled ?? true,
        emailEnabled: preferences.rows[0]?.email_notifications_enabled ?? false,
        emailAddress: account.rows[0]?.email ?? null,
        emailDeliveryConfigured: await context.email.isConfigured(departmentId),
        emailSuppressed: Boolean(suppression.rowCount),
        canSend: request.activeDepartmentRole === "site_admin",
      };
    });

    routes.get("/api/modules/notifications/confirmed-duty-reminder-settings", async (request, reply) => {
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      if (request.activeDepartmentRole !== "site_admin") return reply.code(403).send({ error: "Only a site administrator can manage confirmed duty reminders." });
      return reply.header("Cache-Control", "private, no-store").send({ leadHours: await readConfirmedDutyReminderLead(pool!, departmentId) });
    });

    routes.put<{ Body: { leadHours: unknown } }>("/api/modules/notifications/confirmed-duty-reminder-settings", {
      schema: {
        body: { type: "object", additionalProperties: false, required: ["leadHours"], properties: { leadHours: {} } },
      },
    }, async (request, reply) => {
      if (!validateMutation(request, reply)) return reply;
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      if (request.activeDepartmentRole !== "site_admin") return reply.code(403).send({ error: "Only a site administrator can manage confirmed duty reminders." });
      const { leadHours } = request.body;
      if (!validConfirmedDutyReminderLead(leadHours)) {
        return reply.code(400).send({ error: "Enter a whole number from 1 to 168 hours." });
      }
      const client = await pool!.connect();
      try {
        await client.query("BEGIN");
        if (!await context.lockDepartmentForWrite(client, departmentId)) {
          await client.query("ROLLBACK");
          return reply.code(423).send({ error: "Confirmed duty reminders are read-only for this location." });
        }
        await lockConfirmedDutyReminderSettings(client, departmentId, true);
        await writeConfirmedDutyReminderLead(client, departmentId, leadHours);
        await client.query("COMMIT");
        return reply.header("Cache-Control", "private, no-store").send({ leadHours });
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally { client.release(); }
    });

    routes.get("/api/modules/notifications/duty-request-reminder-settings", async (request, reply) => {
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      if (request.activeDepartmentRole !== "site_admin") return reply.code(403).send({ error: "Only a site administrator can manage duty request reminders." });
      return reply.header("Cache-Control", "private, no-store").send({ delayHours: await readDutyRequestReminderDelay(pool!, departmentId) });
    });

    routes.put<{ Body: { delayHours: number | null } }>("/api/modules/notifications/duty-request-reminder-settings", {
      schema: {
        body: { type: "object", additionalProperties: false, required: ["delayHours"], properties: {
          delayHours: { type: ["integer", "null"], minimum: 1, maximum: maxDutyRequestReminderHours },
        } },
      },
    }, async (request, reply) => {
      if (!validateMutation(request, reply)) return reply;
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      if (request.activeDepartmentRole !== "site_admin") return reply.code(403).send({ error: "Only a site administrator can manage duty request reminders." });
      const client = await pool!.connect();
      try {
        await client.query("BEGIN");
        if (!await context.lockDepartmentForWrite(client, departmentId)) {
          await client.query("ROLLBACK");
          return reply.code(423).send({ error: "Duty request reminders are read-only for this location." });
        }
        await writeDutyRequestReminderDelay(client, departmentId, request.body.delayHours);
        await client.query("COMMIT");
        return reply.header("Cache-Control", "private, no-store").send({ delayHours: request.body.delayHours });
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally { client.release(); }
    });

    routes.get("/api/modules/notifications/email-templates", async (request, reply) => {
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      if (request.activeDepartmentRole !== "site_admin") return reply.code(403).send({ error: "Only a site administrator can manage notification email templates." });
      const result = await pool!.query<{ kind: typeof configurableEmailKinds[number]; subject_template: string | null; body_template: string | null; updated_at: Date | string | null }>(
        "SELECT kind,subject_template,body_template,updated_at FROM module_notification_email_templates WHERE department_id=$1 ORDER BY kind", [departmentId],
      );
      const byKind = new Map(result.rows.map((row) => [row.kind, row]));
      return { placeholders: [...emailTemplatePlaceholders], templates: configurableEmailKinds.map((kind) => {
        const row = byKind.get(kind);
        return { kind, subjectTemplate: row?.subject_template ?? "", bodyTemplate: row?.body_template ?? "", updatedAt: row?.updated_at ? new Date(row.updated_at).toISOString() : null };
      }) };
    });

    routes.put<{ Params: { kind: typeof configurableEmailKinds[number] }; Body: { subjectTemplate: string; bodyTemplate: string } }>("/api/modules/notifications/email-templates/:kind", {
      schema: {
        params: { type: "object", additionalProperties: false, required: ["kind"], properties: { kind: { type: "string", enum: [...configurableEmailKinds] } } },
        body: { type: "object", additionalProperties: false, required: ["subjectTemplate", "bodyTemplate"], properties: { subjectTemplate: { type: "string", maxLength: 240 }, bodyTemplate: { type: "string", maxLength: 4000 } } },
      },
    }, async (request, reply) => {
      if (!validateMutation(request, reply)) return reply;
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      if (request.activeDepartmentRole !== "site_admin") return reply.code(403).send({ error: "Only a site administrator can manage notification email templates." });
      const rawSubject = request.body.subjectTemplate.trim();
      const rawBody = request.body.bodyTemplate.trim();
      const subject = validateEmailTemplate(rawSubject, 240);
      const body = validateEmailTemplate(rawBody, 4000);
      if ((rawSubject && subject === null) || (rawBody && body === null)) return reply.code(400).send({ error: "Use only the supported placeholders: {title}, {body}, and {open_url}." });
      const result = await pool!.query(
        `INSERT INTO module_notification_email_templates(department_id,kind,subject_template,body_template,updated_by,updated_at)
         VALUES($1,$2,$3,$4,$5,now())
         ON CONFLICT(department_id,kind) DO UPDATE SET subject_template=EXCLUDED.subject_template,body_template=EXCLUDED.body_template,updated_by=EXCLUDED.updated_by,updated_at=now()
         RETURNING kind,subject_template AS "subjectTemplate",body_template AS "bodyTemplate",updated_at AS "updatedAt"`,
        [departmentId, request.params.kind, subject || null, body || null, request.authenticatedUser!.id],
      );
      return result.rows[0];
    });

    routes.post<{ Params: { id: string } }>("/api/modules/notifications/:id/read", {
      schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } },
    }, async (request, reply) => {
      if (!validateMutation(request, reply)) return reply;
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      const result = await pool!.query(
        `UPDATE module_notifications SET read_at = COALESCE(read_at, now())
          WHERE id = $1 AND department_id = $2 AND recipient_user_id = $3 AND in_app_enabled=true RETURNING id`,
        [request.params.id, departmentId, request.authenticatedUser!.id],
      );
      if (!result.rowCount) return reply.code(404).send({ error: "Notification not found." });
      return { read: true };
    });

    routes.post("/api/modules/notifications/read-all", async (request, reply) => {
      if (!validateMutation(request, reply)) return reply;
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      await pool!.query(
        `UPDATE module_notifications SET read_at = now()
          WHERE department_id = $1 AND recipient_user_id = $2 AND in_app_enabled=true AND read_at IS NULL`,
        [departmentId, request.authenticatedUser!.id],
      );
      return { read: true };
    });

    routes.put<{ Body: { eventRemindersEnabled: boolean; serviceRequestsEnabled: boolean; followUpsEnabled: boolean; emailEnabled: boolean; confirmedDutyRemindersEnabled?: boolean } }>("/api/modules/notifications/preferences", {
      schema: { body: { type: "object", additionalProperties: false, required: ["eventRemindersEnabled", "serviceRequestsEnabled", "followUpsEnabled", "emailEnabled"], properties: { eventRemindersEnabled: { type: "boolean" }, confirmedDutyRemindersEnabled: { type: "boolean" }, serviceRequestsEnabled: { type: "boolean" }, followUpsEnabled: { type: "boolean" }, emailEnabled: { type: "boolean" } } } },
    }, async (request, reply) => {
      if (!validateMutation(request, reply)) return reply;
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      if (request.body.emailEnabled && !await context.email.isConfigured(departmentId)) {
        const existing = await pool!.query<{ email_notifications_enabled: boolean }>("SELECT email_notifications_enabled FROM module_notification_preferences WHERE department_id=$1 AND user_id=$2", [departmentId, request.authenticatedUser!.id]);
        if (!existing.rows[0]?.email_notifications_enabled) return reply.code(503).send({ error: "Email delivery is not configured by the Smart-Church administrator." });
      }
      if (request.body.emailEnabled) {
        const account = await pool!.query<{ email: string | null }>("SELECT email FROM app_users WHERE id=$1", [request.authenticatedUser!.id]);
        if (!account.rows[0]?.email) return reply.code(400).send({ error: "Add an email address to your account before enabling email notifications." });
      }
      const { rows: [saved] } = await pool!.query<{ confirmed_duty_reminders_enabled: boolean }>(
        `INSERT INTO module_notification_preferences (department_id,user_id,event_reminders_enabled,service_requests_enabled,follow_ups_enabled,email_notifications_enabled,confirmed_duty_reminders_enabled)
         VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7,false))
         ON CONFLICT (department_id,user_id) DO UPDATE SET event_reminders_enabled=EXCLUDED.event_reminders_enabled,service_requests_enabled=EXCLUDED.service_requests_enabled,
           follow_ups_enabled=EXCLUDED.follow_ups_enabled,email_notifications_enabled=EXCLUDED.email_notifications_enabled,
           confirmed_duty_reminders_enabled=COALESCE($7,module_notification_preferences.confirmed_duty_reminders_enabled),updated_at=now()
         RETURNING confirmed_duty_reminders_enabled`,
        [departmentId, request.authenticatedUser!.id, request.body.eventRemindersEnabled, request.body.serviceRequestsEnabled, request.body.followUpsEnabled,
          request.body.emailEnabled, request.body.confirmedDutyRemindersEnabled ?? null],
      );
      return { eventRemindersEnabled: request.body.eventRemindersEnabled, serviceRequestsEnabled: request.body.serviceRequestsEnabled, followUpsEnabled: request.body.followUpsEnabled,
        emailEnabled: request.body.emailEnabled, confirmedDutyRemindersEnabled: saved.confirmed_duty_reminders_enabled };
    });

    async function resolveAnnouncement(request: FastifyRequest<{ Body: Announcement }>, reply: FastifyReply) {
      if (!validateMutation(request, reply)) return null;
      const departmentId = await department(request, reply);
      if (!departmentId) return null;
      if (request.activeDepartmentRole !== "site_admin") {
        reply.code(403).send({ error: "Only a site administrator can send a location announcement." });
        return null;
      }
      const { audience } = request.body;
      const eventStaff = normalizeStaffEmailScope(request.body.eventStaff);
      if (request.body.eventStaff && (!eventStaff || audience !== "people")) {
        reply.code(400).send({ error: "Choose one to ten distinct events for a staff email." });
        return null;
      }
      if (eventStaff && (request.headers.authorization || request.authenticatedUser?.isServiceUser)) {
        reply.code(403).send({ error: "A site administrator browser session is required for staff email." });
        return null;
      }
      if ((eventStaff?.includeDutyLinks || eventStaff?.includeAgendaLinks || eventStaff?.includeAttachmentLinks) && !eventStaffMailOrigin(process.env.SMART_CHURCH_WEB_ORIGIN)) {
        reply.code(503).send({ error: "Configure the public Smart-Church origin before including event links." });
        return null;
      }
      const title = request.body.title.trim();
      const body = request.body.body.trim();
      if (!title || !body) {
        reply.code(400).send({ error: "Enter a title and message." });
        return null;
      }
      const groupIds = audience === "groups" ? [...new Set(request.body.groupIds.map((id) => id.toLowerCase()))] : [];
      const personIds = audience === "people" ? [...new Set((request.body.personIds ?? []).map((id) => id.toLowerCase()))] : [];
      if (audience === "groups") {
        if (!groupIds.length) {
          reply.code(400).send({ error: "Select at least one group." });
          return null;
        }
        const groups = await pool!.query<{ id: string }>("SELECT id FROM church_groups WHERE department_id=$1 AND id=ANY($2::uuid[])", [departmentId, groupIds]);
        if (groups.rowCount !== groupIds.length) {
          reply.code(400).send({ error: "One or more selected groups are not in this location." });
          return null;
        }
      }
      if (audience === "people") {
        if (!personIds.length) {
          reply.code(400).send({ error: "Select at least one person." });
          return null;
        }
        const people = await pool!.query("SELECT id FROM contacts WHERE department_id=$1 AND id=ANY($2::uuid[]) AND archived_at IS NULL",
          [departmentId, personIds]);
        if (people.rowCount !== personIds.length) {
          reply.code(400).send({ error: "One or more selected people are unavailable in this location." });
          return null;
        }
      }
      return { title, body, audience, departmentId, groupIds, personIds, eventStaff, recipientEvents: request.body.eventStaff?.recipientEvents, previewToken: request.body.eventStaff?.previewToken };
    }

    type ResolvedAnnouncement = NonNullable<Awaited<ReturnType<typeof resolveAnnouncement>>>;
    async function prepareStaffEmail(db: Pick<PoolClient, "query">, announcement: ResolvedAnnouncement, senderId: string, lock = false) {
      const { eventStaff, departmentId, title, body, personIds } = announcement;
      if (!eventStaff) throw new Error("Staff email context is required.");
      const events = await loadEventStaffMail(db, departmentId, eventStaff.eventIds, lock);
      const recipientEvents = staffRecipientEvents(eventStaff.eventIds, personIds, events, announcement.recipientEvents);
      if (!recipientEvents || !pendingDutiesCurrent(eventStaff.pendingDuties, recipientEvents, events)) return null;
      const eligible = await getAnnouncementRecipientIds(db, departmentId, "people", [], personIds);
      const staffNames = eventStaff.format === "rich" ? await loadStaffEmailRecipients(db, departmentId, personIds) : undefined;
      const attachmentEvents = eventStaff.includeAttachmentLinks
        ? await loadStaffAttachmentEvents(db, departmentId, eventStaff.eventIds, eligible.map(recipient => recipient.user_id)) : null;
      const songLists = eventStaff.includeSongList ? await loadStaffSongLists(db, departmentId, eventStaff.eventIds) : undefined;
      const recipients = eligible.flatMap(recipient => {
        const contactId = recipient.contact_id;
        if (!contactId || (staffNames && !staffNames.has(contactId))) return [];
        const eventIds = recipientEvents.get(contactId) ?? [];
        return eventIds.length ? [{
          ...recipient, scope: { ...eventStaff, eventIds,
            ...(eventStaff.pendingDuties ? { pendingDuties: eventStaff.pendingDuties.filter(slot => slot.contactId === contactId) } : {}) },
          ...(staffNames ? { staffName: staffNames.get(contactId) } : {}),
          actions: staffMailActions(events, eventIds, contactId, eventStaff.includeAgendaLinks,
            process.env.SMART_CHURCH_WEB_ORIGIN, departmentId, attachmentEvents?.get(recipient.user_id), recipient.recipient_language, eventStaff.includeDutyLinks, eventStaff.pendingDuties),
          ...(eventStaff.includeDuties ? { dutyText: staffDutyText(events, eventIds, contactId, recipient.recipient_language, eventStaff.pendingDuties) } : {}),
          ...(songLists ? { songSections: staffSongSections(events, eventIds, contactId, recipient.user_id, songLists) } : {}),
        }] : [];
      }).sort((left, right) => left.user_id.localeCompare(right.user_id));
      const fingerprint = canonical([departmentId, senderId, title, body, [...personIds].sort(), eventStaff, recipients]);
      return { recipients, fingerprint };
    }

    routes.get<{ Querystring: { q: string } }>("/api/modules/notifications/announcements/people", {
      schema: { querystring: { type: "object", required: ["q"], additionalProperties: false, properties: {
        q: { type: "string", minLength: 2, maxLength: 80 },
      } } },
    }, async (request, reply) => {
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      if (request.activeDepartmentRole !== "site_admin" || request.headers.authorization) {
        return reply.code(403).send({ error: "A site administrator browser session is required to choose recipients." });
      }
      const search = request.query.q.trim();
      if (search.length < 2) return reply.code(400).send({ error: "Enter at least two characters to search." });
      const { rows } = await pool!.query(
        `SELECT person.id, concat_ws(' ', person.first_name, person.last_name) AS "displayName"
           FROM contacts person WHERE person.department_id=$1 AND person.archived_at IS NULL
            AND strpos(lower(concat_ws(' ', person.first_name, person.last_name)), lower($2)) > 0
            AND EXISTS (SELECT 1 FROM department_memberships admin JOIN app_users account ON account.id=admin.user_id
                         WHERE admin.department_id=person.department_id AND admin.user_id=$3 AND admin.role='site_admin'
                           AND account.is_enabled AND NOT account.is_service_user
                           AND NOT (account.must_change_password AND account.can_change_password))
          ORDER BY lower(person.last_name), lower(person.first_name), person.id LIMIT 31`,
        [departmentId, search, request.authenticatedUser!.id],
      );
      return reply.header("Cache-Control", "private, no-store").send({ people: rows.slice(0, 30), hasMore: rows.length > 30 });
    });

    routes.post<{ Body: Announcement }>("/api/modules/notifications/announcements/preview", { schema: announcementSchema }, async (request, reply) => {
      const announcement = await resolveAnnouncement(request, reply);
      if (!announcement) return reply;
      const { title, body, departmentId, audience, groupIds, personIds } = announcement;
      const [counts, templates, emailConfigured, staff] = await Promise.all([
        getAnnouncementAudienceCounts(pool!, departmentId, audience, groupIds, personIds),
        pool!.query<NotificationEmailTemplate>(
          `SELECT subject_template AS "subjectTemplate", body_template AS "bodyTemplate"
             FROM module_notification_email_templates WHERE department_id=$1 AND kind='announcement'`, [departmentId],
        ),
        context.email.isConfigured(departmentId),
        announcement.eventStaff ? prepareStaffEmail(pool!, announcement, request.authenticatedUser!.id) : null,
      ]);
      if (announcement.eventStaff && !staff) return reply.code(409).send({ error: "The selected events or staff changed. Refresh the event roster and preview again." });
      const requestedSample = request.body.eventStaff?.sampleContactId;
      const sampleRecipient = selectStaffSample(staff?.recipients ?? [], requestedSample);
      if (requestedSample && !sampleRecipient) return reply.code(409).send({ error: "This recipient is unavailable. Preview the staff list again." });
      const staffDeliveries: { contactId: string; eventIds: string[]; eventLinks: ReturnType<typeof staffEventLinkPreview>; agendaLinkCount: number; attachmentLinkCount: number; songListCount: number }[] = [];
      const countsByRecipient = { agendaLinkCount: 0, attachmentLinkCount: 0, songListCount: 0 };
      for (const recipient of staff?.recipients ?? []) {
        const { actions, songSections } = recipient;
        const songCount = songSections?.reduce((sum, section) => sum + section.songs.length, 0) ?? 0;
        countsByRecipient.songListCount = Math.max(countsByRecipient.songListCount, songCount);
        const eventLinks = staffEventLinkPreview(recipient.scope.eventIds, actions, songSections);
        const attachmentLinks = eventLinks.filter(link => link.attachments).length;
        const agendaLinks = eventLinks.filter(link => link.agenda).length;
        if (recipient.contact_id) staffDeliveries.push({ contactId: recipient.contact_id, eventIds: recipient.scope.eventIds,
          eventLinks, agendaLinkCount: agendaLinks,
          attachmentLinkCount: attachmentLinks, songListCount: songCount });
        countsByRecipient.attachmentLinkCount = Math.max(countsByRecipient.attachmentLinkCount, attachmentLinks);
        countsByRecipient.agendaLinkCount = Math.max(countsByRecipient.agendaLinkCount, agendaLinks);
      }
      const language = sampleRecipient?.recipient_language ?? request.authenticatedUser?.language ?? "en";
      const { subject, text, html } = renderNotificationEmail(title, body, process.env.SMART_CHURCH_WEB_ORIGIN,
        language, templates.rows[0], sampleRecipient?.actions, [sampleRecipient?.dutyText, staffSongListText(sampleRecipient?.songSections ?? [], language)].filter(Boolean).join("\n\n"), sampleRecipient?.staffName);
      return reply.header("Cache-Control", "private, no-store").send({
        ...counts, emailConfigured, sampleEmail: { subject, text, ...(sampleRecipient?.staffName ? { html } : {}) },
        ...(staff ? { staffDeliveries, sampleContactId: sampleRecipient?.contact_id, emailEligibleCount: staff.recipients.length, agendaLinkCount: countsByRecipient.agendaLinkCount,
          attachmentLinkCount: countsByRecipient.attachmentLinkCount,
          ...(announcement.eventStaff?.includeSongList ? { songListCount: countsByRecipient.songListCount } : {}),
          previewLifetimeMs, previewToken: createStaffPreviewToken(staff.fingerprint) } : {}),
      });
    });

    routes.get<{ Querystring: { audience?: AnnouncementAudience; disposition?: string; mine?: boolean; q?: string; page?: number } }>("/api/modules/notifications/announcements/history", {
      schema: { querystring: { type: "object", additionalProperties: false, properties: {
        audience: { type: "string", enum: ["location", "groups", "people"] }, page: { type: "integer", minimum: 1, maximum: 2000 },
        disposition: { type: "string", enum: ["failed", "pending", "sent", "delayed", "delivered", "suppressed", "skipped"] },
        q: { type: "string", maxLength: 120 }, mine: { type: "boolean" },
      } } },
    }, async (request, reply) => {
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      if (request.activeDepartmentRole !== "site_admin" || request.headers.authorization) {
        return reply.code(403).send({ error: "A site administrator browser session is required to view announcement history." });
      }
      const page = request.query.page ?? 1;
      const pageSize = 25;
      const disposition = request.query.disposition;
      const statuses = disposition === "failed" ? ["failed", "bounced", "complained"] : disposition ? [disposition] : null;
      const search = request.query.q?.trim() ?? "";
      const { rows } = await pool!.query(
        `WITH history AS (
           SELECT id, department_id, sent_at, sender_name, title, audience, group_names, recipient_count, email_queued_count
             FROM module_notification_announcement_batches batch
            WHERE batch.department_id=$1 AND ($2::text IS NULL OR batch.audience=$2)
              AND (NOT $8::boolean OR batch.sender_user_id=$3)
              AND ($6::text='' OR strpos(lower(batch.title),lower($6))>0 OR strpos(lower(batch.sender_name),lower($6))>0)
              AND ($7::text[] IS NULL OR EXISTS (
                SELECT 1 FROM module_notifications n
                JOIN module_notification_email_deliveries d ON d.notification_id=n.id
                 WHERE n.department_id=batch.department_id AND n.announcement_batch_id=batch.id
                   AND d.status = ANY($7::text[])
              ))
              AND EXISTS (
                SELECT 1 FROM department_memberships member JOIN app_users account ON account.id=member.user_id
                 WHERE member.department_id=batch.department_id AND member.user_id=$3 AND member.role='site_admin'
                   AND account.is_enabled AND NOT account.is_service_user
                   AND NOT (account.must_change_password AND account.can_change_password)
              )
            ORDER BY batch.sent_at DESC, batch.id DESC LIMIT $4 OFFSET $5
         )
         SELECT history.id, history.sent_at AS "sentAt", history.sender_name AS "senderName", history.title,
                history.audience, history.group_names AS "groupNames", history.recipient_count AS "recipientCount",
                history.email_queued_count AS "emailQueuedCount", COALESCE((
                  SELECT jsonb_object_agg(status, amount) FROM (
                    SELECT d.status, count(*)::integer AS amount
                      FROM module_notifications n JOIN module_notification_email_deliveries d ON d.notification_id=n.id
                     WHERE n.department_id=history.department_id AND n.announcement_batch_id=history.id
                     GROUP BY d.status
                  ) totals
                ), '{}'::jsonb) AS "emailStatuses"
           FROM history ORDER BY history.sent_at DESC, history.id DESC`,
        [departmentId, request.query.audience ?? null, request.authenticatedUser!.id, pageSize + 1, (page - 1) * pageSize, search, statuses, request.query.mine === true],
      );
      return reply.header("Cache-Control", "private, no-store").send({ page, hasNext: rows.length > pageSize && page < 2000, batches: rows.slice(0, pageSize) });
    });

    routes.post<{ Body: Announcement }>("/api/modules/notifications/announcements", { schema: announcementSchema }, async (request, reply) => {
      const announcement = await resolveAnnouncement(request, reply);
      if (!announcement) return reply;
      const { title, body, departmentId, audience, groupIds, personIds, eventStaff, previewToken } = announcement;
      const personal = audience === "people";
      if (personal && !await context.email.isConfigured(departmentId)) {
        return reply.code(503).send({ error: "Email delivery is not configured for this location." });
      }
      const client = await pool!.connect();
      const batchId = randomUUID();
      let recipientCount = 0;
      let emailQueuedCount = 0;
      try {
        await client.query("BEGIN");
        if (!await context.lockDepartmentForWrite(client, departmentId)) {
          await client.query("ROLLBACK");
          return reply.code(423).send({ error: "This location is read-only." });
        }
        if (personal) {
          const sender = await client.query(
            `SELECT account.id FROM app_users account JOIN department_memberships membership ON membership.user_id=account.id
              WHERE account.id=$1 AND membership.department_id=$2 AND membership.role='site_admin'
                AND account.is_enabled AND NOT account.is_service_user AND NOT (account.must_change_password AND account.can_change_password)
              FOR SHARE OF account,membership`,
            [request.authenticatedUser!.id, departmentId],
          );
          if (!sender.rowCount || request.headers.authorization) {
            await client.query("ROLLBACK");
            return reply.code(403).send({ error: "A site administrator browser session is required to send this email." });
          }
        }
        const staff = eventStaff ? await prepareStaffEmail(client, announcement, request.authenticatedUser!.id, true) : null;
        if (eventStaff && (!staff || !matchesStaffPreviewToken(previewToken, staff.fingerprint))) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "The staff email preview expired or its recipients or content changed. Preview again before queueing." });
        }
        const previewReceipt = staff && previewToken ? staffPreviewReceipt(previewToken) : null;
        const recipients = staff?.recipients ?? await getAnnouncementRecipientIds(client, departmentId, audience, groupIds, personIds);
        recipientCount = recipients.length;
        if (personal && !recipientCount) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "None of the selected people can currently receive this email." });
        }
        const insertedBatch = await client.query(
          `INSERT INTO module_notification_announcement_batches
             (id, department_id, sender_name, title, audience, group_names, recipient_count, sender_user_id, staff_preview_key)
           VALUES ($1, $2, $3, $4, $5, ARRAY(SELECT name FROM church_groups WHERE department_id=$2 AND id=ANY($6::uuid[]) ORDER BY lower(name), id), $7, $8, $9)
           ON CONFLICT (department_id,staff_preview_key) WHERE staff_preview_key IS NOT NULL DO NOTHING RETURNING id`,
          [batchId, departmentId, request.authenticatedUser!.displayName, title, audience, groupIds, recipientCount, request.authenticatedUser!.id, previewReceipt],
        );
        if (!insertedBatch.rowCount) {
          const { rows: [prior] } = await client.query<{ id: string; recipient_count: number; email_queued_count: number }>(
            "SELECT id,recipient_count,email_queued_count FROM module_notification_announcement_batches WHERE department_id=$1 AND staff_preview_key=$2 AND sender_user_id=$3",
            [departmentId, previewReceipt, request.authenticatedUser!.id],
          );
          await client.query("COMMIT");
          if (!prior) return reply.code(409).send({ error: "This preview was already used. Preview the message again." });
          return reply.code(200).send({ sent: true, recipientCount: prior.recipient_count, emailQueuedCount: prior.email_queued_count, audience, batchId: prior.id });
        }
        await client.query(
          `INSERT INTO module_notifications (id, department_id, recipient_user_id, sender_user_id, kind, title, body,
                    announcement_batch_id, in_app_enabled, related_contact_id, staff_email_context)
           SELECT gen_random_uuid(), $1, recipient, $2, 'announcement', $3, $4, $5
                  , NOT $8::boolean, CASE WHEN $8::boolean THEN person ELSE NULL END, context
             FROM unnest($6::uuid[], $7::uuid[], $9::jsonb[]) AS selected(recipient, person, context)`,
          [departmentId, request.authenticatedUser!.id, title, body, batchId, recipients.map((recipient) => recipient.user_id),
            recipients.map((recipient) => recipient.contact_id), personal,
            staff ? staff.recipients.map(recipient => JSON.stringify(recipient.scope)) : recipients.map(() => null)],
        );
        const { rows: [batch] } = await client.query<{ email_queued_count: number }>(
          `UPDATE module_notification_announcement_batches batch SET email_queued_count = (
             SELECT count(*)::integer FROM module_notifications n
             JOIN module_notification_email_deliveries d ON d.notification_id=n.id
             WHERE n.department_id=batch.department_id AND n.announcement_batch_id=batch.id
           ) WHERE batch.id=$1 AND batch.department_id=$2 RETURNING email_queued_count`,
          [batchId, departmentId],
        );
        emailQueuedCount = batch.email_queued_count;
        if (personal && !emailQueuedCount) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "None of the selected people can currently receive this email." });
        }
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally { client.release(); }
      return reply.code(201).send({ sent: true, recipientCount, emailQueuedCount, audience, batchId });
    });
  });
}
