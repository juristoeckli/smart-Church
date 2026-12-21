import { validServicePlanHeading } from "@smart-church/contracts";
import { validWorshipArrangementDuration, validWorshipArrangementMetadata, validWorshipSongMetadata } from "./worship-catalog-metadata.js";
import { validWorshipCommentSnapshot } from "./worship-song-comments.js";
import { validWorshipSongCategorySnapshot, worshipSongCategorySnapshotTables } from "./worship-song-category-snapshot.js";
import { validWorshipSongSourceSnapshot } from "./worship-song-source-snapshot.js";
import { validEventFactSortOrder } from "./service-event-facts.js";
import { normalizeBuiltInFactKeys, normalizeFactDefinitionIds } from "./service-event-fact-selection.js";
import { normalizeEventTemplateDefaults } from "./service-event-template-defaults.js";
import { normalizeEventDescription } from "./service-event-description.js";
import { validDutyRequestHistorySnapshot } from "./event-staffing-request-history.js";
import { validDutyPreferenceSnapshot } from "./service-duty-preferences.js";
import { activeDutyCalendarSubscriptionsSnapshotQuery } from "./personal-duty-calendar.js";
import { validStaffingRoleDetailsSnapshot } from "./event-staffing-role-details.js";
import { normalizeWorshipArrangementDefaults } from "./worship-arrangement-defaults.js";
import { validStaffingCategorySnapshot } from "./event-staffing-categories.js";
import { validStaffingCandidateTagSnapshot } from "./event-staffing-candidate-tags.js";
import { validStoredAgendaTitle } from "./event-agenda-status.js";
import { validAgendaGroupColumns } from "./service-agenda-group-notes.js";
import { validTemplateMetadataSnapshot } from "./service-plan-template-metadata.js";
import { normalizeGuestAssigneeName } from "./event-guest-staffing.js";
import { validStaffingColumnPreferenceSnapshot } from "./event-staffing-column-preferences.js";
import { protectExistingStaffingRoleSubscriptions, staffingRoleSubscriptionsSnapshotQuery, staffingRoleSubscriptionsVersion,
  validStaffingRoleSubscriptionsSnapshot } from "./staffing-role-subscription-snapshot.js";
import { protectExistingGroupVisibility, validGroupVisibilitySnapshot } from "./group-visibility-snapshot.js";
import { assertCoreMfaExportAvailable, coreMfaColumns, coreMfaSnapshotVersion, hasCoreMfaFields, normalizeCoreMfaAccount,
  protectCoreMfaAccount, protectExistingCoreMfa, restoreExistingCoreMfa, verifyCoreMfaAccount, withoutCoreMfa } from "./core-mfa-replication.js";
import { collectCoreConfidentiality, coreConfidentialitySnapshotVersion, normalizeCoreConfidentiality,
  protectCoreConfidentiality, restoreCoreConfidentiality, validateCoreConfidentialityTarget, verifyCoreConfidentiality, type CoreConfidentialitySnapshot } from "./core-confidentiality-replication.js";
import { collectCorePrivacyConsent, corePrivacyConsentSnapshotVersion, coreConsentMetadataSnapshotVersion, normalizeCorePrivacyConsent,
  protectCorePrivacyConsent, readLocalPrivacyConsentRecords, restoreCorePrivacyConsent, validateCorePrivacyConsentTarget,
  verifyCorePrivacyConsent, type CorePrivacyConsentSnapshot } from "./core-privacy-consent-replication.js";
import { collectCoreGuardianSupport, coreGuardianSupportSnapshotVersion, normalizeCoreGuardianSupport,
  protectCoreGuardianSupport, readLocalGuardians, restoreCoreGuardians, restoreCoreSupportOperators, validateCoreGuardianSupportTarget,
  verifyCoreGuardianSupport, type CoreGuardianSupportSnapshot } from "./core-guardian-support-replication.js";
import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { registerPlatformReplicationAdapter, type ReplicationExportContext, type ReplicationRestoreContext } from "./modules/module-sdk.js";

const snapshotTableNames = [
  "contacts", "service_events", "event_staffing_request_history", "service_agenda_group_notes", "service_event_fact_definitions", "service_event_lifecycle_audit", "church_groups", "group_members", "group_visibility_grants", "church_teams", "team_members",
  "church_team_leaders", "bookable_resources", "resource_bookings", "group_meetings",
  "group_meeting_attendance", "event_volunteer_absences", "event_position_responses", "event_position_swap_requests", "event_attendance_checkins", "check_in_sessions", "check_in_label_templates", "check_in_pickup_authorizations", "worship_songs",
  "worship_song_arrangements", "worship_song_sources", "worship_arrangement_source_links", "worship_song_marks", "worship_song_comments", ...worshipSongCategorySnapshotTables, "service_plan_templates", "service_staffing_categories", "service_staffing_roles", "service_duty_preferences", "service_staffing_role_candidate_groups", "service_staffing_role_candidate_tags", "service_volunteer_qualifications", "contact_service_qualifications", "service_qualification_verification_history",
  "event_registrations", "event_registration_waitlist_notices", "event_cancellation_emails", "event_waitlist_promotion_emails", "event_participant_update_batches", "event_participant_update_deliveries", "open_duty_digest_subscriptions", "personal_duty_calendar_subscriptions", "department_memberships", "user_phone_numbers", "user_relationships", "app_users", "check_in_event_pickups", "service_staffing_column_preferences", "service_staffing_role_subscriptions",
] as const;
type SnapshotTable = typeof snapshotTableNames[number];
type CoreSnapshot = { version: number; sourceDepartmentId: string; department: { name: string; time_zone: string }; tables: Partial<Record<SnapshotTable, Array<Record<string, unknown>>>>; confidentiality?: CoreConfidentialitySnapshot; privacyConsent?: CorePrivacyConsentSnapshot; guardianSupport?: CoreGuardianSupportSnapshot };
type CoreAccountIdentity = Record<string, unknown> & { id: string; email: string | null; role: string; is_service_user: boolean; is_enabled: boolean };

const coreAccountColumns = [
  "id", "email", "username", "display_name", "password_hash", "must_change_password", "can_change_password", "birthday", "street",
  "street_number", "postal_code", "city", "date_time_format", "language", "language_is_custom", "created_at", "menu_preferences",
  "is_enabled", "is_service_user",
] as const;

function coreAccountBirthday(value:unknown,legacy:boolean):string|null|undefined {
  if(value===null)return null;
  let date=value;
  if(legacy&&(value instanceof Date||typeof value==="string"&&/^\d{4}-\d{2}-\d{2}T/.test(value))){
    const parsed=value instanceof Date?value:new Date(value);
    if(!Number.isFinite(parsed.getTime()))return undefined;
    // Older snapshots serialized pg DATE as a local-midnight Date. Recover
    // that civil date when the receiving timezone matches; otherwise use the
    // original ISO date component. Current snapshots always carry a DATE string.
    date=parsed.getHours()===0&&parsed.getMinutes()===0&&parsed.getSeconds()===0&&parsed.getMilliseconds()===0
      ? [String(parsed.getFullYear()).padStart(4,"0"),String(parsed.getMonth()+1).padStart(2,"0"),String(parsed.getDate()).padStart(2,"0")].join("-")
      : parsed.toISOString().slice(0,10);
  }
  if(typeof date!=="string"||!/^(?!0000-)\d{4}-\d{2}-\d{2}$/.test(date))return undefined;
  const parsed=new Date(date+"T00:00:00.000Z");
  return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===date?date:undefined;
}

function legacyCoreAccount(row: Record<string, unknown>) {
  const { is_enabled: _enabled, is_service_user: _serviceUser, ...account } = row;
  return account;
}

function activeSnapshotContacts(rows: ReadonlyArray<Record<string, unknown>> | undefined, departmentId: string) {
  return new Set((rows ?? []).flatMap(row =>
    row?.department_id === departmentId && row.archived_at == null && typeof row.id === "string" ? [row.id] : []));
}

function snapshotSiteContactIds(rows: ReadonlyArray<Record<string, unknown>> | undefined, departmentId: string) {
  return new Set((rows ?? []).flatMap(row =>
    row?.department_id === departmentId && typeof row.id === "string" ? [row.id] : []));
}

function normalizeTemplateResponsibleContacts(row: Record<string, unknown>, contacts: ReadonlySet<string>) {
  const defaults = normalizeEventTemplateDefaults(row.event_defaults);
  if (!defaults?.localResponsibleContactIds) return row;
  return { ...row, event_defaults: { ...defaults, localResponsibleContactIds: defaults.localResponsibleContactIds.filter(id => contacts.has(id)) } };
}

function normalizeResponsibleContacts(value: unknown, activeContacts: ReadonlySet<string>) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.flatMap(id => typeof id === "string" && activeContacts.has(id) ? [id] : []))];
}

function normalizeEventResponsibleContacts(row: Record<string, unknown>, activeContacts: ReadonlySet<string>, version = 45) {
  return {
    churchtools_responsible_contact_ids: normalizeResponsibleContacts(version >= 44 ? row.churchtools_responsible_contact_ids : undefined, activeContacts),
    additional_responsible_contact_ids: normalizeResponsibleContacts(version >= 45 ? row.additional_responsible_contact_ids : undefined, activeContacts),
  };
}

function validSnapshotTimestamp(timestamp: unknown, included: boolean) {
  if (!included) return timestamp == null;
  if (timestamp === null) return true;
  const value = timestamp instanceof Date ? timestamp : typeof timestamp === "string" ? new Date(timestamp) : null;
  return value !== null && Number.isFinite(value.getTime()) && (typeof timestamp !== "string" || timestamp === value.toISOString());
}

function validSongUsageReview(value: unknown, songIdsInScope: ReadonlySet<string>) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 3) return false;
  const { songIds, revision, reviewedAt } = value as Record<string, unknown>;
  const canonicalUuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
  if (typeof revision !== "string" || !canonicalUuid.test(revision) || typeof reviewedAt !== "string"
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(reviewedAt)) return false;
  const timestamp = new Date(reviewedAt);
  return Number.isFinite(timestamp.getTime()) && timestamp.toISOString() === reviewedAt
    && Array.isArray(songIds) && songIds.length <= 100 && songIds.length === new Set(songIds).size
    && songIds.every(id => typeof id === "string" && canonicalUuid.test(id) && songIdsInScope.has(id));
}

function validParticipantUpdateSnapshot(tables: CoreSnapshot["tables"], departmentId: string) {
  const batches = tables.event_participant_update_batches;
  const deliveries = tables.event_participant_update_deliveries;
  if (!Array.isArray(batches) || batches.length > 25000 || !Array.isArray(deliveries) || deliveries.length > 250000) return false;
  const eventIds = new Set((tables.service_events ?? []).filter(row => row?.department_id === departmentId).map(row => row.id));
  const batchIds = new Set<string>();
  const previewKeys = new Set<string>();
  const recipients = new Set<string>();
  const canonicalUuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
  const subjectControl = /[\u0000-\u001f\u007f]/u;
  const validText = (value: unknown, maxLength: number) => typeof value === "string" && Boolean(value.trim())
    && Array.from(value).length <= maxLength && !value.includes("\0");

  for (const row of batches) {
    if (!row || Object.keys(row).length !== 8 || row.department_id !== departmentId
      || typeof row.id !== "string" || !canonicalUuid.test(row.id) || batchIds.has(row.id)
      || !eventIds.has(row.event_id)
      || !validText(row.subject, 120) || subjectControl.test(String(row.subject)) || !validText(row.body, 2000)
      || (row.audience !== "registered" && row.audience !== "waitlisted" && row.audience !== "both")
      || row.created_at === null || !validSnapshotTimestamp(row.created_at, true)
      || typeof row.preview_key !== "string" || !/^[0-9a-f]{64}$/.test(row.preview_key)) return false;
    const preview = `${row.event_id}:${row.preview_key}`;
    if (previewKeys.has(preview)) return false;
    previewKeys.add(preview);
    batchIds.add(row.id);
  }

  for (const row of deliveries) {
    if (!row || Object.keys(row).length !== 5 || row.department_id !== departmentId
      || typeof row.batch_id !== "string" || !batchIds.has(row.batch_id)
      || typeof row.recipient_email !== "string" || Array.from(row.recipient_email).length > 254
      || row.recipient_email.toLowerCase() !== row.recipient_email || !/^[^@\s\u0000-\u001f\u007f]+@[^@\s\u0000-\u001f\u007f]+$/u.test(row.recipient_email)
      || typeof row.status !== "string" || !["pending", "claimed", "sent", "skipped", "uncertain"].includes(row.status)
      || (row.status === "sent" ? row.sent_at === null || !validSnapshotTimestamp(row.sent_at, true) : row.sent_at !== null)) return false;
    const recipient = row.batch_id + ":" + row.recipient_email;
    if (recipients.has(recipient)) return false;
    recipients.add(recipient);
  }
  return true;
}

const pinVersion = 102;

function normalizeContactPin(row: Record<string, unknown>, version: number, department: string, open?: (value: string) => string) {
  const { sealedPin, ...contact } = row;
  let { map_latitude: lat, map_longitude: lon } = contact;
  if (version < pinVersion) {
    if (lat != null || lon != null || sealedPin !== undefined) throw new Error("Unexpected legacy location.");
    lat = lon = null;
  } else if (open) {
    if (typeof sealedPin !== "string" || lat !== undefined || lon !== undefined) throw new Error("Unprotected contact location.");
    const pin = JSON.parse(open(sealedPin));
    if (pin.kind !== "contact-pin" || pin.department !== department || pin.id !== row.id) throw new Error("Incorrect location owner.");
    lat = pin.lat;
    lon = pin.lon;
  } else if (sealedPin !== undefined) throw new Error("Unexpected location envelope.");
  if (lat !== null || lon !== null) {
    if (row.department_id !== department || typeof lat !== "number" || typeof lon !== "number"
      || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat)>90 || Math.abs(lon)>180) throw new Error("Invalid contact location.");
  }
  return { ...contact, map_latitude: lat, map_longitude: lon, postal_address: row.postal_address ?? {}, archived_at: row.archived_at ?? null };
}

async function protectExistingPins(client: Pick<PoolClient, "query">, department: string, version: number) {
  if (version < pinVersion && (await client.query("SELECT 1 FROM contacts WHERE department_id=$1 AND map_latitude IS NOT NULL LIMIT 1",[department])).rowCount)
    throw new Error("A legacy snapshot cannot replace existing People map locations.");
}

