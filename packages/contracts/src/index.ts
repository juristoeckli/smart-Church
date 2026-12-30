export { isPastorServiceRole } from "./pastor-service-role.js";

export { isWikiAttachmentDownloadPath, wikiAttachmentDownloadPath, wikiAttachmentSignInLocation } from "./wiki-download.js";
export { calendarAppointmentLinkFromHash, calendarAppointmentLinkPath } from "./calendar-appointment-link.js";
export { parseCalendarTemplateCreationSettings, type CalendarTemplateCreationSettings } from "./calendar-template-creation-settings.js";
export { calendarRepeatDayMatcher } from "./calendar-recurrence.js";
export { parseCalendarTemplateTiming, type CalendarTemplateSeriesAdjustments, type CalendarTemplateTiming } from "./calendar-template-timing.js";
export { readProPresenter7Presentation } from "./pro-presenter7-presentation.js";
export * from "./event-description.js";
export * from "./website-formatted-text.js";
export { applyServiceRoleSlotCounts, serviceRoleSlotLimit, type StaffingRoleSlotCount, type StaffingRoleSlotDefinition } from "./service-role-slot-counts.js";
import type { ServiceEventFactSelection } from "./service-event-template-defaults.js";
export { serviceEventBuiltInFactKeys, type ServiceEventBuiltInFact, type ServiceEventFactSelection, type ServiceEventTemplateDefaults } from "./service-event-template-defaults.js";

export type ContactStatus = "member" | "visitor";

export interface ContactRelationship {
  sourceRelationshipId?: string;
  relatedContactId: string;
  relatedFirstName: string;
  relatedLastName: string;
  relationshipName?: string;
  degreeOfRelationship?: string;
}

export interface Contact {
  id: string;
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  status: ContactStatus;
  archivedAt?: string;
  importedFrom?: "churchtools" | "elvanto";
  elvantoProfile?: Record<string, unknown>;
  churchtoolsProfile?: Record<string, unknown>;
  churchtoolsRelationships?: ContactRelationship[];
}

export type CreateContact = Omit<Contact, "id" | "archivedAt">;

export type ServiceEventKind = "service" | "meeting" | "community" | "other";

export interface ServicePosition {
  sourcePastorName?: string;
  churchToolsManaged?: boolean;
  canEditAssignment?: boolean;
  sourceAssigneeName?: string;
  sourceResponseStatus?: "pending" | "accepted";
  assigneeName?: string;
  guestAssigneeName?: string;
  onlyAssignFromGroups?: boolean;
  name: string;
  swapAllowed?: boolean;
  canSwap?: boolean;
  canClaim?: boolean;
  responseUndo?: { id: string; expiresAt: string };
  canCommentOnConfirmation?: boolean;
  category?: string;
  contactId?: string;
  staffingRoleId?: string;
  watchableStaffingRoleId?: string;
  staffingRoleDescription?: string;
  staffingRoleSortOrder?: number;
  qualificationIds?: string[];
  responseStatus?: "pending" | "accepted" | "declined";
  lastConfirmedReminderEmailSentAt?: string;
  lastUnansweredReminderEmailSentAt?: string;
  canRespond?: boolean;
  canDecline?: boolean;
}

export interface ServiceEventFactDefinition {
  id: string;
  label: string;
  kind: "number" | "select";
  unit: string | null;
  options: string[];
  archivedAt: string | null;
  sortOrder: number | null;
  revision: string;
}

export type ServiceEventCustomFactTotal =
  | { id: string; total: string }
  | { id: string; counts: Array<{ value: string; count: string }> };

export interface ServiceEventFacts {
  visitors?: number;
  firstTimeVisitors?: number;
  collection?: { amount: string; currency: string };
  custom?: Record<string, string>;
}

export interface ServiceEventFactsPeriod {
  attendance?: { events: number; recorded: number; adults: string | null; children: string | null; total: string | null };
  period: string;
  visitors: string | null;
  firstTimeVisitors: string | null;
  collections: Array<{ amount: string; currency: string }>;
  custom?: ServiceEventCustomFactTotal[];
}


