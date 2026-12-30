import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, scryptSync } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { registerChurchToolsRecordedEventFacts } from "./recorded-event-facts.js";
import { registerChurchToolsSyncReplication } from "./replication.js";
import { churchToolsEventEnd, parseChurchToolsEventDateTime, type OmittedEventEnd } from "./event-time.js";
import { bookingSourceId, normalizeChurchToolsBookingHistory, type ChurchToolsBookingHistory } from "./booking-history.js";
import { syncChurchToolsResourceBookings } from "./live-bookings.js";
import { lockResourceBookingKey } from "../../resource-booking-policy.js";
import { churchToolsSongCrosswalkId, importChurchToolsSong, readChurchToolsSongCatalog, type ChurchToolsSong } from "./song-catalog.js";
import { applyArrangementMedia, ArrangementMediaReviewError, buildArrangementMediaReview, loadArrangementMediaTarget, readChurchToolsArrangementMedia } from "./arrangement-media.js";
import { agendaGroupProof, assignChurchToolsAgendaItemIds, churchToolsAgendaGroupCatalog, churchToolsAgendaGroupGrants,
  saveChurchToolsAgendaGroupNotes, verifiedAgendaGroupContacts, type AgendaGroupGrant, type StoredAgendaGroupNote } from "./agenda-group-notes.js";
import { agendaServiceBoundary, applyAgendaOffset, applyAgendaResponsibility, type AgendaItem, churchToolsAgendaSourceId, normalizeChurchToolsAgenda, normalizeChurchToolsAgendaHeading, resolveChurchToolsAgendaSongs } from "./event-agenda.js";
import { validStoredAgendaTitle } from "../../event-agenda-status.js";
import { churchToolsEventResponsibleIds, normalizeChurchToolsResponsibleIds, saveChurchToolsEventResponsibles } from "./event-responsibles.js";
import { churchToolsAssigneeName, isConcealedChurchToolsPerson, staffingBreakdown, staffingPersonIdentity, unresolvedAssignment } from "./event-assignee.js";
import { readEventIndex } from "./event-index.js";
import { churchToolsStaffingAssignmentId, churchToolsStaffingRef, reconcileChurchToolsStaffing, reviewManagedChurchToolsStaffing, uniqueChurchToolsStaffingRefs,
  compareStaffingRoles, type ChurchToolsStaffingCandidate, type StoredChurchToolsStaffingPosition } from "./event-staffing-repair.js";
import { cancelReplacedPositionSwaps } from "../../event-multi-event-staffing.js";
import { churchToolsStaffingServiceRef, registerChurchToolsEventStaffingRoleMappings } from "./event-staffing-role-mappings.js";
import { queueChurchToolsMappedStaffingWatchChanges } from "../../event-churchtools-staffing-watch.js";
import { importChurchToolsMemberships, readChurchToolsGroupMemberships, readChurchToolsGroupRoles, type ChurchToolsGroupMembership } from "./group-membership.js";
import { readChurchToolsMembershipFieldDefinitions, type ChurchToolsMembershipCustomValue } from "./group-membership-custom-fields.js";
import { ChurchToolsFinanceRangeError, compareChurchToolsFinanceCodes, financeDay, readChurchToolsFinanceCodes, readChurchToolsFinanceJournal, readChurchToolsFinancePeriods } from "./finance-preview.js";
import { buildChurchToolsFinanceMapping } from "./finance-mapping.js";
import { buildChurchToolsFinanceJournalDryRun, isTwoDecimalFinanceCurrency, selectChurchToolsJournalRow } from "./finance-journal-dry-run.js";
import { createFinanceDraftBatch, createReviewedJournalDrafts, journalDraftBatchId, planReviewedJournalDrafts, readJournalDraftReceipt } from "./finance-journal-drafts.js";
import { planReviewedSplitDrafts, readChurchToolsSplitGroup, reconcileChurchToolsSplitGroup } from "./finance-split-review.js";
import { reconcileChurchToolsSpecialJournal } from "./finance-special-review.js";
import { readChurchToolsCancellationReadiness } from "./finance-cancellation-readiness.js";
import { readChurchToolsAllDaySeriesDates, reviewChurchToolsCalendarSeries } from "./calendar-series.js";
import { applyCalendarServiceEventLinks, calendarServiceEventLinkFingerprint, reviewCalendarServiceEventLinks } from "./calendar-series-event-links.js";
import { applyChurchToolsFinanceMasterData, ChurchToolsFinanceReviewError, financeBatchId, financeMappingHash, planChurchToolsFinanceMasterData, readChurchToolsFinanceReceipt, type FinanceSelection } from "./finance-masterdata.js";

import { applyChurchToolsServiceTemplates, loadTemplateCatalog, loadTemplateRoles, publicChurchToolsServiceTemplateReview, readChurchToolsServiceTemplates,
  reviewChurchToolsServiceTemplates, ServiceTemplateReviewError, type ChurchToolsTemplateKind, type TemplateCalendarMapping } from "./service-templates.js";
import type { TemplateStaffingRoleMapping } from "./service-template-staffing.js";

import { applyChurchToolsVolunteerResponses, readChurchToolsVolunteerResponses, reviewChurchToolsVolunteerResponses, VolunteerResponseReviewError } from "./volunteer-responses.js";

import { validVolunteerAbsenceRange } from "../../event-volunteer-absences.js";
import { canonicalTimeZone } from "../../calendar-time.js";
import { registerChurchToolsEventAttachments } from "./event-attachments.js";
import { registerChurchToolsSongSelectRoutes } from "./songselect.js";
import { registerChurchToolsArrangementFiles } from "./arrangement-attachment-copies.js";
import { isServerModuleEnabled } from "../module-sdk.js";
import { readChurchToolsAbsencePreview } from "./absence-preview.js";
import { AbsenceImportReviewError, applyChurchToolsAbsenceImport, reviewChurchToolsAbsenceImport, verifiedAbsenceContact } from "./absence-import.js";

import { isVisibleChurchToolsHistoryPerson, membershipHistoryCursor, membershipHistoryPageSize, personalChurchToolsId, readChurchToolsMembershipHistoryPage, readMembershipHistoryCursor } from "./membership-history.js";
import { fetchGuestWiki, guestWikiCategories, guestWikiIdentity, guestWikiPages, guestWikiRevision, wikiGuid } from "./wiki-copy.js";
import { formatGuestWikiMarkdown } from "./wiki-copy-format.js";
import { confirmsPublicStructureEdge, groupSourceGuid, groupSourceId, readStructureDefinition, readStructureGroup, singleVisibleParent } from "./group-structure.js";
import { importChurchToolsGroupVisibility, normalizeChurchToolsInstanceUrl as normalizeUrl, readChurchToolsGroupPublicProjection, readChurchToolsGroupStatuses, readChurchToolsGroupVisibility } from "./group-visibility-import.js";
import { isSafeGroupParent, lockGroupHierarchy } from "../../group-hierarchy-parent.js";
import { churchToolsPersonStatus, churchToolsPersonTags } from "./person-classification.js";
import { personStatusMappingsSchema, preparePersonStatuses, reviewedNewStatus, type PersonStatusMapping } from "./person-status-migration.js";
import { fillPersonLocation, readPersonLocation } from "./person-location.js";
import { churchToolsPrivacyConsentObservation, enrichChurchToolsPrivacyConsentProfile, importChurchToolsPrivacyConsent } from "./privacy-consent-import.js";

type JsonObject = Record<string, any>;
type Settings = { department_id: string; instance_url: string; encrypted_login_token: string; enabled: boolean; sync_interval_minutes: number };
const elvantoAreas = ["people", "peopleFlows", "groups", "services", "songs", "calendar", "financial"] as const;
type ElvantoArea = typeof elvantoAreas[number];
type ElvantoDirection = "off" | "bidirectional" | "elvanto_to_smart_church" | "smart_church_to_elvanto";
type ElvantoDirections = Record<ElvantoArea, ElvantoDirection>;
type ElvantoSettings = { department_id: string; encrypted_api_key: string; directions: ElvantoDirections; financial_enabled: boolean; enabled: boolean; last_connected_at: string | null; last_sync_at: string | null; last_sync_error: string | null; people_import_page: number; people_import_total: number | null; people_import_created_count: number; people_import_updated_count: number; people_import_skipped_count: number; people_import_complete: boolean; people_preview_at: string | null; people_preview_scanned_count: number; people_preview_total: number | null; people_preview_complete: boolean; people_importing: boolean; people_import_started_at: string | null; groups_import_page: number; groups_import_total: number | null; groups_import_created_count: number; groups_import_updated_count: number; groups_import_skipped_count: number; groups_import_complete: boolean; groups_preview_at: string | null; groups_preview_scanned_count: number; groups_preview_total: number | null; groups_preview_complete: boolean; groups_importing: boolean; groups_import_started_at: string | null; services_import_page: number; services_import_total: number | null; services_import_created_count: number; services_import_updated_count: number; services_import_skipped_count: number; services_import_complete: boolean; services_preview_at: string | null; services_preview_scanned_count: number; services_preview_total: number | null; services_preview_complete: boolean; services_importing: boolean; services_import_started_at: string | null; calendar_import_page: number; calendar_import_total: number | null; calendar_import_created_count: number; calendar_import_updated_count: number; calendar_import_skipped_count: number; calendar_import_complete: boolean; calendar_preview_at: string | null; calendar_preview_scanned_count: number; calendar_preview_total: number | null; calendar_preview_complete: boolean; calendar_preview_start_date: string | null; calendar_preview_end_date: string | null; calendar_import_start_date: string | null; calendar_import_end_date: string | null; calendar_importing: boolean; calendar_import_started_at: string | null; calendar_export_calendar_id: string | null; calendar_export_organizer_id: string | null; calendar_export_preview_at: string | null; calendar_export_preview_rows: JsonObject[]; calendar_export_page: number; calendar_export_created_count: number; calendar_export_updated_count: number; calendar_export_skipped_count: number; calendar_export_complete: boolean; songs_import_page: number; songs_import_total: number | null; songs_import_created_count: number; songs_import_updated_count: number; songs_import_skipped_count: number; songs_import_complete: boolean; songs_preview_at: string | null; songs_preview_ids: string[]; songs_preview_fingerprint: string | null; songs_preview_complete: boolean; songs_preview_count: number; songs_imported_count: number; songs_last_import_at: string | null; songs_importing: boolean; songs_import_started_at: string | null; people_flows_import_page: number; people_flows_import_total: number | null; people_flows_import_created_count: number; people_flows_import_updated_count: number; people_flows_import_skipped_count: number; people_flows_import_complete: boolean; people_flows_preview_at: string | null; people_flows_preview_ids: string[]; people_flows_preview_fingerprints: Record<string,string>; people_flows_preview_complete: boolean; people_flows_preview_count: number; people_flows_imported_count: number; people_flows_last_import_at: string | null; people_flows_importing: boolean; people_flows_import_started_at: string | null; updated_at: Date | string };
async function recordElvantoAudit(pool: Pool, departmentId: string, area: string, action: string, outcome: string, details: JsonObject) {
  await pool.query(
    "INSERT INTO elvanto_sync_audit (department_id,area,action,outcome,details) VALUES ($1,$2,$3,$4,$5::jsonb)",
    [departmentId, area, action, outcome, JSON.stringify(details)],
  );
}
const running = new Set<string>();
const elvantoPeopleImportRunning = new Set<string>();
const elvantoPeopleIncrementalRunning = new Set<string>();
const elvantoPeopleExportRunning = new Set<string>();
const elvantoGroupsImportRunning = new Set<string>();
const elvantoServicesImportRunning = new Set<string>();
const elvantoCalendarImportRunning = new Set<string>();
const elvantoCalendarExportRunning = new Set<string>();
const elvantoPeopleFlowsImportRunning = new Set<string>();
const elvantoSongsImportRunning = new Set<string>();
const elvantoSongsExportRunning = new Set<string>();
const elvantoFinancialImportRunning = new Set<string>();
const syncIntervalMs = 60_000;

function cryptoKey() {
  const source = process.env.SMART_CHURCH_SYNC_ENCRYPTION_KEY || process.env.DATABASE_URL;
  if (!source) throw new Error("Set SMART_CHURCH_SYNC_ENCRYPTION_KEY to encrypt the ChurchTools token.");
  return scryptSync(source, "smart-church/churchtools-sync/v1", 32);
}
function encrypt(token: string, key = cryptoKey()) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}
function decrypt(value: string, key?: Buffer) {
  const [version, iv, tag, data] = value.split(".");
  if (version !== "v1" || !iv || !tag || !data) throw new Error("Re-enter the ChurchTools login token.");
  try {
    const decipher = createDecipheriv("aes-256-gcm", key ?? cryptoKey(), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
  } catch { throw new Error("Re-enter the ChurchTools login token."); }
}
function elvantoCryptoKey() {
  const source = process.env.SMART_CHURCH_SYNC_ENCRYPTION_KEY || process.env.DATABASE_URL;
  if (!source) throw new Error("Set SMART_CHURCH_SYNC_ENCRYPTION_KEY to encrypt the Elvanto API key.");
  return scryptSync(source, "smart-church/elvanto-sync/v1", 32);
}
function encryptElvantoKey(apiKey: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", elvantoCryptoKey(), iv);
  const data = Buffer.concat([cipher.update(apiKey, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}
function decryptElvantoKey(value: string) {
  const [version, iv, tag, data] = value.split(".");
  if (version !== "v1" || !iv || !tag || !data) throw new Error("Reconnect Elvanto to replace its saved API key.");
  try {
    const decipher = createDecipheriv("aes-256-gcm", elvantoCryptoKey(), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
  } catch { throw new Error("Reconnect Elvanto to replace its saved API key."); }
}
function encryptElvantoFinancial(value: JsonObject) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", elvantoCryptoKey(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}
function decryptElvantoFinancial(value: string): JsonObject {
  const [version, iv, tag, data] = value.split(".");
  if (version !== "v1" || !iv || !tag || !data) throw new Error("Financial snapshot encryption is invalid.");
  const decipher = createDecipheriv("aes-256-gcm", elvantoCryptoKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8")) as JsonObject;
}
function elvantoFinancialFingerprint(value: JsonObject) {
  return createHash("sha256").update(JSON.stringify(canonicalJson(value))).digest("hex");
}
function normalizeElvantoDirections(value: unknown): ElvantoDirections {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Choose a sync direction for each Elvanto data area.");
  const input = value as Record<string, unknown>;
  const output = {} as ElvantoDirections;
  const directions = new Set<ElvantoDirection>(["off", "bidirectional", "elvanto_to_smart_church", "smart_church_to_elvanto"]);
  for (const area of elvantoAreas) {
    const direction = input[area];
    if (typeof direction !== "string" || !directions.has(direction as ElvantoDirection)) throw new Error(`Choose a valid sync direction for ${area}.`);
    output[area] = direction as ElvantoDirection;
  }
  return output;
}
async function testElvantoConnection(apiKey: string) {
  const payload = await elvantoRequest(apiKey, "people/getAll", { page: 1, page_size: 1 });
  if (payload.status !== "ok") throw new Error("Elvanto did not confirm the connection. Check the API key and People read permission.");
  return true;
}
async function elvantoRequest(apiKey: string, endpoint: string, body: JsonObject = {}) {
  const safeToRetry = !/\/(create|edit|remove|addPerson|removePerson)$/i.test(endpoint);
  let response: Response | undefined;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      response = await fetch(`https://api.elvanto.com/v1/${endpoint}.json`, {
        method: "POST",
        headers: { Authorization: `Basic ${Buffer.from(`${apiKey}:x`).toString("base64")}`, Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20_000),
        redirect: "error",
      });
    } catch (error) {
      const retryable = error instanceof TypeError || error instanceof Error && error.name === "TimeoutError";
      if (!safeToRetry || !retryable || attempt === 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 250 * (2 ** attempt)));
      continue;
    }
    if (safeToRetry && (response.status === 429 || response.status >= 500) && attempt < 2) {
      const header = response.headers.get("retry-after");
      const seconds = header ? Number(header) : NaN;
      const dateDelay = header && !Number.isFinite(seconds) ? Date.parse(header) - Date.now() : NaN;
      const delay = Number.isFinite(seconds) ? seconds * 1000 : Number.isFinite(dateDelay) ? dateDelay : 250 * (2 ** attempt);
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, Math.min(delay, 10_000))));
      continue;
    }
    break;
  }
  if (!response) throw new Error("Elvanto did not return a response. Try again later.");
  const payload = await response.json() as JsonObject;
  const nestedError = payload.error && typeof payload.error === "object" ? payload.error as JsonObject : {};
  const apiMessage = [payload.message, typeof payload.error === "string" ? payload.error : "", nestedError.message, nestedError.description].filter((value): value is string => typeof value === "string").join(" ");
  if (/\bno (people|groups?|services?|songs?|events?|transactions?|arrangements?|keys?)\b.*\b(found|match|criteria)\b/i.test(apiMessage)) return { status: "ok" };
  if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ? "Elvanto rejected the API key or does not allow this API read. Check the key and account permissions." : `Elvanto returned HTTP ${response.status} for ${endpoint}.`);
  if (payload.status !== "ok") throw new Error(`Elvanto did not confirm the ${endpoint} request. Check the key and account permissions.`);
  return payload;
}
function elvantoCollection(payload: JsonObject, key: string, singular: string) {
  const container = payload[key];
  if (!container || typeof container !== "object") return [] as JsonObject[];
  const items = (container as JsonObject)[singular];
  if (Array.isArray(items)) return items.filter((item): item is JsonObject => Boolean(item) && typeof item === "object");
  return items && typeof items === "object" ? [items as JsonObject] : [];
}
function elvantoPageMatchesTotal(page: number, pageSize: number, batchCount: number, total: number | null) {
  if (total === null) return true;
  const expectedCount = Math.max(0, Math.min(pageSize, total - (page - 1) * pageSize));
  return batchCount === expectedCount;
}
function elvantoGroupPeople(group: JsonObject) {
  const people = group.people;
  if (!people || typeof people !== "object") return [] as JsonObject[];
  const rows = (people as JsonObject).person;
  if (Array.isArray(rows)) return rows.filter((person): person is JsonObject => Boolean(person) && typeof person === "object");
  return rows && typeof rows === "object" ? [rows as JsonObject] : [];
}
async function fetchElvantoGroupInfo(apiKey: string, groupId: string) {
  const payload = await elvantoRequest(apiKey, "groups/getInfo", { id: groupId, fields: ["people"] });
  const value = payload.group;
  return Array.isArray(value) ? value[0] as JsonObject | undefined : value as JsonObject | undefined;
}
function objectRows(value: unknown): JsonObject[] {
  if (Array.isArray(value)) return value.filter((item): item is JsonObject => Boolean(item) && typeof item === "object");
  if (!value || typeof value !== "object") return [];
  const object = value as JsonObject;
  if (["id", "time_id", "service_time_id", "person_id", "position_id", "title", "name", "starts", "position_name", "person", "status"].some((key) => key in object)) return [object];
  return Object.values(object).filter((item): item is JsonObject => Boolean(item) && typeof item === "object");
}
function elvantoServiceTimes(service: JsonObject) {
  const value = service.service_times;
  if (!value || typeof value !== "object") return [] as JsonObject[];
  const rows = objectRows((value as JsonObject).service_time ?? value);
  return rows.map((time, index) => ({ ...time, id: time.id ?? time.time_id ?? time.service_time_id ?? String(index + 1) }));
}
function elvantoTime(value: unknown, fallbackDate?: string) {
  if (typeof value !== "string" || !value.trim()) return null;
  const match = value.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
  if (match) return { date: match[1], time: match[2] };
  const date = value.match(/^\d{4}-\d{2}-\d{2}$/)?.[0] ?? fallbackDate;
  const time = value.match(/(?:^|T| )(\d{2}:\d{2})(?::\d{2})?$/)?.[1];
  return date ? { date, time: time ?? "09:00" } : null;
}
function elvantoPlanForTime(service: JsonObject, timeId: string) {
  const plans = service.plans;
  if (!plans || typeof plans !== "object") return [] as JsonObject[];
  const planRows = objectRows((plans as JsonObject).plan ?? plans);
  const matching = planRows.find((plan) => String(plan.time_id ?? plan.service_time_id ?? plan.id ?? "") === timeId)
    ?? (plans as JsonObject)[timeId] as JsonObject | undefined;
  if (!matching || typeof matching !== "object") return [] as JsonObject[];
  return objectRows((matching as JsonObject).items ?? (matching as JsonObject).item ?? matching);
}
function elvantoDuration(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return Math.round(value);
  if (typeof value !== "string") return undefined;
  const parts = value.split(":").map(Number);
  if (!parts.length || parts.length > 3 || parts.some((part) => !Number.isFinite(part) || part < 0)) return undefined;
  const minutes = parts.length === 3 ? parts[0] * 60 + parts[1] + (parts[2] >= 30 ? 1 : 0) : parts.length === 2 ? parts[0] + (parts[1] >= 30 ? 1 : 0) : parts[0];
  return minutes > 0 ? minutes : undefined;
}
function elvantoPositionRole(value: unknown) {
  return String(value ?? "").trim().split(" — ")[0].trim().toLocaleLowerCase();
}
function elvantoPositionDelta(incoming: JsonObject[], existing: unknown) {
  const previous = objectRows(existing);
  let created = 0;
  let changed = 0;
  for (const position of incoming) {
    const match = previous.find((candidate) =>
      (position.contactId && candidate.contactId && position.contactId === candidate.contactId)
      || (elvantoPositionRole(position.name) && elvantoPositionRole(position.name) === elvantoPositionRole(candidate.name)),
    );
    if (!match) created += 1;
    else if (String(match.contactId ?? "") !== String(position.contactId ?? "")) changed += 1;
  }
  return { created, changed };
}
function mergeElvantoPositionResponses(incoming: JsonObject[], existing: unknown) {
  const previous = objectRows(existing);
  return incoming.map((position) => {
    const name = String(position.name ?? "").trim().toLocaleLowerCase();
    const role = elvantoPositionRole(position.name);
    const samePerson = previous.find((candidate) =>
      (position.contactId && candidate.contactId && position.contactId === candidate.contactId)
      || (name.includes(" — ") && name === String(candidate.name ?? "").trim().toLocaleLowerCase()),
    );
    const sameRole = previous.find((candidate) => role && role === elvantoPositionRole(candidate.name));
    return {
      ...position,
      ...(samePerson?.responseStatus ? { responseStatus: samePerson.responseStatus } : {}),
      ...(typeof sameRole?.canRespond === "boolean" ? { canRespond: sameRole.canRespond } : {}),
    };
  });
}
function mapElvantoServices(service: JsonObject, contacts: Map<string, string>) {
  const serviceId = idOf(service);
  if (!serviceId) return [] as Array<JsonObject & { sourceId: string }>;
  const times = elvantoServiceTimes(service);
  const occurrences: JsonObject[] = times.length ? times : [{ id: "default", starts: service.date ?? service.starts ?? service.start, ends: service.ends ?? service.end }];
  const volunteerPlans = objectRows((service.volunteers as JsonObject | undefined)?.plan ?? service.volunteers);
  const baseDate = firstText(service.date).slice(0, 10);
  return occurrences.flatMap((time) => {
    const timeId = String(time.id ?? time.time_id ?? "default");
    const start = elvantoTime(time.starts ?? time.start ?? time.date, baseDate);
    if (!start) return [];
    const end = elvantoTime(time.ends ?? time.end, start.date);
    const isAllDay = time.all_day === true || time.all_day === "yes" || time.all_day === "1";
    const plan = elvantoPlanForTime(service, timeId);
    const volunteerPlan = volunteerPlans.find((plan) => String(plan.time_id ?? plan.service_time_id ?? "") === timeId);
    const volunteerPositions = objectRows((volunteerPlan?.positions as JsonObject | undefined)?.position ?? volunteerPlan?.positions);
    const positions = volunteerPositions.flatMap((position) => {
      const role = firstText(position.position_name, position.name, position.title);
      if (!role) return [];
      const assigned = objectRows((position.volunteers as JsonObject | undefined)?.volunteer ?? position.volunteers);
      if (!assigned.length) return [{ name: role.slice(0, 80) }];
      return assigned.map((volunteer) => {
        const person = volunteer.person && typeof volunteer.person === "object" ? volunteer.person as JsonObject : {};
        const personId = person.id ?? volunteer.personId ?? volunteer.person_id ?? volunteer.memberId;
        const contactId = personId ? contacts.get(String(personId)) : undefined;
        const firstName = firstText(person.preferred_name, person.preferredName, person.firstname, person.first_name);
        const lastName = firstText(person.lastname, person.last_name);
        const personName = [firstName, lastName].filter(Boolean).join(" ");
        return { name: (contactId || !personName ? role : `${role} — ${personName}`).slice(0, 80), ...(contactId ? { contactId } : {}) };
      });
    });
    const timePlan = plan.flatMap((item) => {
      const song = item.song && typeof item.song === "object" ? item.song as JsonObject : {};
      const title = firstText(item.title, item.name, song.title, song.name);
      if (!title) return [];
      const durationMinutes = elvantoDuration(item.duration_minutes ?? item.duration);
      const notes = firstText(item.description, item.notes);
      return [{ title: title.slice(0, 140), ...(durationMinutes ? { durationMinutes } : {}), ...(notes ? { notes: plainDescription(notes).slice(0, 500) } : {}) }];
    });
    const serviceTitle = firstText(service.name, service.title) || "Elvanto service";
    const timeName = times.length > 1 ? firstText(time.name, time.title) : "";
    return [{
      sourceId: `${serviceId}:${timeId}`,
      title: `${serviceTitle}${timeName ? ` — ${timeName}` : ""}`.slice(0, 160),
      date: start.date, isAllDay, start: isAllDay ? "00:00" : start.time, end: isAllDay ? null : end?.date === start.date && end.time > start.time ? end.time : null,
      location: firstText(time.location?.name, time.location, service.location?.name, service.location, service.venue) || "Elvanto",
      room: firstText(time.room?.name, time.room, service.room?.name, service.room),
      description: plainDescription(firstText(service.description, service.notes)).slice(0, 2000), positions, timePlan,
    }];
  });
}
function elvantoServiceChanges(event: JsonObject, linked: {
  title: string; event_date: string; is_all_day: boolean; start_time: string | null; end_time: string | null;
  location: string | null; description: string | null; room: string | null; positions: JsonObject[]; time_plan: JsonObject[];
}) {
  const changedFields: string[] = [];
  const time = (value: unknown) => value == null ? null : String(value).slice(0, 5);
  if (linked.title !== event.title) changedFields.push("title");
  if (linked.event_date !== event.date) changedFields.push("date");
  if (linked.is_all_day !== Boolean(event.isAllDay)) changedFields.push("all-day status");
  if (time(linked.start_time) !== time(event.start)) changedFields.push("start time");
  if (time(linked.end_time) !== time(event.end)) changedFields.push("end time");
  if ((linked.location ?? "") !== String(event.location ?? "")) changedFields.push("location");
  if ((linked.description ?? "") !== String(event.description ?? "")) changedFields.push("description");
  if ((linked.room ?? "") !== String(event.room ?? "")) changedFields.push("room");
  const positions = mergeElvantoPositionResponses(objectRows(event.positions), linked.positions);
  if (JSON.stringify(canonicalJson(positions)) !== JSON.stringify(canonicalJson(objectRows(linked.positions)))) changedFields.push("volunteer assignments");
  if (JSON.stringify(canonicalJson(objectRows(event.timePlan))) !== JSON.stringify(canonicalJson(objectRows(linked.time_plan)))) changedFields.push("service plan");
  return changedFields;
}
function elvantoServiceSnapshot(event: JsonObject) {
  return {
    title: String(event.title ?? ""), date: String(event.date ?? ""), isAllDay: Boolean(event.isAllDay),
    start: event.start == null ? null : String(event.start).slice(0, 5), end: event.end == null ? null : String(event.end).slice(0, 5),
    location: String(event.location ?? ""), description: String(event.description ?? ""), room: String(event.room ?? ""),
    positions: canonicalJson(objectRows(event.positions)), timePlan: canonicalJson(objectRows(event.timePlan)),
  };
}
function elvantoServiceLocalSnapshot(linked: {
  title: string; event_date: string; is_all_day: boolean; start_time: string | null; end_time: string | null;
  location: string | null; description: string | null; room: string | null; positions: JsonObject[]; time_plan: JsonObject[];
}) {
  return {
    title: linked.title, date: linked.event_date, isAllDay: linked.is_all_day,
    start: linked.start_time?.slice(0, 5) ?? null, end: linked.end_time?.slice(0, 5) ?? null,
    location: linked.location ?? "", description: linked.description ?? "", room: linked.room ?? "",
    positions: canonicalJson(objectRows(linked.positions)), timePlan: canonicalJson(objectRows(linked.time_plan)),
  };
}
function elvantoServiceSnapshotChanges(snapshot: ReturnType<typeof elvantoServiceSnapshot>, linked: {
  title: string; event_date: string; is_all_day: boolean; start_time: string | null; end_time: string | null;
  location: string | null; description: string | null; room: string | null; positions: JsonObject[]; time_plan: JsonObject[];
}) {
  return elvantoServiceChanges({ title: snapshot.title, date: snapshot.date, isAllDay: snapshot.isAllDay, start: snapshot.start, end: snapshot.end, location: snapshot.location, description: snapshot.description, room: snapshot.room, positions: snapshot.positions, timePlan: snapshot.timePlan }, linked);
}
function elvantoServiceSnapshotAsLinked(snapshot: JsonObject) {
  return {
    title: String(snapshot.title ?? ""), event_date: String(snapshot.date ?? ""), is_all_day: Boolean(snapshot.isAllDay),
    start_time: snapshot.start == null ? null : String(snapshot.start), end_time: snapshot.end == null ? null : String(snapshot.end),
    location: String(snapshot.location ?? ""), description: String(snapshot.description ?? ""), room: String(snapshot.room ?? ""),
    positions: objectRows(snapshot.positions), time_plan: objectRows(snapshot.timePlan),
  };
}
function elvantoServiceSnapshotHash(snapshot: ReturnType<typeof elvantoServiceSnapshot>) {
  return JSON.stringify(canonicalJson(snapshot));
}
function elvantoCalendarSnapshot(event: NonNullable<ReturnType<typeof mapElvantoCalendarEvent>>) {
  return { title: event.title, date: event.date, isAllDay: event.isAllDay, start: event.start, end: event.end, location: event.location, description: event.description, room: event.room };
}
function elvantoCalendarLocalSnapshot(linked: { title: string; event_date: string; is_all_day: boolean; start_time: string | null; end_time: string | null; location: string | null; description: string | null; room: string | null }) {
  return { title: linked.title, date: linked.event_date, isAllDay: linked.is_all_day, start: linked.is_all_day ? "00:00" : linked.start_time?.slice(0, 5) ?? "", end: linked.end_time?.slice(0, 5) ?? null, location: linked.location ?? "", description: linked.description ?? "", room: linked.room ?? "" };
}
function elvantoCalendarSnapshotAsLinked(snapshot: JsonObject) {
  return { title: String(snapshot.title ?? ""), event_date: String(snapshot.date ?? ""), is_all_day: Boolean(snapshot.isAllDay), start_time: snapshot.start == null ? null : String(snapshot.start), end_time: snapshot.end == null ? null : String(snapshot.end), location: String(snapshot.location ?? ""), description: String(snapshot.description ?? ""), room: String(snapshot.room ?? "") };
}
function elvantoCalendarSnapshotChanges(snapshot: ReturnType<typeof elvantoCalendarSnapshot>, linked: Parameters<typeof elvantoCalendarEventChanges>[1]) {
  return elvantoCalendarEventChanges({ sourceId: "", ...snapshot }, linked);
}
function elvantoCalendarSnapshotHash(snapshot: ReturnType<typeof elvantoCalendarSnapshot>) {
  return JSON.stringify(canonicalJson(snapshot));
}
function elvantoGroupSnapshot(name: string, description: string, members: Record<string, string>): JsonObject {
  return canonicalJson({ name, description, members }) as JsonObject;
}
function elvantoGroupSnapshotHash(snapshot: JsonObject) {
  return createHash("sha256").update(JSON.stringify(canonicalJson(snapshot))).digest("hex");
}
function elvantoGroupSnapshotChanges(baseline: JsonObject, snapshot: JsonObject) {
  const changed: string[] = [];
  if (String(baseline.name ?? "") !== String(snapshot.name ?? "")) changed.push("name");
  if (String(baseline.description ?? "") !== String(snapshot.description ?? "")) changed.push("description");
  if (JSON.stringify(canonicalJson(baseline.members ?? {})) !== JSON.stringify(canonicalJson(snapshot.members ?? {}))) changed.push("members");
  return changed;
}
function mapElvantoCalendarEvent(event: JsonObject) {
  const id = idOf(event);
  const start = elvantoTime(event.start_date ?? event.startDate ?? event.starts);
  if (!id || !start) return null;
  const end = elvantoTime(event.end_date ?? event.endDate ?? event.ends, start.date);
  const allDay = event.all_day === 1 || event.all_day === "1" || event.all_day === true;
  const locations = objectRows((event.locations as JsonObject | undefined)?.location ?? event.locations).map((location) => firstText(location.name)).filter(Boolean);
  return {
    sourceId: `calendar:${id}`,
    title: firstText(event.name, event.title).slice(0, 160),
    date: start.date,
    isAllDay: allDay,
    start: allDay ? "00:00" : start.time,
    end: !allDay && end?.date === start.date && end.time > start.time ? end.time : null,
    location: firstText(event.where, locations.join(", ")) || "Elvanto calendar",
    room: "",
    description: plainDescription(event.description).slice(0, 2000),
  };
}
function elvantoCalendarEventChanges(event: ReturnType<typeof mapElvantoCalendarEvent>, linked: {
  title: string; event_date: string; is_all_day: boolean; start_time: string | null; end_time: string | null;
  location: string | null; description: string | null; room: string | null;
}) {
  if (!event) return [];
  const changedFields: string[] = [];
  const time = (value: unknown) => value == null ? null : String(value).slice(0, 5);
  if (linked.title !== event.title) changedFields.push("title");
  if (linked.event_date !== event.date) changedFields.push("date");
  if (linked.is_all_day !== event.isAllDay) changedFields.push("all-day status");
  if (time(linked.start_time) !== time(event.start)) changedFields.push("start time");
  if (time(linked.end_time) !== time(event.end)) changedFields.push("end time");
  if ((linked.location ?? "") !== event.location) changedFields.push("location");
  if ((linked.description ?? "") !== event.description) changedFields.push("description");
  if ((linked.room ?? "") !== event.room) changedFields.push("room");
  return changedFields;
}
function localEventTimeToUtc(date: string, time: string, timeZone: string) {
  const match = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const clock = time.match(/^(\d{2}):(\d{2})$/);
  if (!match || !clock || Number(clock[1]) > 23 || Number(clock[2]) > 59) throw new Error("An event has an invalid local date or time.");
  const target = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(clock[1]), Number(clock[2]));
  const formatter = new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const partsAt = (instant: number) => {
    const parts = formatter.formatToParts(new Date(instant));
    const value = (type: string) => Number(parts.find((part) => part.type === type)?.value);
    return { year: value("year"), month: value("month"), day: value("day"), hour: value("hour"), minute: value("minute") };
  };
  let candidate = target;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = partsAt(candidate);
    const represented = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
    const correction = target - represented;
    if (!correction) break;
    candidate += correction;
  }
  const resolved = partsAt(candidate);
  if (resolved.year !== Number(match[1]) || resolved.month !== Number(match[2]) || resolved.day !== Number(match[3]) || resolved.hour !== Number(clock[1]) || resolved.minute !== Number(clock[2])) {
    throw new Error(`The local event time ${date} ${time} does not exist in ${timeZone} because of a daylight-saving change.`);
  }
  const earlier = partsAt(candidate - 60 * 60 * 1000);
  if (earlier.year === resolved.year && earlier.month === resolved.month && earlier.day === resolved.day && earlier.hour === resolved.hour && earlier.minute === resolved.minute) {
    throw new Error(`The local event time ${date} ${time} occurs twice in ${timeZone} because of a daylight-saving change.`);
  }
  return new Date(candidate).toISOString().slice(0, 19).replace("T", " ");
}
function calendarEventFingerprint(event: JsonObject) {
  return createHash("sha256").update(JSON.stringify({ id: idOf(event), name: firstText(event.name, event.title), start: event.start_date ?? event.startDate ?? event.starts ?? event.start, end: event.end_date ?? event.endDate ?? event.ends ?? event.end, allDay: event.all_day ?? event.allDay, calendarId: event.calendar_id ?? event.calendar?.id, organizer: event.organizer?.id ?? event.organizer, where: event.where, description: event.description, status: event.status })).digest("hex");
}
function elvantoEventDateInTimeZone(event: JsonObject, timeZone: string) {
  const start = elvantoTime(event.start_date ?? event.startDate ?? event.starts);
  if (!start) return "";
  if (event.all_day === true || event.all_day === "yes" || event.all_day === "1" || event.allDay === true) return start.date;
  const formatter = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const parts = formatter.formatToParts(new Date(`${start.date}T${start.time}:00Z`));
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}
function shiftDate(date: string, days: number) {
  const shifted = new Date(`${date}T00:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
}
function flattenElvantoFlowSteps(value: unknown, parentStepId: string | null = null): JsonObject[] {
  return objectRows(value).flatMap((step) => {
    const id = idOf(step);
    const descendants = flattenElvantoFlowSteps(step.steps, id || parentStepId);
    return [{ ...step, parent_step_id: parentStepId }, ...descendants];
  });
}
async function fetchElvantoPeopleFlows(apiKey: string, flowOffset = 0, flowLimit = 500) {
  const flowPayload = await elvantoRequest(apiKey, "peopleFlows/getAll");
  const flowContainer = flowPayload.people_flows as JsonObject | undefined;
  const flows = elvantoCollection(flowPayload, "people_flows", "people_flow");
  const reportedFlows = Number(flowContainer?.total);
  if (Number.isFinite(reportedFlows) && reportedFlows > flows.length) throw new Error("Elvanto returned an incomplete People Flows list.");
  if (flows.length > 500) throw new Error("People Flows import is limited to 500 flows per preview.");
  const results: Array<{ sourceId: string; name: string; definition: JsonObject; members: JsonObject[] }> = [];
  let stepCount = 0;
  let memberCount = 0;
  for (const flow of flows.slice(flowOffset, flowOffset + flowLimit)) {
    const sourceId = idOf(flow);
    const name = firstText(flow.name).slice(0, 160);
    if (!sourceId || !name) throw new Error("Elvanto returned a People Flow without a stable ID or name.");
    const stepPayload = await elvantoRequest(apiKey, "peopleFlows/steps/getAll", { flow_id: sourceId });
    const rootSteps = elvantoCollection(stepPayload, "people_flow_steps", "people_flow_step");
    const steps = flattenElvantoFlowSteps(rootSteps);
    stepCount += steps.length;
    if (stepCount > 2000) throw new Error("People Flows import is limited to 2,000 steps per run.");
    const members: JsonObject[] = [];
    for (const step of steps) {
      const stepId = idOf(step);
      if (!stepId) continue;
      const memberPayload = await elvantoRequest(apiKey, "peopleFlows/steps/people", { step_id: stepId });
      const rows = elvantoCollection(memberPayload, "people_flow_step_members", "people_flow_step_member");
      memberCount += rows.length;
      if (memberCount > 20000) throw new Error("People Flows import is limited to 20,000 step assignments per run.");
      for (const member of rows) {
        const personId = idOf(member);
        const memberId = firstText(member.flow_step_member_id, `${stepId}:${personId}`);
        if (!personId) continue;
        members.push({
          flowId: sourceId,
          stepId,
          stepName: firstText(step.name).slice(0, 160),
          personId,
          membershipId: memberId,
          status: firstText(member.status).slice(0, 40),
          assignedAdminId: firstText(member.assigned_admin_id),
          dueDate: firstText(member.due_date),
          completedDate: firstText(member.completed_date),
          completedBy: firstText(member.completed_member),
          dateAdded: firstText(member.date_added),
        });
      }
    }
    results.push({
      sourceId,
      name,
      definition: {
        status: firstText(flow.status),
        access: firstText(flow.access),
        admins: (Array.isArray(flow.admins) ? flow.admins : objectRows(flow.admins)).map((item) => typeof item === "string" ? item : idOf(item)).filter(Boolean),
        locations: Array.isArray(flow.locations) ? flow.locations : objectRows(flow.locations),
        demographics: Array.isArray(flow.demographics) ? flow.demographics : objectRows(flow.demographics),
        steps: steps.map((step) => ({
          id: idOf(step),
          parentStepId: firstText(step.parent_step_id) || null,
          priority: firstText(step.priority),
          name: firstText(step.name).slice(0, 160),
          status: firstText(step.status),
          description: firstText(step.description).slice(0, 2000),
          instructions: firstText(step.instructions).slice(0, 4000),
          entryPoint: firstText(step.entry_point),
          notifications: firstText(step.notifications),
          due: step.step_due && typeof step.step_due === "object" ? step.step_due : {},
          admins: objectRows(step.admins).map((item) => ({ id: idOf(item) || firstText(item), role: firstText(item.role) })),
        })),
      },
      members,
    });
  }
  return { flows: results, stepCount, memberCount, flowIds: flows.map(idOf), reportedFlows: Number.isFinite(reportedFlows) ? reportedFlows : flows.length };
}
function compareStableText(left: string, right: string) {
  return left < right ? -1 : left > right ? 1 : 0;
}
function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([left], [right]) => compareStableText(left, right));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
function elvantoPeopleFlowFingerprint(flow: { sourceId: string; name: string; definition: JsonObject; members: JsonObject[] }) {
  const definition = { ...flow.definition };
  if (Array.isArray(definition.steps)) {
    definition.steps = [...definition.steps].sort((left, right) => compareStableText(idOf(left as JsonObject), idOf(right as JsonObject)));
  }
  const members = [...flow.members].sort((left, right) => {
    const key = (member: JsonObject) => `${firstText(member.stepId)}\u0000${firstText(member.personId)}\u0000${firstText(member.membershipId)}`;
    return compareStableText(key(left), key(right));
  });
  return createHash("sha256").update(stableJson({ sourceId: flow.sourceId, name: flow.name, definition, members })).digest("hex");
}
async function fetchElvantoPagedRows(apiKey: string, endpoint: string, container: string, singular: string, parameters: JsonObject = {}) {
  const rows: JsonObject[] = [];
  let reportedTotal: number | null = null;
  let complete = false;
  for (let page = 1; page <= 200; page += 1) {
    const payload = await elvantoRequest(apiKey, endpoint, { ...parameters, page, page_size: 1000 });
    const batch = elvantoCollection(payload, container, singular);
    rows.push(...batch);
    const reported = Number((payload[container] as JsonObject | undefined)?.total);
    if (Number.isFinite(reported) && reported >= 0) reportedTotal = reported;
    if (!elvantoPageMatchesTotal(page, 1000, batch.length, reportedTotal)) break;
    if (reportedTotal !== null) {
      if (rows.length >= reportedTotal) { complete = true; break; }
      if (!batch.length) break;
    } else if (batch.length < 1000) { complete = true; break; }
  }
  return { rows, reportedTotal, complete };
}
type ElvantoCustomField = { id: string; name: string; type: string; values?: unknown };
const elvantoPeopleFields = ["gender", "birthday", "anniversary", "school_grade", "marital_status", "development_child", "special_needs_child", "mailing_address", "mailing_address2", "mailing_city", "mailing_state", "mailing_postcode", "mailing_country", "home_address", "home_address2", "home_city", "home_state", "home_postcode", "home_country", "access_permissions", "departments", "demographics", "service_types", "locations", "family", "reports_to"];
function sanitizeElvantoPeopleValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => sanitizeElvantoPeopleValue(item));
  if (!value || typeof value !== "object") return value;
  const excludedKey = /(security.?code|check.?in.?code|receipt.?name|giving.?number|password|passphrase|api.?key|access.?key|private.?key|authorization|token|secret)/i;
  return Object.fromEntries(Object.entries(value as JsonObject)
    .filter(([key]) => !excludedKey.test(key))
    .map(([key, item]) => [key, sanitizeElvantoPeopleValue(item)]));
}
async function fetchElvantoPeopleCustomFields(apiKey: string) {
  const result = await fetchElvantoPagedRows(apiKey, "people/customFields/getAll", "custom_fields", "custom_field");
  const excludedName = /(security[\s_-]*code|check[\s_-]*in[\s_-]*code|receipt|giving|donation|financial|bank|\biban\b)/i;
  const fields: ElvantoCustomField[] = result.rows.map((field) => ({
    id: idOf(field),
    name: firstText(field.name),
    type: firstText(field.type),
    ...(field.values !== undefined ? { values: sanitizeElvantoPeopleValue(field.values) } : {}),
  })).filter((field) => field.id && field.name && !excludedName.test(field.name)).sort((left, right) => left.id.localeCompare(right.id));
  return { fields, complete: result.complete };
}
function mapElvantoPeopleProfile(person: JsonObject, customFields: ElvantoCustomField[]): JsonObject {
  const profile: JsonObject = {};
  const textFields: Record<string, string[]> = {
    preferredName: ["preferred_name", "preferredName"], middleName: ["middle_name", "middleName"],
    categoryId: ["category_id", "categoryId"], accountStatus: ["status"], username: ["username"], lastLogin: ["last_login"],
    country: ["country"], timezone: ["timezone"], familyId: ["family_id", "familyId"],
    familyRelationship: ["family_relationship", "familyRelationship"],
    birthday: ["birthday"], anniversary: ["anniversary"], gender: ["gender"], schoolGrade: ["school_grade"],
    maritalStatus: ["marital_status"],
  };
  for (const [key, sources] of Object.entries(textFields)) {
    const value = firstText(...sources.map((source) => person[source]));
    if (value) profile[key] = value;
  }
  for (const [key, source] of [["archived", "archived"], ["contact", "contact"], ["volunteer", "volunteer"], ["admin", "admin"]] as const) {
    if (person[source] !== undefined && person[source] !== null) profile[key] = person[source] === true || person[source] === 1 || person[source] === "1";
  }
  for (const [key, source] of [["developmentChild", "development_child"], ["specialNeedsChild", "special_needs_child"]] as const) {
    const value = firstText(person[source]);
    if (value) profile[key] = value;
  }
  for (const key of ["demographics", "service_types", "locations", "mailing_address", "mailing_address2", "mailing_city", "mailing_state", "mailing_postcode", "mailing_country", "home_address", "home_address2", "home_city", "home_state", "home_postcode", "home_country", "access_permissions", "departments", "family", "reports_to"] as const) {
    if (person[key] !== undefined && person[key] !== null) profile[key === "service_types" ? "serviceTypes" : key] = sanitizeElvantoPeopleValue(person[key]);
  }
  const custom = customFields.flatMap((field) => {
    const value = person[`custom_${field.id}`];
    return value === undefined || value === null || value === "" ? [] : [{ id: field.id, name: field.name, type: field.type, ...(field.values !== undefined ? { values: field.values } : {}), value: sanitizeElvantoPeopleValue(value) }];
  });
  if (custom.length) profile.customFields = custom;
  profile.sourceFields = sanitizeElvantoPeopleValue(person);
  return profile;
}
async function fetchElvantoFinancialTransactions(apiKey: string, startDate: string, endDate: string, firstPage = 1, pageLimit = 200) {
  const transactions: JsonObject[] = [];
  let reportedTotal: number | null = null;
  let complete = false;
  let pagesFetched = 0;
  for (let page = firstPage; page < firstPage + pageLimit; page += 1) {
    const payload = await elvantoRequest(apiKey, "financial/transactions/getAll", { start: startDate, end: endDate, page, page_size: 1000 });
    const batch = elvantoCollection(payload, "transactions", "transaction");
    transactions.push(...batch); pagesFetched += 1;
    const reported = Number((payload.transactions as JsonObject | undefined)?.total);
    if (Number.isFinite(reported) && reported >= 0) reportedTotal = reported;
    if (!elvantoPageMatchesTotal(page, 1000, batch.length, reportedTotal)) break;
    if (reportedTotal !== null) {
      if (page * 1000 >= reportedTotal) { complete = true; break; }
    } else if (batch.length < 1000) { complete = true; break; }
  }
  if (firstPage === 1 && transactions.length > 200000) throw new Error("Elvanto returned more than 200,000 financial transactions in this date range.");
  const ids = transactions.map(idOf);
  return { transactions, ids, reportedTotal, complete, pagesFetched };
}
function validElvantoFinancialTransaction(transaction: JsonObject, startDate: string, endDate: string) {
  const date = firstText(transaction.transaction_date);
  const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00.000Z`) : null;
  const amount = transaction.transaction_total;
  const numericAmount = typeof amount === "number" ? amount : typeof amount === "string" && amount.trim() ? Number(amount) : Number.NaN;
  return Boolean(idOf(transaction))
    && Boolean(parsedDate && Number.isFinite(parsedDate.getTime()) && parsedDate.toISOString().slice(0, 10) === date)
    && date >= startDate && date <= endDate
    && Number.isFinite(numericAmount);
}
function hashElvantoSong(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
function elvantoSongArrangementRows(value: unknown): JsonObject[] {
  return Array.isArray(value) ? value.filter((item): item is JsonObject => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];
}
async function fetchElvantoSongForExport(apiKey: string, sourceId: string) {
  const info = await elvantoRequest(apiKey, "songs/getInfo", { id: sourceId, files: false });
  const rawSongValue = info.song;
  const song = Array.isArray(rawSongValue) ? rawSongValue[0] as JsonObject | undefined : rawSongValue as JsonObject | undefined;
  if (!song || idOf(song) !== sourceId) throw new Error("The linked Elvanto song is no longer available. Review a new preview.");
  const arrangements = await fetchElvantoPagedRows(apiKey, "songs/arrangements/getAll", "arrangements", "arrangement", { song_id: sourceId, files: false });
  if (!arrangements.complete) throw new Error("Elvanto returned an incomplete arrangements list. No song export was written.");
  const snapshot = { id: sourceId, title: firstText(song.title), arrangements: arrangements.rows.map((item) => [idOf(item), firstText(item.name), firstText(item.key_male), firstText(item.key_female), firstText(item.date_modified)]) };
  return { song, arrangements: arrangements.rows, hash: hashElvantoSong(snapshot) };
}
function elvantoLocalSongExportHash(song: { id: string; title: string; arrangements: Array<{ id: string; name: string; key: string }> }) {
  return hashElvantoSong([song.id, song.title, song.arrangements.map((arrangement) => [arrangement.id, arrangement.name, arrangement.key])]);
}
async function elvantoLocalSongsForExport(pool: Pool, departmentId: string, songIds?: string[]) {
  const result = await pool!.query<{ id: string; title: string; authors: string; default_key: string; notes: string; arrangements: Array<{ id: string; name: string; key: string }> }>(
    `SELECT song.id,song.title,song.authors,song.default_key,song.notes,
            COALESCE(jsonb_agg(jsonb_build_object('id',arrangement.id,'name',arrangement.name,'key',arrangement.musical_key)
              ORDER BY lower(arrangement.name),arrangement.id) FILTER (WHERE arrangement.id IS NOT NULL AND arrangement.active=TRUE),'[]'::jsonb) AS arrangements
       FROM worship_songs song
       LEFT JOIN worship_song_arrangements arrangement ON arrangement.song_id=song.id
      WHERE song.department_id=$1 AND song.active=TRUE AND ($2::uuid[] IS NULL OR song.id=ANY($2::uuid[]))
      GROUP BY song.id ORDER BY lower(song.title),song.id`,
    [departmentId, songIds ?? null],
  );
  return result.rows;
}

async function fetchElvantoSongs(apiKey: string, songOffset = 0, songLimit = 5, includeDetails = true) {
  const songPage = await fetchElvantoPagedRows(apiKey, "songs/getAll", "songs", "song", { files: false });
  if (songPage.rows.length > 200000) throw new Error("Elvanto returned more than 200,000 songs.");
  if (songPage.reportedTotal !== null && songPage.reportedTotal > songPage.rows.length) throw new Error("Elvanto returned an incomplete Songs list.");
  const songIds = songPage.rows.map(idOf);
  if (songIds.some((id) => !id)) throw new Error("Elvanto returned a song without a stable ID.");
  const summaries = songPage.rows.map((rawSong) => {
    const sourceId = idOf(rawSong);
    const title = firstText(rawSong.title).slice(0, 200);
    if (!title) throw new Error("Elvanto returned a song without a title.");
    return {
      sourceId,
      title,
      song: {
        status: rawSong.status,
        dateAdded: firstText(rawSong.date_added),
        dateModified: firstText(rawSong.date_modified),
        permalink: firstText(rawSong.permalink),
        number: firstText(rawSong.number),
        artist: firstText(rawSong.artist),
        album: firstText(rawSong.album),
        notes: firstText(rawSong.notes).slice(0, 4000),
        categories: Array.isArray(rawSong.categories) ? rawSong.categories : objectRows((rawSong.categories as JsonObject | undefined)?.category ?? rawSong.categories),
        locations: Array.isArray(rawSong.locations) ? rawSong.locations : objectRows((rawSong.locations as JsonObject | undefined)?.location ?? rawSong.locations),
      },
    };
  });
  const fingerprintRows = [...summaries].sort((left, right) => compareStableText(left.sourceId, right.sourceId)).map(({ sourceId, title, song }) => [sourceId, title, song]);
  const fingerprint = createHash("sha256").update(stableJson(fingerprintRows)).digest("hex");
  const songs: Array<{ sourceId: string; title: string; song: JsonObject; arrangements: JsonObject[] }> = [];
  let arrangementCount = 0;
  let keyCount = 0;
  for (const summary of summaries.slice(songOffset, songOffset + songLimit)) {
    const { sourceId, title } = summary;
    const arrangements: JsonObject[] = [];
    if (includeDetails) {
      const arrangementPage = await fetchElvantoPagedRows(apiKey, "songs/arrangements/getAll", "arrangements", "arrangement", { song_id: sourceId, files: false });
      if (!arrangementPage.complete) throw new Error(`Arrangements for “${title}” exceed the supported page limit.`);
      for (const arrangement of arrangementPage.rows) {
        const arrangementId = idOf(arrangement);
        if (!arrangementId) continue;
        const keysPage = await fetchElvantoPagedRows(apiKey, "songs/keys/getAll", "keys", "key", { arrangement_id: arrangementId, files: false });
        if (!keysPage.complete) throw new Error(`Keys for “${title}” exceed the supported page limit.`);
        arrangements.push({ ...arrangement, keys: keysPage.rows });
        keyCount += keysPage.rows.length;
      }
      arrangementCount += arrangements.length;
    }
    songs.push({
      sourceId,
      title,
      song: summary.song,
      arrangements,
    });
  }
  return { songs, songIds, fingerprint, songCount: songPage.rows.length, reportedSongs: songPage.reportedTotal ?? songPage.rows.length, complete: songPage.complete, arrangementCount, keyCount };
}
async function checkElvantoArea(apiKey: string, area: ElvantoArea): Promise<{ area: ElvantoArea; accessible: boolean; recordCount?: number; detail?: string }> {
  const today = new Date().toISOString().slice(0, 10);
  const recentStart = new Date(Date.now() - 5 * 365 * 86400000).toISOString().slice(0, 10);
  let payload: JsonObject;
  let collection: string;
  let singular: string;
  switch (area) {
    case "people": payload = await elvantoRequest(apiKey, "people/getAll", { page: 1, page_size: 1 }); collection = "people"; singular = "person"; break;
    case "peopleFlows": payload = await elvantoRequest(apiKey, "peopleFlows/getAll"); collection = "people_flows"; singular = "people_flow"; break;
    case "groups": payload = await elvantoRequest(apiKey, "groups/getAll", { page: 1, page_size: 1, fields: ["people"] }); collection = "groups"; singular = "group"; break;
    case "services": payload = await elvantoRequest(apiKey, "services/getAll", { page: 1, page_size: 1, all: "yes", fields: ["series_name", "service_times", "plans", "volunteers", "songs", "notes"] }); collection = "services"; singular = "service"; break;
    case "songs": {
      payload = await elvantoRequest(apiKey, "songs/getAll", { page: 1, page_size: 1 });
      collection = "songs"; singular = "song";
      const songs = elvantoCollection(payload, collection, singular);
      if (songs[0]?.id) {
        await elvantoRequest(apiKey, "songs/arrangements/getAll", { page: 1, page_size: 1, song_id: String(songs[0].id) });
        return { area, accessible: true, recordCount: Number((payload.songs as JsonObject | undefined)?.total ?? 0), detail: "Song and arrangement reads are available." };
      }
      return { area, accessible: true, recordCount: Number((payload.songs as JsonObject | undefined)?.total ?? 0), detail: "Song access is available; no song was returned to check arrangements." };
    }
    case "calendar": payload = await elvantoRequest(apiKey, "calendar/events/getAll", { page: 1, page_size: 1, start: recentStart, end: today }); collection = "events"; singular = "event"; break;
    case "financial": payload = await elvantoRequest(apiKey, "financial/transactions/getAll", { page: 1, page_size: 1, start: recentStart, end: today }); collection = "transactions"; singular = "transaction"; break;
  }
  const container = payload[collection] as JsonObject | undefined;
  const total = Number(container?.total ?? container?.on_this_page ?? elvantoCollection(payload, collection, singular).length);
  return { area, accessible: true, recordCount: Number.isFinite(total) ? total : 0 };
}
class ChurchToolsReadError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
function fetchChurchTools(base: string, token: string, path: string, signal: AbortSignal) {
  return fetch(base.replace(/\/+$/, "") + "/api/" + path.replace(/^\/+/, ""), {
    headers: { Authorization: "Login " + token, Accept: "application/json" },
    signal, redirect: "error",
  });
}
async function get(base: string, token: string, path: string, signal = AbortSignal.timeout(20_000)): Promise<JsonObject> {
  const response = await fetchChurchTools(base, token, path, signal);
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw new ChurchToolsReadError(response.status, "ChurchTools rejected the token or does not grant read access to " + path.split("?")[0] + ".");
    throw new ChurchToolsReadError(response.status, "ChurchTools returned HTTP " + response.status + " for " + path.split("?")[0] + ".");
  }
  return await response.json() as JsonObject;
}
async function groupVisibilityStatuses(instanceUrl: string, token: string) {
  const payload = await get(instanceUrl, token, "person/masterdata").catch(() => null);
  return readChurchToolsGroupStatuses(payload);
}

function uniqueGroupVisibilityRows(groups: readonly JsonObject[], statuses: Awaited<ReturnType<typeof groupVisibilityStatuses>>) {
  const observations = groups.map(group => readChurchToolsGroupVisibility(group, statuses));
  const sourceIds = new Set<string>();
  const guids = new Set<string>();
  const duplicateIds = new Set<string>();
  const duplicateGuids = new Set<string>();
  for (const observation of observations) {
    if (!observation) continue;
    if (sourceIds.has(observation.sourceId)) duplicateIds.add(observation.sourceId);
    if (guids.has(observation.guid)) duplicateGuids.add(observation.guid);
    sourceIds.add(observation.sourceId);
    guids.add(observation.guid);
  }
  return observations.map(observation => observation && !duplicateIds.has(observation.sourceId) && !duplicateGuids.has(observation.guid) ? observation : null);
}

async function groupVisibilityObservation(instanceUrl: string, observation: ReturnType<typeof readChurchToolsGroupVisibility>, statuses: Awaited<ReturnType<typeof groupVisibilityStatuses>>) {
  if (observation?.visibility === "public" && observation.lifecycle === "active") {
    observation.publicProjection = await readChurchToolsGroupPublicProjection(instanceUrl, observation.sourceId, statuses);
  }
  return observation;
}

async function listChurchToolsFinancePeriods(base: string, token: string) {
  const [periods, clients] = await Promise.all([get(base, token, "finance/accountingperiods"), get(base, token, "finance/clients")]);
  return readChurchToolsFinancePeriods(periods, clients);
}
async function readFinanceMappingSource(config: Settings, periodId: string) {
  const token = decrypt(config.encrypted_login_token);
  const periods = await listChurchToolsFinancePeriods(config.instance_url, token);
  const period = periods.find((item) => item.periodId === periodId);
  if (!period) return null;
  const query = new URLSearchParams({ accounting_period_id: periodId });
  const [accounts, costCenters, groups, classes, types] = await Promise.all([
    get(config.instance_url, token, `finance/accounts?${query}&calculate_balance=false`),
    get(config.instance_url, token, `finance/costcenters?${query}`),
    get(config.instance_url, token, "finance/accountgroups"),
    get(config.instance_url, token, "finance/accountclasses"),
    get(config.instance_url, token, "finance/accounttypes"),
  ]);
  return { period, chart: { accounts, costCenters, groups, classes, types } };
}

async function reviewFinanceMapping(db: Pick<Pool, "query">, departmentId: string, instanceUrl: string, source: NonNullable<Awaited<ReturnType<typeof readFinanceMappingSource>>>, lockRows = false) {
  const financeTables = await db.query<{ installed: boolean; can_apply: boolean }>(`SELECT to_regclass('public.finance_accounts') IS NOT NULL
    AND to_regclass('public.finance_cost_centers') IS NOT NULL AS installed,to_regclass('public.finance_audit') IS NOT NULL
    AND EXISTS(SELECT 1 FROM departments d JOIN installation_modules m ON m.installation_id=d.installation_id
              WHERE d.id=$1 AND m.module_id='finance' AND m.enabled) AS can_apply`, [departmentId]);
  type Chart = NonNullable<Parameters<typeof buildChurchToolsFinanceMapping>[2]>;
  let local: Chart | null = null;
  if (financeTables.rows[0]?.installed) {
    const [accounts, costCenters] = await Promise.all([
      db.query<Chart["accounts"][number]>(`SELECT id,code,name,active,account_type AS "accountType"
        FROM finance_accounts WHERE department_id=$1${lockRows ? " FOR SHARE" : ""}`, [departmentId]),
      db.query<Chart["costCenters"][number]>("SELECT id,code,name,active FROM finance_cost_centers WHERE department_id=$1", [departmentId]),
    ]);
    local = { accounts: accounts.rows, costCenters: costCenters.rows };
  }
  const mapping = buildChurchToolsFinanceMapping(source.period.periodId, source.chart, local);
  const review = { formatVersion: 1, sourceInstance: instanceUrl, period: source.period, targetFinanceAvailable: local !== null,
    canApply: local !== null && financeTables.rows[0]?.can_apply === true, ...mapping };
  return { ...review, reviewHash: financeMappingHash(review) };
}

type JournalScope = { periodId: string; startDate: string; endDate: string; sourceCurrency: string };
function journalScopeError({ startDate, endDate, sourceCurrency }: JournalScope) {
  if (!financeDay(startDate) || !financeDay(endDate) || startDate > endDate) return "Choose a valid finance preview date range.";
  if (!isTwoDecimalFinanceCurrency(sourceCurrency)) return "Confirm a valid source currency that uses two decimal places.";
  return null;
}
async function readReviewedJournalSource(config: Settings, scope: JournalScope) {
  const { periodId } = scope;
  const source = await readFinanceMappingSource(config, periodId);
  if (!source) return null;
  const token = decrypt(config.encrypted_login_token);
  const accounts = readChurchToolsFinanceCodes(source.chart.accounts, periodId, "account");
  const costCenters = readChurchToolsFinanceCodes(source.chart.costCenters, periodId, "cost center");
  const rows = await readScopedJournalRows(config.instance_url, token, scope, source.period, accounts, costCenters);
  return { source, rows };
}

async function readScopedJournalRows(instanceUrl: string, token: string, { periodId, startDate, endDate }: JournalScope,
  period: { startDate: string; endDate: string }, accounts: ReadonlyMap<string, string>, costCenters: ReadonlyMap<string, string>,
) {
  if (startDate < period.startDate || endDate > period.endDate) throw new Error("The preview dates must stay within the selected ChurchTools accounting period.");
  const rows: ReturnType<typeof selectChurchToolsJournalRow>[] = [];
  await readChurchToolsFinanceJournal((page, limit) => {
    const query = new URLSearchParams({ accounting_period_id: periodId, start_date: startDate, end_date: endDate,
      order_by: "date", order_direction: "ASC", page: String(page), limit: String(limit) });
    return get(instanceUrl, token, `finance/transactions?${query}`);
  }, accounts, costCenters, startDate, endDate, { maxPages: 5, inspectRow: (row) => rows.push(selectChurchToolsJournalRow(row)) });
  return rows;
}

async function evaluateReviewedJournal(db: Pick<Pool, "query">, departmentId: string, instanceUrl: string, scope: JournalScope,
  { source, rows }: NonNullable<Awaited<ReturnType<typeof readReviewedJournalSource>>>, lockRows = false,
  reviewedMapping?: Awaited<ReturnType<typeof reviewFinanceMapping>>) {
  const mapping = reviewedMapping ?? await reviewFinanceMapping(db, departmentId, instanceUrl, source, lockRows);
  const ledgerTables = await db.query<{ installed: boolean }>(`SELECT to_regclass('public.finance_settings') IS NOT NULL
    AND to_regclass('public.finance_accounting_years') IS NOT NULL AND to_regclass('public.finance_transactions') IS NOT NULL
    AND to_regclass('public.finance_transaction_lines') IS NOT NULL AS installed`);
  const targetAvailable = mapping.canApply && ledgerTables.rows[0]?.installed === true;
  type Inputs = Parameters<typeof buildChurchToolsFinanceJournalDryRun>[1];
  let localPeriod: Inputs["localPeriod"] = null;
  let targetCurrency: string | null = null;
  let links: Inputs["links"] = [];
  const existingDocumentNumbers = new Set<string>();
  const existingSourceIds = new Set<string>();
  if (targetAvailable) {
    const [periods, currency, crosswalk, imported] = await Promise.all([
      db.query<NonNullable<Inputs["localPeriod"]>>(`SELECT accounting_year AS year,start_date::text AS "startDate",end_date::text AS "endDate",status
        FROM finance_accounting_years WHERE department_id=$1 AND start_date<=$3::date AND end_date>=$2::date${lockRows ? " FOR SHARE" : ""}`, [departmentId, source.period.startDate, source.period.endDate]),
      db.query<{ currency: string }>("SELECT currency_code AS currency FROM finance_settings WHERE department_id=$1", [departmentId]),
      db.query<Inputs["links"][number]>(`SELECT kind,source_id,target_id FROM churchtools_migration_finance_links
        WHERE department_id=$1 AND instance_url=$2 AND period_id=$3`, [departmentId, instanceUrl, scope.periodId]),
      db.query<{ source_id: string }>(`SELECT source_id FROM churchtools_migration_finance_journal_links
        WHERE department_id=$1 AND instance_url=$2 AND period_id=$3 AND source_id=ANY($4::text[])
        UNION SELECT source_id FROM churchtools_migration_finance_split_draft_children
        WHERE department_id=$1 AND instance_url=$2 AND period_id=$3 AND source_id=ANY($4::text[])`, [departmentId, instanceUrl, scope.periodId, rows.map((row) => row.sourceId)]),
    ]);
    localPeriod = periods.rows.length === 1 && periods.rows[0].startDate === source.period.startDate && periods.rows[0].endDate === source.period.endDate ? periods.rows[0] : null;
    targetCurrency = currency.rows[0]?.currency.trim() ?? "CHF";
    links = crosswalk.rows;
    for (const row of imported.rows) existingSourceIds.add(row.source_id);
    const numbers = [...new Set(rows.map((row) => row.documentNumber).filter(Boolean))];
    if (localPeriod && numbers.length) {
      const duplicates = await db.query<{ receipt_number: string }>(`SELECT DISTINCT receipt_number FROM finance_transactions
        WHERE department_id=$1 AND accounting_year=$2 AND receipt_number=ANY($3::text[])`, [departmentId, localPeriod.year, numbers]);
      for (const duplicate of duplicates.rows) existingDocumentNumbers.add(duplicate.receipt_number);
    }
  }
  const preview = buildChurchToolsFinanceJournalDryRun(rows, {
    ...scope, targetCurrency, sourcePeriod: source.period, localPeriod, targetAvailable, existingDocumentNumbers, existingSourceIds, mapping, links,
  });
  const review = { formatVersion: 1, periodId: scope.periodId, sourceInstance: instanceUrl, ...preview };
  return { ...review, reviewHash: financeMappingHash(review) };
}

async function readReviewedSplitGroups(config: Settings, scope: JournalScope) {
  const journal = await readReviewedJournalSource(config, scope);
  if (!journal) return null;
  const parentIds = [...new Set(journal.rows.flatMap((row) => row.splitParentId ? [row.splitParentId] : []))];
  if (parentIds.length > 25) throw new ChurchToolsFinanceRangeError("The selected range contains more than 25 split groups. Choose a narrower date range.");
  const token = decrypt(config.encrypted_login_token);
  const groups = await mapConcurrent(parentIds, 5, async (parentId) => {
    try {
      const payload = await get(config.instance_url, token, `finance/splittransactions/${encodeURIComponent(parentId)}`);
      const group = readChurchToolsSplitGroup(payload, parentId, scope);
      return group ? { parentId, state: "available" as const, group } : { parentId, state: "outside_selected_dates" as const, group: null };
    } catch (error) {
      if (error instanceof ChurchToolsReadError && error.status === 403) return { parentId, state: "restricted" as const, group: null };
      if (error instanceof ChurchToolsReadError && error.status === 404) return { parentId, state: "missing" as const, group: null };
      throw error;
    }
  });
  if (groups.reduce((sum, entry) => sum + (entry.group?.children.length ?? 0), 0) > 1000) {
    throw new ChurchToolsFinanceRangeError("The selected split groups contain more than 1,000 child rows. Choose a narrower date range.");
  }
  return { journal, groups };
}

async function evaluateReviewedSplits(db: Pick<Pool, "query">, departmentId: string, instanceUrl: string, scope: JournalScope,
  { journal, groups }: NonNullable<Awaited<ReturnType<typeof readReviewedSplitGroups>>>, lockRows = false) {
  const mapping = await reviewFinanceMapping(db, departmentId, instanceUrl, journal.source, lockRows);
  const preview = await evaluateReviewedJournal(db, departmentId, instanceUrl, scope, journal, lockRows, mapping);
  const parentCount = new Map<string, number>();
  for (const { group } of groups) if (group?.documentNumber) parentCount.set(group.documentNumber, (parentCount.get(group.documentNumber) ?? 0) + 1);
  const sourceNumbers = [...parentCount.keys()];
  const duplicates = new Set(preview.rows.filter((row) => row.reasons.includes("duplicate_local_document")).map((row) => row.sourceId));
  const linkedChildren = new Set(preview.rows.filter((row) => row.reasons.includes("source_already_linked")).map((row) => row.sourceId));
  const [linkedRows, imported, targetNumbers] = await Promise.all([
    mapping.targetFinanceAvailable ? db.query<Parameters<typeof reconcileChurchToolsSplitGroup>[3][number]>(`
      SELECT kind,source_id,target_id FROM churchtools_migration_finance_links WHERE department_id=$1 AND instance_url=$2 AND period_id=$3`,
    [departmentId, instanceUrl, scope.periodId]) : null,
    mapping.targetFinanceAvailable ? db.query<{ source_id: string }>(`SELECT source_id FROM churchtools_migration_finance_journal_links
      WHERE department_id=$1 AND instance_url=$2 AND period_id=$3 AND source_id=ANY($4::text[])`,
    [departmentId, instanceUrl, scope.periodId, groups.map(({ parentId }) => `split:${parentId}`)]) : null,
    preview.targetYear !== null && sourceNumbers.length ? db.query<{ receipt_number: string }>(`
      SELECT DISTINCT receipt_number FROM finance_transactions WHERE department_id=$1 AND accounting_year=$2 AND receipt_number=ANY($3::text[])`,
    [departmentId, preview.targetYear, sourceNumbers]) : null,
  ]);
  const existingParentNumbers = new Set(targetNumbers?.rows.map((row) => row.receipt_number));
  const existingParents = new Set(imported?.rows.map((row) => row.source_id));
  const reviewed = groups.map(({ parentId, state, group }) => {
    if (!group) return { parentId, state, review: null };
    const savedParent = existingParents.has(`split:${parentId}`);
    const savedChild = group.children.some((row) => linkedChildren.has(row.sourceId));
    const blockers = savedParent || savedChild ? [...preview.blockedBy, "split_records_already_linked"] : preview.blockedBy;
    const conflictingReceipt = existingParentNumbers.has(group.documentNumber) || group.children.some((row) => duplicates.has(row.sourceId));
    const review = reconcileChurchToolsSplitGroup(group, journal.rows, mapping, linkedRows?.rows ?? [], blockers,
      conflictingReceipt, (parentCount.get(group.documentNumber) ?? 0) > 1);
    if (savedParent) review.reasons.push("split_parent_already_linked");
    if (savedChild) review.reasons.push("split_child_already_linked");
    return { parentId, state, review };
  });
  const report = { formatVersion: 1, sourceInstance: instanceUrl, ...scope, targetCurrency: preview.targetCurrency, targetYear: preview.targetYear,
    blockedBy: preview.blockedBy, groups: reviewed };
  return { ...report, reviewHash: financeMappingHash(report) };
}
async function listChurchToolsBookingHistory(config: Settings, token: string, resources: JsonObject[], startDate: string, endDate: string) {
  const ids = [...new Set(resources.map((resource) => bookingSourceId(idOf(resource))))];
  if (ids.includes(null)) throw new Error("ChurchTools returned an invalid bookable resource ID.");
  const resourceIds = ids.filter((id): id is string => id !== null);
  const batches: string[][] = [];
  for (let offset = 0; offset < resourceIds.length; offset += 50) batches.push(resourceIds.slice(offset, offset + 50));
  const payloads = await mapConcurrent(batches, 6, async (batch) => {
    const query = new URLSearchParams({ from: startDate, to: endDate });
    for (const id of batch) query.append("resource_ids[]", id);
    for (const status of ["1", "2", "3"]) query.append("status_ids[]", status);
    return get(config.instance_url, token, `bookings?${query}`);
  });
  return normalizeChurchToolsBookingHistory(payloads, new Set(resourceIds));
}
function sourceRows(payload: JsonObject): unknown[] | undefined {
  const options = [payload.data, payload.data?.data, payload.persons, payload.groups, payload.events, payload.appointments, payload.resources, payload.members, payload.data?.persons, payload.data?.groups, payload.data?.events, payload.data?.resources, payload.data?.appointments, payload.data?.members, payload.items];
  return options.find(Array.isArray);
}
function rows(payload: JsonObject): JsonObject[] {
  return (sourceRows(payload) ?? []).filter((value): value is JsonObject => Boolean(value && typeof value === "object"));
}
function sanitizeChurchToolsProfile(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => sanitizeChurchToolsProfile(item));
  const secretKey = /(password|passphrase|token|secret|credential|api.?key|access.?key|private.?key|authorization)/i;
  return Object.fromEntries(Object.entries(value as JsonObject)
    .filter(([key]) => !secretKey.test(key))
    .map(([key, item]) => [key, sanitizeChurchToolsProfile(item)]));
}
function churchToolsRelationshipsByPerson(relationships: JsonObject[]) {
  const result = new Map<string, JsonObject[]>();
  for (const relationship of relationships) {
    const personAId = firstText(relationship.personAId, relationship.personId);
    const personBId = firstText(relationship.personBId, relationship.relativeId);
    if (!personAId || !personBId || personAId === personBId) continue;
    const common = {
      sourceId: idOf(relationship),
      relationshipTypeId: relationship.relationshipTypeId ?? null,
      relationshipName: firstText(relationship.relationshipName, relationship.relationshipType?.name),
      degreeOfRelationship: firstText(relationship.degreeOfRelationship),
      sourceRecord: sanitizeChurchToolsProfile(relationship),
    };
    result.set(personAId, [...(result.get(personAId) ?? []), { ...common, relativeSourceId: personBId }]);
    result.set(personBId, [...(result.get(personBId) ?? []), { ...common, relativeSourceId: personAId }]);
  }
  return result;
}
function idOf(row: JsonObject) {
  const value = row.id ?? row.personId ?? row.groupId ?? row.eventId ?? row.appointmentId ?? row.resourceId;
  return value === undefined || value === null ? "" : String(value);
}
function firstText(...values: any[]) {
  return (values.find((value) => typeof value === "string" && value.trim()) ?? "").trim();
}
function churchToolsGroupType(group: JsonObject) {
  const nestedType = group.groupType ?? group.group_type ?? group.type ?? group.groupTypeInfo;
  const value = typeof nestedType === "string" ? nestedType : nestedType && typeof nestedType === "object"
    ? firstText(nestedType.name, nestedType.title, nestedType.label, nestedType.value)
    : "";
  return firstText(value, group.groupTypeName, group.group_type_name, group.typeName, group.type_name).slice(0, 80);
}
function elvantoPeopleExportHash(contact: { id: string; first_name: string; last_name: string; email: string | null; phone: string | null; elvanto_source_id: string | null }) {
  return createHash("sha256").update(JSON.stringify([contact.id, contact.first_name, contact.last_name, contact.email, contact.phone, contact.elvanto_source_id])).digest("hex");
}
function elvantoRemotePersonHash(person: JsonObject) {
  return createHash("sha256").update(JSON.stringify([idOf(person), firstText(person.firstname), firstText(person.lastname), firstText(person.email), firstText(person.phone), person.contact === true || person.contact === 1 || person.contact === "1"])).digest("hex");
}
function canonicalJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalJson);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value as JsonObject).sort(([left], [right]) => left.localeCompare(right)).map(([key, item]) => [key, canonicalJson(item)]));
}
function elvantoPeopleSyncHash(person: { sourceId: string; firstName: string; lastName: string; email: string | null; phone: string | null; profile: JsonObject; status: string }) {
  return createHash("sha256").update(JSON.stringify(canonicalJson([person.sourceId, person.firstName, person.lastName, person.email, person.phone, person.profile, person.status]))).digest("hex");
}
function elvantoPeopleModifiedAt(person: JsonObject) {
  const value = firstText(person.date_modified, person.dateModified);
  if (!value) return null;
  const timestamp = Date.parse(`${value.replace(" ", "T")}Z`);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}
function elvantoGroupExportHash(group: { id: string; name: string; elvanto_source_id: string | null }, members: Array<{ contact_id: string; person_source_id: string | null; role: string; status: string }>) {
  const memberSnapshot = members.map((member) => [member.contact_id, member.person_source_id, member.role, member.status]).sort((left, right) => String(left[0]).localeCompare(String(right[0])));
  return createHash("sha256").update(JSON.stringify([group.id, group.name, memberSnapshot])).digest("hex");
}
function elvantoRemoteGroupHash(group: JsonObject) {
  return createHash("sha256").update(JSON.stringify([idOf(group), firstText(group.name), elvantoGroupPeople(group).map((person) => idOf(person)).filter(Boolean).sort()])).digest("hex");
}
function plainDescription(value: unknown) {
  if (typeof value !== "string") return "";
  return value.replace(/<[^>]*>/g, " ").replace(/&nbsp;|&#160;/gi, " ").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">") .replace(/\s+/g, " ").trim();
}
function personIdOf(row: JsonObject) {
  if (row.person?.icon === "user-shield") return "";
  const legacyPersonId = row.groupTypeRoleId === undefined && row.groupMemberStatus === undefined ? row.id : undefined;
  const value = row.person?.domainIdentifier ?? row.personId ?? row.person?.id ?? row.person_id ?? row.memberId ?? row.person?.personId ?? legacyPersonId;
  return value === undefined || value === null ? "" : String(value);
}
function membershipDate(...values: unknown[]) {
  for (const value of values) {
    if (typeof value !== "string") continue;
    const date = value.match(/^(\d{4}-\d{2}-\d{2})/)?.[1];
    if (!date) continue;
    const parsed = new Date(date + "T00:00:00Z");
    if (!Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date) return date;
  }
  return null;
}
function groupMembershipSnapshot(member: JsonObject): JsonObject | null {
  const sourcePersonId = personIdOf(member);
  if (!sourcePersonId) return null;
  const role = firstText(member.groupMemberRole?.name, member.group_member_role?.name, member.groupRole?.name, member.group_role?.name, member.role?.name, member.membership?.role?.name, member.membership?.role, member.groupMembership?.role?.name, member.group_membership?.role, member.roleName, member.role_name, member.groupRole, member.group_role, member.role, member.groupMemberRole, member.group_member_role).slice(0, 80) || "Member";
  const rawStatus = firstText(member.groupMemberStatus?.name, member.group_member_status?.name, member.membershipStatus?.name, member.membership_status?.name, member.status?.name, member.membership?.status?.name, member.membership?.status, member.groupMembership?.status?.name, member.group_membership?.status, member.statusName, member.status_name, member.groupMemberStatus, member.group_member_status, member.status);
  const statusText = rawStatus.toLocaleLowerCase();
  const status = /wait|warteliste/.test(statusText) ? "waitlist" : /pause|inactive|passiv|ruhend|^requested$|^to_delete$/.test(statusText) ? "paused" : "active";
  const joinedOn = membershipDate(member.memberStartDate, member.joinedOn, member.joined_on, member.startDate, member.start_date, member.entryDate, member.entry_date, member.dateOfEntry, member.membership?.startDate, member.membership?.start_date, member.groupMembership?.startDate, member.group_membership?.start_date);
  return { sourcePersonId, role, status, ...(joinedOn ? { joinedOn } : {}) };
}
async function mapConcurrent<T, R>(items: T[], concurrency: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const result = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) { const index = next++; result[index] = await run(items[index]); }
  }));
  return result;
}
function resourceCategory(row: JsonObject): "room" | "vehicle" | "equipment" | "other" {
  const value = firstText(row.resourceType?.name, row.type?.name, row.type, row.category).toLocaleLowerCase();
  if (/room|space|meeting|raum|zimmer|saal/.test(value)) return "room";
  if (/vehicle|car|bus|auto|fahrzeug/.test(value)) return "vehicle";
  if (/equipment|device|technical|technik|equipment|gerät/.test(value)) return "equipment";
  return "other";
}
async function list(base: string, token: string, endpoint: string) {
  // Direct sync reconciles deleted contacts and memberships against the returned snapshot.
  const result = await listComplete(base, token, endpoint);
  if (!result.complete) throw new Error("ChurchTools returned an incomplete " +
    (endpoint === "persons" ? "people" : endpoint === "groups" ? "group" : "group member") + " list. Retry the sync.");
  return result.items;
}
async function listComplete(base: string, token: string, endpoint: string) {
  const items: JsonObject[] = [];
  const staffingCatalog = endpoint === "services" || endpoint === "servicegroups";
  const directory = endpoint === "persons" || endpoint === "groups";
  const memberships = endpoint.startsWith("groups/") && endpoint.endsWith("/members");
  const seen = new Set<string>();
  let expected: number | undefined;
  let pages: number | undefined;
  for (let page = 1; page <= 100; page += 1) {
    const payload = await get(base, token, endpoint + (endpoint.includes("?") ? "&" : "?") + "limit=200&page=" + page);
    const entries = rows(payload);
    if (staffingCatalog || directory || memberships) {
      if ((directory || memberships) && (entries.length !== sourceRows(payload)?.length || entries.some(Array.isArray))) {
        return { items, complete: false };
      }
      // ChurchTools can cap the requested limit and report only a total and page size.
      const paging = payload.meta?.pagination ?? payload.data?.meta?.pagination ?? payload.meta ?? {};
      const total = paging.total ?? paging.totalCount ?? paging.total_count;
      const size = Number(paging.perPage ?? paging.per_page ?? paging.limit);
      const lastPage = paging.lastPage ?? paging.last_page ?? paging.totalPages ?? paging.total_pages;
      if (Number(paging.currentPage ?? paging.current_page ?? page) !== page) return { items, complete: false };
      if (total != null) {
        const count = Number(total);
        if (!Number.isSafeInteger(count) || count < 0 || (expected !== undefined && expected !== count)) return { items, complete: false };
        expected = count;
      }
      if (lastPage != null) {
        const last = Number(lastPage) === 0 && !expected ? 1 : Number(lastPage);
        if (!Number.isSafeInteger(last) || last < page || (pages !== undefined && pages !== last)) return { items, complete: false };
        pages = last;
      }
      if (!memberships) for (const entry of entries) {
        const id = idOf(entry);
        if (directory) {
          const rawId = entry.id ?? (endpoint === "persons" ? entry.personId : entry.groupId);
          if (!(typeof rawId === "string" && rawId.trim() && rawId === id) &&
              !(Number.isSafeInteger(rawId) && rawId > 0 && String(rawId) === id)) return { items, complete: false };
        }
        if (id && seen.has(id)) return { items, complete: false };
        if (id) seen.add(id);
      }
      items.push(...entries);
      const done = pages !== undefined ? page === pages : expected !== undefined
        ? items.length >= expected : entries.length < (Number.isSafeInteger(size) && size > 0 ? size : 200);
      if (done) return { items, complete: expected === undefined || items.length === expected };
      if (!entries.length) return { items, complete: false };
      continue;
    }
    items.push(...entries);
    const meta = payload.meta?.pagination ?? payload.meta ?? payload.data?.meta?.pagination ?? {};
    const last = Number(meta.lastPage ?? meta.last_page ?? meta.totalPages ?? 0);
    if (last > 0 ? page >= last : entries.length < 200) return { items, complete: true };
  }
  return { items, complete: false };
}
async function listChurchToolsAgendaEvents(config: Settings, token: string, startDate: string, endDate: string) {
  const dayAfter = new Date(`${endDate}T00:00:00Z`);
  dayAfter.setUTCDate(dayAfter.getUTCDate() + 1);
  const upperBound = dayAfter.toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(upperBound)) throw new Error("Choose an earlier end date for ChurchTools event agendas.");
  const query = new URLSearchParams({ from: startDate, to: upperBound, include: "eventServices" });
  const payload = await get(config.instance_url, token, `events?${query}`);
  if (!Array.isArray(payload.data)) throw new Error("ChurchTools returned an invalid event list.");
  const ids = new Set<string>();
  for (const event of payload.data) {
    const id = churchToolsAgendaSourceId(event?.id);
    if (!id || ids.has(id)) throw new Error("ChurchTools returned an invalid or duplicate event ID.");
    ids.add(id);
  }
  return { items: payload.data as JsonObject[], complete: ids.size <= 20_000 };
}
async function testLogin(base: string, token: string) {
  if (!token.trim()) throw new Error("Enter a ChurchTools login token.");
  await get(base, token.trim(), "whoami");
}
// Normalize both roster sources before catalog lookup, comparison and persistence.
function staffingFields(item: JsonObject): JsonObject {
  const service = item.service;
  return {
    ...item,
    serviceId: item.serviceId ?? item.service_id,
    serviceName: item.serviceName ?? item.service_name,
    serviceGroup: item.serviceGroup ?? item.service_group,
    serviceGroupId: item.serviceGroupId ?? item.service_group_id,
    serviceGroupName: item.serviceGroupName ?? item.service_group_name,
    service: service && {
      ...service,
      serviceGroup: service.serviceGroup ?? service.service_group,
      serviceGroupId: service.serviceGroupId ?? service.service_group_id,
      serviceGroupName: service.serviceGroupName ?? service.service_group_name,
    },
    isValid: item.isValid === false || item.is_valid === false ? false : item.isValid ?? item.is_valid,
    isAccepted: item.isAccepted ?? item.is_accepted,
  };
}

function churchToolsAssignments(row: JsonObject): JsonObject[] {
  return objectRows(row.eventServices ?? row.event_services ?? row.services).map(staffingFields);
}

// Direct sync stores the source on the event. Reviewed migrations use provenance,
// which must take precedence even if a direct link has the same source ID.
const visibleStaffingConflictSql = `SELECT e.id,e.title,e.event_date::text AS date,
    CASE WHEN e.is_all_day THEN '' ELSE to_char(e.start_time,'HH24:MI') END AS time
  FROM service_events e LEFT JOIN churchtools_service_event_provenance p
    ON p.event_id=e.id AND p.department_id=e.department_id
  WHERE e.department_id=$1 AND e.cancelled_at IS NULL AND
    (p.instance_url=$2 OR (p.event_id IS NULL AND e.source_system='churchtools' AND e.source_id IS NOT NULL))`;

async function readChurchToolsEventAssignments(config: Settings, token: string, events: JsonObject[], skipped?: Set<string>, partialRosterIds?: Set<string>) {
  const results = await mapConcurrent(events, 6, async (row) => {
    // The event index can contain just part of the roster even when eventServices is present.
    const id = idOf(row);
    if (!id) return row;
    // Never reconstruct names from a potentially stale or differently permissioned index.
    const expectedSlots = row.isCanceled === true ? 0 : churchToolsAssignments(row).filter(item => item.isValid !== false).length;
    const indexHasRoster = Array.isArray(row.eventServices ?? row.event_services ?? row.services);
    const retryThreshold = !indexHasRoster && row.isCanceled !== true && partialRosterIds ? 1 : expectedSlots;
    const detail = await readChurchToolsEventDetails(config, token, id, retryThreshold);
    if (detail && (row.isCanceled === true || detail.data.isCanceled === true) && !detail.assignments.length) {
      partialRosterIds?.add(id);
    }
    // A missing field is not an instruction to remove the saved roster.
    if (!detail || (detail.omitted && !partialRosterIds) || (expectedSlots > 0 && detail.data.isCanceled !== true && detail.assignments.length === 0)) {
      if (!skipped) throw new Error("ChurchTools did not return a complete event roster. Check event permissions and retry the migration preview.");
      skipped.add(id);
      return row;
    }
    // A repeated nonempty subset is unsafe for replacement. Keep the detail available
    // for concealment changes, but never fill gaps from potentially stale index names.
    if (row.isCanceled !== true && detail.data.isCanceled !== true && detail.assignments.length < expectedSlots) {
      if (!partialRosterIds) throw new Error("ChurchTools returned fewer staffing positions than listed. Check the roster and retry the migration preview.");
      partialRosterIds.add(id);
    }
    // An explicitly empty detail agenda clears stale index items. An omitted one leaves the index intact.
    const detailAgenda = Array.isArray(detail.data.agenda?.items) ? detail.data.agenda
      : Array.isArray(detail.data.agendaItems) ? {
        items: detail.data.agendaItems,
        eventStartPosition: detail.data.eventStartPosition ?? detail.data.agenda?.eventStartPosition,
      } : undefined;
    return { ...row, ...(detailAgenda ? { agenda: detailAgenda } : {}), ...(detail.data.isCanceled === true ? { isCanceled: true } : {}),
      eventServices: detail.assignments, sourceResponsiblePersonIds: churchToolsEventResponsibleIds(detail.data) };
  });
  return skipped?.size ? results.filter(row => !skipped.has(idOf(row))) : results;
}

async function readChurchToolsEventDetails(config: Settings, token: string, id: string, expectedSlots: number) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data } = await get(config.instance_url, token, `events/${encodeURIComponent(id)}`);
    if (!data || idOf(data) !== id) break;
    const assignments = data.eventServices ?? data.event_services ?? data.services;
    if (assignments == null) {
      if (!attempt) continue;
      // A verified cancellation remains authoritative even when its roster is withheld.
      return data.isCanceled === true ? { data, assignments: [] as JsonObject[], omitted: true } : null;
    }
    if (!Array.isArray(assignments) || assignments.some(item => !item || typeof item !== "object" || Array.isArray(item))) break;
    // Retry a transiently truncated roster once. Count explicit withdrawals as returned
    // slots. The index may lag, so only the detail supplies assignments and names.
    if (!attempt && data.isCanceled !== true && assignments.length < expectedSlots) continue;
    return { data, assignments: objectRows(assignments).map(staffingFields) };
  }
  throw new Error("ChurchTools did not return event staffing. Check the integration account's event access.");
}

// Use the same embedded metadata for catalog decisions and position creation.
// Assignment titles may describe people, so only accept titles on the service and group objects.
function inlineServiceName(item: JsonObject) {
  return firstText(item.serviceName, item.service?.name, item.service?.title);
}

function inlineServiceCategory(item: JsonObject) {
  return firstText(item.serviceGroupName, item.serviceGroup?.name, item.service?.serviceGroup?.name,
    item.service?.serviceGroupName, item.serviceGroup?.title, item.service?.serviceGroup?.title);
}

function staffingGroupId(item: JsonObject) {
  return String(item.serviceGroupId ?? item.serviceGroup?.id ?? item.service?.serviceGroupId ?? item.service?.serviceGroup?.id ?? "").trim();
}

type ChurchToolsEventRole = { name: string; category?: string };
class ChurchToolsStaffingCatalogError extends Error {}

async function churchToolsEventRoles(config: Settings, token: string, events: JsonObject[], allowPartial = false) {
  const assignments = events.flatMap(churchToolsAssignments).filter(item => item.isValid !== false);
  const missingRoleNames = assignments.filter(item => (item.serviceId ?? item.service?.id) && !inlineServiceName(item));
  const needsRoleName = missingRoleNames.some(item => !isConcealedChurchToolsPerson(item.person));
  const uncategorized = assignments.filter(item => !inlineServiceCategory(item));
  const requestedGroups = new Set(uncategorized.map(staffingGroupId).filter(Boolean));
  const needsServices = missingRoleNames.length > 0 || uncategorized.some(item =>
    (item.serviceId ?? item.service?.id) && !staffingGroupId(item));
  const groups = new Map<string, string>();
  let catalog: Awaited<ReturnType<typeof listComplete>>;
  try {
    catalog = needsServices ? await listComplete(config.instance_url, token, "services") : { items: [], complete: true };
  } catch (error) {
    if ((!needsRoleName || allowPartial) && error instanceof ChurchToolsReadError && [403, 404].includes(error.status)) {
      return { roles: new Map<string, ChurchToolsEventRole>(), groups, limited: true, missingReferences: false, unavailable: true };
    }
    throw new ChurchToolsStaffingCatalogError("ChurchTools service definitions are unavailable.", { cause: error });
  }
  if (!catalog.complete && needsRoleName && !allowPartial) {
    throw new ChurchToolsStaffingCatalogError("ChurchTools returned too many service definitions to resolve event assignments.");
  }
  let limited = !catalog.complete;
  const catalogRoles = catalog.items.map(staffingFields);
  const groupId = (role: JsonObject) => String(role.serviceGroupId ?? role.serviceGroup?.id ?? "");
  if (requestedGroups.size || catalogRoles.some(role => groupId(role) && !inlineServiceCategory(role))) {
    try {
      const result = await listComplete(config.instance_url, token, "servicegroups");
      limited ||= !result.complete;
      for (const row of result.items) {
        const id = idOf(row);
        const name = firstText(row.name, row.title);
        if (id && name) groups.set(id, name);
      }
    } catch (error) {
      if (!(error instanceof ChurchToolsReadError) || ![403, 404].includes(error.status)) {
        throw new ChurchToolsStaffingCatalogError("ChurchTools service groups are unavailable.", { cause: error });
      }
      limited = true;
    }
  }
  const roles = new Map(catalogRoles.flatMap(role => {
    const id = idOf(role);
    const name = firstText(role.name, role.title);
    const category = firstText(inlineServiceCategory(role), groups.get(groupId(role)));
    return id && name ? [[id, { name, ...(category ? { category } : {}) }] as const] : [];
  }));
  // Missing individual references differ from a truncated catalog. Only the affected
  // assignments lack verified metadata, so unrelated events can retain their watch IDs.
  const missingReferences = [...requestedGroups].some(id => !groups.has(id))
    || missingRoleNames.some(item => !roles.has(String(item.serviceId ?? item.service?.id)));
  return { roles, groups, limited, missingReferences, unavailable: false };
}

async function readChurchToolsAgendaGroupCatalog(config: Settings, token: string) {
  try {
    const [groups, services] = await Promise.all([
      listComplete(config.instance_url, token, "servicegroups"), listComplete(config.instance_url, token, "services"),
    ]);
    return groups.complete && services.complete ? churchToolsAgendaGroupCatalog(groups.items, services.items) : null;
  } catch (cause) {
    if (cause instanceof ChurchToolsReadError && [401, 403, 404].includes(cause.status)) return null;
    throw cause;
  }
}

async function churchToolsAgendaGrantLookup(db: Pick<Pool, "query">, config: Settings, token: string, events: JsonObject[], includeNew: boolean) {
  const { rows } = await db.query<{ source_event_id: string }>(`SELECT DISTINCT source_event_id
    FROM churchtools_migration_agenda_group_notes WHERE department_id=$1 AND instance_url=$2`, [config.department_id, config.instance_url]);
  const protectedIds = new Set(rows.map(row => row.source_event_id));
  const candidates = includeNew ? events : events.filter(event => protectedIds.has(idOf(event)));
  const catalog = candidates.length ? await readChurchToolsAgendaGroupCatalog(config, token) : null;
  const grants = new Map<string, Map<string, AgendaGroupGrant>>();
  if (catalog) for (const event of candidates) grants.set(idOf(event), churchToolsAgendaGroupGrants(churchToolsAssignments(event), catalog));
  return { protectedIds, catalog, grants };
}

async function applyChurchToolsEventCancellation(db: Pick<PoolClient, "query">, departmentId: string, eventId: string, cancelled: boolean | undefined) {
  if (cancelled === undefined) return;
  const reason = "Cancelled in ChurchTools";
  await db.query(`WITH changed AS (
    UPDATE service_events SET cancelled_at=CASE WHEN $3::boolean THEN now() ELSE NULL END,
      cancellation_reason=CASE WHEN $3::boolean THEN $4::text ELSE NULL END, updated_at=now()
     WHERE department_id=$1 AND id=$2 AND
       (($3 AND cancelled_at IS NULL) OR (NOT $3 AND cancelled_at IS NOT NULL AND cancelled_by IS NULL AND cancellation_reason=$4))
    RETURNING id
  )
  INSERT INTO service_event_lifecycle_audit(id,department_id,event_id,action,reason)
    SELECT gen_random_uuid(),$1,id,CASE WHEN $3 THEN 'cancelled' ELSE 'restored' END,$4 FROM changed`,
  [departmentId, eventId, cancelled, reason]);
}
function verifiedChurchToolsServiceId(value: unknown) {
  if (typeof value === "string") return /^[1-9][0-9]{0,127}$/.test(value) ? value : null;
  return churchToolsAgendaSourceId(value);
}

async function readChurchToolsStaffingMappingCatalog(config: Settings, token: string) {
  const services = await listComplete(config.instance_url, token, "services");
  if (!services.complete) return null;
  const groups = new Map<string, string>();
  const catalogRoles = services.items.map(staffingFields);
  if (catalogRoles.some(role => staffingGroupId(role) && !inlineServiceCategory(role))) {
    try {
      const result = await listComplete(config.instance_url, token, "servicegroups");
      if (result.complete) for (const row of result.items) {
        const id = verifiedChurchToolsServiceId(row.id);
        const name = firstText(row.name, row.title);
        if (id && name) groups.set(id, name);
      }
    } catch (error) {
      if (!(error instanceof ChurchToolsReadError) || ![403, 404].includes(error.status)) throw error;
    }
  }
  const ids = new Set<string>();
  const roles = [];
  for (const row of catalogRoles) {
    const sourceServiceId = verifiedChurchToolsServiceId(row.id);
    const name = firstText(row.name, row.title);
    if (!sourceServiceId || !name || ids.has(sourceServiceId)) return null;
    ids.add(sourceServiceId);
    const category = firstText(inlineServiceCategory(row), groups.get(staffingGroupId(row)));
    roles.push({ sourceServiceId, name: name.slice(0, 160), ...(category ? { category: category.slice(0, 80) } : {}) });
  }
  return roles;
}

function churchToolsStaffingIdentity(instanceUrl: string, source: { sourceServiceId?: string; sourceConcealed?: boolean }, assignmentRef?: string) {
  if (source.sourceConcealed) return { churchToolsStaffingConcealed: true as const };
  const ref = assignmentRef && source.sourceServiceId ? churchToolsStaffingServiceRef(instanceUrl, source.sourceServiceId) : null;
  return ref ? { churchToolsStaffingServiceRef: ref } : {};
}

async function staffingContacts(db: PoolClient, dept: string, instanceUrl: string, personIds: string[]) {
  const people = personIds.length ? (await db.query<{ id: string; source_id: string }>(`
    WITH verified AS (
      SELECT source_person_id AS source_id,contact_id FROM churchtools_migration_person_provenance
       WHERE department_id=$1 AND instance_url=$3 AND source_person_id=ANY($2::text[])
    ), legacy AS (
      SELECT id,source_id FROM contacts WHERE department_id=$1 AND source_system='churchtools' AND source_id=ANY($2::text[])
      UNION SELECT link.local_record_id,link.source_id FROM churchtools_migration_links link
       WHERE link.department_id=$1 AND link.area='person' AND link.source_id=ANY($2::text[])
    )
    SELECT contact.id,candidate.source_id FROM (
      SELECT contact_id AS id,source_id FROM verified
      UNION ALL
      SELECT legacy.id,legacy.source_id FROM legacy
       WHERE NOT EXISTS (SELECT 1 FROM verified WHERE verified.source_id=legacy.source_id)
         AND NOT EXISTS (SELECT 1 FROM churchtools_migration_person_provenance proof WHERE proof.contact_id=legacy.id)
    ) candidate JOIN contacts contact ON contact.id=candidate.id AND contact.department_id=$1
     WHERE contact.archived_at IS NULL`, [dept, personIds, instanceUrl])).rows : [];
  const contactIds = new Map<string, string | null>();
  for (const { source_id, id } of people) {
    contactIds.set(source_id, contactIds.has(source_id) && contactIds.get(source_id) !== id ? null : id);
  }
  return contactIds;
}

function mapChurchToolsEventPositions(assignments: JsonObject[], serviceRoles: Map<string, ChurchToolsEventRole>, requireRoleMetadata = false, allowWatchIdentity = false, groups?: ReadonlyMap<string, string>) {
  const active = assignments.filter(item => item.isValid !== false);
  const uniqueAssignmentIds = uniqueChurchToolsStaffingRefs(active.map(item => ({ ref: churchToolsStaffingAssignmentId(item.id) })));
  return active.flatMap((item) => {
    // A ChurchTools shield is a privacy placeholder, including where legacy fields still contain identifiers.
    const concealed = isConcealedChurchToolsPerson(item.person);
    const serviceId = String(item.serviceId ?? item.service?.id ?? "");
    const inlineRoleName = inlineServiceName(item);
    const visibleRoleName = inlineRoleName || firstText(serviceRoles.get(serviceId)?.name);
    const roleName = visibleRoleName || firstText(concealed || requireRoleMetadata ? undefined : item.title);
    // With no service reference, only a separate assignee field disambiguates
    // a legacy role label during a single-event refresh.
    const legacyRole = !concealed && !serviceId && (!requireRoleMetadata ||
      firstText(item.assigneeName, item.assignee_name)) ? firstText(item.name) : "";
    const name = roleName || legacyRole;
    if (!name && (concealed || requireRoleMetadata)) return [];
    if (!name) {
      const message = "ChurchTools returned an event assignment with no visible service name. Check the integration account’s service permissions.";
      if (serviceId) throw new ChurchToolsStaffingCatalogError(message);
      throw new Error(message);
    }
    const { id: personId, conflict } = staffingPersonIdentity(item);
    const inlineCategory = inlineServiceCategory(item);
    const group = staffingGroupId(item);
    const category = (inlineCategory || firstText(group ? groups?.get(group) : serviceRoles.get(serviceId)?.category)).slice(0, 80);
    // Legacy slots can carry the role in name and the volunteer in assigneeName.
    // Compare against the resolved role so a bare role never becomes its own assignee.
    const sourceAssigneeName = conflict ? "" : churchToolsAssigneeName(item, name);
    const sourceResponseStatus = (personId || sourceAssigneeName) && typeof item.isAccepted === "boolean"
      ? (item.isAccepted ? "accepted" : "pending") as "accepted" | "pending" : undefined;
    const assignmentId = churchToolsStaffingAssignmentId(item.id);
    const sourceAssignmentId = assignmentId && uniqueAssignmentIds.has(assignmentId) ? assignmentId : undefined;
    const scalarServiceId = verifiedChurchToolsServiceId(item.serviceId);
    const nestedServiceId = verifiedChurchToolsServiceId(item.service?.id);
    const invalidServiceId = (item.serviceId != null && !scalarServiceId) || (item.service?.id != null && !nestedServiceId);
    const conflictingServiceIds = scalarServiceId && nestedServiceId && scalarServiceId !== nestedServiceId;
    const stableServiceId = invalidServiceId || conflictingServiceIds ? null : scalarServiceId ?? nestedServiceId;
    const watchMetadataVerified = (allowWatchIdentity && (!group || category)) || (inlineRoleName && inlineCategory);
    const sourceServiceId = watchMetadataVerified && visibleRoleName && !concealed && !conflict ? stableServiceId : null;
    return [{ name, sourceAssignmentId, ...(conflict ? { churchToolsUnresolvedAssignee: true as const } : {}), ...(sourceServiceId ? { sourceServiceId } : {}), ...(concealed ? { sourceConcealed: true } : {}),
      ...(category ? { category } : {}), ...(personId ? { personId: String(personId) } : {}),
      ...(sourceAssigneeName ? { sourceAssigneeName } : {}), ...(sourceResponseStatus ? { sourceResponseStatus } : {}) }];
  });
}

async function redactPartialRoster(db: PoolClient, departmentId: string, eventId: string,
  previous: StoredChurchToolsStaffingPosition[], assignments: JsonObject[], instanceUrl: string, sourceEventId: string) {
  const hidden = assignments.filter(item => item.isValid !== false && isConcealedChurchToolsPerson(item.person))
    .map(item => ({ ref: churchToolsStaffingRef(instanceUrl, sourceEventId, item.id), concealed: true }));
  if (!hidden.length) return;
  const result = reconcileChurchToolsStaffing(previous, hidden, false, { instanceUrl, sourceEventId });
  if (!result.concealedIndexes.length) return;
  await db.query(`UPDATE service_events SET positions=$3::jsonb,updated_at=now()
    WHERE id=$1 AND department_id=$2 AND positions IS DISTINCT FROM $3::jsonb`,
    [eventId, departmentId, JSON.stringify(result.positions)]);
  await clearStaleChurchToolsStaffingResponses(db, eventId, previous, result.positions);
}

async function clearStaleChurchToolsStaffingResponses(db: PoolClient, eventId: string,
  previous: readonly StoredChurchToolsStaffingPosition[], next: readonly StoredChurchToolsStaffingPosition[]) {
  const replaced = previous.flatMap((position, index) => {
    if (!position.churchToolsManaged || !position.contactId) return [];
    const replacement = next[index];
    return position.contactId === replacement?.contactId && position.churchToolsStaffingRef === replacement.churchToolsStaffingRef
      ? [] : [{ position_index: index, contact_id: position.contactId }];
  });
  if (!replaced.length) return;
  await db.query(`DELETE FROM event_position_responses response USING jsonb_to_recordset($2::jsonb) replaced(position_index integer,contact_id uuid)
    WHERE response.event_id=$1 AND response.position_index=replaced.position_index AND response.contact_id=replaced.contact_id`,
  [eventId, JSON.stringify(replaced)]);
  await cancelReplacedPositionSwaps(db, eventId, replaced);
}

function mapEvents(events: JsonObject[], timeZone = "Europe/Zurich", serviceRoles = new Map<string, ChurchToolsEventRole>(), allowWatchIdentity = false, omittedEnds?: OmittedEventEnd[], groups?: ReadonlyMap<string, string>, embeddedSongs?: AgendaItem[], responsibilities?: WeakMap<object, unknown>) {
  return events.flatMap((row) => {
    const sourceId = idOf(row);
    const start = parseChurchToolsEventDateTime(row.startDate ?? row.start ?? row.startDateTime ?? row.date, row.date, row.startTime, timeZone);
    if (!sourceId || !start) return [];
    const isAllDay = row.isAllDay === true || row.allDay === true || row.is_all_day === true;
    const { end, omitted } = churchToolsEventEnd(start, row.endDate ?? row.end ?? row.endDateTime, row.endTime, timeZone, isAllDay);
    const title = firstText(row.name, row.title, row.subject) || "ChurchTools service";
    if (omitted) omittedEnds?.push({ title, ...omitted });
    const assignments = churchToolsAssignments(row);
    const positions = mapChurchToolsEventPositions(assignments, serviceRoles, false, allowWatchIdentity, groups);

    const agenda = objectRows(Array.isArray(row.agenda?.items) ? row.agenda.items : Array.isArray(row.agendaItems) ? row.agendaItems : []);
    const boundary = embeddedSongs && !isAllDay
      ? agendaServiceBoundary(agenda, Array.isArray(row.agenda?.items)
        ? row.agenda.eventStartPosition : row.eventStartPosition ?? row.agenda?.eventStartPosition) : null;
    const supportedPlanFields = new Set(["name", "title", "label", "startDateTime", "start", "time", "startTime", "durationMinutes", "duration", "description", "note", "notes", "song"]);
    const unmappedFields = [...new Set(agenda.flatMap((item) => {
      const song = item.song && typeof item.song === "object" ? item.song as JsonObject : {};
      const itemFields = Object.keys(item).filter((key) => !supportedPlanFields.has(key)).map((key) => `agenda.items[].${key}`);
      const songFields = Object.keys(song).filter((key) => !["title", "name"].includes(key)).map((key) => `agenda.items[].song.${key}`);
      if (song.id) songFields.push("agenda.items[].song.id (catalog link not imported)");
      return [...itemFields, ...songFields];
    }))];
    return [{
      sourceId, title,
      cancelled: typeof row.isCanceled === "boolean" ? row.isCanceled : undefined,
      date: start.date, isAllDay, start: isAllDay ? "00:00" : start.time, end,
      location: firstText(row.location?.name, row.location, row.place, row.calendarName, row.calendar?.name) || "ChurchTools",
      room: firstText(row.room?.name, row.room), description: firstText(row.description, row.note).slice(0, 2000),
      positions,
      sourceResponsiblePersonIds: normalizeChurchToolsResponsibleIds(row.sourceResponsiblePersonIds),
      hasEmbeddedAgenda: Array.isArray(row.agenda?.items) || Array.isArray(row.agendaItems),
      timePlan: agenda.flatMap((item, index) => {
        const timing = boundary === null ? undefined : index < boundary ? "before-service" as const : "service" as const;
        const song = item.song && typeof item.song === "object" ? item.song as JsonObject : {};
        const sourceSongId = item.type === "song" && embeddedSongs ? churchToolsAgendaSourceId(song.songId) : null;
        const suppliedTitle = firstText(item.name, item.title, item.label, song.title, song.name);
        const title = suppliedTitle || (sourceSongId ? "Song" : "");
        if (!title) return [];
        const hasEventTime = item.startTimes && typeof item.startTimes === "object" && Object.hasOwn(item.startTimes, sourceId);
        if (hasEventTime && item.startTimes[sourceId] === null) return [];
        if (item.type === "header") {
          const heading = normalizeChurchToolsAgendaHeading(title, item.duration ?? (typeof item.durationMinutes === "number" ? item.durationMinutes * 60 : undefined));
          if (heading && timing) heading.timing = timing;
          return heading ? [heading] : [];
        }
        const itemStart = hasEventTime ? item.startTimes[sourceId] : item.startDateTime ?? item.start ?? item.time;
        const clock = [itemStart, item.startTime].find(value =>
          typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value));
        const dated = typeof itemStart === "string" && /^\d{4}-\d{2}-\d{2}[T ](?:[01]\d|2[0-3]):[0-5]\d/.test(itemStart);
        const when = dated || clock ? parseChurchToolsEventDateTime(itemStart, start.date, clock, timeZone) : null;
        const duration = Number(item.durationMinutes ?? ((item.type === "song" || item.type === "text") && embeddedSongs
          ? Math.ceil(Number(item.duration) / 60) : item.duration));
        const notes = firstText(item.description, item.note, item.notes);
        const plan = { title, ...(timing ? { timing } : {}), ...(when ? { startTime: when.time } : {}),
          ...(duration > 0 && Number.isFinite(duration) ? { durationMinutes: duration } : {}),
          ...(notes ? { notes: notes.slice(0, 500) } : {}) };
        if (sourceSongId && (item.durationMinutes ?? item.duration) === 0) plan.durationMinutes = 0;
        if (when) applyAgendaOffset(plan, start, when, undefined, !dated);
        if (item.responsible) responsibilities?.set(plan, item.responsible);
        if (sourceSongId) embeddedSongs?.push({ plan, sourceSongId, sourceArrangementId: churchToolsAgendaSourceId(song.arrangementId),
          ...(!suppliedTitle ? { needsCatalogTitle: true as const } : {}) });
        return [plan];
      }),
      ...(unmappedFields.length ? { unmappedFields } : {}),
    }];
  });
}
export function registerModuleRoutes(app: FastifyInstance, deps: ModuleServerContext, integration: "churchtools" | "elvanto" = "churchtools") {
  const { pool, isDatabaseReady, resolveDepartmentId } = deps;
  const auditDepartments = new WeakMap<FastifyRequest, string>();
  if (integration === "churchtools") registerChurchToolsSyncReplication(deps);
  app.register(async (routes) => {
    if (integration === "elvanto") routes.addHook("onResponse", async (request, reply) => {
      if (!pool || !isDatabaseReady()) return;
      const departmentId = auditDepartments.get(request);
      const route = request.routeOptions.url;
      if (!departmentId || !route) return;
      const match = route.match(/^\/api\/modules\/sync\/elvanto\/(people-flows|people|groups|services|songs|calendar|financial)(?:-(.*))?$/);
      if (!match) return;
      const slug = match[1];
      const suffix = match[2] ?? "";
      const area = slug === "people-flows" ? "peopleFlows" : slug;
      const action = suffix.includes("resolve") ? "conflict_resolution"
        : suffix.endsWith("preview") ? "preview"
          : suffix.endsWith("import") ? "import"
            : suffix.endsWith("export") ? "export" : null;
      if (!action) return;
      // People incremental sync and Services already write richer transactional audit rows.
      if ((slug === "people" && suffix.startsWith("incremental-")) || (slug === "services" && (suffix === "preview" || suffix === "import"))) return;
      await recordElvantoAudit(pool, departmentId, area, action, reply.statusCode >= 200 && reply.statusCode < 300 ? "success" : "failed", {
        endpoint: route,
        httpStatus: reply.statusCode,
      }).catch(() => {});
    });
    async function department(request: FastifyRequest, reply: FastifyReply, manage = false) {
      if (!pool || !isDatabaseReady()) { reply.code(503).send({ error: "The database is unavailable." }); return null; }
      const departmentId = await resolveDepartmentId(request, reply, manage);
      if (departmentId) auditDepartments.set(request, departmentId);
      return departmentId;
    }
    async function settings(departmentId: string) {
      const result = await pool!.query<Settings>("SELECT department_id,instance_url,encrypted_login_token,enabled,sync_interval_minutes FROM churchtools_sync_settings WHERE department_id=$1", [departmentId]);
      return result.rows[0] ?? null;
    }
    if (integration === "churchtools") registerChurchToolsEventStaffingRoleMappings(routes, deps, async departmentId => {
      const config = await settings(departmentId);
      if (!config?.enabled) return null;
      return {
        instanceUrl: config.instance_url, encryptedToken: config.encrypted_login_token,
        readCatalog: () => readChurchToolsStaffingMappingCatalog(config, decrypt(config.encrypted_login_token)),
      };
    });
    if (integration === "churchtools") registerChurchToolsArrangementFiles(routes, deps, async departmentId => {
      const config = await settings(departmentId);
      if (!config?.enabled) return null;
      let token: string | undefined;
      const login = () => token ??= decrypt(config.encrypted_login_token);
      return {
        instanceUrl: config.instance_url, encryptedToken: config.encrypted_login_token,
        request: (path, signal) => fetchChurchTools(config.instance_url, login(), path, signal),
        download: (url, signal) => fetch(url, { headers: { Authorization: "Login " + login() }, redirect: "error", signal }),
      };
    }, () => isServerModuleEnabled("file-storage"));
    if (integration === "churchtools") registerChurchToolsSongSelectRoutes(routes, deps, async departmentId => {
      const config = await settings(departmentId);
      if (!config) return null;
      return {
        instanceUrl: config.instance_url, encryptedToken: config.encrypted_login_token, enabled: config.enabled,
        read: (path, signal) => fetchChurchTools(config.instance_url, decrypt(config.encrypted_login_token), path, signal),
      };
    });
    if (integration === "churchtools") registerChurchToolsRecordedEventFacts(routes, deps, async (departmentId) => {
      const config = await settings(departmentId);
      if (!config) return null;
      const token = decrypt(config.encrypted_login_token);
      return { instanceUrl: config.instance_url, encryptedToken: config.encrypted_login_token, read: (path, signal) => get(config.instance_url, token, path, AbortSignal.any([signal, AbortSignal.timeout(20_000)])) };
    });
    if (integration === "churchtools") registerChurchToolsEventAttachments(routes, deps, async (departmentId) => {
      const config = await settings(departmentId);
      if (!config?.enabled) return null;
      const token = decrypt(config.encrypted_login_token);
      return {
        instanceUrl: config.instance_url, encryptedToken: config.encrypted_login_token,
        read: (path, signal) => get(config.instance_url, token, path, signal),
        download: (url, signal) => fetch(url, { headers: { Authorization: "Login " + token }, redirect: "error", signal }),
        matchesLegacyEvent(payload, target) {
          const row = payload.data;
          const event = row && typeof row === "object" && !Array.isArray(row)
            ? mapEvents([row as JsonObject], canonicalTimeZone(target.time_zone) ?? "Europe/Zurich")[0] : undefined;
          return Boolean(event && event.sourceId === target.source_id && event.cancelled !== true
            && event.title.slice(0, 160) === target.title && event.date === target.date && event.start === target.time);
        },
      };
    });
    async function elvantoSettings(departmentId: string) {
      const result = await pool!.query<ElvantoSettings>("SELECT department_id,encrypted_api_key,directions,financial_enabled,enabled,last_connected_at,last_sync_at,last_sync_error,people_import_page,people_import_total,people_import_created_count,people_import_updated_count,people_import_skipped_count,people_import_complete,people_preview_at,people_preview_scanned_count,people_preview_total,people_preview_complete,people_importing,people_import_started_at,groups_import_page,groups_import_total,groups_import_created_count,groups_import_updated_count,groups_import_skipped_count,groups_import_complete,groups_preview_at,groups_preview_scanned_count,groups_preview_total,groups_preview_complete,groups_importing,groups_import_started_at,services_import_page,services_import_total,services_import_created_count,services_import_updated_count,services_import_skipped_count,services_import_complete,services_preview_at,services_preview_scanned_count,services_preview_total,services_preview_complete,services_importing,services_import_started_at,calendar_import_page,calendar_import_total,calendar_import_created_count,calendar_import_updated_count,calendar_import_skipped_count,calendar_import_complete,calendar_preview_at,calendar_preview_scanned_count,calendar_preview_total,calendar_preview_complete,calendar_preview_start_date::text,calendar_preview_end_date::text,calendar_import_start_date::text,calendar_import_end_date::text,calendar_importing,calendar_import_started_at,calendar_export_calendar_id,calendar_export_organizer_id,calendar_export_preview_at,calendar_export_preview_rows,calendar_export_page,calendar_export_created_count,calendar_export_updated_count,calendar_export_skipped_count,calendar_export_complete,songs_import_page,songs_import_total,songs_import_created_count,songs_import_updated_count,songs_import_skipped_count,songs_import_complete,songs_preview_at,songs_preview_ids,songs_preview_fingerprint,songs_preview_complete,songs_preview_count,songs_imported_count,songs_last_import_at,songs_importing,songs_import_started_at,people_flows_import_page,people_flows_import_total,people_flows_import_created_count,people_flows_import_updated_count,people_flows_import_skipped_count,people_flows_import_complete,people_flows_preview_at,people_flows_preview_ids,people_flows_preview_fingerprints,people_flows_preview_complete,people_flows_preview_count,people_flows_imported_count,people_flows_last_import_at,people_flows_importing,people_flows_import_started_at,updated_at FROM elvanto_sync_settings WHERE department_id=$1", [departmentId]);
      return result.rows[0] ?? null;
    }
    async function statusError(departmentId: string, message: string) {
      await pool!.query("UPDATE churchtools_sync_settings SET last_sync_error=$2,updated_at=now() WHERE department_id=$1", [departmentId, message.slice(0, 1000)]);
    }
    async function run(departmentId: string) {
      if (!pool || !isDatabaseReady()) throw new Error("The database is unavailable.");
      if (running.has(departmentId)) throw new Error("A ChurchTools sync is already running.");
      running.add(departmentId);
      try {
        const config = await settings(departmentId);
        if (!config) throw new Error("Configure the ChurchTools connection first.");
        if (!config.enabled) throw new Error("ChurchTools sync is disabled.");
        await pool.query("UPDATE churchtools_sync_settings SET last_sync_attempt_at=now() WHERE department_id=$1", [departmentId]);
        const token = decrypt(config.encrypted_login_token);
        const from = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
        const to = new Date(Date.now() + 400 * 86400000).toISOString().slice(0, 10);
        const [people, groups, events, resourceResult] = await Promise.all([
          list(config.instance_url, token, "persons"), list(config.instance_url, token, "groups"),
          readEventIndex("events?from=" + from + "&to=" + to + "&include=eventServices",
            path => get(config.instance_url, token, path), rows, idOf),
          listComplete(config.instance_url, token, "resources"),
        ]);
        if (!resourceResult.complete) throw new Error("ChurchTools returned an incomplete resource list.");
        const resources = resourceResult.items;
        let bookingHistory: ChurchToolsBookingHistory[] | null = null;
        let bookingError: string | null = null;
        try {
          bookingHistory = await listChurchToolsBookingHistory(config, token, resources, from, to);
        } catch (error) {
          bookingError = `Could not synchronize ChurchTools resource bookings: ${error instanceof Error ? error.message : "Unknown error."}`;
        }
        const visibilityStatuses = groups.some(group => groupSourceId(group.id) && groupSourceGuid(group.guid))
          ? await groupVisibilityStatuses(config.instance_url, token) : new Map();
        const visibilityObservations = await mapConcurrent(uniqueGroupVisibilityRows(groups, visibilityStatuses), 6, observation =>
          groupVisibilityObservation(config.instance_url, observation, visibilityStatuses));
        const listedGroupIds = groups.map(idOf).filter(Boolean);
        const { rows: omittedPublicGroups } = await pool.query<{ group_id: string; source_group_id: string; source_group_guid: string }>(`
          SELECT group_id,source_group_id,source_group_guid::text FROM churchtools_migration_group_visibility
           WHERE department_id=$1 AND instance_url=$2 AND source_visibility='public' AND source_lifecycle='active'
             AND public_name IS NOT NULL AND source_group_id<>ALL($3::text[])`, [departmentId, config.instance_url, listedGroupIds]);
        // An anonymous denial can revoke an earlier proof without a new authenticated group record.
        const deniedPublicGroups = await mapConcurrent(omittedPublicGroups, 6, async group => {
          const projection = await readChurchToolsGroupPublicProjection(config.instance_url, group.source_group_id);
          return projection === null ? group : null;
        });
        const groupMembers = await mapConcurrent(groups, 8, async (group) => {
          const sourceId = idOf(group);
          if (!sourceId) return null;
          const embedded = Array.isArray(group.members) ? group.members : Array.isArray(group.persons) ? group.persons : null;
          if (embedded) return embedded as JsonObject[];
          try { return await list(config.instance_url, token, `groups/${encodeURIComponent(sourceId)}/members`); }
          catch (error) {
            if (error instanceof Error && error.message.includes("HTTP 404")) throw new Error(`ChurchTools did not return a member list for group “${firstText(group.name, group.title) || sourceId}”. Check the API path and group read permissions.`);
            throw error;
          }
        });
        const departmentProfile = await pool!.query<{ time_zone: string }>("SELECT time_zone FROM departments WHERE id=$1", [departmentId]);
        const movedEventIds = new Set<string>();
        const emptyRosterConflicts = new Set<string>();
        const partialRosterIds = new Set<string>();
        const withoutIndexRoster = new Set(events.filter(row =>
          !Array.isArray(row.eventServices ?? row.event_services ?? row.services)).map(row => idOf(row)));
        const detailedEvents = await readChurchToolsEventAssignments(config, token, events, emptyRosterConflicts, partialRosterIds);
        // An omitted index cannot confirm an empty detail. Check the saved roster under
        // the event lock. Explicit withdrawal rows still count as a supplied roster.
        const uncertainEmpty = new Set(detailedEvents.filter(row => row.isCanceled !== true &&
          withoutIndexRoster.has(idOf(row)) && !churchToolsAssignments(row).length).map(row => idOf(row)));
        const serviceCatalog = await churchToolsEventRoles(config, token, detailedEvents);

        const missingServiceIds = new Set(detailedEvents
          .filter(row => row.isCanceled !== true && partialRosterIds.has(idOf(row))).map(row => idOf(row)));
        const staffedEvents = detailedEvents.map(row => {
          // Never replace a saved roster with a partial list. Do not defer privacy changes.
          const active = churchToolsAssignments(row).filter(item => item.isValid !== false);
          const known = active.filter(item => {
            const service = String(item.serviceId ?? item.service?.id ?? "");
            return isConcealedChurchToolsPerson(item.person) || !service || inlineServiceName(item) || serviceCatalog.roles.has(service) || firstText(item.title);
          });
          if (known.length === active.length) return row;
          partialRosterIds.add(idOf(row));
          if (row.isCanceled !== true) missingServiceIds.add(idOf(row));
          // Dropping an unnamed slot must not turn a duplicate ID into a trusted assignment.
          const unique = uniqueChurchToolsStaffingRefs(active.map(item => ({ ref: churchToolsStaffingAssignmentId(item.id) })));
          return { ...row, eventServices: known.map(item => {
            const ref = churchToolsStaffingAssignmentId(item.id);
            return ref && !unique.has(ref) ? { ...item, id: undefined } : item;
          }) };
        });
        const embeddedSongs: AgendaItem[] = [];
        const responsibilities = new WeakMap<object, unknown>();
        const services = mapEvents(staffedEvents, departmentProfile.rows[0]?.time_zone ?? "Europe/Zurich",
          serviceCatalog.roles, !serviceCatalog.limited, undefined, serviceCatalog.groups, embeddedSongs, responsibilities);
        const protectedAgenda = await churchToolsAgendaGrantLookup(pool, config, token, staffedEvents, false);
        const assignmentsByEvent = new Map(staffedEvents.map(event => [idOf(event), churchToolsAssignments(event)]));
        let skippedAmbiguousRoster = 0;
        let unmatchedPositions = 0;
        const appendedRefs: { id: string; refs: string[] }[] = [];
        const appendedEvents: { id: string; title: string; date: string; time: string; roles: string[]; roleDetails: { name: string; category: string }[] }[] = [];
        let staffing;
        let mixedEventsForReview = 0;
        const reviewEvents: { id: string; title: string; date: string; time: string; unmatched: number; roles?: { name: string; category?: string; count: number }[] }[] = [];
        let groupVisibilityChanged = false;
        let bookingCount = 0;
        const db = await pool.connect();
        try {
          await db.query("BEGIN");
          if (!await deps.lockDepartmentForWrite(db, departmentId)) throw new Error("This location is read-only.");
          const personMap = new Map<string, string>();
          const emailCounts = new Map<string, number>();
          for (const person of people) {
            const key = firstText(person.email, person.emailAddress).toLowerCase();
            if (key) emailCounts.set(key, (emailCounts.get(key) ?? 0) + 1);
          }
          const connection = await db.query("SELECT 1 FROM churchtools_sync_settings WHERE department_id=$1 AND instance_url=$2 AND encrypted_login_token=$3 AND enabled FOR SHARE",
            [departmentId, config.instance_url, config.encrypted_login_token]);
          if (!connection.rowCount) throw new Error("The ChurchTools connection changed during sync. Run the sync again.");
          // Match staffingContacts' instance-scoped identity before considering legacy IDs or email.
          const proofs = people.length ? (await db.query<{
            source_person_id: string; instance_url: string; contact_id: string;
            archived: boolean; direct_id: string | null;
          }>(`SELECT proof.source_person_id, proof.instance_url, proof.contact_id, person.archived_at IS NOT NULL AS archived,
              CASE WHEN person.source_system='churchtools' THEN person.source_id END AS direct_id
            FROM churchtools_migration_person_provenance proof
            JOIN contacts person ON person.department_id=proof.department_id AND person.id=proof.contact_id
            WHERE proof.department_id=$1 AND (proof.instance_url=$2 OR person.source_system='churchtools')
            ORDER BY person.id FOR SHARE OF proof, person`, [departmentId, config.instance_url])).rows : [];
          const reviewed = new Map(proofs.filter(row => row.instance_url === config.instance_url)
            .map(row => [row.source_person_id, row]));
          const unrelated = new Set(proofs.filter(row => row.direct_id &&
            (row.instance_url !== config.instance_url || row.direct_id !== row.source_person_id)).map(row => row.direct_id));
          for (const person of people) {
            const sourceId = idOf(person);
            if (!sourceId) continue;
            const proof = reviewed.get(sourceId);
            if (proof && proof.direct_id !== sourceId) {
              if (!proof.archived) personMap.set(sourceId, proof.contact_id);
              continue;
            }
            if (unrelated.has(sourceId)) {
              throw new Error("A contact is linked to a different ChurchTools source. Review the connection and person links before syncing.");
            }
            const first = firstText(person.firstName, person.first_name, person.firstname, person.givenName) || "ChurchTools";
            const last = firstText(person.lastName, person.last_name, person.lastname, person.familyName) || ("Person " + sourceId);
            const email = firstText(person.email, person.emailAddress) || null;
            const phone = firstText(person.mobile, person.phonePrivate, person.phoneWork, person.phone) || null;
            // Shared mailboxes do not identify a volunteer. An existing source link takes
            // precedence, and a reviewed migration must never be claimed by email.
            const matchEmail = email && emailCounts.get(email.toLowerCase()) === 1 ? email : null;
            const { rows: matches } = await db.query<{ id: string; archived: boolean; linked: boolean }>(`
              SELECT person.id, person.archived_at IS NOT NULL AS archived,
                     person.source_system IS NOT NULL AS linked
              FROM contacts person WHERE person.department_id=$1 AND (
                (person.source_system='churchtools' AND person.source_id=$2)
                OR (person.source_system IS NULL AND person.archived_at IS NULL AND $3::text IS NOT NULL
                    AND lower(person.email)=lower($3)
                    AND NOT EXISTS (SELECT 1 FROM churchtools_migration_person_provenance proof WHERE proof.contact_id=person.id)))
              ORDER BY person.source_system IS NULL, person.archived_at IS NOT NULL, person.id
              LIMIT 2 FOR UPDATE OF person`, [departmentId, sourceId, matchEmail]);
            const [firstMatch, secondMatch] = matches;
            if (firstMatch?.archived) continue;
            if (secondMatch?.linked && !secondMatch.archived) {
              throw new Error("Multiple active contacts have the same ChurchTools person ID. Resolve duplicate links before syncing.");
            }
            let localId: string;
            if (firstMatch && (firstMatch.linked || !secondMatch)) {
              localId = firstMatch.id;
              await db.query("UPDATE contacts SET first_name=$3,last_name=$4,email=$5,phone=$6,source_system='churchtools',source_id=$7,updated_at=now() WHERE id=$1 AND department_id=$2", [localId, departmentId, first, last, email, phone, sourceId]);
            } else {
              const inserted = await db.query<{ id: string }>("INSERT INTO contacts (id,department_id,first_name,last_name,email,phone,status,source_system,source_id) VALUES (gen_random_uuid(),$1,$2,$3,$4,$5,'member','churchtools',$6) RETURNING id", [departmentId, first, last, email, phone, sourceId]);
              localId = inserted.rows[0].id;
            }
            personMap.set(sourceId, localId);
          }
          if (people.length) await db.query(`DELETE FROM contacts person WHERE department_id=$1 AND source_system='churchtools' AND source_id<>ALL($2::text[])
            AND NOT EXISTS (SELECT 1 FROM churchtools_migration_person_provenance proof WHERE proof.contact_id=person.id)
            AND NOT EXISTS (SELECT 1 FROM churchtools_migration_membership_details membership WHERE membership.department_id=$1 AND membership.contact_id=person.id)`, [departmentId, people.map(idOf).filter(Boolean)]);
          const archivedGroups = await db.query<{ group_id: string }>(
            "SELECT DISTINCT group_id FROM churchtools_migration_membership_details WHERE department_id=$1", [departmentId],
          );
          const groupsWithDetailedMemberships = new Set(archivedGroups.rows.map((row) => row.group_id));
          const { rows: nativeGroups } = await db.query<{ id: string; source_group_id: string; source_group_guid: string }>(`
            SELECT local.id,structure.source_group_id,structure.source_group_guid::text
              FROM churchtools_migration_group_structure structure
              JOIN church_groups local ON local.department_id=structure.department_id AND local.id=structure.group_id
              JOIN churchtools_migration_links link ON link.department_id=local.department_id AND link.local_record_id=local.id
                AND link.area='group' AND link.source_id=structure.source_group_id
             WHERE structure.department_id=$1 AND structure.instance_url=$2 AND local.source_system IS NULL
             ORDER BY local.id FOR UPDATE OF local`, [departmentId, config.instance_url]);
          const nativeGroupsBySource = new Map(nativeGroups.map(group => [group.source_group_id, group]));
          for (const [groupIndex, group] of groups.entries()) {
            const sourceId = idOf(group); const name = firstText(group.name, group.title);
            if (!sourceId || !name) continue;
            const observation = visibilityObservations[groupIndex];
            const nativeGroup = nativeGroupsBySource.get(sourceId);
            if (nativeGroup) {
              if (observation?.guid === nativeGroup.source_group_guid) {
                const changed = await importChurchToolsGroupVisibility(db, departmentId, nativeGroup.id, config.instance_url, observation);
                if (changed) groupVisibilityChanged = true;
              }
              continue;
            }
            const description = firstText(group.description, group.information, group.note).slice(0, 1000);
            const groupType = churchToolsGroupType(group);
            const found = await db.query<{ id: string; instance_url: string | null; source_group_guid: string | null }>(`
              SELECT grp.id,policy.instance_url,policy.source_group_guid::text
                FROM church_groups grp LEFT JOIN churchtools_migration_group_visibility policy
                  ON policy.department_id=grp.department_id AND policy.group_id=grp.id
               WHERE grp.department_id=$1 AND grp.source_system='churchtools' AND grp.source_id=$2 FOR UPDATE OF grp`,
            [departmentId, sourceId]);
            let groupId: string;
            let adopted = false;
            if (found.rowCount) {
              const existing = found.rows[0];
              if (existing.instance_url && (existing.instance_url !== config.instance_url || observation?.guid !== existing.source_group_guid)) continue;
              groupId = existing.id;
              await db.query(`UPDATE church_groups SET
                name=CASE WHEN visibility='public' AND visibility_local_override THEN name ELSE $3 END,
                description=CASE WHEN visibility='public' AND visibility_local_override THEN description ELSE $4 END,
                group_type=CASE WHEN $5<>'' THEN $5 ELSE group_type END,updated_at=now()
                WHERE id=$1 AND department_id=$2`, [groupId, departmentId, name.slice(0, 120), description, groupType]);
            } else {
              const matching = await db.query<{ id: string; visibility: string | null }>("SELECT id,visibility FROM church_groups WHERE department_id=$1 AND source_system IS NULL AND lower(name)=lower($2) ORDER BY created_at LIMIT 1 FOR UPDATE", [departmentId, name]);
              if (matching.rowCount) {
                if (matching.rows[0].visibility === "public") continue;
                groupId = matching.rows[0].id;
                adopted = true;
                await db.query("UPDATE church_groups SET name=$3,description=$4,group_type=CASE WHEN $6<>'' THEN $6 ELSE group_type END,source_system='churchtools',source_id=$5,visibility_local_override=TRUE,updated_at=now() WHERE id=$1 AND department_id=$2", [groupId, departmentId, name.slice(0, 120), description, sourceId, groupType]);
              } else {
                const inserted = await db.query<{ id: string }>("INSERT INTO church_groups (id,department_id,name,description,group_type,source_system,source_id) VALUES (gen_random_uuid(),$1,$2,$3,$4,'churchtools',$5) RETURNING id", [departmentId, name.slice(0, 120), description, groupType, sourceId]);
                groupId = inserted.rows[0].id;
              }
            }
            if (observation && !adopted) {
              const changed = await importChurchToolsGroupVisibility(db, departmentId, groupId, config.instance_url, observation);
              if (changed) groupVisibilityChanged = true;
            }
            const importedMembers = groupMembers[groupIndex];
            if (importedMembers !== null && !groupsWithDetailedMemberships.has(groupId)) {
              await db.query("DELETE FROM group_members WHERE group_id=$1", [groupId]);
              for (const member of importedMembers) {
                const personId = personIdOf(member);
                const contactId = personMap.get(personId);
                if (!contactId) continue;
                await db.query("INSERT INTO group_members (group_id,contact_id) VALUES ($1,$2) ON CONFLICT (group_id,contact_id) DO NOTHING", [groupId, contactId]);
              }
            }
          }
          for (const group of deniedPublicGroups) {
            if (!group) continue;
            const match = await db.query(`SELECT 1 FROM church_groups grp
              JOIN churchtools_migration_group_visibility policy ON policy.department_id=grp.department_id AND policy.group_id=grp.id
              WHERE grp.department_id=$1 AND grp.id=$2 AND policy.instance_url=$3 AND policy.source_group_id=$4
                AND policy.source_group_guid=$5 AND policy.source_visibility='public' AND policy.public_name IS NOT NULL
              FOR UPDATE OF grp`, [departmentId, group.group_id, config.instance_url, group.source_group_id, group.source_group_guid]);
            if (match.rowCount) {
              const changed = await importChurchToolsGroupVisibility(db, departmentId, group.group_id, config.instance_url, {
                sourceId: group.source_group_id, guid: group.source_group_guid, visibility: null, lifecycle: null, publicProjection: null,
              });
              if (changed) groupVisibilityChanged = true;
            }
          }
          if (listedGroupIds.length) await db.query(`DELETE FROM church_groups church_group WHERE department_id=$1 AND source_system='churchtools' AND source_id<>ALL($2::text[])
            AND NOT (visibility IS NOT DISTINCT FROM 'public' AND visibility_local_override)
            AND NOT EXISTS (SELECT 1 FROM churchtools_migration_group_visibility policy
                            WHERE policy.department_id=$1 AND policy.group_id=church_group.id
                              AND (policy.instance_url<>$3 OR policy.source_visibility='public'))
            AND NOT EXISTS (SELECT 1 FROM churchtools_migration_membership_details membership WHERE membership.department_id=$1 AND membership.group_id=church_group.id)`,
          [departmentId, listedGroupIds, config.instance_url]);
          const existingResources = await db.query<{ id: string }>(`SELECT id FROM bookable_resources
            WHERE department_id=$1 AND (source_system='churchtools' OR (source_system IS NULL AND lower(name)=ANY($2::text[]))) ORDER BY id`,
          [departmentId, resources.map(resource => firstText(resource.name, resource.title, resource.resourceName).toLowerCase())]);
          for (const resource of existingResources.rows) await lockResourceBookingKey(db, departmentId, resource.id);
          for (const resource of resources) {
            const sourceId = idOf(resource);
            const name = firstText(resource.name, resource.title, resource.resourceName);
            if (!sourceId || !name) continue;
            const typeName = firstText(resource.resourceType?.name, resource.type?.name, resource.type, resource.category);
            const location = firstText(resource.location?.name, resource.location, resource.place?.name, resource.place).slice(0, 160);
            const description = firstText(resource.description, resource.note, resource.information).slice(0, 1000);
            const capacityValue = Number(resource.capacity ?? resource.maxPersons ?? resource.max_persons);
            const capacity = Number.isInteger(capacityValue) && capacityValue > 0 && capacityValue <= 10000 ? capacityValue : null;
            const requiresApproval = resource.requiresApproval ?? resource.requires_approval ?? resource.approvalRequired ?? resource.mustBeConfirmed;
            const active = resource.active !== false && resource.archived !== true && resource.isArchived !== true;
            const existing = await db.query<{ id: string }>("SELECT id FROM bookable_resources WHERE department_id=$1 AND source_system='churchtools' AND source_id=$2 FOR UPDATE", [departmentId, sourceId]);
            const matching = existing.rowCount ? existing : await db.query<{ id: string }>("SELECT id FROM bookable_resources WHERE department_id=$1 AND source_system IS NULL AND lower(name)=lower($2) ORDER BY created_at LIMIT 1 FOR UPDATE", [departmentId, name]);
            const values = [departmentId, name.slice(0, 120), resourceCategory({ ...resource, category: typeName }), description, location, capacity, requiresApproval === undefined ? true : Boolean(requiresApproval), active, sourceId];
            if (matching.rowCount) await db.query("UPDATE bookable_resources SET name=$3,category=$4,description=$5,location=$6,capacity=$7,requires_approval=$8,active=$9,source_system='churchtools',source_id=$10,updated_at=now() WHERE id=$1 AND department_id=$2", [matching.rows[0].id, departmentId, ...values.slice(1)]);
            else await db.query("INSERT INTO bookable_resources (id,department_id,name,category,description,location,capacity,requires_approval,active,source_system,source_id) VALUES (gen_random_uuid(),$1,$2,$3,$4,$5,$6,$7,$8,'churchtools',$9)", values);
          }
          if (resources.length) {
            await db.query("UPDATE bookable_resources SET active=false,updated_at=now() WHERE department_id=$1 AND source_system='churchtools' AND source_id<>ALL($2::text[]) AND active", [departmentId, resources.map(idOf).filter(Boolean)]);
          }
          if (bookingHistory) bookingCount = await syncChurchToolsResourceBookings(db, departmentId, config.instance_url, resources.map(idOf).filter(Boolean),
            bookingHistory, from, to, departmentProfile.rows[0]?.time_zone ?? "Europe/Zurich");
          if (embeddedSongs.length) {
            const linked = await resolveChurchToolsAgendaSongs(db, departmentId, config.instance_url, embeddedSongs);
            linked.forEach((plan, index) => {
              const target = embeddedSongs[index].plan;
              // The resolver removes zero duration when the catalog song is unavailable.
              if (target.durationMinutes === 0 && plan.durationMinutes === undefined) delete target.durationMinutes;
              Object.assign(target, plan);
            });
          }
          const rosterContacts = await staffingContacts(db, departmentId, config.instance_url,
            [...new Set(services.flatMap(event => event.positions.flatMap(slot => slot.personId ? [slot.personId] : [])))]);
          const verifiedAgendaPeople = await verifiedAgendaGroupContacts(db, departmentId, config.instance_url,
            [...protectedAgenda.grants.values()].flatMap(grants => [...grants.values()]));
          for (const event of services) {
            const assignmentRefs = event.positions.map(position => ({ ref: churchToolsStaffingRef(config.instance_url, event.sourceId, position.sourceAssignmentId) }));
            const uniqueRefs = uniqueChurchToolsStaffingRefs(assignmentRefs);
            const positions = event.positions.map(({ personId, sourceAssignmentId: _sourceAssignmentId, sourceServiceId, sourceConcealed, ...position }, index) => {
              const contactId = personId ? rosterContacts.get(personId) ?? undefined : undefined;
              const { ref } = assignmentRefs[index];
              const assignmentRef = ref && uniqueRefs.has(ref) ? ref : undefined;
              return { ...position, churchToolsManaged: true, ...(contactId ? { contactId } : {}),
                ...unresolvedAssignment(personId, contactId, position.sourceAssigneeName),
                ...(assignmentRef ? { churchToolsStaffingRef: assignmentRef } : {}),
                ...churchToolsStaffingIdentity(config.instance_url, { sourceServiceId, sourceConcealed },
                  !personId || contactId || position.sourceAssigneeName ? assignmentRef : undefined) };
            });
            const { rows: [migrated] } = await db.query<{ id: string; title: string; date: string; time: string; positions: StoredChurchToolsStaffingPosition[] }>(`
              SELECT local.id,local.title,local.event_date::text AS date,
                     CASE WHEN local.is_all_day THEN '' ELSE to_char(local.start_time,'HH24:MI') END AS time,
                     local.positions FROM churchtools_service_event_provenance provenance
              JOIN service_events local ON local.id=provenance.event_id AND local.department_id=provenance.department_id
              WHERE provenance.department_id=$1 AND provenance.instance_url=$2 AND provenance.source_event_id=$3
              FOR UPDATE OF local`, [departmentId, config.instance_url, event.sourceId]);
            if (migrated) {
              await applyChurchToolsEventCancellation(db, departmentId, migrated.id, event.cancelled);
              const moved = !event.cancelled && migrated.date !== event.date;
              if (moved) movedEventIds.add(migrated.id);
              if (uncertainEmpty.has(event.sourceId) && migrated.positions?.some(slot => slot.churchToolsManaged)) {
                emptyRosterConflicts.add(event.sourceId);
                continue;
              }
              if (moved || partialRosterIds.has(event.sourceId)) {
                await redactPartialRoster(db, departmentId, migrated.id, migrated.positions ?? [],
                  assignmentsByEvent.get(event.sourceId) ?? [], config.instance_url, event.sourceId);
                continue;
              }
              await saveChurchToolsEventResponsibles(db, departmentId, migrated.id, config.instance_url, event.sourceResponsiblePersonIds, personMap);
              // Reviewed migration events may include local overrides alongside upstream slots.
              const grants = protectedAgenda.grants.get(event.sourceId);
              const syncedPositions = positions.map((position, index) => {
                const source = event.positions[index];
                const grant = grants?.get(source.sourceAssignmentId ?? "");
                const trusted = grant?.sourcePersonId === source.personId && source.personId ? verifiedAgendaPeople.get(source.personId) : undefined;
                return { ...position, ...(trusted ? { contactId: trusted } : {}), churchToolsManaged: true,
                  ...agendaGroupProof(grant, config.instance_url, source.personId, trusted) };
              });
              const previous = migrated.positions ?? [];
              const sourceOwnsRoster = previous.every(position => position.churchToolsManaged === true);
              let next: StoredChurchToolsStaffingPosition[] = syncedPositions;
              if (!sourceOwnsRoster) {
                const verifiedScope = { instanceUrl: config.instance_url, sourceEventId: event.sourceId };
                const mixed = reviewManagedChurchToolsStaffing(previous, syncedPositions, !event.cancelled, verifiedScope);
                next = mixed.positions;
                const added = next.slice(previous.length);
                if (added.length) {
                  appendedRefs.push({ id: migrated.id, refs: added.map(position => position.churchToolsStaffingRef!) });
                  appendedEvents.push({ id: migrated.id, title: migrated.title, date: migrated.date, time: migrated.time,
                    roles: added.map(position => position.name),
                    roleDetails: added.map(position => ({ name: position.name, category: position.category ?? "" })) });
                }
                if (mixed.unmatched && !event.cancelled) {
                  unmatchedPositions += mixed.unmatched;
                  mixedEventsForReview++;
                  // Only catalog labels are safe here. Legacy position names can contain personal data.
                  const applied = new Set(next);
                  const counts = new Map<string, { name: string; category?: string; count: number }>();
                  syncedPositions.forEach((slot, index) => {
                    if (applied.has(slot)) return;
                    const serviceId = event.positions[index].sourceServiceId;
                    const catalogRole = serviceId ? serviceCatalog.roles.get(serviceId) : undefined;
                    const name = catalogRole?.name?.trim().slice(0, 160);
                    const category = catalogRole?.category?.trim().slice(0, 80);
                    if (!name) return;
                    const key = JSON.stringify([category, name]);
                    const group = counts.get(key) ?? { name, ...(category ? { category } : {}), count: 0 };
                    group.count++;
                    counts.set(key, group);
                  });
                  const roles = [...counts.values()];
                  reviewEvents.push({
                    ...(roles.length ? { roles } : {}),
                    id: migrated.id, title: migrated.title, date: migrated.date, time: migrated.time, unmatched: mixed.unmatched,
                  });
                }
                const active = (assignmentsByEvent.get(event.sourceId) ?? []).filter(assignment => assignment.isValid !== false);
                const unique = uniqueChurchToolsStaffingRefs(active.map(assignment => ({ ref: churchToolsStaffingRef(config.instance_url, event.sourceId, assignment.id) })));
                const included = new Set(syncedPositions.map(position => position.churchToolsStaffingRef));
                const concealed = active.flatMap(assignment => {
                  if (!isConcealedChurchToolsPerson(assignment.person)) return [];
                  const ref = churchToolsStaffingRef(config.instance_url, event.sourceId, assignment.id);
                  return ref && unique.has(ref) && !included.has(ref) ? [{ ref, concealed: true }] : [];
                });
                if (concealed.length) next = reconcileChurchToolsStaffing(next, concealed, false, verifiedScope).positions;
              }
              const updated = await db.query(`UPDATE service_events SET positions=$3::jsonb,updated_at=now()
                WHERE id=$1 AND department_id=$2 AND cancelled_at IS NULL AND positions IS DISTINCT FROM $3::jsonb`,
              [migrated.id, departmentId, JSON.stringify(next)]);
              if (updated.rowCount) {
                await clearStaleChurchToolsStaffingResponses(db, migrated.id, previous, next);
                await queueChurchToolsMappedStaffingWatchChanges(db, { departmentId, eventId: migrated.id, previous, next });
              }
              if (protectedAgenda.protectedIds.has(event.sourceId)) {
                // Locally edited rosters retain their assignments, but can lose an expired source grant.
                await db.query(`UPDATE service_events event SET positions=(
                  SELECT jsonb_agg(CASE WHEN slot ? 'churchToolsAgendaGroup' AND NOT EXISTS (
                    SELECT 1 FROM jsonb_array_elements($3::jsonb) verified
                     WHERE verified->'churchToolsAgendaGroup'=slot->'churchToolsAgendaGroup' AND verified->>'name'=slot->>'name'
                  ) THEN slot-'churchToolsAgendaGroup' ELSE slot END ORDER BY index)
                  FROM jsonb_array_elements(event.positions) WITH ORDINALITY entry(slot,index))
                  WHERE event.id=$1 AND event.department_id=$2 AND EXISTS (
                    SELECT 1 FROM jsonb_array_elements(event.positions) current WHERE current ? 'churchToolsAgendaGroup'
                  )`, [migrated.id, departmentId, JSON.stringify(syncedPositions)]);
              }
              continue;
            }
            const found = await db.query<{ id: string; positions: StoredChurchToolsStaffingPosition[]; already_linked: boolean }>(
              `SELECT e.id,e.positions,EXISTS (
                 SELECT 1 FROM churchtools_service_event_provenance p
                 WHERE p.event_id=e.id AND p.department_id=e.department_id
               ) AS already_linked
               FROM service_events e WHERE e.department_id=$1 AND e.source_system='churchtools' AND e.source_id=$2 FOR UPDATE OF e`,
              [departmentId, event.sourceId]);
            // The verified source pair was handled above. Never let a legacy ID
            // overwrite a migrated event tied to another source or connection.
            if (found.rows.some(row => row.already_linked)) {
              skippedAmbiguousRoster++;
              continue;
            }
            // Resolve cues against the roster being saved, after song resolution and the row lock.
            if (uncertainEmpty.has(event.sourceId) && found.rows[0]?.positions?.length) {
              emptyRosterConflicts.add(event.sourceId);
              partialRosterIds.add(event.sourceId);
            }
            const preserveRoster = partialRosterIds.has(event.sourceId);
            const roleNames = (preserveRoster && found.rowCount ? found.rows[0].positions ?? [] : positions)
              .map(slot => slot.name);
            for (const cue of event.timePlan) {
              const responsible = responsibilities.get(cue);
              if (responsible) applyAgendaResponsibility(cue, responsible, roleNames);
            }
            const data = [departmentId, event.title.slice(0, 160), event.date, event.isAllDay ?? false, event.start, event.end, event.location.slice(0, 160), event.description, event.room.slice(0, 160), JSON.stringify(positions), event.hasEmbeddedAgenda ? JSON.stringify(event.timePlan) : null, event.sourceId];
            if (found.rowCount) {
              // A partial roster must not freeze schedule changes or invalidate saved duty replies.

              await db.query(`UPDATE service_events SET title=$3,kind='service',event_date=$4,is_all_day=$5,
                start_time=$6,end_time=$7,location=$8,description=$9,room=$10,
                positions=CASE WHEN $13::boolean THEN positions ELSE $11::jsonb END,
                time_plan=COALESCE($12::jsonb,time_plan),updated_at=now() WHERE id=$1 AND department_id=$2`,
                [found.rows[0].id, departmentId, ...data.slice(1, 11), preserveRoster]);
              await applyChurchToolsEventCancellation(db, departmentId, found.rows[0].id, event.cancelled);
              await saveChurchToolsEventResponsibles(db, departmentId, found.rows[0].id, config.instance_url, event.sourceResponsiblePersonIds, personMap);
              if (preserveRoster) {
                await redactPartialRoster(db, departmentId, found.rows[0].id, found.rows[0].positions ?? [],
                  assignmentsByEvent.get(event.sourceId) ?? [], config.instance_url, event.sourceId);
                continue;
              }
              const previous = found.rows[0].positions ?? [];
              await clearStaleChurchToolsStaffingResponses(db, found.rows[0].id, previous, positions);
              await queueChurchToolsMappedStaffingWatchChanges(db, { departmentId, eventId: found.rows[0].id, previous, next: positions });
            } else {
              const matching = await db.query<{ id: string; has_roster: boolean; already_linked: boolean }>(`
                SELECT event.id,event.positions IS DISTINCT FROM '[]'::jsonb AS has_roster,
                  EXISTS (SELECT 1 FROM churchtools_service_event_provenance provenance
                    WHERE provenance.department_id=event.department_id AND provenance.event_id=event.id) AS already_linked
                FROM service_events event
                WHERE event.department_id=$1 AND event.source_system IS NULL AND lower(event.title)=lower($2)
                  AND event.event_date=$3 AND event.start_time=$4
                ORDER BY event.created_at LIMIT 2 FOR UPDATE OF event`, [departmentId, event.title.slice(0, 160), event.date, event.start]);
              if (matching.rows.length > 1 || matching.rows[0]?.has_roster || matching.rows[0]?.already_linked) {
                skippedAmbiguousRoster++;
                continue;
              }
              if (matching.rowCount && (event.cancelled === true || partialRosterIds.has(event.sourceId))) continue;
              if (matching.rowCount) await db.query("UPDATE service_events SET title=$3,kind='service',event_date=$4,is_all_day=$5,start_time=$6,end_time=$7,location=$8,description=$9,room=$10,positions=$11::jsonb,time_plan=COALESCE($12::jsonb,time_plan),source_system='churchtools',source_id=$13,updated_at=now() WHERE id=$1 AND department_id=$2", [matching.rows[0].id, departmentId, ...data.slice(1)]);
              if (matching.rowCount) {
                await applyChurchToolsEventCancellation(db, departmentId, matching.rows[0].id, event.cancelled);
                await saveChurchToolsEventResponsibles(db, departmentId, matching.rows[0].id, config.instance_url, event.sourceResponsiblePersonIds, personMap);
              } else {
                const { rows: [inserted] } = await db.query<{ id: string }>("INSERT INTO service_events (id,department_id,title,kind,event_date,is_all_day,start_time,end_time,location,description,room,positions,time_plan,source_system,source_id) VALUES (gen_random_uuid(),$1,$2,'service',$3,$4,$5,$6,$7,$8,$9,$10::jsonb,COALESCE($11::jsonb,'[]'::jsonb),'churchtools',$12) RETURNING id", data);
                await applyChurchToolsEventCancellation(db, departmentId, inserted.id, event.cancelled);
                await saveChurchToolsEventResponsibles(db, departmentId, inserted.id, config.instance_url, event.sourceResponsiblePersonIds, personMap);
              }
            }
          }
          const activeServices = services.filter(event => !event.cancelled);
          const movedEvents = movedEventIds.size ? (await db.query(`${visibleStaffingConflictSql}
            AND e.id=ANY($3::uuid[]) ORDER BY date,time,e.id`,
            [departmentId, config.instance_url, [...movedEventIds]])).rows : [];
          const emptyRosterEvents = emptyRosterConflicts.size ? (await db.query(`${visibleStaffingConflictSql}
            AND COALESCE(p.source_event_id,e.source_id)=ANY($3::text[]) ORDER BY date,time,e.id`,
            [departmentId, config.instance_url, [...emptyRosterConflicts]])).rows : [];
          const missingServiceEvents = missingServiceIds.size ? (await db.query(`${visibleStaffingConflictSql}
            AND COALESCE(p.source_event_id,e.source_id)=ANY($3::text[]) ORDER BY date,time,e.id`,
            [departmentId, config.instance_url, [...missingServiceIds]])).rows : [];
          staffing = {
            ...(movedEvents.length ? { movedEvents } : {}),
            missingServiceEvents, missingServiceCount: missingServiceIds.size,
            emptyRosterEvents,
            emptyRosterConflicts: emptyRosterConflicts.size, skippedAmbiguousRoster, unmatchedPositions, mixedEventsForReview, reviewEvents,
            positions: activeServices.reduce((count, event) => count + event.positions.length, 0),
            eventsWithPositions: activeServices.filter(event => event.positions.length > 0).length,
            eventsChecked: activeServices.length,
            breakdown: staffingBreakdown(activeServices),
          };
          // Persist counts, IDs and verified role labels with the roster. Resolve current local event titles when viewing settings.
          await db.query(`UPDATE churchtools_sync_settings SET last_sync_at=clock_timestamp(),last_sync_error=NULL,
            people_count=$2,group_count=$3,service_count=$4,last_staffing_summary=$5::jsonb,updated_at=clock_timestamp()
            WHERE department_id=$1`, [departmentId, people.length, groups.length, services.length,
            JSON.stringify({ ...staffing, appendedRefs, ...(movedEvents.length ? { movedEvents: movedEvents.map(event => event.id) } : {}), missingServiceEvents: missingServiceEvents.map(event => event.id), emptyRosterEvents: emptyRosterEvents.map(event => event.id), reviewEvents: reviewEvents.map(({ id, unmatched, roles }) => ({ id, unmatched, roles })) })]);
          await db.query("COMMIT");
        } catch (error) { await db.query("ROLLBACK"); throw error; }
        finally { db.release(); }
        if (groupVisibilityChanged) deps.realtime.publish("core:groups:changed", departmentId, { action: "group-visibility-changed" });
        deps.realtime.publish("core:resources:changed", departmentId, { action: "churchtools-sync" });
        deps.realtime.publish("module:resource-scheduler:changed", departmentId, { action: "churchtools-sync" });
        if (bookingError) throw new Error(bookingError);
        return { people: people.length, groups: groups.length, services: services.length, resources: resources.length, bookings: bookingCount,
          staffing: { ...staffing, appendedEvents, reviewEvents: reviewEvents.slice(0, 50), reviewTotal: reviewEvents.length } };
      } catch (error) {
        await statusError(departmentId, error instanceof Error ? error.message : "Sync failed.");
        throw error;
      } finally { running.delete(departmentId); }
    }

    if (integration === "churchtools") {
    routes.post<{ Body: { startDate: string; endDate: string; includePersonStatuses?: boolean; personStatusMappings?: PersonStatusMapping[]; includePersonLocations?: boolean; includeBookingHistory?: boolean; includeSongCatalog?: boolean; includeEventAgendas?: boolean; includeAgendaGroupNotes?: boolean; includeMembershipDetails?: boolean; includeMembershipCustomFields?: boolean } }>("/api/modules/sync/churchtools/migration-preview", { schema: { body: { type: "object", additionalProperties: false, required: ["startDate", "endDate"], properties: { startDate: { type: "string", format: "date" }, endDate: { type: "string", format: "date" }, includePersonStatuses: { type: "boolean" }, personStatusMappings: personStatusMappingsSchema, includePersonLocations: { type: "boolean" }, includeBookingHistory: { type: "boolean" }, includeSongCatalog: { type: "boolean" }, includeEventAgendas: { type: "boolean" }, includeAgendaGroupNotes: { type: "boolean" }, includeMembershipDetails: { type: "boolean" }, includeMembershipCustomFields: { type: "boolean" } } } } }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      if (running.has(dept)) return reply.code(409).send({ error: "Wait for the scheduled ChurchTools sync to finish before previewing a migration." });
      const config = await settings(dept); if (!config) return reply.code(404).send({ error: "Configure ChurchTools before preparing a migration." });
      if (request.body.startDate > request.body.endDate) return reply.code(400).send({ error: "The migration start date must be on or before its end date." });
      if (request.body.personStatusMappings?.length && !request.body.includePersonStatuses)
        return reply.code(400).send({ error: "Enable People status mapping before selecting targets." });
      if (request.body.includeAgendaGroupNotes && !request.body.includeEventAgendas) return reply.code(400).send({ error: "Select event agendas before including restricted service-group notes." });
      if (request.body.includeMembershipCustomFields && !request.body.includeMembershipDetails) return reply.code(400).send({ error: "Select detailed memberships before including custom membership values." });
      running.add(dept);
      try {
        const token = decrypt(config.encrypted_login_token);
        const [peopleResult, groupsResult, resourcesResult, eventsResult, relationshipsPayload, songCatalog, membershipRoles] = await Promise.all([
          listComplete(config.instance_url, token, "persons"), listComplete(config.instance_url, token, "groups"), listComplete(config.instance_url, token, "resources"),
          request.body.includeEventAgendas
            ? listChurchToolsAgendaEvents(config, token, request.body.startDate, request.body.endDate)
            : listComplete(config.instance_url, token, `events?from=${encodeURIComponent(request.body.startDate)}&to=${encodeURIComponent(request.body.endDate)}&include=eventServices`),
          get(config.instance_url, token, "persons/relationships"),
          request.body.includeSongCatalog ? readChurchToolsSongCatalog((page, limit) => {
            const query = new URLSearchParams({ "include[]": "arrangements", page: String(page), limit: String(limit) });
            return get(config.instance_url, token, `songs?${query}`);
          }) : null,
          request.body.includeMembershipDetails ? get(config.instance_url, token, "group/roles").then(readChurchToolsGroupRoles) : null,
        ]);
        if (![peopleResult, groupsResult, resourcesResult, eventsResult].every((result) => result.complete)) return reply.code(413).send({ error: "At least one ChurchTools list exceeds the complete preview limit of 20,000 records. Narrow the migration date range and preview again." });
        const visibilityStatuses = groupsResult.items.some(group => groupSourceId(group.id) && groupSourceGuid(group.guid))
          ? await groupVisibilityStatuses(config.instance_url, token) : new Map();
        const visibilityObservations = uniqueGroupVisibilityRows(groupsResult.items, visibilityStatuses);
        const bookingHistory = request.body.includeBookingHistory
          ? await listChurchToolsBookingHistory(config, token, resourcesResult.items, request.body.startDate, request.body.endDate)
          : null;
        const existingBookings = bookingHistory?.length ? await pool!.query<{ source_id: string }>(
          "SELECT source_id FROM churchtools_migration_booking_history WHERE department_id=$1 AND instance_url=$2 AND start_date=$3 AND end_date=$4",
          [dept, config.instance_url, request.body.startDate, request.body.endDate],
        ) : null;
        const existingBookingIds = new Set(existingBookings?.rows.map((row) => row.source_id));
        const localSongs = songCatalog?.length ? await pool!.query<{ source_id: string | null; title: string; authors: string }>(`
          SELECT song.title,song.authors,link.source_id FROM worship_songs song
          LEFT JOIN churchtools_migration_links link ON link.department_id=song.department_id AND link.area='song' AND link.local_record_id=song.id
          WHERE song.department_id=$1`, [dept]) : null;
        const songInstancePrefix = churchToolsSongCrosswalkId(config.instance_url, "");
        const linkedSongs = new Set((localSongs?.rows ?? []).filter((row) => row.source_id?.startsWith(songInstancePrefix)).map((row) => row.source_id));
        const songNameKey = (title: string, authors: string) => JSON.stringify([title.toLocaleLowerCase(), authors.toLocaleLowerCase()]);
        const localSongNames = new Set((localSongs?.rows ?? []).filter((row) => !row.source_id?.startsWith(songInstancePrefix)).map((row) => songNameKey(row.title, row.authors)));
        const relationshipRows = rows(relationshipsPayload);
        if (relationshipRows.length > 200000) return reply.code(413).send({ error: "ChurchTools returned more than 200,000 person relationships. No migration preview was saved." });
        const relationshipsByPerson = churchToolsRelationshipsByPerson(relationshipRows);
        let detailedMembershipCount = 0;
        const memberResults = await mapConcurrent(groupsResult.items, 8, async (group) => {
          const sourceId = idOf(group); if (!sourceId) return { sourceId, members: [] as JsonObject[], complete: true };
          if (membershipRoles) {
            const definitions = request.body.includeMembershipCustomFields
              ? readChurchToolsMembershipFieldDefinitions(await get(config.instance_url, token, `groups/${encodeURIComponent(sourceId)}/memberfields`), sourceId)
              : undefined;
            const result = await readChurchToolsGroupMemberships((page, limit) => get(config.instance_url, token,
              `groups/${encodeURIComponent(sourceId)}/members?page=${page}&limit=${limit}`), membershipRoles, definitions);
            detailedMembershipCount += result.members.length + result.concealed;
            if (detailedMembershipCount > 50_000) throw new Error("ChurchTools returned more than 50,000 memberships for the location.");
            return { sourceId, members: [] as JsonObject[], complete: true, detailed: result.members, concealed: result.concealed };
          }
          const embedded = Array.isArray(group.members) ? group.members : Array.isArray(group.persons) ? group.persons : null;
          if (embedded) return { sourceId, members: embedded as JsonObject[], complete: true };
          const result = await listComplete(config.instance_url, token, `groups/${encodeURIComponent(sourceId)}/members`);
          return { sourceId, members: result.items, complete: result.complete };
        });
        if (memberResults.some((result) => !result.complete)) return reply.code(413).send({ error: "At least one ChurchTools group has more than 20,000 members. No migration preview was saved." });
        const membersByGroup = new Map(memberResults.map((result) => [result.sourceId, result]));
        const departmentProfile = await pool!.query<{ time_zone: string }>("SELECT time_zone FROM departments WHERE id=$1", [dept]);
        const timeZone = departmentProfile.rows[0]?.time_zone ?? "Europe/Zurich";
        const staffedEvents = await readChurchToolsEventAssignments(config, token, eventsResult.items);
        const serviceCatalog = await churchToolsEventRoles(config, token, staffedEvents);
        const omittedEnds: OmittedEventEnd[] = [];
        const events = mapEvents(staffedEvents, timeZone, serviceCatalog.roles, !serviceCatalog.limited, omittedEnds, serviceCatalog.groups);
        const protectedAgenda = await churchToolsAgendaGrantLookup(pool!, config, token, staffedEvents, request.body.includeAgendaGroupNotes === true);
        const agendaGroupNotes = request.body.includeAgendaGroupNotes ? { eligible: 0, skipped: 0 } : null;
        const mappedEvents = request.body.includeEventAgendas
          ? events.filter((event) => event.date >= request.body.startDate && event.date <= request.body.endDate)
          : events;
        if (request.body.includeEventAgendas && mappedEvents.length > 500) return reply.code(413).send({ error: "Narrow the migration date range to 500 events or fewer to review individual ChurchTools agendas." });
        const detailedAgendas = request.body.includeEventAgendas ? await mapConcurrent(mappedEvents, 6, async (event) => {
          try {
            const payload = await get(config.instance_url, token, `events/${encodeURIComponent(event.sourceId)}/agenda`);
            const agenda = normalizeChurchToolsAgenda(payload, event.sourceId, timeZone, event.positions.map((position) => position.name),
              event.isAllDay ? undefined : { date: event.date, time: event.start });
            if (agenda.items.length > 100) return { state: "oversized" as const, agenda: null };
            if (agenda.unsupported > 0 && agenda.items.length === 0) return { state: "unsupported" as const, agenda: null };
            const verifiedEvent = Array.isArray(payload.data?.eventIds) && payload.data.eventIds.some((id: unknown) => churchToolsAgendaSourceId(id) === event.sourceId);
            return { state: "available" as const, agenda, verifiedEvent };
          } catch (error) {
            if (error instanceof ChurchToolsReadError && error.status === 404) return { state: "missing" as const, agenda: null };
            if (error instanceof ChurchToolsReadError && error.status === 403) return { state: "forbidden" as const, agenda: null };
            throw error;
          }
        }) : null;
        const sourceAppointments = new Map<string, string | null>();
        for (const event of eventsResult.items) {
          const sourceId = typeof event.id === "number" && Number.isSafeInteger(event.id) && event.id > 0 ? String(event.id) : null;
          if (!sourceId) continue;
          const appointmentId = typeof event.appointmentId === "number" && Number.isSafeInteger(event.appointmentId)
            && event.appointmentId > 0 ? String(event.appointmentId) : null;
          sourceAppointments.set(sourceId, !sourceAppointments.has(sourceId) && event.isCanceled === false ? appointmentId : null);
        }
        const eventRecords = mappedEvents.map((event, index) => {
          const detail = detailedAgendas?.[index];
          const provenance = { eventInstanceUrl: config.instance_url, sourceAppointmentId: sourceAppointments.get(event.sourceId) ?? null };
          const groupNotes: StoredAgendaGroupNote[] = [];
          if (agendaGroupNotes && detail?.agenda) {
            agendaGroupNotes.skipped += detail.agenda.groupNotesSkipped;
            for (const note of detail.agenda.groupNotes) {
              const groupLabel = detail.verifiedEvent ? protectedAgenda.catalog?.groups.get(note.sourceGroupId) : undefined;
              if (groupLabel) groupNotes.push({ ...note, groupLabel });
              else agendaGroupNotes.skipped += 1;
            }
            agendaGroupNotes.eligible += groupNotes.length;
          }
          const groupGrants = protectedAgenda.grants.get(event.sourceId);
          const staffingProof = groupGrants ? {
            agendaGroupGrants: [...groupGrants.values()],
            agendaGroupConnection: createHash("sha256").update(config.encrypted_login_token).digest("hex"),
          } : {};
          return detail ? {
            area: "event", ...event, ...provenance, ...staffingProof, agendaState: detail.state, agendaItems: detail.agenda?.items,
            agendaInstanceUrl: config.instance_url, agendaSourceItems: detail.verifiedEvent ? detail.agenda?.sourceItemIds : undefined,
            agendaSourceLocked: detail.verifiedEvent && detail.agenda?.locked === true,
            ...(detail.verifiedEvent && detail.agenda?.title ? { agendaTitle: detail.agenda.title } : {}),
            ...(agendaGroupNotes && detail.verifiedEvent && protectedAgenda.catalog ? { agendaGroupNotes: groupNotes } : {}),
            unmappedFields: detail.agenda ? [...detail.agenda.unmappedFields, ...(detail.agenda.unsupported ? ["agenda.unsupportedItems"] : [])] : event.unmappedFields,
          } : { area: "event", ...event, ...provenance, ...staffingProof };
        });
        const resourceRows = resourcesResult.items.map((resource) => {
          const capacityValue = Number(resource.capacity ?? resource.maxPersons ?? resource.max_persons);
          const approvalValue = resource.requiresApproval ?? resource.requires_approval ?? resource.approvalRequired ?? resource.mustBeConfirmed;
          return { sourceId: idOf(resource), name: firstText(resource.name, resource.title, resource.resourceName).slice(0, 120), category: resourceCategory(resource), description: firstText(resource.description, resource.note, resource.information).slice(0, 1000), location: firstText(resource.location?.name, resource.location, resource.place?.name, resource.place).slice(0, 160), capacity: Number.isInteger(capacityValue) && capacityValue > 0 && capacityValue <= 10000 ? capacityValue : null, requiresApproval: approvalValue === true || approvalValue === 1 || approvalValue === "1", active: resource.active !== false && resource.archived !== true && resource.isArchived !== true };
        });
        const consentMasterdata=request.body.includePersonStatuses || peopleResult.items.some(person=>person.privacyPolicyAgreementDate&&
          (!person.privacyPolicyAgreementType||!person.privacyPolicyAgreementWho))
          ? await get(config.instance_url,token,"person/masterdata").catch(()=>null) : null;
        const statusReview = request.body.includePersonStatuses
          ? preparePersonStatuses(consentMasterdata, request.body.personStatusMappings) : null;
        const records: JsonObject[] = [
          ...peopleResult.items.map((person) => {
            const sourceId = idOf(person);
            const sourceProfile = enrichChurchToolsPrivacyConsentProfile(sanitizeChurchToolsProfile(person) as JsonObject,consentMasterdata);
            const location = request.body.includePersonLocations === true && typeof person.id === "number" && Number.isSafeInteger(person.id) && person.id > 0
              ? readPersonLocation(sourceProfile,sourceId) : null;
            const consent=churchToolsPrivacyConsentObservation(sourceProfile,config.instance_url,sourceId);
            const relationships = relationshipsByPerson.get(sourceId) ?? [];
            return { area: "person", sourceId,
              ...(location ? { includePersonLocations: true, locationAddressAvailable: !!location.address,
                locationPinAvailable: !!location.pin, locationInvalid: location.invalid } : {}),
              ...(typeof person.id === "number" && Number.isSafeInteger(person.id) && person.id > 0
              ? { personInstanceUrl: config.instance_url } : {}), firstName: firstText(person.firstName, person.first_name, person.firstname, person.givenName), lastName: firstText(person.lastName, person.last_name, person.lastname, person.familyName), email: firstText(person.email, person.emailAddress) || null, phone: firstText(person.mobile, person.phonePrivate, person.phoneWork, person.phone) || null, sourceProfile: { ...sourceProfile, relationships }, relationshipsCount: relationships.length, privacyConsentAvailable:Boolean(consent), unmappedFields: Object.keys(person).filter((key) => !["id", "firstName", "first_name", "firstname", "givenName", "lastName", "last_name", "lastname", "familyName", "email", "emailAddress", "mobile", "phonePrivate", "phoneWork", "phone",...(location?.mapped ?? []),...(statusReview ? ["statusId"] : []),...(consent?["privacyPolicyAgreementDate","privacyPolicyAgreementType","privacyPolicyAgreementTypeId","privacyPolicyAgreementWho","privacyPolicyAgreementWhoId"]:[])].includes(key)) };
          }),
          ...groupsResult.items.map((group, groupIndex) => {
            const visibility = visibilityObservations[groupIndex];
            const memberships = membersByGroup.get(idOf(group));
            const memberDetails = (memberships?.members ?? []).map(groupMembershipSnapshot).filter((item): item is JsonObject => item !== null);
            return { area: "group", sourceId: idOf(group), name: firstText(group.name, group.title).slice(0, 120), description: firstText(group.description, group.information, group.note).slice(0, 1000), groupType: churchToolsGroupType(group), memberSourceIds: memberDetails.map((member) => member.sourcePersonId), memberDetails,
              groupInstanceUrl: config.instance_url, groupSourceGuid: visibility?.guid ?? null,
              ...(visibility ? { groupVisibilityReview: true, sourceVisibility: visibility.visibility, sourceLifecycle: visibility.lifecycle } : {}),
              ...(memberships?.detailed ? {
                detailedMemberships: memberships.detailed, membershipInstanceUrl: config.instance_url,
                includeMembershipCustomFields: request.body.includeMembershipCustomFields === true,
              } : {}),
            };
          }),
          ...(songCatalog ?? []).map((song) => ({ area: "song", sourceId: song.sourceId, title: song.title, song, instanceUrl: config.instance_url })),
          ...eventRecords,
          ...resourceRows.map((resource) => ({ area: "resource", ...resource })),
          ...(bookingHistory ?? []).map((booking) => ({
            area: "booking", sourceId: booking.sourceId, title: booking.title ?? "Private booking",
            date: booking.occurrences[0].startDate,
            booking, instanceUrl: config.instance_url, windowStart: request.body.startDate, windowEnd: request.body.endDate,
          })),
        ];
        const [localPeople, localGroups, localEvents, localResources, migrationLinks] = await Promise.all([
          pool!.query<{ source_id: string | null; source_system: string | null; email: string | null }>("SELECT source_id,source_system,email FROM contacts WHERE department_id=$1", [dept]),
          pool!.query<{ source_id: string | null; source_system: string | null; name: string }>("SELECT source_id,source_system,name FROM church_groups WHERE department_id=$1", [dept]),
          pool!.query<{ source_id: string | null; source_system: string | null; title: string; event_date: string; start_time: string }>("SELECT source_id,source_system,title,event_date::text,to_char(start_time,'HH24:MI') AS start_time FROM service_events WHERE department_id=$1", [dept]),
          pool!.query<{ source_id: string | null; source_system: string | null; name: string }>("SELECT source_id,source_system,name FROM bookable_resources WHERE department_id=$1", [dept]),
          pool!.query<{ area: string; source_id: string }>("SELECT area,source_id FROM churchtools_migration_links WHERE department_id=$1", [dept]),
        ]);
        const emailSet = new Set(localPeople.rows.filter((row) => row.email).map((row) => row.email!.toLocaleLowerCase()));
        const linkSet = (area: string, rowsWithSources: Array<{ source_id: string | null; source_system: string | null }>) => new Set([...migrationLinks.rows.filter((link) => link.area === area).map((link) => link.source_id), ...rowsWithSources.filter((row) => row.source_system === "churchtools" && row.source_id).map((row) => row.source_id!)]);
        const linkedPeople = linkSet("person", localPeople.rows);
        const groupsBySource = linkSet("group", localGroups.rows);
        const groupsByName = new Set(localGroups.rows.filter((row) => !row.source_system).map((row) => row.name.toLocaleLowerCase()));
        const eventsBySource = linkSet("event", localEvents.rows);
        const eventNames = new Set(localEvents.rows.map((row) => `${row.event_date}|${row.title.toLocaleLowerCase()}|${row.start_time.slice(0, 5)}`));
        const resourcesBySource = linkSet("resource", localResources.rows);
        const resourcesByName = new Set(localResources.rows.filter((row) => !row.source_system).map((row) => row.name.toLocaleLowerCase()));
        let create = 0; let update = 0; let review = 0; let invalid = 0; let unmappedFields = 0;
        for (const record of records) {
          unmappedFields += Array.isArray(record.unmappedFields) ? record.unmappedFields.length : 0;
          if (!record.sourceId
            || (record.area === "person" && ((!record.firstName && !record.lastName) || String(record.firstName ?? "ChurchTools").length > 80 || String(record.lastName ?? `Person ${record.sourceId}`).length > 80 || String(record.email ?? "").length > 254 || String(record.phone ?? "").length > 40))
            || (record.area === "group" && (!record.name || String(record.name).trim().length > 120 || String(record.description ?? "").length > 1000))
            || (record.area === "event" && (!record.title || !record.date || !record.start))
            || (record.area === "resource" && (!record.name || String(record.name).trim().length > 120))) { record.action = "invalid"; invalid += 1; continue; }
          if (record.area === "person") {
            if (linkedPeople.has(String(record.sourceId))) { record.action = "update"; update += 1; }
            else if (record.email && emailSet.has(String(record.email).toLocaleLowerCase())) { record.action = "review_email_conflict"; review += 1; }
            else {
              if (statusReview) {
                Object.assign(record, statusReview.classify(record.sourceProfile, record.sourceId));
                if (record.personStatusTarget === "skip") {
                  record.action = "review_person_status"; review += 1; continue;
                }
              }
              record.action = "create"; create += 1;
            }
          } else if (record.area === "group") {
            if (groupsBySource.has(String(record.sourceId))) { record.action = "update"; update += 1; }
            else if (groupsByName.has(String(record.name).toLocaleLowerCase())) { record.action = "review_name_conflict"; review += 1; }
            else { record.action = "create"; create += 1; }
          } else if (record.area === "event") {
            if (eventsBySource.has(String(record.sourceId))) { record.action = "update"; update += 1; }
            else if (eventNames.has(`${record.date}|${String(record.title).toLocaleLowerCase()}|${record.start}`)) { record.action = "review_event_conflict"; review += 1; }
            else { record.action = "create"; create += 1; }
          } else if (record.area === "resource") {
            if (resourcesBySource.has(String(record.sourceId))) { record.action = "update"; update += 1; }
            else if (resourcesByName.has(String(record.name).toLocaleLowerCase())) { record.action = "review_name_conflict"; review += 1; }
            else { record.action = "create"; create += 1; }
          } else if (record.area === "booking") {
            if (existingBookingIds.has(String(record.sourceId))) { record.action = "update"; update += 1; }
            else { record.action = "create"; create += 1; }
          } else if (record.area === "song") {
            const song = record.song as ChurchToolsSong;
            if (linkedSongs.has(churchToolsSongCrosswalkId(config.instance_url, song.sourceId))) { record.action = "update"; update += 1; }
            else if (localSongNames.has(songNameKey(song.title, song.authors))) { record.action = "review_song_conflict"; review += 1; }
            else { record.action = "create"; create += 1; }
          }
        }
        if (agendaGroupNotes?.eligible) {
          const { rows: verifiedTargets } = await pool!.query<{ source_event_id: string }>(`
            SELECT proof.source_event_id FROM churchtools_service_event_provenance proof
              JOIN service_events event ON event.id=proof.event_id AND event.department_id=proof.department_id
             WHERE proof.department_id=$1 AND proof.instance_url=$2 AND event.shared_agenda_source_id IS NULL`, [dept, config.instance_url]);
          const verifiedIds = new Set(verifiedTargets.map(row => row.source_event_id));
          for (const record of records.filter(record => record.area === "event")) {
            const notes = record.agendaGroupNotes;
            if (!Array.isArray(notes) || record.action === "create" || (record.action === "update" && verifiedIds.has(record.sourceId))) continue;
            record.agendaGroupNotes = undefined;
            agendaGroupNotes.eligible -= notes.length;
            agendaGroupNotes.skipped += notes.length;
          }
        }
        const serializedSnapshot = JSON.stringify(records);
        if (agendaGroupNotes && Buffer.byteLength(serializedSnapshot) > 40 * 1024 * 1024) return reply.code(413).send({ error: "The restricted agenda notes migration preview exceeds 40 MiB. Narrow the event date range." });
        if (membershipRoles && Buffer.byteLength(serializedSnapshot) > 40 * 1024 * 1024) return reply.code(413).send({ error: "The detailed membership migration preview exceeds 40 MiB. Use a ChurchTools token scoped to fewer groups." });
        const encryptedSnapshot = encrypt(serializedSnapshot);
        const saved = await pool!.query(`INSERT INTO churchtools_migration_snapshots (department_id,encrypted_snapshot,start_date,end_date,preview_at,page,total,created_count,updated_count,skipped_count,complete,updated_at,include_person_locations,include_person_statuses)
          VALUES ($1,$2,$3,$4,now(),0,$5,0,0,0,FALSE,now(),$6,$7) ON CONFLICT (department_id) DO UPDATE SET include_person_statuses=EXCLUDED.include_person_statuses,include_person_locations=EXCLUDED.include_person_locations,encrypted_snapshot=EXCLUDED.encrypted_snapshot,start_date=EXCLUDED.start_date,end_date=EXCLUDED.end_date,preview_at=now(),page=0,total=EXCLUDED.total,created_count=0,updated_count=0,skipped_count=0,failed_count=0,failed_records='[]'::jsonb,complete=FALSE,migration_running=FALSE,migration_started_at=NULL,updated_at=now()
          WHERE churchtools_migration_snapshots.migration_running=FALSE OR churchtools_migration_snapshots.migration_started_at < now()-interval '15 minutes' RETURNING preview_at`, [dept, encryptedSnapshot, request.body.startDate, request.body.endDate, records.length, request.body.includePersonLocations === true, !!statusReview]);
        if (!saved.rowCount) return reply.code(409).send({ error: "Another migration batch is already running for this location." });
        reply.header("Cache-Control", "private, no-store");
        const eventAgendas = detailedAgendas && {
          available: detailedAgendas.filter((detail) => detail.state === "available").length,
          missing: detailedAgendas.filter((detail) => detail.state === "missing").length,
          forbidden: detailedAgendas.filter((detail) => detail.state === "forbidden").length,
          skipped: detailedAgendas.filter((detail) => detail.state === "oversized" || detail.state === "unsupported").length,
          songSelections: detailedAgendas.reduce((total, detail) => total + (detail.agenda?.items.filter((item) => item.sourceSongId).length ?? 0), 0),
        };
        const groupMemberships = membershipRoles && memberResults.reduce((summary, result) => {
          summary.concealed += result.concealed ?? 0;
          for (const member of result.detailed ?? []) {
            summary.members += 1;
            if (!member.roleKnown) summary.unknownRoles += 1;
            if (member.plannedEndOn || member.comment || member.waitingListPosition) summary.withRestrictedDetails += 1;
            summary.customFields += member.customFieldCount;
            summary.eligibleCustomFields += member.customFields?.length ?? 0;
            summary.excludedCustomFields += member.customFieldCount - (member.customFields?.length ?? 0);
          }
          return summary;
        }, { members: 0, concealed: 0, unknownRoles: 0, withRestrictedDetails: 0, customFields: 0, eligibleCustomFields: 0, excludedCustomFields: 0 });
        const personLocations = request.body.includePersonLocations ? {
          addresses: records.filter(record=>record.locationAddressAvailable === true).length,
          pins: records.filter(record=>record.locationPinAvailable === true).length,
          invalid: records.filter(record=>record.locationInvalid === true).length,
        } : undefined;
        return { complete: true, previewAt: saved.rows[0].preview_at, personStatuses: statusReview?.summary, personLocations, total: records.length, create, update, review, invalid, unmappedFields, omittedEnds, startDate: request.body.startDate, endDate: request.body.endDate, eventAgendas, agendaGroupNotes, groupMemberships, songCatalog: songCatalog && { songs: songCatalog.length, arrangements: songCatalog.reduce((total, song) => total + song.arrangements.length, 0), conflicts: records.filter((record) => record.action === "review_song_conflict").length }, bookingHistory: bookingHistory && { series: bookingHistory.length, occurrences: bookingHistory.reduce((total, booking) => total + booking.occurrences.length, 0), anonymized: bookingHistory.filter((booking) => booking.anonymized).length }, sample: records.slice(0, 40).map((record) => ({ area: record.area, name: record.area === "person" ? `${record.firstName} ${record.lastName}`.trim() : record.name ?? record.title, email: record.email, date: record.date, action: record.action, ...(record.area === "group" && record.groupVisibilityReview === true ? { sourceVisibility: record.sourceVisibility, sourceLifecycle: record.sourceLifecycle } : {}), ...(record.area === "person" && record.personStatusTarget ? {
            personStatusName: record.personStatusName, personStatusTarget: record.personStatusTarget,
          } : {}), ...(record.area === "person" && record.includePersonLocations === true ? {
            locationAddressAvailable: record.locationAddressAvailable, locationPinAvailable: record.locationPinAvailable, locationInvalid: record.locationInvalid,
          } : {}), ...(record.area === "person" && Number(record.relationshipsCount) > 0 ? { relationshipsCount: Number(record.relationshipsCount) } : {}), ...(Array.isArray(record.unmappedFields) && record.unmappedFields.length ? { unmappedFields: record.unmappedFields.slice(0, 8) } : {}) })) };
      } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Could not prepare the ChurchTools migration preview." }); }
      finally { running.delete(dept); }
    });
    routes.post<{ Body?: { restart?: boolean; includePersonStatuses?: boolean; expectedPreviewAt?: string; includePersonLocations?: boolean } }>("/api/modules/sync/churchtools/migration", async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      if (running.has(dept)) return reply.code(409).send({ error: "Another ChurchTools operation is running for this location." });
      const snapshotResult = await pool!.query<{ include_person_statuses: boolean; include_person_locations: boolean; encrypted_snapshot: string; preview_at: string; page: number; total: number; created_count: number; updated_count: number; skipped_count: number; failed_count: number; failed_records: Array<{ area: string; sourceId: string }>; complete: boolean }>("SELECT include_person_statuses,include_person_locations,encrypted_snapshot,preview_at::text,page,total,created_count,updated_count,skipped_count,failed_count,failed_records,complete FROM churchtools_migration_snapshots WHERE department_id=$1", [dept]);
      const saved = snapshotResult.rows[0]; if (!saved) return reply.code(409).send({ error: "Run a complete ChurchTools migration preview before importing." });
      if (saved.include_person_statuses !== (request.body?.includePersonStatuses === true))
        return reply.code(409).send({error:"Confirm the status mapping option from the saved preview or prepare a new preview."});
      if ((saved.include_person_statuses || request.body?.expectedPreviewAt !== undefined)
        && request.body?.expectedPreviewAt !== new Date(saved.preview_at).toISOString())
        return reply.code(409).send({error:"The saved preview changed. Refresh it before importing."});
      if (saved.include_person_locations !== (request.body?.includePersonLocations === true))
        return reply.code(409).send({error:"Confirm the location option from the saved preview or prepare a new preview."});
      const pageBefore = request.body?.restart ? 0 : saved.page;
      if (!request.body?.restart && pageBefore === 0 && Date.now() - new Date(saved.preview_at).getTime() > 60 * 60 * 1000) return reply.code(409).send({ error: "The migration preview expired. Create a fresh preview before importing." });
      let snapshot: JsonObject[];
      try { snapshot = JSON.parse(decrypt(saved.encrypted_snapshot)) as JsonObject[]; } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "The saved migration preview cannot be decrypted." }); }
      if (!Array.isArray(snapshot) || snapshot.length !== saved.total) return reply.code(409).send({ error: "The saved migration preview is incomplete. Create a new preview." });
      running.add(dept); let reserved = false;
      try {
        const reservation = await pool!.query(`UPDATE churchtools_migration_snapshots SET migration_running=TRUE,migration_started_at=now(),updated_at=now()
          WHERE department_id=$1 AND preview_at=$2::timestamptz AND page=$3
          AND (migration_running=FALSE OR migration_started_at < now()-interval '15 minutes') RETURNING department_id`, [dept, saved.preview_at, saved.page]);
        if (!reservation.rowCount) return reply.code(409).send({ error: "The migration preview or progress changed. Refresh before continuing." });
        reserved = true;
        let page = pageBefore; let created = request.body?.restart ? 0 : saved.created_count; let updated = request.body?.restart ? 0 : saved.updated_count; let skipped = request.body?.restart ? 0 : saved.skipped_count; let failed = request.body?.restart ? 0 : saved.failed_count; const failures = request.body?.restart ? [] : saved.failed_records;
        if (request.body?.restart) await pool!.query("UPDATE churchtools_migration_snapshots SET page=0,created_count=0,updated_count=0,skipped_count=0,failed_count=0,failed_records='[]'::jsonb,complete=FALSE,updated_at=now() WHERE department_id=$1", [dept]);
        const batch = snapshot.slice(page, page + 50); let batchCreated = 0; let batchUpdated = 0; let batchSkipped = 0; let batchFailed = 0; const batchFailures: Array<{ area: string; sourceId: string }> = [];
        let groupVisibilityChanged = false;
        const groupVisibilityConfig = batch.some(record => record.area === "group" && record.groupVisibilityReview === true)
          ? await settings(dept) : null;
        const freshGroupVisibility = new Map<string, NonNullable<Awaited<ReturnType<typeof groupVisibilityObservation>>>>();
        if (groupVisibilityConfig) {
          const instanceUrl = groupVisibilityConfig.instance_url;
          const token = decrypt(groupVisibilityConfig.encrypted_login_token);
          const candidates = batch.filter(record => record.area === "group" && record.groupVisibilityReview === true
            && record.groupInstanceUrl === instanceUrl && groupSourceGuid(record.groupSourceGuid)
            && typeof record.sourceId === "string" && /^[1-9][0-9]{0,15}$/.test(record.sourceId)
            && !String(record.action).startsWith("review_") && record.action !== "invalid");
          if (candidates.length) {
            const statuses = await groupVisibilityStatuses(instanceUrl, token);
            await mapConcurrent(candidates, 6, async record => {
              const payload = await get(instanceUrl, token, `groups/${record.sourceId}`).catch(() => null);
              const identity = readChurchToolsGroupVisibility(payload?.data, statuses);
              if (identity?.sourceId !== record.sourceId || identity?.guid !== record.groupSourceGuid) return;
              const observation = await groupVisibilityObservation(instanceUrl, identity, statuses);
              if (observation) freshGroupVisibility.set(observation.sourceId, observation);
            });
          }
        }
        const migrationArchiveKey = batch.some((record) => record.area === "booking" || Array.isArray(record.detailedMemberships)) ? cryptoKey() : undefined;
        const db = await pool!.connect();
        try {
          await db.query("BEGIN");
          if (!await deps.lockDepartmentForWrite(db, dept)) throw new Error("This location is read-only.");
          const visibilityConnection = groupVisibilityConfig && freshGroupVisibility.size ? await db.query(
            "SELECT 1 FROM churchtools_sync_settings WHERE department_id=$1 AND instance_url=$2 AND encrypted_login_token=$3 FOR SHARE",
            [dept, groupVisibilityConfig.instance_url, groupVisibilityConfig.encrypted_login_token],
          ) : null;
          for (const record of batch) {
            const sourceId = String(record.sourceId ?? ""); const action = String(record.action ?? "invalid");
            const countersBefore: { created: number; updated: number; skipped: number; groupVisibilityChanged: boolean } =
              { created: batchCreated, updated: batchUpdated, skipped: batchSkipped, groupVisibilityChanged };
            await db.query("SAVEPOINT migration_record");
            try {
            if (!sourceId || action.startsWith("review_") || action === "invalid") { batchSkipped += 1; page += 1; continue; }
            if (record.area === "person") {
              const instanceUrl = typeof record.personInstanceUrl === "string" ? record.personInstanceUrl : null;
              if (instanceUrl) {
                const configured = await db.query("SELECT 1 FROM churchtools_sync_settings WHERE department_id=$1 AND instance_url=$2 FOR SHARE", [dept, instanceUrl]);
                if (!configured.rowCount) throw new Error("ChurchTools connection changed after preview.");
              }
              let linked = await db.query<{ id: string; source_system: string | null; source_id: string | null }>("SELECT link.local_record_id::text AS id,local.source_system,local.source_id FROM churchtools_migration_links link JOIN contacts local ON local.id=link.local_record_id AND local.department_id=link.department_id WHERE link.department_id=$1 AND link.area='person' AND link.source_id=$2 FOR UPDATE OF local", [dept, sourceId]);
              if (!linked.rowCount) linked = await db.query<{ id: string; source_system: string | null; source_id: string | null }>("SELECT id,source_system,source_id FROM contacts WHERE department_id=$1 AND source_system='churchtools' AND source_id=$2 FOR UPDATE", [dept, sourceId]);
              if (linked.rowCount) {
                const prior = await db.query<{ instance_url: string; source_person_id: string }>(
                  "SELECT instance_url,source_person_id FROM churchtools_migration_person_provenance WHERE contact_id=$1", [linked.rows[0].id]);
                if (prior.rows[0] && (prior.rows[0].instance_url !== instanceUrl || prior.rows[0].source_person_id !== sourceId)) {
                  throw new Error("This person already belongs to another verified ChurchTools record.");
                }
              }
              async function recordPersonSource(contactId: string) {
                if (!dept || !instanceUrl || !/^[1-9][0-9]{0,15}$/.test(sourceId)) return;
                const result = await db.query(`INSERT INTO churchtools_migration_person_provenance(department_id,instance_url,source_person_id,contact_id)
                  VALUES($1,$2,$3,$4) ON CONFLICT (department_id,instance_url,source_person_id) DO UPDATE SET contact_id=EXCLUDED.contact_id
                  WHERE churchtools_migration_person_provenance.contact_id=EXCLUDED.contact_id`, [dept, instanceUrl, sourceId, contactId]);
                if (!result.rowCount) throw new Error("The source person already has a different verified local contact.");
                if (saved.include_person_locations && record.includePersonLocations === true)
                  await fillPersonLocation(db,dept,contactId,sourceId,record.sourceProfile);
                await importChurchToolsPrivacyConsent(db,{departmentId:dept,contactId,sourcePersonId:sourceId,instanceUrl,
                  sourceProfile:record.sourceProfile,actorUserId:request.authenticatedUser?.id??null});
              }
              if (!linked.rowCount && record.email) {
                const collision = await db.query("SELECT 1 FROM contacts WHERE department_id=$1 AND lower(email)=lower($2) LIMIT 1", [dept, record.email]);
                if (collision.rowCount) { batchSkipped += 1; page += 1; continue; }
              }
              if (linked.rowCount) {
                await db.query("UPDATE contacts SET first_name=$3,last_name=$4,email=$5,phone=$6,churchtools_profile=$7::jsonb,updated_at=now() WHERE id=$1 AND department_id=$2", [linked.rows[0].id, dept, record.firstName || "ChurchTools", record.lastName || `Person ${sourceId}`, record.email, record.phone, JSON.stringify(record.sourceProfile ?? {})]);
                await db.query("INSERT INTO churchtools_migration_links (department_id,area,source_id,local_record_id) VALUES ($1,'person',$2,$3) ON CONFLICT (department_id,area,source_id) DO UPDATE SET local_record_id=EXCLUDED.local_record_id", [dept, sourceId, linked.rows[0].id]);
                if (linked.rows[0].source_system === null || (linked.rows[0].source_system === "churchtools" && linked.rows[0].source_id === sourceId)) {
                  await recordPersonSource(linked.rows[0].id);
                }
                batchUpdated += 1;
              } else {
                const newStatus = saved.include_person_statuses ? reviewedNewStatus(record) : "member";
                if (!newStatus) { batchSkipped += 1; page += 1; continue; }
                const inserted = await db.query<{ id: string }>("INSERT INTO contacts (id,department_id,first_name,last_name,email,phone,status,churchtools_profile) VALUES (gen_random_uuid(),$1,$2,$3,$4,$5,$7,$6::jsonb) ON CONFLICT DO NOTHING RETURNING id", [dept, record.firstName || "ChurchTools", record.lastName || `Person ${sourceId}`, record.email, record.phone, JSON.stringify(record.sourceProfile ?? {}), newStatus]);
                if (inserted.rowCount) {
                  await db.query("INSERT INTO churchtools_migration_links (department_id,area,source_id,local_record_id) VALUES ($1,'person',$2,$3) ON CONFLICT (department_id,area,source_id) DO UPDATE SET local_record_id=EXCLUDED.local_record_id", [dept, sourceId, inserted.rows[0].id]);
                  await recordPersonSource(inserted.rows[0].id);
                  batchCreated += 1;
                } else batchSkipped += 1;
              }
            } else if (record.area === "group") {
              const observation = freshGroupVisibility.get(sourceId);
              let linked = await db.query<{ id: string }>("SELECT link.local_record_id::text AS id FROM churchtools_migration_links link JOIN church_groups local ON local.id=link.local_record_id AND local.department_id=link.department_id WHERE link.department_id=$1 AND link.area='group' AND link.source_id=$2 FOR UPDATE OF local", [dept, sourceId]);
              if (!linked.rowCount) linked = await db.query<{ id: string }>("SELECT id FROM church_groups WHERE department_id=$1 AND source_system='churchtools' AND source_id=$2 FOR UPDATE", [dept, sourceId]);
              if (!linked.rowCount) {
                const collision = await db.query("SELECT 1 FROM church_groups WHERE department_id=$1 AND lower(name)=lower($2) LIMIT 1", [dept, record.name]);
                if (collision.rowCount) { batchSkipped += 1; page += 1; continue; }
                linked = await db.query<{ id: string }>("INSERT INTO church_groups (id,department_id,name,description,group_type) VALUES (gen_random_uuid(),$1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id", [dept, record.name, record.description ?? "", record.groupType ?? ""]);
                if (!linked.rowCount) { batchSkipped += 1; page += 1; continue; }
                if (record.groupSourceGuid && record.groupInstanceUrl && /^[1-9][0-9]{0,15}$/.test(sourceId)) {
                  await db.query(`INSERT INTO churchtools_migration_group_structure (department_id,instance_url,source_group_id,source_group_guid,group_id)
                    VALUES ($1,$2,$3,$4,$5)`, [dept, record.groupInstanceUrl, sourceId, record.groupSourceGuid, linked.rows[0].id]);
                }
                await db.query("INSERT INTO churchtools_migration_links (department_id,area,source_id,local_record_id) VALUES ($1,'group',$2,$3) ON CONFLICT (department_id,area,source_id) DO UPDATE SET local_record_id=EXCLUDED.local_record_id", [dept, sourceId, linked.rows[0].id]); batchCreated += 1;
              } else {
                const binding = await db.query<{ instance_url: string; source_group_guid: string }>(`SELECT instance_url,source_group_guid::text
                  FROM churchtools_migration_group_structure WHERE department_id=$1 AND group_id=$2`, [dept, linked.rows[0].id]);
                if (binding.rowCount && (record.groupInstanceUrl !== binding.rows[0].instance_url
                  || record.groupSourceGuid !== binding.rows[0].source_group_guid)) { batchSkipped += 1; page += 1; continue; }
                const { rows: [policy] } = await db.query<{ instance_url: string; source_group_id: string; source_group_guid: string }>(`
                  SELECT instance_url,source_group_id,source_group_guid::text FROM churchtools_migration_group_visibility
                   WHERE department_id=$1 AND group_id=$2`, [dept, linked.rows[0].id]);
                if (policy && (!visibilityConnection?.rowCount || policy.instance_url !== groupVisibilityConfig?.instance_url
                  || policy.source_group_id !== observation?.sourceId || policy.source_group_guid !== observation?.guid)) {
                  batchSkipped += 1; page += 1; continue;
                }
                await db.query(`UPDATE church_groups SET
                  name=CASE WHEN visibility='public' AND visibility_local_override THEN name ELSE $3 END,
                  description=CASE WHEN visibility='public' AND visibility_local_override THEN description ELSE $4 END,
                  group_type=CASE WHEN group_type='' AND $5<>'' THEN $5 ELSE group_type END,updated_at=now()
                  WHERE id=$1 AND department_id=$2`, [linked.rows[0].id, dept, record.name, record.description ?? "", record.groupType ?? ""]);
                await db.query("INSERT INTO churchtools_migration_links (department_id,area,source_id,local_record_id) VALUES ($1,'group',$2,$3) ON CONFLICT (department_id,area,source_id) DO UPDATE SET local_record_id=EXCLUDED.local_record_id", [dept, sourceId, linked.rows[0].id]); batchUpdated += 1;
              }
              if (observation && groupVisibilityConfig && visibilityConnection?.rowCount) {
                const groupId = linked.rows[0].id;
                const instanceUrl = groupVisibilityConfig.instance_url;
                await db.query(`INSERT INTO churchtools_migration_group_structure (department_id,instance_url,source_group_id,source_group_guid,group_id)
                  SELECT $1,$2,$3,$4,grp.id FROM church_groups grp
                    WHERE grp.department_id=$1 AND grp.id=$5 AND grp.source_system IS NULL ON CONFLICT DO NOTHING`,
                [dept, instanceUrl, sourceId, observation.guid, groupId]);
                const binding = await db.query(`SELECT 1 FROM church_groups grp
                  WHERE grp.department_id=$1 AND grp.id=$2 AND ((grp.source_system='churchtools' AND grp.source_id=$3)
                    OR (grp.source_system IS NULL AND EXISTS (
                      SELECT 1 FROM churchtools_migration_group_structure structure
                      WHERE structure.department_id=grp.department_id AND structure.group_id=grp.id
                        AND structure.source_group_id=$3 AND structure.instance_url=$4 AND structure.source_group_guid=$5)))`,
                [dept, groupId, sourceId, instanceUrl, observation.guid]);
                if (binding.rowCount) {
                  const changed = await importChurchToolsGroupVisibility(db, dept, groupId, instanceUrl, observation);
                  if (changed) groupVisibilityChanged = true;
                }
              }
              const memberDetails = Array.isArray(record.memberDetails) ? record.memberDetails.filter((item: unknown): item is JsonObject => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];
              if (Array.isArray(record.detailedMemberships)) {
                await importChurchToolsMemberships(db, dept, record.membershipInstanceUrl, linked.rows[0].id, sourceId,
                  record.detailedMemberships as ChurchToolsGroupMembership[], (value) => encrypt(value, migrationArchiveKey), record.includeMembershipCustomFields === true);
              } else if (memberDetails.length) {
                await db.query(`INSERT INTO group_members (group_id,contact_id,role,status,joined_on)
                  SELECT $1,COALESCE(link.local_record_id,c.id),left(COALESCE(NULLIF(trim(member.role),''),'Member'),80),
                    CASE WHEN member.status IN ('paused','waitlist') THEN member.status ELSE 'active' END,member."joinedOn"
                  FROM jsonb_to_recordset($3::jsonb) AS member("sourcePersonId" text,role text,status text,"joinedOn" date)
                  LEFT JOIN churchtools_migration_links link ON link.department_id=$2 AND link.area='person' AND link.source_id=member."sourcePersonId"
                  LEFT JOIN contacts c ON c.department_id=$2 AND c.source_system='churchtools' AND c.source_id=member."sourcePersonId"
                  WHERE member."sourcePersonId" IS NOT NULL AND member."sourcePersonId"<>'' AND COALESCE(link.local_record_id,c.id) IS NOT NULL
                  ON CONFLICT (group_id,contact_id) DO NOTHING`, [linked.rows[0].id, dept, JSON.stringify(memberDetails)]);
              } else {
                const memberSourceIds = Array.isArray(record.memberSourceIds) ? record.memberSourceIds.map(String).filter(Boolean) : [];
                if (memberSourceIds.length) await db.query(`INSERT INTO group_members (group_id,contact_id)
                  SELECT $1,COALESCE(link.local_record_id,c.id) FROM unnest($3::text[]) AS source(source_id)
                  LEFT JOIN churchtools_migration_links link ON link.department_id=$2 AND link.area='person' AND link.source_id=source.source_id
                  LEFT JOIN contacts c ON c.department_id=$2 AND c.source_system='churchtools' AND c.source_id=source.source_id
                  WHERE COALESCE(link.local_record_id,c.id) IS NOT NULL
                  ON CONFLICT (group_id,contact_id) DO NOTHING`, [linked.rows[0].id, dept, memberSourceIds]);
              }
            } else if (record.area === "event") {
              const instanceUrl = typeof record.eventInstanceUrl === "string" ? record.eventInstanceUrl : null;
              if (instanceUrl) {
                const configured = await db.query("SELECT 1 FROM churchtools_sync_settings WHERE department_id=$1 AND instance_url=$2 FOR SHARE", [dept, instanceUrl]);
                if (!configured.rowCount) throw new Error("ChurchTools connection changed after preview.");
              }
              let linked = await db.query<{ id: string; source_system: string | null; source_id: string | null }>("SELECT link.local_record_id::text AS id, local.source_system, local.source_id FROM churchtools_migration_links link JOIN service_events local ON local.id=link.local_record_id AND local.department_id=link.department_id WHERE link.department_id=$1 AND link.area='event' AND link.source_id=$2 FOR UPDATE OF local", [dept, sourceId]);
              if (!linked.rowCount) linked = await db.query<{ id: string; source_system: string | null; source_id: string | null }>("SELECT id,source_system,source_id FROM service_events WHERE department_id=$1 AND source_system='churchtools' AND source_id=$2 FOR UPDATE", [dept, sourceId]);
              let verifiedEvent = !linked.rowCount;
              let sourceOwnsRoster = !linked.rowCount;
              let existingAgendaLocked = false;
              if (linked.rowCount) {
                const { rows: [prior] } = await db.query<{ instance_url: string; source_event_id: string; shared_agenda_source_id: string | null; source_owns_roster: boolean; agenda_locked: boolean }>(`
                  SELECT proof.instance_url,proof.source_event_id,event.shared_agenda_source_id,event.agenda_locked,
                    NOT EXISTS (SELECT 1 FROM jsonb_array_elements(event.positions) slot
                      WHERE slot->'churchToolsManaged' IS DISTINCT FROM 'true'::jsonb) AS source_owns_roster
                    FROM churchtools_service_event_provenance proof JOIN service_events event ON event.id=proof.event_id
                   WHERE proof.event_id=$1 AND proof.department_id=$2`, [linked.rows[0].id, dept]);
                if (prior && prior.instance_url !== instanceUrl) throw new Error("This event already belongs to another verified ChurchTools connection.");
                verifiedEvent = Boolean(prior && prior.source_event_id === sourceId && !prior.shared_agenda_source_id);
                sourceOwnsRoster = linked.rows[0].source_system === "churchtools" || (verifiedEvent && prior?.source_owns_roster === true);
                existingAgendaLocked = prior?.agenda_locked === true;
                if (prior && prior.source_event_id !== sourceId) throw new Error("The event has a different verified ChurchTools source ID.");
              }
              if (!linked.rowCount) {
                const collision = await db.query("SELECT 1 FROM service_events WHERE department_id=$1 AND lower(title)=lower($2) AND event_date=$3 AND start_time=$4 LIMIT 1", [dept, record.title, record.date, record.start]);
                if (collision.rowCount) { batchSkipped += 1; page += 1; continue; }
              }
              const sourcePositions = Array.isArray(record.positions) ? record.positions as JsonObject[] : [];
              const sourcePersonIds = [...new Set(sourcePositions.map((position) => String(position.personId ?? "")).filter(Boolean))];
              const linkedPositionContacts = sourcePersonIds.length ? await db.query<{ source_id: string; id: string }>(`SELECT source_id,local_record_id::text AS id FROM churchtools_migration_links WHERE department_id=$1 AND area='person' AND source_id=ANY($2::text[])
                UNION SELECT source_id,id::text FROM contacts WHERE department_id=$1 AND source_system='churchtools' AND source_id=ANY($2::text[])`, [dept, sourcePersonIds]) : { rows: [] as Array<{ source_id: string; id: string }> };
              const contactsBySource = new Map(linkedPositionContacts.rows.map((contact) => [contact.source_id, contact.id]));
              if (verifiedEvent && instanceUrl && (Array.isArray(record.agendaGroupNotes) || Array.isArray(record.agendaGroupGrants))) {
                const { rows: [connection] } = await db.query<{ encrypted_login_token: string }>(
                  "SELECT encrypted_login_token FROM churchtools_sync_settings WHERE department_id=$1 AND instance_url=$2 AND enabled FOR SHARE",
                  [dept, instanceUrl],
                );
                if (!connection || record.agendaGroupConnection !== createHash("sha256").update(connection.encrypted_login_token).digest("hex")
                  || Date.now() - new Date(saved.preview_at).getTime() > 60 * 60 * 1000) {
                  throw new Error("Prepare a fresh restricted agenda preview with the current ChurchTools connection.");
                }
              }
              const grants = verifiedEvent && instanceUrl && Array.isArray(record.agendaGroupGrants) ? record.agendaGroupGrants as AgendaGroupGrant[] : [];
              const verifiedContacts = instanceUrl ? await verifiedAgendaGroupContacts(db, dept, instanceUrl, grants) : new Map<string, string>();
              const grantsById = new Map(grants.map(grant => [grant.assignmentId, grant]));
              const assignmentRefs = sourcePositions.map(position => ({
                ref: verifiedEvent && instanceUrl ? churchToolsStaffingRef(instanceUrl, sourceId, position.sourceAssignmentId) : undefined,
              }));
              const uniqueRefs = uniqueChurchToolsStaffingRefs(assignmentRefs);
              const positions = sourcePositions.map((position, index) => {
                const contactId = verifiedContacts.get(position.personId) ?? contactsBySource.get(position.personId);
                const proof = instanceUrl ? agendaGroupProof(grantsById.get(position.sourceAssignmentId), instanceUrl, position.personId, verifiedContacts.get(position.personId)) : {};
                const { ref } = assignmentRefs[index];
                const assignmentRef = ref && uniqueRefs.has(ref) ? ref : undefined;
                return { name: position.name, ...(position.category ? { category: position.category } : {}),
                  ...(assignmentRef ? { churchToolsStaffingRef: assignmentRef } : {}),
                  ...(verifiedEvent && instanceUrl ? churchToolsStaffingIdentity(instanceUrl, position,
                    !position.personId || contactId || position.sourceAssigneeName ? assignmentRef : undefined) : {}),
                  ...(position.churchToolsUnresolvedAssignee ? { churchToolsUnresolvedAssignee: true } : unresolvedAssignment(position.personId, contactId, position.sourceAssigneeName)),
                  ...(position.sourceAssigneeName ? { sourceAssigneeName: position.sourceAssigneeName } : {}),
                  ...(position.sourceResponseStatus ? { sourceResponseStatus: position.sourceResponseStatus } : {}),
                  ...(contactId ? { contactId } : {}), ...proof };
              });
              if (record.agendaState) {
                const configured = await db.query("SELECT 1 FROM churchtools_sync_settings WHERE department_id=$1 AND instance_url=$2 FOR SHARE", [dept, record.agendaInstanceUrl]);
                if (!configured.rowCount) throw new Error("ChurchTools connection changed after preview.");
              }
              const agendaPlan = record.agendaState === "available"
                ? await resolveChurchToolsAgendaSongs(db, dept, record.agendaInstanceUrl, record.agendaItems)
                : null;
              if (agendaPlan && instanceUrl && Array.isArray(record.agendaSourceItems)) {
                assignChurchToolsAgendaItemIds(agendaPlan, instanceUrl, sourceId, record.agendaSourceItems);
              }
              const timePlan = agendaPlan ? JSON.stringify(agendaPlan) : record.agendaState && linked.rowCount ? null : JSON.stringify(record.timePlan ?? []);
              const agendaTitle = verifiedEvent && agendaPlan && validStoredAgendaTitle(record.agendaTitle) ? record.agendaTitle : null;
              async function saveGroupNotes(eventId: string) {
                if (!verifiedEvent || !instanceUrl || !agendaPlan || !Array.isArray(record.agendaGroupNotes)) return;
                if (existingAgendaLocked) throw new Error("Unlock the run sheet before replacing its imported agenda notes.");
                await db.query(`DELETE FROM churchtools_migration_agenda_group_notes
                  WHERE department_id=$1 AND instance_url=$2 AND source_event_id=$3 AND event_id=$4`, [dept, instanceUrl, sourceId, eventId]);
                await saveChurchToolsAgendaGroupNotes(db, dept!, eventId, instanceUrl, sourceId, agendaPlan, record.agendaGroupNotes);
              }
              const roster = sourceOwnsRoster ? JSON.stringify(positions.map(position => ({ ...position, churchToolsManaged: true }))) : null;
              const values = [dept, record.title, record.date, record.isAllDay === true, record.start, record.end, record.location || "ChurchTools", record.description ?? null, record.room ?? "", roster, timePlan, sourceId];
              async function recordProvenance(eventId: string) {
                if (!instanceUrl || !/^[1-9][0-9]*$/.test(sourceId)) return;
                const appointmentId = typeof record.sourceAppointmentId === "string" && /^[1-9][0-9]*$/.test(record.sourceAppointmentId)
                  ? record.sourceAppointmentId : null;
                const verified = await db.query(`INSERT INTO churchtools_service_event_provenance(department_id,instance_url,source_event_id,event_id,source_appointment_id)
                  VALUES ($1,$2,$3,$4,$5) ON CONFLICT (department_id,instance_url,source_event_id)
                  DO UPDATE SET source_appointment_id=EXCLUDED.source_appointment_id
                  WHERE churchtools_service_event_provenance.event_id=EXCLUDED.event_id`, [dept, instanceUrl, sourceId, eventId, appointmentId]);
                if (!verified.rowCount) throw new Error("This ChurchTools event already has another verified local record.");
              }
              const sourceResponsiblePersonIds = normalizeChurchToolsResponsibleIds(record.sourceResponsiblePersonIds);
              if (linked.rowCount) {
                await db.query("UPDATE service_events SET title=$3,kind='service',event_date=$4,is_all_day=$5,start_time=$6,end_time=$7,location=$8,description=$9,room=$10,positions=COALESCE($11::jsonb,positions),time_plan=COALESCE($12::jsonb,time_plan),agenda_title=CASE WHEN source_system='churchtools' THEN COALESCE($13,agenda_title) ELSE agenda_title END,updated_at=now() WHERE id=$1 AND department_id=$2", [linked.rows[0].id, ...values.slice(0, 11), agendaTitle]);
                await db.query("INSERT INTO churchtools_migration_links (department_id,area,source_id,local_record_id) VALUES ($1,'event',$2,$3) ON CONFLICT (department_id,area,source_id) DO UPDATE SET local_record_id=EXCLUDED.local_record_id", [dept, sourceId, linked.rows[0].id]);
                if (linked.rows[0].source_system === null) await recordProvenance(linked.rows[0].id);
                if (instanceUrl && (linked.rows[0].source_system === null || (linked.rows[0].source_system === "churchtools" && linked.rows[0].source_id === sourceId))) {
                  await saveChurchToolsEventResponsibles(db, dept, linked.rows[0].id, instanceUrl, sourceResponsiblePersonIds);
                }
                await saveGroupNotes(linked.rows[0].id);
                await applyChurchToolsEventCancellation(db, dept, linked.rows[0].id, typeof record.cancelled === "boolean" ? record.cancelled : undefined);
                batchUpdated += 1;
              } else {
                const inserted = await db.query<{ id: string }>("INSERT INTO service_events (id,department_id,title,kind,event_date,is_all_day,start_time,end_time,location,description,room,positions,time_plan,agenda_locked,agenda_title) VALUES (gen_random_uuid(),$1,$2,'service',$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12,$13) ON CONFLICT DO NOTHING RETURNING id", [...values.slice(0, 11), record.agendaSourceLocked === true && Boolean(agendaPlan?.length), agendaTitle]);
                if (inserted.rowCount) {
                  await db.query("INSERT INTO churchtools_migration_links (department_id,area,source_id,local_record_id) VALUES ($1,'event',$2,$3) ON CONFLICT (department_id,area,source_id) DO UPDATE SET local_record_id=EXCLUDED.local_record_id", [dept, sourceId, inserted.rows[0].id]);
                  await recordProvenance(inserted.rows[0].id);
                  if (instanceUrl) await saveChurchToolsEventResponsibles(db, dept, inserted.rows[0].id, instanceUrl, sourceResponsiblePersonIds);
                  await saveGroupNotes(inserted.rows[0].id);
                  await applyChurchToolsEventCancellation(db, dept, inserted.rows[0].id, typeof record.cancelled === "boolean" ? record.cancelled : undefined);
                  batchCreated += 1;
                } else batchSkipped += 1;
              }
            } else if (record.area === "resource") {
              let linked = await db.query<{ id: string }>("SELECT link.local_record_id::text AS id FROM churchtools_migration_links link JOIN bookable_resources local ON local.id=link.local_record_id AND local.department_id=link.department_id WHERE link.department_id=$1 AND link.area='resource' AND link.source_id=$2", [dept, sourceId]);
              if (!linked.rowCount) linked = await db.query<{ id: string }>("SELECT id FROM bookable_resources WHERE department_id=$1 AND source_system='churchtools' AND source_id=$2 FOR UPDATE", [dept, sourceId]);
              if (!linked.rowCount) {
                const collision = await db.query("SELECT 1 FROM bookable_resources WHERE department_id=$1 AND lower(name)=lower($2) LIMIT 1", [dept, record.name]);
                if (collision.rowCount) { batchSkipped += 1; page += 1; continue; }
              }
              const values = [dept, record.name, record.category, record.description, record.location, record.capacity, record.requiresApproval, record.active, sourceId];
              if (linked.rowCount) {
                await db.query("UPDATE bookable_resources SET name=$3,category=$4,description=$5,location=$6,capacity=$7,requires_approval=$8,active=$9,updated_at=now() WHERE id=$1 AND department_id=$2", [linked.rows[0].id, ...values.slice(1, 8)]);
                await db.query("INSERT INTO churchtools_migration_links (department_id,area,source_id,local_record_id) VALUES ($1,'resource',$2,$3) ON CONFLICT (department_id,area,source_id) DO UPDATE SET local_record_id=EXCLUDED.local_record_id", [dept, sourceId, linked.rows[0].id]); batchUpdated += 1;
              } else {
                const inserted = await db.query<{ id: string }>("INSERT INTO bookable_resources (id,department_id,name,category,description,location,capacity,requires_approval,active) VALUES (gen_random_uuid(),$1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING RETURNING id", values.slice(0, 8));
                if (inserted.rowCount) { await db.query("INSERT INTO churchtools_migration_links (department_id,area,source_id,local_record_id) VALUES ($1,'resource',$2,$3) ON CONFLICT (department_id,area,source_id) DO UPDATE SET local_record_id=EXCLUDED.local_record_id", [dept, sourceId, inserted.rows[0].id]); batchCreated += 1; } else batchSkipped += 1;
              }
            } else if (record.area === "song") {
              const outcome = await importChurchToolsSong(db, dept, record.instanceUrl, record.song as ChurchToolsSong);
              if (outcome === "created") batchCreated += 1;
              else if (outcome === "updated") batchUpdated += 1;
              else batchSkipped += 1;
            } else if (record.area === "booking") {
              const booking = record.booking as ChurchToolsBookingHistory;
              const args = [dept, record.instanceUrl, record.windowStart, record.windowEnd, sourceId, booking.resourceSourceId, booking.occurrences.length, encrypt(JSON.stringify(booking), migrationArchiveKey)];
              const result = await db.query(`INSERT INTO churchtools_migration_booking_history
                (department_id,instance_url,start_date,end_date,source_id,resource_source_id,occurrence_count,encrypted_snapshot)
                SELECT department_id,instance_url,$3::date,$4::date,$5,$6,$7,$8
                FROM churchtools_sync_settings WHERE department_id=$1 AND instance_url=$2
                ON CONFLICT (department_id,instance_url,start_date,end_date,source_id) DO NOTHING RETURNING source_id`, args);
              if (result.rowCount) batchCreated += 1;
              else {
                const updated = await db.query(`UPDATE churchtools_migration_booking_history SET resource_source_id=$6,occurrence_count=$7,encrypted_snapshot=$8,imported_at=now()
                  WHERE department_id=$1 AND instance_url=$2 AND start_date=$3 AND end_date=$4 AND source_id=$5
                  AND EXISTS (SELECT 1 FROM churchtools_sync_settings WHERE department_id=$1 AND instance_url=$2)`, args);
                if (updated.rowCount) batchUpdated += 1;
                else throw new Error("ChurchTools connection changed after preview.");
              }
            } else batchSkipped += 1;
            page += 1;
            } catch {
              await db.query("ROLLBACK TO SAVEPOINT migration_record");
              batchCreated = countersBefore.created; batchUpdated = countersBefore.updated; batchSkipped = countersBefore.skipped;
              groupVisibilityChanged = countersBefore.groupVisibilityChanged;
              batchFailed += 1; page += 1;
              batchFailures.push({ area: String(record.area ?? "unknown"), sourceId: sourceId.slice(0, 120) });
            } finally { await db.query("RELEASE SAVEPOINT migration_record"); }
          }
          created += batchCreated; updated += batchUpdated; skipped += batchSkipped; failed += batchFailed;
          const complete = page >= snapshot.length;
          const combinedFailures = [...failures, ...batchFailures].slice(-200);
          await db.query("UPDATE churchtools_migration_snapshots SET page=$2,created_count=$3,updated_count=$4,skipped_count=$5,failed_count=$6,failed_records=$7::jsonb,complete=$8,updated_at=now() WHERE department_id=$1", [dept, page, created, updated, skipped, failed, JSON.stringify(combinedFailures), complete]);
          await db.query("COMMIT");
          if (groupVisibilityChanged) deps.realtime.publish("core:groups:changed", dept, { action: "group-visibility-changed" });
          return { migration: { previewAt: new Date(saved.preview_at).toISOString(), includePersonStatuses: saved.include_person_statuses, includePersonLocations: saved.include_person_locations, page, total: snapshot.length, created, updated, skipped, failed, failedRecords: combinedFailures, complete, processedThisBatch: batch.length } };
        } catch (error) { await db.query("ROLLBACK"); throw error; } finally { db.release(); }
      } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "The ChurchTools migration batch failed." }); }
      finally { if (reserved) await pool!.query("UPDATE churchtools_migration_snapshots SET migration_running=FALSE,migration_started_at=NULL,updated_at=now() WHERE department_id=$1", [dept]).catch(() => {}); running.delete(dept); }
    });
    routes.get("/api/modules/sync/churchtools/finance/periods", async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const config = await settings(dept);
      if (!config) return reply.code(404).send({ error: "Configure ChurchTools before reviewing its finance data." });
      try {
        const periods = await listChurchToolsFinancePeriods(config.instance_url, decrypt(config.encrypted_login_token));
        return reply.header("Cache-Control", "private, no-store").send({ periods });
      } catch (error) {
        const status = error instanceof ChurchToolsReadError && [401, 403].includes(error.status) ? 403 : 400;
        return reply.code(status).send({ error: error instanceof Error ? error.message : "Could not read ChurchTools accounting periods." });
      }
    });
    routes.get<{ Querystring: { periodId: string } }>("/api/modules/sync/churchtools/finance/mapping", {
      schema: { querystring: { type: "object", additionalProperties: false, required: ["periodId"], properties: {
        periodId: { type: "string", pattern: "^[1-9][0-9]{0,15}$" },
      } } },
    }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const config = await settings(dept);
      if (!config) return reply.code(404).send({ error: "Configure ChurchTools before reviewing its finance data." });
      const { periodId } = request.query;
      try {
        const source = await readFinanceMappingSource(config, periodId);
        if (!source) return reply.code(404).send({ error: "ChurchTools did not return the selected accounting period." });
        const mapping = await reviewFinanceMapping(pool!, dept, config.instance_url, source);
        return reply.header("Cache-Control", "private, no-store")
          .header("X-Content-Type-Options", "nosniff")
          .header("Content-Disposition", `attachment; filename="churchtools-finance-mapping-period-${periodId}.json"`)
          .send(mapping);
      } catch (error) {
        const status = error instanceof ChurchToolsReadError && [401, 403].includes(error.status) ? 403 : 400;
        return reply.code(status).send({ error: error instanceof Error ? error.message : "Could not prepare ChurchTools finance mapping." });
      }
    });
    routes.post<{ Body: { periodId: string; reviewHash: string; selections: FinanceSelection[] } }>("/api/modules/sync/churchtools/finance/mapping", {
      schema: { body: { type: "object", additionalProperties: false, required: ["periodId", "reviewHash", "selections"], properties: {
        periodId: { type: "string", pattern: "^[1-9][0-9]{0,15}$" }, reviewHash: { type: "string", pattern: "^[a-f0-9]{64}$" },
        selections: { type: "array", minItems: 1, maxItems: 100, items: { type: "object", additionalProperties: false,
          required: ["kind", "sourceId", "action"], properties: { kind: { type: "string", enum: ["account", "cost_center"] },
            sourceId: { type: "string", pattern: "^[1-9][0-9]{0,15}$" }, action: { type: "string", enum: ["link", "create"] },
            accountType: { type: "string", enum: ["asset", "liability", "equity", "income", "expense"] },
          } },
        },
      } } },
    }, async (request, reply) => {
      const departmentId = await department(request, reply, true); if (!departmentId) return reply;
      if (!deps.validateMutation(request, reply)) return reply;
      const config = await settings(departmentId);
      if (!config) return reply.code(404).send({ error: "Configure ChurchTools before reviewing its finance data." });
      const { periodId, reviewHash, selections } = request.body;
      const scope = { departmentId, instanceUrl: config.instance_url, periodId };
      const batchId = financeBatchId(reviewHash, selections);
      try {
        const previous = await readChurchToolsFinanceReceipt(pool!, scope, batchId);
        if (previous) return reply.header("Cache-Control", "private, no-store").send({ ...previous, replayed: true });
        const source = await readFinanceMappingSource(config, periodId);
        if (!source) return reply.code(404).send({ error: "ChurchTools did not return the selected accounting period." });
        const db = await pool!.connect();
        try {
          await db.query("BEGIN");
          await db.query("SELECT id FROM departments WHERE id=$1 FOR NO KEY UPDATE", [departmentId]);
          if (!await deps.lockDepartmentForWrite(db, departmentId)) {
            await db.query("ROLLBACK");
            return reply.code(423).send({ error: "This location is read-only while it is a redundancy standby or fenced site." });
          }
          const currentSettings = await db.query("SELECT 1 FROM churchtools_sync_settings WHERE department_id=$1 AND instance_url=$2 AND encrypted_login_token=$3 FOR SHARE",
            [departmentId, config.instance_url, config.encrypted_login_token]);
          if (!currentSettings.rowCount) throw new ChurchToolsFinanceReviewError("The ChurchTools connection changed. Load a fresh review.");
          const replay = await readChurchToolsFinanceReceipt(db, scope, batchId);
          let result = replay;
          if (!result) {
            const review = await reviewFinanceMapping(db, departmentId, config.instance_url, source);
            if (!review.canApply) throw new ChurchToolsFinanceReviewError("Enable the local Finance module before applying a mapping.");
            if (review.reviewHash !== reviewHash) throw new ChurchToolsFinanceReviewError("The finance chart changed after review. Load a fresh review.");
            const plan = planChurchToolsFinanceMasterData(review, selections);
            result = await applyChurchToolsFinanceMasterData(db, scope, request.authenticatedUser?.id ?? null, batchId, plan);
          }
          await db.query("COMMIT");
          return reply.header("Cache-Control", "private, no-store").send({ ...result, replayed: Boolean(replay) });
        } catch (error) {
          await db.query("ROLLBACK");
          throw error;
        } finally { db.release(); }
      } catch (error) {
        const status = error instanceof ChurchToolsFinanceReviewError ? 409
          : error instanceof ChurchToolsReadError && [401, 403].includes(error.status) ? 403 : 400;
        return reply.code(status).send({ error: error instanceof Error ? error.message : "Could not apply the reviewed ChurchTools finance mapping." });
      }
    });
    routes.get<{ Querystring: { periodId: string; startDate: string; endDate: string } }>("/api/modules/sync/churchtools/finance/preview", {
      schema: { querystring: { type: "object", additionalProperties: false, required: ["periodId", "startDate", "endDate"], properties: {
        periodId: { type: "string", pattern: "^[1-9][0-9]{0,15}$" }, startDate: { type: "string", format: "date" }, endDate: { type: "string", format: "date" },
      } } },
    }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const config = await settings(dept);
      if (!config) return reply.code(404).send({ error: "Configure ChurchTools before reviewing its finance data." });
      const { periodId, startDate, endDate } = request.query;
      if (!financeDay(startDate) || !financeDay(endDate) || startDate > endDate) return reply.code(400).send({ error: "Choose a valid finance preview date range." });
      try {
        const token = decrypt(config.encrypted_login_token);
        const periods = await listChurchToolsFinancePeriods(config.instance_url, token);
        const period = periods.find((item) => item.periodId === periodId);
        if (!period) return reply.code(404).send({ error: "ChurchTools did not return the selected accounting period." });
        if (startDate < period.startDate || endDate > period.endDate) return reply.code(400).send({ error: "The preview dates must stay within the selected ChurchTools accounting period." });
        const periodQuery = new URLSearchParams({ accounting_period_id: periodId });
        const [accounts, costCenters, financeTables] = await Promise.all([
          get(config.instance_url, token, `finance/accounts?${periodQuery}&calculate_balance=false`)
            .then((payload) => readChurchToolsFinanceCodes(payload, periodId, "account")),
          get(config.instance_url, token, `finance/costcenters?${periodQuery}`)
            .then((payload) => readChurchToolsFinanceCodes(payload, periodId, "cost center")),
          pool!.query<{ installed: boolean }>(`SELECT to_regclass('public.finance_accounts') IS NOT NULL
            AND to_regclass('public.finance_cost_centers') IS NOT NULL AND to_regclass('public.finance_accounting_years') IS NOT NULL AS installed`),
        ]);
        const journal = await readChurchToolsFinanceJournal((page, limit) => {
          const query = new URLSearchParams({ accounting_period_id: periodId, start_date: startDate, end_date: endDate,
            order_by: "date", order_direction: "ASC", page: String(page), limit: String(limit) });
          return get(config.instance_url, token, `finance/transactions?${query}`);
        }, accounts, costCenters, startDate, endDate);
        let target = null;
        if (financeTables.rows[0]?.installed) {
          const [targetAccounts, targetCostCenters, targetPeriods] = await Promise.all([
            pool!.query<{ code: string; active: boolean }>("SELECT code,active FROM finance_accounts WHERE department_id=$1", [dept]),
            pool!.query<{ code: string; active: boolean }>("SELECT code,active FROM finance_cost_centers WHERE department_id=$1", [dept]),
            pool!.query<{ startDate: string; endDate: string; status: string; year: number }>(`SELECT start_date::text AS "startDate",end_date::text AS "endDate",status,accounting_year AS year
              FROM finance_accounting_years WHERE department_id=$1 AND start_date<=$3 AND end_date>=$2 ORDER BY start_date,accounting_year`,
            [dept, period.startDate, period.endDate]),
          ]);
          const exact = targetPeriods.rows.length === 1 && targetPeriods.rows[0].startDate === period.startDate && targetPeriods.rows[0].endDate === period.endDate
            ? targetPeriods.rows[0] : null;
          target = {
            accounts: compareChurchToolsFinanceCodes(accounts, targetAccounts.rows),
            costCenters: compareChurchToolsFinanceCodes(costCenters, targetCostCenters.rows),
            periodMatch: exact ? "exact" : targetPeriods.rows.length ? "overlap" : "missing",
            matchingYear: exact?.year ?? null, matchingStatus: exact?.status ?? null,
          };
        }
        return reply.header("Cache-Control", "private, no-store").send({
          period, startDate, endDate, source: { accounts: accounts.size, costCenters: costCenters.size }, journal, target,
        });
      } catch (error) {
        const status = error instanceof ChurchToolsFinanceRangeError ? 413
          : error instanceof ChurchToolsReadError && [401, 403].includes(error.status) ? 403 : 400;
        return reply.code(status).send({ error: error instanceof Error ? error.message : "Could not preview ChurchTools finance data." });
      }
    });
    type ArrangementMediaBody = { songId: string; arrangementId: string; reviewHash?: string; selection?: { chart?: string; audio?: string } };
    const sourceMediaId = { type: "string", pattern: "^[1-9][0-9]{0,15}$" };
    routes.post<{ Body: ArrangementMediaBody }>("/api/modules/sync/churchtools/arrangement-media", {
      schema: { body: { type: "object", additionalProperties: false, required: ["songId", "arrangementId"], properties: {
        songId: sourceMediaId, arrangementId: sourceMediaId, reviewHash: { type: "string", pattern: "^[a-f0-9]{64}$" },
        selection: { type: "object", additionalProperties: false, minProperties: 1, properties: { chart: sourceMediaId, audio: sourceMediaId } },
      } } },
    }, async (request, reply) => {
      const departmentId = await department(request, reply, true);
      if (!departmentId || !deps.validateMutation(request, reply)) return reply;
      const actor = request.authenticatedUser?.id;
      if (!actor) return reply.code(403).send({ error: "Sign in to review worship arrangement media." });
      const config = await settings(departmentId);
      if (!config) return reply.code(404).send({ error: "Configure ChurchTools before reviewing arrangement media." });
      const { songId, arrangementId, reviewHash, selection } = request.body;
      if (!!reviewHash !== !!selection) return reply.code(400).send({ error: "Review the arrangement and select attachments before applying links." });
      const scope = { departmentId, instanceUrl: config.instance_url, songId, arrangementId };
      const target = await loadArrangementMediaTarget(pool!, scope);
      if (!target) return reply.code(404).send({ error: "Import this song and arrangement into the local worship catalog first." });
      let entries: ReturnType<typeof readChurchToolsArrangementMedia>;
      try {
        const token = decrypt(config.encrypted_login_token);
        const signal = AbortSignal.timeout(20_000);
        const [arrangement, files] = await Promise.all([
          get(config.instance_url, token, `songs/${songId}/arrangements/${arrangementId}`, signal),
          get(config.instance_url, token, `files/song_arrangement/${arrangementId}`, signal),
        ]);
        entries = readChurchToolsArrangementMedia(arrangement, files, arrangementId);
      } catch (error) {
        const status = error instanceof ChurchToolsReadError && [401, 403, 404].includes(error.status) ? error.status : 400;
        return reply.code(status).send({ error: error instanceof Error ? error.message : "Could not read ChurchTools arrangement media." });
      }
      if (!reviewHash || !selection) return reply.header("Cache-Control", "private, no-store").send(buildArrangementMediaReview(scope, target, entries));
      const db = await pool!.connect();
      try {
        await db.query("BEGIN");
        await db.query("SET LOCAL lock_timeout = '5s'");
        if (!await deps.lockDepartmentForWrite(db, departmentId)) {
          await db.query("ROLLBACK");
          return reply.code(423).send({ error: "This location is read-only." });
        }
        const current = await db.query(`SELECT 1 FROM churchtools_sync_settings
          WHERE department_id=$1 AND instance_url=$2 AND encrypted_login_token=$3 FOR SHARE`,
        [departmentId, config.instance_url, config.encrypted_login_token]);
        const locked = current.rowCount ? await loadArrangementMediaTarget(db, scope, true) : null;
        if (!locked) throw new ArrangementMediaReviewError("The ChurchTools connection or local arrangement changed. Review it again.");
        const result = await applyArrangementMedia(db, scope, locked, entries, selection, actor, reviewHash);
        await db.query("COMMIT");
        return reply.header("Cache-Control", "private, no-store").send(result);
      } catch (error) {
        await db.query("ROLLBACK");
        if (error instanceof ArrangementMediaReviewError) return reply.code(409).send({ error: error.message });
        if (error && typeof error === "object" && "code" in error && error.code === "55P03") {
          return reply.code(409).send({ error: "The local arrangement is busy. Try the review again." });
        }
        throw error;
      } finally { db.release(); }
    });

    type TemplateImportBody = { kind: ChurchToolsTemplateKind; reviewHash?: string; sourceIds?: string[];
      calendarMappings?: TemplateCalendarMapping[]; staffingRoleMappings?: TemplateStaffingRoleMapping[] };
    routes.post<{ Body: TemplateImportBody }>("/api/modules/sync/churchtools/service-templates", {
      schema: { body: { type: "object", additionalProperties: false, required: ["kind"], properties: {
        kind: { type: "string", enum: ["event", "agenda"] }, reviewHash: { type: "string", pattern: "^[a-f0-9]{64}$" },
        sourceIds: { type: "array", minItems: 1, maxItems: 25, uniqueItems: true, items: { type: "string", pattern: "^[1-9][0-9]{0,15}$" } },
        calendarMappings: { type: "array", maxItems: 100, items: { type: "object", additionalProperties: false,
          required: ["sourceCalendarKey", "calendarId"], properties: {
            sourceCalendarKey: { type: "string", pattern: "^[a-f0-9]{64}$" }, calendarId: { type: "string", format: "uuid" },
          } } },
        staffingRoleMappings: { type: "array", maxItems: 1000, items: { type: "object", additionalProperties: false,
          required: ["sourceStaffingRoleKey", "staffingRoleId"], properties: {
            sourceStaffingRoleKey: { type: "string", pattern: "^[a-f0-9]{64}$" }, staffingRoleId: { type: "string", format: "uuid" },
          } } },
      } } },
    }, async (request, reply) => {
      const departmentId = await department(request, reply, true);
      if (!departmentId || !deps.validateMutation(request, reply)) return reply;
      const config = await settings(departmentId);
      if (!config) return reply.code(404).send({ error: "Configure ChurchTools before reviewing service templates." });
      const { kind, reviewHash, sourceIds, calendarMappings, staffingRoleMappings } = request.body;
      if (!!reviewHash !== !!sourceIds) return reply.code(400).send({ error: "Select reviewed templates before importing." });
      const scope = { departmentId, instanceUrl: config.instance_url, kind };
      let templates: ReturnType<typeof readChurchToolsServiceTemplates>;
      try {
        const token = decrypt(config.encrypted_login_token);
        const signal = AbortSignal.timeout(20_000);
        const readCatalog = (path: string) => get(config.instance_url, token, path, signal);
        const readRoles = () => loadTemplateRoles(readCatalog,
          error => error instanceof ChurchToolsReadError && [403, 404].includes(error.status));
        if (kind === "event") {
          const [source, roles] = await Promise.all([
            loadTemplateCatalog("eventtemplates", readCatalog),
            readRoles(),
          ]);
          templates = readChurchToolsServiceTemplates(kind, source, roles);
        } else {
          const source = await loadTemplateCatalog("agendatemplates", readCatalog);
          templates = readChurchToolsServiceTemplates(kind, source);
          if (templates.some(template => template.omitted.includes("agenda.responsible"))) {
            try {
              const roles = await readRoles();
              templates = readChurchToolsServiceTemplates(kind, source, roles);
            } catch (error) {
              // Keep the original review with explicit omissions when the catalog is inaccessible.
              if (!(error instanceof ChurchToolsReadError && [403, 404].includes(error.status))) throw error;
            }
          }
        }
      } catch (error) {
        const status = error instanceof ChurchToolsReadError && [401, 403, 404].includes(error.status) ? error.status : 400;
        return reply.code(status).send({ error: error instanceof Error ? error.message : "Could not read ChurchTools service templates." });
      }
      if (!reviewHash || !sourceIds) {
        try {
          const review = await reviewChurchToolsServiceTemplates(pool!, scope, templates, false, calendarMappings, staffingRoleMappings);
          return reply.header("Cache-Control", "private, no-store").send(publicChurchToolsServiceTemplateReview(review));
        } catch (error) {
          if (error instanceof ServiceTemplateReviewError) return reply.code(409).send({ error: error.message });
          throw error;
        }
      }
      const db = await pool!.connect();
      try {
        await db.query("BEGIN");
        await db.query("SET LOCAL lock_timeout = '5s'");
        if (!await deps.lockDepartmentForWrite(db, departmentId)) {
          await db.query("ROLLBACK");
          return reply.code(423).send({ error: "This location is read-only." });
        }
        const current = await db.query(`SELECT 1 FROM churchtools_sync_settings
          WHERE department_id=$1 AND instance_url=$2 AND encrypted_login_token=$3 FOR SHARE`,
        [departmentId, config.instance_url, config.encrypted_login_token]);
        if (!current.rowCount) throw new ServiceTemplateReviewError("The ChurchTools connection changed. Open a fresh review.");
        const review = await reviewChurchToolsServiceTemplates(db, scope, templates, true, calendarMappings, staffingRoleMappings);
        const result = await applyChurchToolsServiceTemplates(db, scope, review, reviewHash, sourceIds);
        await db.query("COMMIT");
        return reply.header("Cache-Control", "private, no-store").send(result);
      } catch (error) {
        await db.query("ROLLBACK");
        if (error instanceof ServiceTemplateReviewError) return reply.code(409).send({ error: error.message });
        if (error && typeof error === "object" && "code" in error && error.code === "55P03") {
          return reply.code(409).send({ error: "Service templates are busy. Open a fresh review." });
        }
        throw error;
      } finally { db.release(); }
    });

    type AbsenceReviewFields = { personId: string; from: string; through: string };
    type AbsenceImportBody = AbsenceReviewFields & { reviewHash: string; sourceIds: string[] };
    const absenceReviewProperties = {
      personId: { type: "string", pattern: "^[1-9][0-9]{0,15}$" }, from: { type: "string", format: "date" },
      through: { type: "string", format: "date" },
    } as const;
    function validAbsenceImportQuery({ from, through }: AbsenceReviewFields) {
      return validVolunteerAbsenceRange({ startsOn: from, endsOn: through }) && through !== "9999-12-31";
    }
    async function churchToolsAbsenceSource(config: Settings, { personId, from, through }: AbsenceReviewFields) {
      const nextDay = new Date(Date.parse(through) + 86_400_000).toISOString().slice(0, 10);
      const query = new URLSearchParams({ from, to: nextDay, order_direction: "ASC" });
      const source = await get(config.instance_url, decrypt(config.encrypted_login_token), `persons/${personId}/absences?${query}`);
      const preview = readChurchToolsAbsencePreview(source, personId, from, through);
      if (!preview.dates.some(({ startUtc }) => startUtc)) return { preview, sourceZone: null };
      // Configuration exposes the source application's IANA time zone. An
      // unavailable value keeps timed rows ineligible while dates stay usable.
      const configPayload = await get(config.instance_url, decrypt(config.encrypted_login_token), "config").catch(() => null);
      return { preview, sourceZone: canonicalTimeZone(configPayload?.timezone) };
    }
    function absenceSourceError(error: unknown, reply: FastifyReply) {
      const status = error instanceof ChurchToolsReadError && [401, 403, 404].includes(error.status) ? error.status : 400;
      return reply.code(status).send({ error: error instanceof Error ? error.message : "Could not read ChurchTools absences." });
    }
    routes.get<{ Querystring: AbsenceReviewFields }>("/api/modules/sync/churchtools/absence-preview", {
      schema: { querystring: { type: "object", additionalProperties: false, required: ["personId", "from", "through"],
        properties: absenceReviewProperties,
      } },
    }, async (request, reply) => {
      const dept = await department(request, reply, true);
      if (!dept) return reply;
      const config = await settings(dept);
      if (!config) return reply.code(404).send({ error: "Configure ChurchTools before reviewing absences." });
      if (!validAbsenceImportQuery(request.query)) return reply.code(400).send({ error: "Choose a date range of up to 366 calendar days." });
      const scope = { departmentId: dept, instanceUrl: config.instance_url, ...request.query };
      const contact = await verifiedAbsenceContact(pool!, scope);
      if (!contact) return reply.code(404).send({ error: "Verify this person through a fresh ChurchTools People migration first." });
      let source: Awaited<ReturnType<typeof churchToolsAbsenceSource>>;
      try { source = await churchToolsAbsenceSource(config, scope); }
      catch (error) { return absenceSourceError(error, reply); }
      const { records: _records, ...preview } = await reviewChurchToolsAbsenceImport(pool!, scope, contact, source.preview, false, source.sourceZone);
      return reply.header("Cache-Control", "private, no-store").send(preview);
    });
    routes.post<{ Body: AbsenceImportBody }>("/api/modules/sync/churchtools/absence-import", {
      schema: { body: { type: "object", additionalProperties: false, required: ["personId", "from", "through", "reviewHash", "sourceIds"], properties: {
        ...absenceReviewProperties, reviewHash: { type: "string", pattern: "^[a-f0-9]{64}$" },
        sourceIds: { type: "array", minItems: 1, maxItems: 25, uniqueItems: true,
          items: { type: "string", pattern: "^[1-9][0-9]{0,15}$" } },
      } } },
    }, async (request, reply) => {
      const dept = await department(request, reply, true);
      if (!dept || !deps.validateMutation(request, reply)) return reply;
      const config = await settings(dept);
      if (!config) return reply.code(404).send({ error: "Configure ChurchTools before importing absences." });
      const { reviewHash, sourceIds, personId, from, through } = request.body;
      const scope = { departmentId: dept, instanceUrl: config.instance_url, personId, from, through };
      if (!validAbsenceImportQuery(scope)) return reply.code(400).send({ error: "Choose a date range of up to 366 calendar days." });
      const contact = await verifiedAbsenceContact(pool!, scope);
      if (!contact) return reply.code(404).send({ error: "Verify this person through a fresh ChurchTools People migration first." });
      let source: Awaited<ReturnType<typeof churchToolsAbsenceSource>>;
      try { source = await churchToolsAbsenceSource(config, scope); }
      catch (error) { return absenceSourceError(error, reply); }
      const db = await pool!.connect();
      try {
        await db.query("BEGIN");
        await db.query("SET LOCAL lock_timeout = '5s'");
        if (!await deps.lockDepartmentForWrite(db, dept)) {
          await db.query("ROLLBACK");
          return reply.code(423).send({ error: "This location is read-only." });
        }
        const current = await db.query(`SELECT 1 FROM churchtools_sync_settings
          WHERE department_id=$1 AND instance_url=$2 AND encrypted_login_token=$3 FOR SHARE`,
        [dept, config.instance_url, config.encrypted_login_token]);
        if (!current.rowCount || await verifiedAbsenceContact(db, scope, true) !== contact) {
          throw new AbsenceImportReviewError("The verified person or ChurchTools connection changed.");
        }
        const review = await reviewChurchToolsAbsenceImport(db, scope, contact, source.preview, true, source.sourceZone);
        const result = await applyChurchToolsAbsenceImport(db, scope, contact, review, reviewHash, sourceIds);
        await db.query("COMMIT");
        return reply.header("Cache-Control", "private, no-store").send(result);
      } catch (error) {
        await db.query("ROLLBACK");
        if (error instanceof AbsenceImportReviewError) return reply.code(409).send({ error: error.message });
        if (error && typeof error === "object" && "code" in error && error.code === "55P03") {
          return reply.code(409).send({ error: "Availability is busy. Open a fresh review." });
        }
        throw error;
      } finally { db.release(); }
    });

    type PersonClassificationBody = { personId: string; loginToken: string; review?: string };
    routes.post<{ Body: PersonClassificationBody }>("/api/modules/sync/churchtools/person-classification", {
      schema: { body: { type: "object", additionalProperties: false, required: ["personId", "loginToken"], properties: {
        personId: { type: "string", pattern: "^[1-9][0-9]{0,15}$" },
        loginToken: { type: "string", pattern: "^[-A-Za-z0-9._~+/=]{8,512}$" },
        review: { type: "string", minLength: 1, maxLength: 1800 },
      } } },
    }, async (request, reply) => {
      const { personId, loginToken, review } = request.body;
      request.body.loginToken = "";
      reply.header("Cache-Control", "private, no-store");
      const dept = await department(request, reply, true);
      if (!dept || !deps.validateMutation(request, reply)) return reply;
      const actor = request.authenticatedUser?.id;
      const config = await settings(dept);
      if (!actor || !config) return reply.code(403).send({ error: "Configure ChurchTools and sign in to review People classifications." });
      try {
        const endpoint = new URL(config.instance_url);
        if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) throw new Error();
      } catch {
        return reply.code(409).send({ error: "Use a configured HTTPS ChurchTools connection." });
      }

      const verified = await pool!.query<{ source_person_id: string }>(`SELECT proof.source_person_id
        FROM department_memberships member JOIN contacts person ON person.id=member.contact_id
          AND person.department_id=member.department_id AND person.archived_at IS NULL
        JOIN churchtools_migration_person_provenance proof ON proof.department_id=person.department_id AND proof.contact_id=person.id
        WHERE member.department_id=$1 AND member.user_id=$2 AND proof.instance_url=$3`, [dept, actor, config.instance_url]);
      const ownerId = verified.rows[0]?.source_person_id;
      if (!ownerId) return reply.code(403).send({ error: "Link your account to a verified ChurchTools People record at this location." });

      type LocalPerson = { id: string; first_name: string; last_name: string; status: string };
      const matchPerson = `SELECT p.id,p.first_name,p.last_name,p.status FROM churchtools_migration_person_provenance proof
        JOIN contacts p ON p.id=proof.contact_id AND p.department_id=proof.department_id AND p.archived_at IS NULL
        WHERE proof.department_id=$1 AND proof.instance_url=$2 AND proof.source_person_id=$3`;
      const personArgs = [dept, config.instance_url, personId];
      const local = (await pool!.query<LocalPerson>(matchPerson, personArgs)).rows[0];
      if (!local) return reply.code(404).send({ error: "No verified active People record is linked to that ChurchTools ID at this location." });

      const signal = AbortSignal.timeout(20_000);
      let status: ReturnType<typeof churchToolsPersonStatus> = null;
      let tags: ReturnType<typeof churchToolsPersonTags> = null;
      try {
        const identity = await get(config.instance_url, loginToken, "whoami", signal);
        if (personalChurchToolsId(identity) !== ownerId) {
          return reply.code(403).send({ error: "Use the personal ChurchTools token for your own verified account." });
        }
        const person = await get(config.instance_url, loginToken, `persons/${personId}`, signal);
        if (!isVisibleChurchToolsHistoryPerson(person, personId)) {
          return reply.code(403).send({ error: "ChurchTools did not confirm current visibility for this person." });
        }
        const optional = async (path: string) => {
          try { return await get(config.instance_url, loginToken, path, signal); }
          catch (error) {
            if (error instanceof ChurchToolsReadError && [403, 404].includes(error.status)) return null;
            throw error;
          }
        };
        const [masters, sourceTags] = await Promise.all([
          optional("person/masterdata"),
          review ? Promise.resolve(null) : optional(`tags/person/${personId}`),
        ]);
        status = churchToolsPersonStatus(person, masters);
        tags = churchToolsPersonTags(sourceTags);
      } catch (error) {
        if (error instanceof ChurchToolsReadError && [401, 403, 404].includes(error.status)) {
          return reply.code(403).send({ error: "ChurchTools did not permit this account to review this person." });
        }
        return reply.code(400).send({ error: "Could not verify this ChurchTools classification. Try the review again." });
      }

      const binding = createHash("sha256").update(JSON.stringify([
        "ct-person-classification", dept, config.instance_url, actor, ownerId, personId, local.id, local.status, status,
      ])).digest("hex");
      const proposed = status?.proposed;
      const eligible = proposed && ["member", "visitor"].includes(local.status) && proposed !== local.status;
      if (!review) return {
        personId, localName: `${local.first_name} ${local.last_name}`.trim(), localStatus: local.status, status, tags,
        review: eligible ? encrypt(JSON.stringify({ binding, expiresAt: Date.now() + 15 * 60_000 })) : null,
      };
      const stale = () => reply.code(409).send({ error: "The People classification review changed or expired. Review it again." });
      try {
        const proof = JSON.parse(decrypt(review));
        if (!eligible || proof.binding !== binding || typeof proof.expiresAt !== "number" || proof.expiresAt <= Date.now()) return stale();
      } catch { return stale(); }

      const client = await pool!.connect();
      try {
        await client.query("BEGIN");
        if (!await deps.lockDepartmentForWrite(client, dept)) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "This location is read-only." });
        }
        const current = (await client.query<LocalPerson>(`${matchPerson} FOR UPDATE OF p,proof`, personArgs)).rows[0];
        const currentSettings = await client.query("SELECT 1 FROM churchtools_sync_settings WHERE department_id=$1 AND instance_url=$2 FOR SHARE", [dept, config.instance_url]);
        if (!current || current.id !== local.id || current.status !== local.status || !currentSettings.rowCount) {
          await client.query("ROLLBACK");
          return stale();
        }
        await client.query("SELECT set_config('smart_church.actor_id',$1,true)", [actor]);
        await client.query("UPDATE contacts SET status=$3 WHERE department_id=$1 AND id=$2", [dept, local.id, proposed]);
        await client.query(`INSERT INTO people_record_history
          (id,department_id,contact_id,actor_user_id,action,subject,before_value,after_value)
          VALUES($1,$2,$3,$4,'profile_updated','churchtools_status',$5::jsonb,$6::jsonb)`,
          [randomUUID(), dept, local.id, actor, JSON.stringify({ status: local.status }), JSON.stringify({
            status: proposed, sourceInstance: config.instance_url, sourcePersonId: personId, sourceStatusId: status?.sourceId,
          })]);
        await client.query("COMMIT");
      } catch (error) { await client.query("ROLLBACK"); throw error; }
      finally { client.release(); }
      deps.realtime.publish("people-records:changed", dept, { contactId: local.id });
      deps.realtime.publish("core:contacts:changed", dept, { contactId: local.id });
      return { updated: true, status: proposed };
    });

    type GroupStructureBody = { groupId: string; loginToken: string; review?: string; fields?: ("type" | "parent")[] };
    routes.post<{ Body: GroupStructureBody }>("/api/modules/sync/churchtools/group-structure", {
      schema: { body: { type: "object", additionalProperties: false, required: ["groupId", "loginToken"], properties: {
        groupId: { type: "string", pattern: "^[1-9][0-9]{0,15}$" },
        loginToken: { type: "string", pattern: "^[-A-Za-z0-9._~+/=]{8,512}$" },
        review: { type: "string", minLength: 1, maxLength: 1800 },
        fields: { type: "array", minItems: 1, maxItems: 2, uniqueItems: true, items: { enum: ["type", "parent"] } },
      } } },
    }, async (request, reply) => {
      const { groupId, loginToken, review, fields } = request.body;
      request.body.loginToken = "";
      reply.header("Cache-Control", "private, no-store");
      const dept = await department(request, reply, true);
      if (!dept || !deps.validateMutation(request, reply)) return reply;
      if (!!review !== !!fields) return reply.code(400).send({ error: "Select reviewed fields to apply." });
      const actor = request.authenticatedUser?.id;
      const config = await settings(dept);
      if (!actor || !config) return reply.code(403).send({ error: "Configure ChurchTools and sign in to review group structure." });
      try {
        const endpoint = new URL(config.instance_url);
        if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) throw new Error();
      } catch {
        return reply.code(409).send({ error: "Use a configured HTTPS ChurchTools connection." });
      }
      const identity = await pool!.query<{ source_person_id: string }>(`SELECT proof.source_person_id
        FROM department_memberships member JOIN contacts person ON person.id=member.contact_id
          AND person.department_id=member.department_id AND person.archived_at IS NULL
        JOIN churchtools_migration_person_provenance proof ON proof.department_id=person.department_id AND proof.contact_id=person.id
        WHERE member.department_id=$1 AND member.user_id=$2 AND proof.instance_url=$3`, [dept, actor, config.instance_url]);
      const ownerId = identity.rows[0]?.source_person_id;
      if (!ownerId) return reply.code(403).send({ error: "Link your account to a verified ChurchTools People record at this location." });

      type GroupStructureTarget = {
        id: string; name: string; group_type: string; parent_group_id: string | null; source_group_guid: string;
        imported_type_id: string | null; imported_parent_id: string | null;
      };
      const targetSql = `SELECT target.id,target.name,target.group_type,target.parent_group_id,
        receipt.source_group_guid::text,receipt.imported_type_id,receipt.imported_parent_id
        FROM churchtools_migration_group_structure receipt
        JOIN church_groups target ON target.id=receipt.group_id AND target.department_id=receipt.department_id
          AND target.source_system IS NULL AND target.status='active'
        WHERE receipt.department_id=$1 AND receipt.instance_url=$2 AND receipt.source_group_id=$3`;
      const args = [dept, config.instance_url, groupId];
      const local = (await pool!.query<GroupStructureTarget>(targetSql, args)).rows[0];
      const signal = AbortSignal.timeout(20_000);
      let source: ReturnType<typeof readStructureGroup>;
      let type: ReturnType<typeof readStructureDefinition> = null;
      let category: ReturnType<typeof readStructureDefinition> = null;
      let parent: { id: string; name: string; guid: string } | null = null;
      try {
        if (personalChurchToolsId(await get(config.instance_url, loginToken, "whoami", signal)) !== ownerId) {
          return reply.code(403).send({ error: "Use the personal ChurchTools token for your own verified account." });
        }
        source = readStructureGroup(await get(config.instance_url, loginToken, `groups/${groupId}`, signal), groupId);
        if (!source) return reply.code(403).send({ error: "ChurchTools did not confirm visibility for this group." });
        const optional = async (path: string) => {
          try { return await get(config.instance_url, loginToken, path, signal); }
          catch (error) {
            if (error instanceof ChurchToolsReadError && [403, 404].includes(error.status)) return null;
            throw error;
          }
        };
        const [masterdata, parents] = await Promise.all([
          optional("person/masterdata"),
          source.public && (!fields || fields.includes("parent")) ? optional(`groups/${groupId}/parents?limit=2`) : null,
        ]);
        type = readStructureDefinition(masterdata, "groupTypes", source.typeId);
        category = readStructureDefinition(masterdata, "groupCategories", source.categoryId);
        const parentId = singleVisibleParent(parents);
        if (parentId && parentId !== groupId) {
          const query = new URLSearchParams({ limit: "2" });
          query.append("ids[]", groupId);
          query.append("ids[]", parentId);
          const [sourceParent, edges] = await Promise.all([
            optional(`groups/${parentId}`),
            optional(`groups/hierarchies?${query}`),
          ]);
          const current = readStructureGroup(sourceParent, parentId);
          if (current?.public && confirmsPublicStructureEdge(edges, groupId, parentId)) {
            parent = { id: parentId, name: current.title, guid: current.guid };
          }
        }
      } catch (error) {
        if (error instanceof ChurchToolsReadError && [401, 403, 404].includes(error.status)) {
          return reply.code(403).send({ error: "ChurchTools did not permit this account to review this group." });
        }
        return reply.code(400).send({ error: "Could not verify the ChurchTools group structure. Try the review again." });
      }

      const parentArgs = parent ? [dept, config.instance_url, parent.id] : null;
      const targetParent = parentArgs ? (await pool!.query<GroupStructureTarget>(targetSql, parentArgs)).rows[0] : null;
      const verified = local?.source_group_guid === source.guid && source.public;
      const typeReady = Boolean(verified && type && !local.group_type && !local.imported_type_id);
      const parentReady = Boolean(verified && parent && targetParent?.source_group_guid === parent.guid
        && !local.parent_group_id && !local.imported_parent_id && await isSafeGroupParent(pool!, dept, local.id, targetParent.id));
      const fingerprint = (field: "type" | "parent") => createHash("sha256").update(JSON.stringify([
        "group-structure", dept, config.instance_url, actor, ownerId, groupId, source.guid, local?.id, field,
        field === "type" ? [typeReady, type] : [parentReady, parent, targetParent?.id],
      ])).digest("hex");
      if (!review || !fields) return {
        sourceName: source.title, type, category, categoryKnown: source.categoryId === null || category !== null,
        parent: parent && { id: parent.id, name: parent.name }, localName: local?.source_group_guid === source.guid ? local.name : null,
        typeReady, parentReady,
        review: typeReady || parentReady ? encrypt(JSON.stringify({
          type: fingerprint("type"), parent: fingerprint("parent"), expiresAt: Date.now() + 15 * 60_000,
        })) : null,
      };
      const stale = () => reply.code(409).send({ error: "The group structure changed or the review expired. Review it again." });
      const applyType = fields.includes("type");
      const applyParent = fields.includes("parent");
      try {
        const proof = JSON.parse(decrypt(review));
        if ((applyType && !typeReady) || (applyParent && !parentReady) || fields.some((field) => proof[field] !== fingerprint(field))
          || typeof proof.expiresAt !== "number" || proof.expiresAt <= Date.now()) return stale();
      } catch { return stale(); }

      const client = await pool!.connect();
      try {
        await client.query("BEGIN");
        if (!await deps.lockDepartmentForWrite(client, dept) || !await lockGroupHierarchy(client, dept)) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "This location is read-only." });
        }
        const current = (await client.query<GroupStructureTarget>(`${targetSql} FOR UPDATE OF receipt,target`, args)).rows[0];
        const currentSettings = await client.query("SELECT 1 FROM churchtools_sync_settings WHERE department_id=$1 AND instance_url=$2 FOR SHARE", [dept, config.instance_url]);
        const currentParent = applyParent && parentArgs
          ? (await client.query<GroupStructureTarget>(`${targetSql} FOR UPDATE OF receipt,target`, parentArgs)).rows[0] : null;
        if (!current || current.id !== local?.id || current.source_group_guid !== source.guid || !currentSettings.rowCount
          || (applyType && (!type || current.group_type || current.imported_type_id))
          || (applyParent && (!parent || !currentParent || currentParent.id !== targetParent?.id || currentParent.source_group_guid !== parent.guid
            || current.parent_group_id || current.imported_parent_id || !await isSafeGroupParent(client, dept, current.id, currentParent.id)))) {
          await client.query("ROLLBACK");
          return stale();
        }
        await client.query("SELECT set_config('smart_church.actor_id',$1,true)", [actor]);
        await client.query(`UPDATE church_groups SET group_type=COALESCE($3,group_type), parent_group_id=COALESCE($4,parent_group_id),updated_at=now()
          WHERE department_id=$1 AND id=$2`, [dept, current.id, applyType ? type!.name : null, applyParent ? currentParent!.id : null]);
        await client.query(`UPDATE churchtools_migration_group_structure SET imported_type_id=COALESCE($4,imported_type_id),
          imported_parent_id=COALESCE($5,imported_parent_id) WHERE department_id=$1 AND instance_url=$2 AND source_group_id=$3`,
          [...args, applyType ? type!.id : null, applyParent ? parent!.id : null]);
        await client.query("COMMIT");
      } catch (error) { await client.query("ROLLBACK"); throw error; }
      finally { client.release(); }
      deps.realtime.publish("core:groups:changed", dept, { action: "churchtools-structure-imported" });
      return { updated: true };
    });

    type WikiCopyBody = { categoryId?: string; pageGuid?: string; review?: string };
    routes.post<{ Body: WikiCopyBody }>("/api/modules/sync/churchtools/wiki-copy", {
      schema: { body: { type: "object", additionalProperties: false, properties: {
        categoryId: { type: "string", pattern: "^[1-9][0-9]{0,15}$" },
        pageGuid: { type: "string", format: "uuid" },
        review: { type: "string", minLength: 1, maxLength: 1800 },
      } } },
    }, async (request, reply) => {
      reply.header("Cache-Control", "private, no-store");
      const dept = await department(request, reply, true);
      if (!dept || !deps.validateMutation(request, reply)) return reply;
      const { categoryId, review } = request.body;
      const guid = wikiGuid(request.body.pageGuid);
      if ((request.body.pageGuid && (!guid || !categoryId)) || (review && !guid)) {
        return reply.code(400).send({ error: "Choose a source category and page for this Wiki review." });
      }
      const actor = request.authenticatedUser?.id;
      const config = await settings(dept);
      if (!actor || !config) return reply.code(403).send({ error: "Configure ChurchTools and sign in to review Wiki pages." });

      const signal = AbortSignal.timeout(20_000);
      let category: { id: string; name: string } | undefined;
      let page: ReturnType<typeof guestWikiRevision>;
      let linkSources: { guid: string; revision: string; title: string }[] = [];
      try {
        const catalog = await fetchGuestWiki(config.instance_url, "categories", signal);
        const categories = catalog === null ? [] : guestWikiCategories(catalog);
        if (!categoryId) return { categories };
        category = categories.find(({ id }) => id === categoryId);
        if (!category) return reply.code(404).send({ error: "ChurchTools did not confirm a guest-readable Wiki category." });
        const root = `categories/${categoryId}/pages`;
        if (!guid) {
          const listing = await fetchGuestWiki(config.instance_url, root, signal);
          if (listing === null) return reply.code(404).send({ error: "ChurchTools did not permit guest access to the category pages." });
          return { category, pages: guestWikiPages(listing, categoryId) };
        }
        page = guestWikiRevision(await fetchGuestWiki(config.instance_url, `${root}/${guid}`, signal), categoryId, guid);
        if (!page) return reply.code(422).send({ error: "This page is unavailable to guests or has unsupported content." });
        const exact = guestWikiRevision(await fetchGuestWiki(config.instance_url, `${root}/${guid}/versions/${page.revision}`, signal), categoryId, guid);
        if (!exact || exact.revision !== page.revision || exact.title !== page.title || exact.text !== page.text) {
          return reply.code(409).send({ error: "ChurchTools did not confirm this exact Wiki revision. Start a fresh review." });
        }
        const format = formatGuestWikiMarkdown(page.text);
        if (!format) return reply.code(422).send({ error: "This Wiki page uses Markdown content that could not be copied safely." });
        if (format.titles.length) {
          const listing = await fetchGuestWiki(config.instance_url, root, signal);
          const sourcePages = listing === null ? [] : guestWikiPages(listing, categoryId);
          linkSources = (await mapConcurrent(format.titles, 4, async (title) => {
            const matches = sourcePages.filter((candidate) => candidate.title === title);
            const candidate = matches[0];
            if (matches.length !== 1 || candidate.guid === guid || title === "." || title === "..") return null;
            const linked = guestWikiIdentity(
              await fetchGuestWiki(config.instance_url, `${root}/${encodeURIComponent(title)}`, signal), categoryId, candidate.guid,
            );
            return linked && linked.title === title && linked.revision === candidate.revision ? linked : null;
          })).filter((link): link is NonNullable<typeof link> => link !== null);
        }
      } catch {
        return reply.code(400).send({ error: "Could not verify public ChurchTools Wiki data. Check the connection and try again." });
      }

      const scope = [dept, config.instance_url, categoryId];
      const wikiAvailable = (db: Pick<PoolClient, "query">, lock = false) => db.query(`SELECT 1 FROM departments d JOIN installation_modules m
        ON m.installation_id=d.installation_id AND m.module_id='wiki' AND m.enabled WHERE d.id=$1 AND 'wiki'=ANY(d.enabled_modules)${lock ? " FOR SHARE OF d,m" : ""}`, [dept]);
      const sourceHash = createHash("sha256").update(JSON.stringify([category, guid, page.revision, page.title, page.text])).digest("hex");
      const destination = async (db: Pick<PoolClient, "query">) => {
        const prior = await db.query<{ source_version: string; source_hash: string; source_category_id: string; status: string | null }>(`SELECT
          receipt.source_version::text,receipt.source_hash,receipt.source_category_id,target.status FROM churchtools_migration_wiki_pages receipt
          LEFT JOIN wiki_pages target ON target.id=receipt.page_id AND target.department_id=receipt.department_id
          WHERE receipt.department_id=$1 AND receipt.instance_url=$2 AND receipt.source_guid=$3`, [dept, config.instance_url, guid]);
        const saved = prior.rows[0];
        if (saved) return { action: saved.source_version === page!.revision && saved.source_hash === sourceHash
          && saved.source_category_id === categoryId && saved.status === "active" ? "existing" : "saved_page_changed", id: null, name: null };
        const mappings = await db.query<{ id: string; name: string | null; archived_at: string | null }>(`SELECT receipt.category_id AS id,target.name,target.archived_at
          FROM churchtools_migration_wiki_categories receipt LEFT JOIN wiki_categories target ON target.id=receipt.category_id
            AND target.department_id=receipt.department_id
          WHERE receipt.department_id=$1 AND receipt.instance_url=$2 AND receipt.source_category_id=$3`, scope);
        const mapped = mappings.rows[0];
        if (mapped && (!mapped.name || mapped.archived_at)) return { action: "category_archived", id: null, name: null };
        if (mapped) {
          const collision = await db.query("SELECT 1 FROM wiki_pages WHERE department_id=$1 AND category_id=$2 AND lower(title)=lower($3) LIMIT 1",
            [dept, mapped.id, page!.title]);
          return { action: collision.rowCount ? "page_title_conflict" : "create", id: mapped.id, name: mapped.name };
        }
        const collision = await db.query("SELECT 1 FROM wiki_categories WHERE department_id=$1 AND lower(name)=lower($2) LIMIT 1", [dept, category!.name]);
        return { action: collision.rowCount ? "category_name_conflict" : "create", id: null, name: category!.name };
      };
      const localWikiLinks = async (db: Pick<PoolClient, "query">) => {
        if (!linkSources.length) return new Map<string, string>();
        const result = await db.query<{ source_guid: string; source_version: string; page_id: string }>(`SELECT receipt.source_guid::text,
          receipt.source_version::text,target.id AS page_id
          FROM churchtools_migration_wiki_pages receipt
          JOIN churchtools_migration_wiki_categories binding USING (department_id,instance_url,source_category_id)
          JOIN wiki_pages target ON target.id=receipt.page_id AND target.department_id=receipt.department_id
            AND target.category_id=binding.category_id AND target.status='active' AND target.audience='managers'
            AND target.redirect_page_id IS NULL AND target.redirect_url IS NULL
          JOIN wiki_categories category ON category.id=binding.category_id AND category.department_id=binding.department_id
            AND category.archived_at IS NULL
          WHERE receipt.department_id=$1 AND receipt.instance_url=$2 AND receipt.source_category_id=$3 AND receipt.source_guid=ANY($4::uuid[])`,
          [...scope, linkSources.map((link) => link.guid)]);
        const mapped = new Map(result.rows.map((entry) => [entry.source_guid, entry]));
        return new Map(linkSources.flatMap((link) => {
          const entry = mapped.get(link.guid);
          return entry?.source_version === link.revision ? [[link.title, entry.page_id] as const] : [];
        }));
      };
      const signature = (target: Awaited<ReturnType<typeof destination>>, links: ReadonlyMap<string, string>) => createHash("sha256").update(JSON.stringify([
        "wiki-copy-format", dept, config.instance_url, actor, categoryId, guid, sourceHash, target, [...links],
      ])).digest("hex");
      if (!(await wikiAvailable(pool!)).rowCount) return reply.code(409).send({ error: "Enable Wiki at this location before copying pages." });
      const target = await destination(pool!);
      const links = await localWikiLinks(pool!);
      if (!review) {
        const preview = formatGuestWikiMarkdown(page.text, links, true);
        if (!preview || !formatGuestWikiMarkdown(page.text, links)) {
          return reply.code(422).send({ error: "The formatted Wiki page exceeds the destination size limit." });
        }
        return {
          category, guid, revision: page.revision, title: page.title, previewHtml: preview.html,
          matchedLinks: preview.matched, omittedReferences: preview.omitted, target,
          review: target.action === "create" ? encrypt(JSON.stringify({ binding: signature(target, links), expiresAt: Date.now() + 15 * 60_000 })) : null,
        };
      }
      const stale = () => reply.code(409).send({ error: "The source revision or destination changed. Start a fresh review." });
      let binding: string;
      try {
        const proof = JSON.parse(decrypt(review));
        if (typeof proof.binding !== "string" || typeof proof.expiresAt !== "number" || proof.expiresAt <= Date.now()
          || target.action !== "create" || proof.binding !== signature(target, links)) return stale();
        binding = proof.binding;
      } catch { return stale(); }

      const client = await pool!.connect();
      let pageId: string;
      try {
        await client.query("BEGIN");
        if (!await deps.lockDepartmentForWrite(client, dept)) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "This location is read-only." });
        }
        const currentSettings = await client.query("SELECT 1 FROM churchtools_sync_settings WHERE department_id=$1 AND instance_url=$2 FOR SHARE", [dept, config.instance_url]);
        if (!currentSettings.rowCount || !(await wikiAvailable(client, true)).rowCount) { await client.query("ROLLBACK"); return stale(); }
        await client.query("LOCK TABLE wiki_categories,wiki_pages IN SHARE ROW EXCLUSIVE MODE");
        const current = await destination(client);
        const currentLinks = await localWikiLinks(client);
        if (current.action !== "create" || signature(current, currentLinks) !== binding) { await client.query("ROLLBACK"); return stale(); }
        const formatted = formatGuestWikiMarkdown(page.text, currentLinks);
        if (!formatted) { await client.query("ROLLBACK"); return stale(); }
        let destinationId = current.id;
        if (!destinationId) {
          destinationId = randomUUID();
          await client.query("INSERT INTO wiki_categories(id,department_id,name,created_by,updated_by) VALUES($1,$2,$3,$4,$4)",
            [destinationId, dept, category.name, actor]);
          await client.query(`INSERT INTO churchtools_migration_wiki_categories(department_id,instance_url,source_category_id,category_id)
            VALUES($1,$2,$3,$4)`, [...scope, destinationId]);
        }
        pageId = randomUUID();
        await client.query(`INSERT INTO wiki_pages(id,department_id,category_id,title,content_html,audience,created_by,updated_by)
          VALUES($1,$2,$3,$4,$5,'managers',$6,$6)`, [pageId, dept, destinationId, page.title, formatted.html, actor]);
        await client.query(`INSERT INTO wiki_page_versions(id,department_id,page_id,title,content_html,editor_user_id) VALUES($1,$2,$3,$4,$5,$6)`,
          [randomUUID(), dept, pageId, page.title, formatted.html, actor]);
        await client.query(`INSERT INTO churchtools_migration_wiki_pages(department_id,instance_url,source_category_id,source_guid,source_version,source_hash,page_id)
          VALUES($1,$2,$3,$4,$5,$6,$7)`, [...scope, guid, page.revision, sourceHash, pageId]);
        await client.query("COMMIT");
      } catch (error) { await client.query("ROLLBACK"); throw error; }
      finally { client.release(); }
      deps.realtime.publish("module:wiki:changed", dept, { action: "churchtools-page-copied", pageId });
      return reply.code(201).send({ created: true, pageId });
    });

    type MembershipHistoryBody = { groupId: string; loginToken: string; cursor?: string };
    routes.post<{ Body: MembershipHistoryBody }>("/api/modules/sync/churchtools/membership-history", {
      schema: { body: { type: "object", additionalProperties: false, required: ["groupId", "loginToken"], properties: {
        groupId: { type: "string", pattern: "^[1-9][0-9]{0,15}$" },
        loginToken: { type: "string", pattern: "^[-A-Za-z0-9._~+/=]{8,512}$" },
        cursor: { type: "string", minLength: 1, maxLength: 1800 },
      } } },
    }, async (request, reply) => {
      const { groupId, cursor, loginToken } = request.body;
      // Keep the personal credential only in this request's local variable.
      request.body.loginToken = "";
      const dept = await department(request, reply, true);
      if (!dept || !deps.validateMutation(request, reply)) return reply;
      const actor = request.authenticatedUser?.id;
      const config = await settings(dept);
      if (!actor || !config) return reply.code(403).send({ error: "Configure ChurchTools and sign in to review membership history." });
      try {
        const source = new URL(config.instance_url);
        if (source.protocol !== "https:" || source.username || source.password || source.search || source.hash) {
          throw new Error("Invalid ChurchTools instance URL.");
        }
      } catch {
        return reply.code(409).send({ error: "Use a configured HTTPS ChurchTools connection to review membership history." });
      }
      const verified = await pool!.query<{ source_person_id: string }>(`SELECT proof.source_person_id
        FROM department_memberships member JOIN contacts person ON person.id=member.contact_id
          AND person.department_id=member.department_id AND person.archived_at IS NULL
        JOIN churchtools_migration_person_provenance proof ON proof.department_id=person.department_id AND proof.contact_id=person.id
        WHERE member.department_id=$1 AND member.user_id=$2 AND proof.instance_url=$3`, [dept, actor, config.instance_url]);
      const ownerSourceId = verified.rows[0]?.source_person_id;
      if (!ownerSourceId) return reply.code(403).send({ error: "Link your account to a verified ChurchTools People record at this location." });
      const binding = { departmentId: dept, instanceUrl: config.instance_url, groupId, ownerSourceId, actor };
      let offsetId: string | undefined;
      if (cursor) {
        try { offsetId = readMembershipHistoryCursor(JSON.parse(decrypt(cursor)), binding) ?? undefined; }
        catch { /* Reject invalid, expired, and differently scoped cursors uniformly. */ }
        if (!offsetId) return reply.code(409).send({ error: "The membership-history review expired. Start a fresh review." });
      }
      const signal = AbortSignal.timeout(20_000);
      try {
        const identity = await get(config.instance_url, loginToken, "whoami", signal);
        if (personalChurchToolsId(identity) !== ownerSourceId) {
          return reply.code(403).send({ error: "Use the personal ChurchTools token for your own verified account." });
        }
        const query = new URLSearchParams({ limit: String(membershipHistoryPageSize), ...(offsetId ? { offset_id: offsetId } : {}) });
        const payload = await get(config.instance_url, loginToken, `groups/${groupId}/members/history?${query}`, signal);
        const source = readChurchToolsMembershipHistoryPage(payload, groupId, offsetId);
        const persons = [...new Set(source.rows.map(({ personId }) => personId))];
        const visible = new Set((await mapConcurrent(persons, 5, async (personId) => {
          try {
            const current = await get(config.instance_url, loginToken, `persons/${personId}`, signal);
            return isVisibleChurchToolsHistoryPerson(current, personId) ? personId : null;
          } catch (error) {
            if (error instanceof ChurchToolsReadError && [401, 403, 404].includes(error.status)) return null;
            throw error;
          }
        })).filter((person): person is string => person !== null));
        return reply.header("Cache-Control", "private, no-store").send({
          sourceInstance: config.instance_url, sourceGroupId: groupId,
          entries: source.rows.filter(({ personId }) => visible.has(personId)),
          nextCursor: source.nextOffset ? encrypt(JSON.stringify(membershipHistoryCursor(binding, source.nextOffset))) : null,
        });
      } catch (error) {
        if (error instanceof ChurchToolsReadError && [401, 403, 404].includes(error.status)) {
          return reply.code(403).send({ error: "ChurchTools did not permit this account to review the group history." });
        }
        return reply.code(400).send({ error: "Could not verify a complete group-history batch. Try the review again." });
      }
    });

    type VolunteerResponseBody = { eventId: string; reviewHash?: string; sourceIds?: string[] };
    routes.post<{ Body: VolunteerResponseBody }>("/api/modules/sync/churchtools/volunteer-responses", {
      schema: { body: { type: "object", additionalProperties: false, required: ["eventId"], properties: {
        eventId: { type: "string", pattern: "^[1-9][0-9]{0,15}$" }, reviewHash: { type: "string", pattern: "^[a-f0-9]{64}$" },
        sourceIds: { type: "array", minItems: 1, maxItems: 40, uniqueItems: true, items: { type: "string", pattern: "^[1-9][0-9]{0,15}$" } },
      } } },
    }, async (request, reply) => {
      const departmentId = await department(request, reply, true);
      if (!departmentId || !deps.validateMutation(request, reply)) return reply;
      const config = await settings(departmentId);
      if (!config) return reply.code(404).send({ error: "Configure ChurchTools before reviewing volunteer responses." });
      const { eventId, reviewHash, sourceIds } = request.body;
      if (!!reviewHash !== !!sourceIds) return reply.code(400).send({ error: "Select reviewed volunteer responses before importing." });
      const scope = { departmentId, instanceUrl: config.instance_url, eventId };
      let source: ReturnType<typeof readChurchToolsVolunteerResponses>;
      try {
        source = readChurchToolsVolunteerResponses(await get(config.instance_url, decrypt(config.encrypted_login_token), `events/${eventId}`), eventId);
      } catch (error) {
        const status = error instanceof ChurchToolsReadError && [401, 403, 404].includes(error.status) ? error.status : 400;
        return reply.code(status).send({ error: error instanceof Error ? error.message : "Could not read ChurchTools volunteer responses." });
      }
      if (!reviewHash || !sourceIds) {
        const review = await reviewChurchToolsVolunteerResponses(pool!, scope, source);
        if (!review) return reply.code(404).send({ error: "Import the matching active event through a fresh ChurchTools migration preview first." });
        const { title, date } = review.event;
        return reply.header("Cache-Control", "private, no-store").send({
          event: { title, date }, counts: review.counts, rows: review.rows, reviewHash: review.reviewHash,
        });
      }
      const db = await pool!.connect();
      try {
        await db.query("BEGIN");
        await db.query("SET LOCAL lock_timeout = '5s'");
        if (!await deps.lockDepartmentForWrite(db, departmentId)) {
          await db.query("ROLLBACK");
          return reply.code(423).send({ error: "This location is read-only." });
        }
        const current = await db.query(`SELECT 1 FROM churchtools_sync_settings
          WHERE department_id=$1 AND instance_url=$2 AND encrypted_login_token=$3 FOR SHARE`,
        [departmentId, config.instance_url, config.encrypted_login_token]);
        const review = current.rowCount ? await reviewChurchToolsVolunteerResponses(db, scope, source, true) : null;
        if (!review) throw new VolunteerResponseReviewError("The event or ChurchTools connection changed.");
        const result = await applyChurchToolsVolunteerResponses(db, scope, review, reviewHash, sourceIds);
        await db.query("COMMIT");
        return reply.header("Cache-Control", "private, no-store").send(result);
      } catch (error) {
        await db.query("ROLLBACK");
        if (error instanceof VolunteerResponseReviewError) return reply.code(409).send({ error: error.message });
        if (error && typeof error === "object" && "code" in error && error.code === "55P03") {
          return reply.code(409).send({ error: "The event is busy. Open a fresh review." });
        }
        throw error;
      } finally { db.release(); }
    });

    type CalendarSeriesScope = { calendarId: string; seriesId: string; timeZone: string; targetCalendarId: string; reviewHash?: string; linkServiceEvents?: boolean };
    const calendarSeriesSchema = { type: "object", additionalProperties: false,
      required: ["calendarId", "seriesId", "timeZone", "targetCalendarId"], properties: {
        calendarId: { type: "string", pattern: "^[1-9][0-9]{0,15}$" },
        seriesId: { type: "string", pattern: "^[1-9][0-9]{0,15}$" },
        timeZone: { type: "string", minLength: 1, maxLength: 80 }, targetCalendarId: { type: "string", format: "uuid" },
        reviewHash: { type: "string", pattern: "^[a-f0-9]{64}$" }, linkServiceEvents: { type: "boolean" },
      } } as const;
    async function calendarSeriesAvailable(dept: string) {
      const { rows } = await pool!.query<{ available: boolean }>(`SELECT to_regclass('public.church_calendar_calendars') IS NOT NULL
        AND to_regclass('public.church_calendar_appointments') IS NOT NULL
        AND to_regclass('public.church_calendar_extra_dates') IS NOT NULL
        AND to_regclass('public.churchtools_migration_calendar_series') IS NOT NULL
        AND EXISTS (SELECT 1 FROM departments d JOIN installation_modules m ON m.installation_id=d.installation_id
          WHERE d.id=$1 AND m.module_id='church-calendar' AND m.enabled) AS available`, [dept]);
      return rows[0]?.available === true;
    }
    const selectPersonalCalendars = `SELECT id,name FROM church_calendar_calendars
      WHERE department_id=$1 AND owner_user_id=$2 AND scope='personal' AND archived_at IS NULL`;
    const selectCalendarSeriesLink = `SELECT link.source_hash,link.appointment_id,
      a.calendar_id,a.archived_at FROM churchtools_migration_calendar_series link
      LEFT JOIN church_calendar_appointments a ON a.department_id=link.department_id AND a.id=link.appointment_id
      WHERE link.department_id=$1 AND link.instance_url=$2 AND link.source_calendar_id=$3 AND link.source_series_id=$4`;
    type CalendarSeriesLink = { source_hash: string; appointment_id: string | null; calendar_id: string | null; archived_at: Date | null };
    function calendarSeriesAction(link: CalendarSeriesLink | undefined, sourceHash: string, targetCalendarId: string) {
      if (!link) return "create";
      if (link.calendar_id !== targetCalendarId || link.archived_at || !link.appointment_id) return "already_linked";
      return link.source_hash === sourceHash ? "already_imported" : "source_changed";
    }
    routes.get("/api/modules/sync/churchtools/calendar-series/targets", async (request, reply) => {
      const dept = await department(request, reply, true);
      if (!dept) return reply;
      const actor = request.authenticatedUser?.id;
      if (!actor) return reply.code(403).send({ error: "Sign in to choose a personal calendar." });
      const available = await calendarSeriesAvailable(dept);
      const calendars = available ? (await pool!.query<{ id: string; name: string }>(selectPersonalCalendars + " ORDER BY name,id", [dept, actor])).rows : [];
      return reply.header("Cache-Control", "private, no-store").send({ available, calendars });
    });
    routes.post<{ Body: CalendarSeriesScope }>("/api/modules/sync/churchtools/calendar-series", { schema: { body: calendarSeriesSchema } }, async (request, reply) => {
      const dept = await department(request, reply, true);
      if (!dept || !deps.validateMutation(request, reply)) return reply;
      const actor = request.authenticatedUser?.id;
      if (!actor) return reply.code(403).send({ error: "Sign in to import to your personal calendar." });
      const config = await settings(dept);
      if (!config) return reply.code(404).send({ error: "Configure ChurchTools before importing appointments." });
      if (!await calendarSeriesAvailable(dept)) return reply.code(409).send({ error: "Enable Calendar before importing a series." });
      const { calendarId, seriesId, timeZone, targetCalendarId, reviewHash, linkServiceEvents = false } = request.body;
      const target = await pool!.query(selectPersonalCalendars + " AND id=$3", [dept, actor, targetCalendarId]);
      if (!target.rowCount) return reply.code(404).send({ error: "Choose an available personal calendar." });
      let review: ReturnType<typeof reviewChurchToolsCalendarSeries>;
      try {
        const path = `calendars/${calendarId}/appointments/${seriesId}`;
        const token = decrypt(config.encrypted_login_token);
        const signal = AbortSignal.timeout(20_000);
        const series = await get(config.instance_url, token, `${path}?include%5B%5D=event`, signal);
        const allDayEnds = await readChurchToolsAllDaySeriesDates(series, calendarId, seriesId,
          (day) => get(config.instance_url, token, `${path}/${day}`, signal));
        review = reviewChurchToolsCalendarSeries(series, calendarId, seriesId, timeZone, allDayEnds);
      } catch (error) {
        if (error instanceof Error && error.name === "TimeoutError") {
          return reply.code(504).send({ error: "ChurchTools took too long to verify every date in the series. Try the review again." });
        }
        const status = error instanceof ChurchToolsReadError && [401, 403, 404].includes(error.status) ? error.status : 400;
        return reply.code(status).send({ error: error instanceof Error ? error.message : "Could not read the ChurchTools appointment series." });
      }
      const args = [dept, config.instance_url, calendarId, seriesId];
      const reviewFingerprint = (links: Awaited<ReturnType<typeof reviewCalendarServiceEventLinks>>) => createHash("sha256")
        .update(JSON.stringify([...args, actor, targetCalendarId, review.sourceHash,
          ...(linkServiceEvents ? [calendarServiceEventLinkFingerprint(links)] : [])])).digest("hex");
      if (!reviewHash) {
        const { rows } = await pool!.query<CalendarSeriesLink>(selectCalendarSeriesLink, args);
        const current = calendarSeriesAction(rows[0], review.sourceHash, targetCalendarId);
        const links = linkServiceEvents && (current === "create" || current === "already_imported")
          ? await reviewCalendarServiceEventLinks(pool!, dept, config.instance_url, review, rows[0]?.appointment_id ?? null, targetCalendarId) : [];
        const action = current === "already_imported" && links.some(({ status }) => status === "ready") ? "link_existing" : current;
        return reply.header("Cache-Control", "private, no-store").send({
          review, reviewHash: reviewFingerprint(links), action,
          eventLinks: links.map(({ originalStart, status }) => ({ originalStart, status })),
        });
      }
      const db = await pool!.connect();
      try {
        await db.query("BEGIN");
        await db.query("SET LOCAL lock_timeout = '5s'");
        if (!await deps.lockDepartmentForWrite(db, dept)) {
          await db.query("ROLLBACK");
          return reply.code(423).send({ error: "This location is read-only." });
        }
        const liveConfig = await db.query(`SELECT 1 FROM churchtools_sync_settings
          WHERE department_id=$1 AND instance_url=$2 AND encrypted_login_token=$3 FOR SHARE`, [dept, config.instance_url, config.encrypted_login_token]);
        const liveCalendar = await db.query(selectPersonalCalendars + " AND id=$3 FOR SHARE", [dept, actor, targetCalendarId]);
        if (!liveConfig.rowCount || !liveCalendar.rowCount) {
          await db.query("ROLLBACK");
          return reply.code(409).send({ error: "The connection or personal calendar changed. Review it again." });
        }
        const { rows: [existing] } = await db.query<CalendarSeriesLink>(selectCalendarSeriesLink + " FOR UPDATE OF link", args);
        const current = calendarSeriesAction(existing, review.sourceHash, targetCalendarId);
        if (current !== "create" && current !== "already_imported") {
          await db.query("ROLLBACK");
          return reply.code(409).send({ error: "This source series already has a local copy. Review changes in Calendar." });
        }
        const links = linkServiceEvents
          ? await reviewCalendarServiceEventLinks(db, dept, config.instance_url, review, existing?.appointment_id ?? null, targetCalendarId, true) : [];
        if (reviewHash !== reviewFingerprint(links)) {
          await db.query("ROLLBACK");
          return reply.code(409).send({ error: "The source series, service events, or destination changed. Review it again before applying." });
        }
        if (existing?.appointment_id) {
          const linkedEvents = await applyCalendarServiceEventLinks(db, existing.appointment_id, actor, links);
          await db.query("COMMIT");
          return reply.header("Cache-Control", "private, no-store").send({
            action: linkedEvents ? "linked_existing" : "already_imported", appointmentId: existing.appointment_id, linkedEvents,
          });
        }
        const appointmentId = randomUUID();
        // Claim the source key before inserting so concurrent retries converge on one local series.
        const claimed = await db.query(`INSERT INTO churchtools_migration_calendar_series
          (department_id,instance_url,source_calendar_id,source_series_id,appointment_id,source_hash)
          VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`, [...args, appointmentId, review.sourceHash]);
        if (!claimed.rowCount) {
          await db.query("ROLLBACK");
          return reply.code(409).send({ error: "Another import just linked this series. Open a fresh review." });
        }
        await db.query(`INSERT INTO church_calendar_appointments
          (id,department_id,calendar_id,title,subtitle,description,starts_at,ends_at,recurrence,internal_only,time_zone,created_by,all_day)
          VALUES($1,$2,$3,$4,$5,$6,$7::timestamp,$8::timestamp,$9::jsonb,true,$10,$11,$12)`, [
          appointmentId, dept, targetCalendarId, review.title, review.subtitle, review.description, review.startsAt, review.endsAt,
          JSON.stringify(review.recurrence), review.zone, actor, review.allDay,
        ]);
        if (review.extraDates.length) await db.query(`INSERT INTO church_calendar_extra_dates(appointment_id,starts_at,ends_at,created_by)
          SELECT $1,dates."startsAt",dates."endsAt",$2 FROM jsonb_to_recordset($3::jsonb) AS dates("startsAt" timestamp,"endsAt" timestamp)`,
        [appointmentId, actor, JSON.stringify(review.extraDates)]);
        const linkedEvents = await applyCalendarServiceEventLinks(db, appointmentId, actor, links);
        await db.query("COMMIT");
        return reply.code(201).header("Cache-Control", "private, no-store").send({ action: "created", appointmentId, linkedEvents });
      } catch (error) {
        await db.query("ROLLBACK");
        if (error && typeof error === "object" && "code" in error && error.code === "55P03") return reply.code(409).send({ error: "The calendar is busy. Retry the reviewed import." });
        throw error;
      } finally { db.release(); }
    });
    routes.get<{ Querystring: JournalScope }>("/api/modules/sync/churchtools/finance/journal-dry-run", {
      schema: { querystring: { type: "object", additionalProperties: false, required: ["periodId", "startDate", "endDate", "sourceCurrency"], properties: {
        periodId: { type: "string", pattern: "^[1-9][0-9]{0,15}$" }, startDate: { type: "string", format: "date" }, endDate: { type: "string", format: "date" },
        sourceCurrency: { type: "string", pattern: "^[A-Z]{3}$" },
      } } },
    }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const config = await settings(dept);
      if (!config) return reply.code(404).send({ error: "Configure ChurchTools before reviewing its finance data." });
      const scope = request.query;
      const invalid = journalScopeError(scope);
      if (invalid) return reply.code(400).send({ error: invalid });
      try {
        const source = await readReviewedJournalSource(config, scope);
        if (!source) return reply.code(404).send({ error: "ChurchTools did not return the selected accounting period." });
        return reply.header("Cache-Control", "private, no-store").send(await evaluateReviewedJournal(pool!, dept, config.instance_url, scope, source));
      } catch (error) {
        const status = error instanceof ChurchToolsFinanceRangeError ? 413
          : error instanceof ChurchToolsReadError && [401, 403].includes(error.status) ? 403 : 400;
        return reply.code(status).send({ error: error instanceof Error ? error.message : "Could not prepare the ChurchTools journal dry-run." });
      }
    });
    routes.get<{ Querystring: JournalScope }>("/api/modules/sync/churchtools/finance/special-journal-review", {
      schema: { querystring: { type: "object", additionalProperties: false, required: ["periodId", "startDate", "endDate", "sourceCurrency"], properties: {
        periodId: { type: "string", pattern: "^[1-9][0-9]{0,15}$" }, startDate: { type: "string", format: "date" }, endDate: { type: "string", format: "date" },
        sourceCurrency: { type: "string", pattern: "^[A-Z]{3}$" },
      } } },
    }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const config = await settings(dept);
      if (!config) return reply.code(404).send({ error: "Configure ChurchTools before reviewing its finance data." });
      const scope = request.query;
      const invalid = journalScopeError(scope);
      if (invalid) return reply.code(400).send({ error: invalid });
      try {
        const token = decrypt(config.encrypted_login_token);
        const periods = await listChurchToolsFinancePeriods(config.instance_url, token);
        const period = periods.find((item) => item.periodId === scope.periodId);
        if (!period) return reply.code(404).send({ error: "ChurchTools did not return the selected accounting period." });
        const rows = await readScopedJournalRows(config.instance_url, token, scope, period, new Map(), new Map());
        const reconciliation = reconcileChurchToolsSpecialJournal(rows);
        const cancellations = await readChurchToolsCancellationReadiness(pool!, {
          departmentId: dept, instanceUrl: config.instance_url, periodId: scope.periodId, sourceCurrency: scope.sourceCurrency,
          fullPeriodAccess: period.fullPeriodAccess, targetWritable: !reconciliation.cancellations.length || await deps.isDepartmentWritable(dept),
        }, reconciliation.cancellations);
        return reply.header("Cache-Control", "private, no-store").send({
          formatVersion: 2, sourceInstance: config.instance_url, period,
          scope, ...reconciliation, cancellations,
        });
      } catch (error) {
        const status = error instanceof ChurchToolsFinanceRangeError ? 413
          : error instanceof ChurchToolsReadError && [401, 403].includes(error.status) ? 403 : 400;
        return reply.code(status).send({ error: error instanceof Error ? error.message : "Could not reconcile ChurchTools tax and cancellation transactions." });
      }
    });
    routes.get<{ Querystring: JournalScope }>("/api/modules/sync/churchtools/finance/split-review", {
      schema: { querystring: { type: "object", additionalProperties: false, required: ["periodId", "startDate", "endDate", "sourceCurrency"], properties: {
        periodId: { type: "string", pattern: "^[1-9][0-9]{0,15}$" }, startDate: { type: "string", format: "date" }, endDate: { type: "string", format: "date" },
        sourceCurrency: { type: "string", pattern: "^[A-Z]{3}$" },
      } } },
    }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const config = await settings(dept);
      if (!config) return reply.code(404).send({ error: "Configure ChurchTools before reviewing its finance data." });
      const scope = request.query;
      const invalid = journalScopeError(scope);
      if (invalid) return reply.code(400).send({ error: invalid });
      try {
        const source = await readReviewedSplitGroups(config, scope);
        if (!source) return reply.code(404).send({ error: "ChurchTools did not return the selected accounting period." });
        return reply.header("Cache-Control", "private, no-store").send(await evaluateReviewedSplits(pool!, dept, config.instance_url, scope, source));
      } catch (error) {
        const status = error instanceof ChurchToolsFinanceRangeError ? 413
          : error instanceof ChurchToolsReadError && [401, 403].includes(error.status) ? 403 : 400;
        return reply.code(status).send({ error: error instanceof Error ? error.message : "Could not prepare the ChurchTools split journal review." });
      }
    });
    routes.post<{ Body: JournalScope & { reviewHash: string; parentIds: string[] } }>("/api/modules/sync/churchtools/finance/split-drafts", {
      schema: { body: { type: "object", additionalProperties: false, required: ["periodId", "startDate", "endDate", "sourceCurrency", "reviewHash", "parentIds"], properties: {
        periodId: { type: "string", pattern: "^[1-9][0-9]{0,15}$" }, startDate: { type: "string", format: "date" }, endDate: { type: "string", format: "date" },
        sourceCurrency: { type: "string", pattern: "^[A-Z]{3}$" }, reviewHash: { type: "string", pattern: "^[a-f0-9]{64}$" },
        parentIds: { type: "array", minItems: 1, maxItems: 25, uniqueItems: true, items: { type: "string", pattern: "^[1-9][0-9]{0,15}$" } },
      } } },
    }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      if (!deps.validateMutation(request, reply)) return reply;
      const config = await settings(dept);
      if (!config) return reply.code(404).send({ error: "Configure ChurchTools before reviewing its finance data." });
      const { periodId, startDate, endDate, sourceCurrency, reviewHash, parentIds } = request.body;
      const scope = { periodId, startDate, endDate, sourceCurrency };
      const invalid = journalScopeError(scope);
      if (invalid) return reply.code(400).send({ error: invalid });
      const linkScope = { departmentId: dept, instanceUrl: config.instance_url, periodId };
      const batchId = journalDraftBatchId(reviewHash, parentIds.map((id) => "split:" + id), scope);
      try {
        const previous = await readJournalDraftReceipt(pool!, linkScope, batchId);
        if (previous) return reply.header("Cache-Control", "private, no-store").send({ ...previous, replayed: true });
        const source = await readReviewedSplitGroups(config, scope);
        if (!source) return reply.code(404).send({ error: "ChurchTools did not return the selected accounting period." });
        const db = await pool!.connect();
        try {
          await db.query("BEGIN");
          await db.query("SET LOCAL lock_timeout = '5s'");
          await db.query("SELECT id FROM departments WHERE id=$1 FOR NO KEY UPDATE", [dept]);
          if (!await deps.lockDepartmentForWrite(db, dept)) {
            await db.query("ROLLBACK");
            return reply.code(423).send({ error: "This location is read-only while it is a redundancy standby or fenced site." });
          }
          const current = await db.query("SELECT 1 FROM churchtools_sync_settings WHERE department_id=$1 AND instance_url=$2 AND encrypted_login_token=$3 FOR SHARE",
            [dept, config.instance_url, config.encrypted_login_token]);
          if (!current.rowCount) throw new ChurchToolsFinanceReviewError("The ChurchTools connection changed. Run a fresh split review.");
          const replay = await readJournalDraftReceipt(db, linkScope, batchId);
          if (replay) {
            await db.query("COMMIT");
            return reply.header("Cache-Control", "private, no-store").send({ ...replay, replayed: true });
          }
          const enabled = await db.query("SELECT 1 FROM departments d JOIN installation_modules m ON m.installation_id=d.installation_id WHERE d.id=$1 AND m.module_id='finance' AND m.enabled FOR SHARE OF m", [dept]);
          if (!enabled.rowCount) throw new ChurchToolsFinanceReviewError("Enable the local Finance module before creating drafts.");
          await db.query("SELECT accounting_year FROM finance_accounting_years WHERE department_id=$1 AND start_date<=$3 AND end_date>=$2 FOR SHARE",
            [dept, source.journal.source.period.startDate, source.journal.source.period.endDate]);
          await db.query("LOCK TABLE finance_transactions IN SHARE ROW EXCLUSIVE MODE");
          await db.query("LOCK TABLE finance_settings IN SHARE MODE");
          const report = await evaluateReviewedSplits(db, dept, config.instance_url, scope, source, true);
          if (report.reviewHash !== reviewHash) throw new ChurchToolsFinanceReviewError("The split journal or its local mappings changed after review. Run a fresh split review.");
          const result = await createFinanceDraftBatch(db, linkScope, request.authenticatedUser?.id ?? null, batchId, planReviewedSplitDrafts(report, parentIds));
          await db.query("COMMIT");
          return reply.code(201).header("Cache-Control", "private, no-store").send({ ...result, replayed: false });
        } catch (error) {
          await db.query("ROLLBACK");
          if (error && typeof error === "object" && "code" in error && error.code === "55P03") throw new ChurchToolsFinanceReviewError("The local journal is busy. Retry the reviewed split draft batch.");
          throw error;
        } finally { db.release(); }
      } catch (error) {
        const status = error instanceof ChurchToolsFinanceReviewError ? 409 : error instanceof ChurchToolsFinanceRangeError ? 413
          : error instanceof ChurchToolsReadError && [401, 403].includes(error.status) ? 403 : 400;
        return reply.code(status).send({ error: error instanceof Error ? error.message : "Could not create the reviewed ChurchTools split journal drafts." });
      }
    });
    routes.post<{ Body: JournalScope & { reviewHash: string; sourceIds: string[] } }>("/api/modules/sync/churchtools/finance/journal-drafts", {
      schema: { body: { type: "object", additionalProperties: false, required: ["periodId", "startDate", "endDate", "sourceCurrency", "reviewHash", "sourceIds"], properties: {
        periodId: { type: "string", pattern: "^[1-9][0-9]{0,15}$" }, startDate: { type: "string", format: "date" }, endDate: { type: "string", format: "date" },
        sourceCurrency: { type: "string", pattern: "^[A-Z]{3}$" }, reviewHash: { type: "string", pattern: "^[a-f0-9]{64}$" },
        sourceIds: { type: "array", minItems: 1, maxItems: 50, uniqueItems: true, items: { type: "string", pattern: "^[1-9][0-9]{0,15}$" } },
      } } },
    }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      if (!deps.validateMutation(request, reply)) return reply;
      const config = await settings(dept);
      if (!config) return reply.code(404).send({ error: "Configure ChurchTools before reviewing its finance data." });
      const { periodId, startDate, endDate, sourceCurrency, reviewHash, sourceIds } = request.body;
      const scope = { periodId, startDate, endDate, sourceCurrency };
      const invalid = journalScopeError(scope);
      if (invalid) return reply.code(400).send({ error: invalid });
      const linkScope = { departmentId: dept, instanceUrl: config.instance_url, periodId };
      const batchId = journalDraftBatchId(reviewHash, sourceIds, scope);
      try {
        const existing = await readJournalDraftReceipt(pool!, linkScope, batchId);
        if (existing) return reply.header("Cache-Control", "private, no-store").send({ ...existing, replayed: true });
        const source = await readReviewedJournalSource(config, scope);
        if (!source) return reply.code(404).send({ error: "ChurchTools did not return the selected accounting period." });
        const db = await pool!.connect();
        try {
          await db.query("BEGIN");
          await db.query("SET LOCAL lock_timeout = '5s'");
          await db.query("SELECT id FROM departments WHERE id=$1 FOR NO KEY UPDATE", [dept]);
          if (!await deps.lockDepartmentForWrite(db, dept)) {
            await db.query("ROLLBACK");
            return reply.code(423).send({ error: "This location is read-only while it is a redundancy standby or fenced site." });
          }
          const current = await db.query("SELECT 1 FROM churchtools_sync_settings WHERE department_id=$1 AND instance_url=$2 AND encrypted_login_token=$3 FOR SHARE",
            [dept, config.instance_url, config.encrypted_login_token]);
          if (!current.rowCount) throw new ChurchToolsFinanceReviewError("The ChurchTools connection changed. Run a fresh journal dry-run.");
          const replay = await readJournalDraftReceipt(db, linkScope, batchId);
          if (replay) {
            await db.query("COMMIT");
            return reply.header("Cache-Control", "private, no-store").send({ ...replay, replayed: true });
          }
          const enabled = await db.query("SELECT 1 FROM departments d JOIN installation_modules m ON m.installation_id=d.installation_id WHERE d.id=$1 AND m.module_id='finance' AND m.enabled FOR SHARE OF m", [dept]);
          if (!enabled.rowCount) throw new ChurchToolsFinanceReviewError("Enable the local Finance module before creating drafts.");
          await db.query("SELECT accounting_year FROM finance_accounting_years WHERE department_id=$1 AND start_date<=$3 AND end_date>=$2 FOR SHARE",
            [dept, source.source.period.startDate, source.source.period.endDate]);
          // Native receipt numbers are not globally unique. Freeze journal writes while checking conflicts and creating this batch.
          await db.query("LOCK TABLE finance_transactions IN SHARE ROW EXCLUSIVE MODE");
          await db.query("LOCK TABLE finance_settings IN SHARE MODE");
          const preview = await evaluateReviewedJournal(db, dept, config.instance_url, scope, source, true);
          if (preview.reviewHash !== reviewHash) throw new ChurchToolsFinanceReviewError("The journal or its local mappings changed after review. Run a fresh journal dry-run.");
          const plan = planReviewedJournalDrafts(preview, sourceIds);
          const result = await createReviewedJournalDrafts(db, linkScope, request.authenticatedUser?.id ?? null, batchId, plan);
          await db.query("COMMIT");
          return reply.code(201).header("Cache-Control", "private, no-store").send({ ...result, replayed: false });
        } catch (error) {
          await db.query("ROLLBACK");
          if (error && typeof error === "object" && "code" in error && error.code === "55P03") {
            throw new ChurchToolsFinanceReviewError("The local journal is busy. Retry the reviewed draft batch.");
          }
          throw error;
        } finally { db.release(); }
      } catch (error) {
        const status = error instanceof ChurchToolsFinanceReviewError ? 409 : error instanceof ChurchToolsFinanceRangeError ? 413
          : error instanceof ChurchToolsReadError && [401, 403].includes(error.status) ? 403 : 400;
        return reply.code(status).send({ error: error instanceof Error ? error.message : "Could not create the reviewed ChurchTools journal drafts." });
      }
    });
    routes.get<{ Querystring: { offset?: number; query?: string } }>("/api/modules/sync/churchtools/membership-details", {
      schema: { querystring: { type: "object", additionalProperties: false, properties: { offset: { type: "integer", minimum: 0, maximum: 2147483647 }, query: { type: "string", maxLength: 120 } } } },
    }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const offset = request.query.offset ?? 0;
      const query = request.query.query?.trim() ?? "";
      const result = await pool!.query<{ encrypted_snapshot: string; group_name: string; person_name: string; source_group_id: string; has_custom_fields: boolean }>(`
        SELECT archive.encrypted_snapshot,archive.source_group_id,church_group.name AS group_name,archive.encrypted_custom_snapshot IS NOT NULL AS has_custom_fields,
          concat_ws(' ',person.first_name,person.last_name) AS person_name
        FROM churchtools_migration_membership_details archive
        JOIN churchtools_sync_settings config ON config.department_id=archive.department_id AND config.instance_url=archive.instance_url
        JOIN church_groups church_group ON church_group.department_id=archive.department_id AND church_group.id=archive.group_id
        JOIN contacts person ON person.department_id=archive.department_id AND person.id=archive.contact_id
        WHERE archive.department_id=$1 AND ($3='' OR strpos(lower(church_group.name),lower($3))>0 OR strpos(lower(concat_ws(' ',person.first_name,person.last_name)),lower($3))>0)
        ORDER BY lower(church_group.name),lower(person.last_name),lower(person.first_name),archive.source_group_id,archive.source_id
        OFFSET $2 LIMIT 21`, [dept, offset, query]);
      const archiveKey = result.rows.length ? cryptoKey() : undefined;
      return reply.header("Cache-Control", "private, no-store").send({
        entries: result.rows.slice(0, 20).map((row) => ({
          group: row.group_name, person: row.person_name, groupSourceId: row.source_group_id,
          hasCustomFields: row.has_custom_fields,
          details: JSON.parse(decrypt(row.encrypted_snapshot, archiveKey)) as ChurchToolsGroupMembership,
        })),
        nextOffset: result.rows.length > 20 ? offset + 20 : null,
      });
    });
    routes.get<{ Querystring: { groupSourceId: string; membershipSourceId: string } }>("/api/modules/sync/churchtools/membership-details/custom", {
      schema: { querystring: { type: "object", additionalProperties: false, required: ["groupSourceId", "membershipSourceId"], properties: {
        groupSourceId: { type: "string", pattern: "^[1-9][0-9]{0,15}$" }, membershipSourceId: { type: "string", pattern: "^[1-9][0-9]{0,15}$" },
      } } },
    }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const result = await pool!.query<{ encrypted_custom_snapshot: string | null }>(`
        SELECT archive.encrypted_custom_snapshot FROM churchtools_migration_membership_details archive
        JOIN churchtools_sync_settings config ON config.department_id=archive.department_id AND config.instance_url=archive.instance_url
        JOIN church_groups church_group ON church_group.department_id=archive.department_id AND church_group.id=archive.group_id
        JOIN contacts person ON person.department_id=archive.department_id AND person.id=archive.contact_id
        WHERE archive.department_id=$1 AND archive.source_group_id=$2 AND archive.source_id=$3`,
      [dept, request.query.groupSourceId, request.query.membershipSourceId]);
      const saved = result.rows[0];
      if (!saved) return reply.code(404).send({ error: "ChurchTools membership details were not found." });
      const customFields = saved.encrypted_custom_snapshot
        ? JSON.parse(decrypt(saved.encrypted_custom_snapshot)) as ChurchToolsMembershipCustomValue[] : [];
      return reply.header("Cache-Control", "private, no-store").send({ customFields });
    });
    routes.get<{ Querystring: { offset?: number } }>("/api/modules/sync/churchtools/booking-history", {
      schema: { querystring: { type: "object", additionalProperties: false, properties: { offset: { type: "integer", minimum: 0, maximum: 2147483647 } } } },
    }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const offset = request.query.offset ?? 0;
      const archive = await pool!.query<{ source_id: string; start_date: string; end_date: string; occurrence_count: number; encrypted_snapshot: string; resource_name: string | null }>(`
        SELECT archive.source_id,archive.start_date::text,archive.end_date::text,archive.occurrence_count,archive.encrypted_snapshot,resource.name AS resource_name
        FROM churchtools_migration_booking_history archive
        JOIN churchtools_sync_settings config ON config.department_id=archive.department_id AND config.instance_url=archive.instance_url
        LEFT JOIN churchtools_migration_links link ON link.department_id=archive.department_id AND link.area='resource' AND link.source_id=archive.resource_source_id
        LEFT JOIN LATERAL (
          SELECT local.name FROM bookable_resources local WHERE local.department_id=archive.department_id
            AND (local.id=link.local_record_id OR (local.source_system='churchtools' AND local.source_id=archive.resource_source_id))
          ORDER BY (local.id=link.local_record_id) DESC NULLS LAST LIMIT 1
        ) resource ON true
        WHERE archive.department_id=$1
        ORDER BY archive.start_date DESC,archive.end_date DESC,archive.source_id ASC
        OFFSET $2 LIMIT 21`, [dept, offset]);
      const bookingArchiveKey = archive.rows.length ? cryptoKey() : undefined;
      return reply.header("Cache-Control", "private, no-store").send({
        entries: archive.rows.slice(0, 20).map((row) => {
          const booking = JSON.parse(decrypt(row.encrypted_snapshot, bookingArchiveKey)) as ChurchToolsBookingHistory;
          return { sourceId: row.source_id, windowStart: row.start_date, windowEnd: row.end_date, resourceName: row.resource_name, resourceSourceId: booking.resourceSourceId, title: booking.title, statusId: booking.statusId, occurrenceCount: row.occurrence_count, anonymized: booking.anonymized };
        }),
        nextOffset: archive.rows.length > 20 ? offset + 20 : null,
      });
    });
    routes.get<{ Querystring: { sourceId: string; startDate: string; endDate: string } }>("/api/modules/sync/churchtools/booking-history/detail", {
      schema: { querystring: { type: "object", additionalProperties: false, required: ["sourceId", "startDate", "endDate"], properties: { sourceId: { type: "string", pattern: "^[1-9][0-9]{0,15}$" }, startDate: { type: "string", format: "date" }, endDate: { type: "string", format: "date" } } } },
    }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const { sourceId, startDate, endDate } = request.query;
      const result = await pool!.query<{ encrypted_snapshot: string }>(`
        SELECT archive.encrypted_snapshot FROM churchtools_migration_booking_history archive
        JOIN churchtools_sync_settings config ON config.department_id=archive.department_id AND config.instance_url=archive.instance_url
        WHERE archive.department_id=$1 AND archive.source_id=$2 AND archive.start_date=$3 AND archive.end_date=$4`,
      [dept, sourceId, startDate, endDate]);
      if (!result.rows[0]) return reply.code(404).send({ error: "ChurchTools booking history was not found." });
      const booking = JSON.parse(decrypt(result.rows[0].encrypted_snapshot)) as ChurchToolsBookingHistory;
      return reply.header("Cache-Control", "private, no-store").send({ booking });
    });
    routes.get<{ Querystring: { unresolved?: boolean; reviewTeam?: string; reviewExactRole?: boolean; reviewRole?: string; reviewPage?: number; reviewTitle?: string; reviewDate?: string; reviewThrough?: string } }>("/api/modules/sync/churchtools", {
      schema: { querystring: { type: "object", properties: { unresolved: { type: "boolean" }, reviewTeam: { type: "string", maxLength: 80 }, reviewExactRole: { type: "boolean" }, reviewRole: { type: "string", maxLength: 160 }, reviewPage: { type: "integer", minimum: 1, maximum: 400 },
        reviewTitle: { type: "string", maxLength: 200 }, reviewDate: { type: "string", format: "date" }, reviewThrough: { type: "string", format: "date" } } } },
    }, async (request, reply) => {
      reply.header("Cache-Control", "private, no-store");
      const dept = await department(request, reply, true); if (!dept) return reply;
      const { reviewDate, reviewThrough } = request.query;
      if (reviewThrough && (!reviewDate || reviewThrough < reviewDate)) {
        return reply.code(400).send({ error: "Choose a start date on or before the end date." });
      }
      const result = await pool!.query("SELECT s.instance_url,s.enabled,s.sync_interval_minutes,s.last_sync_at,s.last_staffing_summary,s.last_sync_error,(SELECT count(*)::int FROM contacts c WHERE c.department_id=s.department_id AND c.source_system='churchtools') AS people_count,(SELECT count(*)::int FROM church_groups g WHERE g.department_id=s.department_id AND g.source_system='churchtools') AS group_count,(SELECT count(*)::int FROM service_events e WHERE e.department_id=s.department_id AND e.source_system='churchtools') AS service_count,(SELECT count(*)::int FROM bookable_resources r WHERE r.department_id=s.department_id AND r.source_system='churchtools') AS resource_count FROM churchtools_sync_settings s WHERE s.department_id=$1", [dept]);
      const row = result.rows[0];
      const migrationResult = await pool!.query<{ page: number; total: number; created_count: number; updated_count: number; skipped_count: number; failed_count: number; failed_records: Array<{ area: string; sourceId: string }>; complete: boolean; preview_at: Date | string; start_date: string; end_date: string; include_person_statuses: boolean; include_person_locations: boolean }>("SELECT include_person_statuses,include_person_locations,page,total,created_count,updated_count,skipped_count,failed_count,failed_records,complete,preview_at,start_date::text,end_date::text FROM churchtools_migration_snapshots WHERE department_id=$1", [dept]);
      const migration = migrationResult.rows[0];
      const staffing = row?.last_staffing_summary;
      if (request.query.unresolved && row) {
        const { rows: [page] } = await pool!.query(`WITH grouped AS (
          SELECT e.id,e.title,e.event_date::text AS date,
            CASE WHEN e.is_all_day THEN '' ELSE to_char(e.start_time,'HH24:MI') END AS time,
            trim(slot->>'name') AS role_name, nullif(trim(slot->>'category'),'') AS category, count(*)::int AS quantity
          FROM service_events e
          CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.positions)='array'
            THEN e.positions ELSE '[]'::jsonb END) slot
          WHERE e.department_id=$1 AND e.cancelled_at IS NULL
            AND (e.source_system='churchtools' OR EXISTS (
              SELECT 1 FROM churchtools_service_event_provenance p WHERE p.department_id=e.department_id
                AND p.event_id=e.id AND p.instance_url=$2))
            AND slot->'churchToolsUnresolvedAssignee'='true'::jsonb
            AND slot->'churchToolsStaffingConcealed' IS DISTINCT FROM 'true'::jsonb
            AND COALESCE(slot->>'contactId',slot->>'sourceAssigneeName',slot->>'sourcePastorName','')=''
            AND ($3::text='' OR strpos(lower(e.title),lower($3))>0)
            AND ($4::date IS NULL OR e.event_date BETWEEN $4 AND $9::date)
            AND ($6::text='' OR CASE WHEN $7::boolean THEN lower(trim(slot->>'name'))=lower($6)
              ELSE strpos(lower(slot->>'name'),lower($6))>0 END)
            AND ($8::text IS NULL OR lower(trim(coalesce(slot->>'category','')))=lower($8))
          GROUP BY e.id,e.title,e.event_date,e.is_all_day,e.start_time,trim(slot->>'name'),nullif(trim(slot->>'category'),'')
        ), visible AS (
          SELECT id,title,date,time,sum(quantity)::int AS unmatched,
            jsonb_agg(jsonb_strip_nulls(jsonb_build_object('name',role_name,'category',category,'count',quantity)) ORDER BY role_name,category)
              FILTER (WHERE role_name IS NOT NULL AND role_name<>'') AS roles
          FROM grouped GROUP BY id,title,date,time
        ), totals AS (
          SELECT min(role_name) AS name,min(category) AS category,sum(quantity)::int AS count
          FROM grouped WHERE role_name IS NOT NULL AND role_name<>''
          GROUP BY lower(role_name),lower(category) ORDER BY count DESC,name,category LIMIT 20
        ), selected AS (SELECT * FROM visible ORDER BY date,time,id LIMIT 50 OFFSET $5)
        SELECT (SELECT count(*)::int FROM visible) AS total,
          (SELECT COALESCE(sum(unmatched),0)::int FROM visible) AS slots,
          (SELECT COALESCE(jsonb_agg(jsonb_strip_nulls(to_jsonb(totals)) ORDER BY count DESC,name,category),'[]'::jsonb) FROM totals) AS roles,
          COALESCE(jsonb_agg(selected ORDER BY date,time,id),'[]'::jsonb) AS events FROM selected`,
          [dept,row.instance_url,request.query.reviewTitle?.trim() ?? "",request.query.reviewDate ?? null,
            ((request.query.reviewPage ?? 1)-1)*50,request.query.reviewRole?.trim() ?? "",request.query.reviewExactRole === true,
            request.query.reviewTeam?.trim() ?? null, reviewThrough ?? reviewDate ?? null]);
        return { lastSyncAt: row.last_sync_at, staffing: { reviewEvents: page.events, reviewTotal: page.total, reviewSlots: page.slots, reviewRoles: page.roles } };
      }
      if (staffing?.appendedRefs) {
        const added = staffing.appendedRefs;
        delete staffing.appendedRefs;
        if (added.length) {
          staffing.appendedEvents = (await pool!.query(`
            SELECT e.id,e.title,e.event_date::text AS date,
              CASE WHEN e.is_all_day THEN '' ELSE to_char(e.start_time,'HH24:MI') END AS time,
              array_agg(slot->>'name' ORDER BY ordinal) AS roles,
              jsonb_agg(jsonb_build_object('name',slot->>'name','category',coalesce(slot->>'category','')) ORDER BY ordinal) AS "roleDetails"
            FROM jsonb_to_recordset($2::jsonb) AS item(id uuid, refs text[])
            JOIN service_events e ON e.id=item.id AND e.department_id=$1
            CROSS JOIN LATERAL jsonb_array_elements(e.positions) WITH ORDINALITY AS slots(slot,ordinal)
            WHERE e.cancelled_at IS NULL AND slot->>'churchToolsManaged'='true'
              AND slot->>'churchToolsStaffingRef'=ANY(item.refs)
              AND NULLIF(trim(slot->>'name'),'') IS NOT NULL
              AND EXISTS (SELECT 1 FROM churchtools_service_event_provenance p
                WHERE p.department_id=e.department_id AND p.event_id=e.id AND p.instance_url=$3)
            GROUP BY e.id,e.title,e.event_date,e.is_all_day,e.start_time
            ORDER BY e.event_date,e.start_time,e.id`, [dept,JSON.stringify(added),row.instance_url])).rows;
        }
      }
      if (staffing?.missingServiceEvents?.length) {
        staffing.missingServiceEvents = (await pool!.query(`${visibleStaffingConflictSql}
            AND e.id=ANY($3::uuid[]) ORDER BY date,time,e.id`,
          [dept,row.instance_url,staffing.missingServiceEvents])).rows;
      }
      if (staffing?.movedEvents?.length) {
        staffing.movedEvents = (await pool!.query(`${visibleStaffingConflictSql}
            AND e.id=ANY($3::uuid[]) ORDER BY date,time,e.id`,
          [dept,row.instance_url,staffing.movedEvents])).rows;
      }
      if (staffing?.emptyRosterEvents?.length) {
        staffing.emptyRosterEvents = (await pool!.query(`${visibleStaffingConflictSql}
            AND e.id=ANY($3::uuid[]) ORDER BY date,time,e.id`,
          [dept,row.instance_url,staffing.emptyRosterEvents])).rows;
      }
      if (staffing?.reviewEvents?.length) {
        const { rows: [page] } = await pool!.query(`WITH visible AS (
          SELECT e.id, e.title, e.event_date::text AS date,
            CASE WHEN e.is_all_day THEN '' ELSE to_char(e.start_time,'HH24:MI') END AS time, item.unmatched, item.roles
          FROM jsonb_to_recordset($2::jsonb) AS item(id uuid, unmatched integer, roles jsonb)
          JOIN service_events e ON e.id=item.id AND e.department_id=$1
          JOIN churchtools_service_event_provenance p ON p.event_id=e.id AND p.department_id=e.department_id
            AND p.instance_url=$3
          WHERE e.cancelled_at IS NULL
            AND ($5::text = '' OR strpos(lower(e.title), lower($5)) > 0)
            AND ($6::date IS NULL OR e.event_date BETWEEN $6 AND $10::date)
            AND (($7::text = '' AND $9::text IS NULL) OR EXISTS (
              SELECT 1 FROM jsonb_array_elements(item.roles) AS role
              WHERE ($9::text IS NULL OR lower(trim(coalesce(role->>'category','')))=lower($9))
                AND ($7::text='' OR CASE WHEN $8::boolean THEN lower(role->>'name')=lower($7)
                  ELSE strpos(lower(role->>'name'),lower($7))>0 END)
            ))
        ), selected AS (
          SELECT * FROM visible ORDER BY date,time,id LIMIT 50 OFFSET $4
        )
        SELECT (SELECT count(*)::int FROM visible) AS total,
          COALESCE(jsonb_agg(selected ORDER BY date,time,id),'[]'::jsonb) AS events FROM selected`,
          [dept, JSON.stringify(staffing.reviewEvents), row.instance_url, ((request.query.reviewPage ?? 1) - 1) * 50,
            request.query.reviewTitle?.trim() ?? "", request.query.reviewDate ?? null,
            request.query.reviewRole?.trim() ?? "", request.query.reviewExactRole === true, request.query.reviewTeam?.trim() ?? null, reviewThrough ?? reviewDate ?? null]);
        staffing.reviewEvents = page.events;
        staffing.reviewTotal = page.total;
      }
      return row ? { configured: true, staffing, instanceUrl: row.instance_url, enabled: row.enabled, syncIntervalMinutes: row.sync_interval_minutes, lastSyncAt: row.last_sync_at, lastSyncError: row.last_sync_error, peopleCount: row.people_count, groupCount: row.group_count, serviceCount: row.service_count, resourceCount: row.resource_count, migration: migration ? { includePersonStatuses: migration.include_person_statuses, includePersonLocations: migration.include_person_locations, page: migration.page, total: migration.total, created: migration.created_count, updated: migration.updated_count, skipped: migration.skipped_count, failed: migration.failed_count, failedRecords: migration.failed_records, complete: migration.complete, previewAt: migration.preview_at, startDate: migration.start_date, endDate: migration.end_date } : null } : { configured: false, enabled: false, syncIntervalMinutes: 60, peopleCount: 0, groupCount: 0, serviceCount: 0, resourceCount: 0, migration: migration ? { includePersonStatuses: migration.include_person_statuses, includePersonLocations: migration.include_person_locations, page: migration.page, total: migration.total, created: migration.created_count, updated: migration.updated_count, skipped: migration.skipped_count, failed: migration.failed_count, failedRecords: migration.failed_records, complete: migration.complete, previewAt: migration.preview_at, startDate: migration.start_date, endDate: migration.end_date } : null };
    });
    routes.put<{ Body: { instanceUrl: string; loginToken?: string; migrationOnly?: boolean } }>("/api/modules/sync/churchtools", { schema: { body: { type: "object", additionalProperties: false, required: ["instanceUrl"], properties: { instanceUrl: { type: "string", minLength: 10, maxLength: 255 }, migrationOnly: { type: "boolean" }, loginToken: { type: "string", maxLength: 2048 } } } } }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      let base: string; try { base = normalizeUrl(request.body.instanceUrl); } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Invalid URL." }); }
      const old = await settings(dept);
      let token = request.body.loginToken?.trim();
      if (!token && old && old.instance_url !== base) return reply.code(400).send({ error: "Enter a new login token when changing ChurchTools sites." });
      if (!token && old) try { token = decrypt(old.encrypted_login_token); } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Re-enter the token." }); }
      try { await testLogin(base, token ?? ""); } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "ChurchTools connection failed." }); }
      let encrypted: string; try { encrypted = encrypt(token!); } catch (error) { return reply.code(503).send({ error: error instanceof Error ? error.message : "Token encryption is unavailable." }); }
      const enabled = request.body.migrationOnly !== true;
      await pool!.query("INSERT INTO churchtools_sync_settings (department_id,instance_url,encrypted_login_token,enabled) VALUES ($1,$2,$3,$4) ON CONFLICT (department_id) DO UPDATE SET instance_url=EXCLUDED.instance_url,encrypted_login_token=EXCLUDED.encrypted_login_token,enabled=EXCLUDED.enabled,last_sync_error=NULL,last_staffing_summary=NULL,updated_at=now()", [dept, base, encrypted, enabled]);
      return { saved: true, instanceUrl: base, enabled };
    });
    type StaffingRoute = { Params: { id: string } };
    const staffingPath = "/api/modules/sync/churchtools/events/:id/staffing";
    const staffingOptions = { schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } } };
    routes.get<StaffingRoute>(staffingPath + "/comparison", staffingOptions, (request, reply) => eventStaffing(request, reply, true));
    routes.post<StaffingRoute>(staffingPath, staffingOptions, (request, reply) => eventStaffing(request, reply, false));
    routes.post<StaffingRoute>(staffingPath + "/reviewed", staffingOptions, (request, reply) => eventStaffing(request, reply, false, true));
    async function eventStaffing(request: FastifyRequest<StaffingRoute>, reply: FastifyReply, compare: boolean, reviewed = false) {
      const dept = await department(request, reply, true);
      if (!dept || (!compare && !deps.validateMutation(request, reply))) return reply;
      if (reviewed && !request.headers["x-staffing-revision"]) {
        return reply.code(409).send({ code: "staffing_changed", error: "Compare ChurchTools staffing again before refreshing." });
      }
      reply.header("Cache-Control", "private, no-store");
      const config = await settings(dept);
      if (!config) return reply.code(404).send({ error: "ChurchTools is not configured for this location." });
      const eventId = request.params.id;
      type StaffingEvent = {
        event_date: string; time_zone: string;
        source_id: string | null; source_system: string | null; verified_provenance: boolean; positions: StoredChurchToolsStaffingPosition[] | null;
      };
      const eventSql = `SELECT event.event_date::text AS event_date, (SELECT time_zone FROM departments WHERE id=event.department_id) AS time_zone,
            COALESCE(provenance.source_event_id, CASE WHEN event.source_system='churchtools' THEN event.source_id END) AS source_id,
            event.source_system, event.positions, provenance.source_event_id IS NOT NULL AS verified_provenance
           FROM service_events event
           LEFT JOIN churchtools_service_event_provenance provenance ON provenance.department_id=event.department_id
             AND provenance.event_id=event.id
          WHERE event.department_id=$1 AND event.id=$2 AND event.cancelled_at IS NULL
            AND (provenance.instance_url IS NULL OR provenance.instance_url=$3)`;
      const eventScope = [dept, eventId, config.instance_url];
      const { rows: [event] } = await pool!.query<StaffingEvent>(eventSql, eventScope);
      if (!event?.source_id || !/^[1-9][0-9]{0,15}$/.test(event.source_id)) {
        return reply.code(404).send({ error: "This event has no verified ChurchTools link." });
      }
      let catalog: "complete" | "limited";
      let sourceStart: unknown;
      let catalogUnavailable: boolean;
      let candidates: Array<{ ref?: string; concealed: boolean; position?: ReturnType<typeof mapChurchToolsEventPositions>[number] }>;
      try {
        const token = decrypt(config.encrypted_login_token);
        // Mixed rosters also contain local duties that ChurchTools cannot return.
        const managedSlots = (event.positions ?? []).filter(slot =>
          event.source_system === "churchtools" || slot.churchToolsManaged === true).length;
        const detail = await readChurchToolsEventDetails(config, token, event.source_id, Math.max(1, managedSlots));
        if (!detail) return reply.code(502).send({ code: "roster_omitted", sourceEventId: event.source_id, error: "ChurchTools omitted the event roster. Check the integration's event permissions." });
        const { data, assignments } = detail;
        sourceStart = data.startDate ?? data.start ?? data.startDateTime ?? data.date;
        if (data.isCanceled === true) return reply.code(409).send({ error: "This event was cancelled in ChurchTools." });
        const { roles, groups, limited, missingReferences, unavailable } = await churchToolsEventRoles(config, token, [{ eventServices: assignments }], true);
        catalogUnavailable = unavailable;
        candidates = assignments.filter(item => item.isValid !== false).map(item => ({
          ref: churchToolsStaffingRef(config.instance_url, event.source_id!, item.id),
          concealed: isConcealedChurchToolsPerson(item.person),
          position: mapChurchToolsEventPositions([item], roles, true, !limited, groups)[0],
        }));
        catalog = limited || missingReferences || candidates.some(item => !item.position) ? "limited" : "complete";
      } catch (error) {
        if (error instanceof ChurchToolsStaffingCatalogError) {
          return reply.code(502).send({ code: "role_catalog_unavailable",
            error: "ChurchTools service definitions are unavailable. Check the integration’s service permissions." });
        }
        return reply.code(502).send({ error: "ChurchTools staffing is unavailable. Check the integration’s event permissions." });
      }
      const db = await pool!.connect();
      try {
        await db.query(compare ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" : "BEGIN");
        if (!compare && !await deps.lockDepartmentForWrite(db, dept)) {
          await db.query("ROLLBACK");
          return reply.code(423).send({ error: "This location is read-only." });
        }
        const connection = await db.query("SELECT 1 FROM churchtools_sync_settings WHERE department_id=$1 AND instance_url=$2 AND encrypted_login_token=$3" + (compare ? "" : " FOR SHARE"),
          [dept, config.instance_url, config.encrypted_login_token]);
        if (!connection.rowCount) {
          await db.query("ROLLBACK");
          return reply.code(409).send({ error: "The ChurchTools connection changed. Try again." });
        }
        const { rows: [current] } = await db.query<StaffingEvent>(eventSql + (compare ? "" : " FOR UPDATE OF event"), eventScope);
        if (!current || current.source_id !== event.source_id || current.source_system !== event.source_system
          || current.verified_provenance !== event.verified_provenance) {
          await db.query("ROLLBACK");
          return reply.code(409).send({ error: "The event changed. Reopen it to see the current roster." });
        }
        const sourceDate = parseChurchToolsEventDateTime(sourceStart, undefined, undefined, current.time_zone ?? "Europe/Zurich")?.date;
        const dateMismatch = sourceDate && sourceDate !== current.event_date
          ? { sourceDate, savedDate: current.event_date } : undefined;
        if (dateMismatch && !compare && !reviewed) {
          await db.query("ROLLBACK");
          return reply.code(409).send({ code: "staffing_date_changed", dateMismatch,
            error: "The service dates differ. Compare ChurchTools staffing before refreshing." });
        }
        const personIds = [...new Set(candidates.flatMap(({ position }) => position?.personId ? [position.personId] : []))];
        const contactIds = await staffingContacts(db, dept, config.instance_url, personIds);
        const incoming = candidates.map(({ ref, concealed, position }): ChurchToolsStaffingCandidate => {
          if (!position) return { ref, concealed };
          const { personId, sourceAssignmentId: _privateId, sourceServiceId, sourceConcealed, ...role } = position;
          const contactId = personId ? contactIds.get(personId) : undefined;
          return { ref, concealed, identityConflict: Boolean(role.churchToolsUnresolvedAssignee),
            unresolvedAssignee: Boolean(role.churchToolsUnresolvedAssignee || (personId && !contactId && !role.sourceAssigneeName)),
            position: { ...role, ...(contactId ? { contactId } : {}),
              ...churchToolsStaffingIdentity(config.instance_url, { sourceServiceId, sourceConcealed }, ref) } };
        });
        const previous = current.positions ?? [];
        const managedBefore = previous.filter(slot => current.source_system === "churchtools" || slot.churchToolsManaged === true).length;
        const shortRoster = candidates.length < managedBefore ? { managedBefore } : {};
        const issues = new Map<ChurchToolsStaffingCandidate, string>();
        const responseChanges = compare ? new Set<number>() : undefined;
        const result = reconcileChurchToolsStaffing(previous, incoming, current.source_system === "churchtools",
          current.verified_provenance ? { instanceUrl: config.instance_url, sourceEventId: event.source_id } : undefined, compare ? issues : undefined, responseChanges);
        const { imported, filled, reviewRequired, concealedIndexes } = result;
        if (catalogUnavailable && !incoming.some(candidate => candidate.position) && !concealedIndexes.length) {
          await db.query("ROLLBACK");
          return reply.code(502).send({ code: "role_catalog_unavailable",
            error: "ChurchTools service definitions are unavailable. Check the integration’s service permissions." });
        }
        const positionsChanged = Boolean(imported || filled || result.redacted || result.adopted || result.contactsLinked || result.responsesUpdated || result.identityChanged);
        const expected = request.headers["x-staffing-revision"];
        const revision = compare || expected !== undefined ? createHash("sha256").update(JSON.stringify([
          dept, eventId, config.instance_url, config.encrypted_login_token, current.source_id, current.source_system,
          current.verified_provenance, current.event_date, sourceDate, catalog, previous, incoming, result.positions, result.reviewReasons,
        ])).digest("hex") : undefined;
        if (!compare && expected !== undefined && expected !== revision) {
          await db.query("ROLLBACK");
          return reply.code(409).send({ code: "staffing_changed",
            error: "The roster changed. Compare ChurchTools staffing again before refreshing." });
        }
        const roles = compareStaffingRoles(incoming, previous, result.positions, issues, responseChanges, current.source_system === "churchtools");
        if (compare) {
          const uncategorized: Record<string, number> = {};
          for (const [candidate, reason] of issues) if (!candidate.position) {
            uncategorized[reason] = (uncategorized[reason] ?? 0) + 1;
          }
          await db.query("ROLLBACK");
          return { ...shortRoster, dateMismatch, sourceEventId: event.source_id, revision, roles, uncategorized, positionsChanged, reopened: result.reopened, sourcePositions: candidates.length, savedPositions: previous.length,
            proposedPositions: result.positions.length, catalog, imported, filled, reviewRequired,
            redacted: result.redacted, contactsLinked: result.contactsLinked, responsesUpdated: result.responsesUpdated };
        }
        const roleShortages = roles.flatMap(({ category, role, reviewReasons }) =>
          reviewReasons.fewerSource ? [{ category, role, count: reviewReasons.fewerSource }] : []);
        let redacted = result.redacted;
        if (concealedIndexes.length) {
          const stale = await db.query<{ position_index: number; contact_id: string }>(`
            DELETE FROM event_position_responses WHERE event_id=$1 AND position_index=ANY($2::integer[])
            RETURNING position_index,contact_id`, [eventId, concealedIndexes]);
          await cancelReplacedPositionSwaps(db, eventId, [...stale.rows, ...concealedIndexes.flatMap((index) => {
            const contactId = previous[index].contactId;
            return contactId ? [{ position_index: index, contact_id: contactId }] : [];
          })]);
          if (stale.rowCount) redacted = new Set([...stale.rows.map(row => row.position_index),
            ...concealedIndexes.filter(index => result.positions[index] !== previous[index])]).size;
        }
        if (positionsChanged) {
          await db.query("UPDATE service_events SET positions=$3::jsonb,updated_at=now() WHERE id=$1 AND department_id=$2",
            [eventId, dept, JSON.stringify(result.positions)]);
          await queueChurchToolsMappedStaffingWatchChanges(db, {
            departmentId: dept, eventId, previous, next: result.positions,
          });
        }
        await db.query("COMMIT");
        const status = imported || filled || redacted || result.contactsLinked || result.reopened || result.responsesUpdated ? "updated"
          : reviewRequired || (candidates.length > 0 && roleShortages.length > 0) ? "review_required"
          : candidates.length ? "current" : "no_visible_staffing";
        return { ...shortRoster, ...(roleShortages.length ? { roleShortages } : {}), sourcePositions: candidates.length, savedPositions: result.positions.length,
          imported, filled, redacted, ...(result.contactsLinked ? { contactsLinked: result.contactsLinked } : {}), ...(result.reopened ? { reopened: result.reopened } : {}), ...(result.responsesUpdated ? { responsesUpdated: result.responsesUpdated } : {}), reviewRequired, ...(reviewRequired ? { reviewReasons: result.reviewReasons } : {}), catalog, status };
      } catch (error) {
        await db.query("ROLLBACK");
        throw error;
      } finally { db.release(); }
    }
    routes.post("/api/modules/sync/churchtools/run", async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      try { return await run(dept); } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Sync failed." }); }
    });
    routes.patch<{ Body: { enabled?: boolean; syncIntervalMinutes?: number } }>("/api/modules/sync/churchtools", { schema: { body: { type: "object", additionalProperties: false, anyOf: [{ required: ["enabled"] }, { required: ["syncIntervalMinutes"] }], properties: { enabled: { type: "boolean" }, syncIntervalMinutes: { type: "integer", minimum: 15, maximum: 1440 } } } } }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const result = await pool!.query("UPDATE churchtools_sync_settings SET enabled=COALESCE($2,enabled),sync_interval_minutes=COALESCE($3,sync_interval_minutes),updated_at=now() WHERE department_id=$1 RETURNING enabled,sync_interval_minutes", [dept, request.body.enabled ?? null, request.body.syncIntervalMinutes ?? null]);
      if (!result.rowCount) return reply.code(404).send({ error: "Configure ChurchTools first." });
      return { enabled: result.rows[0].enabled, syncIntervalMinutes: result.rows[0].sync_interval_minutes };
    });
    routes.delete("/api/modules/sync/churchtools", async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      if (running.has(dept)) return reply.code(409).send({ error: "Wait for sync to finish before removing imported data." });
      const db = await pool!.connect();
      try {
        await db.query("BEGIN");
        await db.query("DELETE FROM service_events WHERE department_id=$1 AND source_system='churchtools'", [dept]);
        await db.query("DELETE FROM church_groups WHERE department_id=$1 AND source_system='churchtools'", [dept]);
        await db.query("DELETE FROM resource_bookings WHERE department_id=$1 AND resource_id IN (SELECT id FROM bookable_resources WHERE department_id=$1 AND source_system='churchtools')", [dept]);
        await db.query("DELETE FROM bookable_resources WHERE department_id=$1 AND source_system='churchtools'", [dept]);
        await db.query("DELETE FROM contacts WHERE department_id=$1 AND source_system='churchtools'", [dept]);
        await db.query("DELETE FROM churchtools_sync_settings WHERE department_id=$1", [dept]);
        await db.query("COMMIT");
        return { deleted: true };
      } catch (error) { await db.query("ROLLBACK"); throw error; }
      finally { db.release(); }
    });
    }
    if (integration === "elvanto") {
    routes.get("/api/modules/sync/elvanto", async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const row = await elvantoSettings(dept);
      const directions = row?.directions ?? Object.fromEntries(elvantoAreas.map((area) => [area, "off"])) as ElvantoDirections;
      const importedFlows = await pool!.query<{ source_id: string; name: string; definition: JsonObject; members: JsonObject[]; imported_at: Date | string }>("SELECT source_id,name,definition,members,imported_at FROM elvanto_people_flows_import WHERE department_id=$1 ORDER BY name LIMIT 500", [dept]);
      const importedSongs = await pool!.query<{ source_id: string; title: string; song: JsonObject; arrangements: JsonObject[]; imported_at: Date | string }>("SELECT source_id,title,song,arrangements,imported_at FROM elvanto_songs_import WHERE department_id=$1 ORDER BY title,source_id LIMIT 500", [dept]);
      const songCount = await pool!.query<{ count: number }>("SELECT count(*)::int AS count FROM elvanto_songs_import WHERE department_id=$1", [dept]);
      const financialState = await pool!.query<{ page: number; total: number | null; created: number; updated: number; skipped: number; complete: boolean; preview_complete: boolean; preview_count: number; start_date: string | null; end_date: string | null }>("SELECT financial_import_page AS page,COALESCE(financial_import_total,financial_preview_count) AS total,financial_import_created_count AS created,financial_import_updated_count AS updated,financial_import_skipped_count AS skipped,financial_import_complete AS complete,financial_preview_complete,financial_preview_count,COALESCE(financial_import_start_date,financial_preview_start_date)::text AS start_date,COALESCE(financial_import_end_date,financial_preview_end_date)::text AS end_date FROM elvanto_sync_settings WHERE department_id=$1", [dept]);
      const peopleExportState = await pool!.query<{ page: number; total: number; created: number; updated: number; skipped: number; complete: boolean; preview_at: Date | string | null }>("SELECT people_export_page AS page,jsonb_array_length(people_export_preview_rows)::int AS total,people_export_created_count AS created,people_export_updated_count AS updated,people_export_skipped_count AS skipped,people_export_complete AS complete,people_export_preview_at AS preview_at FROM elvanto_sync_settings WHERE department_id=$1", [dept]);
      const groupsExportState = await pool!.query<{ page: number; total: number; created: number; updated: number; added: number; skipped: number; complete: boolean; preview_at: Date | string | null }>("SELECT groups_export_page AS page,jsonb_array_length(groups_export_preview_rows)::int AS total,groups_export_created_count AS created,groups_export_updated_count AS updated,groups_export_added_members_count AS added,groups_export_skipped_count AS skipped,groups_export_complete AS complete,groups_export_preview_at AS preview_at FROM elvanto_sync_settings WHERE department_id=$1", [dept]);
      const calendarExportState = await pool!.query<{ page: number; total: number; created: number; updated: number; skipped: number; complete: boolean; preview_at: Date | string | null; calendar_id: string | null; organizer_id: string | null }>("SELECT calendar_export_page AS page,jsonb_array_length(calendar_export_preview_rows)::int AS total,calendar_export_created_count AS created,calendar_export_updated_count AS updated,calendar_export_skipped_count AS skipped,calendar_export_complete AS complete,calendar_export_preview_at AS preview_at,calendar_export_calendar_id AS calendar_id,calendar_export_organizer_id AS organizer_id FROM elvanto_sync_settings WHERE department_id=$1", [dept]);
      const peopleIncrementalState = await pool!.query<{ cursor_at: Date | string | null; preview_id: string | null; preview_at: Date | string | null; preview_count: number; preview_offset: number; created_count: number; updated_count: number; skipped_count: number; review_count: number; complete: boolean }>("SELECT cursor_at,preview_id,preview_at,preview_count,preview_offset,created_count,updated_count,skipped_count,review_count,complete FROM elvanto_people_sync_state WHERE department_id=$1", [dept]);
      const incrementalPeople = peopleIncrementalState.rows[0];
      const songsExportState = await pool!.query<{ page: number; total: number; created: number; updated: number; skipped: number; complete: boolean; preview_at: Date | string | null }>("SELECT page,jsonb_array_length(preview_rows)::int AS total,created_count AS created,updated_count AS updated,skipped_count AS skipped,complete,preview_at FROM elvanto_song_export_state WHERE department_id=$1", [dept]);
      const serviceAudit = await pool!.query<{ action: string; outcome: string; details: JsonObject; created_at: Date | string }>("SELECT action,outcome,details,created_at FROM elvanto_sync_audit WHERE department_id=$1 AND area='services' ORDER BY created_at DESC LIMIT 20", [dept]);
      return { configured: Boolean(row), serviceAudit: serviceAudit.rows.map((entry) => ({ action: entry.action, outcome: entry.outcome, details: entry.details, createdAt: entry.created_at })), directions, financialEnabled: row?.financial_enabled ?? false, enabled: row?.enabled ?? false, lastConnectedAt: row?.last_connected_at ?? null, lastSyncAt: row?.last_sync_at ?? null, lastSyncError: row?.last_sync_error ?? null, peopleIncremental: incrementalPeople ? { cursorAt: incrementalPeople.cursor_at, previewId: incrementalPeople.preview_id, previewAt: incrementalPeople.preview_at, total: incrementalPeople.preview_count, processed: incrementalPeople.preview_offset, created: incrementalPeople.created_count, updated: incrementalPeople.updated_count, skipped: incrementalPeople.skipped_count, review: incrementalPeople.review_count, complete: incrementalPeople.complete } : null, peopleImport: row ? { page: row.people_import_page, total: row.people_import_total, created: row.people_import_created_count, updated: row.people_import_updated_count, skipped: row.people_import_skipped_count, complete: row.people_import_complete } : null, peopleExport: peopleExportState.rows[0] ? { page: peopleExportState.rows[0].page, total: peopleExportState.rows[0].total, created: peopleExportState.rows[0].created, updated: peopleExportState.rows[0].updated, skipped: peopleExportState.rows[0].skipped, complete: peopleExportState.rows[0].complete, previewAt: peopleExportState.rows[0].preview_at } : null, groupsExport: groupsExportState.rows[0] ? { page: groupsExportState.rows[0].page, total: groupsExportState.rows[0].total, created: groupsExportState.rows[0].created, updated: groupsExportState.rows[0].updated, addedMembers: groupsExportState.rows[0].added, skipped: groupsExportState.rows[0].skipped, complete: groupsExportState.rows[0].complete, previewAt: groupsExportState.rows[0].preview_at } : null, groupsImport: row ? { page: row.groups_import_page, total: row.groups_import_total, created: row.groups_import_created_count, updated: row.groups_import_updated_count, skipped: row.groups_import_skipped_count, complete: row.groups_import_complete } : null, servicesImport: row ? { page: row.services_import_page, total: row.services_import_total, created: row.services_import_created_count, updated: row.services_import_updated_count, skipped: row.services_import_skipped_count, complete: row.services_import_complete } : null, calendarImport: row ? { page: row.calendar_import_page, total: row.calendar_import_total, created: row.calendar_import_created_count, updated: row.calendar_import_updated_count, skipped: row.calendar_import_skipped_count, complete: row.calendar_import_complete, startDate: row.calendar_import_start_date, endDate: row.calendar_import_end_date } : null, calendarExport: calendarExportState.rows[0] ? { page: calendarExportState.rows[0].page, total: calendarExportState.rows[0].total, created: calendarExportState.rows[0].created, updated: calendarExportState.rows[0].updated, skipped: calendarExportState.rows[0].skipped, complete: calendarExportState.rows[0].complete, previewAt: calendarExportState.rows[0].preview_at, calendarId: calendarExportState.rows[0].calendar_id, organizerId: calendarExportState.rows[0].organizer_id } : null, peopleFlowsImport: row ? { page: row.people_flows_import_page, total: row.people_flows_import_total ?? row.people_flows_preview_count, created: row.people_flows_import_created_count, updated: row.people_flows_import_updated_count, skipped: row.people_flows_import_skipped_count, complete: row.people_flows_import_complete, previewComplete: row.people_flows_preview_complete, previewCount: row.people_flows_preview_count, importedCount: row.people_flows_imported_count, lastImportAt: row.people_flows_last_import_at } : null, peopleFlows: importedFlows.rows.map((flow) => ({ sourceId: flow.source_id, name: flow.name, steps: Array.isArray(flow.definition.steps) ? flow.definition.steps.length : 0, members: Array.isArray(flow.members) ? flow.members.length : 0, importedAt: flow.imported_at })), songsImport: row ? { page: row.songs_import_page, total: row.songs_import_total ?? row.songs_preview_count, created: row.songs_import_created_count, updated: row.songs_import_updated_count, skipped: row.songs_import_skipped_count, complete: row.songs_import_complete, previewComplete: row.songs_preview_complete, previewCount: row.songs_preview_count, importedCount: row.songs_imported_count, lastImportAt: row.songs_last_import_at } : null, songs: importedSongs.rows.map((song) => ({ sourceId: song.source_id, title: song.title, arrangements: Array.isArray(song.arrangements) ? song.arrangements.length : 0, importedAt: song.imported_at })), songsTotal: songCount.rows[0]?.count ?? 0, songsExport: songsExportState.rows[0] ? { page: songsExportState.rows[0].page, total: songsExportState.rows[0].total, created: songsExportState.rows[0].created, updated: songsExportState.rows[0].updated, skipped: songsExportState.rows[0].skipped, complete: songsExportState.rows[0].complete, previewAt: songsExportState.rows[0].preview_at } : null, financialImport: financialState.rows[0] ? { page: financialState.rows[0].page, total: financialState.rows[0].total, created: financialState.rows[0].created, updated: financialState.rows[0].updated, skipped: financialState.rows[0].skipped, complete: financialState.rows[0].complete, previewComplete: financialState.rows[0].preview_complete, previewCount: financialState.rows[0].preview_count, startDate: financialState.rows[0].start_date, endDate: financialState.rows[0].end_date } : null };
    });
    routes.get<{ Querystring: { limit?: number } }>("/api/modules/sync/elvanto/audit", { schema: { querystring: { type: "object", additionalProperties: false, properties: { limit: { type: "integer", minimum: 1, maximum: 100 } } } } }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const limit = request.query.limit ?? 50;
      const result = await pool!.query<{ area: string; action: string; outcome: string; details: JsonObject; created_at: Date | string }>("SELECT area,action,outcome,details,created_at FROM elvanto_sync_audit WHERE department_id=$1 ORDER BY created_at DESC LIMIT $2", [dept, limit]);
      return { entries: result.rows.map((entry) => ({ area: entry.area, action: entry.action, outcome: entry.outcome, createdAt: entry.created_at, summary: Object.fromEntries(["scanned", "processed", "created", "updated", "skipped", "invalid", "review", "conflicts", "complete", "incremental"].filter((key) => typeof entry.details[key] === "number" || typeof entry.details[key] === "boolean").map((key) => [key, entry.details[key]])) })) };
    });
    routes.get<{ Querystring: { offset?: number; limit?: number } }>("/api/modules/sync/elvanto/financial", { schema: { querystring: { type: "object", additionalProperties: false, properties: { offset: { type: "integer", minimum: 0, maximum: 200000 }, limit: { type: "integer", minimum: 1, maximum: 100 } } } } }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const settings = await elvantoSettings(dept);
      if (!settings?.financial_enabled) return reply.code(403).send({ error: "Explicit financial data access is not enabled for this location." });
      const offset = request.query.offset ?? 0; const limit = request.query.limit ?? 50;
      const [items, total] = await Promise.all([
        pool!.query<{ source_id: string; transaction_date: string; encrypted_payload: string; imported_at: Date | string }>("SELECT source_id,transaction_date::text,encrypted_payload,imported_at FROM elvanto_financial_import WHERE department_id=$1 ORDER BY transaction_date DESC,source_id OFFSET $2 LIMIT $3", [dept, offset, limit]),
        pool!.query<{ count: number }>("SELECT count(*)::int AS count FROM elvanto_financial_import WHERE department_id=$1", [dept]),
      ]);
      return { transactions: items.rows.map((row) => ({ sourceId: row.source_id, date: row.transaction_date, total: decryptElvantoFinancial(row.encrypted_payload).transaction_total, importedAt: row.imported_at })), offset, total: total.rows[0]?.count ?? 0 };
    });
    routes.get<{ Params: { sourceId: string } }>("/api/modules/sync/elvanto/financial/:sourceId", { schema: { params: { type: "object", additionalProperties: false, required: ["sourceId"], properties: { sourceId: { type: "string", minLength: 1, maxLength: 100 } } } } }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const settings = await elvantoSettings(dept);
      if (!settings?.financial_enabled) return reply.code(403).send({ error: "Explicit financial data access is not enabled for this location." });
      const result = await pool!.query<{ source_id: string; transaction_date: string; encrypted_payload: string; imported_at: Date | string }>("SELECT source_id,transaction_date::text,encrypted_payload,imported_at FROM elvanto_financial_import WHERE department_id=$1 AND source_id=$2", [dept, request.params.sourceId]);
      const record = result.rows[0];
      if (!record) return reply.code(404).send({ error: "Imported financial transaction was not found." });
      return { sourceId: record.source_id, date: record.transaction_date, transaction: decryptElvantoFinancial(record.encrypted_payload), importedAt: record.imported_at };
    });
    routes.post<{ Body: { startDate: string; endDate: string } }>("/api/modules/sync/elvanto/financial-preview", { schema: { body: { type: "object", additionalProperties: false, required: ["startDate", "endDate"], properties: { startDate: { type: "string", format: "date" }, endDate: { type: "string", format: "date" } } } } }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const row = await elvantoSettings(dept);
      if (!row) return reply.code(404).send({ error: "Connect Elvanto before previewing financial records." });
      if (!row.financial_enabled) return reply.code(403).send({ error: "Explicit financial data access is not enabled for this location." });
      if (row.directions.financial === "off" || row.directions.financial === "smart_church_to_elvanto") return reply.code(400).send({ error: "Set the financial direction to Elvanto → Smart Church or bidirectional before importing." });
      if (request.body.startDate > request.body.endDate) return reply.code(400).send({ error: "The financial start date must be on or before the end date." });
      let apiKey: string;
      try { apiKey = decryptElvantoKey(row.encrypted_api_key); } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Reconnect Elvanto." }); }
      const lock = await pool!.query(`UPDATE elvanto_sync_settings SET financial_importing=TRUE,financial_import_started_at=now(),financial_preview_at=NULL,financial_preview_complete=FALSE,financial_preview_ids='[]'::jsonb,financial_preview_fingerprints='{}'::jsonb,updated_at=now()
        WHERE department_id=$1 AND updated_at=$2 AND people_importing=FALSE AND groups_importing=FALSE AND services_importing=FALSE AND calendar_importing=FALSE AND people_flows_importing=FALSE AND (songs_importing=FALSE OR songs_import_started_at < now()-interval '15 minutes') AND (financial_importing=FALSE OR financial_import_started_at < now()-interval '15 minutes') AND (people_exporting=FALSE OR people_export_started_at < now()-interval '15 minutes') RETURNING department_id`, [dept, row.updated_at]);
      if (!lock.rowCount) return reply.code(409).send({ error: "Another Elvanto import is running for this location." });
      try {
        const snapshot = await fetchElvantoFinancialTransactions(apiKey, request.body.startDate, request.body.endDate);
        const ids = [...new Set(snapshot.ids)];
        const complete = snapshot.complete && ids.every(Boolean) && ids.length === snapshot.transactions.length && (snapshot.reportedTotal === null || snapshot.reportedTotal === snapshot.transactions.length);
        const fingerprints = complete ? Object.fromEntries(snapshot.transactions.map((transaction) => [idOf(transaction), elvantoFinancialFingerprint(transaction)])) : {};
        const sourceIdCounts = new Map<string, number>();
        for (const transaction of snapshot.transactions) {
          const sourceId = idOf(transaction);
          if (sourceId) sourceIdCounts.set(sourceId, (sourceIdCounts.get(sourceId) ?? 0) + 1);
        }
        const duplicateSourceIds = new Set([...sourceIdCounts].filter(([, count]) => count > 1).map(([sourceId]) => sourceId));
        let createCount = 0; let updateCount = 0; let unchangedCount = 0; let invalidCount = 0;
        const sample: Array<{ date: string; total: string; action: string }> = [];
        for (let offset = 0; offset < snapshot.transactions.length; offset += 1000) {
          const batch = snapshot.transactions.slice(offset, offset + 1000);
          const batchIds = batch.map(idOf).filter(Boolean);
          const existing = await pool!.query<{ source_id: string; encrypted_payload: string }>("SELECT source_id,encrypted_payload FROM elvanto_financial_import WHERE department_id=$1 AND source_id=ANY($2::text[])", [dept, batchIds]);
          const linked = new Map(existing.rows.map((item) => [item.source_id, decryptElvantoFinancial(item.encrypted_payload)]));
          for (const item of batch) {
            if (!validElvantoFinancialTransaction(item, request.body.startDate, request.body.endDate) || duplicateSourceIds.has(idOf(item))) {
              invalidCount += 1;
              if (sample.length < 50) sample.push({ date: firstText(item.transaction_date), total: firstText(item.transaction_total), action: "invalid" });
              continue;
            }
            const prior = linked.get(idOf(item));
            const action = !prior ? "create" : JSON.stringify(canonicalJson(prior)) === JSON.stringify(canonicalJson(item)) ? "unchanged" : "update";
            if (action === "create") createCount += 1;
            else if (action === "update") updateCount += 1;
            else unchangedCount += 1;
            if (sample.length < 50) sample.push({ date: firstText(item.transaction_date), total: firstText(item.transaction_total), action });
          }
        }
        const saved = await pool!.query(`UPDATE elvanto_sync_settings SET financial_preview_at=CASE WHEN $2 THEN now() ELSE NULL END,financial_preview_complete=$2,financial_preview_count=$3,financial_preview_ids=$4::jsonb,financial_preview_fingerprints=$5::jsonb,financial_preview_start_date=$6::date,financial_preview_end_date=$7::date,financial_import_page=1,financial_import_total=NULL,financial_import_created_count=0,financial_import_updated_count=0,financial_import_skipped_count=0,financial_import_complete=FALSE,financial_importing=FALSE,financial_import_started_at=NULL,updated_at=now() WHERE department_id=$1 AND financial_importing=TRUE RETURNING department_id`, [dept, complete, ids.length, JSON.stringify(ids), JSON.stringify(fingerprints), request.body.startDate, request.body.endDate]);
        if (!saved.rowCount) return reply.code(409).send({ error: "Elvanto settings changed during the financial preview. Run a new preview." });
        await recordElvantoAudit(pool!, dept, "financial", "preview", complete ? "complete" : "incomplete", { scanned: snapshot.transactions.length, create: createCount, update: updateCount, unchanged: unchangedCount, invalid: invalidCount });
        return { transactionCount: snapshot.transactions.length, reportedTotal: snapshot.reportedTotal, complete, createCount, updateCount, unchangedCount, invalidCount, sample };
      } catch (error) {
        await pool!.query("UPDATE elvanto_sync_settings SET financial_preview_at=NULL,financial_preview_complete=FALSE,financial_preview_ids='[]'::jsonb,financial_preview_fingerprints='{}'::jsonb,financial_importing=FALSE,financial_import_started_at=NULL,updated_at=now() WHERE department_id=$1", [dept]).catch(() => {});
        return reply.code(400).send({ error: error instanceof Error ? error.message : "Financial preview failed." });
      }
    });
    routes.post<{ Body?: { restart?: boolean } }>("/api/modules/sync/elvanto/financial-import", { schema: { body: { type: "object", additionalProperties: false, properties: { restart: { type: "boolean" } } } } }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      if (elvantoFinancialImportRunning.has(dept)) return reply.code(409).send({ error: "A financial import is already running for this location." });
      const row = await elvantoSettings(dept);
      if (!row) return reply.code(404).send({ error: "Connect Elvanto before importing financial records." });
      if (!row.financial_enabled) return reply.code(403).send({ error: "Explicit financial data access is not enabled for this location." });
      if (row.directions.financial === "off" || row.directions.financial === "smart_church_to_elvanto") return reply.code(400).send({ error: "Set the financial direction to Elvanto → Smart Church or bidirectional before importing." });
      const state = await pool!.query<{ page: number; preview_at: string | null; ids: string[]; fingerprints: Record<string, string>; complete: boolean; start_date: string | null; end_date: string | null; created: number; updated: number; skipped: number }>("SELECT financial_import_page AS page,financial_preview_at AS preview_at,financial_preview_ids AS ids,financial_preview_fingerprints AS fingerprints,financial_preview_complete AS complete,financial_preview_start_date::text AS start_date,financial_preview_end_date::text AS end_date,financial_import_created_count AS created,financial_import_updated_count AS updated,financial_import_skipped_count AS skipped FROM elvanto_sync_settings WHERE department_id=$1", [dept]);
      const savedState = state.rows[0];
      const previewTime = savedState?.preview_at ? new Date(savedState.preview_at).getTime() : 0;
      if (!savedState?.complete || !previewTime || Date.now() - previewTime > 60 * 60 * 1000 || !savedState.start_date || !savedState.end_date) return reply.code(409).send({ error: "Run a complete financial preview first. Previews expire after one hour and after connection settings change." });
      let apiKey: string;
      try { apiKey = decryptElvantoKey(row.encrypted_api_key); } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Reconnect Elvanto." }); }
      elvantoFinancialImportRunning.add(dept); let reserved = false;
      try {
        const lock = await pool!.query(`UPDATE elvanto_sync_settings SET financial_importing=TRUE,financial_import_started_at=now(),updated_at=now() WHERE department_id=$1 AND updated_at=$2 AND financial_preview_complete=TRUE AND financial_preview_at > now()-interval '1 hour' AND financial_enabled=TRUE AND people_importing=FALSE AND groups_importing=FALSE AND services_importing=FALSE AND calendar_importing=FALSE AND people_flows_importing=FALSE AND (songs_importing=FALSE OR songs_import_started_at < now()-interval '15 minutes') AND (financial_importing=FALSE OR financial_import_started_at < now()-interval '15 minutes') AND (people_exporting=FALSE OR people_export_started_at < now()-interval '15 minutes') RETURNING department_id`, [dept, row.updated_at]);
        if (!lock.rowCount) return reply.code(409).send({ error: "The preview expired, settings changed, or another import is running. Run a new complete financial preview first." });
        reserved = true;
        const previewIds = Array.isArray(savedState.ids) ? savedState.ids : [];
        const previewFingerprints = savedState.fingerprints && typeof savedState.fingerprints === "object" ? savedState.fingerprints : {};
        const restart = Boolean(request.body?.restart); let page = restart ? 1 : savedState.page;
        const snapshot = await fetchElvantoFinancialTransactions(apiKey, savedState.start_date, savedState.end_date, page, 5);
        const idOffset = (page - 1) * 1000;
        const expectedBatchSize = Math.min(5000, previewIds.length - idOffset);
        if (snapshot.ids.length !== expectedBatchSize || snapshot.ids.some((id, index) => id !== previewIds[idOffset + index])) { await pool!.query("UPDATE elvanto_sync_settings SET financial_preview_at=NULL,financial_preview_complete=FALSE,financial_preview_ids='[]'::jsonb,financial_preview_fingerprints='{}'::jsonb WHERE department_id=$1", [dept]); return reply.code(409).send({ error: "Elvanto financial transactions changed after preview. Run a fresh financial preview." }); }
        if (snapshot.transactions.some((transaction) => {
          const sourceId = idOf(transaction);
          return !sourceId || previewFingerprints[sourceId] !== elvantoFinancialFingerprint(transaction);
        })) {
          await pool!.query("UPDATE elvanto_sync_settings SET financial_preview_at=NULL,financial_preview_complete=FALSE,financial_preview_ids='[]'::jsonb,financial_preview_fingerprints='{}'::jsonb WHERE department_id=$1", [dept]);
          return reply.code(409).send({ error: "Elvanto financial transaction details changed after preview. Run a fresh financial preview before importing." });
        }
        let created = restart ? 0 : savedState.created; let updated = restart ? 0 : savedState.updated; let skipped = restart ? 0 : savedState.skipped;
        const createdBeforeBatch = created; const updatedBeforeBatch = updated; const skippedBeforeBatch = skipped;
        if (restart) await pool!.query("UPDATE elvanto_sync_settings SET financial_import_page=1,financial_import_complete=FALSE,financial_import_created_count=0,financial_import_updated_count=0,financial_import_skipped_count=0 WHERE department_id=$1", [dept]);
        const batch = snapshot.transactions;
        const db = await pool!.connect();
        try {
          await db.query("BEGIN");
          for (const transaction of batch) {
            const sourceId = idOf(transaction); const date = firstText(transaction.transaction_date);
            if (!sourceId || !validElvantoFinancialTransaction(transaction, savedState.start_date, savedState.end_date)) { skipped += 1; continue; }
            const existing = await db.query<{ encrypted_payload: string }>("SELECT encrypted_payload FROM elvanto_financial_import WHERE department_id=$1 AND source_id=$2", [dept, sourceId]);
            if (existing.rows[0] && JSON.stringify(canonicalJson(decryptElvantoFinancial(existing.rows[0].encrypted_payload))) === JSON.stringify(canonicalJson(transaction))) continue;
            await db.query(`INSERT INTO elvanto_financial_import (department_id,source_id,transaction_date,encrypted_payload,imported_at) VALUES ($1,$2,$3::date,$4,now()) ON CONFLICT (department_id,source_id) DO UPDATE SET transaction_date=EXCLUDED.transaction_date,encrypted_payload=EXCLUDED.encrypted_payload,imported_at=now()`, [dept, sourceId, date, encryptElvantoFinancial(transaction)]);
            if (existing.rowCount) updated += 1; else created += 1;
          }
          page += snapshot.pagesFetched; const complete = (page - 1) * 1000 >= previewIds.length || previewIds.length === 0;
          await db.query("UPDATE elvanto_sync_settings SET financial_import_page=$2,financial_import_total=$3,financial_import_created_count=$4,financial_import_updated_count=$5,financial_import_skipped_count=$6,financial_import_complete=$7,financial_import_start_date=$8::date,financial_import_end_date=$9::date,last_sync_at=CASE WHEN $7 THEN now() ELSE last_sync_at END,last_sync_error=NULL,updated_at=now() WHERE department_id=$1", [dept, page, previewIds.length, created, updated, skipped, complete, savedState.start_date, savedState.end_date]);
          await db.query("INSERT INTO elvanto_sync_audit(department_id,area,action,outcome,details) VALUES($1,'financial','import',$2,$3::jsonb)", [dept, complete ? "complete" : "success", JSON.stringify({ processed: batch.length, created: created - createdBeforeBatch, updated: updated - updatedBeforeBatch, skipped: skipped - skippedBeforeBatch, complete })]);
          await db.query("COMMIT");
          return { financialImport: { page, total: previewIds.length, created, updated, skipped, complete } };
        } catch (error) { await db.query("ROLLBACK"); throw error; } finally { db.release(); }
      } catch (error) {
        await pool!.query("UPDATE elvanto_sync_settings SET last_sync_error=$2 WHERE department_id=$1", [dept, (error instanceof Error ? error.message : "Financial import failed.").slice(0, 1000)]).catch(() => {});
        return reply.code(400).send({ error: error instanceof Error ? error.message : "Financial import failed." });
      } finally {
        if (reserved) await pool!.query("UPDATE elvanto_sync_settings SET financial_importing=FALSE,financial_import_started_at=NULL,updated_at=now() WHERE department_id=$1", [dept]).catch(() => {});
        elvantoFinancialImportRunning.delete(dept);
      }
    });
    routes.post("/api/modules/sync/elvanto/check-permissions", async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const row = await elvantoSettings(dept);
      if (!row) return reply.code(404).send({ error: "Connect Elvanto before checking API permissions." });
      const selected = elvantoAreas.filter((area) => row.directions[area] !== "off" && (area !== "financial" || row.financial_enabled));
      if (!selected.length) return reply.code(400).send({ error: "Select at least one data area before checking permissions." });
      let apiKey: string;
      try { apiKey = decryptElvantoKey(row.encrypted_api_key); }
      catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Reconnect Elvanto." }); }
      const checks = await mapConcurrent(selected, 2, async (area) => {
        try { return await checkElvantoArea(apiKey, area); }
        catch (error) { return { area, accessible: false, detail: error instanceof Error ? error.message : "The API permission check failed." }; }
      });
      return { checks };
    });
    routes.post("/api/modules/sync/elvanto/people-preview", async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const row = await elvantoSettings(dept);
      if (!row) return reply.code(404).send({ error: "Connect Elvanto before previewing people." });
      if (row.directions.people === "off" || row.directions.people === "smart_church_to_elvanto") return reply.code(400).send({ error: "Set People direction to Elvanto → Smart Church or bidirectional before previewing an import." });
      let apiKey: string;
      try { apiKey = decryptElvantoKey(row.encrypted_api_key); }
      catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Reconnect Elvanto." }); }

      const previewLock = await pool!.query(
        "UPDATE elvanto_sync_settings SET people_importing=FALSE,people_import_started_at=NULL,people_preview_at=NULL,people_preview_complete=FALSE,people_preview_scanned_count=0,people_preview_total=NULL WHERE department_id=$1 AND (people_importing=FALSE OR people_import_started_at < now()-interval '15 minutes') AND groups_importing=FALSE AND services_importing=FALSE AND calendar_importing=FALSE AND people_flows_importing=FALSE AND (songs_importing=FALSE OR songs_import_started_at < now()-interval '15 minutes') AND (financial_importing=FALSE OR financial_import_started_at < now()-interval '15 minutes') AND (people_exporting=FALSE OR people_export_started_at < now()-interval '15 minutes') RETURNING department_id",
        [dept],
      );
      if (!previewLock.rowCount) return reply.code(409).send({ error: "A People import is running. Wait for it to finish before creating another preview." });
      // Build a read-only plan. The import step will use the same external IDs, but no contact is modified here.
      const customFieldSnapshot = await fetchElvantoPeopleCustomFields(apiKey);
      const requestedPeopleFields = [...elvantoPeopleFields, ...customFieldSnapshot.fields.map((field) => `custom_${field.id}`)];
      const people: JsonObject[] = [];
      const pageSize = 1000;
      const maxPages = 200;
      let total: number | null = null;
      let complete = false;
      for (let page = 1; page <= maxPages; page += 1) {
        const payload = await elvantoRequest(apiKey, "people/getAll", { page, page_size: pageSize, fields: requestedPeopleFields });
        const batch = elvantoCollection(payload, "people", "person");
        people.push(...batch);
        const container = payload.people as JsonObject | undefined;
        const reportedTotal = Number(container?.total);
        if (Number.isFinite(reportedTotal) && reportedTotal >= 0) total = reportedTotal;
        if (!elvantoPageMatchesTotal(page, pageSize, batch.length, total)) return reply.code(502).send({ error: "Elvanto returned a People page that does not match its reported total. No preview was saved." });
        if (total !== null) {
          if (people.length >= total) { complete = true; break; }
          if (!batch.length) break;
        } else if (batch.length < pageSize) { complete = true; break; }
      }
      const existing = await pool!.query<{ id: string; source_system: string | null; source_id: string | null; elvanto_source_id: string | null; email: string | null; first_name: string; last_name: string }>(
        "SELECT id,source_system,source_id,elvanto_source_id,email,first_name,last_name FROM contacts WHERE department_id=$1",
        [dept],
      );
      const bySourceId = new Map(existing.rows.map((contact) => [contact.source_system === "elvanto" ? contact.source_id : contact.elvanto_source_id, contact] as const).filter((entry): entry is [string, typeof existing.rows[number]] => Boolean(entry[0])));
      const byEmail = new Map<string, typeof existing.rows>();
      for (const contact of existing.rows) if (contact.email?.trim()) {
        const email = contact.email.trim().toLocaleLowerCase();
        byEmail.set(email, [...(byEmail.get(email) ?? []), contact]);
      }
      const seen = new Set<string>();
      let createCount = 0;
      let alreadyLinkedCount = 0;
      let emailMatchCount = 0;
      let ambiguousEmailCount = 0;
      let invalidCount = 0;
      const sample: Array<{ firstName: string; lastName: string; email: string | null; action: "create" | "already_linked" | "review_email_match" | "review_ambiguous_email" | "needs_review" | "duplicate_source_id" }> = [];
      const seenEmails = new Set<string>();
      for (const person of people) {
        const sourceId = idOf(person);
        const firstName = firstText(person.firstname, person.firstName, person.first_name, person.preferred_name);
        const lastName = firstText(person.lastname, person.lastName, person.last_name);
        const rawEmail = firstText(person.email);
        const rawPhone = firstText(person.mobile, person.phone);
        const email = rawEmail || null;
        let action: typeof sample[number]["action"];
        if (!sourceId || !firstName || !lastName || firstName.length > 80 || lastName.length > 80 || (rawEmail && (rawEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail))) || rawPhone.length > 40) { invalidCount += 1; action = "needs_review"; }
        else if (seen.has(sourceId)) { invalidCount += 1; action = "duplicate_source_id"; }
        else if (bySourceId.has(sourceId)) { alreadyLinkedCount += 1; action = "already_linked"; }
        else if (email && (byEmail.get(email.toLocaleLowerCase())?.length ?? 0) > 1) { ambiguousEmailCount += 1; action = "review_ambiguous_email"; }
        else if (email && (byEmail.get(email.toLocaleLowerCase())?.length ?? 0) === 1) { emailMatchCount += 1; action = "review_email_match"; }
        else if (email && seenEmails.has(email.toLocaleLowerCase())) { ambiguousEmailCount += 1; action = "review_ambiguous_email"; }
        else { createCount += 1; action = "create"; }
        if (sourceId) seen.add(sourceId);
        if (email) seenEmails.add(email.toLocaleLowerCase());
        if (sample.length < 50) sample.push({ firstName, lastName, email, action });
      }
      const previewComplete = complete && customFieldSnapshot.complete;
      const savedPreview = await pool!.query(
        "UPDATE elvanto_sync_settings SET people_preview_at=CASE WHEN $2 THEN now() ELSE NULL END,people_preview_complete=$2,people_preview_scanned_count=$3,people_preview_total=$4,people_preview_custom_fields=$6::jsonb WHERE department_id=$1 AND updated_at=$5 AND people_importing=FALSE AND groups_importing=FALSE AND services_importing=FALSE AND calendar_importing=FALSE AND people_flows_importing=FALSE AND (songs_importing=FALSE OR songs_import_started_at < now()-interval '15 minutes') AND (financial_importing=FALSE OR financial_import_started_at < now()-interval '15 minutes') AND (people_exporting=FALSE OR people_export_started_at < now()-interval '15 minutes') RETURNING department_id",
        [dept, previewComplete, people.length, total, row.updated_at, JSON.stringify(customFieldSnapshot.fields)],
      );
      if (!savedPreview.rowCount) return reply.code(409).send({ error: "Elvanto settings changed during the preview. Save the connection again and run a new preview." });
      return { scannedCount: people.length, reportedTotal: total, complete: previewComplete, customFieldCount: customFieldSnapshot.fields.length, createCount, alreadyLinkedCount, emailMatchCount, ambiguousEmailCount, invalidCount, sample };
    });
    routes.post("/api/modules/sync/elvanto/people-incremental-preview", async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const row = await elvantoSettings(dept);
      if (!row) return reply.code(404).send({ error: "Connect Elvanto before previewing People changes." });
      if (row.directions.people === "off" || row.directions.people === "smart_church_to_elvanto") return reply.code(400).send({ error: "Set People direction to Elvanto → Smart Church or bidirectional before previewing an import." });
      if (!row.people_import_complete) return reply.code(409).send({ error: "Complete the initial People import before starting incremental sync." });
      let apiKey: string;
      try { apiKey = decryptElvantoKey(row.encrypted_api_key); } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Reconnect Elvanto." }); }
      const active = await pool!.query("SELECT 1 FROM elvanto_sync_settings WHERE department_id=$1 AND people_importing=TRUE AND people_import_started_at > now()-interval '15 minutes'", [dept]);
      if (active.rowCount) return reply.code(409).send({ error: "A People import is running. Wait for it to finish before previewing changes." });
      try {
        const currentState = await pool!.query<{ cursor_at: Date | string | null; preview_id: string | null; complete: boolean }>("SELECT cursor_at,preview_id,complete FROM elvanto_people_sync_state WHERE department_id=$1", [dept]);
        if (currentState.rows[0]?.preview_id && !currentState.rows[0].complete) return reply.code(409).send({ error: "An incremental People run is unfinished. Resume it before creating another preview." });
        const importCursor = await pool!.query<{ completed_at: Date | string | null }>("SELECT people_import_last_completed_at AS completed_at FROM elvanto_sync_settings WHERE department_id=$1", [dept]);
        const fullImportCompletedAt = importCursor.rows[0]?.completed_at;
        if (!currentState.rows[0]?.cursor_at && !fullImportCompletedAt) return reply.code(409).send({ error: "Refresh People from Elvanto once to seed the incremental change cursor." });
        const cursor = currentState.rows[0]?.cursor_at ? new Date(currentState.rows[0].cursor_at) : new Date(fullImportCompletedAt!);
        if (!Number.isFinite(cursor.getTime())) return reply.code(409).send({ error: "The People change cursor is invalid. Run a fresh full People import before incremental sync." });
        const overlapFrom = new Date(cursor.getTime() - 5 * 60_000);
        const dateModified = overlapFrom.toISOString().slice(0, 19).replace("T", " ");
        const customFieldSnapshot = await fetchElvantoPeopleCustomFields(apiKey);
        if (!customFieldSnapshot.complete) return reply.code(409).send({ error: "Could not read the complete Elvanto custom-field list. No incremental preview was saved." });
        const requestedFields = [...elvantoPeopleFields, ...customFieldSnapshot.fields.map((field) => `custom_${field.id}`)];
        const remotePeople: JsonObject[] = [];
        let reportedTotal: number | null = null;
        let complete = false;
        const pageSize = 1000;
        for (let page = 1; page <= 200; page += 1) {
          const payload = await elvantoRequest(apiKey, "people/search", { page, page_size: pageSize, search: { date_modified: dateModified }, fields: requestedFields });
          const batch = elvantoCollection(payload, "people", "person");
          remotePeople.push(...batch);
          const total = Number((payload.people as JsonObject | undefined)?.total);
          if (Number.isFinite(total) && total >= 0) reportedTotal = total;
          if (!elvantoPageMatchesTotal(page, pageSize, batch.length, reportedTotal)) return reply.code(502).send({ error: "Elvanto returned a People page that does not match its reported total. No incremental preview was saved." });
          if (reportedTotal !== null) {
            if (remotePeople.length >= reportedTotal) { complete = true; break; }
            if (!batch.length) break;
          } else if (batch.length < pageSize) { complete = true; break; }
        }
        if (!complete || remotePeople.length > 200000) return reply.code(409).send({ error: "The incremental People result is incomplete or exceeds 200,000 records. No preview was saved." });
        const local = await pool!.query<{ id: string; source_system: string | null; source_id: string | null; elvanto_source_id: string | null; first_name: string; last_name: string; email: string | null; phone: string | null; status: string; elvanto_profile: JsonObject | null }>(
          "SELECT id,source_system,source_id,elvanto_source_id,first_name,last_name,email,phone,status,elvanto_profile FROM contacts WHERE department_id=$1",
          [dept],
        );
        const baselineResult = await pool!.query<{ source_id: string; baseline_hash: string; remote_modified_at: Date | string | null }>("SELECT source_id,baseline_hash,remote_modified_at FROM elvanto_people_sync_baselines WHERE department_id=$1", [dept]);
        const baselines = new Map(baselineResult.rows.map((baseline) => [baseline.source_id, baseline]));
        const bySourceId = new Map<string, typeof local.rows[number]>();
        const byEmail = new Map<string, typeof local.rows>();
        for (const contact of local.rows) {
          const sourceId = contact.source_system === "elvanto" ? contact.source_id : contact.elvanto_source_id;
          if (sourceId) bySourceId.set(sourceId, contact);
          if (contact.email?.trim()) {
            const key = contact.email.trim().toLocaleLowerCase();
            byEmail.set(key, [...(byEmail.get(key) ?? []), contact]);
          }
        }
        const seen = new Set<string>();
        const changes: JsonObject[] = [];
        let created = 0; let updated = 0; let conflicts = 0; let review = 0; let skipped = 0;
        for (const person of remotePeople) {
          const sourceId = idOf(person);
          const firstName = firstText(person.firstname, person.firstName, person.first_name, person.preferred_name);
          const lastName = firstText(person.lastname, person.lastName, person.last_name);
          const email = firstText(person.email) || null;
          const phone = firstText(person.mobile, person.phone) || null;
          const profile = mapElvantoPeopleProfile(person, customFieldSnapshot.fields);
          const modifiedAt = elvantoPeopleModifiedAt(person);
          const remote = { sourceId, firstName, lastName, email, phone, profile, status: "member" };
          const remoteHash = elvantoPeopleSyncHash(remote);
          if (!sourceId || !modifiedAt || !firstName || !lastName || firstName.length > 80 || lastName.length > 80 || email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) || phone && phone.length > 40) {
            changes.push({ sourceId: sourceId || `invalid-${changes.length}`, action: "invalid", modifiedAt, remote, local: null, resolution: null }); review += 1; continue;
          }
          if (seen.has(sourceId)) { changes.push({ sourceId, action: "duplicate", modifiedAt, remote, local: null, resolution: null }); review += 1; continue; }
          seen.add(sourceId);
          const match = bySourceId.get(sourceId);
          if (match) {
            const localPerson = { sourceId, firstName: match.first_name, lastName: match.last_name, email: match.email, phone: match.phone, profile: match.elvanto_profile ?? {}, status: match.status };
            const localHash = elvantoPeopleSyncHash(localPerson);
            const baseline = baselines.get(sourceId);
            const hasElvantoLink = match.source_system === "elvanto" && match.source_id === sourceId || match.elvanto_source_id === sourceId;
            const action = hasElvantoLink && baseline && baseline.baseline_hash === localHash ? "update" : "conflict";
            changes.push({ sourceId, action, modifiedAt, contactId: match.id, remote, local: localPerson, localHash, remoteHash, resolution: null });
            if (action === "update") updated += 1; else { conflicts += 1; review += 1; }
            continue;
          }
          if (email && (byEmail.get(email.toLocaleLowerCase())?.length ?? 0) > 0) {
            const candidates = (byEmail.get(email.toLocaleLowerCase()) ?? []).map((contact) => ({ id: contact.id, firstName: contact.first_name, lastName: contact.last_name, email: contact.email }));
            changes.push({ sourceId, action: "review_email_match", modifiedAt, remote, candidates, resolution: null }); review += 1; continue;
          }
          changes.push({ sourceId, action: "create", modifiedAt, remote, local: null, remoteHash, resolution: null }); created += 1;
        }
        const previewId = randomUUID();
        const previewAt = new Date().toISOString();
        const cursorTo = previewAt;
        const encryptedPreview = encryptElvantoFinancial({ previewId, cursorFrom: cursor.toISOString(), cursorTo, customFields: customFieldSnapshot.fields, rows: changes });
        await pool!.query(
          `INSERT INTO elvanto_people_sync_state (department_id,cursor_at,preview_id,preview_at,preview_cursor_to,encrypted_preview,preview_count,preview_offset,created_count,updated_count,skipped_count,review_count,complete,updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,0,0,0,0,$8,FALSE,now())
           ON CONFLICT (department_id) DO UPDATE SET preview_id=EXCLUDED.preview_id,preview_at=EXCLUDED.preview_at,preview_cursor_to=EXCLUDED.preview_cursor_to,encrypted_preview=EXCLUDED.encrypted_preview,preview_count=EXCLUDED.preview_count,preview_offset=0,created_count=0,updated_count=0,skipped_count=0,review_count=EXCLUDED.review_count,complete=FALSE,updated_at=now()`,
          [dept, cursor, previewId, previewAt, cursorTo, encryptedPreview, changes.length, review],
        );
        await recordElvantoAudit(pool!, dept, "people", "preview", complete ? "complete" : "incomplete", { incremental: true, scanned: remotePeople.length, created, updated, conflicts, review, cursorFrom: cursor.toISOString(), overlapFrom: overlapFrom.toISOString() });
        const sample = changes.slice(0, 50).map(({ sourceId, action, remote, local, candidates, resolution }) => ({ sourceId, action, remote, local, candidates, resolution }));
        return { previewId, cursorFrom: cursor.toISOString(), cursorTo, complete, scannedCount: remotePeople.length, reportedTotal, createCount: created, updateCount: updated, conflictCount: conflicts, reviewCount: review, skippedCount: skipped, sample };
      } catch (error) {
        await recordElvantoAudit(pool!, dept, "people", "preview", "failed", { incremental: true, message: "preview_failed" }).catch(() => {});
        return reply.code(400).send({ error: error instanceof Error ? error.message : "Incremental People preview failed." });
      }
    });
    routes.get<{ Params: { previewId: string }; Querystring: { offset?: number; limit?: number } }>("/api/modules/sync/elvanto/people-incremental-preview/:previewId", { schema: { params: { type: "object", additionalProperties: false, required: ["previewId"], properties: { previewId: { type: "string", format: "uuid" } } }, querystring: { type: "object", additionalProperties: false, properties: { offset: { type: "integer", minimum: 0, maximum: 200000 }, limit: { type: "integer", minimum: 1, maximum: 50 } } } } }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const state = await pool!.query<{ preview_id: string | null; preview_at: Date | string | null; encrypted_preview: string | null; preview_count: number }>("SELECT preview_id,preview_at,encrypted_preview,preview_count FROM elvanto_people_sync_state WHERE department_id=$1", [dept]);
      const saved = state.rows[0];
      if (!saved?.preview_id || saved.preview_id !== request.params.previewId || !saved.preview_at || Date.now() - new Date(saved.preview_at).getTime() > 60 * 60 * 1000 || !saved.encrypted_preview) return reply.code(409).send({ error: "The incremental People preview expired or was replaced. Run a fresh preview." });
      try {
        const snapshot = decryptElvantoFinancial(saved.encrypted_preview);
        const rows = Array.isArray(snapshot.rows) ? snapshot.rows as JsonObject[] : [];
        const offset = request.query.offset ?? 0; const limit = request.query.limit ?? 50;
        return { previewId: saved.preview_id, total: saved.preview_count, offset, rows: rows.slice(offset, offset + limit).map(({ sourceId, action, modifiedAt, remote, local, candidates, resolution }) => ({ sourceId, action, modifiedAt, remote, local, candidates, resolution })) };
      } catch { return reply.code(409).send({ error: "The saved incremental People preview cannot be decrypted. Run a fresh preview." }); }
    });
    routes.put<{ Body: { previewId: string; sourceId: string; resolution: "use_elvanto" | "keep_local" | "skip" } }>("/api/modules/sync/elvanto/people-incremental-resolve", { schema: { body: { type: "object", additionalProperties: false, required: ["previewId", "sourceId", "resolution"], properties: { previewId: { type: "string", format: "uuid" }, sourceId: { type: "string", minLength: 1, maxLength: 200 }, resolution: { type: "string", enum: ["use_elvanto", "keep_local", "skip"] } } } } }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const state = await pool!.query<{ preview_id: string | null; preview_at: Date | string | null; encrypted_preview: string | null }>("SELECT preview_id,preview_at,encrypted_preview FROM elvanto_people_sync_state WHERE department_id=$1 FOR UPDATE", [dept]);
      const saved = state.rows[0];
      if (!saved?.preview_id || saved.preview_id !== request.body.previewId || !saved.preview_at || Date.now() - new Date(saved.preview_at).getTime() > 60 * 60 * 1000 || !saved.encrypted_preview) return reply.code(409).send({ error: "The incremental People preview expired or was replaced. Run a fresh preview." });
      try {
        const snapshot = decryptElvantoFinancial(saved.encrypted_preview);
        const rows = Array.isArray(snapshot.rows) ? snapshot.rows as JsonObject[] : [];
        const row = rows.find((item) => item.sourceId === request.body.sourceId);
        if (!row) return reply.code(404).send({ error: "The changed Elvanto person is not in this preview." });
        if (request.body.resolution === "use_elvanto" && row.action !== "conflict") return reply.code(400).send({ error: "Use Elvanto can only be selected for a linked-person conflict." });
        if (request.body.resolution === "keep_local" && row.action !== "conflict") return reply.code(400).send({ error: "Keep local can only be selected for a linked-person conflict." });
        if (request.body.resolution === "skip" && row.action !== "review_email_match" && row.action !== "invalid" && row.action !== "duplicate") return reply.code(400).send({ error: "Skip can only be selected for a record that needs manual review." });
        row.resolution = request.body.resolution;
        const encrypted = encryptElvantoFinancial(snapshot);
        const updated = await pool!.query("UPDATE elvanto_people_sync_state SET encrypted_preview=$3,updated_at=now() WHERE department_id=$1 AND preview_id=$2 AND encrypted_preview=$4", [dept, request.body.previewId, encrypted, saved.encrypted_preview]);
        if (!updated.rowCount) return reply.code(409).send({ error: "Another conflict decision was saved. Reload this preview and try again." });
        await recordElvantoAudit(pool!, dept, "people", "conflict_resolution", "success", { sourceId: row.sourceId, resolution: row.resolution });
        return { saved: true, sourceId: row.sourceId, resolution: row.resolution };
      } catch (error) { return reply.code(409).send({ error: error instanceof Error ? error.message : "Could not save the People conflict decision." }); }
    });
    routes.post<{ Body: { previewId: string } }>("/api/modules/sync/elvanto/people-incremental-import", { schema: { body: { type: "object", additionalProperties: false, required: ["previewId"], properties: { previewId: { type: "string", format: "uuid" } } } } }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      if (elvantoPeopleIncrementalRunning.has(dept)) return reply.code(409).send({ error: "An incremental People batch is already running for this location." });
      const row = await elvantoSettings(dept);
      if (!row) return reply.code(404).send({ error: "Connect Elvanto before importing People changes." });
      if (row.directions.people === "off" || row.directions.people === "smart_church_to_elvanto") return reply.code(400).send({ error: "Set People direction to Elvanto → Smart Church or bidirectional before importing." });
      const savedResult = await pool!.query<{ preview_id: string | null; preview_at: Date | string | null; preview_cursor_to: Date | string | null; encrypted_preview: string | null; preview_count: number; preview_offset: number; created_count: number; updated_count: number; skipped_count: number; review_count: number; complete: boolean }>("SELECT preview_id,preview_at,preview_cursor_to,encrypted_preview,preview_count,preview_offset,created_count,updated_count,skipped_count,review_count,complete FROM elvanto_people_sync_state WHERE department_id=$1", [dept]);
      const saved = savedResult.rows[0];
      if (!saved?.preview_id || saved.preview_id !== request.body.previewId || !saved.preview_at || !saved.preview_cursor_to || !saved.encrypted_preview || saved.complete) return reply.code(409).send({ error: "Run a complete incremental People preview before importing." });
      if (saved.preview_offset === 0 && Date.now() - new Date(saved.preview_at).getTime() > 60 * 60 * 1000) return reply.code(409).send({ error: "The incremental People preview expired. Run a fresh preview." });
      let snapshot: JsonObject;
      try { snapshot = decryptElvantoFinancial(saved.encrypted_preview); } catch { return reply.code(409).send({ error: "The saved incremental People preview cannot be decrypted. Run a fresh preview." }); }
      const changes = Array.isArray(snapshot.rows) ? snapshot.rows as JsonObject[] : [];
      if (changes.length !== saved.preview_count) return reply.code(409).send({ error: "The saved incremental People preview is incomplete. Run a fresh preview." });
      const unresolved = changes.filter((change) => ["conflict", "review_email_match", "invalid", "duplicate"].includes(String(change.action)) && !change.resolution);
      if (unresolved.length) return reply.code(409).send({ error: `Review or skip all ${unresolved.length} People records before importing this change batch.` });
      let apiKey: string;
      try { apiKey = decryptElvantoKey(row.encrypted_api_key); } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Reconnect Elvanto." }); }
      const customFieldSnapshot = await fetchElvantoPeopleCustomFields(apiKey);
      if (!customFieldSnapshot.complete || JSON.stringify(customFieldSnapshot.fields) !== JSON.stringify(snapshot.customFields)) return reply.code(409).send({ error: "Elvanto custom-field definitions changed after preview. Run a fresh incremental People preview." });
      const requestedFields = [...elvantoPeopleFields, ...customFieldSnapshot.fields.map((field) => `custom_${field.id}`)];
      elvantoPeopleIncrementalRunning.add(dept);
      let reserved = false;
      try {
        const reservation = await pool!.query(
          "UPDATE elvanto_sync_settings SET people_importing=TRUE,people_import_started_at=now(),updated_at=now() WHERE department_id=$1 AND updated_at=$2 AND (people_importing=FALSE OR people_import_started_at < now()-interval '15 minutes') AND groups_importing=FALSE AND services_importing=FALSE AND calendar_importing=FALSE AND people_flows_importing=FALSE AND (songs_importing=FALSE OR songs_import_started_at < now()-interval '15 minutes') AND (financial_importing=FALSE OR financial_import_started_at < now()-interval '15 minutes') AND (people_exporting=FALSE OR people_export_started_at < now()-interval '15 minutes') RETURNING department_id",
          [dept, row.updated_at],
        );
        if (!reservation.rowCount) return reply.code(409).send({ error: "Another Elvanto sync operation is running or the connection changed. Try again later." });
        reserved = true;
        const offset = saved.preview_offset; const batch = changes.slice(offset, offset + 25);
        const toApply = batch.filter((change) => change.action === "create" || change.action === "update" || change.action === "conflict" && change.resolution === "use_elvanto");
        const liveRows = await mapConcurrent(toApply, 5, async (change) => {
          const sourceId = String(change.sourceId);
          const payload = await elvantoRequest(apiKey, "people/getInfo", { id: sourceId, fields: requestedFields });
          const value = payload.person;
          const live = Array.isArray(value) ? value[0] as JsonObject | undefined : value && typeof value === "object" ? value as JsonObject : undefined;
          if (!live || idOf(live) !== sourceId) throw new Error("An Elvanto person changed or could not be verified after preview. Run a fresh incremental People preview.");
          const remote = { sourceId, firstName: firstText(live.firstname, live.firstName, live.first_name, live.preferred_name), lastName: firstText(live.lastname, live.lastName, live.last_name), email: firstText(live.email) || null, phone: firstText(live.mobile, live.phone) || null, profile: mapElvantoPeopleProfile(live, customFieldSnapshot.fields), status: "member" };
          if (elvantoPeopleSyncHash(remote) !== change.remoteHash) throw new Error("An Elvanto person changed after preview. Run a fresh incremental People preview.");
          return { sourceId, remote };
        });
        const liveById = new Map(liveRows.map((item) => [item.sourceId, item.remote]));
        const db = await pool!.connect();
        let nextCreated = saved.created_count; let nextUpdated = saved.updated_count; let nextSkipped = saved.skipped_count; let nextReview = saved.review_count;
        let nextOffset = offset;
        let complete = false;
        try {
          await db.query("BEGIN");
          for (const change of batch) {
            const action = String(change.action); const resolution = String(change.resolution ?? "");
            if (action === "conflict" && resolution === "keep_local" || ["review_email_match", "invalid", "duplicate"].includes(action) && resolution === "skip") {
              nextSkipped += 1; nextReview = Math.max(0, nextReview - 1); nextOffset += 1; continue;
            }
            if (action !== "create" && action !== "update" && !(action === "conflict" && resolution === "use_elvanto")) { throw new Error("A People row has no explicit resolution. Review this preview before importing."); }
            const remote = liveById.get(String(change.sourceId));
            if (!remote) throw new Error("Could not verify an Elvanto person after preview. Run a fresh incremental People preview.");
            const contact = change.contactId ? await db.query<{ id: string; source_system: string | null; source_id: string | null; elvanto_source_id: string | null; first_name: string; last_name: string; email: string | null; phone: string | null; status: string; elvanto_profile: JsonObject | null }>("SELECT id,source_system,source_id,elvanto_source_id,first_name,last_name,email,phone,status,elvanto_profile FROM contacts WHERE department_id=$1 AND id=$2 FOR UPDATE", [dept, change.contactId]) : { rows: [] as Array<{ id: string; source_system: string | null; source_id: string | null; elvanto_source_id: string | null; first_name: string; last_name: string; email: string | null; phone: string | null; status: string; elvanto_profile: JsonObject | null }> };
            if (change.contactId) {
              const current = contact.rows[0];
              if (!current || !(current.source_system === "elvanto" && current.source_id === String(change.sourceId) || current.elvanto_source_id === String(change.sourceId))) throw new Error("A linked local person changed after preview. Run a fresh incremental People preview.");
              const currentHash = elvantoPeopleSyncHash({ sourceId: String(change.sourceId), firstName: current.first_name, lastName: current.last_name, email: current.email, phone: current.phone, profile: current.elvanto_profile ?? {}, status: current.status });
              if (currentHash !== change.localHash) throw new Error("A local person changed after preview. Run a fresh incremental People preview.");
              await db.query("UPDATE contacts SET first_name=$3,last_name=$4,email=$5,phone=$6,status='member',elvanto_profile=$7::jsonb,updated_at=now() WHERE department_id=$1 AND id=$2 AND ((source_system='elvanto' AND source_id=$8) OR elvanto_source_id=$8)", [dept, current.id, remote.firstName, remote.lastName, remote.email, remote.phone, JSON.stringify(remote.profile), remote.sourceId]);
              nextUpdated += 1;
              if (action === "conflict") nextReview = Math.max(0, nextReview - 1);
            } else {
              const duplicate = await db.query("SELECT id FROM contacts WHERE department_id=$1 AND ((source_system='elvanto' AND source_id=$2) OR elvanto_source_id=$2 OR ($3::text IS NOT NULL AND lower(email)=lower($3))) LIMIT 1", [dept, remote.sourceId, remote.email]);
              if (duplicate.rowCount) throw new Error("A local person or matching email appeared after preview. Run a fresh incremental People preview.");
              const inserted = await db.query("INSERT INTO contacts (id,department_id,first_name,last_name,email,phone,status,source_system,source_id,elvanto_profile) VALUES (gen_random_uuid(),$1,$2,$3,$4,$5,'member','elvanto',$6,$7::jsonb) ON CONFLICT (department_id,source_system,source_id) WHERE source_system IS NOT NULL DO NOTHING RETURNING id", [dept, remote.firstName, remote.lastName, remote.email, remote.phone, remote.sourceId, JSON.stringify(remote.profile)]);
              if (!inserted.rowCount) throw new Error("Another sync linked this Elvanto person during import. Run a fresh incremental People preview.");
              nextCreated += 1;
            }
            await db.query("INSERT INTO elvanto_people_sync_baselines (department_id,source_id,baseline_hash,remote_modified_at,updated_at) VALUES ($1,$2,$3,$4::timestamptz,now()) ON CONFLICT (department_id,source_id) DO UPDATE SET baseline_hash=EXCLUDED.baseline_hash,remote_modified_at=EXCLUDED.remote_modified_at,updated_at=now()", [dept, remote.sourceId, elvantoPeopleSyncHash(remote), change.modifiedAt]);
            nextOffset += 1;
          }
          complete = nextOffset >= saved.preview_count;
          await db.query(
            `UPDATE elvanto_people_sync_state SET preview_offset=$2,created_count=$3,updated_count=$4,skipped_count=$5,review_count=$6,complete=$7,
              cursor_at=CASE WHEN $7 THEN preview_cursor_to ELSE cursor_at END,encrypted_preview=CASE WHEN $7 THEN NULL ELSE encrypted_preview END,updated_at=now()
             WHERE department_id=$1 AND preview_id=$8 AND preview_offset=$9`,
            [dept, nextOffset, nextCreated, nextUpdated, nextSkipped, nextReview, complete, saved.preview_id, offset],
          );
          if (complete) await db.query("UPDATE elvanto_sync_settings SET last_sync_at=now(),last_sync_error=NULL,updated_at=now() WHERE department_id=$1", [dept]);
          await db.query("COMMIT");
        } catch (error) { await db.query("ROLLBACK"); throw error; }
        finally { db.release(); }
        await recordElvantoAudit(pool!, dept, "people", "import", complete ? "complete" : "success", { incremental: true, processed: nextOffset - offset, created: nextCreated - saved.created_count, updated: nextUpdated - saved.updated_count, skipped: nextSkipped - saved.skipped_count, complete });
        return { peopleIncremental: { processed: nextOffset, total: saved.preview_count, created: nextCreated, updated: nextUpdated, skipped: nextSkipped, review: nextReview, complete }, pagesProcessed: Math.ceil((nextOffset - offset) / 25) };
      } catch (error) {
        await recordElvantoAudit(pool!, dept, "people", "import", "failed", { incremental: true, message: "import_failed" }).catch(() => {});
        return reply.code(409).send({ error: error instanceof Error ? error.message : "Incremental People import failed." });
      } finally {
        if (reserved) await pool!.query("UPDATE elvanto_sync_settings SET people_importing=FALSE,people_import_started_at=NULL,updated_at=now() WHERE department_id=$1", [dept]).catch(() => {});
        elvantoPeopleIncrementalRunning.delete(dept);
      }
    });
    routes.post("/api/modules/sync/elvanto/people-export-preview", async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const row = await elvantoSettings(dept);
      if (!row) return reply.code(404).send({ error: "Connect Elvanto before previewing People export." });
      if (row.directions.people !== "smart_church_to_elvanto" && row.directions.people !== "bidirectional") return reply.code(400).send({ error: "Set People direction to Smart Church → Elvanto or bidirectional before previewing an export." });
      let apiKey: string;
      try { apiKey = decryptElvantoKey(row.encrypted_api_key); } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Reconnect Elvanto." }); }
      try {
        const remote = await fetchElvantoPagedRows(apiKey, "people/getAll", "people", "person");
        if (!remote.complete || remote.rows.length > 200000) return reply.code(409).send({ error: "Could not read the complete Elvanto People list. No export preview was saved." });
        const remoteById = new Map(remote.rows.map((person) => [idOf(person), person]));
        const remoteByEmail = new Map<string, JsonObject[]>();
        for (const person of remote.rows) {
          const email = firstText(person.email).toLocaleLowerCase();
          if (email) remoteByEmail.set(email, [...(remoteByEmail.get(email) ?? []), person]);
        }
        const local = await pool!.query<{ id: string; first_name: string; last_name: string; email: string | null; phone: string | null; elvanto_source_id: string | null }>("SELECT id,first_name,last_name,email,phone,elvanto_source_id FROM contacts WHERE department_id=$1 AND source_system IS NULL ORDER BY id", [dept]);
        if (local.rows.length > 200000) return reply.code(409).send({ error: "This location has more than 200,000 local contacts. Narrow the export scope before retrying." });
        const localEmailCounts = new Map<string, number>();
        for (const person of local.rows) if (person.email?.trim()) {
          const email = person.email.trim().toLocaleLowerCase(); localEmailCounts.set(email, (localEmailCounts.get(email) ?? 0) + 1);
        }
        const seenLocalEmails = new Set<string>();
        const exportRows = local.rows.map((person) => {
          const email = person.email?.trim().toLocaleLowerCase() ?? "";
          const matches = email ? remoteByEmail.get(email) ?? [] : [];
          let action: "create" | "update" | "review_email_match" | "review_ambiguous_email" | "review_duplicate_local_email" | "missing_remote";
          if (person.elvanto_source_id) action = remoteById.has(person.elvanto_source_id) ? "update" : "missing_remote";
          else if (email && (localEmailCounts.get(email) ?? 0) > 1 && seenLocalEmails.has(email)) action = "review_duplicate_local_email";
          else if (email && (localEmailCounts.get(email) ?? 0) > 1) action = "review_duplicate_local_email";
          else if (matches.length > 1) action = "review_ambiguous_email";
          else if (matches.length === 1) action = "review_email_match";
          else action = "create";
          if (email) seenLocalEmails.add(email);
          const linkedRemote = person.elvanto_source_id ? remoteById.get(person.elvanto_source_id) : undefined;
          return { contactId: person.id, sourceId: person.elvanto_source_id, hash: elvantoPeopleExportHash(person), remoteHash: linkedRemote ? elvantoRemotePersonHash(linkedRemote) : null, action, firstName: person.first_name, lastName: person.last_name, email: person.email };
        });
        const counts = { create: 0, update: 0, review: 0 };
        for (const item of exportRows) {
          if (item.action === "create") counts.create += 1;
          else if (item.action === "update") counts.update += 1;
          else counts.review += 1;
        }
        const saved = await pool!.query("UPDATE elvanto_sync_settings SET people_export_preview_at=now(),people_export_preview_rows=$2::jsonb,people_export_page=0,people_export_created_count=0,people_export_updated_count=0,people_export_skipped_count=0,people_export_complete=FALSE,updated_at=now() WHERE department_id=$1 AND updated_at=$3 AND people_importing=FALSE AND (people_exporting=FALSE OR people_export_started_at < now()-interval '15 minutes') AND groups_importing=FALSE AND services_importing=FALSE AND calendar_importing=FALSE AND people_flows_importing=FALSE AND (songs_importing=FALSE OR songs_import_started_at < now()-interval '15 minutes') AND (financial_importing=FALSE OR financial_import_started_at < now()-interval '15 minutes') AND (people_exporting=FALSE OR people_export_started_at < now()-interval '15 minutes') RETURNING department_id", [dept, JSON.stringify(exportRows.map(({ contactId, sourceId, hash, remoteHash, action }) => ({ contactId, sourceId, hash, remoteHash, action }))), row.updated_at]);
        if (!saved.rowCount) return reply.code(409).send({ error: "Another Elvanto import is running or the connection changed. Try the preview again." });
        return { complete: true, total: exportRows.length, ...counts, sample: exportRows.slice(0, 50).map(({ firstName, lastName, email, action }) => ({ firstName, lastName, email, action })) };
      } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "People export preview failed." }); }
    });
    routes.post("/api/modules/sync/elvanto/people-export", async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      if (elvantoPeopleExportRunning.has(dept)) return reply.code(409).send({ error: "A People export is already running for this location." });
      const row = await elvantoSettings(dept);
      if (!row) return reply.code(404).send({ error: "Connect Elvanto before exporting People." });
      if (row.directions.people !== "smart_church_to_elvanto" && row.directions.people !== "bidirectional") return reply.code(400).send({ error: "Set People direction to Smart Church → Elvanto or bidirectional before exporting." });
      const state = await pool!.query<{ preview_at: string | null; rows: Array<{ contactId: string; sourceId: string | null; hash: string; remoteHash: string | null; action: string }>; page: number; created: number; updated: number; skipped: number }>("SELECT people_export_preview_at AS preview_at,people_export_preview_rows AS rows,people_export_page AS page,people_export_created_count AS created,people_export_updated_count AS updated,people_export_skipped_count AS skipped FROM elvanto_sync_settings WHERE department_id=$1", [dept]);
      const saved = state.rows[0]; const previewTime = saved?.preview_at ? new Date(saved.preview_at).getTime() : 0;
      if (!saved || !previewTime || Date.now() - previewTime > 60 * 60 * 1000 || !Array.isArray(saved.rows)) return reply.code(409).send({ error: "Run a complete People export preview first. Previews expire after one hour and after connection settings change." });
      let apiKey: string;
      try { apiKey = decryptElvantoKey(row.encrypted_api_key); } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Reconnect Elvanto." }); }
      elvantoPeopleExportRunning.add(dept); let reserved = false; let writeAttempted = false;
      try {
        const lock = await pool!.query("UPDATE elvanto_sync_settings SET people_exporting=TRUE,people_export_started_at=now(),updated_at=now() WHERE department_id=$1 AND updated_at=$2 AND people_export_preview_at > now()-interval '1 hour' AND people_importing=FALSE AND (people_exporting=FALSE OR people_export_started_at < now()-interval '15 minutes') AND groups_importing=FALSE AND services_importing=FALSE AND calendar_importing=FALSE AND people_flows_importing=FALSE AND (songs_importing=FALSE OR songs_import_started_at < now()-interval '15 minutes') AND (financial_importing=FALSE OR financial_import_started_at < now()-interval '15 minutes') AND (people_exporting=FALSE OR people_export_started_at < now()-interval '15 minutes') RETURNING department_id", [dept, row.updated_at]);
        if (!lock.rowCount) return reply.code(409).send({ error: "The preview expired, settings changed, or another import is running. Run a new People export preview." });
        reserved = true;
        let index = saved.page; let created = saved.created; let updated = saved.updated; let skipped = saved.skipped; let writes = 0; let processed = 0;
        const records = saved.rows;
        while (index < records.length && writes < 5 && processed < 100) {
          const item = records[index];
          if (item.action !== "create" && item.action !== "update") {
            skipped += 1; index += 1;
            processed += 1;
            await pool!.query("UPDATE elvanto_sync_settings SET people_export_page=$2,people_export_skipped_count=$3,updated_at=now() WHERE department_id=$1", [dept, index, skipped]);
            continue;
          }
          const current = await pool!.query<{ id: string; first_name: string; last_name: string; email: string | null; phone: string | null; elvanto_source_id: string | null }>("SELECT id,first_name,last_name,email,phone,elvanto_source_id FROM contacts WHERE department_id=$1 AND id=$2 AND source_system IS NULL", [dept, item.contactId]);
          const contact = current.rows[0];
          if (!contact || elvantoPeopleExportHash(contact) !== item.hash || contact.elvanto_source_id !== item.sourceId) {
            await pool!.query("UPDATE elvanto_sync_settings SET people_export_preview_at=NULL,people_export_complete=FALSE,people_export_preview_rows='[]'::jsonb,updated_at=now() WHERE department_id=$1", [dept]);
            return reply.code(409).send({ error: "A local contact changed after preview. The export preview was invalidated; review a fresh preview before writing to Elvanto." });
          }
          if (item.action === "update") {
            const remoteResult = await elvantoRequest(apiKey, "people/getInfo", { id: item.sourceId });
            const remoteValue = remoteResult.person;
            const remote = Array.isArray(remoteValue) ? remoteValue[0] as JsonObject | undefined : remoteValue as JsonObject | undefined;
            if (!remote || elvantoRemotePersonHash(remote) !== item.remoteHash) {
              await pool!.query("UPDATE elvanto_sync_settings SET people_export_preview_at=NULL,people_export_complete=FALSE,people_export_preview_rows='[]'::jsonb,updated_at=now() WHERE department_id=$1", [dept]);
              return reply.code(409).send({ error: "The linked Elvanto contact changed after preview. The export preview was invalidated; review a fresh preview before writing." });
            }
          } else if (contact.email?.trim()) {
            const matches = await elvantoRequest(apiKey, "people/search", { search: { email: contact.email.trim() }, page: 1, page_size: 10 });
            if (elvantoCollection(matches, "people", "person").length) {
              await pool!.query("UPDATE elvanto_sync_settings SET people_export_preview_at=NULL,people_export_complete=FALSE,people_export_preview_rows='[]'::jsonb,updated_at=now() WHERE department_id=$1", [dept]);
              return reply.code(409).send({ error: "An Elvanto person now matches this email. The export preview was invalidated; review a fresh preview before writing." });
            }
          }
          const body: JsonObject = { firstname: contact.first_name, lastname: contact.last_name };
          if (item.action === "update") {
            body.email = contact.email ?? "";
            body.phone = contact.phone ?? "";
          } else {
            if (contact.email) body.email = contact.email;
            if (contact.phone) body.phone = contact.phone;
          }
          let remoteId = item.sourceId;
          writeAttempted = true;
          const result = await elvantoRequest(apiKey, item.action === "create" ? "people/create" : "people/edit", { ...(item.action === "update" ? { id: item.sourceId } : {}), ...body });
          if (item.action === "create") remoteId = idOf((result.person ?? {}) as JsonObject);
          if (!remoteId) throw new Error("Elvanto accepted the request without returning a stable person ID. Run a new preview and review email matches before retrying.");
          const client = await pool!.connect();
          try {
            await client.query("BEGIN");
            if (item.action === "create") await client.query("UPDATE contacts SET elvanto_source_id=$3,updated_at=now() WHERE department_id=$1 AND id=$2 AND source_system IS NULL", [dept, item.contactId, remoteId]);
            index += 1; writes += 1; processed += 1;
            if (item.action === "create") created += 1; else updated += 1;
            const complete = index >= records.length;
            await client.query("UPDATE elvanto_sync_settings SET people_export_page=$2,people_export_created_count=$3,people_export_updated_count=$4,people_export_skipped_count=$5,people_export_complete=$6,last_sync_at=CASE WHEN $6 THEN now() ELSE last_sync_at END,last_sync_error=NULL,updated_at=now() WHERE department_id=$1", [dept, index, created, updated, skipped, complete]);
            await client.query("COMMIT");
            writeAttempted = false;
          } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
        }
        const complete = index >= records.length;
        await pool!.query("UPDATE elvanto_sync_settings SET people_export_complete=$2,updated_at=now() WHERE department_id=$1", [dept, complete]);
        return { peopleExport: { page: index, total: records.length, created, updated, skipped, complete } };
      } catch (error) {
        if (writeAttempted) await pool!.query("UPDATE elvanto_sync_settings SET people_export_preview_at=NULL,people_export_complete=FALSE,people_export_preview_rows='[]'::jsonb,updated_at=now() WHERE department_id=$1", [dept]).catch(() => {});
        await pool!.query("UPDATE elvanto_sync_settings SET last_sync_error=$2 WHERE department_id=$1", [dept, (error instanceof Error ? error.message : "People export failed.").slice(0, 1000)]).catch(() => {});
        return reply.code(400).send({ error: error instanceof Error ? error.message : "People export failed." });
      } finally {
        if (reserved) await pool!.query("UPDATE elvanto_sync_settings SET people_exporting=FALSE,people_export_started_at=NULL,updated_at=now() WHERE department_id=$1", [dept]).catch(() => {});
        elvantoPeopleExportRunning.delete(dept);
      }
    });
    routes.post<{ Body?: { restart?: boolean } }>("/api/modules/sync/elvanto/people-import", async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      if (elvantoPeopleImportRunning.has(dept)) return reply.code(409).send({ error: "A People import is already running for this location." });
      const row = await elvantoSettings(dept);
      if (!row) return reply.code(404).send({ error: "Connect Elvanto before importing people." });
      if (row.directions.people === "off" || row.directions.people === "smart_church_to_elvanto") return reply.code(400).send({ error: "Set People direction to Elvanto → Smart Church or bidirectional before importing." });
      const previewTime = row.people_preview_at ? new Date(row.people_preview_at).getTime() : 0;
      if (!row.people_preview_complete || !previewTime || Date.now() - previewTime > 60 * 60 * 1000) return reply.code(409).send({ error: "Run a complete People import preview first. Previews expire after one hour and after connection settings change." });
      const savedFieldState = await pool!.query<{ fields: ElvantoCustomField[] }>("SELECT people_preview_custom_fields AS fields FROM elvanto_sync_settings WHERE department_id=$1", [dept]);
      const previewCustomFields = Array.isArray(savedFieldState.rows[0]?.fields) ? savedFieldState.rows[0].fields : [];
      let apiKey: string;
      try { apiKey = decryptElvantoKey(row.encrypted_api_key); }
      catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Reconnect Elvanto." }); }
      elvantoPeopleImportRunning.add(dept);
      let reserved = false;
      try {
        const reservation = await pool!.query(
          "UPDATE elvanto_sync_settings SET people_importing=TRUE,people_import_started_at=now(),updated_at=now() WHERE department_id=$1 AND updated_at=$2 AND people_preview_complete=TRUE AND people_preview_at > now()-interval '1 hour' AND (people_importing=FALSE OR people_import_started_at < now()-interval '15 minutes') AND groups_importing=FALSE AND services_importing=FALSE AND calendar_importing=FALSE AND people_flows_importing=FALSE AND (songs_importing=FALSE OR songs_import_started_at < now()-interval '15 minutes') AND (financial_importing=FALSE OR financial_import_started_at < now()-interval '15 minutes') AND (people_exporting=FALSE OR people_export_started_at < now()-interval '15 minutes') RETURNING department_id",
          [dept, row.updated_at],
        );
        if (!reservation.rowCount) return reply.code(409).send({ error: "The preview expired or settings changed. Run a fresh complete People preview before importing." });
        reserved = true;
        const restart = Boolean(request.body?.restart);
        let page = restart ? 1 : row.people_import_page;
        let total = restart ? null : row.people_import_total;
        let created = restart ? 0 : row.people_import_created_count;
        let updated = restart ? 0 : row.people_import_updated_count;
        let skipped = restart ? 0 : row.people_import_skipped_count;
        let complete = restart ? false : row.people_import_complete;
        if (restart) await pool!.query(
          "UPDATE elvanto_sync_settings SET people_import_page=1,people_import_total=NULL,people_import_created_count=0,people_import_updated_count=0,people_import_skipped_count=0,people_import_complete=FALSE,updated_at=now() WHERE department_id=$1",
          [dept],
        );
        const customFieldSnapshot = await fetchElvantoPeopleCustomFields(apiKey);
        if (!customFieldSnapshot.complete || JSON.stringify(customFieldSnapshot.fields) !== JSON.stringify(previewCustomFields)) {
          await pool!.query("UPDATE elvanto_sync_settings SET people_preview_at=NULL,people_preview_complete=FALSE WHERE department_id=$1", [dept]);
          return reply.code(409).send({ error: "Elvanto custom-field definitions changed after preview. Run a fresh complete People preview." });
        }
        const requestedPeopleFields = [...elvantoPeopleFields, ...previewCustomFields.map((field) => `custom_${field.id}`)];
        for (let pageBatch = 0; pageBatch < 5 && !complete; pageBatch += 1) {
          const payload = await elvantoRequest(apiKey, "people/getAll", { page, page_size: 1000, fields: requestedPeopleFields });
          const people = elvantoCollection(payload, "people", "person");
          const reportedTotal = Number((payload.people as JsonObject | undefined)?.total);
          if (Number.isFinite(reportedTotal) && reportedTotal >= 0) total = reportedTotal;
          if (!elvantoPageMatchesTotal(page, 1000, people.length, total)) return reply.code(502).send({ error: "Elvanto returned a People page that does not match its reported total. Import progress was not advanced." });
          const contacts = await pool!.query<{ id: string; source_system: string | null; source_id: string | null; elvanto_source_id: string | null; email: string | null }>(
            "SELECT id,source_system,source_id,elvanto_source_id,email FROM contacts WHERE department_id=$1",
            [dept],
          );
          const linkedIds = new Set(contacts.rows.filter((contact) => contact.source_system === "elvanto" && contact.source_id).map((contact) => contact.source_id!));
          const outboundLinkedIds = new Set(contacts.rows.filter((contact) => contact.source_system === null && contact.elvanto_source_id).map((contact) => contact.elvanto_source_id!));
          const emails = new Map<string, number>();
          for (const contact of contacts.rows) if (contact.email?.trim()) {
            const email = contact.email.trim().toLocaleLowerCase();
            emails.set(email, (emails.get(email) ?? 0) + 1);
          }
          const seenIds = new Set<string>();
          const records: Array<{ source_id: string; first_name: string; last_name: string; email: string | null; phone: string | null; profile: JsonObject; baseline_hash: string; remote_modified_at: string | null }> = [];
          let pageCreated = 0;
          let pageUpdated = 0;
          let pageSkipped = 0;
          for (const person of people) {
            const sourceId = idOf(person);
            const firstName = firstText(person.firstname, person.firstName, person.first_name, person.preferred_name);
            const lastName = firstText(person.lastname, person.lastName, person.last_name);
            const rawEmail = firstText(person.email);
            const email = rawEmail || null;
            const rawPhone = firstText(person.mobile, person.phone);
            const phone = rawPhone || null;
            if (!sourceId || seenIds.has(sourceId) || !firstName || !lastName || firstName.length > 80 || lastName.length > 80 || (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) || (phone && phone.length > 40)) { pageSkipped += 1; continue; }
            seenIds.add(sourceId);
            const profile = mapElvantoPeopleProfile(person, previewCustomFields);
            const syncedPerson = { sourceId, firstName, lastName, email, phone, profile, status: "member" };
            const baselineHash = elvantoPeopleSyncHash(syncedPerson);
            const remoteModifiedAt = elvantoPeopleModifiedAt(person);
            if (outboundLinkedIds.has(sourceId)) { pageSkipped += 1; continue; }
            if (linkedIds.has(sourceId)) { records.push({ source_id: sourceId, first_name: firstName, last_name: lastName, email, phone, profile, baseline_hash: baselineHash, remote_modified_at: remoteModifiedAt }); pageUpdated += 1; continue; }
            if (email && (emails.get(email.toLocaleLowerCase()) ?? 0) > 0) { pageSkipped += 1; continue; }
            if (email) emails.set(email.toLocaleLowerCase(), 1);
            records.push({ source_id: sourceId, first_name: firstName, last_name: lastName, email, phone, profile, baseline_hash: baselineHash, remote_modified_at: remoteModifiedAt });
            pageCreated += 1;
          }
          const nextPage = page + 1;
          const processedCount = created + updated + skipped + pageCreated + pageUpdated + pageSkipped;
          if (!people.length && total !== null && processedCount < total) {
            return reply.code(502).send({ error: "Elvanto returned an incomplete People page. Import progress was not advanced." });
          }
          complete = total !== null ? processedCount >= total : people.length < 1000;
          const db = await pool!.connect();
          try {
            await db.query("BEGIN");
            if (records.length) {
              await db.query(
                `INSERT INTO contacts (id,department_id,first_name,last_name,email,phone,status,source_system,source_id,elvanto_profile)
                 SELECT gen_random_uuid(),$1,incoming.first_name,incoming.last_name,incoming.email,incoming.phone,'member','elvanto',incoming.source_id,incoming.profile
                   FROM jsonb_to_recordset($2::jsonb) AS incoming(source_id text,first_name text,last_name text,email text,phone text,profile jsonb)
                 ON CONFLICT (department_id,source_system,source_id) WHERE source_system IS NOT NULL
                 DO UPDATE SET first_name=EXCLUDED.first_name,last_name=EXCLUDED.last_name,email=EXCLUDED.email,phone=EXCLUDED.phone,status='member',elvanto_profile=EXCLUDED.elvanto_profile,updated_at=now()
                 WHERE contacts.source_system='elvanto'`,
                [dept, JSON.stringify(records)],
              );
              await db.query(
                `INSERT INTO elvanto_people_sync_baselines (department_id,source_id,baseline_hash,remote_modified_at,updated_at)
                 SELECT $1,incoming.source_id,incoming.baseline_hash,incoming.remote_modified_at::timestamptz,now()
                   FROM jsonb_to_recordset($2::jsonb) AS incoming(source_id text,baseline_hash text,remote_modified_at text)
                 ON CONFLICT (department_id,source_id) DO UPDATE SET baseline_hash=EXCLUDED.baseline_hash,remote_modified_at=EXCLUDED.remote_modified_at,updated_at=now()`,
                [dept, JSON.stringify(records)],
              );
            }
            created += pageCreated; updated += pageUpdated; skipped += pageSkipped;
            page = nextPage;
            await db.query(
              `UPDATE elvanto_sync_settings SET people_import_page=$2,people_import_total=$3,people_import_created_count=$4,
                people_import_updated_count=$5,people_import_skipped_count=$6,people_import_complete=$7,
                people_import_last_completed_at=CASE WHEN $7 THEN now() ELSE people_import_last_completed_at END,
                last_sync_at=CASE WHEN $7 THEN now() ELSE last_sync_at END,last_sync_error=NULL,updated_at=now() WHERE department_id=$1`,
              [dept, page, total, created, updated, skipped, complete],
            );
            await db.query("COMMIT");
          } catch (error) { await db.query("ROLLBACK"); throw error; }
          finally { db.release(); }
          if (!people.length) break;
        }
        return { peopleImport: { page, total, created, updated, skipped, complete }, pagesProcessed: Math.min(5, complete ? Math.max(0, page - row.people_import_page) : 5) };
      } catch (error) {
        return reply.code(400).send({ error: error instanceof Error ? error.message : "People import failed." });
      } finally {
        if (reserved) await pool!.query("UPDATE elvanto_sync_settings SET people_importing=FALSE,people_import_started_at=NULL,updated_at=now() WHERE department_id=$1", [dept]).catch(() => {});
        elvantoPeopleImportRunning.delete(dept);
      }
    });
    routes.post("/api/modules/sync/elvanto/groups-export-preview", async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const row = await elvantoSettings(dept);
      if (!row) return reply.code(404).send({ error: "Connect Elvanto before previewing Groups export." });
      if (row.directions.groups !== "smart_church_to_elvanto" && row.directions.groups !== "bidirectional") return reply.code(400).send({ error: "Set Groups direction to Smart Church → Elvanto or bidirectional before previewing an export." });
      let apiKey: string;
      try { apiKey = decryptElvantoKey(row.encrypted_api_key); } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Reconnect Elvanto." }); }
      try {
        const remoteGroups: JsonObject[] = [];
        let reportedTotal: number | null = null;
        let complete = false;
        for (let page = 1; page <= 200; page += 1) {
          const payload = await elvantoRequest(apiKey, "groups/getAll", { page, page_size: 1000, fields: ["people"] });
          const batch = elvantoCollection(payload, "groups", "group");
          remoteGroups.push(...batch);
          const reported = Number((payload.groups as JsonObject | undefined)?.total);
          if (Number.isFinite(reported) && reported >= 0) reportedTotal = reported;
          if (!elvantoPageMatchesTotal(page, 1000, batch.length, reportedTotal)) return reply.code(502).send({ error: "Elvanto returned a Groups page that does not match its reported total. No export preview was saved." });
          if (reportedTotal !== null) {
            if (remoteGroups.length >= reportedTotal) { complete = true; break; }
            if (!batch.length) break;
          } else if (batch.length < 1000) { complete = true; break; }
        }
        if (!complete || remoteGroups.length > 200000) return reply.code(409).send({ error: "Could not read the complete Elvanto Groups list. No export preview was saved." });
        const localResult = await pool!.query<{ id: string; name: string; elvanto_source_id: string | null; contact_id: string | null; person_source_id: string | null; role: string | null; status: string | null }>(
          `SELECT g.id,g.name,g.elvanto_source_id,m.contact_id,COALESCE(c.elvanto_source_id,CASE WHEN c.source_system='elvanto' THEN c.source_id END) AS person_source_id,m.role,m.status
             FROM church_groups g LEFT JOIN group_members m ON m.group_id=g.id LEFT JOIN contacts c ON c.id=m.contact_id AND c.department_id=g.department_id
            WHERE g.department_id=$1 AND g.source_system IS NULL ORDER BY g.id,m.contact_id`, [dept]);
        const localGroups = new Map<string, { id: string; name: string; elvanto_source_id: string | null; members: Array<{ contact_id: string; person_source_id: string | null; role: string; status: string }> }>();
        for (const item of localResult.rows) {
          let group = localGroups.get(item.id);
          if (!group) { group = { id: item.id, name: item.name, elvanto_source_id: item.elvanto_source_id, members: [] }; localGroups.set(item.id, group); }
          if (item.contact_id) group.members.push({ contact_id: item.contact_id, person_source_id: item.person_source_id, role: item.role ?? "Member", status: item.status ?? "active" });
        }
        const remoteById = new Map(remoteGroups.map((group) => [idOf(group), group]));
        const remoteNames = new Map<string, JsonObject[]>();
        for (const group of remoteGroups) {
          const key = firstText(group.name).trim().toLocaleLowerCase();
          if (key) remoteNames.set(key, [...(remoteNames.get(key) ?? []), group]);
        }
        const operations: Array<{ kind: "group" | "member"; groupId: string; localHash: string; sourceId?: string | null; remoteHash?: string | null; action: string; name?: string; personId?: string; position?: string }> = [];
        const sample: Array<{ name: string; action: string; membersToAdd: number; missingPeople: number; remoteOnlyMembers: number }> = [];
        let createCount = 0; let updateCount = 0; let reviewCount = 0; let addMemberCount = 0; let missingPeopleCount = 0; let remoteOnlyMemberCount = 0;
        for (const group of localGroups.values()) {
          const linked = group.elvanto_source_id ? remoteById.get(group.elvanto_source_id) : undefined;
          const localHash = elvantoGroupExportHash(group, group.members);
          let action: "create" | "update" | "review_name_conflict" | "missing_remote";
          if (group.elvanto_source_id) action = linked ? "update" : "missing_remote";
          else if ((remoteNames.get(group.name.trim().toLocaleLowerCase()) ?? []).length) action = "review_name_conflict";
          else action = "create";
          if (action === "create") createCount += 1;
          else if (action === "update") updateCount += 1;
          else reviewCount += 1;
          const remoteMemberIds = new Set(linked ? elvantoGroupPeople(linked).map(idOf).filter(Boolean) : []);
          const desiredMembers = new Set<string>();
          let membersToAdd = 0; let missingPeople = 0;
          for (const member of group.members) {
            if (member.status !== "active") continue;
            if (!member.person_source_id) { missingPeople += 1; continue; }
            desiredMembers.add(member.person_source_id);
            if (action !== "create" && action !== "update") continue;
            if (remoteMemberIds.has(member.person_source_id)) continue;
            const position = /^leader$/i.test(member.role) ? "Leader" : /^assistant\s+leader$/i.test(member.role) ? "Assistant Leader" : undefined;
            operations.push({ kind: "member", groupId: group.id, localHash, action: "add", personId: member.person_source_id, ...(position ? { position } : {}) });
            remoteMemberIds.add(member.person_source_id);
            membersToAdd += 1; addMemberCount += 1;
          }
          const remoteOnly = [...remoteMemberIds].filter((personId) => !desiredMembers.has(personId)).length;
          remoteOnlyMemberCount += remoteOnly; missingPeopleCount += missingPeople;
          operations.unshift({ kind: "group", groupId: group.id, sourceId: group.elvanto_source_id, localHash, remoteHash: linked ? elvantoRemoteGroupHash(linked) : null, action, name: group.name });
          if (sample.length < 50) sample.push({ name: group.name, action, membersToAdd, missingPeople, remoteOnlyMembers: remoteOnly });
        }
        const saved = await pool!.query(
          `UPDATE elvanto_sync_settings SET groups_export_preview_at=now(),groups_export_preview_rows=$2::jsonb,groups_export_page=0,groups_export_created_count=0,groups_export_updated_count=0,groups_export_added_members_count=0,groups_export_skipped_count=0,groups_export_complete=($4=0),updated_at=now()
            WHERE department_id=$1 AND updated_at=$3 AND people_importing=FALSE AND groups_importing=FALSE AND services_importing=FALSE AND calendar_importing=FALSE AND people_flows_importing=FALSE AND (songs_importing=FALSE OR songs_import_started_at < now()-interval '15 minutes') AND (financial_importing=FALSE OR financial_import_started_at < now()-interval '15 minutes') AND (people_exporting=FALSE OR people_export_started_at < now()-interval '15 minutes') RETURNING department_id`,
          [dept, JSON.stringify(operations), row.updated_at, operations.length]);
        if (!saved.rowCount) return reply.code(409).send({ error: "Another Elvanto import is running or the connection changed. Try the preview again." });
        return { complete: true, groups: localGroups.size, total: operations.length, create: createCount, update: updateCount, addMembers: addMemberCount, review: reviewCount, missingPeople: missingPeopleCount, remoteOnlyMembers: remoteOnlyMemberCount, sample };
      } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Groups export preview failed." }); }
    });
    routes.post("/api/modules/sync/elvanto/groups-export", async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      if (elvantoGroupsImportRunning.has(dept)) return reply.code(409).send({ error: "A Groups sync is already running for this location." });
      const row = await elvantoSettings(dept);
      if (!row) return reply.code(404).send({ error: "Connect Elvanto before exporting Groups." });
      if (row.directions.groups !== "smart_church_to_elvanto" && row.directions.groups !== "bidirectional") return reply.code(400).send({ error: "Set Groups direction to Smart Church → Elvanto or bidirectional before exporting." });
      const saved = (await pool!.query<{ preview_at: Date | string | null; rows: Array<{ kind: string; groupId: string; localHash: string; sourceId?: string | null; remoteHash?: string | null; action: string; name?: string; personId?: string; position?: string }>; page: number; created: number; updated: number; added: number; skipped: number }>("SELECT groups_export_preview_at AS preview_at,groups_export_preview_rows AS rows,groups_export_page AS page,groups_export_created_count AS created,groups_export_updated_count AS updated,groups_export_added_members_count AS added,groups_export_skipped_count AS skipped FROM elvanto_sync_settings WHERE department_id=$1", [dept])).rows[0];
      const previewTime = saved?.preview_at ? new Date(saved.preview_at).getTime() : 0;
      if (!saved || !previewTime || Date.now() - previewTime > 60 * 60 * 1000 || !Array.isArray(saved.rows)) return reply.code(409).send({ error: "Run a complete Groups export preview first. Previews expire after one hour and after connection settings change." });
      let apiKey: string;
      try { apiKey = decryptElvantoKey(row.encrypted_api_key); } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Reconnect Elvanto." }); }
      elvantoGroupsImportRunning.add(dept); let reserved = false; let writeAttempted = false;
      try {
        const lock = await pool!.query("UPDATE elvanto_sync_settings SET groups_importing=TRUE,groups_import_started_at=now(),updated_at=now() WHERE department_id=$1 AND updated_at=$2 AND groups_export_preview_at > now()-interval '1 hour' AND people_importing=FALSE AND groups_importing=FALSE AND services_importing=FALSE AND calendar_importing=FALSE AND people_flows_importing=FALSE AND (songs_importing=FALSE OR songs_import_started_at < now()-interval '15 minutes') AND (financial_importing=FALSE OR financial_import_started_at < now()-interval '15 minutes') AND (people_exporting=FALSE OR people_export_started_at < now()-interval '15 minutes') RETURNING department_id", [dept, row.updated_at]);
        if (!lock.rowCount) return reply.code(409).send({ error: "The preview expired, settings changed, or another import is running. Run a new Groups export preview." });
        reserved = true;
        let index = saved.page; let created = saved.created; let updated = saved.updated; let added = saved.added; let skipped = saved.skipped; let writes = 0; let processed = 0;
        const operations = saved.rows;
        while (index < operations.length && writes < 5 && processed < 100) {
          const operation = operations[index];
          if (operation.action !== "create" && operation.action !== "update" && operation.action !== "add") { skipped += 1; index += 1; processed += 1; await pool!.query("UPDATE elvanto_sync_settings SET groups_export_page=$2,groups_export_skipped_count=$3,updated_at=now() WHERE department_id=$1", [dept, index, skipped]); continue; }
          const localRows = await pool!.query<{ id: string; name: string; elvanto_source_id: string | null; contact_id: string | null; person_source_id: string | null; role: string | null; status: string | null }>(`SELECT g.id,g.name,g.elvanto_source_id,m.contact_id,COALESCE(c.elvanto_source_id,CASE WHEN c.source_system='elvanto' THEN c.source_id END) AS person_source_id,m.role,m.status FROM church_groups g LEFT JOIN group_members m ON m.group_id=g.id LEFT JOIN contacts c ON c.id=m.contact_id AND c.department_id=g.department_id WHERE g.department_id=$1 AND g.id=$2 AND g.source_system IS NULL ORDER BY m.contact_id`, [dept, operation.groupId]);
          const group = localRows.rows[0];
          if (!group) { await pool!.query("UPDATE elvanto_sync_settings SET groups_export_preview_at=NULL,groups_export_preview_rows='[]'::jsonb,groups_export_complete=FALSE,updated_at=now() WHERE department_id=$1", [dept]); return reply.code(409).send({ error: "A local group changed after preview. Run a fresh Groups export preview." }); }
          const members = localRows.rows.filter((item) => item.contact_id).map((item) => ({ contact_id: item.contact_id!, person_source_id: item.person_source_id, role: item.role ?? "Member", status: item.status ?? "active" }));
          const localHash = elvantoGroupExportHash(group, members);
          if (localHash !== operation.localHash) { await pool!.query("UPDATE elvanto_sync_settings SET groups_export_preview_at=NULL,groups_export_preview_rows='[]'::jsonb,groups_export_complete=FALSE,updated_at=now() WHERE department_id=$1", [dept]); return reply.code(409).send({ error: "A local group or its membership changed after preview. Run a fresh Groups export preview." }); }
          let remoteGroupId = group.elvanto_source_id;
          if (operation.kind === "group") {
            if (group.elvanto_source_id !== (operation.action === "update" ? operation.sourceId : null)) { await pool!.query("UPDATE elvanto_sync_settings SET groups_export_preview_at=NULL,groups_export_preview_rows='[]'::jsonb,groups_export_complete=FALSE,updated_at=now() WHERE department_id=$1", [dept]); return reply.code(409).send({ error: "The local Elvanto group link changed after preview. Run a fresh Groups export preview." }); }
            if (operation.action === "update") {
              const remote = remoteGroupId ? await fetchElvantoGroupInfo(apiKey, remoteGroupId) : undefined;
              if (!remote || elvantoRemoteGroupHash(remote) !== operation.remoteHash) { await pool!.query("UPDATE elvanto_sync_settings SET groups_export_preview_at=NULL,groups_export_preview_rows='[]'::jsonb,groups_export_complete=FALSE,updated_at=now() WHERE department_id=$1", [dept]); return reply.code(409).send({ error: "The linked Elvanto group changed after preview. Run a fresh Groups export preview." }); }
            } else {
              const currentRemote = await fetchElvantoPagedRows(apiKey, "groups/getAll", "groups", "group");
              if (!currentRemote.complete || currentRemote.rows.some((item) => firstText(item.name).trim().toLocaleLowerCase() === group.name.trim().toLocaleLowerCase())) { await pool!.query("UPDATE elvanto_sync_settings SET groups_export_preview_at=NULL,groups_export_preview_rows='[]'::jsonb,groups_export_complete=FALSE,updated_at=now() WHERE department_id=$1", [dept]); return reply.code(409).send({ error: "A matching Elvanto group now exists or the complete list could not be checked. Run a fresh Groups export preview." }); }
            }
            writeAttempted = true;
            const result = await elvantoRequest(apiKey, operation.action === "create" ? "groups/create" : "groups/edit", { ...(operation.action === "update" ? { id: remoteGroupId } : {}), name: group.name });
            if (operation.action === "create") remoteGroupId = idOf((result.group ?? {}) as JsonObject);
            if (!remoteGroupId) throw new Error("Elvanto accepted the group request without returning a stable group ID. Run a new preview before retrying.");
            if (operation.action === "create") await pool!.query("UPDATE church_groups SET elvanto_source_id=$3,updated_at=now() WHERE department_id=$1 AND id=$2 AND source_system IS NULL", [dept, operation.groupId, remoteGroupId]);
            if (operation.action === "create") created += 1; else updated += 1;
            writes += 1;
          } else {
            if (!remoteGroupId) { await pool!.query("UPDATE elvanto_sync_settings SET groups_export_preview_at=NULL,groups_export_preview_rows='[]'::jsonb,groups_export_complete=FALSE,updated_at=now() WHERE department_id=$1", [dept]); return reply.code(409).send({ error: "The Elvanto group link is missing. Run a fresh Groups export preview." }); }
            const person = await pool!.query<{ source_id: string | null; elvanto_source_id: string | null }>("SELECT source_id,elvanto_source_id FROM contacts WHERE id=$1 AND department_id=$2", [members.find((member) => member.person_source_id === operation.personId)?.contact_id ?? "", dept]);
            const personId = person.rows[0]?.elvanto_source_id ?? person.rows[0]?.source_id;
            if (!personId || personId !== operation.personId) { skipped += 1; index += 1; processed += 1; await pool!.query("UPDATE elvanto_sync_settings SET groups_export_page=$2,groups_export_skipped_count=$3,updated_at=now() WHERE department_id=$1", [dept, index, skipped]); continue; }
            const remote = await fetchElvantoGroupInfo(apiKey, remoteGroupId);
            if (!remote) throw new Error("Could not re-read the Elvanto group before adding a member.");
            if (elvantoGroupPeople(remote).some((item) => idOf(item) === operation.personId)) { index += 1; processed += 1; await pool!.query("UPDATE elvanto_sync_settings SET groups_export_page=$2,updated_at=now() WHERE department_id=$1", [dept, index]); continue; }
            writeAttempted = true;
            await elvantoRequest(apiKey, "groups/addPerson", { id: remoteGroupId, person_id: operation.personId, ...(operation.position ? { position: operation.position } : {}) });
            added += 1; writes += 1;
          }
          writeAttempted = false; index += 1; processed += 1;
          const complete = index >= operations.length;
          await pool!.query("UPDATE elvanto_sync_settings SET groups_export_page=$2,groups_export_created_count=$3,groups_export_updated_count=$4,groups_export_added_members_count=$5,groups_export_skipped_count=$6,groups_export_complete=$7,last_sync_at=CASE WHEN $7 THEN now() ELSE last_sync_at END,last_sync_error=NULL,updated_at=now() WHERE department_id=$1", [dept, index, created, updated, added, skipped, complete]);
        }
        const complete = index >= operations.length;
        await pool!.query("UPDATE elvanto_sync_settings SET groups_export_complete=$2,updated_at=now() WHERE department_id=$1", [dept, complete]);
        return { groupsExport: { page: index, total: operations.length, created, updated, addedMembers: added, skipped, complete } };
      } catch (error) {
        if (writeAttempted) await pool!.query("UPDATE elvanto_sync_settings SET groups_export_preview_at=NULL,groups_export_preview_rows='[]'::jsonb,groups_export_complete=FALSE,updated_at=now() WHERE department_id=$1", [dept]).catch(() => {});
        await pool!.query("UPDATE elvanto_sync_settings SET last_sync_error=$2 WHERE department_id=$1", [dept, (error instanceof Error ? error.message : "Groups export failed.").slice(0, 1000)]).catch(() => {});
        return reply.code(400).send({ error: error instanceof Error ? error.message : "Groups export failed." });
      } finally {
        if (reserved) await pool!.query("UPDATE elvanto_sync_settings SET groups_importing=FALSE,groups_import_started_at=NULL,updated_at=now() WHERE department_id=$1", [dept]).catch(() => {});
        elvantoGroupsImportRunning.delete(dept);
      }
    });
    routes.post("/api/modules/sync/elvanto/groups-preview", async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const row = await elvantoSettings(dept);
      if (!row) return reply.code(404).send({ error: "Connect Elvanto before previewing groups." });
      if (row.directions.groups === "off" || row.directions.groups === "smart_church_to_elvanto") return reply.code(400).send({ error: "Set Groups direction to Elvanto → Smart Church or bidirectional before previewing an import." });
      let apiKey: string;
      try { apiKey = decryptElvantoKey(row.encrypted_api_key); }
      catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Reconnect Elvanto." }); }
      const previewLock = await pool!.query(
        `UPDATE elvanto_sync_settings SET groups_importing=FALSE,groups_import_started_at=NULL,groups_preview_at=NULL,groups_preview_complete=FALSE,groups_preview_scanned_count=0,groups_preview_total=NULL
          WHERE department_id=$1 AND people_importing=FALSE AND services_importing=FALSE AND calendar_importing=FALSE AND people_flows_importing=FALSE AND (groups_importing=FALSE OR groups_import_started_at < now()-interval '15 minutes') RETURNING department_id`,
        [dept],
      );
      if (!previewLock.rowCount) return reply.code(409).send({ error: "An Elvanto import is running. Wait for it to finish before creating a Groups preview." });
      const groups: JsonObject[] = [];
      let total: number | null = null;
      let complete = false;
      for (let page = 1; page <= 200; page += 1) {
        const payload = await elvantoRequest(apiKey, "groups/getAll", { page, page_size: 1000, fields: ["people"] });
        const batch = elvantoCollection(payload, "groups", "group");
        groups.push(...batch);
        const reported = Number((payload.groups as JsonObject | undefined)?.total);
        if (Number.isFinite(reported) && reported >= 0) total = reported;
        if (!elvantoPageMatchesTotal(page, 1000, batch.length, total)) return reply.code(502).send({ error: "Elvanto returned a Groups page that does not match its reported total. No import preview was saved." });
        if (total !== null && groups.length >= total) { complete = true; break; }
        if (total !== null && !batch.length) break;
        if (total === null && batch.length < 1000) { complete = true; break; }
      }
      const [existingGroups, linkedPeople] = await Promise.all([
        pool!.query<{ id: string; source_id: string | null; elvanto_source_id: string | null; source_system: string | null; name: string; description: string | null }>("SELECT id,source_id,elvanto_source_id,source_system,name,description FROM church_groups WHERE department_id=$1", [dept]),
        pool!.query<{ id: string; source_id: string | null; elvanto_source_id: string | null; source_system: string | null }>("SELECT id,source_id,elvanto_source_id,source_system FROM contacts WHERE department_id=$1 AND ((source_system='elvanto' AND source_id IS NOT NULL) OR (source_system IS NULL AND elvanto_source_id IS NOT NULL))", [dept]),
      ]);
      const bySourceId = new Map(existingGroups.rows.map((group) => [group.source_system === "elvanto" ? group.source_id : group.elvanto_source_id, group] as const).filter((entry): entry is [string, typeof existingGroups.rows[number]] => Boolean(entry[0])));
      const names = new Map<string, typeof existingGroups.rows>();
      for (const group of existingGroups.rows) names.set(group.name.trim().toLocaleLowerCase(), [...(names.get(group.name.trim().toLocaleLowerCase()) ?? []), group]);
      const contactIdBySource = new Map(linkedPeople.rows.map((person) => [person.source_system === "elvanto" ? person.source_id : person.elvanto_source_id, person.id] as const).filter((entry): entry is [string, string] => Boolean(entry[0])));
      const localMembershipRows = await pool!.query<{ group_id: string; contact_id: string; person_source_id: string | null; role: string }>(
        "SELECT g.id AS group_id,m.contact_id,m.role,COALESCE(c.elvanto_source_id,CASE WHEN c.source_system='elvanto' THEN c.source_id END) AS person_source_id FROM church_groups g JOIN group_members m ON m.group_id=g.id JOIN contacts c ON c.id=m.contact_id AND c.department_id=g.department_id WHERE g.department_id=$1 AND ((g.source_system='elvanto' AND g.source_id IS NOT NULL) OR (g.source_system IS NULL AND g.elvanto_source_id IS NOT NULL))",
        [dept],
      );
      const existingMembersByGroup = new Map<string, Map<string, string>>();
      for (const member of localMembershipRows.rows) existingMembersByGroup.set(member.group_id, new Map([...(existingMembersByGroup.get(member.group_id) ?? new Map<string, string>()), [member.person_source_id ?? `local:${member.contact_id}`, member.role]]));
      const groupSourceIds = [...new Set(groups.map(idOf).filter(Boolean))];
      const remoteGroupIds = new Set(groupSourceIds);
      const missingRemoteCount = complete ? [...bySourceId.keys()].filter((sourceId) => !remoteGroupIds.has(sourceId)).length : 0;
      const groupSyncStates = groupSourceIds.length ? await pool!.query<{ source_id: string; baseline: JsonObject | null }>("SELECT source_id,baseline FROM elvanto_group_sync_state WHERE department_id=$1 AND source_id=ANY($2::text[])", [dept, groupSourceIds]) : { rows: [] as Array<{ source_id: string; baseline: JsonObject | null }> };
      const groupStateBySource = new Map(groupSyncStates.rows.map((state) => [state.source_id, state]));
      const seen = new Set<string>();
      const pendingGroupStates: Array<{ sourceId: string; local: JsonObject; remote: JsonObject; requiresReview: boolean; resolution: "use_elvanto" | "keep_local" | null }> = [];
      const sample: Array<{ sourceId: string; name: string; action: "create" | "update" | "already_linked" | "review_name_conflict" | "review_local_conflict" | "local_changes_kept" | "needs_review" | "duplicate_source_id"; members: number; linkedMembers: number; membersToAdd: number; changedFields: string[]; local?: JsonObject; remote?: JsonObject }> = [];
      let createCount = 0; let updateCount = 0; let alreadyLinkedCount = 0; let conflictCount = 0; let localConflictCount = 0; let invalidCount = 0; let memberCount = 0; let linkedMemberCount = 0; let memberAddCount = 0;
      let localOnlyMemberCount = 0;
      for (const group of groups) {
        const sourceId = idOf(group);
        const name = firstText(group.name, group.title);
        const members = elvantoGroupPeople(group);
        const valid = Boolean(sourceId && name && name.length <= 120 && plainDescription(group.description).length <= 1000);
        let action: typeof sample[number]["action"];
        if (!valid) { invalidCount += 1; action = "needs_review"; }
        else if (seen.has(sourceId)) { invalidCount += 1; action = "duplicate_source_id"; }
        else if (bySourceId.has(sourceId)) { action = "already_linked"; }
        else if ((names.get(name.toLocaleLowerCase()) ?? []).length > 0) { conflictCount += 1; action = "review_name_conflict"; }
        else { createCount += 1; action = "create"; }
        if (sourceId) seen.add(sourceId);
        memberCount += members.length;
        const targetMemberRoles = new Map(members.map((person) => [idOf(person), (firstText(person.position) || "Member").slice(0, 80)] as const).filter(([personId]) => contactIdBySource.has(personId)));
        const linkedMembers = targetMemberRoles.size;
        linkedMemberCount += linkedMembers;
        const existingGroup = bySourceId.get(sourceId);
        const existingMemberRoles = existingGroup ? existingMembersByGroup.get(existingGroup.id) ?? new Map<string, string>() : new Map<string, string>();
        const membersToAdd = [...targetMemberRoles.keys()].filter((personId) => !existingMemberRoles.has(personId)).length;
        const rolesToUpdate = [...targetMemberRoles].filter(([personId, role]) => existingMemberRoles.has(personId) && existingMemberRoles.get(personId) !== role).length;
        memberAddCount += membersToAdd;
        const changedFields: string[] = [];
        if (valid && existingGroup?.source_system === "elvanto") {
          const mappedLocalMembers = Object.fromEntries([...existingMemberRoles].filter(([memberId]) => !memberId.startsWith("local:")));
          const localSnapshot = elvantoGroupSnapshot(existingGroup.name, existingGroup.description ?? "", mappedLocalMembers);
          const remoteSnapshot = elvantoGroupSnapshot(name, plainDescription(group.description), Object.fromEntries(targetMemberRoles));
          const baseline = groupStateBySource.get(sourceId)?.baseline;
          const localChanges = baseline ? elvantoGroupSnapshotChanges(baseline, localSnapshot) : (elvantoGroupSnapshotHash(localSnapshot) === elvantoGroupSnapshotHash(remoteSnapshot) ? [] : ["legacy baseline missing"]);
          const remoteChanges = baseline ? elvantoGroupSnapshotChanges(baseline, remoteSnapshot) : (localChanges.length ? ["legacy baseline missing"] : []);
          const review = localChanges.length > 0 && remoteChanges.length > 0;
          if (review) { action = "review_local_conflict"; localConflictCount += 1; }
          else if (remoteChanges.length) { action = "update"; updateCount += 1; changedFields.push(...remoteChanges); }
          else if (localChanges.length) { action = "local_changes_kept"; alreadyLinkedCount += 1; changedFields.push(...localChanges); }
          else alreadyLinkedCount += 1;
          if (!review) {
            if (membersToAdd > 0 && !changedFields.includes("members")) changedFields.push("members");
            if (rolesToUpdate > 0 && !changedFields.includes("members")) changedFields.push("member roles");
          }
          pendingGroupStates.push({ sourceId, local: localSnapshot, remote: remoteSnapshot, requiresReview: review, resolution: review ? null : remoteChanges.length ? "use_elvanto" : "keep_local" });
          if (review && sample.length < 50) sample.push({ sourceId, name, action, members: members.length, linkedMembers, membersToAdd, changedFields: [...new Set([...localChanges, ...remoteChanges])], local: localSnapshot, remote: remoteSnapshot });
        } else if (existingGroup) alreadyLinkedCount += 1;
        if (existingGroup?.source_system === "elvanto") {
          localOnlyMemberCount += [...existingMemberRoles.keys()].filter((memberId) => memberId.startsWith("local:") || !members.some((person) => idOf(person) === memberId)).length;
        }
        if (sample.length < 50 && action !== "review_local_conflict") sample.push({ sourceId, name, action, members: members.length, linkedMembers, membersToAdd, changedFields });
      }
      const savedPreview = await pool!.query(
        "UPDATE elvanto_sync_settings SET groups_preview_at=CASE WHEN $2 THEN now() ELSE NULL END,groups_preview_complete=$2,groups_preview_scanned_count=$3,groups_preview_total=$4 WHERE department_id=$1 AND updated_at=$5 AND people_importing=FALSE AND groups_importing=FALSE AND services_importing=FALSE AND calendar_importing=FALSE AND people_flows_importing=FALSE AND (songs_importing=FALSE OR songs_import_started_at < now()-interval '15 minutes') AND (financial_importing=FALSE OR financial_import_started_at < now()-interval '15 minutes') AND (people_exporting=FALSE OR people_export_started_at < now()-interval '15 minutes') RETURNING department_id,groups_preview_at",
        [dept, complete, groups.length, total, row.updated_at],
      );
      if (!savedPreview.rowCount) return reply.code(409).send({ error: "Elvanto settings changed during the preview. Save the connection again and run a new preview." });
      const previewAt = savedPreview.rows[0].groups_preview_at as string | null;
      await pool!.query("UPDATE elvanto_group_sync_state SET pending_preview_at=NULL,pending_local=NULL,pending_remote=NULL,pending_remote_hash=NULL,requires_review=FALSE,resolution=NULL,updated_at=now() WHERE department_id=$1 AND pending_preview_at IS NOT NULL", [dept]);
      if (complete && previewAt) for (const state of pendingGroupStates) await pool!.query(
        "INSERT INTO elvanto_group_sync_state(department_id,source_id,pending_preview_at,pending_local,pending_remote,pending_remote_hash,requires_review,resolution,updated_at) VALUES($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7,$8,now()) ON CONFLICT(department_id,source_id) DO UPDATE SET pending_preview_at=EXCLUDED.pending_preview_at,pending_local=EXCLUDED.pending_local,pending_remote=EXCLUDED.pending_remote,pending_remote_hash=EXCLUDED.pending_remote_hash,requires_review=EXCLUDED.requires_review,resolution=EXCLUDED.resolution,updated_at=now()",
        [dept, state.sourceId, previewAt, JSON.stringify(state.local), JSON.stringify(state.remote), elvantoGroupSnapshotHash(state.remote), state.requiresReview, state.resolution],
      );
      await recordElvantoAudit(pool!, dept, "groups", "preview", complete ? "complete" : "incomplete", { scanned: groups.length, create: createCount, update: updateCount, unchanged: alreadyLinkedCount, membersToAdd: memberAddCount, conflicts: conflictCount, localConflicts: localConflictCount, invalid: invalidCount });
      return { scannedCount: groups.length, reportedTotal: total, complete, previewAt, createCount, updateCount, alreadyLinkedCount, missingRemoteCount, memberAddCount, nameConflictCount: conflictCount, localConflictCount, invalidCount, memberCount, linkedMemberCount, unmatchedMemberCount: memberCount - linkedMemberCount, localOnlyMemberCount, sample };
    });
    routes.get<{ Querystring: { offset?: number; limit?: number } }>("/api/modules/sync/elvanto/groups-conflicts", { schema: { querystring: { type: "object", additionalProperties: false, properties: { offset: { type: "integer", minimum: 0, maximum: 200000 }, limit: { type: "integer", minimum: 1, maximum: 50 } } } } }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const settings = await elvantoSettings(dept);
      if (!settings?.groups_preview_complete || !settings.groups_preview_at || new Date(settings.groups_preview_at).getTime() < Date.now() - 60 * 60 * 1000) return reply.code(409).send({ error: "Run a complete Groups preview before reviewing conflicts." });
      const offset = request.query.offset ?? 0; const limit = request.query.limit ?? 20;
      const [rows, counts] = await Promise.all([
        pool!.query<{ source_id: string; pending_local: JsonObject; pending_remote: JsonObject; pending_remote_hash: string; resolution: "use_elvanto" | "keep_local" | null }>("SELECT source_id,pending_local,pending_remote,pending_remote_hash,resolution FROM elvanto_group_sync_state WHERE department_id=$1 AND pending_preview_at=$2 AND requires_review=TRUE AND pending_remote IS NOT NULL ORDER BY source_id OFFSET $3 LIMIT $4", [dept, settings.groups_preview_at, offset, limit]),
        pool!.query<{ total: number; unresolved: number }>("SELECT count(*)::int AS total,count(*) FILTER (WHERE resolution IS NULL)::int AS unresolved FROM elvanto_group_sync_state WHERE department_id=$1 AND pending_preview_at=$2 AND requires_review=TRUE AND pending_remote IS NOT NULL", [dept, settings.groups_preview_at]),
      ]);
      return { previewAt: settings.groups_preview_at, rows: rows.rows.map((item) => ({ sourceId: item.source_id, local: item.pending_local, remote: item.pending_remote, remoteHash: item.pending_remote_hash, resolution: item.resolution })), total: counts.rows[0]?.total ?? 0, unresolved: counts.rows[0]?.unresolved ?? 0 };
    });
    routes.put<{ Body: { sourceId: string; previewAt: string; remoteHash: string; resolution: "use_elvanto" | "keep_local" } }>("/api/modules/sync/elvanto/groups-conflicts", { schema: { body: { type: "object", additionalProperties: false, required: ["sourceId", "previewAt", "remoteHash", "resolution"], properties: { sourceId: { type: "string", minLength: 1, maxLength: 200 }, previewAt: { type: "string", format: "date-time" }, remoteHash: { type: "string", minLength: 1, maxLength: 100 }, resolution: { type: "string", enum: ["use_elvanto", "keep_local"] } } } } }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const settings = await elvantoSettings(dept);
      if (!settings?.groups_preview_complete || !settings.groups_preview_at || new Date(settings.groups_preview_at).getTime() < Date.now() - 60 * 60 * 1000 || new Date(settings.groups_preview_at).getTime() !== new Date(request.body.previewAt).getTime()) return reply.code(409).send({ error: "The Groups preview expired or changed. Run a fresh preview before saving a decision." });
      if (settings.groups_importing) return reply.code(409).send({ error: "Wait for the Groups import to finish before changing a conflict decision." });
      const updated = await pool!.query("UPDATE elvanto_group_sync_state SET resolution=$5,updated_at=now() WHERE department_id=$1 AND source_id=$2 AND pending_preview_at=$3 AND pending_remote_hash=$4 AND requires_review=TRUE AND pending_remote IS NOT NULL RETURNING source_id", [dept, request.body.sourceId, settings.groups_preview_at, request.body.remoteHash, request.body.resolution]);
      if (!updated.rowCount) return reply.code(409).send({ error: "The group conflict changed. Reload the preview and review it again." });
      await recordElvantoAudit(pool!, dept, "groups", "conflict_resolution", "saved", { useElvanto: request.body.resolution === "use_elvanto", keepLocal: request.body.resolution === "keep_local" });
      return { saved: true };
    });
    routes.post<{ Body?: { restart?: boolean } }>("/api/modules/sync/elvanto/groups-import", async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      if (elvantoGroupsImportRunning.has(dept)) return reply.code(409).send({ error: "A Groups import is already running for this location." });
      const row = await elvantoSettings(dept);
      if (!row) return reply.code(404).send({ error: "Connect Elvanto before importing groups." });
      if (row.directions.groups === "off" || row.directions.groups === "smart_church_to_elvanto") return reply.code(400).send({ error: "Set Groups direction to Elvanto → Smart Church or bidirectional before importing." });
      const previewTime = row.groups_preview_at ? new Date(row.groups_preview_at).getTime() : 0;
      if (!row.groups_preview_complete || !previewTime || Date.now() - previewTime > 60 * 60 * 1000) return reply.code(409).send({ error: "Run a complete Groups preview first. Previews expire after one hour and after connection settings change." });
      if (row.people_importing) return reply.code(409).send({ error: "Wait for the People import to finish before importing groups." });
      const unresolved = await pool!.query<{ count: number }>("SELECT count(*)::int AS count FROM elvanto_group_sync_state WHERE department_id=$1 AND pending_preview_at=$2 AND requires_review=TRUE AND resolution IS NULL", [dept, row.groups_preview_at]);
      if ((unresolved.rows[0]?.count ?? 0) > 0) return reply.code(409).send({ error: "Review every Groups conflict before importing. Choose Elvanto values or keep local values for each conflict." });
      let apiKey: string;
      try { apiKey = decryptElvantoKey(row.encrypted_api_key); }
      catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Reconnect Elvanto." }); }
      elvantoGroupsImportRunning.add(dept);
      let reserved = false;
      try {
        const reservation = await pool!.query(
          `UPDATE elvanto_sync_settings SET groups_importing=TRUE,groups_import_started_at=now(),updated_at=now()
            WHERE department_id=$1 AND updated_at=$2 AND people_importing=FALSE AND groups_preview_complete=TRUE AND groups_preview_at > now()-interval '1 hour'
              AND (groups_importing=FALSE OR groups_import_started_at < now()-interval '15 minutes') AND services_importing=FALSE AND calendar_importing=FALSE AND people_flows_importing=FALSE AND (songs_importing=FALSE OR songs_import_started_at < now()-interval '15 minutes') AND (financial_importing=FALSE OR financial_import_started_at < now()-interval '15 minutes') AND (people_exporting=FALSE OR people_export_started_at < now()-interval '15 minutes') RETURNING department_id`,
          [dept, row.updated_at],
        );
        if (!reservation.rowCount) return reply.code(409).send({ error: "The preview expired, settings changed, or another import is running. Run a fresh complete Groups preview before importing." });
        reserved = true;
        const restart = Boolean(request.body?.restart);
        let page = restart ? 1 : row.groups_import_page;
        let total = restart ? null : row.groups_import_total;
        let created = restart ? 0 : row.groups_import_created_count;
        let updated = restart ? 0 : row.groups_import_updated_count;
        let skipped = restart ? 0 : row.groups_import_skipped_count;
        let complete = restart ? false : row.groups_import_complete;
        if (restart) await pool!.query("UPDATE elvanto_sync_settings SET groups_import_page=1,groups_import_total=NULL,groups_import_created_count=0,groups_import_updated_count=0,groups_import_skipped_count=0,groups_import_complete=FALSE,updated_at=now() WHERE department_id=$1", [dept]);
        for (let pageBatch = 0; pageBatch < 5 && !complete; pageBatch += 1) {
          const payload = await elvantoRequest(apiKey, "groups/getAll", { page, page_size: 1000, fields: ["people"] });
          const groups = elvantoCollection(payload, "groups", "group");
          const reported = Number((payload.groups as JsonObject | undefined)?.total);
          if (Number.isFinite(reported) && reported >= 0) total = reported;
          if (!elvantoPageMatchesTotal(page, 1000, groups.length, total)) return reply.code(502).send({ error: "Elvanto returned a Groups page that does not match its reported total. Import progress was not advanced." });
          const contacts = await pool!.query<{ id: string; source_id: string | null; elvanto_source_id: string | null; source_system: string | null }>("SELECT id,source_id,elvanto_source_id,source_system FROM contacts WHERE department_id=$1 AND ((source_system='elvanto' AND source_id IS NOT NULL) OR (source_system IS NULL AND elvanto_source_id IS NOT NULL))", [dept]);
          const contactIdBySource = new Map(contacts.rows.map((contact) => [contact.source_system === "elvanto" ? contact.source_id : contact.elvanto_source_id, contact.id] as const).filter((entry): entry is [string, string] => Boolean(entry[0])));
          const personSourceByContact = new Map(contacts.rows.map((contact) => [contact.id, contact.source_system === "elvanto" ? contact.source_id : contact.elvanto_source_id] as const).filter((entry): entry is [string, string] => Boolean(entry[1])));
          const existing = await pool!.query<{ id: string; source_id: string | null; elvanto_source_id: string | null; source_system: string | null; name: string; description: string | null }>("SELECT id,source_id,elvanto_source_id,source_system,name,description FROM church_groups WHERE department_id=$1", [dept]);
          const groupIdBySource = new Map(existing.rows.map((group) => [group.source_system === "elvanto" ? group.source_id : group.elvanto_source_id, group.id] as const).filter((entry): entry is [string, string] => Boolean(entry[0])));
          const pageSourceIds = [...new Set(groups.map(idOf).filter(Boolean))];
          const syncStates = pageSourceIds.length ? await pool!.query<{ source_id: string; pending_preview_at: Date | string; pending_local: JsonObject; pending_remote: JsonObject; pending_remote_hash: string; requires_review: boolean; resolution: "use_elvanto" | "keep_local" | null }>("SELECT source_id,pending_preview_at,pending_local,pending_remote,pending_remote_hash,requires_review,resolution FROM elvanto_group_sync_state WHERE department_id=$1 AND source_id=ANY($2::text[])", [dept, pageSourceIds]) : { rows: [] as Array<{ source_id: string; pending_preview_at: Date | string; pending_local: JsonObject; pending_remote: JsonObject; pending_remote_hash: string; requires_review: boolean; resolution: "use_elvanto" | "keep_local" | null }> };
          const syncStateBySource = new Map(syncStates.rows.map((state) => [state.source_id, state]));
          const namesByKey = new Map<string, typeof existing.rows>();
          for (const group of existing.rows) namesByKey.set(group.name.trim().toLocaleLowerCase(), [...(namesByKey.get(group.name.trim().toLocaleLowerCase()) ?? []), group]);
          const seen = new Set<string>();
          const seenNames = new Set<string>();
          let pageCreated = 0; let pageUpdated = 0; let pageSkipped = 0;
          const db = await pool!.connect();
          try {
            await db.query("BEGIN");
            for (const group of groups) {
              const sourceId = idOf(group);
              const name = firstText(group.name, group.title);
              const description = plainDescription(group.description);
              if (!sourceId || seen.has(sourceId) || !name || name.length > 120 || description.length > 1000) { pageSkipped += 1; continue; }
              seen.add(sourceId);
              const existingId = groupIdBySource.get(sourceId);
              const nameKey = name.toLocaleLowerCase();
              const conflictingOwner = (namesByKey.get(nameKey) ?? []).some((owner) => !((owner.source_system === "elvanto" && owner.source_id === sourceId) || owner.elvanto_source_id === sourceId));
              if (conflictingOwner || seenNames.has(nameKey)) { pageSkipped += 1; continue; }
              seenNames.add(nameKey);
              const linkedGroup = existingId ? existing.rows.find((owner) => owner.id === existingId) : undefined;
              let groupId = existingId;
              let groupChanged = false;
              if (existingId) {
                if (linkedGroup?.elvanto_source_id === sourceId && linkedGroup.source_system === null) { pageSkipped += 1; continue; }
                if (!linkedGroup || linkedGroup.source_system !== "elvanto") { pageSkipped += 1; continue; }
              } else {
                const inserted = await db.query<{ id: string }>("INSERT INTO church_groups (id,department_id,name,description,source_system,source_id) VALUES (gen_random_uuid(),$1,$2,$3,'elvanto',$4) ON CONFLICT (department_id,source_system,source_id) WHERE source_system IS NOT NULL DO NOTHING RETURNING id", [dept, name, description, sourceId]);
                if (!inserted.rowCount) { pageSkipped += 1; continue; }
                groupId = inserted.rows[0].id;
                pageCreated += 1;
                namesByKey.set(nameKey, [...(namesByKey.get(nameKey) ?? []), { id: groupId, source_id: sourceId, elvanto_source_id: null, source_system: "elvanto", name, description }]);
              }
              if (!groupId) { pageSkipped += 1; continue; }
              const existingMemberships = await db.query<{ contact_id: string; role: string }>("SELECT contact_id,role FROM group_members WHERE group_id=$1", [groupId]);
              const mappedRemoteMembers = Object.fromEntries([...new Map(elvantoGroupPeople(group).flatMap((person) => {
                const personId = idOf(person); const role = (firstText(person.position) || "Member").slice(0, 80);
                return personId && contactIdBySource.has(personId) ? [[personId, role] as const] : [];
              }))]);
              const remoteSnapshot = elvantoGroupSnapshot(name, description, mappedRemoteMembers);
              const syncState = syncStateBySource.get(sourceId);
              if (existingId && linkedGroup?.source_system === "elvanto") {
                if (!syncState || new Date(syncState.pending_preview_at).getTime() !== previewTime) throw new Error("The group preview is missing a current conflict snapshot. Run a fresh complete Groups preview.");
                if (elvantoGroupSnapshotHash(remoteSnapshot) !== syncState.pending_remote_hash) throw new Error("Elvanto changed a group after conflict review. Run a fresh complete Groups preview.");
                const localMappedMembers = Object.fromEntries(existingMemberships.rows.flatMap((membership) => {
                  const personId = personSourceByContact.get(membership.contact_id);
                  return personId ? [[personId, membership.role] as const] : [];
                }));
                const localSnapshot = elvantoGroupSnapshot(linkedGroup.name, linkedGroup.description ?? "", localMappedMembers);
                if (elvantoGroupSnapshotHash(localSnapshot) !== elvantoGroupSnapshotHash(syncState.pending_local)) throw new Error("A local group changed after conflict review. Run a fresh complete Groups preview.");
                if (syncState.requires_review && !syncState.resolution) throw new Error("Review every Groups conflict before importing.");
                if (syncState.resolution === "keep_local") {
                  await db.query("UPDATE elvanto_group_sync_state SET baseline=$3::jsonb,pending_preview_at=NULL,pending_local=NULL,pending_remote=NULL,pending_remote_hash=NULL,requires_review=FALSE,resolution=NULL,updated_at=now() WHERE department_id=$1 AND source_id=$2", [dept, sourceId, JSON.stringify(remoteSnapshot)]);
                  pageSkipped += 1;
                  continue;
                }
              }
              if (existingId && (!linkedGroup || linkedGroup.name !== name || (linkedGroup.description ?? "") !== description)) {
                const changed = await db.query("UPDATE church_groups SET name=$3,description=$4,updated_at=now() WHERE id=$1 AND department_id=$2 AND source_system='elvanto' RETURNING id", [existingId, dept, name, description]);
                if (!changed.rowCount) { pageSkipped += 1; continue; }
                groupChanged = true;
              }
              const memberRolesByContact = new Map(existingMemberships.rows.map((membership) => [membership.contact_id, membership.role]));
              const memberIds = new Set<string>();
              for (const person of elvantoGroupPeople(group)) {
                const contactId = contactIdBySource.get(idOf(person));
                if (!contactId || memberIds.has(contactId)) continue;
                memberIds.add(contactId);
                const role = firstText(person.position) || "Member";
                if (existingId && memberRolesByContact.get(contactId) !== role) groupChanged = true;
                await db.query("INSERT INTO group_members (group_id,contact_id,role,status) VALUES ($1,$2,$3,'active') ON CONFLICT (group_id,contact_id) DO UPDATE SET role=EXCLUDED.role", [groupId, contactId, role.slice(0, 80)]);
                memberRolesByContact.set(contactId, role);
              }
              await db.query("INSERT INTO elvanto_group_sync_state(department_id,source_id,baseline,updated_at) VALUES($1,$2,$3::jsonb,now()) ON CONFLICT(department_id,source_id) DO UPDATE SET baseline=EXCLUDED.baseline,pending_preview_at=NULL,pending_local=NULL,pending_remote=NULL,pending_remote_hash=NULL,requires_review=FALSE,resolution=NULL,updated_at=now()", [dept, sourceId, JSON.stringify(remoteSnapshot)]);
              if (groupChanged) pageUpdated += 1;
            }
            created += pageCreated; updated += pageUpdated; skipped += pageSkipped;
            page += 1;
            complete = total !== null ? page > Math.max(1, Math.ceil(total / 1000)) : groups.length < 1000;
            await db.query("UPDATE elvanto_sync_settings SET groups_import_page=$2,groups_import_total=$3,groups_import_created_count=$4,groups_import_updated_count=$5,groups_import_skipped_count=$6,groups_import_complete=$7,last_sync_at=CASE WHEN $7 THEN now() ELSE last_sync_at END,last_sync_error=NULL,updated_at=now() WHERE department_id=$1", [dept, page, total, created, updated, skipped, complete]);
            await db.query("COMMIT");
          } catch (error) { await db.query("ROLLBACK"); throw error; }
          finally { db.release(); }
          if (!groups.length) break;
        }
        return { groupsImport: { page, total, created, updated, skipped, complete } };
      } catch (error) {
        return reply.code(400).send({ error: error instanceof Error ? error.message : "Groups import failed." });
      } finally {
        if (reserved) await pool!.query("UPDATE elvanto_sync_settings SET groups_importing=FALSE,groups_import_started_at=NULL,updated_at=now() WHERE department_id=$1", [dept]).catch(() => {});
        elvantoGroupsImportRunning.delete(dept);
      }
    });
    routes.post("/api/modules/sync/elvanto/services-preview", async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const row = await elvantoSettings(dept);
      if (!row) return reply.code(404).send({ error: "Connect Elvanto before previewing services." });
      if (row.directions.services === "off" || row.directions.services === "smart_church_to_elvanto") return reply.code(400).send({ error: "Set Services direction to Elvanto → Smart Church or bidirectional before previewing an import." });
      let apiKey: string;
      try { apiKey = decryptElvantoKey(row.encrypted_api_key); } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Reconnect Elvanto." }); }
      const lock = await pool!.query(
        `UPDATE elvanto_sync_settings SET services_importing=FALSE,services_import_started_at=NULL,services_preview_at=NULL,services_preview_complete=FALSE,services_preview_scanned_count=0,services_preview_total=NULL
         WHERE department_id=$1 AND people_importing=FALSE AND groups_importing=FALSE AND calendar_importing=FALSE AND people_flows_importing=FALSE AND (services_importing=FALSE OR services_import_started_at < now()-interval '15 minutes') RETURNING department_id`, [dept],
      );
      if (!lock.rowCount) return reply.code(409).send({ error: "An Elvanto import is running. Wait for it to finish before creating a Services preview." });
      const services: JsonObject[] = [];
      let total: number | null = null; let complete = false;
      for (let page = 1; page <= 200; page += 1) {
        const payload = await elvantoRequest(apiKey, "services/getAll", { page, page_size: 1000, all: "yes", fields: ["series_name", "service_times", "plans", "volunteers", "songs", "notes"] });
        const batch = elvantoCollection(payload, "services", "service"); services.push(...batch);
        const reported = Number((payload.services as JsonObject | undefined)?.total);
        if (Number.isFinite(reported) && reported >= 0) total = reported;
        if (!elvantoPageMatchesTotal(page, 1000, batch.length, total)) return reply.code(502).send({ error: "Elvanto returned a Services page that does not match its reported total. No preview was saved." });
        if (total !== null && services.length >= total) { complete = true; break; }
        if (total !== null && !batch.length) break;
        if (total === null && batch.length < 1000) { complete = true; break; }
      }
      const [local, contacts] = await Promise.all([
        pool!.query<{ source_id: string | null; source_system: string | null; title: string; event_date: string; is_all_day: boolean; start_time: string | null; end_time: string | null; location: string | null; description: string | null; room: string | null; positions: JsonObject[]; time_plan: JsonObject[] }>("SELECT source_id,source_system,title,event_date::text,is_all_day,start_time::text,end_time::text,location,description,room,positions,time_plan FROM service_events WHERE department_id=$1", [dept]),
        pool!.query<{ source_id: string; id: string }>("SELECT source_id,id FROM contacts WHERE department_id=$1 AND source_system='elvanto' AND source_id IS NOT NULL", [dept]),
      ]);
      const events = services.flatMap((service) => mapElvantoServices(service, new Map(contacts.rows.map((person) => [person.source_id, person.id]))));
      const bySource = new Map(local.rows.filter((event) => event.source_system === "elvanto" && event.source_id).map((event) => [event.source_id!, event]));
      const sourceIds = [...new Set(events.map((event) => event.sourceId).filter(Boolean))];
      const remoteServiceSourceIds = new Set(services.flatMap((service) => {
        const serviceId = idOf(service);
        if (!serviceId) return [];
        const times = elvantoServiceTimes(service);
        const occurrences: JsonObject[] = times.length ? times : [{ id: "default" }];
        return occurrences.map((time) => `${serviceId}:${String(time.id ?? time.time_id ?? "default")}`);
      }));
      const linkedServiceSourceIds = new Set(local.rows.filter((event) => event.source_system === "elvanto" && event.source_id && !event.source_id.startsWith("calendar:")).map((event) => event.source_id!));
      const missingRemoteCount = complete ? [...linkedServiceSourceIds].filter((sourceId) => !remoteServiceSourceIds.has(sourceId)).length : 0;
      const stateRows = sourceIds.length ? await pool!.query<{ source_id: string; baseline: JsonObject | null }>("SELECT source_id,baseline FROM elvanto_event_sync_state WHERE department_id=$1 AND area='services' AND source_id=ANY($2::text[])", [dept, sourceIds]) : { rows: [] as Array<{ source_id: string; baseline: JsonObject | null }> };
      const stateBySource = new Map(stateRows.rows.map((state) => [state.source_id, state]));
      const byTitleDate = new Set(local.rows.map((event) => `${event.event_date}|${event.title.trim().toLocaleLowerCase()}`));
      const seen = new Set<string>(); const sample: Array<{ sourceId: string; title: string; date: string; action: string; changedFields: string[]; local?: ReturnType<typeof elvantoServiceLocalSnapshot>; remote?: ReturnType<typeof elvantoServiceSnapshot> }> = [];
      const localConflicts: Array<{ sourceId: string; local: ReturnType<typeof elvantoServiceLocalSnapshot>; remote: ReturnType<typeof elvantoServiceSnapshot> }> = [];
      const seedBaselines: Array<{ sourceId: string; snapshot: ReturnType<typeof elvantoServiceSnapshot> }> = [];
      let createCount = 0; let updateCount = 0; let alreadyLinkedCount = 0; let conflictCount = 0; let localConflictCount = 0; let invalidCount = 0;
      let assignmentCreateCount = 0; let assignmentChangeCount = 0; let missingPeopleLinkCount = 0;
      for (const event of events) {
        let action: string;
        if (!event.sourceId || !event.title || !/^\d{4}-\d{2}-\d{2}$/.test(event.date) || !/^\d{2}:\d{2}$/.test(event.start)) { invalidCount += 1; action = "needs_review"; }
        else if (seen.has(event.sourceId)) { invalidCount += 1; action = "duplicate_source_id"; }
        else if (bySource.has(event.sourceId)) { action = "already_linked"; }
        else if (byTitleDate.has(`${event.date}|${event.title.trim().toLocaleLowerCase()}`)) { conflictCount += 1; action = "review_event_conflict"; }
        else { createCount += 1; action = "create"; }
        seen.add(event.sourceId);
        const linked = bySource.get(event.sourceId);
        const incomingPositions = Array.isArray(event.positions) ? event.positions as JsonObject[] : [];
        missingPeopleLinkCount += incomingPositions.filter((position) => !position.contactId && String(position.name ?? "").includes(" — ")).length;
        const positionDelta = elvantoPositionDelta(incomingPositions, linked?.positions);
        assignmentCreateCount += positionDelta.created;
        assignmentChangeCount += positionDelta.changed;
        let changedFields = action === "already_linked" && linked?.source_system === "elvanto" ? elvantoServiceChanges(event, linked) : [];
        let localVersion: ReturnType<typeof elvantoServiceLocalSnapshot> | undefined;
        let remoteVersion: ReturnType<typeof elvantoServiceSnapshot> | undefined;
        if (action === "already_linked" && linked?.source_system === "elvanto") {
          remoteVersion = elvantoServiceSnapshot(event);
          localVersion = elvantoServiceLocalSnapshot(linked);
          const baseline = stateBySource.get(event.sourceId)?.baseline;
          if (!baseline) {
            if (!changedFields.length) seedBaselines.push({ sourceId: event.sourceId, snapshot: remoteVersion });
            else { action = "review_baseline_missing"; localConflictCount += 1; localConflicts.push({ sourceId: event.sourceId, local: localVersion, remote: remoteVersion }); }
          } else {
            const localChanges = elvantoServiceSnapshotChanges(baseline as ReturnType<typeof elvantoServiceSnapshot>, linked);
            const remoteChanges = elvantoServiceSnapshotChanges(remoteVersion, elvantoServiceSnapshotAsLinked(baseline));
            changedFields = remoteChanges;
            if (localChanges.length && remoteChanges.length) {
              action = "review_local_conflict"; localConflictCount += 1; localConflicts.push({ sourceId: event.sourceId, local: localVersion, remote: remoteVersion });
            } else if (remoteChanges.length) { action = "update"; updateCount += 1; }
            else if (localChanges.length) { action = "local_changes_kept"; alreadyLinkedCount += 1; }
            else alreadyLinkedCount += 1;
          }
        }
        if (sample.length < 50) sample.push({ sourceId: event.sourceId, title: event.title, date: event.date, action, changedFields, ...(localVersion ? { local: localVersion } : {}), ...(remoteVersion ? { remote: remoteVersion } : {}) });
      }
      const saved = await pool!.query<{ department_id: string; services_preview_at: Date | string | null }>("UPDATE elvanto_sync_settings SET services_preview_at=CASE WHEN $2 THEN now() ELSE NULL END,services_preview_complete=$2,services_preview_scanned_count=$3,services_preview_total=$4 WHERE department_id=$1 AND updated_at=$5 AND people_importing=FALSE AND groups_importing=FALSE AND services_importing=FALSE AND calendar_importing=FALSE AND people_flows_importing=FALSE AND (songs_importing=FALSE OR songs_import_started_at < now()-interval '15 minutes') AND (financial_importing=FALSE OR financial_import_started_at < now()-interval '15 minutes') AND (people_exporting=FALSE OR people_export_started_at < now()-interval '15 minutes') RETURNING department_id,services_preview_at", [dept, complete, events.length, total, row.updated_at]);
      if (!saved.rowCount) return reply.code(409).send({ error: "Elvanto settings changed during the preview. Save the connection again and run a new preview." });
      const previewAt = saved.rows[0]?.services_preview_at;
      if (previewAt) {
        await pool!.query("DELETE FROM elvanto_event_sync_state WHERE department_id=$1 AND area='services' AND pending_remote IS NOT NULL", [dept]);
        for (const baseline of seedBaselines) await pool!.query("INSERT INTO elvanto_event_sync_state(department_id,area,source_id,baseline,updated_at) VALUES($1,'services',$2,$3::jsonb,now()) ON CONFLICT(department_id,area,source_id) DO UPDATE SET baseline=COALESCE(elvanto_event_sync_state.baseline,EXCLUDED.baseline),updated_at=now()", [dept, baseline.sourceId, JSON.stringify(baseline.snapshot)]);
        for (const conflict of localConflicts) await pool!.query("INSERT INTO elvanto_event_sync_state(department_id,area,source_id,pending_preview_at,pending_local,pending_remote,pending_remote_hash,resolution,updated_at) VALUES($1,'services',$2,$3,$4::jsonb,$5::jsonb,$6,NULL,now()) ON CONFLICT(department_id,area,source_id) DO UPDATE SET pending_preview_at=EXCLUDED.pending_preview_at,pending_local=EXCLUDED.pending_local,pending_remote=EXCLUDED.pending_remote,pending_remote_hash=EXCLUDED.pending_remote_hash,resolution=NULL,updated_at=now()", [dept, conflict.sourceId, previewAt, JSON.stringify(conflict.local), JSON.stringify(conflict.remote), elvantoServiceSnapshotHash(conflict.remote)]);
      }
      await recordElvantoAudit(pool!, dept, "services", "preview", complete ? "complete" : "incomplete", { scanned: events.length, create: createCount, update: updateCount, unchanged: alreadyLinkedCount, missingRemote: missingRemoteCount, conflicts: conflictCount + localConflictCount, invalid: invalidCount, assignmentCreate: assignmentCreateCount, assignmentChange: assignmentChangeCount, missingPeopleLinks: missingPeopleLinkCount });
      return { scannedCount: events.length, reportedTotal: total, complete, createCount, updateCount, alreadyLinkedCount, missingRemoteCount, conflictCount, localConflictCount, invalidCount, assignmentCreateCount, assignmentChangeCount, missingPeopleLinkCount, previewAt: previewAt ? new Date(previewAt).toISOString() : null, sample };
    });
    routes.get<{ Querystring: { offset?: number; limit?: number } }>("/api/modules/sync/elvanto/services-conflicts", { schema: { querystring: { type: "object", additionalProperties: false, properties: { offset: { type: "integer", minimum: 0, maximum: 200000 }, limit: { type: "integer", minimum: 1, maximum: 50 } } } } }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const settings = await elvantoSettings(dept);
      if (!settings?.services_preview_at || !settings.services_preview_complete || Date.now() - new Date(settings.services_preview_at).getTime() > 60 * 60 * 1000) return reply.code(409).send({ error: "Run a fresh complete Services preview before reviewing conflicts." });
      const offset = request.query.offset ?? 0; const limit = request.query.limit ?? 20;
      const [rows, count] = await Promise.all([
        pool!.query<{ source_id: string; pending_local: JsonObject; pending_remote: JsonObject; pending_remote_hash: string; resolution: "use_elvanto" | "keep_local" | null }>("SELECT source_id,pending_local,pending_remote,pending_remote_hash,resolution FROM elvanto_event_sync_state WHERE department_id=$1 AND area='services' AND pending_preview_at=$2 AND pending_remote IS NOT NULL ORDER BY source_id OFFSET $3 LIMIT $4", [dept, settings.services_preview_at, offset, limit]),
        pool!.query<{ total: number; unresolved: number }>("SELECT count(*)::int AS total,count(*) FILTER (WHERE resolution IS NULL)::int AS unresolved FROM elvanto_event_sync_state WHERE department_id=$1 AND area='services' AND pending_preview_at=$2 AND pending_remote IS NOT NULL", [dept, settings.services_preview_at]),
      ]);
      return { rows: rows.rows.map((row) => ({ sourceId: row.source_id, local: row.pending_local, remote: row.pending_remote, remoteHash: row.pending_remote_hash, resolution: row.resolution })), total: count.rows[0]?.total ?? 0, unresolved: count.rows[0]?.unresolved ?? 0, offset, limit };
    });
    routes.put<{ Body: { sourceId: string; previewAt: string; remoteHash: string; resolution: "use_elvanto" | "keep_local" } }>("/api/modules/sync/elvanto/services-conflicts", { schema: { body: { type: "object", additionalProperties: false, required: ["sourceId", "previewAt", "remoteHash", "resolution"], properties: { sourceId: { type: "string", minLength: 1, maxLength: 200 }, previewAt: { type: "string", format: "date-time" }, remoteHash: { type: "string", minLength: 1, maxLength: 10000 }, resolution: { type: "string", enum: ["use_elvanto", "keep_local"] } } } } }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const settings = await elvantoSettings(dept);
      if (!settings?.services_preview_at || !settings.services_preview_complete || new Date(settings.services_preview_at).toISOString() !== new Date(request.body.previewAt).toISOString() || Date.now() - new Date(settings.services_preview_at).getTime() > 60 * 60 * 1000 || settings.services_importing) return reply.code(409).send({ error: "The Services preview expired, changed, or an import is running. Run a fresh preview before resolving conflicts." });
      const updated = await pool!.query("UPDATE elvanto_event_sync_state SET resolution=$5,updated_at=now() WHERE department_id=$1 AND area='services' AND source_id=$2 AND pending_preview_at=$3 AND pending_remote_hash=$4 AND pending_remote IS NOT NULL RETURNING source_id", [dept, request.body.sourceId, settings.services_preview_at, request.body.remoteHash, request.body.resolution]);
      if (!updated.rowCount) return reply.code(409).send({ error: "This service conflict changed after preview. Run a fresh preview and review it again." });
      await recordElvantoAudit(pool!, dept, "services", "preview", "conflict", { sourceId: request.body.sourceId, resolution: request.body.resolution });
      return { sourceId: request.body.sourceId, resolution: request.body.resolution };
    });
    routes.post<{ Body?: { restart?: boolean } }>("/api/modules/sync/elvanto/services-import", async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      if (elvantoServicesImportRunning.has(dept)) return reply.code(409).send({ error: "A Services import is already running for this location." });
      const row = await elvantoSettings(dept);
      if (!row) return reply.code(404).send({ error: "Connect Elvanto before importing services." });
      if (row.directions.services === "off" || row.directions.services === "smart_church_to_elvanto") return reply.code(400).send({ error: "Set Services direction to Elvanto → Smart Church or bidirectional before importing." });
      const previewTime = row.services_preview_at ? new Date(row.services_preview_at).getTime() : 0;
      if (!row.services_preview_complete || !previewTime || Date.now() - previewTime > 60 * 60 * 1000) return reply.code(409).send({ error: "Run a complete Services preview first. Previews expire after one hour and after connection settings change." });
      const unresolvedConflicts = await pool!.query<{ count: number }>("SELECT count(*)::int AS count FROM elvanto_event_sync_state WHERE department_id=$1 AND area='services' AND pending_preview_at=$2 AND pending_remote IS NOT NULL AND resolution IS NULL", [dept, row.services_preview_at]);
      if ((unresolvedConflicts.rows[0]?.count ?? 0) > 0) return reply.code(409).send({ error: "Review every local Services conflict and choose whether to keep local values or use Elvanto values before importing." });
      let apiKey: string;
      try { apiKey = decryptElvantoKey(row.encrypted_api_key); } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Reconnect Elvanto." }); }
      elvantoServicesImportRunning.add(dept); let reserved = false;
      try {
        const reservation = await pool!.query(`UPDATE elvanto_sync_settings SET services_importing=TRUE,services_import_started_at=now(),updated_at=now()
          WHERE department_id=$1 AND updated_at=$2 AND people_importing=FALSE AND groups_importing=FALSE AND calendar_importing=FALSE AND people_flows_importing=FALSE AND services_preview_complete=TRUE AND services_preview_at > now()-interval '1 hour'
            AND (services_importing=FALSE OR services_import_started_at < now()-interval '15 minutes') RETURNING department_id`, [dept, row.updated_at]);
        if (!reservation.rowCount) return reply.code(409).send({ error: "The preview expired, settings changed, or another import is running. Run a fresh complete Services preview before importing." });
        reserved = true;
        const restart = Boolean(request.body?.restart);
        let page = restart ? 1 : row.services_import_page;
        let total = restart ? null : row.services_import_total;
        let created = restart ? 0 : row.services_import_created_count;
        let updated = restart ? 0 : row.services_import_updated_count;
        let skipped = restart ? 0 : row.services_import_skipped_count;
        let complete = restart ? false : row.services_import_complete;
        if (restart) await pool!.query("UPDATE elvanto_sync_settings SET services_import_page=1,services_import_total=NULL,services_import_created_count=0,services_import_updated_count=0,services_import_skipped_count=0,services_import_complete=FALSE,updated_at=now() WHERE department_id=$1", [dept]);
        for (let batchIndex = 0; batchIndex < 5 && !complete; batchIndex += 1) {
          const payload = await elvantoRequest(apiKey, "services/getAll", { page, page_size: 1000, all: "yes", fields: ["series_name", "service_times", "plans", "volunteers", "songs", "notes"] });
          const services = elvantoCollection(payload, "services", "service");
          const reported = Number((payload.services as JsonObject | undefined)?.total); if (Number.isFinite(reported) && reported >= 0) total = reported;
          if (!elvantoPageMatchesTotal(page, 1000, services.length, total)) return reply.code(502).send({ error: "Elvanto returned a Services page that does not match its reported total. Import progress was not advanced." });
          const [contacts, existing] = await Promise.all([
            pool!.query<{ id: string; source_id: string }>("SELECT id,source_id FROM contacts WHERE department_id=$1 AND source_system='elvanto' AND source_id IS NOT NULL", [dept]),
            pool!.query<{ id: string; source_id: string | null; source_system: string | null; title: string; event_date: string; is_all_day: boolean; start_time: string | null; end_time: string | null; location: string | null; description: string | null; room: string | null; positions: JsonObject[]; time_plan: JsonObject[] }>("SELECT id,source_id,source_system,title,event_date::text,is_all_day,start_time::text,end_time::text,location,description,room,positions,time_plan FROM service_events WHERE department_id=$1", [dept]),
          ]);
          const contactBySource = new Map(contacts.rows.map((contact) => [contact.source_id, contact.id]));
          const eventBySource = new Map(existing.rows.filter((event) => event.source_system === "elvanto" && event.source_id).map((event) => [event.source_id!, event]));
          const ownedTitleDates = new Set(existing.rows.filter((event) => event.source_system !== "elvanto").map((event) => `${event.event_date}|${event.title.trim().toLocaleLowerCase()}`));
          const eventRows = services.flatMap((service) => mapElvantoServices(service, contactBySource));
          const sourceIds = [...new Set(eventRows.map((event) => event.sourceId).filter(Boolean))];
          const syncStates = sourceIds.length ? await pool!.query<{ source_id: string; baseline: JsonObject | null; pending_preview_at: Date | string | null; pending_local: JsonObject | null; pending_remote: JsonObject | null; pending_remote_hash: string | null; resolution: "use_elvanto" | "keep_local" | null }>("SELECT source_id,baseline,pending_preview_at,pending_local,pending_remote,pending_remote_hash,resolution FROM elvanto_event_sync_state WHERE department_id=$1 AND area='services' AND source_id=ANY($2::text[])", [dept, sourceIds]) : { rows: [] as Array<{ source_id: string; baseline: JsonObject | null; pending_preview_at: Date | string | null; pending_local: JsonObject | null; pending_remote: JsonObject | null; pending_remote_hash: string | null; resolution: "use_elvanto" | "keep_local" | null }> };
          const stateBySource = new Map(syncStates.rows.map((state) => [state.source_id, state]));
          const seen = new Set<string>(); let pageCreated = 0; let pageUpdated = 0; let pageSkipped = 0;
          const db = await pool!.connect();
          try {
            await db.query("BEGIN");
            for (const event of eventRows) {
              if (!event.sourceId || seen.has(event.sourceId) || !event.title || !/^\d{4}-\d{2}-\d{2}$/.test(event.date) || !/^\d{2}:\d{2}$/.test(event.start)) { pageSkipped += 1; continue; }
              seen.add(event.sourceId);
              const linked = eventBySource.get(event.sourceId);
              if (!linked && ownedTitleDates.has(`${event.date}|${event.title.trim().toLocaleLowerCase()}`)) { pageSkipped += 1; continue; }
              const values = [dept, event.title, event.date, event.isAllDay ?? false, event.start, event.end, event.location, event.description, event.room, JSON.stringify(event.positions), JSON.stringify(event.timePlan), event.sourceId];
              const remoteSnapshot = elvantoServiceSnapshot(event);
              const state = stateBySource.get(event.sourceId);
              if (linked) {
                if (state?.pending_remote && state.pending_preview_at && new Date(state.pending_preview_at).toISOString() === new Date(row.services_preview_at!).toISOString()) {
                  if (elvantoServiceSnapshotHash(remoteSnapshot) !== state.pending_remote_hash) throw new Error("Elvanto changed a service after conflict review. Run a fresh complete Services preview.");
                  if (!state.pending_local || elvantoServiceSnapshotHash(state.pending_local as ReturnType<typeof elvantoServiceSnapshot>) !== elvantoServiceSnapshotHash(elvantoServiceLocalSnapshot(linked))) throw new Error("A local service changed after conflict review. Run a fresh complete Services preview.");
                  if (!state.resolution) throw new Error("Review every local Services conflict before importing.");
                  if (state.resolution === "keep_local") {
                    await db.query("UPDATE elvanto_event_sync_state SET baseline=$4::jsonb,pending_preview_at=NULL,pending_local=NULL,pending_remote=NULL,pending_remote_hash=NULL,resolution=NULL,updated_at=now() WHERE department_id=$1 AND area='services' AND source_id=$2 AND pending_remote_hash=$3", [dept, event.sourceId, state.pending_remote_hash, JSON.stringify(remoteSnapshot)]);
                    pageSkipped += 1;
                    continue;
                  }
                } else {
                  const localChanges = state?.baseline ? elvantoServiceSnapshotChanges(state.baseline as ReturnType<typeof elvantoServiceSnapshot>, linked) : elvantoServiceChanges(event, linked);
                  const remoteChanges = state?.baseline ? elvantoServiceSnapshotChanges(remoteSnapshot, elvantoServiceSnapshotAsLinked(state.baseline)) : elvantoServiceChanges(event, linked);
                  if (localChanges.length && remoteChanges.length) throw new Error("A local service changed after preview. Run a fresh Services preview and review the conflict before importing.");
                  if (!remoteChanges.length) {
                    if (!state?.baseline && !localChanges.length) await db.query("INSERT INTO elvanto_event_sync_state(department_id,area,source_id,baseline,updated_at) VALUES($1,'services',$2,$3::jsonb,now()) ON CONFLICT(department_id,area,source_id) DO UPDATE SET baseline=COALESCE(elvanto_event_sync_state.baseline,EXCLUDED.baseline),updated_at=now()", [dept, event.sourceId, JSON.stringify(remoteSnapshot)]);
                    pageSkipped += 1;
                    continue;
                  }
                }
                const positions = mergeElvantoPositionResponses(event.positions, linked.positions);
                const changed = await db.query("UPDATE service_events SET title=$3,kind='service',event_date=$4,is_all_day=$5,start_time=$6,end_time=$7,location=$8,description=$9,room=$10,positions=$11::jsonb,time_plan=$12::jsonb,source_system='elvanto',source_id=$13,updated_at=now() WHERE id=$1 AND department_id=$2 AND source_system='elvanto' RETURNING id", [linked.id, ...values.slice(0, 9), JSON.stringify(positions), values[10], values[11]]);
                if (!changed.rowCount) { pageSkipped += 1; continue; } pageUpdated += 1;
                await db.query("INSERT INTO elvanto_event_sync_state(department_id,area,source_id,baseline,updated_at) VALUES($1,'services',$2,$3::jsonb,now()) ON CONFLICT(department_id,area,source_id) DO UPDATE SET baseline=EXCLUDED.baseline,pending_preview_at=NULL,pending_local=NULL,pending_remote=NULL,pending_remote_hash=NULL,resolution=NULL,updated_at=now()", [dept, event.sourceId, JSON.stringify(remoteSnapshot)]);
              } else {
                const inserted = await db.query("INSERT INTO service_events (id,department_id,title,kind,event_date,is_all_day,start_time,end_time,location,description,room,positions,time_plan,source_system,source_id) VALUES (gen_random_uuid(),$1,$2,'service',$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,'elvanto',$12) ON CONFLICT (department_id,source_system,source_id) WHERE source_system IS NOT NULL DO NOTHING RETURNING id", values);
                if (!inserted.rowCount) { pageSkipped += 1; continue; } pageCreated += 1;
                await db.query("INSERT INTO elvanto_event_sync_state(department_id,area,source_id,baseline,updated_at) VALUES($1,'services',$2,$3::jsonb,now()) ON CONFLICT(department_id,area,source_id) DO UPDATE SET baseline=EXCLUDED.baseline,updated_at=now()", [dept, event.sourceId, JSON.stringify(remoteSnapshot)]);
              }
            }
            created += pageCreated; updated += pageUpdated; skipped += pageSkipped; page += 1;
            complete = total !== null ? page > Math.max(1, Math.ceil(total / 1000)) : services.length < 1000;
            await db.query("UPDATE elvanto_sync_settings SET services_import_page=$2,services_import_total=$3,services_import_created_count=$4,services_import_updated_count=$5,services_import_skipped_count=$6,services_import_complete=$7,last_sync_at=CASE WHEN $7 THEN now() ELSE last_sync_at END,last_sync_error=NULL,updated_at=now() WHERE department_id=$1", [dept, page, total, created, updated, skipped, complete]);
            await db.query("INSERT INTO elvanto_sync_audit (department_id,area,action,outcome,details) VALUES ($1,'services','import','success',$2::jsonb)", [dept, JSON.stringify({ page: page - 1, nextPage: page, created: pageCreated, updated: pageUpdated, skipped: pageSkipped, complete })]);
            await db.query("COMMIT");
          } catch (error) { await db.query("ROLLBACK"); throw error; } finally { db.release(); }
          if (!services.length) break;
        }
        return { servicesImport: { page, total, created, updated, skipped, complete } };
      } catch (error) {
        await recordElvantoAudit(pool!, dept, "services", "import", "failed", { message: "import_failed" }).catch(() => {});
        return reply.code(400).send({ error: error instanceof Error ? error.message : "Services import failed." });
      }
      finally {
        if (reserved) await pool!.query("UPDATE elvanto_sync_settings SET services_importing=FALSE,services_import_started_at=NULL,updated_at=now() WHERE department_id=$1", [dept]).catch(() => {});
        elvantoServicesImportRunning.delete(dept);
      }
    });
    routes.get<{ Querystring: { offset?: number; limit?: number } }>("/api/modules/sync/elvanto/songs", { schema: { querystring: { type: "object", additionalProperties: false, properties: { offset: { type: "integer", minimum: 0, maximum: 200000 }, limit: { type: "integer", minimum: 1, maximum: 500 } } } } }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const offset = request.query.offset ?? 0;
      const limit = request.query.limit ?? 100;
      const [items, total] = await Promise.all([
        pool!.query<{ source_id: string; title: string; arrangements: JsonObject[]; imported_at: Date | string }>("SELECT source_id,title,arrangements,imported_at FROM elvanto_songs_import WHERE department_id=$1 ORDER BY title,source_id OFFSET $2 LIMIT $3", [dept, offset, limit]),
        pool!.query<{ count: number }>("SELECT count(*)::int AS count FROM elvanto_songs_import WHERE department_id=$1", [dept]),
      ]);
      return { songs: items.rows.map((song) => ({ sourceId: song.source_id, title: song.title, arrangements: Array.isArray(song.arrangements) ? song.arrangements.length : 0, importedAt: song.imported_at })), offset, total: total.rows[0]?.count ?? 0 };
    });
    routes.get<{ Params: { sourceId: string } }>("/api/modules/sync/elvanto/songs/:sourceId", { schema: { params: { type: "object", additionalProperties: false, required: ["sourceId"], properties: { sourceId: { type: "string", minLength: 1, maxLength: 100 } } } } }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const result = await pool!.query<{ source_id: string; title: string; song: JsonObject; arrangements: JsonObject[]; imported_at: Date | string }>("SELECT source_id,title,song,arrangements,imported_at FROM elvanto_songs_import WHERE department_id=$1 AND source_id=$2", [dept, request.params.sourceId]);
      const song = result.rows[0];
      if (!song) return reply.code(404).send({ error: "Imported Elvanto song was not found." });
      return { sourceId: song.source_id, title: song.title, song: song.song, arrangements: song.arrangements, importedAt: song.imported_at };
    });
    routes.post("/api/modules/sync/elvanto/songs-export-preview", async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const settings = await elvantoSettings(dept);
      if (!settings) return reply.code(404).send({ error: "Connect Elvanto before previewing a song export." });
      if (settings.directions.songs !== "smart_church_to_elvanto" && settings.directions.songs !== "bidirectional") return reply.code(400).send({ error: "Set Songs direction to Smart Church → Elvanto or bidirectional before previewing an export." });
      let apiKey: string;
      try { apiKey = decryptElvantoKey(settings.encrypted_api_key); } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Reconnect Elvanto." }); }
      try {
        const remote = await fetchElvantoPagedRows(apiKey, "songs/getAll", "songs", "song", { files: false });
        if (!remote.complete || remote.rows.length > 200000) return reply.code(409).send({ error: "Could not read the complete Elvanto Songs list. No export preview was saved." });
        const local = await elvantoLocalSongsForExport(pool!, dept);
        if (local.length > 200000) return reply.code(409).send({ error: "This location has more than 200,000 songs. Narrow the export scope before retrying." });
        const links = await pool!.query<{ song_id: string; source_id: string; local_hash: string; remote_hash: string }>("SELECT song_id,source_id,local_hash,remote_hash FROM elvanto_song_links WHERE department_id=$1", [dept]);
        const linkBySong = new Map(links.rows.map((link) => [link.song_id, link]));
        const remoteById = new Map(remote.rows.map((song) => [idOf(song), song]));
        const remoteByTitle = new Map<string, JsonObject[]>();
        for (const song of remote.rows) {
          const title = firstText(song.title).trim().toLocaleLowerCase();
          if (title) remoteByTitle.set(title, [...(remoteByTitle.get(title) ?? []), song]);
        }
        const rows: Array<{ songId: string; sourceId: string | null; localHash: string; remoteHash: string | null; action: string; title: string; arrangements: Array<{ id: string; name: string; key: string }> }> = [];
        for (const song of local) {
          const arrangements = song.arrangements.map((item) => ({ id: item.id, name: item.name, key: item.key }));
          const localHash = elvantoLocalSongExportHash({ id: song.id, title: song.title, arrangements });
          const link = linkBySong.get(song.id);
          let action = "create";
          let remoteHash: string | null = null;
          if (!arrangements.length) action = "needs_arrangement";
          else if (new Set(arrangements.map((item) => item.name.trim().toLocaleLowerCase())).size !== arrangements.length) action = "review_duplicate_arrangement_names";
          if (link) {
            const remoteSong = remoteById.get(link.source_id);
            if (!remoteSong) action = "review_missing_remote";
            else {
              const snapshot = await fetchElvantoSongForExport(apiKey, link.source_id);
              remoteHash = snapshot.hash;
              const localChanged = localHash !== link.local_hash;
              const remoteChanged = remoteHash !== link.remote_hash;
              if (remoteChanged && localChanged) action = "review_both_changed";
              else if (remoteChanged) action = "review_remote_changed";
              else action = localChanged ? "update" : "unchanged";
            }
          } else {
            const matches = remoteByTitle.get(song.title.trim().toLocaleLowerCase()) ?? [];
            if (matches.length === 1) action = "review_title_match";
            else if (matches.length > 1) action = "review_ambiguous_title";
          }
          rows.push({ songId: song.id, sourceId: link?.source_id ?? null, localHash, remoteHash, action, title: song.title, arrangements });
        }
        const state = await pool!.query(
          `INSERT INTO elvanto_song_export_state (department_id,preview_at,preview_rows,page,created_count,updated_count,skipped_count,complete,exporting,started_at,updated_at)
           VALUES ($1,now(),$2::jsonb,0,0,0,0,FALSE,FALSE,NULL,now())
           ON CONFLICT (department_id) DO UPDATE SET preview_at=now(),preview_rows=EXCLUDED.preview_rows,page=0,created_count=0,updated_count=0,skipped_count=0,complete=FALSE,exporting=FALSE,started_at=NULL,updated_at=now()
           WHERE elvanto_song_export_state.exporting=FALSE OR elvanto_song_export_state.started_at < now()-interval '15 minutes'
           RETURNING department_id`,
          [dept, JSON.stringify(rows)],
        );
        if (!state.rowCount) return reply.code(409).send({ error: "A Songs export is already running for this location." });
        return { complete: true, total: rows.length, create: rows.filter((item) => item.action === "create").length, update: rows.filter((item) => item.action === "update").length, unchanged: rows.filter((item) => item.action === "unchanged").length, review: rows.filter((item) => item.action.startsWith("review_") || item.action === "needs_arrangement" || item.action === "review_duplicate_arrangement_names"), sample: rows.slice(0, 50).map(({ title, arrangements, action }) => ({ title, arrangements: arrangements.length, action, unsupportedFields: ["authors", "notes", "chart_url", "audio_url"] })) };
      } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Could not preview Elvanto song export." }); }
    });
    routes.post("/api/modules/sync/elvanto/songs-export", async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      if (elvantoSongsExportRunning.has(dept)) return reply.code(409).send({ error: "A Songs export is already running for this location." });
      const settings = await elvantoSettings(dept);
      if (!settings) return reply.code(404).send({ error: "Connect Elvanto before exporting songs." });
      if (settings.directions.songs !== "smart_church_to_elvanto" && settings.directions.songs !== "bidirectional") return reply.code(400).send({ error: "Set Songs direction to Smart Church → Elvanto or bidirectional before exporting." });
      const savedResult = await pool!.query<{ preview_at: Date | string | null; preview_rows: Array<{ songId: string; sourceId: string | null; localHash: string; remoteHash: string | null; action: string; title: string; arrangements: Array<{ id: string; name: string; key: string }> }>; page: number; created_count: number; updated_count: number; skipped_count: number }>("SELECT preview_at,preview_rows,page,created_count,updated_count,skipped_count FROM elvanto_song_export_state WHERE department_id=$1", [dept]);
      const saved = savedResult.rows[0];
      const previewTime = saved?.preview_at ? new Date(saved.preview_at).getTime() : 0;
      if (!saved || Date.now() - previewTime > 60 * 60 * 1000 || !Array.isArray(saved.preview_rows)) return reply.code(409).send({ error: "Run a complete Songs export preview first. Previews expire after one hour." });
      let apiKey: string;
      try { apiKey = decryptElvantoKey(settings.encrypted_api_key); } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Reconnect Elvanto." }); }
      elvantoSongsExportRunning.add(dept);
      let reserved = false; let settingsReserved = false;
      try {
        const settingsLock = await pool!.query("UPDATE elvanto_sync_settings SET songs_importing=TRUE,songs_import_started_at=now(),updated_at=now() WHERE department_id=$1 AND updated_at=$2 AND songs_importing=FALSE AND people_importing=FALSE AND groups_importing=FALSE AND services_importing=FALSE AND calendar_importing=FALSE AND people_flows_importing=FALSE AND financial_importing=FALSE AND people_exporting=FALSE RETURNING department_id", [dept, settings.updated_at]);
        if (!settingsLock.rowCount) return reply.code(409).send({ error: "Another Elvanto sync is running for this location." });
        settingsReserved = true;
        const lock = await pool!.query("UPDATE elvanto_song_export_state SET exporting=TRUE,started_at=now(),updated_at=now() WHERE department_id=$1 AND preview_at=$2 AND preview_at>now()-interval '1 hour' AND (exporting=FALSE OR started_at<now()-interval '15 minutes') RETURNING department_id", [dept, saved.preview_at]);
        if (!lock.rowCount) return reply.code(409).send({ error: "The preview expired or another Songs export is running. Run a new preview." });
        reserved = true;
        let index=saved.page, created=saved.created_count, updated=saved.updated_count, skipped=saved.skipped_count;
        const rows=saved.preview_rows;
        let processed=0;
        while(index<rows.length && processed<1) {
          const item=rows[index];
          if(item.action!=="create" && item.action!=="update") { skipped++; index++; processed++; await pool!.query("UPDATE elvanto_song_export_state SET page=$2,skipped_count=$3,updated_at=now() WHERE department_id=$1",[dept,index,skipped]); continue; }
          const current=await elvantoLocalSongsForExport(pool!, dept,[item.songId]);
          const song=current[0];
          if(!song || elvantoLocalSongExportHash({id:song.id,title:song.title,arrangements:song.arrangements})!==item.localHash) {
            await pool!.query("UPDATE elvanto_song_export_state SET preview_at=NULL,preview_rows='[]'::jsonb,complete=FALSE,updated_at=now() WHERE department_id=$1",[dept]);
            return reply.code(409).send({error:"A local song or arrangement changed after preview. Review a fresh Songs export preview before writing."});
          }
          let sourceId=item.sourceId;
          if(item.action==="update") {
            if(!sourceId) throw new Error("The linked Elvanto song ID is missing. Run a new preview.");
            const remote=await fetchElvantoSongForExport(apiKey,sourceId);
            if(remote.hash!==item.remoteHash) {
              await pool!.query("UPDATE elvanto_song_export_state SET preview_at=NULL,preview_rows='[]'::jsonb,complete=FALSE,updated_at=now() WHERE department_id=$1",[dept]);
              return reply.code(409).send({error:"The linked Elvanto song changed after preview. Review a fresh Songs export preview before writing."});
            }
            await elvantoRequest(apiKey,"songs/edit",{id:sourceId,title:song.title});
            const currentArrangements=await fetchElvantoPagedRows(apiKey,"songs/arrangements/getAll","arrangements","arrangement",{song_id:sourceId,files:false});
            if(!currentArrangements.complete) throw new Error("Elvanto returned an incomplete arrangements list; continue only after reviewing a new preview.");
            const known=await pool!.query<{arrangement_id:string;source_id:string}>("SELECT arrangement_id,source_id FROM elvanto_song_arrangement_links WHERE department_id=$1 AND song_id=$2",[dept,song.id]);
            const knownByLocal=new Map(known.rows.map((entry)=>[entry.arrangement_id,entry.source_id]));
            for(const arrangement of song.arrangements) {
              const linkedId=knownByLocal.get(arrangement.id);
              let matches=currentArrangements.rows.filter((remoteArrangement)=>linkedId ? idOf(remoteArrangement)===linkedId : firstText(remoteArrangement.name).trim().toLocaleLowerCase()===arrangement.name.trim().toLocaleLowerCase());
              if(matches.length>1) throw new Error(`More than one Elvanto arrangement matches “${arrangement.name}”. Resolve the duplicate before exporting.`);
              let arrangementId=matches.length===1 ? idOf(matches[0]) : "";
              if(arrangementId) await elvantoRequest(apiKey,"songs/arrangements/edit",{id:arrangementId,name:arrangement.name,...(arrangement.key?{key_male:arrangement.key}:{})});
              else {
                const result=await elvantoRequest(apiKey,"songs/arrangements/create",{song_id:sourceId,name:arrangement.name,...(arrangement.key?{key_male:arrangement.key}:{})});
                const raw=result.arrangements; const createdArrangement=Array.isArray(raw)?raw[0] as JsonObject|undefined:raw as JsonObject|undefined;
                arrangementId=idOf(createdArrangement ?? {});
                if(!arrangementId) throw new Error("Elvanto did not return a stable arrangement ID. Review the song before retrying.");
              }
              await pool!.query("INSERT INTO elvanto_song_arrangement_links (department_id,song_id,arrangement_id,source_id,local_hash,remote_hash) VALUES ($1,$2,$3,$4,$5,'') ON CONFLICT (department_id,arrangement_id) DO UPDATE SET source_id=EXCLUDED.source_id,local_hash=EXCLUDED.local_hash,updated_at=now()",[dept,song.id,arrangement.id,arrangementId,hashElvantoSong([arrangement.name,arrangement.key])]);
            }
            updated++;
          } else {
            const latestSongs=await fetchElvantoPagedRows(apiKey,"songs/getAll","songs","song",{files:false});
            if(!latestSongs.complete) throw new Error("Could not recheck the complete Elvanto song list before creating. Run a fresh preview later.");
            if(latestSongs.rows.some((remoteSong)=>firstText(remoteSong.title).trim().toLocaleLowerCase()===song.title.trim().toLocaleLowerCase())) {
              await pool!.query("UPDATE elvanto_song_export_state SET preview_at=NULL,preview_rows='[]'::jsonb,complete=FALSE,updated_at=now() WHERE department_id=$1",[dept]);
              return reply.code(409).send({error:"An Elvanto song now matches this title. The preview was invalidated; review a fresh preview before creating a duplicate."});
            }
            const result=await elvantoRequest(apiKey,"songs/create",{title:song.title,arrangements:song.arrangements.map((arrangement)=>({name:arrangement.name,...(arrangement.key?{keys:[{name:arrangement.key,key_starting:arrangement.key}]}:{})}))});
            const raw=result.song; const remoteSong=Array.isArray(raw)?raw[0] as JsonObject|undefined:raw as JsonObject|undefined;
            sourceId=idOf(remoteSong ?? {});
            if(!sourceId) throw new Error("Elvanto did not return a stable song ID. Review the title match before retrying.");
            const returnedArrangements=elvantoSongArrangementRows(remoteSong?.arrangements);
            const linkedByName=new Map(returnedArrangements.map((entry,index)=>[song.arrangements[index]?.name.trim().toLocaleLowerCase(),idOf(entry)]));
            for(const arrangement of song.arrangements) {
              const arrangementId=linkedByName.get(arrangement.name.trim().toLocaleLowerCase());
              if(arrangementId) await pool!.query("INSERT INTO elvanto_song_arrangement_links (department_id,song_id,arrangement_id,source_id,local_hash,remote_hash) VALUES ($1,$2,$3,$4,$5,'') ON CONFLICT (department_id,arrangement_id) DO UPDATE SET source_id=EXCLUDED.source_id,local_hash=EXCLUDED.local_hash,updated_at=now()",[dept,song.id,arrangement.id,arrangementId,hashElvantoSong([arrangement.name,arrangement.key])]);
            }
            created++;
          }
          const remote=await fetchElvantoSongForExport(apiKey,sourceId!);
          await pool!.query("INSERT INTO elvanto_song_links (department_id,song_id,source_id,local_hash,remote_hash) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (department_id,song_id) DO UPDATE SET source_id=EXCLUDED.source_id,local_hash=EXCLUDED.local_hash,remote_hash=EXCLUDED.remote_hash,updated_at=now()",[dept,song.id,sourceId,elvantoLocalSongExportHash({id:song.id,title:song.title,arrangements:song.arrangements}),remote.hash]);
          await pool!.query("UPDATE elvanto_song_export_state SET page=$2,created_count=$3,updated_count=$4,skipped_count=$5,updated_at=now() WHERE department_id=$1",[dept,index+1,created,updated,skipped]);
          index++; processed++;
        }
        const complete=index>=rows.length;
        await pool!.query("UPDATE elvanto_song_export_state SET complete=$2,updated_at=now() WHERE department_id=$1",[dept,complete]);
        return { songsExport:{page:index,total:rows.length,created,updated,skipped,complete} };
      } catch(error) {
        await pool!.query("UPDATE elvanto_sync_settings SET last_sync_error=$2 WHERE department_id=$1",[dept,(error instanceof Error?error.message:"Song export failed.").slice(0,1000)]).catch(()=>{});
        return reply.code(400).send({error:error instanceof Error?error.message:"Could not export Elvanto songs."});
      } finally {
        if(reserved) await pool!.query("UPDATE elvanto_song_export_state SET exporting=FALSE,started_at=NULL,updated_at=now() WHERE department_id=$1",[dept]).catch(()=>{});
        if(settingsReserved) await pool!.query("UPDATE elvanto_sync_settings SET songs_importing=FALSE,songs_import_started_at=NULL,updated_at=now() WHERE department_id=$1",[dept]).catch(()=>{});
        elvantoSongsExportRunning.delete(dept);
      }
    });
    routes.post("/api/modules/sync/elvanto/songs-preview", async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const row = await elvantoSettings(dept);
      if (!row) return reply.code(404).send({ error: "Connect Elvanto before previewing songs." });
      if (row.directions.songs === "off" || row.directions.songs === "smart_church_to_elvanto") return reply.code(400).send({ error: "Set Songs direction to Elvanto → Smart Church or bidirectional before previewing an import." });
      let apiKey: string;
      try { apiKey = decryptElvantoKey(row.encrypted_api_key); } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Reconnect Elvanto." }); }
      const reserved = await pool!.query(`UPDATE elvanto_sync_settings SET songs_preview_at=NULL,songs_preview_complete=FALSE,songs_preview_count=0,songs_preview_ids='[]'::jsonb,songs_preview_fingerprint=NULL,songs_importing=TRUE,songs_import_started_at=now(),updated_at=now()
        WHERE department_id=$1 AND updated_at=$2 AND people_importing=FALSE AND groups_importing=FALSE AND services_importing=FALSE AND calendar_importing=FALSE AND people_flows_importing=FALSE AND (songs_importing=FALSE OR songs_import_started_at < now()-interval '15 minutes') AND (financial_importing=FALSE OR financial_import_started_at < now()-interval '15 minutes') AND (people_exporting=FALSE OR people_export_started_at < now()-interval '15 minutes') RETURNING department_id`, [dept, row.updated_at]);
      if (!reserved.rowCount) return reply.code(409).send({ error: "An Elvanto import is running. Wait for it to finish before creating a Songs preview." });
      try {
        const snapshot = await fetchElvantoSongs(apiKey, 0, 50, false);
        const uniqueIds = [...new Set(snapshot.songIds)];
        const existing = await pool!.query<{ source_id: string }>("SELECT source_id FROM elvanto_songs_import WHERE department_id=$1", [dept]);
        const linked = new Set(existing.rows.map((song) => song.source_id));
        const complete = snapshot.complete && uniqueIds.length === snapshot.songCount;
        const remoteIds = new Set(uniqueIds);
        const missingRemoteCount = complete ? existing.rows.filter((song) => !remoteIds.has(song.source_id)).length : 0;
        const createCount = uniqueIds.filter((id) => !linked.has(id)).length;
        const updateCount = uniqueIds.length - createCount;
        const sample = snapshot.songs.map((song) => ({ title: song.title, arrangements: 0, action: linked.has(song.sourceId) ? "update" : "create" }));
        const saved = await pool!.query(`UPDATE elvanto_sync_settings SET songs_preview_at=CASE WHEN $2 THEN now() ELSE NULL END,songs_preview_complete=$2,songs_preview_count=$3,songs_preview_ids=$4::jsonb,songs_preview_fingerprint=$5,
          songs_import_page=1,songs_import_total=NULL,songs_import_created_count=0,songs_import_updated_count=0,songs_import_skipped_count=0,songs_import_complete=FALSE
          WHERE department_id=$1 AND songs_importing=TRUE RETURNING department_id`, [dept, complete, uniqueIds.length, JSON.stringify(uniqueIds), snapshot.fingerprint]);
        if (!saved.rowCount) return reply.code(409).send({ error: "Elvanto settings changed during the preview. Run a new preview." });
        await pool!.query("UPDATE elvanto_sync_settings SET songs_importing=FALSE,songs_import_started_at=NULL,updated_at=now() WHERE department_id=$1", [dept]);
        return { songCount: uniqueIds.length, reportedSongCount: snapshot.reportedSongs, complete, createCount, updateCount, missingRemoteCount, sample };
      } catch (error) {
        await pool!.query("UPDATE elvanto_sync_settings SET songs_preview_at=NULL,songs_preview_complete=FALSE,songs_preview_ids='[]'::jsonb,songs_preview_fingerprint=NULL,songs_importing=FALSE,songs_import_started_at=NULL,updated_at=now() WHERE department_id=$1", [dept]).catch(() => {});
        return reply.code(400).send({ error: error instanceof Error ? error.message : "Songs preview failed." });
      }
    });
    routes.post<{ Body?: { restart?: boolean } }>("/api/modules/sync/elvanto/songs-import", { schema: { body: { type: "object", additionalProperties: false, properties: { restart: { type: "boolean" } } } } }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      if (elvantoSongsImportRunning.has(dept)) return reply.code(409).send({ error: "A Songs import is already running for this location." });
      const row = await elvantoSettings(dept);
      if (!row) return reply.code(404).send({ error: "Connect Elvanto before importing songs." });
      if (row.directions.songs === "off" || row.directions.songs === "smart_church_to_elvanto") return reply.code(400).send({ error: "Set Songs direction to Elvanto → Smart Church or bidirectional before importing." });
      const previewTime = row.songs_preview_at ? new Date(row.songs_preview_at).getTime() : 0;
      if (!row.songs_preview_complete || !previewTime || Date.now() - previewTime > 60 * 60 * 1000) return reply.code(409).send({ error: "Run a complete Songs preview first. Previews expire after one hour and after connection settings change." });
      let apiKey: string;
      try { apiKey = decryptElvantoKey(row.encrypted_api_key); } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Reconnect Elvanto." }); }
      elvantoSongsImportRunning.add(dept);
      let reserved = false;
      try {
        const reservation = await pool!.query(`UPDATE elvanto_sync_settings SET songs_importing=TRUE,songs_import_started_at=now(),updated_at=now()
          WHERE department_id=$1 AND updated_at=$2 AND songs_preview_complete=TRUE AND songs_preview_at > now()-interval '1 hour'
            AND people_importing=FALSE AND groups_importing=FALSE AND services_importing=FALSE AND calendar_importing=FALSE AND people_flows_importing=FALSE
            AND (songs_importing=FALSE OR songs_import_started_at < now()-interval '15 minutes') AND (financial_importing=FALSE OR financial_import_started_at < now()-interval '15 minutes') AND (people_exporting=FALSE OR people_export_started_at < now()-interval '15 minutes') RETURNING department_id`, [dept, row.updated_at]);
        if (!reservation.rowCount) return reply.code(409).send({ error: "The preview expired, settings changed, or another import is running. Run a fresh complete Songs preview before importing." });
        reserved = true;
        const previewIds = Array.isArray(row.songs_preview_ids) ? row.songs_preview_ids : [];
        const current = await fetchElvantoSongs(apiKey, 0, 0, false);
        if (!current.complete || current.songIds.length !== previewIds.length || current.songIds.some((id, index) => id !== previewIds[index]) || !row.songs_preview_fingerprint || current.fingerprint !== row.songs_preview_fingerprint) return reply.code(409).send({ error: "Elvanto songs changed after the preview. Run a fresh Songs preview before importing." });
        const restart = Boolean(request.body?.restart);
        let page = restart ? 1 : row.songs_import_page;
        let created = restart ? 0 : row.songs_import_created_count;
        let updated = restart ? 0 : row.songs_import_updated_count;
        let skipped = restart ? 0 : row.songs_import_skipped_count;
        if (restart) await pool!.query("UPDATE elvanto_sync_settings SET songs_import_complete=FALSE,songs_import_page=1,songs_import_created_count=0,songs_import_updated_count=0,songs_import_skipped_count=0 WHERE department_id=$1", [dept]);
        const snapshot = await fetchElvantoSongs(apiKey, page - 1, 5, true);
        if (snapshot.fingerprint !== row.songs_preview_fingerprint) return reply.code(409).send({ error: "Elvanto songs changed after the preview. Run a fresh Songs preview before importing." });
        const db = await pool!.connect();
        try {
          await db.query("BEGIN");
          for (const song of snapshot.songs) {
            const existing = await db.query("SELECT 1 FROM elvanto_songs_import WHERE department_id=$1 AND source_id=$2", [dept, song.sourceId]);
            await db.query(`INSERT INTO elvanto_songs_import (department_id,source_id,title,song,arrangements,imported_at) VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,now())
              ON CONFLICT (department_id,source_id) DO UPDATE SET title=EXCLUDED.title,song=EXCLUDED.song,arrangements=EXCLUDED.arrangements,imported_at=now()`, [dept, song.sourceId, song.title, JSON.stringify(song.song), JSON.stringify(song.arrangements)]);
            if (existing.rowCount) updated += 1; else created += 1;
          }
          page += snapshot.songs.length;
          const complete = page > previewIds.length;
          const counts = await db.query("SELECT count(*)::int AS count FROM elvanto_songs_import WHERE department_id=$1", [dept]);
          await db.query("UPDATE elvanto_sync_settings SET songs_import_page=$2,songs_import_total=$3,songs_import_created_count=$4,songs_import_updated_count=$5,songs_import_skipped_count=$6,songs_import_complete=$7,songs_imported_count=$8,songs_last_import_at=CASE WHEN $7 THEN now() ELSE songs_last_import_at END,last_sync_at=CASE WHEN $7 THEN now() ELSE last_sync_at END,last_sync_error=NULL,updated_at=now() WHERE department_id=$1", [dept, page, previewIds.length, created, updated, skipped, complete, counts.rows[0].count]);
          await db.query("COMMIT");
          return { songsImport: { page, total: previewIds.length, created, updated, skipped, complete, processedThisBatch: snapshot.songs.length } };
        } catch (error) { await db.query("ROLLBACK"); throw error; } finally { db.release(); }
      } catch (error) {
        await pool!.query("UPDATE elvanto_sync_settings SET last_sync_error=$2 WHERE department_id=$1", [dept, (error instanceof Error ? error.message : "Songs import failed.").slice(0, 1000)]).catch(() => {});
        return reply.code(400).send({ error: error instanceof Error ? error.message : "Songs import failed." });
      } finally {
        if (reserved) await pool!.query("UPDATE elvanto_sync_settings SET songs_importing=FALSE,songs_import_started_at=NULL,updated_at=now() WHERE department_id=$1", [dept]).catch(() => {});
        elvantoSongsImportRunning.delete(dept);
      }
    });
    routes.get<{ Params: { sourceId: string }; Querystring: { offset?: number; limit?: number } }>("/api/modules/sync/elvanto/people-flows/:sourceId", { schema: { params: { type: "object", additionalProperties: false, required: ["sourceId"], properties: { sourceId: { type: "string", minLength: 1, maxLength: 100 } } }, querystring: { type: "object", additionalProperties: false, properties: { offset: { type: "integer", minimum: 0, maximum: 20000 }, limit: { type: "integer", minimum: 1, maximum: 200 } } } } }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const result = await pool!.query<{ source_id: string; name: string; definition: JsonObject; members: JsonObject[]; imported_at: Date | string }>("SELECT source_id,name,definition,members,imported_at FROM elvanto_people_flows_import WHERE department_id=$1 AND source_id=$2", [dept, request.params.sourceId]);
      const flow = result.rows[0];
      if (!flow) return reply.code(404).send({ error: "Imported People Flow was not found." });
      const members = Array.isArray(flow.members) ? flow.members : [];
      const offset = request.query.offset ?? 0;
      const limit = request.query.limit ?? 100;
      const page = members.slice(offset, offset + limit);
      const personIds = [...new Set(page.map((member) => firstText(member.personId)).filter(Boolean))];
      const contacts = personIds.length ? await pool!.query<{ source_id: string; first_name: string; last_name: string; id: string }>("SELECT source_id,first_name,last_name,id FROM contacts WHERE department_id=$1 AND source_system='elvanto' AND source_id=ANY($2::text[])", [dept, personIds]) : { rows: [] };
      const linkedContacts = new Map(contacts.rows.map((contact) => [contact.source_id, contact]));
      return { sourceId: flow.source_id, name: flow.name, definition: flow.definition, members: page.map((member) => { const contact = linkedContacts.get(firstText(member.personId)); return { ...member, contactId: contact?.id ?? null, contactName: contact ? `${contact.first_name} ${contact.last_name}`.trim() : null }; }), memberOffset: offset, memberTotal: members.length, importedAt: flow.imported_at };
    });
    routes.post("/api/modules/sync/elvanto/people-flows-preview", async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const row = await elvantoSettings(dept);
      if (!row) return reply.code(404).send({ error: "Connect Elvanto before previewing People Flows." });
      if (row.directions.peopleFlows === "off" || row.directions.peopleFlows === "smart_church_to_elvanto") return reply.code(400).send({ error: "Set People Flows direction to Elvanto → Smart Church or bidirectional before previewing an import." });
      let apiKey: string;
      try { apiKey = decryptElvantoKey(row.encrypted_api_key); } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Reconnect Elvanto." }); }
      const reserved = await pool!.query(`UPDATE elvanto_sync_settings SET people_flows_preview_at=NULL,people_flows_preview_ids='[]'::jsonb,people_flows_preview_fingerprints='{}'::jsonb,people_flows_preview_complete=FALSE,people_flows_preview_count=0
        WHERE department_id=$1 AND updated_at=$2 AND people_flows_importing=FALSE AND people_importing=FALSE AND groups_importing=FALSE AND services_importing=FALSE AND calendar_importing=FALSE AND people_flows_importing=FALSE AND (songs_importing=FALSE OR songs_import_started_at < now()-interval '15 minutes') AND (financial_importing=FALSE OR financial_import_started_at < now()-interval '15 minutes') AND (people_exporting=FALSE OR people_export_started_at < now()-interval '15 minutes') RETURNING department_id`, [dept, row.updated_at]);
      if (!reserved.rowCount) return reply.code(409).send({ error: "An Elvanto import is running. Wait for it to finish before creating a People Flows preview." });
      try {
        const snapshot = await fetchElvantoPeopleFlows(apiKey);
        const existing = await pool!.query<{ source_id: string; name: string; definition: JsonObject; members: JsonObject[] }>("SELECT source_id,name,definition,members FROM elvanto_people_flows_import WHERE department_id=$1", [dept]);
        const linked = new Map(existing.rows.map((flow) => [flow.source_id, elvantoPeopleFlowFingerprint({ sourceId: flow.source_id, name: flow.name, definition: flow.definition, members: Array.isArray(flow.members) ? flow.members : [] })]));
        const complete = snapshot.reportedFlows === snapshot.flows.length;
        const remoteIds = new Set(snapshot.flowIds);
        const missingRemoteCount = complete ? existing.rows.filter((flow) => !remoteIds.has(flow.source_id)).length : 0;
        const fingerprints = Object.fromEntries(snapshot.flows.map((flow) => [flow.sourceId, elvantoPeopleFlowFingerprint(flow)]));
        const createCount = snapshot.flows.filter((flow) => !linked.has(flow.sourceId)).length;
        const updateCount = snapshot.flows.filter((flow) => linked.has(flow.sourceId) && linked.get(flow.sourceId) !== fingerprints[flow.sourceId]).length;
        const unchangedCount = snapshot.flows.length - createCount - updateCount;
        const sample = snapshot.flows.slice(0, 50).map((flow) => ({ name: flow.name, steps: flow.definition.steps.length, assignments: flow.members.length, action: !linked.has(flow.sourceId) ? "create" : linked.get(flow.sourceId) === fingerprints[flow.sourceId] ? "unchanged" : "update" }));
        const saved = await pool!.query(`UPDATE elvanto_sync_settings SET people_flows_preview_at=CASE WHEN $2 THEN now() ELSE NULL END,people_flows_preview_complete=$2,people_flows_preview_count=$3,people_flows_preview_ids=$4::jsonb,
          people_flows_preview_fingerprints=$5::jsonb,
          people_flows_import_page=1,people_flows_import_total=NULL,people_flows_import_created_count=0,people_flows_import_updated_count=0,people_flows_import_skipped_count=0,people_flows_import_complete=FALSE
          WHERE department_id=$1 AND updated_at=$6 AND people_flows_importing=FALSE AND (songs_importing=FALSE OR songs_import_started_at < now()-interval '15 minutes') AND (financial_importing=FALSE OR financial_import_started_at < now()-interval '15 minutes') AND (people_exporting=FALSE OR people_export_started_at < now()-interval '15 minutes') RETURNING department_id`, [dept, complete, snapshot.reportedFlows, JSON.stringify(snapshot.flowIds), JSON.stringify(fingerprints), row.updated_at]);
        if (!saved.rowCount) return reply.code(409).send({ error: "Elvanto settings changed during the preview. Save the connection again and run a new preview." });
        return { flowCount: snapshot.flows.length, reportedFlowCount: snapshot.reportedFlows, stepCount: snapshot.stepCount, assignmentCount: snapshot.memberCount, complete, createCount, updateCount, unchangedCount, missingRemoteCount, sample };
      } catch (error) {
        return reply.code(400).send({ error: error instanceof Error ? error.message : "People Flows preview failed." });
      }
    });
    routes.post<{ Body?: { restart?: boolean } }>("/api/modules/sync/elvanto/people-flows-import", { schema: { body: { type: "object", additionalProperties: false, properties: { restart: { type: "boolean" } } } } }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      if (elvantoPeopleFlowsImportRunning.has(dept)) return reply.code(409).send({ error: "A People Flows import is already running for this location." });
      const row = await elvantoSettings(dept);
      if (!row) return reply.code(404).send({ error: "Connect Elvanto before importing People Flows." });
      if (row.directions.peopleFlows === "off" || row.directions.peopleFlows === "smart_church_to_elvanto") return reply.code(400).send({ error: "Set People Flows direction to Elvanto → Smart Church or bidirectional before importing." });
      const previewTime = row.people_flows_preview_at ? new Date(row.people_flows_preview_at).getTime() : 0;
      if (!row.people_flows_preview_complete || !previewTime || Date.now() - previewTime > 60 * 60 * 1000) return reply.code(409).send({ error: "Run a complete People Flows preview first. Previews expire after one hour and after connection settings change." });
      let apiKey: string;
      try { apiKey = decryptElvantoKey(row.encrypted_api_key); } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Reconnect Elvanto." }); }
      elvantoPeopleFlowsImportRunning.add(dept);
      let reserved = false;
      try {
        const reservation = await pool!.query(`UPDATE elvanto_sync_settings SET people_flows_importing=TRUE,people_flows_import_started_at=now(),updated_at=now()
          WHERE department_id=$1 AND updated_at=$2 AND people_flows_preview_complete=TRUE AND people_flows_preview_at > now()-interval '1 hour'
            AND people_importing=FALSE AND groups_importing=FALSE AND services_importing=FALSE AND calendar_importing=FALSE
            AND (people_flows_importing=FALSE OR people_flows_import_started_at < now()-interval '15 minutes') AND (songs_importing=FALSE OR songs_import_started_at < now()-interval '15 minutes') AND (financial_importing=FALSE OR financial_import_started_at < now()-interval '15 minutes') AND (people_exporting=FALSE OR people_export_started_at < now()-interval '15 minutes') RETURNING department_id`, [dept, row.updated_at]);
        if (!reservation.rowCount) return reply.code(409).send({ error: "The preview expired, settings changed, or another import is running. Run a fresh complete People Flows preview before importing." });
        reserved = true;
        const restart = Boolean(request.body?.restart);
        let page = restart ? 1 : row.people_flows_import_page;
        let total = restart ? row.people_flows_preview_count : row.people_flows_import_total ?? row.people_flows_preview_count;
        let created = restart ? 0 : row.people_flows_import_created_count;
        let updated = restart ? 0 : row.people_flows_import_updated_count;
        let skipped = restart ? 0 : row.people_flows_import_skipped_count;
        let complete = restart ? false : row.people_flows_import_complete;
        if (restart) await pool!.query("UPDATE elvanto_sync_settings SET people_flows_import_page=1,people_flows_import_total=people_flows_preview_count,people_flows_import_created_count=0,people_flows_import_updated_count=0,people_flows_import_skipped_count=0,people_flows_import_complete=FALSE,updated_at=now() WHERE department_id=$1", [dept]);
        const snapshot = await fetchElvantoPeopleFlows(apiKey, (page - 1) * 5, 5);
        if (snapshot.reportedFlows !== total || !Array.isArray(row.people_flows_preview_ids) || snapshot.flowIds.length !== row.people_flows_preview_ids.length || snapshot.flowIds.some((id, index) => id !== row.people_flows_preview_ids[index])) return reply.code(409).send({ error: "Elvanto People Flows changed after the preview. Run a fresh preview before importing." });
        if (!row.people_flows_preview_fingerprints || typeof row.people_flows_preview_fingerprints !== "object") return reply.code(409).send({ error: "Run a fresh People Flows preview before importing." });
        if (snapshot.flows.some((flow) => row.people_flows_preview_fingerprints[flow.sourceId] !== elvantoPeopleFlowFingerprint(flow))) return reply.code(409).send({ error: "Elvanto People Flow content changed after the preview. Run a fresh preview before importing." });
        const db = await pool!.connect();
        try {
          await db.query("BEGIN");
          for (const flow of snapshot.flows) {
            const result = await db.query<{ inserted: boolean }>(`INSERT INTO elvanto_people_flows_import (department_id,source_id,name,definition,members,imported_at)
              VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,now())
              ON CONFLICT (department_id,source_id) DO UPDATE SET name=EXCLUDED.name,definition=EXCLUDED.definition,members=EXCLUDED.members,imported_at=now()
                WHERE elvanto_people_flows_import.name IS DISTINCT FROM EXCLUDED.name OR elvanto_people_flows_import.definition IS DISTINCT FROM EXCLUDED.definition OR elvanto_people_flows_import.members IS DISTINCT FROM EXCLUDED.members
              RETURNING (xmax = 0) AS inserted`, [dept, flow.sourceId, flow.name, JSON.stringify(flow.definition), JSON.stringify(flow.members)]);
            if (!result.rows[0]) skipped += 1;
            else if (result.rows[0].inserted) created += 1;
            else updated += 1;
          }
          page += 1;
          complete = (page - 1) * 5 >= total || snapshot.flows.length === 0;
          await db.query(`UPDATE elvanto_sync_settings SET people_flows_import_page=$2,people_flows_import_total=$3,people_flows_import_created_count=$4,people_flows_import_updated_count=$5,people_flows_import_skipped_count=$6,people_flows_import_complete=$7,
            people_flows_imported_count=CASE WHEN $7 THEN $4+$5 ELSE people_flows_imported_count END,people_flows_last_import_at=CASE WHEN $7 THEN now() ELSE people_flows_last_import_at END,
            last_sync_at=CASE WHEN $7 THEN now() ELSE last_sync_at END,last_sync_error=NULL,updated_at=now() WHERE department_id=$1`, [dept, page, total, created, updated, skipped, complete]);
          await db.query("COMMIT");
        } catch (error) { await db.query("ROLLBACK"); throw error; }
        finally { db.release(); }
        return { peopleFlowsImport: { page, total, created, updated, skipped, complete, processedThisBatch: snapshot.flows.length } };
      } catch (error) {
        await pool!.query("UPDATE elvanto_sync_settings SET last_sync_error=$2 WHERE department_id=$1", [dept, (error instanceof Error ? error.message : "People Flows import failed.").slice(0, 1000)]).catch(() => {});
        return reply.code(400).send({ error: error instanceof Error ? error.message : "People Flows import failed." });
      } finally {
        if (reserved) await pool!.query("UPDATE elvanto_sync_settings SET people_flows_importing=FALSE,people_flows_import_started_at=NULL,updated_at=now() WHERE department_id=$1", [dept]).catch(() => {});
        elvantoPeopleFlowsImportRunning.delete(dept);
      }
    });
    routes.get<{ Querystring: { page?: number } }>("/api/modules/sync/elvanto/calendar-export-options", { schema: { querystring: { type: "object", additionalProperties: false, properties: { page: { type: "integer", minimum: 1, maximum: 200 } } } } }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const row = await elvantoSettings(dept); if (!row) return reply.code(404).send({ error: "Connect Elvanto before exporting calendar events." });
      let apiKey: string;
      try { apiKey = decryptElvantoKey(row.encrypted_api_key); } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Reconnect Elvanto." }); }
      try {
        const [calendarPayload, peoplePayload] = await Promise.all([
          elvantoRequest(apiKey, "calendar/getAll"),
          elvantoRequest(apiKey, "people/getAll", { page: request.query.page ?? 1, page_size: 1000 }),
        ]);
        const calendars = elvantoCollection(calendarPayload, "calendars", "calendar").map((calendar) => ({ id: idOf(calendar), name: firstText(calendar.name), published: calendar.published !== "false" && calendar.published !== false })).filter((calendar) => calendar.id && calendar.name);
        const organizers = elvantoCollection(peoplePayload, "people", "person").map((person) => ({ id: idOf(person), name: firstText(person.preferred_name, person.firstname, person.first_name, person.lastname, person.last_name) + (firstText(person.lastname, person.last_name) && firstText(person.firstname, person.first_name, person.preferred_name) ? ` ${firstText(person.lastname, person.last_name)}` : "") })).filter((person) => person.id && person.name);
        return { calendars, organizers, organizersPage: request.query.page ?? 1, organizersTotal: Number((peoplePayload.people as JsonObject | undefined)?.total) || organizers.length };
      } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Could not load Elvanto calendars and organizers." }); }
    });
    routes.post<{ Body: { calendarId: string; organizerId: string; startDate: string; endDate: string } }>("/api/modules/sync/elvanto/calendar-export-preview", { schema: { body: { type: "object", additionalProperties: false, required: ["calendarId", "organizerId", "startDate", "endDate"], properties: { calendarId: { type: "string", minLength: 1, maxLength: 100 }, organizerId: { type: "string", minLength: 1, maxLength: 100 }, startDate: { type: "string", format: "date" }, endDate: { type: "string", format: "date" } } } } }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const row = await elvantoSettings(dept);
      if (!row) return reply.code(404).send({ error: "Connect Elvanto before previewing calendar export." });
      if (row.directions.calendar === "off" || row.directions.calendar === "elvanto_to_smart_church") return reply.code(400).send({ error: "Set Calendar direction to Smart Church → Elvanto or bidirectional before previewing an export." });
      if (elvantoCalendarExportRunning.has(dept)) return reply.code(409).send({ error: "A Calendar export is already running for this location." });
      if (request.body.startDate > request.body.endDate) return reply.code(400).send({ error: "Calendar export start date must be on or before the end date." });
      let apiKey: string;
      try { apiKey = decryptElvantoKey(row.encrypted_api_key); } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Reconnect Elvanto." }); }
      try {
        const [calendarPayload, organizerPayload, profile] = await Promise.all([
          elvantoRequest(apiKey, "calendar/getAll"),
          elvantoRequest(apiKey, "people/getAll", { page: 1, page_size: 1000 }),
          pool!.query<{ time_zone: string }>("SELECT time_zone FROM departments WHERE id=$1", [dept]),
        ]);
        const calendar = elvantoCollection(calendarPayload, "calendars", "calendar").find((item) => idOf(item) === request.body.calendarId);
        let organizer = elvantoCollection(organizerPayload, "people", "person").find((item) => idOf(item) === request.body.organizerId);
        if (!calendar) return reply.code(400).send({ error: "Choose a valid Elvanto destination calendar." });
        const peopleTotal = Number((organizerPayload.people as JsonObject | undefined)?.total) || 0;
        for (let organizerPage = 2; !organizer && organizerPage <= Math.min(200, Math.ceil(peopleTotal / 1000)); organizerPage += 1) {
          const pagePayload = await elvantoRequest(apiKey, "people/getAll", { page: organizerPage, page_size: 1000 });
          organizer = elvantoCollection(pagePayload, "people", "person").find((item) => idOf(item) === request.body.organizerId);
        }
        if (!organizer) return reply.code(400).send({ error: "Choose a valid Elvanto event organizer." });
        const timeZone = profile.rows[0]?.time_zone;
        if (!timeZone) return reply.code(400).send({ error: "The location time zone is not configured." });
        const local = await pool!.query<{ id: string; title: string; event_date: string; is_all_day: boolean; start_time: string; end_time: string | null; location: string; description: string | null; source_id: string | null; source_system: string | null; updated_at: string }>(
          "SELECT id,title,event_date::text,is_all_day,start_time::text,end_time::text,location,description,source_id,source_system,updated_at::text FROM service_events WHERE department_id=$1 AND event_date BETWEEN $2::date AND $3::date AND (source_system IS NULL OR (source_system='elvanto' AND source_id LIKE 'calendar-export:%')) ORDER BY event_date,start_time,id LIMIT 20001", [dept, request.body.startDate, request.body.endDate],
        );
        if (local.rows.length > 20000) return reply.code(413).send({ error: "Calendar export previews support up to 20,000 local events at a time. Narrow the events included in the local schedule before creating a preview." });
        const minDate = local.rows[0]?.event_date ?? new Date().toISOString().slice(0, 10);
        const maxDate = local.rows[local.rows.length - 1]?.event_date ?? minDate;
        const remoteEvents: JsonObject[] = []; let reportedTotal: number | null = null; let readComplete = false;
        for (let page = 1; page <= 200; page += 1) {
          const payload = await elvantoRequest(apiKey, "calendar/events/getAll", { page, page_size: 1000, start: shiftDate(minDate, -1), end: shiftDate(maxDate, 1) });
          const items = elvantoCollection(payload, "events", "event"); remoteEvents.push(...items);
          const meta = payload.events as JsonObject | undefined; const total = Number(meta?.total); if (Number.isFinite(total) && total >= 0) reportedTotal = total;
          if (!elvantoPageMatchesTotal(page, 1000, items.length, reportedTotal)) return reply.code(502).send({ error: "Elvanto returned a Calendar page that does not match its reported total. No export preview was saved." });
          if (reportedTotal !== null) {
            if (remoteEvents.length >= reportedTotal) { readComplete = true; break; }
            if (!items.length) break;
          } else if (items.length < 1000) { readComplete = true; break; }
        }
        if (!readComplete) return reply.code(502).send({ error: "Could not read the complete Elvanto Calendar list. No export preview was saved." });
        const byRemoteId = new Map(remoteEvents.map((event) => [idOf(event), event]).filter(([id]) => Boolean(id)) as Array<[string, JsonObject]>);
        const remoteNames = new Set(remoteEvents.map((event) => {
          const date = elvantoEventDateInTimeZone(event, timeZone);
          return date ? `${date}|${firstText(event.name, event.title).trim().toLocaleLowerCase()}` : "";
        }).filter(Boolean));
        const rows = local.rows.map((event) => {
          const linkedRemoteId = event.source_system === "elvanto" && event.source_id?.startsWith("calendar-export:") ? event.source_id.slice("calendar-export:".length) : null;
          const remote = linkedRemoteId ? byRemoteId.get(linkedRemoteId) : undefined;
          let action = "create"; let start: string | null = null; let end: string | null = null;
          try {
            if (!event.title.trim() || (!event.is_all_day && !event.end_time)) throw new Error("An event needs a title, start time, and end time to export.");
            start = event.is_all_day ? localEventTimeToUtc(event.event_date, "00:00", timeZone) : localEventTimeToUtc(event.event_date, event.start_time.slice(0, 5), timeZone);
            end = event.is_all_day ? localEventTimeToUtc(shiftDate(event.event_date, 1), "00:00", timeZone) : localEventTimeToUtc(
              event.end_time! < event.start_time ? shiftDate(event.event_date, 1) : event.event_date,
              event.end_time!.slice(0, 5), timeZone);
            if (end <= start) throw new Error("The event end time must be later than its start time.");
            if (linkedRemoteId && !remote) action = "review_missing_remote";
            else if (remote) action = "update";
            else if (remoteNames.has(`${event.event_date}|${event.title.trim().toLocaleLowerCase()}`)) action = "review_conflict";
          } catch { action = "invalid"; }
          return { eventId: event.id, updatedAt: event.updated_at, sourceId: linkedRemoteId, action, title: event.title, date: event.event_date, isAllDay: event.is_all_day, start, end, location: event.location, description: event.description ?? "", remoteHash: remote ? calendarEventFingerprint(remote) : null };
        });
        const changed = await pool!.query(`UPDATE elvanto_sync_settings SET calendar_export_calendar_id=$2,calendar_export_organizer_id=$3,calendar_export_preview_at=now(),calendar_export_preview_rows=$4::jsonb,calendar_export_page=0,calendar_export_created_count=0,calendar_export_updated_count=0,calendar_export_skipped_count=0,calendar_export_complete=FALSE,updated_at=now()
          WHERE department_id=$1 AND updated_at=$5 AND people_importing=FALSE AND groups_importing=FALSE AND services_importing=FALSE AND calendar_importing=FALSE AND people_flows_importing=FALSE AND (songs_importing=FALSE OR songs_import_started_at < now()-interval '15 minutes') AND (financial_importing=FALSE OR financial_import_started_at < now()-interval '15 minutes') AND (people_exporting=FALSE OR people_export_started_at < now()-interval '15 minutes') RETURNING department_id`, [dept, request.body.calendarId, request.body.organizerId, JSON.stringify(rows), row.updated_at]);
        if (!changed.rowCount) return reply.code(409).send({ error: "An Elvanto operation is running or connection settings changed. Try the preview again." });
        const completeCount = rows.filter((item) => item.action === "create" || item.action === "update").length;
        return { complete: true, total: rows.length, create: rows.filter((item) => item.action === "create").length, update: rows.filter((item) => item.action === "update").length, review: rows.filter((item) => item.action.startsWith("review_") || item.action === "invalid").length, startDate: request.body.startDate, endDate: request.body.endDate, sample: rows.slice(0, 50).map(({ eventId, updatedAt, remoteHash, ...item }) => item), calendar: { id: idOf(calendar), name: firstText(calendar.name) }, organizer: { id: idOf(organizer), name: `${firstText(organizer.preferred_name, organizer.firstname, organizer.first_name)} ${firstText(organizer.lastname, organizer.last_name)}`.trim() }, timeZone, eligibleCount: completeCount };
      } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Could not preview Elvanto Calendar export." }); }
    });
    routes.post<{ Body?: { restart?: boolean } }>("/api/modules/sync/elvanto/calendar-export", async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      if (elvantoCalendarExportRunning.has(dept)) return reply.code(409).send({ error: "A Calendar export is already running for this location." });
      const row = await elvantoSettings(dept);
      if (!row) return reply.code(404).send({ error: "Connect Elvanto before exporting calendar events." });
      if (row.directions.calendar === "off" || row.directions.calendar === "elvanto_to_smart_church") return reply.code(400).send({ error: "Set Calendar direction to Smart Church → Elvanto or bidirectional before exporting." });
      const previewTime = row.calendar_export_preview_at ? new Date(row.calendar_export_preview_at).getTime() : 0;
      if (!previewTime || Date.now() - previewTime > 60 * 60 * 1000 || !row.calendar_export_calendar_id || !row.calendar_export_organizer_id || !Array.isArray(row.calendar_export_preview_rows)) return reply.code(409).send({ error: "Run a complete Calendar export preview first. Previews expire after one hour and after connection settings change." });
      let apiKey: string;
      try { apiKey = decryptElvantoKey(row.encrypted_api_key); } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Reconnect Elvanto." }); }
      elvantoCalendarExportRunning.add(dept); let reserved = false;
      try {
        const reservation = await pool!.query(`UPDATE elvanto_sync_settings SET people_exporting=TRUE,people_export_started_at=now(),updated_at=now()
          WHERE department_id=$1 AND updated_at=$2 AND calendar_export_preview_at > now()-interval '1 hour' AND people_importing=FALSE AND groups_importing=FALSE AND services_importing=FALSE AND calendar_importing=FALSE AND people_flows_importing=FALSE AND (songs_importing=FALSE OR songs_import_started_at < now()-interval '15 minutes') AND (financial_importing=FALSE OR financial_import_started_at < now()-interval '15 minutes') AND (people_exporting=FALSE OR people_export_started_at < now()-interval '15 minutes') RETURNING department_id`, [dept, row.updated_at]);
        if (!reservation.rowCount) return reply.code(409).send({ error: "The preview expired, settings changed, or another Elvanto operation is running. Run a fresh complete Calendar export preview." });
        reserved = true;
        let page = request.body?.restart ? 0 : row.calendar_export_page;
        let created = request.body?.restart ? 0 : row.calendar_export_created_count;
        let updated = request.body?.restart ? 0 : row.calendar_export_updated_count;
        let skipped = request.body?.restart ? 0 : row.calendar_export_skipped_count;
        let complete = request.body?.restart ? false : row.calendar_export_complete;
        const previewRows = row.calendar_export_preview_rows;
        const profile = await pool!.query<{ time_zone: string }>("SELECT time_zone FROM departments WHERE id=$1", [dept]);
        const timeZone = profile.rows[0]?.time_zone;
        if (!timeZone) return reply.code(400).send({ error: "The location time zone is not configured." });
        if (request.body?.restart) await pool!.query("UPDATE elvanto_sync_settings SET calendar_export_page=0,calendar_export_created_count=0,calendar_export_updated_count=0,calendar_export_skipped_count=0,calendar_export_complete=FALSE,updated_at=now() WHERE department_id=$1", [dept]);
        const remoteEventList: JsonObject[] = []; let remoteTotal: number | null = null; let remoteComplete = false;
        const remoteStart = shiftDate(previewRows[0]?.date ?? new Date().toISOString().slice(0, 10), -1); const remoteEnd = shiftDate(previewRows.at(-1)?.date ?? new Date().toISOString().slice(0, 10), 1);
        for (let remotePage = 1; remotePage <= 200; remotePage += 1) {
          const remotePayload = await elvantoRequest(apiKey, "calendar/events/getAll", { page: remotePage, page_size: 1000, start: remoteStart, end: remoteEnd });
          const items = elvantoCollection(remotePayload, "events", "event"); remoteEventList.push(...items);
          const metadata = remotePayload.events as JsonObject | undefined; const reported = Number(metadata?.total); if (Number.isFinite(reported) && reported >= 0) remoteTotal = reported;
          if (!items.length || (remoteTotal !== null ? remoteEventList.length >= remoteTotal : items.length < 1000)) { remoteComplete = true; break; }
        }
        if (!remoteComplete) return reply.code(502).send({ error: "Could not verify the complete Elvanto Calendar list. No events were written." });
        const remoteById = new Map(remoteEventList.map((event) => [idOf(event), event]));
        const batch = previewRows.slice(page, page + 5);
        for (const item of batch) {
          if (item.action !== "create" && item.action !== "update") { skipped += 1; page += 1; continue; }
          const current = await pool!.query<{ updated_at: string }>("SELECT updated_at::text FROM service_events WHERE id=$1 AND department_id=$2 AND (source_system IS NULL OR (source_system='elvanto' AND source_id LIKE 'calendar-export:%'))", [item.eventId, dept]);
          if (!current.rowCount || current.rows[0].updated_at !== item.updatedAt) return reply.code(409).send({ error: "A local event changed after preview. Run a fresh Calendar export preview before writing." });
          const linkedRemoteId = item.sourceId as string | null;
          const remote = linkedRemoteId ? remoteById.get(linkedRemoteId) : undefined;
          if (linkedRemoteId && (!remote || calendarEventFingerprint(remote) !== item.remoteHash)) return reply.code(409).send({ error: "An Elvanto event changed or disappeared after preview. Run a fresh Calendar export preview." });
          if (!linkedRemoteId && remoteEventList.some((event) => elvantoEventDateInTimeZone(event, timeZone) === item.date && firstText(event.name, event.title).trim().toLocaleLowerCase() === String(item.title).trim().toLocaleLowerCase())) return reply.code(409).send({ error: "A matching Elvanto calendar event appeared after preview. Run a fresh Calendar export preview." });
          const body = { name: item.title, calendar_id: row.calendar_export_calendar_id, organizer: row.calendar_export_organizer_id, status: "private", start: item.start, end: item.end, all_day: item.isAllDay ? "yes" : "no", where: item.location, description: item.description };
          if (linkedRemoteId) {
            await elvantoRequest(apiKey, "calendar/events/edit", { id: linkedRemoteId, ...body });
            updated += 1;
          } else {
            const result = await elvantoRequest(apiKey, "calendar/events/create", body);
            const remoteId = idOf((result.event as JsonObject | undefined) ?? {});
            if (!remoteId) throw new Error("Elvanto did not return the ID of the created calendar event.");
            await pool!.query("UPDATE service_events SET source_system='elvanto',source_id=$3,updated_at=now() WHERE id=$1 AND department_id=$2 AND source_system IS NULL", [item.eventId, dept, `calendar-export:${remoteId}`]);
            created += 1;
          }
          page += 1;
        }
        complete = page >= previewRows.length;
        await pool!.query("UPDATE elvanto_sync_settings SET calendar_export_page=$2,calendar_export_created_count=$3,calendar_export_updated_count=$4,calendar_export_skipped_count=$5,calendar_export_complete=$6,last_sync_at=CASE WHEN $6 THEN now() ELSE last_sync_at END,last_sync_error=NULL,updated_at=now() WHERE department_id=$1", [dept, page, created, updated, skipped, complete]);
        return { calendarExport: { page, total: previewRows.length, created, updated, skipped, complete } };
      } catch (error) {
        await pool!.query("UPDATE elvanto_sync_settings SET last_sync_error=$2 WHERE department_id=$1", [dept, (error instanceof Error ? error.message : "Calendar export failed.").slice(0, 1000)]).catch(() => {});
        return reply.code(400).send({ error: error instanceof Error ? error.message : "Calendar export failed." });
      } finally {
        if (reserved) await pool!.query("UPDATE elvanto_sync_settings SET people_exporting=FALSE,people_export_started_at=NULL,updated_at=now() WHERE department_id=$1", [dept]).catch(() => {});
        elvantoCalendarExportRunning.delete(dept);
      }
    });
    routes.post<{ Body: { startDate: string; endDate: string } }>("/api/modules/sync/elvanto/calendar-preview", { schema: { body: { type: "object", additionalProperties: false, required: ["startDate", "endDate"], properties: { startDate: { type: "string", format: "date" }, endDate: { type: "string", format: "date" } } } } }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const row = await elvantoSettings(dept);
      if (!row) return reply.code(404).send({ error: "Connect Elvanto before previewing calendar events." });
      if (row.directions.calendar === "off" || row.directions.calendar === "smart_church_to_elvanto") return reply.code(400).send({ error: "Set Calendar direction to Elvanto → Smart Church or bidirectional before previewing an import." });
      const { startDate, endDate } = request.body;
      if (startDate > endDate) return reply.code(400).send({ error: "Calendar start date must be on or before the end date." });
      let apiKey: string;
      try { apiKey = decryptElvantoKey(row.encrypted_api_key); } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Reconnect Elvanto." }); }
      const lock = await pool!.query(`UPDATE elvanto_sync_settings SET calendar_importing=FALSE,calendar_import_started_at=NULL,calendar_preview_at=NULL,calendar_preview_complete=FALSE,calendar_preview_scanned_count=0,calendar_preview_total=NULL
        WHERE department_id=$1 AND people_importing=FALSE AND groups_importing=FALSE AND services_importing=FALSE AND people_flows_importing=FALSE AND (calendar_importing=FALSE OR calendar_import_started_at < now()-interval '15 minutes') RETURNING department_id`, [dept]);
      if (!lock.rowCount) return reply.code(409).send({ error: "An Elvanto import is running. Wait for it to finish before creating a Calendar preview." });
      const events: JsonObject[] = []; let total: number | null = null; let complete = false;
      for (let page = 1; page <= 200; page += 1) {
        const payload = await elvantoRequest(apiKey, "calendar/events/getAll", { page, page_size: 1000, start: startDate, end: endDate, fields: ["locations"] });
        const batch = elvantoCollection(payload, "events", "event"); events.push(...batch);
        const reported = Number((payload.events as JsonObject | undefined)?.total); if (Number.isFinite(reported) && reported >= 0) total = reported;
        if (!elvantoPageMatchesTotal(page, 1000, batch.length, total)) return reply.code(502).send({ error: "Elvanto returned a Calendar page that does not match its reported total. No import preview was saved." });
        if (total !== null) {
          if (events.length >= total) { complete = true; break; }
          if (!batch.length) break;
        } else if (batch.length < 1000) { complete = true; break; }
      }
      const local = await pool!.query<{ id: string; source_id: string | null; source_system: string | null; title: string; event_date: string; is_all_day: boolean; start_time: string | null; end_time: string | null; location: string | null; description: string | null; room: string | null }>("SELECT id,source_id,source_system,title,event_date::text,is_all_day,start_time::text,end_time::text,location,description,room FROM service_events WHERE department_id=$1", [dept]);
      const mapped = events.map(mapElvantoCalendarEvent).filter((event): event is NonNullable<typeof event> => Boolean(event));
      const bySource = new Map(local.rows.filter((event) => event.source_system === "elvanto" && event.source_id).map((event) => [event.source_id!, event]));
      const sourceIds = [...new Set(mapped.map((event) => event.sourceId))];
      const stateRows = sourceIds.length ? await pool!.query<{ source_id: string; baseline: JsonObject | null }>("SELECT source_id,baseline FROM elvanto_event_sync_state WHERE department_id=$1 AND area='calendar' AND source_id=ANY($2::text[])", [dept, sourceIds]) : { rows: [] as Array<{ source_id: string; baseline: JsonObject | null }> };
      const stateBySource = new Map(stateRows.rows.map((state) => [state.source_id, state]));
      const byTitleDate = new Map<string, typeof local.rows>();
      for (const event of local.rows) {
        const key = `${event.event_date}|${event.title.trim().toLocaleLowerCase()}`;
        byTitleDate.set(key, [...(byTitleDate.get(key) ?? []), event]);
      }
      const sample: Array<{ sourceId: string; title: string; date: string; action: string; changedFields: string[]; local?: ReturnType<typeof elvantoCalendarLocalSnapshot>; remote?: ReturnType<typeof elvantoCalendarSnapshot> }> = []; const seen = new Set<string>();
      const localConflicts: Array<{ sourceId: string; local: ReturnType<typeof elvantoCalendarLocalSnapshot>; remote: ReturnType<typeof elvantoCalendarSnapshot> }> = [];
      const seedBaselines: Array<{ sourceId: string; snapshot: ReturnType<typeof elvantoCalendarSnapshot> }> = [];
      const seenTitleDates = new Set<string>();
      let createCount = 0; let updateCount = 0; let alreadyLinkedCount = 0; let conflictCount = 0; let localConflictCount = 0; let invalidCount = 0;
      for (const event of mapped) {
        const linked = bySource.get(event.sourceId);
        const eventKey = `${event.date}|${event.title.trim().toLocaleLowerCase()}`;
        const titleConflict = seenTitleDates.has(eventKey) || (byTitleDate.get(eventKey) ?? []).some((owner) => owner.id !== linked?.id);
        let action: string;
        if (!event.title || !/^\d{4}-\d{2}-\d{2}$/.test(event.date) || !/^\d{2}:\d{2}$/.test(event.start)) { invalidCount += 1; action = "needs_review"; }
        else if (seen.has(event.sourceId)) { invalidCount += 1; action = "duplicate_source_id"; }
        else if (titleConflict) { conflictCount += 1; action = "review_event_conflict"; }
        else if (linked) { action = "already_linked"; }
        else { createCount += 1; action = "create"; }
        seen.add(event.sourceId);
        seenTitleDates.add(eventKey);
        let changedFields = action === "already_linked" && linked ? elvantoCalendarEventChanges(event, linked) : [];
        let localVersion: ReturnType<typeof elvantoCalendarLocalSnapshot> | undefined;
        let remoteVersion: ReturnType<typeof elvantoCalendarSnapshot> | undefined;
        if (action === "already_linked" && linked) {
          remoteVersion = elvantoCalendarSnapshot(event); localVersion = elvantoCalendarLocalSnapshot(linked);
          const baseline = stateBySource.get(event.sourceId)?.baseline;
          if (!baseline) {
            if (!changedFields.length) seedBaselines.push({ sourceId: event.sourceId, snapshot: remoteVersion });
            else { action = "review_baseline_missing"; localConflictCount += 1; localConflicts.push({ sourceId: event.sourceId, local: localVersion, remote: remoteVersion }); }
          } else {
            const localChanges = elvantoCalendarSnapshotChanges(baseline as ReturnType<typeof elvantoCalendarSnapshot>, linked);
            const remoteChanges = elvantoCalendarSnapshotChanges(remoteVersion, elvantoCalendarSnapshotAsLinked(baseline));
            changedFields = remoteChanges;
            if (localChanges.length && remoteChanges.length) { action = "review_local_conflict"; localConflictCount += 1; localConflicts.push({ sourceId: event.sourceId, local: localVersion, remote: remoteVersion }); }
            else if (remoteChanges.length) { action = "update"; updateCount += 1; }
            else { if (localChanges.length) action = "local_changes_kept"; alreadyLinkedCount += 1; }
          }
        }
        if (sample.length < 50) sample.push({ sourceId: event.sourceId, title: event.title, date: event.date, action, changedFields, ...(localVersion ? { local: localVersion } : {}), ...(remoteVersion ? { remote: remoteVersion } : {}) });
      }
      const saved = await pool!.query(`UPDATE elvanto_sync_settings SET calendar_preview_at=CASE WHEN $2 THEN now() ELSE NULL END,calendar_preview_complete=$2,calendar_preview_scanned_count=$3,calendar_preview_total=$4,calendar_preview_start_date=$5::date,calendar_preview_end_date=$6::date,
          calendar_import_page=1,calendar_import_total=NULL,calendar_import_created_count=0,calendar_import_updated_count=0,calendar_import_skipped_count=0,calendar_import_complete=FALSE,calendar_import_start_date=NULL,calendar_import_end_date=NULL
        WHERE department_id=$1 AND updated_at=$7 AND people_importing=FALSE AND groups_importing=FALSE AND services_importing=FALSE AND calendar_importing=FALSE AND people_flows_importing=FALSE AND (songs_importing=FALSE OR songs_import_started_at < now()-interval '15 minutes') AND (financial_importing=FALSE OR financial_import_started_at < now()-interval '15 minutes') AND (people_exporting=FALSE OR people_export_started_at < now()-interval '15 minutes') RETURNING department_id,calendar_preview_at`, [dept, complete, mapped.length, total, startDate, endDate, row.updated_at]);
      if (!saved.rowCount) return reply.code(409).send({ error: "Elvanto settings changed during the preview. Save the connection again and run a new preview." });
      const previewAt = saved.rows[0]?.calendar_preview_at;
      if (previewAt) {
        await pool!.query("DELETE FROM elvanto_event_sync_state WHERE department_id=$1 AND area='calendar' AND pending_remote IS NOT NULL", [dept]);
        for (const baseline of seedBaselines) await pool!.query("INSERT INTO elvanto_event_sync_state(department_id,area,source_id,baseline,updated_at) VALUES($1,'calendar',$2,$3::jsonb,now()) ON CONFLICT(department_id,area,source_id) DO UPDATE SET baseline=COALESCE(elvanto_event_sync_state.baseline,EXCLUDED.baseline),updated_at=now()", [dept, baseline.sourceId, JSON.stringify(baseline.snapshot)]);
        for (const conflict of localConflicts) await pool!.query("INSERT INTO elvanto_event_sync_state(department_id,area,source_id,pending_preview_at,pending_local,pending_remote,pending_remote_hash,resolution,updated_at) VALUES($1,'calendar',$2,$3,$4::jsonb,$5::jsonb,$6,NULL,now()) ON CONFLICT(department_id,area,source_id) DO UPDATE SET pending_preview_at=EXCLUDED.pending_preview_at,pending_local=EXCLUDED.pending_local,pending_remote=EXCLUDED.pending_remote,pending_remote_hash=EXCLUDED.pending_remote_hash,resolution=NULL,updated_at=now()", [dept, conflict.sourceId, previewAt, JSON.stringify(conflict.local), JSON.stringify(conflict.remote), elvantoCalendarSnapshotHash(conflict.remote)]);
      }
      await recordElvantoAudit(pool!, dept, "calendar", "preview", complete ? "complete" : "incomplete", { scanned: mapped.length, create: createCount, update: updateCount, unchanged: alreadyLinkedCount, conflicts: conflictCount + localConflictCount, invalid: invalidCount });
      return { scannedCount: mapped.length, reportedTotal: total, complete, startDate, endDate, createCount, updateCount, alreadyLinkedCount, conflictCount, localConflictCount, invalidCount, previewAt: previewAt ? new Date(previewAt).toISOString() : null, sample };
    });
    routes.get<{ Querystring: { offset?: number; limit?: number } }>("/api/modules/sync/elvanto/calendar-conflicts", { schema: { querystring: { type: "object", additionalProperties: false, properties: { offset: { type: "integer", minimum: 0, maximum: 200000 }, limit: { type: "integer", minimum: 1, maximum: 50 } } } } }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const settings = await elvantoSettings(dept);
      if (!settings?.calendar_preview_at || !settings.calendar_preview_complete || Date.now() - new Date(settings.calendar_preview_at).getTime() > 60 * 60 * 1000) return reply.code(409).send({ error: "Run a fresh complete Calendar preview before reviewing conflicts." });
      const offset = request.query.offset ?? 0; const limit = request.query.limit ?? 20;
      const [rows, count] = await Promise.all([
        pool!.query<{ source_id: string; pending_local: JsonObject; pending_remote: JsonObject; pending_remote_hash: string; resolution: "use_elvanto" | "keep_local" | null }>("SELECT source_id,pending_local,pending_remote,pending_remote_hash,resolution FROM elvanto_event_sync_state WHERE department_id=$1 AND area='calendar' AND pending_preview_at=$2 AND pending_remote IS NOT NULL ORDER BY source_id OFFSET $3 LIMIT $4", [dept, settings.calendar_preview_at, offset, limit]),
        pool!.query<{ total: number; unresolved: number }>("SELECT count(*)::int AS total,count(*) FILTER (WHERE resolution IS NULL)::int AS unresolved FROM elvanto_event_sync_state WHERE department_id=$1 AND area='calendar' AND pending_preview_at=$2 AND pending_remote IS NOT NULL", [dept, settings.calendar_preview_at]),
      ]);
      return { rows: rows.rows.map((row) => ({ sourceId: row.source_id, local: row.pending_local, remote: row.pending_remote, remoteHash: row.pending_remote_hash, resolution: row.resolution })), total: count.rows[0]?.total ?? 0, unresolved: count.rows[0]?.unresolved ?? 0, offset, limit };
    });
    routes.put<{ Body: { sourceId: string; previewAt: string; remoteHash: string; resolution: "use_elvanto" | "keep_local" } }>("/api/modules/sync/elvanto/calendar-conflicts", { schema: { body: { type: "object", additionalProperties: false, required: ["sourceId", "previewAt", "remoteHash", "resolution"], properties: { sourceId: { type: "string", minLength: 1, maxLength: 200 }, previewAt: { type: "string", format: "date-time" }, remoteHash: { type: "string", minLength: 1, maxLength: 10000 }, resolution: { type: "string", enum: ["use_elvanto", "keep_local"] } } } } }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const settings = await elvantoSettings(dept);
      if (!settings?.calendar_preview_at || !settings.calendar_preview_complete || new Date(settings.calendar_preview_at).toISOString() !== new Date(request.body.previewAt).toISOString() || Date.now() - new Date(settings.calendar_preview_at).getTime() > 60 * 60 * 1000 || settings.calendar_importing) return reply.code(409).send({ error: "The Calendar preview expired, changed, or an import is running. Run a fresh preview before resolving conflicts." });
      const updated = await pool!.query("UPDATE elvanto_event_sync_state SET resolution=$5,updated_at=now() WHERE department_id=$1 AND area='calendar' AND source_id=$2 AND pending_preview_at=$3 AND pending_remote_hash=$4 AND pending_remote IS NOT NULL RETURNING source_id", [dept, request.body.sourceId, settings.calendar_preview_at, request.body.remoteHash, request.body.resolution]);
      if (!updated.rowCount) return reply.code(409).send({ error: "This Calendar conflict changed after preview. Run a fresh preview and review it again." });
      await recordElvantoAudit(pool!, dept, "calendar", "preview", "conflict", { sourceId: request.body.sourceId, resolution: request.body.resolution });
      return { sourceId: request.body.sourceId, resolution: request.body.resolution };
    });
    routes.post<{ Body?: { restart?: boolean } }>("/api/modules/sync/elvanto/calendar-import", async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      if (elvantoCalendarImportRunning.has(dept)) return reply.code(409).send({ error: "A Calendar import is already running for this location." });
      const row = await elvantoSettings(dept);
      if (!row) return reply.code(404).send({ error: "Connect Elvanto before importing calendar events." });
      if (row.directions.calendar === "off" || row.directions.calendar === "smart_church_to_elvanto") return reply.code(400).send({ error: "Set Calendar direction to Elvanto → Smart Church or bidirectional before importing." });
      const previewTime = row.calendar_preview_at ? new Date(row.calendar_preview_at).getTime() : 0;
      if (!row.calendar_preview_complete || !previewTime || Date.now() - previewTime > 60 * 60 * 1000 || !row.calendar_preview_start_date || !row.calendar_preview_end_date) return reply.code(409).send({ error: "Run a complete Calendar preview first. Previews expire after one hour and after connection settings change." });
      const unresolvedConflicts = await pool!.query<{ count: number }>("SELECT count(*)::int AS count FROM elvanto_event_sync_state WHERE department_id=$1 AND area='calendar' AND pending_preview_at=$2 AND pending_remote IS NOT NULL AND resolution IS NULL", [dept, row.calendar_preview_at]);
      if ((unresolvedConflicts.rows[0]?.count ?? 0) > 0) return reply.code(409).send({ error: "Review every local Calendar conflict and choose whether to keep local values or use Elvanto values before importing." });
      let apiKey: string;
      try { apiKey = decryptElvantoKey(row.encrypted_api_key); } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Reconnect Elvanto." }); }
      elvantoCalendarImportRunning.add(dept); let reserved = false;
      try {
        const reservation = await pool!.query(`UPDATE elvanto_sync_settings SET calendar_importing=TRUE,calendar_import_started_at=now(),calendar_import_start_date=calendar_preview_start_date,calendar_import_end_date=calendar_preview_end_date,updated_at=now()
          WHERE department_id=$1 AND updated_at=$2 AND people_importing=FALSE AND groups_importing=FALSE AND services_importing=FALSE AND calendar_preview_complete=TRUE AND calendar_preview_at > now()-interval '1 hour' AND people_flows_importing=FALSE AND (songs_importing=FALSE OR songs_import_started_at < now()-interval '15 minutes') AND (financial_importing=FALSE OR financial_import_started_at < now()-interval '15 minutes') AND (people_exporting=FALSE OR people_export_started_at < now()-interval '15 minutes')
            AND (calendar_importing=FALSE OR calendar_import_started_at < now()-interval '15 minutes') RETURNING department_id`, [dept, row.updated_at]);
        if (!reservation.rowCount) return reply.code(409).send({ error: "The preview expired, settings changed, or another import is running. Run a fresh complete Calendar preview before importing." });
        reserved = true;
        const restart = Boolean(request.body?.restart); let page = restart ? 1 : row.calendar_import_page;
        let total = restart ? null : row.calendar_import_total; let created = restart ? 0 : row.calendar_import_created_count;
        let updated = restart ? 0 : row.calendar_import_updated_count; let skipped = restart ? 0 : row.calendar_import_skipped_count;
        let complete = restart ? false : row.calendar_import_complete;
        if (restart) await pool!.query("UPDATE elvanto_sync_settings SET calendar_import_page=1,calendar_import_total=NULL,calendar_import_created_count=0,calendar_import_updated_count=0,calendar_import_skipped_count=0,calendar_import_complete=FALSE,updated_at=now() WHERE department_id=$1", [dept]);
        const startDate = row.calendar_preview_start_date; const endDate = row.calendar_preview_end_date;
        for (let batchIndex = 0; batchIndex < 5 && !complete; batchIndex += 1) {
          const payload = await elvantoRequest(apiKey, "calendar/events/getAll", { page, page_size: 1000, start: startDate, end: endDate, fields: ["locations"] });
          const events = elvantoCollection(payload, "events", "event"); const reported = Number((payload.events as JsonObject | undefined)?.total); if (Number.isFinite(reported) && reported >= 0) total = reported;
          if (!elvantoPageMatchesTotal(page, 1000, events.length, total)) return reply.code(502).send({ error: "Elvanto returned a Calendar page that does not match its reported total. Import progress was not advanced." });
          const local = await pool!.query<{ id: string; source_id: string | null; source_system: string | null; title: string; event_date: string; is_all_day: boolean; start_time: string | null; end_time: string | null; location: string | null; description: string | null; room: string | null }>("SELECT id,source_id,source_system,title,event_date::text,is_all_day,start_time::text,end_time::text,location,description,room FROM service_events WHERE department_id=$1", [dept]);
          const bySource = new Map(local.rows.filter((event) => event.source_system === "elvanto" && event.source_id).map((event) => [event.source_id!, event]));
          const pageEvents = events.map(mapElvantoCalendarEvent).filter((event): event is NonNullable<typeof event> => Boolean(event));
          const sourceIds = [...new Set(pageEvents.map((event) => event.sourceId))];
          const syncStates = sourceIds.length ? await pool!.query<{ source_id: string; baseline: JsonObject | null; pending_preview_at: Date | string | null; pending_local: JsonObject | null; pending_remote_hash: string | null; resolution: "use_elvanto" | "keep_local" | null }>("SELECT source_id,baseline,pending_preview_at,pending_local,pending_remote_hash,resolution FROM elvanto_event_sync_state WHERE department_id=$1 AND area='calendar' AND source_id=ANY($2::text[])", [dept, sourceIds]) : { rows: [] as Array<{ source_id: string; baseline: JsonObject | null; pending_preview_at: Date | string | null; pending_local: JsonObject | null; pending_remote_hash: string | null; resolution: "use_elvanto" | "keep_local" | null }> };
          const stateBySource = new Map(syncStates.rows.map((state) => [state.source_id, state]));
          const occupied = new Map<string, typeof local.rows>();
          for (const event of local.rows) {
            const key = `${event.event_date}|${event.title.trim().toLocaleLowerCase()}`;
            occupied.set(key, [...(occupied.get(key) ?? []), event]);
          }
          const seen = new Set<string>(); let pageCreated = 0; let pageUpdated = 0; let pageSkipped = 0;
          const db = await pool!.connect();
          try {
            await db.query("BEGIN");
            for (const rawEvent of events) {
              const event = mapElvantoCalendarEvent(rawEvent);
              if (!event || !event.title || !/^\d{4}-\d{2}-\d{2}$/.test(event.date) || !/^\d{2}:\d{2}$/.test(event.start) || seen.has(event.sourceId)) { pageSkipped += 1; continue; }
              seen.add(event.sourceId); const linked = bySource.get(event.sourceId);
              if ((occupied.get(`${event.date}|${event.title.trim().toLocaleLowerCase()}`) ?? []).some((owner) => owner.id !== linked?.id)) { pageSkipped += 1; continue; }
              const values = [dept, event.title, event.date, event.isAllDay ?? false, event.start, event.end, event.location, event.description, event.room, JSON.stringify([]), JSON.stringify([]), event.sourceId];
              const remoteSnapshot = elvantoCalendarSnapshot(event);
              const state = stateBySource.get(event.sourceId);
              if (linked) {
                if (state?.pending_preview_at && new Date(state.pending_preview_at).toISOString() === new Date(row.calendar_preview_at!).toISOString()) {
                  if (elvantoCalendarSnapshotHash(remoteSnapshot) !== state.pending_remote_hash) throw new Error("Elvanto changed a calendar event after conflict review. Run a fresh complete Calendar preview.");
                  if (!state.pending_local || elvantoCalendarSnapshotHash(state.pending_local as ReturnType<typeof elvantoCalendarSnapshot>) !== elvantoCalendarSnapshotHash(elvantoCalendarLocalSnapshot(linked))) throw new Error("A local calendar event changed after conflict review. Run a fresh complete Calendar preview.");
                  if (!state.resolution) throw new Error("Review every local Calendar conflict before importing.");
                  if (state.resolution === "keep_local") {
                    await db.query("UPDATE elvanto_event_sync_state SET baseline=$4::jsonb,pending_preview_at=NULL,pending_local=NULL,pending_remote=NULL,pending_remote_hash=NULL,resolution=NULL,updated_at=now() WHERE department_id=$1 AND area='calendar' AND source_id=$2 AND pending_remote_hash=$3", [dept, event.sourceId, state.pending_remote_hash, JSON.stringify(remoteSnapshot)]);
                    pageSkipped += 1;
                    continue;
                  }
                } else {
                  const localChanges = state?.baseline ? elvantoCalendarSnapshotChanges(state.baseline as ReturnType<typeof elvantoCalendarSnapshot>, linked) : elvantoCalendarEventChanges(event, linked);
                  const remoteChanges = state?.baseline ? elvantoCalendarSnapshotChanges(remoteSnapshot, elvantoCalendarSnapshotAsLinked(state.baseline)) : elvantoCalendarEventChanges(event, linked);
                  if (localChanges.length && remoteChanges.length) throw new Error("A local Calendar event changed after preview. Run a fresh Calendar preview and review the conflict before importing.");
                  if (!remoteChanges.length) {
                    if (!state?.baseline && !localChanges.length) await db.query("INSERT INTO elvanto_event_sync_state(department_id,area,source_id,baseline,updated_at) VALUES($1,'calendar',$2,$3::jsonb,now()) ON CONFLICT(department_id,area,source_id) DO UPDATE SET baseline=COALESCE(elvanto_event_sync_state.baseline,EXCLUDED.baseline),updated_at=now()", [dept, event.sourceId, JSON.stringify(remoteSnapshot)]);
                    pageSkipped += 1;
                    continue;
                  }
                }
                const changed = await db.query("UPDATE service_events SET title=$3,kind='other',event_date=$4,is_all_day=$5,start_time=$6,end_time=$7,location=$8,description=$9,room=$10,source_system='elvanto',source_id=$11,updated_at=now() WHERE id=$1 AND department_id=$2 AND source_system='elvanto' RETURNING id", [linked.id, ...values.slice(0, 9), event.sourceId]);
                if (!changed.rowCount) { pageSkipped += 1; continue; } pageUpdated += 1;
                await db.query("INSERT INTO elvanto_event_sync_state(department_id,area,source_id,baseline,updated_at) VALUES($1,'calendar',$2,$3::jsonb,now()) ON CONFLICT(department_id,area,source_id) DO UPDATE SET baseline=EXCLUDED.baseline,pending_preview_at=NULL,pending_local=NULL,pending_remote=NULL,pending_remote_hash=NULL,resolution=NULL,updated_at=now()", [dept, event.sourceId, JSON.stringify(remoteSnapshot)]);
                const updatedEvent = { ...linked, title: event.title, event_date: event.date, is_all_day: event.isAllDay, start_time: event.start, end_time: event.end, location: event.location, description: event.description, room: event.room };
                const oldKey = `${linked.event_date}|${linked.title.trim().toLocaleLowerCase()}`;
                const eventKey = `${event.date}|${event.title.trim().toLocaleLowerCase()}`;
                occupied.set(oldKey, (occupied.get(oldKey) ?? []).filter((owner) => owner.id !== linked.id));
                occupied.set(eventKey, [...(occupied.get(eventKey) ?? []).filter((owner) => owner.id !== linked.id), updatedEvent]);
                bySource.set(event.sourceId, updatedEvent);
              } else {
                const inserted = await db.query<{ id: string }>("INSERT INTO service_events (id,department_id,title,kind,event_date,is_all_day,start_time,end_time,location,description,room,positions,time_plan,source_system,source_id) VALUES (gen_random_uuid(),$1,$2,'other',$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,'elvanto',$12) ON CONFLICT (department_id,source_system,source_id) WHERE source_system IS NOT NULL DO NOTHING RETURNING id", values);
                if (!inserted.rowCount) { pageSkipped += 1; continue; } pageCreated += 1;
                await db.query("INSERT INTO elvanto_event_sync_state(department_id,area,source_id,baseline,updated_at) VALUES($1,'calendar',$2,$3::jsonb,now()) ON CONFLICT(department_id,area,source_id) DO UPDATE SET baseline=EXCLUDED.baseline,updated_at=now()", [dept, event.sourceId, JSON.stringify(remoteSnapshot)]);
                const insertedEvent = { id: inserted.rows[0].id, source_id: event.sourceId, source_system: "elvanto", title: event.title, event_date: event.date, is_all_day: event.isAllDay, start_time: event.start, end_time: event.end, location: event.location, description: event.description, room: event.room };
                const eventKey = `${event.date}|${event.title.trim().toLocaleLowerCase()}`;
                occupied.set(eventKey, [...(occupied.get(eventKey) ?? []), insertedEvent]);
                bySource.set(event.sourceId, insertedEvent);
              }
            }
            created += pageCreated; updated += pageUpdated; skipped += pageSkipped; page += 1;
            complete = total !== null ? page > Math.max(1, Math.ceil(total / 1000)) : events.length < 1000;
            await db.query("UPDATE elvanto_sync_settings SET calendar_import_page=$2,calendar_import_total=$3,calendar_import_created_count=$4,calendar_import_updated_count=$5,calendar_import_skipped_count=$6,calendar_import_complete=$7,last_sync_at=CASE WHEN $7 THEN now() ELSE last_sync_at END,last_sync_error=NULL,updated_at=now() WHERE department_id=$1", [dept, page, total, created, updated, skipped, complete]);
            await db.query("INSERT INTO elvanto_sync_audit (department_id,area,action,outcome,details) VALUES ($1,'calendar','import','success',$2::jsonb)", [dept, JSON.stringify({ page: page - 1, nextPage: page, created: pageCreated, updated: pageUpdated, skipped: pageSkipped, complete })]);
            await db.query("COMMIT");
          } catch (error) { await db.query("ROLLBACK"); throw error; } finally { db.release(); }
          if (!events.length) break;
        }
        return { calendarImport: { page, total, created, updated, skipped, complete, startDate, endDate } };
      } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Calendar import failed." }); }
      finally {
        if (reserved) await pool!.query("UPDATE elvanto_sync_settings SET calendar_importing=FALSE,calendar_import_started_at=NULL,updated_at=now() WHERE department_id=$1", [dept]).catch(() => {});
        elvantoCalendarImportRunning.delete(dept);
      }
    });
    routes.put<{ Body: { apiKey?: string; directions: ElvantoDirections; financialEnabled: boolean } }>("/api/modules/sync/elvanto", {
      schema: { body: { type: "object", additionalProperties: false, required: ["directions", "financialEnabled"], properties: { apiKey: { type: "string", maxLength: 4096 }, directions: { type: "object", additionalProperties: false, required: [...elvantoAreas], properties: Object.fromEntries(elvantoAreas.map((area) => [area, { type: "string", enum: ["off", "bidirectional", "elvanto_to_smart_church", "smart_church_to_elvanto"] }])) }, financialEnabled: { type: "boolean" } } } },
    }, async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      let directions: ElvantoDirections;
      try { directions = normalizeElvantoDirections(request.body.directions); } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Choose valid sync directions." }); }
      for (const area of ["services", "financial"] as const) {
        if (directions[area] !== "off" && directions[area] !== "elvanto_to_smart_church") {
          return reply.code(400).send({ error: `The ${area} sync direction is read-only because Smart Church has no outbound writer for this data area. Choose Off or Elvanto to Smart Church.` });
        }
      }
      if (!request.body.financialEnabled && directions.financial !== "off") return reply.code(400).send({ error: "Enable the explicit financial data permission before selecting a financial sync direction." });
      const existing = await elvantoSettings(dept);
      let apiKey = request.body.apiKey?.trim();
      if (!apiKey && existing) try { apiKey = decryptElvantoKey(existing.encrypted_api_key); } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Reconnect Elvanto." }); }
      if (!apiKey) return reply.code(400).send({ error: "Enter an Elvanto API key." });
      try { await testElvantoConnection(apiKey); } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Elvanto connection failed." }); }
      let encryptedKey = existing?.encrypted_api_key;
      if (request.body.apiKey?.trim()) try { encryptedKey = encryptElvantoKey(apiKey); } catch (error) { return reply.code(503).send({ error: error instanceof Error ? error.message : "API key encryption is unavailable." }); }
      if (!encryptedKey) return reply.code(503).send({ error: "API key encryption is unavailable." });
      const result = await pool!.query(
        `INSERT INTO elvanto_sync_settings (department_id,encrypted_api_key,directions,financial_enabled,enabled,last_connected_at)
         VALUES ($1,$2,$3::jsonb,$4,false,now())
         ON CONFLICT (department_id) DO UPDATE SET encrypted_api_key=EXCLUDED.encrypted_api_key,directions=EXCLUDED.directions,financial_enabled=EXCLUDED.financial_enabled,last_connected_at=now(),last_sync_error=NULL,
          people_import_page=CASE WHEN $5 THEN 1 ELSE elvanto_sync_settings.people_import_page END,
          people_import_total=CASE WHEN $5 THEN NULL ELSE elvanto_sync_settings.people_import_total END,
          people_import_created_count=CASE WHEN $5 THEN 0 ELSE elvanto_sync_settings.people_import_created_count END,
          people_import_updated_count=CASE WHEN $5 THEN 0 ELSE elvanto_sync_settings.people_import_updated_count END,
          people_import_skipped_count=CASE WHEN $5 THEN 0 ELSE elvanto_sync_settings.people_import_skipped_count END,
          people_import_complete=CASE WHEN $5 THEN FALSE ELSE elvanto_sync_settings.people_import_complete END,
          people_import_last_completed_at=CASE WHEN $5 THEN NULL ELSE elvanto_sync_settings.people_import_last_completed_at END,
          groups_import_page=CASE WHEN $5 THEN 1 ELSE elvanto_sync_settings.groups_import_page END,
          groups_import_total=CASE WHEN $5 THEN NULL ELSE elvanto_sync_settings.groups_import_total END,
          groups_import_created_count=CASE WHEN $5 THEN 0 ELSE elvanto_sync_settings.groups_import_created_count END,
          groups_import_updated_count=CASE WHEN $5 THEN 0 ELSE elvanto_sync_settings.groups_import_updated_count END,
          groups_import_skipped_count=CASE WHEN $5 THEN 0 ELSE elvanto_sync_settings.groups_import_skipped_count END,
          groups_import_complete=CASE WHEN $5 THEN FALSE ELSE elvanto_sync_settings.groups_import_complete END,
          people_preview_at=NULL,people_preview_scanned_count=0,people_preview_total=NULL,people_preview_complete=FALSE,
          groups_preview_at=NULL,groups_preview_scanned_count=0,groups_preview_total=NULL,groups_preview_complete=FALSE,
          services_import_page=CASE WHEN $5 THEN 1 ELSE elvanto_sync_settings.services_import_page END,
          services_import_total=CASE WHEN $5 THEN NULL ELSE elvanto_sync_settings.services_import_total END,
          services_import_created_count=CASE WHEN $5 THEN 0 ELSE elvanto_sync_settings.services_import_created_count END,
          services_import_updated_count=CASE WHEN $5 THEN 0 ELSE elvanto_sync_settings.services_import_updated_count END,
          services_import_skipped_count=CASE WHEN $5 THEN 0 ELSE elvanto_sync_settings.services_import_skipped_count END,
          services_import_complete=CASE WHEN $5 THEN FALSE ELSE elvanto_sync_settings.services_import_complete END,
          calendar_import_page=CASE WHEN $5 THEN 1 ELSE elvanto_sync_settings.calendar_import_page END,
          calendar_import_total=CASE WHEN $5 THEN NULL ELSE elvanto_sync_settings.calendar_import_total END,
          calendar_import_created_count=CASE WHEN $5 THEN 0 ELSE elvanto_sync_settings.calendar_import_created_count END,
          calendar_import_updated_count=CASE WHEN $5 THEN 0 ELSE elvanto_sync_settings.calendar_import_updated_count END,
          calendar_import_skipped_count=CASE WHEN $5 THEN 0 ELSE elvanto_sync_settings.calendar_import_skipped_count END,
          calendar_import_complete=CASE WHEN $5 THEN FALSE ELSE elvanto_sync_settings.calendar_import_complete END,
          people_flows_import_page=CASE WHEN $5 THEN 1 ELSE elvanto_sync_settings.people_flows_import_page END,
          people_flows_import_total=CASE WHEN $5 THEN NULL ELSE elvanto_sync_settings.people_flows_import_total END,
          people_flows_import_created_count=CASE WHEN $5 THEN 0 ELSE elvanto_sync_settings.people_flows_import_created_count END,
          people_flows_import_updated_count=CASE WHEN $5 THEN 0 ELSE elvanto_sync_settings.people_flows_import_updated_count END,
          people_flows_import_skipped_count=CASE WHEN $5 THEN 0 ELSE elvanto_sync_settings.people_flows_import_skipped_count END,
          people_flows_import_complete=CASE WHEN $5 THEN FALSE ELSE elvanto_sync_settings.people_flows_import_complete END,
          songs_import_page=CASE WHEN $5 THEN 1 ELSE elvanto_sync_settings.songs_import_page END,songs_import_total=CASE WHEN $5 THEN NULL ELSE elvanto_sync_settings.songs_import_total END,songs_import_created_count=CASE WHEN $5 THEN 0 ELSE elvanto_sync_settings.songs_import_created_count END,songs_import_updated_count=CASE WHEN $5 THEN 0 ELSE elvanto_sync_settings.songs_import_updated_count END,songs_import_skipped_count=CASE WHEN $5 THEN 0 ELSE elvanto_sync_settings.songs_import_skipped_count END,songs_import_complete=CASE WHEN $5 THEN FALSE ELSE elvanto_sync_settings.songs_import_complete END,
          financial_import_page=CASE WHEN $5 THEN 1 ELSE elvanto_sync_settings.financial_import_page END,financial_import_total=CASE WHEN $5 THEN NULL ELSE elvanto_sync_settings.financial_import_total END,financial_import_created_count=CASE WHEN $5 THEN 0 ELSE elvanto_sync_settings.financial_import_created_count END,financial_import_updated_count=CASE WHEN $5 THEN 0 ELSE elvanto_sync_settings.financial_import_updated_count END,financial_import_skipped_count=CASE WHEN $5 THEN 0 ELSE elvanto_sync_settings.financial_import_skipped_count END,financial_import_complete=CASE WHEN $5 THEN FALSE ELSE elvanto_sync_settings.financial_import_complete END,
          songs_preview_at=NULL,songs_preview_ids='[]'::jsonb,songs_preview_fingerprint=NULL,songs_preview_complete=FALSE,songs_preview_count=0,financial_preview_at=NULL,financial_preview_ids='[]'::jsonb,financial_preview_fingerprints='{}'::jsonb,financial_preview_complete=FALSE,financial_preview_count=0,
          services_preview_at=NULL,services_preview_scanned_count=0,services_preview_total=NULL,services_preview_complete=FALSE,
          calendar_preview_at=NULL,calendar_preview_scanned_count=0,calendar_preview_total=NULL,calendar_preview_complete=FALSE,calendar_preview_start_date=NULL,calendar_preview_end_date=NULL,
          people_flows_preview_at=NULL,people_flows_preview_ids='[]'::jsonb,people_flows_preview_fingerprints='{}'::jsonb,people_flows_preview_complete=FALSE,people_flows_preview_count=0,
          people_export_preview_at=NULL,people_export_preview_rows='[]'::jsonb,people_export_page=0,people_export_created_count=0,people_export_updated_count=0,people_export_skipped_count=0,people_export_complete=FALSE,
          groups_export_preview_at=NULL,groups_export_preview_rows='[]'::jsonb,groups_export_page=0,groups_export_created_count=0,groups_export_updated_count=0,groups_export_added_members_count=0,groups_export_skipped_count=0,groups_export_complete=FALSE,
           calendar_export_preview_at=NULL,calendar_export_preview_rows='[]'::jsonb,calendar_export_page=0,calendar_export_created_count=0,calendar_export_updated_count=0,calendar_export_skipped_count=0,calendar_export_complete=FALSE,
          people_importing=FALSE,people_import_started_at=NULL,groups_importing=FALSE,groups_import_started_at=NULL,services_importing=FALSE,services_import_started_at=NULL,calendar_importing=FALSE,calendar_import_started_at=NULL,people_flows_importing=FALSE,people_flows_import_started_at=NULL,songs_importing=FALSE,songs_import_started_at=NULL,financial_importing=FALSE,financial_import_started_at=NULL,people_exporting=FALSE,people_export_started_at=NULL,updated_at=now()
         WHERE (elvanto_sync_settings.people_importing=FALSE OR elvanto_sync_settings.people_import_started_at < now()-interval '15 minutes')
           AND (elvanto_sync_settings.groups_importing=FALSE OR elvanto_sync_settings.groups_import_started_at < now()-interval '15 minutes')
           AND (elvanto_sync_settings.services_importing=FALSE OR elvanto_sync_settings.services_import_started_at < now()-interval '15 minutes')
           AND (elvanto_sync_settings.calendar_importing=FALSE OR elvanto_sync_settings.calendar_import_started_at < now()-interval '15 minutes')
           AND (elvanto_sync_settings.people_flows_importing=FALSE OR elvanto_sync_settings.people_flows_import_started_at < now()-interval '15 minutes')
           AND (elvanto_sync_settings.songs_importing=FALSE OR elvanto_sync_settings.songs_import_started_at < now()-interval '15 minutes') AND (elvanto_sync_settings.financial_importing=FALSE OR elvanto_sync_settings.financial_import_started_at < now()-interval '15 minutes') AND (elvanto_sync_settings.people_exporting=FALSE OR elvanto_sync_settings.people_export_started_at < now()-interval '15 minutes')
         RETURNING department_id`,
        [dept, encryptedKey, JSON.stringify(directions), request.body.financialEnabled, Boolean(request.body.apiKey?.trim())],
      );
      if (!result.rowCount) return reply.code(409).send({ error: "An Elvanto import is running. Wait for it to finish before changing settings." });
      if (request.body.apiKey?.trim()) {
        await pool!.query("DELETE FROM elvanto_people_sync_state WHERE department_id=$1", [dept]);
        await pool!.query("DELETE FROM elvanto_people_sync_baselines WHERE department_id=$1", [dept]);
      }
      return { saved: true, configured: true, directions, financialEnabled: request.body.financialEnabled };
    });
    routes.delete("/api/modules/sync/elvanto", async (request, reply) => {
      const dept = await department(request, reply, true); if (!dept) return reply;
      const result = await pool!.query("DELETE FROM elvanto_sync_settings WHERE department_id=$1 AND (people_importing=FALSE OR people_import_started_at < now()-interval '15 minutes') AND (groups_importing=FALSE OR groups_import_started_at < now()-interval '15 minutes') AND (services_importing=FALSE OR services_import_started_at < now()-interval '15 minutes') AND (calendar_importing=FALSE OR calendar_import_started_at < now()-interval '15 minutes') AND (people_flows_importing=FALSE OR people_flows_import_started_at < now()-interval '15 minutes') AND (songs_importing=FALSE OR songs_import_started_at < now()-interval '15 minutes') AND (financial_importing=FALSE OR financial_import_started_at < now()-interval '15 minutes') AND (people_exporting=FALSE OR people_export_started_at < now()-interval '15 minutes') RETURNING department_id", [dept]);
      if (!result.rowCount) {
        const existing = await elvantoSettings(dept);
        if (existing) return reply.code(409).send({ error: "An Elvanto import is running. Wait for it to finish before disconnecting Elvanto." });
      }
      return { disconnected: true };
    });
    }
    if (integration === "churchtools") {
    const startedAt = Date.now();
    let workerError: string | null = null;
    let timer: NodeJS.Timeout | null = null;
    const startWorker = () => {
      if (timer || !deps.activation.isEnabled()) return;
      timer = setInterval(() => {
      if (!pool || !isDatabaseReady()) return;
      void pool.query("SELECT department_id FROM churchtools_sync_settings WHERE enabled=true AND (last_sync_attempt_at IS NULL OR last_sync_attempt_at <= now() - make_interval(mins => sync_interval_minutes))").then(async (result) => {
        for (const row of result.rows) {
          if (!(await deps.isDepartmentWritable(row.department_id))) continue;
          try { await run(row.department_id); workerError = null; } catch (error) { workerError = error instanceof Error ? error.message : "ChurchTools worker sync failed."; }
        }
      }).catch(() => {});
      }, syncIntervalMs);
      timer.unref();
    };
    const stopWorker = () => { if (timer) clearInterval(timer); timer = null; };
    startWorker();
    const unsubscribe = deps.activation.onChange((enabled) => enabled ? startWorker() : stopWorker());
    routes.addHook("onClose", async () => { unsubscribe(); stopWorker(); });
    deps.workers.register("scheduler", () => ({ status: !deps.activation.isEnabled() ? "disabled" : timer ? pool && isDatabaseReady() ? "ready" : "waiting for database" : "stopped", error: workerError, uptimeSeconds: timer ? Math.floor((Date.now() - startedAt) / 1000) : null, memory: null }), startWorker);
    }
    if (integration === "elvanto") {
      const startedAt = Date.now();
      let timer: NodeJS.Timeout | null = null;
      let workerError: string | null = null;
      const startWorker = () => {
        if (timer || !deps.activation.isEnabled()) return;
        timer = setInterval(() => {
          if (!pool || !isDatabaseReady()) return;
          // Import/export jobs are initiated in the Elvanto module and use this provider's independent worker lifecycle.
          void pool.query("SELECT 1 FROM elvanto_sync_settings LIMIT 1").then(() => { workerError = null; }).catch((error) => { workerError = error instanceof Error ? error.message : "Elvanto worker health check failed."; });
        }, 60_000);
        timer.unref();
      };
      const stopWorker = () => { if (timer) clearInterval(timer); timer = null; };
      startWorker();
      const unsubscribe = deps.activation.onChange((enabled) => enabled ? startWorker() : stopWorker());
      routes.addHook("onClose", async () => { unsubscribe(); stopWorker(); });
      deps.workers.register("operations", () => ({ status: !deps.activation.isEnabled() ? "disabled" : timer ? pool && isDatabaseReady() ? "ready" : "waiting for database" : "stopped", error: workerError, uptimeSeconds: timer ? Math.floor((Date.now() - startedAt) / 1000) : null, memory: null }), startWorker);
    }
  });
}