function normalizeSnapshot(input: unknown, openDutyCalendarHash?: (envelope: string) => string): CoreSnapshot | null {
  if (!input || typeof input !== "object") return null;
  const snapshot = input as CoreSnapshot;
  if (!Number.isInteger(snapshot.version) || snapshot.version < 1 || snapshot.version > pinVersion || !snapshot.department || !snapshot.tables || !Array.isArray(snapshot.tables.contacts) || !Array.isArray(snapshot.tables.service_events) || !Array.isArray(snapshot.tables.church_groups)) return null;
  if (snapshot.version >= 38 && !Array.isArray(snapshot.tables.check_in_label_templates)) return null;
  if (snapshot.version >= 39 && snapshot.tables.check_in_label_templates?.some(row =>
    !Array.isArray(row.pickup_tag_ids) || row.pickup_tag_ids.length > 50 ||
    new Set(row.pickup_tag_ids).size !== row.pickup_tag_ids.length ||
    row.pickup_tag_ids.some(id => typeof id !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)),
  )) return null;
  const tables = Object.fromEntries(snapshotTableNames.map((table) => [table, Array.isArray(snapshot.tables[table]) ? snapshot.tables[table] : []])) as CoreSnapshot["tables"];
  if (snapshot.version >= 48 && !Array.isArray(snapshot.tables.event_cancellation_emails)) return null;
  if (snapshot.version < 48 && tables.event_cancellation_emails?.length) return null;
  if (snapshot.version >= 50 && !Array.isArray(snapshot.tables.event_waitlist_promotion_emails)) return null;
  if (snapshot.version < 50 && tables.event_waitlist_promotion_emails?.length) return null;
  if (snapshot.version >= 89) {
    if (!validParticipantUpdateSnapshot(snapshot.tables, snapshot.sourceDepartmentId)) return null;
  } else if (tables.event_participant_update_batches?.length || tables.event_participant_update_deliveries?.length) return null;
  const dutyDigestRows = tables.open_duty_digest_subscriptions ?? [];
  if (snapshot.version >= 55 && !Array.isArray(snapshot.tables.open_duty_digest_subscriptions)) return null;
  if (snapshot.version < 55 && dutyDigestRows.length) return null;
  const memberIds = new Set((tables.department_memberships ?? []).filter(row => row?.department_id === snapshot.sourceDepartmentId).map(row => row.user_id));
  if (!validGroupVisibilitySnapshot(snapshot.tables.church_groups, snapshot.tables.group_visibility_grants,
    snapshot.version, snapshot.sourceDepartmentId, memberIds)) return null;
  if (snapshot.version >= 80) {
    if (!validStaffingColumnPreferenceSnapshot(snapshot.tables.service_staffing_column_preferences, snapshot.sourceDepartmentId, memberIds)) return null;
  } else if (tables.service_staffing_column_preferences?.length) return null;
  if (snapshot.version >= 72) {
    const accounts = tables.app_users ?? [];
    const accountIds = new Set<string>();
    const columns = snapshot.version >= coreMfaSnapshotVersion ? [...coreAccountColumns, ...coreMfaColumns] : coreAccountColumns;
    for (const account of accounts) {
      if (!account || Object.keys(account).length !== columns.length
        || columns.some(column => !Object.hasOwn(account, column))
        || typeof account.id !== "string" || accountIds.has(account.id)
        || typeof account.is_enabled !== "boolean" || typeof account.is_service_user !== "boolean") return null;
      accountIds.add(account.id);
    }
    if (!Array.isArray(snapshot.tables.app_users) || !Array.isArray(snapshot.tables.department_memberships)
      || accountIds.size !== memberIds.size || tables.department_memberships?.some(row => !row || row.department_id !== snapshot.sourceDepartmentId
        || typeof row.user_id !== "string" || !accountIds.has(row.user_id))) return null;
    if (snapshot.version >= coreMfaSnapshotVersion) {
      try { tables.app_users = accounts.map(account => normalizeCoreMfaAccount(account, openDutyCalendarHash)); }
      catch { return null; }
    }
  } else {
    if ((tables.app_users ?? []).some(row => row && hasCoreMfaFields(row))) return null;
    tables.app_users = (tables.app_users ?? []).map(row => row ? legacyCoreAccount(row) : row);
  }
  if(tables.app_users){
    for(const account of tables.app_users){
      if(!account||!Object.hasOwn(account,"birthday"))continue;
      const birthday=coreAccountBirthday(account.birthday,snapshot.version<coreGuardianSupportSnapshotVersion);
      if(birthday===undefined)return null;
      account.birthday=birthday;
    }
  }
  let confidentiality: CoreConfidentialitySnapshot | undefined;
  if (snapshot.version >= coreConfidentialitySnapshotVersion) {
    try { confidentiality = normalizeCoreConfidentiality(snapshot.confidentiality, snapshot.sourceDepartmentId, tables.app_users ?? [], openDutyCalendarHash); }
    catch { return null; }
  } else if (Object.hasOwn(snapshot, "confidentiality")) return null;
  let privacyConsent: CorePrivacyConsentSnapshot | undefined;
  if (snapshot.version >= corePrivacyConsentSnapshotVersion) {
    try { privacyConsent = normalizeCorePrivacyConsent(snapshot.privacyConsent,snapshot.sourceDepartmentId,tables.contacts ?? [],tables.app_users ?? [],openDutyCalendarHash,snapshot.version>=coreConsentMetadataSnapshotVersion); }
    catch { return null; }
  } else if (Object.hasOwn(snapshot,"privacyConsent")) return null;
  let guardianSupport: CoreGuardianSupportSnapshot | undefined;
  if (snapshot.version >= coreGuardianSupportSnapshotVersion) {
    try { guardianSupport = normalizeCoreGuardianSupport(snapshot.guardianSupport,snapshot.sourceDepartmentId,tables.contacts ?? [],tables.app_users ?? [],tables.department_memberships ?? [],openDutyCalendarHash); }
    catch { return null; }
  } else if (Object.hasOwn(snapshot,"guardianSupport")) return null;
  const digestUserIds = new Set();
  for (const row of dutyDigestRows) {
    if (!row || row.department_id !== snapshot.sourceDepartmentId || !memberIds.has(row.user_id) || digestUserIds.has(row.user_id)
      || !Array.isArray(row.group_ids) || row.group_ids.length > 20
      || row.group_ids.some(id => typeof id !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))
      || new Set(row.group_ids).size !== row.group_ids.length
      || [row.processed_week, row.attempt_week].some(value => value !== null && (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)))
      || (row.next_attempt_at !== null && ((typeof row.next_attempt_at !== "string" && !(row.next_attempt_at instanceof Date))
        || !Number.isFinite(new Date(row.next_attempt_at).getTime())))
      || typeof row.attempt_count !== "number" || !Number.isInteger(row.attempt_count) || row.attempt_count < 0 || row.attempt_count > 5) return null;
    digestUserIds.add(row.user_id);
  }
  const subscriptionRows = tables.personal_duty_calendar_subscriptions ?? [];
  if (snapshot.version >= 71 && !Array.isArray(snapshot.tables.personal_duty_calendar_subscriptions)) return null;
  if (snapshot.version < 71 && subscriptionRows.length) return null;
  if (subscriptionRows.length) {
    const activeContacts = activeSnapshotContacts(tables.contacts, snapshot.sourceDepartmentId);
    const accountIds = new Set((tables.app_users ?? []).map(row => row?.id));
    const contactByUser = new Map((tables.department_memberships ?? [])
      .filter(row => row?.department_id === snapshot.sourceDepartmentId).map(row => [row.user_id, row.contact_id]));
    const users = new Set<string>();
    const hashes = new Set<string>();
    const subscriptions = [];
    for (const row of subscriptionRows) {
      if (!row || Object.keys(row).length !== 4 || row.department_id !== snapshot.sourceDepartmentId
        || typeof row.user_id !== "string" || typeof row.contact_id !== "string"
        || !accountIds.has(row.user_id) || contactByUser.get(row.user_id) !== row.contact_id
        || !activeContacts.has(row.contact_id) || users.has(row.user_id)) return null;
      let hash = row.token_hash;
      if (openDutyCalendarHash) {
        if (!hash || typeof hash !== "object" || !("sealed" in hash) || typeof hash.sealed !== "string"
          || hash.sealed.length > 64 * 1024) return null;
        hash = openDutyCalendarHash(hash.sealed);
      }
      if (typeof hash !== "string" || !/^[0-9a-f]{64}$/.test(hash) || hashes.has(hash)) return null;
      subscriptions.push({ department_id: row.department_id, user_id: row.user_id, contact_id: row.contact_id, token_hash: hash });
      users.add(row.user_id);
      hashes.add(hash);
    }
    tables.personal_duty_calendar_subscriptions = subscriptions;
  }
  const categories = tables.service_staffing_categories ?? [];
  if (snapshot.version >= 63 && !Array.isArray(snapshot.tables.service_staffing_categories)) return null;
  if (snapshot.version < 63 && categories.length) return null;
  const categoryKeys = new Set<unknown>();
  for (const category of categories) {
    if (!category || !validStaffingCategorySnapshot(category, snapshot.sourceDepartmentId) || categoryKeys.has(category.category_key)) return null;
    categoryKeys.add(category.category_key);
  }
  const roleRows = tables.service_staffing_roles ?? [];
  const roleIds = new Set<string>();
  const roleUuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  if (snapshot.version >= 47 && !Array.isArray(snapshot.tables.service_staffing_roles)) return null;
  if (snapshot.version < 47 && roleRows.length) return null;
  for (const role of roleRows) {
    if (!role || role.department_id !== snapshot.sourceDepartmentId || typeof role.id !== "string" || !roleUuid.test(role.id)
      || typeof role.name !== "string" || !role.name.trim() || role.name.length > 80
      || typeof role.category !== "string" || role.category.length > 80 || typeof role.event_chat_allowed !== "boolean"
      || (snapshot.version >= 56 && typeof role.duty_reminder_email_enabled !== "boolean")
      || (snapshot.version >= 57 && typeof role.self_decline_allowed !== "boolean")
      || (snapshot.version >= 58 && typeof role.live_run_sheet_allowed !== "boolean")
      || (snapshot.version >= 81 ? typeof role.only_assign_from_groups !== "boolean" : role.only_assign_from_groups === true)
      || (snapshot.version >= 82 ? typeof role.send_service_request_emails !== "boolean" : role.send_service_request_emails === false)
      || (snapshot.version >= 83 ? typeof role.volunteer_swap_allowed !== "boolean" : role.volunteer_swap_allowed === false)
      || (snapshot.version >= 85 ? typeof role.allow_comment_on_confirmation !== "boolean" : role.allow_comment_on_confirmation === true)
      || (snapshot.version >= 84 ? typeof role.allow_self_claim !== "boolean" : role.allow_self_claim === true)
      || (snapshot.version >= 70 && !validStaffingRoleDetailsSnapshot(role))) return null;
    const id = role.id.toLowerCase();
    if (roleIds.has(id)) return null;
    roleIds.add(id);
  }
  if (!validStaffingRoleSubscriptionsSnapshot(snapshot.tables.service_staffing_role_subscriptions, snapshot.version,
    snapshot.sourceDepartmentId, memberIds, roleIds)) return null;
  tables.service_staffing_roles = roleRows.map(role => ({ ...role, duty_reminder_email_enabled: role.duty_reminder_email_enabled ?? false,
    self_decline_allowed: role.self_decline_allowed ?? true,
    live_run_sheet_allowed: snapshot.version >= 58 && role.live_run_sheet_allowed === true,
    only_assign_from_groups: snapshot.version >= 81 && role.only_assign_from_groups === true,
    send_service_request_emails: snapshot.version < 82 || role.send_service_request_emails === true,
    volunteer_swap_allowed: snapshot.version < 83 || role.volunteer_swap_allowed === true,
    allow_comment_on_confirmation: snapshot.version >= 85 && role.allow_comment_on_confirmation === true,
    allow_self_claim: snapshot.version >= 84 && role.allow_self_claim === true,
    description: snapshot.version >= 70 ? role.description : "",
    sort_order: snapshot.version >= 70 ? role.sort_order : null,
    calendar_title_addition: snapshot.version >= 70 ? role.calendar_title_addition : "",
  }));
  if (snapshot.version >= 68) {
    if (!validDutyPreferenceSnapshot(snapshot.tables.service_duty_preferences, snapshot.sourceDepartmentId,
      tables.contacts ?? [], tables.service_staffing_roles)) return null;
  } else if (tables.service_duty_preferences?.length) return null;
  if (snapshot.version >= 70) {
    if (!validStaffingCandidateTagSnapshot(snapshot.tables.service_staffing_role_candidate_tags, snapshot.sourceDepartmentId, roleIds)) return null;
  } else if (tables.service_staffing_role_candidate_tags?.length) return null;
  const candidateLinks = tables.service_staffing_role_candidate_groups ?? [];
  if (snapshot.version >= 54 && !Array.isArray(snapshot.tables.service_staffing_role_candidate_groups)) return null;
  if (snapshot.version < 54 && candidateLinks.length) return null;
  const candidateGroupIds = new Set(snapshot.tables.church_groups.flatMap(group =>
    group?.department_id === snapshot.sourceDepartmentId && typeof group.id === "string" ? [group.id.toLowerCase()] : []));
  const groupsByRole = new Map<string, Set<string>>();
  for (const link of candidateLinks) {
    if (!link || link.department_id !== snapshot.sourceDepartmentId
      || typeof link.staffing_role_id !== "string" || !roleIds.has(link.staffing_role_id.toLowerCase())
      || (snapshot.version >= 84 ? typeof link.self_claim_allowed !== "boolean" : link.self_claim_allowed === true)
      || typeof link.group_id !== "string" || !candidateGroupIds.has(link.group_id.toLowerCase())) return null;
    const roleId = link.staffing_role_id.toLowerCase();
    const groupId = link.group_id.toLowerCase();
    const linked = groupsByRole.get(roleId) ?? new Set<string>();
    if (linked.has(groupId) || linked.size >= 20) return null;
    linked.add(groupId);
    groupsByRole.set(roleId, linked);
  }
  tables.service_staffing_role_candidate_groups = candidateLinks.map(link => ({
    ...link, self_claim_allowed: snapshot.version >= 84 && link.self_claim_allowed === true,
  }));
  if (snapshot.version >= 76 && !Array.isArray(snapshot.tables.service_event_fact_definitions)) return null;
  const factDefinitions = tables.service_event_fact_definitions ?? [];
  if (factDefinitions.some(row => !row || (snapshot.version >= 77
    ? row.department_id !== snapshot.sourceDepartmentId || !validEventFactSortOrder(row.sort_order)
    : row.sort_order != null))) return null;
  tables.service_event_fact_definitions = factDefinitions.map(row => ({ ...row, sort_order: row.sort_order ?? null }));
  const siteFactIds = new Set(factDefinitions.flatMap(row =>
    row?.department_id === snapshot.sourceDepartmentId && typeof row.id === "string" ? [row.id] : []));
  const factIdsInScope = (value: unknown) => {
    const ids = normalizeFactDefinitionIds(value);
    return ids !== undefined && JSON.stringify(ids) === JSON.stringify(value) && (!ids || ids.every(id => siteFactIds.has(id)));
  };
  const templates = tables.service_plan_templates ?? [];
  if (snapshot.version >= 66 && !Array.isArray(snapshot.tables.service_plan_templates)) return null;
  if (templates.some(row => !row || (snapshot.version >= 66
    ? row.department_id !== snapshot.sourceDepartmentId || !validTemplateMetadataSnapshot(row)
    : row.calendar_id != null || Boolean(row.sermon_series)))) return null;
  if (templates.some(row => snapshot.version >= 67
    ? normalizeEventTemplateDefaults(row.event_defaults) === undefined ||
      (row.event_defaults !== null && canonical(normalizeEventTemplateDefaults(row.event_defaults)) !== canonical(row.event_defaults))
    : row.event_defaults != null)) return null;
  const siteContactIds = snapshotSiteContactIds(tables.contacts, snapshot.sourceDepartmentId);
  if (templates.some(row => {
    const defaults = normalizeEventTemplateDefaults(row.event_defaults);
    return snapshot.version < 78
      ? defaults?.localResponsibleContactIds !== undefined || defaults?.delegateStaffing !== undefined
      : defaults?.localResponsibleContactIds?.some(id => !siteContactIds.has(id));
  })) return null;
  if (templates.some(row => {
    const defaults = row.event_defaults as { factDefinitionIds?: unknown; builtInFactKeys?: unknown } | null | undefined;
    if (snapshot.version < 76) return defaults?.factDefinitionIds !== undefined || defaults?.builtInFactKeys !== undefined;
    return defaults?.factDefinitionIds !== undefined && !factIdsInScope(defaults.factDefinitionIds);
  })) return null;
  if (snapshot.version < 93 && templates.some(row => {
    const defaults = row.event_defaults;
    return defaults && typeof defaults === "object" && Object.hasOwn(defaults, "descriptionMarkdown");
  })) return null;
  tables.service_plan_templates = templates.map(row => ({ ...row, calendar_id: row.calendar_id ?? null,
    sermon_series: row.sermon_series ?? "", event_defaults: row.event_defaults ?? null }));
  for (const row of [...snapshot.tables.service_events, ...tables.service_plan_templates ?? []]) {
    if (!Array.isArray(row?.positions)) continue;
    for (const position of row.positions) {
      const id: unknown = position?.staffingRoleId;
      if (id !== undefined && (row.department_id !== snapshot.sourceDepartmentId || typeof id !== "string" || !roleIds.has(id.toLowerCase()))) return null;
    }
  }
  function invalidHeadingRows(plan: unknown, owner: unknown) {
    return Array.isArray(plan) && plan.some(item => item && typeof item === "object"
      && (Object.hasOwn(item, "isSectionHeading") || Object.hasOwn(item, "sectionDurationSeconds"))
      && (snapshot.version < 92 || owner !== snapshot.sourceDepartmentId || !validServicePlanHeading(item)));
  }
  if (snapshot.tables.service_events.some(row => invalidHeadingRows(row?.time_plan, row?.department_id))
    || tables.service_plan_templates.some(row => invalidHeadingRows(row?.items, row?.department_id))) return null;
  if (tables.service_plan_templates.some(row => Array.isArray(row.positions) && row.positions.some(position => position?.guestAssigneeName !== undefined))) return null;
  for (const event of snapshot.tables.service_events) {
    if (!Array.isArray(event?.positions)) continue;
    for (const position of event.positions) {
      const name: unknown = position?.guestAssigneeName;
      if (name === undefined) continue;
      if (!name || normalizeGuestAssigneeName(name) !== name || event.department_id !== snapshot.sourceDepartmentId || event.source_system
        || position.contactId || position.qualificationIds?.length || position.churchToolsManaged || position.churchToolsAgendaGroup
        || position.churchToolsStaffingRef || position.sourceAssignmentId || position.sourceAssigneeName || position.sourcePastorName
        || position.sourceResponseStatus) return null;
    }
  }
  const eventIds = new Set(snapshot.tables.service_events.map(row => row?.id));
  if (snapshot.version >= 40 && (!Array.isArray(snapshot.tables.event_position_swap_requests)
    || snapshot.tables.event_position_swap_requests.some(row => !row || typeof row !== "object" || !("target_event_id" in row)
      || !eventIds.has(row.event_id) || (row.target_event_id !== null
        && (row.target_event_id === row.event_id || !eventIds.has(row.target_event_id)))))) return null;
  tables.event_position_swap_requests = (tables.event_position_swap_requests ?? []).map(row => ({
    ...row, target_event_id: snapshot.version < 40 ? null : row.target_event_id,
  }));
  tables.check_in_label_templates = (tables.check_in_label_templates ?? []).map(row => ({ ...row, pickup_tag_ids: row.pickup_tag_ids ?? [] }));
  tables.event_registrations = (tables.event_registrations ?? []).map((row) => ({ ...row, cancellation_token_hash: row.cancellation_token_hash ?? null, additional_attendee: row.additional_attendee ?? false, party_id: row.party_id ?? null, answer_snapshot: row.answer_snapshot ?? [], promotion_email_opted_in_at: row.promotion_email_opted_in_at ?? null }));
  tables.resource_bookings = (tables.resource_bookings ?? []).map((row) => ({ ...row, is_intake_request: row.is_intake_request ?? false, subtitle: row.subtitle ?? "", description: row.description ?? "", beneficiary_contact_id: row.beneficiary_contact_id ?? null }));
  tables.bookable_resources = (tables.bookable_resources ?? []).map((row) => ({ ...row, intake_only: row.intake_only ?? false, calendar_required: row.calendar_required ?? false, manager_booking_only: row.manager_booking_only ?? false, visibility_group_id: row.visibility_group_id ?? null, responsible_user_id: row.responsible_user_id ?? null }));
  if (snapshot.version >= 53 && !Array.isArray(snapshot.tables.service_qualification_verification_history)) return null;
  if (snapshot.version < 53 && tables.service_qualification_verification_history?.length) return null;
  const qualificationDefinitions = tables.service_volunteer_qualifications ?? [];
  if (qualificationDefinitions.some(row => !row || (snapshot.version >= 52 && typeof row.requires_verification !== "boolean"))) return null;
  tables.service_volunteer_qualifications = qualificationDefinitions.map(row => ({ ...row, requires_verification: row.requires_verification ?? false }));
  const credentialRows = tables.contact_service_qualifications ?? [];
  if (credentialRows.some(row => !row || (snapshot.version >= 49 && !("expires_on" in row))
    || (row.expires_on != null && (typeof row.expires_on !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(row.expires_on))))) return null;
  const verificationFields = ["verified_at", "verified_by", "verification_reviewer", "verification_issuer", "verification_reference"] as const;
  if (snapshot.version >= 51 && credentialRows.some(row => verificationFields.some(field => !(field in row)))) return null;
  tables.contact_service_qualifications = credentialRows.map(row => ({
    ...row, expires_on: row.expires_on ?? null, ...Object.fromEntries(verificationFields.map(field => [field, row[field] ?? null])),
  }));
  tables.event_volunteer_absences = (tables.event_volunteer_absences ?? []).map((row) => ({ ...row, starts_at: row.starts_at ?? null, ends_at: row.ends_at ?? null }));
  try { tables.contacts = (tables.contacts ?? []).map(row => normalizeContactPin(row,snapshot.version,snapshot.sourceDepartmentId,openDutyCalendarHash)); }
  catch { return null; }
  if (snapshot.version >= 43 && snapshot.tables.service_events.some(row => !row || typeof row.agenda_locked !== "boolean")) return null;
  if (snapshot.version >= 44 && snapshot.tables.service_events.some(row => !Array.isArray(row.churchtools_responsible_contact_ids))) return null;
  if (snapshot.version >= 45 && snapshot.tables.service_events.some(row => !Array.isArray(row.additional_responsible_contact_ids))) return null;
  if (snapshot.version >= 46 && snapshot.tables.service_events.some(row => typeof row.delegate_staffing !== "boolean")) return null;
  if (snapshot.tables.service_events.some(row => !row || (snapshot.version >= 64
    ? !validAgendaGroupColumns(row.agenda_group_columns)
    : row.agenda_group_columns != null))) return null;
  if (snapshot.tables.service_events.some(row => snapshot.version >= 74
    ? !validStoredAgendaTitle(row.agenda_title) : row.agenda_title != null)) return null;
  if (snapshot.tables.service_events.some(row => snapshot.version < 76
    ? row.fact_definition_ids != null || row.built_in_fact_keys != null
    : !factIdsInScope(row.fact_definition_ids)
      || normalizeBuiltInFactKeys(row.built_in_fact_keys) === undefined
      || JSON.stringify(normalizeBuiltInFactKeys(row.built_in_fact_keys)) !== JSON.stringify(row.built_in_fact_keys)
      || ((row.fact_definition_ids !== null || row.built_in_fact_keys !== null) && row.department_id !== snapshot.sourceDepartmentId))) return null;
  if (snapshot.tables.service_events.some(row => {
    const opens = row.registration_opens_at;
    const closes = row.registration_closes_at;
    return !validSnapshotTimestamp(opens, snapshot.version >= 90)
      || !validSnapshotTimestamp(closes, snapshot.version >= 90)
      || (opens != null && closes != null && Number(new Date(opens as string | Date)) >= Number(new Date(closes as string | Date)));
  })) return null;
  if (snapshot.tables.service_events.some(row => {
    const mode = row.registration_waitlist_mode;
    if (snapshot.version < 91) return mode != null && mode !== "manual";
    return mode !== "manual" && (row.department_id !== snapshot.sourceDepartmentId
      || (mode !== "automatic" && mode !== "disabled"));
  })) return null;
  if (snapshot.tables.service_events.some(row => {
    const markdown = row.description_markdown;
    if (snapshot.version < 93) return markdown != null;
    if (markdown === null) return false;
    if (typeof markdown !== "string" || row.source_system != null || row.department_id !== snapshot.sourceDepartmentId) return true;
    const description = normalizeEventDescription({ descriptionMarkdown: markdown });
    return description?.descriptionMarkdown !== markdown || (description.description ?? null) !== row.description;
  })) return null;
  const reviewedSongIdsInScope = new Set((tables.worship_songs ?? []).flatMap(row =>
    row?.department_id === snapshot.sourceDepartmentId && typeof row.id === "string" ? [row.id] : []));
  if (snapshot.tables.service_events.some(row => snapshot.version < 88
    ? row.song_usage_review != null
    : row.song_usage_review !== null && (row.department_id !== snapshot.sourceDepartmentId
      || !validSongUsageReview(row.song_usage_review, reviewedSongIdsInScope)))) return null;
  const activeContactIds = activeSnapshotContacts(tables.contacts, snapshot.sourceDepartmentId);
  const noActiveContacts: ReadonlySet<string> = new Set();
  tables.service_events = (tables.service_events ?? []).map((row) => ({ ...row, ...normalizeEventResponsibleContacts(row, row.department_id === snapshot.sourceDepartmentId ? activeContactIds : noActiveContacts, snapshot.version), agenda_locked: snapshot.version >= 43 ? row.agenda_locked : false, delegate_staffing: snapshot.version >= 46 ? row.delegate_staffing : false, responsible_contact_id: row.responsible_contact_id ?? null, recorded_facts: row.recorded_facts ?? null, registration_form_revision: row.registration_form_revision ?? null, registration_questions: row.registration_questions ?? [], live_run_sheet: row.live_run_sheet ?? null, shared_agenda_source_id: row.shared_agenda_source_id ?? null, shared_agenda_hidden_item_ids: row.shared_agenda_hidden_item_ids ?? [], agenda_group_columns: row.agenda_group_columns ?? null, agenda_title: row.agenda_title ?? null, fact_definition_ids: row.fact_definition_ids ?? null, built_in_fact_keys: row.built_in_fact_keys ?? null, song_usage_review: row.song_usage_review ?? null, registration_opens_at: row.registration_opens_at ?? null, registration_closes_at: row.registration_closes_at ?? null, registration_waitlist_mode: row.registration_waitlist_mode ?? "manual", description_markdown: row.description_markdown ?? null }));
  if (snapshot.version >= 65) {
    if (!validDutyRequestHistorySnapshot(snapshot.tables.event_staffing_request_history, snapshot.sourceDepartmentId,
      tables.service_events, tables.contacts ?? [], snapshot.version >= 79, snapshot.version >= 85)) return null;
  } else if (tables.event_staffing_request_history?.length) return null;
  if (snapshot.version < 79) tables.event_staffing_request_history = (tables.event_staffing_request_history ?? [])
    .map(row => ({ ...row, decline_reason: null }));
  if (snapshot.version < 85) tables.event_staffing_request_history = (tables.event_staffing_request_history ?? [])
    .map(row => ({ ...row, confirmation_comment: null }));
  const responseRows = tables.event_position_responses ?? [];
  if (!Array.isArray(responseRows) || (snapshot.version >= 86 && !Array.isArray(snapshot.tables.event_position_responses))) return null;
  if (responseRows.some(row => !row || typeof row !== "object" || Array.isArray(row)
    || !validSnapshotTimestamp(row.last_confirmed_reminder_email_sent_at, snapshot.version >= 86)
    || !validSnapshotTimestamp(row.last_unanswered_reminder_email_sent_at, snapshot.version >= 87))) return null;
  tables.event_position_responses = responseRows.map(row => ({
    ...row,
    last_confirmed_reminder_email_sent_at: row.last_confirmed_reminder_email_sent_at ?? null,
    last_unanswered_reminder_email_sent_at: row.last_unanswered_reminder_email_sent_at ?? null,
  }));
  const eventsById = new Map(tables.service_events.map((row) => [row.id, row]));
  function legacyItemId(sourceId: unknown, index: number) {
    const hex = createHash("sha256").update("shared-agenda-item:" + String(sourceId) + ":" + index).digest("hex");
    return [hex.slice(0, 8), hex.slice(8, 12), "4" + hex.slice(13, 16), "8" + hex.slice(17, 20), hex.slice(20, 32)].join("-");
  }
  for (const target of tables.service_events) {
    if (target.shared_agenda_source_id == null) continue;
    if (target.agenda_locked) return null;
    const source = eventsById.get(target.shared_agenda_source_id);
    if (!source || source === target || source.shared_agenda_source_id || source.department_id !== target.department_id
      || String(source.event_date) !== String(target.event_date) || source.is_all_day !== target.is_all_day
      || source.source_system || target.source_system || source.cancelled_at || target.cancelled_at
      || source.recurrence_id || target.recurrence_id) return null;
    if (!Array.isArray(source.time_plan) || !Array.isArray(target.time_plan) || !Array.isArray(target.shared_agenda_hidden_item_ids)) return null;
    if (snapshot.version < 34) {
      if (source.time_plan.length !== target.time_plan.length) return null;
      source.time_plan = source.time_plan.map((item, index) => ({ ...item, agendaItemId: legacyItemId(source.id, index) }));
      target.time_plan = target.time_plan.map((item, index) => ({ ...item, agendaItemId: legacyItemId(source.id, index) }));
    } else {
      const itemIds = new Set(source.time_plan.map((item) => item?.agendaItemId));
      if (itemIds.has(undefined) || itemIds.size !== source.time_plan.length || target.shared_agenda_hidden_item_ids.length > 100
        || target.shared_agenda_hidden_item_ids.some((id: unknown) => !itemIds.has(id))) return null;
    }
  }
  if (snapshot.version < 42) {
    tables.service_agenda_group_notes = [];
  } else {
    const notes = snapshot.tables.service_agenda_group_notes;
    if (!Array.isArray(notes)) return null;
    const noteKeys = new Set<string>();
    for (const row of notes) {
      if (!row || row.department_id !== snapshot.sourceDepartmentId || typeof row.event_id !== "string"
        || typeof row.agenda_item_id !== "string" || typeof row.category_key !== "string" || !row.category_key
        || typeof row.note !== "string" || (typeof row.updated_at !== "string" && !(row.updated_at instanceof Date))
        || !Number.isFinite(new Date(row.updated_at).getTime())) return null;
      const event = eventsById.get(row.event_id);
      if (!event || event.department_id !== row.department_id || event.shared_agenda_source_id
        || !Array.isArray(event.time_plan) || !event.time_plan.some(item => item?.agendaItemId === row.agenda_item_id)) return null;
      const key = JSON.stringify([row.event_id, row.agenda_item_id, row.category_key]);
      if (noteKeys.has(key)) return null;
      noteKeys.add(key);
    }
  }
  if (snapshot.version >= 41 && (
    !Array.isArray(snapshot.tables.worship_songs) || !Array.isArray(snapshot.tables.worship_song_arrangements)
    || snapshot.tables.worship_songs.some(row => !row || !validWorshipSongMetadata(row)
      || (snapshot.version >= 59 && (typeof row.copyright !== "string" || Array.from(row.copyright).length > 500
        || typeof row.copyright_edited !== "boolean"))
      || (snapshot.version >= 61 && typeof row.practice_requested !== "boolean"))
    || snapshot.tables.worship_song_arrangements.some(row => !row || !validWorshipArrangementMetadata(row)
      || (snapshot.version >= 60 && !validWorshipArrangementDuration(row.duration_seconds))
      || (snapshot.version < 75 && row.duration_seconds === 0))
  )) return null;
  tables.worship_songs = (tables.worship_songs ?? []).map(row => ({
    ...row, bpm: row.bpm ?? null, time_signature: row.time_signature ?? null,
    ccli_number: snapshot.version >= 41 ? row.ccli_number : null, categories: snapshot.version >= 41 ? row.categories : [], tags: snapshot.version >= 41 ? row.tags : [],
    copyright: snapshot.version >= 59 ? row.copyright : "",
    copyright_edited: snapshot.version >= 59 ? row.copyright_edited : false,
    practice_requested: snapshot.version >= 61 ? row.practice_requested : false,
  }));
  if (snapshot.version >= 61) {
    const marks = snapshot.tables.worship_song_marks;
    if (!Array.isArray(marks)) return null;
    const songIds = new Set((tables.worship_songs ?? []).filter(row => row.department_id === snapshot.sourceDepartmentId).map(row => row.id));
    const keys = new Set<string>();
    const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
    for (const row of marks) {
      if (!row || row.department_id !== snapshot.sourceDepartmentId || typeof row.department_id !== "string"
        || typeof row.user_id !== "string" || typeof row.song_id !== "string"
        || ![row.department_id, row.user_id, row.song_id].every(id => idPattern.test(id))
        || !memberIds.has(row.user_id) || !songIds.has(row.song_id) || Object.keys(row).length !== 3) return null;
      const key = `${row.user_id}:${row.song_id}`;
      if (keys.has(key)) return null;
      keys.add(key);
    }
  } else if (tables.worship_song_marks?.length) return null;
  tables.worship_song_arrangements = (tables.worship_song_arrangements ?? []).map(row => ({
    ...row, bpm: snapshot.version >= 41 ? row.bpm : null, time_signature: snapshot.version >= 41 ? row.time_signature : null, source: snapshot.version >= 41 ? row.source : "",
    duration_seconds: snapshot.version >= 60 ? row.duration_seconds : null,
  }));
  if (snapshot.version >= 72) {
    if (worshipSongCategorySnapshotTables.some(table => !Array.isArray(snapshot.tables[table]))
      || !validWorshipSongCategorySnapshot(tables, snapshot.sourceDepartmentId)) return null;
  } else if (worshipSongCategorySnapshotTables.some(table => tables[table]?.length)) return null;
  if (snapshot.version >= 73) {
    if (!validWorshipSongSourceSnapshot(
      snapshot.sourceDepartmentId, snapshot.tables.worship_song_sources, snapshot.tables.worship_arrangement_source_links,
      tables.worship_songs ?? [], tables.worship_song_arrangements ?? [],
    )) return null;
  } else if (tables.worship_song_sources?.length || tables.worship_arrangement_source_links?.length) return null;
  const songsWithArrangementDefaults = normalizeWorshipArrangementDefaults(
    tables.worship_songs ?? [], tables.worship_song_arrangements ?? [], snapshot.version >= 69,
  );
  if (!songsWithArrangementDefaults) return null;
  tables.worship_songs = songsWithArrangementDefaults;
  if (snapshot.version >= 62) {
    if (!validWorshipCommentSnapshot(snapshot.tables.worship_song_comments, snapshot.sourceDepartmentId,
      tables.worship_songs ?? [], tables.worship_song_arrangements ?? [])) return null;
  } else if (tables.worship_song_comments?.length) return null;
  tables.group_members = (tables.group_members ?? []).map((row) => ({
    ...row, waitlist_priority: row.waitlist_priority ?? null, waitlisted_at: row.waitlisted_at ?? null,
  }));
  tables.church_groups = (tables.church_groups ?? []).map((raw) => {
    const row = { ...raw };
    if (row.status === undefined) row.status = "active";
    if (row.starts_on === undefined) row.starts_on = null;
    if (row.ends_on === undefined) row.ends_on = null;
    if (row.check_in_codes_enabled === undefined) row.check_in_codes_enabled = false;
    if (row.check_in_code_roles === undefined) row.check_in_code_roles = [];
    row.visibility ??= null;
    row.visibility_local_override ??= row.visibility !== null;
    return row;
  });
  tables.resource_bookings = (tables.resource_bookings ?? []).map((row) => ({
    ...row,
    requester_actor_id: row.requester_actor_id ?? row.requested_by ?? null,
    requester_actor_name: row.requester_actor_name ?? null,
    source_system: row.source_system ?? null,
    source_instance_url: row.source_instance_url ?? null,
    source_id: row.source_id ?? null,
  }));
  return { ...snapshot, tables, ...(confidentiality ? { confidentiality } : {}), ...(privacyConsent ? { privacyConsent } : {}), ...(guardianSupport ? { guardianSupport } : {}) };
}