export type LiveRunSheetAction = "start" | "previous" | "next" | "pause" | "resume" | "stop";
export type LiveSongCue = { title: string; index?: number; agendaItemId?: string };

export type LiveRunSheetStatus = {
  revision: string | null;
  canControl: boolean;
  requiresFinalization: boolean;
  active: {
    mode: "running" | "paused";
    index: number;
    title: string;
    includedSongs?: string[];
    songCues?: LiveSongCue[];
    nextSongCues?: LiveSongCue[];
    previous: boolean;
    nextTitle: string | null;
    nextIndex?: number;
    agendaItemId?: string;
    nextAgendaItemId?: string;
    remainingMs: number | null;
    scheduleOffsetMs: number | null;
  } | null;
};

export interface ServicePlanItem {
  agendaItemId?: string;
  songRestricted?: true;
  section?: string;
  isSectionHeading?: true;
  /** Omit to display the combined duration of the visible content in this section. */
  sectionDurationSeconds?: number;
  title: string;
  startTime?: string;
  /** Zero on a linked song keeps it in the current live segment. */
  durationMinutes?: number;
  notes?: string;
  songId?: string;
  arrangementId?: string;
  arrangementUnavailable?: true;
  position?: string;
  responsiblePositions?: string[];
  responsibleContactIds?: string[];
  responsibilityText?: string;
  timing?: "before-service" | "service";
  sourceOffsetMinutes?: number;
}

const maxServicePlanOffsetMinutes = 144_000;
const headingFields = new Set(["agendaItemId", "isSectionHeading", "sectionDurationSeconds", "timing", "title"]);

export function validServicePlanHeading(item: unknown): boolean {
  if (!item || typeof item !== "object" || Array.isArray(item)) return false;
  const row = item as Record<string, unknown>;
  if (row.isSectionHeading === undefined) return row.sectionDurationSeconds === undefined;
  if (row.isSectionHeading !== true || typeof row.title !== "string" || !row.title.trim() || row.title.length > 160
    || /[\p{Cc}\p{Cf}]/u.test(row.title)) return false;
  const duration = row.sectionDurationSeconds;
  return (duration === undefined || (typeof duration === "number" && Number.isInteger(duration) && duration > 0 && duration <= 86400))
    && (row.timing === undefined || row.timing === "before-service" || row.timing === "service")
    && (row.agendaItemId === undefined || (typeof row.agendaItemId === "string"
      && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(row.agendaItemId)))
    && Object.entries(row).every(([field, value]) => value === undefined || headingFields.has(field));
}

export function servicePlanHeadingDurations(items: readonly ServicePlanItem[]): Map<number, number> {
  const durations = new Map<number, number>();
  let recalculating: number | undefined;
  for (const [index, item] of items.entries()) {
    if (index > 0 && item.timing !== items[index - 1].timing) recalculating = undefined;
    if (item.isSectionHeading) {
      durations.set(index, item.sectionDurationSeconds ?? 0);
      recalculating = item.sectionDurationSeconds === undefined ? index : undefined;
    } else if (recalculating !== undefined && item.durationMinutes && validServicePlanDuration(item)) {
      durations.set(recalculating, (durations.get(recalculating) ?? 0) + item.durationMinutes * 60);
    }
  }
  return durations;
}

type ServicePlanDuration = { durationMinutes?: unknown; songId?: unknown; songRestricted?: unknown };

export function isZeroDurationSong(item: ServicePlanDuration) {
  return item.durationMinutes === 0 && (typeof item.songId === "string" && Boolean(item.songId) || item.songRestricted === true);
}

export function validServicePlanDuration(item: ServicePlanDuration) {
  const { durationMinutes } = item;
  return durationMinutes === undefined || isZeroDurationSong(item)
    || (typeof durationMinutes === "number" && Number.isInteger(durationMinutes) && durationMinutes >= 1 && durationMinutes <= 1440);
}

export function validServicePlanTiming(items: readonly ServicePlanItem[]): boolean {
  if (!items.some(item => item.timing !== undefined || item.sourceOffsetMinutes !== undefined)) return true;
  let reachesService = false;
  return items.every(item => {
    if (item.timing === "service") reachesService = true;
    else if (item.timing !== "before-service" || reachesService) return false;
    return item.sourceOffsetMinutes === undefined ||
      (Number.isInteger(item.sourceOffsetMinutes) && Math.abs(item.sourceOffsetMinutes) <= maxServicePlanOffsetMinutes);
  });
}

