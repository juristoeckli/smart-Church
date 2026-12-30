import { ServiceRecurrence, type RepeatInterval } from "./ServiceRecurrence";
import { useTeamPreference } from "./AgendaTeamPreference";
import { MarkedServiceSongs } from "./MarkedServiceSongs";
import { VolunteerWorkload } from "./VolunteerWorkload";
import { StaffingFilterPresets, type StaffingPreset } from "./StaffingFilterPresets";
import { dutyResponse, staffingIdentityLabels, matchesEventRoleTarget, overlappingDuties, visibleDutySlots, staffingEndDate, dutyOverlapTime, conflictingVolunteerSlots, matchesRosterReadiness, type RosterReadiness, serviceRoleFamilies, isPreachingRole, nextServiceGatherings, restoreConflicts, hasEmptyChurchToolsRoster, matchesChurchToolsRoster, isChurchToolsRosterFilter, isPendingReviewTeam, pendingReviewTeams, withVisiblePastors, type ChurchToolsRosterFilter, eventPreachers, buildDutyCandidateContext, serviceEditTargets, archivedRemovalScope, matchesResponsibility, responsibilityFilters, responsibleIdsForEvent, responsiblePeople, staffingAssignment, staffingLabel, isStaffingPlaceholder, staffingDirectory, eventSearchTerms, matchesEventSearch, matchingScheduleCues, matchesTeamStaffing, teamStaffingFilters, type TeamStaffingFilter } from "./staffing-directory";
import { ResponsiblePeople, StaffingPerson, staffingPlaceholder } from "./StaffingPerson";
import { EventRegistrationFormSettings } from "./EventRegistrationFormSettings";
import { EventRegistrationWindow } from "./EventRegistrationWindow";
import { EventRegistrationQr } from "./EventRegistrationQr";
import { EventDescription, EventDescriptionEditor } from "./EventDescription";
import { EventDescriptionReferencePicker, useEventDescriptionReferences } from "./EventDescriptionReferences";
import { formatHeadingDuration, sectionItemTotals, ServicePlanHeadingEditor } from "./ServicePlanHeadingEditor";
import { EventOrganizerRegistration } from "./EventOrganizerRegistration";
import { EventParticipantUpdates } from "./EventParticipantUpdates";
import { ServiceEventChat } from "./ServiceEventChat";
import { StaffingRoleCatalog, StaffingRolePicker, useServiceStaffingRoles, type ServiceStaffingRole } from "./StaffingRoleCatalog";
import { duplicateVolunteerLabels, ServiceVolunteerOptions, type StaffingCandidateGroup } from "./ServiceVolunteerOptions";
import { orderStaffingPositions } from "./staffing-role-display";
import { EventDutyRequestHistory } from "./EventDutyRequestHistory";
import { DutyReminderTime } from "./DutyReminderTime";
import { EventDutyPreferences, type DutyPreferenceTarget } from "./EventDutyPreferences";
import { EventStaffingSuggestions, staffingSuggestionReasonLabels } from "./EventStaffingSuggestions";
import { useStaffingAvailability } from "./staffing-availability";
import { EventStaffingCategoryLineup } from "./EventStaffingCategoryLineup";
import { EventStaffingSubscriptions, useEventStaffingSubscriptions } from "./EventStaffingSubscriptions";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode, type SetStateAction } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, CalendarDays, Check, ChevronDown, ClipboardList, Clock3, Download, FileMusic, Headphones, Link2, LockKeyhole, Mail, MapPin, Music2, Pencil, Plus, Printer, Repeat2, Search, Settings2, SlidersHorizontal, Trash2, UnlockKeyhole, UserCheck, Users, X } from "lucide-react";
import { isPastorServiceRole, eventDescriptionPlainText, scheduleServicePlan, servicePlanHeadingDurations, type EventDescriptionReference, type BookableResource, type Contact, type CreateServiceEvent, type EventRegistration, type ServiceEvent, type ServiceEventCheckIn, type ServiceEventKind, type ServicePlanItem, type ServicePlanTemplate, type ServicePosition, type VisitorFollowUp, type WorshipSong } from "@smart-church/contracts";
import { formatUserDate } from "./date-format";
import { getActiveLanguage, translate, translateFor, type TranslationKey } from "./i18n";
import { canClaimServiceDuty, claimServiceDuty } from "./service-duty-claim";
import { ServicePositionResponse, UndoDutyResponseButton, preservePositionResponses } from "./ServicePositionResponse";
import { DutyAcceptanceForm, DutyDeclineForm } from "./DutyDeclineForm";
import { ModuleTranslationHost, translateModuleText, type DirectorySearchNavigation } from "./module-registry";
import { translationsForModule } from "./modules/translations";
import { mergeModuleTranslationOverrides } from "./modules/ui-translation-overrides";
import { ArrangementRepair } from "./ArrangementRepair";
import { PlanArrangementPicker, PlanSongPicker, WorshipPlanning } from "./WorshipPlanning";
import { ServicePlanResponsibilityEditor } from "./ServicePlanResponsibilityEditor";
import { RunSheetRoleReview } from "./RunSheetRoleReview";
import { MissingRunSheetRoles } from "./MissingRunSheetRoles";
import { scheduledRoleCues, useRunSheetStaffing } from "./RunSheetStaffing";
import { CueRoleAssignments, cueTeamLines, ServicePlanPeople } from "./ServicePlanPeople";
import { visiblePlanTitle, effectiveServicePlanRoles, personalPlanMatcher, additionalCueContacts, servicePlanPeople, servicePlanResponsibilityText, servicePlanRoleAssignees } from "./service-plan-responsibility-ui";
import { planArrangement, rehearsalLinks, returningSongIndex } from "./service-plan-song-details";
import { EventSongSequence } from "./EventSongSequence";
import { FillCueTimes, RunSheetTimingReview } from "./RunSheetTimingReview";
import { EventAgendaGroupNotes, TeamRunSheetCsv, type AgendaNavigator } from "./EventAgendaGroupNotes";
import { EventCalendarCreate } from "./EventCalendarCreate";
import { ScheduleIssueReport } from "./ScheduleIssueReport";
import { EventListCalendarLinks, ServiceEventCalendarLinks } from "./ServiceEventCalendarLinks";
import { scopedScheduleIssues, ScheduleIssueLinks, ServiceScheduleFilter, scopedTags, AppointmentTagFilter, EventCalendarFilter, eventMatchesAppointmentTags, eventMatchesCalendar, useEventCalendarIndex } from "./EventCalendarFilter";
import { canEmailAssignedStaff, pendingStaffIndexes, ServiceStaffEmail } from "./ServiceStaffEmail";
import { EventFactSelectionFields, useEventFactDefinitions } from "./EventFactSelectionFields";
import { applyServiceEventDefaults } from "./ServiceEventDefaultsFields";
import { ServiceResponsiblePeopleFields, ServiceStaffingDelegationField } from "./ServiceResponsiblePeopleFields";
import { MarkedFactsDownload, ServiceEventFactsPanel } from "./ServiceEventFactsPanel";
import { ServiceEventFilesPanel } from "./ServiceEventFilesPanel";
import { ChurchToolsEventAttachments } from "./ChurchToolsEventAttachments";
import { RosterQualificationReview, type QualificationTarget } from "./RosterQualificationReview";
import { hasQualifications, qualificationIssue, QualificationLoadAlert, RoleQualificationPicker, useVolunteerQualifications, VolunteerQualificationReview, type VolunteerQualification } from "./VolunteerQualificationReview";
import { VolunteerQualificationVerification } from "./VolunteerQualificationVerification";
import { EventVolunteerAvailabilityWarning, MarkedAvailabilityReview, VolunteerAvailability } from "./VolunteerAvailability";
import { allowedScheduleView, readScheduleView, rememberScheduleView, type ScheduleView } from "./schedule-view";
import { AttendanceFilters, emptyAttendanceFilters } from "./AttendanceFilters";
import { AttendanceTrends } from "./AttendanceTrends";
import { MissingAttendance } from "./MissingAttendance";
import { EventDateRangeControls, rangeLabel } from "./EventDateRangeControls";
import { schedulePeriod, withinScheduleRange, type EventDateRange } from "./event-date-range";
import { buildStaffingMatrix, StaffingRosterMatrix, CompareStaffingEvent } from "./StaffingRosterMatrix";
import { StaffingCategorySettings, staffingCategoryKey, useStaffingCategories } from "./StaffingCategorySettings";
import { StaffingColumnPreferences, useStaffingColumnPreferences } from "./StaffingColumnPreferences";
import { csvCell, downloadServiceCsv, printHtml } from "./service-exports";
import { downloadServicePlanPdf, servicePlanCsvRows, openServicePlanPrint, servicePlanSectionHeading, servicePlanSongDetails } from "./service-plan-print";
import { PersonalRunSheets, hasLiveRunSheet, LiveRunSheet, LiveRunSheetDialog, LiveRunSheetShortcut } from "./LiveRunSheet";
import { RunSheetRowActions, useRunSheetOrdering } from "./RunSheetRowActions";
import { normalizeServicePlanTiming, ServicePlanTimingBoundary, withoutSourceOffsets } from "./ServicePlanTimingBoundary";
import { SharedEventAgenda } from "./SharedEventAgenda";
import { CopyEventAgenda, InsertTemplateItems, PlanTemplatePicker, type TemplateChoices } from "./CopyEventAgenda";
import { MultiEventStaffing } from "./MultiEventStaffing";
import { isRestrictedStaffingRole, restrictedStaffingRoleIds, useStaffingRoleCandidates } from "./staffing-role-candidates";
import { StaffingRoleSlotCounts, updateServicePlanRoleReference, updateStaffingSlotCount } from "./StaffingRoleSlotCounts";
import { EventAgendaTitle } from "./EventAgendaTitle";
import { EventAgendaDelete } from "./EventAgendaDelete";
import { useSongReviewFilter } from "./useSongReviewFilter";
import { EventSongUsageReview } from "./EventSongUsageReview";
import { CalendarRosterSlots, CalendarStaffing, OwnCalendarDuty } from "./OwnCalendarDuty";
import { SongTimingReview, FillSongDurations, servicePlanSongPatch, UseArrangementDuration } from "./WorshipArrangementDuration";
import { ServiceProjectionExports } from "./ServiceProjectionExports";
import { ownCalendarAbsenceForDate, useOwnCalendarAbsences } from "./own-calendar-absences";
import { serviceCueLinkUrl, servicePlanLinkUrl, servicePositionLinkUrl, visiblePositionRoleId } from "./service-plan-link";
import { subscribeRealtime } from "./realtime";
import { buildOwnDutyRows, OwnDutyExports } from "./OwnDutyExports";
import { DutyCalendarSubscription } from "./DutyCalendarSubscription";
import { OpenDutyDigestSettings } from "./OpenDutyDigestSettings";
import { DutyEmailSettings } from "./DutyEmailSettings";
import { CancellationImpact, MarkedEventCancellation, waitingLabel } from "./MarkedEventCancellation";
import { ServiceTeamReview } from "./modules/churchtools-sync/ServiceTeamReview";
import { MarkedStaffingRefresh } from "./modules/churchtools-sync/MarkedStaffingRefresh";
import { EventStaffingRefresh, type StaffingRefreshReport } from "./modules/churchtools-sync/EventStaffingRefresh";

import { templateFromEventDraft, templateFromServiceAgenda, templateRoster, templateDraftSettings } from "./service-plan-template";
import { SaveEventDraftTemplate } from "./SaveEventDraftTemplate";


type EventFilter = "upcoming" | "all" | "past" | "range";

const UNCATEGORIZED_ROLE_FILTER = "__uncategorized_roles__";
type ManageableEventRegistration = Omit<EventRegistration, "status"> & { status: EventRegistration["status"] | "cancelled" };
type EventPositionSwap = { id: string; event_id: string; event_title: string; event_date: string; target_event_id: string; target_event_title: string; target_event_date: string; from_position_index: number; from_position_name: string; to_position_index: number; to_position_name: string; requester_contact_id: string; requester_name: string; target_contact_id: string; target_name: string; status: "pending" | "accepted" | "declined" | "cancelled"; created_at: string; canRespond: boolean; canCancel: boolean; canAccept?: boolean };
type QualificationDraft = Omit<VolunteerQualification, "id" | "expirations"> & { expirations: Record<string, string | null> };



function VolunteerQualificationSettings({ initialTarget, alert, departmentId, csrfToken, today, contacts, qualifications, onChanged, onClose }: { initialTarget?: QualificationTarget; alert: ReactNode; departmentId: string; csrfToken: string; today: string; contacts: Contact[]; qualifications: VolunteerQualification[]; onChanged: () => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState("");
  const [category, setCategory] = useState("General");
  const [drafts, setDrafts] = useState<Record<string, QualificationDraft>>({});
  const [requestedReview, setRequestedReview] = useState<{ qualificationId: string; contactId: string } | null>(initialTarget?.verify ? initialTarget : null);
  useEffect(() => {
    if (!initialTarget || initialTarget.verify) return;
    const { qualificationId, contactId } = initialTarget;
    (document.getElementById(`qualification-expiration-${qualificationId}-${contactId}`)
      ?? document.getElementById(`qualification-settings-${qualificationId}`))?.focus();
  }, [initialTarget]);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusyId("new"); setError("");
    try {
      const response = await fetch("/api/events/volunteer-qualifications", { method: "POST", headers: { "content-type": "application/json", "x-department-id": departmentId }, body: JSON.stringify({ name, category }) });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not create this qualification.");
      setName(""); await onChanged();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not create this qualification."); }
    finally { setBusyId(""); }
  }
  const edit = (item: VolunteerQualification): QualificationDraft => drafts[item.id] ?? { ...item, expirations: {} };
  async function save(qualification: VolunteerQualification) {
    const draft = edit(qualification);
    setBusyId(qualification.id); setError("");
    try {
      const response = await fetch(`/api/events/volunteer-qualifications/${qualification.id}`, { method: "PUT", headers: { "content-type": "application/json", "x-department-id": departmentId }, body: JSON.stringify({ name: draft.name, category: draft.category, active: draft.active,
        ...(draft.requiresVerification !== qualification.requiresVerification ? { requiresVerification: draft.requiresVerification ?? false } : {}) }) });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not save this qualification.");
      if (draft.active) {
        const roster = await fetch(`/api/events/volunteer-qualifications/${qualification.id}/volunteers`, { method: "PUT", headers: { "content-type": "application/json", "x-department-id": departmentId }, body: JSON.stringify({ contactIds: draft.contactIds, expirations: Object.fromEntries(Object.entries(draft.expirations).filter(([id]) => draft.contactIds.includes(id))) }) });
        const rosterResult = await roster.json() as { error?: string };
        if (!roster.ok) throw new Error(rosterResult.error ?? "Could not update the qualified volunteers.");
      }
      await onChanged();
      setDrafts((current) => { const { [qualification.id]: _saved, ...remaining } = current; return remaining; });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save this qualification."); }
    finally { setBusyId(""); }
  }
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}><section className="modal qualification-manager-modal" role="dialog" aria-modal="true" aria-labelledby="qualification-manager-title"><div className="modal-heading"><div><span className="eyebrow">EVENT STAFFING</span><h2 id="qualification-manager-title">Volunteer qualifications</h2><p>Create categories and match location volunteers to qualifications.</p></div><button className="icon-button" type="button" aria-label="Close" onClick={onClose}><X size={19} /></button></div>
    {alert}
    {error && <p role="alert" className="qualification-manager-error">{error}</p>}
    <form className="qualification-create-form" onSubmit={(event) => void create(event)}><label>Qualification<input required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} placeholder="First aid" /></label><label>Category<input required maxLength={80} value={category} onChange={(event) => setCategory(event.target.value)} placeholder="Safety" /></label><button className="button button-primary" type="submit" disabled={busyId === "new"}>{busyId === "new" ? "Adding…" : "Add qualification"}</button></form>
    <VolunteerQualificationReview qualifications={qualifications} contacts={contacts} today={today} onReview={(qualificationId, contactId, status) => {
      if (status === "verification") setRequestedReview({ qualificationId, contactId });
      else (document.getElementById(`qualification-expiration-${qualificationId}-${contactId}`)
        ?? document.getElementById(`qualification-settings-${qualificationId}`))?.focus();
    }} />
    <div className="qualification-manager-list">{qualifications.map((item) => { const draft = edit(item); return <article className="qualification-manager-row" key={item.id} id={`qualification-settings-${item.id}`} tabIndex={-1}><div className="qualification-manager-fields"><label>Name<input maxLength={80} value={draft.name} onChange={(event) => setDrafts((current) => ({ ...current, [item.id]: { ...draft, name: event.target.value } }))} /></label><label>Category<input maxLength={80} value={draft.category} onChange={(event) => setDrafts((current) => ({ ...current, [item.id]: { ...draft, category: event.target.value } }))} /></label><label className="qualification-manager-active"><input type="checkbox" checked={draft.active} onChange={(event) => setDrafts((current) => ({ ...current, [item.id]: { ...draft, active: event.target.checked } }))} /> Active</label><label className="qualification-manager-active">
      <input type="checkbox" checked={draft.requiresVerification ?? false} onChange={(event) => setDrafts((current) => ({ ...current, [item.id]: { ...draft, requiresVerification: event.target.checked } }))} />
      Require verification for staffing
    </label></div><label>Volunteers who hold this qualification<select multiple disabled={!draft.active} value={draft.contactIds} onChange={(event) => setDrafts((current) => ({ ...current, [item.id]: { ...draft, contactIds: Array.from(event.currentTarget.selectedOptions, (option) => option.value) } }))}>{contacts.filter((person) => person.status === "member").map((person) => <option key={person.id} value={person.id}>{person.firstName} {person.lastName}</option>)}</select><small>Hold Ctrl or Command to select multiple volunteers.</small></label>{draft.active && draft.contactIds.length > 0 && <fieldset className="qualification-expirations">
        <legend>Expiration dates</legend>
        <small>A qualification is valid through the selected date. Leave the date blank for no expiration.</small>
        {contacts.filter((person) => draft.contactIds.includes(person.id)).map((person) => {
          const date = Object.hasOwn(draft.expirations, person.id) ? draft.expirations[person.id] : item.expirations?.[person.id];
          return <label key={person.id}>{person.firstName} {person.lastName}
            <input type="date" id={`qualification-expiration-${item.id}-${person.id}`} value={date ?? ""} onChange={(event) => {
              const expiresOn = event.target.value || null;
              setDrafts((current) => ({ ...current, [item.id]: { ...draft, expirations: { ...draft.expirations, [person.id]: expiresOn } } }));
            }} />
          </label>;
        })}
      </fieldset>}
      <VolunteerQualificationVerification departmentId={departmentId} csrfToken={csrfToken} qualificationId={item.id}
        active={item.active} contacts={contacts} contactIds={item.contactIds} onChanged={onChanged}
        requestedReview={requestedReview?.qualificationId === item.id ? requestedReview : null} />
      <button className="button button-secondary" type="button" disabled={busyId === item.id} onClick={() => void save(item)}>{busyId === item.id ? "Saving…" : "Save"}</button></article>; })}{!qualifications.length && <p className="empty-state">No volunteer qualifications have been defined yet.</p>}</div>
    </section></div>;
}

const eventKinds: { value: ServiceEventKind; label: TranslationKey }[] = [
  { value: "service", label: "events.kind.service" },
  { value: "meeting", label: "events.kind.meeting" },
  { value: "community", label: "events.kind.community" },
  { value: "other", label: "events.kind.other" },
];

const eventTranslations = mergeModuleTranslationOverrides("core-events", translationsForModule("core-events"));
const translateEventText = (message: string) => translateModuleText(message, eventTranslations, getActiveLanguage());

function departmentDateString(timeZone: string, date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function formatEventDate(value: string) {
  return formatUserDate(value);
}

function eventRegistrationCapacityLabel(event: ServiceEvent) {
  if (event.registrationCapacity == null || (event.registrationCount ?? 0) < event.registrationCapacity) return "";
  return translate(event.registrationWaitlistMode === "disabled" ? "events.registrationCapacityFull" : "events.waitlistOpen");
}

function eventTimeLabel(event: ServiceEvent) {
  return event.isAllDay ? translate("events.allDay") : `${event.startTime}${event.endTime ? `–${event.endTime}${event.endTime < event.startTime ? " (+1)" : ""}` : ""}`;
}

function formatShortDate(value: string) {
  const [day = "", month = ""] = formatUserDate(value).replace(/[./-]/g, " ").split(/\s+/);
  return { day, month };
}

function eventKindLabel(kind: ServiceEventKind) {
  const key = eventKinds.find((item) => item.value === kind)?.label ?? "events.kind.other";
  return translate(key);
}

function groupRegistrations(registrations: ManageableEventRegistration[]) {
  const grouped = new Map<string, ManageableEventRegistration[]>();
  for (const registration of registrations) {
    const key = registration.partyId ?? registration.id;
    const group = grouped.get(key) ?? [];
    group.push(registration);
    grouped.set(key, group);
  }
  return Array.from(grouped, ([key, group]) => ({
    key,
    attendees: group.sort((left, right) => Number(Boolean(left.additionalAttendee)) - Number(Boolean(right.additionalAttendee))),
  }));
}

function registrationAttendeeRole(registration: ManageableEventRegistration) {
  if (registration.additionalAttendee) return "Guest";
  return registration.partyId ? "Primary contact" : "";
}

function previousYearDate(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  const prior = new Date(0);
  prior.setUTCFullYear(year - 1, month, 0);
  if (year <= 1 || !Number.isFinite(prior.getTime())) return "";
  return [String(year - 1).padStart(4, "0"), String(month).padStart(2, "0"), String(Math.min(day, prior.getUTCDate())).padStart(2, "0")].join("-");
}

function filterAttendanceDates(events: ServiceEvent[], from: string, through: string) {
  return events.filter((event) => event.attendanceRecordedAt && (!from || event.eventDate >= from) && (!through || event.eventDate <= through));
}

function sumAttendance(events: ServiceEvent[]) {
  return events.reduce((counts, event) => ({
    adults: counts.adults + (event.attendanceAdults ?? 0),
    children: counts.children + (event.attendanceChildren ?? 0),
  }), { adults: 0, children: 0 });
}

type EventDescriptionDraft = { value: string; formatted: boolean };

function eventPayload(form: HTMLFormElement, draft: EventDescriptionDraft): CreateServiceEvent {
  const values = new FormData(form);
  const isAllDay = values.get("isAllDay") === "on";
  const endTime = String(values.get("endTime")).trim();
  const source = draft.value.trim();
  const description = draft.formatted ? eventDescriptionPlainText(source) : source;
  const recurrenceInterval = String(values.get("recurrence") ?? "");
  const openDuties = values.getAll("recurrenceOpenDuty").map(value => {
    const [date, index, contactId] = String(value).split(":");
    return { date, positionIndex: Number(index), contactId };
  });
  const excludedDates = values.getAll("recurrenceExcludedDate").map(String);
  const movedDates = Array.from(values.entries()).flatMap(([name, value]) =>
    name.startsWith("recurrenceMove:") ? [{ from: name.slice("recurrenceMove:".length), to: String(value) }] : []);
  return {
    title: String(values.get("title")).trim(),
    kind: String(values.get("kind")) as ServiceEventKind,
    eventDate: String(values.get("eventDate")),
    isAllDay,
    startTime: isAllDay ? "00:00" : String(values.get("startTime")),
    ...(!isAllDay && endTime ? { endTime } : {}),
    location: String(values.get("location")).trim(),
    ...(description ? { description } : {}),
    descriptionMarkdown: draft.formatted && source ? source : null,
    registrationEnabled: values.get("registrationEnabled") === "on",
    ...(values.get("registrationCapacity") ? { registrationCapacity: Number(values.get("registrationCapacity")) } : {}),
    delegateStaffing: values.get("delegateStaffing") === "on",
    ...(recurrenceInterval ? { recurrence: { interval: recurrenceInterval as Exclude<RepeatInterval, "">, endDate: String(values.get("recurrenceEndDate")), ...(excludedDates.length ? { excludedDates } : {}), ...(movedDates.length ? { movedDates } : {}), ...(openDuties.length ? { openDuties } : {}) } } : {}),
  };
}

type RoleNoteLinks = { event: ServiceEvent; slots: Map<number, "add" | "open"> };

function focusStaffingItem(id: string) {
  const target = document.getElementById(id);
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: "center" });
}

function dutyResponseLabel(position: ServicePosition) {
  const response = position.contactId ? dutyResponse(position) : position.responseStatus ?? position.sourceResponseStatus;
  return response === "accepted" ? translate("events.accepted")
    : response === "declined" ? translate("events.declined")
    : response === "pending" ? translate("events.awaitingResponse") : "";
}

function teamPositionLink(slot: ServicePosition, index: number, name: string, showPosition: boolean, open?: (index: number) => void) {
  const responseLabel = dutyResponseLabel(slot);
  return <button className="event-name-trigger" type="button" key={index} data-no-translate
    title={slot.name + " #" + (index + 1)} onClick={() => open ? open(index) : focusStaffingItem("event-role-row-" + index)}>
    {name}{responseLabel && <small> · {responseLabel}</small>}
    <small className={showPosition ? undefined : "sr-only"}> · {[slot.category?.trim(), slot.name].filter(Boolean).join(" · ")} #{index + 1}</small>
  </button>;
}

function EventSpeakers({ event, directory, preachingLabel, open }: {
  open?: (index: number) => void;
  event: ServiceEvent; directory: ReadonlyMap<string, string>; preachingLabel: string;
}) {
  function group(names: string[], title: string, matches: (role: string) => boolean) {
    if (!names.length) return null;
    const speakers = names.map(name => {
      const links = event.cancelledAt ? [] : (event.positions ?? []).flatMap((slot, index) => {
        if (!matches(slot.name) || (slot.responseStatus ?? slot.sourceResponseStatus) === "declined") return [];
        const label = staffingLabel(slot);
        if (isStaffingPlaceholder(label)) return [];
        const resolved = slot.contactId && directory.get(slot.contactId);
        const preferred = resolved?.trim() && names.some(value => value.trim() === resolved.trim()) ? resolved.trim() : label;
        if (preferred !== name.trim()) return [];
        return [{slot, index}];
      });
      if (open) return links.length
        ? links.map(({slot, index}) => teamPositionLink(slot, index, name, links.length > 1, open))
        : <span key={name}>{name}</span>;
      return links.length ? links.map(({slot, index}) => <div key={index}>
        {teamPositionLink(slot, index, name, links.length > 1)}
      </div>) : <div key={name}>{name}</div>;
    });
    if (open) return <small className="event-list-speakers" style={{display:"flex", flexWrap:"wrap", gap:"0.4em", alignItems:"baseline"}}>
      {title} · <span data-no-translate style={{display:"contents"}}>{speakers}</span>
    </small>;
    return <div className="event-speakers"><dt>{title}</dt><dd data-no-translate>{speakers}</dd></div>;
  }
  const pastors = event.pastorNames ?? [];
  return <>{group(pastors, pastors.length === 1 ? "Pastor" : "Pastors", isPastorServiceRole)}
    {group(eventPreachers(event, directory), preachingLabel, isPreachingRole)}</>;
}

type FollowUpReminders = { eligible: Set<number>; prepare: (indices: Set<number>) => void };



function ImportedContactReview({ positions }: { positions: ServicePosition[] }) {
  const rows = orderStaffingPositions(positions).filter(({ position }) =>
    position.name.trim() && matchesTeamStaffing(position, "sourceNameOnly"));
  if (!rows.length) return null;
  return <details className="event-schedule-disclosure imported-contact-review">
    <summary>{staffingIdentityLabels(getActiveLanguage()).sourceNameOnly} ({rows.length})</summary>
    <p>{({
      en: "Permissions may hide contact links. Check the assignment in ChurchTools before linking a person.",
      de: "Berechtigungen können Kontaktlinks verbergen. Prüfe vor dem Verknüpfen die Zuweisung in ChurchTools.",
      fr: "Les droits peuvent masquer les liens. Vérifiez l’affectation dans ChurchTools avant de relier une personne.",
      it: "I permessi possono nascondere i collegamenti. Verifica l’incarico in ChurchTools prima di collegare una persona.",
    })[getActiveLanguage()]}</p>
    <div className="event-duty-quick-filters">{rows.map(({ position, index }) =>
      <button type="button" key={index} className="button button-secondary" data-no-translate
        onClick={() => focusStaffingItem("event-role-row-" + index)}>
        {[position.category, position.name, "#" + (index + 1)].filter(Boolean).join(" · ")}
      </button>)}</div>
  </details>;
}

function EventStaffingFollowUp({ event, positions, reminders, assign }: {
  event: ServiceEvent;
  positions: ServicePosition[];
  reminders?: FollowUpReminders;
  assign?: (index: number, mode: "fill" | "replace", trigger: HTMLButtonElement) => void;
}) {
  const [picked, setPicked] = useState(new Set<string>());
  const identity = (index: number) => {
    const slot = positions[index];
    return JSON.stringify([index, slot.contactId, slot.staffingRoleId, slot.name, slot.category, slot.lastUnansweredReminderEmailSentAt]);
  };
  const [choose, draft] = {
    en: ["Select for reminder", "Prepare reminder"],
    de: ["Für Erinnerung auswählen", "Erinnerung vorbereiten"],
    fr: ["Sélectionner pour le rappel", "Préparer le rappel"],
    it: ["Seleziona per il promemoria", "Prepara promemoria"]
  }[getActiveLanguage()];
  const [category, setCategory] = useState("");
  const [scope, setScope] = useState("");
  const scopes = {
    en: ["Follow-up filter", "All follow-up", "Need cover", "Awaiting response", "Names unavailable", "No matching duties"],
    de: ["Nachverfolgung filtern", "Alle offenen Dienste", "Ersatz oder Besetzung nötig", "Antwort ausstehend", "Namen nicht verfügbar", "Keine passenden Dienste"],
    fr: ["Filtrer le suivi", "Tout le suivi", "Postes à pourvoir", "En attente de réponse", "Noms indisponibles", "Aucun poste correspondant"],
    it: ["Filtra incarichi", "Tutti gli incarichi aperti", "Da coprire", "In attesa di risposta", "Nomi non disponibili", "Nessun incarico corrispondente"]
  }[getActiveLanguage()];
  const counts = new Map<string, number>();
  const statusCounts = new Map<TeamStaffingFilter, number>();
  const categories = new Map<string, { label: string; count: number }>();
  const groups = new Map<TeamStaffingFilter, ReturnType<typeof orderStaffingPositions>>();
  for (const entry of orderStaffingPositions(positions)) {
    if (!entry.position.name.trim()) continue;
    const status = (["concealed", "unresolved", "declined", "unfilled", "awaiting"] as const)
      .find(filter => matchesTeamStaffing(entry.position, filter));
    if (!status) continue;
    const label = entry.position.category?.trim();
    const key = label ? "category:" + staffingCategoryKey(label) : UNCATEGORIZED_ROLE_FILTER;
    categories.set(key, { label: categories.get(key)?.label ?? (label || translateEventText("Uncategorized")),
      count: (categories.get(key)?.count ?? 0) + 1 });
    if (category && key !== category) continue;
    const bucket = status === "declined" || status === "unfilled" ? "cover" : status === "awaiting" ? "pending" : "unknown";
    counts.set(bucket, (counts.get(bucket) ?? 0) + 1);
    statusCounts.set(status, (statusCounts.get(status) ?? 0) + 1);
    if (scope && scope !== bucket && scope !== status) continue;
    const slots = groups.get(status) ?? [];
    slots.push(entry);
    groups.set(status, slots);
  }
  const eligible = (groups.get("awaiting") ?? []).filter(({index}) => reminders?.eligible.has(index));
  const selected = eligible.filter(({index}) => picked.has(identity(index)));
  const withoutReminder = eligible.filter(({position}) => !position.lastUnansweredReminderEmailSentAt);
  const recipients = new Set(selected.map(({position}) => position.contactId)).size;
  const [allPending, onlyNew, clear, people] = {
    en: ["Select all eligible duties", "Select only duties without a recorded reminder", "Clear duties", "Recipients"],
    de: ["Alle verfügbaren Dienste auswählen", "Nur Dienste ohne erfasste Erinnerung auswählen", "Auswahl aufheben", "Empfänger"],
    fr: ["Sélectionner tous les services éligibles", "Uniquement les services sans rappel enregistré", "Effacer la sélection", "Destinataires"],
    it: ["Seleziona tutti gli incarichi idonei", "Solo incarichi senza promemoria registrato", "Cancella selezione", "Destinatari"]
  }[getActiveLanguage()];
  if (!categories.size) return null;
  const [allCategories, gone, resetHint] = {
    en: ["All categories", "No positions in this category need follow-up.", "Changing filters clears the reminder selection."],
    de: ["Alle Kategorien", "In dieser Kategorie ist keine Nachverfolgung nötig.", "Ein Filterwechsel löscht die Erinnerungsauswahl."],
    fr: ["Toutes les catégories", "Aucun suivi nécessaire pour cette catégorie.", "Changer de filtre efface la sélection des rappels."],
    it: ["Tutte le categorie", "Nessun incarico da verificare in questa categoria.", "Cambiando filtro si azzera la selezione dei promemoria."]
  }[getActiveLanguage()];
  const title = { en: "Staffing follow-up", de: "Offene Dienstplanung", fr: "Suivi des affectations", it: "Verifica degli incarichi" }[getActiveLanguage()];
  const statusOrder = ["unfilled", "declined", "awaiting", "concealed", "unresolved"] as const;
  const exportLabel = {
    en: "Export filtered duties (CSV)", de: "Gefilterte Dienste exportieren (CSV)",
    fr: "Exporter les postes filtrés (CSV)", it: "Esporta incarichi filtrati (CSV)"
  }[getActiveLanguage()];
  function exportFollowUp() {
    downloadServiceCsv("staffing-follow-up-" + event.eventDate + ".csv", [
      ["Date", "Event", "Start", "Position number", "Category", "Role", "Follow-up", "Last reminder (UTC)"],
      ...statusOrder.flatMap(status => (groups.get(status) ?? []).map(({position, index}) => [
        event.eventDate, event.title, event.isAllDay ? "" : event.startTime ?? "", index + 1,
        position.category?.trim() ?? "", position.name, translateEventText(teamStaffingFilters[status]),
        status === "awaiting" && reminders?.eligible.has(index) ? position.lastUnansweredReminderEmailSentAt ?? "" : ""
      ]))
    ]);
  }
  return <details className="event-staffing-follow-up">
    <summary>{title} ({[...groups.values()].reduce((sum, slots) => sum + slots.length, 0)}){category && " · " + (categories.get(category)?.label ?? gone)}</summary>
    {(categories.size > 1 || category) && <label>{translateEventText("Staffing category")}
      <select value={category} onChange={change => {
        setCategory(change.currentTarget.value);
        setScope("");
        setPicked(new Set());
      }}>
        <option value="">{allCategories}</option>
        {category && !categories.has(category) && <option value={category} disabled>{gone}</option>}
        {[...categories].map(([key, item]) => <option key={key} value={key}>{item.label} ({item.count})</option>)}
      </select>
    </label>}
    {(counts.size > 1 || scope) && <label>{scopes[0]}
      <select className="follow-up-scope" value={scope} onChange={change => {
        setScope(change.currentTarget.value);
        setPicked(new Set());
      }}>
        <option value="">{scopes[1]}</option>
        {["cover", "pending", "unknown"].map((key, index) => (counts.has(key) || scope === key) &&
          <option key={key} value={key}>{scopes[index + 2]} ({counts.get(key) ?? 0})</option>)}
        {([["unfilled", "declined"], ["concealed", "unresolved"]] as const).map(pair => pair.map(status => {
          if (scope !== status && !pair.every(key => statusCounts.has(key))) return null;
          return <option key={status} value={status}>{translateEventText(teamStaffingFilters[status])} ({statusCounts.get(status) ?? 0})</option>;
        }))}
      </select>
      {!groups.size && <small role="status">{scopes[5]}</small>}
    </label>}
    {selected.length > 0 && (categories.size > 1 || counts.size > 1) && <small>{resetHint}</small>}
    <button type="button" className="button button-secondary export-follow-up" disabled={!groups.size} onClick={exportFollowUp}>
      <Download size={15} />{exportLabel}
    </button>
    {statusOrder.map(status => {
      const slots = groups.get(status);
      return slots && <div key={status} data-status={status}>
        <strong>{translateEventText(teamStaffingFilters[status])} ({slots.length})</strong>
        {status === "awaiting" && reminders && eligible.length > 0 &&
          <div className="follow-up-selection">
            <button type="button" className="button button-quiet" disabled={selected.length === eligible.length}
              onClick={() => setPicked(new Set(eligible.map(({index}) => identity(index))))}>{allPending} ({eligible.length})</button>
            {withoutReminder.length < eligible.length && <button type="button" className="button button-quiet"
              disabled={!withoutReminder.length} onClick={() => setPicked(new Set(withoutReminder.map(({index}) => identity(index))))}>
              {onlyNew} ({withoutReminder.length})</button>}
            <button type="button" className="button button-quiet" disabled={!selected.length}
              onClick={() => setPicked(new Set())}>{clear}</button>
            <small role="status">{people} ({recipients})</small>
          </div>}
        <div>{slots.map(({ position, index }) => <span key={index}>
          {status === "awaiting" && reminders?.eligible.has(index) && <input type="checkbox"
            aria-label={[choose, position.category, position.name, "#" + (index + 1)].filter(Boolean).join(" · ")}
            checked={picked.has(identity(index))} onChange={e => {
              const next = new Set(picked);
              if (e.currentTarget.checked) next.add(identity(index));
              else next.delete(identity(index));
              setPicked(next);
            }} />}
          <button type="button" className="button button-quiet"
          key={index} data-no-translate onClick={() => focusStaffingItem("event-role-row-" + index)}>
          {[position.category, position.name].filter(Boolean).join(" · ")} #{index + 1}
        </button>
          {assign && !position.churchToolsManaged && (
            (status === "unfilled" && !position.contactId && !staffingLabel(position)) ||
            (status === "declined" && position.canEditAssignment && (position.contactId || position.guestAssigneeName))
          ) && <button type="button" className="button button-secondary follow-up-assign"
            onClick={e => assign(index, status === "unfilled" ? "fill" : "replace", e.currentTarget)}>
            {status === "unfilled" ? translateEventText("Fill role") : {
              en: "Find replacement", de: "Ersatz suchen", fr: "Trouver un remplaçant", it: "Trova sostituto"
            }[getActiveLanguage()]}
            <span className="sr-only" data-no-translate> · {position.name} #{index + 1}</span>
          </button>}
          {status === "awaiting" && reminders?.eligible.has(index) &&
            <DutyReminderTime unansweredAt={position.lastUnansweredReminderEmailSentAt} />}
        </span>)}</div>
        {status === "awaiting" && reminders && eligible.length > 0 &&
          <button type="button" className="button button-secondary prepare-follow-up" disabled={!selected.length}
            onClick={() => reminders.prepare(new Set(selected.map(slot => slot.index)))}>{draft} ({selected.length})</button>}
      </div>;
    })}
  </details>;
}

function EventTeamHighlights({ event, directory }: { event: ServiceEvent; directory: ReadonlyMap<string, string> }) {
  if (event.cancelledAt) return null;
  const labels = {
    en: ["Audio", "Video or projection", "Music", "Host"],
    de: ["Ton", "Video oder Projektion", "Musik", "Moderation"],
    fr: ["Son", "Vidéo ou projection", "Musique", "Présidence"],
    it: ["Audio", "Video o proiezione", "Musica", "Conduzione"]
  }[getActiveLanguage()];
  const teams = ["Audio", "Video", "Music", "Moderation"] as const;
  const visible = orderStaffingPositions(event.positions ?? []).flatMap(({position: slot, index}) => {
    if (!slot.name.trim() || (slot.responseStatus ?? slot.sourceResponseStatus) === "declined"
      || isPastorServiceRole(slot.name) || isPreachingRole(slot.name)) return [];
    const label = staffingLabel(slot);
    if (isStaffingPlaceholder(label)) return [];
    const name = (slot.contactId && directory.get(slot.contactId)?.trim()) || label;
    if (!name || isStaffingPlaceholder(name)) return [];
    return [{slot, index, name, families: teams.filter(team => serviceRoleFamilies[team](slot.name))}];
  });
  const other = visible.filter(entry => !entry.families.length);
  const otherLinks = other.map(({slot, index, name}) => <div key={index}>
    {teamPositionLink(slot, index, name, true)}
  </div>);
  return <>{teams.map((team, familyIndex) => {
    const entries = visible.filter(entry => entry.families.includes(team));
    return entries.length ? <div className="event-team-highlight" key={team}><dt>{labels[familyIndex]}</dt>
      <dd>{entries.map(({slot, index, name}) => <div key={index}>
        {teamPositionLink(slot, index, name, entries.length > 1)}
      </div>)}</dd></div> : null;
  })}
    {other.length > 0 && <div className="event-other-assignments">
      <dt>{{en:"Other assignments", de:"Weitere Dienste", fr:"Autres affectations", it:"Altri incarichi"}[getActiveLanguage()]}</dt>
      <dd>{otherLinks.slice(0, 4)}
        {other.length > 4 && <details><summary>{{
          en:"More assignments", de:"Mehr Dienste", fr:"Plus d’affectations", it:"Altri incarichi"
        }[getActiveLanguage()]} ({other.length - 4})</summary>{otherLinks.slice(4)}</details>}
      </dd>
    </div>}
  </>;
}

type RoleNoteDraft = { value: string; original: string };
type RoleNoteDrafts = Map<string, Map<number, RoleNoteDraft>>;

function EventPositionStaffNotes({ event, departmentId, canManage, csrfToken, onLinks, drafts }: {
  drafts: RoleNoteDrafts;
  onLinks: (links: RoleNoteLinks | undefined) => void;
  event: ServiceEvent; departmentId: string; canManage: boolean; csrfToken: string;
}) {
  const editable = canManage && event.importedFrom !== "churchtools" && event.importedFrom !== "elvanto";
  const [load, setLoad] = useState<"loading" | "failed" | "ready" | "outdated">("loading");
  const [attempt, setAttempt] = useState(0);
  const [saved, setSaved] = useState<Record<number, string>>({});
  const [revision] = useState(event.rosterRevision);
  const [conflicts, setConflicts] = useState<Record<number, string | undefined>>({});
  const stale = !revision || revision !== event.rosterRevision;
  const draftKey = JSON.stringify([event.id, revision]);
  function remember(index: number, value: string, original: string) {
    const entries = drafts.get(draftKey) ?? new Map<number, RoleNoteDraft>();
    if (value.trim() === original) entries.delete(index);
    else entries.set(index, { value, original });
    if (entries.size) drafts.set(draftKey, entries);
    else drafts.delete(draftKey);
  }
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [savingIndex, setSavingIndex] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setLoad("loading"); setNotes({}); setMessage(""); setError("");
    void fetch(`/api/events/${event.id}/position-notes`, { headers: { "x-department-id": departmentId }, signal: controller.signal })
      .then(async (response) => ({ response, data: await response.json() as Array<{ positionIndex: number; note: string; roleName?: string; category?: string }> | { error?: string } }))
      .then(({ response, data }) => {
        if (controller.signal.aborted) return;
        if (response.status === 403 && !canManage) { setLoad("ready"); return; }
        if (!response.ok || !Array.isArray(data)) throw Error();
        const roster = response.headers.get("x-roster-revision");
        if ((roster && roster !== revision) || data.some(item => {
          const slot = event.positions?.[item.positionIndex];
          return item.roleName !== undefined && (slot?.name.trim() !== item.roleName || (slot?.category?.trim() ?? "") !== item.category);
        })) { setLoad("outdated"); return; }
        const loaded = Object.fromEntries(data.map(item => [item.positionIndex, item.note]));
        const current = { ...loaded };
        const changed: Record<number, string> = {};
        const entries = editable && revision ? drafts.get(draftKey) : undefined;
        if (entries) {
          for (const [index, draft] of entries) {
            if (!event.positions?.[index]?.name) continue;
            const latest = loaded[index] ?? "";
            if (draft.value.trim() === latest) { entries.delete(index); continue; }
            current[index] = draft.value;
            if (draft.original !== latest) {
              changed[index] = latest;
              loaded[index] = draft.original;
            }
          }
          if (entries.size) setMessage("Unsaved role notes restored. Review each draft before saving.");
        }
        setConflicts(changed); setNotes(current); setSaved(loaded); setLoad("ready");
      }).catch(() => { if (!controller.signal.aborted) setLoad("failed"); });
    return () => controller.abort();
  }, [departmentId, event.id, attempt, canManage, revision, editable, drafts, draftKey]);

  useEffect(() => {
    if (canManage || !event.positions?.length) return;
    const refresh = () => {
      setLoad("loading");
      setAttempt(value => value + 1);
    };
    const unsubscribe = ["core:data:changed", "core:contacts:changed", "module:sync:changed", "module:churchtools-sync:changed"]
      .map(topic => subscribeRealtime(topic, change => {
        if (change.departmentId !== departmentId && change.departmentId !== "*") return;
        const data = change.payload as { path?: string; eventId?: string } | undefined;
        if (data?.eventId && data.eventId !== event.id) return;
        if (topic === "core:data:changed" && typeof data?.path === "string" &&
            !data.path.startsWith("/api/events") && !data.path.startsWith("/api/departments")) return;
        refresh();
      }));
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      unsubscribe.forEach(stop => stop());
    };
  }, [canManage, departmentId, event.id, event.positions?.length]);

  async function save(positionIndex: number) {
    if (stale || conflicts[positionIndex] !== undefined || !editable || !csrfToken || load !== "ready" || savingIndex !== null) return;
    const submitted = drafts.get(draftKey)?.get(positionIndex);
    setSavingIndex(positionIndex); setMessage(""); setError("");
    try {
      const response = await fetch(`/api/events/${event.id}/positions/${positionIndex}/note`, {
        method: "PUT", headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ note: notes[positionIndex] ?? "", expectedNote: saved[positionIndex] ?? "", rosterRevision: revision }),
      });
      const data = await response.json() as { error?: string; note?: string; currentNote?: string };
      if (response.status === 409 && typeof data.currentNote === "string") {
        setConflicts(current => ({ ...current, [positionIndex]: data.currentNote }));
        return;
      }
      if (!response.ok) throw new Error(data.error ?? "Could not save this staff note.");
      if (submitted && drafts.get(draftKey)?.get(positionIndex) === submitted) {
        drafts.get(draftKey)?.delete(positionIndex);
        if (!drafts.get(draftKey)?.size) drafts.delete(draftKey);
      }
      setSaved(current => ({ ...current, [positionIndex]: data.note ?? "" }));
      setNotes(current => ({ ...current, [positionIndex]: data.note ?? "" })); setMessage("Staff note saved.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save this staff note."); }
    finally { setSavingIndex(null); }
  }

  useEffect(() => {
    if (load !== "ready") return;
    const slots: RoleNoteLinks["slots"] = new Map();
    event.positions?.forEach((position, index) => {
      if (!position.name) return;
      if (saved[index]) slots.set(index, "open");
      else if (editable && !stale) slots.set(index, "add");
    });
    onLinks({ event, slots });
    return () => onLinks(undefined);
  }, [event, load, saved, editable, stale, onLinks]);

  if (!event.positions?.length) return null;
  if (load === "loading") return null;
  if (load === "outdated") return <p role="alert">The roster changed before staff notes loaded. Refresh the schedule and reopen this service.</p>;
  if (load === "failed") return <section className="event-details-section event-staff-notes">
    <p role="alert">Could not load staff-only role notes.</p>
    <button type="button" className="button button-secondary" onClick={() => setAttempt(value => value + 1)}>Retry loading notes</button>
  </section>;
  const visiblePositions = event.positions.map((position, positionIndex) => ({ position, positionIndex }))
    .filter(({ position, positionIndex }) => position.name && (editable || Boolean(notes[positionIndex])));
  if (!visiblePositions.length) return null;
  return <section className="event-details-section event-staff-notes"><h3>Staff-only role notes</h3>
    {editable && stale && <p role="alert">Check the latest roster. Copy your draft and reopen the event before saving.</p>}
    {visiblePositions.map(({ position, positionIndex }) => <div className="event-staff-note" key={`${position.name}-${positionIndex}`}>
      <strong id={"staff-note-label-" + positionIndex}>#{positionIndex + 1} · {[position.category, position.name].filter(Boolean).join(" · ")}</strong>
      {editable ? <>
        <textarea id={"staff-note-field-" + positionIndex} aria-labelledby={"staff-note-label-" + positionIndex} maxLength={500} rows={3}
          disabled={savingIndex === positionIndex} value={notes[positionIndex] ?? ""} onChange={change => {
            const value = change.currentTarget.value;
            setMessage(""); setError("");
            remember(positionIndex, value, saved[positionIndex] ?? "");
            setNotes(current => ({ ...current, [positionIndex]: value }));
          }} placeholder="Visible only to event managers and the assigned volunteer" />
        <button className="button button-secondary" type="button"
          disabled={stale || conflicts[positionIndex] !== undefined || !csrfToken || savingIndex !== null || (notes[positionIndex] ?? "").trim() === (saved[positionIndex] ?? "")}
          onClick={() => void save(positionIndex)}>{savingIndex === positionIndex ? "Saving…" : "Save note"}</button>
        {conflicts[positionIndex] === undefined && (notes[positionIndex] ?? "").trim() !== (saved[positionIndex] ?? "") &&
          <button className="button button-quiet discard-role-note" type="button" disabled={savingIndex === positionIndex}
            onClick={() => {
              const original = saved[positionIndex] ?? "";
              remember(positionIndex, original, original);
              setNotes(current => ({ ...current, [positionIndex]: original }));
              setMessage(""); setError("");
            }}>Discard draft</button>}
        {conflicts[positionIndex] !== undefined && <div role="alert">
          <strong>Another planner changed this note.</strong>
          <p>{conflicts[positionIndex] || "The saved note was removed."}</p>
          {[true, false].map(keep => <button key={String(keep)} type="button" className="button button-secondary"
            onClick={() => {
              const latest = conflicts[positionIndex]!;
              remember(positionIndex, keep ? notes[positionIndex] ?? "" : latest, latest);
              setSaved(current => ({ ...current, [positionIndex]: latest }));
              if (!keep) setNotes(current => ({ ...current, [positionIndex]: latest }));
              setConflicts(current => ({ ...current, [positionIndex]: undefined }));
            }}>{keep ? "Keep my draft" : "Use latest note"}</button>)}
        </div>}
      </> : <p tabIndex={-1} id={"staff-note-field-" + positionIndex}
        aria-labelledby={"staff-note-label-" + positionIndex}>{notes[positionIndex]}</p>}
      <button type="button" className="button button-quiet" onClick={() => focusStaffingItem("event-role-row-" + positionIndex)}>
        {{ en: "Back to position", de: "Zurück zum Dienst", fr: "Retour au poste", it: "Torna al ruolo" }[getActiveLanguage()]} #{positionIndex + 1}
      </button>
    </div>)}
    {message && <p role="status">{message}</p>}{error && <p role="alert">{error}</p>}
  </section>;
}

type SwapTarget = { targetEventId: string; toPositionIndex: number; targetContactId: string };
type SwapCandidate = SwapTarget & { key: string; label: string; declinedPreviously: boolean };
const maxSwapOffers = 10;

function PositionSwapPicker({ positionName, candidates, onRequest }: {
  positionName: string;
  candidates: SwapCandidate[];
  onRequest: (targets: SwapTarget[]) => Promise<void>;
}) {
  const [selected, setSelected] = useState<SwapCandidate[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const selectedContacts = new Set(selected.map(candidate => candidate.targetContactId));
  const available = candidates.filter(candidate => !selectedContacts.has(candidate.targetContactId));
  const currentByKey = new Map(candidates.map(candidate => [candidate.key, candidate]));
  const containsUnavailable = selected.some(candidate => !currentByKey.has(candidate.key));
  if (!candidates.length && !selected.length) return null;

  function selectCandidate(key: string) {
    const candidate = currentByKey.get(key);
    if (!candidate || pending.current) return;
    setSelected(current => current.length >= maxSwapOffers
      || current.some(item => item.targetContactId === candidate.targetContactId) ? current : [...current, candidate]);
    setError("");
  }

  async function request() {
    if (pending.current || !selected.length || containsUnavailable) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await onRequest(selected.map(({ targetEventId, toPositionIndex, targetContactId }) => ({ targetEventId, toPositionIndex, targetContactId })));
      setSelected([]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : translate("events.swapOfferFailed"));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <div className="event-position-swap-request">
    <div className="stack">
      <label>{translate("events.swapOfferChoose").replace("{role}", () => positionName)}
        <select value="" disabled={busy || selected.length >= maxSwapOffers || !available.length}
          onChange={change => selectCandidate(change.currentTarget.value)}>
          <option value="">{translate("events.swapOfferAdd")}</option>
          {available.map(candidate => <option key={candidate.key} value={candidate.key}>
            {candidate.label}{candidate.declinedPreviously && " · " + translate("events.swapOfferPreviouslyDeclined")}
          </option>)}
        </select>
      </label>
      <small>{translate("events.swapOfferLimit").replace("{limit}", String(maxSwapOffers))}</small>
      {selected.length > 0 && <ul aria-label={translate("events.swapOfferSelected")}>
        {selected.map(candidate => {
          const current = currentByKey.get(candidate.key);
          return <li key={candidate.key}>
            {current?.label ?? candidate.label}
            {current?.declinedPreviously && " · " + translate("events.swapOfferPreviouslyDeclined")}
            {!current && " · " + translate("events.swapOfferUnavailable")}
            {" "}<button type="button" className="button button-secondary" disabled={busy}
              aria-label={translate("events.swapOfferRemove").replace("{candidate}", () => candidate.label)}
              onClick={() => { setSelected(items => items.filter(item => item.key !== candidate.key)); setError(""); }}>{translate("events.remove")}</button>
          </li>;
        })}
      </ul>}
      <button type="button" className="button button-secondary" disabled={busy || !selected.length || containsUnavailable}
        onClick={() => void request()}>{translate(selected.length === 1 ? "events.swapOfferSendOne" : "events.swapOfferSend")}</button>
      {error && <p role="alert">{translateEventText(error)}</p>}
    </div>
  </div>;
}

function EventPositionSwapControls({ savingSwap, event, today, matchesDuty, rosterEvents, contacts, swaps, categoryFilter, onRequest, onRespond }: {
  savingSwap: boolean;
  event: ServiceEvent; rosterEvents: ServiceEvent[]; contacts: Contact[]; swaps: EventPositionSwap[];
  categoryFilter: string;
  today: string;
  matchesDuty: (position: ServicePosition) => boolean;
  onRequest: (positionIndex: number, targets: SwapTarget[]) => Promise<void>;
  onRespond: (swap: EventPositionSwap, decision: "accepted" | "declined" | "cancelled") => void;
}) {
  if (event.cancelledAt || event.importedFrom) return null;
  const matchesSource = (position?: ServicePosition) => position && matchesDuty(position);
  const matchesCategory = (position: ServicePosition | undefined) => categoryFilter === "" || (categoryFilter === UNCATEGORIZED_ROLE_FILTER ? !staffingCategoryKey(position?.category) : staffingCategoryKey(position?.category) === categoryFilter);
  const eventSwaps = swaps.filter((swap) =>
    (swap.event_id === event.id && matchesSource(event.positions?.[swap.from_position_index]))
    || (swap.target_event_id === event.id && matchesSource(event.positions?.[swap.to_position_index])));
  const roleText = (value?: string) => (value ?? "").trim().toLowerCase();
  return <div className="event-position-swaps">
    {event.eventDate >= today && event.positions?.map((position, positionIndex) => {
      if (!position.contactId || !position.canRespond || position.churchToolsManaged
        || position.swapAllowed === false || position.canSwap === false || !matchesDuty(position)) return null;
      const outgoing = eventSwaps.filter(swap => swap.event_id === event.id && swap.from_position_index === positionIndex
        && swap.requester_contact_id === position.contactId);
      const pendingContacts = new Set(outgoing.filter(swap => swap.status === "pending").map(swap => swap.target_contact_id));
      const declined = new Set(outgoing.filter(swap => swap.status === "declined")
        .map(swap => [swap.target_event_id, swap.to_position_index, swap.target_contact_id].join(":")));
      const candidates = rosterEvents.flatMap(candidate => {
        const sameEvent = candidate.id === event.id;
        if (candidate.cancelledAt || candidate.importedFrom || candidate.eventDate < today ||
            (!sameEvent && candidate.positions?.some(role => role.contactId === position.contactId))) return [];
        return (candidate.positions ?? []).flatMap((role, index) => {
          const contactId = role.contactId;
          if (!contactId || contactId === position.contactId || pendingContacts.has(contactId) || role.churchToolsManaged
            || role.swapAllowed === false || role.canSwap === false) return [];
          if (sameEvent ? !matchesCategory(role) : roleText(role.name) !== roleText(position.name) ||
              roleText(role.category) !== roleText(position.category) || event.positions?.some(other => other.contactId === contactId)) return [];
          const person = contacts.find(contact => contact.id === contactId);
          const volunteer = person ? person.firstName + " " + person.lastName : role.assigneeName || translate("events.swapOfferVolunteer");
          const key = [candidate.id, index, contactId].join(":");
          const label = [role.name, volunteer, formatEventDate(candidate.eventDate), candidate.title].join(" · ");
          return [{ targetEventId: candidate.id, toPositionIndex: index, targetContactId: contactId, key, label, declinedPreviously: declined.has(key) }];
        });
      });
      return <PositionSwapPicker key={positionIndex + ":" + position.contactId} positionName={position.name}
        candidates={candidates} onRequest={targets => onRequest(positionIndex, targets)} />;
    })}
    {eventSwaps.map((swap) => <div className="event-position-swap-request" key={swap.id}>
      <span>{swap.requester_name} requests a swap: {swap.from_position_name}{swap.target_event_id !== swap.event_id ? ` (${formatEventDate(swap.event_date)} · ${swap.event_title})` : ""} ↔ {swap.to_position_name}{swap.target_event_id !== swap.event_id ? ` (${formatEventDate(swap.target_event_date)} · ${swap.target_event_title})` : ""} with {swap.target_name} · {swap.status}</span>
      {swap.canRespond && <><button type="button" className="button button-primary" disabled={savingSwap || swap.canAccept === false}
        title={swap.canAccept === false ? translate("events.swapDisabledForRole") : undefined}
        onClick={() => onRespond(swap, "accepted")}>Accept swap</button><button type="button" className="button button-secondary" disabled={savingSwap} onClick={() => onRespond(swap, "declined")}>Decline</button></>}
      {swap.canCancel && <button type="button" className="button button-secondary" disabled={savingSwap} onClick={() => onRespond(swap, "cancelled")}>Cancel request</button>}
    </div>)}
  </div>;
}

type DirectoryGroup = import("@smart-church/contracts").ChurchGroup;
function staffingGroupsFromDirectory(groups: DirectoryGroup[]): StaffingCandidateGroup[] {
  return groups.filter((group) => group.status === "active" && Array.isArray(group.memberDetails)).map((group) => ({
    id: group.id, name: group.name,
    memberIds: new Set(group.memberDetails?.filter((member) => member.status === "active").map((member) => member.contactId)),
  }));
}

type EventRoleAssignmentProps = {
  event: ServiceEvent;
  rosterEvents: ServiceEvent[];
  contacts: Contact[];
  qualifications: VolunteerQualification[];
  staffingGroups: StaffingCandidateGroup[];
  staffingRoles: ServiceStaffingRole[];
  canManage: boolean;
  canDelegate?: boolean;
  csrfToken?: string;
  departmentId: string;
  categoryFilter: string;
  directRoleIndex?: number;
  suggestedContactId?: string;
  replacement?: boolean;
  expectedContactId?: string;
  expectedGuestAssigneeName?: string;
  expectedStaffingRoleId?: string | null;
  expectedRosterRevision?: string;
  expectedPositionName?: string;
  onAssigned: (event: ServiceEvent) => void;
};

function EventBulkRoleAssignment({ suggestedContactId, event, matchesDuty, rosterEvents, contacts, qualifications, staffingGroups, staffingRoles, canManage, canDelegate = false, csrfToken, departmentId, categoryFilter, directRoleIndex, replacement = false, expectedContactId, expectedGuestAssigneeName, expectedStaffingRoleId, expectedPositionName, expectedRosterRevision, onAssigned }: EventRoleAssignmentProps & { matchesDuty?: (position: ServicePosition) => boolean }) {
  const [contactId, setContactId] = useState(suggestedContactId ?? "");
  const [guestName, setGuestName] = useState(expectedGuestAssigneeName ?? "");
  const [staffingGroupId, setStaffingGroupId] = useState("");
  const [candidatePreferences, setCandidatePreferences] = useState<DutyPreferenceTarget>();
  const [bulkSelectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const matchesCategory = (position: ServicePosition) => categoryFilter === "" || (categoryFilter === UNCATEGORIZED_ROLE_FILTER ? !position.category?.trim() : position.category?.trim().toLocaleLowerCase() === categoryFilter.toLocaleLowerCase());
  const unfilled = (event.positions ?? []).map((position, positionIndex) => ({ position, positionIndex }))
    .filter(({ position, positionIndex }) => !position.churchToolsManaged && position.name.trim() && !position.contactId && !staffingLabel(position) && matchesCategory(position) && (!matchesDuty || matchesDuty(position))
      && (directRoleIndex === undefined || positionIndex === directRoleIndex));
  const selectedIndices = directRoleIndex === undefined
    ? bulkSelectedIndices.filter(index => unfilled.some(slot => slot.positionIndex === index)) : [directRoleIndex];
  const targetPosition = directRoleIndex === undefined ? undefined : event.positions?.[directRoleIndex];
  const isReplacement = replacement;
  const selectedPositions = isReplacement && targetPosition ? [targetPosition]
    : unfilled.filter(({ positionIndex }) => selectedIndices.includes(positionIndex)).map(({ position }) => position);
  const requiredGroups = restrictedStaffingRoleIds(selectedPositions, staffingRoles);
  const checkedGroups = contactId && directRoleIndex === undefined
    ? restrictedStaffingRoleIds(unfilled.map(slot => slot.position), staffingRoles)
    : requiredGroups;
  const groupCandidates = useStaffingRoleCandidates(departmentId, checkedGroups, event.id);
  const qualifiedFor = (position: ServicePosition) => !contactId || (
    hasQualifications(contactId, position.qualificationIds ?? [], qualifications, event.eventDate) &&
    groupCandidates.allowed(contactId, restrictedStaffingRoleIds([position], staffingRoles))
  );
  const [missing, expired, verification, unavailable, membership] = {
    en: ["Missing qualification", "Expired before event", "Verification required", "Qualification unavailable", "Linked group membership required"],
    de: ["Qualifikation fehlt", "Vor dem Termin abgelaufen", "Bestätigung erforderlich", "Qualifikation nicht verfügbar", "Mitgliedschaft in verknüpfter Gruppe erforderlich"],
    fr: ["Qualification manquante", "Expirée avant l’événement", "Vérification requise", "Qualification indisponible", "Adhésion à un groupe lié requise"],
    it: ["Qualifica mancante", "Scaduta prima dell’evento", "Verifica richiesta", "Qualifica non disponibile", "Iscrizione a un gruppo collegato richiesta"]
  }[getActiveLanguage()];
  function roleRequirements(position: ServicePosition) {
    const labels = (position.qualificationIds ?? []).map(id => {
      const qualification = qualifications.find(item => item.id === id);
      const issue = contactId ? qualificationIssue(contactId, qualification, event.eventDate) : undefined;
      return [qualification?.name, issue ? {missing, expired, verification, unavailable}[issue] : !qualification && unavailable]
        .filter(Boolean).join(" · ");
    });
    const [role] = restrictedStaffingRoleIds([position], staffingRoles);
    if (role && (!contactId || !groupCandidates.allowed(contactId, [role]))) {
      labels.push(contactId && !groupCandidates.checked(role)
        ? translate(groupCandidates.loading ? "events.strictGroupsLoading" : "events.strictGroupsUnavailable")
        : membership);
    }
    return labels.length ? <small> · {labels.join(", ")}</small> : null;
  }
  const teams = new Map<string, { label: string; eligible: number[]; selected: number[]; total: number }>();
  if (directRoleIndex === undefined) for (const { position, positionIndex } of unfilled) {
    const label = position.category?.trim();
    const key = label ? "team:" + staffingCategoryKey(label) : UNCATEGORIZED_ROLE_FILTER;
    const team = teams.get(key) ?? { label: label || translateEventText("Uncategorized"), eligible: [], selected: [], total: 0 };
    team.total++;
    if (qualifiedFor(position)) team.eligible.push(positionIndex);
    if (selectedIndices.includes(positionIndex)) team.selected.push(positionIndex);
    teams.set(key, team);
  }
  const [selectTeam, clearTeam] = {
    en: ["Select team", "Clear team"], de: ["Team auswählen", "Teamauswahl aufheben"],
    fr: ["Sélectionner l’équipe", "Désélectionner l’équipe"], it: ["Seleziona squadra", "Deseleziona squadra"]
  }[getActiveLanguage()];
  const requiredForSelection = [...new Set(selectedPositions.flatMap((position) => position.qualificationIds ?? []))];
  const suggestedPositions = isReplacement && targetPosition && directRoleIndex !== undefined
    ? [{ index: directRoleIndex, name: targetPosition.name }]
    : unfilled.filter(({ positionIndex }) => selectedIndices.includes(positionIndex))
      .map(({ positionIndex, position }) => ({ index: positionIndex, name: position.name }));
  const groupFilter = staffingGroups.find((group) => group.id === staffingGroupId);
  const volunteerLabels = useMemo(() => duplicateVolunteerLabels(contacts), [contacts]);
  const eligibleContacts = contacts.filter((person) => !person.archivedAt && (!isReplacement || person.id !== expectedContactId) && (!staffingGroupId || groupFilter?.memberIds.has(person.id))
    && hasQualifications(person.id, requiredForSelection, qualifications, event.eventDate) && groupCandidates.allowed(person.id, requiredGroups));
  const guest = guestName.trim();
  const canSetGuest = directRoleIndex !== undefined && Boolean(targetPosition && !targetPosition.churchToolsManaged) && !requiredForSelection.length && !requiredGroups.length;
  const guestMutation = Boolean(canSetGuest && guest);
  const staleReplacement = Boolean(directRoleIndex !== undefined && (expectedRosterRevision !== event.rosterRevision || !targetPosition
    || targetPosition.contactId !== expectedContactId || targetPosition.guestAssigneeName !== expectedGuestAssigneeName
    || targetPosition.name !== expectedPositionName || (targetPosition.staffingRoleId ?? null) !== expectedStaffingRoleId));
  const candidate = eligibleContacts.find((person) => person.id === contactId);
  const canAssign = (canManage || canDelegate) && !event.importedFrom && !event.cancelledAt &&
    (isReplacement ? Boolean(targetPosition?.canEditAssignment && (targetPosition.contactId || targetPosition.guestAssigneeName)) : unfilled.length > 0);
  const [availabilityAttempt, setAvailabilityAttempt] = useState(0);
  const availability = useStaffingAvailability(departmentId, event.id, canAssign && canManage ? candidate?.id : undefined, availabilityAttempt);
  const [recheck, clearAvailability] = {
    en: ["Recheck availability", "No absence or overlap found"],
    de: ["Verfügbarkeit erneut prüfen", "Keine Abwesenheit oder Überschneidung gefunden"],
    fr: ["Revérifier la disponibilité", "Aucune absence ni conflit détecté"],
    it: ["Ricontrolla disponibilità", "Nessuna assenza o sovrapposizione rilevata"]
  }[getActiveLanguage()];
  const checkingAvailability = availability?.kind === "checking";
  const [workloadMonth, setWorkloadMonth] = useState("");
  if (!canAssign) return null;
  const unavailableCandidate = contactId && !candidate ? contacts.find((person) => person.id === contactId) : undefined;
  const context = candidate ? buildDutyCandidateContext(rosterEvents, candidate.id, event.eventDate, getActiveLanguage()) : undefined;

  function chooseContact(id: string) {
    setAvailabilityAttempt(previous => previous + 1);
    setWorkloadMonth("");
    setContactId(id);
    if (id) setGuestName("");
  }

  async function assign(action: "request" | "confirm" | "clear" | "guest") {
    const clear = action === "clear";
    const withGuest = action === "guest";
    if (!clear && !withGuest && checkingAvailability) return;
    setError(""); setFeedback("");
    if (staleReplacement) { setError("This role changed while you were editing it. Cancel and reopen the assignment."); return; }
    if (!selectedIndices.length || (withGuest ? !guestMutation : !clear && !candidate)) { setError("Choose an eligible volunteer and at least one role."); return; }
    setBusy(true);
    try {
      const response = await fetch(`/api/events/${event.id}/positions/bulk-assign`, {
        method: "POST", headers: { "content-type": "application/json", "x-department-id": departmentId, ...(csrfToken ? { "x-csrf-token": csrfToken } : {}) },
        body: JSON.stringify({ contactId: clear || withGuest ? null : contactId, rosterRevision: expectedRosterRevision,
          ...(withGuest ? { guestAssigneeName: guest } : {}), ...(action === "confirm" ? { confirm: true } : {}),
          assignments: selectedIndices.map((positionIndex) => ({ positionIndex,
            positionName: isReplacement || withGuest ? expectedPositionName : event.positions?.[positionIndex]?.name ?? "",
            ...(isReplacement && expectedContactId ? { expectedContactId } : {}),
            ...(isReplacement && expectedGuestAssigneeName ? { expectedGuestAssigneeName } : {}),
            ...(withGuest || expectedGuestAssigneeName ? { expectedStaffingRoleId: expectedStaffingRoleId ?? null } : {}) })) }),
      });
      const result = await response.json() as ServiceEvent | { error?: string };
      if (!response.ok || !("id" in result)) throw new Error("error" in result ? result.error ?? "Could not fill these roles." : "Could not fill these roles.");
      const count = selectedIndices.length;
      setSelectedIndices([]); setContactId(""); setGuestName("");
      setFeedback(withGuest ? translateEventText("Guest assigned.") : clear ? translateEventText("Assignment cleared.")
        : `${action === "confirm" ? "Confirmed" : "Requested"} the volunteer for ${count} ${count === 1 ? "role" : "roles"}.`);
      onAssigned(result);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not fill these roles."); }
    finally { setBusy(false); }
  }

  return <><form className="event-bulk-role-assignment" onSubmit={(eventSubmit) => { eventSubmit.preventDefault(); void assign(guestMutation ? "guest" : "request"); }}>
    <strong>{isReplacement ? "Change " + targetPosition?.name : directRoleIndex === undefined ? "Fill several unassigned roles" : "Fill " + unfilled[0].position.name}</strong>
    {isReplacement && <p>Changes apply only to this event.</p>}{staleReplacement && <p role="alert">This role changed while this form was open. Cancel and reopen the assignment.</p>}
    {canManage && staffingGroups.length > 0 && <label>Candidate group<select value={staffingGroupId} disabled={busy}
      onChange={(change) => { setStaffingGroupId(change.target.value); setContactId(""); }}>
      <option value="">All eligible volunteers</option>
      {staffingGroups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
    </select></label>}
    {groupCandidates.incomplete && <p role="status">{translate(groupCandidates.loading ? "events.strictGroupsLoading" : "events.strictGroupsUnavailable")} {!groupCandidates.loading && <button type="button" onClick={groupCandidates.retry}>{translate("events.strictGroupsRetry")}</button>}</p>}
    {staffingGroupId && !eligibleContacts.length && <p role="status">No eligible volunteers match this group and the selected roles.</p>}
    {canManage && suggestedPositions.length > 0 && <EventStaffingSuggestions labels={volunteerLabels} departmentId={departmentId} eventId={event.id} positions={suggestedPositions}
      groupId={staffingGroupId || undefined} contacts={eligibleContacts} selectedId={contactId}
      disabled={busy || staleReplacement} onChoose={chooseContact} t={translateEventText} />}
    <label>{isReplacement ? "Replacement volunteer" : "Volunteer"}<select autoFocus={directRoleIndex !== undefined} value={contactId} onChange={(change) => chooseContact(change.target.value)}><option value="">Choose a volunteer</option>
      <ServiceVolunteerOptions labels={volunteerLabels} contacts={eligibleContacts} positions={selectedPositions} roles={staffingRoles} groups={staffingGroups}
        unavailableContact={contactId && !candidate ? { id: contactId,
          name: unavailableCandidate ? volunteerLabels.get(unavailableCandidate.id) ?? unavailableCandidate.firstName + " " + unavailableCandidate.lastName : translateEventText("Selected volunteer"),
          reason: "Unavailable" } : undefined} t={translateEventText} />
    </select>{requiredForSelection.length > 0 && <small>Showing only volunteers with every qualification needed for the selected roles.</small>}</label>
    {canSetGuest && <label>{translateEventText("Guest name")}<input maxLength={160} value={guestName} disabled={busy}
      onChange={change => { setGuestName(change.target.value); setContactId(""); }} />
      <small>{translateEventText("Guest assignments do not send duty requests.")}</small></label>}
    {checkingAvailability && <p role="status">{translateEventText("Checking volunteer availability…")}</p>}
    {availability?.kind === "failed" && <p role="status">{translateEventText("Could not check volunteer availability.")}</p>}
    {availability?.kind === "ready" && (availability.absent || availability.overlap) && <p role="status" className="user-access-feedback">
      {[availability.absent ? staffingSuggestionReasonLabels.absence : "", availability.overlap ? staffingSuggestionReasonLabels["overlapping-duty"] : ""]
        .filter(Boolean).map(translateEventText).join(" · ")}
    </p>}
    {availability?.kind === "ready" && !availability.absent && !availability.overlap &&
      <p role="status">{clearAvailability}</p>}
    {availability && <button type="button" className="button button-quiet recheck-availability"
      disabled={checkingAvailability || busy || staleReplacement}
      onClick={() => setAvailabilityAttempt(previous => previous + 1)}>{recheck}</button>}
    {canManage && context && candidate && <div className="event-duty-candidate-context">
      <table>
        <caption>{translateEventText("Assigned roles by month")}</caption>
        <thead><tr><th scope="col">{translateEventText("Month")}</th><th scope="col">{translateEventText("Confirmed")}</th>
          <th scope="col">{translateEventText("Requested")}</th><th scope="col">{translateEventText("Total")}</th></tr></thead>
        <tbody>{context.workload.map(month => <tr key={month.key}><th scope="row">{month.count ? <button type="button" className="staffing-person-link"
          aria-expanded={workloadMonth === month.key} onClick={() => setWorkloadMonth(workloadMonth === month.key ? "" : month.key)}>
          {month.label}</button> : month.label}</th>
          <td>{month.confirmed}</td><td>{month.requested}</td><td>{month.count}</td></tr>)}</tbody>
      </table>
      {context.workload.filter(month => month.key === workloadMonth && month.count).map(month =>
        <ul key={month.key} aria-label={month.label}>{month.duties.map(({ event: duty, position, status }, index) =>
          <li key={duty.id + ":" + index}>
            <div>
              <strong data-no-translate>{formatEventDate(duty.eventDate)} · {eventTimeLabel(duty)} · {duty.title}</strong>
              <span data-no-translate>{[position.category, position.name, translateEventText(status)].filter(Boolean).join(" · ")}</span>
              {(duty.location || duty.room) && <small data-no-translate>{[duty.location, duty.room].filter(Boolean).join(" · ")}</small>}
            </div>
          </li>)}</ul>)}
      <p>{context.nextDuty ? <>{translateEventText("Next duty from this service date")}: {formatEventDate(context.nextDuty.event.eventDate)} · {context.nextDuty.event.title} · {context.nextDuty.position.name} · {translateEventText(context.nextDuty.status)}</> : translateEventText("No duty from this service date in the loaded roster.")}</p>
      {csrfToken && <button className="button button-secondary" type="button" onClick={() => setCandidatePreferences({
        id: candidate.id, name: volunteerLabels.get(candidate.id) ?? [candidate.firstName, candidate.lastName].filter(Boolean).join(" "),
        staffingRoleId: targetPosition?.staffingRoleId ?? selectedPositions[0]?.staffingRoleId,
      })}>{translateEventText("Duty preferences")}</button>}
      <EventDutyRequestHistory key={candidate.id} departmentId={departmentId} eventId={event.id} contactId={candidate.id} revision={event} t={translateEventText} />
      {context.recentImportedDuties.length > 0 && <details>
        <summary>{translateEventText("Recent imported duties")}</summary>
        <ul>{context.recentImportedDuties.map(({ event: recentEvent, position, status }, index) => <li key={recentEvent.id + ":" + index}>
          {formatEventDate(recentEvent.eventDate)} · {recentEvent.title} · {position.name} · {translateEventText(status)}
        </li>)}</ul>
      </details>}
    </div>}
    {directRoleIndex === undefined && <fieldset><legend>Select roles</legend>
      {[...teams].map(([key, team]) => {
        if (team.total < 2) return null;
        const clear = team.selected.length > 0 && team.eligible.every(index => selectedIndices.includes(index));
        return <button key={key} type="button" className="button button-quiet bulk-team-toggle"
          disabled={busy || groupCandidates.loading || (!clear && !team.eligible.length)}
          onClick={() => setSelectedIndices(current => clear
            ? current.filter(index => !team.selected.includes(index))
            : [...new Set([...current, ...team.eligible])])}>
          {clear ? clearTeam : selectTeam} · <bdi data-no-translate>{team.label}</bdi> ({team.selected.length}/{team.total})
        </button>;
      })}
      {unfilled.map(({ position, positionIndex }) => <label key={positionIndex}><input type="checkbox" checked={selectedIndices.includes(positionIndex)} disabled={busy || (!selectedIndices.includes(positionIndex) && !qualifiedFor(position))} onChange={(change) => setSelectedIndices((current) => change.target.checked ? [...current, positionIndex] : current.filter((index) => index !== positionIndex))} /><bdi data-no-translate>{[position.category?.trim(), position.name, "#" + (positionIndex + 1)].filter(Boolean).join(" · ")}</bdi>{roleRequirements(position)}</label>)}</fieldset>}
    <button className="button button-secondary" type="submit" disabled={busy || staleReplacement || !selectedIndices.length
      || (!guestMutation && (checkingAvailability || !candidate))}>{translateEventText(busy ? "Saving…" : guestMutation ? "Assign guest"
        : isReplacement ? "Request replacement volunteer" : directRoleIndex === undefined ? "Request selected roles" : "Request volunteer")}</button>
    {canManage && csrfToken && <button className="button button-secondary" type="button" disabled={busy || checkingAvailability || staleReplacement || !candidate || !selectedIndices.length} onClick={() => void assign("confirm")}>{translateEventText("Confirm assignment directly")}</button>}
    {isReplacement && <button className="button button-secondary" type="button" disabled={busy || staleReplacement} onClick={() => void assign("clear")}>{busy ? "Saving…" : expectedGuestAssigneeName ? translateEventText("Clear guest from this role") : "Clear volunteer from this role"}</button>}
    {feedback && <p role="status">{feedback}</p>}{error && <p role="alert">{error}</p>}
  </form>{canManage && csrfToken && candidatePreferences && <EventDutyPreferences departmentId={departmentId} csrfToken={csrfToken}
    target={candidatePreferences} close={() => setCandidatePreferences(undefined)} t={translateEventText} />}</>;
}

type RespondToDuty = (event: ServiceEvent, positionIndex: number, status: "accepted" | "declined",
  expectedPositionName: string, declineReason?: string) => Promise<boolean>;

function EventSectionLinks({ facts, agenda, songs, absences }: { absences?: () => void; facts: boolean; agenda: boolean; songs: boolean }) {
  const labels = {
    en: ["Event sections", "Facts"], de: ["Terminbereiche", "Fakten"],
    fr: ["Sections de l’événement", "Statistiques"], it: ["Sezioni evento", "Statistiche"],
  }[getActiveLanguage()];
  function jump(id: string, label: string) {
    return <button type="button" className="button button-secondary" aria-controls={id} onClick={e => {
      const target = e.currentTarget.closest(".event-details-modal")?.querySelector<HTMLElement>("#" + id);
      if (!target) return;
      if (target instanceof HTMLDetailsElement) target.open = true;
      (target.querySelector<HTMLElement>(":scope > summary") ?? target).focus({ preventScroll: true });
      target.scrollIntoView({ block: "start" });
    }}>{label}</button>;
  }
  return <nav className="form-actions" aria-label={labels[0]}>
    {jump("event-detail-roles", translate("events.positions"))}
    {absences && <button type="button" className="button button-secondary" onClick={absences}>
      {{ en: "Absences", de: "Abwesenheiten", fr: "Absences", it: "Assenze" }[getActiveLanguage()]}
    </button>}
    {agenda && jump("event-detail-agenda", translate("events.timePlan"))}
    {songs && jump("event-detail-songs", translate("events.agendaSongs"))}
    {facts && jump("event-detail-facts", labels[1])}
  </nav>;
}

function EventDetailStaffing(props: Omit<EventRoleAssignmentProps, "categoryFilter" | "directRoleIndex"> & { initialSuggestion?: { index: number; contactId: string; snapshot: ServicePosition }; csrfToken: string; onRefreshed: (report: StaffingRefreshReport) => Promise<void>; openDuties?: boolean; dutyNumbers?: number[]; dutyWarnings?: ReactNode; mayRefreshChurchToolsStaffing?: boolean; onRespondPosition: RespondToDuty;
  onOpenStaffProfile?: (id: string) => void;
  prepareReminder?: (indices: Set<number>) => void;
  noteSlots?: RoleNoteLinks["slots"];
  copyPosition?: (number: number) => void;
  cueStaffing: ReturnType<typeof useRunSheetStaffing>;
  roleWatches: ReturnType<typeof useEventStaffingSubscriptions>;
  renderClaim: (position: ServicePosition, index: number) => ReactNode;
  renderUndo: (position: ServicePosition, index: number) => ReactNode;
}) {
  const { event, contacts, canManage, onAssigned } = props;
  const [suggestion, setSuggestion] = useState(props.initialSuggestion);
  const [roleIndex, setRoleIndex] = useState<number | undefined>(suggestion?.index);
  const [lineupCategoryKey, setLineupCategoryKey] = useState("");
  const [assignmentMode, setAssignmentMode] = useState<"fill" | "replace">("fill");
  const [assignmentSnapshot, setAssignmentSnapshot] = useState<{ contactId?: string; guestAssigneeName?: string; staffingRoleId: string | null; positionName: string; revision?: string } | undefined>(suggestion ? {
    staffingRoleId: suggestion.snapshot.staffingRoleId ?? null, positionName: suggestion.snapshot.name,
  } : undefined);
  const positions = event.positions ?? [];
  const followUpTrigger = useRef<HTMLButtonElement | null>(null);
  const comparisonTrigger = useRef<HTMLButtonElement | null>(null);
  const [delegateQualifications, setDelegateQualifications] = useState<VolunteerQualification[]>([]);
  const [loadingQualifications, setLoadingQualifications] = useState(false);
  const [qualificationError, setQualificationError] = useState("");
  const staffingRefresh = props.mayRefreshChurchToolsStaffing && !event.cancelledAt
    && (event.importedFrom === "churchtools" || event.churchToolsAttachmentSource)
    ? <EventStaffingRefresh eventId={event.id} eventLabel={[event.eventDate, event.startTime, event.title].join(" · ")} departmentId={props.departmentId} csrfToken={props.csrfToken}
        positions={positions} onPosition={(index, trigger) => {
          comparisonTrigger.current = trigger;
          const row = document.getElementById("event-role-row-" + index);
          row?.focus({ preventScroll: true });
          row?.scrollIntoView({ block: "center" });
        }}
        onRefreshed={props.onRefreshed} t={translateEventText} />
    : null;
  if (!positions.some(position => position.name)) return <>{props.openDuties && <MyDutyRequests warnings={props.dutyWarnings} event={event} roleItems={props.cueStaffing.items} dutyNumbers={props.dutyNumbers} onRespond={props.onRespondPosition} />}<section className="event-details-section">
    <h3 id="event-detail-roles" tabIndex={-1}>{translate("events.positions")}</h3>
    <p>{event.importedFrom === "churchtools" ? {
      en: "No ChurchTools positions are visible for this event.",
      de: "Für diesen Termin sind keine ChurchTools-Dienste sichtbar.",
      fr: "Aucun service ChurchTools n’est visible pour cet événement.",
      it: "Nessun incarico ChurchTools è visibile per questo evento."
    }[getActiveLanguage()] : "No staffing positions are recorded for this event."}</p>
    {staffingRefresh}
    {canManage && !event.importedFrom && <EventDutyRequestHistory departmentId={props.departmentId} eventId={event.id} revision={event} t={translateEventText} />}
  </section></>;
  const assignable = (canManage || event.canFillEventRoles) && !event.importedFrom && !event.cancelledAt;
  const lineupCategories = [...new Map(positions.flatMap(position => {
    const category = position.category?.trim();
    return category && !position.contactId && !staffingLabel(position) ? [[staffingCategoryKey(category), category] as const] : [];
  }))].sort((first, second) => first[1].localeCompare(second[1]));
  const selectedLineupCategory = lineupCategories.find(([key]) => key === lineupCategoryKey) ?? lineupCategories[0];

  async function openRoleAssignment(index: number, trigger?: HTMLButtonElement) {
    followUpTrigger.current = trigger ?? null;
    setSuggestion(undefined);
    setRoleIndex(undefined);
    setQualificationError("");
    const position = positions[index];
    setAssignmentSnapshot(position ? { contactId: position.contactId, guestAssigneeName: position.guestAssigneeName,
      staffingRoleId: position.staffingRoleId ?? null, positionName: position.name, revision: event.rosterRevision } : undefined);
    if (!canManage && event.canFillEventRoles) {
      setLoadingQualifications(true);
      try {
        const response = await fetch(`/api/events/${event.id}/position-qualifications`, { headers: { "x-department-id": props.departmentId } });
        const result = await response.json() as VolunteerQualification[] | { error?: string };
        if (!response.ok || !Array.isArray(result)) throw new Error(!Array.isArray(result) ? result.error ?? "Could not load role qualifications." : "Could not load role qualifications.");
        setDelegateQualifications(result);
      } catch (cause) {
        setQualificationError(cause instanceof Error ? cause.message : "Could not load role qualifications.");
        setLoadingQualifications(false);
        return;
      }
      setLoadingQualifications(false);
    }
    setRoleIndex(index);
  }
  return <>{props.openDuties && <MyDutyRequests warnings={props.dutyWarnings} event={event} roleItems={props.cueStaffing.items} dutyNumbers={props.dutyNumbers} onRespond={props.onRespondPosition} />}<section className="event-details-section">
    <h3 id="event-detail-roles" tabIndex={-1}>{translate("events.positions")}</h3>
    {canManage && !event.cancelledAt && <ImportedContactReview positions={positions} />}
    {canManage && !event.cancelledAt && <EventStaffingFollowUp key={event.rosterRevision} event={event} positions={positions}
      assign={assignable ? (index, mode, trigger) => {
        setAssignmentMode(mode);
        void openRoleAssignment(index, trigger);
        focusStaffingItem("event-role-row-" + index);
      } : undefined}
      reminders={props.prepareReminder ? {eligible: pendingStaffIndexes(event, contacts), prepare: props.prepareReminder} : undefined} />}
    <ul>{orderStaffingPositions(positions).map(({ position, index }) => {
      if (!position.name) return null;
      const person = contacts.find((contact) => contact.id === position.contactId);
      const responseLabel = dutyResponseLabel(position);
      return <li key={index} id={"event-role-row-" + index} tabIndex={-1}
        onBlur={e => { if (e.target === e.currentTarget) comparisonTrigger.current = null; }}
        onKeyDown={e => {
        if (e.key === "Escape" && e.target === e.currentTarget && comparisonTrigger.current?.isConnected) {
          e.preventDefault();
          e.stopPropagation();
          comparisonTrigger.current.focus();
          return;
        }
        if (e.key === "Escape" && e.target === e.currentTarget && props.cueStaffing.current === index) {
          e.stopPropagation();
          props.cueStaffing.returnToCue();
        }
      }}>
        <strong title={position.staffingRoleDescription}>{position.name}</strong>
        <StaffingPerson person={person} position={position} openPerson={props.onOpenStaffProfile} />
        {(position.category || responseLabel) && <small className="staffing-role-description">{[position.category, responseLabel].filter(Boolean).join(" · ")}</small>}
        {position.staffingRoleDescription && <small className="staffing-role-description">{position.staffingRoleDescription}</small>}
        {canManage && <DutyReminderTime confirmedAt={position.lastConfirmedReminderEmailSentAt}
          unansweredAt={position.lastUnansweredReminderEmailSentAt} />}
        {props.noteSlots?.has(index) && <button type="button" className="button button-quiet staff-note-jump"
          aria-controls={"staff-note-field-" + index} onClick={() => focusStaffingItem("staff-note-field-" + index)}>
          {props.noteSlots.get(index) === "add"
            ? { en: "Add staff note", de: "Dienstnotiz hinzufügen", fr: "Ajouter une note", it: "Aggiungi nota" }[getActiveLanguage()]
            : { en: "Open staff note", de: "Dienstnotiz öffnen", fr: "Voir la note", it: "Apri nota" }[getActiveLanguage()]}
          <span className="sr-only" data-no-translate> #{index + 1} · {[position.category, position.name].filter(Boolean).join(" · ")}</span>
        </button>}
        {props.copyPosition && (event.rosterRevision || visiblePositionRoleId(position)) && index < 40 &&
          <button type="button" className="button button-quiet" onClick={() => props.copyPosition?.(index + 1)}>
            <Link2 size={15} />{{ en: "Copy position link", de: "Dienstlink kopieren", fr: "Copier le lien du poste", it: "Copia link incarico" }[getActiveLanguage()]}
          </button>}
        {props.cueStaffing.items(position.name)}
        {props.cueStaffing.navigation(index)}
        {props.renderClaim(position, index)}
        {props.renderUndo(position, index)}
        {assignable && !position.churchToolsManaged && !position.contactId && !staffingLabel(position) && <button className="button button-secondary" type="button"
          aria-expanded={roleIndex === index && assignmentMode === "fill"} aria-label={"Fill role " + position.name}
          onClick={() => { if (roleIndex === index && assignmentMode === "fill") setRoleIndex(undefined); else { setAssignmentMode("fill"); void openRoleAssignment(index); } }} disabled={loadingQualifications}>{loadingQualifications ? "Loading qualifications…" : "Fill role"}</button>}
        {assignable && position.canEditAssignment && (position.contactId || position.guestAssigneeName) && <button className="button button-secondary" type="button"
          aria-expanded={roleIndex === index && assignmentMode === "replace"} aria-label={position.guestAssigneeName ? translateEventText("Change guest") + " · " + position.name : "Change volunteer for " + position.name}
          onClick={() => { if (roleIndex === index && assignmentMode === "replace") setRoleIndex(undefined); else { setAssignmentMode("replace"); void openRoleAssignment(index); } }} disabled={loadingQualifications}>{loadingQualifications ? "Loading qualifications…" : position.guestAssigneeName ? translateEventText("Change guest") : "Change volunteer"}</button>}
        {assignable && roleIndex === index && (!suggestion || suggestion.snapshot === position) && positions[roleIndex] && (assignmentMode === "replace" ? Boolean((positions[roleIndex].contactId || positions[roleIndex].guestAssigneeName) && positions[roleIndex].canEditAssignment) : !positions[roleIndex].contactId && !positions[roleIndex].assigneeName) && <div className="event-role-editor">
      <EventBulkRoleAssignment {...props} suggestedContactId={suggestion?.index === roleIndex && suggestion?.snapshot === position ? suggestion?.contactId : undefined} key={`${roleIndex}:${assignmentMode}:${assignmentSnapshot?.contactId ?? assignmentSnapshot?.guestAssigneeName ?? ""}`} canDelegate={!canManage && Boolean(event.canFillEventRoles)} qualifications={canManage ? props.qualifications : delegateQualifications} staffingGroups={canManage ? props.staffingGroups : []} categoryFilter="" directRoleIndex={roleIndex} replacement={assignmentMode === "replace"} expectedContactId={assignmentSnapshot?.contactId} expectedGuestAssigneeName={assignmentSnapshot?.guestAssigneeName} expectedStaffingRoleId={assignmentSnapshot?.staffingRoleId} expectedPositionName={assignmentSnapshot?.positionName} expectedRosterRevision={assignmentSnapshot?.revision}
        onAssigned={(result) => { setRoleIndex(undefined); onAssigned(result); }} />
          <button className="button button-secondary" type="button" onClick={e => {
            setRoleIndex(undefined);
            const origin = followUpTrigger.current;
            followUpTrigger.current = null;
            if (origin?.isConnected && origin.closest("details")?.open) origin.focus();
            else e.currentTarget.closest("li")?.focus();
          }}>Cancel role assignment</button>
        </div>}
      </li>;
    })}</ul>
    <EventStaffingSubscriptions positionRoles={positions} watch={props.roleWatches} />
    {staffingRefresh}
    {canManage && assignable && selectedLineupCategory && <>
      {lineupCategories.length > 1 && <label>{translateEventText("Staffing category")}<select
        value={selectedLineupCategory[0]} onChange={change => setLineupCategoryKey(change.currentTarget.value)}>
        {lineupCategories.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>}
      <EventStaffingCategoryLineup key={selectedLineupCategory[0]} departmentId={props.departmentId} eventId={event.id}
        category={selectedLineupCategory[1]} csrfToken={props.csrfToken} contacts={contacts} groups={props.staffingGroups}
        onApplied={result => { setRoleIndex(undefined); onAssigned(result); }} t={translateEventText} />
    </>}
    {qualificationError && <p role="alert">{qualificationError}</p>}
    {canManage && !event.importedFrom && <EventDutyRequestHistory departmentId={props.departmentId} eventId={event.id} revision={event} t={translateEventText} />}
  </section></>;
}

function MyDutyRequests({ event, onRespond, dutyNumbers, roleItems, warnings }: {
  warnings?: ReactNode;
  event: ServiceEvent;
  onRespond: RespondToDuty;
  dutyNumbers?: number[];
  roleItems: ReturnType<typeof useRunSheetStaffing>["items"];
}) {
  const sectionRef = useRef<HTMLElement>(null);
  const [busyPosition, setBusyPosition] = useState<number | null>(null);
  const [draft, setDraft] = useState<{ index: number; name: string; contactId?: string; status: "accepted" | "declined" }>();
  useEffect(() => { sectionRef.current?.focus(); }, [event.id, dutyNumbers]);
  const linked = new Set(dutyNumbers);
  const [referenced, verify, stale] = {
    en: ["Linked duty", "Check the current role before responding. Roster numbers can change.", "Some linked requests are no longer pending or available."],
    de: ["Verlinkter Dienst", "Prüfe vor der Antwort den aktuellen Dienst. Die Nummern können sich ändern.", "Einige verlinkte Anfragen sind nicht mehr offen oder verfügbar."],
    fr: ["Service lié", "Vérifiez le rôle avant de répondre. Les numéros peuvent changer.", "Certaines demandes ne sont plus en attente ou disponibles."],
    it: ["Servizio collegato", "Verifica il ruolo prima di rispondere. I numeri possono cambiare.", "Alcune richieste non sono più in attesa o disponibili."],
  }[getActiveLanguage()];
  const requests = event.cancelledAt || event.importedFrom
    ? []
    : (event.positions ?? []).map((position, positionIndex) => ({ position, positionIndex }))
      .filter(({ position }) => position.canRespond && !position.churchToolsManaged && position.responseStatus === "pending");
  requests.sort((left, right) => Number(linked.has(right.positionIndex + 1)) - Number(linked.has(left.positionIndex + 1)));
  const unavailable = dutyNumbers?.some(number => !requests.some(request => request.positionIndex + 1 === number));
  async function respond(positionIndex: number, status: "accepted" | "declined", positionName: string, reason?: string) {
    setBusyPosition(positionIndex);
    try { return await onRespond(event, positionIndex, status, positionName, reason); }
    finally { setBusyPosition(null); }
  }
  return <section ref={sectionRef} tabIndex={-1} className="event-details-section event-my-duty-requests" aria-labelledby="event-my-duty-requests-title">
    <h3 id="event-my-duty-requests-title">My duty requests</h3>
    {requests.length > 0 && warnings}
    {linked.size > 0 && requests.length > 0 && <p>{verify}</p>}
    {unavailable && <p role="status">{stale}</p>}
    {requests.length ? <ul>{requests.map(({ position, positionIndex }) => {
      const commentMode = draft?.index === positionIndex && draft.name === position.name
        && draft.contactId === position.contactId ? draft.status : undefined;
      return <li key={positionIndex}>
        <strong data-no-translate>{position.name} · #{positionIndex + 1}</strong>
        {linked.has(positionIndex + 1) && <mark>{referenced}</mark>}
        {position.category && <small data-no-translate>{position.category}</small>}
        {roleItems(position.name)}
        <div className="form-actions">
          <button className="button button-primary" type="button" disabled={busyPosition !== null || Boolean(commentMode)}
            onClick={() => position.canCommentOnConfirmation
              ? setDraft({ index: positionIndex, name: position.name, contactId: position.contactId, status: "accepted" })
              : void respond(positionIndex, "accepted", position.name)}>{busyPosition === positionIndex ? "Saving…" : "Accept"}</button>
          {position.canDecline === false ? <small>{translate("events.contactManagerToDecline")}</small>
            : !commentMode && <button className="button button-secondary" type="button" disabled={busyPosition !== null}
              onClick={() => setDraft({ index: positionIndex, name: position.name, contactId: position.contactId, status: "declined" })}>Decline</button>}
        </div>
        {commentMode === "declined" && <DutyDeclineForm disabled={busyPosition !== null} onCancel={() => setDraft(undefined)}
          onConfirm={reason => respond(positionIndex, "declined", position.name, reason)} />}
        {commentMode === "accepted" && <DutyAcceptanceForm disabled={busyPosition !== null} onCancel={() => setDraft(undefined)}
          onConfirm={comment => respond(positionIndex, "accepted", position.name, comment)} />}
      </li>;
    })}</ul> : <p>You have no pending duty requests for this event.</p>}
  </section>;
}

export function ServicesEvents(props: Parameters<typeof LocationServicesEvents>[0]) {
  // The workspace can render before the location lookup finishes. Avoid mounting
  // an unscoped schedule whose requests and view selection would be discarded.
  if (!props.departmentId) return <p role="status">{({
    en: "Select a location to view services and events.",
    de: "Wähle einen Standort, um Gottesdienste und Anlässe anzuzeigen.",
    fr: "Sélectionnez un site pour afficher les cultes et les événements.",
    it: "Seleziona una sede per visualizzare i culti e gli eventi.",
  })[getActiveLanguage()]}</p>;
  return <LocationServicesEvents {...props} />;
}

function LocationServicesEvents({ departmentId, accountId, departmentLocation, departmentTimeZone, csrfToken, contacts, canManage, canConfigureDutyReminders = false, worshipFileAccess, canViewChurchToolsAttachments = false, canViewChurchToolsArrangementFiles = false, canLookupSongSelect = false, onOpenCcliReport, canEmailStaff, canInviteEventChat, onOpenStaffProfile, onOpenAbsenceConflicts, onOpenEventChat, onOpenCalendarAppointment, onOpenSignupGroup, onOpenDescriptionReference, onNotice, linkedSongNavigation, songSearchNavigation, onLinkedSongHandled, linkedEventNavigation, onLinkedEventHandled }: { departmentId: string; accountId?: string; departmentLocation: string; departmentTimeZone: string; csrfToken: string; contacts: Contact[]; canManage: boolean; canConfigureDutyReminders?: boolean; worshipFileAccess?: { canUpload: boolean }; canViewChurchToolsAttachments?: boolean; canViewChurchToolsArrangementFiles?: boolean; canLookupSongSelect?: boolean; onOpenCcliReport?: () => void; canEmailStaff?: boolean; canInviteEventChat?: boolean; onOpenStaffProfile?: (id: string) => void; onOpenAbsenceConflicts?: (origin?: { id: string; title: string; eventDate: string }) => void; onOpenEventChat?: (conversationId: string) => void; onOpenCalendarAppointment?: (target: import("./module-registry").CalendarAppointmentTarget) => void; onOpenSignupGroup?: (groupId: string) => void; onOpenDescriptionReference?: (reference: EventDescriptionReference) => void; onNotice: (message: string) => void; linkedSongNavigation?: { id: string; requestId: number; arrangementId?: string | null } | null; songSearchNavigation?: DirectorySearchNavigation; onLinkedSongHandled?: (requestId: number) => void; linkedEventNavigation?: { id: string; requestId: number; cueTarget?: import("./module-registry").EventCueTarget; roleTarget?: import("./module-registry").EventRoleTarget; openAttachments?: boolean; openDuties?: boolean; dutyNumbers?: number[]; linkedCueId?: string; positionLink?: { number: number; revision?: string; roleId?: string }; openPositions?: boolean } | null; onLinkedEventHandled?: (requestId: number) => void }) {
  const volunteerLabels = useMemo(() => duplicateVolunteerLabels(contacts), [contacts]);
  const staffNames = useMemo(() => staffingDirectory(contacts), [contacts]);
  const [eventRecords, setEvents] = useState<ServiceEvent[]>([]);
  const events = useMemo(() => eventRecords.map(event => withVisiblePastors(event, staffNames, isPastorServiceRole)), [eventRecords, staffNames]);
  const staffingRoleWatches = useEventStaffingSubscriptions(departmentId, accountId, csrfToken);
  const savingSwapRef = useRef(false);
  const [savingSwap, setSavingSwap] = useState(false);
  const [positionSwaps, setPositionSwaps] = useState<EventPositionSwap[]>([]);
  const [claimingPositions, setClaimingPositions] = useState<ReadonlySet<string>>(() => new Set());
  const pendingClaims = useRef(new Map<string, AbortController>());
  useEffect(() => () => {
    pendingClaims.current.forEach(controller => controller.abort());
    pendingClaims.current.clear();
  }, [departmentId]);
  const [scheduleRevision, setScheduleRevision] = useState(0);
  const { items: volunteerQualifications, failed: qualificationsFailed, reload: loadVolunteerQualifications } =
    useVolunteerQualifications(departmentId, accountId, canManage, scheduleRevision);
  const qualificationAlert = qualificationsFailed && <QualificationLoadAlert retry={loadVolunteerQualifications} />;
  const [staffingGroupDirectory, setStaffingGroupDirectory] = useState<{ departmentId: string; groups: DirectoryGroup[] }>();

  useEffect(() => {
    if (!canManage) return;
    let pending: AbortController | undefined;
    function loadStaffingGroups() {
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      void fetch("/api/groups", { headers: { "x-department-id": departmentId }, signal: controller.signal }).then(async (response) => {
        if (!response.ok) throw new Error();
        const groups = await response.json() as DirectoryGroup[];
        if (!controller.signal.aborted && Array.isArray(groups)) setStaffingGroupDirectory({ departmentId, groups });
      }).catch(() => {
        if (!controller.signal.aborted) setStaffingGroupDirectory(undefined);
      });
    }
    loadStaffingGroups();
    const unsubscribe = subscribeRealtime("core:groups:changed", ({ departmentId: changedDepartment }) => {
      if (!changedDepartment || changedDepartment === departmentId) loadStaffingGroups();
    });
    return () => { pending?.abort(); unsubscribe(); };
  }, [canManage, departmentId]);

  const groupDirectory = canManage && staffingGroupDirectory?.departmentId === departmentId ? staffingGroupDirectory.groups : undefined;
  const staffingGroups = useMemo(() => groupDirectory ? staffingGroupsFromDirectory(groupDirectory) : [], [groupDirectory]);
  const [qualificationManagerOpen, setQualificationManagerOpen] = useState<boolean | QualificationTarget>(false);
  useEffect(() => { setQualificationManagerOpen(false); }, [departmentId, accountId, canManage]);
  const [staffingRoleCatalogOpen, setStaffingRoleCatalogOpen] = useState(false);
  const staffingRoleCatalog = useServiceStaffingRoles(departmentId, canManage);
  const staffingCategoryDirectory = useStaffingCategories(departmentId);
  const [staffingCategorySettingsOpen, setStaffingCategorySettingsOpen] = useState(false);
  const [showHiddenStaffingColumns, setShowHiddenStaffingColumns] = useState(false);
  const staffingColumnPreferences = useStaffingColumnPreferences(departmentId, csrfToken);
  const [resources, setResources] = useState<BookableResource[]>([]);
  const [servicePlanTemplates, setServicePlanTemplates] = useState<ServicePlanTemplate[]>([]);
  const [worshipSongs, setWorshipSongs] = useState<WorshipSong[]>([]);
  const [worshipSongsDepartment, setWorshipSongsDepartment] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [eventsDepartmentId, setEventsDepartmentId] = useState("");
  const [loadError, setLoadError] = useState("");
  const [listDateFilter, setListDateFilter] = useState<EventFilter>("upcoming");
  const [monthDateFilter, setMonthDateFilter] = useState<EventFilter>("all");
  const [customRange, setCustomRange] = useState<EventDateRange>();
  useEffect(() => setCustomRange(undefined), [departmentId]);
  const [attendanceFilters, setAttendanceFilters] = useState(emptyAttendanceFilters);
  const [attendanceMonth, setAttendanceMonth] = useState("");
  const selectedMonth = attendanceMonth ? schedulePeriod(attendanceMonth + "-01", "month") : null;
  const attendanceFrom = selectedMonth && selectedMonth.from > attendanceFilters.from ? selectedMonth.from : attendanceFilters.from;
  const attendanceTo = selectedMonth && (!attendanceFilters.to || selectedMonth.to < attendanceFilters.to) ? selectedMonth.to : attendanceFilters.to;
  useEffect(() => { setAttendanceFilters(emptyAttendanceFilters); setAttendanceMonth(""); }, [departmentId]);
  const [exactRole, setExactRole] = useState("");
  const [roleCategoryFilter, setRoleCategoryFilter] = useState("");
  const [calendarFilter, setCalendarFilter] = useState("");
  const [appointmentTags, setAppointmentTags] = useState(() => new Set<string>());
  const [requireAllTags, setRequireAllTags] = useState(false);
  const [calendarRefresh, setCalendarRefresh] = useState(0);
  const { index: calendarIndex, failed: calendarIndexFailed } = useEventCalendarIndex(departmentId, Boolean(onOpenCalendarAppointment), calendarRefresh);
  const [staffingComparison, setStaffingComparison] = useState({ marked: new Set<string>(), onlyMarked: false });
  const [responsibleFilter, setResponsibleFilter] = useState("");
  const [onlyWithVacancies, setOnlyWithVacancies] = useState(false);
  const [staffingFilter, setStaffingFilter] = useState<"all" | "mine" | "requested" | "myConfirmed" | "myAssigned" | "myDeclined" | "claimable" | ChurchToolsRosterFilter | TeamStaffingFilter | RosterReadiness>("all");
  const [chosenView, setChosenView] = useState<ScheduleView>(() => readScheduleView(accountId, departmentId, canManage));
  const scheduleView = allowedScheduleView(chosenView, canManage);
  const filter = scheduleView === "month" ? monthDateFilter : listDateFilter;
  const setFilter = scheduleView === "month" ? setMonthDateFilter : setListDateFilter;
  const [markedAttendance, setMarkedAttendance] = useState(false);
  const [markedWorkload, setMarkedWorkload] = useState(false);
  function setScheduleView(view: ScheduleView, markedOnly = false) {
    setMarkedAttendance(view === "attendance" && markedOnly);
    setMarkedWorkload(view === "workload" && markedOnly);
    const allowed = allowedScheduleView(view, canManage);
    setChosenView(allowed);
    rememberScheduleView(accountId, departmentId, allowed);
  }
  const [showMonthRoster, setShowMonthRoster] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(() => departmentDateString(departmentTimeZone).slice(0, 7));
  const roleNoteDrafts = useMemo<RoleNoteDrafts>(() => new Map(), [departmentId, accountId, canManage]);
  const [noteLinks, setNoteLinks] = useState<RoleNoteLinks>();
  const [detailsRecord, setDetailsEvent] = useState<ServiceEvent | null>(null);
  const detailsEvent = useMemo(() => detailsRecord && withVisiblePastors(detailsRecord, staffNames, isPastorServiceRole), [detailsRecord, staffNames]);
  const [rosterMail, setRosterMail] = useState<{ department: string; ids: string[]; dutyScope?: "pending" | "accepted" | "mixed"; matches: (position: ServicePosition, event: ServiceEvent, index: number) => boolean }>();
  useEffect(() => {
    if (!detailsEvent || rosterMail?.department !== departmentId || rosterMail.ids[0] !== detailsEvent.id) {
      setRosterMail(undefined);
    }
  }, [departmentId, detailsEvent?.id, rosterMail]);
  const [staffAgendaRequestId, setStaffAgendaRequestId] = useState<number>();
  useEffect(() => setStaffAgendaRequestId(undefined), [departmentId, detailsEvent?.id]);
  const [noteSelection, setNoteSelection] = useState<{ scope: string; focus: string }>();
  const teamPreference = useTeamPreference(accountId, departmentId);
  function noteView(event: ServiceEvent) {
    const scope = JSON.stringify([accountId, departmentId, event.id, event.sharedAgendaSourceId]);
    return {
      ...teamPreference,
      focus: noteSelection?.scope === scope ? noteSelection.focus : teamPreference.preferred,
      setFocus: (focus: string) => setNoteSelection({ scope, focus }),
    };
  }
  const [liveRunSheet, setLiveRunSheet] = useState<{ departmentId: string; eventId: string }>();
  const liveRunSheetEvent = eventsDepartmentId === departmentId && liveRunSheet?.departmentId === departmentId
    ? events.find(event => event.id === liveRunSheet.eventId && hasLiveRunSheet(event)) : undefined;
  useEffect(() => {
    if (liveRunSheet && !liveRunSheetEvent) setLiveRunSheet(undefined);
  }, [liveRunSheet, liveRunSheetEvent]);
  const projectionEvent = detailsEvent && { ...detailsEvent, title: detailsEvent.agendaTitle ?? detailsEvent.title };
  const canManageAgenda = canManage && !!detailsEvent && !detailsEvent.agendaStatus?.locked && !detailsEvent.sharedAgendaSourceId && !detailsEvent.cancelledAt && !detailsEvent.importedFrom;
  const [cancellationEvent, setCancellationEvent] = useState<ServiceEvent | null>(null);
  const [cancelScope, setCancelScope] = useState<"single" | "following" | "all">("single");
  const [cancelSnapshot, setCancelSnapshot] = useState<ServiceEvent[]>([]);
  const cancellationDates = serviceEditTargets(cancelSnapshot, cancelSnapshot.length ? cancellationEvent : null, cancelScope).filter(item => !item.cancelledAt);
  const cancellationReady = cancellationDates.length > 0 && cancellationDates.every(item => !item.importedFrom && item.rosterRevision);
  const [cancellationSaving, setCancellationSaving] = useState(false);
  const [cancellationError, setCancellationError] = useState("");
  const workloadTrigger = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (detailsEvent || !workloadTrigger.current) return;
    const trigger = workloadTrigger.current;
    workloadTrigger.current = null;
    if (trigger.isConnected) trigger.focus();
  }, [detailsEvent]);
  const reviewTrigger = useRef<{
    eventId: string; trigger: HTMLButtonElement; fallback: HTMLElement | null;
    update: (report: StaffingRefreshReport) => void;
  } | null>(null);
  useEffect(() => {
    if (detailsEvent || !reviewTrigger.current) return;
    const { trigger, fallback } = reviewTrigger.current;
    reviewTrigger.current = null;
    if (trigger.isConnected) trigger.focus();
    else if (fallback?.isConnected) fallback.focus();
  }, [detailsEvent]);
  const [roleJump, setRoleJump] = useState<{ id: string; suggestedContactId?: string; target?: import("./module-registry").EventRoleTarget | { roleNumber: number; snapshot: ServicePosition } }>();
  useEffect(() => {
    if (!roleJump) return;
    setRoleJump(undefined);
    if (detailsEvent?.id !== roleJump.id) return;
    const target = roleJump.target;
    const index = target ? target.roleNumber - 1 : -1;
    const slot = detailsEvent.positions?.[index];
    const matching = target && ("snapshot" in target ? slot === target.snapshot
      : matchesEventRoleTarget(detailsEvent, target));
    const row = matching && document.getElementById("event-role-row-" + index);
    const destination = row || document.getElementById("event-detail-roles");
    destination?.focus({ preventScroll: true });
    destination?.scrollIntoView({ block: "center" });
  }, [roleJump, detailsEvent]);
  const agendaNavigator = useRef<AgendaNavigator>(null);
  const [sharedCue, setSharedCue] = useState<{ eventId: string; itemId: string } | null>(null);
  useEffect(() => {
    const pending = sharedCue;
    if (!pending || detailsEvent?.id !== pending.eventId) return;
    setSharedCue(null);
    const matches = detailsEvent.timePlan?.flatMap((item, index) =>
      item.agendaItemId?.toLowerCase() === pending.itemId && !item.songRestricted && !item.isSectionHeading ? [index] : []) ?? [];
    if (!detailsEvent.cancelledAt && matches.length === 1 && agendaNavigator.current) {
      agendaNavigator.current.show(matches[0], undefined, "link");
    } else {
      document.getElementById("event-detail-agenda")?.focus();
      onNotice({ en: "The linked run-sheet item is unavailable.", de: "Der verlinkte Ablaufpunkt ist nicht verfügbar.",
        fr: "L’élément du déroulé est indisponible.", it: "La voce della scaletta non è disponibile." }[getActiveLanguage()]);
    }
  }, [detailsEvent, sharedCue]);
  const calendarCue = useRef<{ eventId: string; cue: import("./module-registry").EventCueTarget } | null>(null);
  useEffect(() => {
    const pending = calendarCue.current;
    if (!pending || !detailsEvent) return;
    calendarCue.current = null;
    if (pending.eventId !== detailsEvent.id) return;
    const { cue } = pending;
    const matches = scheduledRoleCues(detailsEvent)(cue.role).filter(row =>
      cue.agendaItemId ? row.agendaItemId === cue.agendaItemId : row.label === cue.label);
    if (!detailsEvent.cancelledAt && matches.length === 1) agendaNavigator.current?.show(matches[0].index, undefined);
    else document.getElementById("event-detail-agenda")?.focus();
  }, [detailsEvent]);
  const listCueTrigger = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (detailsEvent || !listCueTrigger.current) return;
    const trigger = listCueTrigger.current;
    listCueTrigger.current = null;
    if (trigger.isConnected && document.activeElement === document.body && !document.querySelector(".modal-backdrop")) trigger.focus();
  }, [detailsEvent]);
  const usageCue = useRef<{ eventId: string; index: number; songId: string } | { eventId: string; index: number; assignment: ServiceEvent } | null>(null);
  useEffect(() => {
    const target = usageCue.current;
    if (!target || !detailsEvent) return;
    usageCue.current = null;
    const item = detailsEvent.timePlan?.[target.index];
    if (detailsEvent.id !== target.eventId || !item || item.songRestricted || item.isSectionHeading) return;
    if ("assignment" in target) {
      if (target.assignment === detailsEvent && !detailsEvent.cancelledAt) agendaNavigator.current?.show(target.index, undefined, "link");
    } else if (item.songId === target.songId) agendaNavigator.current?.show(target.index, undefined);
  }, [detailsEvent]);
  const reminderComposer = useRef<(slots: Set<number>) => void>(null);
  const cueStaffing = useRunSheetStaffing(detailsEvent, detailsItemTime, (index, trigger) => agendaNavigator.current?.show(index, trigger, "staffing"), staffNames);
  const openRosterCue: import("./StaffingCoverage").OpenRosterCue = (event, cue, teamFocus) => {
    if (teamFocus) noteView(event).setFocus(teamFocus);
    calendarCue.current = { eventId: event.id, cue };
    setDutyLink(null);
    setDetailsEvent(event);
  };
  function openRosterSlot(event: ServiceEvent, index: number) {
    const snapshot = event.positions?.[index];
    if (snapshot) setRoleJump({ id: event.id, target: { roleNumber: index + 1, snapshot } });
    setDetailsEvent(event);
  }
  const [dutyLink, setDutyLink] = useState<{ id: string; numbers?: number[] } | null>(null);
  function hasAttachmentAccess(target: ServiceEvent) {
    return !target.cancelledAt && Boolean(target.churchToolsSavedAttachmentSource ||
      (canViewChurchToolsAttachments && (target.importedFrom === "churchtools" || target.churchToolsAttachmentSource)) ||
      target.canViewAttachments || (canManage && target.canManageAttachments));
  }
  const [attachmentNavigation, setAttachmentNavigation] = useState<{ eventId: string; requestId: number } | null>(null);
  const [query, setQuery] = useState("");
  const [draftLocation, setDraftLocation] = useState(departmentLocation);
  const [draftClock, setDraftClock] = useState({ startTime: "10:00", endTime: "" });
  const [draftEventDate, setDraftEventDate] = useState("");
  const [descriptionDraft, setDescriptionDraft] = useState<EventDescriptionDraft>({ value: "", formatted: false });
  const [editingEvent, setEditingEvent] = useState<ServiceEvent | null>(null);
  const [attendanceEvent, setAttendanceEvent] = useState<ServiceEvent | null>(null);
  const [attendanceAdults, setAttendanceAdults] = useState("0");
  const [attendanceChildren, setAttendanceChildren] = useState("0");
  type Headcount = { adults: number; children: number };
  const [expectedAttendance, setExpectedAttendance] = useState<Headcount | null>(null);
  const [countConflict, setCountConflict] = useState<Headcount | null | undefined>();
  const mergeCounts = countConflict && expectedAttendance && (
    (Number(attendanceAdults) !== expectedAttendance.adults && Number(attendanceChildren) === expectedAttendance.children &&
      countConflict.adults === expectedAttendance.adults && countConflict.children !== expectedAttendance.children) ||
    (Number(attendanceChildren) !== expectedAttendance.children && Number(attendanceAdults) === expectedAttendance.adults &&
      countConflict.children === expectedAttendance.children && countConflict.adults !== expectedAttendance.adults)
  ) ? {
    adults: countConflict.adults === expectedAttendance.adults ? attendanceAdults : String(countConflict.adults),
    children: countConflict.children === expectedAttendance.children ? attendanceChildren : String(countConflict.children),
  } : undefined;
  const [changedCount, useSavedCount, keepCount] = {
    en: ["Attendance changed. Current counts", "Use saved counts", "Keep my draft"],
    de: ["Anwesenheit geändert. Aktuelle Zahlen", "Gespeicherte Zahlen übernehmen", "Meinen Entwurf behalten"],
    fr: ["Présences modifiées. Chiffres actuels", "Utiliser les chiffres enregistrés", "Garder mon brouillon"],
    it: ["Presenze modificate. Dati attuali", "Usa i dati salvati", "Mantieni la mia bozza"],
  }[getActiveLanguage()];
  const [attendanceSaving, setAttendanceSaving] = useState(false);
  const [checkInEvent, setCheckInEvent] = useState<ServiceEvent | null>(null);
  const [checkIns, setCheckIns] = useState<ServiceEventCheckIn[]>([]);
  const [registrations, setRegistrations] = useState<ManageableEventRegistration[]>([]);
  const [registrationActionPending, setRegistrationActionPending] = useState(false);
  const [checkInsLoading, setCheckInsLoading] = useState(false);
  const [checkInQuery, setCheckInQuery] = useState("");
  const [followUpQueueOpen, setFollowUpQueueOpen] = useState(false);
  const [followUps, setFollowUps] = useState<VisitorFollowUp[]>([]);
  const [followUpsLoading, setFollowUpsLoading] = useState(false);
  const [followUpFilter, setFollowUpFilter] = useState<"open" | "all">("open");
  const [followUpSavingId, setFollowUpSavingId] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const draftReferenceLabels = useEventDescriptionReferences(departmentId, isModalOpen && descriptionDraft.formatted ? descriptionDraft.value : undefined);
  const detailReferenceLabels = useEventDescriptionReferences(departmentId, detailsEvent?.descriptionMarkdown);
  const savedDescription = editingEvent?.descriptionMarkdown ?? editingEvent?.description ?? "";
  const descriptionChanged = descriptionDraft.value.trim() !== savedDescription.trim() ||
    (Boolean(descriptionDraft.value.trim()) && descriptionDraft.formatted !== (editingEvent?.descriptionMarkdown != null));
  useEffect(() => {
    if (!isModalOpen || !descriptionChanged) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [descriptionChanged, isModalOpen]);
  const [isWorshipLibraryOpen, setIsWorshipLibraryOpen] = useState(false);
  const [dutyPreferencesOpen, setDutyPreferencesOpen] = useState(false);
  const [agendaSong, setAgendaSong] = useState<{ id: string; arrangementId?: string | null; returnToLive?: boolean; listTrigger?: HTMLButtonElement; cue?: NonNullable<ServiceEvent["timePlan"]>[number] }>();
  function openServiceSong(eventId: string, id: string, arrangementId?: string | null, returnToLive = false, listTrigger?: HTMLButtonElement, cue?: NonNullable<ServiceEvent["timePlan"]>[number]) {
    setAgendaSong({ id, arrangementId, returnToLive, listTrigger, cue });
    setWorshipAgendaEventId(eventId);
    setLiveRunSheet(undefined);
    setDetailsEvent(null);
    setAttachmentNavigation(null);
    setIsWorshipLibraryOpen(true);
  }
  const [worshipAgendaEventId, setWorshipAgendaEventId] = useState<string>();
  const worshipAgenda = eventsDepartmentId === departmentId ? events.find(event => event.id === worshipAgendaEventId) : undefined;
  const [newWorshipTemplate, setNewWorshipTemplate] = useState<Omit<ServicePlanTemplate, "id">>();
  useEffect(() => { if (linkedSongNavigation || songSearchNavigation) { setAgendaSong(undefined); setWorshipAgendaEventId(undefined); setIsWorshipLibraryOpen(true); } }, [linkedSongNavigation, songSearchNavigation]);
  useEffect(() => {
    if (!linkedEventNavigation || isLoading || loadError || eventsDepartmentId !== departmentId) return;
    const target = events.find((event) => event.id === linkedEventNavigation.id);
    if (target) {
      setSharedCue(linkedEventNavigation.linkedCueId ? { eventId: target.id, itemId: linkedEventNavigation.linkedCueId } : null);
      calendarCue.current = linkedEventNavigation.cueTarget ? { eventId: target.id, cue: linkedEventNavigation.cueTarget } : null;
      setDetailsEvent(target);
      const link = linkedEventNavigation.positionLink;
      if (link) {
        const current = target.positions?.[link.number - 1];
        const verified = link.roleId ? visiblePositionRoleId(current) === link.roleId
          : Boolean(link.revision && target.rosterRevision === link.revision);
        const slot = verified ? current : undefined;
        setRoleJump({ id: target.id, target: slot?.name ? { roleNumber: link.number, snapshot: slot } : undefined });
        if (!slot?.name) onNotice({
          en: "The linked position could not be verified. Check the current roster.",
          de: "Der verlinkte Dienst konnte nicht bestätigt werden. Bitte aktuellen Dienstplan prüfen.",
          fr: "Poste lié non vérifié. Consultez le planning actuel.",
          it: "Incarico non verificato. Controlla il piano attuale.",
        }[getActiveLanguage()]);
      } else if (linkedEventNavigation.openPositions || linkedEventNavigation.roleTarget) setRoleJump({ id: target.id, target: linkedEventNavigation.roleTarget });
      setDutyLink(linkedEventNavigation.openDuties ? { id: target.id, numbers: linkedEventNavigation.dutyNumbers } : null);
      const mayViewAttachments = hasAttachmentAccess(target);
      setAttachmentNavigation(linkedEventNavigation.openAttachments && mayViewAttachments
        ? { eventId: target.id, requestId: linkedEventNavigation.requestId }
        : null);
      if (linkedEventNavigation.openAttachments && !mayViewAttachments) {
        onNotice("Event attachments are unavailable.");
      }
    } else onNotice("This event is no longer available.");
    onLinkedEventHandled?.(linkedEventNavigation.requestId);
  }, [linkedEventNavigation?.requestId, linkedEventNavigation?.openAttachments, linkedEventNavigation?.openDuties, linkedEventNavigation?.openPositions, departmentId, eventsDepartmentId, events, isLoading, loadError, onLinkedEventHandled, onNotice, canManage, canViewChurchToolsAttachments]);
  useEffect(() => {
    if (!detailsEvent) setDutyLink(null);
  }, [detailsEvent]);
  const [selectedPlanTemplateId, setSelectedPlanTemplateId] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [eventSaveError, setEventSaveError] = useState("");
  const [agendaStatusSaving, setAgendaStatusSaving] = useState(false);
  const [isAllDay, setIsAllDay] = useState(false);
  const [room, setRoom] = useState("");
  const [assetIds, setAssetIds] = useState<string[]>([]);
  const [localResponsibleContactIds, setLocalResponsibleContactIds] = useState<string[]>([]);
  const [initialLocalResponsibleContactIds, setInitialLocalResponsibleContactIds] = useState<string[]>([]);
  const [delegateStaffingByDefault, setDelegateStaffingByDefault] = useState(false);
  const [positions, setPositions] = useState<ServicePosition[]>([]);
  const draftRoleCandidates = useStaffingRoleCandidates(departmentId,
    isModalOpen ? restrictedStaffingRoleIds(positions, staffingRoleCatalog.roles) : [], editingEvent?.id);
  const [timePlan, setTimePlanRaw] = useState<ServicePlanItem[]>([]);
  const [factSelection, setFactSelection] = useState<Pick<ServiceEvent, "factDefinitionIds" | "builtInFactKeys">>({});
  const setTimePlan = (action: SetStateAction<ServicePlanItem[]>) => setTimePlanRaw((current) => {
    const next = typeof action === "function" ? action(current) : action;
    const sameItems = next.length === current.length && current.every((item) => next.includes(item));
    const structuralChange = next.length !== current.length || sameItems && current.some((item, index) => next[index] !== item);
    const durationChanged = current.some((item, index) => item.durationMinutes !== next[index]?.durationMinutes);
    if (structuralChange) return normalizeServicePlanTiming(current, next);
    if (durationChanged) return withoutSourceOffsets(next);
    return next;
  });
  const runSheetOrdering = useRunSheetOrdering(timePlan, setTimePlan);
  function localResponsibleIdsForEdit(event: ServiceEvent) {
    const stored = event.localResponsibleContactIds;
    if (Array.isArray(stored)) return [...new Set(stored)].slice(0, 20);
    const legacy = event.responsibleContactId;
    return legacy ? [legacy] : [];
  }
  const [recurrenceInterval, setRecurrenceInterval] = useState<RepeatInterval>("");
  const [seriesEditScope, setSeriesEditScope] = useState<"single" | "following" | "all">("single");
  // Background schedule refreshes must not silently change the scope being reviewed.
  const [seriesAtOpen, setSeriesAtOpen] = useState<ServiceEvent[]>([]);
  const seriesPreview = useMemo(() => {
    if (!editingEvent?.seriesId || seriesEditScope === "single") return [];
    const shift = Date.parse(draftEventDate) - Date.parse(editingEvent.eventDate);
    return serviceEditTargets(seriesAtOpen, editingEvent, seriesEditScope).map(item => ({
      item, moved: shift && Number.isFinite(shift) ? new Date(Date.parse(item.eventDate) + shift).toISOString().slice(0, 10) : undefined,
    }));
  }, [seriesAtOpen, editingEvent, seriesEditScope, draftEventDate]);
  const archivedRemovals = useMemo(() => archivedRemovalScope(events, editingEvent, seriesEditScope), [events, editingEvent, seriesEditScope]);
  const changingPeople = localResponsibleContactIds.length !== initialLocalResponsibleContactIds.length
    || localResponsibleContactIds.some(id => !initialLocalResponsibleContactIds.includes(id));


  const scheduleRequest = useRef(0);
  async function loadEvents(signal?: AbortSignal, background = false, onLoaded?: (events: ServiceEvent[]) => void) {
    if (signal?.aborted) return;
    const request = ++scheduleRequest.current;
    const currentRequest = () => request === scheduleRequest.current && !signal?.aborted;
    // Keep the marked roster panel mounted while it reloads. Unmounting aborts its own request.
    if (!background) setIsLoading(true);
    setLoadError("");
    try {
      const response = await fetch("/api/events", { headers: { "x-department-id": departmentId }, signal });
      const result = await response.json() as ServiceEvent[] | { error?: string };
      if (!response.ok || !Array.isArray(result)) {
        throw new Error(!Array.isArray(result) ? result.error ?? "Could not load services and events." : "Could not load services and events.");
      }
      if (!currentRequest()) return;
      setEvents(result);
      onLoaded?.(result);
      // A successful refresh can remove an event or revoke access to its roster.
      setDetailsEvent(current => current ? result.find(event => event.id === current.id) ?? null : null);
      setAttachmentNavigation(current => current && result.some(event => event.id === current.eventId) ? current : null);
      setEventsDepartmentId(departmentId);
      const swapsResponse = await fetch("/api/event-position-swaps", { headers: { "x-department-id": departmentId }, signal });
      const swapsData = await swapsResponse.json() as EventPositionSwap[] | { error?: string };
      if (!currentRequest()) return;
      if (swapsResponse.ok && Array.isArray(swapsData)) setPositionSwaps(swapsData);
      const resourceResponse = await fetch("/api/resources", { headers: { "x-department-id": departmentId }, signal });
      const resourceData = await resourceResponse.json() as BookableResource[];
      if (currentRequest() && resourceResponse.ok && Array.isArray(resourceData)) setResources(resourceData.filter((resource) => resource.active));
    } catch (error) {
      if (currentRequest()) setLoadError(error instanceof Error ? error.message : "Could not load services and events.");
    } finally {
      // A background refresh can supersede a foreground request that set the loading state.
      if (request === scheduleRequest.current) setIsLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void loadEvents(controller.signal);
    return () => controller.abort();
  }, [departmentId, canManage, scheduleRevision]);

  const libraryRequest = useRef<AbortController | null>(null);
  const catalogRequest = useRef<AbortController | null>(null);
  const catalogRetry = useRef<HTMLElement | null>(null);
  const [catalogStatus, setCatalogStatus] = useState<"loading" | "ready" | "failed" | "denied">("loading");
  useEffect(() => {
    setServicePlanTemplates([]);
    setWorshipSongs([]);
    setWorshipSongsDepartment("");
    refreshWorshipLibrary();
    return () => { libraryRequest.current?.abort(); catalogRequest.current?.abort(); };
  }, [departmentId]);

  useEffect(() => {
    if (!detailsEvent) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && allowEventClose()) { setDetailsEvent(null); setAttachmentNavigation(null); }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [detailsEvent]);

  const factDraft = useRef<"saving" | "unsaved" | undefined>(undefined);
  const teamDraft = useRef<"saving" | "unsaved" | undefined>(undefined);
  function allowEventClose() {
    if (teamDraft.current === "saving") {
      window.alert(({ en: "Please wait for the run sheet to finish saving.", de: "Bitte warten, bis der Ablaufplan gespeichert ist.",
        fr: "Veuillez attendre la fin de l’enregistrement du déroulé.", it: "Attendi il salvataggio della scaletta." })[getActiveLanguage()]);
      return false;
    }
    if (factDraft.current === "saving") {
      window.alert(translate("events.waitForFacts"));
      return false;
    }
    if (teamDraft.current && !window.confirm(({ en: "Discard unsaved team notes or column changes?", de: "Ungespeicherte Teamnotizen oder Spaltenänderungen verwerfen?",
      fr: "Abandonner les notes d’équipe ou les modifications de colonnes non enregistrées ?", it: "Scartare le note della squadra o le modifiche alle colonne non salvate?" })[getActiveLanguage()])) return false;
    return !factDraft.current || window.confirm(translate("events.discardFacts"));
  }

  const [clockMinute, setClockMinute] = useState(() => Math.floor(Date.now() / 60000));
  useEffect(() => {
    const update = () => setClockMinute(Math.floor(Date.now() / 60000));
    const timer = window.setTimeout(update, 60001 - Date.now() % 60000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [clockMinute]);
  const today = departmentDateString(departmentTimeZone, new Date(clockMinute * 60000));
  const currentMonth = today.slice(0, 7);
  function openLiveRunSheet(event: ServiceEvent) {
    setLiveRunSheet({ departmentId, eventId: event.id });
  }
  const sequenceSongs = worshipSongsDepartment === departmentId && eventsDepartmentId === departmentId ? worshipSongs : [];
  const hasSongCues = eventsDepartmentId === departmentId && detailsEvent?.timePlan?.some(item =>
    !item.songRestricted && !item.isSectionHeading && item.songId);
  const catalogNotice = canManage && hasSongCues && (catalogStatus === "failed" || catalogStatus === "loading");
  const hasSongSequence = hasSongCues && worshipSongsDepartment === departmentId &&
    (canManage || detailsEvent?.timePlan?.some(item => !item.songRestricted && !item.isSectionHeading &&
      sequenceSongs.some(song => song.id === item.songId)));
  useEffect(() => {
    const notice = catalogRetry.current;
    if (!notice || catalogStatus === "loading") return;
    catalogRetry.current = null;
    if (catalogStatus === "failed" && document.activeElement === notice) {
      notice.querySelector("button")?.focus();
    } else if (catalogStatus === "ready" && document.activeElement === document.body) {
      const songs = document.querySelector(".event-details-modal #event-detail-songs");
      if (songs instanceof HTMLDetailsElement) {
        songs.open = true;
        songs.querySelector("summary")?.focus();
      }
    }
  }, [catalogStatus]);
  const matchesMyCue = personalPlanMatcher(detailsEvent?.positions ?? [], detailsEvent?.viewerAgendaContactId);
  function detailsItemTime(item: ServicePlanItem, index: number) {
    return agendaItemTime(item, detailsPlanSchedule?.[index]);
  }
  function agendaItemTime(item: ServicePlanItem, timing?: { dayOffset: number; startTime: string }) {
    if (!item.timing) return item.startTime ?? "";
    return timing
      ? `${timing.dayOffset ? `${timing.dayOffset > 0 ? "+" : ""}${timing.dayOffset}d ` : ""}${timing.startTime}`
      : translateEventText(item.timing === "before-service" ? "Before service" : "Service");
  }
  const detailsHeadingDurations = servicePlanHeadingDurations(detailsEvent?.timePlan ?? []);
  const draftHeadingDurations = sectionItemTotals(timePlan);
  const detailsPlanSchedule = detailsEvent && !detailsEvent.isAllDay ? scheduleServicePlan(detailsEvent.timePlan ?? [], detailsEvent.startTime) : null;
  const upcomingEvents = useMemo(() => events.filter(event => !event.cancelledAt && event.eventDate >= today)
    .sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.startTime.localeCompare(b.startTime)), [events, today]);
  const thisMonthCount = upcomingEvents.filter(event => event.eventDate.startsWith(currentMonth)).length;
  const [eventStatus, setEventStatus] = useState("");
  const showStatus = scheduleView === "list" || scheduleView === "roster" || scheduleView === "month";
  const activeStatus = showStatus ? eventStatus : "";
  const [statusLabel, allStatuses, scheduledLabel, cancelledLabel] = {
    en: ["Event status", "All events", "Not cancelled", "Cancelled"],
    de: ["Terminstatus", "Alle Anlässe", "Nicht abgesagt", "Abgesagt"],
    fr: ["État de l’événement", "Tous les événements", "Non annulés", "Annulés"],
    it: ["Stato evento", "Tutti gli eventi", "Non annullati", "Annullati"],
  }[getActiveLanguage()];
  useEffect(() => setEventStatus(""), [departmentId]);
  const range = useMemo(() => customRange ?? schedulePeriod(today, "month"), [customRange, today]);
  const { ids: reviewIds, control: reviewControl, refresh: refreshReviews, active: reviewActive, clear: clearReview } = useSongReviewFilter(
    canManage && scheduleView === "list" && eventsDepartmentId === departmentId ? departmentId : "", events, () => setFilter("all"));
  const [scheduleIssue, setScheduleIssue] = useState("");
  const issueMatches = useMemo(() => scopedScheduleIssues(calendarIndex, calendarFilter, appointmentTags, requireAllTags),
    [calendarIndex, calendarFilter, appointmentTags, requireAllTags]);
  const linkedCalendarLabels = useMemo(() => {
    const labels = new Map<string, string[]>();
    if (!calendarIndex || eventsDepartmentId !== departmentId) return labels;
    const scoped = calendarIndex.eventsByCalendar.has(calendarFilter);
    function add(calendarId: string, ids: ReadonlySet<string> | undefined, label: string) {
      if (!ids || (scoped && calendarId !== calendarFilter)) return;
      for (const id of ids) {
        const values = labels.get(id) ?? [];
        values.push(label);
        labels.set(id, values);
      }
    }
    for (const calendar of calendarIndex.calendars)
      add(calendar.id, calendarIndex.eventsByCalendar.get(calendar.id), calendar.name);
    for (const tag of calendarIndex.tags.values())
      for (const [id, events] of tag.calendarEvents) add(id, events, tag.label);
    return labels;
  }, [calendarIndex, calendarFilter, eventsDepartmentId, departmentId]);
  const searchSongs = useMemo(() => new Map(
    (worshipSongsDepartment === departmentId && eventsDepartmentId === departmentId ? worshipSongs : []).map(song => [song.id, song])),
    [worshipSongsDepartment, departmentId, eventsDepartmentId, worshipSongs]);
  const searchLanguage = getActiveLanguage();
  const scheduleSongLabel = useMemo(() => (item: ServicePlanItem) => {
    if (item.songRestricted || item.isSectionHeading || !item.songId) return "";
    const song = searchSongs.get(item.songId);
    if (!song) return "";
    const version = item.arrangementUnavailable ? null : item.arrangementId;
    return servicePlanSongDetails(song, planArrangement(song, version), version, searchLanguage);
  }, [searchSongs, searchLanguage]);
  const filteredEvents = useMemo(() => {
    const terms = eventSearchTerms(query);
    const filtered = events.filter((event) => {
      if (activeStatus && Boolean(event.cancelledAt) !== (activeStatus === "cancelled")) return false;
      if (reviewIds && !reviewIds.has(event.id)) return false;
      const matchesFilter = scheduleView === "attendance" || filter === "all" || (filter === "range" ? withinScheduleRange(event.eventDate, range) : filter === "upcoming" ? event.eventDate >= today : event.eventDate < today);
      const matchesQuery = !terms.length || matchesEventSearch(event, staffNames, terms, eventKindLabel(event.kind), formatEventDate(event.eventDate), [
        ...(linkedCalendarLabels.get(event.id) ?? []),
        ...(event.timePlan ?? []).map(scheduleSongLabel),
      ]);
      return matchesFilter && matchesQuery && (!scheduleIssue || !!issueMatches.get(scheduleIssue)?.has(event.id)) && eventMatchesCalendar(calendarIndex, calendarFilter, event.id)
        && eventMatchesAppointmentTags(calendarIndex, calendarFilter, appointmentTags, event.id, requireAllTags);
    });
    return scheduleView !== "attendance" && filter === "past" ? filtered.reverse() : filtered;
  }, [activeStatus, reviewIds, events, staffNames, filter, range, query, scheduleView, today, calendarIndex, calendarFilter, appointmentTags, requireAllTags, linkedCalendarLabels, scheduleSongLabel, scheduleIssue, issueMatches]);
  const staffingCategories = new Map(staffingCategoryDirectory.categories.map(category => [category.key, category]));
  const assignedCategoryNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const event of events) for (const position of event.positions ?? []) {
      const name = position.category?.trim();
      if (name) names.set(staffingCategoryKey(name), name);
    }
    return names;
  }, [events]);
  function categoryOrder(key: string) {
    return staffingCategories.get(key)?.sortOrder ?? 0;
  }
  const roleCategoryOptions = [...assignedCategoryNames].map(([key, name]) => ({ key, name: staffingCategories.get(key)?.name ?? name }))
    .sort((first, second) => categoryOrder(first.key) - categoryOrder(second.key) || first.name.localeCompare(second.name));
  const hasUncategorizedRoles = useMemo(() => events.some(event =>
    event.positions?.some(position => position.name && !position.category?.trim())), [events]);
  const columnOptions = [
    ...roleCategoryOptions.map(option => ({ ...option, visibleByDefault: !staffingCategories.get(option.key)?.hiddenByDefault })),
    ...(hasUncategorizedRoles ? [{ key: "", name: translateEventText("Uncategorized"), visibleByDefault: true }] : []),
  ];
  const columnOverrides = new Map(staffingColumnPreferences.overrides?.map(({ key, visible }) => [key, visible]));
  const columnVisible = (key: string) => columnOverrides.get(key) ?? !staffingCategories.get(key)?.hiddenByDefault;
  const hasHiddenStaffingCategories = columnOptions.some(({ key }) => !columnVisible(key));
  const roleCategoryMatches = (position: ServicePosition, category = roleCategoryFilter) => Boolean(position.name) && (category === ""
    || (category === UNCATEGORIZED_ROLE_FILTER ? !staffingCategoryKey(position.category) : staffingCategoryKey(position.category) === category));
  useEffect(() => {
    setRoleCategoryFilter("");
    setExactRole("");
    setShowHiddenStaffingColumns(false);
  }, [departmentId]);
  const allowRosterReview = canManage && (scheduleView === "list" || scheduleView === "month" || scheduleView === "roster");
  const reviewRoster = allowRosterReview && isChurchToolsRosterFilter(staffingFilter);
  const missingPreachingLabel = {
    en: "ChurchTools services without a visible pastor or preacher",
    de: "ChurchTools-Gottesdienste ohne sichtbaren Pastor oder Prediger",
    fr: "Cultes ChurchTools sans pasteur ou prédicateur visible",
    it: "Culti ChurchTools senza pastore o predicatore visibile",
  }[getActiveLanguage()];
  const missingTeamLabels = {
    missingPastor: { en: "ChurchTools services without a visible pastor", de: "ChurchTools-Gottesdienste ohne sichtbaren Pastor", fr: "Cultes ChurchTools sans pasteur visible", it: "Culti ChurchTools senza pastore visibile" },
    missingPreacher: { en: "ChurchTools services without a visible preacher", de: "ChurchTools-Gottesdienste ohne sichtbaren Prediger", fr: "Cultes ChurchTools sans prédicateur visible", it: "Culti ChurchTools senza predicatore visibile" },
    pendingPastor: { en: "ChurchTools pastor awaiting confirmation", de: "ChurchTools-Pastor ohne Zusage mit offener Anfrage", fr: "Pasteur ChurchTools en attente de confirmation", it: "Pastore ChurchTools in attesa di conferma" },
    pendingPreacher: { en: "ChurchTools preacher awaiting confirmation", de: "ChurchTools-Prediger ohne Zusage mit offener Anfrage", fr: "Prédicateur ChurchTools en attente de confirmation", it: "Predicatore ChurchTools in attesa di conferma" },
    pendingAudio: { en: "ChurchTools audio team awaiting confirmation", de: "ChurchTools – Tondienst ohne Zusage mit offener Anfrage", fr: "Équipe son ChurchTools en attente de confirmation", it: "Squadra audio ChurchTools in attesa di conferma" },
    pendingVideo: { en: "ChurchTools video team awaiting confirmation", de: "ChurchTools – Videodienst ohne Zusage mit offener Anfrage", fr: "Équipe vidéo ChurchTools en attente de confirmation", it: "Squadra video ChurchTools in attesa di conferma" },
    pendingMusic: { en: "ChurchTools music team awaiting confirmation", de: "ChurchTools – Musikdienst ohne Zusage mit offener Anfrage", fr: "Équipe musique ChurchTools en attente de confirmation", it: "Squadra musica ChurchTools in attesa di conferma" },
    pendingModeration: { en: "ChurchTools moderation team awaiting confirmation", de: "ChurchTools – Moderation ohne Zusage mit offener Anfrage", fr: "Équipe animation ChurchTools en attente de confirmation", it: "Squadra moderazione ChurchTools in attesa di conferma" },
    coverTeam: { en: "ChurchTools teams with vacant or declined duties", de: "ChurchTools-Teams mit offenen oder abgelehnten Diensten", fr: "Équipes ChurchTools avec postes vacants ou refusés", it: "Squadre ChurchTools con incarichi vacanti o rifiutati" },
    partialTeam: { en: "Partially staffed ChurchTools teams", de: "Teilweise besetzte ChurchTools-Teams", fr: "Équipes ChurchTools partiellement pourvues", it: "Squadre ChurchTools parzialmente coperte" },
    pendingMixed: { en: "ChurchTools teams with confirmed and pending replies", de: "ChurchTools-Teams mit Zusagen und offenen Anfragen", fr: "Équipes ChurchTools avec confirmations et réponses en attente", it: "Squadre ChurchTools con conferme e risposte in sospeso" },
    pendingTeam: { en: "ChurchTools teams awaiting confirmation", de: "ChurchTools-Teams ohne Zusage mit offenen Anfragen", fr: "Équipes ChurchTools en attente de confirmation", it: "Squadre ChurchTools in attesa di conferma" },
    missingAnyTeam: { en: "ChurchTools services missing any team", de: "ChurchTools-Gottesdienste mit fehlenden Teams", fr: "Cultes ChurchTools avec équipes manquantes", it: "Culti ChurchTools con squadre mancanti" },
    missingAudio: { en: "ChurchTools services without visible audio staff", de: "ChurchTools-Gottesdienste ohne sichtbaren Tondienst", fr: "Cultes ChurchTools sans équipe son visible", it: "Culti ChurchTools senza tecnici audio visibili" },
    missingVideo: { en: "ChurchTools services without visible video or projection staff", de: "ChurchTools-Gottesdienste ohne sichtbaren Bild- oder Videodienst", fr: "Cultes ChurchTools sans équipe vidéo ou projection visible", it: "Culti ChurchTools senza tecnici video o proiezione visibili" },
    missingMusic: { en: "ChurchTools services without visible musicians or band", de: "ChurchTools-Gottesdienste ohne sichtbare Musiker oder Band", fr: "Cultes ChurchTools sans musiciens ou groupe visibles", it: "Culti ChurchTools senza musicisti o gruppo visibili" },
    missingModeration: { en: "ChurchTools services without a visible host", de: "ChurchTools-Gottesdienste ohne sichtbare Moderation", fr: "Cultes ChurchTools sans présidence visible", it: "Culti ChurchTools senza conduttore visibile" },
  };
  const emptyRosterLabel = {
    en: "ChurchTools events without roles", de: "ChurchTools-Veranstaltungen ohne Dienste",
    fr: "Événements ChurchTools sans rôle", it: "Eventi ChurchTools senza ruoli",
  }[getActiveLanguage()];
  const teamFilter = canManage && !isChurchToolsRosterFilter(staffingFilter) && staffingFilter !== "all" && staffingFilter !== "mine" && staffingFilter !== "requested" && staffingFilter !== "myConfirmed" && staffingFilter !== "myAssigned" && staffingFilter !== "myDeclined" && staffingFilter !== "claimable" ? staffingFilter : undefined;
  const staffingFilterLabels = {
    ...teamStaffingFilters,
    allFilled: {
      en: "All visible roles filled (includes pending)", de: "Alle sichtbaren Dienste besetzt (inkl. ausstehender Antworten)",
      fr: "Tous les rôles visibles pourvus (réponses en attente incluses)", it: "Tutti i ruoli visibili coperti (incluse risposte in attesa)",
    }[getActiveLanguage()],
    allNamed: {
      en: "All visible roles filled with names", de: "Alle sichtbaren Dienste mit Namen besetzt",
      fr: "Tous les rôles visibles pourvus avec un nom", it: "Tutti i ruoli visibili coperti con un nome",
    }[getActiveLanguage()],
    allConfirmed: {
      en: "All visible roles confirmed", de: "Alle sichtbaren Dienste bestätigt",
      fr: "Tous les rôles visibles confirmés", it: "Tutti i ruoli visibili confermati",
    }[getActiveLanguage()],
    ...staffingIdentityLabels(getActiveLanguage()),
  };
  const showUnfilledRoles = teamFilter === "unfilled";
  const showMyConfirmed = staffingFilter === "myConfirmed";
  const showMyAssigned = staffingFilter === "myAssigned";
  const claimableSlots = useMemo(() => {
    if (staffingFilter !== "claimable") return null;
    return new Set(events.flatMap(event => (event.positions ?? []).filter(position => canClaimServiceDuty(event, position))));
  }, [events, staffingFilter]);
  const showMyDeclined = staffingFilter === "myDeclined";
  const showMyDuties = staffingFilter === "mine" || staffingFilter === "requested" || showMyConfirmed || showMyAssigned || showMyDeclined;
  const showMyRequests = staffingFilter === "requested";
  const personalScope = showMyRequests ? "pending" : showMyConfirmed ? "confirmed" : showMyAssigned ? "assigned" : showMyDeclined ? "declined" : "all";
  const roleView = canManage && (showStatus || scheduleView === "workload") && !reviewRoster;
  const visibleRole = (position: ServicePosition) => roleCategoryMatches(position)
    && (scheduleView === "workload" || showMyDuties || Boolean(claimableSlots) || Boolean(roleCategoryFilter) || showHiddenStaffingColumns || columnVisible(staffingCategoryKey(position.category)));
  const roleOptions = new Map<string, string>();
  if (roleView && eventsDepartmentId === departmentId) {
    for (const event of events) for (const position of event.positions ?? []) {
      if ((claimableSlots && !claimableSlots.has(position)) || !visibleRole(position) || !position.name.trim() || (showMyDuties && !position.canRespond)) continue;
      const name = position.name.trim().normalize("NFC");
      roleOptions.set(name.toLowerCase(), name);
    }
  }
  // Individual keys are lowercase, so these group keys cannot collide with a custom role.
  const allRoleGroups = new Map([
    ["Audio", { matches: serviceRoleFamilies.Audio, label: { en: "All audio roles", de: "Alle Tondienste", fr: "Tous les rôles son", it: "Tutti i ruoli audio" }[getActiveLanguage()] }],
    ["Video", { matches: serviceRoleFamilies.Video, label: { en: "All video and projection roles", de: "Alle Bild- und Videodienste", fr: "Tous les rôles vidéo et projection", it: "Tutti i ruoli video e proiezione" }[getActiveLanguage()] }],
    ["Music", { matches: serviceRoleFamilies.Music, label: { en: "All band and music roles", de: "Alle Band- und Musikdienste", fr: "Tous les rôles musicaux", it: "Tutti i ruoli musicali" }[getActiveLanguage()] }],
    ["Moderation", { matches: serviceRoleFamilies.Moderation, label: { en: "All service hosting roles", de: "Alle Moderationsdienste", fr: "Tous les rôles de présidence", it: "Tutti i ruoli di conduzione" }[getActiveLanguage()] }],
    ["Pastors", { matches: isPastorServiceRole, label: { en: "All pastor roles", de: "Alle Pastorendienste", fr: "Tous les rôles pastoraux", it: "Tutti i ruoli pastorali" }[getActiveLanguage()] }],
    ["Preaching", { matches: isPreachingRole, label: { en: "All preaching roles", de: "Alle Predigtdienste", fr: "Tous les rôles de prédication", it: "Tutti i ruoli di predicazione" }[getActiveLanguage()] }],
  ]);
  const roleGroups = new Map(allRoleGroups);
  for (const [key, group] of roleGroups) {
    if (![...roleOptions.values()].some(group.matches)) roleGroups.delete(key);
  }
  const activeRole = roleOptions.has(exactRole) || roleGroups.has(exactRole) ? exactRole : "";
  const matchesRole = (position: ServicePosition) => visibleRole(position)
    && (!activeRole || (roleGroups.get(activeRole)?.matches(position.name) ?? (position.name.trim().normalize("NFC").toLowerCase() === activeRole)));
  const dutyPositionMatches = (position: ServicePosition) =>
    matchesRole(position)

    && (!teamFilter || teamFilter === "allFilled" || teamFilter === "allConfirmed" || teamFilter === "allNamed" || matchesTeamStaffing(position, teamFilter))
    && (!claimableSlots || claimableSlots.has(position))
    && (!showMyDuties || Boolean(position.canRespond))
    && (!showMyConfirmed || (position.responseStatus ?? position.sourceResponseStatus) === "accepted")
    && (!showMyDeclined || dutyResponse(position) === "declined")
    && (!showMyAssigned || dutyResponse(position) === undefined)
    && (!showMyRequests || dutyResponse(position) === "pending");
  const responsibleContacts = useMemo(() => {
    const responsibleIds = new Set(events.flatMap(responsibleIdsForEvent));
    return contacts.filter((contact) => responsibleIds.has(contact.id) && !contact.archivedAt);
  }, [contacts, events]);
  const presetKey = "smart-church:staffing-filters:" + JSON.stringify([accountId, departmentId]);
  function presetAvailable(row: StaffingPreset) {
    if (isChurchToolsRosterFilter(row.staffing) && !allowRosterReview) return false;
    if (row.responsible && !responsibilityFilters.some(([value]) => value === row.responsible) && !responsibleContacts.some(person => person.id === row.responsible)) return false;
    if (row.category && !columnOptions.some(option => (option.key || UNCATEGORIZED_ROLE_FILTER) === row.category)) return false;
    if (!row.role) return true;
    const own = row.staffing === "mine" || row.staffing === "requested" || row.staffing === "myConfirmed" || row.staffing === "myAssigned" || row.staffing === "myDeclined";
    return events.some(event => event.positions?.some(position =>
      roleCategoryMatches(position, row.category) && (!own || position.canRespond)
      && (row.staffing !== "claimable" || canClaimServiceDuty(event, position))
      && (own || row.staffing === "claimable" || row.category || row.showHidden || columnVisible(staffingCategoryKey(position.category)))
      && (allRoleGroups.get(row.role)?.matches(position.name) ?? (position.name.trim().normalize("NFC").toLowerCase() === row.role))));
  }
  function applyPreset(row: StaffingPreset) {
    setFilter(row.period);
    if (row.period === "range") setCustomRange({ from: row.from, to: row.to });
    setCalendarMonth((row.period === "range" ? row.from || row.to || today : today).slice(0, 7));
    setOnlyWithVacancies(row.onlyWithVacancies === true);
    setStaffingFilter(row.staffing);
    setEventStatus(row.status);
    setExactRole(row.role);
    setRoleCategoryFilter(row.category);
    setResponsibleFilter(row.responsible);
    setShowHiddenStaffingColumns(row.showHidden);
  }
  const preachingLabel = { en: "Preaching", de: "Predigt", fr: "Prédication", it: "Predicazione" }[getActiveLanguage()];
  const preachingNames = (event: ServiceEvent) => eventPreachers(event, staffNames).join(", ");
  const [nextGathering, ...otherGatherings] = useMemo(() => eventsDepartmentId === departmentId
    ? nextServiceGatherings(events, departmentTimeZone, new Date(clockMinute * 60000)) : [],
    [events, departmentTimeZone, clockMinute, departmentId, eventsDepartmentId]);
  function gatheringLeaders(event: ServiceEvent) {
    if (event.cancelledAt || eventsDepartmentId !== departmentId) return null;
    const pastors = event.pastorNames?.join(", ");
    const preaching = preachingNames(event);
    const summary = [pastors && "Pastor · " + pastors, preaching && preachingLabel + " · " + preaching].filter(Boolean).join(" / ");
    return summary ? <small className="event-gathering-leaders" title={summary} data-no-translate>{summary}</small> : null;
  }
  const unavailableLabel = canManage ? {
    en: "Contact unavailable", de: "Kontakt nicht verfügbar", fr: "Contact indisponible", it: "Contatto non disponibile",
  }[getActiveLanguage()] : undefined;
  const responsibleName = (event: ServiceEvent) => responsiblePeople(event, staffNames, unavailableLabel).map(person => person.name).join(", ");
  const responsibleMatches = (event: ServiceEvent) => !canManage || matchesResponsibility(event, responsibleFilter, staffNames);
  useEffect(() => setResponsibleFilter(""), [departmentId]);
  const comparisonAvailable = scheduleView === "list" || scheduleView === "roster" || (canManage && scheduleView === "month");
  const comparingStaffing = comparisonAvailable && staffingComparison.onlyMarked;
  const hasScheduleFilters = Boolean(query || calendarFilter || scheduleIssue || appointmentTags.size || reviewActive || eventStatus ||
    roleCategoryFilter || exactRole || responsibleFilter || staffingFilter !== "all" || staffingComparison.onlyMarked);
  const scheduleUi = {
    en: { personal: "My duties & availability", manage: "Manage events & staffing", filters: "More filters", active: "Filters active", tools: "Staffing tools", details: "Details", edit: "Edit event", remove: "Delete event", staffing: "Staffing", agenda: "Agenda & resources", mine: "My assignments", requested: "My pending requests", myConfirmed: "My confirmed duties", myAssigned: "My duties without a request", myDeclined: "My declined duties", claimable: "Open roles for me", all: "All events", assigned: "assigned" },
    de: { personal: "Meine Dienste & Verfügbarkeit", manage: "Anlässe & Dienste verwalten", filters: "Weitere Filter", active: "Filter aktiv", tools: "Dienstplanung", details: "Details", edit: "Anlass bearbeiten", remove: "Anlass löschen", staffing: "Dienste", agenda: "Ablauf & Ressourcen", mine: "Meine Dienste", requested: "Meine offenen Anfragen", myConfirmed: "Meine bestätigten Dienste", myAssigned: "Meine Dienste ohne Anfrage", myDeclined: "Meine abgelehnten Dienste", claimable: "Offene Dienste für mich", all: "Alle Anlässe", assigned: "besetzt" },
    fr: { personal: "Mes services et disponibilités", manage: "Gérer les événements et les équipes", filters: "Plus de filtres", active: "Filtres actifs", tools: "Planification des équipes", details: "Détails", edit: "Modifier", remove: "Supprimer", staffing: "Équipe", agenda: "Déroulé et ressources", mine: "Mes services", requested: "Mes demandes en attente", myConfirmed: "Mes services confirmés", myAssigned: "Mes services sans demande", myDeclined: "Mes services refusés", claimable: "Services ouverts pour moi", all: "Tous les événements", assigned: "attribués" },
    it: { personal: "I miei servizi e disponibilità", manage: "Gestisci eventi e servizi", filters: "Altri filtri", active: "Filtri attivi", tools: "Pianificazione dei servizi", details: "Dettagli", edit: "Modifica", remove: "Elimina", staffing: "Servizi", agenda: "Programma e risorse", mine: "I miei servizi", requested: "Le mie richieste in sospeso", myConfirmed: "I miei servizi confermati", myAssigned: "I miei servizi senza richiesta", myDeclined: "I miei servizi rifiutati", claimable: "Servizi aperti per me", all: "Tutti gli eventi", assigned: "assegnati" },
  }[getActiveLanguage()];
  function clearScheduleFilters() {
    setQuery("");
    setCalendarFilter("");
    setScheduleIssue("");
    setAppointmentTags(new Set()); setRequireAllTags(false);
    clearReview();
    setEventStatus("");
    setRoleCategoryFilter("");
    setExactRole("");
    setResponsibleFilter("");
    setOnlyWithVacancies(false);
    setStaffingFilter("all");
    setStaffingComparison(current => ({ ...current, onlyMarked: false }));
  }
  const markedStaffingEventIds = [...staffingComparison.marked].sort();
  const markedScheduleEvents = comparisonAvailable && eventsDepartmentId === departmentId && markedStaffingEventIds.length
    ? events.filter(item => staffingComparison.marked.has(item.id))
      .sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.startTime.localeCompare(b.startTime))
    : [];
  const markedMailEvents = canEmailStaff ? markedScheduleEvents.filter(item => !item.cancelledAt) : [];
  const matchingResponsibleEvents = filteredEvents.filter(event => responsibleMatches(event)
    && (!comparingStaffing || staffingComparison.marked.has(event.id)));

  useEffect(() => {
    if (isLoading || loadError || eventsDepartmentId !== departmentId) return;
    const currentIds = new Set(events.map(event => event.id));
    setStaffingComparison(current => {
      const remaining = [...current.marked].filter(id => currentIds.has(id));
      return remaining.length === current.marked.size ? current
        : { marked: new Set(remaining), onlyMarked: remaining.length > 0 && current.onlyMarked };
    });
  }, [events, isLoading, loadError, eventsDepartmentId, departmentId]);

  function toggleStaffingEvent(eventId: string) {
    setStaffingComparison(current => {
      const marked = new Set(current.marked);
      if (marked.has(eventId)) marked.delete(eventId);
      else marked.add(eventId);
      return { marked, onlyMarked: marked.size > 0 && current.onlyMarked };
    });
  }
  const vacancyFilter = canManage && showMyDuties && onlyWithVacancies;
  const dutyRosterEvents = reviewRoster ? matchingResponsibleEvents.filter(event =>
    matchesChurchToolsRoster(event, staffingFilter, staffNames, isPastorServiceRole))
    : teamFilter === "allFilled" || teamFilter === "allConfirmed" || teamFilter === "allNamed"
    ? matchingResponsibleEvents.filter(event => !event.cancelledAt && matchesRosterReadiness((event.positions ?? []).filter(matchesRole), teamFilter, staffNames))
    : activeRole || roleCategoryFilter || teamFilter || showMyDuties || claimableSlots
    ? matchingResponsibleEvents.filter(event =>
        (!(teamFilter || personalScope !== "all" || vacancyFilter) || !event.cancelledAt) &&
        event.positions?.some(dutyPositionMatches) &&
        (!vacancyFilter || event.positions.some(slot => slot.name.trim() && matchesTeamStaffing(slot, "unfilled"))))
    : matchingResponsibleEvents;
  const [absenceRevision, setAbsenceRevision] = useState(0);
  const monthAbsences = useOwnCalendarAbsences(departmentId, scheduleView === "month" && eventsDepartmentId === departmentId,
    absenceRevision, calendarMonth, eventRecords);
  const absenceConflictLabel = ({ en: "Overlaps my absence", de: "Überschneidung mit meiner Abwesenheit",
    fr: "Pendant mon absence", it: "Durante la mia assenza" })[getActiveLanguage()];
  const hasPersonalConflict = (event: ServiceEvent) => !event.cancelledAt && monthAbsences.conflicts.has(event.id)
    && event.positions?.some(position => position.canRespond && (position.responseStatus ?? position.sourceResponseStatus) !== "declined"
      && (!showMyDuties || dutyPositionMatches(position)));
  const monthCandidates = scheduleView === "month" ? dutyRosterEvents.filter(event => event.eventDate.startsWith(calendarMonth)) : [];
  const [conflictChoice, setConflictChoice] = useState("");
  const conflictMode = showMyDuties && scheduleView === "month" ? conflictChoice : "";
  const absenceMatches = monthCandidates.filter(hasPersonalConflict);
  const overlapLabel = ({ en: "Overlaps my other duties", de: "Überschneidung mit meinen anderen Diensten",
    fr: "Chevauchement avec mes autres services", it: "Sovrapposizione con altri miei servizi" })[getActiveLanguage()];
  const personalPairs = useMemo(() => {
    if (scheduleView !== "month" || eventsDepartmentId !== departmentId) return [];
    const selected = new Map<string, Set<string>>();
    const ownEvents = events.filter(event => {
      const slots = visibleDutySlots(event).filter(slot => slot.role && event.positions?.[slot.roleNumber - 1]?.canRespond);
      if (event.eventDate.startsWith(calendarMonth)) for (const slot of slots) {
        const ids = selected.get(slot.contactId) ?? new Set<string>();
        ids.add(event.id);
        selected.set(slot.contactId, ids);
      }
      return slots.length > 0;
    });
    return overlappingDuties(ownEvents, selected);
  }, [events, calendarMonth, scheduleView, eventsDepartmentId, departmentId]);
  const shownIds = new Set((conflictMode === "absence" ? absenceMatches : monthCandidates).map(event => event.id));
  const overlapIds = new Set<string>();
  const monthPairs = personalPairs.filter(({ first, second, contactId }) => {
    const matches = [first, second].map(event => visibleDutySlots(event).filter(slot =>
      slot.contactId === contactId && slot.role && event.positions?.[slot.roleNumber - 1]?.canRespond));
    if (!matches[0].length || !matches[1].length) return false;
    return [first, second].some((event, i) => shownIds.has(event.id) && (!showMyDuties ||
      matches[i].some(slot => dutyPositionMatches(event.positions![slot.roleNumber - 1]))));
  });
  for (const pair of monthPairs) {
    overlapIds.add(pair.first.id);
    overlapIds.add(pair.second.id);
  }
  const conflictingDuties = conflictMode === "duties" ? absenceMatches.filter(event => overlapIds.has(event.id)) : absenceMatches;
  const calendarEvents = conflictMode === "absence" ? absenceMatches
    : conflictMode === "duties" ? monthCandidates.filter(event => overlapIds.has(event.id)) : monthCandidates;
  const calendarEventCount = calendarEvents.length;
  const ownDutyRows = (scheduleView === "list" || scheduleView === "month") && showMyDuties && !isLoading && !loadError && eventsDepartmentId === departmentId
    ? buildOwnDutyRows(scheduleView === "month" ? calendarEvents : dutyRosterEvents, dutyPositionMatches, showMyRequests, eventTimeLabel, personalScope === "all")
    : [];
  const personalPlanEvents = conflictMode ? calendarEvents : vacancyFilter || showMyConfirmed || showMyAssigned || showMyRequests || activeRole || roleCategoryFilter ? dutyRosterEvents : matchingResponsibleEvents;
  const personalSongs = showMyDuties && !showMyDeclined && !isLoading && !loadError && eventsDepartmentId === departmentId && <MarkedServiceSongs noteView={noteView} contacts={contacts} openPerson={onOpenStaffProfile} departmentId={departmentId}
    personal={{ matches: dutyPositionMatches, pending: showMyRequests, confirmed: showMyConfirmed, assigned: showMyAssigned }}
    events={personalPlanEvents.filter(event => !event.cancelledAt && (scheduleView !== "month" || event.eventDate.startsWith(calendarMonth)))}
    localFiles={Boolean(worshipFileAccess)} importedFiles={canViewChurchToolsArrangementFiles}
    catalog={searchSongs} openEvent={openScheduleEvent} openCue={openSongCue}
    eventLabel={event => [formatEventDate(event.eventDate), eventTimeLabel(event), event.title].join(" · ")}
    openSong={(eventId, songId, arrangementId, trigger) => openServiceSong(eventId, songId, arrangementId, false, trigger)} />;
  const reviewLabel = reviewRoster ? staffingFilter === "emptyChurchTools" ? emptyRosterLabel
    : staffingFilter === "missingPreaching" ? missingPreachingLabel : missingTeamLabels[staffingFilter][getActiveLanguage()] : "";
  const staffingMatrix = canManage && scheduleView === "roster" && eventsDepartmentId === departmentId
    ? buildStaffingMatrix(dutyRosterEvents, contacts, dutyPositionMatches, formatEventDate, eventTimeLabel, staffingCategories, unavailableLabel, reviewLabel) : null;
  const [matrixDates, setMatrixDates] = useState<string[] | null>(null);
  const matrixDateIds = staffingMatrix && matrixDates !== null ? new Set(matrixDates) : null;
  const visibleRosterIds = comparisonAvailable && !isLoading && !loadError && eventsDepartmentId === departmentId
    ? (staffingMatrix ? staffingMatrix.rows.map(row => row.event.id).filter(id => !matrixDateIds || matrixDateIds.has(id)) : (scheduleView === "month" ? calendarEvents : dutyRosterEvents).map(event => event.id)) : [];
  const visibleMarked = visibleRosterIds.filter(id => staffingComparison.marked.has(id)).length;
  const workloadSelection = canManage && scheduleView === "workload" && eventsDepartmentId === departmentId && staffingComparison.marked.size > 0
    ? matchingResponsibleEvents.filter(event => !event.cancelledAt && staffingComparison.marked.has(event.id)) : [];
  const useWorkloadSelection = markedWorkload && staffingComparison.marked.size > 0;
  const selectedWorkloadLabel = {
    en: "Workload for marked events", de: "Auslastung für markierte Anlässe",
    fr: "Charge des événements sélectionnés", it: "Carico degli eventi selezionati",
  }[getActiveLanguage()];
  const visibleEventIds = new Set(visibleRosterIds);
  const outsideEvents = markedScheduleEvents.filter(event => !visibleEventIds.has(event.id));
  const replaceMarks = {
    en: "Mark only visible events", de: "Nur sichtbare Anlässe markieren",
    fr: "Sélectionner uniquement les événements visibles", it: "Seleziona solo gli eventi visibili"
  }[getActiveLanguage()];
  const unmarkOutside = {
    en: "Unmark events outside this view", de: "Markierungen ausserhalb dieser Ansicht aufheben",
    fr: "Désélectionner les événements hors de cette vue", it: "Deseleziona gli eventi fuori da questa vista",
  }[getActiveLanguage()];
  const [markVisible, unmarkVisible, outsideLabel] = {
    en: ["Mark visible events", "Unmark visible events", "Marked outside this view"],
    de: ["Sichtbare Anlässe markieren", "Sichtbare Markierungen aufheben", "Ausserhalb dieser Ansicht markiert"],
    fr: ["Sélectionner les événements visibles", "Désélectionner les événements visibles", "Sélectionnés hors de cette vue"],
    it: ["Seleziona gli eventi visibili", "Deseleziona gli eventi visibili", "Selezionati fuori da questa vista"],
  }[getActiveLanguage()];
  function changeVisibleMarks(select: boolean, ids = visibleRosterIds) {
    setStaffingComparison(current => {
      const marked = new Set(current.marked);
      for (const id of ids) {
        if (select) marked.add(id);
        else marked.delete(id);
      }
      return { marked, onlyMarked: select && current.onlyMarked };
    });
  }
  const attendanceLocations = useMemo(() => scheduleView === "attendance" && eventsDepartmentId === departmentId
    ? [...new Set(events.map(event => event.location?.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)) : [],
    [scheduleView, events, eventsDepartmentId, departmentId]);
  const markedAttendanceLabel = {
    en: "Attendance for marked events", de: "Anwesenheit bei markierten Anlässen",
    fr: "Présences aux événements sélectionnés", it: "Presenze agli eventi selezionati",
  }[getActiveLanguage()];
  const useAttendanceSelection = markedAttendance && canManage && staffingComparison.marked.size > 0;
  const attendanceScope = scheduleView === "attendance" && eventsDepartmentId === departmentId
    ? filteredEvents.filter(event => (!useAttendanceSelection || (!event.cancelledAt && staffingComparison.marked.has(event.id)))
      && (!attendanceFilters.kind || event.kind === attendanceFilters.kind)
      && (!attendanceFilters.location || event.location?.trim() === attendanceFilters.location))
    : [];
  const attendanceDatesInvalid = Boolean(attendanceFrom && attendanceTo && attendanceFrom > attendanceTo);
  const attendanceEvents = attendanceDatesInvalid ? [] : filterAttendanceDates(attendanceScope, attendanceFrom, attendanceTo);
  const attendanceCounts = sumAttendance(attendanceEvents);
  const priorFrom = attendanceFrom && previousYearDate(attendanceFrom);
  const priorTo = attendanceTo && previousYearDate(attendanceTo);
  const priorAttendanceEvents = !attendanceDatesInvalid && priorFrom && priorTo ? filterAttendanceDates(attendanceScope, priorFrom, priorTo) : null;
  const priorAttendanceCounts = priorAttendanceEvents?.length ? sumAttendance(priorAttendanceEvents) : null;
  const calendarDays = useMemo(() => {
    const [year, month] = calendarMonth.split("-").map(Number);
    const firstDay = new Date(Date.UTC(year, month - 1, 1));
    const mondayOffset = (firstDay.getUTCDay() + 6) % 7;
    const dayCount = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const cellCount = Math.ceil((mondayOffset + dayCount) / 7) * 7;
    return Array.from({ length: cellCount }, (_, index) => {
      const date = new Date(Date.UTC(year, month - 1, 1 - mondayOffset + index));
      return { date: date.toISOString().slice(0, 10), inMonth: date.getUTCMonth() === month - 1 };
    });
  }, [calendarMonth]);
  const dutyEvent = detailsEvent && dutyLink?.id === detailsEvent.id && eventsDepartmentId === departmentId ? detailsEvent : null;
  const dutyMonth = dutyEvent?.eventDate.slice(0, 7);
  const useCalendarAvailability = scheduleView === "month" && dutyMonth === calendarMonth;
  const linkedAbsences = useOwnCalendarAbsences(departmentId, Boolean(dutyMonth && !useCalendarAvailability),
    absenceRevision, dutyMonth ?? "", eventRecords);
  const availability = useCalendarAvailability ? monthAbsences : linkedAbsences;
  const dutyPerson = dutyEvent?.positions?.find(slot => slot.canRespond && slot.responseStatus === "pending")?.contactId;
  const overlaps = dutyEvent && dutyPerson ? conflictingVolunteerSlots(dutyEvent, events, dutyPerson)
    .filter(({ event, slot }) => event.positions?.[slot.roleNumber - 1]?.canRespond) : [];
  const dutyWarnings = dutyEvent && <>
    {availability.loading && <p role="status">{translateEventText("Checking volunteer availability…")}</p>}
    {availability.failed && <p role="status">{translate("events.ownAbsencesUnavailable")}</p>}
    {availability.conflicts.has(dutyEvent.id) && <p role="status" className="user-access-feedback">{absenceConflictLabel}</p>}
    {overlaps.length > 0 && <div role="status" className="user-access-feedback">
      <strong>{({ en: "Overlaps my other duties", de: "Überschneidung mit meinen anderen Diensten",
        fr: "Chevauchement avec mes autres services", it: "Sovrapposizione con altri miei servizi" })[getActiveLanguage()]}</strong>
      {overlaps.map(({ event, slot }) => <div key={event.id + ":" + slot.roleNumber} data-no-translate>
        {formatEventDate(event.eventDate)} · {eventTimeLabel(event)} · {[event.title, event.location, event.room, slot.role + " #" + slot.roleNumber, dutyOverlapTime(dutyEvent, event)].filter(Boolean).join(" · ")}
      </div>)}
    </div>}
  </>;
  function preparePendingDraft(slots: { event: ServiceEvent; index: number }[], response: "pending" | "accepted" | "mixed" = "pending") {
    const dates = [...new Map(slots.map(({ event }) => [event.id, event])).values()];
    if (!dates.length || dates.length > 10) return onNotice(translate("events.markedMailLimit"));
    const key = (position: ServicePosition, item: ServiceEvent, index: number) =>
      JSON.stringify([item.id, index, position.contactId, position.name, position.staffingRoleId, position.category?.trim(),
        dutyResponse(position) ?? "assigned"]);
    const selected = new Set(slots.map(({ event, index }) => key(event.positions![index], event, index)));
    setRosterMail({ department: departmentId, ids: dates.map(item => item.id), dutyScope: response,
      matches: (position, item, index) => selected.has(key(position, item, index))
        && (response === "mixed" || (dutyResponse(position) ?? "assigned") === response) });
    setDetailsEvent(dates[0]);
  }
  function openListCue(event: ServiceEvent, index: number, trigger: HTMLButtonElement) {
    const item = event.timePlan?.[index];
    if (!item || item.songRestricted || item.isSectionHeading || event.cancelledAt) return;
    listCueTrigger.current = trigger;
    usageCue.current = { eventId: event.id, index, assignment: event };
    setDutyLink(null);
    setDetailsEvent(event);
  }
  function openSongCue(event: ServiceEvent, index: number, songId: string) {
    usageCue.current = { eventId: event.id, index, songId };
    setDutyLink(null);
    setDetailsEvent(event);
  }
  function openScheduleEvent(event: ServiceEvent) {
    const pending = (showMyDuties || hasPersonalConflict(event) || overlapIds.has(event.id)) && !event.cancelledAt && !event.importedFrom && event.positions?.some(position =>
      position.canRespond && (!showMyDuties || dutyPositionMatches(position)) && !position.churchToolsManaged && position.responseStatus === "pending");
    setDutyLink(pending ? { id: event.id } : null);
    setDetailsEvent(event);
  }
  const filteredCheckInContacts = contacts.filter((person) => `${person.firstName} ${person.lastName}`.toLocaleLowerCase().includes(checkInQuery.trim().toLocaleLowerCase()));

  function moveCalendarMonth(amount: number) {
    const [year, month] = calendarMonth.split("-").map(Number);
    setCalendarMonth(new Date(Date.UTC(year, month - 1 + amount, 1)).toISOString().slice(0, 7));
  }

  const factDefinitions = useEventFactDefinitions(departmentId, isModalOpen);

  function closeEventEditor() {
    if (isSaving || (descriptionChanged && !window.confirm(translate("events.discardDescriptionChanges")))) return;
    setIsModalOpen(false);
  }

  function openCreateModal() {
    setFactSelection({});
    setEventSaveError("");
    setDraftEventDate(departmentDateString(departmentTimeZone));
    setDraftLocation(departmentLocation);
    setDraftClock({ startTime: "10:00", endTime: "" });
    setDescriptionDraft({ value: "", formatted: false });
    setEditingEvent(null);
    setSeriesAtOpen([]);
    setSelectedPlanTemplateId("");
    setIsAllDay(false);
    setRecurrenceInterval(""); setSeriesEditScope("single");
    setRoom(""); setAssetIds([]); setLocalResponsibleContactIds([]); setInitialLocalResponsibleContactIds([]); setDelegateStaffingByDefault(false); setPositions([{ name: "Tech" }, { name: "Band" }, { name: "Preacher" }, { name: "Moderation" }]); setTimePlanRaw([]);
    setIsModalOpen(true);
  }

  function openEditModal(event: ServiceEvent, draftPositions?: ServicePosition[]) {
    setFactSelection({ factDefinitionIds: event.factDefinitionIds, builtInFactKeys: event.builtInFactKeys });
    setSeriesAtOpen(event.seriesId
      ? [event, ...events.filter(item => item.id !== event.id && item.seriesId === event.seriesId)] : []);
    setEventSaveError("");
    setEditingEvent(event);
    setDraftEventDate(event.eventDate);
    setDraftLocation(event.location ?? departmentLocation);
    setDraftClock({ startTime: event.startTime ?? "10:00", endTime: event.endTime ?? "" });
    setDescriptionDraft({ value: event.descriptionMarkdown ?? event.description ?? "", formatted: event.descriptionMarkdown != null });
    setSelectedPlanTemplateId("");
    setIsAllDay(Boolean(event.isAllDay));
    setRecurrenceInterval(""); setSeriesEditScope("single");
    const savedResponsibles = localResponsibleIdsForEdit(event);
    setRoom(event.room ?? ""); setAssetIds(event.assetIds ?? []); setLocalResponsibleContactIds(savedResponsibles); setInitialLocalResponsibleContactIds(savedResponsibles); setDelegateStaffingByDefault(event.delegateStaffing ?? false); setPositions(draftPositions ?? event.positions ?? []); setTimePlanRaw(event.timePlan ?? []);
    setIsModalOpen(true);
  }

  const availablePlanTemplates = servicePlanTemplates.filter(template => !template.calendarId
    || Boolean(editingEvent && calendarIndex?.eventsByCalendar.get(template.calendarId)?.has(editingEvent.id)));

  function applyServicePlanTemplate(templateId: string, form: HTMLFormElement | null, choices?: TemplateChoices) {
    const template = availablePlanTemplates.find((item) => item.id === templateId);
    if (!template) { setSelectedPlanTemplateId(""); return; }
    if (!choices || editingEvent?.agendaStatus?.locked) return;
    const nextPositions = choices.usePositions
      ? templateRoster(positions, template.positions, Boolean(editingEvent || timePlan.length || choices.keepPositions)) : positions;
    if (nextPositions.length > 40) {
      onNotice({
        en: "This template would exceed 40 positions. Remove unused positions before applying it.",
        de: "Diese Vorlage würde 40 Dienste überschreiten. Entferne zuerst ungenutzte Dienste.",
        fr: "Ce modèle dépasserait 40 postes. Retirez d’abord les postes inutilisés.",
        it: "Questo modello supererebbe 40 ruoli. Rimuovi prima i ruoli inutilizzati.",
      }[getActiveLanguage()]);
      return;
    }
    setSelectedPlanTemplateId(templateId);
    if (!editingEvent && choices.useDefaults) {
      if (form && template.eventDefaults) {
        applyServiceEventDefaults(form, template.eventDefaults, isAllDay);
        if (template.eventDefaults.location) setDraftLocation(template.eventDefaults.location);
        if (!isAllDay) setDraftClock(current => ({
          startTime: template.eventDefaults?.startTime || current.startTime,
          endTime: template.eventDefaults?.endTime || current.endTime,
        }));
      }
      if (template.eventDefaults?.descriptionMarkdown || template.eventDefaults?.description) {
        setDescriptionDraft({ value: template.eventDefaults.descriptionMarkdown ?? template.eventDefaults.description ?? "",
          formatted: template.eventDefaults.descriptionMarkdown != null });
      }
      const settings = templateDraftSettings({ ...factSelection, localResponsibleContactIds,
        delegateStaffing: delegateStaffingByDefault }, template.eventDefaults, contacts);
      setFactSelection({ factDefinitionIds: settings.factDefinitionIds, builtInFactKeys: settings.builtInFactKeys });
      setLocalResponsibleContactIds(settings.localResponsibleContactIds);
      setDelegateStaffingByDefault(settings.delegateStaffing);
    }
    if (choices.usePlan && template.items.length) setTimePlanRaw((choices.mappedPlan ?? template.items).map(({ agendaItemId: _itemId, sourceOffsetMinutes: _sourceOffsetMinutes,
      songRestricted: _songRestricted, ...item }) => (
        item.durationMinutes === 0 && !item.songId ? { ...item, durationMinutes: undefined } : item
      )));
    setPositions(nextPositions);
  }

  function eventVolunteerOptions(position: ServicePosition) {
    const restrictedRoles = restrictedStaffingRoleIds([position], staffingRoleCatalog.roles);
    const eligible = contacts.filter((person) => !person.archivedAt
      && hasQualifications(person.id, position.qualificationIds ?? [], volunteerQualifications, draftEventDate)
      && draftRoleCandidates.allowed(person.id, restrictedRoles));
    const currentId = position.contactId;
    const current = currentId ? contacts.find((person) => person.id === currentId) : undefined;
    const unavailableContact = currentId && !eligible.some((person) => person.id === currentId) ? {
      id: currentId,
      name: current ? volunteerLabels.get(current.id) ?? current.firstName + " " + current.lastName : position.assigneeName ?? translateEventText("Current volunteer"),
      reason: restrictedRoles.length && !draftRoleCandidates.allowed(currentId, restrictedRoles)
        ? translate("events.strictGroupsExisting")
        : current && !current.archivedAt ? "Missing or expired qualification" : "Unavailable",
    } : undefined;
    return <ServiceVolunteerOptions labels={volunteerLabels} contacts={eligible} positions={[position]} roles={staffingRoleCatalog.roles} groups={staffingGroups}
      unavailableContact={unavailableContact} t={translateEventText} />;
  }

  function updateEventPosition(index: number, name: string, catalogRole?: ServiceStaffingRole | null) {
    const next = positions.map((item, itemIndex) => itemIndex === index ? { ...item, name, ...(catalogRole !== undefined ? { staffingRoleId: catalogRole?.id, onlyAssignFromGroups: catalogRole?.onlyAssignFromGroups } : {}), ...(catalogRole ? { category: catalogRole.category } : {}) } : item);
    setPositions(next);
    setTimePlan(current => updateServicePlanRoleReference(current, next, positions[index]?.name, name));
  }

  function removeEventPosition(index: number) {
    const next = positions.filter((_, itemIndex) => itemIndex !== index);
    setPositions(next);
    setTimePlan(current => updateServicePlanRoleReference(current, next, positions[index]?.name));
  }

  function setEventStaffingCount(role: ServiceStaffingRole, count: number) {
    const next = updateStaffingSlotCount(positions, role, count);
    if (next === positions) return;
    setPositions(next);
    setTimePlan(current => positions.filter(position => position.staffingRoleId === role.id)
      .reduce((plan, position) => updateServicePlanRoleReference(plan, next, position.name), current));
  }

  function refreshWorshipLibrary() {
    libraryRequest.current?.abort();
    const controller = new AbortController();
    libraryRequest.current = controller;
    const headers = { "x-department-id": departmentId };
    async function loadList<T>(path: string, update: (items: T[]) => void) {
      try {
        const response = await fetch(path, { headers, signal: controller.signal });
        if (!response.ok) return;
        const data = await response.json();
        if (!controller.signal.aborted && Array.isArray(data)) update(data);
      } catch { /* Keep the last successfully loaded list for this department. */ }
    }
    void loadList<ServicePlanTemplate>("/api/service-plan-templates", setServicePlanTemplates);
    void refreshSongCatalog();
  }

  async function refreshSongCatalog() {
    catalogRequest.current?.abort();
    const controller = new AbortController();
    catalogRequest.current = controller;
    setCatalogStatus("loading");
    try {
      const response = await fetch("/api/worship/songs", {
        headers: { "x-department-id": departmentId }, signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (response.status === 401 || response.status === 403) {
        setWorshipSongs([]);
        setWorshipSongsDepartment("");
        setCatalogStatus("denied");
        return;
      }
      if (!response.ok) throw new Error();
      const songs = await response.json();
      if (controller.signal.aborted) return;
      if (!Array.isArray(songs)) throw new Error();
      if (document.activeElement !== catalogRetry.current) catalogRetry.current = null;
      setWorshipSongs(songs);
      setWorshipSongsDepartment(departmentId);
      setCatalogStatus("ready");
    } catch {
      if (!controller.signal.aborted) setCatalogStatus("failed");
    }
  }

  async function saveEvent(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    const form = formEvent.currentTarget;
    const saved = [...(editingEvent?.positions ?? [])];
    const invalidNewAssignment = positions.some(position => {
      const required = restrictedStaffingRoleIds([position], staffingRoleCatalog.roles);
      const guest = position.guestAssigneeName?.trim();
      if (!position.name.trim() || !required.length || (!position.contactId && !guest)) return false;
      const oldIndex = saved.findIndex(previous => previous.staffingRoleId === position.staffingRoleId
        && previous.contactId === position.contactId && (previous.guestAssigneeName?.trim() || undefined) === (guest || undefined));
      if (oldIndex >= 0) { saved.splice(oldIndex, 1); return false; }
      return Boolean(guest || (position.contactId && !draftRoleCandidates.allowed(position.contactId, required)));
    });
    if (invalidNewAssignment) { onNotice(translate("events.strictGroupsCheckSelection")); return; }
    const removeArchived = Boolean(archivedRemovals.length && form.querySelector<HTMLInputElement>("[name=removeArchivedResponsibles]")?.checked);
    const responsibleIdsChanged = removeArchived || changingPeople;
    if (responsibleIdsChanged && archivedRemovals.length && !removeArchived) {
      onNotice({ en: "Confirm removal of archived contacts before changing responsible people.", de: "Bitte bestätige das Entfernen archivierter Kontakte vor dem Ändern der Verantwortlichen.", fr: "Confirmez le retrait des contacts archivés avant de modifier les responsables.", it: "Conferma la rimozione dei contatti archiviati prima di modificare i responsabili." }[getActiveLanguage()]);
      return;
    }
    const safeResponsibleIds = [...new Set(localResponsibleContactIds)].slice(0, 20);
    const { delegateStaffing = false, ...formPayload } = eventPayload(form, descriptionDraft);
    const includeDelegation = !editingEvent || Boolean(editingEvent.delegateStaffing) !== delegateStaffing;
    const activeFacts = factDefinitions?.definitions?.filter(definition => !definition.archivedAt);
    const selectedFacts = !editingEvent && activeFacts && factSelection.factDefinitionIds
      ? factSelection.factDefinitionIds.filter(id => activeFacts.some(definition => definition.id === id)) : factSelection.factDefinitionIds;
    const changedFacts = {
      ...(JSON.stringify(selectedFacts ?? null) !== JSON.stringify(editingEvent?.factDefinitionIds ?? null) ? { factDefinitionIds: selectedFacts } : {}),
      ...(JSON.stringify(factSelection.builtInFactKeys ?? null) !== JSON.stringify(editingEvent?.builtInFactKeys ?? null) ? { builtInFactKeys: factSelection.builtInFactKeys } : {}),
    };
    const payload: CreateServiceEvent = { ...formPayload, ...changedFacts, ...(includeDelegation ? { delegateStaffing } : {}), ...(removeArchived ? { confirmedArchivedRemovals: archivedRemovals } : {}), ...(responsibleIdsChanged ? { localResponsibleContactIds: safeResponsibleIds } : {}), room, assetIds, positions: positions.filter((position) => position.name.trim()).map(({ name, category, contactId, guestAssigneeName, qualificationIds, swapAllowed, staffingRoleId }) => ({
      name, staffingRoleId, ...(guestAssigneeName !== undefined ? { guestAssigneeName: guestAssigneeName.trim() || null } : {}), ...(swapAllowed === false ? { swapAllowed: false } : {}), ...(category?.trim() ? { category: category.trim() } : {}), ...(contactId ? { contactId } : {}), ...(qualificationIds?.length ? { qualificationIds } : {}) })),
      ...(!editingEvent?.agendaStatus?.locked ? { timePlan: timePlan.filter((item) => item.title.trim()).map((item) => ({ ...item, section: item.section?.trim() || undefined })) } : {}) };
    setEventSaveError("");
    setIsSaving(true);
    try {
      const options = new FormData(form);
      const agenda = options.has("replaceSeriesAgenda") ? "replace" : "selected";
      const staffing = options.has("replaceSeriesStaffing") ? "replace" : "selected";
      const seriesPath = editingEvent?.seriesId && seriesEditScope !== "single" ? `/series?scope=${seriesEditScope}&staffing=${staffing}&agenda=${agenda}` : "";
      const response = await fetch(editingEvent ? `/api/events/${editingEvent.id}${seriesPath}` : "/api/events", {
        method: editingEvent ? "PUT" : "POST",
        headers: { "content-type": "application/json", "x-department-id": departmentId },
        body: JSON.stringify(seriesPath ? { ...payload, expectedSeries: {
          seriesId: editingEvent?.seriesId,
          dates: seriesPreview.map(({ item: { id, eventDate, startTime, rosterRevision } }) => ({ id, eventDate, startTime, rosterRevision })),
        } } : editingEvent ? { ...payload, expectedRevision: editingEvent.rosterRevision } : payload),
      });
      const result = await response.json() as ServiceEvent | { seriesId: string; events: ServiceEvent[] } | ServiceEvent[] | { error?: string };
      if (response.status === 409 && editingEvent) setScheduleRevision(current => current + 1);
      if (!response.ok) throw new Error(!Array.isArray(result) && "error" in result ? result.error ?? "Could not save this event." : "Could not save this event.");
      if (Array.isArray(result)) {
        const updated = new Map(result.map((item) => [item.id, item]));
        setEvents((current) => current.map((item) => { const next = updated.get(item.id); return next ? preservePositionResponses(next, item, staffingRoleCatalog.roles) : item; }).sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.startTime.localeCompare(b.startTime)));
        setScheduleRevision((current) => current + 1);
        onNotice(`Updated ${result.length} gatherings in the recurring series.`);
      } else if ("events" in result) {
        setEvents((current) => [...current, ...result.events].sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.startTime.localeCompare(b.startTime)));
        onNotice(`Added ${result.events.length} recurring gatherings to the schedule.`);
      } else if ("id" in result) {
        if (editingEvent && events.some((item) => item.sharedAgendaSourceId === editingEvent.id)) {
          setScheduleRevision((current) => current + 1);
        }
        setEvents((current) => editingEvent
          ? current.map((item) => item.id === result.id ? preservePositionResponses(result, item, staffingRoleCatalog.roles) : item)
          : [...current, result].sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.startTime.localeCompare(b.startTime)));
        onNotice(editingEvent ? `${result.title} was updated.` : `${result.title} was added to the schedule.`);
      }
      setIsModalOpen(false);
      setEditingEvent(null);
      setSeriesAtOpen([]);
      form.reset();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not save this event.";
      setEventSaveError(message);
      onNotice(message);
    } finally {
      setIsSaving(false);
    }
  }

  async function updateAgendaStatus(event: ServiceEvent, locked: boolean) {
    const current = Boolean(event.agendaStatus?.locked);
    setAgendaStatusSaving(true);
    try {
      const response = await fetch(`/api/events/${event.id}/agenda-status`, {
        method: "PUT",
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ expectedLocked: current, expectedSourceId: event.sharedAgendaSourceId ?? null, locked }),
      });
      const result = await response.json() as { locked?: boolean; error?: string };
      if (!response.ok || typeof result.locked !== "boolean") {
        throw new Error(result.error ?? "Could not update the service plan status.");
      }
      setEvents((currentEvents) => currentEvents.map((item) => item.id === event.id || item.sharedAgendaSourceId === event.id
        ? { ...item, agendaStatus: { locked: result.locked! } } : item));
      setDetailsEvent((currentEvent) => currentEvent?.id === event.id
        ? { ...currentEvent, agendaStatus: { locked: result.locked! } } : currentEvent);
      await loadEvents();
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "Could not update the service plan status.");
    } finally {
      setAgendaStatusSaving(false);
    }
  }

  async function deleteEvent(event: ServiceEvent, wholeSeries = false) {
    const target = wholeSeries ? "the entire recurring series" : "this gathering";
    if (!window.confirm(translateModuleText(`Delete ${target} for “${event.title}” from the schedule?`, translationsForModule("core-events"), getActiveLanguage()))) return;
    try {
      const response = await fetch(`/api/events/${event.id}${wholeSeries ? "/series" : ""}`, { method: "DELETE", headers: { "x-department-id": departmentId } });
      const result = await response.json() as { error?: string; deleted?: number };
      if (!response.ok) throw new Error(result.error ?? "Could not delete this event.");
      setEvents((current) => current.filter((item) => wholeSeries ? item.seriesId !== event.seriesId : item.id !== event.id).map((item) =>
        item.sharedAgendaSourceId === event.id ? { ...item, sharedAgendaSourceId: undefined } : item));
      onNotice(wholeSeries ? `Removed ${result.deleted ?? 0} gatherings in the recurring series.` : `${event.title} was removed from the schedule.`);
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "Could not delete this event.");
    }
  }

  function openEventCancellation(event: ServiceEvent) {
    setCancellationError("");
    setCancelScope("single");
    setCancelSnapshot(events.filter(item => item.id === event.id || (event.seriesId && item.seriesId === event.seriesId)));
    setCancellationEvent(event);
    setDetailsEvent(null);
    setAttachmentNavigation(null);
  }

  function closeEventCancellation() {
    if (cancellationSaving) return;
    setDetailsEvent(cancelSnapshot.length ? events.find(item => item.id === cancellationEvent?.id) ?? null : null);
    setCancellationEvent(null);
  }

  async function submitEventCancellation(submission: FormEvent<HTMLFormElement>) {
    submission.preventDefault();
    if (!cancellationEvent || cancellationSaving || !cancellationReady) return;
    const fields = new FormData(submission.currentTarget);
    const scope = cancelScope;
    const reason = String(fields.get("reason") ?? "").trim();
    setCancellationError("");
    setCancellationSaving(true);
    try {
      const response = await fetch(`/api/events/${cancellationEvent.id}/cancel`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ reason, scope, reviewedEvents: cancellationDates.map(({ id, rosterRevision, registrationCount, registrationWaitlistCount }) =>
          ({ id, rosterRevision, registrationCount: registrationCount ?? 0, registrationWaitlistCount: registrationWaitlistCount ?? 0 })) }),
      });
      const result = await response.json() as { error?: string; cancelledAt?: string; cancelledEventIds?: string[] };
      if ([403, 404, 409].includes(response.status)) {
        setCancelSnapshot([]);
        setCancellationError(result.error ?? "Could not cancel the selected gatherings.");
        await loadEvents(undefined, true, latest => {
          const anchor = latest.find(item => item.id === cancellationEvent.id);
          if (response.status !== 409 || !anchor || anchor.importedFrom || anchor.cancelledAt || anchor.seriesId !== cancellationEvent.seriesId) {
            setCancellationError({
              en: "This event is no longer available for cancellation. Close this dialog and check the schedule.",
              de: "Dieser Termin kann nicht mehr abgesagt werden. Schließe den Dialog und prüfe den Terminplan.",
              fr: "Cet événement ne peut plus être annulé. Fermez cette fenêtre et consultez le planning.",
              it: "Non è più possibile annullare questo evento. Chiudi la finestra e controlla il calendario.",
            }[getActiveLanguage()]);
            return;
          }
          setCancellationEvent(anchor);
          setCancelSnapshot(latest.filter(item => item.id === anchor.id || (anchor.seriesId && item.seriesId === anchor.seriesId)));
          setCancellationError({
            en: "The schedule changed. Review the updated dates and assignments before confirming again.",
            de: "Der Plan wurde geändert. Prüfe die aktualisierten Termine und Dienste vor der erneuten Bestätigung.",
            fr: "Le planning a changé. Vérifiez les dates et les affectations avant de confirmer à nouveau.",
            it: "Il calendario è cambiato. Verifica le date e gli incarichi prima di confermare di nuovo.",
          }[getActiveLanguage()]);
        });
        return;
      }
      if (!response.ok) throw new Error(result.error ?? "Could not cancel the selected gatherings.");
      const ids = new Set(result.cancelledEventIds ?? [cancellationEvent.id]);
      setEvents((current) => current.map((item) => {
        if (ids.has(item.id)) return { ...item, cancelledAt: result.cancelledAt, cancellationReason: reason, sharedAgendaSourceId: undefined };
        return item.sharedAgendaSourceId && ids.has(item.sharedAgendaSourceId) ? { ...item, sharedAgendaSourceId: undefined } : item;
      }));
      setCancellationEvent(null);
      setScheduleRevision((current) => current + 1);
      onNotice(scope === "single" ? `${cancellationEvent.title} was cancelled.` : `Cancelled ${ids.size} gatherings.`);
    } catch (error) {
      setCancellationError(error instanceof Error ? error.message : "Could not cancel the selected gatherings.");
    } finally { setCancellationSaving(false); }
  }

  async function restoreEvent(event: ServiceEvent) {
    const [question, warning, roomLabel, assetLabel, personLabel] = {
      en: ["Restore this event and reopen registrations and volunteer responses?", "Possible conflicts in the loaded schedule", "Room", "Equipment", "Volunteer"],
      de: ["Anlass wiederherstellen und Anmeldungen und Dienstantworten öffnen?", "Mögliche Konflikte im geladenen Plan", "Raum", "Material", "Mitarbeitende"],
      fr: ["Rétablir cet événement et rouvrir les inscriptions et réponses des bénévoles ?", "Conflits possibles dans le calendrier chargé", "Salle", "Matériel", "Bénévole"],
      it: ["Ripristinare l’evento e riaprire iscrizioni e risposte dei volontari?", "Possibili conflitti nel calendario caricato", "Sala", "Attrezzatura", "Volontario"],
    }[getActiveLanguage()];
    const conflicts = restoreConflicts(event, events).map(item => [
      formatEventDate(item.event.eventDate), eventTimeLabel(item.event), item.event.title,
      item.sameRoom && roomLabel, item.asset && assetLabel, item.volunteer && personLabel,
    ].filter(Boolean).join(" · "));
    if (!window.confirm([question, [formatEventDate(event.eventDate), eventTimeLabel(event), event.title].join(" · "),
      ...(conflicts.length ? ["", warning, ...conflicts] : [])].join("\n"))) return;
    try {
      const response = await fetch(`/api/events/${event.id}/restore`, {
        method: "POST",
        headers: { "x-department-id": departmentId },
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not restore this event.");
      const updated = { ...event, cancelledAt: undefined, cancellationReason: undefined };
      setEvents((current) => current.map((item) => item.id === event.id ? updated : item));
      setDetailsEvent((current) => current?.id === event.id ? updated : current);
      setScheduleRevision(current => current + 1);
      onNotice(`${event.title} was restored.`);
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "Could not restore this event.");
    }
  }

  function claimButton(event: ServiceEvent, position: ServicePosition, index: number) {
    if (!csrfToken || !canClaimServiceDuty(event,position)) return null;
    const key = event.id + ":" + index;
    const busy = claimingPositions.has(key);
    const claimInProgress = busy || [...claimingPositions].some(slot => slot.startsWith(event.id + ":"));
    return <button className="button button-secondary" type="button" disabled={claimInProgress}
      aria-label={translate("events.selfClaimRole").replace("{position}", () => position.name)}
      onClick={() => void claimPosition(event, position, index, key)}>
      {translate(busy ? "events.selfClaimPending" : "events.selfClaimAction")}
    </button>;
  }

  async function claimPosition(event: ServiceEvent, position: ServicePosition, index: number, key: string) {
    if (pendingClaims.current.has(event.id)) return;
    const controller = new AbortController();
    pendingClaims.current.set(event.id, controller);
    setClaimingPositions(current => new Set([...current, key]));
    try {
      const response = await claimServiceDuty(event.id,index,position,departmentId,csrfToken,controller.signal);
      if (controller.signal.aborted) return;
      const result = await response.json().catch(() => null) as { status?: string; error?: string } | null;
      if (controller.signal.aborted) return;
      const accepted = response.status === 201 && result?.status === "accepted";
      const refreshClaim = [403, 404, 409].includes(response.status);
      if (accepted || refreshClaim) {
        const clearClaim = (item: ServiceEvent) => item.id === event.id ? { ...item,
          // An accepted claim makes every other opening in this service ineligible for this user.
          positions: item.positions?.map((current, positionIndex) => current.canClaim && (accepted || (positionIndex === index
            && current.staffingRoleId === position.staffingRoleId && current.name === position.name))
            ? { ...current, canClaim: undefined } : current),
        } : item;
        setEvents(current => current.map(clearClaim));
        setDetailsEvent(current => current ? clearClaim(current) : null);
        await loadEvents(controller.signal);
      }
      if (accepted) {
        if (!controller.signal.aborted) onNotice(translate("events.selfClaimDone"));
      } else {
        if (!controller.signal.aborted) onNotice(result?.error
          ?? translate(response.status === 409 ? "events.selfClaimConflict" : "events.selfClaimFailed"));
      }
    } catch {
      if (!controller.signal.aborted) onNotice(translate("events.selfClaimFailed"));
    } finally {
      if (!controller.signal.aborted) {
        pendingClaims.current.delete(event.id);
        setClaimingPositions(current => {
          const next = new Set(current);
          next.delete(key);
          return next;
        });
      }
    }
  }

  function responseUndoButton(event: ServiceEvent, position: ServicePosition, index: number) {
    return position.canRespond && position.responseUndo && csrfToken && !event.cancelledAt && !event.importedFrom
      ? <UndoDutyResponseButton key={position.responseUndo.id} undo={position.responseUndo}
          onUndo={id => undoPositionResponse(event.id, index, id)} /> : null;
  }

  async function undoPositionResponse(eventId: string, index: number, responseId: string) {
    try {
      const response = await fetch("/api/events/" + encodeURIComponent(eventId) + "/positions/" + index + "/response/undo", {
        method: "POST", headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ responseId }),
      });
      if (response.ok) {
        await loadEvents();
        onNotice(translate("events.undoDutyResponseDone"));
        return;
      }
      if (response.status === 409) {
        await loadEvents();
        onNotice(translate("events.undoDutyResponseExpired"));
      } else onNotice(translate("events.undoDutyResponseFailed"));
    } catch {
      onNotice(translate("events.undoDutyResponseFailed"));
    }
  }

  async function respondToPosition(event: ServiceEvent, positionIndex: number, status: "pending" | "accepted" | "declined",
    expectedPositionName?: string, note?: string) {
    const capturedPosition = event.positions?.[positionIndex];
    const capturedName = expectedPositionName ?? capturedPosition?.name;
    const capturedContactId = capturedPosition?.contactId;
    try {
      const response = await fetch(`/api/events/${event.id}/positions/${positionIndex}/response`, {
        method: "PUT", headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ status, ...(capturedName ? { expectedPositionName: capturedName } : {}),
          ...(note ? { [status === "accepted" ? "confirmationComment" : "declineReason"]: note } : {}) }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) {
        if (result.error === translateFor("en", "events.contactManagerToDecline")) {
          onNotice(translate("events.contactManagerToDecline"));
          void loadEvents();
          return false;
        }
        throw new Error(result.error ?? "Could not update your response.");
      }
      const updatePosition = (current: ServiceEvent | null) => {
        if (current?.id !== event.id) return current;
        const currentPosition = current.positions?.[positionIndex];
        if (!currentPosition || currentPosition.name !== capturedName || currentPosition.contactId !== capturedContactId) return current;
        return { ...current, positions: current.positions?.map((position, index) => index === positionIndex ? { ...position, responseStatus: status, responseUndo: undefined } : position) };
      };
      setEvents((current) => current.map((item) => updatePosition(item) ?? item));
      setDetailsEvent(updatePosition);
      if (status !== "pending") void loadEvents();
      onNotice(status === "pending" ? "Your response was cleared." : status === "accepted" ? "You accepted this service position." : "You declined this service position.");
      return true;
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "Could not update your response.");
      return false;
    }
  }

  async function refreshPositionSwaps() {
    const response = await fetch("/api/event-position-swaps", { headers: { "x-department-id": departmentId } });
    const result = await response.json() as EventPositionSwap[] | { error?: string };
    if (!response.ok || !Array.isArray(result)) throw new Error(!Array.isArray(result) ? result.error ?? "Could not load swap requests." : "Could not load swap requests.");
    setPositionSwaps(result);
  }

  async function requestPositionSwap(event: ServiceEvent, fromPositionIndex: number, targets: SwapTarget[]) {
    const response = await fetch("/api/events/" + event.id + "/position-swaps", {
      method: "POST", headers: { "content-type": "application/json", "x-department-id": departmentId,
        ...(csrfToken ? { "x-csrf-token": csrfToken } : {}) },
      body: JSON.stringify({ fromPositionIndex, targets }),
    });
    const result = await response.json().catch(() => null) as { ids?: unknown; status?: string; error?: string } | null;
    if (!response.ok) {
      if (response.status === 409 || response.status === 404) void loadEvents();
      throw new Error(result?.error ?? translate("events.swapOfferFailed"));
    }
    if (result?.status !== "pending" || !Array.isArray(result.ids) || result.ids.length !== targets.length
      || result.ids.some(id => typeof id !== "string" || !id) || new Set(result.ids).size !== targets.length) {
      throw new Error(translate("events.swapOfferUnconfirmed"));
    }
    try {
      await refreshPositionSwaps();
      onNotice(translate(targets.length === 1 ? "events.swapOfferSentOne" : "events.swapOfferSent")
        .replace("{count}", String(targets.length)));
    } catch {
      onNotice(translate("events.swapOfferSentRefresh"));
    }
  }

  async function respondToPositionSwap(swap: EventPositionSwap, decision: "accepted" | "declined" | "cancelled") {
    if (savingSwapRef.current || swap.status !== "pending") return;
    savingSwapRef.current = true;
    setSavingSwap(true);
    try {
      const response = await fetch(`/api/event-position-swaps/${swap.id}`, {
        method: "PUT", headers: { "content-type": "application/json", "x-department-id": departmentId,
          ...(csrfToken ? { "x-csrf-token": csrfToken } : {}) }, body: JSON.stringify({ decision }),
      });
      const result = await response.json().catch(() => null) as { status?: string; error?: string } | null;
      if (!response.ok || result?.status !== decision) {
        if (response.ok || response.status === 409 || response.status === 404) await loadEvents(undefined, true);
        throw new Error(result?.error ?? "Could not confirm this swap response. Check the schedule before retrying.");
      }
      setPositionSwaps(current => current.map(row => row.id === swap.id
        ? { ...row, status: decision, canRespond: false, canCancel: false } : row));
      if (decision === "accepted") await loadEvents(undefined, true);
      else await refreshPositionSwaps().catch(() => setLoadError("Response saved. Refresh the schedule to see the latest offers."));
      onNotice(decision === "accepted" ? "The assignments were swapped." : decision === "declined" ? "Swap request declined." : "Swap request cancelled.");
    } catch (error) { onNotice(error instanceof Error ? error.message : "Could not update this swap request."); }
    finally {
      savingSwapRef.current = false;
      setSavingSwap(false);
    }
  }

  function openAttendance(event: ServiceEvent, counts: Headcount | null = event.attendanceRecordedAt
    ? { adults: event.attendanceAdults ?? 0, children: event.attendanceChildren ?? 0 } : null) {
    setAttendanceEvent(event);
    setCountConflict(undefined);
    setExpectedAttendance(counts);
    setAttendanceAdults(String(counts?.adults ?? 0));
    setAttendanceChildren(String(counts?.children ?? 0));
  }

  async function saveAttendance(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    if (!attendanceEvent || attendanceSaving || countConflict !== undefined) return;
    setAttendanceSaving(true);
    try {
      const response = await fetch(`/api/events/${attendanceEvent.id}/attendance`, {
        method: "PUT",
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ adults: Number(attendanceAdults), children: Number(attendanceChildren), expected: expectedAttendance }),
      });
      const result = await response.json() as { attendanceAdults?: number; attendanceChildren?: number; attendanceRecordedAt?: string; error?: string; current?: Headcount | null };
      if (response.status === 409 && result.current !== undefined) {
        setCountConflict(result.current);
        return;
      }
      if (!response.ok || result.attendanceAdults === undefined || result.attendanceChildren === undefined || !result.attendanceRecordedAt) throw new Error(result.error ?? "Could not save attendance.");
      setEvents((current) => current.map((item) => item.id === attendanceEvent.id ? { ...item, attendanceAdults: result.attendanceAdults, attendanceChildren: result.attendanceChildren, attendanceRecordedAt: result.attendanceRecordedAt } : item));
      onNotice(`Attendance saved for ${attendanceEvent.title}.`);
      setAttendanceEvent(null);
    } catch (error) { onNotice(error instanceof Error ? error.message : "Could not save attendance."); }
    finally { setAttendanceSaving(false); }
  }

  function downloadAttendanceReport() {
    const rows = [
      [translate("events.date"), translate("events.gathering"), translate("events.type"), translate("events.adults"), translate("events.children"), translate("events.total"), translate("events.recordedAt"), translate("events.locationBuilding")],
      ...attendanceEvents.map((event) => [event.eventDate, event.title, eventKindLabel(event.kind), String(event.attendanceAdults ?? 0), String(event.attendanceChildren ?? 0), String((event.attendanceAdults ?? 0) + (event.attendanceChildren ?? 0)), event.attendanceRecordedAt ? formatUserDate(event.attendanceRecordedAt, true) : "", event.location]),
    ];
    const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = useAttendanceSelection ? "church-attendance-marked.csv" : "church-attendance.csv";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  const eventOnlyStaffing = (event: ServiceEvent) => (reviewRoster && hasEmptyChurchToolsRoster(event)) || !event.positions?.length &&
    (event.pastorNames?.some(name => name.trim()) || Boolean(responsibleName(event)));
  const staffingReportEvents = canManage && !isLoading && !loadError && eventsDepartmentId === departmentId
    ? scheduleView === "month" ? calendarEvents : scheduleView === "list" ? dutyRosterEvents : []
    : [];
  const hasStaffing = (event: ServiceEvent) => eventOnlyStaffing(event) || event.positions?.some(dutyPositionMatches);
  const hasReportRows = staffingReportEvents.some(hasStaffing);
  const markedReportEvents = canManage && !isLoading && !loadError ? markedScheduleEvents.filter(hasStaffing) : [];
  const markedReportLabel = {
    en: "Marked events", de: "Markierte Anlässe", fr: "Événements sélectionnés", it: "Eventi selezionati",
  }[getActiveLanguage()] + " (" + markedReportEvents.length + "/" + markedScheduleEvents.length + ")";
  function reportAssignments(event: ServiceEvent) {
    if (reviewRoster && hasEmptyChurchToolsRoster(event)) return [{ slot: "", category: "", role: ({
      en: "No saved positions", de: "Keine gespeicherten Dienste", fr: "Aucun poste enregistré", it: "Nessun ruolo salvato"
    })[getActiveLanguage()], assignee: "", response: "" }];
    if (eventOnlyStaffing(event)) return [{ slot: "", category: "", role: "", assignee: "", response: "" }];
    return orderStaffingPositions(event.positions ?? []).filter(({ position }) => dutyPositionMatches(position))
      .map(({ position, index }) => {
        const { assignee, status } = staffingAssignment(position, staffNames);
        return { slot: String(index + 1), category: position.category?.trim() ?? "", role: position.name,
          assignee: staffingPlaceholder(assignee) ?? assignee, response: status };
      });
  }

  function downloadStaffingReport(scope: "visible" | "marked" = "visible") {
    const reportEvents = scope === "marked" ? markedReportEvents : staffingReportEvents;
    const rows = [
      ["Date", "Event", "Type", "Start", "Location", "Responsible person", "Role category", "Role", "Assigned person", "Response", "Room", "Event status", "Pastor", "Preaching", ...(reviewRoster ? ["Staffing review"] : []), "Position number", "End date", "End time", "Time zone"],
      ...reportEvents.flatMap((event) => reportAssignments(event).map(({ slot, category, role, assignee, response }) => {
        return [event.eventDate, event.title, eventKindLabel(event.kind), event.isAllDay ? "All day" : event.startTime, event.location, responsibleName(event), category, role, assignee, response, event.room ?? "", event.cancelledAt ? "Cancelled" : "", event.pastorNames?.join(", ") ?? "", preachingNames(event),
          ...(reviewRoster ? [matchesChurchToolsRoster(event, staffingFilter, staffNames, isPastorServiceRole) ? reviewLabel : ""] : []), slot, staffingEndDate(event), event.isAllDay ? "" : event.endTime ?? "", departmentTimeZone];
      })),
    ];
    const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = scope === "marked" ? "event-staffing-marked.csv" : scheduleView === "month" ? "event-staffing-" + calendarMonth + ".csv" : "event-staffing.csv";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  const [copyEventLabel, eventCopied, eventCopyFailed] = {
    en: ["Copy event link", "Event link copied.", "Could not copy the event link."],
    de: ["Terminlink kopieren", "Terminlink kopiert.", "Terminlink konnte nicht kopiert werden."],
    fr: ["Copier le lien de l’événement", "Lien de l’événement copié.", "Impossible de copier le lien de l’événement."],
    it: ["Copia link evento", "Link evento copiato.", "Impossibile copiare il link dell’evento."],
  }[getActiveLanguage()];
  const [copyFilesLabel, filesCopied, filesCopyFailed] = {
    en: ["Copy attachments link", "Attachments link copied. Recipients need access.", "Could not copy the attachments link."],
    de: ["Link zu Anhängen kopieren", "Link kopiert. Empfänger benötigen Zugriff.", "Link zu Anhängen konnte nicht kopiert werden."],
    fr: ["Copier le lien des pièces jointes", "Lien copié. Les destinataires doivent avoir accès.", "Impossible de copier le lien des pièces jointes."],
    it: ["Copia link agli allegati", "Link copiato. I destinatari devono avere accesso.", "Impossibile copiare il link agli allegati."],
  }[getActiveLanguage()];
  async function copyCueLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      onNotice({ en: "Cue link copied.", de: "Link zum Ablaufpunkt kopiert.", fr: "Lien de l’élément copié.", it: "Link alla voce copiato." }[getActiveLanguage()]);
    } catch {
      onNotice({ en: "Could not copy cue link.", de: "Kopieren fehlgeschlagen.", fr: "Échec de la copie.", it: "Copia non riuscita." }[getActiveLanguage()]);
    }
  }
  async function copyPositionLink(event: ServiceEvent, number: number) {
    try {
      await navigator.clipboard.writeText(servicePositionLinkUrl(window.location.href, departmentId, event.id, number, event.rosterRevision, visiblePositionRoleId(event.positions?.[number - 1])));
      onNotice({ en: "Position link copied.", de: "Dienstlink kopiert.", fr: "Lien du poste copié.", it: "Link incarico copiato." }[getActiveLanguage()]);
    } catch {
      onNotice({ en: "Could not copy position link.", de: "Dienstlink konnte nicht kopiert werden.", fr: "Lien du poste non copié.", it: "Link incarico non copiato." }[getActiveLanguage()]);
    }
  }
  async function copyServicePlanLink(eventId: string, destination: "event" | "plan" | "attachments" = "plan") {
    const files = destination === "attachments";
    try {
      await navigator.clipboard.writeText(servicePlanLinkUrl(window.location.href, departmentId, eventId, files));
      onNotice(files ? filesCopied : destination === "event" ? eventCopied : "Service plan link copied.");
    } catch {
      onNotice(files ? filesCopyFailed : destination === "event" ? eventCopyFailed : "Could not copy the service plan link.");
    }
  }

  function runSheetPrintOptions(event: ServiceEvent) {
    const context = [event.agendaTitle ? event.title : "", formatEventDate(event.eventDate), eventTimeLabel(event), departmentTimeZone, event.location, event.room].filter(Boolean).join(" · ");
    return {
      title: event.agendaTitle ?? event.title,
      plan: event.timePlan ?? [],
      eventStartTime: event.isAllDay ? undefined : event.startTime,
      songs: worshipSongsDepartment === departmentId ? worshipSongs : [],
      context,
      cancelled: Boolean(event.cancelledAt),
      responsible: responsibleName(event),
      positions: event.positions,
      assignmentLines: (item: ServicePlanItem) => cueTeamLines(item, event.positions ?? [], contacts),
      responsiblesForItem: (item: ServicePlanItem) => additionalCueContacts(item, event.positions ?? [], contacts).map(person => person.name),
      assigneesForRole: (role: string) => servicePlanRoleAssignees({ title: event.title, position: role }, event.positions ?? [], contacts)
        .map(name => staffingPlaceholder(name) ?? name),
    };
  }

  const markedRunSheets = canManage && !isLoading && !loadError
    ? markedScheduleEvents.filter(event => !event.cancelledAt && event.timePlan?.length) : [];
  const [buildingRunSheets, setBuildingRunSheets] = useState(false);
  async function downloadMarkedRunSheets() {
    if (!markedRunSheets.length || buildingRunSheets) return;
    setBuildingRunSheets(true);
    try {
      await downloadServicePlanPdf(markedRunSheets.map(runSheetPrintOptions),
        "run-sheets-" + markedRunSheets[0].eventDate + "-to-" + markedRunSheets[markedRunSheets.length - 1].eventDate);
    } catch {
      onNotice("Could not download the agenda PDF.");
    } finally {
      setBuildingRunSheets(false);
    }
  }
  function downloadRunSheetCsv(dates: ServiceEvent[]) {
    if (!dates.length || departmentId !== eventsDepartmentId) return;
    const plans = dates.map(event => ({ ...runSheetPrintOptions(event), eventDate: event.eventDate }));
    downloadServiceCsv("run-sheets-" + dates[0].eventDate + ".csv", servicePlanCsvRows(plans));
  }

  function printMarkedRunSheets() {
    if (markedRunSheets.length && !openServicePlanPrint(markedRunSheets.map(runSheetPrintOptions))) {
      onNotice("Allow pop-ups to print the service run sheets.");
    }
  }

  function printRunSheet(event: ServiceEvent) {
    if (event.timePlan?.length && !openServicePlanPrint(runSheetPrintOptions(event))) {
      onNotice("Allow pop-ups to print the service run sheet.");
    }
  }

  async function downloadRunSheetPdf(event: ServiceEvent) {
    if (eventsDepartmentId !== departmentId || !event.timePlan?.length) return;
    try {
      const options = runSheetPrintOptions(event);
      await downloadServicePlanPdf(options, `${event.eventDate} - ${options.title}`);
    } catch {
      onNotice("Could not download the agenda PDF.");
    }
  }

  function printStaffingReport(scope: "visible" | "marked" = "visible") {
    const reportEvents = scope === "marked" ? markedReportEvents : staffingReportEvents;
    const rows = reportEvents.flatMap((event) => reportAssignments(event).map(({ slot, category, role, assignee, response }) => {
      return `<tr><td>${printHtml(formatEventDate(event.eventDate))}</td><td>${printHtml(event.title)}${event.cancelledAt ? " <strong class=\"cancelled\">Cancelled</strong>" : ""}</td><td>${printHtml(eventTimeLabel(event))}${!event.isAllDay && event.endTime && event.endTime < event.startTime ? " (+1)" : ""}</td><td>${printHtml(event.location)}${event.room ? ` · ${printHtml(event.room)}` : ""}</td><td>${printHtml(responsibleName(event))}</td><td>${printHtml(category)}</td><td>${printHtml(role)}</td><td>${printHtml(assignee)}</td><td>${printHtml(response)}</td><td>${printHtml(event.pastorNames?.join(", ") ?? "")}</td><td>${printHtml(preachingNames(event))}</td><td>${slot}</td></tr>`;
    }));
    if (rows.length === 0) return;
    const popup = window.open("", "_blank", "width=1000,height=750");
    if (!popup) {
      onNotice("Allow pop-ups to print the staffing roster.");
      return;
    }
    popup.opener = null;
    popup.document.open();
    popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Event staffing roster</title><style>
      @page{size:auto;margin:14mm}body{font:12px/1.4 Arial,sans-serif;color:#17211a;margin:0}h1{font-size:21px;margin:0 0 4px}p{margin:0 0 16px;color:#526057;font-size:11px}table{width:100%;border-collapse:collapse}thead{display:table-header-group}tr{break-inside:avoid}th,td{padding:7px 6px;border:1px solid #cfd6d0;text-align:left;vertical-align:top}th{background:#edf2ed;font-weight:700}.cancelled{color:#a32626;font-size:10px}.print-actions{margin:0 0 14px}@media print{.print-actions{display:none}}
      </style></head><body><div class="print-actions"><button type="button" onclick="window.print()">Print roster</button></div><h1>Event staffing roster${scope === "marked" ? " · " + printHtml(markedReportLabel) : scheduleView === "month" ? " · " + printHtml(calendarMonth) : ""}</h1><p>${printHtml(roleCategoryFilter ? roleCategoryFilter === UNCATEGORIZED_ROLE_FILTER ? "Uncategorized roles" : staffingCategories.get(roleCategoryFilter)?.name ?? assignedCategoryNames.get(roleCategoryFilter) ?? roleCategoryFilter : "All role categories")}${activeRole ? " · " + printHtml(roleGroups.get(activeRole)?.label ?? roleOptions.get(activeRole)!) : ""}${reviewRoster && scope === "visible" ? " · " + printHtml(reviewLabel) : teamFilter ? " · " + printHtml(staffingFilterLabels[teamFilter]) : showMyRequests ? " · My pending requests" : showMyConfirmed ? " · My confirmed duties" : showMyDuties ? " · My assignments" : ""} · ${printHtml(new Date().toLocaleString())}</p><table><thead><tr><th>Date</th><th>Event</th><th>Time (${printHtml(departmentTimeZone)})</th><th>Location</th><th>Responsible person</th><th>Role category</th><th>Role</th><th>Assigned person</th><th>Response</th><th>Pastor</th><th>Preaching</th><th>Position number</th></tr></thead><tbody>${rows.join("")}</tbody></table><script>window.addEventListener("load",()=>window.print(),{once:true});</script></body></html>`);
    popup.document.close();
  }

  function downloadRegistrationsReport() {
    if (!checkInEvent || registrations.length === 0) return;
    const rows = [
      [translate("events.firstName"), translate("events.lastName"), translate("events.email"), translate("events.status"), translate("events.registeredAt"), translate("events.checkedInAt"), "Family registration ID", "Attendee role"],
      ...groupRegistrations(registrations).flatMap(({ attendees }) => attendees.map((registration) => [registration.firstName, registration.lastName, registration.email, translate(registration.status === "waitlisted" ? "events.waitlisted" : registration.status === "cancelled" ? "events.cancelled" : "events.registered"), formatUserDate(registration.registeredAt, true), registration.checkedInAt ? formatUserDate(registration.checkedInAt, true) : translate("events.notCheckedIn"), registration.partyId ?? "", registrationAttendeeRole(registration)])),
    ];
    const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "event-registrations.csv";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  async function openCheckIns(event: ServiceEvent) {
    setCheckInEvent(event);
    setCheckInQuery("");
    setCheckIns([]);
    setRegistrations([]);
    setCheckInsLoading(true);
    try {
      const headers = { "x-department-id": departmentId };
      const [checkInResponse, registrationsResponse] = await Promise.all([
        fetch(`/api/events/${event.id}/check-ins`, { headers }),
        fetch(`/api/events/${event.id}/registrations`, { headers }),
      ]);
      const [checkInResult, registrationResult] = await Promise.all([checkInResponse.json(), registrationsResponse.json()]) as [ServiceEventCheckIn[] | { error?: string }, ManageableEventRegistration[] | { error?: string }];
      if (!checkInResponse.ok || !Array.isArray(checkInResult)) throw new Error(!Array.isArray(checkInResult) ? checkInResult.error ?? "Could not load check-ins." : "Could not load check-ins.");
      if (!registrationsResponse.ok || !Array.isArray(registrationResult)) throw new Error(!Array.isArray(registrationResult) ? registrationResult.error ?? "Could not load registrations." : "Could not load registrations.");
      setCheckIns(checkInResult);
      setRegistrations(registrationResult);
    } catch (error) {
      setCheckInEvent(null);
      onNotice(error instanceof Error ? error.message : "Could not load check-ins.");
    } finally { setCheckInsLoading(false); }
  }

  async function setRegistrationCheckedIn(registration: ManageableEventRegistration, checkedIn: boolean) {
    if (!checkInEvent) return;
    try {
      const response = await fetch(`/api/events/${checkInEvent.id}/registrations/${registration.id}/check-in`, {
        method: "PUT", headers: { "content-type": "application/json", "x-department-id": departmentId }, body: JSON.stringify({ checkedIn }),
      });
      const result = await response.json() as ManageableEventRegistration | { error?: string };
      if (!response.ok || !("id" in result)) throw new Error("error" in result ? result.error ?? "Could not update registration check-in." : "Could not update registration check-in.");
      setRegistrations((current) => current.map((item) => item.id === result.id ? result : item));
    } catch (error) { onNotice(error instanceof Error ? error.message : "Could not update registration check-in."); }
  }

  async function manageRegistration(registration: ManageableEventRegistration, action: "cancel" | "promote") {
    if (!checkInEvent || registrationActionPending) return;
    if (action === "cancel" && !window.confirm(translate("events.confirmCancelRegistration").replace("{name}", `${registration.firstName} ${registration.lastName}`))) return;
    const eventId = checkInEvent.id;
    setRegistrationActionPending(true);
    try {
      const response = await fetch(`/api/events/${eventId}/registrations/${registration.id}/${action}`, {
        method: "PUT", headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken },
      });
      const result = await response.json() as (ManageableEventRegistration & { promotedIds?: string[]; registeredCount?: number }) | { error?: string };
      if (!response.ok || !("id" in result)) throw new Error("error" in result ? result.error ?? "Could not update registration." : "Could not update registration.");
      const { promotedIds, registeredCount, ...updated } = result;
      const promoted = new Set(promotedIds);
      setRegistrations(current => current.map(item => item.id === updated.id ? updated
        : promoted.has(item.id) && item.status === "waitlisted" ? { ...item, status: "registered" as const } : item));
      const countChange = action === "cancel" ? (registration.status === "registered" ? -1 : 0) : 1;
      const updateCount = (event: ServiceEvent) => event.id === eventId
        ? { ...event, registrationCount: registeredCount ?? Math.max(0, (event.registrationCount ?? 0) + countChange) } : event;
      setEvents(current => current.map(updateCount));
      setCheckInEvent(current => current && updateCount(current));
      onNotice(translate(action === "cancel" ? "events.registrationCancelled" : "events.registrationPromoted"));
    } catch (error) { onNotice(error instanceof Error ? error.message : "Could not update registration."); }
    finally { setRegistrationActionPending(false); }
  }

  async function copyRegistrationLink(event: ServiceEvent) {
    if (!event.registrationToken) return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/register/${event.registrationToken}`);
      onNotice("Registration link copied.");
    } catch { onNotice("Could not copy the registration link. Open the event to copy it from your browser address bar."); }
  }

  async function setPersonCheckedIn(person: Contact, checkedIn: boolean) {
    if (!checkInEvent) return;
    try {
      const existing = checkIns.find((entry) => entry.contactId === person.id);
      const response = await fetch(`/api/events/${checkInEvent.id}/check-ins${checkedIn ? "" : `/${person.id}`}`, {
        method: checkedIn ? "PUT" : "DELETE",
        headers: { ...(checkedIn ? { "content-type": "application/json" } : {}), "x-department-id": departmentId },
        ...(checkedIn ? { body: JSON.stringify({ contactId: person.id, firstTimeVisitor: existing?.firstTimeVisitor ?? false }) } : {}),
      });
      const result = await response.json() as ServiceEventCheckIn | { checkedIn?: false; error?: string };
      if (!response.ok) throw new Error("error" in result ? result.error ?? "Could not update check-in." : "Could not update check-in.");
      setCheckIns((current) => checkedIn
        ? [...current.filter((entry) => entry.contactId !== person.id), result as ServiceEventCheckIn].sort((a, b) => a.checkedInAt.localeCompare(b.checkedInAt))
        : current.filter((entry) => entry.contactId !== person.id));
    } catch (error) { onNotice(error instanceof Error ? error.message : "Could not update check-in."); }
  }

  async function setFirstTimeVisitor(person: Contact, firstTimeVisitor: boolean) {
    if (!checkInEvent) return;
    try {
      const response = await fetch(`/api/events/${checkInEvent.id}/check-ins`, { method: "PUT", headers: { "content-type": "application/json", "x-department-id": departmentId }, body: JSON.stringify({ contactId: person.id, firstTimeVisitor }) });
      const result = await response.json() as ServiceEventCheckIn | { error?: string };
      if (!response.ok || !("contactId" in result)) throw new Error("error" in result ? result.error ?? "Could not update visitor status." : "Could not update visitor status.");
      setCheckIns((current) => current.map((entry) => entry.contactId === person.id ? result : entry));
    } catch (error) { onNotice(error instanceof Error ? error.message : "Could not update visitor status."); }
  }

  async function setFollowUpStatus(person: Contact, followUpStatus: ServiceEventCheckIn["followUpStatus"]) {
    if (!checkInEvent) return;
    const checkIn = checkIns.find((entry) => entry.contactId === person.id);
    if (!checkIn) return;
    try {
      const response = await fetch(`/api/events/${checkInEvent.id}/check-ins`, { method: "PUT", headers: { "content-type": "application/json", "x-department-id": departmentId }, body: JSON.stringify({ contactId: person.id, firstTimeVisitor: checkIn.firstTimeVisitor, followUpStatus }) });
      const result = await response.json() as ServiceEventCheckIn | { error?: string };
      if (!response.ok || !("contactId" in result)) throw new Error("error" in result ? result.error ?? "Could not update follow-up." : "Could not update follow-up.");
      setCheckIns((current) => current.map((entry) => entry.contactId === person.id ? result : entry));
    } catch (error) { onNotice(error instanceof Error ? error.message : "Could not update follow-up."); }
  }

  async function openVisitorFollowUps() {
    setFollowUpQueueOpen(true);
    setFollowUps([]);
    setFollowUpsLoading(true);
    try {
      const response = await fetch("/api/visitor-follow-ups", { headers: { "x-department-id": departmentId } });
      const result = await response.json() as VisitorFollowUp[] | { error?: string };
      if (!response.ok || !Array.isArray(result)) throw new Error(!Array.isArray(result) ? result.error ?? "Could not load visitor follow-ups." : "Could not load visitor follow-ups.");
      setFollowUps(result);
    } catch (error) {
      setFollowUpQueueOpen(false);
      onNotice(error instanceof Error ? error.message : "Could not load visitor follow-ups.");
    } finally { setFollowUpsLoading(false); }
  }

  async function saveVisitorFollowUp(event: FormEvent<HTMLFormElement>, followUp: VisitorFollowUp) {
    event.preventDefault();
    setFollowUpSavingId(`${followUp.eventId}:${followUp.contactId}`);
    try {
      const response = await fetch(`/api/events/${followUp.eventId}/check-ins/${followUp.contactId}/follow-up`, {
        method: "PUT",
        headers: { "content-type": "application/json", "x-department-id": departmentId },
        body: JSON.stringify({ status: followUp.status, assignedContactId: followUp.assignedContactId || null, dueDate: followUp.dueDate || null, note: followUp.note }),
      });
      const result = await response.json() as { saved?: boolean; error?: string };
      if (!response.ok || !result.saved) throw new Error(result.error ?? "Could not save visitor follow-up.");
      onNotice(translate("events.followUpSavedFor").replace("{name}", `${followUp.firstName} ${followUp.lastName}`));
    } catch (error) { onNotice(error instanceof Error ? error.message : "Could not save visitor follow-up."); }
    finally { setFollowUpSavingId(""); }
  }

  return (
    <ModuleTranslationHost translations={eventTranslations} language={getActiveLanguage()}>
    <>
      <div className={`demo-notice ${loadError ? "demo-notice-error" : ""}`}>
        <span className="demo-dot" />
        {loadError ? translate("events.unavailable").replace("{error}", loadError) : translate("events.localNotice").replace("{location}", departmentLocation)}
        {loadError && <button className="event-retry" type="button" onClick={() => void loadEvents()}>{translate("events.tryAgain")}</button>}
      </div>

      <section className="page-heading">
        <div>
          <h1>{translate("events.title")}</h1>
          <p className="page-subtitle">{translate("events.subtitle")}</p>
        </div>
        <div className="event-heading-actions"><button className="button button-secondary" type="button" onClick={() => setIsWorshipLibraryOpen(true)}><Music2 size={16} /> {translate("events.worshipLibrary")}</button>{canManage && <button className="button button-primary" type="button" onClick={openCreateModal}><Plus size={18} /> {translate("events.addEvent")}</button>}</div>
      </section>
      {!qualificationManagerOpen && qualificationAlert}
      <section className="stat-grid event-stat-grid" aria-label={translate("events.summaryLabel")}>
        <article className="stat-card"><div className="stat-icon stat-icon-green"><CalendarDays size={19} /></div><div className="stat-content"><span>{translate("events.upcoming")}</span><strong>{upcomingEvents.length}</strong><small>{translate("events.fromToday")}</small></div></article>
        <article className="stat-card"><div className="stat-icon stat-icon-blue"><Clock3 size={19} /></div><div className="stat-content"><span>{translate("events.thisMonth")}</span><strong>{thisMonthCount}</strong><small>{translate("events.stillToCome")}</small></div></article>
        <article className="stat-card event-next-card"><div className="stat-icon stat-icon-amber"><MapPin size={19} /></div><div className="stat-content"><span>{translate("events.nextGathering")}</span>{nextGathering
          ? <button className="event-next-title event-next-open" type="button" onClick={() => setDetailsEvent(nextGathering)}>{nextGathering.title}</button>
          : <strong className="event-next-title">{translate("events.nothingPlanned")}</strong>}
          <small>{nextGathering ? `${formatEventDate(nextGathering.eventDate)} · ${eventTimeLabel(nextGathering)}` : translate("events.addFirst")}</small>
          {nextGathering && gatheringLeaders(nextGathering)}
          {otherGatherings.length > 0 && <details className="event-next-others" key={nextGathering?.id}>
            <summary>{({ en: "More gatherings", de: "Weitere Veranstaltungen", fr: "Autres événements", it: "Altri eventi" })[getActiveLanguage()]} ({otherGatherings.length})</summary>
            {otherGatherings.map(item => <button key={item.id} type="button" className="event-next-open" onClick={() => setDetailsEvent(item)}>
              <small>{formatEventDate(item.eventDate)} · {eventTimeLabel(item)}</small>
              <b data-no-translate>{item.title}</b>
              {gatheringLeaders(item)}
            </button>)}
          </details>}
        </div></article>
      </section>

      <div className="event-workspace-tools">
        <details className="event-tool-panel">
          <summary><UserCheck size={18} /><span>{scheduleUi.personal}</span><ChevronDown size={16} /></summary>
          <div className="event-tool-content">
            {eventsDepartmentId === departmentId && <button className="button button-secondary" type="button" onClick={() => setDutyPreferencesOpen(true)}>{translateEventText("My duty preferences")}</button>}
            <VolunteerAvailability key={departmentId} departmentId={departmentId} csrfToken={csrfToken}
              onChanged={() => setAbsenceRevision((current) => current + 1)}
              t={(message) => translateModuleText(message, eventTranslations, getActiveLanguage())} />
            <DutyCalendarSubscription key={departmentId} departmentId={departmentId} csrfToken={csrfToken} t={translateEventText} />
            <EventStaffingSubscriptions key={staffingRoleWatches.key} watch={staffingRoleWatches} />
            <OpenDutyDigestSettings key={departmentId} departmentId={departmentId} csrfToken={csrfToken}
              canManage={canManage} groups={groupDirectory} t={translateEventText} />
          </div>
        </details>
        {(canManage || canConfigureDutyReminders || onOpenAbsenceConflicts) && <details className="event-tool-panel">
          <summary><Settings2 size={18} /><span>{scheduleUi.manage}</span><ChevronDown size={16} /></summary>
          <div className="event-tool-content">
            {canManage && <div className="event-tool-buttons">
              <button className="button button-secondary" type="button" onClick={() => void openVisitorFollowUps()}><ClipboardList size={17} /> {translate("events.visitorFollowups")}</button>
              <button className="button button-secondary" type="button" onClick={() => setQualificationManagerOpen(true)}><Users size={16} /> Volunteer qualifications</button>
              <button className="button button-secondary" type="button" onClick={() => setStaffingRoleCatalogOpen(true)}>Staffing roles</button>
              <button className="button button-secondary" type="button" onClick={() => setStaffingCategorySettingsOpen(true)}>{translateEventText("Staffing categories")}</button>
            </div>}
            {onOpenAbsenceConflicts && <button className="button button-secondary" type="button" onClick={() => onOpenAbsenceConflicts()}>Absence conflicts</button>}
            {canConfigureDutyReminders && <>
              <DutyEmailSettings key={departmentId + ":pending"} departmentId={departmentId} csrfToken={csrfToken} t={translateEventText} kind="unanswered" />
              <DutyEmailSettings key={departmentId + ":confirmed"} departmentId={departmentId} csrfToken={csrfToken} t={translateEventText} kind="confirmed" />
              <DutyEmailSettings key={departmentId + ":decline"} departmentId={departmentId} csrfToken={csrfToken} t={translateEventText} kind="decline" />
            </>}
          </div>
        </details>}
      </div>

      <section className="directory-card event-schedule-card">
        <div className="directory-heading"><div><h2>{translate("events.schedule")}</h2><p>{translate("events.scheduleDescription")}</p></div></div>
        <div className="directory-toolbar event-toolbar">
          <div className="event-toolbar-navigation">
            <div className="schedule-view-toggle" role="group" aria-label={translate("events.scheduleView")}>
              <button className={scheduleView === "list" ? "is-active" : ""} type="button" aria-pressed={scheduleView === "list"} onClick={() => setScheduleView("list")}>{translate("events.listView")}</button>
              <button className={scheduleView === "month" ? "is-active" : ""} type="button" aria-pressed={scheduleView === "month"} onClick={() => setScheduleView("month")}>{translate("events.monthView")}</button>
              <button className={scheduleView === "attendance" ? "is-active" : ""} type="button" aria-pressed={scheduleView === "attendance"} onClick={() => setScheduleView("attendance")}>{translate("events.attendanceReport")}</button>
              {canManage && <button className={scheduleView === "roster" ? "is-active" : ""} type="button" aria-pressed={scheduleView === "roster"} onClick={() => setScheduleView("roster")}>Roster matrix</button>}
              {canManage && <button className={scheduleView === "workload" ? "is-active" : ""} type="button" aria-pressed={scheduleView === "workload"} onClick={() => setScheduleView("workload")}>Workload</button>}
            </div>
            {canManage && scheduleView === "workload" && eventsDepartmentId === departmentId && !isLoading && !loadError && staffingComparison.marked.size > 0 &&
              <label className="event-comparison-toggle marked-workload-filter">
                <input type="checkbox" checked={markedWorkload} onChange={e => setMarkedWorkload(e.target.checked)} />
                {selectedWorkloadLabel} ({workloadSelection.length}/{staffingComparison.marked.size})
              </label>}
            <div className="event-toolbar-dates">
              {scheduleView !== "attendance" && <div className="filter-tabs" role="tablist" aria-label={translate("events.filterSchedule")}>
                <button className={filter === "upcoming" ? "filter-tab filter-tab-active" : "filter-tab"} type="button" role="tab" aria-selected={filter === "upcoming"} onClick={() => setFilter("upcoming")}>{translate("events.upcomingTab")} <span>{upcomingEvents.length}</span></button>
                <button className={filter === "all" ? "filter-tab filter-tab-active" : "filter-tab"} type="button" role="tab" aria-selected={filter === "all"} onClick={() => setFilter("all")}>{translate("events.allTab")} <span>{events.length}</span></button>
                <button className={filter === "past" ? "filter-tab filter-tab-active" : "filter-tab"} type="button" role="tab" aria-selected={filter === "past"} onClick={() => setFilter("past")}>{translate("events.pastTab")} <span>{events.filter((event) => event.eventDate < today).length}</span></button>
                <button type="button" role="tab" className={filter === "range" ? "filter-tab filter-tab-active" : "filter-tab"}
                  aria-selected={filter === "range"} onClick={() => {
                    setFilter("range");
                    setCalendarMonth((range.from || range.to || today).slice(0, 7));
                  }}>{rangeLabel()}</button>
              </div>}
              {scheduleView !== "attendance" && filter === "range" && <EventDateRangeControls today={today} range={range}
                onChange={next => {
                  setCustomRange(next);
                  setCalendarMonth((next.from || next.to || today).slice(0, 7));
                }} />}
              {showStatus && hasScheduleFilters && <button type="button" className="button button-secondary event-clear-filters"
                onClick={clearScheduleFilters}>{({
                  en: "Clear filters (keep dates)", de: "Filter löschen (Zeitraum behalten)",
                  fr: "Effacer les filtres (garder les dates)", it: "Azzera filtri (mantieni date)",
                })[getActiveLanguage()]}</button>}
            </div>
          </div>
          <div className="event-toolbar-main">
            <div className="search-field"><Search size={17} /><input aria-label={translate("events.searchLabel")} placeholder={translate("events.searchPlaceholder")} value={query} onChange={(event) => setQuery(event.target.value)} /></div>
            {scheduleView !== "attendance" && scheduleView !== "workload" && <div className="event-duty-quick-filters" role="group" aria-label={scheduleUi.personal}>
              {(["all", "mine", "requested", "myConfirmed", "myAssigned", "myDeclined", "claimable"] as const).map(mode => <button key={mode} type="button" className="button button-secondary" aria-pressed={staffingFilter === mode} onClick={() => setStaffingFilter(mode)}>{scheduleUi[mode]}</button>)}
              {canManage && showMyDuties && <label>
                <input className="personal-duty-vacancies" type="checkbox" checked={onlyWithVacancies}
                  onChange={e => setOnlyWithVacancies(e.currentTarget.checked)} />
                {{en:"Only events with unfilled roles",de:"Nur Anlässe mit offenen Diensten",
                  fr:"Uniquement les événements avec des postes vacants",it:"Solo eventi con ruoli vacanti"}[getActiveLanguage()]}
              </label>}
            </div>}
          </div>
          <div className="event-toolbar-disclosures">
            <details className="event-schedule-disclosure">
              <summary><SlidersHorizontal size={16} /><span>{scheduleUi.filters}</span>{hasScheduleFilters && <small>{scheduleUi.active}</small>}<ChevronDown size={15} /></summary>
              <div className="event-advanced-filters">
                {showStatus && <label className="event-role-category-filter">{statusLabel}
                  <select value={eventStatus} onChange={event => setEventStatus(event.target.value)}>
                    <option value="">{allStatuses}</option><option value="scheduled">{scheduledLabel}</option>
                    <option value="cancelled">{cancelledLabel}</option>
                  </select>
                </label>}
                {reviewControl}
                {canManage && (scheduleView === "list" || scheduleView === "month" || scheduleView === "workload" || scheduleView === "roster") && <label className="event-role-category-filter">Role category<select aria-label="Filter duty roster by role category" value={roleCategoryFilter} onChange={(event) => { if (isChurchToolsRosterFilter(staffingFilter)) setStaffingFilter("all"); setRoleCategoryFilter(event.target.value); setExactRole(""); }}><option value="">All role categories</option>{roleCategoryOptions.map(({ key, name }) => <option key={key} value={key}>{name}</option>)}{hasUncategorizedRoles && <option value={UNCATEGORIZED_ROLE_FILTER}>Uncategorized</option>}</select></label>}
                <EventCalendarFilter index={calendarIndex} value={calendarFilter} onChange={next => {
              setCalendarFilter(next);
              setAppointmentTags(current => scopedTags(calendarIndex, next, current));
            }} />
                {(calendarIndex?.issues?.length || scheduleIssue) ? <ServiceScheduleFilter matches={issueMatches} value={scheduleIssue} onChange={setScheduleIssue} /> : null}
                {canManage && scheduleIssue && <ScheduleIssueReport events={staffingReportEvents}
                  matches={issueMatches.get(scheduleIssue)} zone={departmentTimeZone} onNotice={onNotice} />}
                <AppointmentTagFilter index={calendarIndex} calendar={calendarFilter} value={appointmentTags} onChange={setAppointmentTags} requireAll={requireAllTags} setRequireAll={setRequireAllTags} />
                {calendarIndexFailed && <span role="status">{translate("events.calendarFilterUnavailable")}</span>}
                {roleView && roleOptions.size > 0 && <label className="event-role-category-filter">
                  {({ en: "Staff role", de: "Dienst", fr: "Rôle", it: "Ruolo" })[getActiveLanguage()]}
                  <select value={activeRole} onChange={event => setExactRole(event.target.value)}>
                    <option value="">{({ en: "All roles", de: "Alle Dienste", fr: "Tous les rôles", it: "Tutti i ruoli" })[getActiveLanguage()]}</option>
                    {[...roleGroups].map(([key, group]) => <option key={key} value={key}>{group.label}</option>)}
                    {[...roleOptions].sort((a, b) => a[1].localeCompare(b[1])).map(([key, name]) =>
                      <option key={key} value={key}>{name}</option>)}
                  </select>
                </label>}
                {(scheduleView === "list" || scheduleView === "month" || scheduleView === "roster") && <label className="event-role-category-filter">Staffing<select value={(!canManage && staffingFilter in teamStaffingFilters) || (isChurchToolsRosterFilter(staffingFilter) && !allowRosterReview) ? "all" : staffingFilter} onChange={(event) => {
                  if (isChurchToolsRosterFilter(event.target.value)) { setRoleCategoryFilter(""); setExactRole(""); }
                  setStaffingFilter(event.target.value as typeof staffingFilter);
                }}><option value="all">All roles</option><option value="mine">My assignments</option><option value="requested">My pending requests</option><option value="myConfirmed">{scheduleUi.myConfirmed}</option><option value="myAssigned">{scheduleUi.myAssigned}</option><option value="myDeclined">{scheduleUi.myDeclined}</option><option value="claimable">{scheduleUi.claimable}</option>{allowRosterReview && <><option value="emptyChurchTools">{emptyRosterLabel}</option><option value="missingPreaching">{missingPreachingLabel}</option>{Object.entries(missingTeamLabels).map(([value, label]) =>
                  <option key={value} value={value}>{label[getActiveLanguage()]}</option>)}</>}{canManage && Object.entries(staffingFilterLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>}
                {hasHiddenStaffingCategories && !roleCategoryFilter && (scheduleView === "list" || scheduleView === "month" || scheduleView === "roster") && !showMyDuties && <button className="button button-secondary" type="button" aria-pressed={showHiddenStaffingColumns} onClick={() => setShowHiddenStaffingColumns(current => !current)}>{translateEventText("Show hidden staffing categories")}</button>}
                {columnOptions.length > 0 && !roleCategoryFilter && !showMyDuties && (scheduleView === "list" || scheduleView === "roster") &&
                  <StaffingColumnPreferences options={columnOptions} preferences={staffingColumnPreferences} t={translateEventText}
                    onSaved={() => setShowHiddenStaffingColumns(false)} />}
                {canManage && (scheduleView === "list" || scheduleView === "month" || scheduleView === "workload" || scheduleView === "roster") && <label className="event-role-category-filter">Responsible person<select value={responsibleFilter} onChange={(change) => setResponsibleFilter(change.target.value)}><option value="">Anyone</option>{responsibilityFilters.map(([value, label]) => <option key={value} value={value}>{label}</option>)}{responsibleContacts.map((contact) => <option key={contact.id} value={contact.id}>{contact.firstName} {contact.lastName}</option>)}</select></label>}
                {accountId && canManage && showStatus && eventsDepartmentId === departmentId && !isLoading && !loadError &&
                  <StaffingFilterPresets today={today} key={presetKey} storageKey={presetKey} available={presetAvailable} apply={applyPreset}
                    current={{ period: filter, from: filter === "range" ? range.from : "", to: filter === "range" ? range.to : "",
                      role: activeRole, category: roleCategoryFilter, responsible: responsibleFilter, status: activeStatus,
                      staffing: isChurchToolsRosterFilter(staffingFilter) && !allowRosterReview ? "all" : staffingFilter, showHidden: showHiddenStaffingColumns, onlyWithVacancies: vacancyFilter }} />}
              </div>
            </details>
            {reviewRoster && staffingFilter !== "emptyChurchTools" && visibleRosterIds.length > 0 &&
              <ServiceTeamReview contacts={contacts} onDraft={canEmailStaff ? preparePendingDraft : undefined} key={staffingFilter} cover={staffingFilter === "coverTeam"} partial={staffingFilter === "partialTeam"} pending={staffingFilter === "pendingMixed" ? "mixed" : staffingFilter.startsWith("pending") ? "unconfirmed" : false}
                focus={staffingFilter === "pendingMixed" || staffingFilter === "partialTeam" || staffingFilter === "coverTeam" || staffingFilter === "pendingTeam" || staffingFilter === "missingAnyTeam" ? undefined :
                  isPendingReviewTeam(staffingFilter) ? pendingReviewTeams[staffingFilter] : staffingFilter} events={scheduleView === "month" ? calendarEvents : matrixDateIds ? dutyRosterEvents.filter(event => matrixDateIds.has(event.id)) : dutyRosterEvents}
                directory={staffNames} openEvent={openScheduleEvent} openSlot={openRosterSlot} marked={staffingComparison.marked}
                mark={ids => changeVisibleMarks(true, ids)} />}
            {comparisonAvailable && <details className="event-schedule-disclosure" open={staffingComparison.marked.size > 0 || undefined}>
              <summary><ClipboardList size={16} /><span>{scheduleUi.tools}</span>{staffingComparison.marked.size > 0 && <small>{staffingComparison.marked.size}</small>}<ChevronDown size={15} /></summary>
              <div className="event-advanced-filters">
                {visibleRosterIds.length > visibleMarked && <button className="button button-secondary" type="button"
                  onClick={() => changeVisibleMarks(true)}>{markVisible} ({visibleRosterIds.length - visibleMarked})</button>}
                {outsideEvents.length > 0 && visibleRosterIds.length > 0 &&
                  <button className="button button-secondary" type="button"
                    onClick={() => setStaffingComparison(current => ({ marked: new Set(visibleRosterIds), onlyMarked: current.onlyMarked }))}>
                    {replaceMarks} ({visibleRosterIds.length})
                  </button>}
                {visibleMarked > 0 && <button className="button button-secondary" type="button"
                  onClick={() => changeVisibleMarks(false)}>{unmarkVisible} ({visibleMarked})</button>}
                {comparisonAvailable && !isLoading && !loadError && eventsDepartmentId === departmentId && outsideEvents.length > 0 &&
                  <details className="event-outside-selection">
                    <summary>{outsideLabel} · {outsideEvents.length}</summary>
                    {outsideEvents.map(event => <div className="event-duty-quick-filters" key={event.id}>
                      <CompareStaffingEvent event={event} checked onToggle={toggleStaffingEvent} />
                      <button type="button" className="button button-secondary" onClick={() => openScheduleEvent(event)}>
                        {formatEventDate(event.eventDate)} · {eventTimeLabel(event)} · <bdi data-no-translate>{event.title}</bdi>
                      </button>
                    </div>)}
                    <button type="button" className="button button-secondary" onClick={() => setStaffingComparison(current => {
                      const marked = new Set([...current.marked].filter(id => visibleEventIds.has(id)));
                      return { marked, onlyMarked: marked.size > 0 && current.onlyMarked };
                    })}>{unmarkOutside} ({outsideEvents.length})</button>
                  </details>}
                {canManage && markedScheduleEvents.length > 0 && !isLoading && !loadError &&
                  <button type="button" className="button button-secondary marked-workload" onClick={() => setScheduleView("workload", true)}>
                    {selectedWorkloadLabel}
                  </button>}
                {canManage && !isLoading && !loadError && markedScheduleEvents.length > 0 &&
                  <button type="button" className="button button-secondary marked-attendance" onClick={() => setScheduleView("attendance", true)}>
                    {markedAttendanceLabel}
                  </button>}
                {canManage && !isLoading && !loadError && markedScheduleEvents.length > 0 &&
                  <MarkedFactsDownload editCounts={openAttendance} openEvent={openScheduleEvent} editing={Boolean(detailsEvent || attendanceEvent)} key={departmentId + markedStaffingEventIds.join(",")} departmentId={departmentId} events={markedScheduleEvents} />}
                {markedRunSheets.length > 0 && <>
                  <MarkedServiceSongs noteView={noteView} contacts={contacts} openPerson={onOpenStaffProfile} departmentId={departmentId} localFiles={Boolean(worshipFileAccess)} importedFiles={canViewChurchToolsArrangementFiles}
                    events={markedRunSheets} onPendingDraft={canEmailStaff ? preparePendingDraft : undefined} openSlot={openRosterSlot} catalog={searchSongs} openEvent={openScheduleEvent} openCue={openSongCue}
                    eventLabel={event => [formatEventDate(event.eventDate), eventTimeLabel(event), event.title].join(" · ")}
                    openSong={(eventId, songId, arrangementId, trigger) => openServiceSong(eventId, songId, arrangementId, false, trigger)} />
                  <button type="button" className="button button-secondary marked-run-sheets-pdf" disabled={buildingRunSheets} onClick={downloadMarkedRunSheets}>
                    <Download size={15} />{buildingRunSheets ? "…" : ({ en: "Marked run sheets", de: "Markierte Ablaufpläne", fr: "Déroulés sélectionnés", it: "Scalette selezionate" })[getActiveLanguage()]} · PDF ({markedRunSheets.length})
                  </button>
                  <button type="button" className="button button-secondary marked-run-sheets-csv" onClick={() => downloadRunSheetCsv(markedRunSheets)}>
                    <Download size={15} />{({ en: "Marked run sheets", de: "Markierte Ablaufpläne", fr: "Déroulés sélectionnés", it: "Scalette selezionate" })[getActiveLanguage()]} CSV ({markedRunSheets.length}/{markedScheduleEvents.length})
                  </button>
                  {departmentId === eventsDepartmentId && <TeamRunSheetCsv departmentId={departmentId}
                    scope={JSON.stringify([accountId, markedRunSheets.map(event => [event.id, event.sharedAgendaSourceId, event.timePlan])])}
                    sheets={() => markedRunSheets.map(event => ({ ...runSheetPrintOptions(event),
                      id: event.id, owner: event.sharedAgendaSourceId ?? event.id, eventDate: event.eventDate }))} />}
                  <button type="button" className="button button-secondary marked-run-sheets" onClick={printMarkedRunSheets}>
                    <Printer size={15} />{({ en: "Print marked run sheets", de: "Markierte Ablaufpläne drucken",
                      fr: "Imprimer les déroulés sélectionnés", it: "Stampa scalette selezionate" })[getActiveLanguage()]}
                    {" "}({markedRunSheets.length}/{markedScheduleEvents.length})
                  </button></>}
                {canManage && markedReportEvents.length > 0 && <div className="event-duty-quick-filters marked-roster-report">
                  <span>{markedReportLabel}</span>
                  <button type="button" className="button button-secondary" onClick={() => downloadStaffingReport("marked")}>
                    <Download size={15} />CSV
                  </button>
                  <button type="button" className="button button-secondary" onClick={() => printStaffingReport("marked")}>
                    <Printer size={15} />{({ en: "Print roster", de: "Dienstplan drucken", fr: "Imprimer le planning", it: "Stampa turni" })[getActiveLanguage()]}
                  </button>
                </div>}
                {comparisonAvailable && staffingComparison.marked.size > 0 && <>
                  {canManage && !isLoading && !loadError && eventsDepartmentId === departmentId && csrfToken &&
                    <MarkedEventCancellation reload={onLoaded => loadEvents(undefined, true, onLoaded)} directory={staffNames} swaps={positionSwaps} visibleIds={visibleRosterIds} key={JSON.stringify([departmentId, ...markedStaffingEventIds])}
                      events={events.filter(item => staffingComparison.marked.has(item.id))}
                      departmentId={departmentId} csrfToken={csrfToken} onCancelled={(ids, cancelledAt, reason) => {
                        const cancelled = new Set(ids);
                        setEvents(current => current.map(item => {
                          if (cancelled.has(item.id)) return { ...item, cancelledAt, cancellationReason: reason, sharedAgendaSourceId: undefined };
                          return item.sharedAgendaSourceId && cancelled.has(item.sharedAgendaSourceId) ? { ...item, sharedAgendaSourceId: undefined } : item;
                        }));
                        setScheduleRevision(current => current + 1);
                        setStaffingComparison(current => ({
                          marked: new Set([...current.marked].filter(id => !cancelled.has(id))), onlyMarked: false,
                        }));
                        onNotice(`Cancelled ${ids.length} gatherings.`);
                      }} />}
                  {canManage && canViewChurchToolsAttachments && csrfToken && eventsDepartmentId === departmentId &&
                    <MarkedStaffingRefresh key={departmentId}
                      onOpenPositions={(event, trigger, update, index) => {
                        reviewTrigger.current = { eventId: event.id, trigger, update,
                          fallback: trigger.closest("details")?.querySelector("summary") ?? null };
                        const snapshot = index === undefined ? undefined : event.positions?.[index];
                        setRoleJump({ id: event.id, target: snapshot && index !== undefined ? { roleNumber: index + 1, snapshot } : undefined });
                        setDetailsEvent(event);
                      }}
                      events={events.filter(event => staffingComparison.marked.has(event.id))}
                      departmentId={departmentId} csrfToken={csrfToken} t={translateEventText} onRefreshed={signal => loadEvents(signal, true)} />}
                  <button className="button button-secondary" type="button"
                    onClick={() => setStaffingComparison(current => ({ ...current, onlyMarked: !current.onlyMarked }))}>
                    {translate(comparingStaffing ? "events.showAllStaffingEvents" : "events.showMarkedStaffingEvents").replace("{count}", String(staffingComparison.marked.size))}
                  </button>
                  <button className="button button-secondary" type="button" onClick={() => setStaffingComparison({ marked: new Set(), onlyMarked: false })}>
                    {translate("events.clearStaffingComparison")}
                  </button>
                  {canEmailStaff && eventsDepartmentId === departmentId && !isLoading && !loadError && (
                    markedMailEvents.length !== markedStaffingEventIds.length || markedMailEvents.length > 10
                      ? <small role="status">{translate("events.markedMailLimit")}</small>
                      : canEmailAssignedStaff(markedMailEvents, contacts)
                        ? <button type="button" className="button button-secondary" onClick={() => {
                          setRosterMail({ department: departmentId, ids: markedMailEvents.map(item => item.id), matches: dutyPositionMatches });
                          setDetailsEvent(markedMailEvents[0]);
                        }}><Mail size={15} />{translate("events.markedMail")} ({markedMailEvents.length})</button>
                        : <small role="status">{translate("events.markedMailEmpty")}</small>
                  )}
                </>}
                {canManage && comparisonAvailable && eventsDepartmentId === departmentId && markedStaffingEventIds.length > 0 &&
                  <MarkedAvailabilityReview key={"availability:" + departmentId + ":" + markedStaffingEventIds.join(",")} marked={staffingComparison.marked}
                    schedule={events} departmentId={departmentId} onOpenSlot={openRosterSlot} onReload={signal => loadEvents(signal, true)} t={translateEventText} />}
                {canManage && comparisonAvailable && eventsDepartmentId === departmentId && markedStaffingEventIds.length >= 2 &&
                  <MultiEventStaffing openProfile={onOpenStaffProfile} qualifications={volunteerQualifications} schedule={events} onOpenSlot={openRosterSlot} key={departmentId + ":" + markedStaffingEventIds.join(",")} eventIds={markedStaffingEventIds}
                    markedEvents={events.filter(item => staffingComparison.marked.has(item.id))}
                    roles={staffingRoleCatalog.roles} contacts={contacts} groups={staffingGroups} departmentId={departmentId} csrfToken={csrfToken} t={translateEventText}
                    onApplied={(result, keepSelection) => {
                      if (!keepSelection) setStaffingComparison({ marked: new Set(), onlyMarked: false });
                      onNotice(translate("events.multiStaffApplied").replace("{applied}", String(result.applied)).replace("{skipped}", String(result.skipped)));
                      void loadEvents(undefined, keepSelection);
                    }} />}
                {scheduleView === "list" && personalSongs}
                {showMyDuties && scheduleView === "list" && <OwnDutyExports timeZone={departmentTimeZone} rows={ownDutyRows} departmentLocation={departmentLocation} scope={personalScope} onNotice={onNotice} />}
                {canManage && scheduleView === "list" && <><button className="button button-secondary" type="button" onClick={() => downloadStaffingReport()} disabled={!hasReportRows}><Download size={15} />Export staffing</button><button className="button button-secondary" type="button" onClick={() => printStaffingReport()} disabled={!hasReportRows}><Printer size={15} />Print staffing</button></>}
              </div>
            </details>}
          </div>
        </div>



        {scheduleView === "list" && !claimableSlots && !showMyDeclined && !isLoading && !loadError && eventsDepartmentId === departmentId &&
          <PersonalRunSheets key={departmentId} catalog={searchSongs} contacts={contacts} openPerson={onOpenStaffProfile}
            openSong={(eventId, songId, arrangementId, trigger) => openServiceSong(eventId, songId, arrangementId, false, trigger)}
            matchesPosition={dutyPositionMatches} confirmedOnly={showMyConfirmed} assignedOnly={showMyAssigned} pendingOnly={showMyRequests} events={showMyDuties ? personalPlanEvents : dutyRosterEvents} formatDate={formatEventDate} timeZone={departmentTimeZone}
            onCue={openListCue}
            onOpen={event => hasLiveRunSheet(event) ? openLiveRunSheet(event) : setDetailsEvent(event)} />}
        {scheduleView === "roster" && canManage ? (!staffingMatrix || isLoading || loadError ? <p className="empty-state">{loadError ? translate("events.scheduleLoadFailed") : translate("events.loading")}</p> : <>
          {qualificationsFailed === false && <RosterQualificationReview key={departmentId} matrix={staffingMatrix}
            qualifications={volunteerQualifications} today={today} onOpenSlot={openRosterSlot} onReview={setQualificationManagerOpen} />}
          {!detailsEvent && <EventStaffingSubscriptions positionRoles={dutyRosterEvents.flatMap(event => (event.positions ?? []).filter(dutyPositionMatches))}
            watch={staffingRoleWatches} />}
          <RunSheetRoleReview onOpenSlot={(event, index, trigger) => {
            listCueTrigger.current = trigger;
            openRosterSlot(event, index);
          }} formatTime={eventTimeLabel} catalog={staffingRoleCatalog} key={departmentId} events={dutyRosterEvents} formatDate={formatEventDate} onOpenCue={openRosterCue} onEdit={openEditModal} />
          <StaffingRosterMatrix onVisibleDates={setMatrixDates} activeRoleIds={new Set(staffingRoleCatalog.roles.filter(role => !role.archivedAt).map(role => role.id.toLowerCase()))}
            onOpenCue={openRosterCue} onPendingDraft={canEmailStaff ? preparePendingDraft : undefined} renderPlanner={(roleId, dates, fixedSlots) => {
            const role = staffingRoleCatalog.roles.find(item => !item.archivedAt && item.id.toLowerCase() === roleId);
            if (!role) return null;
            const ids = dates.map(item => item.id).sort();
            return <MultiEventStaffing openProfile={onOpenStaffProfile} qualifications={volunteerQualifications} schedule={events} onOpenSlot={openRosterSlot} key={JSON.stringify([departmentId, roleId, fixedSlots, ...ids])} coverageRoleId={role.id} fixedSlots={fixedSlots}
              eventIds={ids} markedEvents={dates} roles={[role]} contacts={contacts} groups={staffingGroups}
              departmentId={departmentId} csrfToken={csrfToken} t={translateEventText}
              onApplied={result => {
                onNotice(translate("events.multiStaffApplied").replace("{applied}", String(result.applied)).replace("{skipped}", String(result.skipped)));
                void loadEvents();
              }} />;
          }} onOpenSlot={openRosterSlot} openPerson={onOpenStaffProfile} matrix={staffingMatrix} schedule={events} departmentId={departmentId} onReviewAbsences={onOpenAbsenceConflicts} location={departmentLocation} today={today} onOpenEvent={setDetailsEvent} onOpenLiveRunSheet={openLiveRunSheet} onNotice={onNotice} markedEvents={staffingComparison.marked} onToggleMarked={toggleStaffingEvent} /></>) : scheduleView === "workload" && canManage ? (isLoading || loadError ? <p className="empty-state">{isLoading ? translate("events.loading") : translate("events.scheduleLoadFailed")}</p> : <VolunteerWorkload departmentId={departmentId}
            meetsRequirements={(id, required, date) => hasQualifications(id, required, volunteerQualifications, date)}
            onReviewVacancy={(event, index, suggestedContactId) => {
              const snapshot = event.positions?.[index];
              if (!snapshot) return;
              setRoleJump({ id: event.id, suggestedContactId, target: { roleNumber: index + 1, snapshot } });
              setDetailsEvent(event);
            }} history={events} today={today} scheduleRange={filter === "range"} openPerson={onOpenStaffProfile} onNotice={onNotice} events={useWorkloadSelection ? workloadSelection : matchingResponsibleEvents} contacts={contacts} matchesCategory={matchesRole} onOpenEvent={(event, target, trigger) => {
              workloadTrigger.current = trigger ?? null;
              if (target) setRoleJump({ id: event.id, target });
              setDetailsEvent(event);
            }} />) : scheduleView === "attendance" ? <div className="attendance-report">
          {canManage && eventsDepartmentId === departmentId && !isLoading && !loadError && staffingComparison.marked.size > 0 &&
            <label className="event-comparison-toggle marked-attendance-filter">
              <input type="checkbox" checked={markedAttendance} onChange={e => setMarkedAttendance(e.target.checked)} />
              {markedAttendanceLabel} ({staffingComparison.marked.size})
            </label>}
          <div className="attendance-report-heading">
            <div>
              <AttendanceFilters today={today} kinds={eventKinds} locations={attendanceLocations}
                filters={{ ...attendanceFilters, from: attendanceFrom, to: attendanceTo }}
                onChange={next => {
                  if (attendanceMonth && next.from === attendanceFrom && next.to === attendanceTo &&
                    (next.location !== attendanceFilters.location || next.kind !== attendanceFilters.kind)) {
                    setAttendanceFilters({ ...attendanceFilters, location: next.location, kind: next.kind });
                  } else {
                    setAttendanceMonth("");
                    setAttendanceFilters(next);
                  }
                }} />
              {attendanceMonth && <button type="button" className="button button-secondary" onClick={() => setAttendanceMonth("")}>
                {{ en: "Back to date range", de: "Zurück zum Zeitraum", fr: "Retour à la période", it: "Torna al periodo" }[getActiveLanguage()]}
              </button>}
              {attendanceDatesInvalid ? <p role="alert">The start date must be on or before the end date.</p> : <>
                <p>{translate("events.attendanceReportSummary").replace("{gatherings}", String(attendanceEvents.length)).replace("{visits}", String(attendanceCounts.adults + attendanceCounts.children))} · {translate("events.adults")}: {attendanceCounts.adults} · {translate("events.children")}: {attendanceCounts.children}</p>
                {priorAttendanceEvents && !isLoading && !loadError && <p>
                  Previous year ({formatEventDate(priorFrom)} – {formatEventDate(priorTo)}): {priorAttendanceCounts
                    ? translate("events.attendanceReportSummary").replace("{gatherings}", String(priorAttendanceEvents.length)).replace("{visits}", String(priorAttendanceCounts.adults + priorAttendanceCounts.children))
                    : "No attendance recorded."}
                </p>}
              </>}
            </div>
            <button className="button button-secondary" type="button" onClick={downloadAttendanceReport} disabled={attendanceEvents.length === 0}><Download size={15} />{translate("events.exportAttendance")}</button>
          </div>
          {eventsDepartmentId === departmentId && !attendanceDatesInvalid && !isLoading && !loadError &&
            <AttendanceTrends current={attendanceEvents} previous={priorAttendanceEvents} onMonth={attendanceMonth ? undefined : setAttendanceMonth} />}
          {canManage && eventsDepartmentId === departmentId && !attendanceDatesInvalid && !isLoading && !loadError &&
            <MissingAttendance key={departmentId} events={attendanceScope} today={today} from={attendanceFrom} to={attendanceTo}
              responsible={responsibleName} onOpen={setDetailsEvent} onRecord={openAttendance} />}
          <div className="table-scroll"><table className="people-table event-table attendance-report-table"><thead><tr><th>{translate("events.date")}</th><th>{translate("events.gathering")}</th><th>{translate("events.type")}</th><th>{translate("events.adults")}</th><th>{translate("events.children")}</th><th>{translate("events.total")}</th><th>{translate("events.recordedAt")}</th></tr></thead><tbody>
            {attendanceEvents.map((event) => <tr key={event.id}><td>{formatEventDate(event.eventDate)}</td><td><button className="event-name-trigger" type="button" onClick={() => setDetailsEvent(event)}>{event.title}</button></td><td>{eventKindLabel(event.kind)}</td><td>{event.attendanceAdults ?? 0}</td><td>{event.attendanceChildren ?? 0}</td><td>{(event.attendanceAdults ?? 0) + (event.attendanceChildren ?? 0)}</td><td>{event.attendanceRecordedAt ? formatUserDate(event.attendanceRecordedAt, true) : "—"}</td></tr>)}
            {attendanceEvents.length === 0 && <tr><td colSpan={7} className="empty-state">{isLoading ? translate("events.loading") : translate("events.attendanceReportEmpty")}</td></tr>}
          </tbody></table></div>
        </div> : scheduleView === "month" ? <div className="schedule-calendar" aria-label={translate("events.calendarLabel")}>
          <div className="schedule-calendar-toolbar"><div><strong>{new Intl.DateTimeFormat(document.documentElement.lang || "en", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${calendarMonth}-01T12:00:00Z`))}</strong><span>{translate("events.gatheringCount").replace("{count}", String(calendarEventCount))}</span></div><div><button className="community-row-action" type="button" aria-label={translate("events.previousMonth")} onClick={() => moveCalendarMonth(-1)}><ArrowLeft size={16} /></button><button className="button button-secondary" type="button" onClick={() => { setCalendarMonth(today.slice(0, 7)); }}>{translate("events.today")}</button><button className="community-row-action" type="button" aria-label={translate("events.nextMonth")} onClick={() => moveCalendarMonth(1)}><ArrowRight size={16} /></button></div></div>
          {showMyDuties && <div className="event-duty-quick-filters">
            {personalSongs}
            <label>{({ en: "My scheduling conflicts", de: "Meine Terminkonflikte", fr: "Mes conflits horaires", it: "I miei conflitti di orario" })[getActiveLanguage()]}
              <select className="personal-conflict-filter" value={conflictMode} onChange={event => setConflictChoice(event.currentTarget.value)}>
                <option value="">{({ en: "All matching duties", de: "Alle passenden Dienste", fr: "Tous les services correspondants", it: "Tutti i turni corrispondenti" })[getActiveLanguage()]}</option>
                <option value="absence">{absenceConflictLabel}</option>
                <option value="duties">{overlapLabel}</option>
              </select>
            </label>
            <OwnDutyExports timeZone={departmentTimeZone} rows={ownDutyRows} month={calendarMonth} departmentLocation={departmentLocation} scope={personalScope} onNotice={onNotice} />
          </div>}
          {canManage && <div className="event-duty-quick-filters"><label className="calendar-roster-toggle">
            <input type="checkbox" checked={showMonthRoster} onChange={e => setShowMonthRoster(e.currentTarget.checked)} />
            {({ en: "Show roles and volunteers", de: "Dienste und Mitarbeitende anzeigen",
              fr: "Afficher les rôles et les bénévoles", it: "Mostra ruoli e volontari" })[getActiveLanguage()]}
          </label>
          <button type="button" className="button button-secondary month-roster-export" disabled={!hasReportRows} onClick={() => downloadStaffingReport()}>
            <Download size={15} />{({ en: "Export monthly roster", de: "Monatsdienstplan exportieren", fr: "Exporter le planning mensuel", it: "Esporta turni mensili" })[getActiveLanguage()]}
          </button>
          <button type="button" className="button button-secondary month-roster-print" disabled={!hasReportRows} onClick={() => printStaffingReport()}>
            <Printer size={15} />{({ en: "Print monthly roster", de: "Monatsdienstplan drucken", fr: "Imprimer le planning mensuel", it: "Stampa turni mensili" })[getActiveLanguage()]}
          </button></div>}
          {monthPairs.length > 0 && <details className="event-schedule-disclosure personal-duty-overlaps">
            <summary>{overlapLabel} ({monthPairs.length})</summary>
            {monthPairs.map(({ first, second, contactId }) =>
              <div className="event-duty-quick-filters" key={JSON.stringify([first.id, second.id, contactId])}>
                <strong data-no-translate>{dutyOverlapTime(first, second)}</strong>
                {[first, second].map(event => <button type="button" className="button button-secondary" key={event.id}
                  onClick={() => openScheduleEvent(event)}>
                  {formatEventDate(event.eventDate)} · {eventTimeLabel(event)} · <bdi data-no-translate>{[event.title, event.location, event.room].filter(Boolean).join(" · ")} · {visibleDutySlots(event)
                    .filter(slot => slot.contactId === contactId && slot.role && event.positions?.[slot.roleNumber - 1]?.canRespond)
                    .map(slot => slot.role + " #" + slot.roleNumber).join(", ")}</bdi>
                </button>)}
              </div>)}
          </details>}
          {conflictingDuties.length > 0 && <details className="event-schedule-disclosure personal-duty-conflicts">
            <summary>{absenceConflictLabel} ({conflictingDuties.length})</summary>
            <div className="event-duty-quick-filters">{conflictingDuties.map(event =>
              <button type="button" className="button button-secondary" key={event.id} onClick={() => openScheduleEvent(event)}>
                {formatEventDate(event.eventDate)} · {eventTimeLabel(event)} · <bdi data-no-translate>{event.title}</bdi>
              </button>)}</div>
          </details>}
          <div className="schedule-calendar-grid" role="grid" aria-label={translate("events.calendarDates")}><div className="schedule-calendar-weekdays" role="row">{["2024-01-01", "2024-01-02", "2024-01-03", "2024-01-04", "2024-01-05", "2024-01-06", "2024-01-07"].map((date) => { const day = new Intl.DateTimeFormat(document.documentElement.lang || "en", { weekday: "short", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`)); return <span role="columnheader" key={date}>{day}</span>; })}</div><div className="schedule-calendar-days">{calendarDays.map((day) => {
            const dayEvents = (conflictMode ? calendarEvents : dutyRosterEvents).filter((event) => event.eventDate === day.date);
            const absence = ownCalendarAbsenceForDate(monthAbsences.rows, day.date);
            return <article className={`schedule-calendar-day${day.inMonth ? "" : " is-outside"}${day.date === today ? " is-today" : ""}`} role="gridcell" key={day.date}><time dateTime={day.date}>{Number(day.date.slice(-2))}</time>
              {absence && <span className="schedule-calendar-absence">{translate(absence === "timed" ? "events.ownTimedAbsence" : "events.ownAllDayAbsence")}</span>}
              {dayEvents.map((event) => <div key={event.id}><button className={`schedule-calendar-event event-kind-${event.kind}`} type="button" onClick={() => openScheduleEvent(event)} title={`${eventTimeLabel(event)} · ${event.title}`}>{eventTimeLabel(event)} {event.title}
              {eventsDepartmentId === departmentId && <>{gatheringLeaders(event)}<OwnCalendarDuty event={event} matches={showMyDuties ? dutyPositionMatches : undefined} />
                {overlapIds.has(event.id) && <span className="calendar-staffing is-open">{overlapLabel}</span>}
                {hasPersonalConflict(event) && <span className="calendar-staffing is-open">{absenceConflictLabel}</span>}
                {claimableSlots ? <span className="calendar-staffing is-open" data-no-translate>
                  {event.positions?.filter(dutyPositionMatches).map(position => position.name).join(" · ")}
                </span> : <CalendarStaffing event={event} matches={canManage ? dutyPositionMatches : undefined} />}</>}
            </button>
            {canManage && day.inMonth && eventsDepartmentId === departmentId && !isLoading && !loadError &&
              <CompareStaffingEvent event={event} checked={staffingComparison.marked.has(event.id)} onToggle={toggleStaffingEvent} />}
            {canManage && showMonthRoster && eventsDepartmentId === departmentId &&
              <CalendarRosterSlots event={event} matches={dutyPositionMatches} directory={staffNames} open={openRosterSlot} />}
            </div>)}</article>;
          })}</div></div>

          {monthAbsences.failed && <p role="status">{translate("events.ownAbsencesUnavailable")}</p>}
          {conflictMode === "absence" && monthAbsences.loading && <p role="status">{translateEventText("Checking volunteer availability…")}</p>}
          {calendarEventCount === 0 && !(conflictMode === "absence" && (monthAbsences.loading || monthAbsences.failed)) &&
            <p className="empty-state schedule-calendar-empty">{conflictMode
              ? ({ en: "No matching conflicts this month.", de: "Keine passenden Konflikte in diesem Monat.",
                  fr: "Aucun conflit correspondant ce mois-ci.", it: "Nessun conflitto corrispondente questo mese." })[getActiveLanguage()]
              : translate("events.emptyMonth")}</p>}
        </div> : <div className="table-scroll"><table className="people-table event-table event-schedule-list"><thead><tr><th>{translate("events.date")}</th><th>{translate("events.gathering")}</th><th>{translate("events.time")}</th><th>{translate("events.location")}</th><th>{translate("events.type")}</th><th><span className="sr-only">{translate("events.actions")}</span></th></tr></thead><tbody>
          {dutyRosterEvents.map((event) => {
            const matchingCues = matchingScheduleCues(event, staffNames, eventSearchTerms(query), scheduleSongLabel);
            const previewSchedule = event.isAllDay ? null : scheduleServicePlan(event.timePlan ?? [], event.startTime);
            const date = formatShortDate(event.eventDate);
            const responsible = responsiblePeople(event, staffNames, unavailableLabel);
            const visiblePositions = orderStaffingPositions(event.positions ?? []).filter(({ position }) => dutyPositionMatches(position));
            const assignedPositions = visiblePositions.filter(({ position }) =>
              (position.responseStatus ?? position.sourceResponseStatus) !== "declined" &&
              (position.contactId || staffingLabel(position))).length;
            const expandStaffing = showMyDuties || Boolean(claimableSlots || activeRole || roleCategoryFilter || teamFilter) || visiblePositions.some(({ position }) => position.canRespond);
            return <tr key={event.id} className="event-clickable-row" onClick={(clickEvent) => { if (clickEvent.target instanceof Element && clickEvent.target.closest("button, a, input, select, textarea, label, details")) return; openScheduleEvent(event); }}><td><div className="event-date-badge"><strong>{date.day}</strong><span>{date.month}</span></div></td><td><div className="event-name-cell"><div className="event-row-title"><button className="event-name-trigger" type="button" onClick={() => openScheduleEvent(event)}>{event.title}</button><CompareStaffingEvent event={event} checked={staffingComparison.marked.has(event.id)} onToggle={toggleStaffingEvent} /></div>{responsible.length > 0 && <small className="event-responsible-people">{translateEventText("Responsible")} · <ServicePlanPeople people={responsible} openPerson={onOpenStaffProfile} /></small>}{event.cancelledAt && <small className="event-cancelled-badge">Cancelled · {event.cancellationReason}</small>}{event.seriesId && <small className="event-series-badge"><Repeat2 size={11} />{translate("events.recurring")}</small>}{event.importedFrom && <small>{translate("events.importedReadOnly")}</small>}<EventSpeakers event={event} directory={staffNames} preachingLabel={preachingLabel} open={index => openRosterSlot(event, index)} />{event.description && <small>{event.description}</small>}<small className="event-attendance-summary">{event.attendanceRecordedAt ? translate("events.attendance").replace("{adults}", String(event.attendanceAdults ?? 0)).replace("{children}", String(event.attendanceChildren ?? 0)) : translate("events.attendanceNotRecorded")}</small>{(event.registrationEnabled || (canManage && (event.registrationCount ?? 0) > 0)) && <small className="event-registration-summary">{translate("events.registration").replace("{count}", String(event.registrationCount ?? 0))}{event.registrationCapacity ? ` / ${event.registrationCapacity}` : ` ${translate("events.registered")}`}{eventRegistrationCapacityLabel(event)}</small>}{onOpenCalendarAppointment && calendarIndex?.linkedEvents.has(event.id) &&
                <><ScheduleIssueLinks targets={issueMatches.get(scheduleIssue)?.get(event.id)} onOpen={onOpenCalendarAppointment} />
                <EventListCalendarLinks service={event} departmentId={departmentId} eventId={event.id} onOpen={onOpenCalendarAppointment}
                  onOpenSignupGroup={onOpenSignupGroup} calendars={calendarIndex.calendars
                    .filter(calendar => calendarIndex.eventsByCalendar.get(calendar.id)?.has(event.id)).map(calendar => calendar.name)} /></>}
              {visiblePositions.length > 0 && <details className="event-row-disclosure" open={expandStaffing || undefined}><summary>{scheduleUi.staffing}<small>{assignedPositions}/{visiblePositions.length} {scheduleUi.assigned}</small><ChevronDown size={14} /></summary><div className="event-position-list">{visiblePositions.map(({ position, index }) => { const person = contacts.find((contact) => contact.id === position.contactId); const responseLabel = dutyResponseLabel(position); return <div className="event-position-row" key={index} title={position.staffingRoleDescription}><small><button type="button" className="staffing-person-link" data-no-translate
                  aria-label={[event.title, position.category, position.name, "#" + (index + 1)].filter(Boolean).join(" · ")}
                  onClick={() => openRosterSlot(event, index)}>{position.name}</button>: <StaffingPerson person={person} position={position} openPerson={onOpenStaffProfile} /> {responseLabel && <> · {responseLabel}</>}</small>{canManage && <DutyReminderTime confirmedAt={position.lastConfirmedReminderEmailSentAt}
                unansweredAt={position.lastUnansweredReminderEmailSentAt} />}{claimButton(event, position, index)}{responseUndoButton(event, position, index)}{position.canRespond && !event.cancelledAt && !event.importedFrom && !position.churchToolsManaged && <ServicePositionResponse
                key={position.name + ":" + position.contactId} position={position}
                onChange={(status, reason) => respondToPosition(event, index, status, position.name, reason)} />}</div>; })}</div>{!teamFilter && <EventPositionSwapControls savingSwap={savingSwap} today={today} matchesDuty={dutyPositionMatches} event={event} rosterEvents={events} contacts={contacts} swaps={positionSwaps} onRequest={(positionIndex, targets) => requestPositionSwap(event, positionIndex, targets)} onRespond={(swap, decision) => void respondToPositionSwap(swap, decision)} categoryFilter={roleCategoryFilter} />}{(!teamFilter || teamFilter === "cover" || showUnfilledRoles) && !showMyDuties && <EventBulkRoleAssignment key={JSON.stringify([activeRole, roleCategoryFilter, teamFilter, event.rosterRevision])} expectedRosterRevision={event.rosterRevision} matchesDuty={dutyPositionMatches} event={event} rosterEvents={events} contacts={contacts} qualifications={volunteerQualifications} staffingGroups={staffingGroups} staffingRoles={staffingRoleCatalog.roles} canManage={canManage} departmentId={departmentId} csrfToken={csrfToken} categoryFilter={roleCategoryFilter} onAssigned={() => void loadEvents()} />}</details>}{matchingCues.length > 0 && <div className="event-search-cues">
                <small>{translate("events.timePlan")}: </small>
                {matchingCues.map(({ item, index }) => <button key={index} type="button" className="staffing-person-link" data-no-translate
                  onClick={click => openListCue(event, index, click.currentTarget)}>#{index + 1} · {item.title}</button>)}
              </div>}{Boolean(event.timePlan?.length || event.assetIds?.length) && <details className="event-row-disclosure"><summary>{scheduleUi.agenda}<ChevronDown size={14} /></summary><div className="event-row-agenda">{Boolean(event.timePlan?.length) && <small>{translate("events.timePlan")}: {event.timePlan!.map((item, index) => {
                  const roles = effectiveServicePlanRoles(item);
                  const people = item.isSectionHeading || item.songRestricted ? [] : servicePlanPeople(item, event.positions ?? [], contacts);
                  const time = agendaItemTime(item, previewSchedule?.[index]);
                  const song = !item.isSectionHeading && !item.songRestricted && item.songId ? searchSongs.get(item.songId) : undefined;
                  const version = item.arrangementUnavailable ? null : item.arrangementId;
                  const arrangement = planArrangement(song, version);
                  const { chart, audio } = rehearsalLinks(song, arrangement);
                  const songLabel = song && servicePlanSongDetails(song, arrangement, version, getActiveLanguage());
                  const context = "#" + (index + 1) + " · " + item.title;
                  const description = (time ? time + " " : "") + visiblePlanTitle(item)
                    + (roles.length ? ` · ${translate("events.responsiblePosition")}: ${roles.join(", ")}` : "")
                    + (item.durationMinutes !== undefined ? ` (${item.durationMinutes} ${translate("events.minuteSuffix")})` : "");
                  return <span key={item.agendaItemId ?? index} className="event-preview-cue">
                    {index > 0 && <br />}
                    {item.isSectionHeading || item.songRestricted || event.cancelledAt
                      ? <span data-no-translate>#{index + 1} · {description}</span>
                      : <button type="button" className="staffing-person-link event-preview-jump" data-no-translate
                          onClick={click => openListCue(event, index, click.currentTarget)}>#{index + 1} · {description}</button>}
                    {people.length > 0 && <> · <ServicePlanPeople people={people} openPerson={onOpenStaffProfile} /></>}
                    {song && <span className="event-song-links">
                      <br /><button type="button" className="staffing-person-link" data-no-translate
                        aria-label={songLabel + " · " + context}
                        onClick={click => openServiceSong(event.id, song.id, arrangement?.id ?? version, false, click.currentTarget)}>
                        {songLabel}
                      </button>
                      {chart && <> · <a href={chart} target="_blank" rel="noreferrer" aria-label={translate("events.chartLink") + " · " + context}>{translate("events.chartLink")}</a></>}
                      {audio && <> · <a href={audio} target="_blank" rel="noreferrer" aria-label={translate("events.audioLink") + " · " + context}>{translate("events.audioLink")}</a></>}
                    </span>}
                  </span>;
                })}</small>}{Boolean(event.assetIds?.length) && <small>{translate("events.assets").replace("{assets}", resources.filter((resource) => event.assetIds!.includes(resource.id)).map((resource) => resource.name).join(", "))}</small>}</div></details>}</div></td><td className="event-time-cell">{eventTimeLabel(event)}</td><td><span className="event-location-cell"><MapPin size={13} />{event.location}{event.room ? " · " + event.room : ""}</span></td><td><span className={`event-kind event-kind-${event.kind}`}>{eventKindLabel(event.kind)}</span></td><td><div className="event-actions">
              <button className="event-details-button" type="button" aria-label={scheduleUi.details + " · " + event.title} onClick={() => openScheduleEvent(event)}>{scheduleUi.details}<ArrowRight size={14} /></button>
              {eventsDepartmentId === departmentId && <LiveRunSheetShortcut event={event} today={today} onOpen={openLiveRunSheet} />}
              {canManage && !event.importedFrom && <details className="event-row-actions-menu">
                <summary>{translate("events.actions")}<ChevronDown size={14} /></summary>
                <div className="event-row-action-buttons">
                  {event.registrationEnabled && <button className="event-action" type="button" aria-label={translate("events.copyRegistration") + ": " + event.title} onClick={() => void copyRegistrationLink(event)}><Link2 size={15} />{translate("events.copyRegistration")}</button>}
                  <button className="event-action" type="button" aria-label={translate("events.checkIn") + ": " + event.title} onClick={() => void openCheckIns(event)}><UserCheck size={15} />{translate("events.checkIn")}</button>
                  <button className="event-action" type="button" aria-label={translate("events.recordAttendance") + ": " + event.title} onClick={() => openAttendance(event)}><Users size={15} />{translate("events.recordAttendance")}</button>
                  <button className="event-action" type="button" aria-label={translate("events.editEvent").replace("{title}", event.title)} onClick={() => openEditModal(event)}><Pencil size={15} />{scheduleUi.edit}</button>
                  <button className="event-action event-delete-action" type="button" aria-label={translate("events.deleteEvent").replace("{title}", event.title)} onClick={() => void deleteEvent(event)}><Trash2 size={15} />{scheduleUi.remove}</button>
                  {event.seriesId && <button className="event-action event-series-delete" type="button" aria-label={translate("events.deleteSeriesFor").replace("{title}", event.title)} onClick={() => void deleteEvent(event, true)}><Repeat2 size={15} />{translate("events.deleteSeries")}</button>}
                </div>
              </details>}
            </div></td></tr>;
          })}
          {dutyRosterEvents.length === 0 && <tr><td colSpan={6} className="empty-state">{isLoading ? translate("events.loading") : loadError ? translate("events.scheduleLoadFailed") : comparingStaffing ? translate("events.noMarkedStaffingEvents") : showUnfilledRoles ? "No unfilled roles match these filters." : teamFilter || roleCategoryFilter || responsibleFilter ? "No events match these staffing filters." : query ? translate("events.noSearchMatch") : filter === "past" ? translate("events.noPast") : translate("events.noSchedule")}</td></tr>}
        </tbody></table></div>}
        {scheduleView !== "attendance" && scheduleView !== "workload" && scheduleView !== "roster" && <footer className="table-footer"><span>{translate("events.showing").replace("{shown}", String(scheduleView === "list" ? dutyRosterEvents.length : calendarEventCount)).replace("{total}", String(events.length))}</span><span className="event-footer-note">{translate("events.timeZone").replace("{timeZone}", departmentTimeZone)}</span></footer>}
      </section>

      <footer className="page-footer"><span>{translate("events.footer")}</span><span>© 2026 Smart Church</span></footer>
      {staffingCategorySettingsOpen && canManage && <StaffingCategorySettings key={departmentId} departmentId={departmentId} location={departmentLocation} csrfToken={csrfToken} directory={staffingCategoryDirectory} knownNames={[...assignedCategoryNames.values(), ...staffingRoleCatalog.roles.flatMap(role => role.category ? [role.category] : [])]} onClose={() => setStaffingCategorySettingsOpen(false)} onChanged={() => void loadEvents()} t={translateEventText} />}
      {staffingRoleCatalogOpen && canManage && <StaffingRoleCatalog key={departmentId} departmentId={departmentId} csrfToken={csrfToken} catalog={staffingRoleCatalog} categoryNames={staffingCategoryDirectory.categories.map(category => category.name)} groups={groupDirectory} t={translateEventText} onRosterSettingsChanged={() => void loadEvents()} onClose={() => setStaffingRoleCatalogOpen(false)} />}
      {dutyPreferencesOpen && <EventDutyPreferences key={departmentId} departmentId={departmentId} csrfToken={csrfToken}
        close={() => setDutyPreferencesOpen(false)} t={translateEventText} />}
      {qualificationManagerOpen && canManage && <VolunteerQualificationSettings initialTarget={typeof qualificationManagerOpen === "object" ? qualificationManagerOpen : undefined} key={JSON.stringify([departmentId, accountId])} alert={qualificationAlert} departmentId={departmentId} csrfToken={csrfToken} today={today} contacts={contacts} qualifications={volunteerQualifications} onChanged={() => loadVolunteerQualifications()} onClose={() => setQualificationManagerOpen(false)} />}{isWorshipLibraryOpen && <WorshipPlanning key={departmentId} csrfToken={csrfToken} today={today} agenda={worshipAgenda} initialAgendaSong={worshipAgenda ? agendaSong : undefined} worshipFileAccess={worshipFileAccess} canLookupSongSelect={canLookupSongSelect} onOpenCcliReport={onOpenCcliReport} canViewChurchToolsArrangementFiles={canViewChurchToolsArrangementFiles}
        calendarIndex={calendarIndex} usageEvents={eventsDepartmentId === departmentId && !loadError ? events : undefined}
        onOpenUsageEvent={(id, cue) => { const match = events.find((event) => event.id === id); if (match) {
          usageCue.current = cue ? { eventId: id, ...cue } : null;
          setIsWorshipLibraryOpen(false); setNewWorshipTemplate(undefined); setAgendaSong(undefined); setWorshipAgendaEventId(undefined); setAttachmentNavigation(null); setDetailsEvent(match); } }} staffingRoleCatalog={staffingRoleCatalog} departmentId={departmentId} canManage={canManage} contacts={contacts} initialTemplate={newWorshipTemplate} onClose={() => { setIsWorshipLibraryOpen(false); setNewWorshipTemplate(undefined); setAgendaSong(undefined); setWorshipAgendaEventId(undefined); if (agendaSong?.listTrigger) {
          const trigger = agendaSong.listTrigger;
          if (trigger.isConnected) trigger.focus();
        } else if (worshipAgenda && agendaSong?.returnToLive && !worshipAgenda.cancelledAt && hasLiveRunSheet(worshipAgenda)) setLiveRunSheet({ departmentId, eventId: worshipAgenda.id }); else if (worshipAgenda) {
          const index = agendaSong?.cue ? returningSongIndex(worshipAgenda.timePlan ?? [], agendaSong.cue) : -1;
          if (agendaSong && index >= 0 && !worshipAgenda.cancelledAt) openSongCue(worshipAgenda, index, agendaSong.id);
          else setDetailsEvent(worshipAgenda);
        } }} onChanged={() => void refreshWorshipLibrary()} onNotice={onNotice} selectedSongId={linkedSongNavigation?.id} selectedArrangementId={linkedSongNavigation?.arrangementId} directorySearch={songSearchNavigation} selectedSongRequestId={linkedSongNavigation?.requestId} onSelectedSongHandled={(requestId) => onLinkedSongHandled?.(requestId)} />}

      {liveRunSheetEvent && <LiveRunSheetDialog noteView={noteView(liveRunSheetEvent)} openSong={(id, arrangementId) => openServiceSong(liveRunSheetEvent.id, id, arrangementId, true)} songs={worshipSongsDepartment === departmentId && eventsDepartmentId === departmentId ? worshipSongs : []} openPerson={onOpenStaffProfile} key={departmentId + ":" + liveRunSheetEvent.id} event={liveRunSheetEvent}
        contacts={contacts} timeZone={departmentTimeZone} departmentId={departmentId} csrfToken={csrfToken} canManage={canManage}
        onClose={() => setLiveRunSheet(undefined)} />}
      {detailsEvent && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && allowEventClose()) { setDetailsEvent(null); setAttachmentNavigation(null); } }}><section className="modal event-details-modal" role="dialog" aria-modal="true" aria-labelledby="event-details-title"><div className="modal-heading"><div><span className={`event-kind event-kind-${detailsEvent.kind}`}>{eventKindLabel(detailsEvent.kind)}</span><h2 id="event-details-title">{detailsEvent.title}</h2>
        {eventsDepartmentId === departmentId && !detailsEvent.timePlan?.length &&
          <button className="button button-quiet" type="button" onClick={() => void copyServicePlanLink(detailsEvent.id, "event")}>
            <Link2 size={15} />{copyEventLabel}
          </button>}
        {eventsDepartmentId === departmentId && hasAttachmentAccess(detailsEvent) &&
          <button className="button button-quiet" type="button" onClick={() => void copyServicePlanLink(detailsEvent.id, "attachments")}>
            <Link2 size={15} />{copyFilesLabel}
          </button>}
        {!detailsEvent.cancelledAt && (detailsEvent.churchToolsSavedAttachmentSource ||
          (canViewChurchToolsAttachments && (detailsEvent.importedFrom === "churchtools" || detailsEvent.churchToolsAttachmentSource))) && <ChurchToolsEventAttachments
          key={`churchtools-files:${departmentId}:${detailsEvent.id}:${attachmentNavigation?.eventId === detailsEvent.id ? attachmentNavigation.requestId : 0}`}
          initiallyOpen={attachmentNavigation?.eventId === detailsEvent.id} departmentId={departmentId} eventId={detailsEvent.id}
          csrfToken={csrfToken} canView={canViewChurchToolsAttachments} canViewSaved={Boolean(detailsEvent.churchToolsSavedAttachmentSource)}
          t={translateEventText} />}
        {!detailsEvent.cancelledAt && (detailsEvent.canViewAttachments || (canManage && detailsEvent.canManageAttachments)) && <ServiceEventFilesPanel key={`files:${departmentId}:${detailsEvent.id}:${attachmentNavigation?.eventId === detailsEvent.id ? attachmentNavigation.requestId : 0}`} initiallyOpen={attachmentNavigation?.eventId === detailsEvent.id} departmentId={departmentId} csrfToken={csrfToken} eventId={detailsEvent.id} canManage={Boolean(canManage && detailsEvent.canManageAttachments)} />}{detailsEvent.cancelledAt && <span className="event-cancelled-badge">Cancelled</span>}</div><button className="icon-button" type="button" aria-label={translate("events.closeDialog")} onClick={() => { if (!allowEventClose()) return; setDetailsEvent(null); setAttachmentNavigation(null); }}><X size={19} /></button></div><dl className="event-details-grid event-overview-grid"><div><dt>{translate("events.date")}</dt><dd>{formatEventDate(detailsEvent.eventDate)}</dd></div><div><dt>{translate("events.time")}</dt><dd>{eventTimeLabel(detailsEvent)}</dd></div><div className="event-overview-location"><dt>{translate("events.location")}</dt><dd>{detailsEvent.location}{detailsEvent.room ? ` · ${detailsEvent.room}` : ""}</dd></div>{eventsDepartmentId === departmentId && <EventSpeakers event={detailsEvent} directory={staffNames} preachingLabel={preachingLabel} />}{responsibleName(detailsEvent) && <div><dt>Responsible person</dt><dd><ResponsiblePeople people={responsiblePeople(detailsEvent, staffNames, unavailableLabel)} openPerson={onOpenStaffProfile} /></dd></div>}{eventsDepartmentId === departmentId && <EventTeamHighlights event={detailsEvent} directory={staffNames} />}</dl><EventSectionLinks absences={onOpenAbsenceConflicts && !detailsEvent.cancelledAt && eventsDepartmentId === departmentId
        ? () => onOpenAbsenceConflicts({ id: detailsEvent.id, title: detailsEvent.title, eventDate: detailsEvent.eventDate }) : undefined}
        songs={Boolean(hasSongSequence || catalogNotice)} facts={canManage} agenda={Boolean(detailsEvent.timePlan?.length || detailsEvent.agendaTitle)} /><EventDetailStaffing prepareReminder={canEmailStaff && !rosterMail && eventsDepartmentId === departmentId
          ? indices => reminderComposer.current?.(indices) : undefined} noteSlots={noteLinks?.event === detailsEvent ? noteLinks.slots : undefined} copyPosition={eventsDepartmentId === departmentId ? number => void copyPositionLink(detailsEvent, number) : undefined} dutyWarnings={dutyWarnings} cueStaffing={cueStaffing} initialSuggestion={roleJump?.id === detailsEvent.id && roleJump.suggestedContactId && roleJump.target && "snapshot" in roleJump.target
          ? { index: roleJump.target.roleNumber - 1, contactId: roleJump.suggestedContactId, snapshot: roleJump.target.snapshot } : undefined} onOpenStaffProfile={onOpenStaffProfile} roleWatches={staffingRoleWatches} key={detailsEvent.id} event={detailsEvent} rosterEvents={events} contacts={contacts}
        qualifications={volunteerQualifications} staffingGroups={staffingGroups} staffingRoles={staffingRoleCatalog.roles} canManage={canManage} departmentId={departmentId} csrfToken={csrfToken} onRefreshed={report => {
          const review = reviewTrigger.current;
          if (review?.eventId === detailsEvent.id) review.update(report);
          return loadEvents(undefined, true);
        }} mayRefreshChurchToolsStaffing={canViewChurchToolsAttachments} openDuties={dutyLink?.id === detailsEvent.id} dutyNumbers={dutyLink?.numbers} onRespondPosition={respondToPosition}
        renderClaim={(position, index) => claimButton(detailsEvent, position, index)}
        renderUndo={(position, index) => responseUndoButton(detailsEvent, position, index)}
        onAssigned={(updated) => {
          setDetailsEvent((current) => current?.id === updated.id ? preservePositionResponses(updated, current, staffingRoleCatalog.roles) : current);
          onNotice("Staffing updated.");
          void loadEvents();
        }} />
        <EventPositionSwapControls savingSwap={savingSwap} key={departmentId + ":" + detailsEvent.id} today={today} event={detailsEvent}
          rosterEvents={events} contacts={contacts} swaps={positionSwaps} categoryFilter="" matchesDuty={() => true}
          onRequest={(index, targets) => requestPositionSwap(detailsEvent, index, targets)}
          onRespond={(swap, decision) => void respondToPositionSwap(swap, decision)} />
        {onOpenCalendarAppointment && <ServiceEventCalendarLinks service={detailsEvent} key={detailsEvent.id} departmentId={departmentId} eventId={detailsEvent.id} onOpen={onOpenCalendarAppointment} onOpenSignupGroup={onOpenSignupGroup} />}{canEmailStaff && eventsDepartmentId === departmentId && !detailsEvent.cancelledAt && <ServiceStaffEmail reminderRef={reminderComposer} key={departmentId + ":" + detailsEvent.id}
        event={detailsEvent} events={events} contacts={contacts} departmentId={departmentId} csrfToken={csrfToken} agendaRequestId={staffAgendaRequestId}
        dutyScope={rosterMail?.department === departmentId && rosterMail.ids[0] === detailsEvent.id ? rosterMail.dutyScope : undefined}
        rosterMatches={rosterMail?.department === departmentId && rosterMail.ids[0] === detailsEvent.id ? rosterMail.matches : undefined}
        initialEventIds={rosterMail?.department === departmentId && rosterMail.ids[0] === detailsEvent.id ? rosterMail.ids : undefined} />}{onOpenEventChat && !detailsEvent.cancelledAt && !detailsEvent.importedFrom && <ServiceEventChat key={departmentId + ":" + detailsEvent.id} departmentId={departmentId} eventId={detailsEvent.id} csrfToken={csrfToken} canInvite={canInviteEventChat} onOpen={onOpenEventChat} />}{canManage && !detailsEvent.cancelledAt && <EventVolunteerAvailabilityWarning key={`${departmentId}:${detailsEvent.id}`} departmentId={departmentId} event={detailsEvent} onReload={signal => loadEvents(signal, true)} schedule={eventsDepartmentId === departmentId ? events : []} onOpenSlot={openRosterSlot} t={(message) => translateModuleText(message, eventTranslations, getActiveLanguage())} />}{canManage && <ServiceEventFactsPanel draftState={factDraft} key={"facts:" + departmentId + ":" + detailsEvent.id} departmentId={departmentId} csrfToken={csrfToken} eventId={detailsEvent.id} eventDate={detailsEvent.eventDate} attendance={detailsEvent} />}{detailsEvent.cancelledAt && <p className="event-details-summary"><strong>Cancelled</strong> · {detailsEvent.cancellationReason || "No reason provided"} · {new Date(detailsEvent.cancelledAt).toLocaleString()}{detailsEvent.cancelledBy ? ` · by ${detailsEvent.cancelledBy}` : ""}</p>}{(detailsEvent.description || detailsEvent.descriptionMarkdown) && <EventDescription className="event-details-description"
        source={detailsEvent.descriptionMarkdown} fallback={detailsEvent.description} referenceLabels={detailReferenceLabels}
        onOpenReference={onOpenDescriptionReference ? reference => {
          if (!allowEventClose()) return;
          setDetailsEvent(null);
          setAttachmentNavigation(null);
          onOpenDescriptionReference(reference);
        } : undefined} />}{(detailsEvent.registrationEnabled || (canManage && (detailsEvent.registrationCount ?? 0) > 0)) && <p className="event-details-summary">{translate("events.registration").replace("{count}", String(detailsEvent.registrationCount ?? 0))}{detailsEvent.registrationCapacity ? ` / ${detailsEvent.registrationCapacity}` : ` ${translate("events.registered")}`}{eventRegistrationCapacityLabel(detailsEvent)}</p>}{canManage && !detailsEvent.importedFrom && <EventRegistrationFormSettings key={detailsEvent.id} departmentId={departmentId} eventId={detailsEvent.id} csrfToken={csrfToken} readOnly={Boolean(detailsEvent.cancelledAt)} />}{detailsEvent.attendanceRecordedAt && <p className="event-details-summary">{translate("events.attendance").replace("{adults}", String(detailsEvent.attendanceAdults ?? 0)).replace("{children}", String(detailsEvent.attendanceChildren ?? 0))}</p>}
      {eventsDepartmentId === departmentId && <SharedEventAgenda key={departmentId + ":" + detailsEvent.id} target={detailsEvent}
        events={events} canManage={canManage} departmentId={departmentId} csrfToken={csrfToken} formatTime={eventTimeLabel}
        onChanged={() => { setDetailsEvent(null); setAttachmentNavigation(null); setScheduleRevision((current) => current + 1); }}
        onPlanChanged={(eventId, sourceId, plan) => {
          const update = (event: ServiceEvent) => event.id === eventId && event.sharedAgendaSourceId === sourceId
            ? { ...event, timePlan: plan } : event;
          setEvents(current => current.map(update));
          setDetailsEvent(current => current && update(current));
          setScheduleRevision(current => current + 1);
        }} />}
      {(canManage && !detailsEvent.importedFrom || detailsEvent.timePlan?.length || detailsEvent.agendaStatus?.locked) ? <section className="event-agenda-status" aria-label="Service plan status">
        <div><strong>{detailsEvent.agendaStatus?.locked ? "Final · locked" : "Draft"}</strong><small>{detailsEvent.agendaStatus?.locked ? "The run sheet is protected from plan edits." : detailsEvent.timePlan?.length || detailsEvent.sharedAgendaSourceId ? "The run sheet remains editable." : "Add a run-sheet item before finalizing."}</small></div>
        {canManage && !detailsEvent.importedFrom && <button className="button button-secondary" type="button" disabled={agendaStatusSaving || Boolean(detailsEvent.cancelledAt) || (!detailsEvent.agendaStatus?.locked && !detailsEvent.sharedAgendaSourceId && !detailsEvent.timePlan?.length)} onClick={() => void updateAgendaStatus(detailsEvent, !detailsEvent.agendaStatus?.locked)}>
          {detailsEvent.agendaStatus?.locked ? <><UnlockKeyhole size={15} /> Reopen and unlock</> : <><LockKeyhole size={15} /> Finalize and lock</>}
        </button>}
      </section> : null}
      {canManage && eventsDepartmentId === departmentId && !detailsEvent.importedFrom && !detailsEvent.cancelledAt && detailsEvent.registrationEnabled &&
        <EventRegistrationQr key={departmentId + ":" + detailsEvent.id} departmentId={departmentId} eventId={detailsEvent.id} />}
      {canManage && eventsDepartmentId === departmentId && !detailsEvent.importedFrom && !detailsEvent.cancelledAt &&
        <EventRegistrationWindow key={departmentId + ":" + detailsEvent.id} eventId={detailsEvent.id} departmentId={departmentId} csrfToken={csrfToken}
          onSaved={({ waitlistMode, registeredCount }) => {
            const update = (event: ServiceEvent) => event.id === detailsEvent.id ? {
              ...event, registrationWaitlistMode: waitlistMode,
              ...(registeredCount === undefined ? {} : { registrationCount: registeredCount }),
            } : event;
            setEvents(current => current.map(update));
            setDetailsEvent(current => current && update(current));
          }} />}
      {canManage && eventsDepartmentId === departmentId && !detailsEvent.importedFrom && <button className="button button-secondary" type="button"
        onClick={() => {
          if (!allowEventClose()) return;
          const event = detailsEvent;
          setDetailsEvent(null);
          setAttachmentNavigation(null);
          void openCheckIns(event);
        }}>{translate("events.organizerRegistrationManage")}</button>}
      {canManage && canEmailStaff && eventsDepartmentId === departmentId && !detailsEvent.cancelledAt && !detailsEvent.importedFrom &&
        <EventParticipantUpdates key={departmentId + ":" + detailsEvent.id} eventId={detailsEvent.id} departmentId={departmentId} csrfToken={csrfToken} />}
      {canManage && eventsDepartmentId === departmentId && !detailsEvent.cancelledAt && detailsEvent.eventDate <= today &&
        <EventSongUsageReview onSaved={refreshReviews} key={departmentId + ":" + detailsEvent.id} eventId={detailsEvent.id} departmentId={departmentId} csrfToken={csrfToken}
          songs={worshipSongsDepartment === departmentId ? worshipSongs : []} />}
      {catalogNotice && <section id={hasSongSequence ? undefined : "event-detail-songs"} tabIndex={-1} className="event-details-section song-catalog-notice">
        <p role="status">{(catalogStatus === "loading" ? {
          en: "Loading song catalog…", de: "Liedkatalog wird geladen…", fr: "Chargement du catalogue de chants…", it: "Caricamento del catalogo dei brani…",
        } : {
          en: "The song catalog could not be updated.", de: "Der Liedkatalog konnte nicht aktualisiert werden.",
          fr: "Impossible de mettre à jour le catalogue de chants.", it: "Impossibile aggiornare il catalogo dei brani.",
        })[getActiveLanguage()]}</p>
        {catalogStatus === "failed" && <button type="button" className="button button-secondary" onClick={e => {
          catalogRetry.current = e.currentTarget.closest("section");
          catalogRetry.current?.focus({ preventScroll: true });
          void refreshSongCatalog();
        }}>
          {({ en: "Retry song catalog", de: "Liedkatalog erneut laden", fr: "Recharger le catalogue", it: "Ricarica il catalogo" })[getActiveLanguage()]}
        </button>}
      </section>}
      {hasSongSequence && <EventSongSequence reviewMissing={canManage && catalogStatus === "ready"} onShowCue={(index, trigger) => agendaNavigator.current?.show(index, trigger)} viewerContactId={detailsEvent.viewerAgendaContactId} positions={detailsEvent.positions} key={departmentId + ":" + detailsEvent.id} title={detailsEvent.title}
        departmentId={departmentId} localFiles={Boolean(worshipFileAccess)} importedFiles={canViewChurchToolsArrangementFiles}
        context={[formatEventDate(detailsEvent.eventDate), eventTimeLabel(detailsEvent), departmentTimeZone, detailsEvent.location, detailsEvent.room].filter(Boolean).join(" · ")}
        plan={detailsEvent.timePlan ?? []}
        contacts={contacts} openPerson={onOpenStaffProfile}
        songs={sequenceSongs} timeAt={detailsItemTime} openSong={(id, arrangementId, cue) => openServiceSong(detailsEvent.id, id, arrangementId, false, undefined, cue)} />}
      <EventPositionStaffNotes drafts={roleNoteDrafts} onLinks={setNoteLinks} key={JSON.stringify([departmentId, accountId, detailsEvent.id, canManage, detailsEvent.positions?.map(slot => [slot.category, slot.name, slot.staffingRoleId, canManage ? null : slot.contactId])])} csrfToken={csrfToken} event={detailsEvent} departmentId={departmentId} canManage={canManage} />{Boolean(detailsEvent.timePlan?.length || detailsEvent.agendaTitle) && <section id="event-detail-agenda" tabIndex={-1} className="event-details-section"><div className="service-planning-heading"><EventAgendaTitle key={detailsEvent.id} event={detailsEvent} departmentId={departmentId} csrfToken={csrfToken}
        canRename={canManageAgenda}
        onChanged={title => {
          const update = (event: ServiceEvent) => event.id === detailsEvent.id || event.sharedAgendaSourceId === detailsEvent.id
            ? { ...event, agendaTitle: title ?? undefined } : event;
          setDetailsEvent(current => current && update(current));
          setEvents(current => current.map(update));
        }} onConflict={() => void loadEvents()} /><div className="form-actions">
        {canManageAgenda && !detailsEvent.timePlan?.some(item => item.songRestricted) && <EventAgendaDelete key={detailsEvent.id}
          eventId={detailsEvent.id} departmentId={departmentId} csrfToken={csrfToken}
          onConflict={() => void loadEvents()} onDeleted={() => {
            const clear = (event: ServiceEvent) => event.id === detailsEvent.id || event.sharedAgendaSourceId === detailsEvent.id
              ? { ...event, timePlan: [], agendaTitle: undefined } : event;
            setDetailsEvent(current => current && clear(current));
            setEvents(current => current.map(clear));
            onNotice(translate("events.agendaDeleted"));
          }} />}{Boolean(detailsEvent.timePlan?.length) && <><button className="button button-secondary" type="button" onClick={() => void copyServicePlanLink(detailsEvent.id)}><Link2 size={15} />Copy plan link</button><button className="button button-secondary" type="button" onClick={() => printRunSheet(detailsEvent)}><Printer size={15} />Print run sheet</button>
      {eventsDepartmentId === departmentId && <button className="button button-secondary" type="button" onClick={() => void downloadRunSheetPdf(detailsEvent)}><Download size={15} />Download agenda PDF</button>}
      {eventsDepartmentId === departmentId && <button className="button button-secondary" type="button" onClick={() => downloadRunSheetCsv([detailsEvent])}><Download size={15} />{({ en: "Run sheet", de: "Ablaufplan", fr: "Déroulé", it: "Scaletta" })[getActiveLanguage()]} CSV</button>}
      {canEmailStaff && eventsDepartmentId === departmentId && detailsEvent.agendaStatus?.locked && !detailsEvent.cancelledAt &&
        canEmailAssignedStaff([detailsEvent], contacts) && <button className="button button-secondary" type="button"
          onClick={() => setStaffAgendaRequestId(previous => (previous ?? 0) + 1)}><Mail size={15} />{translate("events.staffMailAgendaAction")}</button>}
      {eventsDepartmentId === departmentId && detailsEvent.timePlan?.some(item => item.songId && !item.songRestricted) && <button className="button button-secondary" type="button" onClick={() => {
        if (!allowEventClose()) return;
        setWorshipAgendaEventId(detailsEvent.id);
        setDetailsEvent(null); setAttachmentNavigation(null);
        setIsWorshipLibraryOpen(true);
      }}><Music2 size={15} />{translate("events.agendaSongs")}</button>}
      {canManage && <button className="button button-secondary" type="button" onClick={() => {
        if (!allowEventClose()) return;
        setNewWorshipTemplate(templateFromServiceAgenda(detailsEvent));
        setDetailsEvent(null); setAttachmentNavigation(null);
        setIsWorshipLibraryOpen(true);
      }}>Save as template</button>}</>}</div></div>
      {eventsDepartmentId === departmentId && !detailsEvent.cancelledAt && Boolean(detailsEvent.timePlan?.length) &&
        <ServiceProjectionExports key={departmentId + ":" + detailsEvent.id} event={projectionEvent ?? detailsEvent} departmentId={departmentId}
          songs={worshipSongsDepartment === departmentId ? worshipSongs : []} useChurchToolsFiles={canViewChurchToolsArrangementFiles} />}
      {!detailsEvent.cancelledAt && <LiveRunSheet noteView={noteView(detailsEvent)} openSong={(id, arrangementId, cue) => openServiceSong(detailsEvent.id, id, arrangementId, false, undefined, cue)} songs={worshipSongsDepartment === departmentId && eventsDepartmentId === departmentId ? worshipSongs : []} openPerson={onOpenStaffProfile} key={departmentId + ":" + detailsEvent.id} event={detailsEvent} contacts={contacts} timeZone={departmentTimeZone}
        departmentId={departmentId} csrfToken={csrfToken} canManage={canManage} />}
      {Boolean(detailsEvent.timePlan?.length) && <RunSheetTimingReview event={detailsEvent}
        show={(index, trigger) => agendaNavigator.current?.show(index, trigger, "timing")} />}
      {Boolean(detailsEvent.timePlan?.length) && <EventAgendaGroupNotes draftState={teamDraft}
        reminders={canManage && canEmailStaff && !rosterMail && !detailsEvent.cancelledAt && eventsDepartmentId === departmentId
          ? { positions: detailsEvent.positions ?? [], eligible: pendingStaffIndexes(detailsEvent, contacts), prepare: slots => reminderComposer.current?.(slots) } : undefined}
        navigatorRef={agendaNavigator} noteView={noteView(detailsEvent)} key={`${departmentId}:${detailsEvent.id}:${detailsEvent.sharedAgendaSourceId ?? ""}:${detailsEvent.cancelledAt ?? ""}:${detailsEvent.agendaStatus?.locked ? "locked" : "draft"}`}
        eventId={detailsEvent.id} departmentId={departmentId} csrfToken={csrfToken} t={translateEventText}
        title={detailsEvent.agendaTitle || detailsEvent.title}
        context={[detailsEvent.cancelledAt && translateEventText("Cancelled"), detailsEvent.agendaTitle && detailsEvent.title,
          formatEventDate(detailsEvent.eventDate), eventTimeLabel(detailsEvent), departmentTimeZone, detailsEvent.location, detailsEvent.room].filter(Boolean).join(" · ")}
        rows={detailsEvent.timePlan!.map((item, index) => {
        const song = !item.songRestricted && worshipSongsDepartment === departmentId && eventsDepartmentId === departmentId
          ? worshipSongs.find(candidate => candidate.id === item.songId) : undefined;
        const arrangement = planArrangement(song, item.arrangementUnavailable ? null : item.arrangementId);
        const { chart, audio } = rehearsalLinks(song, arrangement);
        const section = servicePlanSectionHeading(detailsEvent.timePlan!, index) || undefined;
        const time = detailsItemTime(item, index);
        const roles = effectiveServicePlanRoles(item);
        const assignees = servicePlanPeople(item, detailsEvent.positions ?? [], contacts);
        const responsibilityText = servicePlanResponsibilityText(item, role => servicePlanRoleAssignees({ title: item.title, position: role }, detailsEvent.positions ?? [], contacts).map(name => staffingPlaceholder(name) ?? name), detailsEvent.positions);
        const songDetails = song && servicePlanSongDetails(song, arrangement, item.arrangementUnavailable ? null : item.arrangementId, getActiveLanguage());
        const cueUrl = eventsDepartmentId === departmentId && !detailsEvent.cancelledAt && !item.isSectionHeading && !item.songRestricted && item.agendaItemId
          ? serviceCueLinkUrl(window.location.href, departmentId, detailsEvent.id, item.agendaItemId) : null;
        return { itemId: item.agendaItemId, title: visiblePlanTitle(item), section, time, timing: item.timing, isHeading: item.isSectionHeading,
          restricted: item.songRestricted, song: Boolean(item.songId && !item.songRestricted),
          searchDetails: item.songRestricted ? undefined : [item.notes, songDetails, responsibilityText, ...assignees.map(person => person.name)].filter(Boolean).join(" "),
          people: canManage && onOpenStaffProfile && !item.songRestricted && !item.isSectionHeading
            ? assignees.flatMap(({ id, name }) => id ? [{ id, name }] : []) : [],
          staffingIssues: canManage && !item.songRestricted && !item.isSectionHeading ? cueStaffing.issues(roles) : [],
          mine: matchesMyCue(item), roles: item.songRestricted || item.isSectionHeading ? [] : roles,
          duration: item.isSectionHeading ? formatHeadingDuration(detailsHeadingDurations.get(index) ?? 0)
            : item.durationMinutes !== undefined ? `${item.durationMinutes} ${translate("events.minuteSuffix")}` : "",
          item: <><strong>{visiblePlanTitle(item)}</strong>{cueUrl && <button type="button" className="icon-button"
            aria-label={{ en: "Copy cue link", de: "Link zum Ablaufpunkt kopieren", fr: "Copier le lien de l’élément", it: "Copia link alla voce" }[getActiveLanguage()] + " · " + item.title}
            onClick={() => void copyCueLink(cueUrl)}><Link2 size={14} /></button>}{!item.songRestricted && item.notes && <small>{item.notes}</small>}{song && <small><button type="button" className="staffing-person-link" data-no-translate onClick={() => {
            openServiceSong(detailsEvent.id, song.id, item.arrangementUnavailable ? null : arrangement?.id ?? item.arrangementId, false, undefined, item);
          }}>{songDetails}</button>
            {chart && <a className="icon-button" href={chart} target="_blank" rel="noreferrer" title={translate("events.chartLink")}
              aria-label={translate("events.chartLink") + " · " + song.title}><FileMusic size={16} /></a>}
            {audio && <a className="icon-button" href={audio} target="_blank" rel="noreferrer" title={translate("events.audioLink")}
              aria-label={translate("events.audioLink") + " · " + song.title}><Headphones size={16} /></a>}
          </small>}</>,
          responsibility: <><CueRoleAssignments item={item} positions={detailsEvent.positions ?? []} contacts={contacts}
            linkRoles={cueStaffing.links} openPerson={onOpenStaffProfile} />
            {responsibilityText && <small>{responsibilityText}</small>}</>,
        };
      })} />}</section>}{Boolean(detailsEvent.assetIds?.length) && <p className="event-details-summary">{translate("events.assets").replace("{assets}", resources.filter((resource) => detailsEvent.assetIds!.includes(resource.id)).map((resource) => resource.name).join(", "))}</p>}<div className="form-actions"><button className="button button-secondary" type="button" onClick={() => { if (!allowEventClose()) return; setDetailsEvent(null); setAttachmentNavigation(null); }}>{translate("events.close")}</button>{canManage && !detailsEvent.importedFrom && <button className="button button-primary" type="button" onClick={() => { if (!allowEventClose()) return; const event = detailsEvent; setDetailsEvent(null); setAttachmentNavigation(null); openEditModal(event); }}><Pencil size={14} />{translate("events.editEvent").replace("{title}", detailsEvent.title)}</button>}{canManage && !detailsEvent.importedFrom && <button className="button button-secondary" type="button" onClick={() => detailsEvent.cancelledAt ? void restoreEvent(detailsEvent) : openEventCancellation(detailsEvent)}>{detailsEvent.cancelledAt ? "Restore event" : "Cancel event"}</button>}</div></section></div>}
      {cancellationEvent && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeEventCancellation(); }}>
        <section className="modal" role="dialog" aria-modal="true" aria-labelledby="cancel-event-title">
          <div className="modal-heading">
            <div><h2 id="cancel-event-title">{translateModuleText("Cancel gathering", eventTranslations, getActiveLanguage())}</h2><p>{cancellationEvent.title} · {formatEventDate(cancellationEvent.eventDate)}</p></div>
            <button className="icon-button" type="button" aria-label={translate("events.closeDialog")} onClick={closeEventCancellation} disabled={cancellationSaving}><X size={19} /></button>
          </div>
          <form onSubmit={(event) => void submitEventCancellation(event)}>
            {cancellationEvent.seriesId && <label>{translateModuleText("Cancel", eventTranslations, getActiveLanguage())}
              <select name="scope" value={cancelScope} disabled={cancellationSaving || !cancelSnapshot.length}
                onChange={change => { setCancelScope(change.currentTarget.value as typeof cancelScope); setCancellationError(""); }}>
                <option value="single">{translateModuleText("This gathering", eventTranslations, getActiveLanguage())}</option>
                <option value="following">{translateModuleText("This and following gatherings", eventTranslations, getActiveLanguage())}</option>
                <option value="all">{translateModuleText("All gatherings in this series", eventTranslations, getActiveLanguage())}</option>
              </select>
            </label>}
            <section className="cancellation-review">
              <strong>{{ en: "Dates to cancel", de: "Abzusagende Termine", fr: "Dates à annuler", it: "Date da annullare" }[getActiveLanguage()]} ({cancellationDates.length})</strong>
              <ol style={{ maxHeight: "24vh", overflowY: "auto" }}>{cancellationDates.map(item => <li key={item.id} data-no-translate>
                {formatEventDate(item.eventDate)} · {eventTimeLabel(item)} · {item.title}
                {Boolean(item.registrationWaitlistCount) && <strong className="cancellation-waitlist-count"> · {waitingLabel()} ({item.registrationWaitlistCount})</strong>}
                {Boolean(item.registrationCount) && <strong className="cancellation-registration-count"> · {item.registrationCount} {translate("events.registered")}</strong>}
              </li>)}</ol>
              <CancellationImpact affected={cancellationDates} directory={staffNames} swaps={positionSwaps} />
              {!cancellationReady && cancelSnapshot.length > 0 && <p role="alert">{{ en: "Refresh the schedule to review eligible dates.", de: "Terminplan aktualisieren und Termine prüfen.",
                fr: "Actualisez le planning pour vérifier les dates.", it: "Aggiorna il calendario per verificare le date." }[getActiveLanguage()]}</p>}
            </section>
            <label>{translateModuleText("Cancellation reason", eventTranslations, getActiveLanguage())}
              <textarea name="reason" required maxLength={1000} rows={3} aria-describedby="cancel-event-help" />
            </label>
            <p id="cancel-event-help">{translateModuleText("The reason is included in cancellation notices.", eventTranslations, getActiveLanguage())}</p>
            {cancellationError && <p role="alert">{cancellationError}</p>}
            <div className="form-actions">
              <button className="button button-secondary" type="button" onClick={closeEventCancellation} disabled={cancellationSaving}>{translate("events.close")}</button>
              <button className="button button-primary" type="submit" disabled={cancellationSaving || !cancellationReady}>{translateModuleText("Confirm cancellation", eventTranslations, getActiveLanguage())}</button>
            </div>
          </form>
        </section>
      </div>}
      {isModalOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && closeEventEditor()}><section className="modal event-modal" role="dialog" aria-modal="true" aria-labelledby="event-modal-title"><div className="modal-heading"><div><span className="eyebrow">{translate("events.scheduleFormEyebrow")}</span><h2 id="event-modal-title">{translate(editingEvent ? "events.editGathering" : "events.addGathering")}</h2><p>{translate("events.gatheringFormHelp")}</p></div><button className="icon-button" type="button" aria-label={translate("events.closeDialog")} onClick={closeEventEditor}><X size={19} /></button></div>
        {editingEvent && eventsDepartmentId === departmentId && !editingEvent.cancelledAt &&
          (editingEvent.canViewAttachments || (canManage && editingEvent.canManageAttachments)) &&
          <ServiceEventFilesPanel key={departmentId + ":" + editingEvent.id} departmentId={departmentId} csrfToken={csrfToken}
            eventId={editingEvent.id} canManage={Boolean(canManage && editingEvent.canManageAttachments)}
            savedDate={formatEventDate(editingEvent.eventDate)} />}
        {editingEvent && canManage && calendarIndex && eventsDepartmentId === departmentId && !editingEvent.cancelledAt &&
          <EventCalendarCreate key={"calendar:" + departmentId + ":" + editingEvent.id} event={editingEvent}
            departmentId={departmentId} csrfToken={csrfToken} index={calendarIndex} onRefresh={() => setCalendarRefresh(n => n + 1)} />}
        {editingEvent && canEmailStaff && eventsDepartmentId === departmentId && !isLoading && !loadError &&
          !editingEvent.cancelledAt && canEmailAssignedStaff([editingEvent], contacts) &&
          <ServiceStaffEmail key={"mail:" + departmentId + ":" + editingEvent.id} event={editingEvent}
            events={[editingEvent]} contacts={contacts} departmentId={departmentId} csrfToken={csrfToken} fromEditor />}
        <form key={editingEvent?.id ?? "new-event"} onSubmit={saveEvent}>{availablePlanTemplates.length > 0 && <PlanTemplatePicker qualifications={volunteerQualifications} allDay={isAllDay} templates={availablePlanTemplates} positions={positions} editing={Boolean(editingEvent)} itemCount={timePlan.length} locked={Boolean(editingEvent?.agendaStatus?.locked)} applied={selectedPlanTemplateId} onApply={applyServicePlanTemplate} />}
        <label>{translate("events.titleField")}<input name="title" autoFocus required maxLength={160} defaultValue={editingEvent?.title ?? ""} placeholder={translate("events.titlePlaceholder")} /></label>
        <div className="form-row"><label>{translate("events.typeField")}<select name="kind" defaultValue={editingEvent?.kind ?? "service"}>{eventKinds.map((kind) => <option value={kind.value} key={kind.value}>{translate(kind.label)}</option>)}</select></label><label>{translate("events.locationBuilding")}<input name="location" required maxLength={160} value={draftLocation} onChange={event => setDraftLocation(event.target.value)} placeholder={translate("events.locationPlaceholder")} /></label><label>{translate("events.roomField")}<input maxLength={160} value={room} onChange={(event) => setRoom(event.target.value)} placeholder={translate("events.roomPlaceholder")} /></label></div>
        <ServiceResponsiblePeopleFields contacts={contacts} ids={localResponsibleContactIds} onChange={setLocalResponsibleContactIds}
          help={translate("events.localResponsiblePeopleHint")}>
          {archivedRemovals.length > 0 && (seriesEditScope === "single" || changingPeople) && <label key={seriesEditScope + JSON.stringify(archivedRemovals)} className="event-all-day-toggle">
            <input type="checkbox" name="removeArchivedResponsibles" />
            <span>{{ en: "Remove archived local contacts on save", de: "Archivierte lokale Kontakte beim Speichern entfernen", fr: "Retirer les contacts locaux archivés à l’enregistrement", it: "Rimuovi i contatti locali archiviati al salvataggio" }[getActiveLanguage()]} ({archivedRemovals.reduce((sum, item) => sum + item.count, 0)})</span>
            {seriesEditScope !== "single" && <small>{{ en: "Affected gatherings", de: "Betroffene Anlässe", fr: "Événements concernés", it: "Eventi interessati" }[getActiveLanguage()]} · {archivedRemovals.length}</small>}
          </label>}
          {editingEvent && (() => {
            const localIds = new Set(localResponsibleIdsForEdit(editingEvent));
            const syncedIds = responsibleIdsForEvent(editingEvent).filter(id => !localIds.has(id));
            const syncManagedNames = responsiblePeople({ ...editingEvent, responsibleContactIds: syncedIds, archivedResponsibles: { local: 0, synced: editingEvent.archivedResponsibles?.synced ?? 0 } }, staffNames, unavailableLabel)
              .map(person => person.name);
            return syncManagedNames.length ? <small>ChurchTools-synced: {syncManagedNames.join(", ")}</small> : null;
          })()}
        </ServiceResponsiblePeopleFields>
        <ServiceStaffingDelegationField value={delegateStaffingByDefault} onChange={setDelegateStaffingByDefault} />
        <div className="form-row event-time-row"><label>{translate("events.dateField")}<input type="date" name="eventDate" required value={draftEventDate}
          onChange={(event) => setDraftEventDate(event.target.value)} /></label>{!isAllDay && <><label>{translate("events.startsAt")}<input type="time" name="startTime" required value={draftClock.startTime} onChange={e => setDraftClock({ ...draftClock, startTime: e.target.value })} /></label><label>{translate("events.endsAt")} <span className="optional-label">{translate("events.optional")}</span><input type="time" name="endTime" value={draftClock.endTime} onChange={e => setDraftClock({ ...draftClock, endTime: e.target.value })} />
          {draftClock.startTime && draftClock.endTime && draftClock.endTime < draftClock.startTime && <small role="status">
            {{ en: "Ends the next day", de: "Endet am Folgetag", fr: "Se termine le lendemain", it: "Termina il giorno successivo" }[getActiveLanguage()]}
          </small>}</label></>}</div>
        <label className="event-all-day-toggle"><input type="checkbox" name="isAllDay" checked={isAllDay} onChange={(event) => setIsAllDay(event.target.checked)} />{translate("events.allDay")}</label>
        <EventDescriptionEditor name="description" label={translate("events.descriptionField")}
          placeholder={translate("events.descriptionPlaceholder")} value={descriptionDraft.value} formatted={descriptionDraft.formatted}
          referenceLabels={draftReferenceLabels}
          onChange={value => setDescriptionDraft(current => ({ ...current, value }))}
          onFormattedChange={(formatted, value) => setDescriptionDraft({ formatted, value })}
          renderReferencePicker={onInsert => <EventDescriptionReferencePicker departmentId={departmentId} onInsert={onInsert} />} />
        <section className="service-planning-section event-registration-settings"><div className="service-planning-heading"><div><h3>{translate("events.publicRegistrationTitle")}</h3><p>{translate("events.publicRegistrationHelp")}</p></div></div><label className="event-registration-toggle"><input type="checkbox" name="registrationEnabled" defaultChecked={editingEvent?.registrationEnabled ?? false} /><span>{translate("events.organizerRegistrationPublicLink")}</span></label><label>{translate("events.capacity")} <span className="optional-label">{translate("events.capacityOptional")}</span><input type="number" name="registrationCapacity" min="1" max="100000" step="1" defaultValue={editingEvent?.registrationCapacity ?? ""} placeholder={translate("events.noLimit")} /></label>{editingEvent?.registrationToken && <p className="event-registration-existing-link">{translate("events.currentRegistrationLink")}: <code>{window.location.origin}/register/{editingEvent.registrationToken}</code></p>}</section>
        {!editingEvent && <ServiceRecurrence start={draftEventDate} interval={recurrenceInterval} onInterval={setRecurrenceInterval}
          review={eventsDepartmentId === departmentId && !isLoading && !loadError && canManage ? { departmentId, csrfToken, staffNames, events, qualifications: volunteerQualifications, draft: { ...draftClock, isAllDay, room, location: draftLocation, positions: positions.filter(position => position.name.trim()), assetIds } } : undefined} />}
        {editingEvent?.seriesId && <label className="event-series-update">
          <span>{translateModuleText("Apply changes to", eventTranslations, getActiveLanguage())}</span>
          <select value={seriesEditScope} onChange={(event) => setSeriesEditScope(event.target.value as typeof seriesEditScope)}>
            <option value="single">{translateModuleText("This gathering", eventTranslations, getActiveLanguage())}</option>
            <option value="following">{translateModuleText("This and following gatherings", eventTranslations, getActiveLanguage())}</option>
            <option value="all">{translateModuleText("All gatherings in this series", eventTranslations, getActiveLanguage())}</option>
          </select>
        </label>}
        {editingEvent?.seriesId && seriesEditScope !== "single" && <fieldset key={editingEvent.id + seriesEditScope}>
          <legend>{({ en: "Series changes", de: "Serienänderungen", fr: "Modifications de la série", it: "Modifiche alla serie" })[getActiveLanguage()]}</legend>
          <details className="series-date-preview">
            <summary>{({ en: "Affected dates in this schedule", de: "Betroffene Termine in diesem Plan", fr: "Dates concernées dans ce planning", it: "Date interessate in questo calendario" })[getActiveLanguage()]} · {seriesPreview.length}</summary>
            <ol>
              {seriesPreview.map(({ item, moved }) => <li key={item.id}>
                <time dateTime={item.eventDate}>{item.eventDate}</time>
                {moved && <> → <time dateTime={moved}>{moved}</time></>} · {item.title}
                {item.cancelledAt || item.importedFrom ? <> · {({ en: "Blocks series changes", de: "Blockiert Serienänderungen", fr: "Bloque la modification de la série", it: "Impedisce la modifica della serie" })[getActiveLanguage()]}</>
                  : item.agendaStatus?.locked || item.sharedAgendaSourceId ? <> · {({ en: "Plan protected", de: "Ablauf geschützt", fr: "Programme protégé", it: "Programma protetto" })[getActiveLanguage()]}</> : null}
              </li>)}
            </ol>
          </details>
          {!editingEvent.agendaStatus?.locked && !editingEvent.sharedAgendaSourceId && <label className="event-series-update">
            <input type="checkbox" name="replaceSeriesAgenda" />
            {({
              en: "Replace the service plan and songs on all selected dates with this plan",
              de: "Ablauf und Lieder an allen ausgewählten Terminen durch diesen Ablauf ersetzen",
              fr: "Remplacer le déroulement et les chants de toutes les dates sélectionnées par ce programme",
              it: "Sostituisci il programma e i canti di tutte le date selezionate con questo programma",
            })[getActiveLanguage()]}
          </label>}
          <label className="event-series-update">
            <input type="checkbox" name="replaceSeriesStaffing" />
            {({
              en: "Replace staffing on all selected dates with this roster",
              de: "Diensteinteilung an allen ausgewählten Terminen durch diesen Plan ersetzen",
              fr: "Remplacer les affectations de toutes les dates sélectionnées par cette équipe",
              it: "Sostituisci gli incarichi di tutte le date selezionate con questa squadra",
            })[getActiveLanguage()]}
          </label>
          <small>{({
            en: "Leave unchecked to change staffing only for this gathering. Replacing can overwrite individual assignments and open roles on other dates.",
            de: "Ohne Häkchen änderst du die Dienste nur für diesen Anlass. Beim Ersetzen können individuelle Zuteilungen und offene Dienste an anderen Terminen überschrieben werden.",
            fr: "Sans cette option, seules les affectations de cet événement changent. Le remplacement peut écraser les affectations et les postes libres des autres dates.",
            it: "Se non selezioni questa opzione, cambiano solo gli incarichi di questo evento. La sostituzione può sovrascrivere incarichi e posti liberi nelle altre date.",
          })[getActiveLanguage()]}</small>
        </fieldset>}
        <section className="service-planning-section"><div className="service-planning-heading"><div><h3>{translate("events.assetsHeading")}</h3><p>{translate("events.assetsDescription")}</p></div></div>{resources.length ? <div className="service-asset-list">{resources.map((resource) => <label key={resource.id}><input type="checkbox" checked={assetIds.includes(resource.id)} onChange={(event) => setAssetIds((current) => event.target.checked ? [...current, resource.id] : current.filter((id) => id !== resource.id))} /><span>{resource.name}<small>{resource.category}{resource.location ? " · " + resource.location : ""}</small></span></label>)}</div> : <p className="service-planning-empty">{translate("events.noAssets")}</p>}</section>
        <section className="service-planning-section"><div className="service-planning-heading"><div><h3>{translate("events.positionsHeading")}</h3><p>{translate("events.positionsDescription")}</p></div><button className="button button-secondary" type="button" disabled={positions.length >= 40} onClick={() => setPositions((current) => [...current, { name: "" }])}><Plus size={14} />{translate("events.addPosition")}</button></div>
          <MissingRunSheetRoles plan={timePlan} positions={positions} catalog={staffingRoleCatalog} onChange={setPositions}
            onRelink={editingEvent?.agendaStatus?.locked || editingEvent?.sharedAgendaSourceId || editingEvent?.importedFrom || editingEvent?.cancelledAt ? undefined : setTimePlan} />
          <StaffingRoleSlotCounts roles={staffingRoleCatalog.roles} positions={positions} onApply={setEventStaffingCount} />
          {draftRoleCandidates.incomplete && <p role="status">{translate(draftRoleCandidates.loading ? "events.strictGroupsLoading" : "events.strictGroupsUnavailable")} {!draftRoleCandidates.loading && <button type="button" onClick={draftRoleCandidates.retry}>{translate("events.strictGroupsRetry")}</button>}</p>}
          {positions.length ? <div className="service-position-list">{positions.map((position, index) => <div className="service-position-row" key={index}><StaffingRolePicker roles={staffingRoleCatalog.roles} selectedId={position.staffingRoleId} onChange={(role) => updateEventPosition(index, role?.name ?? position.name, role)} /><input aria-label={translate("events.positionNamePlaceholder")} required placeholder={translate("events.positionNamePlaceholder")} value={position.name} onChange={(event) => updateEventPosition(index, event.target.value)} /><input aria-label="Role category" maxLength={80} placeholder="Optional category" value={position.category ?? ""} onChange={(event) => setPositions((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, category: event.target.value } : item))} /><RoleQualificationPicker role={position.name || "#" + (index + 1)} required={position.qualificationIds ?? []}
              qualifications={volunteerQualifications} ready={qualificationsFailed === false}
              onChange={qualificationIds => setPositions(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, qualificationIds } : item))} /><select aria-label={translate("events.assignedPerson")} value={position.contactId ?? ""} onChange={(event) => setPositions((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, contactId: event.target.value || undefined, guestAssigneeName: event.target.value ? undefined : item.guestAssigneeName } : item))}><option value="">{position.guestAssigneeName ? translateEventText("Guest assignment") : translate("events.unassignedPerson")}</option>{eventVolunteerOptions(position)}</select><button className="community-row-action community-row-delete" type="button" aria-label={translate("events.remove")} onClick={() => removeEventPosition(index)}><Trash2 size={15} /></button>
        {!position.contactId && !!position.guestAssigneeName && isRestrictedStaffingRole(position, staffingRoleCatalog.roles) && <div className="service-role-guest">
          <span>{translateEventText("Guest name")}: {position.guestAssigneeName}</span> <button type="button" className="button button-secondary"
            onClick={() => setPositions(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, guestAssigneeName: "" } : item))}>{translate("events.strictGroupsClearGuest")}</button>
        </div>}
        {!position.contactId && !position.churchToolsManaged && !isRestrictedStaffingRole(position, staffingRoleCatalog.roles) && (!position.qualificationIds?.length || position.guestAssigneeName) && <label className="service-role-guest">
          {translateEventText("Guest name")}<input maxLength={160} value={position.guestAssigneeName ?? ""}
            onChange={event => setPositions(current => current.map((item, itemIndex) => itemIndex === index
              ? { ...item, guestAssigneeName: event.target.value } : item))} />
        </label>}
        <label className="service-role-swap"><input type="checkbox" checked={position.swapAllowed !== false}
          onChange={(event) => setPositions((current) => current.map((item, itemIndex) => itemIndex === index
            ? { ...item, swapAllowed: event.target.checked } : item))} />{translate("events.allowRoleSwaps")}</label></div>)}</div> : <p className="service-planning-empty">{translate("events.noPositions")}</p>}</section>
        <EventFactSelectionFields value={factSelection} state={factDefinitions} onChange={setFactSelection} />
        {editingEvent?.sharedAgendaSourceId ? <p>{translate("events.sharedAgendaReadOnly")}</p> : <fieldset className="event-plan-editor-fieldset" disabled={Boolean(editingEvent?.agendaStatus?.locked)}><legend>Run sheet</legend>{editingEvent?.agendaStatus?.locked && <p className="service-planning-empty">This service plan is final and locked. Reopen and unlock it to edit run-sheet items.</p>}<section className="service-planning-section"><div className="service-planning-heading"><div><h3>{translate("events.timePlan")}</h3><p>{translate("events.timePlanDescription")}</p></div><ServicePlanTimingBoundary items={timePlan} onChange={setTimePlan} /><button className="button button-secondary" type="button" onClick={() => setTimePlan((current) => [...current, { title: "" }])}><Plus size={14} />{translate("events.addPlanItemLabel")}</button>
          <button className="button button-secondary" type="button" disabled={timePlan.length >= 100}
            onClick={() => setTimePlan(current => [...current, { title: "", isSectionHeading: true }])}>
            <Plus size={14} />{translate("events.addHeading")}
          </button></div>
          {canManage && eventsDepartmentId === departmentId && !editingEvent?.cancelledAt && !editingEvent?.importedFrom &&
            <><InsertTemplateItems qualifications={volunteerQualifications} templates={availablePlanTemplates} draft={timePlan} positions={positions}
              key={departmentId + ":" + (editingEvent?.id ?? "new")}
              onApply={(plan, slots) => { setTimePlanRaw(plan); setPositions(slots); }} />
            <CopyEventAgenda destination={isAllDay ? undefined : draftClock} positions={positions} draft={timePlan} templateId={selectedPlanTemplateId} key={`${departmentId}:${editingEvent?.id ?? "new"}:${draftEventDate}`} events={events}
              targetId={editingEvent?.id} date={draftEventDate} today={today} formatTime={eventTimeLabel}
              onCopy={(plan, templateId) => { setTimePlanRaw(plan); setSelectedPlanTemplateId(templateId); }} /></>}
          {canManage && eventsDepartmentId === departmentId && worshipSongsDepartment === departmentId &&
            !editingEvent?.cancelledAt && !editingEvent?.importedFrom && !editingEvent?.agendaStatus?.locked &&
            <><ArrangementRepair plan={timePlan} songs={worshipSongs} onApply={setTimePlan} />
            <SongTimingReview plan={timePlan} songs={worshipSongs}
              onExtend={(index, durationMinutes) => setTimePlan(current => current.map((item, i) =>
                i === index ? { ...item, durationMinutes } : item))} />
            <FillSongDurations clock={{ ...draftClock, isAllDay }} plan={timePlan} songs={worshipSongs}
              onFill={updated => setTimePlan(current => current === timePlan ? updated : current)} /></>}
          {!editingEvent?.importedFrom && !editingEvent?.cancelledAt && !editingEvent?.agendaStatus?.locked && timePlan.length > 0 &&
            <FillCueTimes event={{ ...draftClock, isAllDay, timePlan }} apply={times =>
              setTimePlan(current => current !== timePlan ? current : current.map((item, index) => !item.startTime && times.has(index)
                ? { ...item, startTime: times.get(index) } : item))} />}
          {timePlan.length > 0 && <RunSheetTimingReview event={{ ...draftClock, isAllDay, timePlan }}
            songs={worshipSongsDepartment === departmentId ? worshipSongs : []}
            show={(index, trigger) => {
              const field = trigger.form?.querySelector<HTMLInputElement>(`[data-plan-duration="${index}"]`);
              field?.focus({ preventScroll: true });
              field?.scrollIntoView({ block: "center" });
            }}
            onFitAll={editingEvent?.importedFrom || editingEvent?.cancelledAt || editingEvent?.agendaStatus?.locked ? undefined
              : changes => setTimePlan(current => current !== timePlan ? current : current.map((item, index) =>
                changes.has(index) ? { ...item, durationMinutes: changes.get(index) } : item))}
            onFit={editingEvent?.importedFrom || editingEvent?.cancelledAt || editingEvent?.agendaStatus?.locked ? undefined
              : (index, durationMinutes) => setTimePlan(current => current.map((item, i) => i === index ? { ...item, durationMinutes } : item))} />}
          {timePlan.length ? <div className="service-timeplan-list">{timePlan.map((item, index) => item.isSectionHeading
            ? <div className="service-timeplan-item service-timeplan-heading" key={item.agendaItemId ?? index} {...runSheetOrdering.row(index)}>
                <ServicePlanHeadingEditor item={item} duration={draftHeadingDurations.get(index) ?? 0}
                  onChange={patch => setTimePlan(current => current.map((entry, position) => position === index ? { ...entry, ...patch } : entry))} />
                <div className="service-timeplan-order">
                  <RunSheetRowActions index={index} item={item} ordering={runSheetOrdering} />
                  <button className="community-row-action" type="button" aria-label={translate("events.moveItemUp")}
                    disabled={index === 0} onClick={() => runSheetOrdering.move(index, -1)}><ArrowUp size={14} /></button>
                  <button className="community-row-action" type="button" aria-label={translate("events.moveItemDown")}
                    disabled={index === timePlan.length - 1} onClick={() => runSheetOrdering.move(index, 1)}><ArrowDown size={14} /></button>
                  <button className="community-row-action community-row-delete" type="button" aria-label={translate("events.removeTimePlanItem")}
                    onClick={() => setTimePlan(current => current.filter((_, position) => position !== index))}><Trash2 size={14} /></button>
                </div>
              </div>
            : <div className="service-timeplan-item" key={item.agendaItemId ?? index}><div className="service-timeplan-row" {...runSheetOrdering.row(index)}><input className="service-timeplan-notes" aria-label="Section (optional)" placeholder="Section (optional)" maxLength={80} value={item.section ?? ""} onChange={(event) => setTimePlan((current) => current.map((entry, itemIndex) => itemIndex === index ? { ...entry, section: event.target.value } : entry))} /><PlanSongPicker item={item} songs={worshipSongs} onChoose={(song, version, keep) => setTimePlan(current => current.map((entry, itemIndex) => itemIndex === index ? { ...entry, ...servicePlanSongPatch(entry, song, version, worshipSongs.find(previous => previous.id === entry.songId), keep) } : entry))} />{item.songId && <PlanArrangementPicker item={item}
              song={worshipSongsDepartment === departmentId ? worshipSongs.find(song => song.id === item.songId) : undefined}
              onChange={patch => setTimePlan(current => current.map((entry, itemIndex) => itemIndex === index ? { ...entry, ...patch } : entry))} />}<input aria-label={translate("events.timePlanItemLabel")} readOnly={item.songRestricted} required placeholder={translate("events.timePlanItemLabel")} value={item.title} onChange={(event) => setTimePlan((current) => current.map((entry, itemIndex) => itemIndex === index ? { ...entry, title: event.target.value } : entry))} /><input aria-label={translate("events.startTime")} type="time" value={item.startTime ?? ""} onChange={(event) => setTimePlan((current) => current.map((entry, itemIndex) => itemIndex === index ? { ...entry, startTime: event.target.value || undefined } : entry))} /><input data-plan-duration={index} aria-label={translate("events.durationInMinutes")} type="number" min={item.songId || item.songRestricted ? 0 : 1} max="1440" placeholder={translate("events.minutes")} value={item.durationMinutes ?? ""} onChange={(event) => setTimePlan((current) => current.map((entry, itemIndex) => itemIndex === index ? { ...entry, durationMinutes: event.target.value ? Number(event.target.value) : undefined } : entry))} /><div className="service-timeplan-order"><RunSheetRowActions index={index} item={item} ordering={runSheetOrdering} /><button className="community-row-action" type="button" aria-label={translate("events.moveItemUp")} disabled={index === 0} onClick={() => setTimePlan((current) => { const next = [...current]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; return next; })}><ArrowUp size={14} /></button><button className="community-row-action" type="button" aria-label={translate("events.moveItemDown")} disabled={index === timePlan.length - 1} onClick={() => setTimePlan((current) => { const next = [...current]; [next[index], next[index + 1]] = [next[index + 1], next[index]]; return next; })}><ArrowDown size={14} /></button><button className="community-row-action community-row-delete" type="button" aria-label={translate("events.removeTimePlanItem")} disabled={item.songRestricted} onClick={() => setTimePlan((current) => current.filter((_, itemIndex) => itemIndex !== index))}><Trash2 size={14} /></button></div><input className="service-timeplan-notes" aria-label={translate("events.timePlanNotes")} readOnly={item.songRestricted} placeholder={`${translate("events.itemNotes")} (${translate("events.optional").toLowerCase()})`} value={item.notes ?? ""} onChange={(event) => setTimePlan((current) => current.map((entry, itemIndex) => itemIndex === index ? { ...entry, notes: event.target.value } : entry))} /></div><UseArrangementDuration item={item} songs={worshipSongs}
            onUse={durationMinutes => setTimePlan(current => current.map((entry, itemIndex) => itemIndex === index ? { ...entry, durationMinutes } : entry))} />
            <ServicePlanResponsibilityEditor item={item} contacts={contacts} roles={positions} onChange={(patch) => setTimePlan((current) => current.map((entry, itemIndex) => itemIndex === index ? { ...entry, ...patch } : entry))} /></div>)}</div> : <p className="service-planning-empty">{translate("events.buildTimePlan")}</p>}</section></fieldset>}
        {!editingEvent && <SaveEventDraftTemplate departmentId={departmentId} csrfToken={csrfToken} onSaved={() => void refreshWorshipLibrary()}
          buildDraft={(form, name, calendarId) => {
            const draft = eventPayload(form, descriptionDraft);
            if (!draft.title) throw new Error(translate("events.templateDraftNeedsTitle"));
            if (draft.endTime && draft.endTime === draft.startTime) throw new Error(translate("events.templateDraftTime"));
            return templateFromEventDraft({ ...draft, ...factSelection, localResponsibleContactIds,
              positions: positions.filter(position => position.name.trim()), timePlan: timePlan.filter(item => item.title.trim()),
            }, name, calendarId);
          }} />}
        {eventSaveError && <p role="alert" className="event-save-error">{eventSaveError}</p>}
        <div className="form-actions"><button className="button button-secondary" type="button" onClick={closeEventEditor}>{translate("events.cancel")}</button><button className="button button-primary" type="submit" disabled={isSaving}><Check size={16} /> {isSaving ? translate("events.saving") : translate(editingEvent ? "events.saveChanges" : "events.addToSchedule")}</button></div>
      </form></section></div>}
      {attendanceEvent && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && !attendanceSaving && setAttendanceEvent(null)}><section className="modal attendance-modal" role="dialog" aria-modal="true" aria-labelledby="attendance-modal-title"><div className="modal-heading"><div><span className="eyebrow">{translate("events.serviceRecord")}</span><h2 id="attendance-modal-title">{translate("events.recordAttendanceTitle")}</h2><p>{attendanceEvent.title} · {formatEventDate(attendanceEvent.eventDate)}</p></div><button className="icon-button" type="button" aria-label={translate("events.closeDialog")} disabled={attendanceSaving} onClick={() => setAttendanceEvent(null)}><X size={19} /></button></div><form onSubmit={(event) => void saveAttendance(event)}>
        {countConflict !== undefined && <div className="attendance-conflict" role="alert">
          <p>{changedCount} · {translate("events.adults")} {countConflict?.adults ?? "—"} · {translate("events.children")} {countConflict?.children ?? "—"}</p>
          <button type="button" className="button button-secondary" onClick={() => {
            setExpectedAttendance(countConflict);
            setAttendanceAdults(String(countConflict?.adults ?? 0));
            setAttendanceChildren(String(countConflict?.children ?? 0));
            setCountConflict(undefined);
          }}>{useSavedCount}</button>
          <button type="button" className="button button-secondary" onClick={() => {
            setExpectedAttendance(countConflict);
            setCountConflict(undefined);
          }}>{keepCount}</button>
          {mergeCounts && <button type="button" className="button button-secondary merge-attendance" onClick={() => {
            setExpectedAttendance(countConflict);
            setAttendanceAdults(mergeCounts.adults);
            setAttendanceChildren(mergeCounts.children);
            setCountConflict(undefined);
          }}>
            {{ en: "Combine changes", de: "Änderungen kombinieren", fr: "Combiner les modifications", it: "Combina le modifiche" }[getActiveLanguage()]}
            {" · "}{translate("events.adults")} {mergeCounts.adults} · {translate("events.children")} {mergeCounts.children}
          </button>}
        </div>}
        <div className="form-row"><label>{translate("events.adults")}<input type="number" min="0" max="100000" step="1" required value={attendanceAdults} disabled={attendanceSaving} onChange={(event) => setAttendanceAdults(event.target.value)} /></label><label>{translate("events.children")}<input type="number" min="0" max="100000" step="1" required value={attendanceChildren} disabled={attendanceSaving} onChange={(event) => setAttendanceChildren(event.target.value)} /></label></div><p className="service-planning-empty">{translate("events.attendancePrompt")}</p><div className="form-actions"><button className="button button-secondary" type="button" disabled={attendanceSaving} onClick={() => setAttendanceEvent(null)}>{translate("events.cancel")}</button><button className="button button-primary" type="submit" disabled={attendanceSaving || countConflict !== undefined}><Check size={16} />{attendanceSaving ? translate("events.savingAttendance") : translate("events.saveAttendance")}</button></div></form></section></div>}
      {checkInEvent && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setCheckInEvent(null)}><section className="modal check-in-modal" role="dialog" aria-modal="true" aria-labelledby="check-in-modal-title"><div className="modal-heading"><div><span className="eyebrow">{translate("events.checkInEyebrow")}</span><h2 id="check-in-modal-title">{translate("events.checkInTitle")}</h2><p>{checkInEvent.title} · {formatEventDate(checkInEvent.eventDate)}</p></div><button className="icon-button" type="button" aria-label={translate("events.closeDialog")} onClick={() => setCheckInEvent(null)}><X size={19} /></button></div><div className="check-in-summary"><strong>{translate("events.checkedInCount").replace("{count}", String(checkIns.length))}</strong><span>{translate("events.firstTimeCount").replace("{count}", String(checkIns.filter((entry) => entry.firstTimeVisitor).length))}</span><span>{translate("events.followUpsNeededCount").replace("{count}", String(checkIns.filter((entry) => entry.followUpStatus === "needed").length))}</span></div><section className="event-registration-roster"><div className="service-planning-heading"><div><h3>{translate("events.eventRegistrations")}</h3><p>{translate("events.registrationCheckInHelp")}</p></div>{registrations.length > 0 && <button className="button button-secondary" type="button" onClick={downloadRegistrationsReport}><Download size={15} />{translate("events.exportRegistrations")}</button>}</div>
        {canManage && !checkInsLoading && !checkInEvent.cancelledAt && !checkInEvent.importedFrom && checkInEvent.eventDate >= today &&
          <EventOrganizerRegistration key={departmentId + ":" + checkInEvent.id} eventId={checkInEvent.id} departmentId={departmentId} csrfToken={csrfToken}
            onRegistered={({ registrations: added, registeredCount, promotedIds }) => {
              const addedIds = new Set(added.map(registration => registration.id));
              const promoted = new Set(promotedIds);
              setRegistrations(current => [...current.filter(registration => !addedIds.has(registration.id))
                .map(item => promoted.has(item.id) && item.status === "waitlisted" ? { ...item, status: "registered" as const } : item), ...added]);
              const updateCount = (event: ServiceEvent) => event.id === checkInEvent.id ? { ...event, registrationCount: registeredCount } : event;
              setEvents(current => current.map(updateCount));
              setCheckInEvent(current => current && updateCount(current));
            }} />}
        {registrations.length ? <div className="check-in-list">{groupRegistrations(registrations).map(({ key, attendees }) => <div key={key}>{attendees[0].partyId && <p><strong>Family registration · {attendees.length} attendees</strong></p>}{attendees.map((registration) => <div className="check-in-row" key={registration.id}><label className="check-in-person"><input type="checkbox" checked={Boolean(registration.checkedInAt)} disabled={registration.status !== "registered"} onChange={(change) => void setRegistrationCheckedIn(registration, change.target.checked)} /><span><strong>{registration.firstName} {registration.lastName}</strong><small>{registrationAttendeeRole(registration) && `${registrationAttendeeRole(registration)} · `}{registration.email} · {translate(registration.status === "waitlisted" ? "events.waitlisted" : registration.status === "cancelled" ? "events.cancelled" : "events.registered")}</small></span></label>{registration.checkedInAt && <span className="event-registration-checked">{translate("events.checkedIn")}</span>}{canManage && registration.status !== "cancelled" && <div className="event-registration-actions">{registration.status === "waitlisted" && <button className="community-row-action" type="button" disabled={registrationActionPending} onClick={() => void manageRegistration(registration, "promote")}>{translate("events.promoteRegistration")}</button>}<button className="community-row-action community-row-delete" type="button" disabled={registrationActionPending || Boolean(registration.checkedInAt)} onClick={() => void manageRegistration(registration, "cancel")}>{translate("events.cancelRegistration")}</button></div>}</div>)}</div>)}</div> : <p className="community-empty">{translate("events.noPublicRegistrations")}</p>}</section><label className="search-field check-in-search"><Search size={16} /><input aria-label={translate("events.searchCheckIns")} placeholder={translate("events.findDirectoryPerson")} value={checkInQuery} onChange={(event) => setCheckInQuery(event.target.value)} /></label>{checkInsLoading ? <p className="community-empty">{translate("events.loadingCheckIns")}</p> : filteredCheckInContacts.length ? <div className="check-in-list">{filteredCheckInContacts.map((person) => { const checkIn = checkIns.find((entry) => entry.contactId === person.id); return <div className="check-in-row" key={person.id}><label className="check-in-person"><input type="checkbox" checked={Boolean(checkIn)} onChange={(event) => void setPersonCheckedIn(person, event.target.checked)} /><span><strong>{person.firstName} {person.lastName}</strong><small>{translate(person.status === "visitor" ? "events.visitor" : "events.member")}</small></span></label>{checkIn && <div className="check-in-controls"><label className="check-in-first-visit"><input type="checkbox" checked={checkIn.firstTimeVisitor} onChange={(event) => void setFirstTimeVisitor(person, event.target.checked)} /><span>{translate("events.firstTime")}</span></label>{checkIn.firstTimeVisitor && <select aria-label={translate("events.checkInFollowUpStatusFor").replace("{name}", `${person.firstName} ${person.lastName}`)} value={checkIn.followUpStatus} onChange={(event) => void setFollowUpStatus(person, event.target.value as ServiceEventCheckIn["followUpStatus"])}><option value="needed">{translate("events.followUpNeeded")}</option><option value="done">{translate("events.followUpComplete")}</option><option value="not_needed">{translate("events.followUpNone")}</option></select>}</div>}</div>; })}</div> : <p className="community-empty">{translate("events.noMatchingPeople")}</p>}<div className="form-actions"><button className="button button-secondary" type="button" onClick={() => setCheckInEvent(null)}>{translate("events.close")}</button></div></section></div>}
      {followUpQueueOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setFollowUpQueueOpen(false)}><section className="modal follow-up-modal" role="dialog" aria-modal="true" aria-labelledby="follow-up-modal-title"><div className="modal-heading"><div><span className="eyebrow">{translate("events.followUpEyebrow")}</span><h2 id="follow-up-modal-title">{translate("events.followUpTitle")}</h2><p>{translate("events.followUpHelp")}</p></div><button className="icon-button" type="button" aria-label={translate("events.closeDialog")} onClick={() => setFollowUpQueueOpen(false)}><X size={19} /></button></div><div className="filter-tabs" role="tablist" aria-label={translate("events.filterFollowUps")}><button className={followUpFilter === "open" ? "filter-tab filter-tab-active" : "filter-tab"} type="button" role="tab" aria-selected={followUpFilter === "open"} onClick={() => setFollowUpFilter("open")}>{translate("events.openFollowUps")} <span>{followUps.filter((item) => item.status === "needed").length}</span></button><button className={followUpFilter === "all" ? "filter-tab filter-tab-active" : "filter-tab"} type="button" role="tab" aria-selected={followUpFilter === "all"} onClick={() => setFollowUpFilter("all")}>{translate("events.allFollowUps")} <span>{followUps.length}</span></button></div>{followUpsLoading ? <p className="community-empty">{translate("events.loadingFollowUps")}</p> : followUps.filter((item) => followUpFilter === "all" || item.status === "needed").length ? <div className="follow-up-list">{followUps.filter((item) => followUpFilter === "all" || item.status === "needed").map((item) => { const rowId = `${item.eventId}:${item.contactId}`; return <form className="follow-up-item" key={rowId} onSubmit={(event) => void saveVisitorFollowUp(event, item)}><div className="follow-up-item-heading"><div><strong>{item.firstName} {item.lastName}</strong><small>{translate("events.firstVisit")} · {formatEventDate(item.eventDate)} · {item.eventTitle}</small></div><select aria-label={translate("events.followUpStatusFor").replace("{name}", `${item.firstName} ${item.lastName}`)} value={item.status} onChange={(event) => setFollowUps((current) => current.map((entry) => `${entry.eventId}:${entry.contactId}` === rowId ? { ...entry, status: event.target.value as VisitorFollowUp["status"] } : entry))}><option value="needed">{translate("events.followUpOpen")}</option><option value="done">{translate("events.followUpCompleted")}</option><option value="not_needed">{translate("events.followUpNone")}</option></select></div><div className="form-row follow-up-fields"><label>{translate("events.assignedTo")}<select value={item.assignedContactId ?? ""} onChange={(event) => setFollowUps((current) => current.map((entry) => `${entry.eventId}:${entry.contactId}` === rowId ? { ...entry, assignedContactId: event.target.value || undefined } : entry))}><option value="">{translate("events.unassignedPerson")}</option>{contacts.filter((person) => person.status === "member").map((person) => <option key={person.id} value={person.id}>{person.firstName} {person.lastName}</option>)}</select></label><label>{translate("events.dueDate")}<input type="date" value={item.dueDate ?? ""} onChange={(event) => setFollowUps((current) => current.map((entry) => `${entry.eventId}:${entry.contactId}` === rowId ? { ...entry, dueDate: event.target.value || undefined } : entry))} /></label></div><label>{translate("events.followUpNote")}<textarea rows={2} maxLength={1000} value={item.note} onChange={(event) => setFollowUps((current) => current.map((entry) => `${entry.eventId}:${entry.contactId}` === rowId ? { ...entry, note: event.target.value } : entry))} placeholder={translate("events.followUpNotePlaceholder")} /></label><div className="follow-up-actions"><button className="button button-secondary" type="submit" disabled={followUpSavingId === rowId}><Check size={15} />{followUpSavingId === rowId ? translate("events.saving") : translate("events.saveFollowUp")}</button></div></form>; })}</div> : <p className="community-empty">{followUpFilter === "open" ? translate("events.noOpenFollowUps") : translate("events.noFollowUps")}</p>}<div className="form-actions"><button className="button button-secondary" type="button" onClick={() => setFollowUpQueueOpen(false)}>{translate("events.close")}</button></div></section></div>}
    </>
    </ModuleTranslationHost>
  );
}