async function standbyReplicatedUserIds(client: Pick<PoolClient, "query">, departmentId: string) {
  const result = await client.query<{ role: string; replicated_user_ids: string[] }>("SELECT role,replicated_user_ids FROM sync_site_redundancy WHERE department_id=$1", [departmentId]);
  return result.rows[0]?.role === "standby" ? new Set(result.rows[0].replicated_user_ids ?? []) : null;
}

function replicationValue(value: unknown, dataType: string | undefined) {
  if (value === null || value === undefined) return null;
  if (dataType === "json" || dataType === "jsonb") return JSON.stringify(value);
  return value;
}

const exportQueries: Record<SnapshotTable, string> = {
  contacts: "SELECT * FROM contacts WHERE department_id=$1 ORDER BY id",
  service_events: "SELECT * FROM service_events WHERE department_id=$1 ORDER BY id",
  service_duty_preferences: "SELECT department_id,contact_id,staffing_role_id,maximum_per_month,time_preference,spouse_preference FROM service_duty_preferences WHERE department_id=$1 ORDER BY contact_id,staffing_role_id",
  service_staffing_roles: "SELECT * FROM service_staffing_roles WHERE department_id=$1 ORDER BY id",
  service_staffing_role_subscriptions: staffingRoleSubscriptionsSnapshotQuery,
  service_staffing_role_candidate_groups: "SELECT * FROM service_staffing_role_candidate_groups WHERE department_id=$1 ORDER BY staffing_role_id,group_id",
  service_staffing_role_candidate_tags: "SELECT department_id,staffing_role_id,people_tag_id FROM service_staffing_role_candidate_tags WHERE department_id=$1 ORDER BY staffing_role_id,people_tag_id",
  service_agenda_group_notes: "SELECT note.* FROM service_agenda_group_notes note JOIN service_events parent ON parent.id=note.event_id AND parent.department_id=note.department_id WHERE note.department_id=$1 ORDER BY note.event_id,note.agenda_item_id,note.category_key",
  service_event_fact_definitions: "SELECT * FROM service_event_fact_definitions WHERE department_id=$1 ORDER BY id",
  service_event_lifecycle_audit: "SELECT * FROM service_event_lifecycle_audit WHERE department_id=$1 ORDER BY event_id,created_at,id",
  church_groups: "SELECT * FROM church_groups WHERE department_id=$1 ORDER BY id",
  group_members: "SELECT member.* FROM group_members member JOIN church_groups parent ON parent.id=member.group_id WHERE parent.department_id=$1 ORDER BY member.group_id,member.contact_id",
  group_visibility_grants: "SELECT department_id,group_id,user_id FROM group_visibility_grants WHERE department_id=$1 ORDER BY group_id,user_id",
  church_teams: "SELECT * FROM church_teams WHERE department_id=$1 ORDER BY id",
  team_members: "SELECT member.* FROM team_members member JOIN church_teams parent ON parent.id=member.team_id WHERE parent.department_id=$1 ORDER BY member.team_id,member.contact_id",
  church_team_leaders: "SELECT leader.* FROM church_team_leaders leader JOIN church_teams parent ON parent.id=leader.team_id WHERE parent.department_id=$1 ORDER BY leader.team_id,leader.user_id",
  bookable_resources: "SELECT * FROM bookable_resources WHERE department_id=$1 ORDER BY id",
  resource_bookings: "SELECT * FROM resource_bookings WHERE department_id=$1 ORDER BY id",
  group_meetings: "SELECT * FROM group_meetings WHERE department_id=$1 ORDER BY id",
  group_meeting_attendance: "SELECT attendance.* FROM group_meeting_attendance attendance JOIN group_meetings parent ON parent.id=attendance.meeting_id WHERE parent.department_id=$1 ORDER BY attendance.meeting_id,attendance.contact_id",
  event_volunteer_absences: "SELECT * FROM event_volunteer_absences WHERE department_id=$1 ORDER BY contact_id,starts_on,id",
  event_position_responses: "SELECT response.* FROM event_position_responses response JOIN service_events parent ON parent.id=response.event_id WHERE parent.department_id=$1 ORDER BY response.event_id,response.position_index",
  event_position_swap_requests: "SELECT swap.* FROM event_position_swap_requests swap JOIN service_events parent ON parent.id=swap.event_id WHERE parent.department_id=$1 ORDER BY swap.id",
  event_attendance_checkins: "SELECT checkin.* FROM event_attendance_checkins checkin JOIN service_events parent ON parent.id=checkin.event_id WHERE parent.department_id=$1 ORDER BY checkin.event_id,checkin.contact_id",
  check_in_sessions: "SELECT * FROM check_in_sessions WHERE department_id=$1 ORDER BY event_id",
  check_in_label_templates: "SELECT * FROM check_in_label_templates WHERE department_id=$1",
  check_in_pickup_authorizations: "SELECT * FROM check_in_pickup_authorizations WHERE department_id=$1 ORDER BY child_contact_id,authorized_contact_id",
  check_in_event_pickups: "SELECT * FROM check_in_event_pickups WHERE department_id=$1 ORDER BY event_id,child_contact_id,authorized_contact_id,id",
  event_waitlist_promotion_emails: "SELECT * FROM event_waitlist_promotion_emails WHERE department_id=$1 ORDER BY registration_id",
  event_participant_update_batches: "SELECT * FROM event_participant_update_batches WHERE department_id=$1 ORDER BY id",
  event_participant_update_deliveries: "SELECT * FROM event_participant_update_deliveries WHERE department_id=$1 ORDER BY batch_id,recipient_email",
  open_duty_digest_subscriptions: "SELECT department_id,user_id,group_ids,processed_week::text,attempt_week::text,attempt_count,next_attempt_at FROM open_duty_digest_subscriptions WHERE department_id=$1 ORDER BY user_id",
  personal_duty_calendar_subscriptions: "SELECT department_id,user_id,contact_id,token_hash FROM personal_duty_calendar_subscriptions WHERE department_id=$1 ORDER BY user_id",
  service_staffing_column_preferences: "SELECT department_id,user_id,overrides FROM service_staffing_column_preferences WHERE department_id=$1 ORDER BY user_id",
  event_cancellation_emails: "SELECT * FROM event_cancellation_emails WHERE department_id=$1 ORDER BY cancellation_id,recipient_email",
  event_registration_waitlist_notices: "SELECT * FROM event_registration_waitlist_notices WHERE department_id=$1 ORDER BY registration_id",
  event_registrations: "SELECT registration.* FROM event_registrations registration JOIN service_events parent ON parent.id=registration.event_id WHERE parent.department_id=$1 ORDER BY registration.id",
  worship_songs: "SELECT * FROM worship_songs WHERE department_id=$1 ORDER BY id",
  worship_song_category_settings: "SELECT department_id,enabled FROM worship_song_category_settings WHERE department_id=$1",
  worship_song_categories: "SELECT department_id,id,name FROM worship_song_categories WHERE department_id=$1 ORDER BY id",
  worship_song_category_assignments: "SELECT department_id,song_id,category_id FROM worship_song_category_assignments WHERE department_id=$1 ORDER BY song_id,category_id",
  worship_song_category_member_grants: "SELECT department_id,category_id,user_id,permission FROM worship_song_category_member_grants WHERE department_id=$1 ORDER BY category_id,user_id",
  worship_song_category_group_grants: "SELECT department_id,category_id,group_id,permission FROM worship_song_category_group_grants WHERE department_id=$1 ORDER BY category_id,group_id",
  worship_song_marks: "SELECT department_id,user_id,song_id FROM worship_song_marks WHERE department_id=$1 ORDER BY user_id,song_id",
  event_staffing_request_history: `SELECT id,department_id,event_id,contact_id,contact_name,position_index,position_name,status,origin,decline_reason,confirmation_comment,
    to_char(recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS recorded_at
    FROM event_staffing_request_history WHERE department_id=$1 ORDER BY id`,
  worship_song_comments: "SELECT id,department_id,song_id,arrangement_id,body,author_name,created_at FROM worship_song_comments WHERE department_id=$1 ORDER BY id",
  worship_song_arrangements: "SELECT arrangement.* FROM worship_song_arrangements arrangement JOIN worship_songs song ON song.id=arrangement.song_id WHERE song.department_id=$1 ORDER BY arrangement.id",
  worship_song_sources: "SELECT department_id,id,name,short_code,sort_order,created_at,updated_at FROM worship_song_sources WHERE department_id=$1 ORDER BY id",
  worship_arrangement_source_links: "SELECT department_id,song_id,arrangement_id,source_id FROM worship_arrangement_source_links WHERE department_id=$1 ORDER BY song_id,arrangement_id",
  service_plan_templates: "SELECT * FROM service_plan_templates WHERE department_id=$1 ORDER BY id",
  service_staffing_categories: "SELECT department_id,category_key,name,description,member_visible,hidden_by_default,sort_order FROM service_staffing_categories WHERE department_id=$1 ORDER BY category_key",
  service_volunteer_qualifications: "SELECT * FROM service_volunteer_qualifications WHERE department_id=$1 ORDER BY id",
  service_qualification_verification_history: "SELECT * FROM service_qualification_verification_history WHERE department_id=$1 ORDER BY contact_id,qualification_id,recorded_at,id",
  contact_service_qualifications: "SELECT department_id,contact_id,qualification_id,granted_by,granted_at,expires_on::text,verified_at,verified_by,verification_reviewer,verification_issuer,verification_reference FROM contact_service_qualifications WHERE department_id=$1 ORDER BY contact_id,qualification_id",
  department_memberships: "SELECT * FROM department_memberships WHERE department_id=$1 ORDER BY user_id",
  user_phone_numbers: "SELECT phone.* FROM user_phone_numbers phone JOIN department_memberships member ON member.user_id=phone.user_id WHERE member.department_id=$1 ORDER BY phone.user_id,phone.position",
  user_relationships: "SELECT relation.* FROM user_relationships relation WHERE relation.user_id IN (SELECT user_id FROM department_memberships WHERE department_id=$1) AND relation.related_user_id IN (SELECT user_id FROM department_memberships WHERE department_id=$1) ORDER BY relation.user_id,relation.related_user_id",
  // Account credentials and profile follow site membership. Server-wide roles
  // and permissions intentionally stay local to each installation.
  app_users: `SELECT DISTINCT ${[...coreAccountColumns, ...coreMfaColumns].map(column => column==="birthday"?"account.birthday::text AS birthday":`account.${column}`).join(",")} FROM app_users account JOIN department_memberships member ON member.user_id=account.id WHERE member.department_id=$1 ORDER BY account.id`,
};