export function scheduleServicePlan(items: readonly ServicePlanItem[], eventStartTime?: string): Array<{ startMinute: number; startTime: string; dayOffset: number }> | null {
  if (!items.length || !items[0].timing || !validServicePlanTiming(items)
    || !eventStartTime || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(eventStartTime)) return null;
  const eventStart = Number(eventStartTime.slice(0, 2)) * 60 + Number(eventStartTime.slice(3, 5));
  const duration = (item: ServicePlanItem) => {
    const minutes = item.durationMinutes ?? 0;
    return !item.isSectionHeading && Number.isInteger(minutes) && minutes > 0 ? Math.min(minutes, 1440) : 0;
  };
  let nextMinute = eventStart - items.reduce((minutes, item) =>
    minutes + (item.timing === "before-service" ? duration(item) : 0), 0);
  return items.map((item, index) => {
    if (item.timing === "service" && items[index - 1]?.timing === "before-service") nextMinute = eventStart;
    const startMinute = !item.isSectionHeading && item.sourceOffsetMinutes !== undefined ? eventStart + item.sourceOffsetMinutes : nextMinute;
    nextMinute = startMinute + duration(item);
    const dayOffset = Math.floor(startMinute / 1440);
    const onClock = startMinute - dayOffset * 1440;
    const startTime = String(Math.floor(onClock / 60)).padStart(2, "0") + ":" + String(onClock % 60).padStart(2, "0");
    return { startMinute, startTime, dayOffset };
  });
}

