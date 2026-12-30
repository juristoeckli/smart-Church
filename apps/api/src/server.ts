import { matchesSeriesPreview, seriesStaffingTargets, type SeriesPreview } from "./service-series-staffing.js";
import { archivedResponsiblesSql, confirmedResponsibleChanges } from "./service-responsible-counts.js";
import { serviceEventPastors } from "./service-event-pastors.js";
import { serviceIntervals, serviceRecurrenceDates, seriesDutyRosters, lastDutyDates, validServicePlanDuration, validServicePlanHeading, validServicePlanTiming } from "@smart-church/contracts";
import { Readable } from "node:stream";
import { cleanContactInput, contactInputProperties } from "./contact-input.js";
import { creationConsentProperties, csvCreationConsentProperties, creationConsentRequirements, normalizeCsvCreationConsent, prepareCreationConsent, writeCreationConsent, PrivacyConsentError, type CreationConsentInput } from "./person-creation-consent.js";
import { enqueuePrivacyNotice } from "./modules/email-worker/privacy-notices.js";
import { websiteRedirectRequestPath } from "./modules/website-pages/redirect-path.js";
import { routeWebsiteDomainRequest, serveWebsiteDomainTlsAsk, isWebsiteDomainMarked, websiteDomainRequestHost } from "./modules/website-pages/website-domain-routing.js";
import { readWebsiteDomainBinding } from "./modules/website-pages/website-custom-domain.js";
import { serveWebsiteDomainPage } from "./modules/website-pages/public-page.js";
import { websiteContactFormSubmissionPath } from "./modules/website-pages/contact-submissions.js";
import { websitePageUnlockPath } from "./modules/website-pages/public-page-password.js";
import { websiteNativeContentPath, websiteNativeSlugPath } from "./modules/website-pages/native-content-path.js";
import { registerWebsitePrivateContact, websitePrivateContactPath } from "./website-private-contact.js";
import { resolveWebsitePersonContact } from "./modules/people-records/website-people-public.js";
import { resolvePublicGroupContact } from "./modules/community/public-group-contact.js";
import { isRequiredGroupLeaderError } from "./modules/community/group-type-leadership.js";
import { normalizeEventDescription } from "./service-event-description.js";
import { prepareSignupQuestions, signupQuestionsSchema, type SignupQuestion, type SignupQuestionDraft } from "./modules/community/signup-form.js";
import { isResourceBookingManager } from "./resource-booking-policy.js";
import { servicePlanContactsBelongToLocation, servicePlanPositionsMatch } from "./service-plan-responsibility.js";
import { registerServiceAgendaGroupNotes } from "./service-agenda-group-notes.js";
import { registerEventAgendaStatus } from "./event-agenda-status.js";
import { registerEventAgendaDeleteRoutes } from "./event-agenda-delete.js";
import { registerSharedEventAgenda } from "./event-shared-agenda.js";
import { registerEventSongUsageReviewRoutes } from "./event-song-usage-review.js";
import { registerLiveRunSheetRoutes } from "./event-live-run-sheet.js";
import { findServiceVerificationConflict, registerServiceQualificationVerification } from "./service-qualification-verification.js";
import { registerServiceEventFactsRoutes } from "./service-event-facts.js";
import { normalizedWorshipLabels, validWorshipArrangementDuration, validWorshipArrangementSource, worshipCcliSchema, worshipDurationSchema, worshipLabelsSchema, worshipMeterSchema, worshipTempoSchema } from "./worship-catalog-metadata.js";
import { registerServiceEventFilesRoutes } from "./service-event-files.js";
import { activeChurchToolsAttachmentLinkSql } from "./modules/churchtools-sync/event-attachments.js";
import { churchToolsSavedAttachmentEvents } from "./modules/churchtools-sync/event-attachment-copies.js";
import { identifiableAssignment } from "./modules/churchtools-sync/visible-staffing.js";
import { unresolvedChurchToolsAssigneeLabel, visibleEventAssignment } from "./modules/churchtools-sync/event-assignee.js";
import { preserveUnchangedChurchToolsStaffing } from "./modules/churchtools-sync/event-staffing-repair.js";
import { personalDutyFeedPath, registerPersonalDutyCalendar } from "./personal-duty-calendar.js";
import { registerUpcomingDuties } from "./event-upcoming-duties.js";
import { registerStaffingColumnPreferences } from "./event-staffing-column-preferences.js";
import { registerOpenDutyDigest } from "./open-duty-digest.js";
import { registerWorshipProjectionFileRoutes } from "./worship-projection-files.js";
import { registerWorshipCatalogFileRoutes } from "./worship-catalog-files.js";
import { registerWorshipCommentRoutes } from "./worship-song-comments.js";
import { listWorshipSongs, registerWorshipSongCatalogRoutes } from "./worship-song-catalog.js";
import { registerWorshipSongCategoryRoutes } from "./worship-song-category-routes.js";
import { registerWorshipSongSourceRoutes, setWorshipArrangementManagedSource } from "./worship-song-sources.js";
import { lockWorshipSongCategorySettings, lockWorshipSongForCategoryEdit, setWorshipSongCategories, worshipSongCategoryAccessSql } from "./worship-song-category-access.js";
import { prepareWorshipAgendaWrite, readWorshipAgendaSongAccess, sanitizeWorshipAgendaSongs } from "./worship-agenda-song-access.js";
import { factSelectionProperties, normalizeEventFactSelection, validSelectedFactDefinitions } from "./service-event-fact-selection.js";
import { activeTemplateResponsibleContactIds, normalizeEventTemplateDefaults, serviceEventTemplateDefaultsSchema } from "./service-event-template-defaults.js";
import { appendDutyRequestHistory, normalizeDutyDeclineReason, registerDutyRequestHistoryRoutes } from "./event-staffing-request-history.js";
import { syncEventPositionResponses } from "./event-position-response-sync.js";
import { queueStaffingRoleWatchChanges } from "./event-staffing-role-watch-changes.js";
import { churchToolsWatchSourceRef, readChurchToolsStaffingWatchMappings, type ChurchToolsStaffingWatchPosition } from "./event-churchtools-staffing-watch.js";
import { registerDutyPreferenceRoutes } from "./service-duty-preferences.js";
import { registerEventStaffingSubscriptions } from "./event-staffing-subscriptions.js";
import { readStaffingRoleDescriptions } from "./event-staffing-role-details.js";
import { isClaimableDutyVacancy, registerDutyClaimRoutes, upcomingDutyClaimSql } from "./event-duty-claim.js";
import { readDutyResponseUndo, registerDutyResponseUndo } from "./event-duty-undo.js";
import { registerStaffingSuggestions, staffingLineupHasUnavailableCandidates } from "./event-staffing-suggestions.js";
import { cancelReplacedPositionSwaps, isSourceManagedServicePosition, registerMultiEventStaffing, type StoredServicePosition } from "./event-multi-event-staffing.js";
import { registerStaffingCandidateTagRoutes } from "./event-staffing-candidate-tags.js";
import { registerEventStaffingRoleRoutes, serviceStaffingRolesBelongToDepartment } from "./event-staffing-roles.js";
import { newCatalogStaffingAssignments, readSelfClaimStaffingRoles, registerStaffingRoleCandidateLookup, validateStaffingGroupAssignments } from "./event-staffing-role-group-requirement.js";
import { reviewedStaffingLineup, staffingLineupSlotMatches, type StaffingBulkAssignment } from "./event-staffing-lineup.js";
import { normalizeGuestAssigneeName } from "./event-guest-staffing.js";
import { canSwapDutyPositions, dutySwapPositionPolicySql, dutyTodaySql } from "./duty-swap-policy.js";
import { cancelConflictingDutySwaps } from "./duty-swap-conflicts.js";
import { canViewStaffingPosition, readStaffingCategoryMap, redactStaffingAgenda, registerEventStaffingCategories } from "./event-staffing-categories.js";
import { listAgendaTemplateCalendars, servicePlanTemplateRevisionSql, validTemplateSermonSeries } from "./service-plan-template-metadata.js";
import { registerEventVolunteerAbsenceRoutes } from "./event-volunteer-absences.js";
import { registerRegistrationReceiptRoutes } from "./event-registration-notices.js";
import { registerEventParticipantUpdateRoutes } from "./event-participant-updates.js";
import { registerEventRegistrationQr } from "./event-registration-qr.js";
import { completedCheckInError, writeCoreEventAttendance } from "./event-attendance.js";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import QRCode from "qrcode";
import { beginMfaChallenge, completeMfaChallenge, disableMfa, rotateMfaRecoveryCodes, readMfaStatus, setMfaRequired, resetMfa, verifyMfaForSensitiveAction, purgeExpiredMfaChallenges, type MfaChallengeResult, type MfaFailure, type MfaVerified } from "./auth-mfa.js";
import { createReadStream } from "node:fs";
import { legalDocumentKinds, legalDocumentTextLimit, legalDocumentUrlLimit, maxLegalDocumentRevision, normalizeLegalDocument, readInstallationLegalDocuments, type LegalDocumentKind, type LegalDocumentInput } from "./legal-document-settings.js";
import { readFile, stat, statfs } from "node:fs/promises";
import { reverse } from "node:dns/promises";
import { cpus, freemem, totalmem } from "node:os";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { lockSelectedCancellations, matchesCancellationReview, matchesRegistrationCounts, type CancellationReview, type SelectedCancellationEvent } from "./event-selected-cancellation.js";
import type { PoolClient } from "pg";
import { createHash, createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { wikiAttachmentSignInLocation } from "@smart-church/contracts";
import type { AuthStatus, AuthenticatedUser, Contact, ContactRelationship, CreateAdminAccount, CreateContact, CreateDepartment, CreateServiceEvent, CreateSiteUser, DepartmentProfile, EventRegistration, HttpAccessMode, LocationPermission, LoginCredentials, PublicRegistrationEvent, ServerPermission, ServiceEvent, ServiceEventCheckIn, ServicePlanTemplate, ServicePosition, SiteUser, UpdateDepartmentProfile, UserPhoneNumber, UserRelationshipInput, UserRelationshipKind, VisitorFollowUp, WorshipSong } from "@smart-church/contracts";
import { closeDatabase, departmentId, departmentName, initializeDatabase, installationId, pool } from "./database.js";
import { confidentialityRequired, registerConfidentialityRoutes, sendConfidentialityRequired } from "./confidentiality-declaration.js";
import { registerPrivacyConsentAdminRoutes, readScopedPrivacyConsentMethods } from "./privacy-consent.js";
import { registerPrivacySwitches } from "./privacy-switches.js";
import { registerPrivacyConsentPromptRoutes } from "./privacy-consent-prompt.js";
import { registerSupportAdministrationRoutes } from "./support-administration.js";
import { VideoWorkerSupervisor } from "./modules/video-steffisburg/worker-supervisor.js";
import { getRegisteredServerModuleCatalog, getRegisteredServerModuleIds, getRequiredModuleDependencies, getRequiredServerModuleIds, installSiteWriteFenceTriggers, isServerModuleEnabled, onServerModuleActivationChange, registerServerModules, setServerModuleEnabled } from "./modules/module-sdk.js";
import { registerCoreReplicationAdapter } from "./core-replication.js";
import { recordDutySwapNotice } from "./modules/notifications/duty-swap-notices.js";
import { queuePeerDutyDecline } from "./modules/notifications/peer-duty-decline-email.js";
import { eventStaffMailOrigin } from "./modules/notifications/event-staff-mail.js";
import { RealtimeHub, websocketRequestProtocol } from "./realtime.js";
import { registerMaintenanceSignal } from "./maintenance-signal.js";
import { registerAccountSetupInvitations } from "./account-setup-invitations.js";
import { canReadPrivateContactDetails, hasLocationPermission, readLocationGrant, registerLocationAccessPreview } from "./location-grants.js";
import { followRuntimeLogFile, recentRuntimeLogs, recordRuntimeLog, registerRuntimeWorker, restartRuntimeWorker, runtimeWorkerDiagnostics, type RuntimeLogLevel } from "./runtime-diagnostics.js";
import { queueEventCancellationEmails, sendPublicRegistrationReceipt } from "./event-registration-emails.js";
import { eventRegistrationFields, normalizeEventRegistration, registerOrganizerEventRegistrations, saveEventRegistrationParty,
  type EventRegistrationInput, type RegistrationEvent, type RegistrationReceipt } from "./event-registration-save.js";
import { countRegisteredEventAttendees, lockEventForRegistrationReceipt, promoteAutomaticEventWaitlist, registrationCapacityIncreased, type EventWaitlistMode } from "./event-registration-waitlist.js";
import { publicRegistrationWindow, readPublicRegistrationWindow, registerEventRegistrationWindowRoutes,
  registrationStateSql, registrationTimeZoneJoinSql, registrationTimeZoneSql, type PublicRegistrationWindow } from "./event-registration-window.js";
import { createEmailConnector } from "./modules/email-worker/service.js";
import { allServerPermissions, hasServerPermission as userHasServerPermission, serverPermissionsForUser } from "./server-permissions.js";
import { locationAccessWriteLock, lockLocationAccessAdministrator, readLocationAccessGrants, recordLocationAccessChanges, registerLocationAccessHistory } from "./location-access-audit.js";
import { demoAccountId, demoModeEnabled, demoRoles, initializeDemo, millisecondsUntilDemoReset, resetDemo, type DemoRole } from "./demo-mode.js";

if (process.env.SMART_CHURCH_VIDEO_STEFFISBURG_ENABLED === "0") {
  delete process.env.STREAMING_CONFIG_FILE;
} else if (!process.env.STREAMING_CONFIG_FILE && departmentName.trim().toLowerCase() === "steffisburg") {
  process.env.STREAMING_CONFIG_FILE = resolve(fileURLToPath(new URL("./modules/video-steffisburg/streaming.steffisburg.json", import.meta.url)));
}

const trustedProxyAddresses = process.env.SMART_CHURCH_TRUST_PROXY?.split(",").map((entry) => entry.trim()).filter(Boolean) ?? [];
const directHttpMode = process.env.SMART_CHURCH_DIRECT_HTTP === "1";
const allowHttpFallback = process.env.SMART_CHURCH_ALLOW_HTTP_FALLBACK === "1";
const directHttpPort = Number(process.env.SMART_CHURCH_DIRECT_HTTP_PORT ?? 81);
const caddyHttpPort = Number(process.env.SMART_CHURCH_HTTP_PORT ?? 80);
const directHttpOriginHosts = new Set(process.env.SMART_CHURCH_DIRECT_HTTP_HOSTS?.split(",").map((entry) => entry.trim().toLowerCase()).filter(Boolean) ?? []);
const webRoot = resolve(fileURLToPath(new URL("../web-dist/", import.meta.url)));
const webContentTypes = new Map([
  [".css", "text/css; charset=utf-8"], [".html", "text/html; charset=utf-8"],
  [".ico", "image/x-icon"], [".jpeg", "image/jpeg"], [".jpg", "image/jpeg"],
  [".js", "text/javascript; charset=utf-8"], [".json", "application/json; charset=utf-8"],
  [".png", "image/png"], [".svg", "image/svg+xml"], [".webp", "image/webp"],
  [".woff", "font/woff"], [".woff2", "font/woff2"],
]);
const runtimeLogStream = {
  write(line: string) {
    process.stdout.write(line);
    try {
      const entry = JSON.parse(line) as { level?: number; time?: number; msg?: unknown; module?: unknown };
      const levels: Record<number, RuntimeLogLevel> = { 10: "trace", 20: "debug", 30: "info", 40: "warn", 50: "error", 60: "fatal" };
      const source = typeof entry.module === "string" ? `api/${entry.module}` : "api";
      if (typeof entry.msg === "string") recordRuntimeLog(source, levels[entry.level ?? 30] ?? "info", entry.msg, entry.time ?? Date.now());
    } catch { /* Keep normal stdout logs even if a future logger format changes. */ }
  },
};
const app = Fastify({
  logger: {
    redact: ["req.headers.cookie", "req.headers.authorization", "req.body.password", "req.body.code", "req.body.token", "req.body.setupCode", "req.body.loginToken", "req.body.apiKey", "req.body.receiptToken", "req.body.declineReason", "req.body.confirmationComment"],
    stream: runtimeLogStream,
  },
  bodyLimit: 3 * 1024 * 1024,
  disableRequestLogging: true,
  trustProxy: trustedProxyAddresses.length ? trustedProxyAddresses : false,
});
let databaseReady = false;
const emailConnector = createEmailConnector(pool ?? null, () => databaseReady);
let firstRunSetupCode: string | null = null;
let httpAccessMode: HttpAccessMode = "none";
const sessionCookieName = "smart_church_session";
function configuredHttpsOrigin() {
  try {
    const origin = new URL(process.env.SMART_CHURCH_WEB_ORIGIN ?? "");
    return origin.protocol === "https:" ? origin.origin : null;
  } catch {
    return null;
  }
}
function sessionCookieNameFor(request: FastifyRequest) {
  return allowHttpFallback && request.protocol === "http" ? `${sessionCookieName}_http` : sessionCookieName;
}
const sessionLifetimeSeconds = 24 * 60 * 60;
const failedLogins = new Map<string, { count: number; resetAt: number }>();
const maxFailedLoginBuckets = 10_000;
const demoLoginAttempts = new Map<string, { count: number; resetAt: number }>();
let videoWorker: VideoWorkerSupervisor | null = null;
let removeVideoActivationListener: (() => void) | null = null;

declare module "fastify" {
  interface FastifyContextConfig {
    realtimeBroadcast?: false;
  }
  interface FastifyRequest {
    authenticatedUser: AuthenticatedUser | null;
    activeDepartmentRole: "site_admin" | "member" | null;
    activeDepartmentPermissions: LocationPermission[] | null;
    activeDepartmentModulePermissions: Record<string, string[]> | null;
  }
}

app.decorateRequest("authenticatedUser", null);
app.decorateRequest("activeDepartmentRole", null);
app.decorateRequest("activeDepartmentPermissions", null);
app.decorateRequest("activeDepartmentModulePermissions", null);

function cookieValue(cookieHeader: string | undefined, name: string) {
  return cookieHeader?.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1);
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function hashPassword(password: string) {
  const salt = randomBytes(16);
  const derived = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${derived.toString("hex")}`;
}

function validBirthday(value: string | undefined) {
  if (!value) return true;
  const match = /^(\d{2}):(\d{2}):(\d{4})$/.exec(value);
  if (!match) return false;
  const [, dayText, monthText, yearText] = match;
  const day = Number(dayText);
  const month = Number(monthText);
  const year = Number(yearText);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function birthdayToIso(value: string | undefined) {
  if (!value) return null;
  const [day, month, year] = value.split(":");
  return `${year}-${month}-${day}`;
}

const dummyPasswordHash = hashPassword(randomBytes(32).toString("hex"));

function verifyPassword(password: string, encoded: string) {
  const [algorithm, saltHex, hashHex] = encoded.split("$");
  if (algorithm !== "scrypt" || !saltHex || !hashHex || !/^[\da-f]+$/i.test(saltHex) || !/^[\da-f]+$/i.test(hashHex)) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = scryptSync(password, Buffer.from(saltHex, "hex"), expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function setSessionCookie(reply: { header: (name: string, value: string) => unknown }, token: string, secure: boolean, name: string) {
  const secureAttribute = secure ? "; Secure" : "";
  reply.header("Set-Cookie", `${name}=${token}; HttpOnly; Path=/; SameSite=Strict; Max-Age=${sessionLifetimeSeconds}${secureAttribute}`);
}

function clearSessionCookie(reply: { header: (name: string, value: string) => unknown }, secure: boolean, name: string) {
  const secureAttribute = secure ? "; Secure" : "";
  reply.header("Set-Cookie", `${name}=; HttpOnly; Path=/; SameSite=Strict; Max-Age=0${secureAttribute}`);
}

type SessionUser = AuthenticatedUser & { mfaRevision: number; mfaVerified: boolean };
type SupportAccessRow = { support_managed: boolean; support_access_deadline: Date | null; support_access_remaining_ms: number | null };
function supportAccessColumns(alias: "u" | "app_users") {
  return `${alias}.support_managed, account_support_access_deadline(${alias}.id) AS support_access_deadline,
    CASE WHEN ${alias}.support_managed THEN GREATEST(0,EXTRACT(EPOCH FROM (account_support_access_deadline(${alias}.id)-clock_timestamp()))*1000)::double precision END AS support_access_remaining_ms`;
}
function supportAccessFields(row: SupportAccessRow) {
  if (!row.support_managed) return {};
  if (!row.support_access_deadline || !row.support_access_remaining_ms || row.support_access_remaining_ms<=0) return null;
  return { supportAccessExpiresAt:row.support_access_deadline.toISOString(),supportAccessRemainingMs:row.support_access_remaining_ms };
}

type MfaPolicyRow = { mfa_required: boolean; mfa_group_required: boolean; mfa_person_required: boolean; mfa_enabled: boolean };
function mfaPolicyColumns(alias: "u" | "app_users") {
  return `${alias}.mfa_required, account_group_mfa_required(${alias}.id) AS mfa_group_required, account_person_mfa_required(${alias}.id) AS mfa_person_required, ${alias}.mfa_secret IS NOT NULL AS mfa_enabled`;
}
function mfaRequirementSql(alias: "u" | "app_users") {
  return `(${alias}.mfa_required OR account_group_mfa_required(${alias}.id) OR account_person_mfa_required(${alias}.id))`;
}
function mfaPolicyFields(row: MfaPolicyRow) {
  return { mfaEnabled: row.mfa_enabled, mfaRequired: row.mfa_required || row.mfa_group_required || row.mfa_person_required,
    mfaDirectRequired: row.mfa_required, mfaGroupRequired: row.mfa_group_required, mfaPersonRequired: row.mfa_person_required };
}

async function currentUser(token: string | undefined): Promise<SessionUser | null> {
  if (!pool || !token || !/^[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
  const result = await pool.query(
    `WITH active_account AS (
       UPDATE app_users u SET last_active_at = now()
         FROM auth_sessions s
        WHERE s.token_hash = $1 AND s.expires_at > now() AND u.id = s.user_id
          AND u.is_enabled AND NOT u.is_service_user AND s.mfa_revision = u.mfa_revision
          AND account_support_access_allowed(u.id)
          AND ((s.mfa_verified AND u.mfa_secret IS NOT NULL) OR (NOT ${mfaRequirementSql("u")} AND u.mfa_secret IS NULL))
        RETURNING u.id, u.email, u.username, u.display_name, u.role, u.server_permissions, u.must_change_password, u.can_change_password, u.date_time_format, u.language, u.language_is_custom, u.menu_preferences, ${mfaPolicyColumns("u")}, s.mfa_revision, s.mfa_verified, account_confidentiality_required(u.id) AS confidentiality_required, ${supportAccessColumns("u")}, s.id AS session_id
     ), touched_session AS (
       UPDATE auth_sessions s SET last_seen_at=now()
         FROM active_account u
        WHERE s.id=u.session_id AND s.expires_at>now()
        RETURNING s.id
     )
     SELECT u.* FROM active_account u JOIN touched_session s ON s.id=u.session_id`,
    [hashToken(token)],
  );
  const row = result.rows[0];
  const support = row ? supportAccessFields(row) : null;
  return row && support ? { ...support, id: row.id, ...(row.email ? { email: row.email } : {}), username: row.username, displayName: row.display_name, role: row.role, mustChangePassword: row.must_change_password && row.can_change_password, canChangePassword: row.can_change_password, dateTimeFormat: row.date_time_format, language: row.language, languageIsCustom: row.language_is_custom, menuPreferences: row.menu_preferences, serverPermissions: serverPermissionsForUser(row.role, row.server_permissions), ...mfaPolicyFields(row), mfaRevision: row.mfa_revision, mfaVerified: row.mfa_verified, confidentialityRequired: row.confidentiality_required } : null;
}

function newApiKey() {
  return `sc_${randomBytes(32).toString("base64url")}`;
}

async function currentApiKeyUser(token: string | undefined, requestPath: string): Promise<AuthenticatedUser | null> {
  if (!pool || !token || !/^sc_[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
  const result = await pool.query(
    `SELECT id, email, username, display_name, role, server_permissions, must_change_password,
            date_time_format, language, language_is_custom, is_service_user, is_enabled, ${mfaPolicyColumns("app_users")},
            EXISTS(SELECT 1 FROM signage_displays WHERE service_user_id=app_users.id) AS signage_display_account
       FROM app_users WHERE api_key_hash = $1`,
    [hashToken(token)],
  );
  const row = result.rows[0];
  if (row?.signage_display_account && !/^\/api\/signage\/device\//.test(requestPath)) return null;
  if (!row || !row.is_enabled || (!row.is_service_user && row.role !== "server_admin" && !(row.server_permissions ?? []).includes("server_api"))) return null;
  if (!row.is_service_user && (row.must_change_password || (mfaPolicyFields(row).mfaRequired && !row.mfa_enabled))) return null;
  const active = await pool.query<SupportAccessRow & { confidentiality_required: boolean }>(
    `UPDATE app_users SET last_active_at=now() WHERE id=$1 AND api_key_hash=$2 AND is_enabled AND account_support_access_allowed(id) AND (is_service_user OR (NOT must_change_password AND (NOT ${mfaRequirementSql("app_users")} OR mfa_secret IS NOT NULL))) RETURNING account_confidentiality_required(id) AS confidentiality_required, ${supportAccessColumns("app_users")}`,
    [row.id, hashToken(token)],
  );
  if (!active.rowCount || !active.rows[0]) return null;
  const support = supportAccessFields(active.rows[0]);
  if (!support) return null;
  return {
    ...support,
    id: row.id,
    ...(row.email ? { email: row.email } : {}),
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    mustChangePassword: row.must_change_password,
    dateTimeFormat: row.date_time_format,
    language: row.language,
    languageIsCustom: row.language_is_custom,
    serverPermissions: serverPermissionsForUser(row.role, row.server_permissions),
    isServiceUser: row.is_service_user,
    confidentialityRequired: active.rows[0]?.confidentiality_required ?? false,
  };
}

async function authenticateModuleRequest(request: FastifyRequest, reply: FastifyReply) {
  if (request.authenticatedUser) {
    if (request.authenticatedUser.confidentialityRequired) { sendConfidentialityRequired(reply); return false; }
    return true;
  }
  const authorization = request.headers.authorization;
  const token = typeof authorization === "string" && authorization.startsWith("Bearer ") ? authorization.slice(7) : undefined;
  const user = token?.startsWith("sc_")
    ? await currentApiKeyUser(token, request.url)
    : await currentUser(cookieValue(request.headers.cookie, sessionCookieNameFor(request)));
  if (!user) { reply.code(401).send({ error: "Sign in to continue." }); return false; }
  if (user.mustChangePassword && !user.isServiceUser) { reply.code(403).send({ error: "Change your password before continuing." }); return false; }
  if (user.confidentialityRequired) { sendConfidentialityRequired(reply); return false; }
  request.authenticatedUser = user;
  return true;
}

/** Recheck a sensitive module mutation under the same account/session locks
 * used by policy invalidation, including the actor's current location grant. */
async function validateAccountSecuritySession(request: FastifyRequest, client: PoolClient, departmentId: string, permission: LocationPermission): Promise<boolean> {
  const actor = request.authenticatedUser;
  const token = cookieValue(request.headers.cookie, sessionCookieNameFor(request));
  if (request.headers.authorization || !actor || !token || !/^[A-Za-z0-9_-]{40,60}$/.test(token)) return false;
  const account = await client.query(
    `SELECT id FROM app_users WHERE id=$1 AND is_enabled AND NOT is_service_user AND NOT is_demo_account
       AND NOT (must_change_password AND can_change_password)
       AND (role='server_admin' OR COALESCE('server_manage'=ANY(server_permissions),false)) FOR SHARE`,
    [actor.id],
  );
  if (!account.rowCount) return false;
  const { rows: [grant] } = await client.query<{ role: "site_admin" | "member"; permissions: LocationPermission[] | null }>(
    "SELECT role,permissions FROM department_memberships WHERE department_id=$1 AND user_id=$2 FOR SHARE", [departmentId, actor.id],
  );
  if (!grant || !hasLocationPermission(grant.role, grant.permissions, permission)) return false;
  const session = await client.query(
    `SELECT s.id FROM auth_sessions s JOIN app_users u ON u.id=s.user_id
       WHERE u.id=$1 AND s.token_hash=$2 AND s.expires_at>clock_timestamp() AND s.mfa_revision=u.mfa_revision AND account_support_access_allowed(u.id)
         AND NOT account_confidentiality_required(u.id)
         AND ((s.mfa_verified AND u.mfa_secret IS NOT NULL) OR (NOT ${mfaRequirementSql("u")} AND u.mfa_secret IS NULL))
       FOR SHARE OF s`,
    [actor.id, hashToken(token)],
  );
  return Boolean(session.rowCount);
}

function setupCodeMatches(candidate: string) {
  if (!firstRunSetupCode) return false;
  const expected = Buffer.from(firstRunSetupCode);
  const actual = Buffer.from(candidate);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

async function isDepartmentWritable(selectedDepartmentId: string) {
  if (!pool || !databaseReady) return false;
  try {
    const table = await pool.query<{ table_name: string | null }>("SELECT to_regclass('public.sync_site_redundancy')::text AS table_name");
    if (!table.rows[0]?.table_name) return true;
    const state = await pool.query<{ role: string }>("SELECT role FROM sync_site_redundancy WHERE department_id=$1", [selectedDepartmentId]);
    return state.rows[0]?.role === "primary";
  } catch (error) {
    app.log.error({ err: error, departmentId: selectedDepartmentId }, "Could not check the site's write-fence state.");
    return false;
  }
}

async function lockDepartmentForWrite(client: PoolClient, selectedDepartmentId: string) {
  const table = await client.query<{ table_name: string | null }>("SELECT to_regclass('public.sync_site_redundancy')::text AS table_name");
  if (!table.rows[0]?.table_name) return true;
  const state = await client.query<{ role: string }>("SELECT role FROM sync_site_redundancy WHERE department_id=$1 FOR SHARE", [selectedDepartmentId]);
  return state.rows[0]?.role === "primary";
}

function isRedundancyTransitionMutation(request: FastifyRequest) {
  if (request.method.toUpperCase() !== "POST") return false;
  const path = request.url.split("?", 1)[0];
  return path === "/api/modules/sync/federation/redundancy/standby"
    || path === "/api/modules/sync/federation/redundancy/promote"
    || path === "/api/modules/sync/federation/redundancy/fence";
}

async function activeDepartmentId(request: FastifyRequest, reply: FastifyReply, requireSiteAdmin = false, allowQueryLocation = false, requiredPermission?: LocationPermission) {
  if (!pool) return null;
  const header = request.headers["x-department-id"];
  const queryLocation = allowQueryLocation && request.query && typeof request.query === "object"
    ? (request.query as { departmentId?: unknown }).departmentId
    : undefined;
  const selectedId = typeof header === "string" ? header : typeof queryLocation === "string" ? queryLocation : departmentId;
  if (!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(selectedId)) {
    reply.code(400).send({ error: "Choose a valid location." });
    return null;
  }
  if (new Set(["POST", "PUT", "PATCH", "DELETE"]).has(request.method.toUpperCase()) && !isRedundancyTransitionMutation(request) && !await isDepartmentWritable(selectedId)) {
    reply.code(423).send({ error: "This location is read-only while it is a redundancy standby or fenced site." });
    return null;
  }
  const grant = await readLocationGrant(pool, selectedId, request.authenticatedUser?.id);
  if (!grant) {
    reply.code(403).send({ error: "You do not have access to this location." });
    return null;
  }
  request.activeDepartmentRole = grant.role;
  request.activeDepartmentPermissions = grant.permissions ?? [];
  request.activeDepartmentModulePermissions = grant.module_permissions ?? {};
  if (requireSiteAdmin && request.activeDepartmentRole !== "site_admin") {
    reply.code(403).send({ error: "Site administrator access is required for this action." });
    return null;
  }
  if (requiredPermission && !hasLocationPermission(grant.role, grant.permissions, requiredPermission)) {
    reply.code(403).send({ error: "You do not have permission to manage this area." });
    return null;
  }
  return selectedId;
}

function requireServerAdmin(request: FastifyRequest, reply: FastifyReply) {
  if (request.authenticatedUser?.role === "server_admin") return true;
  reply.code(403).send({ error: "Server administrator access is required." });
  return false;
}

function hasServerPermission(request: FastifyRequest, permission: ServerPermission) {
  return userHasServerPermission(request.authenticatedUser?.role, request.authenticatedUser?.serverPermissions, permission);
}

function requireServerPermission(request: FastifyRequest, reply: FastifyReply, permission: ServerPermission) {
  if (hasServerPermission(request, permission)) return true;
  reply.code(403).send({ error: `Server ${permission.replace("server_", "")} access is required.` });
  return false;
}

async function createSession(userId: string, request: FastifyRequest, reply: { header: (name: string, value: string) => unknown }, secure: boolean, verifiedPasswordHash?: string, mfaRevision = 0, mfaVerified = false, supportGeneration:string|null = null) {
  const token = randomBytes(32).toString("base64url");
  const sessionId = randomUUID();
  const userAgent = typeof request.headers["user-agent"] === "string" ? request.headers["user-agent"].slice(0, 512) : "Unknown browser";
  const clientIp = typeof request.ip === "string" && request.ip.length <= 64 ? request.ip : null;
  const client = await pool!.connect();
  let support: ReturnType<typeof supportAccessFields> = null;
  try {
    await client.query("BEGIN");
    // Grant changes lock this account and revoke its old credentials. A
    // verified password/factor from a different grant must not mint a session.
    await client.query("SELECT id FROM app_users WHERE id=$1 FOR UPDATE",[userId]);
    const created = await client.query<SupportAccessRow>(
      `WITH eligible_user AS (
         UPDATE app_users SET last_active_at = now()
         WHERE id = $2 AND is_enabled AND NOT is_service_user AND ($7::text IS NULL OR password_hash = $7)
           AND account_support_access_allowed(id) AND account_support_access_generation(id) IS NOT DISTINCT FROM $10::text
           AND mfa_revision = $8 AND (($9::boolean AND mfa_secret IS NOT NULL) OR (NOT ${mfaRequirementSql("app_users")} AND mfa_secret IS NULL))
         RETURNING id,support_managed,account_support_access_deadline(id) AS support_access_deadline
       ), inserted AS (
         INSERT INTO auth_sessions (id, user_id, token_hash, expires_at, user_agent, last_seen_at, client_ip, mfa_revision, mfa_verified)
         SELECT $1,id,$3,LEAST(now()+($4*interval '1 second'),COALESCE(support_access_deadline,'infinity'::timestamptz)),$5,now(),$6,$8,$9
         FROM eligible_user WHERE NOT support_managed OR support_access_deadline>clock_timestamp()
         RETURNING user_id
       )
       SELECT e.support_managed,e.support_access_deadline,
         CASE WHEN e.support_managed THEN GREATEST(0,EXTRACT(EPOCH FROM (e.support_access_deadline-clock_timestamp()))*1000)::double precision END AS support_access_remaining_ms
       FROM eligible_user e JOIN inserted i ON i.user_id=e.id`,
      [sessionId,userId,hashToken(token),sessionLifetimeSeconds,userAgent,clientIp,verifiedPasswordHash??null,mfaRevision,mfaVerified,supportGeneration],
    );
    support = created.rows[0] ? supportAccessFields(created.rows[0]) : null;
    if (!support) { await client.query("ROLLBACK"); return false; }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(()=>undefined);
    throw error;
  } finally { client.release(); }
  if (clientIp) refreshSessionDnsName(sessionId,clientIp);
  setSessionCookie(reply,token,secure,sessionCookieNameFor(request));
  return { csrfToken:moduleCsrfToken(token),...support };
}

const pendingSessionDnsLookups = new Set<string>();
function refreshSessionDnsName(sessionId: string, clientIp: string) {
  if (pendingSessionDnsLookups.has(sessionId)) return;
  pendingSessionDnsLookups.add(sessionId);
  void reverse(clientIp)
    .then(async (hostnames) => {
      const hostname = hostnames.find((value) => value.trim().length > 0)?.trim().replace(/\.$/, "").slice(0, 253);
      if (hostname) await pool?.query("UPDATE auth_sessions SET dns_name = $2 WHERE id = $1 AND client_ip = $3 AND dns_name IS NULL", [sessionId, hostname, clientIp]);
    })
    .catch(() => undefined)
    .finally(() => pendingSessionDnsLookups.delete(sessionId));
}

function moduleCsrfToken(sessionToken: string) {
  return createHmac("sha256", sessionToken).update("smart-church-module-csrf").digest("base64url");
}

function moduleMutationError(request: FastifyRequest) {
  const sessionToken = cookieValue(request.headers.cookie, sessionCookieNameFor(request));
  const csrfHeader = request.headers["x-csrf-token"];
  const originHeader = request.headers.origin;
  if (!sessionToken || !csrfHeader || !originHeader || Array.isArray(csrfHeader)) {
    return "The module request could not be verified. Refresh the page and try again.";
  }
  let origin: URL;
  let requestHost: URL;
  try {
    origin = new URL(originHeader);
    requestHost = new URL(`http://${request.headers.host}`);
  } catch {
    return "The module request origin is not valid.";
  }
  const localDevPort = Number(origin.port);
  const loopbackHosts = new Set(["localhost", "127.0.0.1", "::1"]);
  const normalizeHost = (hostname: string) => hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const originHost = normalizeHost(origin.hostname);
  const apiHost = normalizeHost(requestHost.hostname);
  const sameLocalMachine = originHost === apiHost || (loopbackHosts.has(originHost) && loopbackHosts.has(apiHost));
  const allowedOrigin = isAllowedWebOrigin(request, origin.origin)
    || (process.env.NODE_ENV !== "production" && !process.env.SMART_CHURCH_WEB_ORIGIN &&
      sameLocalMachine && origin.protocol === "http:" &&
      (origin.port === requestHost.port || (localDevPort >= 5173 && localDevPort <= 5199)));
  if (!allowedOrigin || request.headers["sec-fetch-site"] === "cross-site") {
    return "The module request origin is not allowed. Open Smart-Church from its configured web address.";
  }
  const expected = Buffer.from(moduleCsrfToken(sessionToken));
  const actual = Buffer.from(csrfHeader);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return "The module session token is out of date. Refresh the page and try again.";
  }
  return null;
}

function validModuleMutation(request: FastifyRequest, reply: FastifyReply) {
  const error = moduleMutationError(request);
  if (!error) return true;
  reply.code(403).send({ error });
  return false;
}

function isAllowedWebOrigin(request: FastifyRequest, origin: string) {
  const expectedOrigin = process.env.SMART_CHURCH_WEB_ORIGIN;
  if (!expectedOrigin) return false;
  if (process.env.NODE_ENV !== "production" && origin === expectedOrigin) return true;
  if (directHttpMode || request.protocol === "https") return origin === expectedOrigin;
  if (!allowHttpFallback || request.protocol !== "http") return false;
  try {
    const httpsOrigin = new URL(expectedOrigin);
    const requestOrigin = new URL(origin);
    const allowedHttpPorts = new Set([String(caddyHttpPort), String(directHttpPort)]);
    if (requestOrigin.protocol !== "http:") return false;
    const isConfiguredHostname = requestOrigin.hostname === httpsOrigin.hostname &&
      ((requestOrigin.port === "" && caddyHttpPort === 80) || allowedHttpPorts.has(requestOrigin.port));
    const isDirectHttpAlias = directHttpOriginHosts.has(requestOrigin.hostname) && requestOrigin.port === String(directHttpPort);
    return isConfiguredHostname || isDirectHttpAlias;
  } catch {
    return false;
  }
}

const realtime = new RealtimeHub(
  app.server,
  async (request) => {
    const protocol = websocketRequestProtocol(request);
    if (isWebsiteDomainMarked(request.headers)) return null;
    const host = websiteDomainRequestHost(request.headers.host, protocol);
    if (host && pool && databaseReady && isServerModuleEnabled("website-pages")) {
      if (await readWebsiteDomainBinding(pool, host).catch(() => null)) return null;
    }
    const cookieName = allowHttpFallback && protocol === "http" ? `${sessionCookieName}_http` : sessionCookieName;
    const token = cookieValue(request.headers.cookie, cookieName);
    const started=performance.now();
    const user = await currentUser(token);
    if (!user || user.mustChangePassword || user.confidentialityRequired || !token) return null;
    const accessDeadline = user.supportAccessRemainingMs===undefined ? undefined : started+user.supportAccessRemainingMs;
    if (accessDeadline!==undefined && accessDeadline<=performance.now()) return null;
    return {id:user.id,role:user.role,sessionHash:hashToken(token),accessDeadline};
  },
  async (identity, selectedDepartmentId) => {
    if (!pool || !databaseReady) return false;
    if (!identity.sessionHash) return false;
    const result = await pool.query(
      `SELECT 1 FROM department_memberships membership
       JOIN app_users u ON u.id=membership.user_id
       JOIN auth_sessions s ON s.user_id=u.id
       WHERE membership.department_id=$1 AND u.id=$2 AND s.token_hash=$3 AND s.expires_at>now()
         AND u.is_enabled AND NOT u.is_service_user AND NOT (u.must_change_password AND u.can_change_password)
         AND NOT account_confidentiality_required(u.id) AND account_support_access_allowed(u.id)
         AND s.mfa_revision=u.mfa_revision AND ((s.mfa_verified AND u.mfa_secret IS NOT NULL) OR (NOT ${mfaRequirementSql("u")} AND u.mfa_secret IS NULL))`,
      [selectedDepartmentId, identity.id, identity.sessionHash],
    );
    return (result.rowCount ?? 0) > 0;
  },
  (request, origin) => Boolean(origin && isAllowedWebOrigin({ protocol: websocketRequestProtocol(request) } as FastifyRequest, origin)),
  { revalidate: true },
);

registerMaintenanceSignal(app, () => realtime.publishAll("system:maintenance", { phase: "starting" }));

app.addHook("onRequest", async (request, reply) => {
  const domainContext = { pool: pool ?? null, ready: () => databaseReady && isServerModuleEnabled("website-pages") };
  if (await serveWebsiteDomainTlsAsk(request, reply, domainContext, trustedProxyAddresses)) return;
  const domainDispatch = await routeWebsiteDomainRequest(request, reply, domainContext);
  if (domainDispatch.kind === "handled") return;
  if (domainDispatch.kind === "page") return serveWebsiteDomainPage(request, reply, {
    pool: pool ?? null, isDatabaseReady: () => databaseReady, lockDepartmentForWrite,
    activation: { isEnabled: () => isServerModuleEnabled("website-pages"), onChange: listener => onServerModuleActivationChange("website-pages", listener) },
  }, domainDispatch.path);
  const federationRequest = request.url.startsWith("/api/modules/sync/federation/v1/");
  // Federation RPCs dispatched by an already authenticated WebSocket enter
  // through app.inject(), whose request protocol is HTTP even though the
  // transport was the HTTPS-protected WebSocket. The Sync module validates
  // this internal marker's secret token in its preHandler before any route.
  const internalFederationDispatch = typeof request.headers["x-sc-internal-federation-channel"] === "string";
  const httpFallbackRequest = allowHttpFallback && request.protocol === "http";
  if (process.env.NODE_ENV === "production" && federationRequest && request.protocol !== "https" && !internalFederationDispatch) {
    return reply.code(400).send({ error: "Federation requests require HTTPS." });
  }
  if (process.env.NODE_ENV === "production" && !directHttpMode && !httpFallbackRequest && request.url !== "/api/health" && request.url !== "/api/public/http-access" && request.url !== "/api/public/legal-contact" && request.url !== "/api/public/legal-documents" && request.protocol !== "https") {
    return reply.code(400).send({ error: "Use HTTPS to access Smart-Church." });
  }
  // Federation requests authenticate with the Sync module's Ed25519 protocol,
  // not browser Origin headers. Module management routes still require the
  // normal session and CSRF checks in their own handlers.
  if (federationRequest) return;
  if (request.url === "/api/webhooks/resend") return;
  const method = request.method.toUpperCase();
  if (!new Set(["POST", "PUT", "PATCH", "DELETE"]).has(method)) return;
  const bearerApiRequest = typeof request.headers.authorization === "string" && /^Bearer sc_[A-Za-z0-9_-]{40,60}$/.test(request.headers.authorization);
  const requestPath = request.url.split("?", 1)[0] ?? "";
  const publicWebsiteForm = method === "POST" && (websiteContactFormSubmissionPath.test(requestPath) || websitePrivateContactPath.test(requestPath) || websitePageUnlockPath.test(requestPath));
  if (bearerApiRequest && !publicWebsiteForm) return;
  // Only the exact verified custom-host public form routes may pass the domain gate.
  // All other mutations still require the configured application Origin.
  if (publicWebsiteForm && request.websiteDomain) return;
  if (process.env.NODE_ENV === "production") {
    const expectedOrigin = process.env.SMART_CHURCH_WEB_ORIGIN;
    const requestOrigin = request.headers.origin;
    if (!expectedOrigin || !requestOrigin || !isAllowedWebOrigin(request, requestOrigin)) {
      return reply.code(403).send({ error: "This request origin is not allowed." });
    }
  }
});

const publicCalendarEmbedPath = /^\/api\/public\/church-calendar\/(?:embed|agenda)\/[A-Za-z0-9_-]{40,80}$/;
const publicWebsiteFeedEmbedPath = /^\/api\/public\/community-feed\/embed\/[^/]+$/;
const publicWebsiteNewsPath = /^\/api\/public\/community-feed\/website-news\/[^/]+(?:\/articles\/[^/]+|\/images\/(?:imported|manual)\/[^/]+)?$/;
const publicWebsiteCalendarPath = /^\/api\/public\/church-calendar\/website-calendar\/[^/]+(?:\/images\/[^/]+)?$/;
const publicWebsitePagesPath = /^\/api\/public\/website-pages\/[^/]+(?:\/[a-z0-9-]+){0,16}\/?$/;
const publicWebsitePageImagePath = /^\/api\/public\/website-pages-media(?:\/[0-9a-f-]{36}){3}$/i;
const publicWebsitePageAssetPath = /^\/api\/public\/website-page-assets(?:\/[0-9a-f-]{36}){3}$/i;
const publicWebsiteBrandingImagePath = /^\/api\/public\/website-branding-media(?:\/[0-9a-f-]{36}){2}$/i;
const publicWebsitePeoplePath = /^\/api\/public\/people-records\/website-people\/(?:sections\/)?[^/]+(?:\/portraits\/[^/]+)?$/;
const publicWebsiteGroupsPath = /^\/api\/public\/community\/website-groups\/[^/]+(?:\/groups\/[^/]+|\/images\/(?:linked|manual)\/[^/]+)?$/;
const publicExternalFeedPath = /^\/api\/public\/community-feed\/external\/groups(?:\/[^/]+\/posts)?$/;

const activeSupportStreams=new Map<string,Set<()=>void>>();

function disconnectSupportStreams(userId:string) {
  const streams=activeSupportStreams.get(userId);
  if (!streams) return;
  activeSupportStreams.delete(userId);
  for (const stop of streams) stop();
}

function trackSupportStream(userId:string,payload:Readable,reply:FastifyReply,remaining:number) {
  const streams=activeSupportStreams.get(userId)??new Set<()=>void>();
  const stop=()=>{clear();payload.destroy();reply.raw.destroy();};
  const cutoff=setTimeout(stop,Math.max(1,Math.ceil(remaining)));
  cutoff.unref();
  function clear() {
    clearTimeout(cutoff);
    streams.delete(stop);
    if (streams.size===0 && activeSupportStreams.get(userId)===streams) activeSupportStreams.delete(userId);
  }
  streams.add(stop);
  activeSupportStreams.set(userId,streams);
  payload.once("close",clear);
  reply.raw.once("finish",clear);
  reply.raw.once("close",clear);
  return clear;
}

async function revalidateSupportResponse(request:FastifyRequest) {
  const original=request.authenticatedUser;
  if (!original?.supportAccessExpiresAt||!pool) return null;
  const authorization=request.headers.authorization;
  const bearer=typeof authorization==="string"&&authorization.startsWith("Bearer sc_") ? authorization.slice(7) : undefined;
  const token=bearer??cookieValue(request.headers.cookie,sessionCookieNameFor(request));
  if (!token) return null;
  const started=performance.now();
  const predicate=bearer
    ? `u.api_key_hash=$2 AND 'server_api'=ANY(u.server_permissions)
       AND (NOT ${mfaRequirementSql("u")} OR u.mfa_secret IS NOT NULL)`
    : `EXISTS(SELECT 1 FROM auth_sessions session WHERE session.user_id=u.id AND session.token_hash=$2
       AND session.expires_at>clock_timestamp() AND session.mfa_revision=u.mfa_revision
       AND ((session.mfa_verified AND u.mfa_secret IS NOT NULL) OR (NOT ${mfaRequirementSql("u")} AND u.mfa_secret IS NULL)))`;
  try {
    const {rows:[row]}=await pool.query<SupportAccessRow>(
      `SELECT ${supportAccessColumns("u")} FROM app_users u
       WHERE u.id=$1 AND u.is_enabled AND u.support_managed AND NOT u.is_service_user
         AND NOT (u.must_change_password AND u.can_change_password) AND NOT account_confidentiality_required(u.id)
         AND account_support_access_allowed(u.id) AND ${predicate}`,[original.id,hashToken(token)],
    );
    if (!row) return null;
    const fields=supportAccessFields(row);
    if (!fields || fields.supportAccessExpiresAt!==original.supportAccessExpiresAt || !fields.supportAccessRemainingMs) return null;
    const remaining=started+fields.supportAccessRemainingMs-performance.now();
    return remaining>0 ? remaining:null;
  } catch { return null; }
}

app.addHook("onSend", async (request, reply, payload) => {
  reply.header("X-Content-Type-Options", "nosniff");
  const pathname = new URL(request.url, "http://localhost").pathname;
  const isPublicEmbedPath = (request.method === "GET" && publicCalendarEmbedPath.test(pathname))
    || ((request.method === "GET" || request.method === "HEAD") && publicWebsiteFeedEmbedPath.test(pathname));
  const isPublicEmbed = isPublicEmbedPath && reply.statusCode === 200
    && String(reply.getHeader("Content-Type")).startsWith("text/html");
  if (!isPublicEmbed) {
    reply.header("X-Frame-Options", "DENY");
    if (!reply.hasHeader("Referrer-Policy")) reply.header("Referrer-Policy", "strict-origin-when-cross-origin");
  }
  reply.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (process.env.NODE_ENV === "production" && !directHttpMode && !allowHttpFallback && request.protocol === "https") reply.header("Strict-Transport-Security", "max-age=31536000");
  if (request.authenticatedUser?.supportAccessExpiresAt) {
    const remaining=await revalidateSupportResponse(request);
    const deny=()=>{
      if (payload instanceof Readable) payload.destroy();
      for (const header of ["Content-Length","Content-Disposition","Content-Encoding","ETag","Last-Modified","Location"]) reply.removeHeader(header);
      reply.code(401).type("application/json").header("Cache-Control","no-store");
      return JSON.stringify({error:"Temporary support access has expired or was revoked."});
    };
    if (remaining===null) return deny();
    if (payload instanceof Readable) {
      // Register before a fresh check so revocation cannot slip between the
      // response authorization and the stream becoming visible to the cutoff.
      const clear=trackSupportStream(request.authenticatedUser.id,payload,reply,remaining);
      if (await revalidateSupportResponse(request)===null) {clear();return deny();}
    }
  }
  return payload;
});

app.addHook("preHandler", async (request, reply) => {
  // The API container also serves the built web app for direct HTTP access
  // on port 81. Keep static page and asset requests public so the login UI can
  // load; protect application data and actions under /api/ below.
  if (request.url !== "/api" && !request.url.startsWith("/api/")) return;
  // The signed federation endpoints verify peer identity, request freshness,
  // and replay protection in the Sync module.
  if (request.url.startsWith("/api/modules/sync/federation/v1/")) return;
  const requestPath = request.url.split("?", 1)[0] ?? "";
  const publicWebsiteForm = request.method === "POST" && (websiteContactFormSubmissionPath.test(requestPath) || websitePrivateContactPath.test(requestPath) || websitePageUnlockPath.test(requestPath));
  if (!publicWebsiteForm && new Set(["POST", "PUT", "PATCH", "DELETE"]).has(request.method.toUpperCase()) && pool && databaseReady) {
    const path = new URL(request.url, "http://localhost").pathname;
    const localServerSettings = path.startsWith("/api/installation/") || path.startsWith("/api/settings/") || path.startsWith("/api/auth/") || path === "/api/admin/confidentiality" || path === "/api/admin/privacy-consent" || path.startsWith("/api/admin/privacy-consent-methods") || path === "/api/admin/privacy-notice" || path === "/api/admin/people-map" || path.startsWith("/api/admin/support-access") || path.startsWith("/api/admin/legal-documents");
    const replicatedAccountWrite = path === "/api/auth/change-password" || path === "/api/auth/preferences";
    const redundancyControl = path.startsWith("/api/modules/sync/federation/redundancy/");
    const externalWebhook = path === "/api/webhooks/resend";
    const publicSelfSignup = path.startsWith("/api/public/self-signup/") || ["/api/public/signage/pair","/api/public/signage/pairing/start","/api/public/signage/pairing/status"].includes(path);
    const publicDemoLogin = demoModeEnabled && path === "/api/demo/login";
    if ((!localServerSettings || replicatedAccountWrite) && !redundancyControl && !externalWebhook && !publicSelfSignup && !publicDemoLogin && !path.startsWith("/api/modules/sync/federation/")) {
      const requestedDepartment = request.headers["x-department-id"];
      const queryDepartment = new URL(request.url, "http://localhost").searchParams.get("departmentId");
      const writeDepartment = typeof requestedDepartment === "string" && /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(requestedDepartment)
        ? requestedDepartment
        : queryDepartment && /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(queryDepartment) ? queryDepartment : departmentId;
      if (!await isDepartmentWritable(writeDepartment)) return reply.code(423).send({ error: "This location is a read-only redundancy standby or its write-fence state could not be verified." });
    }
  }
  const calendarSubscriptionRequest = (request.method === "GET" || request.method === "HEAD")
    && ["/api/public/church-calendar/subscription.ics", "/api/public/resource-scheduler/subscription.ics", personalDutyFeedPath]
      .includes(new URL(request.url, "http://localhost").pathname);
  const publicCalendarSyncRequest = request.method === "GET" && (
    /^\/api\/public\/calendar-sync\/feed\/[A-Za-z0-9_-]{40,80}\.ics$/.test(new URL(request.url, "http://localhost").pathname)
    || /^\/api\/public\/church-calendar\/feed\/[A-Za-z0-9_-]{40,80}\.ics$/.test(new URL(request.url, "http://localhost").pathname)
    || /^\/api\/modules\/calendar-sync\/oauth\/callback\/(google|microsoft)$/.test(new URL(request.url, "http://localhost").pathname)
  );
  const publicCalendarEmbedRequest = request.method === "GET" && publicCalendarEmbedPath.test(new URL(request.url, "http://localhost").pathname);
  const publicShareRequest = (request.method === "GET" || request.method === "HEAD")
    && (/^\/api\/public\/(?:groups|community-posts)\/[^/?]+\/?(?:\?.*)?$/.test(request.url)
      || publicWebsiteFeedEmbedPath.test(new URL(request.url, "http://localhost").pathname)
      || publicWebsiteNewsPath.test(new URL(request.url, "http://localhost").pathname)
      || publicWebsiteCalendarPath.test(new URL(request.url, "http://localhost").pathname)
      || websitePrivateContactPath.test(requestPath)
      || publicWebsitePagesPath.test(requestPath)
      || websiteNativeContentPath.test(requestPath)
      || websiteNativeSlugPath.test(requestPath)
      || websiteRedirectRequestPath(request.url) !== null
      || publicWebsitePageImagePath.test(new URL(request.url, "http://localhost").pathname)
      || publicWebsitePageAssetPath.test(new URL(request.url, "http://localhost").pathname)
      || publicWebsiteBrandingImagePath.test(request.url.split("?", 1)[0] ?? "")
      || publicWebsitePeoplePath.test(new URL(request.url, "http://localhost").pathname)
      || publicWebsiteGroupsPath.test(new URL(request.url, "http://localhost").pathname)
      || publicExternalFeedPath.test(new URL(request.url, "http://localhost").pathname)
      || new URL(request.url, "http://localhost").pathname === "/api/public/community-feed/website-import");
  if (requestPath.startsWith("/api/auth/") && databaseReady
    && !["/api/auth/status","/api/auth/setup","/api/auth/login","/api/auth/logout","/api/auth/change-password","/api/auth/confidentiality"].includes(requestPath)
    && !requestPath.startsWith("/api/auth/mfa/") && requestPath!=="/api/auth/mfa") {
    const authUser = await currentUser(cookieValue(request.headers.cookie,sessionCookieNameFor(request)));
    if (authUser?.confidentialityRequired) return sendConfidentialityRequired(reply);
  }
  if (publicWebsiteForm || publicShareRequest || publicCalendarEmbedRequest || calendarSubscriptionRequest || publicCalendarSyncRequest || request.url === "/api/health" || request.url === "/api/webhooks/resend" || request.url.startsWith("/api/auth/") || demoModeEnabled && request.url === "/api/demo/login" || request.url === "/api/public/http-access" || request.url === "/api/public/legal-contact" || requestPath === "/api/public/legal-documents" || request.url.startsWith("/api/public/eventdesk/") || request.url.startsWith("/api/public/event-registrations/") || request.url.startsWith("/api/public/group-signups/") || request.url.startsWith("/api/public/self-signup/")) return;
  if (request.url.startsWith("/api/modules/presenter/public/") || ["/api/public/signage/pair","/api/public/signage/pairing/start","/api/public/signage/pairing/status"].includes(request.url)) return;
  if (!databaseReady) return;
  const authorization = request.headers.authorization;
  const bearerToken = typeof authorization === "string" && authorization.startsWith("Bearer ") ? authorization.slice(7) : undefined;
  const user = bearerToken?.startsWith("sc_")
    ? await currentApiKeyUser(bearerToken, request.url)
    : await currentUser(cookieValue(request.headers.cookie, sessionCookieNameFor(request)));
  if (!user) {
    const signInLocation = wikiAttachmentSignInLocation(request.method, request.url, request.headers["sec-fetch-mode"], request.headers.accept);
    if (signInLocation) return reply.header("Cache-Control", "private, no-store").redirect(signInLocation, 303);
    return reply.code(401).send({ error: "Sign in to continue." });
  }
  request.authenticatedUser = user;
  reply.header("Cache-Control", "no-store");
  if (user.mustChangePassword && !user.isServiceUser) return reply.code(403).send({ error: "Change your password before continuing." });
  if (user.confidentialityRequired) return sendConfidentialityRequired(reply);
});

function realtimeTopicForPath(pathname: string) {
  if (pathname.startsWith("/api/files")) return "module:file-storage:changed";
  if (pathname.startsWith("/api/modules/")) {
    const moduleId = pathname.split("/")[3];
    if (moduleId === "chat") {
      if (pathname.includes("/presence")) return "module:chat:presence";
      if (pathname.includes("/typing")) return "module:chat:typing";
      return "module:chat:changed";
    }
    return moduleId ? `module:${moduleId}:changed` : "core:data:changed";
  }
  if (pathname.startsWith("/api/presenter/")) return "module:presenter:changed";
  if (pathname.startsWith("/api/video/")) return "module:video-steffisburg:changed";
  if (pathname.startsWith("/api/contacts")) return "core:contacts:changed";
  if (pathname.startsWith("/api/groups")) return "core:groups:changed";
  if (pathname.startsWith("/api/services")) return "core:services:changed";
  if (pathname.startsWith("/api/resources")) return "core:resources:changed";
  return "core:data:changed";
}

app.addHook("onResponse", async (request, reply) => {
  const route = request.routeOptions.url;
  if (route !== "/api/admin/diagnostics" && route !== "/api/health" && (route?.startsWith("/api/") || request.url.startsWith("/api/"))) {
    const level: RuntimeLogLevel = reply.statusCode >= 500 ? "error" : reply.statusCode >= 400 ? "warn" : "info";
    const safeRoute = route?.startsWith("/api/") ? route : "<unmatched API route>";
    recordRuntimeLog("api/http", level, `${request.method} ${safeRoute} ${reply.statusCode} (${Math.round(reply.elapsedTime)} ms)`);
  }
  if (request.routeOptions.config?.realtimeBroadcast === false || !request.authenticatedUser || reply.statusCode >= 400
    || !new Set(["POST", "PUT", "PATCH", "DELETE"]).has(request.method.toUpperCase())) return;
  let pathname: string;
  try { pathname = new URL(request.url, "http://localhost").pathname; }
  catch { return; }
  if (pathname.startsWith("/api/auth/") || pathname === "/api/health") return;
  const departmentHeader = request.headers["x-department-id"];
  const selectedDepartmentId = typeof departmentHeader === "string" ? departmentHeader : departmentId;
  const topic = realtimeTopicForPath(pathname);
  if (pathname.startsWith("/api/modules/chat/")) {
    realtime.publish(topic, selectedDepartmentId);
    return;
  }
  const groupRelatedMutation = /^\/api\/(?:groups|group-meetings|modules\/(?:group-hierarchy|group-operations|check-in|community-feed|people-records|church-calendar|churchtools-sync|wiki))(?:\/|$)/u.test(pathname);
  realtime.publish(topic, selectedDepartmentId, {
    path: groupRelatedMutation ? route : pathname,
    method: request.method.toUpperCase(),
  });
  if (pathname === "/api/events" || pathname.startsWith("/api/events/")) {
    realtime.publish("module:chat:changed", selectedDepartmentId);
  }
});

app.addHook("onClose", async () => { realtime.close(); });


type ServiceEventRow = {
  roster_revision?: string;
  responsible_contact_id?: string | null;
  archived_responsibles?: ServiceEvent["archivedResponsibles"];
  responsible_contact_ids?: string[];
  local_responsible_contact_ids?: string[];
  delegate_staffing?: boolean;
  id: string;
  title: string;
  kind: ServiceEvent["kind"];
  event_date: string;
  is_all_day: boolean;
  start_time: string;
  end_time: string | null;
  location: string;
  description: string | null;
  description_markdown?: string | null;
  room: string;
  asset_ids: string[];
  positions: ServiceEvent["positions"];
  time_plan: CreateServiceEvent["timePlan"];
  shared_agenda_source_id?: string | null;
  agenda_locked?: boolean;
  agenda_title?: string | null;
  fact_definition_ids?: string[] | null;
  built_in_fact_keys?: ServiceEvent["builtInFactKeys"];
  attendance_adults?: number;
  attendance_children?: number;
  attendance_recorded_at?: string | null;
  registration_enabled?: boolean;
  registration_capacity?: number | null;
  registration_waitlist_mode?: EventWaitlistMode;
  registration_token?: string | null;
  registration_count?: number;
  registration_waitlist_count?: number | null;
  churchtools_attachment_source?: boolean;
  duty_claim_future?: boolean;
  cancelled_at?: Date | string | null;
  cancelled_by_name?: string | null;
  cancellation_reason?: string | null;
  recurrence_id?: string | null;
  source_system?: string | null;
};

function serviceResponsibleIdsSql(extraIds: string) {
  return `ARRAY(
    SELECT person.id
    FROM unnest(array_prepend(service_events.responsible_contact_id,service_events.additional_responsible_contact_ids${extraIds}))
      WITH ORDINALITY assigned(contact_id,sequence)
    JOIN contacts person ON person.id=assigned.contact_id AND person.department_id=service_events.department_id AND person.archived_at IS NULL
    GROUP BY person.id ORDER BY min(assigned.sequence)
  )`;
}

const serviceEventResponsiblesSql = `${serviceResponsibleIdsSql("")} AS local_responsible_contact_ids,
  ${serviceResponsibleIdsSql("||service_events.churchtools_responsible_contact_ids")} AS responsible_contact_ids`;

const serviceEventAgendaTitleSql = "CASE WHEN service_events.shared_agenda_source_id IS NULL THEN service_events.agenda_title" +
  " ELSE (SELECT owner.agenda_title FROM service_events owner" +
  " WHERE owner.id=service_events.shared_agenda_source_id AND owner.department_id=service_events.department_id) END AS agenda_title";

function isLocalRoleAssignment(position: StoredServicePosition | undefined) {
  return Boolean((position?.contactId || position?.guestAssigneeName) && position && !isSourceManagedServicePosition(position));
}

function serviceEventMemberView({ registrationToken: _registrationToken, canManageAttachments: _attachments, delegateStaffing: _delegateStaffing,
  factDefinitionIds: _factDefinitionIds, builtInFactKeys: _builtInFactKeys, ...event }: ServiceEvent) {
  return event;
}

function localServiceResponsibles(event: CreateServiceEvent) {
  const local = event.localResponsibleContactIds;
  return {
    primary: local !== undefined ? local[0] ?? null : event.responsibleContactId ?? null,
    additional: local?.slice(1) ?? null,
    updatePrimary: local !== undefined || event.responsibleContactId !== undefined,
  };
}

const serviceEventProperties = {
  ...factSelectionProperties,
  responsibleContactId: { type: ["string", "null"], format: "uuid" },
  confirmedArchivedRemovals: { type: "array", items: { type: "object", additionalProperties: false,
    required: ["eventId", "count"], properties: { eventId: { type: "string", format: "uuid" }, count: { type: "integer", minimum: 1 } } } },
  localResponsibleContactIds: { type: "array", maxItems: 20, uniqueItems: true, items: { type: "string", format: "uuid" } },
  delegateStaffing: { type: "boolean" },
  title: { type: "string", minLength: 1, maxLength: 160 },
  kind: { type: "string", enum: ["service", "meeting", "community", "other"] },
  eventDate: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
  isAllDay: { type: "boolean" },
  startTime: { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" },
  endTime: { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" },
  location: { type: "string", minLength: 1, maxLength: 160 },
  description: { type: "string", maxLength: 2000 },
  descriptionMarkdown: {},
  room: { type: "string", maxLength: 160 },
  assetIds: { type: "array", maxItems: 50, uniqueItems: true, items: { type: "string", format: "uuid" } },
  positions: { type: "array", maxItems: 40, items: { type: "object", additionalProperties: false, required: ["name"], properties: { name: { type: "string", minLength: 1, maxLength: 80 }, category: { type: "string", maxLength: 80 }, contactId: { type: "string", format: "uuid" }, guestAssigneeName: {}, swapAllowed: { type: "boolean" }, staffingRoleId: { type: "string", format: "uuid" }, qualificationIds: { type: "array", maxItems: 20, uniqueItems: true, items: { type: "string", format: "uuid" } } } } },
  // Keep null and booleans intact so domain validation can reject them without coercing to zero.
  timePlan: { type: "array", maxItems: 100, items: { type: "object", additionalProperties: false, required: ["title"], properties: { agendaItemId: { type: "string", format: "uuid" }, section: { type: "string", maxLength: 80 }, title: { type: "string", minLength: 1, maxLength: 160 }, startTime: { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" }, durationMinutes: { type: ["integer", "null", "boolean"], minimum: 0, maximum: 1440 }, notes: { type: "string", maxLength: 500 }, songId: { type: "string", format: "uuid" }, arrangementId: { type: "string", format: "uuid" }, position: { type: "string", maxLength: 80 },
    responsiblePositions: { type: "array", uniqueItems: true, maxItems: 20, items: { type: "string", minLength: 1, maxLength: 80 } },
    songRestricted: { type: "boolean", const: true },
    arrangementUnavailable: { type: "boolean", const: true },
    responsibleContactIds: { type: "array", uniqueItems: true, maxItems: 20, items: { type: "string", format: "uuid" } },
    responsibilityText: { type: "string", maxLength: 1000 },
    timing: { type: "string", enum: ["before-service", "service"] },
    sourceOffsetMinutes: { type: "integer", minimum: -144000, maximum: 144000 },
    // Validate the marker and seconds without coercing input types.
    isSectionHeading: {},
    sectionDurationSeconds: {},
  } } },
  registrationEnabled: { type: "boolean" },
  registrationCapacity: { type: ["integer", "null"], minimum: 1, maximum: 100000 },
  recurrence: { type: "object", additionalProperties: false, required: ["interval", "endDate"], properties: { interval: { type: "string", enum: [...serviceIntervals] },
    openDuties: { type: "array", maxItems: 2120, items: { type: "object", additionalProperties: false,
      required: ["date", "positionIndex", "contactId"], properties: {
        date: { type: "string", format: "date" }, positionIndex: { type: "integer", minimum: 0, maximum: 39 },
        contactId: { type: "string", format: "uuid" },
      } } },
    movedDates: { type: "array", maxItems: 52, items: { type: "object", additionalProperties: false,
      required: ["from", "to"], properties: {
        from: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
        to: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
      } } },
    excludedDates: { type: "array", maxItems: 52, uniqueItems: true, items: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" } },
    endDate: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" } } },
};

const songArrangementSchema = { type: "object", additionalProperties: false, required: ["name"], properties: { id: { type: "string", format: "uuid" }, name: { type: "string", minLength: 1, maxLength: 160 }, key: { type: "string", maxLength: 16 }, bpm: worshipTempoSchema, timeSignature: worshipMeterSchema, durationSeconds: worshipDurationSchema, source: { type: "string", maxLength: 160 }, managedSourceId: { anyOf: [{ type: "string", format: "uuid" }, { type: "null" }] }, chartUrl: { type: "string", maxLength: 2048 }, audioUrl: { type: "string", maxLength: 2048 }, isDefault: { type: "boolean" }, active: { type: "boolean" } } };
const worshipSongBodySchema = { type: "object", additionalProperties: false, required: ["title"], properties: { title: { type: "string", minLength: 1, maxLength: 200 }, authors: { type: "string", maxLength: 500 }, copyright: { type: "string", maxLength: 500 }, practiceRequested: { type: "boolean" }, defaultKey: { type: "string", maxLength: 16 }, bpm: worshipTempoSchema, timeSignature: worshipMeterSchema, ccliNumber: worshipCcliSchema, categories: worshipLabelsSchema, categoryIds: { type: "array", maxItems: 30, items: { type: "string", format: "uuid" } }, tags: worshipLabelsSchema, notes: { type: "string", maxLength: 2000 }, active: { type: "boolean" }, arrangements: { type: "array", maxItems: 40, items: songArrangementSchema } } };
const servicePlanTemplateBodySchema = { type: "object", additionalProperties: false, required: ["name"], properties: { name: { type: "string", minLength: 1, maxLength: 160 }, description: { type: "string", maxLength: 1000 }, calendarId: { type: ["string", "null"], format: "uuid" }, sermonSeries: { type: "string", maxLength: 160 }, eventDefaults: serviceEventTemplateDefaultsSchema, active: { type: "boolean" }, positions: { type: "array", maxItems: 40, items: { type: "object", additionalProperties: false, required: ["name"], properties: { name: { type: "string", minLength: 1, maxLength: 80 }, category: { type: "string", maxLength: 80 }, swapAllowed: { type: "boolean" }, staffingRoleId: { type: "string", format: "uuid" }, qualificationIds: { type: "array", maxItems: 20, uniqueItems: true, items: { type: "string", format: "uuid" } } } } }, items: { type: "array", maxItems: 100, items: serviceEventProperties.timePlan.items } } };
const serviceEventBodySchema = {
  type: "object",
  additionalProperties: false,
  required: ["title", "kind", "eventDate", "startTime", "location"],
  properties: serviceEventProperties,
};

type WorshipSongInput = { title: string; authors?: string; copyright?: string; practiceRequested?: boolean; defaultKey?: string; bpm?: number | null; timeSignature?: string | null; ccliNumber?: string | null; categories?: string[]; categoryIds?: string[]; tags?: string[]; notes?: string; arrangements?: Array<{ id?: string; name: string; key?: string; bpm?: number | null; timeSignature?: string | null; durationSeconds?: number | null; source?: string; managedSourceId?: string | null; chartUrl?: string; audioUrl?: string; isDefault?: boolean }> };
type ServicePlanTemplateInput = { name: string; description?: string; calendarId?: string | null; sermonSeries?: string; eventDefaults?: ServicePlanTemplate["eventDefaults"]; positions?: ServicePlanTemplate["positions"]; items?: NonNullable<CreateServiceEvent["timePlan"]>; expectedRevision?: string; createIfNameAvailable?: boolean };

function validHttpsLink(value: string | undefined) {
  if (!value?.trim()) return true;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" && !url.username && !url.password;
  } catch { return false; }
}

function validateWorshipSongInput(input: WorshipSongInput) {
  if (!input.title.trim()) return "Enter a song title.";
  if ([input.categories, input.tags].some(labels => labels !== undefined && normalizedWorshipLabels(labels) === null)) {
    return "Use up to 20 categories or tags, with no more than 60 characters per name.";
  }
  if ((input.arrangements ?? []).some(arrangement => arrangement.source !== undefined && !validWorshipArrangementSource(arrangement.source))) {
    return "Enter an arrangement source without control characters.";
  }
  if ((input.arrangements ?? []).some((arrangement) => !arrangement.name.trim())) return "Enter a name for each arrangement.";
  if (input.arrangements?.some(arrangement => arrangement.durationSeconds !== undefined && !validWorshipArrangementDuration(arrangement.durationSeconds))) {
    return "Enter an arrangement duration between 0 and 86400 seconds, or clear it.";
  }
  const arrangementIds = (input.arrangements ?? []).flatMap((arrangement) => arrangement.id ? [arrangement.id.toLowerCase()] : []);
  if (new Set(arrangementIds).size !== arrangementIds.length) return "Each arrangement can only appear once.";
  if ((input.arrangements ?? []).filter((arrangement) => arrangement.isDefault).length > 1) return "Choose just one default arrangement.";
  if (!(input.arrangements ?? []).every((arrangement) => validHttpsLink(arrangement.chartUrl) && validHttpsLink(arrangement.audioUrl))) {
    return "Chart and audio links must use HTTPS.";
  }
  return null;
}

const invalidServicePlanHeading = "Enter a heading title and either leave its duration blank or use 1 to 86400 seconds. Headings cannot contain program item details.";

function validateServicePlanTemplateInput(input: ServicePlanTemplateInput) {
  if (!input.name.trim()) return "Enter a service-plan template name.";
  if ((input.positions ?? []).some((position) => !position.name.trim())) return "Enter a name for each volunteer position.";
  if ((input.items ?? []).some((item) => !item.title.trim())) return "Enter a title for each service-plan item.";
  if (input.items?.some(item => !validServicePlanHeading(item))) return invalidServicePlanHeading;
  if ((input.positions ?? []).some((position) => (position.qualificationIds?.length ?? 0) > 20 || new Set(position.qualificationIds ?? []).size !== (position.qualificationIds?.length ?? 0))) return "Each template role can use up to 20 unique volunteer qualifications.";
  if (!servicePlanPositionsMatch(input.items ?? [], input.positions ?? [])) return "Each plan item must use a position listed for this service.";
  return null;
}

function mapSavedServiceEvent(row: ServiceEventRow): ServiceEvent {
  return { ...mapServiceEvent(row), rosterRevision: row.roster_revision };
}

function mapServiceEvent(row: ServiceEventRow): ServiceEvent {
  return {
    ...(row.archived_responsibles && (row.archived_responsibles.local || row.archived_responsibles.synced)
      ? { archivedResponsibles: row.archived_responsibles } : {}),
    id: row.id,
    title: row.title,
    kind: row.kind,
    eventDate: row.event_date,
    isAllDay: row.is_all_day ?? false,
    startTime: row.start_time.slice(0, 5),
    ...(row.end_time ? { endTime: row.end_time.slice(0, 5) } : {}),
    location: row.location,
    ...(row.description ? { description: row.description } : {}),
    ...(!row.source_system && row.description_markdown ? { descriptionMarkdown: row.description_markdown } : {}),
    room: row.room ?? "",
    ...(!row.source_system ? { canManageAttachments: true } : {}),
    assetIds: row.asset_ids ?? [],
    positions: (row.positions ?? []).map(({
      churchToolsAgendaGroup: _privateProof, churchToolsStaffingRef: _staffingRef,
      churchToolsStaffingServiceRef: _serviceRef, churchToolsStaffingConcealed: _concealed, churchToolsUnresolvedAssignee,
      watchableStaffingRoleId: _watchRole, sourceAssignmentId: _sourceAssignmentId, canClaim: _claim, responseUndo: _undo, canCommentOnConfirmation: _confirmationComment,
      lastConfirmedReminderEmailSentAt: _lastConfirmedReminder, lastUnansweredReminderEmailSentAt: _lastUnansweredReminder, ...position
    }: StoredServicePosition & ChurchToolsStaffingWatchPosition & { sourceAssignmentId?: string; churchToolsUnresolvedAssignee?: boolean }) => visibleEventAssignment({
      ...(churchToolsUnresolvedAssignee && !position.contactId && !position.sourceAssigneeName && !position.sourcePastorName
        ? { assigneeName: unresolvedChurchToolsAssigneeLabel } : {}),
      ...position, ...(position.guestAssigneeName ? { assigneeName: position.guestAssigneeName } : {}),
    }, _concealed)),
    timePlan: row.time_plan ?? [],
    ...(row.shared_agenda_source_id ? { sharedAgendaSourceId: row.shared_agenda_source_id } : {}),
    agendaStatus: { locked: row.agenda_locked === true },
    ...(row.agenda_title != null ? { agendaTitle: row.agenda_title } : {}),
    ...(row.fact_definition_ids !== undefined ? { factDefinitionIds: row.fact_definition_ids } : {}),
    ...(row.built_in_fact_keys !== undefined ? { builtInFactKeys: row.built_in_fact_keys } : {}),
    attendanceAdults: row.attendance_adults ?? 0,
    attendanceChildren: row.attendance_children ?? 0,
    registrationEnabled: row.registration_enabled ?? false,
    ...(row.registration_capacity ? { registrationCapacity: row.registration_capacity } : {}),
    ...(row.registration_waitlist_mode ? { registrationWaitlistMode: row.registration_waitlist_mode } : {}),
    ...(row.responsible_contact_id && (!row.local_responsible_contact_ids || row.local_responsible_contact_ids.includes(row.responsible_contact_id)) ? { responsibleContactId: row.responsible_contact_id } : {}),
    ...(row.responsible_contact_ids ? { responsibleContactIds: row.responsible_contact_ids } : {}),
    ...(row.local_responsible_contact_ids ? { localResponsibleContactIds: row.local_responsible_contact_ids } : {}),
    ...(row.delegate_staffing !== undefined ? { delegateStaffing: row.delegate_staffing } : {}),
    ...(row.registration_enabled && row.registration_token ? { registrationToken: row.registration_token } : {}),
    registrationCount: row.registration_count ?? 0,
    ...(row.registration_waitlist_count != null ? { registrationWaitlistCount: row.registration_waitlist_count } : {}),
    ...(row.cancelled_at ? { cancelledAt: new Date(row.cancelled_at).toISOString() } : {}),
    ...(row.cancelled_by_name ? { cancelledBy: row.cancelled_by_name } : {}),
    ...(row.cancellation_reason ? { cancellationReason: row.cancellation_reason } : {}),
    ...(row.attendance_recorded_at ? { attendanceRecordedAt: row.attendance_recorded_at } : {}),
    ...(row.recurrence_id ? { seriesId: row.recurrence_id } : {}),
    ...(row.source_system === "churchtools" ? { importedFrom: "churchtools" as const } : row.source_system === "elvanto" ? { importedFrom: "elvanto" as const } : {}),
  };
}

function normalizeServiceEventInput(event: CreateServiceEvent): CreateServiceEvent | null {
  const description = normalizeEventDescription(event);
  return description ? {
    ...event,
    title: event.title.trim(),
    location: event.location.trim(),
    endTime: event.endTime?.trim() || undefined,
    description: description.description,
    descriptionMarkdown: description.descriptionMarkdown,
  } : null;
}

function validateServiceEvent(event: CreateServiceEvent) {
  const [year, month, day] = event.eventDate.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return "Choose a valid event date.";
  }
  if (!event.isAllDay && event.endTime && event.endTime <= event.startTime) return "The end time must be later than the start time.";
  if (!event.title.trim()) return "Enter an event title.";
  if (!event.location.trim()) return "Enter a location.";
  if (event.registrationCapacity !== undefined && event.registrationCapacity !== null && (!Number.isInteger(event.registrationCapacity) || event.registrationCapacity < 1 || event.registrationCapacity > 100000)) return "Registration capacity must be a positive whole number.";
  if ((event.positions ?? []).some((position) => !position.name.trim())) return "Each service position needs a name.";
  if ((event.timePlan ?? []).some((item) => !item.title.trim())) return "Each time plan item needs a title.";
  if (event.recurrence) {
    const [endYear, endMonth, endDay] = event.recurrence.endDate.split("-").map(Number);
    const end = new Date(Date.UTC(endYear, endMonth - 1, endDay));
    const start = new Date(`${event.eventDate}T00:00:00Z`);
    if (!Number.isFinite(end.getTime()) || end.toISOString().slice(0, 10) !== event.recurrence.endDate || end <= start) return "Choose a valid recurrence end date after the first gathering.";
    if (end.getTime() - start.getTime() > 366 * 86400000) return "Recurring gatherings can be scheduled for up to one year at a time.";
    if (!serviceRecurrenceDates(event.eventDate, event.recurrence.endDate, event.recurrence.interval, event.recurrence.excludedDates, event.recurrence.movedDates).length) return "Check the starting weekday, skipped dates and replacement dates. Each service must have a distinct date within one year.";
  }
  return null;
}



async function validateServicePlanItems(departmentId: string, items: NonNullable<CreateServiceEvent["timePlan"]>, client?: PoolClient) {
  if (items.some(item => !validServicePlanHeading(item))) return invalidServicePlanHeading;
  if (!validServicePlanTiming(items)) return "Place every before-service item before the service items, or use manual timing for the whole run sheet.";
  if (items.some(item => !validServicePlanDuration(item))) return "Enter a positive duration or leave it blank. Only linked songs can use zero minutes.";
  const db = client ?? pool!;
  if (!await servicePlanContactsBelongToLocation(db, departmentId, items, Boolean(client))) {
    return "One or more people responsible for plan items do not belong to this site.";
  }
  return null;
}

function positionsForStorage<T extends { staffingRoleId?: string; guestAssigneeName?: string | null }>(positions: readonly T[] = []) {
  return positions.map(({ guestAssigneeName, ...position }) => ({
    ...position,
    ...(position.staffingRoleId ? { staffingRoleId: position.staffingRoleId.toLowerCase() } : {}),
    ...(guestAssigneeName ? { guestAssigneeName: guestAssigneeName.trim() } : {}),
  }));
}

function preserveGuestAssignments(previous: readonly StoredServicePosition[], submitted: NonNullable<CreateServiceEvent["positions"]>) {
  const stored = positionsForStorage(submitted);
  return stored.map((position, index) => {
    const prior = previous[index];
    if (submitted[index].guestAssigneeName === undefined && !position.contactId && !position.qualificationIds?.length && prior?.guestAssigneeName
      && prior.name === position.name && prior.staffingRoleId?.toLowerCase() === position.staffingRoleId) {
      return { ...position, guestAssigneeName: prior.guestAssigneeName };
    }
    return position;
  });
}

async function validatePositionRequirements(departmentId: string, positions: NonNullable<CreateServiceEvent["positions"]>, client?: PoolClient, eventDate?: string | (string | undefined)[], lock = Boolean(client)) {
  for (const position of positions) {
    if (position.guestAssigneeName == null) continue;
    if (!normalizeGuestAssigneeName(position.guestAssigneeName) || position.contactId) return "Enter a guest name or choose a volunteer for each role.";
    if (position.qualificationIds?.length) return "Choose a linked volunteer for a role that requires qualifications.";
  }
  const query: Pick<PoolClient, "query"> = client ?? pool!;
  if (!await serviceStaffingRolesBelongToDepartment(query, departmentId, positions)) {
    return "One or more selected staffing roles do not belong to this location.";
  }
  const qualificationIds = [...new Set(positions.flatMap((position) => position.qualificationIds ?? []))];
  if (!qualificationIds.length) return null;
  const activeQualifications = await query.query(
    "SELECT id FROM service_volunteer_qualifications WHERE department_id=$1 AND active=true AND id=ANY($2::uuid[])"
      + (lock ? " ORDER BY id FOR SHARE" : ""), [departmentId, qualificationIds],
  );
  if (activeQualifications.rowCount !== qualificationIds.length) return "One or more selected volunteer qualifications are unavailable at this location.";
  for (const [index, position] of positions.entries()) {
    if (!position.contactId || !position.qualificationIds?.length) continue;
    const requiredOn = Array.isArray(eventDate) ? eventDate[index] : eventDate;
    if (Array.isArray(eventDate) && !requiredOn) continue;
    const qualified = await query.query<{ total: string }>(
      `SELECT count(DISTINCT assignment.qualification_id)::text AS total
         FROM contact_service_qualifications assignment
         JOIN service_volunteer_qualifications qualification ON qualification.id=assignment.qualification_id AND qualification.department_id=assignment.department_id
         JOIN contacts person ON person.id=assignment.contact_id AND person.department_id=assignment.department_id AND person.status='member'
        WHERE assignment.department_id=$1 AND assignment.contact_id=$2 AND assignment.qualification_id=ANY($3::uuid[])
          AND (NOT qualification.requires_verification OR assignment.verified_at IS NOT NULL)
          AND ($4::date IS NULL OR assignment.expires_on IS NULL OR assignment.expires_on >= $4::date)`,
      [departmentId, position.contactId, position.qualificationIds, requiredOn ?? null],
    );
    if (Number(qualified.rows[0]?.total ?? 0) !== position.qualificationIds.length) return `The assigned volunteer does not have every required qualification for ${position.name} on the event date.`;
  }
  return null;
}

async function visibleServiceResourceIds(departmentId: string, assets: string[], request: FastifyRequest, db: Pick<PoolClient, "query">, active = false) {
  if (!assets.length) return new Set<string>();
  const result = await db.query<{ id: string }>(
    "SELECT id FROM bookable_resources WHERE department_id=$1 AND id=ANY($2::uuid[]) AND (NOT $5 OR active) AND can_view_bookable_resource(department_id,visibility_group_id,$3,$4)",
    [departmentId, assets, request.authenticatedUser!.id, isResourceBookingManager(request, isServerModuleEnabled("resource-scheduler")), active],
  );
  return new Set(result.rows.map((resource) => resource.id));
}

async function validateServiceAssignments(departmentId: string, event: CreateServiceEvent, request: FastifyRequest, client?: PoolClient, qualificationDate: string | (string | undefined)[] = event.eventDate) {
  if (event.localResponsibleContactIds !== undefined) {
    if (event.responsibleContactId !== undefined) return "Use one field to set the people responsible for this event.";
    const ids = event.localResponsibleContactIds;
    if (new Set(ids.map(id => id.toLowerCase())).size !== ids.length) return "Choose each responsible person only once.";
    if (ids.length) {
      const people = await (client ?? pool!).query(
        "SELECT id FROM contacts WHERE department_id=$1 AND id=ANY($2::uuid[]) AND archived_at IS NULL ORDER BY id" + (client ? " FOR SHARE" : ""),
        [departmentId, ids],
      );
      if (people.rowCount !== ids.length) return "Choose active responsible people from this location.";
    }
  } else if (event.responsibleContactId) {
    const responsible = await (client ?? pool!).query(
      "SELECT id FROM contacts WHERE id=$1 AND department_id=$2" + (client ? " FOR KEY SHARE" : ""),
      [event.responsibleContactId, departmentId],
    );
    if (!responsible.rowCount) return "The responsible person does not belong to this site.";
  }
  if (!servicePlanPositionsMatch(event.timePlan ?? [], event.positions ?? [])) return "Each plan item must use a position listed for this service.";
  const assets = [...new Set(event.assetIds ?? [])];
  if (assets.length) {
    const available = await visibleServiceResourceIds(departmentId, assets, request, client ?? pool!, true);
    if (available.size !== assets.length) return "One or more selected resources are unavailable for this site.";
  }
  const contacts = [...new Set((event.positions ?? []).flatMap((position) => position.contactId ? [position.contactId] : []))];
  if (contacts.length) {
    const people = await pool!.query("SELECT id FROM contacts WHERE department_id=$1 AND id=ANY($2::uuid[])", [departmentId, contacts]);
    if (people.rowCount !== contacts.length) return "One or more assigned people do not belong to this site.";
  }
  const qualificationError = await validatePositionRequirements(departmentId, event.positions ?? [], client, qualificationDate);
  if (qualificationError) return qualificationError;
  return validateServicePlanItems(departmentId, event.timePlan ?? [], client);
}

async function persistWorshipSong(departmentId: string, userId: string, id: string, input: WorshipSongInput) {
  const clean = {
    title: input.title.trim(), authors: input.authors?.trim() ?? "", defaultKey: input.defaultKey?.trim() ?? "", notes: input.notes?.trim() ?? "",
    categories: normalizedWorshipLabels(input.categories ?? []), tags: normalizedWorshipLabels(input.tags ?? []),
    copyright: input.copyright?.trim(),
  };
  const client = await pool!.connect();
  try {
    await client.query("BEGIN");
    if (!await lockDepartmentForWrite(client, departmentId)) {
      throw new Error("This location is read-only.");
    }
    if (id) {
      if (!await lockWorshipSongForCategoryEdit(client, { departmentId, userId, songId: id })) {
        await client.query("ROLLBACK");
        return false;
      }
      const updated = await client.query<{ id: string; active: boolean }>("UPDATE worship_songs SET title=$3,authors=$4,default_key=$5,notes=$6,bpm=CASE WHEN $7 THEN $8 ELSE bpm END,time_signature=CASE WHEN $9 THEN $10 ELSE time_signature END,ccli_number=CASE WHEN $11 THEN $12 ELSE ccli_number END,categories=COALESCE($13,categories),tags=COALESCE($14,tags),copyright=COALESCE($15,copyright),copyright_edited=copyright_edited OR $15::TEXT IS NOT NULL,practice_requested=COALESCE($16,practice_requested),updated_at=now() WHERE id=$1 AND department_id=$2 RETURNING id,active",
        [id, departmentId, clean.title, clean.authors, clean.defaultKey, clean.notes, input.bpm !== undefined, input.bpm ?? null,
          input.timeSignature !== undefined, input.timeSignature ?? null, input.ccliNumber !== undefined, input.ccliNumber ?? null,
          input.categories === undefined ? null : clean.categories, input.tags === undefined ? null : clean.tags, clean.copyright ?? null, input.practiceRequested ?? null]);
      if (!updated.rowCount) { await client.query("ROLLBACK"); return false; }
      if (!updated.rows[0].active && input.arrangements?.some(arrangement => arrangement.isDefault)) throw new Error("Restore this song before choosing a default arrangement.");
    } else {
      if (input.categoryIds !== undefined) await lockWorshipSongCategorySettings(client, departmentId);
      const created = await client.query<{ id: string }>("INSERT INTO worship_songs (id,department_id,title,authors,default_key,notes,bpm,time_signature,ccli_number,categories,tags,copyright,copyright_edited,practice_requested) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id",
        [randomUUID(), departmentId, clean.title, clean.authors, clean.defaultKey, clean.notes, input.bpm ?? null, input.timeSignature ?? null, input.ccliNumber ?? null, clean.categories, clean.tags, clean.copyright ?? "", clean.copyright !== undefined, input.practiceRequested ?? false]);
      id = created.rows[0].id;
    }
    if (input.categoryIds !== undefined) {
      const result = await setWorshipSongCategories(client, { departmentId, userId, songId: id, categoryIds: input.categoryIds });
      if (result !== "saved") throw new Error("You cannot assign one or more of these song categories.");
    }
    if (input.arrangements) {
      const retainedIds: string[] = [];
      let explicitDefault: string | undefined;
      for (const arrangement of input.arrangements) {
        const name = arrangement.name.trim();
        let arrangementId: string;
        if (arrangement.id) {
          const updated = await client.query<{ id: string }>("UPDATE worship_song_arrangements SET name=$3,musical_key=$4,chart_url=$5,audio_url=$6,bpm=CASE WHEN $7 THEN $8 ELSE bpm END,time_signature=CASE WHEN $9 THEN $10 ELSE time_signature END,source=COALESCE($11,source),duration_seconds=CASE WHEN $12 THEN $13 ELSE duration_seconds END,active=true,updated_at=now() WHERE id=$1 AND song_id=$2 RETURNING id",
            [arrangement.id, id, name, arrangement.key?.trim() ?? "", arrangement.chartUrl?.trim() ?? "", arrangement.audioUrl?.trim() ?? "",
              arrangement.bpm !== undefined, arrangement.bpm ?? null, arrangement.timeSignature !== undefined, arrangement.timeSignature ?? null, arrangement.source?.trim() ?? null,
              arrangement.durationSeconds !== undefined, arrangement.durationSeconds ?? null]);
          if (!updated.rowCount) throw new Error("An arrangement does not belong to this song.");
          arrangementId = updated.rows[0].id;
        } else {
          const created = await client.query<{ id: string }>("INSERT INTO worship_song_arrangements (id,song_id,name,musical_key,chart_url,audio_url,bpm,time_signature,source,duration_seconds) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id",
            [randomUUID(), id, name, arrangement.key?.trim() ?? "", arrangement.chartUrl?.trim() ?? "", arrangement.audioUrl?.trim() ?? "",
              arrangement.bpm ?? null, arrangement.timeSignature ?? null, arrangement.source?.trim() ?? "", arrangement.durationSeconds ?? null]);
          arrangementId = created.rows[0].id;
        }
        if (arrangement.managedSourceId !== undefined) {
          const result = await setWorshipArrangementManagedSource(client, { departmentId, songId: id, arrangementId, managedSourceId: arrangement.managedSourceId });
          if (result !== "saved") throw new Error("Choose a song source from this location.");
        }
        retainedIds.push(arrangementId);
        if (arrangement.isDefault) explicitDefault = arrangementId;
      }
      await client.query("UPDATE worship_song_arrangements SET active=false,updated_at=now() WHERE song_id=$1 AND NOT (id=ANY($2::uuid[])) AND active=true", [id, retainedIds]);
      if (explicitDefault) await selectWorshipArrangementDefault(client, id, explicitDefault);
    }
    await client.query("COMMIT");
    return id;
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}


const servicePlanTemplateColumns = 'id,name,description,calendar_id AS "calendarId",sermon_series AS "sermonSeries",event_defaults AS "eventDefaults",positions,items,active,' + servicePlanTemplateRevisionSql;
function mapServicePlanTemplate({ calendarId, sermonSeries, description, eventDefaults, ...template }: ServicePlanTemplate): ServicePlanTemplate {
  return { ...template, ...(description ? { description } : {}), ...(calendarId ? { calendarId } : {}),
    ...(sermonSeries ? { sermonSeries } : {}), ...(eventDefaults ? { eventDefaults } : {}) };
}

async function listServicePlanTemplates(departmentId: string): Promise<ServicePlanTemplate[]> {
  const result = await pool!.query<ServicePlanTemplate>(
    `SELECT ${servicePlanTemplateColumns} FROM service_plan_templates WHERE department_id=$1 AND active=true ORDER BY lower(name),id`, [departmentId],
  );
  return result.rows.map(mapServicePlanTemplate);
}

function reusableServicePlan(items: NonNullable<CreateServiceEvent["timePlan"]>) {
  return items.map(({ sourceOffsetMinutes: _sourceClock, startTime, ...item }) => ({
    ...item, ...(!item.timing && startTime ? { startTime } : {}),
  }));
}

async function persistServicePlanTemplate(departmentId: string, id: string | null, input: ServicePlanTemplateInput, request: FastifyRequest) {
  const inputError = validateServicePlanTemplateInput(input);
  if (inputError) return { status: 400, error: inputError };
  const eventDefaults = normalizeEventTemplateDefaults(input.eventDefaults);
  if (input.eventDefaults !== undefined && eventDefaults === undefined) {
    return { status: 400, error: "Enter valid event defaults. The end time needs a start time and must be later." };
  }
  if (input.sermonSeries !== undefined && !validTemplateSermonSeries(input.sermonSeries)) {
    return { status: 400, error: "Enter a valid sermon series." };
  }
  const qualificationError = await validatePositionRequirements(departmentId, input.positions ?? []);
  if (qualificationError) return { status: 400, error: qualificationError };
  const items = reusableServicePlan(input.items ?? []);
  const validationError = await validateServicePlanItems(departmentId, items);
  if (validationError) return { status: 400, error: validationError };
  const client = await pool!.connect();
  try {
    await client.query("BEGIN");
    if (!await lockDepartmentForWrite(client, departmentId)) {
      await client.query("ROLLBACK");
      return { status: 423, error: "This location is read-only." };
    }
    // Lock the chosen calendar before editing the template, matching calendar-default writes.
    if (input.calendarId && !(await listAgendaTemplateCalendars(client, departmentId, request, input.calendarId, true)).length) {
      await client.query("ROLLBACK");
      return { status: 400, error: "Choose an active shared calendar from this location." };
    }
    if (!id && input.createIfNameAvailable) {
      await client.query("LOCK TABLE service_plan_templates IN SHARE ROW EXCLUSIVE MODE");
      const existing = await client.query(
        `SELECT 1 FROM service_plan_templates WHERE department_id=$1 AND active=true
          AND lower(name)=lower($2) AND calendar_id IS NOT DISTINCT FROM $3::uuid LIMIT 1`,
        [departmentId, input.name.trim(), input.calendarId ?? null],
      );
      if (existing.rowCount) {
        await client.query("ROLLBACK");
        return { status: 409, error: "A service-plan template with this name already exists in the selected calendar scope. Review it before replacing it." };
      }
    }
    const previous = id ? (await client.query<{ id: string; items: ServicePlanTemplate["items"]; event_defaults: ServicePlanTemplate["eventDefaults"]; active: boolean; revision: string }>(
      `SELECT id,items,event_defaults,active,${servicePlanTemplateRevisionSql} FROM service_plan_templates WHERE department_id=$1 AND id=$2 FOR UPDATE`, [departmentId, id],
    )).rows : [];
    if (input.expectedRevision !== undefined && (!previous[0]?.active || previous[0].revision !== input.expectedRevision)) {
      await client.query("ROLLBACK");
      return { status: 409, error: "This service-plan template changed or was archived. Review the latest template before replacing it." };
    }
    const previousDefaults = previous[0]?.event_defaults;
    const nextDefaults = input.eventDefaults === undefined ? undefined : normalizeEventTemplateDefaults({
      ...(input.eventDefaults && previousDefaults?.factDefinitionIds !== undefined ? { factDefinitionIds: previousDefaults.factDefinitionIds } : {}),
      ...(input.eventDefaults && previousDefaults?.builtInFactKeys !== undefined ? { builtInFactKeys: previousDefaults.builtInFactKeys } : {}),
      ...(previousDefaults?.localResponsibleContactIds !== undefined ? { localResponsibleContactIds: previousDefaults.localResponsibleContactIds } : {}),
      ...(previousDefaults?.delegateStaffing !== undefined ? { delegateStaffing: previousDefaults.delegateStaffing } : {}),
      ...eventDefaults,
    });
    if (!await validSelectedFactDefinitions(client, departmentId, nextDefaults?.factDefinitionIds, previousDefaults?.factDefinitionIds ?? [])) {
      await client.query("ROLLBACK");
      return { status: 400, error: "Choose active event facts from this location." };
    }
    const newResponsibleIds = eventDefaults?.localResponsibleContactIds?.filter(contactId => !previousDefaults?.localResponsibleContactIds?.includes(contactId)) ?? [];
    if ((await activeTemplateResponsibleContactIds(client, departmentId, newResponsibleIds)).length !== newResponsibleIds.length) {
      await client.query("ROLLBACK");
      return { status: 400, error: "Choose active responsible people from this location." };
    }
    const songPlan = await prepareWorshipAgendaWrite(client, departmentId, request.authenticatedUser!.id, items, previous);
    if (songPlan.error) {
      await client.query("ROLLBACK");
      return { status: 400, error: songPlan.error };
    }
    const values = [id ?? randomUUID(), departmentId, input.name.trim(), input.description?.trim() ?? "",
      JSON.stringify(positionsForStorage(input.positions)), JSON.stringify(songPlan.plans![0]), input.calendarId ?? null, input.sermonSeries?.trim() ?? null,
      nextDefaults ? JSON.stringify(nextDefaults) : null];
    const { rows: [saved] } = id
      ? await client.query<ServicePlanTemplate>(
        `UPDATE service_plan_templates SET name=$3,description=$4,positions=$5::jsonb,items=$6::jsonb,
           calendar_id=CASE WHEN $10 THEN $7::uuid ELSE calendar_id END,sermon_series=COALESCE($8,sermon_series),
           event_defaults=CASE WHEN $11 THEN $9::jsonb ELSE event_defaults END,
           active=true,updated_at=now() WHERE id=$1 AND department_id=$2 RETURNING ${servicePlanTemplateColumns}`,
        [...values, input.calendarId !== undefined, input.eventDefaults !== undefined],
      )
      : await client.query<ServicePlanTemplate>(
        `INSERT INTO service_plan_templates(id,department_id,name,description,positions,items,calendar_id,sermon_series,event_defaults)
         VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,COALESCE($8,''),$9::jsonb) RETURNING ${servicePlanTemplateColumns}`, values,
      );
    const access = saved && await readWorshipAgendaSongAccess(client, departmentId, request.authenticatedUser!.id, [saved.items]);
    await client.query("COMMIT");
    return saved ? mapServicePlanTemplate({ ...saved, items: sanitizeWorshipAgendaSongs(saved.items, access ?? null, saved.id) }) : null;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

registerWebsitePrivateContact(app, {
  pool: pool ?? null,
  isDatabaseReady: () => databaseReady,
  lockDepartmentForWrite,
  email: emailConnector,
  async resolvePerson(client, placementKind, placementId, cardId) {
    const person = await resolveWebsitePersonContact(client, placementKind, placementId, cardId);
    return person ? { departmentId: person.departmentId, recipientEmails: [person.recipientEmail],
      title: person.title, returnPath: person.returnPath } : null;
  },
  async resolveGroup(client, groupId) {
    const group = await resolvePublicGroupContact(client, groupId);
    return group ? { departmentId: group.departmentId, recipientEmails: group.recipientEmails,
      title: group.name, returnPath: "/group/" + groupId } : null;
  },
});

registerWorshipSongSourceRoutes(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: activeDepartmentId, validMutation: validModuleMutation, lockDepartmentForWrite,
});

registerWorshipSongCategoryRoutes(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: activeDepartmentId, validMutation: validModuleMutation, lockDepartmentForWrite,
});

registerWorshipSongCatalogRoutes(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: (request, reply, includeArchived) => activeDepartmentId(request, reply, false, false, includeArchived ? "events_manage" : undefined),
});

app.get<{ Querystring: { includeArchived?: string } }>("/api/worship/songs", async (request, reply): Promise<WorshipSong[] | { error: string }> => {
  reply.header("Cache-Control", "private, no-store");
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The worship library is unavailable." });
  const includeArchived = request.query.includeArchived === "true";
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, includeArchived ? "events_manage" : undefined);
  if (!selectedDepartmentId) return reply;
  return listWorshipSongs(pool, selectedDepartmentId, request.authenticatedUser!.id, includeArchived);
});

app.post<{ Body: WorshipSongInput }>("/api/worship/songs", { schema: { body: worshipSongBodySchema } }, async (request, reply): Promise<WorshipSong | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The worship library is unavailable." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!selectedDepartmentId) return reply;
  const invalid = validateWorshipSongInput(request.body);
  if (invalid) return reply.code(400).send({ error: invalid });
  try {
    if ((request.body.categoryIds !== undefined || request.body.arrangements?.some(arrangement => arrangement.isDefault)) && !validModuleMutation(request, reply)) return reply;
    const userId = request.authenticatedUser!.id;
    const id = await persistWorshipSong(selectedDepartmentId, userId, "", request.body);
    if (!id) return reply.code(400).send({ error: "Could not save this song." });
    const [song] = await listWorshipSongs(pool, selectedDepartmentId, userId, true, id);
    if (!song) return reply.code(404).send({ error: "Song not found." });
    return reply.code(201).send(song);
  } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Could not save this song." }); }
});

app.put<{ Params: { id: string }; Body: WorshipSongInput }>("/api/worship/songs/:id", { schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } }, body: worshipSongBodySchema } }, async (request, reply): Promise<WorshipSong | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The worship library is unavailable." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!selectedDepartmentId) return reply;
  const invalid = validateWorshipSongInput(request.body);
  if (invalid) return reply.code(400).send({ error: invalid });
  try {
    if ((request.body.categoryIds !== undefined || request.body.arrangements?.some(arrangement => arrangement.isDefault)) && !validModuleMutation(request, reply)) return reply;
    const userId = request.authenticatedUser!.id;
    const savedId = await persistWorshipSong(selectedDepartmentId, userId, request.params.id, request.body);
    if (!savedId) return reply.code(404).send({ error: "Song not found." });
    const [song] = await listWorshipSongs(pool, selectedDepartmentId, userId, true, savedId);
    return song ?? reply.code(404).send({ error: "Song not found." });
  } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Could not save this song." }); }
});

app.get("/api/worship/song-marks", async (request, reply) => {
  reply.header("Cache-Control", "private, no-store");
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The worship library is unavailable." });
  const user = request.authenticatedUser;
  if (!user || user.isServiceUser) return reply.code(403).send({ error: "A personal account is required to use song marks." });
  const departmentId = await activeDepartmentId(request, reply);
  if (!departmentId) return reply;

  const marks = await pool.query<{ song_id: string }>(
    `SELECT mark.song_id FROM worship_song_marks mark
       JOIN worship_songs song ON (song.department_id,song.id)=(mark.department_id,mark.song_id)
      WHERE mark.department_id=$1 AND mark.user_id=$2 AND song.active
        AND ${worshipSongCategoryAccessSql("song", "$1", "$2", "view")}
      ORDER BY mark.song_id`, [departmentId, user.id],
  );
  return { songIds: marks.rows.map((mark) => mark.song_id) };
});

const worshipSongMarkIdSchema = { schema: { params: { type: "object", required: ["songId"], properties: { songId: { type: "string", format: "uuid" } } } } } as const;

app.put<{ Params: { songId: string } }>("/api/worship/song-marks/:songId", worshipSongMarkIdSchema,
  async (request, reply) => setWorshipSongMark(request, reply, true));
app.delete<{ Params: { songId: string } }>("/api/worship/song-marks/:songId", worshipSongMarkIdSchema,
  async (request, reply) => setWorshipSongMark(request, reply, false));

async function setWorshipSongMark(request: FastifyRequest<{ Params: { songId: string } }>, reply: FastifyReply, marked: boolean) {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The worship library is unavailable." });
  const user = request.authenticatedUser;
  if (!user || user.isServiceUser) return reply.code(403).send({ error: "A personal account is required to use song marks." });
  if (!validModuleMutation(request, reply)) return reply;
  const departmentId = await activeDepartmentId(request, reply);
  if (!departmentId) return reply;

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (!await lockDepartmentForWrite(client, departmentId)) {
      await client.query("ROLLBACK");
      return reply.code(423).send({ error: "This location is read-only while it is a redundancy standby or fenced site." });
    }
    await lockWorshipSongCategorySettings(client, departmentId);
    const song = await client.query(
      "SELECT 1 FROM worship_songs WHERE department_id=$1 AND id=$2 AND active FOR SHARE", [departmentId, request.params.songId],
    );
    const access = song.rowCount && await client.query(
      `SELECT 1 FROM worship_songs song WHERE song.id=$3 AND ${worshipSongCategoryAccessSql("song", "$1", "$2", "view")}`,
      [departmentId, user.id, request.params.songId],
    );
    if (!access || !access.rowCount) {
      await client.query("ROLLBACK");
      return reply.code(404).send({ error: "Song not found." });
    }
    await client.query(marked
      ? "INSERT INTO worship_song_marks (department_id,user_id,song_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING"
      : "DELETE FROM worship_song_marks WHERE department_id=$1 AND user_id=$2 AND song_id=$3",
    [departmentId, user.id, request.params.songId]);
    await client.query("COMMIT");
    return reply.code(204).send();
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function selectWorshipArrangementDefault(client: PoolClient, songId: string, arrangementId: string) {
  await client.query("UPDATE worship_songs SET default_arrangement_id=$2,updated_at=now() WHERE id=$1 AND default_arrangement_id IS DISTINCT FROM $2::uuid",
    [songId, arrangementId]);
}

app.patch<{ Params: { songId: string; arrangementId: string } }>("/api/worship/songs/:songId/arrangements/:arrangementId/default", {
  schema: { params: { type: "object", required: ["songId", "arrangementId"], properties: {
    songId: { type: "string", format: "uuid" }, arrangementId: { type: "string", format: "uuid" },
  } } },
}, async (request, reply) => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The worship library is unavailable." });
  if (!validModuleMutation(request, reply)) return reply;
  const departmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!departmentId) return reply;
  const { songId, arrangementId } = request.params;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (!await lockDepartmentForWrite(client, departmentId)) {
      await client.query("ROLLBACK");
      return reply.code(423).send({ error: "This location is read-only while it is a redundancy standby or fenced site." });
    }
    const canEdit = await lockWorshipSongForCategoryEdit(client, { departmentId, userId: request.authenticatedUser!.id, songId });
    const arrangement = canEdit && await client.query(
      `SELECT 1 FROM worship_song_arrangements arrangement JOIN worship_songs song ON song.id=arrangement.song_id
        WHERE arrangement.song_id=$1 AND arrangement.id=$2 AND arrangement.active AND song.active FOR SHARE OF arrangement`, [songId, arrangementId],
    );
    if (!arrangement || !arrangement.rowCount) {
      await client.query("ROLLBACK");
      return reply.code(404).send({ error: "An active arrangement for this song was not found." });
    }
    await selectWorshipArrangementDefault(client, songId, arrangementId);
    await client.query("COMMIT");
    return reply.code(204).send();
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
});

const worshipSongIdSchema = { schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } } } as const;

app.delete<{ Params: { id: string } }>("/api/worship/songs/:id", worshipSongIdSchema, async (request, reply): Promise<{ archived: true } | { error: string }> => {
  const changed = await setWorshipSongActive(request, reply, false);
  return changed ? { archived: true } : reply;
});

app.post<{ Params: { id: string } }>("/api/worship/songs/:id/restore", worshipSongIdSchema, async (request, reply): Promise<{ restored: true } | { error: string }> => {
  const changed = await setWorshipSongActive(request, reply, true);
  return changed ? { restored: true } : reply;
});

async function setWorshipSongActive(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply, active: boolean) {
  if (!databaseReady || !pool) {
    reply.code(503).send({ error: "The worship library is unavailable." });
    return false;
  }
  const departmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!departmentId) return false;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (!await lockDepartmentForWrite(client, departmentId)) {
      await client.query("ROLLBACK");
      reply.code(423).send({ error: "This location is read-only while it is a redundancy standby or fenced site." });
      return false;
    }
    const canEdit = await lockWorshipSongForCategoryEdit(client, { departmentId, userId: request.authenticatedUser!.id, songId: request.params.id });
    if (!canEdit) {
      await client.query("ROLLBACK");
      reply.code(404).send({ error: "Song not found." });
      return false;
    }
    const result = await client.query("UPDATE worship_songs SET active=$3,updated_at=now() WHERE id=$1 AND department_id=$2 RETURNING id", [request.params.id, departmentId, active]);
    await client.query("COMMIT");
    if (result.rowCount) return true;
    reply.code(404).send({ error: "Song not found." });
    return false;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

app.get("/api/service-plan-templates/calendar-choices", async (request, reply) => {
  reply.header("Cache-Control", "private, no-store");
  if (!databaseReady || !pool) return reply.code(503).send({ error: "Service-plan templates are unavailable." });
  const departmentId = await activeDepartmentId(request, reply);
  if (!departmentId) return reply;
  return listAgendaTemplateCalendars(pool, departmentId, request);
});

app.get("/api/service-plan-templates", async (request, reply): Promise<ServicePlanTemplate[] | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "Service-plan templates are unavailable." });
  const selectedDepartmentId = await activeDepartmentId(request, reply);
  if (!selectedDepartmentId) return reply;
  reply.header("Cache-Control", "private, no-store");
  const templates = await listServicePlanTemplates(selectedDepartmentId);
  const access = await readWorshipAgendaSongAccess(pool, selectedDepartmentId, request.authenticatedUser!.id, templates.map(template => template.items));
  const visibleTemplates = templates.map(template => ({ ...template, items: sanitizeWorshipAgendaSongs(template.items, access, template.id) }));
  const canManage = request.activeDepartmentRole === "site_admin" || (request.activeDepartmentPermissions ?? []).includes("events_manage");
  if (canManage) return visibleTemplates;
  const categories = await readStaffingCategoryMap(pool, selectedDepartmentId);
  const calendarIds = templates.some(template => template.calendarId)
    ? new Set((await listAgendaTemplateCalendars(pool, selectedDepartmentId, request)).map(calendar => calendar.id))
    : new Set<string>();
  const visible = (position: ServicePosition) => canViewStaffingPosition(categories, position);
  return visibleTemplates.filter(template => !template.calendarId || calendarIds.has(template.calendarId))
    .map(({ eventDefaults: _eventDefaults, revision: _revision, ...template }) => ({ ...template, positions: template.positions.filter(visible),
    items: redactStaffingAgenda(template.items, template.positions, visible) }));
});

app.post<{ Body: ServicePlanTemplateInput }>("/api/service-plan-templates", { schema: {
  body: { ...servicePlanTemplateBodySchema, properties: { ...servicePlanTemplateBodySchema.properties,
    createIfNameAvailable: { enum: [true, false] },
  } },
} }, async (request, reply): Promise<ServicePlanTemplate | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "Service-plan templates are unavailable." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!selectedDepartmentId) return reply;
  if ((request.body.createIfNameAvailable || request.body.calendarId !== undefined || request.body.sermonSeries !== undefined ||
    request.body.eventDefaults?.localResponsibleContactIds !== undefined || request.body.eventDefaults?.delegateStaffing !== undefined) &&
    !validModuleMutation(request, reply)) return reply;
  const saved = await persistServicePlanTemplate(selectedDepartmentId, null, request.body, request);
  if (!saved) return reply.code(400).send({ error: "Could not save this service plan." });
  if ("error" in saved) return reply.code(saved.status).send({ error: saved.error });
  return reply.code(201).send(saved);
});

app.put<{ Params: { id: string }; Body: ServicePlanTemplateInput }>("/api/service-plan-templates/:id", { schema: {
  params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
  body: { ...servicePlanTemplateBodySchema, properties: { ...servicePlanTemplateBodySchema.properties,
    expectedRevision: { type: "string", pattern: "^[0-9a-f]{64}$" },
  } },
} }, async (request, reply): Promise<ServicePlanTemplate | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "Service-plan templates are unavailable." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!selectedDepartmentId) return reply;
  if ((request.body.expectedRevision !== undefined || request.body.calendarId !== undefined || request.body.sermonSeries !== undefined ||
    request.body.eventDefaults?.localResponsibleContactIds !== undefined || request.body.eventDefaults?.delegateStaffing !== undefined) &&
    !validModuleMutation(request, reply)) return reply;
  const saved = await persistServicePlanTemplate(selectedDepartmentId, request.params.id, request.body, request);
  if (!saved) return reply.code(404).send({ error: "Service-plan template not found." });
  if ("error" in saved) return reply.code(saved.status).send({ error: saved.error });
  return saved;
});

app.delete<{ Params: { id: string } }>("/api/service-plan-templates/:id", { schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } } }, async (request, reply): Promise<{ archived: true } | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "Service-plan templates are unavailable." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!selectedDepartmentId) return reply;
  const result = await pool.query("UPDATE service_plan_templates SET active=false,updated_at=now() WHERE id=$1 AND department_id=$2 RETURNING id", [request.params.id, selectedDepartmentId]);
  if (!result.rowCount) return reply.code(404).send({ error: "Service-plan template not found." });
  return { archived: true };
});

app.get("/api/health", async () => ({
  status: databaseReady ? "ok" : "database_unavailable",
  services: { api: "ok", database: databaseReady ? "ok" : "unavailable" },
}));

app.get("/api/public/http-access", async (_request, reply) => {
  reply.header("Cache-Control", "no-store");
  return { mode: httpAccessMode, httpsOrigin: configuredHttpsOrigin() };
});

type LegalContact = { name: string; addressLine: string; postalCode: string; city: string; country: string; email: string };

function legalContactFromRow(row?: Partial<Record<"legal_entity_name" | "legal_address_line" | "legal_postal_code" | "legal_city" | "legal_country" | "legal_contact_email", string | null>>): LegalContact {
  return {
    name: row?.legal_entity_name ?? "",
    addressLine: row?.legal_address_line ?? "",
    postalCode: row?.legal_postal_code ?? "",
    city: row?.legal_city ?? "",
    country: row?.legal_country ?? "",
    email: row?.legal_contact_email ?? "",
  };
}

app.get("/api/public/legal-contact", async (_request, reply) => {
  reply.header("Cache-Control", "no-store");
  if (!databaseReady || !pool || !installationId) return legalContactFromRow();
  const result = await pool.query(
    `SELECT legal_entity_name,legal_address_line,legal_postal_code,legal_city,legal_country,legal_contact_email
       FROM installation_legal_contact WHERE installation_id=$1`, [installationId],
  );
  return legalContactFromRow(result.rows[0]);
});

app.put<{ Body: LegalContact }>("/api/admin/legal-contact", {
  schema: { body: {
    type: "object", additionalProperties: false,
    required: ["name", "addressLine", "postalCode", "city", "country", "email"],
    properties: {
      name: { type: "string", maxLength: 200 },
      addressLine: { type: "string", maxLength: 240 },
      postalCode: { type: "string", maxLength: 30 },
      city: { type: "string", maxLength: 120 },
      country: { type: "string", maxLength: 100 },
      email: { type: "string", maxLength: 254 },
    },
  } },
}, async (request, reply) => {
  reply.header("Cache-Control", "no-store");
  if (!databaseReady || !pool || !installationId) return reply.code(503).send({ error: "The account database is unavailable." });
  if (!requireServerPermission(request, reply, "server_manage") || !validModuleMutation(request, reply)) return reply;
  const contact = Object.fromEntries(Object.entries(request.body).map(([key, value]) => [key, value.trim()])) as LegalContact;
  if (contact.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email)) return reply.code(400).send({ error: "Enter a valid privacy contact email address, or leave it blank." });
  await pool.query(
    `INSERT INTO installation_legal_contact (installation_id,legal_entity_name,legal_address_line,legal_postal_code,legal_city,legal_country,legal_contact_email,updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,now())
     ON CONFLICT (installation_id) DO UPDATE SET
       legal_entity_name=EXCLUDED.legal_entity_name,legal_address_line=EXCLUDED.legal_address_line,
       legal_postal_code=EXCLUDED.legal_postal_code,legal_city=EXCLUDED.legal_city,
       legal_country=EXCLUDED.legal_country,legal_contact_email=EXCLUDED.legal_contact_email,updated_at=now()`,
    [installationId, contact.name, contact.addressLine, contact.postalCode, contact.city, contact.country, contact.email],
  );
  return contact;
});

app.get("/api/public/legal-documents", async (_request, reply) => {
  reply.header("Cache-Control", "no-store");
  if (!databaseReady || !pool || !installationId) return reply.code(503).send({ error: "The legal documents are temporarily unavailable." });
  return { documents: await readInstallationLegalDocuments(pool, installationId, true) };
});

app.get("/api/admin/legal-documents", async (request, reply) => {
  reply.header("Cache-Control", "no-store");
  if (!databaseReady || !pool || !installationId) return reply.code(503).send({ error: "The account database is unavailable." });
  if (!requireServerPermission(request, reply, "server_manage")) return reply;
  const user = request.headers.authorization ? null : await currentUser(cookieValue(request.headers.cookie, sessionCookieNameFor(request)));
  if (!user || !userHasServerPermission(user.role, user.serverPermissions, "server_manage") || user.mustChangePassword || user.confidentialityRequired) {
    return reply.code(403).send({ error: "A current administrator browser session is required." });
  }
  return { documents: await readInstallationLegalDocuments(pool, installationId) };
});

app.put<{ Params: { kind: LegalDocumentKind }; Body: LegalDocumentInput }>("/api/admin/legal-documents/:kind", {
  schema: {
    params: { type: "object", required: ["kind"], properties: { kind: { type: "string", enum: legalDocumentKinds } } },
    body: { type: "object", additionalProperties: false, required: ["expectedRevision", "mode", "text", "externalUrl"], properties: {
      expectedRevision: { type: "integer", minimum: 0, maximum: maxLegalDocumentRevision },
      mode: { type: "string", enum: ["default", "custom", "external", "hidden"] },
      text: { type: "string", maxLength: legalDocumentTextLimit },
      externalUrl: { type: "string", maxLength: legalDocumentUrlLimit },
    } },
  },
}, async (request, reply) => {
  reply.header("Cache-Control", "no-store");
  if (!databaseReady || !pool || !installationId) return reply.code(503).send({ error: "The account database is unavailable." });
  if (!requireServerPermission(request, reply, "server_manage") || !validModuleMutation(request, reply)) return reply;
  const token = cookieValue(request.headers.cookie, sessionCookieNameFor(request));
  const user = request.headers.authorization ? null : await currentUser(token);
  if (!token || !user || !userHasServerPermission(user.role, user.serverPermissions, "server_manage") || user.mustChangePassword || user.confidentialityRequired) {
    return reply.code(403).send({ error: "A current administrator browser session is required." });
  }
  const { kind } = request.params;
  const document = normalizeLegalDocument(kind, request.body);
  if ("error" in document) return reply.code(400).send({ error: document.error });
  const currentInstallation = installationId;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Lock the installation first, matching confidentiality publication and
    // acceptance, then recheck the current actor and exact browser session.
    await client.query("SELECT id FROM installations WHERE id=$1 AND is_current FOR UPDATE", [currentInstallation]);
    const account = await client.query("SELECT id FROM app_users WHERE id=$1 AND is_enabled AND NOT is_service_user AND NOT is_demo_account AND NOT (must_change_password AND can_change_password) AND (role='server_admin' OR 'server_manage'=ANY(server_permissions)) FOR SHARE", [user.id]);
    if (!account.rowCount) { await client.query("ROLLBACK"); return reply.code(403).send({ error: "Account management access changed." }); }
    const session = await client.query(
      `SELECT s.id FROM auth_sessions s JOIN app_users u ON u.id=s.user_id
       WHERE s.user_id=$1 AND s.token_hash=$2 AND s.expires_at>clock_timestamp() AND s.mfa_revision=u.mfa_revision AND account_support_access_allowed(u.id)
         AND ((s.mfa_verified AND u.mfa_secret IS NOT NULL) OR (NOT ${mfaRequirementSql("u")} AND u.mfa_secret IS NULL))
         AND NOT account_confidentiality_required(u.id) FOR SHARE OF s`, [user.id, hashToken(token)],
    );
    if (!session.rowCount) { await client.query("ROLLBACK"); return reply.code(403).send({ error: "A current administrator browser session is required." }); }
    const current = (await readInstallationLegalDocuments(client, currentInstallation)).find(item => item.kind === kind)!;
    if (request.body.expectedRevision !== current.revision) {
      await client.query("ROLLBACK");
      return reply.code(409).send({ error: "The document changed. Reload it before publishing." });
    }
    if (document.mode === current.mode && document.text === current.text && document.externalUrl === current.externalUrl) {
      await client.query("COMMIT");
      return current;
    }
    if (current.revision >= maxLegalDocumentRevision) {
      await client.query("ROLLBACK");
      return reply.code(409).send({ error: "The document cannot be revised further." });
    }
    const updated = await client.query<{ created_at: Date }>(
      `INSERT INTO installation_legal_document_versions(installation_id,kind,revision,mode,text,external_url,actor_user_id)
       VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING created_at`,
      [currentInstallation,kind,current.revision+1,document.mode,document.text,document.externalUrl,user.id],
    );
    await client.query("COMMIT");
    return { kind, revision: current.revision+1, ...document, updatedAt: updated.rows[0].created_at.toISOString() };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
});

async function readContainerMemory() {
  try {
    const [usage, limit] = await Promise.all([
      readFile("/sys/fs/cgroup/memory.current", "utf8"),
      readFile("/sys/fs/cgroup/memory.max", "utf8"),
    ]);
    const [peak, stats] = await Promise.all([
      readFile("/sys/fs/cgroup/memory.peak", "utf8").catch(() => ""),
      readFile("/sys/fs/cgroup/memory.stat", "utf8").catch(() => ""),
    ]);
    const inactiveFile = Number(stats.match(/^inactive_file\s+(\d+)/m)?.[1] ?? 0);
    const usageBytes = Number(usage.trim());
    return {
      usageBytes,
      limitBytes: limit.trim() === "max" ? null : Number(limit.trim()),
      peakBytes: Number(peak.trim()) || null,
      workingSetBytes: Math.max(0, usageBytes - inactiveFile),
    };
  } catch {
    try {
      const [usage, limit] = await Promise.all([
        readFile("/sys/fs/cgroup/memory/memory.usage_in_bytes", "utf8"),
        readFile("/sys/fs/cgroup/memory/memory.limit_in_bytes", "utf8"),
      ]);
      const [peak, stats] = await Promise.all([
        readFile("/sys/fs/cgroup/memory/memory.max_usage_in_bytes", "utf8").catch(() => ""),
        readFile("/sys/fs/cgroup/memory/memory.stat", "utf8").catch(() => ""),
      ]);
      const inactiveFile = Number(stats.match(/^(?:total_)?inactive_file\s+(\d+)/m)?.[1] ?? 0);
      const usageBytes = Number(usage.trim());
      return {
        usageBytes,
        limitBytes: Number(limit.trim()) >= Number.MAX_SAFE_INTEGER ? null : Number(limit.trim()),
        peakBytes: Number(peak.trim()) || null,
        workingSetBytes: Math.max(0, usageBytes - inactiveFile),
      };
    } catch { return null; }
  }
}

async function readSystemMemory() {
  const fallbackTotalBytes = totalmem();
  const fallbackAvailableBytes = freemem();
  try {
    const info = await readFile("/proc/meminfo", "utf8");
    const kibibytes = (key: string) => Number(info.match(new RegExp(`^${key}:\\s+(\\d+)\\s+kB$`, "m"))?.[1] ?? 0);
    const totalBytes = (kibibytes("MemTotal") || fallbackTotalBytes / 1024) * 1024;
    const availableBytes = (kibibytes("MemAvailable") || kibibytes("MemFree") || fallbackAvailableBytes / 1024) * 1024;
    const freeBytes = kibibytes("MemFree") * 1024 || fallbackAvailableBytes;
    const cacheBytes = Math.max(0, kibibytes("Buffers") + kibibytes("Cached") + kibibytes("SReclaimable") - kibibytes("Shmem")) * 1024;
    return { totalBytes, availableBytes, usedBytes: Math.max(0, totalBytes - availableBytes), freeBytes, cacheBytes };
  } catch {
    return {
      totalBytes: fallbackTotalBytes,
      availableBytes: fallbackAvailableBytes,
      usedBytes: Math.max(0, fallbackTotalBytes - fallbackAvailableBytes),
      freeBytes: fallbackAvailableBytes,
      cacheBytes: 0,
    };
  }
}

async function readApplicationDisk() {
  const dataPath = process.env.SMART_CHURCH_DATA_DIR || "/var/lib/smart-church";
  for (const path of [dataPath, process.cwd()]) {
    try {
      const filesystem = await statfs(path);
      const blockSize = Number(filesystem.bsize);
      const totalBytes = Number(filesystem.blocks) * blockSize;
      const availableBytes = Number(filesystem.bavail) * blockSize;
      return { path, totalBytes, usedBytes: Math.max(0, totalBytes - Number(filesystem.bfree) * blockSize), availableBytes };
    } catch { /* Try the application directory when the persistent data volume is not mounted. */ }
  }
  return null;
}

let previousSystemCpuSample: { idle: number; total: number } | null = null;
function readSystemCpuPercent() {
  const current = cpus().reduce((totals, cpu) => {
    const times = cpu.times;
    totals.idle += times.idle;
    totals.total += times.user + times.nice + times.sys + times.idle + times.irq;
    return totals;
  }, { idle: 0, total: 0 });
  const previous = previousSystemCpuSample;
  previousSystemCpuSample = current;
  if (!previous) return null;
  const elapsedTotal = current.total - previous.total;
  if (elapsedTotal <= 0) return null;
  const idleDelta = current.idle - previous.idle;
  return Math.max(0, Math.min(100, Math.round((elapsedTotal - idleDelta) / elapsedTotal * 100)));
}

app.get("/api/admin/diagnostics", async (request, reply) => {
  const canView = hasServerPermission(request, "server_view");
  const canTroubleshoot = hasServerPermission(request, "server_troubleshoot");
  if (!canView && !canTroubleshoot) {
    return reply.code(403).send({ error: "Server diagnostics permission required." });
  }
  const memory = process.memoryUsage();
  const containerMemory = await readContainerMemory();
  const applicationDisk = await readApplicationDisk();
  const systemMemory = await readSystemMemory();
  return {
    capturedAt: new Date().toISOString(),
    runtime: {
      uptimeSeconds: Math.floor(process.uptime()),
      memory: { rssBytes: memory.rss, heapUsedBytes: memory.heapUsed, heapTotalBytes: memory.heapTotal, externalBytes: memory.external, arrayBuffersBytes: memory.arrayBuffers },
      containerMemory,
      systemMemory,
      cpuPercent: readSystemCpuPercent(),
      applicationDisk,
    },
    workers: runtimeWorkerDiagnostics(),
    logs: recentRuntimeLogs(500),
  };
});

app.post<{ Params: { id: string } }>("/api/admin/workers/:id/restart", { schema: {
  params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", minLength: 1, maxLength: 120 } } },
} }, async (request, reply) => {
  if (!requireServerPermission(request, reply, "server_troubleshoot")) return reply;
  if (!validModuleMutation(request, reply)) return reply;
  try {
    if (!await restartRuntimeWorker(request.params.id)) return reply.code(404).send({ error: "This worker does not support restart controls." });
    return reply.code(202).send({ accepted: true });
  } catch (error) {
    return reply.code(409).send({ error: error instanceof Error ? error.message : "The worker could not be restarted." });
  }
});

registerConfidentialityRoutes(app, {
  getDatabase: () => databaseReady && pool && installationId ? { pool, installationId } : null,
  currentBrowserUser: request => currentUser(cookieValue(request.headers.cookie,sessionCookieNameFor(request))),
  browserSessionHash: request => {
    const token = cookieValue(request.headers.cookie,sessionCookieNameFor(request));
    return !request.headers.authorization && token && /^[A-Za-z0-9_-]{40,60}$/.test(token) ? hashToken(token) : null;
  },
  validateMutation: validModuleMutation,
  onPolicyChanged: () => realtime.disconnectAll(),
});

const privacyConsentRouteContext = {
  getDatabase: () => databaseReady && pool && installationId ? { pool, installationId } : null,
  currentBrowserUser: (request: FastifyRequest) => currentUser(cookieValue(request.headers.cookie,sessionCookieNameFor(request))),
  browserSessionHash: (request: FastifyRequest) => {
    const token = cookieValue(request.headers.cookie,sessionCookieNameFor(request));
    return !request.headers.authorization && token && /^[A-Za-z0-9_-]{40,60}$/.test(token) ? hashToken(token) : null;
  },
  validateMutation: validModuleMutation,
};
registerPrivacyConsentAdminRoutes(app, privacyConsentRouteContext);
registerPrivacySwitches(app, privacyConsentRouteContext);
registerPrivacyConsentPromptRoutes(app, {
  ...privacyConsentRouteContext,
  activeDepartment: (request,reply) => activeDepartmentId(request,reply),
  lockDepartmentForWrite,
});
registerSupportAdministrationRoutes(app, {
  ...privacyConsentRouteContext,
  reauthenticate: async (request,reply,user,password,code,sessionHash) => {
    const actor=await currentUser(cookieValue(request.headers.cookie,sessionCookieNameFor(request)));
    if (!actor || actor.id!==user.id) {reply.code(403).send({error:"A current administrator browser session is required."});return null;}
    const passwordHash=await mfaPasswordHash(actor,password,reply);
    if(!passwordHash)return null;
    const verified=await verifyMfaForSensitiveAction(pool!,actor.id,passwordHash,actor.mfaRevision,code,sessionHash);
    if(verified.status!=="verified"){sendMfaFailure(reply,verified);return null;}
    return {passwordHash:verified.passwordHash,mfaRevision:actor.mfaRevision};
  },
  disconnectUser: userId=>{realtime.disconnectUser(userId);disconnectSupportStreams(userId);},
});

app.get("/api/auth/status", async (request, reply): Promise<AuthStatus | { error: string }> => {
  reply.header("Cache-Control", "no-store");
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The account database is unavailable." });
  const user = await currentUser(cookieValue(request.headers.cookie, sessionCookieNameFor(request)));
  const count = await pool.query("SELECT count(*)::int AS total FROM app_users");
  const signupCandidates = await pool.query<{ id: string; name: string }>(
    `SELECT department.id,department.name FROM departments department
       JOIN department_self_signup_settings settings ON settings.department_id=department.id AND settings.enabled=true
      WHERE department.installation_id=(SELECT id FROM installations WHERE is_current=true) ORDER BY department.name`,
  );
  const signupAvailability = await Promise.all(signupCandidates.rows.map(async (site) =>
    await emailConnector.isConfigured(site.id) ? site : null,
  ));
  const selfSignupSites = signupAvailability.filter((site): site is { id: string; name: string } => site !== null);
  return {
    setupRequired: count.rows[0].total === 0,
    authenticated: user !== null,
    confidentialityRequired: user?.confidentialityRequired ?? false,
    demoMode: demoModeEnabled,
    selfSignupEnabled: selfSignupSites.length > 0,
    selfSignupSites,
    httpAccessMode,
    httpsOrigin: configuredHttpsOrigin(),
    ...(count.rows[0].total === 0 ? { setupLocation: departmentName } : {}),
    ...(user ? { csrfToken: moduleCsrfToken(cookieValue(request.headers.cookie, sessionCookieNameFor(request))!) } : {}),
    ...(user ? { user } : {}),
  };
});

app.post<{ Body: { role: DemoRole } }>("/api/demo/login", {
  schema: { body: { type: "object", additionalProperties: false, required: ["role"], properties: { role: { type: "string", enum: [...demoRoles] } } } },
}, async (request, reply): Promise<{ user: AuthenticatedUser } | { error: string }> => {
  reply.header("Cache-Control", "no-store");
  if (!demoModeEnabled || !databaseReady || !pool) return reply.code(404).send({ error: "Not found." });
  const origin = request.headers.origin;
  if (origin && origin !== `${request.protocol}://${request.headers.host}`) return reply.code(403).send({ error: "Sign in from the demo website." });
  const attempt = demoLoginAttempts.get(request.ip);
  const now = Date.now();
  if (attempt && attempt.resetAt > now && attempt.count >= 30) return reply.code(429).send({ error: "Too many demo sign-in attempts. Try again later." });
  const activeAttempt = attempt && attempt.resetAt > now ? attempt : { count: 0, resetAt: now + 60_000 };
  demoLoginAttempts.set(request.ip, { count: activeAttempt.count + 1, resetAt: activeAttempt.resetAt });
  if (demoLoginAttempts.size > maxFailedLoginBuckets) {
    for (const [key, bucket] of demoLoginAttempts) if (bucket.resetAt <= now || demoLoginAttempts.size > maxFailedLoginBuckets) demoLoginAttempts.delete(key);
  }
  const accountId = demoAccountId(request.body.role);
  const result = await pool.query(
    `SELECT id,email,username,display_name,role,server_permissions,must_change_password,can_change_password,date_time_format,language,language_is_custom,menu_preferences,password_hash,is_enabled,is_service_user
       FROM app_users WHERE id=$1 AND is_demo_account=true`, [accountId],
  );
  const row = result.rows[0];
  if (!row || !row.is_enabled || row.is_service_user) return reply.code(503).send({ error: "The demo account is unavailable." });
  const user: AuthenticatedUser = { id: row.id, email: row.email, username: row.username, displayName: row.display_name, role: row.role, mustChangePassword: row.must_change_password && row.can_change_password, canChangePassword: row.can_change_password, dateTimeFormat: row.date_time_format, language: row.language, languageIsCustom: row.language_is_custom, menuPreferences: row.menu_preferences, serverPermissions: serverPermissionsForUser(row.role, row.server_permissions) };
  if (!await createSession(user.id, request, reply, request.protocol === "https", row.password_hash)) return reply.code(503).send({ error: "The demo account is unavailable." });
  return { user: { ...user, confidentialityRequired: false } };
});

app.get("/api/auth/api-key", async (request, reply) => {
  reply.header("Cache-Control", "no-store");
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The account database is unavailable." });
  const user = await currentUser(cookieValue(request.headers.cookie, sessionCookieNameFor(request)));
  if (!user) return reply.code(401).send({ error: "Sign in to continue." });
  if (!userHasServerPermission(user.role, user.serverPermissions, "server_api")) return reply.code(403).send({ error: "API access permission is required." });
  const result = await pool.query("SELECT api_key_hash IS NOT NULL AS enabled FROM app_users WHERE id=$1", [user.id]);
  return { enabled: Boolean(result.rows[0]?.enabled) };
});

app.get("/api/auth/service-users", async (request, reply) => {
  reply.header("Cache-Control", "no-store");
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The account database is unavailable." });
  const user = await currentUser(cookieValue(request.headers.cookie, sessionCookieNameFor(request)));
  if (!user) return reply.code(401).send({ error: "Sign in to continue." });
  const result = await pool.query(
    `SELECT id, display_name, api_key_hash IS NOT NULL AS api_key_enabled
       FROM app_users WHERE is_service_user=true AND service_user_owner_id=$1
      ORDER BY lower(display_name), lower(username)`,
    [user.id],
  );
  return result.rows.map((row) => ({ id: row.id, displayName: row.display_name, apiKeyEnabled: row.api_key_enabled }));
});

app.post("/api/auth/api-key", async (request, reply) => {
  reply.header("Cache-Control", "no-store");
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The account database is unavailable." });
  if (!validModuleMutation(request, reply)) return reply;
  const user = await currentUser(cookieValue(request.headers.cookie, sessionCookieNameFor(request)));
  if (!user) return reply.code(401).send({ error: "Sign in to continue." });
  if (!userHasServerPermission(user.role, user.serverPermissions, "server_api")) return reply.code(403).send({ error: "API access permission is required." });
  if (user.mustChangePassword) return reply.code(403).send({ error: "Change your password before continuing." });
  const apiKey = newApiKey();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // A derived policy mutation can revoke sessions without changing the
    // account row. Read the exact cookie in a fresh statement after locking.
    await client.query("SELECT id FROM app_users WHERE id=$1 FOR UPDATE", [user.id]);
    const updated = await client.query(
      `UPDATE app_users SET api_key_hash=$2 WHERE id=$1 AND mfa_revision=$3 AND is_enabled AND NOT is_service_user
         AND NOT account_confidentiality_required(app_users.id) AND account_support_access_allowed(app_users.id)
         AND NOT (must_change_password AND can_change_password)
         AND (role='server_admin' OR COALESCE('server_api'=ANY(server_permissions),false))
         AND EXISTS (SELECT 1 FROM auth_sessions s WHERE s.user_id=app_users.id AND s.token_hash=$4 AND s.expires_at>clock_timestamp()
           AND s.mfa_revision=app_users.mfa_revision AND ((s.mfa_verified AND app_users.mfa_secret IS NOT NULL) OR (NOT ${mfaRequirementSql("app_users")} AND app_users.mfa_secret IS NULL)))`,
      [user.id, hashToken(apiKey), user.mfaRevision, hashToken(cookieValue(request.headers.cookie, sessionCookieNameFor(request))!)],
    );
    if (!updated.rowCount) {
      await client.query("ROLLBACK");
      return reply.code(401).send({ error: "Sign in to continue." });
    }
    await client.query("COMMIT");
    return { enabled: true, apiKey };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    if ((error as { code?: string }).code === "55000") return reply.code(423).send({ error: "This linked account is read-only." });
    throw error;
  } finally { client.release(); }
});

app.delete("/api/auth/api-key", async (request, reply) => {
  reply.header("Cache-Control", "no-store");
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The account database is unavailable." });
  if (!validModuleMutation(request, reply)) return reply;
  const user = await currentUser(cookieValue(request.headers.cookie, sessionCookieNameFor(request)));
  if (!user) return reply.code(401).send({ error: "Sign in to continue." });
  if (!userHasServerPermission(user.role, user.serverPermissions, "server_api")) return reply.code(403).send({ error: "API access permission is required." });
  await pool.query("UPDATE app_users SET api_key_hash=NULL WHERE id=$1", [user.id]);
  return { enabled: false };
});

app.put<{ Body: { mode: HttpAccessMode } }>("/api/admin/web-settings/http-access", {
  schema: {
    body: {
      type: "object", additionalProperties: false, required: ["mode"],
      properties: { mode: { type: "string", enum: ["none", "warning", "redirect"] } },
    },
  },
}, async (request, reply) => {
  if (!databaseReady || !pool || !installationId) return reply.code(503).send({ error: "The account database is unavailable." });
  if (!requireServerPermission(request, reply, "server_manage") || !validModuleMutation(request, reply)) return reply;
  const httpsOrigin = configuredHttpsOrigin();
  if (request.body.mode === "redirect" && !httpsOrigin) return reply.code(400).send({ error: "Configure the public HTTPS origin before enabling HTTPS redirects." });
  await pool.query(
    `INSERT INTO installation_http_settings (installation_id, access_mode, updated_at)
     VALUES ($1, $2, now())
     ON CONFLICT (installation_id) DO UPDATE SET access_mode = EXCLUDED.access_mode, updated_at = now()`,
    [installationId, request.body.mode],
  );
  httpAccessMode = request.body.mode;
  return { mode: httpAccessMode, httpsOrigin };
});

app.post<{ Body: CreateAdminAccount }>("/api/auth/setup", {
  schema: {
    body: {
      type: "object",
      additionalProperties: false,
      required: ["setupCode", "location", "email", "username", "displayName", "password"],
      properties: {
        setupCode: { type: "string", minLength: 8, maxLength: 80 },
        location: { type: "string", minLength: 1, maxLength: 120 },
        email: { type: "string", minLength: 3, maxLength: 254, pattern: "^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$" },
        username: { type: "string", minLength: 3, maxLength: 32, pattern: "^[A-Za-z0-9][A-Za-z0-9._-]{2,31}$" },
        displayName: { type: "string", minLength: 1, maxLength: 100 },
        password: { type: "string", minLength: 1, maxLength: 128 },
      },
    },
  },
}, async (request, reply): Promise<{ user: AuthenticatedUser } | { error: string }> => {
  reply.header("Cache-Control", "no-store");
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The account database is unavailable." });
  if (!setupCodeMatches(request.body.setupCode)) return reply.code(403).send({ error: "The one-time setup code is not valid. Check the local Core API terminal." });

  const email = request.body.email.trim().toLocaleLowerCase("en-US");
  const username = request.body.username.trim().toLocaleLowerCase("en-US");
  const location = request.body.location.trim();
  const displayName = request.body.displayName.trim();
  if (!location) return reply.code(400).send({ error: "Enter the church location." });
  if (!displayName) return reply.code(400).send({ error: "Enter your name." });
  const passwordHash = hashPassword(request.body.password);
  const client = await pool.connect();
  let user: AuthenticatedUser;
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(1196571730, 1)");
    const existing = await client.query("SELECT id FROM app_users LIMIT 1");
    if (existing.rowCount) {
      await client.query("ROLLBACK");
      firstRunSetupCode = null;
      return reply.code(409).send({ error: "The initial server administrator has already been created." });
    }
    const department = await client.query(
      `UPDATE departments
          SET name = $2,
              enabled_modules = CASE
                WHEN lower(trim($2)) = 'steffisburg' THEN
                  CASE WHEN 'video-steffisburg' = ANY(enabled_modules)
                    THEN array_remove(enabled_modules, 'video')
                    ELSE array_append(array_remove(enabled_modules, 'video'), 'video-steffisburg')
                  END
                ELSE array_remove(array_remove(enabled_modules, 'video'), 'video-steffisburg')
              END,
              updated_at = now()
        WHERE id = $1`,
      [departmentId, location],
    );
    if (!department.rowCount) throw new Error("The configured department could not be found.");
    const result = await client.query(
      `INSERT INTO app_users (id, email, username, display_name, password_hash, role, must_change_password)
       VALUES ($1, $2, $3, $4, $5, 'server_admin', false) RETURNING id, email, username, display_name, role, date_time_format, language, language_is_custom`,
      [randomUUID(), email, username, displayName, passwordHash],
    );
    const row = result.rows[0];
    user = { id: row.id, email: row.email, username: row.username, displayName: row.display_name, role: row.role, mustChangePassword: false, dateTimeFormat: row.date_time_format, language: row.language, languageIsCustom: row.language_is_custom, serverPermissions: allServerPermissions };
    await client.query(
      "INSERT INTO department_memberships (user_id, department_id, role) VALUES ($1, $2, 'site_admin')",
      [user.id, departmentId],
    );
    await client.query("COMMIT");
    firstRunSetupCode = null;
  } catch (error) {
    await client.query("ROLLBACK");
    if ((error as { code?: string }).code === "23505") return reply.code(409).send({ error: "An account with this username or email already exists." });
    throw error;
  } finally {
    client.release();
  }
  await createSession(user.id, request, reply, request.protocol === "https");
  return reply.code(201).send({ user: { ...user, confidentialityRequired: await confidentialityRequired(pool,user.id) } });
});

app.post<{ Body: LoginCredentials }>("/api/auth/login", {
  schema: {
    body: {
      type: "object",
      additionalProperties: false,
      required: ["identifier", "password"],
      properties: {
        identifier: { type: "string", minLength: 3, maxLength: 254 },
        password: { type: "string", minLength: 1, maxLength: 128 },
      },
    },
  },
}, async (request, reply) => {
  reply.header("Cache-Control", "no-store");
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The account database is unavailable." });
  const now = Date.now();
  const identifier = request.body.identifier.trim().toLocaleLowerCase("en-US");
  const buckets = [request.ip, `${request.ip}:${createHash("sha256").update(identifier).digest("hex")}`];
  const attempts = buckets.map((key) => failedLogins.get(key));
  if (attempts.some((entry) => entry && entry.resetAt > now && entry.count >= 5)) {
    return reply.code(429).send({ error: "Too many sign-in attempts. Wait 15 minutes and try again." });
  }
  const result = await pool.query(
    "SELECT id, email, username, password_hash, display_name, role, server_permissions, must_change_password, can_change_password, date_time_format, language, language_is_custom, menu_preferences, is_service_user, is_enabled FROM app_users WHERE lower(email) = $1 OR lower(username) = $1",
    [identifier],
  );
  const row = result.rows[0];
  const passwordMatches = verifyPassword(request.body.password, row?.password_hash ?? dummyPasswordHash);
  if (row && passwordMatches && !row.is_enabled && !row.is_service_user) {
    return reply.code(403).send({ error: "User disabeld" });
  }
  if (!row || !passwordMatches || row.is_service_user) {
    for (let index = 0; index < buckets.length; index += 1) {
      const key = buckets[index]!;
      const current = attempts[index] && attempts[index]!.resetAt > now ? attempts[index]! : { count: 0, resetAt: now + 15 * 60_000 };
      failedLogins.set(key, { count: current.count + 1, resetAt: current.resetAt });
    }
    if (failedLogins.size > maxFailedLoginBuckets) {
      for (const [key, entry] of failedLogins) {
        if (entry.resetAt <= now || failedLogins.size > maxFailedLoginBuckets) failedLogins.delete(key);
      }
    }
    return reply.code(401).send({ error: "Username, email, or password is incorrect." });
  }
  for (const key of buckets) failedLogins.delete(key);
  const user: AuthenticatedUser = { id: row.id, ...(row.email ? { email: row.email } : {}), username: row.username, displayName: row.display_name, role: row.role, mustChangePassword: row.must_change_password && row.can_change_password, canChangePassword: row.can_change_password, dateTimeFormat: row.date_time_format, language: row.language, languageIsCustom: row.language_is_custom, menuPreferences: row.menu_preferences, serverPermissions: serverPermissionsForUser(row.role, row.server_permissions) };
  const challenge = await beginMfaChallenge(pool, user.id, row.password_hash, "login");
  if (challenge.status === "challenge") {
    if (challenge.mode === "login") return { mfaChallenge: { token: challenge.token, expiresAt: challenge.expiresAt } };
    return { mfaEnrollment: await mfaEnrollmentResponse(challenge) };
  }
  if (challenge.status !== "not_required") return sendMfaFailure(reply, challenge);
  const session = await createSession(user.id,request,reply,request.protocol==="https",challenge.passwordHash,challenge.mfaRevision,false,challenge.supportGeneration);
  if (!session) {
    return reply.code(401).send({ error: "Username, email, or password is incorrect." });
  }
  const {csrfToken:_csrf,...support} = session;
  return { user: { ...user,...support, mfaEnabled: false, mfaRequired: false, mfaDirectRequired: false, mfaGroupRequired: false, mfaPersonRequired: false, confidentialityRequired: await confidentialityRequired(pool,user.id) } };
});

type EnrollmentChallenge = Extract<MfaChallengeResult, { status: "challenge" }>;
async function mfaEnrollmentResponse(challenge: EnrollmentChallenge) {
  if (!challenge.secret || !challenge.otpauthUri) throw new Error("The authenticator setup challenge is unavailable.");
  return {
    token: challenge.token, expiresAt: challenge.expiresAt, secret: challenge.secret,
    qrCode: await QRCode.toDataURL(challenge.otpauthUri, { width: 256, margin: 2, errorCorrectionLevel: "M" }),
  };
}

function sendMfaFailure(reply: FastifyReply, failure: MfaFailure) {
  if (failure.status === "locked") {
    if (failure.retryAfterSeconds) reply.header("Retry-After", String(failure.retryAfterSeconds));
    return reply.code(429).send({ error: "Too many verification attempts. Try again later." });
  }
  if (failure.status === "unavailable") return reply.code(503).send({ error: "Two-factor authentication is unavailable." });
  if (failure.status === "expired") return reply.code(401).send({ error: "The verification challenge has expired. Start again." });
  if (failure.status === "stale") return reply.code(409).send({ error: "The account or verification challenge has changed. Start again." });
  if (failure.status === "required") return reply.code(409).send({ error: "Two-factor authentication is required for this account." });
  if (failure.status === "already_enabled" || failure.status === "not_enabled") return reply.code(409).send({ error: "The authenticator setting has changed. Refresh the page." });
  return reply.code(401).send({ error: "The verification code or credentials are incorrect." });
}

const mfaCodeSchema = { type: "string", minLength: 1, maxLength: 80 };
const mfaPasswordSchema = { type: "string", minLength: 1, maxLength: 128 };
const mfaTokenSchema = { type: "string", pattern: "^[A-Za-z0-9_-]{40,60}$" };
const mfaCompletionSchema = {
  body: { type: "object", additionalProperties: false, required: ["token", "code"], properties: { token: mfaTokenSchema, code: mfaCodeSchema } },
};
type MfaCompletionBody = { token: string; code: string };
async function finishMfaLogin(request: FastifyRequest<{ Body: MfaCompletionBody }>, reply: FastifyReply, mode: "login" | "required_enrollment") {
  reply.header("Cache-Control", "no-store");
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The account database is unavailable." });
  const result = await completeMfaChallenge(pool, request.body.token, request.body.code, mode);
  if (result.status !== "verified") return sendMfaFailure(reply, result);
  if (mode === "required_enrollment") {realtime.disconnectUser(result.userId);disconnectSupportStreams(result.userId);}
  const account = await pool.query(
    `SELECT id,email,username,display_name,role,server_permissions,must_change_password,can_change_password,date_time_format,language,language_is_custom,menu_preferences,
            ${mfaPolicyColumns("app_users")} FROM app_users
      WHERE id=$1 AND password_hash=$2 AND mfa_revision=$3 AND is_enabled AND NOT is_service_user`,
    [result.userId, result.passwordHash, result.mfaRevision],
  );
  const row = account.rows[0];
  const session = row && await createSession(row.id,request,reply,request.protocol==="https",result.passwordHash,result.mfaRevision,true,result.supportGeneration);
  if (!row || !session) {
    return sendMfaFailure(reply, { status: "stale" });
  }
  const user: AuthenticatedUser = { id: row.id, ...(row.email ? { email: row.email } : {}), username: row.username, displayName: row.display_name, role: row.role, mustChangePassword: row.must_change_password && row.can_change_password, canChangePassword: row.can_change_password, dateTimeFormat: row.date_time_format, language: row.language, languageIsCustom: row.language_is_custom, menuPreferences: row.menu_preferences, serverPermissions: serverPermissionsForUser(row.role, row.server_permissions), ...mfaPolicyFields(row) };
  const {csrfToken:_csrf,...support}=session;
  return { user: { ...user,...support, confidentialityRequired: await confidentialityRequired(pool,user.id) }, ...(result.recoveryCodes ? { recoveryCodes: result.recoveryCodes } : {}) };
}

app.post<{ Body: MfaCompletionBody }>("/api/auth/mfa/complete-login", { schema: mfaCompletionSchema }, (request, reply) => finishMfaLogin(request, reply, "login"));
app.post<{ Body: MfaCompletionBody }>("/api/auth/mfa/complete-enrollment", { schema: mfaCompletionSchema }, (request, reply) => finishMfaLogin(request, reply, "required_enrollment"));

async function mfaSettingsUser(request: FastifyRequest, reply: FastifyReply, mutation = false) {
  reply.header("Cache-Control", "no-store");
  if (!databaseReady || !pool) { reply.code(503).send({ error: "The account database is unavailable." }); return null; }
  const user = await currentUser(cookieValue(request.headers.cookie, sessionCookieNameFor(request)));
  if (!user) { reply.code(401).send({ error: "Sign in to continue." }); return null; }
  if (user.mustChangePassword) { reply.code(403).send({ error: "Change your password before continuing." }); return null; }
  if (mutation && !validModuleMutation(request, reply)) return null;
  return user;
}

async function mfaSettingsMetadata(userId: string) {
  const status = await readMfaStatus(pool!, userId);
  if (!status) return null;
  return { enabled: status.enabled, required: status.required, directRequired: status.directRequired, groupRequired: status.groupRequired, personRequired: status.personRequired, recoveryCodeCount: status.recoveryCodesRemaining, available: status.available, revision: status.revision };
}

async function mfaPasswordHash(user: SessionUser, password: string, reply: FastifyReply) {
  const now = Date.now();
  const key = "mfa-reauth:" + user.id;
  const previous = failedLogins.get(key);
  if (previous && previous.resetAt > now && previous.count >= 5) {
    sendMfaFailure(reply, { status: "locked", retryAfterSeconds: Math.ceil((previous.resetAt - now) / 1000) });
    return null;
  }
  const result = await pool!.query("SELECT password_hash, is_demo_account FROM app_users WHERE id=$1 AND mfa_revision=$2 AND is_enabled AND NOT is_service_user AND account_support_access_allowed(id)", [user.id, user.mfaRevision]);
  const row = result.rows[0];
  const latest = failedLogins.get(key);
  if (latest && latest.resetAt > now && latest.count >= 5) {
    sendMfaFailure(reply, { status: "locked", retryAfterSeconds: Math.ceil((latest.resetAt - now) / 1000) });
    return null;
  }
  if (verifyPassword(password, row?.password_hash ?? dummyPasswordHash) && row && !row.is_demo_account) {
    failedLogins.delete(key);
    return row.password_hash as string;
  }
  const current = latest && latest.resetAt > now ? latest : { count: 0, resetAt: now + 15 * 60_000 };
  failedLogins.set(key, { count: current.count + 1, resetAt: current.resetAt });
  if (failedLogins.size > maxFailedLoginBuckets) {
    for (const [bucket, entry] of failedLogins) if (entry.resetAt <= now || failedLogins.size > maxFailedLoginBuckets) failedLogins.delete(bucket);
  }
  sendMfaFailure(reply, { status: "invalid" });
  return null;
}

app.get("/api/auth/mfa", async (request, reply) => {
  const user = await mfaSettingsUser(request, reply);
  if (!user) return reply;
  const status = await mfaSettingsMetadata(user.id);
  if (!status) return sendMfaFailure(reply, { status: "stale" });
  return status;
});

app.post<{ Body: { password: string } }>("/api/auth/mfa/setup", {
  schema: { body: { type: "object", additionalProperties: false, required: ["password"], properties: { password: mfaPasswordSchema } } },
}, async (request, reply) => {
  const user = await mfaSettingsUser(request, reply, true);
  if (!user) return reply;
  const passwordHash = await mfaPasswordHash(user, request.body.password, reply);
  if (!passwordHash) return reply;
  const result = await beginMfaChallenge(pool!, user.id, passwordHash, "settings", user.mfaRevision, hashToken(cookieValue(request.headers.cookie, sessionCookieNameFor(request))!));
  if (result.status === "not_required") return sendMfaFailure(reply, { status: "stale" });
  if (result.status !== "challenge") return sendMfaFailure(reply, result);
  return mfaEnrollmentResponse(result);
});

async function finishMfaSettings(request: FastifyRequest, reply: FastifyReply, result: MfaVerified | MfaFailure) {
  if (result.status !== "verified") return sendMfaFailure(reply, result);
  realtime.disconnectUser(result.userId);
  disconnectSupportStreams(result.userId);
  const session = await createSession(result.userId,request,reply,request.protocol==="https",result.passwordHash,result.mfaRevision,true,result.supportGeneration);
  if (!session) return sendMfaFailure(reply, { status: "stale" });
  const status = await mfaSettingsMetadata(result.userId);
  if (!status || status.revision !== result.mfaRevision) return sendMfaFailure(reply, { status: "stale" });
  return { ...status, csrfToken: session.csrfToken, ...(result.recoveryCodes ? { recoveryCodes: result.recoveryCodes } : {}) };
}

app.post<{ Body: MfaCompletionBody }>("/api/auth/mfa/enable", { schema: mfaCompletionSchema }, async (request, reply) => {
  const user = await mfaSettingsUser(request, reply, true);
  if (!user) return reply;
  return finishMfaSettings(request, reply, await completeMfaChallenge(pool!, request.body.token, request.body.code, "settings_enrollment", user.id, hashToken(cookieValue(request.headers.cookie, sessionCookieNameFor(request))!)));
});

for (const [path, change] of [["disable", disableMfa], ["recovery-codes", rotateMfaRecoveryCodes]] as const) {
  app.post<{ Body: { password: string; code: string } }>("/api/auth/mfa/" + path, {
    schema: { body: { type: "object", additionalProperties: false, required: ["password", "code"], properties: { password: mfaPasswordSchema, code: mfaCodeSchema } } },
  }, async (request, reply) => {
    const user = await mfaSettingsUser(request, reply, true);
    if (!user) return reply;
    const passwordHash = await mfaPasswordHash(user, request.body.password, reply);
    if (!passwordHash) return reply;
    return finishMfaSettings(request, reply, await change(pool!, user.id, passwordHash, user.mfaRevision, request.body.code, hashToken(cookieValue(request.headers.cookie, sessionCookieNameFor(request))!)));
  });
}

app.post("/api/auth/logout", async (request, reply) => {
  reply.header("Cache-Control", "no-store");
  const token = cookieValue(request.headers.cookie, sessionCookieNameFor(request));
  if (pool && token) {
    const sessionHash = hashToken(token);
    const revoked=await pool.query<{user_id:string}>("DELETE FROM auth_sessions WHERE token_hash=$1 RETURNING user_id",[sessionHash]);
    realtime.disconnectSession(sessionHash);
    if (revoked.rows[0]) disconnectSupportStreams(revoked.rows[0].user_id);
  }
  clearSessionCookie(reply, request.protocol === "https", sessionCookieNameFor(request));
  return { ok: true };
});

app.post<{ Body: { password: string } }>("/api/auth/change-password", {
  schema: {
    body: { type: "object", additionalProperties: false, required: ["password"], properties: { password: { type: "string", minLength: 1, maxLength: 128 } } },
  },
}, async (request, reply): Promise<{ user: AuthenticatedUser } | { error: string }> => {
  reply.header("Cache-Control", "no-store");
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The account database is unavailable." });
  const token = cookieValue(request.headers.cookie, sessionCookieNameFor(request));
  const user = await currentUser(token);
  if (!token || !user) return reply.code(401).send({ error: "Sign in to continue." });
  if (!user.canChangePassword) return reply.code(403).send({ error: "Password changes are disabled for this account." });
  if (request.body.password.length < 12) return reply.code(400).send({ error: "Choose a password with at least 12 characters." });
  const passwordHash = hashPassword(request.body.password);
  const sessionHash = hashToken(token);
  const client = await pool.connect();
  let changedUser: SessionUser | null = null;
  let supportGeneration: string|null = null;
  try {
    await client.query("BEGIN");
    // Account first, session second: MFA enrollment/reset and password resets
    // take the same account lock before they invalidate sessions.
    const { rows: [account] } = await client.query(`
      SELECT id,is_enabled,is_service_user,can_change_password,mfa_revision,account_support_access_allowed(id) AS support_allowed,account_support_access_generation(id) AS support_generation,${mfaPolicyColumns("app_users")} FROM app_users WHERE id=$1 FOR UPDATE`, [user.id]);
    if (!account || !account.is_enabled || account.is_service_user || !account.support_allowed || account.mfa_revision !== user.mfaRevision) {
      await client.query("ROLLBACK");
      return reply.code(401).send({ error: "Sign in to continue." });
    }
    const { rows: [session] } = await client.query(`
      SELECT mfa_verified FROM auth_sessions WHERE user_id=$1 AND token_hash=$2
        AND mfa_revision=$3 AND expires_at>clock_timestamp() AND account_support_access_allowed(user_id) AND account_support_access_generation(user_id) IS NOT DISTINCT FROM $4::text FOR UPDATE`, [user.id, sessionHash, account.mfa_revision,account.support_generation]);
    if (!session || (!(session.mfa_verified && account.mfa_enabled) && (mfaPolicyFields(account).mfaRequired || account.mfa_enabled))) {
      await client.query("ROLLBACK");
      return reply.code(401).send({ error: "Sign in to continue." });
    }
    if (!account.can_change_password) {
      await client.query("ROLLBACK");
      return reply.code(403).send({ error: "Password changes are disabled for this account." });
    }
    const { rows: [row] } = await client.query(
      "UPDATE app_users SET password_hash=$2,must_change_password=false WHERE id=$1 AND account_support_access_allowed(id) AND account_support_access_generation(id) IS NOT DISTINCT FROM $3::text RETURNING id,email,username,display_name,role,server_permissions,date_time_format,language,language_is_custom,menu_preferences",
      [user.id, passwordHash,account.support_generation],
    );
    if (!row) { await client.query("ROLLBACK"); return reply.code(401).send({error:"Sign in to continue."}); }
    supportGeneration=account.support_generation;
    await client.query("DELETE FROM auth_sessions WHERE user_id=$1", [user.id]);
    await client.query("DELETE FROM auth_mfa_pending WHERE user_id=$1", [user.id]);
    await client.query("COMMIT");
    changedUser = {
      id: row.id, ...(row.email ? { email: row.email } : {}), username: row.username, displayName: row.display_name,
      role: row.role, mustChangePassword: false, canChangePassword: account.can_change_password,
      dateTimeFormat: row.date_time_format, language: row.language, languageIsCustom: row.language_is_custom,
      menuPreferences: row.menu_preferences, serverPermissions: serverPermissionsForUser(row.role, row.server_permissions),
      ...mfaPolicyFields(account), mfaRevision: account.mfa_revision,
      mfaVerified: session.mfa_verified,
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    const databaseError = error as { code?: string; message?: string };
    if (databaseError?.code === "55000" && databaseError.message?.includes("read-only")) {
      return reply.code(423).send({ error: "This account is linked to a read-only location." });
    }
    throw error;
  } finally { client.release(); }
  if (!changedUser) return reply.code(401).send({ error: "Sign in to continue." });
  realtime.disconnectUser(changedUser.id);
  disconnectSupportStreams(changedUser.id);
  const { mfaRevision, mfaVerified, ...publicUser } = changedUser;
  const session=await createSession(changedUser.id,request,reply,request.protocol==="https",passwordHash,mfaRevision,mfaVerified,supportGeneration);
  if (!session) {
    return reply.code(401).send({ error: "Sign in to continue." });
  }
  const {csrfToken:_csrf,...support}=session;
  return { user: { ...publicUser,...support, confidentialityRequired: await confidentialityRequired(pool,publicUser.id) } };
});

app.put<{ Body: { dateTimeFormat?: import("@smart-church/contracts").DateTimeFormat; language?: import("@smart-church/contracts").UserLanguage | null; menuPreferences?: import("@smart-church/contracts").UserMenuPreferences } }>("/api/auth/preferences", {
  schema: {
    body: {
      type: "object", additionalProperties: false, minProperties: 1,
      properties: {
        dateTimeFormat: { type: "string", enum: ["DD.MM.YYYY HH:MM", "DD/MM/YYYY HH:MM", "MM/DD/YYYY h:mm AM/PM", "YYYY-MM-DD HH:MM"] },
        language: { anyOf: [{ type: "string", enum: ["en", "de", "fr", "it"] }, { type: "null" }] },
        menuPreferences: {
          type: "object", additionalProperties: false, required: ["order", "hidden", "sections", "hiddenSections", "duplicates"],
          properties: {
            order: { type: "array", maxItems: 500, items: { type: "string", maxLength: 200 } },
            hidden: { type: "array", maxItems: 500, items: { type: "string", maxLength: 200 } },
            sections: { type: "array", maxItems: 100, items: { type: "object", additionalProperties: false, required: ["id", "name", "itemIds"], properties: { id: { type: "string", maxLength: 200 }, name: { type: "string", minLength: 1, maxLength: 40 }, itemIds: { type: "array", maxItems: 500, items: { type: "string", maxLength: 200 } } } } },
            hiddenSections: { type: "array", maxItems: 100, items: { type: "string", maxLength: 200 } },
            duplicates: { type: "array", maxItems: 500, items: { type: "object", additionalProperties: false, required: ["id", "targetId"], properties: { id: { type: "string", maxLength: 200 }, targetId: { type: "string", maxLength: 200 }, parentId: { anyOf: [{ type: "string", maxLength: 200 }, { type: "null" }] } } } },
            startPageId: { anyOf: [{ type: "string", maxLength: 200 }, { type: "null" }] },
          },
        },
      },
    },
  },
}, async (request, reply) => {
  reply.header("Cache-Control", "no-store");
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The account database is unavailable." });
  const user = await currentUser(cookieValue(request.headers.cookie, sessionCookieNameFor(request)));
  if (!user) return reply.code(401).send({ error: "Sign in to continue." });
  if (!validModuleMutation(request, reply)) return;
  await pool.query(
    `UPDATE app_users
        SET date_time_format = COALESCE($2, date_time_format),
            language = CASE WHEN $3 THEN COALESCE($4, language) ELSE language END,
            language_is_custom = CASE WHEN $3 THEN $4 IS NOT NULL ELSE language_is_custom END,
            menu_preferences = CASE WHEN $5 THEN $6::jsonb ELSE menu_preferences END
      WHERE id = $1`,
    [user.id, request.body.dateTimeFormat ?? null, Object.hasOwn(request.body, "language"), request.body.language ?? null, Object.hasOwn(request.body, "menuPreferences"), request.body.menuPreferences ? JSON.stringify(request.body.menuPreferences) : null],
  );
  return { dateTimeFormat: request.body.dateTimeFormat ?? user.dateTimeFormat, language: request.body.language ?? user.language, languageIsCustom: request.body.language === undefined ? user.languageIsCustom : request.body.language !== null, menuPreferences: request.body.menuPreferences ?? user.menuPreferences ?? null };
});

app.get("/api/auth/sessions", async (request, reply) => {
  reply.header("Cache-Control", "no-store");
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The account database is unavailable." });
  const token = cookieValue(request.headers.cookie, sessionCookieNameFor(request));
  const user = await currentUser(token);
  if (!user || !token) return reply.code(401).send({ error: "Sign in to continue." });
  const currentHash = hashToken(token);
  const clientIp = typeof request.ip === "string" && request.ip.length <= 64 ? request.ip : null;
  if (clientIp) await pool.query("UPDATE auth_sessions SET client_ip = $2 WHERE token_hash = $1", [currentHash, clientIp]);
  const result = await pool.query(
    `SELECT id, user_agent, created_at, last_seen_at, expires_at, token_hash, client_ip, dns_name
       FROM auth_sessions WHERE user_id = $1 AND expires_at > now()
       ORDER BY last_seen_at DESC LIMIT 100`,
    [user.id],
  );
  if (clientIp) {
    const currentSession = result.rows.find((row) => row.token_hash === currentHash);
    if (currentSession && !currentSession.dns_name) refreshSessionDnsName(currentSession.id, clientIp);
  }
  return { sessions: result.rows.map((row) => ({
    id: row.id,
    userAgent: row.user_agent,
    ipAddress: demoModeEnabled ? "Hidden in Demo" : row.client_ip,
    dnsName: demoModeEnabled ? "Hidden in Demo" : row.dns_name,
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
    expiresAt: row.expires_at,
    current: row.token_hash === currentHash,
  })) };
});

app.delete<{ Params: { id: string } }>("/api/auth/sessions/:id", {
  schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } },
}, async (request, reply) => {
  reply.header("Cache-Control", "no-store");
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The account database is unavailable." });
  const token = cookieValue(request.headers.cookie, sessionCookieNameFor(request));
  const user = await currentUser(token);
  if (!user || !token) return reply.code(401).send({ error: "Sign in to continue." });
  const revoked = await pool.query(
    "DELETE FROM auth_sessions WHERE id = $1 AND user_id = $2 RETURNING token_hash",
    [request.params.id, user.id],
  );
  if (!revoked.rowCount) return reply.code(404).send({ error: "This sign-in session could not be found." });
  realtime.disconnectSession(revoked.rows[0].token_hash);
  disconnectSupportStreams(user.id);
  const current = revoked.rows[0].token_hash === hashToken(token);
  if (current) clearSessionCookie(reply, request.protocol === "https", sessionCookieNameFor(request));
  return { revoked: true, current };
});

const modulePermissionsSchema = { type: "object", maxProperties: 100, propertyNames: { pattern: "^[a-z0-9][a-z0-9-]{0,63}$" }, additionalProperties: { type: "array", maxItems: 100, uniqueItems: true, items: { type: "string", minLength: 1, maxLength: 80 } } };

const locationAccessBodySchema = {
  type: "object",
  additionalProperties: false,
  required: ["role", "permissions", "modulePermissions"],
  properties: {
    role: { type: "string", enum: ["site_admin", "member"] },
    permissions: { type: "array", uniqueItems: true, items: { type: "string", enum: ["people_view_private", "people_manage", "events_manage", "groups_manage", "resources_manage"] } },
    modulePermissions: modulePermissionsSchema,
  },
};

registerLocationAccessHistory(app, () => databaseReady ? pool : null, (request, reply) => activeDepartmentId(request, reply, true));
registerLocationAccessPreview(app, () => databaseReady ? pool : null, (request, reply) => activeDepartmentId(request, reply, true));

app.get("/api/location-access", async (request, reply) => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The account database is unavailable." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, true);
  if (!selectedDepartmentId) return reply;
  const [location, members, availableUsers] = await Promise.all([
    pool.query("SELECT name FROM departments WHERE id = $1", [selectedDepartmentId]),
    pool.query(
      `SELECT u.id, u.display_name, u.username, u.is_service_user, (u.api_key_hash IS NOT NULL) AS api_key_enabled, m.role, m.permissions, m.video_permissions, m.presenter_permissions, m.module_permissions
         FROM department_memberships m JOIN app_users u ON u.id = m.user_id
        WHERE m.department_id = $1 ORDER BY lower(u.display_name), lower(u.username)`,
      [selectedDepartmentId],
    ),
    pool.query(
      `SELECT u.id, u.display_name, u.username FROM app_users u
        WHERE NOT u.is_service_user AND NOT EXISTS (SELECT 1 FROM department_memberships m WHERE m.department_id = $1 AND m.user_id = u.id)
        ORDER BY lower(u.display_name), lower(u.username)`,
      [selectedDepartmentId],
    ),
  ]);
  return {
    location: location.rows[0]?.name ?? "Location",
    currentUserId: request.authenticatedUser!.id,
    members: members.rows.map((row) => ({ id: row.id, displayName: row.display_name, ...(!row.is_service_user ? { username: row.username } : {}), isServiceUser: row.is_service_user, apiKeyEnabled: row.api_key_enabled, role: row.role, permissions: row.permissions ?? [], modulePermissions: { ...(row.module_permissions ?? {}), "video-steffisburg": row.module_permissions?.["video-steffisburg"] ?? row.module_permissions?.video ?? row.video_permissions ?? [], presenter: row.module_permissions?.presenter ?? row.presenter_permissions ?? [] } })),
    availableUsers: availableUsers.rows.map((row) => ({ id: row.id, displayName: row.display_name, username: row.username })),
  };
});

app.put<{ Params: { userId: string }; Body: { role: "site_admin" | "member"; permissions: LocationPermission[]; modulePermissions: Record<string, string[]> } }>("/api/location-access/:userId", {
  schema: {
    params: { type: "object", required: ["userId"], properties: { userId: { type: "string", format: "uuid" } } },
    body: locationAccessBodySchema,
  },
}, async (request, reply) => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The account database is unavailable." });
  if (!validModuleMutation(request, reply)) return reply;
  const selectedDepartmentId = await activeDepartmentId(request, reply, true);
  if (!selectedDepartmentId) return reply;
  if (request.params.userId.toLowerCase() === request.authenticatedUser!.id.toLowerCase() && request.body.role !== "site_admin") {
    return reply.code(400).send({ error: "You cannot remove your own site administrator access." });
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(locationAccessWriteLock);
    if (!await lockLocationAccessAdministrator(client, selectedDepartmentId, request.authenticatedUser!.id)) {
      await client.query("ROLLBACK");
      return reply.code(403).send({ error: "Site administrator access is required for this action." });
    }
    const target = await client.query<{ id: string; display_name: string; support_managed:boolean }>("SELECT id,display_name,support_managed FROM app_users WHERE id=$1 FOR UPDATE", [request.params.userId]);
    if (!target.rowCount) {
      await client.query("ROLLBACK");
      return reply.code(404).send({ error: "This account could not be found on this server." });
    }
    if (target.rows[0].support_managed && request.body.role==="site_admin") {
      await client.query("ROLLBACK");
      return reply.code(409).send({error:"Managed support operators can only have member-level location access."});
    }
    const current = await readLocationAccessGrants(client, request.params.userId, selectedDepartmentId);
    if (current[0]?.role === "site_admin" && request.body.role !== "site_admin") {
      const administrators = await client.query("SELECT count(*)::int AS total FROM department_memberships WHERE department_id = $1 AND role = 'site_admin'", [selectedDepartmentId]);
      if (administrators.rows[0].total <= 1) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "Keep at least one site administrator for this location." });
      }
    }
    const permissions = request.body.role === "site_admin" ? [] : request.body.permissions;
    const modulePermissions = request.body.role === "site_admin" ? {} : request.body.modulePermissions;
    const videoPermissions = modulePermissions["video-steffisburg"] ?? modulePermissions.video ?? [];
    const presenterPermissions = modulePermissions.presenter ?? [];
    await client.query(
      `INSERT INTO department_memberships (user_id, department_id, role, permissions, video_permissions, presenter_permissions, module_permissions)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (user_id, department_id) DO UPDATE
         SET role = EXCLUDED.role, permissions = EXCLUDED.permissions,
             video_permissions = EXCLUDED.video_permissions, presenter_permissions = EXCLUDED.presenter_permissions,
             module_permissions = EXCLUDED.module_permissions`,
      [request.params.userId, selectedDepartmentId, request.body.role, permissions, videoPermissions, presenterPermissions, JSON.stringify(modulePermissions)],
    );
    await recordLocationAccessChanges(client, request.authenticatedUser!, { id: target.rows[0].id, displayName: target.rows[0].display_name },
      "location_access", current, await readLocationAccessGrants(client, request.params.userId, selectedDepartmentId));
    await client.query("COMMIT");
    const user = await pool.query("SELECT id, display_name, username FROM app_users WHERE id = $1", [request.params.userId]);
    if (!user.rows[0]) return reply.code(404).send({ error: "This account could not be found on this server." });
    return { member: { id: user.rows[0].id, displayName: user.rows[0].display_name, username: user.rows[0].username, role: request.body.role, permissions, modulePermissions } };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
});

app.delete<{ Params: { userId: string } }>("/api/location-access/:userId", {
  schema: { params: { type: "object", required: ["userId"], properties: { userId: { type: "string", format: "uuid" } } } },
}, async (request, reply) => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The account database is unavailable." });
  if (!validModuleMutation(request, reply)) return reply;
  const selectedDepartmentId = await activeDepartmentId(request, reply, true);
  if (!selectedDepartmentId) return reply;
  if (request.params.userId.toLowerCase() === request.authenticatedUser!.id.toLowerCase()) return reply.code(400).send({ error: "Ask another site administrator to remove your location access." });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(locationAccessWriteLock);
    if (!await lockLocationAccessAdministrator(client, selectedDepartmentId, request.authenticatedUser!.id)) {
      await client.query("ROLLBACK");
      return reply.code(403).send({ error: "Site administrator access is required for this action." });
    }
    const before = await readLocationAccessGrants(client, request.params.userId, selectedDepartmentId);
    if (!before.length) {
      await client.query("ROLLBACK");
      return reply.code(404).send({ error: "This user does not have access to this location." });
    }
    if (before[0].role === "site_admin") {
      const administrators = await client.query("SELECT count(*)::int AS total FROM department_memberships WHERE department_id = $1 AND role = 'site_admin'", [selectedDepartmentId]);
      if (administrators.rows[0].total <= 1) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "Keep at least one site administrator for this location." });
      }
    }
    const target = await client.query<{ display_name: string }>("SELECT display_name FROM app_users WHERE id=$1", [request.params.userId]);
    await client.query("DELETE FROM department_memberships WHERE department_id = $1 AND user_id = $2", [selectedDepartmentId, request.params.userId]);
    await recordLocationAccessChanges(client, request.authenticatedUser!, { id: request.params.userId, displayName: target.rows[0]?.display_name ?? "Deleted account" },
      "location_access", before, []);
    await client.query("COMMIT");
    return { id: request.params.userId };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
});

app.get("/api/users", async (request, reply): Promise<SiteUser[] | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The account database is unavailable." });
  if (!requireServerPermission(request, reply, "server_manage")) return reply;
  const result = await pool.query(
    `SELECT u.id, u.last_active_at, u.email, u.username, u.display_name, u.first_name, u.last_name, to_char(u.birthday, 'DD:MM:YYYY') AS birthday,
            u.street, u.street_number, u.postal_code, u.city, u.role AS account_role, u.server_permissions, u.is_service_user,
            u.service_user_owner_id, owner.display_name AS service_user_owner_name,
            u.api_key_hash IS NOT NULL AS api_key_enabled,
            u.admin_note, u.is_enabled, u.can_change_password,
            ${mfaPolicyColumns("u")}, u.mfa_revision,
            memberships.memberships,
            phones.phone_numbers, relations.relationships
       FROM app_users u
       LEFT JOIN app_users owner ON owner.id=u.service_user_owner_id
       LEFT JOIN LATERAL (
         SELECT COALESCE(json_agg(json_build_object('departmentId', m.department_id, 'role', m.role, 'contactId', m.contact_id, 'permissions', m.permissions, 'videoPermissions', m.video_permissions, 'presenterPermissions', m.presenter_permissions, 'modulePermissions', m.module_permissions)), '[]'::json) AS memberships
           FROM department_memberships m WHERE m.user_id = u.id
       ) memberships ON true
       LEFT JOIN LATERAL (
         SELECT COALESCE(json_agg(json_build_object('label', p.label, 'number', p.number) ORDER BY p.position), '[]'::json) AS phone_numbers
           FROM user_phone_numbers p WHERE p.user_id = u.id
       ) phones ON true
       LEFT JOIN LATERAL (
         SELECT COALESCE(json_agg(json_build_object('relatedUserId', r.related_user_id, 'relatedUserName', related.display_name, 'relationship', r.relationship) ORDER BY related.display_name), '[]'::json) AS relationships
           FROM user_relationships r JOIN app_users related ON related.id = r.related_user_id
          WHERE r.user_id = u.id
       ) relations ON true
      WHERE NOT u.is_service_user OR $1 = 'server_admin'
      ORDER BY u.display_name, u.email`,
    [request.authenticatedUser?.role],
  );
  return result.rows.map((row) => ({ id: row.id, lastActiveAt: row.last_active_at ? new Date(row.last_active_at).toISOString() : null, ...(!row.is_service_user && row.email ? { email: row.email } : {}), ...(!row.is_service_user ? { username: row.username } : {}), displayName: row.display_name, ...(row.first_name ? { firstName: row.first_name } : {}), ...(row.last_name ? { lastName: row.last_name } : {}), ...(row.birthday ? { birthday: row.birthday } : {}), ...(row.street ? { street: row.street } : {}), ...(row.street_number ? { streetNumber: row.street_number } : {}), ...(row.postal_code ? { postalCode: row.postal_code } : {}), ...(row.city ? { city: row.city } : {}), phoneNumbers: row.phone_numbers, relationships: row.is_service_user ? [] : row.relationships, accountRole: row.account_role, serverPermissions: row.server_permissions ?? [], isServiceUser: row.is_service_user, apiKeyEnabled: row.api_key_enabled, serviceUserOwnerId: row.service_user_owner_id ?? undefined, serviceUserOwnerName: row.service_user_owner_name ?? undefined, adminNote: row.admin_note ?? "", isEnabled: row.is_enabled, canChangePassword: row.can_change_password, ...mfaPolicyFields(row), mfaRevision: row.mfa_revision, memberships: row.memberships }));
});

const mfaAdminParams = { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } };
const mfaRevisionSchema = { type: "integer", minimum: 0, maximum: 2147483647 };
async function mfaAdminUser(request: FastifyRequest, reply: FastifyReply, targetId: string, reset = false) {
  const actor = await mfaSettingsUser(request, reply, true);
  if (!actor) return null;
  if (actor.role !== "server_admin" && (reset || !actor.serverPermissions.includes("server_manage"))) {
    reply.code(403).send({ error: "Account security management access is required." }); return null;
  }
  const target = await pool!.query("SELECT role,is_service_user,is_demo_account FROM app_users WHERE id=$1", [targetId]);
  const row = target.rows[0];
  if (!row || row.is_service_user || row.is_demo_account) {
    reply.code(404).send({ error: "This interactive account could not be found." }); return null;
  }
  if (row.role === "server_admin" && actor.role !== "server_admin") {
    reply.code(403).send({ error: "Only a Server Administrator can manage an installation administrator's authenticator." }); return null;
  }
  if (reset && actor.id === targetId) {
    reply.code(400).send({ error: "Use your own account settings to manage your authenticator." }); return null;
  }
  return actor;
}

app.put<{ Params: { id: string }; Body: { required: boolean; expectedRevision: number } }>("/api/users/:id/mfa-required", {
  config: { realtimeBroadcast: false },
  schema: { params: mfaAdminParams, body: { type: "object", additionalProperties: false, required: ["required", "expectedRevision"], properties: { required: { type: "boolean" }, expectedRevision: mfaRevisionSchema } } },
}, async (request, reply) => {
  const actor = await mfaAdminUser(request, reply, request.params.id);
  if (!actor) return reply;
  const result = await setMfaRequired(pool!, request.params.id, request.body.required, request.body.expectedRevision, actor.id, actor.mfaRevision, hashToken(cookieValue(request.headers.cookie, sessionCookieNameFor(request))!));
  if (result.status !== "updated") return sendMfaFailure(reply, result);
  if (result.mfaRevision !== request.body.expectedRevision) {realtime.disconnectUser(request.params.id);disconnectSupportStreams(request.params.id);}
  return mfaSettingsMetadata(request.params.id);
});

app.post<{ Params: { id: string }; Body: { expectedRevision: number; password: string; code?: string } }>("/api/users/:id/mfa-reset", {
  config: { realtimeBroadcast: false },
  schema: { params: mfaAdminParams, body: { type: "object", additionalProperties: false, required: ["expectedRevision", "password"], properties: { expectedRevision: mfaRevisionSchema, password: mfaPasswordSchema, code: mfaCodeSchema } } },
}, async (request, reply) => {
  const actor = await mfaAdminUser(request, reply, request.params.id, true);
  if (!actor) return reply;
  const passwordHash = await mfaPasswordHash(actor, request.body.password, reply);
  if (!passwordHash) return reply;
  const verified = await verifyMfaForSensitiveAction(pool!, actor.id, passwordHash, actor.mfaRevision, request.body.code, hashToken(cookieValue(request.headers.cookie, sessionCookieNameFor(request))!));
  if (verified.status !== "verified") return sendMfaFailure(reply, verified);
  const result = await resetMfa(pool!, request.params.id, request.body.expectedRevision, actor.id, actor.mfaRevision, verified.passwordHash, hashToken(cookieValue(request.headers.cookie, sessionCookieNameFor(request))!));
  if (result.status !== "updated") return sendMfaFailure(reply, result);
  realtime.disconnectUser(request.params.id);
    disconnectSupportStreams(request.params.id);
  return mfaSettingsMetadata(request.params.id);
});

app.post<{ Params: { id: string }; Body: { enabled: boolean } }>("/api/users/:id/api-key", {
  schema: {
    params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
    body: { type: "object", additionalProperties: false, required: ["enabled"], properties: { enabled: { type: "boolean" } } },
  },
}, async (request, reply) => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The account database is unavailable." });
  const target = await pool.query("SELECT is_service_user, service_user_owner_id FROM app_users WHERE id=$1", [request.params.id]);
  if (!target.rowCount || !target.rows[0].is_service_user) return reply.code(404).send({ error: "This service user could not be found." });
  const isOwner = target.rows[0].service_user_owner_id === request.authenticatedUser?.id;
  if (request.authenticatedUser?.role !== "server_admin" && !isOwner) {
    const departmentIdForAdmin = await activeDepartmentId(request, reply, true);
    if (!departmentIdForAdmin) return reply;
    const membership = await pool.query("SELECT 1 FROM department_memberships WHERE user_id=$1 AND department_id=$2", [request.params.id, departmentIdForAdmin]);
    if (!membership.rowCount) return reply.code(404).send({ error: "This service user was not found at this location." });
  }
  if (!request.body.enabled) {
    await pool.query("UPDATE app_users SET api_key_hash=NULL WHERE id=$1", [request.params.id]);
    return { enabled: false };
  }
  const apiKey = newApiKey();
  const issued = await pool.query(
    `WITH eligible_actor AS (
       SELECT id FROM app_users WHERE id=$3 AND is_enabled AND NOT support_managed FOR SHARE
     ) UPDATE app_users SET api_key_hash=$2 FROM eligible_actor WHERE app_users.id=$1`,
    [request.params.id,hashToken(apiKey),request.authenticatedUser!.id],
  );
  if (!issued.rowCount) return reply.code(403).send({error:"Managed support operators cannot issue service-user credentials."});
  return { enabled: true, apiKey };
});

app.get("/api/people-options", async (request, reply) => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The account database is unavailable." });
  if (!requireServerPermission(request, reply, "server_manage")) return reply;
  const result = await pool.query(
    `SELECT id, department_id, first_name, last_name, email, source_system
       FROM contacts ORDER BY department_id, lower(last_name), lower(first_name)`,
  );
  return result.rows.map((row) => ({
    id: row.id, departmentId: row.department_id, firstName: row.first_name, lastName: row.last_name,
    ...(row.email ? { email: row.email } : {}), ...(row.source_system === "churchtools" ? { importedFrom: "churchtools" as const } : {}),
  }));
});

const phoneNumbersSchema = {
  type: "array",
  maxItems: 10,
  items: {
    type: "object",
    additionalProperties: false,
    required: ["label", "number"],
    properties: {
      label: { type: "string", enum: ["home", "mobile", "work", "work_mobile"] },
      number: { type: "string", minLength: 1, maxLength: 32 },
    },
  },
};

const relationshipsSchema = {
  type: "array",
  maxItems: 100,
  items: {
    type: "object",
    additionalProperties: false,
    required: ["relatedUserId", "relationship"],
    properties: {
      relatedUserId: { type: "string", format: "uuid" },
      relationship: { type: "string", enum: ["spouse", "parent", "child", "sibling", "guardian", "ward", "other"] },
    },
  },
};

function cleanPhoneNumbers(numbers: UserPhoneNumber[] | undefined) {
  return (numbers ?? []).map((phone) => ({ label: phone.label, number: phone.number.trim() }));
}

async function insertUserPhoneNumbers(client: { query: (text: string, values?: unknown[]) => Promise<unknown> }, userId: string, numbers: UserPhoneNumber[]) {
  for (const [position, phone] of numbers.entries()) {
    if (!phone.number) continue;
    await client.query(
      "INSERT INTO user_phone_numbers (user_id, position, label, number) VALUES ($1, $2, $3, $4)",
      [userId, position, phone.label, phone.number],
    );
  }
}

const inverseRelationship: Record<UserRelationshipKind, UserRelationshipKind> = {
  spouse: "spouse",
  parent: "child",
  child: "parent",
  sibling: "sibling",
  guardian: "ward",
  ward: "guardian",
  other: "other",
};

async function replaceUserRelationships(client: PoolClient, userId: string, relationships: UserRelationshipInput[]) {
  await client.query("SELECT pg_advisory_xact_lock(1196571730, 3)");
  const relatedIds = relationships.map((relationship) => relationship.relatedUserId);
  if (new Set(relatedIds).size !== relatedIds.length || relatedIds.includes(userId)) return "Choose each related user once and do not select this account.";
  if (relatedIds.length) {
    const found = await client.query("SELECT id FROM app_users WHERE id = ANY($1::uuid[]) AND is_service_user=false", [relatedIds]);
    if (found.rowCount !== relatedIds.length) return "One of the selected users could not be found.";
  }
  await client.query("DELETE FROM user_relationships WHERE user_id = $1 OR related_user_id = $1", [userId]);
  for (const relationship of relationships) {
    await client.query(
      "INSERT INTO user_relationships (user_id, related_user_id, relationship) VALUES ($1, $2, $3), ($2, $1, $4)",
      [userId, relationship.relatedUserId, relationship.relationship, inverseRelationship[relationship.relationship]],
    );
  }
  return null;
}

async function readUserRelationships(client: PoolClient, userId: string) {
  const result = await client.query(
    `SELECT r.related_user_id, u.display_name, r.relationship
       FROM user_relationships r JOIN app_users u ON u.id = r.related_user_id
      WHERE r.user_id = $1 ORDER BY u.display_name`,
    [userId],
  );
  return result.rows.map((row) => ({ relatedUserId: row.related_user_id, relatedUserName: row.display_name, relationship: row.relationship as UserRelationshipKind }));
}

app.post<{ Body: CreateSiteUser }>("/api/users", {
  schema: {
    body: {
      type: "object",
      additionalProperties: false,
      required: ["accountRole", "memberships"],
      properties: {
        email: { type: "string", minLength: 3, maxLength: 254, pattern: "^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$" },
        username: { type: "string", minLength: 3, maxLength: 32, pattern: "^[A-Za-z0-9][A-Za-z0-9._-]{2,31}$" },
        displayName: { type: "string", minLength: 1, maxLength: 100 },
        firstName: { type: "string", minLength: 1, maxLength: 80 },
        lastName: { type: "string", minLength: 1, maxLength: 80 },
        birthday: { type: "string", pattern: "^\\d{2}:\\d{2}:\\d{4}$" },
        street: { type: "string", maxLength: 160 },
        streetNumber: { type: "string", maxLength: 24 },
        postalCode: { type: "string", maxLength: 20 },
        city: { type: "string", maxLength: 100 },
        phoneNumbers: phoneNumbersSchema,
        relationships: relationshipsSchema,
        password: { type: "string", minLength: 1, maxLength: 128 },
        accountRole: { type: "string", enum: ["server_admin", "user"] },
        serverPermissions: { type: "array", uniqueItems: true, items: { type: "string", enum: ["server_view", "server_troubleshoot", "server_manage", "server_api"] } },
        isServiceUser: { type: "boolean" },
        serviceUserOwnerId: { type: "string", format: "uuid" },
        adminNote: { type: "string", maxLength: 2000 },
        isEnabled: { type: "boolean" },
        canChangePassword: { type: "boolean" },
        memberships: {
          type: "array", maxItems: 100,
          items: { type: "object", additionalProperties: false, required: ["departmentId", "role"], properties: { departmentId: { type: "string", format: "uuid" }, role: { type: "string", enum: ["site_admin", "member"] }, contactId: { type: "string", format: "uuid" }, permissions: { type: "array", uniqueItems: true, items: { type: "string", enum: ["people_view_private", "people_manage", "events_manage", "groups_manage", "resources_manage"] } }, videoPermissions: { type: "array", uniqueItems: true, items: { type: "string", enum: ["video_basic", "streaming_operator", "stream_admin", "routing_user", "routing_admin"] } }, presenterPermissions: { type: "array", uniqueItems: true, items: { type: "string", enum: ["editor", "operator", "admin"] } }, modulePermissions: modulePermissionsSchema } },
        },
      },
    },
  },
}, async (request, reply): Promise<SiteUser | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The account database is unavailable." });
  if (!requireServerPermission(request, reply, "server_manage")) return reply;
  const isServiceUser = Boolean(request.body.isServiceUser);
  const firstName = request.body.firstName?.trim() || null;
  const lastName = request.body.lastName?.trim() || null;
  const displayName = isServiceUser ? request.body.displayName?.trim() ?? "" : [firstName, lastName].filter(Boolean).join(" ");
  const email = isServiceUser ? null : request.body.email?.trim().toLocaleLowerCase("en-US") || null;
  const username = isServiceUser ? `service_${randomUUID().replace(/-/g, "").slice(0, 12)}` : request.body.username?.trim().toLocaleLowerCase("en-US") ?? "";
  const birthday = request.body.birthday?.trim() || undefined;
  const street = request.body.street?.trim() || null;
  const streetNumber = request.body.streetNumber?.trim() || null;
  const postalCode = request.body.postalCode?.trim() || null;
  const city = request.body.city?.trim() || null;
  const phoneNumbers = cleanPhoneNumbers(request.body.phoneNumbers);
  const accountRole = request.body.accountRole;
  const relationships = isServiceUser ? [] : request.body.relationships ?? [];
  const serviceUserOwnerId = isServiceUser ? request.body.serviceUserOwnerId ?? request.authenticatedUser!.id : null;
  const adminNote = request.body.adminNote?.trim() || null;
  const isEnabled = request.body.isEnabled ?? true;
  const canChangePassword = !isServiceUser && (request.body.canChangePassword ?? true);
  const serverPermissions = accountRole === "user" ? request.body.serverPermissions ?? [] : [];
  const memberships = request.body.memberships;
  if (!displayName || (!isServiceUser && (!firstName || !lastName))) return reply.code(400).send({ error: isServiceUser ? "Enter the service user's name." : "Enter the user's first and last name." });
  if (!isServiceUser && !request.body.password) return reply.code(400).send({ error: "Enter an initial password." });
  if (!isServiceUser && canChangePassword && request.body.password!.length < 12) return reply.code(400).send({ error: "Choose a password with at least 12 characters." });
  if (!validBirthday(birthday)) return reply.code(400).send({ error: "Enter a valid birthday as DD:MM:YYYY." });
  if (accountRole === "server_admin" && request.authenticatedUser?.role !== "server_admin") {
    return reply.code(403).send({ error: "Only a Server Administrator can grant Server Administrator access." });
  }
  if (isServiceUser && (accountRole !== "user" || request.authenticatedUser?.role !== "server_admin")) {
    return reply.code(403).send({ error: "Only a Server Administrator can create a service user." });
  }
  if (serverPermissions.length && request.authenticatedUser?.role !== "server_admin") {
    return reply.code(403).send({ error: "Only a Server Administrator can assign installation permissions." });
  }
  if (accountRole === "user" && !isServiceUser && memberships.length === 0) {
    return reply.code(400).send({ error: "Assign a local user to at least one site." });
  }
  if (new Set(memberships.map((membership) => membership.departmentId)).size !== memberships.length) {
    return reply.code(400).send({ error: "Choose each location only once." });
  }
  const id = randomUUID();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (accountRole === "server_admin") await client.query("SELECT pg_advisory_xact_lock(1196571730, 2)");
    await client.query(locationAccessWriteLock);
    if (serviceUserOwnerId) {
      const owner = await client.query("SELECT id FROM app_users WHERE id=$1 AND is_service_user=false AND NOT support_managed FOR SHARE", [serviceUserOwnerId]);
      if (!owner.rowCount) { await client.query("ROLLBACK"); return reply.code(400).send({ error: "Choose an existing non-service user as the owner." }); }
    }
    const user = await client.query(
      `INSERT INTO app_users (id, email, username, display_name, first_name, last_name, password_hash, role, birthday, street, street_number, postal_code, city, must_change_password, server_permissions, is_service_user, service_user_owner_id, admin_note, is_enabled, can_change_password)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::date, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
       RETURNING id, email, username, display_name, first_name, last_name, to_char(birthday, 'DD:MM:YYYY') AS birthday, street, street_number, postal_code, city, server_permissions, is_service_user, service_user_owner_id, admin_note, is_enabled, can_change_password`,
      [id, email, username, displayName, isServiceUser ? null : firstName, isServiceUser ? null : lastName, hashPassword(isServiceUser ? randomBytes(48).toString("base64url") : request.body.password!), accountRole, birthdayToIso(birthday), street, streetNumber, postalCode, city, canChangePassword, serverPermissions, isServiceUser, serviceUserOwnerId, adminNote, isEnabled, canChangePassword],
    );
    for (const membership of memberships) {
      if (membership.contactId) {
        const person = await client.query("SELECT id FROM contacts WHERE id=$1 AND department_id=$2", [membership.contactId, membership.departmentId]);
        if (!person.rowCount) { await client.query("ROLLBACK"); return reply.code(400).send({ error: "The linked person must belong to the selected site." }); }
      }
      const modulePermissions = membership.role === "site_admin" ? {} : {
        ...(membership.modulePermissions ?? {}),
        "video-steffisburg": membership.videoPermissions ?? membership.modulePermissions?.["video-steffisburg"] ?? membership.modulePermissions?.video ?? [],
        presenter: membership.presenterPermissions ?? membership.modulePermissions?.presenter ?? [],
      };
      await client.query(
        "INSERT INTO department_memberships (user_id, department_id, role, contact_id, permissions, video_permissions, presenter_permissions, module_permissions) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
        [id, membership.departmentId, membership.role, membership.contactId ?? null, membership.permissions ?? [], membership.videoPermissions ?? [], membership.presenterPermissions ?? [], JSON.stringify(modulePermissions)],
      );
    }
    if (!isServiceUser && memberships[0]) await enqueuePrivacyNotice(client,{departmentId:memberships[0].departmentId,userId:id,email});
    await insertUserPhoneNumbers(client, id, phoneNumbers);
    const relationshipError = await replaceUserRelationships(client, id, relationships);
    if (relationshipError) {
      await client.query("ROLLBACK");
      return reply.code(400).send({ error: relationshipError });
    }
    await recordLocationAccessChanges(client, request.authenticatedUser!, { id, displayName }, "server_accounts", [], await readLocationAccessGrants(client, id));
    const policy = (await client.query(`SELECT ${mfaPolicyColumns("app_users")},mfa_revision FROM app_users WHERE id=$1`, [id])).rows[0];
    await client.query("COMMIT");
    const row = user.rows[0];
    return reply.code(201).send({ id: row.id, ...(!row.is_service_user && row.email ? { email: row.email } : {}), ...(!row.is_service_user ? { username: row.username } : {}), displayName: row.display_name, ...(row.first_name ? { firstName: row.first_name } : {}), ...(row.last_name ? { lastName: row.last_name } : {}), ...(row.birthday ? { birthday: row.birthday } : {}), ...(row.street ? { street: row.street } : {}), ...(row.street_number ? { streetNumber: row.street_number } : {}), ...(row.postal_code ? { postalCode: row.postal_code } : {}), ...(row.city ? { city: row.city } : {}), phoneNumbers, relationships: isServiceUser ? [] : await readUserRelationships(client, id), accountRole, serverPermissions: row.server_permissions ?? [], isServiceUser: row.is_service_user, apiKeyEnabled: false, serviceUserOwnerId: row.service_user_owner_id, adminNote: row.admin_note ?? "", isEnabled: row.is_enabled, canChangePassword: row.can_change_password, ...mfaPolicyFields(policy), mfaRevision: policy.mfa_revision, memberships });
  } catch (error) {
    await client.query("ROLLBACK");
    if ((error as { code?: string }).code === "23505") return reply.code(409).send({ error: "An account with this username or email already exists, or the selected person is already linked to another account." });
    if ((error as { code?: string }).code === "23503") return reply.code(400).send({ error: "One of the selected locations no longer exists." });
    throw error;
  } finally {
    client.release();
  }
});

app.put<{ Params: { id: string }; Body: Pick<CreateSiteUser, "email" | "username" | "displayName" | "firstName" | "lastName" | "birthday" | "street" | "streetNumber" | "postalCode" | "city" | "phoneNumbers" | "relationships" | "memberships"> & { accountRole?: CreateSiteUser["accountRole"]; serverPermissions?: CreateSiteUser["serverPermissions"]; isServiceUser?: boolean; serviceUserOwnerId?: string; adminNote?: string; isEnabled?: boolean; canChangePassword?: boolean } }>("/api/users/:id", {
  schema: {
    params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
    body: {
      type: "object", additionalProperties: false, required: ["memberships"],
      properties: {
        email: { type: "string", minLength: 3, maxLength: 254, pattern: "^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$" },
        username: { type: "string", minLength: 3, maxLength: 32, pattern: "^[A-Za-z0-9][A-Za-z0-9._-]{2,31}$" },
        displayName: { type: "string", minLength: 1, maxLength: 100 },
        firstName: { type: "string", minLength: 1, maxLength: 80 },
        lastName: { type: "string", minLength: 1, maxLength: 80 },
        birthday: { type: "string", pattern: "^\\d{2}:\\d{2}:\\d{4}$" },
        street: { type: "string", maxLength: 160 },
        streetNumber: { type: "string", maxLength: 24 },
        postalCode: { type: "string", maxLength: 20 },
        city: { type: "string", maxLength: 100 },
        accountRole: { type: "string", enum: ["server_admin", "user"] },
        serverPermissions: { type: "array", uniqueItems: true, items: { type: "string", enum: ["server_view", "server_troubleshoot", "server_manage", "server_api"] } },
        isServiceUser: { type: "boolean" },
        serviceUserOwnerId: { type: "string", format: "uuid" },
        adminNote: { type: "string", maxLength: 2000 },
        isEnabled: { type: "boolean" },
        canChangePassword: { type: "boolean" },
        phoneNumbers: phoneNumbersSchema,
        relationships: relationshipsSchema,
        memberships: {
          type: "array", maxItems: 100,
          items: {
            type: "object", additionalProperties: false, required: ["departmentId", "role"],
            properties: {
              departmentId: { type: "string", format: "uuid" },
              role: { type: "string", enum: ["site_admin", "member"] },
              contactId: { type: "string", format: "uuid" },
              permissions: { type: "array", uniqueItems: true, items: { type: "string", enum: ["people_view_private", "people_manage", "events_manage", "groups_manage", "resources_manage"] } },
              videoPermissions: { type: "array", uniqueItems: true, items: { type: "string", enum: ["video_basic", "streaming_operator", "stream_admin", "routing_user", "routing_admin"] } },
              presenterPermissions: { type: "array", uniqueItems: true, items: { type: "string", enum: ["editor", "operator", "admin"] } },
              modulePermissions: modulePermissionsSchema,
            },
          },
        },
      },
    },
  },
}, async (request, reply): Promise<SiteUser | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The account database is unavailable." });
  if (!requireServerPermission(request, reply, "server_manage")) return reply;
  const birthday = request.body.birthday?.trim() || undefined;
  const street = request.body.street?.trim() || null;
  const streetNumber = request.body.streetNumber?.trim() || null;
  const postalCode = request.body.postalCode?.trim() || null;
  const city = request.body.city?.trim() || null;
  const phoneNumbers = cleanPhoneNumbers(request.body.phoneNumbers);
  let relationships = request.body.relationships ?? [];
  const memberships = request.body.memberships;
  if (!validBirthday(birthday)) return reply.code(400).send({ error: "Enter a valid birthday as DD:MM:YYYY." });
  if (request.params.id === request.authenticatedUser?.id && memberships.length === 0) {
    return reply.code(400).send({ error: "Keep at least one site membership on your own account." });
  }
  if (new Set(memberships.map((membership) => membership.departmentId)).size !== memberships.length) {
    return reply.code(400).send({ error: "Choose each location only once." });
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(1196571730, 2)");
    await client.query(locationAccessWriteLock);
    const current = await client.query("SELECT role, is_service_user, is_demo_account, support_managed, server_permissions, service_user_owner_id, is_enabled, can_change_password, email, username, display_name, first_name, last_name, mfa_required, account_group_mfa_required(id) AS mfa_group_required, account_person_mfa_required(id) AS mfa_person_required, mfa_secret IS NOT NULL AS mfa_enabled FROM app_users WHERE id = $1 FOR UPDATE", [request.params.id]);
    if (!current.rowCount) {
      await client.query("ROLLBACK");
      return reply.code(404).send({ error: "This local user could not be found." });
    }
    if (current.rows[0].is_demo_account) {
      await client.query("ROLLBACK");
      return reply.code(403).send({ error: "Demo accounts are managed by the public demo and cannot be changed." });
    }
    if (current.rows[0].is_service_user && request.authenticatedUser?.role !== "server_admin") {
      await client.query("ROLLBACK");
      return reply.code(404).send({ error: "This local user could not be found." });
    }
    const accountRole = request.body.accountRole ?? current.rows[0].role;
    const isEnabled = request.body.isEnabled ?? current.rows[0].is_enabled;
    if (!isEnabled && request.params.id === request.authenticatedUser?.id) {
      await client.query("ROLLBACK");
      return reply.code(400).send({ error: "You cannot disable your own account." });
    }
    const isServiceUser = accountRole === "server_admin" ? false : request.body.isServiceUser ?? current.rows[0].is_service_user;
    if (current.rows[0].support_managed && (accountRole==="server_admin" || isServiceUser
        || (request.body.serverPermissions??current.rows[0].server_permissions??[]).includes("server_manage")
        || memberships.some(membership=>membership.role==="site_admin"))) {
      await client.query("ROLLBACK");
      return reply.code(409).send({error:"Managed support operators must remain personal member-level accounts without server management permissions."});
    }
    if (isServiceUser && (mfaPolicyFields(current.rows[0]).mfaRequired || current.rows[0].mfa_enabled)) {
      await client.query("ROLLBACK");
      return reply.code(409).send({ error: "Remove the account's two-factor requirement and authenticator before converting it into a service user." });
    }
    const canChangePassword = isServiceUser ? false : request.body.canChangePassword ?? current.rows[0].can_change_password;
    const legacyNameParts = (request.body.displayName?.trim() || current.rows[0].display_name).split(/\s+/);
    const firstName = isServiceUser ? null : request.body.firstName?.trim() || current.rows[0].first_name || legacyNameParts[0] || null;
    const lastName = isServiceUser ? null : request.body.lastName?.trim() || current.rows[0].last_name || legacyNameParts.slice(1).join(" ") || null;
    const displayName = isServiceUser
      ? request.body.displayName?.trim() || current.rows[0].display_name
      : [firstName, lastName].filter(Boolean).join(" ");
    const email = isServiceUser ? null : request.body.email === undefined ? current.rows[0].email : request.body.email.trim().toLocaleLowerCase("en-US") || null;
    const username = isServiceUser
      ? current.rows[0].is_service_user ? current.rows[0].username : `service_${randomUUID().replace(/-/g, "").slice(0, 12)}`
      : request.body.username?.trim().toLocaleLowerCase("en-US") || current.rows[0].username;
    if (!displayName || (!isServiceUser && (!firstName || !lastName))) {
      await client.query("ROLLBACK");
      return reply.code(400).send({ error: isServiceUser ? "Enter the service user's name." : "Enter the user's first and last name." });
    }
    const serviceUserOwnerId = isServiceUser
      ? request.body.serviceUserOwnerId ?? current.rows[0].service_user_owner_id ?? request.authenticatedUser!.id
      : null;
    if (isServiceUser && (!serviceUserOwnerId || serviceUserOwnerId === request.params.id)) {
      await client.query("ROLLBACK");
      return reply.code(400).send({ error: "Choose a valid owner for this service user." });
    }
    if (isServiceUser) relationships = [];
    if (accountRole !== current.rows[0].role && request.authenticatedUser?.role !== "server_admin") {
      await client.query("ROLLBACK");
      return reply.code(403).send({ error: "Only a Server Administrator can change an account's installation role." });
    }
    if (request.body.serverPermissions?.length && request.authenticatedUser?.role !== "server_admin") {
      await client.query("ROLLBACK");
      return reply.code(403).send({ error: "Only a Server Administrator can assign installation permissions." });
    }
    if ((request.body.isServiceUser !== undefined || request.body.serviceUserOwnerId !== undefined) && request.authenticatedUser?.role !== "server_admin") {
      await client.query("ROLLBACK");
      return reply.code(403).send({ error: "Only a Server Administrator can change service-user status or owner." });
    }
    if (serviceUserOwnerId) {
      const owner = await client.query("SELECT id FROM app_users WHERE id=$1 AND is_service_user=false AND NOT support_managed FOR SHARE", [serviceUserOwnerId]);
      if (!owner.rowCount) { await client.query("ROLLBACK"); return reply.code(400).send({ error: "Choose an existing non-service user as the owner." }); }
    }
    if (current.rows[0].role === "server_admin" && accountRole !== "server_admin") {
      const admins = await client.query("SELECT count(*)::int AS total FROM app_users WHERE role = 'server_admin'");
      if (admins.rows[0].total <= 1) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "The last Server Administrator account cannot be removed." });
      }
    }
    if (current.rows[0].role === "server_admin" && current.rows[0].is_enabled && !isEnabled) {
      const admins = await client.query("SELECT count(*)::int AS total FROM app_users WHERE role = 'server_admin' AND is_enabled=true");
      if (admins.rows[0].total <= 1) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "The last enabled Server Administrator account cannot be disabled." });
      }
    }
    const updated = await client.query(
      `UPDATE app_users SET email = $2, username = $3, display_name = $4, first_name = $19, last_name = $20, birthday = $5::date,
              street = $6, street_number = $7, postal_code = $8, city = $9, role = $10,
              server_permissions = CASE WHEN $11 THEN $12::TEXT[] ELSE server_permissions END,
              is_service_user = CASE WHEN $11 THEN $13 ELSE is_service_user END,
              mfa_failed_attempts = CASE WHEN $11 AND $13 THEN 0 ELSE mfa_failed_attempts END,
              mfa_locked_until = CASE WHEN $11 AND $13 THEN NULL ELSE mfa_locked_until END,
              service_user_owner_id = CASE WHEN $11 THEN $14::UUID ELSE service_user_owner_id END,
              admin_note = CASE WHEN $15 THEN $16::TEXT ELSE admin_note END,
              is_enabled = CASE WHEN $17 THEN $18 ELSE is_enabled END,
              can_change_password = $21,
              must_change_password = CASE WHEN $21 THEN must_change_password ELSE false END,
              api_key_hash = CASE WHEN ($17 AND NOT $18) OR ($11 AND ($13 IS DISTINCT FROM is_service_user OR $14::UUID IS DISTINCT FROM service_user_owner_id OR (NOT $13 AND (role = 'server_admin' OR 'server_api' = ANY(server_permissions)) AND NOT ($10 = 'server_admin' OR 'server_api' = ANY($12::TEXT[]))))) THEN NULL ELSE api_key_hash END
        WHERE id = $1
         RETURNING id, last_active_at, email, username, display_name, first_name, last_name, to_char(birthday, 'DD:MM:YYYY') AS birthday,
                  street, street_number, postal_code, city, role, server_permissions, is_service_user, service_user_owner_id,
                   api_key_hash IS NOT NULL AS api_key_enabled, admin_note, is_enabled, can_change_password,
                   mfa_required,mfa_secret IS NOT NULL AS mfa_enabled,mfa_revision`,
      [request.params.id, email, username, displayName, birthdayToIso(isServiceUser ? undefined : birthday), isServiceUser ? null : street, isServiceUser ? null : streetNumber, isServiceUser ? null : postalCode, isServiceUser ? null : city, accountRole, request.authenticatedUser?.role === "server_admin", accountRole === "user" ? request.body.serverPermissions ?? [] : [], isServiceUser, serviceUserOwnerId, request.body.adminNote !== undefined, request.body.adminNote?.trim() || null, request.body.isEnabled !== undefined, isEnabled, firstName, lastName, canChangePassword],
    );
    if (!updated.rowCount) {
      await client.query("ROLLBACK");
      return reply.code(404).send({ error: "This local user could not be found." });
    }
    const previousAccess = await readLocationAccessGrants(client, request.params.id);
    const modulePermissionsByDepartment = new Map(previousAccess.map((membership) => [membership.department_id, membership.module_permissions ?? {}]));
    await client.query("DELETE FROM department_memberships WHERE user_id=$1 AND department_id<>ALL($2::uuid[])", [request.params.id,memberships.map(membership=>membership.departmentId)]);
    await client.query("DELETE FROM user_phone_numbers WHERE user_id = $1", [request.params.id]);
    await insertUserPhoneNumbers(client, request.params.id, phoneNumbers);
    const relationshipError = await replaceUserRelationships(client, request.params.id, relationships);
    if (relationshipError) {
      await client.query("ROLLBACK");
      return reply.code(400).send({ error: relationshipError });
    }
    for (const membership of memberships) {
      if (membership.contactId) {
        const person = await client.query("SELECT id FROM contacts WHERE id=$1 AND department_id=$2", [membership.contactId, membership.departmentId]);
        if (!person.rowCount) { await client.query("ROLLBACK"); return reply.code(400).send({ error: "The linked person must belong to the selected site." }); }
      }
      const preservedModulePermissions = membership.modulePermissions ?? modulePermissionsByDepartment.get(membership.departmentId) ?? {};
      const modulePermissions = membership.role === "site_admin" ? {} : {
        ...preservedModulePermissions,
        "video-steffisburg": membership.videoPermissions ?? preservedModulePermissions["video-steffisburg"] ?? preservedModulePermissions.video ?? [],
        presenter: membership.presenterPermissions ?? preservedModulePermissions.presenter ?? [],
      };
      await client.query(
        `INSERT INTO department_memberships (user_id, department_id, role, contact_id, permissions, video_permissions, presenter_permissions, module_permissions)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(user_id,department_id) DO UPDATE SET
          role=EXCLUDED.role,contact_id=EXCLUDED.contact_id,permissions=EXCLUDED.permissions,video_permissions=EXCLUDED.video_permissions,
          presenter_permissions=EXCLUDED.presenter_permissions,module_permissions=EXCLUDED.module_permissions`,
        [request.params.id, membership.departmentId, membership.role, membership.contactId ?? null, membership.permissions ?? [], membership.videoPermissions ?? [], membership.presenterPermissions ?? [], JSON.stringify(modulePermissions)],
      );
    }
    if (updated.rows[0].is_service_user || !updated.rows[0].is_enabled) {
      await client.query("DELETE FROM auth_sessions WHERE user_id=$1", [request.params.id]);
      await client.query("DELETE FROM auth_mfa_pending WHERE user_id=$1", [request.params.id]);
    }
    await recordLocationAccessChanges(client, request.authenticatedUser!, { id: request.params.id, displayName }, "server_accounts", previousAccess,
      await readLocationAccessGrants(client, request.params.id));
    await client.query("COMMIT");
    const policy = (await client.query(`SELECT ${mfaPolicyColumns("app_users")},mfa_revision,api_key_hash IS NOT NULL AS api_key_enabled FROM app_users WHERE id=$1`, [request.params.id])).rows[0];
    realtime.disconnectUser(request.params.id);
    disconnectSupportStreams(request.params.id);
    const row = updated.rows[0];
    return { id: row.id, lastActiveAt: row.last_active_at ? new Date(row.last_active_at).toISOString() : null, ...(!row.is_service_user && row.email ? { email: row.email } : {}), ...(!row.is_service_user ? { username: row.username } : {}), displayName: row.display_name, ...(row.first_name ? { firstName: row.first_name } : {}), ...(row.last_name ? { lastName: row.last_name } : {}), ...(row.birthday ? { birthday: row.birthday } : {}), ...(row.street ? { street: row.street } : {}), ...(row.street_number ? { streetNumber: row.street_number } : {}), ...(row.postal_code ? { postalCode: row.postal_code } : {}), ...(row.city ? { city: row.city } : {}), phoneNumbers, relationships: row.is_service_user ? [] : await readUserRelationships(client, request.params.id), accountRole: row.role, serverPermissions: row.server_permissions ?? [], isServiceUser: row.is_service_user, apiKeyEnabled: policy.api_key_enabled, serviceUserOwnerId: row.service_user_owner_id ?? undefined, adminNote: row.admin_note ?? "", isEnabled: row.is_enabled, canChangePassword: row.can_change_password, ...mfaPolicyFields(policy), mfaRevision: policy.mfa_revision, memberships };
  } catch (error) {
    await client.query("ROLLBACK");
    if ((error as { code?: string }).code === "23505") return reply.code(409).send({ error: "An account with this username or email already exists, or the selected person is already linked to another account." });
    if ((error as { code?: string }).code === "23503") return reply.code(400).send({ error: "One of the selected locations no longer exists." });
    throw error;
  } finally {
    client.release();
  }
});

app.delete<{ Params: { id: string } }>("/api/users/:id", {
  schema: {
    params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
  },
}, async (request, reply): Promise<{ id: string } | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The account database is unavailable." });
  if (!requireServerPermission(request, reply, "server_manage")) return reply;
  if (request.params.id === request.authenticatedUser?.id) {
    return reply.code(400).send({ error: "You cannot delete your own account." });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(1196571730, 2)");
    await client.query(locationAccessWriteLock);
    const target = await client.query("SELECT id, role, is_service_user, is_demo_account, display_name FROM app_users WHERE id = $1 FOR UPDATE", [request.params.id]);
    if (!target.rowCount) {
      await client.query("ROLLBACK");
      return reply.code(404).send({ error: "This local user could not be found." });
    }
    if (target.rows[0].is_demo_account) {
      await client.query("ROLLBACK");
      return reply.code(403).send({ error: "Demo accounts are managed by the public demo and cannot be deleted." });
    }
    if (target.rows[0].is_service_user && request.authenticatedUser?.role !== "server_admin") {
      await client.query("ROLLBACK");
      return reply.code(404).send({ error: "This local user could not be found." });
    }
    if (target.rows[0].role === "server_admin" && request.authenticatedUser?.role !== "server_admin") {
      await client.query("ROLLBACK");
      return reply.code(403).send({ error: "Only a Server Administrator can delete an installation administrator." });
    }
    if (target.rows[0].role === "server_admin") {
      const admins = await client.query("SELECT count(*)::int AS total FROM app_users WHERE role = 'server_admin'");
      if (admins.rows[0].total <= 1) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "The last Server Administrator account cannot be deleted." });
      }
    }
    const previousAccess = await readLocationAccessGrants(client, request.params.id);
    await client.query("DELETE FROM app_users WHERE id = $1", [request.params.id]);
    await recordLocationAccessChanges(client, request.authenticatedUser!, { id: request.params.id, displayName: target.rows[0].display_name }, "server_accounts", previousAccess, []);
    await client.query("COMMIT");
    realtime.disconnectUser(request.params.id);
    disconnectSupportStreams(request.params.id);
    return { id: request.params.id };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
});

registerAccountSetupInvitations(app, {
  pool: () => databaseReady ? pool ?? null : null,
  authorize(request, reply, mutate) {
    const actor = request.authenticatedUser;
    if (actor?.role !== "server_admin" || request.headers.authorization) {
      reply.code(403).send({ error: "A Server Administrator session is required." });
      return null;
    }
    return !mutate || validModuleMutation(request, reply) ? actor.id : null;
  },
  hashPassword,
  resolveSiteAdminLocation: (request, reply) => activeDepartmentId(request, reply, true),
  lockDepartment: lockDepartmentForWrite,
  writeLock: locationAccessWriteLock,
  eventChat: { ready: () => isServerModuleEnabled("chat"), origin: configuredHttpsOrigin, email: emailConnector },
});

app.post<{ Params: { id: string }; Body: { password: string; mustChangePassword?: boolean } }>("/api/users/:id/reset-password", {
  schema: {
    params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
    body: { type: "object", additionalProperties: false, required: ["password"], properties: { password: { type: "string", minLength: 1, maxLength: 128 }, mustChangePassword: { type: "boolean" } } },
  },
}, async (request, reply): Promise<{ id: string; mustChangePassword: boolean } | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The account database is unavailable." });
  if (!requireServerPermission(request, reply, "server_manage")) return reply;
  if (request.params.id === request.authenticatedUser?.id) return reply.code(400).send({ error: "Choose another user to reset their password." });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const target = await client.query("SELECT id,role,is_service_user,is_demo_account,can_change_password FROM app_users WHERE id = $1 FOR UPDATE", [request.params.id]);
    if (!target.rowCount) {
      await client.query("ROLLBACK");
      return reply.code(404).send({ error: "This local user could not be found." });
    }
    if (target.rows[0].is_demo_account) {
      await client.query("ROLLBACK");
      return reply.code(403).send({ error: "Demo account passwords cannot be changed." });
    }
    if (target.rows[0].is_service_user && request.authenticatedUser?.role !== "server_admin") {
      await client.query("ROLLBACK");
      return reply.code(404).send({ error: "This local user could not be found." });
    }
    if (target.rows[0].role === "server_admin" && request.authenticatedUser?.role !== "server_admin") {
      await client.query("ROLLBACK");
      return reply.code(403).send({ error: "Only a Server Administrator can reset an installation administrator password." });
    }
    const canChangePassword = target.rows[0].can_change_password;
    if (canChangePassword && request.body.password.length < 12) {
      await client.query("ROLLBACK");
      return reply.code(400).send({ error: "Choose a password with at least 12 characters." });
    }
    const mustChangePassword = canChangePassword && (request.body.mustChangePassword ?? true);
    await client.query("UPDATE app_users SET password_hash = $2, must_change_password = $3 WHERE id = $1", [request.params.id, hashPassword(request.body.password), mustChangePassword]);
    await client.query("DELETE FROM auth_sessions WHERE user_id = $1", [request.params.id]);
    await client.query("DELETE FROM auth_mfa_pending WHERE user_id = $1", [request.params.id]);
    await client.query("COMMIT");
    realtime.disconnectUser(request.params.id);
    disconnectSupportStreams(request.params.id);
    return { id: request.params.id, mustChangePassword };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
});

function availableDepartmentModules(enabledModules: string[] | null | undefined) {
  const registered = new Set(getRegisteredServerModuleIds());
  return (enabledModules ?? []).filter((moduleId) => registered.has(moduleId) && isServerModuleEnabled(moduleId));
}

app.get("/api/departments", async (request, reply): Promise<DepartmentProfile[] | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "Configure DATABASE_URL to load locations." });
  if (hasServerPermission(request, "server_manage")) {
    const result = await pool.query(
      `SELECT d.id, d.name, d.time_zone, d.enabled_modules, m.role, COALESCE(m.permissions, '{}'::TEXT[]) AS permissions, COALESCE(m.video_permissions, '{}'::TEXT[]) AS video_permissions, COALESCE(m.presenter_permissions, '{}'::TEXT[]) AS presenter_permissions, COALESCE(m.module_permissions, '{}'::JSONB) AS module_permissions
         FROM departments d
         LEFT JOIN department_memberships m
           ON m.department_id = d.id AND m.user_id = $1
        ORDER BY d.name`,
      [request.authenticatedUser?.id],
    );
    return result.rows.map((row) => ({ id: row.id, location: row.name, timeZone: row.time_zone, role: row.role ?? "unassigned", enabledModules: availableDepartmentModules(row.enabled_modules), permissions: row.permissions, videoPermissions: row.video_permissions, presenterPermissions: row.presenter_permissions, modulePermissions: row.module_permissions }));
  }
  const result = await pool.query(
    `SELECT d.id, d.name, d.time_zone, d.enabled_modules, m.role, m.permissions, m.video_permissions, m.presenter_permissions, m.module_permissions
       FROM department_memberships m
       JOIN departments d ON d.id = m.department_id
      WHERE m.user_id = $1
      ORDER BY d.name`,
    [request.authenticatedUser?.id],
  );
  return result.rows.map((row) => ({ id: row.id, location: row.name, timeZone: row.time_zone, role: row.role, enabledModules: availableDepartmentModules(row.enabled_modules), permissions: row.permissions ?? [], videoPermissions: row.video_permissions, presenterPermissions: row.presenter_permissions, modulePermissions: row.module_permissions ?? {} }));
});

app.get("/api/installation/modules", async (request, reply) => {
  if (!databaseReady || !pool || !installationId) return reply.code(503).send({ error: "The installation catalog is unavailable." });
  if (!requireServerPermission(request, reply, "server_manage")) return reply;
  const modules = await pool.query("SELECT module_id AS id,version,enabled,required FROM installation_modules WHERE installation_id=$1 AND client_managed=TRUE ORDER BY module_id", [installationId]);
  const registered = new Set(getRegisteredServerModuleIds());
  const registeredCatalog = new Map(getRegisteredServerModuleCatalog().map((module) => [module.id, module]));
  return {
    modules: modules.rows.filter(module => registered.has(module.id)).map((module) => ({ ...module, ...registeredCatalog.get(module.id) })),
    problems: modules.rows.filter(module => !registered.has(module.id)).map(module => ({
      id: module.id,
      message: "The module is installed but its API component did not register. Check the API logs and restart the API after resolving the registration error.",
    })),
  };
});

app.put<{ Body: { moduleIds: string[] } }>("/api/installation/modules", {
  schema: {
    body: {
      type: "object", additionalProperties: false, required: ["moduleIds"],
      properties: { moduleIds: { type: "array", maxItems: 100, uniqueItems: true, items: { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 80 } } },
    },
  },
}, async (request, reply): Promise<{ enabledModules: string[] } | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The account database is unavailable." });
  if (!requireServerPermission(request, reply, "server_manage")) return reply;
  if (!installationId) return reply.code(503).send({ error: "The installation identity is unavailable." });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT id FROM installations WHERE id=$1 FOR UPDATE", [installationId]);
    const catalogResult = await client.query<{ module_id: string; required: boolean; client_managed: boolean; enabled: boolean }>(
      "SELECT module_id,required,client_managed,enabled FROM installation_modules WHERE installation_id=$1",
      [installationId],
    );
    const clientCatalog = new Map(catalogResult.rows.filter((module) => module.client_managed && getRegisteredServerModuleIds().includes(module.module_id)).map((module) => [module.module_id, module]));
    const unknown = request.body.moduleIds.filter((id) => !clientCatalog.has(id));
    if (unknown.length) {
      await client.query("ROLLBACK");
      return reply.code(400).send({ error: `The running API has not registered these client modules: ${unknown.join(", ")}. Update or restart the API with those modules installed, then try again.` });
    }
    const requiredIds = new Set([
      ...getRequiredServerModuleIds().filter((id) => clientCatalog.has(id)),
      ...catalogResult.rows.filter((module) => module.required && module.client_managed).map((module) => module.module_id),
    ]);
    const disabledRequired = [...requiredIds].filter((id) => !request.body.moduleIds.includes(id));
    if (disabledRequired.length) {
      await client.query("ROLLBACK");
      return reply.code(400).send({ error: `Required modules cannot be disabled: ${disabledRequired.join(", ")}.` });
    }
    const requiredDependencies = getRequiredModuleDependencies();
    const missingDependencies = request.body.moduleIds.flatMap((id) => (requiredDependencies[id] ?? [])
      .filter((dependencyId) => {
        const dependency = catalogResult.rows.find((module) => module.module_id === dependencyId);
        return dependency?.client_managed ? !request.body.moduleIds.includes(dependencyId) : !dependency?.enabled;
      })
      .map((dependencyId) => `${id} requires ${dependencyId}`));
    if (missingDependencies.length) {
      await client.query("ROLLBACK");
      return reply.code(400).send({ error: `Enable required module dependencies first: ${missingDependencies.join("; ")}.` });
    }
    await client.query(
      `UPDATE installation_modules
          SET enabled=(module_id=ANY($2::TEXT[])),updated_at=now()
        WHERE installation_id=$1 AND client_managed=TRUE AND required=FALSE`,
      [installationId, request.body.moduleIds],
    );
    await client.query(
      `UPDATE departments AS department
          SET enabled_modules=COALESCE((
                SELECT array_agg(module.module_id ORDER BY module.module_id)
                  FROM installation_modules AS module
                 WHERE module.installation_id=department.installation_id
                   AND module.client_managed=TRUE AND module.enabled=TRUE
              ), ARRAY['file-storage','notifications']::TEXT[]),
              updated_at=now()
        WHERE department.installation_id=$1`,
      [installationId],
    );
    const result = await client.query<{ module_id: string }>(
      "SELECT module_id FROM installation_modules WHERE installation_id=$1 AND client_managed=TRUE AND enabled=TRUE ORDER BY module_id",
      [installationId],
    );
    await client.query("COMMIT");
    for (const module of catalogResult.rows.filter((item) => item.client_managed)) {
      setServerModuleEnabled(module.module_id, module.required || request.body.moduleIds.includes(module.module_id));
    }
    return { enabledModules: result.rows.map((row) => row.module_id) };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
});

app.post<{ Body: CreateDepartment }>("/api/departments", {
  schema: {
    body: {
      type: "object",
      additionalProperties: false,
      required: ["location", "timeZone"],
      properties: {
        location: { type: "string", minLength: 1, maxLength: 120 },
        timeZone: { type: "string", minLength: 1, maxLength: 80 },
      },
    },
  },
}, async (request, reply): Promise<DepartmentProfile | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "Configure DATABASE_URL to create locations." });
  if (!requireServerPermission(request, reply, "server_manage")) return reply;
  if (!installationId) return reply.code(503).send({ error: "The installation identity is unavailable." });
  const location = request.body.location.trim();
  const timeZone = request.body.timeZone.trim();
  if (!location || !timeZone) return reply.code(400).send({ error: "Location and time zone are required." });
  try {
    new Intl.DateTimeFormat("en", { timeZone });
  } catch {
    return reply.code(400).send({ error: "Choose a valid time zone, such as Europe/Zurich." });
  }
  const id = randomUUID();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query(
      `INSERT INTO departments (id, installation_id, name, time_zone, enabled_modules)
       SELECT $1,installation.id,$3,$4,COALESCE(array_agg(module.module_id ORDER BY module.module_id) FILTER (WHERE module.module_id IS NOT NULL), ARRAY['file-storage','notifications']::TEXT[])
         FROM installations AS installation
         LEFT JOIN installation_modules AS module
           ON module.installation_id=installation.id AND module.client_managed=TRUE AND module.enabled=TRUE
        WHERE installation.id=$2
        GROUP BY installation.id
       RETURNING id,name,time_zone,enabled_modules`,
      [id, installationId, location, timeZone],
    );
    await client.query("INSERT INTO department_self_signup_settings(department_id) VALUES($1) ON CONFLICT(department_id) DO NOTHING", [id]);
    const redundancyTable = await client.query<{ table_name: string | null }>("SELECT to_regclass('public.sync_site_redundancy')::text AS table_name");
    if (redundancyTable.rows[0]?.table_name) {
      await client.query(
        `INSERT INTO sync_site_redundancy(department_id,role,primary_installation_id)
         SELECT id,'primary',installation_id FROM departments WHERE id=$1
         ON CONFLICT(department_id) DO NOTHING`,
        [id],
      );
    }
    await client.query(
      "INSERT INTO department_memberships (user_id, department_id, role) VALUES ($1, $2, 'site_admin')",
      [request.authenticatedUser!.id, id],
    );
    await client.query("COMMIT");
    const row = result.rows[0];
    return reply.code(201).send({ id: row.id, location: row.name, timeZone: row.time_zone, role: "site_admin", enabledModules: availableDepartmentModules(row.enabled_modules), videoPermissions: [] });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
});

app.get("/api/department", async (request, reply): Promise<DepartmentProfile | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "Configure DATABASE_URL to load department settings." });
  let selectedDepartmentId: string | null;
  if (hasServerPermission(request, "server_manage")) {
    const header = request.headers["x-department-id"];
    selectedDepartmentId = typeof header === "string" ? header : departmentId;
    if (!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(selectedDepartmentId)) {
      return reply.code(400).send({ error: "Choose a valid location." });
    }
  } else {
    selectedDepartmentId = await activeDepartmentId(request, reply);
    if (!selectedDepartmentId) return reply;
  }
  const result = await pool.query(
    `SELECT d.id, d.name, d.time_zone, d.enabled_modules, m.role,
            m.permissions, m.video_permissions, m.presenter_permissions, m.module_permissions
       FROM departments d
       LEFT JOIN department_memberships m ON m.department_id = d.id AND m.user_id = $2
      WHERE d.id = $1 AND ($3::boolean OR m.user_id IS NOT NULL)`,
    [selectedDepartmentId, request.authenticatedUser?.id, hasServerPermission(request, "server_manage")],
  );
  const row = result.rows[0];
  if (!row) return reply.code(404).send({ error: "The configured department could not be found." });
  return { id: row.id, location: row.name, timeZone: row.time_zone, role: row.role ?? "unassigned", enabledModules: availableDepartmentModules(row.enabled_modules), permissions: row.permissions ?? [], videoPermissions: row.video_permissions, presenterPermissions: row.presenter_permissions, modulePermissions: row.module_permissions ?? {} };
});

app.put<{ Body: UpdateDepartmentProfile }>("/api/department", {
  schema: {
    body: {
      type: "object",
      additionalProperties: false,
      required: ["location", "timeZone"],
      properties: {
        location: { type: "string", minLength: 1, maxLength: 120 },
        timeZone: { type: "string", minLength: 1, maxLength: 80 },
      },
    },
  },
}, async (request, reply): Promise<DepartmentProfile | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "Configure DATABASE_URL to save department settings." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, true);
  if (!selectedDepartmentId) return reply;
  const location = request.body.location.trim();
  const timeZone = request.body.timeZone.trim();
  if (!location || !timeZone) return reply.code(400).send({ error: "Location and time zone are required." });
  try {
    new Intl.DateTimeFormat("en", { timeZone });
  } catch {
    return reply.code(400).send({ error: "Choose a valid time zone, such as Europe/Zurich." });
  }
  const result = await pool.query(
    `UPDATE departments SET name = $2, time_zone = $3, updated_at = now()
      WHERE id = $1 RETURNING id, name, time_zone, enabled_modules`,
    [selectedDepartmentId, location, timeZone],
  );
  const row = result.rows[0];
  if (!row) return reply.code(404).send({ error: "The configured department could not be found." });
  return { id: row.id, location: row.name, timeZone: row.time_zone, role: "site_admin", enabledModules: availableDepartmentModules(row.enabled_modules) };
});

app.get("/api/branding", async (_request, reply): Promise<{ logoDataUrl: string | null } | { error: string }> => {
  if (!databaseReady || !pool) {
    return reply.code(503).send({ error: "Configure DATABASE_URL to save site branding." });
  }

  const result = await pool.query("SELECT logo_mime_type, logo_data FROM installation_branding WHERE id = 1");
  const row = result.rows[0];
  return {
    logoDataUrl: row?.logo_data && row.logo_mime_type
      ? `data:${row.logo_mime_type};base64,${Buffer.from(row.logo_data).toString("base64")}`
      : null,
  };
});

app.put<{ Body: { logoDataUrl: string | null } }>("/api/branding", {
  schema: {
    body: {
      type: "object",
      additionalProperties: false,
      required: ["logoDataUrl"],
      properties: { logoDataUrl: { type: "string", nullable: true, maxLength: 2_800_000 } },
    },
  },
}, async (request, reply): Promise<{ logoDataUrl: string | null } | { error: string }> => {
  if (!databaseReady || !pool) {
    return reply.code(503).send({ error: "Configure DATABASE_URL to save site branding." });
  }
  if (!requireServerPermission(request, reply, "server_manage")) return reply;

  let mimeType: "image/png" | "image/jpeg" | "image/webp" | null = null;
  let imageData: Buffer | null = null;
  const useDefaultLogo = request.body.logoDataUrl === null
    || request.body.logoDataUrl === "null";
  if (typeof request.body.logoDataUrl === "string" && !useDefaultLogo) {
    const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]*={0,2})$/.exec(request.body.logoDataUrl);
    if (!match) return reply.code(400).send({ error: "Use a PNG, JPEG, or WebP logo image." });

    mimeType = match[1] as "image/png" | "image/jpeg" | "image/webp";
    imageData = Buffer.from(match[2], "base64");
    const validImage = mimeType === "image/png"
      ? imageData.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      : mimeType === "image/jpeg"
        ? imageData.length >= 3 && imageData[0] === 0xff && imageData[1] === 0xd8 && imageData[2] === 0xff
        : imageData.length >= 12 && imageData.toString("ascii", 0, 4) === "RIFF" && imageData.toString("ascii", 8, 12) === "WEBP";
    if (!validImage || imageData.length === 0 || imageData.length > 2 * 1024 * 1024) {
      return reply.code(400).send({ error: "The logo must be a valid PNG, JPEG, or WebP image under 2 MB." });
    }
  }

  await pool.query(
    `INSERT INTO installation_branding (id, logo_mime_type, logo_data)
     VALUES (1, $1, $2)
     ON CONFLICT (id) DO UPDATE
       SET logo_mime_type = EXCLUDED.logo_mime_type, logo_data = EXCLUDED.logo_data, updated_at = now()`,
    [mimeType, imageData],
  );
  return { logoDataUrl: useDefaultLogo ? null : request.body.logoDataUrl };
});

app.get("/api/contacts", async (request, reply): Promise<Contact[] | { error: string }> => {
  if (!databaseReady || !pool) {
    return reply.code(503).send({ error: "Configure DATABASE_URL to enable saved contacts." });
  }
  const selectedDepartmentId = await activeDepartmentId(request, reply);
  if (!selectedDepartmentId) return reply;

  const result = await pool.query(
    `SELECT id, first_name, last_name, email, phone, status, source_system, elvanto_profile, churchtools_profile, archived_at
       FROM contacts
      WHERE department_id = $1
      ORDER BY created_at DESC, last_name, first_name`,
    [selectedDepartmentId],
  );
  const canViewPrivatePeople = canReadPrivateContactDetails(request.activeDepartmentRole, request.activeDepartmentPermissions);
  const relationshipsByContact = new Map<string, ContactRelationship[]>();
  if (canViewPrivatePeople) {
    const relationships = await pool.query<{
      contact_id: string;
      related_contact_id: string;
      related_first_name: string;
      related_last_name: string;
      source_relationship_id: string | null;
      relationship_name: string | null;
      degree_of_relationship: string | null;
    }>(
      `SELECT DISTINCT source_link.local_record_id::text AS contact_id,
              related_contact.id::text AS related_contact_id,
              related_contact.first_name AS related_first_name,
              related_contact.last_name AS related_last_name,
              NULLIF(relation.value->>'sourceId','') AS source_relationship_id,
              NULLIF(relation.value->>'relationshipName','') AS relationship_name,
              NULLIF(relation.value->>'degreeOfRelationship','') AS degree_of_relationship
         FROM churchtools_migration_links source_link
         JOIN contacts source_contact ON source_contact.id=source_link.local_record_id AND source_contact.department_id=source_link.department_id
         CROSS JOIN LATERAL jsonb_array_elements(
           CASE WHEN jsonb_typeof(source_contact.churchtools_profile->'relationships')='array'
             THEN source_contact.churchtools_profile->'relationships' ELSE '[]'::jsonb END
         ) AS relation(value)
         JOIN churchtools_migration_links related_link
           ON related_link.department_id=source_link.department_id
          AND related_link.area='person'
          AND related_link.source_id=relation.value->>'relativeSourceId'
         JOIN contacts related_contact
           ON related_contact.id=related_link.local_record_id
          AND related_contact.department_id=source_link.department_id
        WHERE source_link.department_id=$1
          AND source_link.area='person'
          AND related_contact.id<>source_contact.id
        ORDER BY contact_id,related_last_name,related_first_name`,
      [selectedDepartmentId],
    );
    for (const relationship of relationships.rows) {
      const items = relationshipsByContact.get(relationship.contact_id) ?? [];
      items.push({
        ...(relationship.source_relationship_id ? { sourceRelationshipId: relationship.source_relationship_id } : {}),
        relatedContactId: relationship.related_contact_id,
        relatedFirstName: relationship.related_first_name,
        relatedLastName: relationship.related_last_name,
        ...(relationship.relationship_name ? { relationshipName: relationship.relationship_name } : {}),
        ...(relationship.degree_of_relationship ? { degreeOfRelationship: relationship.degree_of_relationship } : {}),
      });
      relationshipsByContact.set(relationship.contact_id, items);
    }
  }
  return result.rows.map((row) => ({
    id: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    ...(canViewPrivatePeople && row.email ? { email: row.email } : {}),
    ...(canViewPrivatePeople && row.phone ? { phone: row.phone } : {}),
    status: row.status,
    ...(row.archived_at ? { archivedAt: new Date(row.archived_at).toISOString() } : {}),
    ...(row.source_system === "churchtools" ? { importedFrom: "churchtools" as const } : row.source_system === "elvanto" ? { importedFrom: "elvanto" as const } : {}),
    ...(canViewPrivatePeople && row.source_system === "elvanto" && row.elvanto_profile && Object.keys(row.elvanto_profile).length ? { elvantoProfile: row.elvanto_profile as Record<string, unknown> } : {}),
    ...(canViewPrivatePeople && row.churchtools_profile && Object.keys(row.churchtools_profile).length ? { churchtoolsProfile: row.churchtools_profile as Record<string, unknown> } : {}),
    ...(canViewPrivatePeople && relationshipsByContact.has(row.id) ? { churchtoolsRelationships: relationshipsByContact.get(row.id)! } : {}),
  }));
});

app.get("/api/contacts/consent-methods", async (request,reply) => {
  reply.header("Cache-Control","private, no-store");
  if(!databaseReady||!pool)return reply.code(503).send({error:"Consent methods are unavailable."});
  const selectedDepartmentId=await activeDepartmentId(request,reply);
  if(!selectedDepartmentId)return reply;
  if(!canReadPrivateContactDetails(request.activeDepartmentRole,request.activeDepartmentPermissions))return reply.code(403).send({error:"Private People access is required."});
  return {methods:await readScopedPrivacyConsentMethods(pool,selectedDepartmentId)};
});

app.get("/api/contacts/creation-consent-policy", async (request,reply) => {
  reply.header("Cache-Control","private, no-store");
  if(!databaseReady||!pool)return reply.code(503).send({error:"Configure DATABASE_URL to enable saved contacts."});
  const selectedDepartmentId=await activeDepartmentId(request,reply,false,false,"people_manage");
  if(!selectedDepartmentId)return reply;
  const {required,policy,methods}=await creationConsentRequirements(pool,request,selectedDepartmentId);
  return {required,revision:policy.revision,methods:methods.filter(method=>method.active)};
});

app.post<{ Body: CreateContact & CreationConsentInput }>("/api/contacts", {
  schema: {
    body: {
      type: "object",
      additionalProperties: false,
      required: ["firstName", "lastName", "status"],
      properties: { ...contactInputProperties, ...creationConsentProperties },
    },
  },
}, async (request, reply): Promise<Contact | { error: string }> => {
  if (!databaseReady || !pool) {
    return reply.code(503).send({ error: "Configure DATABASE_URL to enable saved contacts." });
  }
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "people_manage");
  if (!selectedDepartmentId) return reply;

  const { firstName, lastName, email, phone, status } = cleanContactInput(request.body);
  if (!firstName || !lastName) return reply.code(400).send({ error: "First and last name are required." });

  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    if(!await lockDepartmentForWrite(client,selectedDepartmentId)){
      await client.query("ROLLBACK");
      return reply.code(423).send({error:"This location is read-only."});
    }
    const consent=await prepareCreationConsent(client,request,selectedDepartmentId,request.body);
    const result=await client.query(
      `INSERT INTO contacts (id,department_id,first_name,last_name,email,phone,status)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id,first_name,last_name,email,phone,status`,
      [randomUUID(),selectedDepartmentId,firstName,lastName,email,phone,status],
    );
    const row=result.rows[0];
    await writeCreationConsent(client,selectedDepartmentId,row.id,request,consent);
    await enqueuePrivacyNotice(client,{departmentId:selectedDepartmentId,contactId:row.id,email:email??null});
    await client.query("COMMIT");
    return reply.code(201).send({id:row.id,firstName:row.first_name,lastName:row.last_name,
      ...(row.email?{email:row.email}:{}),...(row.phone?{phone:row.phone}:{}),status:row.status});
  }catch(error){
    await client.query("ROLLBACK");
    if(error instanceof PrivacyConsentError)return reply.code(error.status).send({error:error.message});
    throw error;
  }finally{client.release();}
});

app.post<{ Body: { contacts: Array<CreateContact & CreationConsentInput> } }>("/api/contacts/import", {
  schema: {
    body: {
      type: "object", additionalProperties: false, required: ["contacts"],
      properties: {
        contacts: {
          type: "array", minItems: 1, maxItems: 1000,
          items: {
            type: "object", additionalProperties: false, required: ["firstName", "lastName", "status"],
            properties: {
              ...csvCreationConsentProperties,
              firstName: { type: "string", minLength: 1, maxLength: 80 }, lastName: { type: "string", minLength: 1, maxLength: 80 },
              email: { type: "string", maxLength: 254, pattern: "^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$" }, phone: { type: "string", maxLength: 40 },
              status: { type: "string", enum: ["member", "visitor"] },
            },
          },
        },
      },
    },
  },
}, async (request, reply): Promise<Contact[] | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "Configure DATABASE_URL to enable saved contacts." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "people_manage");
  if (!selectedDepartmentId) return reply;
  const client = await pool.connect();
  const contacts: Contact[] = [];
  try {
    await client.query("BEGIN");
    if(!await lockDepartmentForWrite(client,selectedDepartmentId)){await client.query("ROLLBACK");return reply.code(423).send({error:"This location is read-only."});}
    const requirements=await creationConsentRequirements(client,request,selectedDepartmentId,true);
    for (const item of request.body.contacts) {
      const firstName = item.firstName.trim();
      const lastName = item.lastName.trim();
      if (!firstName || !lastName) throw new Error("Each imported person needs a first and last name.");
      const consent=await prepareCreationConsent(client,request,selectedDepartmentId,normalizeCsvCreationConsent(item,requirements.methods),requirements);
      const result = await client.query(
        `INSERT INTO contacts (id, department_id, first_name, last_name, email, phone, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, first_name, last_name, email, phone, status`,
        [randomUUID(), selectedDepartmentId, firstName, lastName, item.email?.trim() || null, item.phone?.trim() || null, item.status],
      );
      const row = result.rows[0];
      await writeCreationConsent(client,selectedDepartmentId,row.id,request,consent);
      await enqueuePrivacyNotice(client,{departmentId:selectedDepartmentId,contactId:row.id,email:row.email??null});
      contacts.push({ id: row.id, firstName: row.first_name, lastName: row.last_name, ...(row.email ? { email: row.email } : {}), ...(row.phone ? { phone: row.phone } : {}), status: row.status });
    }
    await client.query("COMMIT");
    return reply.code(201).send(contacts);
  } catch (error) {
    await client.query("ROLLBACK");
    if (error instanceof PrivacyConsentError) return reply.code(error.status).send({error:error.message});
    if (error instanceof Error && error.message === "Each imported person needs a first and last name.") return reply.code(400).send({ error: error.message });
    throw error;
  } finally { client.release(); }
});

app.put<{ Params: { id: string }; Body: CreateContact }>("/api/contacts/:id", {
  schema: {
    params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
    body: {
      type: "object", additionalProperties: false, required: ["firstName", "lastName", "status"],
      properties: {
        firstName: { type: "string", minLength: 1, maxLength: 80 }, lastName: { type: "string", minLength: 1, maxLength: 80 },
        email: { type: "string", maxLength: 254, pattern: "^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$" }, phone: { type: "string", maxLength: 40 },
        status: { type: "string", enum: ["member", "visitor"] },
      },
    },
  },
}, async (request, reply): Promise<Contact | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "Configure DATABASE_URL to enable saved contacts." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "people_manage");
  if (!selectedDepartmentId) return reply;

  const existing = await pool.query("SELECT source_system FROM contacts WHERE id=$1 AND department_id=$2", [request.params.id, selectedDepartmentId]);
  if (!existing.rowCount) return reply.code(404).send({ error: "Person not found." });
  if (existing.rows[0].source_system === "churchtools" || existing.rows[0].source_system === "elvanto") return reply.code(403).send({ error: `This person is managed by ${existing.rows[0].source_system === "churchtools" ? "ChurchTools" : "Elvanto"}. Edit them there and sync again.` });
  const firstName = request.body.firstName.trim();
  const lastName = request.body.lastName.trim();
  if (!firstName || !lastName) return reply.code(400).send({ error: "First and last name are required." });
  const result = await pool.query(
    `UPDATE contacts SET first_name = $3, last_name = $4, email = $5, phone = $6, status = $7, updated_at = now()
      WHERE id = $1 AND department_id = $2 RETURNING id, first_name, last_name, email, phone, status`,
    [request.params.id, selectedDepartmentId, firstName, lastName, request.body.email?.trim() || null, request.body.phone?.trim() || null, request.body.status],
  );
  const row = result.rows[0];
  if (!row) return reply.code(404).send({ error: "This person could not be found." });
  return { id: row.id, firstName: row.first_name, lastName: row.last_name, ...(row.email ? { email: row.email } : {}), ...(row.phone ? { phone: row.phone } : {}), status: row.status };
});

app.delete<{ Params: { id: string } }>("/api/contacts/:id", {
  schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } },
}, async (request, reply): Promise<{ deleted: true } | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "Configure DATABASE_URL to enable saved contacts." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "people_manage");
  if (!selectedDepartmentId) return reply;

  const existing = await pool.query("SELECT source_system FROM contacts WHERE id=$1 AND department_id=$2", [request.params.id, selectedDepartmentId]);
  if (!existing.rowCount) return reply.code(404).send({ error: "Person not found." });
  if (existing.rows[0].source_system === "churchtools" || existing.rows[0].source_system === "elvanto") return reply.code(403).send({ error: `This person is managed by ${existing.rows[0].source_system === "churchtools" ? "ChurchTools" : "Elvanto"}. Remove them there and sync again.` });
  try {
    const result = await pool.query("DELETE FROM contacts WHERE id = $1 AND department_id = $2 RETURNING id", [request.params.id, selectedDepartmentId]);
    if (!result.rowCount) return reply.code(404).send({ error: "This person could not be found." });
    return { deleted: true };
  } catch (error) {
    if (isRequiredGroupLeaderError(error)) return reply.code(409).send({ error: "Assign another active leader before deleting this person." });
    throw error;
  }
});

app.get<{ Querystring: { eventId?: string; openDuties?: boolean } }>("/api/events", {
  schema: { querystring: { type: "object", properties: { eventId: { type: "string", format: "uuid" }, openDuties: { type: "boolean" } } } },
}, async (request, reply): Promise<ServiceEvent[] | { id: string; roles: string[] }[] | { error: string }> => {
  reply.header("Cache-Control", "private, no-store");
  if (!databaseReady || !pool) {
    return reply.code(503).send({ error: "Configure DATABASE_URL to enable saved services and events." });
  }
  const selectedDepartmentId = await activeDepartmentId(request, reply);
  if (!selectedDepartmentId) return reply;
  const canManageRegistrations = request.activeDepartmentRole === "site_admin" || (request.activeDepartmentPermissions ?? []).includes("events_manage");
  const result = await pool.query<ServiceEventRow>(
    `SELECT id, title, kind, event_date::text, is_all_day, extract(epoch FROM updated_at)::text AS roster_revision, to_char(start_time, 'HH24:MI') AS start_time,
            CASE WHEN end_time IS NULL THEN NULL ELSE to_char(end_time, 'HH24:MI') END AS end_time,
            location, description, description_markdown, room, asset_ids, positions, time_plan, shared_agenda_source_id, ${serviceEventAgendaTitleSql},
            ($2::boolean AND ${activeChurchToolsAttachmentLinkSql}) AS churchtools_attachment_source,
            ${upcomingDutyClaimSql("service_events", "$1")} AS duty_claim_future,
            COALESCE((SELECT owner.agenda_locked FROM service_events owner
              WHERE owner.id=service_events.shared_agenda_source_id AND owner.department_id=service_events.department_id),agenda_locked) AS agenda_locked, attendance_adults, attendance_children, attendance_recorded_at, recurrence_id, source_system,
             registration_enabled, registration_capacity, registration_waitlist_mode, registration_token, responsible_contact_id,
            ${serviceEventResponsiblesSql},delegate_staffing,fact_definition_ids,built_in_fact_keys,
            CASE WHEN $4::boolean THEN ${archivedResponsiblesSql} END AS archived_responsibles,
            cancelled_at, cancellation_reason,
            (SELECT display_name FROM app_users WHERE id=service_events.cancelled_by) AS cancelled_by_name,
            CASE WHEN $4::boolean THEN (SELECT count(*)::int FROM event_registrations registration
              WHERE registration.event_id=service_events.id AND registration.status='waitlisted') END AS registration_waitlist_count,
            (SELECT count(*)::int FROM event_registrations registration WHERE registration.event_id=service_events.id AND registration.status='registered') AS registration_count
       FROM service_events
      WHERE department_id = $1 AND ($3::uuid IS NULL OR id=$3)
        ${request.query.openDuties ? "AND source_system IS NULL AND cancelled_at IS NULL AND (" + upcomingDutyClaimSql("service_events", "$1") + ")" : ""}
      ORDER BY event_date, start_time, title`,
    [selectedDepartmentId, request.activeDepartmentRole === "site_admin" && isServerModuleEnabled("churchtools-sync"), request.query.eventId ?? null, canManageRegistrations],
  );
  const canReadReminderTime = canManageRegistrations && Boolean(request.authenticatedUser && !request.authenticatedUser.isServiceUser && !request.headers.authorization);
  const responseRows = result.rows.length ? await pool.query<{
    event_id: string; position_index: number; contact_id: string; status: "pending" | "accepted" | "declined";
    last_confirmed_reminder_email_sent_at: Date | null; last_unanswered_reminder_email_sent_at: Date | null;
    staffing_role_id: string | null; position_name: string | null;
  }>(
    `SELECT response.event_id,response.position_index,response.contact_id,response.status,
            CASE WHEN $3::boolean THEN response.last_confirmed_reminder_email_sent_at END AS last_confirmed_reminder_email_sent_at,
            CASE WHEN $3::boolean THEN response.last_unanswered_reminder_email_sent_at END AS last_unanswered_reminder_email_sent_at,
            event.positions->response.position_index->>'staffingRoleId' AS staffing_role_id,
            event.positions->response.position_index->>'name' AS position_name
     FROM event_position_responses response
     JOIN service_events event ON event.id=response.event_id
     WHERE event.department_id=$1 AND event.id=ANY($2::uuid[])`,
    [selectedDepartmentId, result.rows.map((row) => row.id), canReadReminderTime],
  ) : { rows: [] };
  const linkedContact = await pool.query<{ contact_id: string | null; active_contact: boolean; restricted_roles: string[]; comment_roles: string[] }>(`
    SELECT membership.contact_id,person.id IS NOT NULL AS active_contact,
      ARRAY(SELECT role.id FROM service_staffing_roles role
        WHERE role.department_id=membership.department_id AND NOT role.self_decline_allowed) AS restricted_roles,
      ARRAY(SELECT role.id FROM service_staffing_roles role WHERE role.department_id=membership.department_id
        AND role.archived_at IS NULL AND role.allow_comment_on_confirmation) AS comment_roles
    FROM department_memberships membership
    LEFT JOIN contacts person ON person.id=membership.contact_id AND person.department_id=membership.department_id AND person.archived_at IS NULL
    WHERE membership.user_id=$1 AND membership.department_id=$2`, [request.authenticatedUser?.id, selectedDepartmentId]);
  const churchToolsSavedFiles = isServerModuleEnabled("churchtools-sync") && request.authenticatedUser?.id
    ? await churchToolsSavedAttachmentEvents(pool, selectedDepartmentId, request.authenticatedUser.id, request.activeDepartmentRole === "site_admin")
    : new Set<string>();
  const currentContactId = linkedContact.rows[0]?.contact_id ?? null;
  const responseUndo = currentContactId && linkedContact.rows[0]?.active_contact && !request.headers.authorization && !request.authenticatedUser?.isServiceUser
    ? await readDutyResponseUndo(pool, selectedDepartmentId, currentContactId) : undefined;
  const restrictedRoles = new Set(linkedContact.rows[0]?.restricted_roles ?? []);
  const commentRoles = new Set(linkedContact.rows[0]?.comment_roles ?? []);
  const visibleAssets = await visibleServiceResourceIds(selectedDepartmentId, [...new Set(result.rows.flatMap((row) => row.asset_ids ?? []))], request, pool);
  const assigneeIds = [...new Set(result.rows.flatMap((row) =>
    (row.positions ?? []).flatMap((position) => position.contactId ? [position.contactId] : [])))];
  const assignees = assigneeIds.length ? await pool.query<{ id: string; name: string }>(
    "SELECT id, trim(concat_ws(' ', first_name, last_name)) AS name FROM contacts WHERE department_id=$1 AND id=ANY($2::uuid[])",
    [selectedDepartmentId, assigneeIds],
  ) : { rows: [] };
  const assigneesById = new Map(assignees.rows.map(({ id, name }) => [id, name]));
  const responsesByPosition = new Map(responseRows.rows.map((row) => [`${row.event_id}:${row.position_index}`, row]));
  const staffingCategories = canManageRegistrations ? null : await readStaffingCategoryMap(pool, selectedDepartmentId);
  const staffingRoleDetails = await readStaffingRoleDescriptions(pool, selectedDepartmentId);
  const churchToolsWatchRoles = isServerModuleEnabled("churchtools-sync") && result.rows.some(row =>
    (!row.source_system || row.source_system === "churchtools") && row.positions?.some(churchToolsWatchSourceRef))
    ? await readChurchToolsStaffingWatchMappings(pool, selectedDepartmentId) : null;
  const claimRoles = currentContactId && linkedContact.rows[0]?.active_contact && request.authenticatedUser
    && !request.authenticatedUser.isServiceUser && !request.headers.authorization
    ? await readSelfClaimStaffingRoles(pool, selectedDepartmentId, currentContactId) : new Map<string, string>();
  const songAccess = await readWorshipAgendaSongAccess(pool, selectedDepartmentId, request.authenticatedUser!.id, result.rows.map(row => row.time_plan ?? []));
  const visibleEvents = result.rows.map((row) => {
    const event = mapServiceEvent({ ...row, time_plan: sanitizeWorshipAgendaSongs(row.time_plan ?? [], songAccess, row.id),
      asset_ids: (row.asset_ids ?? []).filter((id) => visibleAssets.has(id)) });
    const visibleEvent = canManageRegistrations ? event : serviceEventMemberView(event);
    const openLocalEvent = !row.source_system && !row.cancelled_at;
    const canClaimEventDuty = openLocalEvent && row.duty_claim_future && claimRoles.size > 0
      && !row.positions?.some(position => position.contactId?.toLowerCase() === currentContactId);
    const canFillEventRoles = openLocalEvent && row.delegate_staffing && currentContactId && linkedContact.rows[0]?.active_contact
      && !request.headers.authorization && !request.authenticatedUser?.isServiceUser
      && row.local_responsible_contact_ids?.includes(currentContactId);
    const visibleStaffing = (position: ServicePosition) => Boolean(!staffingCategories || canFillEventRoles
      || canViewStaffingPosition(staffingCategories, position, currentContactId));
    const positions = (visibleEvent.positions ?? []).map<ServicePosition>((position, index) => {
      // Preserve the persisted slot number used by duty responses and assignment routes.
      if (!visibleStaffing(position)) return { name: "" };
      const { sourceAssigneeName, sourcePastorName, sourceResponseStatus, canDecline: _canDecline,
        staffingRoleDescription: _storedDescription, staffingRoleSortOrder: _storedOrder, onlyAssignFromGroups: _storedGroupRequirement, ...role } = position;
      const metadata = position.staffingRoleId ? staffingRoleDetails.get(position.staffingRoleId.toLowerCase()) : undefined;
      const roleDetails = metadata && (!staffingCategories || canFillEventRoles
        || canViewStaffingPosition(staffingCategories, { category: metadata.category, contactId: position.contactId }, currentContactId)) ? metadata : undefined;
      const response = responsesByPosition.get(`${event.id}:${index}`);
      const reminderResponse = canReadReminderTime && response?.contact_id === position.contactId &&
        response?.staffing_role_id?.toLowerCase() === position.staffingRoleId?.toLowerCase() && response?.position_name === position.name
        ? response : undefined;
      const assignedToCurrentUser = Boolean(currentContactId && position.contactId === currentContactId);
      const assigneeName = (position.contactId && assigneesById.get(position.contactId)) || position.guestAssigneeName || sourceAssigneeName || sourcePastorName;
      const canEditAssignment = openLocalEvent && (canManageRegistrations || canFillEventRoles)
        && isLocalRoleAssignment(row.positions?.[index]);
      const canSwap = Boolean(openLocalEvent && isLocalRoleAssignment(row.positions?.[index])
        && position.swapAllowed !== false && metadata?.volunteer_swap_allowed !== false);
      const storedPosition = row.positions?.[index];
      const serviceRef = !row.source_system || row.source_system === "churchtools" ? churchToolsWatchSourceRef(storedPosition) : undefined;
      const watchRole = serviceRef && !row.cancelled_at ? churchToolsWatchRoles?.get(serviceRef) : undefined;
      const watchableStaffingRoleId = watchRole && (!staffingCategories || (
        canViewStaffingPosition(staffingCategories, position) && canViewStaffingPosition(staffingCategories, watchRole)))
        ? watchRole.staffing_role_id : undefined;
      const claimCategory = isClaimableDutyVacancy(storedPosition) ? claimRoles.get(storedPosition.staffingRoleId.toLowerCase()) : undefined;
      const canClaim = canClaimEventDuty && index < 40 && claimCategory !== undefined && (!staffingCategories
        || (canViewStaffingPosition(staffingCategories, position)
          && canViewStaffingPosition(staffingCategories, { category: claimCategory })));
      const undo = assignedToCurrentUser && openLocalEvent ? responseUndo?.get(row.id + ":" + index) : undefined;
      return { ...role, canSwap, ...(undo ? { responseUndo: undo } : {}), ...(canClaim ? { canClaim: true } : {}), ...(assigneeName ? { assigneeName } : {}), responseStatus: (response?.contact_id === position.contactId ? response?.status : undefined) ?? sourceResponseStatus ?? (position.contactId ? "pending" : undefined), canRespond: assignedToCurrentUser,
        ...(assignedToCurrentUser && openLocalEvent && position.staffingRoleId && commentRoles.has(position.staffingRoleId.toLowerCase())
          && !request.authenticatedUser?.isServiceUser && !request.headers.authorization ? { canCommentOnConfirmation: true } : {}),
        ...(assignedToCurrentUser && openLocalEvent && position.staffingRoleId && restrictedRoles.has(position.staffingRoleId.toLowerCase()) ? { canDecline: false } : {}),
        ...(canEditAssignment ? { canEditAssignment: true } : {}),
        ...(watchableStaffingRoleId ? { watchableStaffingRoleId } : {}),
        ...(roleDetails?.only_assign_from_groups ? { onlyAssignFromGroups: true } : {}),
        ...(reminderResponse?.last_confirmed_reminder_email_sent_at
          ? { lastConfirmedReminderEmailSentAt: reminderResponse.last_confirmed_reminder_email_sent_at.toISOString() } : {}),
        ...(reminderResponse?.last_unanswered_reminder_email_sent_at
          ? { lastUnansweredReminderEmailSentAt: reminderResponse.last_unanswered_reminder_email_sent_at.toISOString() } : {}),
        ...(roleDetails?.description ? { staffingRoleDescription: roleDetails.description } : {}),
        ...(roleDetails?.sort_order != null ? { staffingRoleSortOrder: roleDetails.sort_order } : {}) };
    });
    const pastorNames = serviceEventPastors(positions);
    const canViewAttachments = !row.source_system && !row.cancelled_at && linkedContact.rows[0]?.active_contact
      && positions.some((position, index) => position.canRespond && position.responseStatus !== "declined"
        && identifiableAssignment(row.positions?.[index]));
    const visiblePlan = staffingCategories && !canFillEventRoles
      ? redactStaffingAgenda(visibleEvent.timePlan ?? [], visibleEvent.positions ?? [], visibleStaffing)
      : visibleEvent.timePlan;
    const viewerAgendaContactId = currentContactId && linkedContact.rows[0]?.active_contact &&
      visiblePlan?.some(item => item.responsibleContactIds?.includes(currentContactId)) ? currentContactId : undefined;
    return { ...visibleEvent, ...(canManageRegistrations || canFillEventRoles ? { rosterRevision: row.roster_revision } : {}), ...(canViewAttachments ? { canViewAttachments: true } : {}),
      ...(row.churchtools_attachment_source ? { churchToolsAttachmentSource: true } : {}),
      ...(churchToolsSavedFiles.has(event.id) ? { churchToolsSavedAttachmentSource: true } : {}),
      ...(canFillEventRoles ? { canFillEventRoles: true } : {}),
      ...(viewerAgendaContactId ? { viewerAgendaContactId } : {}),
      timePlan: visiblePlan, pastorNames, positions };
  });
  if (request.query.openDuties) return visibleEvents.flatMap(event => {
    const roles = event.positions.filter(position => position.canClaim).map(position => position.name);
    return roles.length ? [{ id: event.id, roles }] : [];
  });
  return visibleEvents;
});

async function lockServiceSeries(client: PoolClient, departmentId: string, seriesId: string) {
  const { rows } = await client.query<{
    id: string; event_date: string; start_time: string; roster_revision: string; source_system: string | null;
    shared_agenda_source_id: string | null; agenda_locked: boolean;
    positions: ServiceEvent["positions"]; time_plan: ServiceEvent["timePlan"]; cancelled_at: Date | null; fact_definition_ids: string[] | null;
    registration_capacity: number | null; registration_waitlist_mode: EventWaitlistMode;
  }>(
    `SELECT id,event_date::text,start_time::text,extract(epoch FROM updated_at)::text AS roster_revision,source_system,positions,time_plan,shared_agenda_source_id,agenda_locked,cancelled_at,fact_definition_ids,
            registration_capacity,registration_waitlist_mode
       FROM service_events WHERE department_id=$1 AND recurrence_id=$2 ORDER BY id FOR UPDATE`,
    [departmentId, seriesId],
  );
  return rows.sort((a, b) => a.event_date.localeCompare(b.event_date) || a.start_time.localeCompare(b.start_time) || a.id.localeCompare(b.id));
}

app.post<{ Params: { id: string }; Body: { reason: string; scope?: "single" | "following" | "all" | "selected"; reviewedEvents?: CancellationReview[]; selectedEvents?: SelectedCancellationEvent[] } }>("/api/events/:id/cancel", {
  schema: {
    params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
    body: { type: "object", additionalProperties: false, required: ["reason"], properties: { reason: { type: "string", minLength: 1, maxLength: 1000 }, scope: { type: "string", enum: ["single", "following", "all", "selected"] },
      reviewedEvents: { type: "array", minItems: 1, items: {
        type: "object", additionalProperties: false, required: ["id", "rosterRevision"],
        properties: { id: { type: "string", format: "uuid" }, registrationCount: { type: "integer", minimum: 0 }, registrationWaitlistCount: { type: "integer", minimum: 0 }, rosterRevision: { type: "string", minLength: 1, maxLength: 64 } },
      } },
      selectedEvents: { type: "array", minItems: 2, maxItems: 50, items: {
        type: "object", additionalProperties: false, required: ["id", "title", "eventDate", "startTime"],
        properties: { id: { type: "string", format: "uuid" }, title: { type: "string" },
          registrationCount: { type: "integer", minimum: 0 }, registrationWaitlistCount: { type: "integer", minimum: 0 },
          rosterRevision: { type: "string", minLength: 1, maxLength: 64 },
          eventDate: { type: "string", format: "date" }, startTime: { type: "string", pattern: "^[0-9]{2}:[0-9]{2}$" } },
      } },
    } },
  },
}, async (request, reply): Promise<{ cancelled: true; cancelledAt: string; cancelledEventIds?: string[] } | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The schedule database is unavailable." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!selectedDepartmentId) return reply;
  const reason = request.body.reason.trim();
  if (!reason) return reply.code(400).send({ error: "Enter a reason for cancelling this event." });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (!await lockDepartmentForWrite(client, selectedDepartmentId)) { await client.query("ROLLBACK"); return reply.code(423).send({ error: "This location is read-only while it is a redundancy standby or fenced site." }); }
    const scope = request.body.scope ?? "single";
    let targetIds: string[];
    if (scope === "selected") {
      if (request.body.reviewedEvents) {
        await client.query("ROLLBACK");
        return reply.code(400).send({ error: "Use selectedEvents for marked dates." });
      }
      const ids = await lockSelectedCancellations(client, selectedDepartmentId, request.params.id, request.body.selectedEvents);
      if (!ids) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "The marked events changed or cannot be cancelled. Refresh and review your selection." });
      }
      targetIds = ids;
    } else {
      if (request.body.selectedEvents) {
        await client.query("ROLLBACK");
        return reply.code(400).send({ error: "Marked events require the selected scope." });
      }
      const anchor = (await client.query<{ id: string; recurrence_id: string | null; source_system: string | null; roster_revision: string; cancelled_at: Date | null }>(
        "SELECT id,recurrence_id,source_system,extract(epoch FROM updated_at)::text AS roster_revision,cancelled_at FROM service_events WHERE id=$1 AND department_id=$2" + (scope === "single" ? " FOR UPDATE" : ""),
        [request.params.id, selectedDepartmentId],
      )).rows[0];
      if (!anchor) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "This event could not be found." }); }
      if (anchor.source_system) { await client.query("ROLLBACK"); return reply.code(403).send({ error: "Imported events are read-only. Cancel them in the source system and sync again." }); }
      let reviewedRows: { id: string; roster_revision: string; cancelled_at: Date | null }[] = [anchor];
      targetIds = [anchor.id];
      if (scope !== "single") {
        if (!anchor.recurrence_id) { await client.query("ROLLBACK"); return reply.code(request.body.reviewedEvents ? 409 : 400).send({ error: "This gathering is not part of a recurring series." }); }
        const series = await lockServiceSeries(client, selectedDepartmentId, anchor.recurrence_id);
        const index = series.findIndex((row) => row.id === anchor.id);
        if (index < 0) { await client.query("ROLLBACK"); return reply.code(409).send({ error: "This series changed while you were editing it. Refresh the schedule and try again." }); }
        const targets = scope === "following" ? series.slice(index) : series;
        if (targets.some((target) => target.source_system)) { await client.query("ROLLBACK"); return reply.code(403).send({ error: "Imported events are read-only. Cancel them in the source system and sync again." }); }
        targetIds = targets.map((target) => target.id);
        reviewedRows = targets;
      }
      if (request.body.reviewedEvents && (!matchesCancellationReview(request.body.reviewedEvents, reviewedRows) ||
          !await matchesRegistrationCounts(client, request.body.reviewedEvents))) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "The dates, assignments or registration counts changed. Refresh and review the cancellation again." });
      }
    }
    const actor = request.authenticatedUser?.id ?? null;
    const changed = await client.query<{ id: string; cancelled_at: Date | string }>(
      `UPDATE service_events SET cancelled_at=now(),cancelled_by=$3,cancellation_reason=$4,updated_at=now()
        WHERE id=ANY($1::uuid[]) AND department_id=$2 AND cancelled_at IS NULL RETURNING id,cancelled_at`,
      [targetIds, selectedDepartmentId, actor, reason],
    );
    if (!changed.rowCount) { await client.query("ROLLBACK"); return reply.code(409).send({ error: scope === "single" ? "This event is already cancelled." : "All selected gatherings are already cancelled." }); }
    const changedIds = changed.rows.map((row) => row.id);
    const audit = await client.query<{ id: string }>(
      `INSERT INTO service_event_lifecycle_audit(id,department_id,event_id,actor_user_id,action,reason)
       SELECT gen_random_uuid(),$1::uuid,event_id,$3::uuid,'cancelled',$4::text FROM unnest($2::uuid[]) AS affected(event_id) RETURNING id`,
      [selectedDepartmentId, changedIds, actor, reason],
    );
    await queueEventCancellationEmails(client, selectedDepartmentId, audit.rows.map((row) => row.id));
    await client.query(
      `UPDATE event_position_swap_requests SET status='cancelled',responded_at=now()
        WHERE (event_id=ANY($1::uuid[]) OR target_event_id=ANY($1::uuid[])) AND status='pending'`, [changedIds],
    );
    const notificationTable = await client.query<{ table_name: string | null }>("SELECT to_regclass('public.module_notifications')::text AS table_name");
    if (notificationTable.rows[0]?.table_name) {
      // Keep notification records for audit, but prevent any queued reminder
      // email from sending after this transaction commits.
      await client.query(
        "UPDATE module_notifications SET read_at=COALESCE(read_at,now()),email_enabled=false WHERE department_id=$1 AND (event_id=ANY($2::uuid[]) OR related_event_id=ANY($2::uuid[])) AND kind IN ('event_reminder','service_request','follow_up_assignment','follow_up_reminder')",
        [selectedDepartmentId, changedIds],
      );
      const deliveryTable = await client.query<{ table_name: string | null }>("SELECT to_regclass('public.module_notification_email_deliveries')::text AS table_name");
      if (deliveryTable.rows[0]?.table_name) {
        await client.query(
          `UPDATE module_notification_email_deliveries delivery SET status='skipped',last_error='Event cancelled.',updated_at=now()
            WHERE delivery.status IN ('pending','failed') AND delivery.notification_id IN (
              SELECT notification.id FROM module_notifications notification
               WHERE notification.department_id=$1 AND (notification.event_id=ANY($2::uuid[]) OR notification.related_event_id=ANY($2::uuid[]))
                 AND notification.kind IN ('event_reminder','service_request','follow_up_assignment','follow_up_reminder'))`,
          [selectedDepartmentId, changedIds],
        );
      }
      await client.query(
        `WITH affected AS (
           SELECT id,department_id,title,event_date,positions FROM service_events WHERE department_id=$1 AND id=ANY($2::uuid[])
         ), recipients AS (
           SELECT event.id AS event_id,membership.user_id
             FROM affected event
             CROSS JOIN LATERAL jsonb_array_elements(event.positions) AS position
             JOIN department_memberships membership ON membership.department_id=event.department_id AND membership.contact_id::text=lower(position->>'contactId')
           UNION
           SELECT event.id,membership.user_id
             FROM affected event
             JOIN event_registrations registration ON registration.event_id=event.id
             JOIN app_users account ON lower(btrim(account.email))=lower(btrim(registration.email))
             JOIN department_memberships membership ON membership.department_id=event.department_id AND membership.user_id=account.id
            WHERE registration.status IN ('registered','waitlisted')
         )
         INSERT INTO module_notifications(id,department_id,recipient_user_id,kind,title,body,related_event_id,sender_user_id,in_app_enabled,email_enabled)
         SELECT gen_random_uuid(),event.department_id,recipient.user_id,'announcement',left('Event cancelled: ' || event.title,120),
                left('“' || event.title || '” on ' || event.event_date::text || ' has been cancelled. Reason: ' || $3::text,2000),
                event.id,$4::uuid,true,true
           FROM affected event JOIN recipients recipient ON recipient.event_id=event.id
         ON CONFLICT DO NOTHING`,
        [selectedDepartmentId, changedIds, reason, actor],
      );
    }
    await client.query("COMMIT");
    return { cancelled: true, cancelledAt: new Date(changed.rows[0].cancelled_at).toISOString(), ...(request.body.scope ? { cancelledEventIds: changedIds } : {}) };
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
});

app.post<{ Params: { id: string } }>("/api/events/:id/restore", {
  schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } },
}, async (request, reply): Promise<{ restored: true } | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The schedule database is unavailable." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!selectedDepartmentId) return reply;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (!await lockDepartmentForWrite(client, selectedDepartmentId)) { await client.query("ROLLBACK"); return reply.code(423).send({ error: "This location is read-only while it is a redundancy standby or fenced site." }); }
    const event = await client.query<{ cancellation_reason: string | null; source_system: string | null }>(
      "SELECT cancellation_reason,source_system FROM service_events WHERE id=$1 AND department_id=$2 AND cancelled_at IS NOT NULL FOR UPDATE", [request.params.id, selectedDepartmentId],
    );
    if (!event.rowCount) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "This cancelled event could not be found." }); }
    if (event.rows[0].source_system) { await client.query("ROLLBACK"); return reply.code(403).send({ error: "Imported events are read-only." }); }
    await client.query("UPDATE service_events SET cancelled_at=NULL,cancelled_by=NULL,cancellation_reason=NULL,updated_at=now() WHERE id=$1 AND department_id=$2", [request.params.id, selectedDepartmentId]);
    await client.query(
      "INSERT INTO service_event_lifecycle_audit(id,department_id,event_id,actor_user_id,action,reason) VALUES($1,$2,$3,$4,'restored',$5)",
      [randomUUID(), selectedDepartmentId, request.params.id, request.authenticatedUser?.id ?? null, event.rows[0].cancellation_reason ?? ""],
    );
    await client.query("COMMIT");
    return { restored: true };
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
});

app.post<{ Body: CreateServiceEvent }>("/api/events", {
  schema: { body: serviceEventBodySchema },
}, async (request, reply): Promise<ServiceEvent | { seriesId: string; events: ServiceEvent[] } | { error: string }> => {
  if (!databaseReady || !pool) {
    return reply.code(503).send({ error: "Configure DATABASE_URL to enable saved services and events." });
  }
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!selectedDepartmentId) return reply;
  const event = normalizeServiceEventInput(request.body);
  if (!event) return reply.code(400).send({ error: "Enter an event description of up to 2000 characters." });
  const validationError = validateServiceEvent(event);
  if (validationError) return reply.code(400).send({ error: validationError });
  const factSelection = normalizeEventFactSelection(event);
  if (!factSelection) return reply.code(400).send({ error: "Choose valid event fact fields." });
  const responsibles = localServiceResponsibles(event);
  const dates = event.recurrence ? serviceRecurrenceDates(event.eventDate, event.recurrence.endDate, event.recurrence.interval, event.recurrence.excludedDates, event.recurrence.movedDates) : [event.eventDate];
  const rosters = seriesDutyRosters(dates, event.positions ?? [], event.recurrence?.openDuties);
  if (!rosters) return reply.code(400).send({ error: "Check the dates and assigned volunteers for the duties left open." });
  const qualificationDates = event.recurrence ? lastDutyDates(rosters) : event.eventDate;
  const assignmentError = await validateServiceAssignments(selectedDepartmentId, event, request, undefined, qualificationDates);
  if (assignmentError) return reply.code(400).send({ error: assignmentError });
  const seriesId = event.recurrence ? randomUUID() : null;
  const timePlan = seriesId ? reusableServicePlan(event.timePlan ?? []) : event.timePlan ?? [];
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const currentAssignmentError = await validateServiceAssignments(selectedDepartmentId, event, request, client, qualificationDates);
    if (currentAssignmentError) { await client.query("ROLLBACK"); return reply.code(409).send({ error: currentAssignmentError }); }
    const groupError = await validateStaffingGroupAssignments(client, selectedDepartmentId, event.positions ?? [], true);
    if (groupError) { await client.query("ROLLBACK"); return reply.code(409).send({ error: groupError }); }
    if (!await validSelectedFactDefinitions(client, selectedDepartmentId, factSelection.factDefinitionIds)) {
      await client.query("ROLLBACK");
      return reply.code(400).send({ error: "Choose active event facts from this location." });
    }
    const songPlan = await prepareWorshipAgendaWrite(client, selectedDepartmentId, request.authenticatedUser!.id, timePlan);
    if (songPlan.error) { await client.query("ROLLBACK"); return reply.code(400).send({ error: songPlan.error }); }
    const rows: ServiceEventRow[] = [];
    for (const date of dates) {
      const result = await client.query<ServiceEventRow>(
        `INSERT INTO service_events (id, department_id, title, kind, event_date, is_all_day, start_time, end_time, location, description, room, asset_ids, positions, time_plan, recurrence_id, registration_enabled, registration_capacity, registration_token, responsible_contact_id, additional_responsible_contact_ids, delegate_staffing, fact_definition_ids, built_in_fact_keys, description_markdown)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14::jsonb, $15, $16, $17, $18, $19, COALESCE($20::uuid[],'{}'::uuid[]), $21, $22::uuid[], $23::text[], $24)
         RETURNING id, title, kind, event_date::text, is_all_day, extract(epoch FROM updated_at)::text AS roster_revision, to_char(start_time, 'HH24:MI') AS start_time,
                   CASE WHEN end_time IS NULL THEN NULL ELSE to_char(end_time, 'HH24:MI') END AS end_time,
                   location, description, description_markdown, room, asset_ids, positions, time_plan, attendance_adults, attendance_children, attendance_recorded_at, recurrence_id,
                   registration_enabled, registration_capacity, registration_waitlist_mode, registration_token, responsible_contact_id, ${serviceEventResponsiblesSql}, delegate_staffing, fact_definition_ids, built_in_fact_keys, 0::int AS registration_count`,
        [randomUUID(), selectedDepartmentId, event.title, event.kind, date, event.isAllDay ?? false, event.isAllDay ? "00:00" : event.startTime, event.isAllDay ? null : event.endTime ?? null, event.location, event.description ?? null, event.room?.trim() ?? "", event.assetIds ?? [], JSON.stringify(positionsForStorage(rosters.get(date))), JSON.stringify(timePlan), seriesId, event.registrationEnabled ?? false, event.registrationCapacity ?? null, event.registrationEnabled ? randomUUID() : null, responsibles.primary, responsibles.additional, event.delegateStaffing ?? false, factSelection.factDefinitionIds ?? null, factSelection.builtInFactKeys ?? null, event.descriptionMarkdown ?? null],
      );
      rows.push(result.rows[0]);
      await syncEventPositionResponses(client, selectedDepartmentId, result.rows[0].id, result.rows[0].positions);
    }
    await client.query("COMMIT");
    if (seriesId) return reply.code(201).send({ seriesId, events: rows.map(mapSavedServiceEvent) });
    return reply.code(201).send(mapSavedServiceEvent(rows[0]));
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
});

app.put<{ Params: { id: string }; Body: CreateServiceEvent & { expectedRevision?: string } }>("/api/events/:id", {
  schema: {
    params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
    body: { ...serviceEventBodySchema, properties: { ...serviceEventProperties,
      expectedRevision: { type: "string", minLength: 1, maxLength: 64 },
    } },
  },
}, async (request, reply): Promise<ServiceEvent | { error: string }> => {
  if (!databaseReady || !pool) {
    return reply.code(503).send({ error: "Configure DATABASE_URL to enable saved services and events." });
  }
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!selectedDepartmentId) return reply;
  const existing = await pool.query("SELECT source_system FROM service_events WHERE id=$1 AND department_id=$2", [request.params.id, selectedDepartmentId]);
  if (!existing.rowCount) return reply.code(404).send({ error: "This event could not be found." });
  if (existing.rows[0].source_system === "churchtools" || existing.rows[0].source_system === "elvanto") return reply.code(403).send({ error: `This service is managed by ${existing.rows[0].source_system === "churchtools" ? "ChurchTools" : "Elvanto"}. Edit it there and sync again.` });
  const event = normalizeServiceEventInput(request.body);
  if (!event) return reply.code(400).send({ error: "Enter an event description of up to 2000 characters." });
  const validationError = validateServiceEvent(event);
  if (validationError) return reply.code(400).send({ error: validationError });
  const factSelection = normalizeEventFactSelection(event);
  if (!factSelection) return reply.code(400).send({ error: "Choose valid event fact fields." });
  const assignmentError = await validateServiceAssignments(selectedDepartmentId, event, request);
  if (assignmentError) return reply.code(400).send({ error: assignmentError });

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const previousPositionsResult = await client.query<{ id: string; roster_revision: string; positions: ServiceEvent["positions"]; source_system: string | null; time_plan: ServiceEvent["timePlan"]; cancelled_at: Date | null; fact_definition_ids: string[] | null; registration_capacity: number | null; registration_waitlist_mode: EventWaitlistMode }>(
      "SELECT id,extract(epoch FROM updated_at)::text AS roster_revision,positions,source_system,time_plan,cancelled_at,fact_definition_ids,registration_capacity,registration_waitlist_mode FROM service_events WHERE id=$1 AND department_id=$2 FOR UPDATE",
      [request.params.id, selectedDepartmentId],
    );
    if (!previousPositionsResult.rowCount) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "This event could not be found." }); }
    if (request.body.expectedRevision !== undefined && request.body.expectedRevision !== previousPositionsResult.rows[0].roster_revision) {
      await client.query("ROLLBACK");
      return reply.code(409).send({ error: "This event changed while you were editing. Reopen it from the refreshed schedule before saving." });
    }
    if (previousPositionsResult.rows[0].cancelled_at) { await client.query("ROLLBACK"); return reply.code(409).send({ error: "This event has been cancelled. Restore it before editing assignments." }); }
    const currentAssignmentError = await validateServiceAssignments(selectedDepartmentId, event, request, client);
    if (currentAssignmentError) { await client.query("ROLLBACK"); return reply.code(409).send({ error: currentAssignmentError }); }
    if (!await confirmedResponsibleChanges(client, selectedDepartmentId, [request.params.id], event)) {
      await client.query("ROLLBACK");
      return reply.code(409).send({ error: "Archived responsible contacts changed or need confirmation. Refresh the schedule and review the selected gatherings." });
    }
    const previous = previousPositionsResult.rows[0];
    if (!await validSelectedFactDefinitions(client, selectedDepartmentId, factSelection.factDefinitionIds, previous.fact_definition_ids ?? [])) {
      await client.query("ROLLBACK");
      return reply.code(400).send({ error: "Choose active event facts from this location." });
    }
    const songPlan = event.timePlan && await prepareWorshipAgendaWrite(client, selectedDepartmentId, request.authenticatedUser!.id,
      event.timePlan, [{ id: previous.id, items: previous.time_plan ?? [] }]);
    if (songPlan?.error) { await client.query("ROLLBACK"); return reply.code(400).send({ error: songPlan.error }); }
    const timePlan = songPlan?.plans?.[0];
    if (event.positions?.some((position, index) => position.guestAssigneeName != null
      && (previous.source_system || isSourceManagedServicePosition(previous.positions?.[index])))) {
      await client.query("ROLLBACK");
      return reply.code(409).send({ error: "Imported service assignments are read-only." });
    }
    const positions = preserveUnchangedChurchToolsStaffing(previous.positions ?? [], preserveGuestAssignments(previous.positions ?? [], event.positions ?? []));
    const groupError = await validateStaffingGroupAssignments(client, selectedDepartmentId,
      newCatalogStaffingAssignments(previous.positions ?? [], positions), true);
    if (groupError) { await client.query("ROLLBACK"); return reply.code(409).send({ error: groupError }); }
    const responsibles = localServiceResponsibles(event);
    const result = await client.query<ServiceEventRow>(
    `UPDATE service_events
        SET title = $3, kind = $4, event_date = $5, is_all_day = $6, start_time = $7, end_time = $8,
            location = $9, description = $10, room = $11, asset_ids=$12::uuid[] || ARRAY(
              SELECT saved.asset_id FROM unnest(service_events.asset_ids) saved(asset_id)
              JOIN bookable_resources resource ON resource.id=saved.asset_id AND resource.department_id=$2
              WHERE NOT (saved.asset_id=ANY($12::uuid[]))
                AND NOT can_view_bookable_resource(resource.department_id,resource.visibility_group_id,$20,$21)
            ), positions = $13::jsonb, time_plan = CASE WHEN shared_agenda_source_id IS NULL THEN COALESCE($14::jsonb,time_plan) ELSE time_plan END,
            registration_enabled = $15, registration_capacity = $16,
            registration_token = CASE WHEN $15 THEN COALESCE(registration_token, $17::uuid) ELSE NULL END,
            responsible_contact_id = CASE WHEN $19::boolean THEN $18::uuid ELSE responsible_contact_id END,
            additional_responsible_contact_ids=COALESCE($22::uuid[],additional_responsible_contact_ids),
            delegate_staffing=COALESCE($23::boolean,delegate_staffing),
            fact_definition_ids=CASE WHEN $24 THEN $25::uuid[] ELSE fact_definition_ids END,
            built_in_fact_keys=CASE WHEN $26 THEN $27::text[] ELSE built_in_fact_keys END,
            description_markdown=CASE WHEN $28::boolean THEN $29::text ELSE description_markdown END, updated_at = now()
      WHERE id = $1 AND department_id = $2
      RETURNING id, title, kind, event_date::text, is_all_day, extract(epoch FROM updated_at)::text AS roster_revision, to_char(start_time, 'HH24:MI') AS start_time,
                CASE WHEN end_time IS NULL THEN NULL ELSE to_char(end_time, 'HH24:MI') END AS end_time,
                location, description, description_markdown, room, asset_ids, positions, time_plan, shared_agenda_source_id, agenda_locked, agenda_title, attendance_adults, attendance_children, attendance_recorded_at, recurrence_id, source_system,
                 registration_enabled, registration_capacity, registration_waitlist_mode, registration_token, responsible_contact_id, ${serviceEventResponsiblesSql}, ${archivedResponsiblesSql} AS archived_responsibles, delegate_staffing, fact_definition_ids, built_in_fact_keys, cancelled_at, cancellation_reason,
                (SELECT count(*)::int FROM event_registrations registration WHERE registration.event_id=service_events.id AND registration.status='registered') AS registration_count`,
    [request.params.id, selectedDepartmentId, event.title, event.kind, event.eventDate, event.isAllDay ?? false, event.isAllDay ? "00:00" : event.startTime, event.isAllDay ? null : event.endTime ?? null, event.location, event.description ?? null, event.room?.trim() ?? "", event.assetIds ?? [], JSON.stringify(positions), timePlan ? JSON.stringify(timePlan) : null, event.registrationEnabled ?? false, event.registrationCapacity ?? null, event.registrationEnabled ? randomUUID() : null, responsibles.primary, responsibles.updatePrimary, request.authenticatedUser!.id, isResourceBookingManager(request, isServerModuleEnabled("resource-scheduler")), responsibles.additional, event.delegateStaffing ?? null,
      factSelection.factDefinitionIds !== undefined, factSelection.factDefinitionIds ?? null,
      factSelection.builtInFactKeys !== undefined, factSelection.builtInFactKeys ?? null,
      event.descriptionMarkdown !== undefined, event.descriptionMarkdown ?? null],
  );
    if (!result.rowCount) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "This event could not be found." }); }
    await syncEventPositionResponses(client, selectedDepartmentId, request.params.id, positions, previous.positions);
    const updatedEvent = result.rows[0];
    if (previous.registration_waitlist_mode === "automatic" && registrationCapacityIncreased(previous.registration_capacity, event.registrationCapacity)) {
      if (!await lockDepartmentForWrite(client, selectedDepartmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const promoted = await promoteAutomaticEventWaitlist(client, updatedEvent.id);
      updatedEvent.registration_count = (updatedEvent.registration_count ?? 0) + (promoted.get(updatedEvent.id)?.length ?? 0);
    }
    if (updatedEvent.shared_agenda_source_id) {
      const { rows: [agenda] } = await client.query<{ shared_agenda_source_id: string | null; agenda_locked: boolean; agenda_title: string | null }>(
        `SELECT event.shared_agenda_source_id,COALESCE(owner.agenda_locked,event.agenda_locked) AS agenda_locked,
                CASE WHEN event.shared_agenda_source_id IS NULL THEN event.agenda_title ELSE owner.agenda_title END AS agenda_title
          FROM service_events event LEFT JOIN service_events owner
            ON owner.id=event.shared_agenda_source_id AND owner.department_id=event.department_id
         WHERE event.id=$1 AND event.department_id=$2`, [request.params.id, selectedDepartmentId],
      );
      updatedEvent.shared_agenda_source_id = agenda.shared_agenda_source_id;
      updatedEvent.agenda_locked = agenda.agenda_locked;
      updatedEvent.agenda_title = agenda.agenda_title;
    }
    const access = await readWorshipAgendaSongAccess(client, selectedDepartmentId, request.authenticatedUser!.id, [updatedEvent.time_plan ?? []]);
    await client.query("COMMIT");
    return mapSavedServiceEvent({ ...updatedEvent, time_plan: sanitizeWorshipAgendaSongs(updatedEvent.time_plan ?? [], access, updatedEvent.id),
      asset_ids: event.assetIds ?? [] });
  } catch (error) {
    await client.query("ROLLBACK");
    if ((error as { constraint?: string }).constraint === "service_event_agenda_locked") {
      return reply.code(423).send({ error: "Unlock the run sheet before editing it." });
    }
    throw error;
  }
  finally { client.release(); }
});

app.put<{ Params: { id: string }; Querystring: { scope?: "all" | "following"; staffing?: "selected" | "replace"; agenda?: "selected" | "replace" }; Body: CreateServiceEvent & { expectedSeries?: SeriesPreview } }>("/api/events/:id/series", {
  schema: {
    params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
    querystring: { type: "object", properties: { scope: { type: "string", enum: ["all", "following"] }, staffing: { type: "string", enum: ["selected", "replace"] }, agenda: { type: "string", enum: ["selected", "replace"] } } },
    body: { ...serviceEventBodySchema, properties: {
      ...Object.fromEntries(Object.entries(serviceEventProperties).filter(([key]) => key !== "recurrence")),
      expectedSeries: { type: "object", required: ["seriesId", "dates"], additionalProperties: false, properties: {
        seriesId: { type: "string", format: "uuid" },
        dates: { type: "array", minItems: 1, items: { type: "object", additionalProperties: false,
          required: ["id", "eventDate", "startTime"], properties: {
            rosterRevision: { type: "string", minLength: 1, maxLength: 64 },
            id: { type: "string", format: "uuid" }, eventDate: { type: "string", format: "date" },
            startTime: { type: "string", pattern: "^[0-9]{2}:[0-9]{2}$" },
          } } },
      } },
    } },
  },
}, async (request, reply): Promise<ServiceEvent[] | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "Configure DATABASE_URL to enable saved services and events." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!selectedDepartmentId) return reply;
  const event = normalizeServiceEventInput(request.body);
  if (!event) return reply.code(400).send({ error: "Enter an event description of up to 2000 characters." });
  const validationError = validateServiceEvent({ ...event, recurrence: undefined });
  if (validationError) return reply.code(400).send({ error: validationError });
  const factSelection = normalizeEventFactSelection(event);
  if (!factSelection) return reply.code(400).send({ error: "Choose valid event fact fields." });
  const assignmentError = await validateServiceAssignments(selectedDepartmentId, event, request);
  if (assignmentError) return reply.code(400).send({ error: assignmentError });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (!await lockDepartmentForWrite(client, selectedDepartmentId)) {
      await client.query("ROLLBACK");
      return reply.code(423).send({ error: "This location is read-only." });
    }
    const source = (await client.query<{ recurrence_id: string | null; source_system: string | null }>(
      "SELECT recurrence_id,source_system FROM service_events WHERE id=$1 AND department_id=$2", [request.params.id, selectedDepartmentId],
    )).rows[0];
    if (!source || source.source_system || !source.recurrence_id) {
      await client.query("ROLLBACK");
      if (!source) return reply.code(404).send({ error: "This event could not be found." });
      if (source.source_system) return reply.code(403).send({ error: "Imported gatherings are read-only. Edit them in the source system and sync again." });
      return reply.code(400).send({ error: "This gathering is not part of a recurring series." });
    }
    const series = await lockServiceSeries(client, selectedDepartmentId, source.recurrence_id);
    const selectedIndex = series.findIndex((row) => row.id === request.params.id.toLowerCase());
    if (selectedIndex < 0) {
      await client.query("ROLLBACK");
      return reply.code(409).send({ error: "This series changed while you were editing it. Refresh the schedule and try again." });
    }
    const following = request.query.scope === "following";
    const affected = following ? series.slice(selectedIndex) : series;
    const preview = request.body.expectedSeries;
    if (preview && !matchesSeriesPreview(preview, source.recurrence_id, affected)) {
      await client.query("ROLLBACK");
      return reply.code(409).send({ error: "The series changed while you were editing. Refresh the schedule and review the dates, staffing and service plans before saving." });
    }
    if (affected.some((row) => row.cancelled_at || row.source_system)) {
      await client.query("ROLLBACK");
      return reply.code(409).send({ error: "The selected gatherings include cancelled or imported events. Restore cancelled gatherings or choose a different scope." });
    }
    const utcDate = (date: string) => Date.parse(date + "T00:00:00Z");
    const dateShift = utcDate(event.eventDate) - utcDate(series[selectedIndex].event_date);
    const staffing = seriesStaffingTargets(affected, series[selectedIndex], request.query.staffing ?? "selected", dateShift);
    if (staffing.targets.some(row => event.positions?.some((position, index) => position.guestAssigneeName != null
      && isSourceManagedServicePosition(row.positions?.[index])))) {
      await client.query("ROLLBACK");
      return reply.code(409).send({ error: "Imported service assignments are read-only." });
    }
    const dayDelta = dateShift / 86400000;
    for (const { row, date } of staffing.recheck) {
      const qualifiedSlots = row.positions?.filter(slot => slot.contactId && slot.qualificationIds?.length);
      if (!qualifiedSlots?.length) continue;
      const error = await validatePositionRequirements(selectedDepartmentId, qualifiedSlots, client, date);
      if (error) { await client.query("ROLLBACK"); return reply.code(409).send({ error: date + " · " + error }); }
    }
    const currentAssignmentError = await validateServiceAssignments(selectedDepartmentId, event, request, client, staffing.requiredThrough);
    if (currentAssignmentError) { await client.query("ROLLBACK"); return reply.code(409).send({ error: currentAssignmentError }); }
    if (!await confirmedResponsibleChanges(client, selectedDepartmentId, affected.map(row => row.id), event)) {
      await client.query("ROLLBACK");
      return reply.code(409).send({ error: "Archived responsible contacts changed or need confirmation. Refresh the schedule and review the selected gatherings." });
    }
    const existingFactIds = (affected[0].fact_definition_ids ?? []).filter(id => affected.every(row => row.fact_definition_ids?.includes(id)));
    if (!await validSelectedFactDefinitions(client, selectedDepartmentId, factSelection.factDefinitionIds, existingFactIds)) {
      await client.query("ROLLBACK");
      return reply.code(400).send({ error: "Choose active event facts from this location." });
    }
    const selected = series[selectedIndex];
    if (event.timePlan && request.query.agenda === "replace" && affected.some(row => row.shared_agenda_source_id || row.agenda_locked)) {
      await client.query("ROLLBACK");
      return reply.code(409).send({ error: "The selection contains a locked or shared service plan. Turn off plan replacement or choose a different range." });
    }
    const agendaTargets = request.query.agenda === "replace" ? affected : [selected];
    const songPlan = !selected.shared_agenda_source_id && event.timePlan ? await prepareWorshipAgendaWrite(client, selectedDepartmentId, request.authenticatedUser!.id,
      request.query.agenda === "replace" ? reusableServicePlan(event.timePlan) : event.timePlan, agendaTargets.map(row => ({ id: row.id, items: row.time_plan ?? [] })), selected.id) : undefined;
    if (songPlan?.error) { await client.query("ROLLBACK"); return reply.code(400).send({ error: songPlan.error }); }
    const plansByEvent = songPlan?.plans && Object.fromEntries(agendaTargets.map((row, index) => [row.id, songPlan.plans![index]]));
    const positionsByEvent = Object.fromEntries(staffing.targets.map(row => [row.id, preserveUnchangedChurchToolsStaffing(
      row.positions ?? [], preserveGuestAssignments(row.positions ?? [], event.positions ?? []))]));
    const newlyAssigned = staffing.targets.flatMap(row => newCatalogStaffingAssignments(row.positions ?? [], positionsByEvent[row.id]));
    const groupError = await validateStaffingGroupAssignments(client, selectedDepartmentId, newlyAssigned, true);
    if (groupError) { await client.query("ROLLBACK"); return reply.code(409).send({ error: groupError }); }
    const responsibles = localServiceResponsibles(event);
    const result = await client.query<ServiceEventRow>(
    `UPDATE service_events SET event_date=event_date + $3::integer, title=$4, kind=$5, is_all_day=$6, start_time=$7, end_time=$8,
       location=$9, description=$10, room=$11, asset_ids=$12::uuid[] || ARRAY(
              SELECT saved.asset_id FROM unnest(service_events.asset_ids) saved(asset_id)
              JOIN bookable_resources resource ON resource.id=saved.asset_id AND resource.department_id=$1
              WHERE NOT (saved.asset_id=ANY($12::uuid[]))
                AND NOT can_view_bookable_resource(resource.department_id,resource.visibility_group_id,$19,$20)
            ), positions=COALESCE(($13::jsonb)->(service_events.id::text), service_events.positions), time_plan=COALESCE(($14::jsonb)->(service_events.id::text),time_plan),
       registration_enabled=$15, registration_capacity=$16,
       registration_token=CASE WHEN $15 THEN COALESCE(registration_token, gen_random_uuid()) ELSE NULL END,
       responsible_contact_id=CASE WHEN $18::boolean THEN $17::uuid ELSE responsible_contact_id END,
       additional_responsible_contact_ids=COALESCE($21::uuid[],additional_responsible_contact_ids),
       delegate_staffing=COALESCE($22::boolean,delegate_staffing), recurrence_id=$23,
       fact_definition_ids=CASE WHEN $24 THEN $25::uuid[] ELSE fact_definition_ids END,
       built_in_fact_keys=CASE WHEN $26 THEN $27::text[] ELSE built_in_fact_keys END,
       description_markdown=CASE WHEN $28::boolean THEN $29::text ELSE description_markdown END, updated_at=now()
     WHERE department_id=$1 AND id=ANY($2::uuid[])
     RETURNING id,title,kind,event_date::text,is_all_day,extract(epoch FROM updated_at)::text AS roster_revision,to_char(start_time,'HH24:MI') AS start_time,
       CASE WHEN end_time IS NULL THEN NULL ELSE to_char(end_time,'HH24:MI') END AS end_time,
       location,description,description_markdown,room,asset_ids,positions,time_plan,agenda_locked,agenda_title,attendance_adults,attendance_children,attendance_recorded_at,recurrence_id,source_system,
       registration_enabled,registration_capacity,registration_waitlist_mode,registration_token,responsible_contact_id,${serviceEventResponsiblesSql},${archivedResponsiblesSql} AS archived_responsibles,delegate_staffing,fact_definition_ids,built_in_fact_keys,cancelled_at,cancellation_reason,
       (SELECT count(*)::int FROM event_registrations registration WHERE registration.event_id=service_events.id AND registration.status='registered') AS registration_count`,
    [selectedDepartmentId, affected.map(row => row.id), dayDelta, event.title, event.kind, event.isAllDay ?? false, event.isAllDay ? "00:00" : event.startTime, event.isAllDay ? null : event.endTime ?? null, event.location, event.description ?? null, event.room?.trim() ?? "", event.assetIds ?? [], JSON.stringify(positionsByEvent), plansByEvent ? JSON.stringify(plansByEvent) : null, event.registrationEnabled ?? false, event.registrationCapacity ?? null, responsibles.primary, responsibles.updatePrimary, request.authenticatedUser!.id, isResourceBookingManager(request, isServerModuleEnabled("resource-scheduler")), responsibles.additional, event.delegateStaffing ?? null, following && selectedIndex > 0 ? randomUUID() : source.recurrence_id,
      factSelection.factDefinitionIds !== undefined, factSelection.factDefinitionIds ?? null,
      factSelection.builtInFactKeys !== undefined, factSelection.builtInFactKeys ?? null,
      event.descriptionMarkdown !== undefined, event.descriptionMarkdown ?? null],
  );
    const expanded = affected.filter(row => row.registration_waitlist_mode === "automatic"
      && registrationCapacityIncreased(row.registration_capacity, event.registrationCapacity));
    const promoted = await promoteAutomaticEventWaitlist(client, expanded.map(row => row.id));
    for (const row of result.rows) row.registration_count = (row.registration_count ?? 0) + (promoted.get(row.id)?.length ?? 0);
    for (const row of staffing.targets) await syncEventPositionResponses(client, selectedDepartmentId, row.id, positionsByEvent[row.id], row.positions);
    const access = await readWorshipAgendaSongAccess(client, selectedDepartmentId, request.authenticatedUser!.id, result.rows.map(row => row.time_plan ?? []));
    await client.query("COMMIT");
    return result.rows.map((row) => mapSavedServiceEvent({ ...row, time_plan: sanitizeWorshipAgendaSongs(row.time_plan ?? [], access, row.id),
      asset_ids: event.assetIds ?? [] }));
  } catch (error) {
    await client.query("ROLLBACK");
    if ((error as { constraint?: string }).constraint === "service_event_agenda_locked") {
      return reply.code(423).send({ error: "Unlock the run sheet before editing it." });
    }
    throw error;
  }
  finally { client.release(); }
});

app.delete<{ Params: { id: string } }>("/api/events/:id/series", {
  schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } },
}, async (request, reply): Promise<{ deleted: number } | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "Configure DATABASE_URL to enable saved services and events." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!selectedDepartmentId) return reply;
  const existing = await pool.query<{ recurrence_id: string | null; source_system: string | null }>("SELECT recurrence_id,source_system FROM service_events WHERE id=$1 AND department_id=$2", [request.params.id, selectedDepartmentId]);
  if (!existing.rowCount) return reply.code(404).send({ error: "This event could not be found." });
  if (existing.rows[0].source_system === "churchtools" || existing.rows[0].source_system === "elvanto") return reply.code(403).send({ error: `This service is managed by ${existing.rows[0].source_system === "churchtools" ? "ChurchTools" : "Elvanto"}. Remove it there and sync again.` });
  if (!existing.rows[0].recurrence_id) return reply.code(400).send({ error: "This gathering is not part of a recurring series." });
  const result = await pool.query("DELETE FROM service_events WHERE department_id=$1 AND recurrence_id=$2 RETURNING id", [selectedDepartmentId, existing.rows[0].recurrence_id]);
  return { deleted: result.rowCount ?? 0 };
});

app.put<{ Params: { id: string; positionIndex: string }; Body: { status: "pending" | "accepted" | "declined"; expectedPositionName?: string; declineReason?: unknown; confirmationComment?: unknown } }>("/api/events/:id/positions/:positionIndex/response", {
  schema: {
    params: { type: "object", required: ["id", "positionIndex"], properties: { id: { type: "string", format: "uuid" }, positionIndex: { type: "string", pattern: "^(0|[1-9]\\d*)$" } } },
    body: { type: "object", additionalProperties: false, required: ["status"], properties: { status: { type: "string", enum: ["pending", "accepted", "declined"] },
      expectedPositionName: { type: "string", minLength: 1, maxLength: 2000 }, declineReason: {}, confirmationComment: {} } },
  },
}, async (request, reply): Promise<{ status: string } | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The schedule database is unavailable." });
  const hasReason = request.body.declineReason !== undefined;
  const declineReason = hasReason ? normalizeDutyDeclineReason(request.body.declineReason) : null;
  if (hasReason && (request.body.status !== "declined" || declineReason === undefined)) {
    return reply.code(400).send({ error: "A decline reason can only accompany a declined response and can contain up to 500 characters." });
  }
  const hasComment = request.body.confirmationComment !== undefined;
  const confirmationComment = hasComment ? normalizeDutyDeclineReason(request.body.confirmationComment) : null;
  if (hasComment && (request.body.status !== "accepted" || confirmationComment === undefined)) {
    return reply.code(400).send({ error: "A confirmation comment can only accompany an acceptance and can contain up to 500 characters." });
  }
  if (confirmationComment && !request.body.expectedPositionName?.trim()) {
    return reply.code(400).send({ error: "Refresh the duty and identify the position before adding a confirmation comment." });
  }
  const privateText = Boolean(declineReason || confirmationComment);
  if (privateText && (request.authenticatedUser?.isServiceUser || request.headers.authorization)) {
    return reply.code(403).send({ error: confirmationComment ? "A personal sign-in is required to submit a confirmation comment." : "A personal sign-in is required to submit a decline reason." });
  }
  const csrfError = request.body.status === "declined" || confirmationComment ? moduleMutationError(request) : null;
  if (privateText && csrfError) return reply.code(403).send({ error: csrfError });
  const selectedDepartmentId = await activeDepartmentId(request, reply);
  if (!selectedDepartmentId) return reply;
  const linkedContact = await pool.query<{ contact_id: string | null }>("SELECT contact_id FROM department_memberships WHERE user_id=$1 AND department_id=$2", [request.authenticatedUser?.id, selectedDepartmentId]);
  const contactId = linkedContact.rows[0]?.contact_id;
  if (!contactId) return reply.code(409).send({ error: "Link your location membership to your person record before responding to service requests." });
  const positionIndex = Number(request.params.positionIndex);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (privateText && !(await client.query(`
      SELECT 1 FROM department_memberships membership
      JOIN contacts person ON person.id=membership.contact_id AND person.department_id=membership.department_id AND person.archived_at IS NULL
      JOIN app_users account ON account.id=membership.user_id AND account.is_enabled AND NOT account.is_service_user
      WHERE membership.user_id=$1 AND membership.department_id=$2 AND membership.contact_id=$3
      FOR SHARE OF membership,person,account`, [request.authenticatedUser?.id, selectedDepartmentId, contactId])).rowCount) {
      await client.query("ROLLBACK");
      return reply.code(403).send({ error: confirmationComment ? "An active person record linked to your account is required to submit a confirmation comment." : "An active person record linked to your account is required to submit a decline reason." });
    }
    const eventResult = await client.query<{ positions: ServiceEvent["positions"]; source_system: string | null; cancelled_at: Date | null }>("SELECT positions,source_system,cancelled_at FROM service_events WHERE id=$1 AND department_id=$2 FOR UPDATE", [request.params.id, selectedDepartmentId]);
    if (!eventResult.rowCount) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "This gathering could not be found." }); }
    if (eventResult.rows[0].cancelled_at) { await client.query("ROLLBACK"); return reply.code(409).send({ error: "This event has been cancelled. Volunteer responses are closed." }); }
    if (eventResult.rows[0].source_system === "churchtools" || eventResult.rows[0].source_system === "elvanto") { await client.query("ROLLBACK"); return reply.code(403).send({ error: "Imported service assignments are read-only." }); }
    const position = eventResult.rows[0].positions?.[positionIndex];
    if (!position || position.contactId !== contactId) { await client.query("ROLLBACK"); return reply.code(403).send({ error: "You are not assigned to this service position." }); }
    if (privateText && isSourceManagedServicePosition(position)) {
      await client.query("ROLLBACK");
      return reply.code(403).send({ error: confirmationComment ? "Confirmation comments are only supported for locally managed service assignments." : "Decline reasons are only supported for locally managed service assignments." });
    }
    if (request.body.expectedPositionName !== undefined && request.body.expectedPositionName !== position.name) {
      await client.query("ROLLBACK");
      return reply.code(409).send({ error: "This role changed. Refresh the event and try again." });
    }
    if (confirmationComment) {
      const enabled = position.staffingRoleId && (await client.query(
        "SELECT 1 FROM service_staffing_roles WHERE department_id=$1 AND id=$2 AND archived_at IS NULL AND allow_comment_on_confirmation FOR SHARE",
        [selectedDepartmentId, position.staffingRoleId],
      )).rowCount;
      if (!enabled) {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "Confirmation comments are disabled for this role." });
      }
    }
    if (request.body.status !== "accepted" && position.staffingRoleId) {
      const rule = await client.query<{ self_decline_allowed: boolean }>(
        "SELECT self_decline_allowed FROM service_staffing_roles WHERE department_id=$1 AND id=$2 FOR SHARE",
        [selectedDepartmentId, position.staffingRoleId],
      );
      if (rule.rows[0]?.self_decline_allowed === false) {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "Contact an event manager to decline this role." });
      }
    }
    const { rows: [previousResponse] } = await client.query<{ status: "pending" | "accepted" | "declined" }>(
      "SELECT status FROM event_position_responses WHERE event_id=$1 AND position_index=$2", [request.params.id, positionIndex],
    );
    if (confirmationComment && previousResponse?.status === "accepted") {
      await client.query("ROLLBACK");
      return reply.code(409).send({ error: "This duty is already confirmed. Refresh the event before continuing." });
    }
    const result = await client.query<{ status: string }>(
      `INSERT INTO event_position_responses (event_id,position_index,contact_id,status,responded_at)
       VALUES ($1,$2,$3,$4,CASE WHEN $4='pending' THEN NULL ELSE now() END)
       ON CONFLICT (event_id,position_index) DO UPDATE SET status=EXCLUDED.status,
         responded_at=CASE WHEN event_position_responses.status IS DISTINCT FROM EXCLUDED.status THEN EXCLUDED.responded_at ELSE event_position_responses.responded_at END,
         updated_at=CASE WHEN event_position_responses.status IS DISTINCT FROM EXCLUDED.status THEN now() ELSE event_position_responses.updated_at END
       WHERE event_position_responses.contact_id=EXCLUDED.contact_id
       RETURNING status`,
      [request.params.id, positionIndex, contactId, request.body.status],
    );
    if (!result.rowCount) { await client.query("ROLLBACK"); return reply.code(409).send({ error: "This position assignment has changed. Refresh the schedule and try again." }); }
    if (previousResponse?.status !== request.body.status) {
      const [transition] = await appendDutyRequestHistory(client, selectedDepartmentId, request.params.id,
        [{ contactId, positionIndex, positionName: position.name, status: request.body.status, declineReason, confirmationComment }], "volunteer");
      await queueStaffingRoleWatchChanges(client, selectedDepartmentId, request.params.id, {
        positions: [position], responses: new Map([[0, { contactId, status: previousResponse?.status ?? "pending" }]]),
      }, { positions: [position], responses: new Map([[0, { contactId, status: request.body.status }]]) });
      if (transition && request.body.status === "declined" && !csrfError && !isSourceManagedServicePosition(position)
        && !request.authenticatedUser?.isServiceUser && !request.headers.authorization && isServerModuleEnabled("notifications")) {
        await queuePeerDutyDecline(client, selectedDepartmentId, transition.id);
      }
    }
    await client.query("COMMIT");
    return { status: result.rows[0].status };
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
});

app.get("/api/events/volunteer-qualifications", async (request, reply) => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The schedule database is unavailable." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!selectedDepartmentId) return reply;
  const result = await pool.query<{ id: string; name: string; category: string; active: boolean; contact_ids: string[]; expirations: Record<string, string>; requires_verification: boolean; verified_contact_ids: string[] }>(
    `SELECT qualification.id,qualification.name,qualification.category,qualification.active,qualification.requires_verification,
            COALESCE(array_agg(assignment.contact_id ORDER BY person.last_name,person.first_name) FILTER (WHERE assignment.contact_id IS NOT NULL),'{}') AS contact_ids,
            COALESCE(array_agg(assignment.contact_id ORDER BY assignment.contact_id) FILTER (WHERE assignment.verified_at IS NOT NULL),'{}') AS verified_contact_ids,
            COALESCE(jsonb_object_agg(assignment.contact_id,assignment.expires_on::text) FILTER (WHERE assignment.expires_on IS NOT NULL),'{}') AS expirations
       FROM service_volunteer_qualifications qualification
       LEFT JOIN contact_service_qualifications assignment ON assignment.qualification_id=qualification.id AND assignment.department_id=qualification.department_id
       LEFT JOIN contacts person ON person.id=assignment.contact_id AND person.department_id=assignment.department_id
      WHERE qualification.department_id=$1
      GROUP BY qualification.id ORDER BY lower(qualification.category),lower(qualification.name)`, [selectedDepartmentId],
  );
  return result.rows.map((row) => ({ id: row.id, name: row.name, category: row.category, active: row.active, contactIds: row.contact_ids, expirations: row.expirations, requiresVerification: row.requires_verification, verifiedContactIds: row.verified_contact_ids }));
});

app.post<{ Body: { name: string; category: string } }>("/api/events/volunteer-qualifications", {
  schema: { body: { type: "object", additionalProperties: false, required: ["name", "category"], properties: { name: { type: "string", minLength: 1, maxLength: 80 }, category: { type: "string", minLength: 1, maxLength: 80 } } } },
}, async (request, reply) => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The schedule database is unavailable." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!selectedDepartmentId) return reply;
  if (!request.body.name.trim() || !request.body.category.trim()) return reply.code(400).send({ error: "Enter both a qualification and a category." });
  try {
    const id = randomUUID();
    await pool.query("INSERT INTO service_volunteer_qualifications(id,department_id,name,category,created_by) VALUES($1,$2,$3,$4,$5)", [id, selectedDepartmentId, request.body.name.trim(), request.body.category.trim(), request.authenticatedUser?.id ?? null]);
    return reply.code(201).send({ id, name: request.body.name.trim(), category: request.body.category.trim(), active: true, contactIds: [] });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "23505") return reply.code(409).send({ error: "A qualification with this name already exists at this location." });
    throw error;
  }
});

app.put<{ Params: { id: string }; Body: { name: string; category: string; active: boolean; requiresVerification?: boolean } }>("/api/events/volunteer-qualifications/:id", {
  schema: { params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } }, body: { type: "object", additionalProperties: false, required: ["name", "category", "active"], properties: { name: { type: "string", minLength: 1, maxLength: 80 }, category: { type: "string", minLength: 1, maxLength: 80 }, active: { type: "boolean" }, requiresVerification: { type: "boolean" } } } },
}, async (request, reply) => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The schedule database is unavailable." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!selectedDepartmentId) return reply;
  if (!request.body.name.trim() || !request.body.category.trim()) return reply.code(400).send({ error: "Enter both a qualification and a category." });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const existing = await client.query<{ active: boolean; requires_verification: boolean }>("SELECT active,requires_verification FROM service_volunteer_qualifications WHERE id=$1 AND department_id=$2 FOR UPDATE", [request.params.id, selectedDepartmentId]);
    if (!existing.rowCount) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "The qualification was not found." }); }
    if (!request.body.active) {
      const used = await client.query(
        `SELECT 1 FROM service_events event
         CROSS JOIN LATERAL jsonb_array_elements(COALESCE(event.positions,'[]'::jsonb)) AS pos
         WHERE event.department_id=$1 AND event.event_date>=CURRENT_DATE AND pos->'qualificationIds' ? $2 LIMIT 1`, [selectedDepartmentId, request.params.id],
      );
      const usedByTemplate = await client.query(
        `SELECT 1 FROM service_plan_templates template
         CROSS JOIN LATERAL jsonb_array_elements(COALESCE(template.positions,'[]'::jsonb)) AS position
         WHERE template.department_id=$1 AND template.active=true AND position->'qualificationIds' ? $2 LIMIT 1`,
        [selectedDepartmentId, request.params.id],
      );
      if (used.rowCount || usedByTemplate.rowCount) { await client.query("ROLLBACK"); return reply.code(409).send({ error: "Remove this qualification from service roles and active templates before deactivating it." }); }
    }
    const current = existing.rows[0];
    const requiresVerification = request.body.requiresVerification ?? current.requires_verification;
    if (request.body.active && requiresVerification && (!current.active || !current.requires_verification)) {
      const conflict = await findServiceVerificationConflict(client, selectedDepartmentId, request.params.id);
      if (conflict) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: `Verify or reassign the volunteers for “${conflict}” before requiring verification.` });
      }
    }
    await client.query("UPDATE service_volunteer_qualifications SET name=$3,category=$4,active=$5,requires_verification=$6,updated_at=now() WHERE id=$1 AND department_id=$2",
      [request.params.id, selectedDepartmentId, request.body.name.trim(), request.body.category.trim(), request.body.active, requiresVerification]);
    await client.query("COMMIT");
    return { saved: true };
  } catch (error) {
    await client.query("ROLLBACK");
    if (error && typeof error === "object" && "code" in error && error.code === "23505") return reply.code(409).send({ error: "A qualification with this name already exists at this location." });
    throw error;
  } finally { client.release(); }
});

app.put<{ Params: { id: string }; Body: { contactIds: string[]; expirations?: Record<string, string | null> } }>("/api/events/volunteer-qualifications/:id/volunteers", {
  schema: { params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } }, body: { type: "object", additionalProperties: false, required: ["contactIds"], properties: { contactIds: { type: "array", maxItems: 2000, uniqueItems: true, items: { type: "string", format: "uuid" } }, expirations: { type: "object", maxProperties: 2000, propertyNames: { format: "uuid" }, additionalProperties: { anyOf: [{ type: "string", format: "date" }, { type: "null" }] } } } } },
}, async (request, reply) => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The schedule database is unavailable." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!selectedDepartmentId) return reply;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const qualification = await client.query("SELECT id FROM service_volunteer_qualifications WHERE id=$1 AND department_id=$2 AND active=true FOR UPDATE", [request.params.id, selectedDepartmentId]);
    if (!qualification.rowCount) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "The active qualification was not found." }); }
    const volunteers = request.body.contactIds.map((id) => id.toLowerCase());
    const expirationEntries = Object.entries(request.body.expirations ?? {}).map(([id, date]) => [id.toLowerCase(), date] as const);
    const expirations = Object.fromEntries(expirationEntries);
    const volunteerIds = new Set(volunteers);
    if (volunteerIds.size !== volunteers.length || Object.keys(expirations).length !== expirationEntries.length || Object.keys(expirations).some((id) => !volunteerIds.has(id))) {
      await client.query("ROLLBACK");
      return reply.code(400).send({ error: "Choose one expiration per selected volunteer." });
    }
    if (volunteers.length) {
      const contactsResult = await client.query("SELECT id FROM contacts WHERE department_id=$1 AND status='member' AND id=ANY($2::uuid[]) FOR SHARE", [selectedDepartmentId, volunteers]);
      if (contactsResult.rowCount !== volunteers.length) { await client.query("ROLLBACK"); return reply.code(400).send({ error: "One or more volunteers do not belong to this location." }); }
    }
    const invalidatedAssignment = await client.query<{ title: string }>(
      `SELECT event.title FROM service_events event
       CROSS JOIN LATERAL jsonb_array_elements(COALESCE(event.positions,'[]'::jsonb)) AS pos
       JOIN contact_service_qualifications current_assignment ON current_assignment.department_id=event.department_id
         AND current_assignment.qualification_id=$2 AND current_assignment.contact_id::text=pos->>'contactId'
       WHERE event.department_id=$1 AND event.event_date>=CURRENT_DATE AND pos->'qualificationIds' ? $2::uuid::text
         AND (NOT (current_assignment.contact_id=ANY($3::uuid[])) OR
              ($4::jsonb ? current_assignment.contact_id::text AND ($4::jsonb->>current_assignment.contact_id::text)::date < event.event_date)) LIMIT 1`,
      [selectedDepartmentId, request.params.id, volunteers, JSON.stringify(expirations)],
    );
    if (invalidatedAssignment.rowCount) { await client.query("ROLLBACK"); return reply.code(409).send({ error: `A currently assigned volunteer would lose this required qualification for “${invalidatedAssignment.rows[0].title}”. Reassign the role or change its requirements first.` }); }
    await client.query("DELETE FROM contact_service_qualifications WHERE department_id=$1 AND qualification_id=$2 AND NOT (contact_id=ANY($3::uuid[]))", [selectedDepartmentId, request.params.id, volunteers]);
    if (volunteers.length) await client.query(
      `INSERT INTO contact_service_qualifications(department_id,contact_id,qualification_id,granted_by,expires_on)
       SELECT $1::uuid,contact.id,$2::uuid,$4::uuid,($5::jsonb->>contact.id::text)::date
         FROM contacts contact WHERE contact.department_id=$1 AND contact.status='member' AND contact.id=ANY($3::uuid[])
       ON CONFLICT(department_id,contact_id,qualification_id) DO UPDATE SET expires_on=EXCLUDED.expires_on
         WHERE $5::jsonb ? EXCLUDED.contact_id::text AND contact_service_qualifications.expires_on IS DISTINCT FROM EXCLUDED.expires_on`,
      [selectedDepartmentId, request.params.id, volunteers, request.authenticatedUser?.id ?? null, JSON.stringify(expirations)],
    );
    await client.query("COMMIT");
    return { saved: true, volunteers: volunteers.length };
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
});

// Delegation uses a local assignment, never the ChurchTools responsibility list.
const delegatedStaffingContact = `SELECT 1 FROM department_memberships member
  JOIN contacts person ON person.id=member.contact_id AND person.department_id=member.department_id AND person.archived_at IS NULL
  WHERE member.department_id=event.department_id AND member.user_id=$3
    AND (person.id=event.responsible_contact_id OR person.id=ANY(event.additional_responsible_contact_ids))`;

registerStaffingRoleCandidateLookup(app, { pool: pool ?? null, available: () => databaseReady, resolveScope: activeDepartmentId,
  canManage: request => hasLocationPermission(request.activeDepartmentRole ?? null, request.activeDepartmentPermissions ?? null, "events_manage"),
  delegatedStaffingContact, sourceManaged: isSourceManagedServicePosition });

app.get<{ Params: { id: string } }>("/api/events/:id/position-qualifications", {
  schema: { params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } } },
}, async (request, reply) => {
  reply.header("Cache-Control", "private, no-store");
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The schedule database is unavailable." });
  const departmentId = await activeDepartmentId(request, reply);
  if (!departmentId) return reply;
  if (request.headers.authorization || request.authenticatedUser?.isServiceUser) return reply.code(403).send({ error: "A browser session is required for delegated staffing." });
  const { rows: [result] } = await pool.query<{ qualifications: Array<{ id: string; name: string; category: string; active: boolean; contactIds: string[] }> }>(`
    WITH readable AS (
      SELECT event.department_id,event.positions,event.event_date FROM service_events event
      WHERE event.department_id=$1 AND event.id=$2 AND event.delegate_staffing AND event.cancelled_at IS NULL
        AND event.source_system IS NULL AND EXISTS (${delegatedStaffingContact})
    ), required AS (
      SELECT DISTINCT requirement.id FROM readable
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(readable.positions)='array'
        THEN readable.positions ELSE '[]'::jsonb END) position(item)
      CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(position.item->'qualificationIds')='array'
        THEN position.item->'qualificationIds' ELSE '[]'::jsonb END) requirement(id)
      WHERE NULLIF(position.item->>'sourceAssigneeName','') IS NULL AND NULLIF(position.item->>'sourcePastorName','') IS NULL
        AND (NULLIF(position.item->>'contactId','') IS NULL OR (
          position.item->'churchToolsManaged' IS DISTINCT FROM 'true'::jsonb AND position.item->>'churchToolsAgendaGroup' IS NULL
          AND NULLIF(position.item->>'sourceResponseStatus','') IS NULL
        ))
    ), visible AS (
      SELECT qualification.id,qualification.name,qualification.category,qualification.active,
        ARRAY(SELECT person.id FROM contact_service_qualifications assignment
          JOIN contacts person ON person.id=assignment.contact_id AND person.department_id=assignment.department_id
            AND person.status='member' AND person.archived_at IS NULL
          WHERE assignment.qualification_id=qualification.id AND assignment.department_id=qualification.department_id
            AND (NOT qualification.requires_verification OR assignment.verified_at IS NOT NULL)
            AND (assignment.expires_on IS NULL OR assignment.expires_on >= (SELECT event_date FROM readable))
          ORDER BY person.id) AS "contactIds"
      FROM required JOIN service_volunteer_qualifications qualification ON qualification.department_id=$1
        AND qualification.id::text=required.id AND qualification.active
    )
    SELECT COALESCE((SELECT jsonb_agg(visible ORDER BY name,id) FROM visible),'[]'::jsonb) AS qualifications FROM readable`,
  [departmentId, request.params.id, request.authenticatedUser!.id]);
  if (!result) return reply.code(404).send({ error: "This event is unavailable for delegated staffing." });
  return result.qualifications;
});

app.post<{ Params: { id: string }; Body: StaffingBulkAssignment }>("/api/events/:id/positions/bulk-assign", {
  schema: {
    params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
    body: {
      type: "object", additionalProperties: false, required: ["contactId", "assignments"],
      properties: {
        contactId: { type: ["string", "null"], format: "uuid" },
        guestAssigneeName: {},
        confirm: { type: "boolean" },
        rosterRevision: { type: "string", minLength: 1, maxLength: 64 },
        lineupCategory: { type: "string", minLength: 1, maxLength: 80 },
        assignments: { type: "array", minItems: 1, maxItems: 100, items: { type: "object", additionalProperties: false, required: ["positionIndex", "positionName"], properties: {
          positionIndex: { type: "integer", minimum: 0, maximum: 100 }, positionName: { type: "string", minLength: 1, maxLength: 80 },
          expectedContactId: { type: "string", format: "uuid" },
          expectedGuestAssigneeName: {},
          contactId: { type: "string", format: "uuid" },
          expectedStaffingRoleId: { type: ["string", "null"], format: "uuid" },
        } } },
      },
    },
  },
}, async (request, reply): Promise<ServiceEvent | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The schedule database is unavailable." });
  const departmentId = await activeDepartmentId(request, reply);
  if (!departmentId) return reply;
  const canManage = hasLocationPermission(request.activeDepartmentRole ?? null, request.activeDepartmentPermissions ?? null, "events_manage");
  if (!canManage) {
    if (request.headers.authorization || request.authenticatedUser?.isServiceUser) return reply.code(403).send({ error: "A browser session is required for delegated staffing." });
    if (!validModuleMutation(request, reply)) return reply;
  }
  const confirm = request.body.confirm === true;
  const lineupRequested = request.body.lineupCategory !== undefined;
  if (lineupRequested && !canManage) return reply.code(403).send({ error: "Only event managers can apply a reviewed lineup." });
  if (confirm || lineupRequested) {
    if (!canManage) return reply.code(403).send({ error: "Only event managers can confirm assignments directly." });
    if (!validModuleMutation(request, reply)) return reply;
    if (confirm && !lineupRequested && !request.body.contactId) return reply.code(400).send({ error: "Choose a volunteer to confirm." });
  }
  const { lineup, error: lineupError } = reviewedStaffingLineup(request.body);
  if (lineupError) return reply.code(400).send({ error: lineupError });
  const assignments = request.body.assignments;
  const guestChange = request.body.guestAssigneeName !== undefined || assignments.some(item => item.expectedGuestAssigneeName !== undefined);
  if (guestChange && canManage && !validModuleMutation(request, reply)) return reply;
  const indices = assignments.map((item) => item.positionIndex);
  const contactId = request.body.contactId?.toLowerCase() ?? null;
  const guestAssigneeName = normalizeGuestAssigneeName(request.body.guestAssigneeName);
  if ((request.body.guestAssigneeName !== undefined && !guestAssigneeName) || guestAssigneeName && contactId) {
    return reply.code(400).send({ error: "Enter a guest name or choose a volunteer for each role." });
  }
  if (assignments.some(item => item.expectedGuestAssigneeName !== undefined &&
    (item.expectedContactId || normalizeGuestAssigneeName(item.expectedGuestAssigneeName) !== item.expectedGuestAssigneeName))) {
    return reply.code(400).send({ error: "Include the current guest name for the role you change." });
  }
  if (assignments.some(item => (guestAssigneeName || item.expectedGuestAssigneeName !== undefined) && item.expectedStaffingRoleId === undefined)) {
    return reply.code(400).send({ error: "Include the current staffing role before changing a guest assignment." });
  }
  if (new Set(indices).size !== indices.length || assignments.some((item) => !item.positionName.trim())) return reply.code(400).send({ error: "Choose each role once and include its current name." });
  if (!lineup && !contactId && !guestAssigneeName && assignments.some(item => !item.expectedContactId && !item.expectedGuestAssigneeName)) return reply.code(400).send({ error: "Include the current volunteer for each role you clear." });
  const revised = assignments.flatMap(item => item.expectedContactId
    ? [{ position_index: item.positionIndex, contact_id: item.expectedContactId.toLowerCase() }] : []);
  if (revised.some(item => item.contact_id === contactId)) return reply.code(400).send({ error: "Choose a different volunteer for the role." });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (!await lockDepartmentForWrite(client, departmentId)) {
      await client.query("ROLLBACK");
      return reply.code(423).send({ error: "This location is read-only." });
    }
    const current = await client.query<ServiceEventRow>(
      `SELECT extract(epoch FROM updated_at)::text AS roster_revision,id,title,kind,event_date::text,is_all_day,to_char(start_time,'HH24:MI') AS start_time,
              CASE WHEN end_time IS NULL THEN NULL ELSE to_char(end_time,'HH24:MI') END AS end_time,
              location,description,description_markdown,room,asset_ids,positions,time_plan,attendance_adults,attendance_children,
              attendance_recorded_at,recurrence_id,source_system,registration_enabled,registration_capacity,registration_waitlist_mode,
              registration_token,responsible_contact_id,delegate_staffing,cancelled_at,cancellation_reason,0::int AS registration_count
         FROM service_events WHERE id=$1 AND department_id=$2 FOR UPDATE`, [request.params.id, departmentId],
    );
    if (!current.rowCount) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "This gathering could not be found." }); }
    const row = current.rows[0];
    if (!canManage) {
      const permitted = row.delegate_staffing && !row.source_system && !row.cancelled_at && (await client.query(`
        SELECT 1 FROM service_events event WHERE event.id=$1 AND event.department_id=$2
          AND EXISTS (${delegatedStaffingContact} FOR SHARE OF member,person)`,
      [request.params.id, departmentId, request.authenticatedUser!.id])).rowCount;
      if (!permitted) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "This event is unavailable for delegated staffing." }); }
    }
    if (row.cancelled_at) { await client.query("ROLLBACK"); return reply.code(409).send({ error: "This event has been cancelled. Volunteer assignments are closed until it is restored." }); }
    if (row.source_system && (guestAssigneeName || assignments.some(item => item.expectedGuestAssigneeName !== undefined)
      || lineup || revised.length || row.source_system === "churchtools" || row.source_system === "elvanto")) {
      await client.query("ROLLBACK");
      return reply.code(403).send({ error: "Imported service assignments are read-only." });
    }
    if (request.body.rosterRevision !== undefined && request.body.rosterRevision !== row.roster_revision) {
      await client.query("ROLLBACK");
      return reply.code(409).send({ error: "The event changed. Refresh the event and review the assignment again." });
    }
    const selectedVolunteers = lineup?.contactIds ?? (contactId ? [contactId] : []);
    if (selectedVolunteers.length) {
      const volunteers = await client.query(
        "SELECT id FROM contacts WHERE department_id=$1 AND id=ANY($2::uuid[]) AND archived_at IS NULL ORDER BY id" +
          (lineup ? " FOR UPDATE" : " FOR SHARE"),
        [departmentId, selectedVolunteers],
      );
      if (volunteers.rowCount !== selectedVolunteers.length) {
        await client.query("ROLLBACK");
        return reply.code(400).send({ error: lineup ? "Choose active volunteers from this location." : "Choose an active volunteer from this location." });
      }
    }
    const event = mapServiceEvent(row);
    // Preserve verified source proofs on untouched positions in storage.
    const nextPositions = [...(row.positions ?? [])] as StoredServicePosition[];
    if (lineup && nextPositions.some(position => position.contactId && selectedVolunteers.includes(position.contactId.toLowerCase()))) {
      await client.query("ROLLBACK");
      return reply.code(409).send({ error: "A selected volunteer is already assigned to another role in this event. Review the lineup again." });
    }
    for (const assignment of assignments) {
      const position = nextPositions[assignment.positionIndex];
      if (!position || position.name.trim().toLocaleLowerCase() !== assignment.positionName.trim().toLocaleLowerCase()) { await client.query("ROLLBACK"); return reply.code(409).send({ error: "A selected role changed. Refresh the event and select the roles again." }); }
      if (!lineup && assignment.expectedStaffingRoleId !== undefined && (position.name !== assignment.positionName
        || (position.staffingRoleId?.toLowerCase() ?? null) !== (assignment.expectedStaffingRoleId?.toLowerCase() ?? null))) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "A selected role changed. Refresh the event and select the roles again." });
      }
      if (lineup && !staffingLineupSlotMatches(lineup, assignment, position)) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "A selected role changed category or staffing role. Review the lineup again." });
      }
      if (assignment.expectedContactId || assignment.expectedGuestAssigneeName !== undefined) {
        if (!isLocalRoleAssignment(position) || (assignment.expectedContactId
          ? position.contactId?.toLowerCase() !== assignment.expectedContactId.toLowerCase()
          : position.guestAssigneeName !== assignment.expectedGuestAssigneeName)) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "This assignment changed or is managed by an import. Refresh the event before editing." });
        }
      } else if (position.contactId || position.guestAssigneeName || isSourceManagedServicePosition(position)) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: `The ${position.name} role is no longer unfilled.` });
      }
      const { contactId: _previous, guestAssigneeName: _previousGuest, churchToolsManaged: _managed, churchToolsAgendaGroup: _proof, sourceResponseStatus: _sourceResponse, ...localRole } = position;
      const selectedContactId = lineup ? assignment.contactId!.toLowerCase() : contactId;
      nextPositions[assignment.positionIndex] = selectedContactId ? { ...localRole, contactId: selectedContactId }
        : guestAssigneeName ? { ...localRole, guestAssigneeName } : localRole;
    }
    const nextEvent = { ...event, positions: nextPositions };
    const assignmentError = revised.length
      ? contactId || guestAssigneeName ? await validatePositionRequirements(departmentId, indices.map(index => nextPositions[index]), client, event.eventDate) : null
      : await validateServiceAssignments(departmentId, { ...nextEvent, assetIds: [] }, request, client);
    if (assignmentError) { await client.query("ROLLBACK"); return reply.code(400).send({ error: assignmentError }); }
    const groupError = await validateStaffingGroupAssignments(client, departmentId,
      newCatalogStaffingAssignments(row.positions ?? [], nextPositions), true);
    if (groupError) { await client.query("ROLLBACK"); return reply.code(409).send({ error: groupError }); }
    if (lineup && await staffingLineupHasUnavailableCandidates(client, departmentId, row.id, selectedVolunteers)) {
      await client.query("ROLLBACK");
      return reply.code(409).send({ error: "Availability changed for a selected volunteer. Refresh the lineup to review the latest availability." });
    }
    const updated = await client.query<ServiceEventRow>(
      `UPDATE service_events SET positions=$3::jsonb,updated_at=now()
       WHERE id=$1 AND department_id=$2
       RETURNING id,title,kind,event_date::text,is_all_day,extract(epoch FROM updated_at)::text AS roster_revision,to_char(start_time,'HH24:MI') AS start_time,
                 CASE WHEN end_time IS NULL THEN NULL ELSE to_char(end_time,'HH24:MI') END AS end_time,
                 location,description,description_markdown,room,asset_ids,positions,time_plan,attendance_adults,attendance_children,
                 attendance_recorded_at,recurrence_id,source_system,registration_enabled,registration_capacity,registration_waitlist_mode,
                 shared_agenda_source_id,${serviceEventAgendaTitleSql},COALESCE((SELECT owner.agenda_locked FROM service_events owner
                   WHERE owner.id=service_events.shared_agenda_source_id AND owner.department_id=service_events.department_id),agenda_locked) AS agenda_locked,
                 registration_token,responsible_contact_id,${serviceEventResponsiblesSql},delegate_staffing,fact_definition_ids,built_in_fact_keys,
                 (SELECT count(*)::int FROM event_registrations registration WHERE registration.event_id=service_events.id AND registration.status='registered') AS registration_count`,
      [request.params.id, departmentId, JSON.stringify(nextPositions)],
    );
    const confirmedPositions = confirm ? new Set(indices) : undefined;
    await syncEventPositionResponses(client, departmentId, request.params.id, nextPositions, event.positions, confirmedPositions);
    await cancelReplacedPositionSwaps(client, request.params.id, revised);
    const visibleAssets = await visibleServiceResourceIds(departmentId, updated.rows[0].asset_ids ?? [], request, client);
    const planAccess = await readWorshipAgendaSongAccess(client, departmentId, request.authenticatedUser!.id, [updated.rows[0].time_plan ?? []]);
    await client.query("COMMIT");
    const updatedEvent = mapServiceEvent({ ...updated.rows[0],
      time_plan: sanitizeWorshipAgendaSongs(updated.rows[0].time_plan ?? [], planAccess, updated.rows[0].id),
      asset_ids: (updated.rows[0].asset_ids ?? []).filter((id) => visibleAssets.has(id)) });
    if (confirmedPositions && updatedEvent.positions) updatedEvent.positions = updatedEvent.positions.map((position, index) =>
      confirmedPositions.has(index) ? { ...position, responseStatus: "accepted" } : position);
    return canManage ? { ...updatedEvent, rosterRevision: updated.rows[0].roster_revision } : { ...serviceEventMemberView(updatedEvent), canFillEventRoles: true };
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
});

type EventPositionSwap = {
  id: string; event_id: string; event_title: string; event_date: string;
  from_position_index: number; from_position_name: string; to_position_index: number; to_position_name: string;
  requester_contact_id: string; requester_name: string; target_contact_id: string; target_name: string;
  status: "pending" | "accepted" | "declined" | "cancelled"; created_at: Date | string; canAccept: boolean; canRespond?: boolean; canCancel?: boolean;
};

app.get("/api/event-position-swaps", async (request, reply): Promise<EventPositionSwap[] | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The schedule database is unavailable." });
  const selectedDepartmentId = await activeDepartmentId(request, reply);
  if (!selectedDepartmentId) return reply;
  const linkedContact = await pool.query<{ contact_id: string | null }>("SELECT contact_id FROM department_memberships WHERE user_id=$1 AND department_id=$2", [request.authenticatedUser?.id, selectedDepartmentId]);
  const contactId = linkedContact.rows[0]?.contact_id;
  const canManage = request.activeDepartmentRole === "site_admin" || (request.activeDepartmentPermissions ?? []).includes("events_manage");
  if (!contactId && !canManage) return [];
  const result = await pool.query<EventPositionSwap>(
    `SELECT swap.id,swap.event_id,event.title AS event_title,to_char(event.event_date,'YYYY-MM-DD') AS event_date,
       target_event.id AS target_event_id,target_event.title AS target_event_title,to_char(target_event.event_date,'YYYY-MM-DD') AS target_event_date,
       swap.from_position_index,event.positions->swap.from_position_index->>'name' AS from_position_name,
       swap.to_position_index,target_event.positions->swap.to_position_index->>'name' AS to_position_name,
       COALESCE(event.cancelled_at IS NULL AND target_event.cancelled_at IS NULL
        AND event.source_system IS NULL AND target_event.source_system IS NULL
        AND event.event_date >= ${dutyTodaySql} AND target_event.event_date >= ${dutyTodaySql}
        AND event.positions->swap.from_position_index->>'contactId'=swap.requester_contact_id::text
        AND target_event.positions->swap.to_position_index->>'contactId'=swap.target_contact_id::text
        AND ${dutySwapPositionPolicySql("event.positions->swap.from_position_index", "event.department_id")}
        AND ${dutySwapPositionPolicySql("target_event.positions->swap.to_position_index", "target_event.department_id")},false) AS "canAccept",
       swap.requester_contact_id,concat_ws(' ',requester.first_name,requester.last_name) AS requester_name,
       swap.target_contact_id,concat_ws(' ',target.first_name,target.last_name) AS target_name,swap.status,swap.created_at
     FROM event_position_swap_requests swap
     JOIN service_events event ON event.id=swap.event_id AND event.department_id=$1
     JOIN service_events target_event ON target_event.id=COALESCE(swap.target_event_id,swap.event_id) AND target_event.department_id=$1
     JOIN contacts requester ON requester.id=swap.requester_contact_id
     JOIN contacts target ON target.id=swap.target_contact_id
     WHERE ($2 OR ($3::uuid IS NOT NULL AND (swap.requester_contact_id=$3 OR swap.target_contact_id=$3)))
       AND swap.status IN ('pending','accepted','declined')
     ORDER BY swap.created_at DESC LIMIT 200`, [selectedDepartmentId, canManage, contactId],
  );
  return result.rows.map((row) => ({ ...row, canRespond: row.status === "pending" && row.target_contact_id === contactId, canCancel: row.status === "pending" && row.requester_contact_id === contactId }));
});

type DutySwapEvent = { open_day: boolean; id: string; positions: NonNullable<ServiceEvent["positions"]>; source_system: string | null; event_date: string; cancelled_at: Date | null };

async function lockDutySwapEvents(client: PoolClient, departmentId: string, sourceId: string, targetIds: readonly string[]) {
  const events = await client.query<DutySwapEvent>(
    `SELECT id,positions,source_system,to_char(event_date,'YYYY-MM-DD') AS event_date,cancelled_at,
            event_date >= ${dutyTodaySql} AS open_day
       FROM service_events WHERE department_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR NO KEY UPDATE`,
    [departmentId, [...new Set([sourceId, ...targetIds])]],
  );
  const eventsById = new Map(events.rows.map(event => [event.id, event]));
  return { source: eventsById.get(sourceId), target: eventsById.get(targetIds[0]), eventsById };
}

async function lockActiveDutySwapContacts(client: PoolClient, departmentId: string, contactIds: readonly string[]) {
  const ids = [...new Set(contactIds.map(id => id.toLowerCase()))];
  const active = await client.query(
    "SELECT id FROM contacts WHERE department_id=$1 AND id=ANY($2::uuid[]) AND archived_at IS NULL ORDER BY id FOR SHARE",
    [departmentId, ids],
  );
  return active.rowCount === ids.length;
}

function sameDutySwapRole(from: DutySwapEvent["positions"][number], to: DutySwapEvent["positions"][number]) {
  return from.name.trim().toLowerCase() === to.name.trim().toLowerCase()
    && (from.category ?? "").trim().toLowerCase() === (to.category ?? "").trim().toLowerCase();
}

type DutySwapTarget = { targetEventId: string; toPositionIndex: number; targetContactId: string };
type DutySwapBody = { fromPositionIndex: number; toPositionIndex?: number; targetEventId?: string; targets?: DutySwapTarget[] };

const dutySwapPositionIndex = { type: "integer", minimum: 0, maximum: 100 } as const;
const dutySwapUuid = { type: "string", format: "uuid" } as const;
const dutySwapTargets = {
  type: "array", minItems: 1, maxItems: 10, uniqueItems: true,
  items: {
    type: "object", additionalProperties: false, required: ["targetEventId", "toPositionIndex", "targetContactId"],
    properties: { targetEventId: dutySwapUuid, toPositionIndex: dutySwapPositionIndex, targetContactId: dutySwapUuid },
  },
} as const;

app.post<{ Params: { id: string }; Body: DutySwapBody }>("/api/events/:id/position-swaps", {
  schema: {
    params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: dutySwapUuid } },
    body: { type: "object", additionalProperties: false, required: ["fromPositionIndex"], properties: {
      fromPositionIndex: dutySwapPositionIndex, toPositionIndex: dutySwapPositionIndex, targetEventId: dutySwapUuid, targets: dutySwapTargets,
    } },
  },
}, async (request, reply): Promise<{ id: string; status: string } | { ids: string[]; status: string } | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The schedule database is unavailable." });
  const selectedDepartmentId = await activeDepartmentId(request, reply);
  if (!selectedDepartmentId) return reply;
  const sourceId = request.params.id.toLowerCase();
  const { fromPositionIndex, toPositionIndex, targetEventId, targets } = request.body;
  if (targets ? toPositionIndex !== undefined || targetEventId !== undefined : toPositionIndex === undefined) {
    return reply.code(400).send({ error: "Send either a single volunteer or a list of volunteers to request a swap." });
  }
  const selections = targets?.map(({ targetEventId, toPositionIndex, targetContactId }) => ({
    eventId: targetEventId.toLowerCase(), positionIndex: toPositionIndex, expectedContactId: targetContactId.toLowerCase(),
  })) ?? [{ eventId: targetEventId?.toLowerCase() ?? sourceId, positionIndex: toPositionIndex!, expectedContactId: undefined }];
  const uniqueSlots = new Set(selections.map(selection => selection.eventId + ":" + selection.positionIndex));
  const uniquePeople = new Set(selections.map(selection => selection.expectedContactId));
  if (uniqueSlots.size !== selections.length || uniquePeople.size !== selections.length) {
    return reply.code(400).send({ error: "Choose each volunteer and position only once." });
  }
  const actorId = request.authenticatedUser!.id;
  const linkedContact = await pool.query<{ contact_id: string | null }>("SELECT contact_id FROM department_memberships WHERE user_id=$1 AND department_id=$2", [actorId, selectedDepartmentId]);
  const contactId = linkedContact.rows[0]?.contact_id;
  if (!contactId) return reply.code(409).send({ error: "Link your location membership to your person record before requesting a swap." });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (!await lockDepartmentForWrite(client, selectedDepartmentId)) { await client.query("ROLLBACK"); return reply.code(423).send({ error: "This location is read-only." }); }
    const { source, eventsById } = await lockDutySwapEvents(client, selectedDepartmentId, sourceId, selections.map(selection => selection.eventId));
    if (!source || selections.some(selection => !eventsById.has(selection.eventId))) {
      await client.query("ROLLBACK"); return reply.code(404).send({ error: "This gathering could not be found." });
    }
    const events = [...eventsById.values()];
    if (events.some(event => event.cancelled_at)) { await client.query("ROLLBACK"); return reply.code(409).send({ error: "This event has been cancelled. Volunteer swaps are closed." }); }
    if (events.some(event => event.source_system)) { await client.query("ROLLBACK"); return reply.code(403).send({ error: "Imported service assignments are read-only." }); }
    if (events.some(event => !event.open_day)) { await client.query("ROLLBACK"); return reply.code(409).send({ error: "You cannot request a swap for a gathering that has already taken place." }); }
    const from = source.positions?.[fromPositionIndex];
    if (!from || from.contactId !== contactId) { await client.query("ROLLBACK"); return reply.code(403).send({ error: "You may request a swap only for your own assigned position." }); }
    if (isSourceManagedServicePosition(from)) {
      await client.query("ROLLBACK"); return reply.code(403).send({ error: "Imported service assignments are read-only." });
    }
    const canManage = request.activeDepartmentRole === "site_admin" || (request.activeDepartmentPermissions ?? []).includes("events_manage");
    const staffingCategories = canManage ? null : await readStaffingCategoryMap(client, selectedDepartmentId);
    const candidates: Array<{ eventId: string; positionIndex: number; contactId: string; position: DutySwapEvent["positions"][number] }> = [];
    for (const selection of selections) {
      const target = eventsById.get(selection.eventId)!;
      const to = target.positions?.[selection.positionIndex];
      if ((staffingCategories && to && !canViewStaffingPosition(staffingCategories, to, contactId))) {
        await client.query("ROLLBACK"); return reply.code(400).send({ error: "Choose a different assigned volunteer to request the swap from." });
      }
      if (selection.expectedContactId && to?.contactId?.toLowerCase() !== selection.expectedContactId) {
        await client.query("ROLLBACK"); return reply.code(409).send({ error: "A selected volunteer changed. Refresh the schedule before requesting the swap." });
      }
      if (!to?.contactId || to.contactId === contactId) {
        await client.query("ROLLBACK"); return reply.code(400).send({ error: "Choose a different assigned volunteer to request the swap from." });
      }
      if (isSourceManagedServicePosition(to)) {
        await client.query("ROLLBACK"); return reply.code(403).send({ error: "Imported service assignments are read-only." });
      }
      const acrossEvents = target.id !== sourceId;
      if (!acrossEvents && fromPositionIndex === selection.positionIndex) {
        await client.query("ROLLBACK"); return reply.code(400).send({ error: "Choose a different assigned position." });
      }
      if (acrossEvents && !sameDutySwapRole(from, to)) {
        await client.query("ROLLBACK"); return reply.code(409).send({ error: "Choose the same role at another gathering." });
      }
      if (acrossEvents && (source.positions.some(position => position.contactId === to.contactId)
          || target.positions.some(position => position.contactId === contactId))) {
        await client.query("ROLLBACK"); return reply.code(409).send({ error: "One of the volunteers is already assigned to the other gathering." });
      }
      candidates.push({ eventId: target.id, positionIndex: selection.positionIndex, contactId: to.contactId, position: to });
    }
    if (!await canSwapDutyPositions(client, selectedDepartmentId, [from, ...candidates.map(candidate => candidate.position)])) {
      await client.query("ROLLBACK"); return reply.code(409).send({ error: "Volunteer swaps are disabled for one of these roles." });
    }
    const groupError = await validateStaffingGroupAssignments(client, selectedDepartmentId, candidates.flatMap(candidate => [
      { ...from, contactId: candidate.contactId }, { ...candidate.position, contactId },
    ]), true);
    if (groupError) { await client.query("ROLLBACK"); return reply.code(409).send({ error: groupError }); }
    if (targets) {
      for (const candidate of candidates) {
        for (const [position, eventDate] of [
          [{ ...from, contactId: candidate.contactId }, source.event_date],
          [{ ...candidate.position, contactId }, eventsById.get(candidate.eventId)!.event_date],
        ] as const) {
          if (!position.qualificationIds?.length) continue;
          const error = await validatePositionRequirements(selectedDepartmentId, [position], client, eventDate);
          if (error) { await client.query("ROLLBACK"); return reply.code(409).send({ error }); }
        }
      }
      const membership = await client.query("SELECT 1 FROM department_memberships WHERE user_id=$1 AND department_id=$2 AND contact_id=$3 FOR SHARE",
        [actorId, selectedDepartmentId, contactId]);
      if (!membership.rowCount || !await lockActiveDutySwapContacts(client, selectedDepartmentId, [contactId, ...candidates.map(candidate => candidate.contactId)])) {
        await client.query("ROLLBACK"); return reply.code(409).send({ error: "A selected volunteer changed. Refresh the schedule before requesting the swap." });
      }
      const duplicate = await client.query(`SELECT 1 FROM event_position_swap_requests
        WHERE event_id=$1 AND from_position_index=$2 AND requester_contact_id=$3 AND status='pending' AND target_contact_id=ANY($4::uuid[]) LIMIT 1`,
      [sourceId, fromPositionIndex, contactId, candidates.map(candidate => candidate.contactId)]);
      if (duplicate.rowCount) {
        await client.query("ROLLBACK"); return reply.code(409).send({ error: "A selected volunteer already has a pending offer for this assignment." });
      }
    }
    const offers = candidates.map(candidate => ({ ...candidate, id: randomUUID() }));
    const result = await client.query(`INSERT INTO event_position_swap_requests
      (id,event_id,from_position_index,to_position_index,requester_contact_id,target_contact_id,target_event_id)
      SELECT offer.id,$1,$2,offer.position_index,$3,offer.contact_id,NULLIF(offer.target_event_id,$1::uuid)
        FROM jsonb_to_recordset($4::jsonb) AS offer(id uuid,target_event_id uuid,position_index integer,contact_id uuid)
      ON CONFLICT DO NOTHING RETURNING id`,
    [sourceId, fromPositionIndex, contactId, JSON.stringify(offers.map(offer => ({
      id: offer.id, target_event_id: offer.eventId, position_index: offer.positionIndex, contact_id: offer.contactId,
    })))]);
    if (result.rowCount !== offers.length) { await client.query("ROLLBACK"); return reply.code(409).send({ error: "A matching swap request is already waiting for a response." }); }
    for (const offer of offers) await recordDutySwapNotice(client, selectedDepartmentId, offer.eventId, offer.id, offer.contactId, actorId, "pending");
    await client.query("COMMIT");
    return reply.code(201).send(targets ? { ids: offers.map(offer => offer.id), status: "pending" } : { id: offers[0].id, status: "pending" });
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
});

app.put<{ Params: { id: string }; Body: { decision: "accepted" | "declined" | "cancelled" } }>("/api/event-position-swaps/:id", {
  schema: {
    params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
    body: { type: "object", additionalProperties: false, required: ["decision"], properties: { decision: { type: "string", enum: ["accepted", "declined", "cancelled"] } } },
  },
}, async (request, reply): Promise<{ status: string } | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The schedule database is unavailable." });
  const selectedDepartmentId = await activeDepartmentId(request, reply);
  if (!selectedDepartmentId) return reply;
  const linkedContact = await pool.query<{ contact_id: string | null }>("SELECT contact_id FROM department_memberships WHERE user_id=$1 AND department_id=$2", [request.authenticatedUser?.id, selectedDepartmentId]);
  const contactId = linkedContact.rows[0]?.contact_id;
  if (!contactId) return reply.code(409).send({ error: "Link your location membership to your person record before responding to a swap." });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (!await lockDepartmentForWrite(client, selectedDepartmentId)) { await client.query("ROLLBACK"); return reply.code(423).send({ error: "This location is read-only." }); }
    const swap = await client.query<{ event_id: string; target_event_id: string | null; from_position_index: number; to_position_index: number; requester_contact_id: string; target_contact_id: string; status: string }>(
      `SELECT swap.event_id,swap.target_event_id,swap.from_position_index,swap.to_position_index,swap.requester_contact_id,swap.target_contact_id,swap.status
       FROM event_position_swap_requests swap JOIN service_events event ON event.id=swap.event_id
       JOIN service_events target_event ON target_event.id=COALESCE(swap.target_event_id,swap.event_id) AND target_event.department_id=$2
       WHERE swap.id=$1 AND event.department_id=$2`, [request.params.id, selectedDepartmentId],
    );
    if (!swap.rowCount) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "This swap request could not be found." }); }
    const row = swap.rows[0];
    const canManage = request.activeDepartmentRole === "site_admin" || (request.activeDepartmentPermissions ?? []).includes("events_manage");
    const isTarget = row.target_contact_id === contactId;
    const isRequester = row.requester_contact_id === contactId;
    if (!canManage && !(request.body.decision === "cancelled" && isRequester) && !(request.body.decision !== "cancelled" && isTarget)) { await client.query("ROLLBACK"); return reply.code(403).send({ error: "Only the requested volunteer can respond, and only the requester can cancel." }); }
    const { source, target } = await lockDutySwapEvents(client, selectedDepartmentId, row.event_id, [row.target_event_id ?? row.event_id]);
    const current = await client.query<{ status: string }>("SELECT status FROM event_position_swap_requests WHERE id=$1 FOR UPDATE", [request.params.id]);
    if (current.rows[0]?.status !== "pending") { await client.query("ROLLBACK"); return reply.code(409).send({ error: "This swap request has already been answered." }); }
    if (request.body.decision !== "cancelled" && (source?.cancelled_at || target?.cancelled_at)) {
      await client.query("ROLLBACK"); return reply.code(409).send({ error: "This event was cancelled." });
    }
    if (request.body.decision === "accepted") {
      const acrossEvents = row.target_event_id !== null;
      const from = source?.positions?.[row.from_position_index];
      const to = target?.positions?.[row.to_position_index];
      if (!source || !target || source.cancelled_at || target.cancelled_at || source.source_system || target.source_system
          || !source.open_day || !target.open_day || from?.contactId !== row.requester_contact_id || to?.contactId !== row.target_contact_id) {
        await client.query("ROLLBACK"); return reply.code(409).send({ error: "The event assignments changed since this request was made. Refresh the schedule." });
      }
      if (isSourceManagedServicePosition(from) || isSourceManagedServicePosition(to)) {
        await client.query("ROLLBACK"); return reply.code(403).send({ error: "Imported service assignments are read-only." });
      }
      if (!await canSwapDutyPositions(client, selectedDepartmentId, [from, to])) {
        await client.query("ROLLBACK"); return reply.code(409).send({ error: "Volunteer swaps are disabled for one of these roles." });
      }
      if (acrossEvents && (!sameDutySwapRole(from, to) || source.positions.some(position => position.contactId === row.target_contact_id)
          || target.positions.some(position => position.contactId === row.requester_contact_id))) {
        await client.query("ROLLBACK"); return reply.code(409).send({ error: "The roles or volunteer schedule changed since this request was made." });
      }
      const { sourceAssigneeName: _fromName, sourcePastorName: _fromPastor, sourceResponseStatus: _fromResponse, churchToolsManaged: _fromManaged, churchToolsAgendaGroup: _fromProof, ...fromRole } = from as StoredServicePosition;
      const { sourceAssigneeName: _toName, sourcePastorName: _toPastor, sourceResponseStatus: _toResponse, churchToolsManaged: _toManaged, churchToolsAgendaGroup: _toProof, ...toRole } = to as StoredServicePosition;
      const swapEvents = acrossEvents ? [source, target] : [source];
      const beforeSwap = new Map(swapEvents.map(event => [event.id, event.positions.slice()]));
      const responsesBeforeSwap = await client.query<{ event_id: string; position_index: number; contact_id: string; status: "pending" | "accepted" | "declined" }>(
        "SELECT event_id,position_index,contact_id,status FROM event_position_responses WHERE event_id=ANY($1::uuid[])",
        [swapEvents.map(event => event.id)],
      );
      source.positions[row.from_position_index] = { ...fromRole, contactId: row.target_contact_id };
      target.positions[row.to_position_index] = { ...toRole, contactId: row.requester_contact_id };
      const groupError = await validateStaffingGroupAssignments(client, selectedDepartmentId,
        [source.positions[row.from_position_index], target.positions[row.to_position_index]], true);
      if (groupError) { await client.query("ROLLBACK"); return reply.code(409).send({ error: groupError }); }
      if (!await lockActiveDutySwapContacts(client, selectedDepartmentId, [row.requester_contact_id, row.target_contact_id])) {
        await client.query("ROLLBACK"); return reply.code(409).send({ error: "A volunteer is no longer active for this swap." });
      }
      for (const event of swapEvents) {
        const qualificationError = await validatePositionRequirements(selectedDepartmentId, event.positions, client, event.event_date);
        if (qualificationError) { await client.query("ROLLBACK"); return reply.code(409).send({ error: `The swap cannot be completed: ${qualificationError}` }); }
        await client.query("UPDATE service_events SET positions=$2::jsonb,updated_at=now() WHERE id=$1", [event.id, JSON.stringify(positionsForStorage(event.positions))]);
      }
      for (const [eventId, positionIndex, positionName, oldContactId, newContactId] of [
        [source.id, row.from_position_index, from.name, row.requester_contact_id, row.target_contact_id],
        [target.id, row.to_position_index, to.name, row.target_contact_id, row.requester_contact_id],
      ] as const) {
        const status = acrossEvents ? "accepted" : "pending";
        await client.query(
          `INSERT INTO event_position_responses(event_id,position_index,contact_id,status,responded_at)
           VALUES($1,$2,$3,$4,CASE WHEN $4='accepted' THEN now() ELSE NULL END)
           ON CONFLICT(event_id,position_index) DO UPDATE SET contact_id=EXCLUDED.contact_id,status=EXCLUDED.status,
             responded_at=EXCLUDED.responded_at,updated_at=now(),
             last_confirmed_reminder_email_sent_at=NULL,last_unanswered_reminder_email_sent_at=NULL`,
          [eventId, positionIndex, newContactId, status],
        );
        await appendDutyRequestHistory(client, selectedDepartmentId, eventId, [
          { contactId: oldContactId, positionIndex, positionName, status: "reassigned" },
          { contactId: newContactId, positionIndex, positionName, status },
        ], "swap");
      }
      for (const event of swapEvents) {
        const before = new Map(responsesBeforeSwap.rows.filter(response => response.event_id === event.id)
          .map(response => [response.position_index, { contactId: response.contact_id, status: response.status }]));
        const after = new Map(before);
        const status = acrossEvents ? "accepted" : "pending";
        if (event.id === source.id) after.set(row.from_position_index, { contactId: row.target_contact_id, status });
        if (event.id === target.id) after.set(row.to_position_index, { contactId: row.requester_contact_id, status });
        await queueStaffingRoleWatchChanges(client, selectedDepartmentId, event.id,
          { positions: beforeSwap.get(event.id) ?? [], responses: before }, { positions: event.positions, responses: after });
      }
    }
    await client.query("UPDATE event_position_swap_requests SET status=$2,responded_at=now() WHERE id=$1", [request.params.id, request.body.decision]);
    if (request.body.decision === "accepted") {
      const cancelled = await cancelConflictingDutySwaps(client, selectedDepartmentId, request.params.id, [
        { event_id: row.event_id, position_index: row.from_position_index, contact_id: row.requester_contact_id },
        { event_id: row.target_event_id ?? row.event_id, position_index: row.to_position_index, contact_id: row.target_contact_id },
      ]);
      const siblings = cancelled.filter(offer => offer.event_id === row.event_id
        && offer.from_position_index === row.from_position_index && offer.requester_contact_id === row.requester_contact_id);
      for (const offer of siblings) {
        await recordDutySwapNotice(client, selectedDepartmentId, offer.target_event_id, offer.id, offer.target_contact_id, null, "cancelled");
      }
    }
    const recipientContact = request.body.decision === "cancelled" ? row.target_contact_id : row.requester_contact_id;
    await recordDutySwapNotice(client, selectedDepartmentId, request.body.decision === "cancelled" ? row.target_event_id ?? row.event_id : row.event_id, request.params.id, recipientContact, request.authenticatedUser!.id, request.body.decision);
    await client.query("COMMIT");
    return { status: request.body.decision };
  } catch (error) {
    await client.query("ROLLBACK");
    if (error && typeof error === "object" && "code" in error && error.code === "40P01") {
      return reply.code(409).send({ error: "The event assignments changed while processing this swap. Refresh and try again." });
    }
    throw error;
  }
  finally { client.release(); }
});

app.get<{ Params: { id: string } }>("/api/events/:id/position-notes", {
  schema: { params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } } },
}, async (request, reply): Promise<{ positionIndex: number; note: string; updatedAt: string | Date | null }[] | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The service plan is unavailable." });
  const selectedDepartmentId = await activeDepartmentId(request, reply);
  if (!selectedDepartmentId) return reply;
  const isManager = request.activeDepartmentRole === "site_admin" || (request.activeDepartmentPermissions ?? []).includes("events_manage");
  // Read the current roster, membership and notes from one PostgreSQL snapshot.
  const result = await pool.query<{
    linked: boolean; revision: string; position_index: number | null; note: string; updated_at: Date | string;
    role_name: string; category: string;
  }>(`SELECT person.id IS NOT NULL AS linked, extract(epoch FROM e.updated_at)::text AS revision,
           n.position_index, n.note, n.updated_at, n.position_name AS role_name,
           btrim(coalesce(e.positions->n.position_index->>'category','')) AS category
      FROM service_events e
      LEFT JOIN department_memberships m ON m.department_id=e.department_id AND m.user_id=$3
      LEFT JOIN contacts person ON person.id=m.contact_id AND person.department_id=e.department_id AND person.archived_at IS NULL
      LEFT JOIN event_position_staff_notes n ON n.event_id=e.id AND n.position_index IS NOT NULL
        AND btrim(e.positions->n.position_index->>'name')=n.position_name
        AND ($4::boolean OR e.positions->n.position_index->>'contactId'=person.id::text)
      WHERE e.id=$1 AND e.department_id=$2 ORDER BY n.position_index`,
    [request.params.id, selectedDepartmentId, request.authenticatedUser?.id, isManager]);
  const first = result.rows[0];
  if (!first) return reply.code(404).send({ error: "This gathering could not be found." });
  if (!isManager && !first.linked) return reply.code(403).send({ error: "You do not have access to these staff notes." });
  reply.header("Cache-Control", "no-store");
  if (isManager) reply.header("x-roster-revision", first.revision);
  return result.rows.flatMap(row => row.position_index == null ? [] : [
    { positionIndex: row.position_index, note: row.note, updatedAt: row.updated_at, roleName: row.role_name, category: row.category },
  ]);
});

app.put<{ Params: { id: string; positionIndex: string }; Body: { note: string; expectedNote: string; rosterRevision: string } }>("/api/events/:id/positions/:positionIndex/note", {
  schema: {
    params: { type: "object", additionalProperties: false, required: ["id", "positionIndex"], properties: { id: { type: "string", format: "uuid" }, positionIndex: { type: "string", pattern: "^(0|[1-9]\\d*)$" } } },
    body: { type: "object", additionalProperties: false, required: ["note", "expectedNote", "rosterRevision"], properties: {
      note: { type: "string", maxLength: 500 }, expectedNote: { type: "string", maxLength: 500 },
      rosterRevision: { type: "string", minLength: 1, maxLength: 64 },
    } },
  },
}, async (request, reply): Promise<{ saved: boolean; note: string } | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The service plan is unavailable." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!selectedDepartmentId) return reply;
  const positionIndex = Number(request.params.positionIndex);
  const note = request.body.note.trim();
  if (note.length > 500) return reply.code(400).send({ error: "Staff notes can contain at most 500 characters." });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const event = await client.query<{ positions: ServiceEvent["positions"]; source_system: string | null; roster_revision: string }>(
      "SELECT positions,source_system,extract(epoch FROM updated_at)::text AS roster_revision FROM service_events WHERE id=$1 AND department_id=$2 FOR UPDATE",
      [request.params.id, selectedDepartmentId],
    );
    if (!event.rowCount) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "This gathering could not be found." }); }
    if (event.rows[0].source_system === "churchtools" || event.rows[0].source_system === "elvanto") { await client.query("ROLLBACK"); return reply.code(403).send({ error: "Imported service assignments are read-only." }); }
    if (!Number.isInteger(positionIndex) || positionIndex < 0 || positionIndex >= (event.rows[0].positions?.length ?? 0)) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "This service role could not be found." }); }
    const positionName = event.rows[0].positions![positionIndex].name.trim();
    if (event.rows[0].roster_revision !== request.body.rosterRevision) {
      await client.query("ROLLBACK");
      return reply.code(409).send({ error: "The roster changed. Copy your draft and reopen the event before saving." });
    }
    const previous = await client.query<{ note: string; position_name: string }>("SELECT note,position_name FROM event_position_staff_notes WHERE event_id=$1 AND position_index=$2 FOR UPDATE", [request.params.id, positionIndex]);
    const currentNote = previous.rows[0]?.position_name === positionName ? previous.rows[0].note : "";
    if (currentNote !== request.body.expectedNote) {
      await client.query("ROLLBACK");
      return reply.code(409).send({ error: "Another planner changed this note. Review the latest version before saving.", currentNote });
    }
    if (!note) {
      if (previous.rowCount) {
        await client.query("DELETE FROM event_position_staff_notes WHERE event_id=$1 AND position_index=$2", [request.params.id, positionIndex]);
        await client.query("INSERT INTO event_position_staff_note_audit(id,event_id,position_index,actor_user_id,action,note_length) VALUES($1,$2,$3,$4,'deleted',0)", [randomUUID(), request.params.id, positionIndex, request.authenticatedUser!.id]);
      }
    } else {
      await client.query(
        `INSERT INTO event_position_staff_notes(event_id,position_index,position_name,note,updated_by)
         VALUES($1,$2,$3,$4,$5) ON CONFLICT(event_id,position_index) DO UPDATE SET position_name=EXCLUDED.position_name,note=EXCLUDED.note,updated_by=EXCLUDED.updated_by,updated_at=now()`,
        [request.params.id, positionIndex, positionName, note, request.authenticatedUser!.id],
      );
      await client.query("INSERT INTO event_position_staff_note_audit(id,event_id,position_index,actor_user_id,action,note_length) VALUES($1,$2,$3,$4,$5,$6)", [randomUUID(), request.params.id, positionIndex, request.authenticatedUser!.id, previous.rowCount ? "updated" : "created", note.length]);
    }
    await client.query("COMMIT");
    realtime.publish("core:data:changed", selectedDepartmentId, { action: "position-staff-note-changed", eventId: request.params.id, positionIndex });
    return { saved: true, note };
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
});

app.put<{ Params: { id: string }; Body: { adults: number; children: number } }>("/api/events/:id/attendance", {
  schema: {
    params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
    body: { type: "object", additionalProperties: false, required: ["adults", "children"], properties: { adults: { type: "integer", minimum: 0, maximum: 100000 }, children: { type: "integer", minimum: 0, maximum: 100000 } } },
  },
}, async (request, reply): Promise<{ attendanceAdults: number; attendanceChildren: number; attendanceRecordedAt: string } | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The schedule database is unavailable." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!selectedDepartmentId) return reply;
  const result = await pool.query<{ attendance_adults: number; attendance_children: number; attendance_recorded_at: string }>(
    `UPDATE service_events SET attendance_adults=$3, attendance_children=$4, attendance_recorded_at=now(), updated_at=now()
      WHERE id=$1 AND department_id=$2 AND (source_system IS NULL OR source_system NOT IN ('churchtools','elvanto'))
      RETURNING attendance_adults, attendance_children, attendance_recorded_at`,
    [request.params.id, selectedDepartmentId, request.body.adults, request.body.children],
  );
  if (!result.rowCount) return reply.code(404).send({ error: "This gathering could not be found or is managed by an external service." });
  return { attendanceAdults: result.rows[0].attendance_adults, attendanceChildren: result.rows[0].attendance_children, attendanceRecordedAt: result.rows[0].attendance_recorded_at };
});

app.get<{ Params: { id: string } }>("/api/events/:id/check-ins", {
  schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } },
}, async (request, reply): Promise<ServiceEventCheckIn[] | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The schedule database is unavailable." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!selectedDepartmentId) return reply;
  const event = await pool.query("SELECT id FROM service_events WHERE id=$1 AND department_id=$2 AND (source_system IS NULL OR source_system NOT IN ('churchtools','elvanto'))", [request.params.id, selectedDepartmentId]);
  if (!event.rowCount) return reply.code(404).send({ error: "This locally managed gathering could not be found." });
  const result = await pool.query<ServiceEventCheckIn>(
    `SELECT checkin.contact_id AS "contactId", checkin.first_time_visitor AS "firstTimeVisitor", checkin.follow_up_status AS "followUpStatus", checkin.checked_in_at AS "checkedInAt"
       FROM event_attendance_checkins checkin
       JOIN contacts person ON person.id=checkin.contact_id
       JOIN service_events gathering ON gathering.id=checkin.event_id
      WHERE checkin.event_id=$1 AND person.department_id=$2 AND gathering.department_id=$2
      ORDER BY checked_in_at, contact_id`,
    [request.params.id, selectedDepartmentId],
  );
  return result.rows;
});

app.put<{ Params: { id: string }; Body: { contactId: string; firstTimeVisitor?: boolean; followUpStatus?: "not_needed" | "needed" | "done" } }>("/api/events/:id/check-ins", {
  schema: {
    params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
    body: { type: "object", additionalProperties: false, required: ["contactId"], properties: { contactId: { type: "string", format: "uuid" }, firstTimeVisitor: { type: "boolean" }, followUpStatus: { type: "string", enum: ["not_needed", "needed", "done"] } } },
  },
}, async (request, reply): Promise<ServiceEventCheckIn | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The schedule database is unavailable." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!selectedDepartmentId) return reply;
  const result = await writeCoreEventAttendance(pool, selectedDepartmentId, request.params.id, request.body.contactId, (client) => client.query<ServiceEventCheckIn>(
    `INSERT INTO event_attendance_checkins (event_id,contact_id,first_time_visitor,follow_up_status)
     SELECT gathering.id,person.id,$4,COALESCE($5,CASE WHEN $4 THEN 'needed' ELSE 'not_needed' END)
       FROM service_events gathering JOIN contacts person ON person.id=$2 AND person.department_id=gathering.department_id
      WHERE gathering.id=$1 AND gathering.department_id=$3 AND (gathering.source_system IS NULL OR gathering.source_system NOT IN ('churchtools','elvanto'))
     ON CONFLICT (event_id,contact_id) DO UPDATE SET first_time_visitor=EXCLUDED.first_time_visitor,follow_up_status=EXCLUDED.follow_up_status,updated_at=now()
     RETURNING contact_id AS "contactId",first_time_visitor AS "firstTimeVisitor",follow_up_status AS "followUpStatus",checked_in_at AS "checkedInAt"`,
    [request.params.id, request.body.contactId, selectedDepartmentId, request.body.firstTimeVisitor ?? false, request.body.followUpStatus ?? null],
  ));
  if (result.state === "completed") return reply.code(409).send({ error: completedCheckInError });
  if (result.state === "released") return reply.code(409).send({ error: "This attendee has already been released." });
  if (result.state !== "changed" || !result.value.rowCount) return reply.code(404).send({ error: "The gathering or person could not be found in this location." });
  realtime.publish("module:check-in:changed", selectedDepartmentId, { eventId: request.params.id, contactId: request.body.contactId, present: true });
  return result.value.rows[0];
});

app.delete<{ Params: { id: string; contactId: string } }>("/api/events/:id/check-ins/:contactId", {
  schema: { params: { type: "object", required: ["id", "contactId"], properties: { id: { type: "string", format: "uuid" }, contactId: { type: "string", format: "uuid" } } } },
}, async (request, reply): Promise<{ checkedIn: false } | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The schedule database is unavailable." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!selectedDepartmentId) return reply;
  const result = await writeCoreEventAttendance(pool, selectedDepartmentId, request.params.id, request.params.contactId, (client) => client.query(
    `DELETE FROM event_attendance_checkins checkin USING service_events gathering, contacts person
      WHERE checkin.event_id=gathering.id AND checkin.contact_id=person.id AND gathering.id=$1 AND person.id=$2
        AND gathering.department_id=$3 AND person.department_id=$3 AND (gathering.source_system IS NULL OR gathering.source_system NOT IN ('churchtools','elvanto'))`,
    [request.params.id, request.params.contactId, selectedDepartmentId],
  ));
  if (result.state === "completed") return reply.code(409).send({ error: completedCheckInError });
  if (result.state === "released") return reply.code(409).send({ error: "This attendee has already been released." });
  if (result.state !== "changed" || !result.value.rowCount) return reply.code(404).send({ error: "This check-in could not be found in the selected location." });
  realtime.publish("module:check-in:changed", selectedDepartmentId, { eventId: request.params.id, contactId: request.params.contactId, present: false });
  return { checkedIn: false };
});

app.get<{ Params: { token: string } }>("/api/public/event-registrations/:token", {
  schema: { params: { type: "object", required: ["token"], properties: { token: { type: "string", format: "uuid" } } } },
}, async (request, reply): Promise<PublicRegistrationEvent | { error: string }> => {
  reply.header("Cache-Control", "no-store");
  if (!databaseReady || !pool) return reply.code(503).send({ error: "Event registration is temporarily unavailable." });
  const result = await pool.query<PublicRegistrationWindow & {
    title: string; department_id: string; event_date: string; is_all_day: boolean; start_time: string; end_time: string | null; location: string;
    description: string | null; registration_capacity: number | null; registered_count: number; waitlist_count: number; registration_form_revision: string | null; registration_questions: SignupQuestion[];
  }>(
    `SELECT event.title,event.department_id,event.event_date::text,event.is_all_day,
            to_char(event.start_time,'HH24:MI') AS start_time,to_char(event.end_time,'HH24:MI') AS end_time,
            event.location,event.description,event.registration_capacity,event.registration_form_revision,event.registration_questions,
            ${registrationStateSql} AS registration_state,${registrationTimeZoneSql} AS registration_time_zone,
            event.registration_opens_at,event.registration_closes_at,event.registration_waitlist_mode,
            (SELECT count(*)::int FROM event_registrations WHERE event_id=event.id AND status='registered') AS registered_count,
            (SELECT count(*)::int FROM event_registrations WHERE event_id=event.id AND status='waitlisted') AS waitlist_count
       FROM service_events event ${registrationTimeZoneJoinSql}
      WHERE event.registration_token=$1 AND event.registration_enabled=true AND event.cancelled_at IS NULL`,
    [request.params.token],
  );
  if (!result.rowCount) return reply.code(404).send({ error: "This registration link is unavailable." });
  const row = result.rows[0];
  const window = publicRegistrationWindow(row);
  return {
    title: row.title, eventDate: row.event_date, isAllDay: row.is_all_day, startTime: row.start_time,
    ...(row.end_time ? { endTime: row.end_time } : {}), location: row.location,
    ...(row.description ? { description: row.description } : {}),
    ...(row.registration_capacity ? { capacity: row.registration_capacity } : {}),
    registeredCount: row.registered_count, waitlistCount: row.waitlist_count,
    registrationOpen: window.registrationState === "open", ...window,
    ...(configuredHttpsOrigin() && await emailConnector.isConfigured(row.department_id).catch(() => false) ? { receiptEmailAvailable: true } : {}),
    ...(row.registration_form_revision ? { formRevision: row.registration_form_revision, questions: row.registration_questions } : {}),
  };
});

type PublicRegistrationBody = EventRegistrationInput & { waitlistEmail?: boolean; emailReceipt?: boolean };

app.post<{ Params: { token: string }; Body: PublicRegistrationBody }>("/api/public/event-registrations/:token", {
  schema: {
    params: { type: "object", required: ["token"], properties: { token: { type: "string", format: "uuid" } } },
    body: { type: "object", additionalProperties: false, required: ["firstName", "lastName", "email"], properties: {
      ...eventRegistrationFields,
      waitlistEmail: { type: "boolean" },
      emailReceipt: { type: "boolean" },
    } },
  },
}, async (request, reply) => {
  reply.header("Cache-Control", "no-store");
  if (!databaseReady || !pool) return reply.code(503).send({ error: "Event registration is temporarily unavailable." });
  const party = normalizeEventRegistration(request.body);
  if ("error" in party) return reply.code(400).send({ error: party.error });
  let attendees: RegistrationReceipt[];
  let registration: { status: "registered" | "waitlisted"; departmentId: string; title: string; date: string };
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows: [event] } = await client.query<RegistrationEvent>(
      "SELECT id,department_id,title,event_date::text,registration_capacity,registration_form_revision,registration_questions,registration_waitlist_mode FROM service_events WHERE registration_token=$1 AND registration_enabled=true AND cancelled_at IS NULL FOR UPDATE", [request.params.token],
    );
    if (!event) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "Registration is closed for this event." }); }
    const departmentId = event.department_id;
    if (!await lockDepartmentForWrite(client, departmentId)) { await client.query("ROLLBACK"); return reply.code(423).send({ error: "This event's location is read-only while it is a redundancy standby or fenced site." }); }
    const windowRow = await readPublicRegistrationWindow(client, event.id);
    const window = windowRow ? publicRegistrationWindow(windowRow) : undefined;
    if (window?.registrationState !== "open") {
      await client.query("ROLLBACK");
      const error = window?.registrationState === "full" ? "There are not enough available places for this registration."
        : window?.registrationState === "scheduled" ? "Registration has not opened yet." : "Registration is closed for this event.";
      return reply.code(409).send({ error, ...window, ...(window?.registrationState === "full" ? { code: "capacity-full" } : {}) });
    }
    const result = await saveEventRegistrationParty(client, event, party, { waitlistEmail: request.body.waitlistEmail });
    if ("error" in result) {
      await client.query("ROLLBACK");
      return reply.code(result.status).send({ error: result.error, ...(result.code ? { code: result.code } : {}) });
    }
    await client.query("COMMIT");
    attendees = result.receipts;
    registration = { status: result.status, departmentId, title: event.title, date: event.event_date };
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }

  const receiptEmail = request.body.emailReceipt ? await sendPublicRegistrationReceipt(emailConnector, {
    ...registration, recipientEmail: party.email, origin: configuredHttpsOrigin(), registrationToken: request.params.token,
    receiptTokens: attendees.map((person) => person.cancellationToken),
  }) : undefined;
  return reply.header("Cache-Control", "no-store").code(201).send({
    status: registration.status, cancellationToken: attendees[0].cancellationToken,
    ...(attendees.length > 1 ? { attendees } : {}), ...(receiptEmail ? { receiptEmail } : {}),
  });
});


app.post<{ Body: { cancellationToken: string } }>("/api/public/event-registrations/cancel", {
  schema: {
    body: { type: "object", additionalProperties: false, required: ["cancellationToken"], properties: { cancellationToken: { type: "string", pattern: "^[0-9a-f]{64}$" } } },
  },
}, async (request, reply) => {
  reply.header("Cache-Control", "no-store");
  if (!databaseReady || !pool) return reply.code(503).send({ error: "Event registration is temporarily unavailable." });
  const hash = createHash("sha256").update(request.body.cancellationToken).digest("hex");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const eventId = await lockEventForRegistrationReceipt(client, hash);
    if (!eventId) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "This cancellation link is unavailable." }); }
    const result = await client.query<{ id: string; department_id: string; status: string; checked_in_at: string | null; can_cancel: boolean }>(
      `SELECT registration.id, gathering.department_id, registration.status, registration.checked_in_at,
              gathering.event_date >= (statement_timestamp() AT TIME ZONE COALESCE(zone.name,'UTC'))::date AS can_cancel
         FROM event_registrations registration
         JOIN service_events gathering ON gathering.id=registration.event_id
         JOIN departments department ON department.id=gathering.department_id
         LEFT JOIN pg_timezone_names zone ON zone.name=department.time_zone
        WHERE registration.cancellation_token_hash=$1 AND registration.event_id=$2
        FOR UPDATE OF registration`,
      [hash, eventId],
    );
    const registration = result.rows[0];
    if (!registration) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "This cancellation link is unavailable." }); }
    if (registration.status === "cancelled") { await client.query("COMMIT"); return { status: "cancelled" }; }
    if (registration.checked_in_at || !registration.can_cancel) {
      await client.query("ROLLBACK");
      return reply.code(409).send({ error: "This registration can no longer be cancelled online." });
    }
    if (!await lockDepartmentForWrite(client, registration.department_id)) {
      await client.query("ROLLBACK");
      return reply.code(423).send({ error: "This event's location is read-only while it is a redundancy standby or fenced site." });
    }
    await client.query("UPDATE event_registrations SET status='cancelled',cancelled_at=now(),cancelled_by=NULL WHERE id=$1", [registration.id]);
    await promoteAutomaticEventWaitlist(client, eventId);
    await client.query("COMMIT");
    return { status: "cancelled" };
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
});

registerServiceEventFilesRoutes(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: (request, reply, manage) => activeDepartmentId(request, reply, false, false, manage ? "events_manage" : undefined),
  validateMutation: validModuleMutation, lockDepartmentForWrite });

registerOpenDutyDigest(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: activeDepartmentId,
  validateMutation: validModuleMutation, lockDepartmentForWrite,
  emailAvailable: async (siteId) => isServerModuleEnabled("notifications") && await emailConnector.isConfigured(siteId) });

registerPersonalDutyCalendar(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: activeDepartmentId, validateMutation: validModuleMutation, lockDepartmentForWrite });

registerUpcomingDuties(app, { pool: pool ?? null, available: () => databaseReady, resolveScope: activeDepartmentId });
registerStaffingColumnPreferences(app, { pool: pool ?? null, available: () => databaseReady, resolveScope: activeDepartmentId,
  validateMutation: validModuleMutation, lockDepartmentForWrite });

registerServiceQualificationVerification(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: (request, reply) => activeDepartmentId(request, reply, false, false, "events_manage"),
  validateMutation: validModuleMutation, lockDepartmentForWrite });

registerServiceEventFactsRoutes(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: (request, reply) => activeDepartmentId(request, reply, false, false, "events_manage"),
  validateMutation: validModuleMutation, lockDepartmentForWrite });

registerSharedEventAgenda(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: (request, reply) => activeDepartmentId(request, reply, false, false, "events_manage"),
  validateMutation: validModuleMutation, lockDepartmentForWrite });

registerEventSongUsageReviewRoutes(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: (request, reply) => activeDepartmentId(request, reply, false, false, "events_manage"),
  validateMutation: validModuleMutation, lockDepartmentForWrite });

registerServiceAgendaGroupNotes(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: (request, reply, manage) => activeDepartmentId(request, reply, false, false, manage ? "events_manage" : undefined),
  validateMutation: validModuleMutation, lockDepartmentForWrite });

registerEventAgendaDeleteRoutes(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: (request, reply) => activeDepartmentId(request, reply, false, false, "events_manage"),
  validateMutation: validModuleMutation, lockDepartmentForWrite });

registerEventAgendaStatus(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: (request, reply) => activeDepartmentId(request, reply, false, false, "events_manage"),
  validateMutation: validModuleMutation, lockDepartmentForWrite });

registerLiveRunSheetRoutes(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: activeDepartmentId,
  validateMutation: validModuleMutation, lockDepartmentForWrite });

registerEventVolunteerAbsenceRoutes(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: (request, reply, manage) => activeDepartmentId(request, reply, false, false, manage ? "events_manage" : undefined),
  validateMutation: validModuleMutation, lockDepartmentForWrite });

registerWorshipProjectionFileRoutes(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: (request, reply, manage) => activeDepartmentId(request, reply, false, false, manage ? "events_manage" : undefined),
  validateMutation: validModuleMutation, lockDepartmentForWrite });

registerWorshipCatalogFileRoutes(app, { pool: pool ?? null, available: () => databaseReady, uploadEnabled: () => isServerModuleEnabled("file-storage"),
  resolveScope: (request, reply, manage) => activeDepartmentId(request, reply, false, false, manage ? "events_manage" : undefined),
  validateMutation: validModuleMutation, lockDepartmentForWrite });

registerWorshipCommentRoutes(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: (request, reply, manage) => activeDepartmentId(request, reply, false, false, manage ? "events_manage" : undefined),
  validateMutation: validModuleMutation, lockDepartmentForWrite });

registerDutyPreferenceRoutes(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: (request, reply, manage) => activeDepartmentId(request, reply, false, false, manage ? "events_manage" : undefined),
  validateMutation: validModuleMutation, lockDepartmentForWrite });

registerStaffingCandidateTagRoutes(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: (request, reply) => activeDepartmentId(request, reply, false, false, "events_manage"),
  validateMutation: validModuleMutation, lockDepartmentForWrite });

registerStaffingSuggestions(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: (request, reply) => activeDepartmentId(request, reply, false, false, "events_manage") });

registerMultiEventStaffing(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: (request, reply) => activeDepartmentId(request, reply, false, false, "events_manage"),
  validateMutation: validModuleMutation, lockDepartmentForWrite,
  validateQualifications: (client, departmentId, position, eventDate, lock) =>
    validatePositionRequirements(departmentId, [position], client, eventDate, lock),
  validateCandidateGroup: (client, departmentId, position, lock) =>
    validateStaffingGroupAssignments(client, departmentId, [position], lock),
  syncResponses: syncEventPositionResponses });

registerDutyResponseUndo(app, { pool: pool ?? null, available: () => databaseReady, resolveScope: activeDepartmentId,
  validateMutation: validModuleMutation, lockDepartmentForWrite });
registerDutyClaimRoutes(app, { pool: pool ?? null, available: () => databaseReady, resolveScope: activeDepartmentId,
  validateMutation: validModuleMutation, lockDepartmentForWrite,
  validateQualifications: (client, departmentId, position, eventDate) =>
    validatePositionRequirements(departmentId, [position], client, eventDate) });

registerDutyRequestHistoryRoutes(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: (request, reply) => activeDepartmentId(request, reply, false, false, "events_manage"),
});

registerEventStaffingRoleRoutes(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: (request, reply, manage) => activeDepartmentId(request, reply, false, false, manage ? "events_manage" : undefined),
  validateMutation: validModuleMutation, lockDepartmentForWrite });

registerEventStaffingSubscriptions(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: activeDepartmentId, validateMutation: validModuleMutation, lockDepartmentForWrite });

registerEventStaffingCategories(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: (request, reply, manage) => activeDepartmentId(request, reply, false, false, manage ? "events_manage" : undefined),
  validateMutation: validModuleMutation, lockDepartmentForWrite });

registerEventParticipantUpdateRoutes(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: async (request, reply) => {
    const scope = await activeDepartmentId(request, reply, true, false, "events_manage");
    if (!scope) return null;
    const enabled = isServerModuleEnabled("notifications") && (await pool?.query(
      "SELECT 1 FROM departments WHERE id=$1 AND 'notifications'=ANY(enabled_modules)", [scope],
    ))?.rowCount;
    if (!enabled) {
      reply.code(403).send({ error: "Notifications are unavailable for this location." });
      return null;
    }
    return scope;
  },
  validateMutation: validModuleMutation, lockDepartmentForWrite,
  emailAvailable: siteId => emailConnector.isConfigured(siteId) });

registerRegistrationReceiptRoutes(app, { pool: pool ?? null, isDatabaseReady: () => databaseReady,
  validateMutation: validModuleMutation, lockDepartmentForWrite });

const registrationFormParams = { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } as const;
type EventRegistrationForm = { revision: string | null; questions: SignupQuestion[] };

app.get<{ Params: { id: string } }>("/api/events/:id/registration-form", {
  schema: { params: registrationFormParams },
}, async (request, reply) => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The schedule database is unavailable." });
  const departmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!departmentId) return reply;
  const result = await pool.query<EventRegistrationForm>(
    "SELECT registration_form_revision AS revision,registration_questions AS questions FROM service_events WHERE id=$1 AND department_id=$2 AND source_system IS NULL", [request.params.id, departmentId],
  );
  if (!result.rows[0]) return reply.code(404).send({ error: "Event not found in this location." });
  return reply.header("Cache-Control", "private, no-store").send(result.rows[0]);
});

app.put<{ Params: { id: string }; Body: { expectedRevision: string | null; questions: SignupQuestionDraft[] } }>("/api/events/:id/registration-form", {
  schema: { params: registrationFormParams, body: { type: "object", additionalProperties: false,
    required: ["expectedRevision", "questions"], properties: {
      expectedRevision: { type: ["string", "null"], format: "uuid" }, questions: signupQuestionsSchema,
    },
  } },
}, async (request, reply) => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The schedule database is unavailable." });
  if (!validModuleMutation(request, reply)) return reply;
  const departmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!departmentId) return reply;
  const questions = prepareSignupQuestions(request.body.questions);
  if (typeof questions === "string") return reply.code(400).send({ error: questions });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const existing = await client.query<EventRegistrationForm & { cancelled_at: Date | null }>(
      "SELECT registration_form_revision AS revision,registration_questions AS questions,cancelled_at FROM service_events WHERE id=$1 AND department_id=$2 AND source_system IS NULL FOR UPDATE",
      [request.params.id, departmentId],
    );
    const row = existing.rows[0];
    if (!row) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "Event not found in this location." }); }
    if (row.cancelled_at) { await client.query("ROLLBACK"); return reply.code(409).send({ error: "Restore the event before changing its registration form." }); }
    if (!await lockDepartmentForWrite(client, departmentId)) { await client.query("ROLLBACK"); return reply.code(423).send({ error: "This location is read-only." }); }
    if (row.revision !== (request.body.expectedRevision?.toLowerCase() ?? null)) {
      await client.query("ROLLBACK");
      return reply.code(409).send({ error: "The registration form changed. Reload it before saving." });
    }
    const revision = questions.length ? randomUUID() : null;
    await client.query("UPDATE service_events SET registration_form_revision=$3,registration_questions=$4::jsonb WHERE id=$1 AND department_id=$2",
      [request.params.id, departmentId, revision, JSON.stringify(questions)]);
    await client.query("COMMIT");
    return reply.header("Cache-Control", "private, no-store").send({ revision, questions });
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
});

app.get<{ Params: { id: string }; Querystring: { offset?: number } }>("/api/events/:id/registration-form/answers", {
  schema: { params: registrationFormParams, querystring: { type: "object", properties: { offset: { type: "integer", minimum: 0 } }, additionalProperties: false } },
}, async (request, reply) => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The schedule database is unavailable." });
  const departmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!departmentId) return reply;
  const offset = request.query.offset ?? 0;
  const rows = await pool.query(
    `SELECT registration.id,registration.first_name AS "firstName",registration.last_name AS "lastName",
            registration.status,registration.answer_snapshot AS answers
       FROM event_registrations registration JOIN service_events event ON event.id=registration.event_id
      WHERE event.id=$1 AND event.department_id=$2 AND registration.answer_snapshot<>'[]'::jsonb
      ORDER BY registration.registered_at DESC,registration.id LIMIT 101 OFFSET $3`, [request.params.id, departmentId, offset],
  );
  return reply.header("Cache-Control", "private, no-store").send({ attendees: rows.rows.slice(0, 100), nextOffset: rows.rows.length > 100 ? offset + 100 : null });
});


type ManagedEventRegistration = Omit<EventRegistration, "status"> & { status: EventRegistration["status"] | "cancelled" };
type EventRegistrationChange = ManagedEventRegistration & { registeredCount: number; promotedIds: string[] };

app.get<{ Params: { id: string } }>("/api/events/:id/registrations", {
  schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } },
}, async (request, reply): Promise<ManagedEventRegistration[] | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The schedule database is unavailable." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!selectedDepartmentId) return reply;
  const result = await pool.query<ManagedEventRegistration>(
    `SELECT registration.id,registration.first_name AS "firstName",registration.last_name AS "lastName",registration.email,
            registration.status,registration.registered_at AS "registeredAt",registration.checked_in_at AS "checkedInAt",registration.party_id AS "partyId",registration.additional_attendee AS "additionalAttendee"
       FROM event_registrations registration JOIN service_events gathering ON gathering.id=registration.event_id
      WHERE registration.event_id=$1 AND gathering.department_id=$2 ORDER BY registration.status,registration.registered_at,registration.last_name`,
    [request.params.id, selectedDepartmentId],
  );
  return result.rows;
});

registerEventRegistrationWindowRoutes(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: (request, reply) => activeDepartmentId(request, reply, false, false, "events_manage"),
  validateMutation: validModuleMutation, lockDepartmentForWrite });

registerEventRegistrationQr(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: (request, reply) => activeDepartmentId(request, reply, false, false, "events_manage"),
  publicOrigin: () => eventStaffMailOrigin(process.env.SMART_CHURCH_WEB_ORIGIN) });

registerOrganizerEventRegistrations(app, { pool: pool ?? null, available: () => databaseReady,
  resolveScope: (request, reply) => activeDepartmentId(request, reply, false, false, "events_manage"),
  validateMutation: validModuleMutation, lockDepartmentForWrite });

app.put<{ Params: { id: string; registrationId: string } }>("/api/events/:id/registrations/:registrationId/cancel", {
  schema: { params: { type: "object", required: ["id", "registrationId"], properties: { id: { type: "string", format: "uuid" }, registrationId: { type: "string", format: "uuid" } } } },
}, async (request, reply): Promise<EventRegistrationChange | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The schedule database is unavailable." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!selectedDepartmentId) return reply;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const lockedEvent = await client.query("SELECT 1 FROM service_events WHERE id=$1 AND department_id=$2 FOR UPDATE", [request.params.id, selectedDepartmentId]);
    if (!lockedEvent.rowCount) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "This registration could not be found." }); }
    const current = await client.query<{ department_id: string; status: ManagedEventRegistration["status"]; checked_in_at: string | null }>(
      `SELECT gathering.department_id,registration.status,registration.checked_in_at
         FROM service_events gathering JOIN event_registrations registration ON registration.event_id=gathering.id
        WHERE gathering.id=$1 AND registration.id=$2 AND gathering.department_id=$3
        FOR UPDATE OF registration`,
      [request.params.id, request.params.registrationId, selectedDepartmentId],
    );
    if (!current.rowCount) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "This registration could not be found." }); }
    if (current.rows[0].status === "cancelled") { await client.query("ROLLBACK"); return reply.code(409).send({ error: "This registration is already cancelled." }); }
    if (current.rows[0].checked_in_at) { await client.query("ROLLBACK"); return reply.code(409).send({ error: "A checked-in registration cannot be cancelled." }); }
    if (!await lockDepartmentForWrite(client, current.rows[0].department_id)) { await client.query("ROLLBACK"); return reply.code(423).send({ error: "This event's location is read-only while it is a redundancy standby or fenced site." }); }
    const result = await client.query<ManagedEventRegistration>(
      `UPDATE event_registrations SET status='cancelled',cancelled_at=now(),cancelled_by=$3
        WHERE event_id=$1 AND id=$2
        RETURNING id,first_name AS "firstName",last_name AS "lastName",email,status,registered_at AS "registeredAt",checked_in_at AS "checkedInAt",party_id AS "partyId",additional_attendee AS "additionalAttendee"`,
      [request.params.id, request.params.registrationId, request.authenticatedUser?.id],
    );
    const promoted = await promoteAutomaticEventWaitlist(client, request.params.id);
    const registeredCount = await countRegisteredEventAttendees(client, request.params.id);
    await client.query("COMMIT");
    return { ...result.rows[0], registeredCount, promotedIds: promoted.get(request.params.id.toLowerCase()) ?? [] };
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
});

app.put<{ Params: { id: string; registrationId: string } }>("/api/events/:id/registrations/:registrationId/promote", {
  schema: { params: { type: "object", required: ["id", "registrationId"], properties: { id: { type: "string", format: "uuid" }, registrationId: { type: "string", format: "uuid" } } } },
}, async (request, reply): Promise<EventRegistrationChange | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The schedule database is unavailable." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!selectedDepartmentId) return reply;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const lockedEvent = await client.query("SELECT 1 FROM service_events WHERE id=$1 AND department_id=$2 FOR UPDATE", [request.params.id, selectedDepartmentId]);
    if (!lockedEvent.rowCount) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "This registration could not be found." }); }
    const current = await client.query<{ department_id: string; registration_capacity: number | null; status: ManagedEventRegistration["status"]; open: boolean }>(
      `SELECT gathering.department_id,gathering.registration_capacity,registration.status,
              (gathering.cancelled_at IS NULL AND gathering.event_date >= (now() AT TIME ZONE COALESCE(zone.name,'UTC'))::date) AS open
         FROM service_events gathering JOIN event_registrations registration ON registration.event_id=gathering.id
         JOIN departments department ON department.id=gathering.department_id
         LEFT JOIN pg_timezone_names zone ON zone.name=department.time_zone
        WHERE gathering.id=$1 AND registration.id=$2 AND gathering.department_id=$3
        FOR UPDATE OF registration`,
      [request.params.id, request.params.registrationId, selectedDepartmentId],
    );
    if (!current.rowCount) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "This registration could not be found." }); }
    if (!current.rows[0].open) { await client.query("ROLLBACK"); return reply.code(409).send({ error: "Places can only be confirmed for an upcoming event." }); }
    if (current.rows[0].status !== "waitlisted") { await client.query("ROLLBACK"); return reply.code(409).send({ error: "Only a waitlisted registration can be promoted." }); }
    if (!await lockDepartmentForWrite(client, current.rows[0].department_id)) { await client.query("ROLLBACK"); return reply.code(423).send({ error: "This event's location is read-only while it is a redundancy standby or fenced site." }); }
    const registered = await countRegisteredEventAttendees(client, request.params.id);
    if (current.rows[0].registration_capacity !== null && registered >= current.rows[0].registration_capacity) {
      await client.query("ROLLBACK");
      return reply.code(409).send({ error: "There is no available place for this event." });
    }
    const result = await client.query<ManagedEventRegistration>(
      `UPDATE event_registrations SET status='registered'
        WHERE event_id=$1 AND id=$2
        RETURNING id,first_name AS "firstName",last_name AS "lastName",email,status,registered_at AS "registeredAt",checked_in_at AS "checkedInAt",party_id AS "partyId",additional_attendee AS "additionalAttendee"`,
      [request.params.id, request.params.registrationId],
    );
    const promoted = await promoteAutomaticEventWaitlist(client, request.params.id);
    const registeredCount = await countRegisteredEventAttendees(client, request.params.id);
    await client.query("COMMIT");
    return { ...result.rows[0], registeredCount, promotedIds: promoted.get(request.params.id.toLowerCase()) ?? [] };
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
});

app.put<{ Params: { id: string; registrationId: string }; Body: { checkedIn: boolean } }>("/api/events/:id/registrations/:registrationId/check-in", {
  schema: {
    params: { type: "object", required: ["id", "registrationId"], properties: { id: { type: "string", format: "uuid" }, registrationId: { type: "string", format: "uuid" } } },
    body: { type: "object", additionalProperties: false, required: ["checkedIn"], properties: { checkedIn: { type: "boolean" } } },
  },
}, async (request, reply): Promise<EventRegistration | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The schedule database is unavailable." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!selectedDepartmentId) return reply;
  const result = await pool.query<EventRegistration>(
    `UPDATE event_registrations registration SET checked_in_at=CASE WHEN $4 THEN COALESCE(checked_in_at,now()) ELSE NULL END
      FROM service_events gathering WHERE registration.id=$2 AND registration.event_id=$1 AND registration.status='registered' AND gathering.id=registration.event_id AND gathering.department_id=$3
      RETURNING registration.id,registration.first_name AS "firstName",registration.last_name AS "lastName",registration.email,
                registration.status,registration.registered_at AS "registeredAt",registration.checked_in_at AS "checkedInAt",registration.party_id AS "partyId",registration.additional_attendee AS "additionalAttendee"`,
    [request.params.id, request.params.registrationId, selectedDepartmentId, request.body.checkedIn],
  );
  if (!result.rowCount) return reply.code(404).send({ error: "This registration could not be found." });
  return result.rows[0];
});

app.get("/api/visitor-follow-ups", async (request, reply): Promise<VisitorFollowUp[] | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The schedule database is unavailable." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!selectedDepartmentId) return reply;
  const result = await pool.query<VisitorFollowUp>(
    `SELECT checkin.event_id AS "eventId", visitor.id AS "contactId", visitor.first_name AS "firstName", visitor.last_name AS "lastName",
            gathering.title AS "eventTitle", gathering.event_date::text AS "eventDate", checkin.follow_up_status AS status,
            checkin.assigned_contact_id AS "assignedContactId", assigned.first_name AS "assignedFirstName", assigned.last_name AS "assignedLastName",
            checkin.follow_up_due_date::text AS "dueDate", checkin.follow_up_note AS note, checkin.checked_in_at AS "checkedInAt"
       FROM event_attendance_checkins checkin
       JOIN service_events gathering ON gathering.id=checkin.event_id
       JOIN contacts visitor ON visitor.id=checkin.contact_id
       LEFT JOIN contacts assigned ON assigned.id=checkin.assigned_contact_id AND assigned.department_id=$1
      WHERE gathering.department_id=$1 AND visitor.department_id=$1
        AND checkin.first_time_visitor=true AND checkin.follow_up_status IN ('needed','done')
      ORDER BY CASE WHEN checkin.follow_up_status='needed' THEN 0 ELSE 1 END,
               checkin.follow_up_due_date NULLS LAST, gathering.event_date DESC, visitor.last_name, visitor.first_name`,
    [selectedDepartmentId],
  );
  return result.rows;
});

app.put<{ Params: { id: string; contactId: string }; Body: { status: "needed" | "done" | "not_needed"; assignedContactId?: string | null; dueDate?: string | null; note: string } }>("/api/events/:id/check-ins/:contactId/follow-up", {
  schema: {
    params: { type: "object", required: ["id", "contactId"], properties: { id: { type: "string", format: "uuid" }, contactId: { type: "string", format: "uuid" } } },
    body: { type: "object", additionalProperties: false, required: ["status", "note"], properties: { status: { type: "string", enum: ["needed", "done", "not_needed"] }, assignedContactId: { anyOf: [{ type: "string", format: "uuid" }, { type: "null" }] }, dueDate: { anyOf: [{ type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" }, { type: "null" }] }, note: { type: "string", maxLength: 1000 } } },
  },
}, async (request, reply): Promise<{ saved: true } | { error: string }> => {
  if (!databaseReady || !pool) return reply.code(503).send({ error: "The schedule database is unavailable." });
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!selectedDepartmentId) return reply;
  if (request.body.dueDate) {
    const [year, month, day] = request.body.dueDate.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.toISOString().slice(0, 10) !== request.body.dueDate) return reply.code(400).send({ error: "Choose a valid follow-up due date." });
  }
  if (request.body.assignedContactId) {
    const assignee = await pool.query("SELECT id FROM contacts WHERE id=$1 AND department_id=$2", [request.body.assignedContactId, selectedDepartmentId]);
    if (!assignee.rowCount) return reply.code(400).send({ error: "Choose a person from this location for the follow-up." });
  }
  const result = await pool.query(
    `UPDATE event_attendance_checkins checkin
        SET follow_up_status=$4, assigned_contact_id=$5, follow_up_due_date=$6, follow_up_note=$7, updated_at=now()
       FROM service_events gathering, contacts visitor
      WHERE checkin.event_id=gathering.id AND checkin.contact_id=visitor.id
        AND gathering.id=$1 AND visitor.id=$2 AND gathering.department_id=$3 AND visitor.department_id=$3
        AND checkin.first_time_visitor=true`,
    [request.params.id, request.params.contactId, selectedDepartmentId, request.body.status, request.body.assignedContactId ?? null, request.body.dueDate ?? null, request.body.note.trim()],
  );
  if (!result.rowCount) return reply.code(404).send({ error: "This visitor follow-up could not be found in the selected location." });
  return { saved: true };
});

app.delete<{ Params: { id: string } }>("/api/events/:id", {
  schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } },
}, async (request, reply): Promise<{ id: string } | { error: string }> => {
  if (!databaseReady || !pool) {
    return reply.code(503).send({ error: "Configure DATABASE_URL to enable saved services and events." });
  }
  const selectedDepartmentId = await activeDepartmentId(request, reply, false, false, "events_manage");
  if (!selectedDepartmentId) return reply;
  const existing = await pool.query("SELECT source_system FROM service_events WHERE id=$1 AND department_id=$2", [request.params.id, selectedDepartmentId]);
  if (!existing.rowCount) return reply.code(404).send({ error: "This event could not be found." });
  if (existing.rows[0].source_system === "churchtools" || existing.rows[0].source_system === "elvanto") return reply.code(403).send({ error: `This service is managed by ${existing.rows[0].source_system === "churchtools" ? "ChurchTools" : "Elvanto"}. Remove it there and sync again.` });
  const result = await pool.query("DELETE FROM service_events WHERE id = $1 AND department_id = $2 RETURNING id", [request.params.id, selectedDepartmentId]);
  if (!result.rowCount) return reply.code(404).send({ error: "This event could not be found." });
  return { id: result.rows[0].id };
});

app.addHook("onClose", async () => {
  removeVideoActivationListener?.();
  removeVideoActivationListener = null;
  await videoWorker?.close();
  await closeDatabase();
});

const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? "127.0.0.1";

try {
  if (process.env.NODE_ENV === "production") {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL must be set in production.");
    let publicOrigin: URL;
    try { publicOrigin = new URL(process.env.SMART_CHURCH_WEB_ORIGIN ?? ""); }
    catch { throw new Error("Set SMART_CHURCH_WEB_ORIGIN to the public Smart-Church origin."); }
    const expectedProtocol = directHttpMode ? "http:" : "https:";
    const originPort = publicOrigin.port || (publicOrigin.protocol === "http:" ? "80" : "443");
    const validDirectPort = !directHttpMode || originPort === String(directHttpPort);
    if (publicOrigin.protocol !== expectedProtocol || !validDirectPort || publicOrigin.origin !== process.env.SMART_CHURCH_WEB_ORIGIN || publicOrigin.pathname !== "/") {
      throw new Error(directHttpMode
        ? `Set SMART_CHURCH_WEB_ORIGIN to the direct HTTP origin, including port ${directHttpPort} (for example, http://church.example.org:${directHttpPort}).`
        : "Set SMART_CHURCH_WEB_ORIGIN to the public HTTPS origin (for example, https://church.example.org).");
    }
    if (!directHttpMode && !trustedProxyAddresses.length) {
      throw new Error("Set SMART_CHURCH_TRUST_PROXY to the address or CIDR of the trusted reverse proxy.");
    }
    if (host === "127.0.0.1" || host === "localhost") {
      throw new Error("Set HOST to the private container-network interface (usually 0.0.0.0) in production.");
    }
  }
  try {
    databaseReady = await initializeDatabase();
    if (databaseReady && pool) {
      if (demoModeEnabled) await initializeDemo(pool);
      const accessSettings = await pool.query<{ access_mode: HttpAccessMode }>(
        `SELECT settings.access_mode
           FROM installation_http_settings settings
           JOIN installations installation ON installation.id = settings.installation_id
          WHERE installation.is_current = TRUE`,
      );
      httpAccessMode = accessSettings.rows[0]?.access_mode ?? "none";
      await pool.query("DELETE FROM auth_sessions WHERE expires_at <= now()");
      await purgeExpiredMfaChallenges(pool);
      const accounts = await pool.query("SELECT count(*)::int AS total FROM app_users");
      if (accounts.rows[0].total === 0) {
        firstRunSetupCode = randomBytes(18).toString("base64url");
        app.log.warn({ setupCode: firstRunSetupCode }, "Use this one-time code to create the first server administrator account.");
      }
    }
  } catch (error) {
    if (process.env.NODE_ENV === "production") throw error;
    app.log.error({ err: error }, "Database unavailable; department data will not be saved.");
  }
  if (!databaseReady) app.log.warn("Database is unavailable; department data will not be saved.");
  if (pool && databaseReady) registerCoreReplicationAdapter(pool);
  await registerServerModules(app, {
    followRuntimeLogFile,
    realtime: {
      publish: (topic, selectedDepartmentId, payload) => realtime.publish(topic, selectedDepartmentId, payload),
      onMessage: (topic, handler) => realtime.onMessage(topic, handler),
    },
    workers: { register: (id, name, getDiagnostics) => registerRuntimeWorker(id, name, getDiagnostics) },
    pool: pool ?? null,
    isDatabaseReady: () => databaseReady,
    isDepartmentWritable,
    lockDepartmentForWrite,
    getDefaultDepartmentId: () => departmentId,
    resolveDepartmentId: activeDepartmentId,
    validateMutation: validModuleMutation,
    validateAccountSecuritySession,
    authenticate: authenticateModuleRequest,
    getVideoWorker: () => videoWorker,
    email: emailConnector,
  });
  app.setNotFoundHandler(async (request, reply) => {
    if ((request.method !== "GET" && request.method !== "HEAD") || request.url === "/api" || request.url.startsWith("/api/")) {
      return reply.code(404).send({ error: "Not found." });
    }
    let pathname: string;
    try { pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname); }
    catch { return reply.code(400).send({ error: "Invalid path." }); }
    const requested = resolve(webRoot, `.${pathname}`);
    if (!requested.startsWith(`${webRoot}${sep}`) && requested !== webRoot) return reply.code(404).send({ error: "Not found." });
    let target = requested;
    try {
      const details = await stat(target);
      if (details.isDirectory()) target = resolve(target, "index.html");
      await stat(target);
    } catch {
      if (extname(pathname)) return reply.code(404).send({ error: "Not found." });
      target = resolve(webRoot, "index.html");
    }
    if (/^\/(?:group|community-post)\/[^/]+\/?$/i.test(pathname)) reply.header("X-Robots-Tag", "noindex, nofollow");
    reply.type(webContentTypes.get(extname(target).toLowerCase()) ?? "application/octet-stream");
    reply.header("Cache-Control", target.includes(`${sep}assets${sep}`) ? "public, max-age=31536000, immutable" : "no-cache");
    if (request.method === "HEAD") return reply.code(200).send();
    return reply.send(createReadStream(target));
  });
  // Let module onReady hooks create their tables, then install the database
  // fence before binding the HTTP listener so no request can race startup.
  await app.ready();
  if (pool && databaseReady) await installSiteWriteFenceTriggers(pool);
  if (pool && databaseReady && demoModeEnabled) {
    const runDemoResetIfDue = async () => {
      const now = new Date();
      const localDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Zurich", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
      const localTime = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Zurich", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
      const state = await pool!.query("SELECT last_reset_date::text FROM demo_reset_state WHERE id=true");
      if (localTime >= "03:00" && (!state.rows[0]?.last_reset_date || state.rows[0].last_reset_date < localDate)) {
        await resetDemo(pool!);
        app.log.info({ date: localDate }, "Public demo content reset completed.");
      }
    };
    const scheduleDemoReset = () => setTimeout(() => {
      void runDemoResetIfDue().catch(error => app.log.error({ err: error }, "Public demo content reset failed."))
        .finally(scheduleDemoReset);
    }, millisecondsUntilDemoReset());
    void runDemoResetIfDue().catch(error => app.log.error({ err: error }, "Public demo content reset failed at startup."));
    scheduleDemoReset();
  }
  await app.listen({ host, port });
  const shutdown = () => { void app.close().catch((error) => { app.log.error({ err: error }, "Server shutdown failed."); process.exitCode = 1; }); };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
  videoWorker = new VideoWorkerSupervisor(app.server, port, Boolean(process.env.STREAMING_CONFIG_FILE), (message) => recordRuntimeLog("api/video-steffisburg", "error", message));
  registerRuntimeWorker("video-steffisburg:worker", "Video Steffisburg", () => videoWorker?.diagnostics ?? { status: "starting", error: null, uptimeSeconds: null, memory: null }, () => videoWorker?.restart());
  removeVideoActivationListener = onServerModuleActivationChange("video-steffisburg", (enabled) => {
    if (enabled) videoWorker?.start();
    else videoWorker?.stop();
  });
  if (isServerModuleEnabled("video-steffisburg")) videoWorker.start();
  else videoWorker.stop();
} catch (error) {
  app.log.error(error);
  await closeDatabase();
  process.exit(1);
}