const deleteQueries = [
  "DELETE FROM event_volunteer_absences WHERE department_id=$1",
  "DELETE FROM contact_service_qualifications WHERE department_id=$1",
  "DELETE FROM service_qualification_verification_history WHERE department_id=$1",
  "DELETE FROM service_volunteer_qualifications WHERE department_id=$1",
  "DELETE FROM service_plan_templates WHERE department_id=$1",
  "DELETE FROM event_waitlist_promotion_emails WHERE department_id=$1",
  "DELETE FROM event_participant_update_batches WHERE department_id=$1",
  "DELETE FROM event_cancellation_emails WHERE department_id=$1",
  "DELETE FROM event_registration_waitlist_notices WHERE department_id=$1",
  "DELETE FROM event_registrations WHERE event_id IN (SELECT id FROM service_events WHERE department_id=$1)",
  "DELETE FROM service_agenda_group_notes WHERE department_id=$1",
  "DELETE FROM service_event_lifecycle_audit WHERE department_id=$1",
  "DELETE FROM event_attendance_checkins WHERE event_id IN (SELECT id FROM service_events WHERE department_id=$1)",
  "DELETE FROM check_in_sessions WHERE department_id=$1",
  "DELETE FROM check_in_label_templates WHERE department_id=$1",
  "DELETE FROM check_in_pickup_authorizations WHERE department_id=$1",
  "DELETE FROM check_in_event_pickups WHERE department_id=$1",
  "DELETE FROM event_position_responses WHERE event_id IN (SELECT id FROM service_events WHERE department_id=$1)",
  "DELETE FROM event_position_swap_requests WHERE event_id IN (SELECT id FROM service_events WHERE department_id=$1)",
  "DELETE FROM group_meeting_attendance WHERE meeting_id IN (SELECT id FROM group_meetings WHERE department_id=$1)",
  "DELETE FROM group_meetings WHERE department_id=$1",
  "DELETE FROM resource_bookings WHERE department_id=$1",
  "DELETE FROM group_members WHERE group_id IN (SELECT id FROM church_groups WHERE department_id=$1)",
  "DELETE FROM team_members WHERE team_id IN (SELECT id FROM church_teams WHERE department_id=$1)",
  "DELETE FROM church_team_leaders WHERE team_id IN (SELECT id FROM church_teams WHERE department_id=$1)",
  "DELETE FROM open_duty_digest_subscriptions WHERE department_id=$1",
  "DELETE FROM personal_duty_calendar_subscriptions WHERE department_id=$1",
  "DELETE FROM worship_song_marks WHERE department_id=$1",
  "DELETE FROM worship_arrangement_source_links WHERE department_id=$1",
  "DELETE FROM worship_song_sources WHERE department_id=$1",
  "DELETE FROM worship_song_category_assignments WHERE department_id=$1",
  "DELETE FROM worship_song_category_member_grants WHERE department_id=$1",
  "DELETE FROM worship_song_category_group_grants WHERE department_id=$1",
  "DELETE FROM worship_song_categories WHERE department_id=$1",
  "DELETE FROM worship_song_category_settings WHERE department_id=$1",
  "DELETE FROM worship_song_comments WHERE department_id=$1",
  "DELETE FROM event_staffing_request_history WHERE department_id=$1",
  "DELETE FROM service_staffing_role_subscriptions WHERE department_id=$1",
  "DELETE FROM group_visibility_grants WHERE department_id=$1",
  "DELETE FROM department_memberships WHERE department_id=$1",
  "DELETE FROM service_staffing_role_candidate_groups WHERE department_id=$1",
  "DELETE FROM service_staffing_role_candidate_tags WHERE department_id=$1",
  "DELETE FROM church_groups WHERE department_id=$1",
  "DELETE FROM church_teams WHERE department_id=$1",
  "DELETE FROM bookable_resources WHERE department_id=$1",
  "DELETE FROM service_events WHERE department_id=$1",
  "DELETE FROM service_duty_preferences WHERE department_id=$1",
  "DELETE FROM service_staffing_roles WHERE department_id=$1",
  "DELETE FROM service_staffing_categories WHERE department_id=$1",
  "DELETE FROM service_event_fact_definitions WHERE department_id=$1",
  "DELETE FROM contacts WHERE department_id=$1",
];