function timeInMinutes(value?: string) {
  if (!value || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
}

export type LiveSegment = { start: number; anchor: number; end: number };

export function liveSegments(plan: ServicePlanItem[]): LiveSegment[] {
  const segments: LiveSegment[] = [];
  // A medley can span headings, but never a change of service phase.
  for (let start = 0; start < plan.length;) {
    let end = start + 1;
    while (end < plan.length && plan[end].timing === plan[start].timing) end++;
    let previous: LiveSegment | undefined;
    let firstContent = -1;
    for (let index = start; index < end; index++) {
      const item = plan[index];
      if (item.isSectionHeading) continue;
      if (firstContent < 0) firstContent = index;
      if (isZeroDurationSong(item)) continue;
      if (previous) previous.end = index;
      previous = { start: previous ? index : start, anchor: index, end };
      segments.push(previous);
    }
    if (!previous && firstContent >= 0) segments.push({ start, anchor: firstContent, end });
    start = end;
  }
  return segments;
}

export type TimedRunSheetItem = { item: ServicePlanItem; start: number; end: number; derived?: boolean; scheduledTime?: string; dayOffset?: number; relativeMinutes?: number };

function nextTimedStart(rows: readonly { item: ServicePlanItem; start: number }[], index: number) {
  return rows.find((entry, position) => position > index && !isZeroDurationSong(entry.item))?.start;
}

export function timedRunSheet(event: Pick<ServiceEvent, "timePlan" | "startTime" | "endTime" | "isAllDay">): TimedRunSheetItem[] {
  const plan = event.timePlan ?? [];
  const phased = plan.some((item) => item.timing !== undefined || item.sourceOffsetMinutes !== undefined);
  const derivedPlan = event.isAllDay ? null : scheduleServicePlan(plan, event.startTime);
  if (phased && !derivedPlan) return [];
  const eventStart = event.isAllDay ? null : timeInMinutes(event.startTime);
  const endOnClock = event.isAllDay ? null : timeInMinutes(event.endTime ?? undefined);
  const overnightEnd = eventStart !== null && endOnClock !== null && endOnClock < eventStart
    ? endOnClock : null;
  const eventEnd = overnightEnd === null ? endOnClock : overnightEnd + 1440;
  if (derivedPlan) {
    const scheduled = plan.flatMap((item, index) => {
      const timing = derivedPlan[index];
      return timing && !item.isSectionHeading ? [{ item, start: timing.startMinute, scheduledTime: timing.startTime, dayOffset: timing.dayOffset, derived: true as const }] : [];
    }).sort((left, right) => left.start - right.start);
    return scheduled.map((entry, index) => {
      const following = nextTimedStart(scheduled, index);
      const duration = typeof entry.item.durationMinutes === "number" && entry.item.durationMinutes > 0 ? entry.item.durationMinutes : 0;
      const end = entry.start + duration;
      return {
        item: entry.item, start: entry.start, end: following === undefined ? end : Math.min(end, following), derived: true,
        scheduledTime: entry.scheduledTime, dayOffset: entry.dayOffset,
        relativeMinutes: eventStart === null ? undefined : entry.start - eventStart,
      };
    });
  }
  const scheduled = plan.flatMap((item) => {
    if (item.isSectionHeading) return [];
    const onClock = timeInMinutes(item.startTime);
    if (onClock === null) return [];
    const start = overnightEnd !== null && onClock <= overnightEnd ? onClock + 1440 : onClock;
    return [{ item, start }];
  }).sort((left, right) => left.start - right.start);
  return scheduled.map(({ item, start }, index) => {
    if (isZeroDurationSong(item)) return { item, start, end: start };
    const following = nextTimedStart(scheduled, index);
    const end = typeof item.durationMinutes === "number" && item.durationMinutes > 0 ? start + item.durationMinutes
      : following ?? (eventEnd !== null && eventEnd > start ? eventEnd : start);
    return { item, start, end: following === undefined ? end : Math.min(end, following) };
  });
}

export interface WorshipSongSource {
  id: string;
  name: string;
  shortCode: string | null;
  sortOrder: number;
}

export interface WorshipSongArrangement {
  id: string;
  name: string;
  key?: string;
  bpm?: number | null;
  timeSignature?: string | null;
  durationSeconds?: number | null;
  source?: string;
  managedSource?: WorshipSongSource;
  chartUrl?: string;
  audioUrl?: string;
  active: boolean;
}

export interface WorshipSong {
  id: string;
  title: string;
  authors?: string;
  copyright?: string;
  practiceRequested?: boolean;
  defaultArrangementId?: string | null;
  defaultKey?: string;
  ccliNumber?: string;
  categories?: string[];
  categoryIds?: string[];
  canEdit?: boolean;
  tags?: string[];
  bpm?: number;
  timeSignature?: string;
  notes?: string;
  arrangements: WorshipSongArrangement[];
  active: boolean;
}

export interface ServicePlanTemplate {
  id: string;
  revision?: string;
  name: string;
  description?: string;
  calendarId?: string | null;
  sermonSeries?: string;
  eventDefaults?: import("./service-event-template-defaults.js").ServiceEventTemplateDefaults | null;
  positions: Array<Pick<ServicePosition, "name" | "category" | "qualificationIds" | "swapAllowed" | "staffingRoleId">>;
  items: ServicePlanItem[];
  active: boolean;
}

export interface ServiceEvent extends ServiceEventFactSelection {
  /** Signed-in member's active contact, only when directly assigned in the visible agenda. */
  viewerAgendaContactId?: string;
  rosterRevision?: string;
  archivedResponsibles?: { local: number; synced: number };
  pastorNames?: string[];
  canManageAttachments?: boolean;
  canViewAttachments?: boolean;
  churchToolsAttachmentSource?: boolean;
  churchToolsSavedAttachmentSource?: boolean;
  responsibleContactId?: string | null;
  responsibleContactIds?: string[];
  localResponsibleContactIds?: string[];
  delegateStaffing?: boolean;
  canFillEventRoles?: boolean;
  id: string;
  title: string;
  kind: ServiceEventKind;
  eventDate: string;
  isAllDay?: boolean;
  startTime: string;
  endTime?: string;
  location: string;
  description?: string;
  descriptionMarkdown?: string | null;
  room?: string;
  assetIds?: string[];
  positions?: ServicePosition[];
  timePlan?: ServicePlanItem[];
  sharedAgendaSourceId?: string;
  agendaStatus?: { locked: boolean };
  agendaTitle?: string;
  attendanceAdults?: number;
  attendanceChildren?: number;
  attendanceRecordedAt?: string;
  registrationEnabled?: boolean;
  registrationCapacity?: number;
  registrationToken?: string;
  registrationCount?: number;
  registrationWaitlistCount?: number;
  registrationWaitlistMode?: EventRegistrationWaitlistMode;
  cancelledAt?: string;
  cancelledBy?: string;
  cancellationReason?: string;
  seriesId?: string;
  importedFrom?: "churchtools" | "elvanto";
}

export interface ServiceEventCheckIn {
  contactId: string;
  firstTimeVisitor: boolean;
  followUpStatus: "not_needed" | "needed" | "done";
  checkedInAt: string;
}

export interface VisitorFollowUp {
  eventId: string;
  contactId: string;
  firstName: string;
  lastName: string;
  eventTitle: string;
  eventDate: string;
  status: "needed" | "done" | "not_needed";
  assignedContactId?: string;
  assignedFirstName?: string;
  assignedLastName?: string;
  dueDate?: string;
  note: string;
  checkedInAt: string;
}

export { serviceIntervals, serviceRecurrenceDates, seriesDutyRosters, lastDutyDates } from "./service-recurrence.js";
export interface EventRecurrence {
  interval: typeof import("./service-recurrence.js").serviceIntervals[number];
  excludedDates?: string[];
  movedDates?: { from: string; to: string }[];
  openDuties?: { date: string; positionIndex: number; contactId: string }[];
  endDate: string;
}

export type CreateServiceEvent = Omit<ServiceEvent, "archivedResponsibles" | "id" | "seriesId" | "registrationToken" | "registrationCount" | "registrationWaitlistMode" | "positions"> & {
  positions?: (Omit<ServicePosition, "guestAssigneeName"> & { guestAssigneeName?: string | null })[];
  confirmedArchivedRemovals?: { eventId: string; count: number }[];
  recurrence?: EventRecurrence;
};

export interface EventRegistration {
  partyId?: string | null;
  additionalAttendee?: boolean;
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  status: "registered" | "waitlisted";
  registeredAt: string;
  checkedInAt?: string;
}

export interface RegistrationQuestion {
  id: string;
  label: string;
  type: "text" | "choice";
  required: boolean;
  options?: string[];
}

export type EventRegistrationWaitlistMode = "manual" | "automatic" | "disabled";

export interface PublicRegistrationEvent {
  formRevision?: string;
  questions?: RegistrationQuestion[];
  title: string;
  eventDate: string;
  isAllDay?: boolean;
  startTime: string;
  endTime?: string;
  location: string;
  description?: string;
  capacity?: number;
  registeredCount: number;
  waitlistCount: number;
  registrationOpen: boolean;
  registrationState?: "scheduled" | "open" | "closed" | "full";
  waitlistMode?: EventRegistrationWaitlistMode;
  registrationOpensAt?: string;
  registrationClosesAt?: string;
  registrationTimeZone?: string;
  receiptEmailAvailable?: boolean;
}

export interface PublicRegistrationReceiptStatus extends Pick<PublicRegistrationEvent, "title" | "eventDate" | "isAllDay" | "startTime" | "endTime" | "location"> {
  status: "registered" | "waitlisted" | "cancelled";
  eventCancelled: boolean;
  canCancel: boolean;
  canManageWaitlistEmail: boolean;
  waitlistEmailEnabled: boolean;
}

export interface ServiceQualificationVerification {
  verifiedAt: string;
  reviewer: string;
  issuer: string;
  reference: string;
}

export interface ServiceQualificationVerificationHistoryEntry {
  id: string;
  action: "verified" | "updated" | "cleared";
  reviewer: string;
  recordedAt: string;
  issuer: string | null;
  reference: string | null;
}

export interface ChurchGroup {
  id: string;
  name: string;
  description: string;
  groupType?: string;
  groupTypeId?: string;
  groupTypeName?: string;
  tagIds?: string[];
  categoryId?: string | null;
  targetGroupId?: string | null;
  ageGroupIds?: string[];
  status: GroupLifecycleStatus;
  startsOn: string | null;
  endsOn: string | null;
  memberCount: number;
  memberIds: string[];
  memberDetails?: ChurchGroupMembership[];
  createdAt: string;
  publicSignupEnabled?: boolean;
  publicSignupState?: GroupPublicSignupState;
  publicSignupToken?: string;
  meetingPin?: { latitude: number; longitude: number };
  meetingPlace?: GroupMeetingPlace;
  publicMeetingPlace?: boolean;
  importedFrom?: "churchtools" | "elvanto";
}

export type GroupMeetingPlace = {
  name: string;
  street: string;
  postalCode: string;
  locality: string;
  country: string;
  visibility: "managers" | "members";
};

export type GroupLifecycleStatus = "active" | "draft" | "ended" | "archived";
export type GroupPublicSignupState = "open" | "scheduled" | "closed" | "disabled";

export interface ChurchGroupMembership {
  contactId: string;
  role: string;
  groupTypeRoleId?: string;
  groupTypeRoleName?: string;
  groupTypeRoleArchived?: boolean;
  status: "active" | "paused" | "waitlist";
  joinedOn?: string;
}

export interface CreateChurchGroup {
  name: string;
  description?: string;
  status?: GroupLifecycleStatus;
  startsOn?: string | null;
  endsOn?: string | null;
}

export interface StoredFile {
  id: string;
  title: string;
  category: string;
  fileName: string;
  contentType: string;
  fileSize: number;
  createdAt: string;
  folderId?: string | null;
}

export interface StoredFolder {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: string;
}

export interface BookableResource {
  id: string;
  name: string;
  category: "room" | "vehicle" | "equipment" | "other";
  description: string;
  location: string;
  capacity?: number;
  requiresApproval: boolean;
  active: boolean;
  importedFrom?: "churchtools";
}

export interface ResourceBooking {
  id: string;
  resourceId: string;
  resourceName: string;
  requestedBy: string | null;
  requesterName: string;
  purpose: string;
  startsAt: string;
  endsAt: string;
  status: "requested" | "approved" | "declined" | "cancelled";
  isIntakeRequest?: boolean;
  importedFrom?: "churchtools";
  createdAt: string;
}

export interface CreateBookableResource {
  name: string;
  category: BookableResource["category"];
  description?: string;
  location?: string;
  capacity?: number;
  requiresApproval: boolean;
  active: boolean;
}

export interface UpdateStoredFile {
  title: string;
  category: string;
}

export interface DepartmentProfile {
  id: string;
  location: string;
  timeZone: string;
  role: "site_admin" | "member" | "unassigned";
  enabledModules?: string[];
  permissions?: LocationPermission[];
  videoPermissions?: VideoPermission[];
  presenterPermissions?: PresenterPermission[];
  modulePermissions?: Record<string, string[]>;
}

export type VideoPermission = "video_basic" | "streaming_operator" | "stream_admin" | "routing_user" | "routing_admin";
export type PresenterPermission = "editor" | "operator" | "admin";
export type LocationPermission = "people_view_private" | "people_manage" | "events_manage" | "groups_manage" | "resources_manage";
export type ServerPermission = "server_view" | "server_troubleshoot" | "server_manage" | "server_api";

export type UpdateDepartmentProfile = Omit<DepartmentProfile, "id">;

export type CreateDepartment = Omit<DepartmentProfile, "id">;

export interface AuthenticatedUser {
  id: string;
  supportAccessExpiresAt?: string;
  supportAccessRemainingMs?: number;
  confidentialityRequired?: boolean;
  mfaEnabled?: boolean;
  mfaRequired?: boolean;
  mfaDirectRequired?: boolean;
  mfaGroupRequired?: boolean;
  mfaPersonRequired?: boolean;
  email?: string;
  username: string;
  displayName: string;
  role: "server_admin" | "user";
  mustChangePassword: boolean;
  canChangePassword?: boolean;
  dateTimeFormat: DateTimeFormat;
  language: UserLanguage;
  languageIsCustom: boolean;
  menuPreferences?: UserMenuPreferences | null;
  serverPermissions: ServerPermission[];
  isServiceUser?: boolean;
}

export interface UserMenuPreferences {
  order: string[];
  hidden: string[];
  sections: Array<{ id: string; name: string; itemIds: string[] }>;
  hiddenSections: string[];
  duplicates: Array<{ id: string; targetId: string; parentId?: string | null }>;
  startPageId?: string | null;
}

export type DateTimeFormat = "DD.MM.YYYY HH:MM" | "DD/MM/YYYY HH:MM" | "MM/DD/YYYY h:mm AM/PM" | "YYYY-MM-DD HH:MM";
export type UserLanguage = "en" | "de" | "fr" | "it";

export interface SiteUser {
  id: string;
  mfaEnabled?: boolean;
  mfaRequired?: boolean;
  mfaDirectRequired?: boolean;
  mfaGroupRequired?: boolean;
  mfaPersonRequired?: boolean;
  mfaRevision?: number;
  lastActiveAt: string | null;
  email?: string;
  username?: string;
  displayName: string;
  firstName?: string;
  lastName?: string;
  birthday?: string;
  street?: string;
  streetNumber?: string;
  postalCode?: string;
  city?: string;
  phoneNumbers: UserPhoneNumber[];
  relationships: UserRelationship[];
  accountRole: "server_admin" | "user";
  serverPermissions: ServerPermission[];
  isServiceUser: boolean;
  apiKeyEnabled?: boolean;
  serviceUserOwnerId?: string;
  serviceUserOwnerName?: string;
  adminNote?: string;
  isEnabled: boolean;
  canChangePassword: boolean;
  memberships: Array<{ departmentId: string; role: "site_admin" | "member"; contactId?: string; permissions?: LocationPermission[]; videoPermissions?: VideoPermission[]; presenterPermissions?: PresenterPermission[]; modulePermissions?: Record<string, string[]> }>;
}

export interface CreateSiteUser {
  email?: string;
  username?: string;
  displayName?: string;
  firstName?: string;
  lastName?: string;
  birthday?: string;
  street?: string;
  streetNumber?: string;
  postalCode?: string;
  city?: string;
  phoneNumbers?: UserPhoneNumber[];
  relationships?: UserRelationshipInput[];
  password?: string;
  accountRole: "server_admin" | "user";
  serverPermissions?: ServerPermission[];
  isServiceUser?: boolean;
  serviceUserOwnerId?: string;
  adminNote?: string;
  isEnabled?: boolean;
  canChangePassword?: boolean;
  memberships: Array<{ departmentId: string; role: "site_admin" | "member"; contactId?: string; permissions?: LocationPermission[]; videoPermissions?: VideoPermission[]; presenterPermissions?: PresenterPermission[]; modulePermissions?: Record<string, string[]> }>;
}

export type UserPhoneLabel = "home" | "mobile" | "work" | "work_mobile";

export interface UserPhoneNumber {
  label: UserPhoneLabel;
  number: string;
}

export type UserRelationshipKind = "spouse" | "parent" | "child" | "sibling" | "guardian" | "ward" | "other";

export interface UserRelationship {
  relatedUserId: string;
  relatedUserName: string;
  relationship: UserRelationshipKind;
}

export interface UserRelationshipInput {
  relatedUserId: string;
  relationship: UserRelationshipKind;
}

export interface AuthStatus {
  setupRequired: boolean;
  authenticated: boolean;
  confidentialityRequired?: boolean;
  demoMode?: boolean;
  selfSignupEnabled?: boolean;
  selfSignupSites?: Array<{ id: string; name: string }>;
  httpAccessMode?: HttpAccessMode;
  httpsOrigin?: string | null;
  setupLocation?: string;
  user?: AuthenticatedUser;
  csrfToken?: string;
}

export type HttpAccessMode = "none" | "warning" | "redirect";

export interface CreateAdminAccount {
  setupCode: string;
  location: string;
  email: string;
  username: string;
  displayName: string;
  password: string;
}

export interface LoginCredentials {
  identifier: string;
  password: string;
}

export * from "./check-in-label-templates.js";
export * from "./website-appearance.js";
export * from "./website-external-services.js";
export * from "./website-sidebar.js";
export * from "./website-visibility.js";
export * from "./website-overview.js";
export * from "./website-sharing.js";
export * from "./website-native-target.js";
export * from "./website-analytics.js";