function objectRecord(value: unknown, table: SnapshotTable): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`Core replication has an invalid ${table} row.`);
  return value as Record<string, unknown>;
}

function canonical(value: unknown): string {
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Buffer.isBuffer(value)) return JSON.stringify(value.toString("base64"));
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value as Record<string, unknown>).sort().map((key) => JSON.stringify(key) + ":" + canonical((value as Record<string, unknown>)[key])).join(",") + "}";
  return JSON.stringify(value);
}

function mapUserFields(row: Record<string, unknown>, userIdMap: Map<string, string>) {
  for (const [key, value] of Object.entries(row)) {
    if (typeof value === "string" && (key === "user_id" || key.endsWith("_user_id") || key.endsWith("_by") || key === "requested_by")) row[key] = userIdMap.get(value) ?? value;
  }
  return row;
}

async function collect(client: PoolClient, departmentId: string): Promise<CoreSnapshot> {
  const department = await client.query<{ name: string; time_zone: string }>("SELECT name,time_zone FROM departments WHERE id=$1", [departmentId]);
  if (!department.rowCount) throw new Error("The replicated site no longer exists.");
  const replicatedUserIds = await standbyReplicatedUserIds(client, departmentId);
  const tables: CoreSnapshot["tables"] = {};
  for (const table of snapshotTableNames) {
    // Use the feed's account checks on export so a dormant credential cannot
    // become valid on a standby with different local account settings.
    const query = table === "personal_duty_calendar_subscriptions" ? activeDutyCalendarSubscriptionsSnapshotQuery : exportQueries[table];
    const result = await client.query(query, [departmentId]);
    let rows = result.rows as Array<Record<string, unknown>>;
    if (replicatedUserIds) {
      if (table === "app_users") rows = rows.filter((row) => replicatedUserIds.has(String(row.id)));
      else if (table === "department_memberships" || table === "user_phone_numbers" || table === "open_duty_digest_subscriptions" || table === "worship_song_marks" || table === "personal_duty_calendar_subscriptions" || table === "worship_song_category_member_grants" || table === "service_staffing_column_preferences" || table === "service_staffing_role_subscriptions" || table === "group_visibility_grants") rows = rows.filter((row) => replicatedUserIds.has(String(row.user_id)));
      else if (table === "user_relationships") rows = rows.filter((row) => replicatedUserIds.has(String(row.user_id)) && replicatedUserIds.has(String(row.related_user_id)));
    }
    if (table === "service_events") {
      const activeContacts = activeSnapshotContacts(tables.contacts, departmentId);
      rows = rows.map(row => ({ ...row, ...normalizeEventResponsibleContacts(row, activeContacts) }));
    }
    if (table === "service_plan_templates") {
      const contacts = snapshotSiteContactIds(tables.contacts, departmentId);
      rows = rows.map(row => normalizeTemplateResponsibleContacts(row, contacts));
    }
    tables[table] = rows;
  }
  const confidentiality = await collectCoreConfidentiality(client, departmentId, tables.app_users ?? []);
  const privacyConsent = await collectCorePrivacyConsent(client,departmentId,tables.contacts ?? [],tables.app_users ?? []);
  const guardianSupport = await collectCoreGuardianSupport(client,departmentId,tables.contacts ?? [],tables.app_users ?? [],tables.department_memberships ?? []);
  return { version: pinVersion, sourceDepartmentId: departmentId, department: department.rows[0], tables, confidentiality, privacyConsent, guardianSupport };
}

const dependentModuleRecords = [
  {
    moduleId: "community-feed",
    tables: ["community_group_type_post_policies", "community_group_post_policies", "community_feed_edit_settings"],
    message: "This location has group posting policies or author edit settings. A matching Community Feed snapshot is required to preserve them.",
  },
  {
    moduleId: "community",
    tables: ["group_type_definitions"],
    message: "This location has managed group types. A matching Community snapshot is required to preserve them.",
  },
  {
    moduleId: "file-storage",
    tables: ["worship_arrangement_projection_files", "service_event_files", "worship_catalog_files"],
    message: "This location has worship files or event attachments. A matching File Storage snapshot is required to preserve them.",
  },
  {
    moduleId: "churchtools-sync",
    tables: ["churchtools_migration_agenda_group_notes", "churchtools_event_recorded_facts", "churchtools_event_attachment_copies", "churchtools_event_staffing_role_mappings"],
    message: "This location has restricted ChurchTools agenda notes, imported event facts, saved attachments, or staffing role mappings. A matching ChurchTools Sync snapshot is required to preserve them.",
  },
  {
    moduleId: "group-operations",
    tables: ["group_automatic_routines", "group_automatic_routine_runs"],
    message: "This location has automatic group routines. A matching Group Operations snapshot is required to preserve them.",
  },
  {
    moduleId: "church-calendar",
    // The other Calendar tables are children of these site-owned roots.
    tables: ["church_calendar_calendars", "church_calendar_event_generations", "church_calendar_tag_definitions", "church_calendar_agenda_publications"],
    message: "This location has Church Calendar records. A matching Calendar snapshot is required to preserve them.",
  },
  {
    moduleId: "people-records",
    tables: [
      "people_record_fields", "people_record_values", "people_record_relationships", "people_record_consents",
      "people_record_history", "people_record_import_audits", "people_record_person_dates", "people_record_merges",
      "people_record_saved_views", "people_record_relationship_types", "people_record_attachments", "people_record_households",
      "people_record_household_members", "people_record_private_notes", "people_growth_config", "people_personal_followups",
    ],
    message: "This location has People Records data. A matching People Records snapshot is required to preserve it.",
  },
  {
    moduleId: "finance",
    tables: [
      "finance_settings", "finance_accounts", "finance_cost_centers", "finance_donors",
      "finance_transactions", "finance_transaction_lines", "finance_budgets", "finance_audit",
      "finance_receipt_settings", "finance_receipt_batches", "finance_donation_receipts",
      "finance_bank_statement_imports", "finance_bank_statement_rows", "finance_bank_suggestion_rules",
      "finance_accounting_years", "finance_year_end_transfers", "finance_tax_types",
      "finance_transaction_evidence", "finance_journal_numbering", "finance_bank_statement_account_mappings",
      "finance_actor_attribution", "finance_bank_statement_suggestions", "finance_paypal_statement_keys", "finance_booking_purposes", "finance_simple_booking_grants",
    ],
    message: "This location has Finance & Giving data. A matching Finance snapshot is required to transfer it.",
  },
] as const;

async function dependentSnapshotBlockers(client: Pick<PoolClient, "query">, departmentId: string, replication?: ReplicationExportContext) {
  const omitted = dependentModuleRecords.filter(({ moduleId }) => !replication?.moduleIds.has(moduleId));
  if (!omitted.length) return [];
  const relations = (await client.query<{ name: string }>(`SELECT relation.name
    FROM unnest($1::text[]) AS relation(name) WHERE to_regclass('public.' || relation.name) IS NOT NULL`,
  [omitted.flatMap((module) => [...module.tables])])).rows;
  const existing = new Set(relations.map((relation) => relation.name));
  const blockers: string[] = [];
  for (const { tables, message } of omitted) {
    const queries = tables.filter((table) => existing.has(table)).map((table) =>
      `SELECT 1 FROM ${table} WHERE department_id=$1`);
    if (queries.length && (await client.query(`SELECT 1 FROM (${queries.join(" UNION ALL ")}) module_data LIMIT 1`, [departmentId])).rowCount) {
      blockers.push(message);
    }
  }
  return blockers;
}

async function countRecords(pool: Pool, departmentId: string) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const snapshot = await collect(client, departmentId);
    await client.query("COMMIT");
    let mfaReady = true;
    try { assertCoreMfaExportAvailable(snapshot.tables.app_users ?? []); } catch { mfaReady = false; }
    return { count: Object.values(snapshot.tables).reduce((total, rows) => total + (rows?.length ?? 0), 0) + (snapshot.confidentiality?.acceptances.length ?? 0) + (snapshot.privacyConsent?.records.length ?? 0) + (snapshot.guardianSupport?.guardians.current.length ?? 0) + (snapshot.guardianSupport?.guardians.history.length ?? 0) + (snapshot.guardianSupport?.supportOperators.length ?? 0), mfaReady };
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}

export function registerCoreReplicationAdapter(pool: Pool) {
  return registerPlatformReplicationAdapter({
    moduleId: "core-site",
    schemaVersion: "93",
    inspect: async (departmentId, replication) => {
      const blockers = await dependentSnapshotBlockers(pool, departmentId, replication);
      const { count, mfaReady } = await countRecords(pool, departmentId);
      if (!mfaReady) blockers.push("Account MFA security state cannot be prepared for peer replication on this server.");
      return { ready: !blockers.length, blockers, recordCount: count };
    },
    async exportSnapshot(client, departmentId, replication) {
      const blockers = await dependentSnapshotBlockers(client, departmentId, replication);
      if (blockers.length) throw new Error(blockers.join(" "));
      const snapshot = await collect(client, departmentId);
      assertCoreMfaExportAvailable(snapshot.tables.app_users ?? []);
      return snapshot;
    },
    async prepareSnapshotForPeer(input, seal) {
      const snapshot = normalizeSnapshot(input);
      if (!snapshot) throw new Error("The core site snapshot is incomplete or unsupported.");
      if (snapshot.version < 71) return snapshot;
      const subscriptions = snapshot.tables.personal_duty_calendar_subscriptions ?? [];
      if (snapshot.version >= coreMfaSnapshotVersion) assertCoreMfaExportAvailable(snapshot.tables.app_users ?? []);
      const accounts = snapshot.version >= coreMfaSnapshotVersion
        ? (snapshot.tables.app_users ?? []).map(row => protectCoreMfaAccount(row, seal)) : snapshot.tables.app_users;
      return { ...snapshot, ...(snapshot.confidentiality ? { confidentiality: protectCoreConfidentiality(snapshot.confidentiality,snapshot.sourceDepartmentId,seal) } : {}),
        ...(snapshot.privacyConsent ? { privacyConsent: protectCorePrivacyConsent(snapshot.privacyConsent,snapshot.sourceDepartmentId,seal) } : {}),
        ...(snapshot.guardianSupport ? { guardianSupport: protectCoreGuardianSupport(snapshot.guardianSupport,snapshot.sourceDepartmentId,seal) } : {}),
        tables: { ...snapshot.tables, app_users: accounts,
          contacts: snapshot.version < pinVersion ? snapshot.tables.contacts : snapshot.tables.contacts?.map(({map_latitude: lat,map_longitude: lon,...row}) => ({
            ...row, sealedPin: seal(JSON.stringify({kind:"contact-pin",department:snapshot.sourceDepartmentId,id:row.id,lat,lon})),
          })), personal_duty_calendar_subscriptions: subscriptions.map(row => ({
        ...row, token_hash: { sealed: seal(String(row.token_hash)) },
      })) } };
    },
    async restoreSnapshotFromPeer(input, open) {
      const snapshot = normalizeSnapshot(input, open);
      if (!snapshot) throw new Error("The core site snapshot is incomplete or contains invalid protected credentials.");
      return snapshot;
    },
    async validateRestoreTarget(client, departmentId, input, replication) {
      await protectExistingStaffingRoleSubscriptions(client, departmentId, (input as CoreSnapshot | undefined)?.version ?? 0);
      await protectExistingGroupVisibility(client, departmentId, (input as CoreSnapshot | undefined)?.version ?? 0);
      await protectExistingPins(client, departmentId, (input as CoreSnapshot | undefined)?.version ?? 0);
      const snapshot = input as CoreSnapshot | undefined;
      await protectExistingCoreMfa(client, departmentId, snapshot?.version ?? 0, snapshot?.tables?.app_users ?? []);
      let confidentiality: CoreConfidentialitySnapshot | undefined;
      if ((snapshot?.version ?? 0) >= coreConfidentialitySnapshotVersion && snapshot) {
        confidentiality = normalizeCoreConfidentiality(snapshot.confidentiality,snapshot.sourceDepartmentId,snapshot.tables?.app_users ?? []);
      } else if (snapshot && Object.hasOwn(snapshot,"confidentiality")) throw new Error("The older core site snapshot contains unsupported confidentiality state.");
      await validateCoreConfidentialityTarget(client,departmentId,snapshot?.version ?? 0,confidentiality,true);
      let privacyConsent: CorePrivacyConsentSnapshot | undefined;
      if ((snapshot?.version ?? 0) >= corePrivacyConsentSnapshotVersion && snapshot) {
        privacyConsent = normalizeCorePrivacyConsent(snapshot.privacyConsent,snapshot.sourceDepartmentId,snapshot.tables?.contacts ?? [],snapshot.tables?.app_users ?? [],undefined,snapshot.version>=coreConsentMetadataSnapshotVersion);
      } else if (snapshot && Object.hasOwn(snapshot,"privacyConsent")) throw new Error("The older Core snapshot contains unsupported personal-data consent state.");
      await validateCorePrivacyConsentTarget(client,departmentId,snapshot?.version ?? 0,privacyConsent,true);
      let guardianSupport: CoreGuardianSupportSnapshot | undefined;
      if ((snapshot?.version ?? 0) >= coreGuardianSupportSnapshotVersion && snapshot) {
        guardianSupport = normalizeCoreGuardianSupport(snapshot.guardianSupport,snapshot.sourceDepartmentId,snapshot.tables?.contacts ?? [],snapshot.tables?.app_users ?? [],snapshot.tables?.department_memberships ?? []);
      } else if (snapshot && Object.hasOwn(snapshot,"guardianSupport")) throw new Error("The older Core snapshot contains unsupported guardian or support-account state.");
      await validateCoreGuardianSupportTarget(client,departmentId,snapshot?.version ?? 0,guardianSupport);
      const blockers = await dependentSnapshotBlockers(client, departmentId, replication);
      if (blockers.length) throw new Error(blockers.join(" "));
    },
    restoreSnapshot: async (client, targetDepartmentId, input, restoreContext: ReplicationRestoreContext) => {
      const snapshot = normalizeSnapshot(input);
      if (!snapshot) throw new Error("The core site snapshot is incomplete or unsupported.");
      await protectExistingStaffingRoleSubscriptions(client, targetDepartmentId, snapshot.version);
      await protectExistingGroupVisibility(client, targetDepartmentId, snapshot.version);
      await protectExistingPins(client, targetDepartmentId, snapshot.version);
      const tables = snapshot.tables;
      await protectExistingCoreMfa(client, targetDepartmentId, snapshot.version, tables.app_users ?? []);
      await validateCoreConfidentialityTarget(client,targetDepartmentId,snapshot.version,snapshot.confidentiality,true);
      await validateCorePrivacyConsentTarget(client,targetDepartmentId,snapshot.version,snapshot.privacyConsent,true);
      const priorPrivacyConsent = await readLocalPrivacyConsentRecords(client,targetDepartmentId);
      await validateCoreGuardianSupportTarget(client,targetDepartmentId,snapshot.version,snapshot.guardianSupport);
      const priorGuardians = await readLocalGuardians(client,targetDepartmentId);
      if (snapshot.version >= coreMfaSnapshotVersion) assertCoreMfaExportAvailable(tables.app_users ?? []);
      const priorReplicatedUsers = await standbyReplicatedUserIds(client, targetDepartmentId);
      let recordCount = 0;
      const userIdMap = restoreContext.userIdMap;

      for (const userValue of tables.app_users ?? []) {
        const sourceUser = objectRecord(userValue, "app_users");
        const sourceId = String(sourceUser.id ?? "");
        const email = sourceUser.email == null ? null : String(sourceUser.email);
        if (!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(sourceId)) throw new Error("The core site snapshot contains an invalid user ID.");
        const username = String(sourceUser.username ?? "");
        const accountLookup = "SELECT id,email,role,is_service_user,is_enabled," + coreMfaColumns.join(",") + " FROM app_users";
        const existingByEmail = email ? (await client.query<CoreAccountIdentity>(
          `${accountLookup} WHERE lower(email)=lower($1) FOR UPDATE`, [email],
        )).rows[0] : undefined;
        const existingById = (await client.query<CoreAccountIdentity>(
          `${accountLookup} WHERE id=$1 FOR UPDATE`, [sourceId],
        )).rows[0];
        const mappedByEmail = existingByEmail && existingByEmail.id !== sourceId ? existingByEmail : undefined;
        if (!mappedByEmail && existingById && email && existingById.email && existingById.email.toLowerCase() !== email.toLowerCase()) {
          throw new Error("A local account conflicts with a replicated user ID. Resolve the account mapping before restoring this site.");
        }
        const existing = mappedByEmail ?? existingById;
        if (existing) {
          const sourceEnabled = snapshot.version >= 72 ? sourceUser.is_enabled : null;
          if (snapshot.version >= 72 && existing.is_service_user !== sourceUser.is_service_user) {
            throw new Error("A replicated account conflicts with a local account's service or personal sign-in type. Resolve the account mapping before restoring this site.");
          }
          if (sourceEnabled === false && existing.is_enabled && (existing.role === "server_admin" || (await client.query(
            "SELECT 1 FROM department_memberships WHERE user_id=$1 AND department_id<>$2 LIMIT 1", [existing.id, targetDepartmentId],
          )).rowCount)) {
            throw new Error("A disabled source account maps to an enabled local server administrator or multi-location account. Resolve the account mapping before restoring this site.");
          }
          await restoreExistingCoreMfa(client, targetDepartmentId, sourceUser, existing, priorReplicatedUsers?.has(existing.id) ?? false, snapshot.version);
          userIdMap.set(sourceId, existing.id);
          await client.query(`UPDATE app_users SET email=$2,username=$3,display_name=$4,password_hash=$5,must_change_password=$6,can_change_password=$7,
              birthday=$8,street=$9,street_number=$10,postal_code=$11,city=$12,date_time_format=$13,language=$14,language_is_custom=$15,created_at=$16,menu_preferences=$17,
              is_enabled=is_enabled AND COALESCE($18::boolean,true)
            WHERE id=$1`, [existing.id, email, username, sourceUser.display_name, sourceUser.password_hash,
            sourceUser.must_change_password, sourceUser.can_change_password ?? true, sourceUser.birthday, sourceUser.street, sourceUser.street_number,
            sourceUser.postal_code, sourceUser.city, sourceUser.date_time_format, sourceUser.language, sourceUser.language_is_custom, sourceUser.created_at, sourceUser.menu_preferences ?? null, sourceEnabled]);
          continue;
        }
        const existingUsername = await client.query("SELECT 1 FROM app_users WHERE lower(username)=lower($1)", [username]);
        if (existingUsername.rowCount) throw new Error(`The username ${username} is already used by a different local account. Resolve the account conflict before restoring this site.`);
        const localUser: Record<string, unknown> = { ...sourceUser, role: "user", server_permissions: [] };
        const columns = Object.keys(localUser);
        const allowedColumns = new Set((await client.query<{ column_name: string }>("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='app_users'")).rows.map((column) => column.column_name));
        if (columns.some((column) => !allowedColumns.has(column))) throw new Error("The core site snapshot contains user fields unsupported by this server version.");
        const insertedUser = await client.query(`INSERT INTO app_users (${columns.map((column) => `"${column}"`).join(",")}) VALUES (${columns.map((_, index) => `$${index + 1}`).join(",")}) ON CONFLICT DO NOTHING`, columns.map((column) => column === "mfa_recovery_hashes" ? JSON.stringify(localUser[column]) : localUser[column]));
        if (insertedUser.rowCount !== 1) throw new Error("The core site snapshot conflicts with an existing user account. Check the email and user ID on the standby.");
        userIdMap.set(sourceId, sourceId);
        recordCount += 1;
      }

      const replicatedUserIds = new Set(userIdMap.values());
      const localServerAdminMemberships = (await client.query<Record<string, unknown>>(
        `SELECT membership.user_id,membership.role,membership.contact_id,membership.permissions,membership.video_permissions,membership.presenter_permissions,membership.module_permissions
           FROM department_memberships membership JOIN app_users account ON account.id=membership.user_id
          WHERE membership.department_id=$1 AND account.role='server_admin'`, [targetDepartmentId],
      )).rows.filter((membership) => !replicatedUserIds.has(String(membership.user_id)));
      const localServerAdminIds = new Set(localServerAdminMemberships.map((membership) => String(membership.user_id)));
      const membershipIdsResult = await client.query<{ user_id: string }>("SELECT user_id FROM department_memberships WHERE department_id=$1", [targetDepartmentId]);
      const previousUsers = membershipIdsResult.rows.map((row) => row.user_id);
      const usersBeingReplaced = previousUsers.filter((userId) => !localServerAdminIds.has(userId));
      const removedFromSiteUsers = usersBeingReplaced.filter((userId) => !replicatedUserIds.has(userId));
      const usersWithOtherMemberships = new Set((await client.query<{ user_id: string }>(
        "SELECT DISTINCT user_id FROM department_memberships WHERE user_id=ANY($1::uuid[]) AND department_id<>$2",
        [removedFromSiteUsers, targetDepartmentId],
      )).rows.map((row) => row.user_id));
      const orphanedSiteUsers = removedFromSiteUsers.filter((userId) => !usersWithOtherMemberships.has(userId));
      // Phone numbers and relationships belong to accounts, not locations.
      // Replace phone data for replicated accounts, and clear stale accounts
      // only when they are not still used by another local location.
      const usersWithReplicatedPhones = [...new Set([...replicatedUserIds, ...orphanedSiteUsers])];
      // Module activation is server-local: some modules depend on hardware or
      // services reachable only from one installation. Replicate the site's
      // identity and schedule timezone without enabling source modules here.
      await client.query("UPDATE departments SET name=$2,time_zone=$3 WHERE id=$1", [targetDepartmentId, snapshot.department.name, snapshot.department.time_zone]);
      if (snapshot.version < 40 && (await client.query(
        `SELECT 1 FROM event_position_swap_requests swap JOIN service_events event ON event.id=swap.event_id
          WHERE event.department_id=$1 AND swap.target_event_id IS NOT NULL LIMIT 1`, [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's cross-event service swaps.");
      if (snapshot.version < 39 && (await client.query(
        "SELECT 1 FROM check_in_label_templates WHERE department_id=$1 AND cardinality(pickup_tag_ids)>0", [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's configured pickup print tags.");
      if (snapshot.version < 38 && (await client.query("SELECT 1 FROM check_in_label_templates WHERE department_id=$1", [targetDepartmentId])).rowCount) {
        throw new Error("This older core snapshot does not include the location's Check-in label templates. Export a current snapshot before restoring.");
      }
      if (snapshot.version < 41 && (await client.query(`SELECT 1 FROM worship_songs song
        WHERE song.department_id=$1 AND (song.ccli_number IS NOT NULL OR cardinality(song.categories)>0 OR cardinality(song.tags)>0
          OR EXISTS (SELECT 1 FROM worship_song_arrangements arrangement WHERE arrangement.song_id=song.id
            AND (arrangement.bpm IS NOT NULL OR arrangement.time_signature IS NOT NULL OR arrangement.source<>'')))
        LIMIT 1`, [targetDepartmentId])).rowCount) {
        throw new Error("The older snapshot omits this location's song catalog and arrangement metadata.");
      }
      if (snapshot.version < 54 && (await client.query(
        "SELECT 1 FROM service_staffing_role_candidate_groups WHERE department_id=$1 LIMIT 1", [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's staffing role candidate groups.");
      if (snapshot.version < 55 && (await client.query(
        "SELECT 1 FROM open_duty_digest_subscriptions WHERE department_id=$1 LIMIT 1", [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's weekly open duty email settings.");
      if (snapshot.version < 56 && (await client.query(
        "SELECT 1 FROM service_staffing_roles WHERE department_id=$1 AND duty_reminder_email_enabled LIMIT 1", [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's staffing role reminder settings.");
      if (snapshot.version < 57 && (await client.query(
        "SELECT 1 FROM service_staffing_roles WHERE department_id=$1 AND NOT self_decline_allowed LIMIT 1", [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's staffing role decline policies.");
      if (snapshot.version < 58 && (await client.query(
        "SELECT 1 FROM service_staffing_roles WHERE department_id=$1 AND live_run_sheet_allowed LIMIT 1", [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's live run-sheet role permissions.");
      if (snapshot.version < 59 && (await client.query(
        "SELECT 1 FROM worship_songs WHERE department_id=$1 AND (copyright<>'' OR copyright_edited) LIMIT 1", [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's song copyright information.");
      if (snapshot.version < 60 && (await client.query(`SELECT 1 FROM worship_song_arrangements arrangement
        JOIN worship_songs song ON song.id=arrangement.song_id
        WHERE song.department_id=$1 AND arrangement.duration_seconds IS NOT NULL LIMIT 1`, [targetDepartmentId])).rowCount) {
        throw new Error("The older snapshot omits this location's worship arrangement durations.");
      }
      if (snapshot.version < 61 && (await client.query(
        `SELECT 1 FROM worship_songs WHERE department_id=$1 AND practice_requested
         UNION ALL SELECT 1 FROM worship_song_marks WHERE department_id=$1 LIMIT 1`, [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's worship practice flags or personal song marks.");
      if (snapshot.version < 62 && (await client.query(
        "SELECT 1 FROM worship_song_comments WHERE department_id=$1 LIMIT 1", [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location\'s worship song comments.");
      if (snapshot.version < 63 && (await client.query(
        "SELECT 1 FROM service_staffing_categories WHERE department_id=$1 LIMIT 1", [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's staffing category settings.");
      if (snapshot.version < 64 && (await client.query(
        "SELECT 1 FROM service_events WHERE department_id=$1 AND agenda_group_columns IS NOT NULL LIMIT 1", [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's run-sheet column settings.");
      if (snapshot.version < 65 && (await client.query(
        "SELECT 1 FROM event_staffing_request_history WHERE department_id=$1 LIMIT 1", [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's staffing request history.");
      if (snapshot.version < 66 && (await client.query(
        "SELECT 1 FROM service_plan_templates WHERE department_id=$1 AND (calendar_id IS NOT NULL OR sermon_series<>'') LIMIT 1", [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's agenda template calendar or sermon series settings.");
      if (snapshot.version < 67 && (await client.query(
        "SELECT 1 FROM service_plan_templates WHERE department_id=$1 AND event_defaults IS NOT NULL LIMIT 1", [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's event template defaults.");
      if (snapshot.version < 68 && (await client.query(
        "SELECT 1 FROM service_duty_preferences WHERE department_id=$1 LIMIT 1", [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's duty preferences.");
      if (snapshot.version < 69 && (await client.query(`
        SELECT 1 FROM worship_songs song WHERE song.department_id=$1 AND song.default_arrangement_id IS DISTINCT FROM (
          SELECT arrangement.id FROM worship_song_arrangements arrangement WHERE arrangement.song_id=song.id AND arrangement.active
          ORDER BY date_trunc('milliseconds',arrangement.created_at AT TIME ZONE 'UTC'),arrangement.id LIMIT 1
        ) LIMIT 1`, [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's selected worship arrangements.");
      if (snapshot.version < 70 && (await client.query(
        "SELECT 1 FROM service_staffing_role_candidate_tags WHERE department_id=$1 LIMIT 1", [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's staffing candidate tag filters.");
      if (snapshot.version < 70 && (await client.query(
        "SELECT 1 FROM service_staffing_roles WHERE department_id=$1 AND (description<>'' OR sort_order IS NOT NULL OR calendar_title_addition<>'') LIMIT 1",
        [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's staffing role details.");
      if (snapshot.version < 71 && (await client.query(
        "SELECT 1 FROM personal_duty_calendar_subscriptions WHERE department_id=$1 LIMIT 1", [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's private duty calendar subscriptions.");
      if (snapshot.version < 72 && (await client.query(
        `SELECT 1 FROM worship_song_category_settings WHERE department_id=$1 AND enabled
         UNION ALL SELECT 1 FROM worship_song_categories WHERE department_id=$1 LIMIT 1`, [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's worship song category access settings.");
      if (snapshot.version < 73 && (await client.query(
        `SELECT 1 FROM worship_song_sources WHERE department_id=$1
         UNION ALL SELECT 1 FROM worship_arrangement_source_links WHERE department_id=$1 LIMIT 1`, [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's managed worship song sources.");
      if (snapshot.version < 74 && (await client.query(
        "SELECT 1 FROM service_events WHERE department_id=$1 AND agenda_title IS NOT NULL LIMIT 1", [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's custom agenda titles.");
      if (snapshot.version < 75 && (await client.query(
        "SELECT 1 FROM worship_song_arrangements arrangement JOIN worship_songs song ON song.id=arrangement.song_id"
        + " WHERE song.department_id=$1 AND arrangement.duration_seconds=0 LIMIT 1", [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's zero-second worship arrangement durations.");
      if (snapshot.version < 76 && (await client.query(
        "SELECT 1 FROM service_events WHERE department_id=$1 AND (fact_definition_ids IS NOT NULL OR built_in_fact_keys IS NOT NULL)"
        + " UNION ALL SELECT 1 FROM service_plan_templates WHERE department_id=$1"
        + " AND (NULLIF(event_defaults->'factDefinitionIds','null'::jsonb) IS NOT NULL"
        + " OR NULLIF(event_defaults->'builtInFactKeys','null'::jsonb) IS NOT NULL) LIMIT 1", [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's event fact selections.");
      if (snapshot.version < 77 && (await client.query(
        "SELECT 1 FROM service_event_fact_definitions WHERE department_id=$1 AND sort_order IS NOT NULL LIMIT 1", [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's event fact sort order.");
      if (snapshot.version < 78 && (await client.query(
        "SELECT 1 FROM service_plan_templates WHERE department_id=$1 AND (event_defaults ? 'localResponsibleContactIds' OR event_defaults ? 'delegateStaffing') LIMIT 1",
        [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's event template responsibility defaults.");
      if (snapshot.version < 79 && (await client.query(
        "SELECT 1 FROM event_staffing_request_history WHERE department_id=$1 AND decline_reason IS NOT NULL LIMIT 1", [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's private staffing decline reasons.");
      if (snapshot.version < 80 && (await client.query(
        "SELECT 1 FROM service_staffing_column_preferences WHERE department_id=$1 LIMIT 1", [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's personal staffing column settings.");
      if (snapshot.version < 81 && (await client.query(
        "SELECT 1 FROM service_staffing_roles WHERE department_id=$1 AND only_assign_from_groups LIMIT 1", [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's staffing group assignment requirements.");
      if (snapshot.version < 82 && (await client.query(
        "SELECT 1 FROM service_staffing_roles WHERE department_id=$1 AND NOT send_service_request_emails LIMIT 1", [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's staffing role duty-request email settings.");
      if (snapshot.version < 83 && (await client.query(
        "SELECT 1 FROM service_staffing_roles WHERE department_id=$1 AND NOT volunteer_swap_allowed LIMIT 1", [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's staffing role volunteer exchange settings.");
      if (snapshot.version < 85 && (await client.query(
        `SELECT 1 FROM service_staffing_roles WHERE department_id=$1 AND allow_comment_on_confirmation
         UNION ALL SELECT 1 FROM event_staffing_request_history WHERE department_id=$1 AND confirmation_comment IS NOT NULL LIMIT 1`, [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's private duty confirmation comments or settings.");
      if (snapshot.version < 84 && (await client.query(
        `SELECT 1 FROM service_staffing_roles WHERE department_id=$1 AND allow_self_claim
         UNION ALL SELECT 1 FROM service_staffing_role_candidate_groups WHERE department_id=$1 AND self_claim_allowed LIMIT 1`, [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's volunteer self-claim settings.");
      if (snapshot.version < 86 && (await client.query(
        `SELECT 1 FROM event_position_responses response
         JOIN service_events event ON event.id=response.event_id
         WHERE event.department_id=$1 AND response.last_confirmed_reminder_email_sent_at IS NOT NULL LIMIT 1`, [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's confirmed duty reminder send times.");
      if (snapshot.version < 87 && (await client.query(
        `SELECT 1 FROM event_position_responses response
         JOIN service_events event ON event.id=response.event_id
         WHERE event.department_id=$1 AND response.last_unanswered_reminder_email_sent_at IS NOT NULL LIMIT 1`, [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's unanswered duty reminder send times.");
      if (snapshot.version < 88 && (await client.query(
        "SELECT 1 FROM service_events WHERE department_id=$1 AND song_usage_review IS NOT NULL LIMIT 1", [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's event song usage reviews.");
      if (snapshot.version < 89 && (await client.query(
        "SELECT 1 FROM event_participant_update_batches WHERE department_id=$1 LIMIT 1", [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's event participant updates.");
      if (snapshot.version < 90 && (await client.query(
        "SELECT 1 FROM service_events WHERE department_id=$1 AND (registration_opens_at IS NOT NULL OR registration_closes_at IS NOT NULL) LIMIT 1",
        [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's public registration windows.");
      if (snapshot.version < 91 && (await client.query(
        "SELECT 1 FROM service_events WHERE department_id=$1 AND registration_waitlist_mode<>'manual' LIMIT 1",
        [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's event waitlist policies.");
      if (snapshot.version < 92 && (await client.query(
        `SELECT 1 FROM (
           SELECT time_plan AS items FROM service_events WHERE department_id=$1
           UNION ALL SELECT items FROM service_plan_templates WHERE department_id=$1
         ) plans WHERE jsonb_path_exists(items, '$[*] ? (exists(@.isSectionHeading) || exists(@.sectionDurationSeconds))') LIMIT 1`,
        [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's agenda section headings.");
      if (snapshot.version < 93 && (await client.query(
        `SELECT 1 FROM service_events WHERE department_id=$1 AND description_markdown IS NOT NULL
         UNION ALL SELECT 1 FROM service_plan_templates WHERE department_id=$1 AND event_defaults ? 'descriptionMarkdown' LIMIT 1`,
        [targetDepartmentId],
      )).rowCount) throw new Error("The older snapshot omits this location's formatted event descriptions.");
      for (const query of deleteQueries) await client.query(query, [targetDepartmentId]);
      await client.query(`DELETE FROM user_relationships
        WHERE (user_id=ANY($1::uuid[]) AND related_user_id=ANY($1::uuid[]))
           OR user_id=ANY($2::uuid[]) OR related_user_id=ANY($2::uuid[])`, [[...replicatedUserIds], orphanedSiteUsers]);
      await client.query("DELETE FROM user_phone_numbers WHERE user_id=ANY($1::uuid[])", [usersWithReplicatedPhones]);

      const insertOrder: SnapshotTable[] = ["contacts", "department_memberships", "user_phone_numbers", "user_relationships", "service_volunteer_qualifications", "contact_service_qualifications", "service_qualification_verification_history", "service_event_fact_definitions", "service_staffing_categories", "service_staffing_roles", "service_staffing_role_subscriptions", "service_duty_preferences", "service_events", "event_staffing_request_history", "service_agenda_group_notes", "service_event_lifecycle_audit", "church_groups", "group_visibility_grants", "service_staffing_role_candidate_groups", "service_staffing_role_candidate_tags", "church_teams", "bookable_resources", "worship_songs", "worship_song_arrangements", "worship_song_sources", "worship_arrangement_source_links", "worship_song_marks", "worship_song_comments", ...worshipSongCategorySnapshotTables, "service_plan_templates", "group_members", "team_members", "church_team_leaders", "group_meetings", "resource_bookings", "group_meeting_attendance", "event_volunteer_absences", "event_position_responses", "event_position_swap_requests", "event_attendance_checkins", "check_in_sessions", "check_in_label_templates", "check_in_pickup_authorizations", "check_in_event_pickups", "event_registrations", "event_registration_waitlist_notices", "event_cancellation_emails", "event_waitlist_promotion_emails", "event_participant_update_batches", "event_participant_update_deliveries", "open_duty_digest_subscriptions", "personal_duty_calendar_subscriptions"];
      insertOrder.push("service_staffing_column_preferences");
      const upsertQueries: Partial<Record<SnapshotTable, string>> = {
        // Worship library rows are soft-deleted and referenced by the
        // ChurchTools/Elvanto integration module. Updating them in place keeps
        // those module-owned foreign keys valid across repeated snapshots.
        worship_songs: `INSERT INTO worship_songs(id,department_id,title,authors,default_key,notes,active,created_at,updated_at,bpm,time_signature,ccli_number,categories,tags,copyright,copyright_edited,practice_requested,default_arrangement_id)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) ON CONFLICT(id) DO UPDATE SET default_arrangement_id=EXCLUDED.default_arrangement_id,copyright=EXCLUDED.copyright,copyright_edited=EXCLUDED.copyright_edited,practice_requested=EXCLUDED.practice_requested,bpm=EXCLUDED.bpm,time_signature=EXCLUDED.time_signature,ccli_number=EXCLUDED.ccli_number,categories=EXCLUDED.categories,tags=EXCLUDED.tags,department_id=EXCLUDED.department_id,title=EXCLUDED.title,authors=EXCLUDED.authors,default_key=EXCLUDED.default_key,notes=EXCLUDED.notes,active=EXCLUDED.active,created_at=EXCLUDED.created_at,updated_at=EXCLUDED.updated_at
          WHERE worship_songs.department_id=EXCLUDED.department_id`,
        worship_song_arrangements: `INSERT INTO worship_song_arrangements(id,song_id,name,musical_key,chart_url,audio_url,active,created_at,updated_at,bpm,time_signature,source,duration_seconds)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT(id) DO UPDATE SET bpm=EXCLUDED.bpm,time_signature=EXCLUDED.time_signature,source=EXCLUDED.source,duration_seconds=EXCLUDED.duration_seconds,song_id=EXCLUDED.song_id,name=EXCLUDED.name,musical_key=EXCLUDED.musical_key,chart_url=EXCLUDED.chart_url,audio_url=EXCLUDED.audio_url,active=EXCLUDED.active,created_at=EXCLUDED.created_at,updated_at=EXCLUDED.updated_at
          WHERE EXISTS (
            SELECT 1 FROM worship_songs previous_song JOIN worship_songs restored_song ON restored_song.department_id=previous_song.department_id
             WHERE previous_song.id=worship_song_arrangements.song_id AND restored_song.id=EXCLUDED.song_id
          )`,
      };
      const jsonColumns = await client.query<{ table_name: string; column_name: string; data_type: string }>(
        "SELECT table_name,column_name,data_type FROM information_schema.columns WHERE table_schema='public' AND table_name=ANY($1::text[]) AND data_type IN ('json','jsonb')",
        [insertOrder],
      );
      const jsonTypes = new Map(jsonColumns.rows.map((column) => [`${column.table_name}.${column.column_name}`, column.data_type]));
      for (const table of insertOrder) {
        if (table === "resource_bookings") await restoreContext.beforeCoreResourceBookings?.(client, targetDepartmentId);
        for (const raw of tables[table] ?? []) {
          const row = { ...objectRecord(raw, table) };
          if ("department_id" in row) row.department_id = targetDepartmentId;
          if (table === "department_memberships" || table === "user_phone_numbers" || table === "event_registration_waitlist_notices" || table === "open_duty_digest_subscriptions" || table === "worship_song_marks" || table === "personal_duty_calendar_subscriptions" || table === "worship_song_category_member_grants" || table === "service_staffing_column_preferences") row.user_id = userIdMap.get(String(row.user_id)) ?? row.user_id;
          if (table === "group_visibility_grants") {
            const viewer = userIdMap.get(String(row.user_id));
            if (!viewer) throw new Error("A group visibility grant viewer could not be mapped in the restored location.");
            row.user_id = viewer;
          }
          if (table === "service_staffing_role_subscriptions") {
            const owner = userIdMap.get(String(row.user_id));
            if (!owner) throw new Error("A staffing role subscription owner could not be mapped in the restored location.");
            row.user_id = owner;
          }
          if (table === "user_relationships") {
            row.user_id = userIdMap.get(String(row.user_id)) ?? row.user_id;
            row.related_user_id = userIdMap.get(String(row.related_user_id)) ?? row.related_user_id;
          }
          if (table === "bookable_resources" && row.responsible_user_id != null) row.responsible_user_id = userIdMap.get(String(row.responsible_user_id)) ?? null;
          if (table === "resource_bookings") row.requested_by = userIdMap.get(String(row.requested_by)) ?? null;
          if (table === "church_team_leaders") row.user_id = userIdMap.get(String(row.user_id)) ?? row.user_id;
          if (table === "check_in_pickup_authorizations") {
            row.created_by = userIdMap.get(String(row.created_by)) ?? row.created_by;
            row.guardian_confirmed_by = userIdMap.get(String(row.guardian_confirmed_by)) ?? row.guardian_confirmed_by;
          }
          if (table === "check_in_sessions" && row.completed_by != null) row.completed_by = userIdMap.get(String(row.completed_by)) ?? null;
          if (table === "check_in_event_pickups") {
            if (row.guardian_confirmed_by != null) row.guardian_confirmed_by = userIdMap.get(String(row.guardian_confirmed_by)) ?? null;
            if (row.released_by != null) row.released_by = userIdMap.get(String(row.released_by)) ?? null;
          }
          if (table === "service_volunteer_qualifications") row.created_by = userIdMap.get(String(row.created_by)) ?? row.created_by;
          if (table === "contact_service_qualifications") {
            row.granted_by = userIdMap.get(String(row.granted_by)) ?? row.granted_by;
            if (row.verified_by != null) row.verified_by = userIdMap.get(String(row.verified_by)) ?? null;
          }
          if (table === "service_events" && row.cancelled_by != null) row.cancelled_by = userIdMap.get(String(row.cancelled_by)) ?? null;
          if ((table === "service_event_lifecycle_audit" || table === "service_qualification_verification_history") && row.actor_user_id != null) row.actor_user_id = userIdMap.get(String(row.actor_user_id)) ?? null;
          if (table === "church_groups") {
            row.status ??= "active";
            row.starts_on ??= null;
            row.ends_on ??= null;
          }
          const columns = table === "worship_songs"
            ? ["id", "department_id", "title", "authors", "default_key", "notes", "active", "created_at", "updated_at", "bpm", "time_signature", "ccli_number", "categories", "tags", "copyright", "copyright_edited", "practice_requested", "default_arrangement_id"]
            : table === "worship_song_arrangements"
              ? ["id", "song_id", "name", "musical_key", "chart_url", "audio_url", "active", "created_at", "updated_at", "bpm", "time_signature", "source", "duration_seconds"]
              : Object.keys(row);
          const values = columns.map((column) => replicationValue(row[column], jsonTypes.get(`${table}.${column}`)));
          const placeholders = columns.map((_, index) => `$${index + 1}`);
          const inserted = await client.query(upsertQueries[table] ?? `INSERT INTO public."${table}" (${columns.map((column) => `"${column}"`).join(",")}) VALUES (${placeholders.join(",")}) ON CONFLICT DO NOTHING`, values);
          if (inserted.rowCount !== 1) throw new Error(`The core site snapshot conflicts with existing ${table} data. Restore was rolled back.`);
          recordCount += 1;
        }
      }
      for (const membership of localServerAdminMemberships) {
        const contactId = typeof membership.contact_id === "string"
          && (await client.query("SELECT 1 FROM contacts WHERE id=$1 AND department_id=$2", [membership.contact_id, targetDepartmentId])).rowCount
          ? membership.contact_id
          : null;
        await client.query(
          `INSERT INTO department_memberships(user_id,department_id,role,contact_id,permissions,video_permissions,presenter_permissions,module_permissions)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb) ON CONFLICT(user_id,department_id) DO NOTHING`,
          [membership.user_id, targetDepartmentId, membership.role, contactId, membership.permissions ?? [], membership.video_permissions ?? [], membership.presenter_permissions ?? [], JSON.stringify(membership.module_permissions ?? {})],
        );
      }
      recordCount += await restoreCoreConfidentiality(client,targetDepartmentId,snapshot.version,snapshot.confidentiality,userIdMap);
      recordCount += await restoreCorePrivacyConsent(client,targetDepartmentId,snapshot.privacyConsent,priorPrivacyConsent,userIdMap);
      recordCount += await restoreCoreGuardians(client,targetDepartmentId,snapshot.guardianSupport,priorGuardians,userIdMap);
      recordCount += await restoreCoreSupportOperators(client,targetDepartmentId,snapshot.guardianSupport,userIdMap);
      await client.query("UPDATE sync_site_redundancy SET replicated_user_ids=$2::uuid[] WHERE department_id=$1 AND role='standby'", [targetDepartmentId, [...replicatedUserIds]]);
      return { recordCount };
    },
    verifySnapshot: async (client, departmentId, input, context) => {
      const snapshot = normalizeSnapshot(input);
      if (!snapshot) return { ready: false, blockers: ["No verified core-site snapshot is available."] };
      const userIdMap = context?.userIdMap ?? new Map<string, string>();
      try {
        if (!await verifyCoreConfidentiality(client,departmentId,snapshot.version,snapshot.confidentiality,userIdMap)) {
          return { ready: false, blockers: ["Confidentiality declaration acceptance verification failed."] };
        }
        if (!await verifyCorePrivacyConsent(client,departmentId,snapshot.version,snapshot.privacyConsent,userIdMap)) {
          return { ready: false, blockers: ["Personal-data consent evidence verification failed."] };
        }
        if (!await verifyCoreGuardianSupport(client,departmentId,snapshot.version,snapshot.guardianSupport,userIdMap)) {
          return { ready: false, blockers: ["Guardian authorization or support-account verification failed."] };
        }
      } catch (error) {
        return { ready: false, blockers: [error instanceof Error ? error.message : "Confidentiality declaration acceptance verification failed."] };
      }
      let activeContacts: ReadonlySet<string> = new Set<string>();
      let siteContacts: ReadonlySet<string> = new Set<string>();
      for (const table of snapshotTableNames) {
        const expectedRows = snapshot.tables[table] ?? [];
        let actualRows = (await client.query(exportQueries[table], [departmentId])).rows as Array<Record<string, unknown>>;
        const replicatedUserIds = await standbyReplicatedUserIds(client, departmentId);
        if (replicatedUserIds) {
          if (table === "app_users") actualRows = actualRows.filter((row) => replicatedUserIds.has(String(row.id)));
          else if (table === "department_memberships" || table === "user_phone_numbers" || table === "open_duty_digest_subscriptions" || table === "worship_song_marks" || table === "service_staffing_column_preferences" || table === "service_staffing_role_subscriptions" || table === "group_visibility_grants") actualRows = actualRows.filter((row) => replicatedUserIds.has(String(row.user_id)));
          else if (table === "user_relationships") actualRows = actualRows.filter((row) => replicatedUserIds.has(String(row.user_id)) && replicatedUserIds.has(String(row.related_user_id)));
        }
        if (table === "contacts") {
          activeContacts = activeSnapshotContacts(actualRows, departmentId);
          siteContacts = snapshotSiteContactIds(actualRows, departmentId);
        }
        if (table === "service_events") actualRows = actualRows.map(row => ({ ...row, ...normalizeEventResponsibleContacts(row, activeContacts) }));
        if (table === "service_plan_templates") actualRows = actualRows.map(row => normalizeTemplateResponsibleContacts(row, siteContacts));
        if (actualRows.length !== expectedRows.length) return { ready: false, blockers: [`${table} has ${actualRows.length} rows; expected ${expectedRows.length}.`] };
        if (table === "app_users") {
          for (const source of expectedRows) {
            const mappedId = userIdMap.get(String(source.id)) ?? String(source.id);
            const actual = actualRows.find((row) => row.id === mappedId);
            if (!actual) return { ready: false, blockers: ["Account identity or sign-in data verification failed."] };
            if (snapshot.version >= coreMfaSnapshotVersion && !verifyCoreMfaAccount(source, actual)) {
              return { ready: false, blockers: ["Account MFA security state verification failed."] };
            }
            const expected: Record<string, unknown> = { ...withoutCoreMfa(source), id: mappedId };
            if (snapshot.version >= 72 && expected.is_enabled === true && actual?.is_enabled === false) {
              // A local disable also applies after a site replica takes over.
              expected.is_enabled = false;
            }
            const actualAccount = withoutCoreMfa(actual);
            if (canonical(snapshot.version >= 72 ? actualAccount : legacyCoreAccount(actualAccount)) !== canonical(expected)) {
              return { ready: false, blockers: ["Account identity or sign-in data verification failed."] };
            }
          }
          continue;
        }
        if (table === "service_staffing_role_subscriptions" && context && expectedRows.some(row => !userIdMap.has(String(row.user_id)))) {
          return { ready: false, blockers: ["A staffing role subscription owner could not be mapped in the restored location."] };
        }
        if (table === "group_visibility_grants" && context && expectedRows.some(row => !userIdMap.has(String(row.user_id)))) {
          return { ready: false, blockers: ["A group visibility grant viewer could not be mapped in the restored location."] };
        }
        const expected = expectedRows.map((source) => {
          const row = mapUserFields({ ...source }, userIdMap);
          if (table === "resource_bookings") row.requested_by = userIdMap.get(String(source.requested_by)) ?? null;
          if (table === "bookable_resources" && source.responsible_user_id != null) row.responsible_user_id = userIdMap.get(String(source.responsible_user_id)) ?? null;
          if (table === "check_in_sessions" && source.completed_by != null) row.completed_by = userIdMap.get(String(source.completed_by)) ?? null;
          if (table === "contact_service_qualifications" && source.verified_by != null) row.verified_by = userIdMap.get(String(source.verified_by)) ?? null;
          if (table === "service_qualification_verification_history" && source.actor_user_id != null) row.actor_user_id = userIdMap.get(String(source.actor_user_id)) ?? null;
          if ("department_id" in row) row.department_id = departmentId;
          return canonical(row);
        }).sort();
        const actual = actualRows.map(canonical).sort();
        if (expected.some((row, index) => row !== actual[index])) return { ready: false, blockers: [`${table} content verification failed.`] };
      }
      return { ready: true, blockers: [] };
    },
  });
}
