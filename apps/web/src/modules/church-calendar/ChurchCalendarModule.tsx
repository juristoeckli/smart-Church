import { useServiceTemplateReview } from "./useServiceTemplateReview";
import { flushSync } from "react-dom";
import { CalendarEventChatSettings } from "./CalendarEventChatSettings";
import { CalendarSignupSchedule } from "./CalendarSignupSchedule";
import { CalendarSignupTemplatePicker, type CalendarSignupTemplate } from "./CalendarSignupTemplatePicker";
import { CalendarPersonalSignupPrivacy, CalendarSignupGenerationNote, calendarSignupGenerationReason, clearSignupGroupRequestLabel, signupGenerationNotice, type CalendarSignupGenerationReason } from "./CalendarSignupGeneration";
import { CalendarRemoval } from "./CalendarRemoval";
import { CalendarBookingDecision } from "./CalendarBookingDecision";
import { CalendarDraftResources, type CalendarDraftResource } from "./CalendarDraftResources";
import { CalendarResourceConflicts, calendarResourceConflicts, type CalendarResourceConflict } from "./CalendarResourceConflicts";
import { NewAppointmentImage, SavedAppointmentImage, appointmentImageTypes, appointmentImageUpload, useAppointmentDraftImage } from "./AppointmentImage";
import { CalendarEmailUpdates } from "./CalendarEmailUpdates";
import { CalendarTimeGrid } from "./CalendarTimeGrid";
import { CalendarAppointmentPreview } from "./CalendarAppointmentPreview";
import { CalendarRecurrenceMark, calendarRecurrenceLabel } from "./CalendarRecurrenceMark";
import { CalendarBookingDescription } from "./CalendarBookingDescription";
import { CalendarEmbedCode } from "./CalendarEmbedCode";
import { CalendarPublicAgendas } from "./CalendarPublicAgendas";
import { CalendarTagManager, type CalendarTagDefinition } from "./CalendarTagManager";
import { CalendarTagDescriptionButton, CalendarTagDescriptionDialog, hasCalendarTagDescription } from "./CalendarTagDescription";
import { CalendarMeetingRequests } from "./CalendarMeetingRequests";
import { CalendarInfoScreenManager } from "./CalendarInfoScreenManager";
import { CalendarInitialSeriesAdjustments, duplicateInitialSeriesAdjustments, emptyInitialSeriesAdjustments, initialSeriesAdjustmentsPayload } from "./CalendarInitialSeriesAdjustments";
import { Fragment, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, MapPin, Pencil, Plus, Printer, Repeat2, RotateCcw, Trash2, X } from "lucide-react";
import { checkInAppointmentTarget } from "../../check-in-navigation";
import { dutyLabels } from "./duty-labels";
import { dutyText, matchesAppointment, type DutyFilter } from "./appointment-search";
import { CalendarDutyResponse } from "./CalendarDutyResponse";
import { isGroupAccessChange } from "../../group-access-realtime";
import type { ModuleContext } from "../../module-registry";
import { EventDescription, EventDescriptionEditor } from "../../EventDescription";
import { EventDescriptionReferencePicker, useEventDescriptionReferences } from "../../EventDescriptionReferences";
import { serviceTemplateLabel, serviceTemplatesForCalendar } from "../../service-plan-template-metadata";
import { CalendarResourceRequest } from "./CalendarResourceRequest";
import { privateCalendarBookingPurpose } from "./calendar-resource-booking-copy";
import { CalendarGroupMeeting } from "./CalendarGroupMeeting";
import { GroupMeetingAttendance, type GroupMeetingTarget } from "../check-in/GroupMeetingAttendance";
import "./church-calendar.css";
import { calendarSnapshot } from "./appointment-export";
import { calendarPrintDocument } from "./calendar-print";
import { AppointmentTemplates } from "./AppointmentTemplates";
import { applyAppointmentTemplate, signupDraftFromTemplate, signupSettingsFromDraft, type AppointmentSignupDraft, type AppointmentTemplate } from "./appointment-template-draft";
import { appointmentRecurrenceFromDraft, captureAppointmentTemplateTiming, matchesMonthlyTemplateStart, reviewAppointmentSeriesAdjustments, seriesAdjustmentsFromAppointmentTemplate, timingFromAppointmentTemplate,
  type AppointmentRecurrence, type AppointmentTimingDraft } from "./appointment-template-timing";
import { StaffingRoleSlotCounts } from "../../StaffingRoleSlotCounts";
import { isPastorServiceRole, applyServiceRoleSlotCounts, eventDescriptionPlainText, type CalendarTemplateCreationSettings, type EventDescriptionReference, type PublicRegistrationEvent, type ServiceEvent, type ServicePosition, type StaffingRoleSlotCount, type StaffingRoleSlotDefinition } from "@smart-church/contracts";
import { restrictedStaffingRoleIds, useStaffingRoleCandidates } from "../../staffing-role-candidates";
import { getActiveLanguage, translate, translateFor } from "../../i18n";
import { personalRoleKeys, roleKey } from "../../service-plan-responsibility-ui";
import { PersonalDutyExports } from "../../PersonalDutyExports";
import { cueDate } from "../../live-run-sheet-schedule";
import { scheduledRoleCues } from "../../RunSheetStaffing";
import { staffingIdentityLabels, eventPreachers, withVisiblePastors, eventSearchTerms, matchesTeamStaffing, staffingLabel } from "../../staffing-directory";
import { staffingPlaceholder } from "../../StaffingPerson";
import { canClaimServiceDuty, claimServiceDuty } from "../../service-duty-claim";
import { publicText } from "../../public-translations";
import { calendarRoleCounts, calendarSlotKeys } from "./calendar-role-slots";

type Scope = "community" | "group" | "personal";
type View = "day" | "week" | "month" | "year" | "list";
type Calendar = { id: string; name: string; scope: Scope; groupId: string | null; groupName?: string; ownerUserId: string | null; color: string; sortOrder?: number; isOwner?: boolean; canManage?: boolean; canCreateAppointment?: boolean; allowMemberAppointments?: boolean; defaultServicePlanTemplateId?: string | null; hasPublicFeed?: boolean; canSubscribe?: boolean; hasSubscription?: boolean };
type Frequency = AppointmentTimingDraft["frequency"];
type Recurrence = AppointmentRecurrence;
type EventRegistration = Pick<PublicRegistrationEvent, "registrationState" | "waitlistMode"> & {
  token: string; capacity: number | null; open: boolean; registered: number; waitlisted: number;
};
type LinkedResourceBooking = {
  id: string; name: string; status: string; scope: "series" | "occurrence";
  startsAt?: string; endsAt?: string; locationZone?: string;
  coverage?: "full" | "partial" | "outside" | "unknown";
  leadInMinutes: number; cleanupMinutes: number; timeMismatch?: boolean; canManageStatus?: boolean; canEditLink?: boolean;
};
function serviceTimeLabel(timing: NonNullable<Appointment["serviceTiming"]>, allDay: string) {
  return [timing.date, timing.start ? [timing.start,timing.end].filter(Boolean).join("–") : allDay, timing.timeZone].join(" · ");
}
type MeetingRequestScope = "all" | "mine" | "invitations";
const requestLabels = { pending: "Awaiting response", accepted: "Accepted", declined: "Declined" } as const;
const calendarSearchHint = {
  en: "Title, role, room, equipment or tag",
  de: "Titel, Dienst, Raum, Material oder Tag",
  fr: "Titre, rôle, salle, matériel ou étiquette",
  it: "Titolo, ruolo, sala, attrezzatura o tag",
};
const calendarListSearchText = {
  en: { label: "Search appointments", clear: "Clear search", empty: "No matching appointments", help: "Try another search or clear it to see all appointments in this view." },
  de: { label: "Termine suchen", clear: "Suche löschen", empty: "Keine passenden Termine", help: "Ändere oder lösche die Suche, um Termine in dieser Ansicht zu sehen." },
  fr: { label: "Rechercher des rendez-vous", clear: "Effacer la recherche", empty: "Aucun rendez-vous correspondant", help: "Modifiez ou effacez la recherche pour voir les rendez-vous dans cette vue." },
  it: { label: "Cerca appuntamenti", clear: "Cancella la ricerca", empty: "Nessun appuntamento corrispondente", help: "Modifica o cancella la ricerca per vedere gli appuntamenti in questa vista." },
} as const;
type Appointment = {
  myMeetingResponse?: keyof typeof requestLabels;
  appointmentId: string; occurrenceStartAt: string; occurrenceEndAt: string; originalOccurrenceStartAt?: string; seriesTimeZone?: string | null; timeZone?: string; startsAtUtc?: string | null; timeShifted?: boolean; seriesStartsAt: string; calendarId: string; calendarName: string; calendarScope: Scope;
  groupId?: string | null; title: string; displayTitle?: string; subtitle: string; description: string; descriptionMarkdown?: string | null; allDay: boolean; place: string; url: string;
  internalOnly: boolean; tags: string[]; recurrence: Recurrence | null; linkedEventId: string | null; resourceBookingIds: string[]; canManage: boolean;
  viewStartsAt?: string; viewEndsAt?: string; viewTimeZone?: string;
  reminder?: { minutesBefore?: number; clockTime?: string; clockTimeZone?: string; delivered: boolean } | null;
  resourceBookings?: LinkedResourceBooking[];
  resourceWindow?: { startsAt: string; endsAt: string } | null;
  serviceTiming?: { date: string; start: string | null; end: string | null; timeZone: string; mismatch: "date" | "time" | null };
  openRoles?: string[];
  myDuties?: { name: string; status: "pending" | "accepted" | "declined" | "assigned" }[];
  linkedEventCancelled?: boolean; eventRegistration?: EventRegistration | null;
  imageUrl?: string | null; signupGroupId?: string | null; signupGroupName?: string | null; signupToken?: string | null;
  signupGenerationUnavailable?: CalendarSignupGenerationReason | null;
  responsibleContactId?: string | null; responsiblePersonName?: string | null;
};
type ArchivedAppointment = { appointmentId: string; title: string; startsAt: string; calendarId: string; calendarName: string; calendarScope: Scope; ownerUserId: string | null };
type ExtraDate = { startsAt: string; endsAt: string };
type ChoiceSet = { registrationFormTemplates?: CalendarSignupTemplate[]; signupGroupsAvailable?: boolean; signupSchedulesAvailable?: boolean; groups: Array<{ id: string; name: string }>; signupGroups: Array<{ id: string; name: string; token: string }>; events: CalendarEventChoice[]; resourceBookings: BookingChoice[]; moreBookings?: boolean; servicePlanTemplates: Array<{ id: string; revision?: string; name: string; calendarId?: string | null; sermonSeries?: string; positions: ServicePosition[] }>; staffingRoles?: Array<StaffingRoleSlotDefinition & { onlyAssignFromGroups?: boolean }>; canSelectPeople?: boolean };
type PersonChoice = { id: string; name: string; qualificationIds?: string[] };
type Draft = AppointmentTimingDraft & { calendarId: string; title: string; subtitle: string; description: string; descriptionMarkdown?: string | null; place: string; url: string; internalOnly: boolean; tags: string; linkedEventId: string; resourceBookingIds: string[]; signupGroupId: string; responsibleContactId: string };
const initialDraft = (): Draft => ({ timeZone: "", calendarId: "", title: "", subtitle: "", description: "", startsAt: "", endsAt: "", allDay: false, place: "", url: "", internalOnly: false, tags: "", repeat: false, frequency: "weekly", interval: 1, weekdays: [], weekday: 0, weekOfMonth: 1, endsOn: "", count: "", manualDates: "", linkedEventId: "", resourceBookingIds: [], signupGroupId: "", responsibleContactId: "" });
const namedTimeZones = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
const displayPreferencePrefix = "display-time-zone:";
function validNamedZone(zone: string | undefined) {
  if (!zone || !/^[A-Za-z][A-Za-z0-9_+/-]{0,79}$/.test(zone)) return null;
  try { return new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions().timeZone ?? null; }
  catch { return null; }
}
function displayPreference(state: string) {
  const requested = state.startsWith(displayPreferencePrefix) ? state.slice(displayPreferencePrefix.length) : "";
  return requested === "location" || requested === "device" ? requested : validNamedZone(requested) ?? "appointments";
}
function todayInZone(timeZone: string) {
  const formatter = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", calendar: "iso8601", numberingSystem: "latn" });
  const parts = Object.fromEntries(formatter.formatToParts().map(({ type, value }) => [type,value]));
  return new Date(`${parts.year}-${parts.month}-${parts.day}T12:00:00`);
}
const displayStart = (appointment: Appointment) => appointment.viewStartsAt ?? appointment.occurrenceStartAt;
const weekDays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const pad = (n: number) => String(n).padStart(2, "0");
function dateInput(date: Date) { return `${String(date.getFullYear()).padStart(4, "0")}-${pad(date.getMonth()+1)}-${pad(date.getDate())}`; }
function dateTimeInput(date: Date) { return `${dateInput(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`; }
function monthlyWeekdayParts(date: Date) { const last = new Date(date); last.setDate(last.getDate() + 7); return { weekday: date.getDay(), weekOfMonth: last.getMonth() !== date.getMonth() ? -1 : Math.floor((date.getDate() - 1) / 7) + 1 }; }
function dateFromLocal(value: string) { return new Date(`${value.slice(0,10)}T00:00:00`); }
function dayLabel(date: Date, language: string) { return new Intl.DateTimeFormat(language === "de" ? "de-CH" : language === "fr" ? "fr-CH" : language === "it" ? "it-CH" : "en-GB", { weekday: "short", day: "numeric", month: "short" }).format(date); }
function shiftCalendarMonth(date: Date, months: number) {
  const shifted = new Date(date);
  const day = shifted.getDate();
  shifted.setDate(1);
  shifted.setMonth(shifted.getMonth() + months);
  const lastDay = new Date(shifted);
  lastDay.setMonth(lastDay.getMonth() + 1, 0);
  shifted.setDate(Math.min(day, lastDay.getDate()));
  return shifted;
}
function monthLabel(date: Date, language: string) { return new Intl.DateTimeFormat(language === "de" ? "de-CH" : language === "fr" ? "fr-CH" : language === "it" ? "it-CH" : "en-GB", { month: "long", year: "numeric" }).format(date); }
function localToIso(value: string) { return value.length === 16 ? `${value}:00` : value; }
function getRange(date: Date, view: View) {
  const start = new Date(date); start.setHours(0,0,0,0);
  const end = new Date(start);
  if (view === "week") {
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    end.setTime(start.getTime()); end.setDate(end.getDate() + 6);
  } else if (view === "month") {
    start.setDate(1); start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    end.setTime(start.getTime()); end.setDate(end.getDate() + 41);
  } else if (view === "year") {
    start.setMonth(0, 1); end.setMonth(11, 31);
  } else if (view === "list") {
    start.setDate(start.getDate() - 30); end.setDate(end.getDate() + 60);
  }
  return { from: `${dateInput(start)}T00:00:00`, to: `${dateInput(end)}T23:59:59` };
}

class CalendarRequestError extends Error {
  constructor(message: string, readonly status: number, readonly conflicts: unknown) {
    super(message);
  }
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const body = await response.json().catch(() => ({})) as ({ error?: string; conflicts?: unknown } & T) | null;
  if (!response.ok) throw new CalendarRequestError(body?.error ?? "The calendar request failed.", response.status, body?.conflicts);
  return body as T;
}

const calendarVisibilityText = {
  en: { group: "Calendar visibility", all: "Select all", none: "Deselect all", empty: "No calendars selected", help: "Select a calendar to see its appointments." },
  de: { group: "Kalenderanzeige", all: "Alle auswählen", none: "Alle abwählen", empty: "Keine Kalender ausgewählt", help: "Wähle einen Kalender aus, um seine Termine zu sehen." },
  fr: { group: "Calendriers affichés", all: "Tout sélectionner", none: "Tout désélectionner", empty: "Aucun calendrier sélectionné", help: "Sélectionnez un calendrier pour voir ses rendez-vous." },
  it: { group: "Calendari visualizzati", all: "Seleziona tutti", none: "Deseleziona tutti", empty: "Nessun calendario selezionato", help: "Seleziona un calendario per vedere i suoi appuntamenti." },
};

const emptyChoices: ChoiceSet = { groups: [], signupGroups: [], events: [], resourceBookings: [], servicePlanTemplates: [], canSelectPeople: false };

function savedCalendarSelection(key?: string): string[] | null {
  if (!key) return null;
  try {
    const stored = localStorage.getItem(key);
    if (stored === null) return null;
    const value: unknown = JSON.parse(stored);
    return Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === "string" && Boolean(id)))] : null;
  } catch { return null; }
}

type ScheduleFilter = keyof typeof dutyLabels.en.scheduleOptions;
type LinkedAppointment = Pick<Appointment, "linkedEventId" | "linkedEventCancelled" | "serviceTiming">;

export function matchesLinkedSchedule(item: LinkedAppointment, filter: ScheduleFilter) {
  if (filter === "all") return true;
  if (!item.linkedEventId) return false;
  if (item.linkedEventCancelled) return filter === "cancelled";
  const mismatch = item.serviceTiming?.mismatch;
  return filter === "changed" ? Boolean(mismatch) : mismatch === filter;
}

export function ScheduleReview({ items, value, onChange, labels }: {
  items: LinkedAppointment[]; value: ScheduleFilter; onChange: (filter: ScheduleFilter) => void; labels: typeof dutyLabels.en;
}) {
  if (value === "all" && !items.some(item => item.linkedEventId)) return null;
  return <label>{labels.scheduleLabel}<select value={value} onChange={event => onChange(event.target.value as ScheduleFilter)}>
    {(Object.keys(labels.scheduleOptions) as ScheduleFilter[]).map(filter =>
      <option key={filter} value={filter}>{labels.scheduleOptions[filter]} ({items.filter(item => matchesLinkedSchedule(item, filter)).length})</option>)}
  </select></label>;
}

export function CalendarStaffing({ staffProfileIds, onNavigateEntity, onOpenEventCue, onOpenEventRole, labels = dutyLabels.en, eventId, headers, realtime, csrfToken, onSaved }: {
  staffProfileIds?: ModuleContext["staffProfileIds"];
  onNavigateEntity?: ModuleContext["onNavigateEntity"];
  onOpenEventCue?: ModuleContext["onOpenEventCue"];
  onOpenEventRole?: ModuleContext["onOpenEventRole"];
  labels?: typeof dutyLabels.en; csrfToken: string; onSaved: () => void;
  eventId: string; headers: Record<string,string>; realtime?: ModuleContext["realtime"];
}) {
  const statusOptions = {
    ...staffingIdentityLabels(getActiveLanguage()),
    cover: { en: "Needs cover", de: "Ersatz nötig", fr: "À pourvoir", it: "Da coprire" }[getActiveLanguage()],
    unfilled: labels.unassigned, awaiting: labels.status.pending, confirmed: labels.status.accepted,
    declined: labels.status.declined, assigned: labels.assigned
  };
  const [myDutiesOnly, setMyDutiesOnly] = useState(false);
  const myDutiesLabel = {
    en: "My active duties", de: "Meine aktiven Dienste",
    fr: "Mes services actifs", it: "I miei incarichi attivi"
  }[getActiveLanguage()];
  const [teamFilter, setTeamFilter] = useState<"all" | "attention" | "claimable" | "requests" | keyof typeof statusOptions>("all");
  const [claimNotice,setClaimNotice] = useState("");
  const [claiming,setClaiming] = useState<number>();
  const claimPending = useRef(false);
  async function claim(position: ServicePosition & { slot: number }) {
    if (claimPending.current || !csrfToken || !position.canClaim) return;
    claimPending.current = true;
    setClaiming(position.slot);
    setClaimNotice("");
    try {
      const result = await claimServiceDuty(eventId,position.slot,position,headers["x-department-id"],csrfToken);
      if (result.ok || result.status === 409) {
        setPositions(rows => rows?.map(row => row.slot === position.slot ? { ...row, canClaim: false } : row));
        setRetry(value => value+1);
        onSaved();
      }
      if (result.ok) setClaimNotice(translate("events.selfClaimDone"));
      else {
        const problem = await result.json().catch(() => null);
        setClaimNotice(problem?.error || translate(result.status === 409 ? "events.selfClaimConflict" : "events.selfClaimFailed"));
      }
    } catch {
      setClaimNotice(translate("events.selfClaimFailed"));
    } finally {
      claimPending.current = false;
      setClaiming(undefined);
    }
  }
  const [open, setOpen] = useState(false);
  const [retry, setRetry] = useState(0);
  const [speakers, setSpeakers] = useState<{ pastors: string[]; preachers: string[] }>();
  const [pastorLabel, preachingLabel] = {
    en: ["Pastor", "Preaching"], de: ["Pastor", "Predigt"], fr: ["Pasteur", "Prédication"], it: ["Pastore", "Predicazione"],
  }[getActiveLanguage()];
  type Cue = ReturnType<ReturnType<typeof scheduledRoleCues>>[number];
  type PersonalCue = Cue & { direct: boolean; roles: string[] };
  const [service, setService] = useState<{ date: string; title: string; time: string; place: string }>();
  const printTeam = { en: "Print team run sheet", de: "Teamablauf drucken", fr: "Imprimer le déroulement d’équipe", it: "Stampa scaletta del team" }[getActiveLanguage()];
  const [personalCues, setPersonalCues] = useState<PersonalCue[]>([]);
  const personalTitle = {
    en: "My run sheet", de: "Mein Ablauf", fr: "Mon déroulement", it: "La mia scaletta"
  }[getActiveLanguage()];
  const [positions, setPositions] = useState<(ServicePosition & { slot: number; cues: Cue[]; myDuty: boolean })[] | null>();
  useEffect(() => {
    if (!open) return;
    let timer: number | undefined;
    const refresh = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setRetry(value => value + 1), 180);
    };
    const subscriptions = ["core:data:changed", "core:services:changed", "core:contacts:changed", "core:groups:changed", "module:churchtools-sync:changed"]
      .map(topic => realtime?.subscribe(topic, event => {
        if (event.departmentId && event.departmentId !== headers["x-department-id"]) return;
        const payload = event.payload;
        if (payload && typeof payload === "object" && "eventId" in payload && typeof payload.eventId === "string" && payload.eventId !== eventId) return;
        refresh();
      }));
    window.addEventListener("focus", refresh);
    return () => {
      subscriptions.forEach(unsubscribe => unsubscribe?.());
      window.removeEventListener("focus", refresh);
      window.clearTimeout(timer);
    };
  }, [open, realtime, headers, eventId]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    api<ServiceEvent[]>("/api/events?eventId=" + encodeURIComponent(eventId), {
      headers, signal: controller.signal
    }).then(events => {
      if (controller.signal.aborted) return;
      const event = events.find(row => row.id === eventId);
      const cues = event && !event.cancelledAt && event.timePlan?.length ? scheduledRoleCues(event) : undefined;
      const directory = new Map<string, string>();
      setSpeakers(event && !event.cancelledAt ? {
        pastors: withVisiblePastors(event, directory, isPastorServiceRole).pastorNames ?? [],
        preachers: eventPreachers(event, directory),
      } : undefined);
      const mine = new Map<number, PersonalCue>();
      if (cues && event) {
        for (const cue of cues()) mine.set(cue.index, { ...cue, direct: true, roles: [] });
        const roles = personalRoleKeys(event.positions ?? []);
        for (const position of event.positions ?? []) {
          if (!roles.delete(roleKey(position.name))) continue;
          for (const cue of cues(position.name)) {
            const entry: PersonalCue = mine.get(cue.index) ?? { ...cue, direct: false, roles: [] };
            entry.roles.push(position.name);
            mine.set(cue.index, entry);
          }
        }
      }
      if (event && !event.cancelledAt) {
        const start = event.startTime?.slice(0, 5);
        const end = event.endTime?.slice(0, 5);
        const finish = start && end && end < start ? cueDate(event.eventDate, 1) + " " + end : end;
        setService({
          date: event.eventDate, title: event.title,
          time: event.isAllDay ? translate("events.allDay") : [start, finish].filter(Boolean).join("–"),
          place: [event.location, event.room].filter(Boolean).join(" · ")
        });
      } else setService(undefined);
      setPersonalCues([...mine.values()].sort((a, b) => a.index - b.index));
      setPositions(event ? (event.positions ?? []).map((position,slot) => ({
        cues: cues?.(position.name) ?? [],
        ...position, slot,
        myDuty: !event.cancelledAt && !!position.canRespond && (position.responseStatus ?? position.sourceResponseStatus) !== "declined",
        canClaim: canClaimServiceDuty(event,position), canRespond: !!position.canRespond && !event.importedFrom && !event.cancelledAt,
      })).filter(position => position.name.trim()) : null);
    }).catch(() => { if (!controller.signal.aborted) setPositions(null); });
    return () => controller.abort();
  }, [eventId, headers, open, retry]);
  const [rosterNames, setRosterNames] = useState(false);
  const [rosterTitle, printRoster, roleHeading, personHeading, responseHeading, includeNames] = {
    en: ["Duty roster", "Print duty roster", "Role", "Assignee", "Response", "Include names in roster exports"],
    de: ["Dienstplan", "Dienstplan drucken", "Dienst", "Eingeteilte Person", "Antwort", "Namen im Dienstplan exportieren"],
    fr: ["Planning de service", "Imprimer le planning", "Rôle", "Personne affectée", "Réponse", "Inclure les noms dans les exports du planning"],
    it: ["Turni di servizio", "Stampa turni", "Ruolo", "Incaricato", "Risposta", "Includi nomi nelle esportazioni dei turni"]
  }[getActiveLanguage()];
  const [includeStaff, setIncludeStaff] = useState(false);
  const includeStaffLabel = {
    en: "Include assignees and responses in run sheet and exports",
    de: "Eingeteilte Personen und Antworten in Ablauf und Exporten anzeigen",
    fr: "Inclure les personnes affectées et leurs réponses dans le déroulement et les exports",
    it: "Includi incaricati e risposte nella scaletta e nelle esportazioni"
  }[getActiveLanguage()];
  const [cueSearch, setCueSearch] = useState("");
  const [teamSearch, setTeamSearch] = useState("");
  const [cueScope, setCueScope] = useState("");
  const [cueFilterLabel, allCues, withCues, multipleCues, withoutCues] = {
    en: ["Run sheet links", "All positions", "With visible cues", "Multiple visible cues", "No visible cues"],
    de: ["Ablaufverknüpfungen", "Alle Dienste", "Mit sichtbaren Ablaufpunkten", "Mehrere sichtbare Ablaufpunkte", "Keine sichtbaren Ablaufpunkte"],
    fr: ["Liens au déroulement", "Tous les postes", "Avec éléments visibles", "Plusieurs éléments visibles", "Aucun élément visible"],
    it: ["Collegamenti alla scaletta", "Tutti gli incarichi", "Con voci visibili", "Più voci visibili", "Nessuna voce visibile"],
  }[getActiveLanguage()];
  const [teamCategory, setTeamCategory] = useState("");
  const [categoryLabel, allCategories, uncategorized] = {
    en: ["Role category", "All categories", "No category"],
    de: ["Dienstkategorie", "Alle Kategorien", "Ohne Kategorie"],
    fr: ["Catégorie de service", "Toutes les catégories", "Sans catégorie"],
    it: ["Categoria di servizio", "Tutte le categorie", "Senza categoria"]
  }[getActiveLanguage()];
  const categoryKey = (position: ServicePosition) => "category:" + (position.category?.trim() || "");
  const categories = new Map((positions ?? []).map(row => [categoryKey(row), row.category?.trim() || uncategorized]));
  const terms = eventSearchTerms(teamSearch);
  const myDutyCount = positions?.filter(row => row.myDuty).length ?? 0;
  const matching = (positions ?? []).filter(row => {
    if (myDutiesOnly && !row.myDuty) return false;
    if (cueScope === "none" && row.cues.length > 0 || cueScope === "linked" && !row.cues.length ||
        cueScope === "multiple" && row.cues.length < 2) return false;
    if (teamCategory && categoryKey(row) !== teamCategory) return false;
    if (!terms.length) return true;
    const label = staffingLabel(row);
    const response = row.responseStatus ?? row.sourceResponseStatus;
    const text = eventSearchTerms([row.category, row.name, row.staffingRoleDescription, ...row.cues.map(cue => cue.label), "#" + (row.slot + 1),
      staffingPlaceholder(label) || label || (row.contactId ? labels.assigned : labels.unassigned),
      response && labels.status[response]].filter(Boolean).join(" ")).join(" ");
    return terms.every(term => /^#\d+$/.test(term) ? term === "#" + (row.slot + 1) : text.includes(term));
  });
  const attention = matching.filter(row => matchesTeamStaffing(row, "cover") || matchesTeamStaffing(row, "awaiting"));
  const claimable = matching.filter(row => row.canClaim);
  const requests = matching.filter(row => row.canRespond && !row.churchToolsManaged && (row.responseStatus ?? "pending") === "pending");
  const filteredTeams = {
    all: matching, attention, claimable, requests,
    sourceNameOnly: matching.filter(row => matchesTeamStaffing(row, "sourceNameOnly")),
    concealed: matching.filter(row => matchesTeamStaffing(row, "concealed")),
    unresolved: matching.filter(row => matchesTeamStaffing(row, "unresolved")),
    cover: matching.filter(row => matchesTeamStaffing(row, "cover")),
    unfilled: matching.filter(row => matchesTeamStaffing(row, "unfilled")),
    awaiting: matching.filter(row => matchesTeamStaffing(row, "awaiting")),
    confirmed: matching.filter(row => matchesTeamStaffing(row, "confirmed")),
    declined: matching.filter(row => matchesTeamStaffing(row, "declined")),
    assigned: matching.filter(row => matchesTeamStaffing(row, "assigned"))
  };
  const shown = filteredTeams[teamFilter];
  const timelineLabel = {
    en: "Run sheet for shown positions", de: "Ablauf für angezeigte Dienste",
    fr: "Déroulement des postes affichés", it: "Scaletta per gli incarichi visualizzati"
  }[getActiveLanguage()];
  const timeline = new Map<number, Cue & { role: string; slots: string[] }>();
  for (const position of shown) {
    const slot = [position.category, position.name, "#" + (position.slot + 1)];
    if (includeStaff) {
      const label = staffingLabel(position);
      const response = position.responseStatus ?? position.sourceResponseStatus;
      slot.push(staffingPlaceholder(label) || label || (position.contactId ? labels.assigned : labels.unassigned));
      if (response) slot.push(labels.status[response]);
    }
    for (const cue of position.cues) {
      const entry = timeline.get(cue.index) ?? { ...cue, role: position.name, slots: [] as string[] };
      entry.slots.push(slot.filter(Boolean).join(" · "));
      timeline.set(cue.index, entry);
    }
  }
  const cueSearchLabel = {
    en: "Filter cues by number, title, time or role", de: "Ablauf nach Nummer, Titel, Zeit oder Dienst filtern",
    fr: "Filtrer par numéro, titre, heure ou rôle", it: "Filtra per numero, titolo, ora o ruolo"
  }[getActiveLanguage()];
  const cueTerms = eventSearchTerms(cueSearch);
  const ordered = [...timeline.values()].filter(cue => {
    if (!cueTerms.length) return true;
    const date = service && cueDate(service.date, cue.dayOffset);
    const text = eventSearchTerms([cue.label, date, ...cue.slots].join(" ")).join(" ");
    return cueTerms.every(term => /^#\d+$/.test(term) ? term === "#" + (cue.index + 1) : text.includes(term));
  }).sort((a, b) => a.index - b.index);
  const serviceDescription = service ? [service.title, service.time, service.place].filter(Boolean).join(" · ") : "";
  function exportCue(cue: Cue, roles: string[]) {
    return { eventId, index: cue.index, date: cueDate(service!.date, cue.dayOffset), event: serviceDescription, time: cue.clock,
      duration: cue.duration, title: "#" + (cue.index + 1) + " · " + cue.title, roles: roles.join(" / ") };
  }
  return <details onToggle={event => {
    setOpen(event.currentTarget.open);
    if (!event.currentTarget.open) {
      setPositions(undefined);
      setIncludeStaff(false);
      setRosterNames(false);
      setCueSearch("");
    }
  }}>
    <summary className="church-calendar-signup-link">{labels.team}</summary>
    {open && positions && speakers && (!positions.length || (!myDutiesOnly && !teamCategory && !terms.length && teamFilter === "all")) &&
      (speakers.pastors.length > 0 || speakers.preachers.length > 0) &&
      <div className="calendar-event-speakers">
        {speakers.pastors.length > 0 && <div>{pastorLabel} · <strong data-no-translate>{speakers.pastors.join(", ")}</strong></div>}
        {speakers.preachers.length > 0 && <div>{preachingLabel} · <strong data-no-translate>{speakers.preachers.join(", ")}</strong></div>}
      </div>}
    {open && positions && personalCues.length > 0 && <details className="calendar-direct-cues">
      <summary>{personalCues.some(cue => cue.roles.length) ? personalTitle : labels.directCues} ({personalCues.length})</summary>
      <ul>{personalCues.map(({ index, label, agendaItemId, direct, roles }) => <li key={index} data-no-translate>
        {onOpenEventCue ? <button type="button" className="calendar-open-cue staffing-person-link"
          onClick={() => onOpenEventCue(eventId, { label, agendaItemId, role: direct ? undefined : roles[0] })}>{label}</button> : label}
        {roles.length > 0 && <div>{[direct && labels.directCues, ...roles].filter(Boolean).join(" · ")}</div>}
      </li>)}</ul>
      {service && <PersonalDutyExports title={personalTitle} context={service.date + " · " + serviceDescription}
        schedule={personalCues.map(cue => exportCue(cue, cue.direct ? [labels.directCues, ...cue.roles] : cue.roles))} />}
    </details>}
    {open && claimNotice && <div role="status">{claimNotice}</div>}
    {open && (positions === null ? <div role="status">{labels.unavailable} <button type="button" onClick={() => setRetry(retry+1)}>{labels.retry}</button></div>
      : !positions ? <div role="status">{labels.loading}</div>
      : !positions.length ? (speakers?.pastors.length ? null : <div>{labels.none}</div>)
      : <>
        <div>
          <input type="search" aria-label={labels.teamSearch} placeholder={labels.teamSearch}
            value={teamSearch} onChange={e => setTeamSearch(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter") e.preventDefault();
              if (e.key === "Escape" && teamSearch) {
                e.stopPropagation();
                e.preventDefault();
                setTeamSearch("");
              }
            }} />
          {(categories.size > 1 || teamCategory) && <select className="calendar-team-category" aria-label={categoryLabel}
            value={teamCategory} onChange={event => setTeamCategory(event.target.value)}>
            <option value="">{allCategories}</option>
            {teamCategory && !categories.has(teamCategory) && <option value={teamCategory} disabled>{labels.teamNoResults}</option>}
            {[...categories].map(([key, name]) => <option key={key} value={key} data-no-translate>{name}</option>)}
          </select>}
          {(cueScope || positions.some(row => row.cues.length)) && <select className="calendar-team-cues"
            aria-label={cueFilterLabel} value={cueScope} onChange={event => setCueScope(event.currentTarget.value)}>
            <option value="">{allCues}</option>
            <option value="linked">{withCues}</option>
            <option value="multiple">{multipleCues}</option>
            <option value="none">{withoutCues}</option>
          </select>}
          {(myDutyCount > 0 || myDutiesOnly) && <label>
            <input type="checkbox" className="calendar-my-duties" checked={myDutiesOnly}
              onChange={e => {
                setMyDutiesOnly(e.target.checked);
                if (e.target.checked && (teamFilter === "claimable" || teamFilter === "cover" || teamFilter === "unfilled" || teamFilter === "declined"))
                  setTeamFilter("all");
              }} />
            {myDutiesLabel} ({myDutyCount})
          </label>}
          <select className="calendar-team-status" aria-label={labels.assignments}
            value={teamFilter} onChange={event => {
              const value = event.currentTarget.value;
              setTeamFilter(Object.hasOwn(filteredTeams, value) ? value as typeof teamFilter : "all");
            }}>
            <option value="all">{labels.show} ({matching.length})</option>
            {(Object.keys(statusOptions) as (keyof typeof statusOptions)[]).map(status =>
              <option key={status} value={status} disabled={myDutiesOnly && (status === "cover" || status === "unfilled" || status === "declined")}>{statusOptions[status]} ({filteredTeams[status].length})</option>)}
            {(teamFilter === "attention" || teamFilter === "claimable" || teamFilter === "requests") &&
              <option value={teamFilter}>{labels[teamFilter]} ({shown.length})</option>}
          </select>
          {(["attention", "claimable", "requests"] as const).map(filter => {
            if (filter === "claimable" && myDutiesOnly) return null;
            const active = teamFilter === filter;
            if (filter !== "attention" && !active && (!csrfToken || !positions.some(row => filter === "claimable" ? row.canClaim : row.canRespond && !row.churchToolsManaged))) return null;
            return <button key={filter} type="button" aria-pressed={active}
              onClick={() => setTeamFilter(active ? "all" : filter)}>
              {active ? labels.show : labels[filter]} ({active ? matching.length : filteredTeams[filter].length})
            </button>;
          })}
          <button type="button" onClick={() => setRetry(value => value+1)}>{labels.refresh}</button>
          {service && shown.length > 0 && <details className="calendar-duty-roster">
            <summary>{rosterTitle} ({shown.length} / {positions.length})</summary>
            <label><input type="checkbox" checked={rosterNames}
              onChange={e => setRosterNames(e.target.checked)} />{includeNames}</label>
            <PersonalDutyExports title={rosterTitle} context={service.date + " · " + serviceDescription}
              printAction={printRoster} roster={{
                headings: ["#", translate("events.date"), translate("events.gathering"), translate("events.time"), translate("events.locationBuilding"), categoryLabel, roleHeading, personHeading, responseHeading],
                rows: shown.map(position => {
                  const label = staffingLabel(position);
                  const response = position.responseStatus ?? position.sourceResponseStatus;
                  const assignment = label || position.contactId ? labels.assigned : labels.unassigned;
                  return [String(position.slot + 1), service.date, service.title, service.time, service.place, position.category?.trim() || uncategorized,
                    position.name, rosterNames && label ? staffingPlaceholder(label) || label : assignment,
                    response ? labels.status[response] : ""];
                })
              }} />
          </details>}
          {timeline.size > 0 && <details className="calendar-team-timeline">
            <summary>{timelineLabel} ({cueTerms.length ? ordered.length + " / " : ""}{timeline.size})</summary>
            <label><input type="checkbox" checked={includeStaff}
              onChange={e => setIncludeStaff(e.target.checked)} />{includeStaffLabel}</label>
            <input type="search" aria-label={cueSearchLabel} placeholder={cueSearchLabel}
              value={cueSearch} onChange={e => setCueSearch(e.target.value)}
              onKeyDown={e => {
                if (e.key === "Enter") e.preventDefault();
                if (e.key === "Escape" && cueSearch) {
                  e.preventDefault();
                  e.stopPropagation();
                  setCueSearch("");
                }
              }} />
            {cueTerms.length > 0 && <span role="status">{ordered.length} / {timeline.size}</span>}
            <ol>{ordered.map(({ index, label, agendaItemId, role, slots }) =>
              <li key={index} data-no-translate>
                {onOpenEventCue ? <button type="button" className="calendar-open-cue staffing-person-link"
                  onClick={() => onOpenEventCue(eventId, { label, agendaItemId, role })}>{label}</button> : label}
                <div>{slots.join(" / ")}</div>
              </li>)}</ol>
            {service && ordered.length > 0 && <PersonalDutyExports title={timelineLabel} context={service.date + " · " + serviceDescription}
              printAction={printTeam} schedule={ordered.map(cue => exportCue(cue, cue.slots))} />}
          </details>}
          {!shown.length && <p role="status">{terms.length || teamFilter !== "attention" ? labels.teamNoResults : labels.done}</p>}
        </div>
        {shown.map(position => {
        const label = staffingLabel(position);
        const placeholder = staffingPlaceholder(label);
        const name = placeholder || label;
        const profileId = !placeholder && !position.guestAssigneeName && position.contactId && staffProfileIds?.has(position.contactId)
          ? position.contactId : undefined;
        const response = position.responseStatus ?? position.sourceResponseStatus;
        return <div key={JSON.stringify([position.slot,position.name,position.contactId,position.responseStatus])}>
          {onOpenEventRole ? <button type="button" className="church-calendar-event-link"
            aria-label={labels.openEvent + " · " + position.name + " #" + (position.slot + 1)}
            onClick={() => onOpenEventRole(eventId, { roleNumber: position.slot + 1, role: position.name, category: position.category?.trim() ?? "",
              contactId: position.contactId, staffingRoleId: position.staffingRoleId ?? null, assignmentLabel: label ?? null })}>
            <bdi data-no-translate>{[position.category,position.name].filter(Boolean).join(" · ")} #{position.slot + 1}</bdi>
          </button> : <strong>{[position.category,position.name].filter(Boolean).join(" · ")}</strong>}
          <div>{profileId && onNavigateEntity && name
            ? <button className="staffing-person-link" type="button" data-no-translate onClick={() => onNavigateEntity("person", profileId)}>{name}</button>
            : name ? <bdi data-no-translate>{name}</bdi> : position.contactId ? labels.assigned : labels.unassigned}
            {response && " · " + labels.status[response]}</div>
          {position.staffingRoleDescription?.trim() && <div className="staffing-role-description" data-no-translate>{position.staffingRoleDescription}</div>}
          {position.cues.length > 0 && <details className="calendar-role-cues">
            <summary>{labels.roleCues} ({position.cues.length})</summary>
            <ul>{position.cues.map(cue => <li key={cue.label} data-no-translate>
              {onOpenEventCue ? <button type="button" className="calendar-open-cue staffing-person-link"
                onClick={() => onOpenEventCue(eventId, { ...cue, role: position.name })}>{cue.label}</button> : cue.label}
            </li>)}</ul>
          </details>}
          {position.canClaim && csrfToken && <button type="button" className="button button-secondary"
            disabled={claiming !== undefined} onClick={() => void claim(position)}
            aria-label={translate("events.selfClaimRole").replace("{position}", () => position.name)}>
            {translate(claiming === position.slot ? "events.selfClaimPending" : "events.selfClaimAction")}
          </button>}
          {position.canRespond && <CalendarDutyResponse position={position} slot={position.slot} eventId={eventId}
            headers={headers} csrfToken={csrfToken} onSaved={() => { setRetry(value => value+1); onSaved(); }} />}
        </div>;
      })}</>)}
  </details>;
}

function BookingWindow({ booking, target }: { booking: LinkedResourceBooking; target?: Appointment["resourceWindow"] }) {
  const { startsAt, endsAt, locationZone, leadInMinutes, cleanupMinutes } = booking;
  if (!startsAt || !endsAt || !locationZone) return null;
  const start = Date.parse(startsAt), end = Date.parse(endsAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  const nextStart = Date.parse(target?.startsAt ?? "");
  const nextEnd = Date.parse(target?.endsAt ?? "");
  const showTarget = booking.scope === "occurrence" && booking.timeMismatch && nextStart < nextEnd &&
    (booking.status === "requested" || booking.status === "approved") && (nextStart !== start || nextEnd !== end);
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: locationZone, day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit", timeZoneName: "shortOffset"
  });
  return <div>
    {booking.coverage === "partial" && <strong>Only part of this appointment falls within the booking.</strong>}
    {booking.coverage === "outside" && <strong>This booking does not cover this occurrence.</strong>}
    {(!booking.coverage || booking.coverage === "unknown") && <strong>Booking coverage could not be verified.</strong>}
    <small>{formatter.format(start)} – {formatter.format(end)} · {locationZone}</small>
    {(leadInMinutes > 0 || cleanupMinutes > 0) && <div><small>
      Including setup and cleanup {formatter.format(start - leadInMinutes * 60000)} – {formatter.format(end + cleanupMinutes * 60000)}
    </small></div>}
    {showTarget && <div className="booking-time-comparison">
      <strong>{{ en: "Appointment time · booking unchanged", de: "Terminzeit · Buchung unverändert",
        fr: "Horaire du rendez-vous · réservation inchangée", it: "Orario appuntamento · prenotazione invariata" }[getActiveLanguage()]}</strong>
      <div>{formatter.format(nextStart)} – {formatter.format(nextEnd)}</div>
      {(leadInMinutes > 0 || cleanupMinutes > 0) && <small>
        {{ en: "With the same setup and cleanup", de: "Mit gleicher Vor- und Nachbereitungszeit",
          fr: "Avec les mêmes temps de préparation et de rangement", it: "Con gli stessi tempi di preparazione e riordino" }[getActiveLanguage()]} {formatter.format(nextStart - leadInMinutes * 60000)} – {formatter.format(nextEnd + cleanupMinutes * 60000)}
      </small>}
    </div>}
  </div>;
}

type BookingActions = (item: Appointment, booking: LinkedResourceBooking) => import("react").ReactNode;

function SeriesLinkReview({ dates, language, timeLabel, onNavigateEntity, previewActions }: {
  previewActions: (originals: Set<string>) => React.ReactNode;
  dates: Appointment[]; language: keyof typeof dutyLabels; timeLabel: (item: Appointment) => string;
  onNavigateEntity: NonNullable<ModuleContext["onNavigateEntity"]>;
}) {
  const [filter, setFilter] = useState("all");
  const labels = dutyLabels[language];
  const [heading, all, missingService, missingGroup, cancelled, both] = {
    en: ["Service and group links in the loaded calendar range", "All dates", "No visible service", "No visible signup group", "Cancelled service", "Active service and signup group"],
    de: ["Dienste und Gruppen im geladenen Kalenderzeitraum", "Alle Termine", "Kein sichtbarer Dienst", "Keine sichtbare Anmeldegruppe", "Abgesagter Dienst", "Aktiver Dienst mit Anmeldegruppe"],
    fr: ["Services et groupes sur la période chargée", "Toutes les dates", "Aucun service visible", "Aucun groupe d’inscription visible", "Service annulé", "Service actif avec groupe d’inscription"],
    it: ["Servizi e gruppi nel periodo caricato", "Tutte le date", "Nessun servizio visibile", "Nessun gruppo di iscrizione visibile", "Servizio annullato", "Servizio attivo con gruppo di iscrizione"],
  }[language];
  const options = { all, missingService, missingGroup, cancelled, both };
  const rows = dates.map(item => {
    const service = item.linkedEventId;
    const group = item.canManage && item.signupGroupName && item.signupGroupId;
    const states = new Set(["all"]);
    if (item.linkedEventCancelled) states.add("cancelled");
    else if (!service) states.add("missingService");
    else if (group) states.add("both");
    if (item.canManage && !group) states.add("missingGroup");
    return { item, service, group, states };
  });
  const visible = rows.filter(row => row.states.has(filter));
  return <details className="wide calendar-series-links">
    <summary>{heading} ({visible.length}/{rows.length})</summary>
    <select aria-label={heading} value={filter} onChange={event => setFilter(event.target.value)}>
      {Object.entries(options).map(([key, label]) => <option key={key} value={key}>{label} ({rows.filter(row => row.states.has(key)).length})</option>)}
    </select>
    {previewActions(new Set(visible.filter(row => row.item.canManage).map(({ item }) => item.originalOccurrenceStartAt ?? item.occurrenceStartAt)))}
    <ul style={{ maxHeight: 260, overflowY: "auto" }}>{visible.map(({ item, service, group, states }) =>
      <li key={item.originalOccurrenceStartAt ?? item.occurrenceStartAt}>
        <span data-no-translate>{displayStart(item).slice(0,10)} · {timeLabel(item)} · {item.title}</span>
        {service && <button type="button" className="church-calendar-event-link"
          onClick={() => onNavigateEntity("event", service)}>{labels.openEvent}{item.linkedEventCancelled && " · " + labels.cancelled}</button>}
        {!service && <span> · {item.linkedEventCancelled ? cancelled : missingService}</span>}
        {group && <button type="button" className="church-calendar-event-link"
          onClick={() => onNavigateEntity("group", group)}><bdi data-no-translate>{item.signupGroupName}</bdi></button>}
        {states.has("missingGroup") && <span> · {missingGroup}</span>}
      </li>)}</ul>
  </details>;
}

function SeriesBookingReview({ dates, language, timeLabel, actions }: {
  actions: BookingActions;
  dates: Appointment[]; language: keyof typeof dutyLabels; timeLabel: (item: Appointment) => string;
}) {
  const [filter, setFilter] = useState("all");
  const [heading, all, pending, incomplete, mismatch, inactive] = {
    en: ["Resource bookings in the loaded calendar range", "All dates", "Pending approval", "Incomplete or unverified coverage", "Different booking times", "Declined or cancelled"],
    de: ["Buchungen im geladenen Kalenderzeitraum", "Alle Termine", "Genehmigung ausstehend", "Abdeckung unvollständig oder ungeprüft", "Abweichende Buchungszeiten", "Abgelehnt oder storniert"],
    fr: ["Réservations sur la période chargée", "Toutes les dates", "En attente", "Couverture partielle ou non vérifiée", "Horaires différents", "Refusées ou annulées"],
    it: ["Prenotazioni nel periodo caricato", "Tutte le date", "In attesa", "Copertura parziale o non verificata", "Orari diversi", "Rifiutate o annullate"],
  }[language];
  const unbooked = {
    en: "No visible active reservation", de: "Keine sichtbare aktive Buchung",
    fr: "Aucune réservation active visible", it: "Nessuna prenotazione attiva visibile",
  }[language];
  const options = { all, unbooked, pending, incomplete, mismatch, inactive };
  const rows = dates.map(item => {
    const states = new Set(["all"]);
    if (!item.resourceBookings?.some(row => row.status === "requested" || row.status === "approved")) states.add("unbooked");
    for (const booking of item.resourceBookings ?? []) {
      if (booking.status === "requested") states.add("pending");
      if (booking.status === "requested" || booking.status === "approved") {
        if (booking.coverage !== "full") states.add("incomplete");
        if (booking.timeMismatch) states.add("mismatch");
      } else if (booking.status === "declined" || booking.status === "cancelled") states.add("inactive");
    }
    return { item, states };
  });
  const visible = rows.filter(row => row.states.has(filter));
  return <details className="wide calendar-series-bookings">
    <summary>{heading} ({visible.length}/{rows.length})</summary>
    <select aria-label={heading} value={filter} onChange={e => setFilter(e.target.value)}>
      {Object.entries(options).map(([key, label]) => <option key={key} value={key}>{label} ({rows.filter(row => row.states.has(key)).length})</option>)}
    </select>
    <ul style={{ maxHeight: 320, overflowY: "auto" }}>{visible.map(({ item, states }) =>
      <li key={item.originalOccurrenceStartAt ?? item.occurrenceStartAt}>
        <span data-no-translate>{displayStart(item).slice(0,10)} · {timeLabel(item)} · {item.title}</span>
        {item.linkedEventCancelled && <strong> · {dutyLabels[language].cancelled}</strong>}
        {states.has("unbooked") && <strong> · {unbooked}</strong>}
        {Boolean(item.resourceBookings?.length) && <BookingSummary bookings={item.resourceBookings ?? []} target={item.resourceWindow} actions={booking => actions(item, booking)} />}
      </li>)}</ul>
  </details>;
}

function BookingSummary({ bookings, actions, target }: { target?: Appointment["resourceWindow"]; bookings: LinkedResourceBooking[]; actions?: (booking: LinkedResourceBooking) => import("react").ReactNode }) {
  const [open, setOpen] = useState(false);
  const active = bookings.filter(row => row.status === "approved" || row.status === "requested");
  const covered = active.filter(row => row.coverage === "full");
  const approved = active.filter(row => row.status === "approved").length;
  const pending = active.length - approved;
  const inactive = bookings.length - active.length;
  const gaps = active.length - covered.length;
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="church-calendar-signup-link">{active.length
      ? `${approved} approved · ${pending} pending resource bookings${inactive ? ` · ${inactive} declined or cancelled` : ""}${gaps ? ` · ${gaps} with incomplete or unverified coverage` : ""}`
      : "Resource bookings declined or cancelled"}</summary>
    {open && bookings.map(row => <div key={row.scope + row.id}>
      <strong>{row.name}</strong> · {row.status === "requested" ? "Pending approval" : row.status} · {row.scope === "series" ? "Series link" : "This occurrence"}
      <BookingWindow booking={row} target={target} />
      {row.timeMismatch && <small>Booking time differs from appointment</small>}
      {actions?.(row)}
    </div>)}
  </details>;
}

type BookingChoice = {
  id: string; name?: string; purpose: string; starts_at: string; ends_at?: string;
  time_zone?: string; start_offset?: number; end_offset?: number;
};
function bookingOffset(minutes?: number) {
  if (minutes == null) return "";
  const absolute = Math.abs(minutes);
  return " UTC" + (minutes < 0 ? "-" : "+") + String(Math.floor(absolute / 60)).padStart(2,"0") + ":" + String(absolute % 60).padStart(2,"0");
}
function bookingLabel(row: BookingChoice) {
  const start = row.starts_at.slice(0,16).replace("T"," ");
  const end = row.ends_at?.slice(row.ends_at.slice(0,10) === row.starts_at.slice(0,10) ? 11 : 0,16).replace("T"," ");
  const changesOffset = row.start_offset !== row.end_offset;
  const range = start + bookingOffset(row.start_offset) + (end ? " – " + end + (changesOffset ? bookingOffset(row.end_offset) : "") : "");
  return [range, row.time_zone, row.name, row.purpose].filter(Boolean).join(" · ");
}

function CalendarBookingPicker({ headers, initial, more, linked, ids, onChange }: {
  headers: Record<string,string>; initial: BookingChoice[]; more?: boolean; linked?: LinkedResourceBooking[];
  ids: string[]; onChange: (ids: string[]) => void;
}) {
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [labels, setLabels] = useState<Record<string,string>>({});
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ items: BookingChoice[]; more: boolean } | null>();
  const search = !!query.trim() || offset > 0;
  useEffect(() => {
    setResult(undefined);
    if (!search) return;
    let active = true;
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ q: query.trim(), offset: String(offset) });
      api<NonNullable<typeof result>>("/api/modules/church-calendar/booking-choices?" + params, { headers })
        .then(rows => { if (active) setResult(rows); })
        .catch(() => { if (active) setResult(null); });
    }, 220);
    return () => { active = false; window.clearTimeout(timer); };
  }, [headers, query, offset, retry, search]);
  const page = search ? result : { items: initial, more };
  return <fieldset>
    <legend>Link approved resource bookings to the appointment ({ids.length}/10)</legend>
    {linked?.filter(item => item.scope === "series" && item.canEditLink === false).map(item =>
      <div key={item.id}>{item.name} · {item.status} (read-only)</div>)}
    {ids.map(id => {
      const row = initial.find(choice => choice.id === id);
      const label = labels[id] ?? (row ? bookingLabel(row) : linked?.find(item => item.id === id)?.name ?? "Linked booking");
      return <label key={id}><input type="checkbox" checked onChange={() => onChange(ids.filter(other => other !== id))} />{label}</label>;
    })}
    <label>Find bookings<input type="search" placeholder="Resource, purpose, date or time" maxLength={160} value={query}
      onChange={event => { setOffset(0); setQuery(event.target.value); }} /></label>
    <small>Search to include bookings older than 90 days.</small>
    <div style={{ maxHeight: "14rem", overflowY: "auto" }}>
      {page?.items.filter(row => !ids.includes(row.id)).map(row => <label key={row.id}>
        <input type="checkbox" checked={false} disabled={ids.length >= 10} onChange={() => {
          setLabels({ ...labels, [row.id]: bookingLabel(row) });
          onChange([...ids, row.id]);
        }} />{bookingLabel(row)}
      </label>)}
    </div>
    <span role="status">{page === null ? "Booking search failed" : !page ? "Finding bookings…" : page.items.length ? "Bookings " + (offset+1) + "–" + (offset+page.items.length) : "No matching bookings"}</span>
    {page === null && <button type="button" onClick={() => setRetry(retry+1)}>Retry booking search</button>}
    {offset > 0 && <button type="button" onClick={() => setOffset(offset-50)}>Previous bookings</button>}
    {page?.more && <button type="button" onClick={() => setOffset(offset+50)}>Next bookings</button>}
  </fieldset>;
}

type CalendarEventChoice = { id: string; title: string; event_date: string; time?: string; location?: string; cancelled?: boolean };

function CalendarEventPicker({ headers, initial, value, onChange }: {
  headers: Record<string, string>; initial: CalendarEventChoice[]; value: string; onChange: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [retry, setRetry] = useState(0);
  const [page, setPage] = useState<{ items: CalendarEventChoice[]; current: CalendarEventChoice | null; more: boolean }>();
  const [failed, setFailed] = useState(false);
  const known = initial.find(row => row.id === value);
  const search = !!query.trim() || offset > 0 || (!!value && !known);
  useEffect(() => {
    setPage(undefined);
    setFailed(false);
    if (!search) return;
    let active = true;
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ q: query.trim(), offset: String(offset), selected: value });
      api<NonNullable<typeof page>>("/api/modules/church-calendar/event-choices?" + params, { headers })
        .then(result => { if (active) setPage(result); })
        .catch(() => { if (active) setFailed(true); });
    }, 220);
    return () => { active = false; window.clearTimeout(timer); };
  }, [headers, search, query, offset, value, retry]);
  const rows = search ? page?.items ?? [] : initial.slice(0, 50);
  const current = known ?? page?.current;
  const options = current && !rows.some(row => row.id === current.id) ? [current, ...rows] : rows;
  return <>
    <label>Find service/event<input type="search" maxLength={160} placeholder="Title, location, YYYY-MM-DD or HH:MM" value={query}
      onChange={event => { setQuery(event.target.value); setOffset(0); }} /></label>
    <label>Link service/event<select value={value} onChange={event => onChange(event.target.value)}>
      <option value="">No linked event</option>
      {value && !options.some(row => row.id === value) && <option value={value}>Current linked event</option>}
      {options.map(row => <option key={row.id} value={row.id}>{[row.event_date, row.time, row.title, row.location, row.cancelled && "Cancelled"].filter(Boolean).join(" · ")}</option>)}
    </select></label>
    <span role="status">{failed ? "Event search failed" : search && !page ? "Finding events…" : rows.length ? "Events " + (offset + 1) + "–" + (offset + rows.length) : "No matching events"}</span>
    {failed && <button type="button" onClick={() => setRetry(retry + 1)}>Retry event search</button>}
    {offset > 0 && <button type="button" onClick={() => setOffset(offset - 50)}>Previous events</button>}
    {(search ? page?.more : initial.length > 50) && <button type="button" onClick={() => setOffset(offset + 50)}>Next events</button>}
  </>;
}

export function ChurchCalendarModule({ departmentId, accountId, csrfToken, department, canManageSite, language, realtime, onNavigateEntity, staffProfileIds, onOpenEventCue, onOpenEventRole, state, onStateChange, calendarAppointmentNavigation, onCalendarAppointmentOpened, onOpenCheckInAppointment }: ModuleContext) {
  const viewerPreference = displayPreference(state);
  const locationTimeZone = validNamedZone(department.timeZone) ?? "UTC";
  const deviceTimeZone = validNamedZone(Intl.DateTimeFormat().resolvedOptions().timeZone) ?? "UTC";
  const queryTimeZone = viewerPreference === "device" ? deviceTimeZone : viewerPreference;
  const viewerZone = queryTimeZone === "appointments" || queryTimeZone === "location" ? locationTimeZone : queryTimeZone;
  const visibilityScope = JSON.stringify([accountId, departmentId]);
  const visibilityKey = accountId && departmentId ? "smart-church-calendar-visibility:" + visibilityScope : undefined;
  const [loadedCalendars, setLoadedCalendars] = useState<{ scope: string; rows: Calendar[] }>();
  const calendarsReady = loadedCalendars?.scope === visibilityScope;
  const calendars = calendarsReady ? loadedCalendars.rows : [];
  const [visibility, setVisibility] = useState<{ scope: string; ids: string[] | null }>();
  const rememberedCalendars = useMemo(() => savedCalendarSelection(visibilityKey), [visibilityKey]);
  const chosenCalendars = visibility?.scope === visibilityScope ? visibility.ids : rememberedCalendars;
  const activeVisibility = useRef({ scope: visibilityScope, ids: chosenCalendars });
  activeVisibility.current = { scope: visibilityScope, ids: chosenCalendars };
  const selectedCalendarIds = calendars.filter(({ id }) => chosenCalendars === null || chosenCalendars.includes(id)).map(({ id }) => id);
  const visibilityText = calendarVisibilityText[language];
  const rememberCalendarSelection = useCallback((ids: string[] | null) => {
    activeVisibility.current = { scope: visibilityScope, ids };
    setVisibility({ scope: visibilityScope, ids });
    if (visibilityKey) {
      try {
        if (ids === null) localStorage.removeItem(visibilityKey);
        else localStorage.setItem(visibilityKey, JSON.stringify(ids));
      } catch { /* Keep the in-memory selection when storage is unavailable. */ }
    }
  }, [visibilityKey, visibilityScope]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [archivedAppointments, setArchivedAppointments] = useState<ArchivedAppointment[]>([]);
  const [choices, setChoices] = useState<ChoiceSet>(emptyChoices);
  const [personSearch, setPersonSearch] = useState("");
  const [personChoices, setPersonChoices] = useState<PersonChoice[]>([]);
  const [tagDefinitions, setTagDefinitions] = useState<{ departmentId: string; rows: CalendarTagDefinition[] }>();
  const [tagManagerDepartment, setTagManagerDepartment] = useState<string>();
  const [openTagDescription, setOpenTagDescription] = useState<{ departmentId: string; key: string }>();
  const [tagRevision, setTagRevision] = useState(0);
  const [tagFilter, setTagFilter] = useState<{ departmentId: string; tags: Map<string, string> }>();
  const [tagSearch, setTagSearch] = useState<{ departmentId: string; value: string }>();
  const [anchor, setAnchor] = useState(() => todayInZone(viewerZone));
  const [requestPreference, setRequestPreference] = useState<{ departmentId: string; accountId?: string; scope: MeetingRequestScope }>();
  const requestPreferenceKey = accountId ? `smart-church-calendar-request-view:${accountId}:${departmentId}` : undefined;
  const savedRequestPreference = useMemo((): MeetingRequestScope => {
    try {
      const value = requestPreferenceKey && localStorage.getItem(requestPreferenceKey);
      if (value === "mine" || value === "invitations") return value;
    } catch { /* Calendar works without browser storage. */ }
    return "all";
  }, [requestPreferenceKey]);
  const meetingRequests = requestPreference?.departmentId === departmentId && requestPreference.accountId === accountId
    ? requestPreference.scope : savedRequestPreference;
  function selectMeetingRequestScope(scope: MeetingRequestScope) {
    setRequestPreference({ departmentId, accountId, scope });
    if (requestPreferenceKey) {
      try { localStorage.setItem(requestPreferenceKey, scope); } catch { /* Keep the in-memory selection. */ }
    }
  }
  const [view, setView] = useState<View>("month");
  const [listSearch, setListSearch] = useState<{ scope: string; value: string }>();
  const listSearchInput = useRef<HTMLInputElement>(null);
  const listSearchText = listSearch?.scope === visibilityScope ? listSearch.value : "";
  const listSearchLabels = calendarListSearchText[language];
  const labels = dutyLabels[language];
  const dutyFilters = labels.filters;
  useEffect(() => setListSearch((current) => current?.scope === visibilityScope ? current : undefined), [visibilityScope]);
  function clearListSearch() {
    setListSearch(undefined);
    listSearchInput.current?.focus();
  }
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const [eventTemplateOverride, setEventTemplateOverride] = useState<string>();
  const [appointmentRoleSlotCounts, setAppointmentRoleSlotCounts] = useState<StaffingRoleSlotCount[]>([]);
  const [newSignupGroup, setNewSignupGroup] = useState<AppointmentSignupDraft>();
  const [newResourceBookings, setNewResourceBookings] = useState<CalendarDraftResource[]>([]);
  const layoutScope = JSON.stringify([accountId, departmentId]);
  const layoutKey = accountId ? "smart-church-calendar-compact:" + layoutScope : undefined;
  const [layout, setLayout] = useState<{ scope: string; compact: boolean }>();
  const savedCompact = useMemo(() => {
    try { return !!layoutKey && localStorage.getItem(layoutKey) === "true"; } catch { return false; }
  }, [layoutKey]);
  const compact = layout?.scope === layoutScope ? layout.compact : savedCompact;
  const dayOrWeek = view === "day" || view === "week";
  const showTimeGrid = dayOrWeek && !compact;
  function setCompact(value: boolean) {
    setLayout({ scope: layoutScope, compact: value });
    if (layoutKey) {
      try { localStorage.setItem(layoutKey, String(value)); } catch { /* Keep the in-memory selection. */ }
    }
  }
  const [loading, setLoading] = useState(true);
  const [loadedPrintScope, setLoadedPrintScope] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [appointmentSaveIssue, setAppointmentSaveIssue] = useState<
    { form: { scope: string }; message: string } | { form: { scope: string }; conflicts: CalendarResourceConflict[]; timeZone: string; allDay: boolean }
  >();
  const appointmentForm = useRef({ scope: visibilityScope });
  if (appointmentForm.current.scope !== visibilityScope) appointmentForm.current = { scope: visibilityScope };
  const saveIssue = appointmentSaveIssue?.form === appointmentForm.current ? appointmentSaveIssue : undefined;
  const [signupSelection, setSignupSelection] = useState<Set<string>>(new Set());
  type SignupPreview = { eligible: { original: string; startsAt: string }[]; alreadyLinked: number; skippedCancelled: number; skippedInternal: number };
  type GeneratedSignup = { original: string; startsAt: string; groupId: string };
  const [signupGenerationFeedback, setSignupGenerationFeedback] = useState<{ form: { scope: string }; message: string; error?: boolean; preview?: SignupPreview }>();
  const [createdSignups, setCreatedSignups] = useState<{ form: { scope: string }; groups: GeneratedSignup[] }>();
  const generatedGroups = createdSignups?.form === appointmentForm.current ? createdSignups.groups : [];
  const signupFeedback = signupGenerationFeedback?.form === appointmentForm.current ? signupGenerationFeedback : undefined;
  function resetAppointmentSaveIssue() {
    appointmentForm.current = { scope: visibilityScope };
    setAppointmentSaveIssue(undefined);
  }
  type GeneratedService = { original: string; title: string; location: string; eventId: string; date: string; startTime: string; allDay: boolean };
  const generationSession = useRef(0);
  const [generatedServices, setGeneratedServices] = useState<GeneratedService[]>([]);
  type AppointmentSection = "All" | "Calendar" | "Registration" | "Events" | "Resources";
  const [appointmentSection, setAppointmentSection] = useState<AppointmentSection>("All");
  function plannedServiceTime({startTime, endTime}: {startTime: string; endTime: string | null}) {
    return [startTime, endTime].filter(Boolean).join("–") + (endTime && endTime < startTime ? " (+1)" : "");
  }
  type PlannedService = Omit<GeneratedService, "eventId"> & { endTime: string | null; schedule: string; allowsPublicSignup?: boolean };
  const [serviceDates, setServiceDates] = useState<PlannedService[]>([]);
  const [selectedDates, setSelectedDates] = useState<Set<string>>(new Set());
  function resetGeneration() {
    setServiceDates([]);
    setAppointmentSection("All");
    generationSession.current++;
    setGeneratedServices([]);
  }
  function closeAppointmentForm() {
    resetGeneration();
    resetAppointmentSaveIssue();
    draftImage.reset();
    setShowForm(false);
  }
  const [showCalendarForm, setShowCalendarForm] = useState(false);
  const [showInfoScreens, setShowInfoScreens] = useState(false);
  const [calendarEdit, setCalendarEdit] = useState<{ departmentId: string; id: string; name: string; color: string; sortOrder: string; allowMemberAppointments?: boolean; defaultServicePlanTemplateId?: string | null; initialDefaultServicePlanTemplateId?: string | null } | null>(null);
  const [showArchive, setShowArchive] = useState(false);
  const [editing, setEditing] = useState<Appointment | null>(null);
  const [notifyCreator, setNotifyCreator] = useState(false);
  const [reminderLead, setReminderLead] = useState(30);
  const [reminderClock, setReminderClock] = useState("09:00");
  const [reminderClockZone, setReminderClockZone] = useState(viewerZone);
  const [scope, setScope] = useState<"occurrence" | "future" | "series">("occurrence");
  const [draft, setDraft] = useState<Draft>(initialDraft());
  const [initialSeriesAdjustments, setInitialSeriesAdjustments] = useState(emptyInitialSeriesAdjustments);
  const [seriesAdjustmentEditorRevision, setSeriesAdjustmentEditorRevision] = useState(0);
  const descriptionLabels = useEventDescriptionReferences(departmentId, showForm ? draft.descriptionMarkdown : undefined);
  const openDescriptionReference = onNavigateEntity && ((reference: EventDescriptionReference) => {
    closeAppointmentForm();
    onNavigateEntity(reference.kind, reference.id);
  });
  const [calendarName, setCalendarName] = useState("");
  const [calendarSortOrder, setCalendarSortOrder] = useState("0");
  const [allowMemberAppointments, setAllowMemberAppointments] = useState(false);
  const [calendarScope, setCalendarScope] = useState<Scope>("personal");
  const [groupId, setGroupId] = useState("");
  const [attendance, setAttendance] = useState<{ departmentId: string; target: GroupMeetingTarget }>();
  const [calendarColor, setCalendarColor] = useState("#3b82f6");
  const [extraStart, setExtraStart] = useState("");
  const [extraEnd, setExtraEnd] = useState("");
  const [extraDates, setExtraDates] = useState<ExtraDate[]>([]);
  const [registrationThrough, setRegistrationThrough] = useState("");
  const [registrationTemplateId, setRegistrationTemplateId] = useState("");
  const [eventRegistrationEnabled, setEventRegistrationEnabled] = useState(false);
  const canSelectServiceDate = (date: PlannedService) => !eventRegistrationEnabled || date.allowsPublicSignup === true;
  const serviceShortcuts = new Map<string, { label: string; schedules: string[]; parents?: string[] }>();
  if (serviceDates.length > 1) {
    const weekdays = new Intl.DateTimeFormat(language, { weekday: "long", timeZone: "UTC" });
    for (const date of serviceDates) {
      if (!canSelectServiceDate(date)) continue;
      // Use the effective local service date, including moved occurrences.
      const localDay = Date.parse(date.date + "T12:00:00Z");
      if (!Number.isFinite(localDay)) continue;
      const weekday = weekdays.format(localDay);
      const time = date.allDay ? labels.allDay : date.startTime;
      for (const [id, label] of [["day:" + weekday, weekday], ["time:" + time, time], ["both:" + weekday + ":" + time, weekday + " · " + time]]) {
        if (!label || !id) continue;
        const option = serviceShortcuts.get(id) ?? { label, schedules: [] as string[],
          parents: id.startsWith("both:") ? ["day:" + weekday, "time:" + time] : undefined };
        option.schedules.push(date.schedule);
        serviceShortcuts.set(id, option);
      }
    }
  }
  const chosenSchedules = serviceDates.filter(date => canSelectServiceDate(date) && selectedDates.has(date.schedule)).map(date => date.schedule);
  const [eventRegistrationCapacity, setEventRegistrationCapacity] = useState("");
  const checkedServiceOriginals = new Set(serviceDates.filter(date => canSelectServiceDate(date) && selectedDates.has(date.schedule)).map(date => date.original));
  const signupMatches = signupFeedback?.preview?.eligible.filter(item => checkedServiceOriginals.has(item.original)) ?? [];
  const serviceMatches = serviceDates.filter(date => canSelectServiceDate(date) && signupSelection.has(date.original));
  const [useServices, useGroups] = {
    en: ["Select matching service dates", "Select matching registration dates"],
    de: ["Passende Diensttermine auswählen", "Passende Anmeldetermine auswählen"],
    fr: ["Sélectionner les dates de service correspondantes", "Sélectionner les dates d’inscription correspondantes"],
    it: ["Seleziona le date dei servizi corrispondenti", "Seleziona le date di iscrizione corrispondenti"],
  }[language];
  const [eventGenerationThrough, setEventGenerationThrough] = useState("");
  const [eventTemplateId, setEventTemplateId] = useState("");
  const [eventKind, setEventKind] = useState<"service" | "meeting" | "community" | "other">("service");
  const [eventStaffSearch, setEventStaffSearch] = useState("");
  const [eventStaffChoices, setEventStaffChoices] = useState<PersonChoice[]>([]);
  const [eventStaffAssignments, setEventStaffAssignments] = useState<Record<string, string>>({});
  const [seriesRoleSlotCounts, setSeriesRoleSlotCounts] = useState<StaffingRoleSlotCount[]>([]);
  const [eventStaffLabels, setEventStaffLabels] = useState<Record<string, string>>({});
  const draftImage = useAppointmentDraftImage(visibilityScope);
  const imageBlocked = draftImage.loading || Boolean(draftImage.error);
  const [issuedFeed, setIssuedFeed] = useState<{ url: string; embedUrl?: string; departmentId: string; name: string; confidential: boolean } | null>(null);
  const canManageShared = canManageSite || (department.modulePermissions?.["church-calendar"] ?? []).includes("manage") || (department.permissions ?? []).some((permission) => ["events_manage", "groups_manage"].includes(permission));
  const canManageGroups = canManageSite || department.role === "site_admin" || (department.permissions ?? []).includes("groups_manage");
  const canManageEvents = canManageSite || department.role === "site_admin" || (department.permissions ?? []).includes("events_manage");
  const headers = useMemo(() => ({ "x-department-id": departmentId }), [departmentId]);
  const mutationHeaders = useMemo(() => ({ ...headers, "x-csrf-token": csrfToken, "content-type": "application/json" }), [headers, csrfToken]);
  const range = useMemo(() => getRange(anchor, view), [anchor, view]);
  const [dutyFilter, setDutyFilter] = useState<DutyFilter>("all");
  const [scheduleFilter, setScheduleFilter] = useState<ScheduleFilter>("all");
  useEffect(() => { setDutyFilter("all"); setScheduleFilter("all"); }, [accountId, departmentId]);
  const showOpenRoles = dutyFilter === "open";
  const printScope = JSON.stringify([departmentId, accountId, showOpenRoles, range.from, range.to, queryTimeZone, meetingRequests, showTimeGrid]);

  const loadVersion = useRef(0);
  const groupAccessVersion = useRef(0);
  const recheckSelection = useRef<string | undefined>(undefined);
  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    setLoading(true); setLoadedPrintScope(""); setError("");
    try {
      const [calendarRows, eventRows, choiceRows, openings] = await Promise.all([
        api<Calendar[]>("/api/modules/church-calendar/calendars", { headers }),
        api<Appointment[]>(`/api/modules/church-calendar/appointments?${new URLSearchParams({
          from: range.from, to: range.to, displayTimeZone: queryTimeZone,
          ...(showTimeGrid ? { includeOverlapping: "true" } : {}),
          ...(meetingRequests === "all" ? {} : { meetingRequests }),
        })}`, { headers }),
        api<ChoiceSet>("/api/modules/church-calendar/choices", { headers }),
        showOpenRoles ? api<{id: string; roles: string[]}[]>("/api/events?openDuties=true", { headers }) : undefined,
      ]);
      if (version !== loadVersion.current) return;
      if (recheckSelection.current === visibilityScope) {
        recheckSelection.current = undefined;
        const ids = activeVisibility.current.scope === visibilityScope ? activeVisibility.current.ids : null;
        if (ids) {
          const visibleIds = new Set(calendarRows.map(({ id }) => id));
          const validIds = ids.filter(id => visibleIds.has(id));
          if (validIds.length !== ids.length) rememberCalendarSelection(validIds);
        }
      }
      setLoadedCalendars({ scope: visibilityScope, rows: calendarRows });
      const roles = new Map(openings?.map(event => [event.id,event.roles]));
      setAppointments(openings ? eventRows.map(item => item.linkedEventId && !item.linkedEventCancelled
        ? { ...item, openRoles: roles.get(item.linkedEventId) } : item) : eventRows);
      setLoadedPrintScope(printScope);
      setChoices(choiceRows);
      return true;
    } catch (reason) {
      if (version === loadVersion.current) setError(reason instanceof Error ? reason.message : "Could not load the calendar.");
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  }, [headers, printScope, showOpenRoles, range.from, range.to, queryTimeZone, meetingRequests, rememberCalendarSelection, showTimeGrid, visibilityScope]);

  const recheckGroupAccess = useEffectEvent(() => {
    groupAccessVersion.current += 1;
    if (latestCalendarOpen.current) handledCalendarOpen.current = null;
    recheckSelection.current = visibilityScope;
    // Existing rows and dialogs can contain details the viewer can no longer open.
    setLoadedCalendars(undefined);
    setAppointments([]);
    setChoices(emptyChoices);
    setCalendarEdit(null);
    setGroupId("");
    setAttendance(undefined);
    setShowArchive(false);
    setArchivedAppointments([]);
    setIssuedFeed(current => current?.confidential ? null : current);
    if (editing || calendars.some(calendar => calendar.id === draft.calendarId && calendar.scope === "group")
      || draft.signupGroupId || draft.descriptionMarkdown || newResourceBookings.length) {
      closeAppointmentForm();
      setEditing(null);
      setDraft(initialDraft());
      setExtraDates([]);
    }
    void load();
  });

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const refresh = () => { void load(); };
    const unsubscribeCalendar = realtime?.subscribe("module:church-calendar:changed", refresh);
    const unsubscribeCore = realtime?.subscribe("core:data:changed", refresh);
    const unsubscribeResources = realtime?.subscribe("module:resource-scheduler:changed", refresh);
    const unsubscribeGroups = realtime?.subscribe("core:groups:changed", event => {
      if (event.departmentId === departmentId && isGroupAccessChange(event.payload)) recheckGroupAccess();
    });
    window.addEventListener("focus", refresh);
    return () => {
      unsubscribeCalendar?.();
      unsubscribeCore?.();
      unsubscribeResources?.();
      unsubscribeGroups?.();
      window.removeEventListener("focus", refresh);
    };
  }, [departmentId, realtime, load]);
  useEffect(() => {
    if (!choices.canSelectPeople) { setPersonChoices([]); return; }
    if (draft.responsibleContactId) return;
    if (personSearch.trim().length < 2) { setPersonChoices([]); return; }
    let active = true;
    const timer = window.setTimeout(() => {
      void api<PersonChoice[]>(`/api/modules/church-calendar/people?q=${encodeURIComponent(personSearch.trim())}`, { headers })
        .then((rows) => { if (active) setPersonChoices(rows); })
        .catch(() => { if (active) setPersonChoices([]); });
    }, 180);
    return () => { active = false; window.clearTimeout(timer); };
  }, [choices.canSelectPeople, draft.responsibleContactId, headers, personSearch]);

  useEffect(() => {
    if (!canManageEvents || !choices.canSelectPeople || eventStaffSearch.trim().length < 2) { setEventStaffChoices([]); return; }
    let active = true;
    const timer = window.setTimeout(() => {
      void api<PersonChoice[]>(`/api/modules/church-calendar/people?q=${encodeURIComponent(eventStaffSearch.trim())}&staffing=true`, { headers })
        .then((rows) => { if (active) setEventStaffChoices(rows); })
        .catch(() => { if (active) setEventStaffChoices([]); });
    }, 180);
    return () => { active = false; window.clearTimeout(timer); };
  }, [canManageEvents, choices.canSelectPeople, eventStaffSearch, headers]);

  const canManageTags = canManageSite || department.role === "site_admin" || (department.permissions ?? []).includes("events_manage")
    || (department.modulePermissions?.["church-calendar"] ?? []).includes("manage");
  const activeTagDefinitions = tagDefinitions?.departmentId === departmentId ? tagDefinitions.rows : [];
  const definitionsByKey = new Map(activeTagDefinitions.map((tag) => [tag.key, tag]));
  const describedTag = openTagDescription?.departmentId === departmentId ? definitionsByKey.get(openTagDescription.key) : undefined;
  const appointmentTags = new Map<string, string>();
  if (showForm && editing) {
    const tags = editing.canManage ? draft.tags.split(",") : editing.tags;
    for (const tag of tags) {
      const value = tag.trim();
      const key = value.toLowerCase();
      if (key && !appointmentTags.has(key)) appointmentTags.set(key, definitionsByKey.get(key)?.name ?? value);
    }
  }
  useEffect(() => setOpenTagDescription(undefined), [departmentId]);
  useEffect(() => {
    const controller = new AbortController();
    let latest = 0;
    const refresh = () => {
      const version = ++latest;
      void api<CalendarTagDefinition[]>("/api/modules/church-calendar/tag-definitions", { headers, signal: controller.signal })
        .then((rows) => { if (!controller.signal.aborted && version === latest && Array.isArray(rows)) setTagDefinitions({ departmentId, rows }); })
        .catch(() => {});
    };
    refresh();
    const unsubscribe = realtime?.subscribe("module:church-calendar:changed", refresh);
    return () => { controller.abort(); unsubscribe?.(); };
  }, [departmentId, headers, realtime, tagRevision]);

  const selectedTags = tagFilter?.departmentId === departmentId ? tagFilter.tags : undefined;
  const tagSearchText = tagSearch?.departmentId === departmentId ? tagSearch.value : "";
  const tagQuery = tagSearchText.trim().toLowerCase();
  const calendarAppointments = loadedPrintScope === printScope
    ? appointments.filter((item) => selectedCalendarIds.includes(item.calendarId))
    : [];
  const tagOptions = new Map(activeTagDefinitions.map((tag) => [tag.key, tag.name]));
  const visibleTagCounts = new Map<string, Set<string>>();
  for (const { tags, appointmentId } of calendarAppointments) {
    for (const tag of tags) {
      const key = tag.toLowerCase();
      if (!tagOptions.has(key)) tagOptions.set(key, tag);
      const seen = visibleTagCounts.get(key) ?? new Set<string>();
      seen.add(appointmentId);
      visibleTagCounts.set(key, seen);
    }
  }
  for (const [key, label] of selectedTags ?? []) {
    if (!tagOptions.has(key)) tagOptions.set(key, label);
  }
  const filteredTagOptions = [...tagOptions]
    .filter(([key, label]) => !tagQuery || key.includes(tagQuery) || label.toLowerCase().includes(tagQuery) || selectedTags?.has(key))
    .sort((left, right) => left[1].localeCompare(right[1], language));
  const taggedAppointments = selectedTags?.size
    ? calendarAppointments.filter(({ tags }) => tags.some((tag) => selectedTags.has(tag.toLowerCase())))
    : calendarAppointments;
  const dutyAppointments = dutyFilter === "all" ? taggedAppointments : taggedAppointments.filter(item => dutyText(item, dutyFilter));
  const visibleAppointments = scheduleFilter === "all" ? dutyAppointments : dutyAppointments.filter(item => matchesLinkedSchedule(item, scheduleFilter));
  const listQuery = listSearchText.trim().normalize("NFC").toLowerCase();
  const displayedAppointments = view === "list" && listQuery
    ? visibleAppointments.filter(item => matchesAppointment(item,listQuery,dutyFilter,definitionsByKey,labels.status))
    : visibleAppointments;

  function toggleTag(key: string, label: string, checked: boolean) {
    setTagFilter((current) => {
      const tags = new Map(current?.departmentId === departmentId ? current.tags : undefined);
      if (checked) tags.set(key, label);
      else tags.delete(key);
      return { departmentId, tags };
    });
  }
  const templateCalendar = calendars.find((calendar) => calendar.id === (editing?.calendarId ?? draft.calendarId));
  const canManageTemplates = templateCalendar?.scope === "personal" ? templateCalendar.isOwner
    : Boolean(templateCalendar && (canManageSite || (department.modulePermissions?.["church-calendar"] ?? []).includes("manage")
      || (department.permissions ?? []).includes("events_manage")
      || (templateCalendar.scope === "group" && (department.permissions ?? []).includes("groups_manage"))));
  const seriesTemplates = serviceTemplatesForCalendar(choices.servicePlanTemplates, editing?.calendarId);
  const selectedServiceTemplate = seriesTemplates.find(template => template.id === eventTemplateId);
  const staffingRoles = (choices.staffingRoles ?? []).map(role => ({ ...role, category: role.category ?? undefined }));
  const [reviewTemplate, resetCounts, resetVolunteers, noTemplate] = {
    en: ["Review current template", "The service template changed. Reviewing it clears previous staffing counts.", "Volunteer selections will also be cleared.", "No template is selected. The appointment will be saved without a service."],
    de: ["Aktuelle Vorlage prüfen", "Die Dienstvorlage hat sich geändert. Beim Prüfen werden die bisherigen Stellenzahlen zurückgesetzt.", "Auch die Auswahl der Mitarbeitenden wird gelöscht.", "Keine Vorlage ausgewählt. Der Termin wird ohne Veranstaltung gespeichert."],
    fr: ["Vérifier le modèle actuel", "Le modèle a changé. La vérification réinitialise le nombre de postes.", "La sélection des bénévoles sera également effacée.", "Aucun modèle sélectionné. Le rendez-vous sera enregistré sans événement."],
    it: ["Verifica il modello attuale", "Il modello è cambiato. La verifica azzera i conteggi dei posti.", "Anche la selezione dei volontari verrà cancellata.", "Nessun modello selezionato. L’appuntamento verrà salvato senza evento."],
  }[language];
  const seriesReview = useServiceTemplateReview(appointmentForm.current, editing?.calendarId,
    showForm && Boolean(editing?.recurrence && eventTemplateId), selectedServiceTemplate);
  const seriesPositions = selectedServiceTemplate && !seriesReview.changed
    ? applyServiceRoleSlotCounts(selectedServiceTemplate.positions, staffingRoles, seriesRoleSlotCounts) : null;
  const seriesKeys = calendarSlotKeys(seriesPositions ?? []);
  const seriesGroupCandidates = useStaffingRoleCandidates(departmentId, editing?.recurrence && choices.canSelectPeople
    ? restrictedStaffingRoleIds(seriesPositions ?? [], staffingRoles) : []);
  function canAssignSeriesRole(position: ServicePosition, contactId: string) {
    return seriesGroupCandidates.allowed(contactId, restrictedStaffingRoleIds([position], staffingRoles));
  }
  const seriesPositionsWithStaff = (seriesPositions ?? []).map((position, index) =>
    ({ ...position, contactId: eventStaffAssignments[seriesKeys[index]] }));
  const eventStaffOptions = [...eventStaffChoices];
  for (const contactId of Object.values(eventStaffAssignments)) {
    if (contactId && !eventStaffOptions.some((person) => person.id === contactId)) eventStaffOptions.push({ id: contactId, name: eventStaffLabels[contactId] ?? "Selected person" });
  }
  function selectEventTemplate(templateId: string) {
    seriesReview.reset();
    setEventTemplateId(templateId);
    setSeriesRoleSlotCounts([]);
    setEventStaffAssignments({});
    setEventStaffLabels({});
  }
  function assignEventStaff(positionIndex: number, contactId: string) {
    const key = seriesKeys[positionIndex];
    const position = seriesPositions?.[positionIndex];
    if (key === undefined || !position || (contactId && !canAssignSeriesRole(position, contactId))) return;
    setEventStaffAssignments((current) => {
      const next = { ...current };
      if (contactId) next[key] = contactId;
      else delete next[key];
      return next;
    });
    const contact = eventStaffChoices.find((person) => person.id === contactId);
    if (contact) setEventStaffLabels((current) => ({ ...current, [contact.id]: contact.name }));
  }
  function changeSeriesRoleCount(role: StaffingRoleSlotDefinition, count: number) {
    if (!selectedServiceTemplate) return;
    const next = calendarRoleCounts(selectedServiceTemplate.positions, seriesRoleSlotCounts, role.id, count);
    const slots = applyServiceRoleSlotCounts(selectedServiceTemplate.positions, staffingRoles, next);
    if (!slots) return;
    const retained = new Set(calendarSlotKeys(slots));
    if (Object.keys(eventStaffAssignments).some(key => !retained.has(key))) {
      setError("Clear the volunteer assignment from the slot being removed.");
      return;
    }
    setError("");
    setSeriesRoleSlotCounts(next);
  }
  function move(amount: number) {
    setAnchor((current) => {
      if (view === "month" || view === "year") return shiftCalendarMonth(current, amount * (view === "year" ? 12 : 1));
      const next = new Date(current);
      next.setDate(next.getDate() + amount * (view === "day" ? 1 : 7));
      return next;
    });
  }
  const writableCalendars = calendars.filter((calendar) => calendar.canCreateAppointment);
  const draftCalendar = writableCalendars.find((calendar) => calendar.id === draft.calendarId);
  const draftTemplates = serviceTemplatesForCalendar(choices.servicePlanTemplates, draftCalendar?.id);
  const calendarDefaultTemplates = serviceTemplatesForCalendar(choices.servicePlanTemplates, calendarEdit?.id);
  const contributorDraft = !editing && !!draftCalendar && !draftCalendar.canManage;
  const canSelectTemplatePeople = calendarsReady && choices.canSelectPeople === true && !contributorDraft;
  const canBookWithDraft = !editing && draftCalendar?.canManage && (draftCalendar.scope !== "personal" || draftCalendar.isOwner === true)
    && !!department.enabledModules?.includes("resource-scheduler");
  const eventControlAvailable = !editing && canManageEvents && draftCalendar?.scope === "community" && draftCalendar.canManage && draftTemplates.length > 0;
  const canCreateEventWithAppointment = eventControlAvailable && !draft.repeat && !draft.internalOnly && !draft.linkedEventId;
  const calendarTemplateId = draftCalendar?.defaultServicePlanTemplateId;
  const requestedEventTemplateId = eventTemplateOverride ?? calendarTemplateId;
  const createEventTemplateId = canCreateEventWithAppointment &&
    draftTemplates.some(template => template.id === requestedEventTemplateId)
    ? requestedEventTemplateId ?? "" : "";
  const appointmentEventTemplate = draftTemplates.find(template => template.id === createEventTemplateId);
  const draftReview = useServiceTemplateReview(appointmentForm.current, draft.calendarId,
    showForm && !editing && !draft.repeat && !draft.internalOnly && !draft.linkedEventId, appointmentEventTemplate);
  const appointmentPositions = appointmentEventTemplate && !draftReview.changed
    ? applyServiceRoleSlotCounts(appointmentEventTemplate.positions, staffingRoles, appointmentRoleSlotCounts) : null;
  function selectAppointmentEventTemplate(templateId?: string) {
    draftReview.reset();
    setEventTemplateOverride(templateId);
    setAppointmentRoleSlotCounts([]);
  }

  const signupGroupsAvailable = calendarsReady && choices.signupGroupsAvailable === true;
  const signupSchedulesAvailable = signupGroupsAvailable && choices.signupSchedulesAvailable === true;
  const newSignupReason = !editing && draftCalendar
    ? calendarSignupGenerationReason({ signupGroupsAvailable, internalOnly: draft.internalOnly,
      manageCalendar: draftCalendar.canManage === true && (draftCalendar.scope !== "personal" || draftCalendar.isOwner === true),
      manageGroups: canManageGroups, linked: Boolean(draft.signupGroupId) })
    : undefined;
  const canManageSavedSignupCalendar = Boolean(editing?.canManage && (editing.calendarScope !== "personal"
    || calendars.some(calendar => calendar.id === editing.calendarId && calendar.isOwner === true && calendar.canManage === true)));
  const savedSignupReason = editing?.recurrence
    ? editing.signupGenerationUnavailable ?? calendarSignupGenerationReason({ signupGroupsAvailable,
      internalOnly: editing.signupGenerationUnavailable === undefined && editing.internalOnly,
      manageCalendar: canManageSavedSignupCalendar, manageGroups: canManageGroups })
    : undefined;
  const showSavedSignup = Boolean(editing?.recurrence && (editing.canManage || canManageGroups));
  const canGenerateSavedSignup = Boolean(showSavedSignup && !savedSignupReason && canManageSavedSignupCalendar && canManageGroups && signupGroupsAvailable);
  const pairedLinks = canManageEvents && canGenerateSavedSignup && onNavigateEntity;
  const servicesByOccurrence = new Map(generatedServices.map(service => [service.original, service.eventId]));
  const groupsByOccurrence = new Map(generatedGroups.map(group => [group.original, group.groupId]));
  function pairedLink(kind: "group" | "event", original: string) {
    const id = (kind === "group" ? groupsByOccurrence : servicesByOccurrence).get(original);
    if (!pairedLinks || !id) return null;
    return <button type="button" className="church-calendar-event-link paired-occurrence-link"
      onClick={() => pairedLinks(kind, id)}>{kind === "event" ? labels.openEvent : ({
        en: "Open registration group", de: "Anmeldegruppe öffnen", fr: "Ouvrir le groupe d’inscription", it: "Apri gruppo di iscrizione",
      })[language]}</button>;
  }
  const canCreateSignupGroup = !editing && !!draftCalendar && !newSignupReason;
  const canScheduleNewSignupGroup = draftCalendar?.scope === "community" && signupSchedulesAvailable;
  const signupDraftUnavailable = Boolean(!editing && newSignupGroup && (!canCreateSignupGroup || (newSignupGroup.scheduled && !canScheduleNewSignupGroup)));
  const savedSignupScheduleEligible = editing?.recurrence ? !savedSignupReason : !editing?.internalOnly && !editing?.signupGroupId;
  const templateSignup = newSignupGroup ? signupSettingsFromDraft(newSignupGroup) : null;
  const draftRecurrence = appointmentRecurrenceFromDraft(draft);
  const draftSeriesAdjustments = !editing && draftRecurrence
    ? initialSeriesAdjustmentsPayload(initialSeriesAdjustments, draft.allDay) : undefined;
  const seriesAdjustmentReview = draftSeriesAdjustments && draftRecurrence
    ? reviewAppointmentSeriesAdjustments(draft, draftRecurrence, draftSeriesAdjustments) : undefined;
  const seriesAdjustmentsNeedReview = Boolean(seriesAdjustmentReview?.excludedDates.length || seriesAdjustmentReview?.extraStarts.length);
  const templateTiming = editing ? captureAppointmentTemplateTiming({
    startsAt: editing.occurrenceStartAt, endsAt: editing.occurrenceEndAt, allDay: editing.allDay,
    timeZone: editing.seriesTimeZone === undefined ? editing.timeZone ?? null : editing.seriesTimeZone,
    recurrence: editing.recurrence, seriesStartsAt: editing.seriesStartsAt,
  }, true) : captureAppointmentTemplateTiming({ ...draft, recurrence: draftRecurrence, adjustments: draftSeriesAdjustments });
  const templateCreationIssue = !editing && (!templateTiming || seriesAdjustmentsNeedReview)
    ? "Review the appointment dates, time and recurrence before saving this template."
    : newSignupGroup && (signupDraftUnavailable || !templateSignup)
    ? "Review the registration group settings before saving this template."
    : canCreateEventWithAppointment && createEventTemplateId && !appointmentPositions
      ? "Review the staffing slot counts before saving this template." : undefined;
  const templateCreationSettings: CalendarTemplateCreationSettings = {
    ...(canCreateSignupGroup ? { signup: templateSignup } : {}),
    ...(canCreateEventWithAppointment
      ? { event: createEventTemplateId ? (appointmentPositions ? {
        templateId: createEventTemplateId, ...(appointmentRoleSlotCounts.length ? { roleSlotCounts: appointmentRoleSlotCounts } : {}),
      } : undefined) : null } : {}),
    ...(canBookWithDraft ? { resources: newResourceBookings } : {}),
  };

  function applyTemplateToAppointment(template: AppointmentTemplate) {
    const selectedDay = draft.startsAt.slice(0, 10) || dateInput(anchor);
    const restoredTiming = template.timing ? timingFromAppointmentTemplate(template.timing, selectedDay) : undefined;
    const adjustments = template.timing && restoredTiming ? seriesAdjustmentsFromAppointmentTemplate(template.timing, selectedDay) : undefined;
    const timing = adjustments ? restoredTiming : undefined;
    const next = { ...applyAppointmentTemplate(draft, template, canSelectTemplatePeople), ...timing };
    if (timing && adjustments) {
      setInitialSeriesAdjustments(adjustments);
      setSeriesAdjustmentEditorRevision((revision) => revision + 1);
      if (newSignupGroup && !newSignupGroup.scheduled) setNewSignupGroup({ ...newSignupGroup, throughDate: next.endsOn });
    }
    if (!contributorDraft) {
      const url = `/api/modules/church-calendar/calendars/${encodeURIComponent(draft.calendarId)}/appointment-templates/${encodeURIComponent(template.id)}/image`;
      void draftImage.applyTemplateImage(template.image, url, headers);
    }
    if (canSelectTemplatePeople && template.responsibleContactId !== undefined) {
      const person = template.responsibleContactId
        ? { id: template.responsibleContactId, name: template.responsiblePersonName ?? "" } : undefined;
      setPersonSearch(person?.name ?? "");
      setPersonChoices(person ? [person] : []);
    }
    const { signup, event, resources } = template.creationSettings ?? {};
    if (canCreateSignupGroup && signup === null) setNewSignupGroup(undefined);
    if (canCreateSignupGroup && signup && !next.internalOnly
      && (signup.leadDays === undefined || canScheduleNewSignupGroup)
      && (!signup.templateGroupId || choices.registrationFormTemplates?.some(({ id }) => id === signup.templateGroupId))) {
      const throughDate = next.endsOn >= next.startsAt.slice(0, 10) ? next.endsOn : "";
      setNewSignupGroup(signupDraftFromTemplate(throughDate, signup));
    }
    const canApplyEvent = eventControlAvailable && !next.repeat && !next.internalOnly && !next.linkedEventId;
    if (canApplyEvent && event === null) selectAppointmentEventTemplate("");
    if (canApplyEvent && event) {
      const eventTemplate = draftTemplates.find(({ id }) => id === event.templateId);
      if (eventTemplate) {
        const counts = event.roleSlotCounts ?? [];
        draftReview.reset();
        setEventTemplateOverride(eventTemplate.id);
        setAppointmentRoleSlotCounts(applyServiceRoleSlotCounts(eventTemplate.positions, staffingRoles, counts) ? counts : []);
      }
    }
    if (canBookWithDraft && resources !== undefined) setNewResourceBookings(resources);
    setDraft(next);
    if (template.timing && !restoredTiming) return "Template details applied. Choose a date within the Calendar range to apply its timing.";
    if (restoredTiming && !adjustments) return "Template details applied. Choose a start date that keeps the template’s skipped and extra dates within the Calendar range.";
    if (timing && !matchesMonthlyTemplateStart(timing)) return "Template applied. Choose a start date that matches the template’s monthly weekday before creating the appointment.";
  }

  function openNew(date?: Date) {
    resetGeneration();
    if (!writableCalendars.length) {
      setError("You do not have a calendar that accepts new appointments in this location.");
      return;
    }
    const start = date ? new Date(date) : new Date(anchor);
    if (view === "month" || view === "year" || view === "list") start.setHours(18,0,0,0);
    const end = new Date(start); end.setMinutes(end.getMinutes()+60);
    resetAppointmentSaveIssue();
    setEditing(null); setConfirmRemoval(false); selectAppointmentEventTemplate(); setNewSignupGroup(undefined); setNewResourceBookings([]); setNotifyCreator(false); setExtraDates([]); draftImage.reset(); setScope("series");
    setPersonSearch(""); setPersonChoices([]);
    setInitialSeriesAdjustments(emptyInitialSeriesAdjustments());
    setDraft({ ...initialDraft(), ...monthlyWeekdayParts(start), timeZone: viewerZone === locationTimeZone ? "" : viewerZone, calendarId: writableCalendars.find((item) => item.scope === "personal" && item.isOwner)?.id ?? writableCalendars.find((item) => item.scope === "community")?.id ?? writableCalendars[0].id, startsAt: dateTimeInput(start), endsAt: dateTimeInput(end) });
    setShowForm(true);
  }
  async function openEdit(item: Appointment) {
    resetGeneration();
    const accessVersion = groupAccessVersion.current;
    resetAppointmentSaveIssue();
    setConfirmRemoval(false);
    const defaultTemplateId = calendars.find((calendar) => calendar.id === item.calendarId)?.defaultServicePlanTemplateId;
    selectEventTemplate(defaultTemplateId && item.canManage && item.recurrence && serviceTemplatesForCalendar(choices.servicePlanTemplates, item.calendarId).some(template => template.id === defaultTemplateId) ? defaultTemplateId : "");
    setEventRegistrationEnabled(false);
    setEventRegistrationCapacity("");
    setNewResourceBookings([]);
    draftImage.reset();
    setPersonSearch(item.responsiblePersonName ?? ""); setPersonChoices(item.responsibleContactId && item.responsiblePersonName ? [{ id: item.responsibleContactId, name: item.responsiblePersonName }] : []);
    setEditing(item); setNotifyCreator(false); setReminderLead(item.reminder?.minutesBefore ?? 30);
    setReminderClock(item.reminder?.clockTime ?? "09:00");
    setReminderClockZone(validNamedZone(item.reminder?.clockTimeZone) ?? viewerZone);
    setScope(item.recurrence ? "occurrence" : "series"); setExtraStart(""); setExtraEnd("");
    setExtraDates([]);
    const seriesStart = new Date(`${item.seriesStartsAt.slice(0,10)}T00:00:00`);
    const maximumRegistrationDate = new Date(seriesStart); maximumRegistrationDate.setFullYear(maximumRegistrationDate.getFullYear() + 5);
    const registrationDefault = item.recurrence?.endsOn ? (item.recurrence.endsOn < dateInput(maximumRegistrationDate) ? item.recurrence.endsOn : dateInput(maximumRegistrationDate)) : (() => { const date = new Date(seriesStart); date.setFullYear(date.getFullYear() + 1); return dateInput(date); })();
    setRegistrationThrough(registrationDefault);
    setEventGenerationThrough((item.originalOccurrenceStartAt ?? item.occurrenceStartAt).slice(0,10));
    setRegistrationTemplateId("");
    setDraft({ timeZone: item.seriesTimeZone ?? "", calendarId: item.calendarId, title: item.title, subtitle: item.subtitle, description: item.description, descriptionMarkdown: item.descriptionMarkdown ?? null, startsAt: item.occurrenceStartAt.slice(0,16), endsAt: item.occurrenceEndAt.slice(0,16), allDay: item.allDay, place: item.place, url: item.url, internalOnly: item.internalOnly, tags: item.tags.join(", "), repeat: Boolean(item.recurrence), frequency: item.recurrence?.frequency ?? "weekly", interval: item.recurrence?.interval ?? 1, weekdays: item.recurrence?.weekdays ?? [], weekday: item.recurrence?.weekday ?? new Date(`${item.occurrenceStartAt.slice(0,10)}T00:00:00`).getDay(), weekOfMonth: item.recurrence?.weekOfMonth ?? monthlyWeekdayParts(new Date(`${item.occurrenceStartAt.slice(0,10)}T00:00:00`)).weekOfMonth, endsOn: item.recurrence?.endsOn ?? "", count: item.recurrence?.count ? String(item.recurrence.count) : "", manualDates: item.recurrence?.dates?.join(", ") ?? "", linkedEventId: item.linkedEventId ?? "", resourceBookingIds: item.resourceBookingIds, signupGroupId: item.signupGroupId ?? "", responsibleContactId: item.responsibleContactId ?? "" });
    if (item.canManage) {
      try {
        const dates = await api<ExtraDate[]>(`/api/modules/church-calendar/appointments/${item.appointmentId}/extra-dates`, { headers });
        if (accessVersion === groupAccessVersion.current) setExtraDates(dates);
      } catch (reason) {
        if (accessVersion === groupAccessVersion.current) setError(reason instanceof Error ? reason.message : "Could not load extra dates.");
      }
    }
    if (accessVersion === groupAccessVersion.current) setShowForm(true);
  }

  const handledCalendarOpen = useRef<number | null>(null);
  const latestCalendarOpen = useRef(calendarAppointmentNavigation);
  latestCalendarOpen.current = calendarAppointmentNavigation?.departmentId === departmentId ? calendarAppointmentNavigation : null;

  useEffect(() => {
    const target = calendarAppointmentNavigation;
    if (!target || target.departmentId !== departmentId || handledCalendarOpen.current === target.requestId) return;
    const date = new Date(`${target.date}T12:00:00`);
    if (!Number.isFinite(date.getTime())) {
      handledCalendarOpen.current = target.requestId;
      onCalendarAppointmentOpened?.(target.requestId);
      return;
    }
    if (view !== "list" || dateInput(anchor) !== target.date) {
      setAnchor(date);
      setView("list");
      return;
    }
    if (loading || loadedPrintScope !== printScope) return;
    handledCalendarOpen.current = target.requestId;
    const accessVersion = groupAccessVersion.current;
    const matchesTarget = (item: Appointment) => item.appointmentId === target.appointmentId
      && (item.originalOccurrenceStartAt ?? item.occurrenceStartAt) === target.originalStartAt;
    const showAppointment = (occurrence?: Appointment) => {
      if (latestCalendarOpen.current?.requestId !== target.requestId) return;
      if (accessVersion !== groupAccessVersion.current) return;
      onCalendarAppointmentOpened?.(target.requestId);
      if (!occurrence) {
        setError("The linked appointment is no longer available.");
        return;
      }
      const displayedDate = displayStart(occurrence).slice(0, 10);
      if (displayedDate !== target.date) setAnchor(new Date(`${displayedDate}T12:00:00`));
      void openEdit(occurrence);
    };
    const occurrence = appointments.find(matchesTarget);
    if (occurrence) showAppointment(occurrence);
    else {
      // A busy calendar range may omit the target from the normal list.
      const params = new URLSearchParams({ ...range, displayTimeZone: queryTimeZone, appointmentId: target.appointmentId });
      void api<Appointment[]>(`/api/modules/church-calendar/appointments?${params}`, { headers })
        .then((items) => showAppointment(items.find(matchesTarget)))
        .catch(() => showAppointment());
    }
  }, [anchor, appointments, calendarAppointmentNavigation, departmentId, headers, loadedPrintScope, loading,
      onCalendarAppointmentOpened, openEdit, printScope, queryTimeZone, range, view]);

  async function saveAppointment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy || signupDraftUnavailable || imageBlocked || seriesAdjustmentsNeedReview) return;
    if (draftReview.changed) {
      setAppointmentSection("Events");
      return;
    }
    if (createEventTemplateId && !appointmentPositions) {
      setAppointmentSaveIssue({ form: appointmentForm.current, message: "The staffing roles changed. Select the service-plan template again and review the staffing counts." });
      return;
    }
    if (!editing && draft.repeat && duplicateInitialSeriesAdjustments(initialSeriesAdjustments, draft.allDay, language)) return;
    const form = appointmentForm.current;
    setAppointmentSaveIssue(undefined);
    setBusy(true); setError(""); setNotice("");
    const recurrence = draftRecurrence;
    const seriesAdjustments = draftSeriesAdjustments;
    const descriptionChanged = !editing || editing.description !== draft.description
      || (editing.descriptionMarkdown ?? null) !== (draft.descriptionMarkdown ?? null);
    const payload = { timeZone: draft.timeZone || null, calendarId: draft.calendarId, title: draft.title.trim(), subtitle: draft.subtitle,
      ...(seriesAdjustments ? { seriesAdjustments } : {}),
      ...(descriptionChanged ? { description: draft.description, descriptionMarkdown: draft.descriptionMarkdown } : {}), startsAt: localToIso(draft.startsAt), endsAt: localToIso(draft.endsAt), allDay: draft.allDay, place: draft.place, url: draft.url, internalOnly: draft.internalOnly, tags: draft.tags.split(",").map((tag) => tag.trim()).filter(Boolean), recurrence, ...(!contributorDraft ? {
      linkedEventId: draft.linkedEventId || null,
      ...(canBookWithDraft && newResourceBookings.length ? { newResourceBookings } : {}),
      ...(createEventTemplateId
        ? { createEventTemplateId, templateRevision: appointmentEventTemplate?.revision, ...(appointmentRoleSlotCounts.length ? { roleSlotCounts: appointmentRoleSlotCounts } : {}) } : {}),
      ...(!editing || scope === "future" || scope === "series" && draft.resourceBookingIds !== editing.resourceBookingIds ? { resourceBookingIds: draft.resourceBookingIds } : {}),
      ...(!editing?.recurrence || scope !== "series" || draft.signupGroupId !== (editing.signupGroupId ?? "")
        ? { signupGroupId: draft.signupGroupId || null } : {}),
      ...(canCreateSignupGroup && newSignupGroup ? { newSignupGroup: {
        ...(newSignupGroup.templateGroupId ? { templateGroupId: newSignupGroup.templateGroupId } : {}),
        ...(newSignupGroup.scheduled ? { leadDays: Number(newSignupGroup.leadDays), autoPublish: newSignupGroup.autoPublish, ...(newSignupGroup.autoPublish && newSignupGroup.deactivateAfterDays ? { deactivateAfterDays: Number(newSignupGroup.deactivateAfterDays) } : {}) } : draft.repeat ? { throughDate: newSignupGroup.throughDate } : {}),
      } } : {}),
      ...(choices.canSelectPeople ? { responsibleContactId: draft.responsibleContactId || null } : {}),
    } : {}), ...(editing ? { occurrenceStartAt: editing.originalOccurrenceStartAt ?? editing.occurrenceStartAt, ...(editing.canManage && notifyCreator ? { notifyCreator } : {}) } : {}) };
    try {
      const image = draftImage.image && !contributorDraft ? await appointmentImageUpload(draftImage.image) : undefined;
      if (appointmentForm.current !== form) return;
      let creatorNotificationQueued = false;
      let responsibleNotificationQueued = false;
      let createdEventId: string | undefined;
      let createdSignupGroupCount = 0;
      let signupScheduled = false;
      let bookings: Array<{ status: "requested" | "approved"; occurrenceStart: string }> | undefined;
      if (editing) ({ creatorNotificationQueued = false } = await api<{ creatorNotificationQueued?: boolean }>(`/api/modules/church-calendar/appointments/${editing.appointmentId}?scope=${scope}`, { method: "PUT", headers: mutationHeaders, body: JSON.stringify(payload) }));
      else {
        const created = await api<{ id: string; linkedEventId?: string; responsibleNotificationQueued?: boolean; signupGroupId?: string; signupGroupCount?: number; signupScheduled?: boolean; bookings?: Array<{ status: "requested" | "approved"; occurrenceStart: string }> }>("/api/modules/church-calendar/appointments", {
          method: "POST", headers: mutationHeaders, body: JSON.stringify({ ...payload, ...(image ? { newImage: image } : {}) }),
        });
        createdEventId = created.linkedEventId;
        responsibleNotificationQueued = created.responsibleNotificationQueued === true;
        createdSignupGroupCount = created.signupGroupCount ?? (created.signupGroupId ? 1 : 0);
        signupScheduled = created.signupScheduled ?? false;
        bookings = created.bookings;
      }
      if (editing && image) {
        await api(`/api/modules/church-calendar/appointments/${editing.appointmentId}/image`, {
          method: "PUT", headers: mutationHeaders, body: JSON.stringify(image),
        });
      }
      const pending = bookings?.filter(({ status }) => status === "requested").length ?? 0;
      const approved = (bookings?.length ?? 0) - pending;
      const bookedDates = new Set(bookings?.map(({ occurrenceStart }) => occurrenceStart)).size;
      const bookingNotice = bookings?.length ? " Resources: " + approved + " confirmed, " + pending + " pending"
        + (bookedDates > 1 ? " across " + bookedDates + " occurrences." : ".") : "";
      if (appointmentForm.current !== form) {
        if (appointmentForm.current.scope === form.scope) await load();
        return;
      }
      const createdNotice = (createdEventId ? "Appointment and linked service event created." : "Appointment created.")
        + (responsibleNotificationQueued ? " Email to the selected person queued." : "")
        + (createdSignupGroupCount ? (createdSignupGroupCount === 1 ? " Draft registration group created." : ` ${createdSignupGroupCount} draft registration groups created.`) : "")
        + (signupScheduled ? " Registration group creation scheduled." : "") + bookingNotice;
      const updatedNotice = notifyCreator
        ? creatorNotificationQueued ? "Appointment updated. Creator notification queued." : "Appointment updated. No creator notification was queued."
        : "Appointment updated.";
      setNotice(editing ? updatedNotice : createdNotice); closeAppointmentForm(); await load();
    } catch (reason) {
      if (appointmentForm.current !== form) return;
      const conflicts = !editing && canBookWithDraft && reason instanceof CalendarRequestError && reason.status === 409
        ? calendarResourceConflicts(reason.conflicts) : [];
      setAppointmentSaveIssue(conflicts.length ? { form, conflicts, timeZone: draft.timeZone || locationTimeZone, allDay: draft.allDay }
        : { form, message: reason instanceof Error ? reason.message : "Could not save this appointment." });
    }
    finally { setBusy(false); }
  }

  async function generateRegistrationGroups(preview?: SignupPreview) {
    if (!editing?.recurrence || !canGenerateSavedSignup || !registrationThrough || busy) return;
    const url = `/api/modules/church-calendar/appointments/${editing.appointmentId}/registration-groups`;
    const body = { throughDate: registrationThrough, templateGroupId: registrationTemplateId || undefined };
    const form = appointmentForm.current;
    const previousDates = signupFeedback?.preview?.eligible;
    setBusy(true); setError(""); setNotice("");
    try {
      if (!preview) {
        const plan = await api<SignupPreview>(url + "/preview", { method: "POST", headers: mutationHeaders, body: JSON.stringify(body) });
        if (appointmentForm.current !== form) return;
        const previous = previousDates && new Map(previousDates.map(item => [item.original, item.startsAt]));
        const kept = plan.eligible.filter(item => !previous ||
          (signupSelection.has(item.original) && previous.get(item.original) === item.startsAt));
        setSignupSelection(new Set(kept.map(item => item.original)));
        const review = !previous ? "" : " " + ({
          en: "Unchanged dates still selected", de: "Unveränderte Termine weiterhin ausgewählt",
          fr: "Dates inchangées toujours sélectionnées", it: "Date invariate ancora selezionate",
        }[language]) + " (" + kept.length + "/" + signupSelection.size + ").";
        setSignupGenerationFeedback({ form, preview: plan,
          message: `${plan.eligible.length} dates available. Skipping ${plan.alreadyLinked} linked, ${plan.skippedCancelled} cancelled and ${plan.skippedInternal} internal occurrences.` + review });
        return;
      }
      const expectedDates = preview.eligible.filter(item => signupSelection.has(item.original)).map(item => item.original + "/" + item.startsAt);
      const result = await api<{ created: number; alreadyLinked: number; skippedCancelled: number; skippedInternal?: number; generated?: GeneratedSignup[] }>(
        url + "/selected", { method: "POST", headers: mutationHeaders, body: JSON.stringify({ ...body, expectedDates }) });
      if (appointmentForm.current === form) {
        const message = signupGenerationNotice(language, result);
        setSignupGenerationFeedback({ form, message });
        if (result.generated?.length) {
          const groups = new Map(generatedGroups.map(group => [group.original, group]));
          for (const group of result.generated) groups.set(group.original, group);
          setCreatedSignups({ form, groups: [...groups.values()] });
        }
        const selected = editing.originalOccurrenceStartAt ?? editing.occurrenceStartAt;
        const group = result.generated?.find(item => item.original === (selected.length === 16 ? selected + ":00" : selected));
        if (group) {
          setEditing(current => current && ({ ...current, signupGroupId: group.groupId, signupGroupName: "Draft registration group", signupToken: undefined }));
          setDraft(current => current.signupGroupId ? current : { ...current, signupGroupId: group.groupId });
        }
        setNotice(message);
      }
      if (appointmentForm.current.scope === form.scope) await load();
    } catch (reason) {
      if (appointmentForm.current === form) setSignupGenerationFeedback({ form, error: true,
        preview: signupFeedback?.preview,
        message: reason instanceof Error ? reason.message : "Could not generate registration groups." });
    }
    finally { setBusy(false); }
  }

  async function generateServiceEvents(single = false, selectedSchedules?: string[]) {
    if (!editing?.recurrence || (!single && !eventGenerationThrough) || !eventTemplateId || !seriesPositions || busy) return;
    const session = generationSession.current;
    const access = groupAccessVersion.current;
    const selectedStart = editing.originalOccurrenceStartAt ?? editing.occurrenceStartAt;
    const originalStartAt = single ? selectedStart : undefined;
    if (single && !originalStartAt) return;
    if (Object.keys(eventStaffAssignments).some(key => !seriesKeys.includes(key))) {
      setError("The template roles changed. Select the template again and review the assignments.");
      return;
    }
    if (seriesPositions.some((position, index) => {
      const contactId = eventStaffAssignments[seriesKeys[index]];
      return contactId && !canAssignSeriesRole(position, contactId);
    })) {
      setError(translateFor(language, "events.strictGroupsCheckSelection"));
      return;
    }
    const registrationCapacity = eventRegistrationCapacity ? Number(eventRegistrationCapacity) : undefined;
    if (eventRegistrationEnabled && registrationCapacity !== undefined && (!Number.isInteger(registrationCapacity) || registrationCapacity < 1 || registrationCapacity > 100000)) {
      setError("Enter a registration capacity of 1 to 100,000, or leave it blank.");
      return;
    }
    setBusy(true); setError(""); setNotice("");
    const staffAssignments = seriesPositions.flatMap((position, index) => {
      const contactId = eventStaffAssignments[seriesKeys[index]];
      return contactId ? [{ positionIndex: index, positionName: position.name, contactId,
        expectedStaffingRoleId: position.staffingRoleId ?? null }] : [];
    });
    const refreshSelection = !single && !selectedSchedules && serviceDates.length > 0 ? new Set(chosenSchedules) : undefined;
    if (!selectedSchedules && !refreshSelection) setServiceDates([]);
    // Check assignments and public signup against the dates actually being reviewed.
    const choosingDates = !single && !selectedSchedules;
    const body = { ...(selectedSchedules ? { selectedSchedules } : {}), throughDate: originalStartAt?.slice(0,10) ?? eventGenerationThrough, ...(originalStartAt ? { originalStartAt } : {}), templateId: eventTemplateId, templateRevision: selectedServiceTemplate?.revision, kind: eventKind,
      ...(seriesRoleSlotCounts.length ? { roleSlotCounts: seriesRoleSlotCounts } : {}),
      ...(!choosingDates && eventRegistrationEnabled ? { registrationEnabled: true, registrationCapacity } : {}),
      ...(!choosingDates && choices.canSelectPeople && staffAssignments.length ? { staffAssignments } : {}) };
    try {
      const preview = await api<{ planned: number; dates?: PlannedService[]; originalStartAt?: string; schedule?: string; occurrence?: { title: string; location: string; date: string; startTime: string; endTime: string | null; allDay: boolean } | null; staffingSlotCount?: number; alreadyLinked: number; skippedCancelled: number }>(`/api/modules/church-calendar/appointments/${editing.appointmentId}/service-events`, { method: "POST", headers: mutationHeaders, body: JSON.stringify({ ...body, preview: true }) });
      if (session !== generationSession.current || access !== groupAccessVersion.current) return;
      if (single && (preview.originalStartAt !== (originalStartAt?.length === 16 ? originalStartAt + ":00" : originalStartAt) ||
          preview.planned > 1 || (preview.planned === 1 && (!preview.occurrence || !preview.schedule)))) {
        throw new Error("Could not verify the selected occurrence. No events were created.");
      }
      if (preview.planned === 0) {
        setServiceDates([]);
        setSelectedDates(new Set());
        setNotice(`Preview: no new events. ${preview.alreadyLinked} occurrences are already linked; ${preview.skippedCancelled} are cancelled.`);
        return;
      }
      if (!single) {
        const dates = preview.dates;
        if (!dates || dates.length !== preview.planned || dates.some(date => !date.schedule)
          || (selectedSchedules && (dates.length !== selectedSchedules.length || dates.some((date, i) => date.schedule !== selectedSchedules[i])))) {
          throw new Error("Could not verify service dates. No events were created.");
        }
        if (!selectedSchedules) {
          setServiceDates(dates);
          const kept = dates.filter(date => !refreshSelection || (refreshSelection.has(date.schedule) && canSelectServiceDate(date)));
          setSelectedDates(new Set(kept.map(date => date.schedule)));
          if (refreshSelection) {
            const removed = refreshSelection.size - kept.length;
            setNotice({
              en: `Dates refreshed. Still selected: ${kept.length}. Removed from selection: ${removed}. Review new or changed dates before selecting them.`,
              de: `Termine aktualisiert. Weiterhin ausgewählt: ${kept.length}. Aus der Auswahl entfernt: ${removed}. Neue oder geänderte Termine vor der Auswahl prüfen.`,
              fr: `Dates actualisées. Conservées : ${kept.length}. Retirées : ${removed}. Vérifiez les dates nouvelles ou modifiées avant de les sélectionner.`,
              it: `Date aggiornate. Ancora selezionate: ${kept.length}. Rimosse: ${removed}. Controlla le date nuove o modificate prima di selezionarle.`,
            }[language]);
          }
          return;
        }
      }
      const templateName = selectedServiceTemplate ? serviceTemplateLabel(selectedServiceTemplate) : "the selected template";
      const staffingSummary = ` Each event will have ${preview.staffingSlotCount ?? seriesPositions.length} staffing slots.`;
      const assignmentSummary = staffAssignments.length ? ` ${staffAssignments.length} role assignments will be copied to each event.` : "";
      const registrationSummary = eventRegistrationEnabled ? (registrationCapacity ? ` Each event will have public registration with ${registrationCapacity} places and a waitlist.` : " Each event will have public registration without a capacity limit.") : "";
      if (!window.confirm(single && preview.occurrence
        ? `Create one ${eventKind} event “${preview.occurrence.title}” at ${preview.occurrence.location} on ${preview.occurrence.date} ${preview.occurrence.allDay ? "(all day)" : plannedServiceTime(preview.occurrence)} using “${templateName}”?${staffingSummary}${assignmentSummary}${registrationSummary}`
        : `Preview: create ${preview.planned} ${eventKind} events using “${templateName}” through ${eventGenerationThrough}?${staffingSummary}${assignmentSummary}${registrationSummary} ${preview.alreadyLinked} already-linked and ${preview.skippedCancelled} cancelled occurrences will be skipped.`)) return;
      const result = await api<{ generated?: GeneratedService[]; created: number; alreadyLinked: number; skippedCancelled: number }>(`/api/modules/church-calendar/appointments/${editing.appointmentId}/service-events`, { method: "POST", headers: mutationHeaders, body: JSON.stringify(single ? { ...body, expectedSchedule: preview.schedule } : body) });
      if (access !== groupAccessVersion.current) return;
      if (session !== generationSession.current) { await load(); return; }
      const completed = new Set(selectedSchedules);
      const remaining = selectedSchedules && result.created === completed.size
        ? serviceDates.filter(date => !completed.has(date.schedule)) : [];
      setServiceDates(remaining);
      setSelectedDates(new Set());
      if (result.generated?.length) {
        const generated = result.generated;
        setGeneratedServices(previous => [...new Map([...previous, ...generated].map(item => [item.original, item])).values()]);
        const linked = result.generated.find(item => item.original === (selectedStart.length === 16 ? selectedStart + ":00" : selectedStart));
        if (linked) {
          setEditing(current => current && ({ ...current, linkedEventId: linked.eventId }));
          setDraft(current => current.linkedEventId ? current : { ...current, linkedEventId: linked.eventId });
        }
      }
      setNotice(`${result.created} service events created; ${result.alreadyLinked} already-linked occurrences and ${result.skippedCancelled} cancelled occurrences skipped.`);
      await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not generate service events."); }
    finally { setBusy(false); }
  }

  async function changeReminder(remove = false) {
    if (!editing || busy) return;
    const appointmentId = editing.appointmentId;
    const original = editing.originalOccurrenceStartAt ?? editing.occurrenceStartAt;
    const endpoint = `/api/modules/church-calendar/appointments/${appointmentId}/reminder`;
    setBusy(true); setError(""); setNotice("");
    try {
      const reminder = remove
        ? (await api(`${endpoint}?occurrenceStartAt=${encodeURIComponent(original)}`, { method: "DELETE", headers: { ...headers, "x-csrf-token": csrfToken } }), null)
        : await api<NonNullable<Appointment["reminder"]>>(endpoint, {
          method: "PUT", headers: mutationHeaders,
          body: JSON.stringify({ occurrenceStartAt: original, ...(editing.allDay
            ? { clockTime: reminderClock, clockTimeZone: reminderClockZone } : { minutesBefore: reminderLead }) }),
        });
      setEditing((current) => current?.appointmentId === appointmentId && (current.originalOccurrenceStartAt ?? current.occurrenceStartAt) === original
        ? { ...current, reminder } : current);
      setNotice(remove ? "Calendar reminder removed." : "Your Calendar reminder is set.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update the Calendar reminder.");
    } finally { setBusy(false); }
  }

  async function removeAppointmentImage() {
    if (!editing || busy || !editing.imageUrl) return;
    setBusy(true); setError("");
    try { await api(`/api/modules/church-calendar/appointments/${editing.appointmentId}/image`, { method: "DELETE", headers: mutationHeaders, body: "{}" }); setEditing({ ...editing, imageUrl: null }); setNotice("Appointment image removed."); await load(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not remove this image."); }
    finally { setBusy(false); }
  }

  async function addExtraDate() {
    if (!editing || !extraStart || !extraEnd || busy) return;
    setBusy(true); setError("");
    try {
      await api(`/api/modules/church-calendar/appointments/${editing.appointmentId}/extra-dates`, { method: "POST", headers: mutationHeaders, body: JSON.stringify({ startsAt: localToIso(extraStart), endsAt: localToIso(extraEnd) }) });
      setNotice("Extra date added."); setExtraStart(""); setExtraEnd(""); setExtraDates(await api<ExtraDate[]>(`/api/modules/church-calendar/appointments/${editing.appointmentId}/extra-dates`, { headers })); await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not add this date."); }
    finally { setBusy(false); }
  }

  async function removeExtraDate(date: ExtraDate) {
    if (!editing || busy || !window.confirm(`Remove the extra appointment on ${date.startsAt.replace("T", " ").slice(0,16)}?`)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await api(`/api/modules/church-calendar/appointments/${editing.appointmentId}/extra-dates?startsAt=${encodeURIComponent(date.startsAt)}`, { method: "DELETE", headers: mutationHeaders });
      setExtraDates((current) => current.filter((item) => item.startsAt !== date.startsAt)); setNotice("Extra date removed."); await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not remove this extra date."); }
    finally { setBusy(false); }
  }

  async function createCalendar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return;
    setBusy(true); setError("");
    try {
      const created = await api<Calendar>("/api/modules/church-calendar/calendars", { method: "POST", headers: mutationHeaders, body: JSON.stringify({ name: calendarName, scope: calendarScope, ...(calendarScope === "group" ? { groupId, allowMemberAppointments } : {}), color: calendarColor, sortOrder: Number(calendarSortOrder) }) });
      setCalendarName(""); setGroupId(""); setCalendarSortOrder("0"); setAllowMemberAppointments(false); setShowCalendarForm(false);
      await load();
      const current = activeVisibility.current;
      if (current.scope === visibilityScope && current.ids && !current.ids.includes(created.id)) rememberCalendarSelection([...current.ids, created.id]);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not create this calendar."); }
    finally { setBusy(false); }
  }

  async function saveCalendarDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || calendarEdit?.departmentId !== departmentId || !calendarEdit.name.trim()) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const { id, name, color, sortOrder, allowMemberAppointments, defaultServicePlanTemplateId } = calendarEdit;
      await api(`/api/modules/church-calendar/calendars/${id}`, {
        method: "PATCH", headers: mutationHeaders, body: JSON.stringify({ name, color, sortOrder: Number(sortOrder), allowMemberAppointments,
          ...(defaultServicePlanTemplateId !== calendarEdit.initialDefaultServicePlanTemplateId ? { defaultServicePlanTemplateId } : {}),
        }),
      });
      setCalendarEdit(null);
      setNotice("Calendar details saved.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save calendar details.");
    } finally {
      setBusy(false);
    }
  }

  async function issuePublicFeed(calendar: Calendar) {
    if (busy) return;
    setBusy(true); setError(""); setIssuedFeed(null);
    try { const result = await api<{ url: string; embedUrl?: string }>(`/api/modules/church-calendar/calendars/${calendar.id}/public-feed`, { method: "POST", headers: mutationHeaders, body: "{}" }); setIssuedFeed({ url: new URL(result.url, window.location.origin).toString(), ...(result.embedUrl ? { embedUrl: new URL(result.embedUrl, window.location.origin).toString() } : {}), departmentId, name: calendar.name, confidential: false }); setNotice(calendar.hasPublicFeed ? "Public feed link rotated. The previous link no longer works." : "Public feed link created."); await load(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not create the public feed link."); }
    finally { setBusy(false); }
  }

  async function changeSubscription(calendar: Calendar, method: "POST" | "DELETE") {
    const accessVersion = groupAccessVersion.current;
    setBusy(true); setError(""); setNotice(""); setIssuedFeed(null);
    try {
      const result = await api<{ url?: string }>(`/api/modules/church-calendar/calendars/${calendar.id}/subscription`, { method, headers: mutationHeaders, body: "{}" });
      if (result.url && accessVersion === groupAccessVersion.current) setIssuedFeed({ url: new URL(result.url, window.location.origin).toString(), departmentId, name: calendar.name, confidential: true });
      setNotice(method === "DELETE" ? "Calendar subscription revoked." : calendar.hasSubscription ? "Previous subscription link replaced." : "Calendar subscription created.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update the subscription.");
    } finally { setBusy(false); }
  }

  async function copyFeed(value: string) {
    try { await navigator.clipboard.writeText(value); setNotice("Calendar link copied."); }
    catch { setError("Select and copy the calendar link."); }
  }

  async function revokePublicFeed(calendar: Calendar) {
    if (busy || !window.confirm(`Revoke the public feed for ${calendar.name}? Existing subscriptions and website embeds will stop working.`)) return;
    setBusy(true); setError(""); setIssuedFeed(null);
    try { await api(`/api/modules/church-calendar/calendars/${calendar.id}/public-feed`, { method: "DELETE", headers: mutationHeaders, body: "{}" }); setNotice("Public calendar feed revoked."); await load(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not revoke the public feed."); }
    finally { setBusy(false); }
  }

  async function toggleArchive() {
    if (!showArchive) {
      setError("");
      const accessVersion = groupAccessVersion.current;
      try {
        const rows = await api<ArchivedAppointment[]>("/api/modules/church-calendar/archive", { headers });
        if (accessVersion !== groupAccessVersion.current) return;
        setArchivedAppointments(rows);
      }
      catch (reason) { setError(reason instanceof Error ? reason.message : "Could not load the calendar archive."); return; }
    }
    setShowArchive(!showArchive);
  }

  async function restoreAppointment(id: string) {
    setBusy(true); setError("");
    try {
      await api(`/api/modules/church-calendar/appointments/${id}/restore`, { method: "POST", headers: mutationHeaders, body: "{}" });
      setArchivedAppointments((current) => current.filter((item) => item.appointmentId !== id));
      setNotice("Appointment restored."); await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not restore this appointment."); }
    finally { setBusy(false); }
  }

  const viewerTimeZones = [...new Set(["UTC", locationTimeZone, deviceTimeZone, ...(viewerPreference.includes("/") ? [viewerPreference] : []), ...namedTimeZones])];
  const timeZoneOptions = [...new Set([locationTimeZone, draft.timeZone, "UTC", ...namedTimeZones].filter(Boolean))];
  const zoneField = <label>Time zone<select value={draft.timeZone} disabled={Boolean(editing?.recurrence && scope === "occurrence")} onChange={(event) => setDraft({ ...draft, timeZone: event.target.value })}>
    <option value="">Location time zone ({locationTimeZone})</option>
    {timeZoneOptions.map((zone) => <option key={zone} value={zone}>{zone}</option>)}
  </select>{draft.repeat && <small>Repeat dates follow the clock in this time zone.</small>}</label>;
  const eventsForDay = (day: Date) => visibleAppointments.filter((event) => displayStart(event).slice(0,10) === dateInput(day));
  const monthGridStart = new Date(anchor.getFullYear(), anchor.getMonth(), 1); monthGridStart.setDate(monthGridStart.getDate()-((monthGridStart.getDay()+6)%7));
  const locale = language;
  const recurrenceLabel = calendarRecurrenceLabel(language);
  const clockFormatter = useMemo(() => new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }), [locale]);
  const timeLabel = (item: Appointment) => item.allDay ? "All day" : clockFormatter.format(new Date(`${displayStart(item)}Z`));

  function downloadAppointments() {
    if (loading || loadedPrintScope !== printScope || !displayedAppointments.length) return;
    try {
      const data = calendarSnapshot(displayedAppointments.map(item => ({
        ...item,
        roles: dutyFilter === "all" ? "" : dutyFilters[dutyFilter] + " · " + dutyText(item,dutyFilter,labels.status),
        linkedSchedule: item.linkedEventCancelled ? labels.cancelled :
          item.serviceTiming?.mismatch ? labels.linked + " · " + serviceTimeLabel(item.serviceTiming,labels.allDay) : "",
      })));
      const url = URL.createObjectURL(new Blob([data], { type: "text/calendar;charset=utf-8" }));
      const link = document.createElement("a");
      link.download = "appointments-" + range.from.slice(0,10) + "-" + dutyFilter + (scheduleFilter === "all" ? "" : "-" + scheduleFilter) + ".ics";
      link.href = url;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch {
      setError("Could not export this selection. Check appointment dates and time zones.");
    }
  }

  function printCalendar() {
    if (loading || loadedPrintScope !== printScope) return;
    const printParts = ["Church calendar"];
    if (dutyFilter !== "all") printParts.push(dutyFilters[dutyFilter]);
    if (scheduleFilter !== "all") printParts.push(labels.scheduleOptions[scheduleFilter]);
    if (meetingRequests === "mine") printParts.push("Only my meeting requests");
    if (meetingRequests === "invitations") printParts.push("My invitations");
    if (selectedTags?.size) printParts.push(selectedTags.size <= 3
      ? [...selectedTags].map(([key, label]) => definitionsByKey.get(key)?.name ?? label).join(", ")
      : `${selectedTags.size} selected tags`);
    const output = calendarPrintDocument({
      view,
      title: printParts.join(" · "),
      recurrenceLabel,
      from: range.from.slice(0, 10),
      through: range.to.slice(0, 10),
      locale,
      calendarNames: calendars.filter((calendar) => selectedCalendarIds.includes(calendar.id)).map(({ name }) => name),
      appointments: displayedAppointments.map((item) => ({
        date: displayStart(item).slice(0, 10), time: timeLabel(item), title: item.displayTitle ?? item.title,
        subtitle: [item.subtitle, dutyFilter !== "all" && dutyText(item,dutyFilter,labels.status), item.serviceTiming?.mismatch && labels.linked + " " + serviceTimeLabel(item.serviceTiming,labels.allDay)].filter(Boolean).join(" · "), calendarName: item.calendarName, place: item.place, recurring: Boolean(item.recurrence),
      })),
    });
    const preview = window.open("", "_blank");
    if (!preview) { setError("Allow pop-ups to open the calendar print preview."); return; }
    preview.opener = null;
    preview.document.open();
    preview.document.write(output);
    preview.document.close();
    preview.focus();
    preview.print();
  }
  const editedOccurrence = editing && appointments.find((item) => item.appointmentId === editing.appointmentId
    && (item.originalOccurrenceStartAt ?? item.occurrenceStartAt) === (editing.originalOccurrenceStartAt ?? editing.occurrenceStartAt));
  const editorLinks = editedOccurrence && editedOccurrence.linkedEventId === editing?.linkedEventId ? editedOccurrence : editing;
  const canScheduleReminder = editing && department.enabledModules?.includes("notifications") && (editing.allDay
    ? editing.occurrenceStartAt.slice(0, 10) >= dateInput(todayInZone(viewerZone))
    : editing.startsAtUtc && Date.parse(editing.startsAtUtc) > Date.now());
  const reminderZones = [...new Set([reminderClockZone, viewerZone, ...viewerTimeZones])];
  const canManageCalendarResources = Boolean(editing?.canManage && editing.calendarScope !== "personal" && department.enabledModules?.includes("resource-scheduler")
    && (department.role === "site_admin" || (department.permissions ?? []).includes("resources_manage") || (department.modulePermissions?.["resource-scheduler"] ?? []).includes("manage")));
  const bookingActions: BookingActions = (item, booking) => {
    const original = item.originalOccurrenceStartAt ?? item.occurrenceStartAt;
    const target = item.resourceWindow;
    const alignment = booking.timeMismatch && booking.locationZone && booking.startsAt && booking.endsAt && target
      && Date.parse(booking.startsAt) > Date.now() && Date.parse(target.startsAt) > Date.now()
      && Date.parse(target.endsAt) > Date.parse(target.startsAt)
      ? { ...target, previousStart: booking.startsAt, previousEnd: booking.endsAt,
          leadInMinutes: booking.leadInMinutes, cleanupMinutes: booking.cleanupMinutes } : undefined;
    return <>
      {canManageCalendarResources && item.canManage && item.calendarScope !== "personal" && booking.scope === "occurrence"
        && booking.canManageStatus && (booking.status === "requested" || booking.status === "approved") &&
        <CalendarBookingDecision key={JSON.stringify([departmentId, accountId, item.appointmentId, original, booking.id, booking.status, booking.timeMismatch, alignment])}
          alignment={alignment} onRefresh={load} onAligned={reopened => {
            setNotice(reopened ? "Resource booking moved and submitted for approval again." : "Resource booking moved to the appointment time.");
            void load();
          }}
          appointmentId={item.appointmentId} originalStart={original} bookingId={booking.id} departmentId={departmentId}
          csrfToken={csrfToken} status={booking.status} timeMismatch={booking.timeMismatch} onChanged={status => {
            const update = (row: Appointment) => row.appointmentId === item.appointmentId &&
              (row.originalOccurrenceStartAt ?? row.occurrenceStartAt) === original
              ? { ...row, resourceBookings: row.resourceBookings?.map(entry => entry.id === booking.id ? { ...entry, status } : entry) }
              : row;
            setEditing(current => current && update(current));
            setAppointments(current => current.map(update));
            setNotice("Resource reservation " + status + ".");
            void load();
          }} />}
      {onNavigateEntity && <button className="button button-secondary" type="button" onClick={() => onNavigateEntity("booking", booking.id)}>Open booking</button>}
    </>;
  };
  const canBookSavedPersonalOccurrence = Boolean(editing?.canManage && editing.calendarScope === "personal"
    && department.enabledModules?.includes("resource-scheduler")
    && calendars.some(calendar => calendar.id === editing.calendarId && calendar.isOwner === true && calendar.canManage === true));
  const linkedResourceBookings = editedOccurrence?.resourceBookings ?? editing?.resourceBookings ?? [];
  const seriesBookings = editing?.recurrence ? appointments.filter(item =>
    item.appointmentId === editing.appointmentId && item.calendarId === editing.calendarId &&
    (item.resourceBookings?.length || (item.canManage && department.enabledModules?.includes("resource-scheduler"))))
    .sort((a, b) => displayStart(a).localeCompare(displayStart(b))) : [];
  const sections: AppointmentSection[] = ["All", "Calendar"];
  if (!contributorDraft) sections.push("Registration", "Events");
  if (seriesBookings.length || linkedResourceBookings.length || canBookWithDraft || (!contributorDraft && (!editing?.recurrence || scope !== "occurrence"))
    || ((canManageCalendarResources || canBookSavedPersonalOccurrence) && editing?.resourceWindow && editing.resourceWindow.endsAt > editing.resourceWindow.startsAt)) {
    sections.push("Resources");
  }
  const reviewOccurrences = editing?.recurrence && onNavigateEntity ? appointments
    .filter(item => item.appointmentId === editing.appointmentId && item.calendarId === editing.calendarId &&
      (item.canManage || item.linkedEventId))
    .sort((a, b) => displayStart(a).localeCompare(displayStart(b))) : [];
  const visibleSection = sections.includes(appointmentSection) ? appointmentSection : "All";
  function reviewPreviewActions(originals: Set<string>) {
    const services = serviceDates.filter(date => originals.has(date.original) && canSelectServiceDate(date));
    const groups = signupFeedback?.preview?.eligible.filter(date => originals.has(date.original)) ?? [];
    const [serviceLabel, groupLabel] = {
      en: ["Select shown dates in service preview", "Select shown dates in registration preview"],
      de: ["Angezeigte Termine in der Dienstvorschau auswählen", "Angezeigte Termine in der Anmeldevorschau auswählen"],
      fr: ["Sélectionner ces dates dans l’aperçu des services", "Sélectionner ces dates dans l’aperçu des inscriptions"],
      it: ["Seleziona queste date nell’anteprima dei servizi", "Seleziona queste date nell’anteprima delle iscrizioni"],
    }[language];
    return <>
      {visibleSection !== "Registration" && serviceDates.length > 0 && <button type="button" className="button button-secondary"
        disabled={busy || !services.length} onClick={() => setSelectedDates(new Set(services.map(date => date.schedule)))}>
        {serviceLabel} ({services.length}/{originals.size})
      </button>}
      {visibleSection !== "Events" && Boolean(signupFeedback?.preview?.eligible.length) && <button type="button" className="button button-secondary"
        disabled={busy || signupFeedback?.error || !groups.length} onClick={() => setSignupSelection(new Set(groups.map(date => date.original)))}>
        {groupLabel} ({groups.length}/{originals.size})
      </button>}
    </>;
  }
  function sectionStyle(section: AppointmentSection) {
    return { display: visibleSection === "All" || visibleSection === section ? "contents" : "none" };
  }
  const canOpenCheckIn = (item: Appointment) => canManageGroups && item.calendarScope !== "personal" &&
    Boolean(onOpenCheckInAppointment && department.enabledModules?.includes("check-in"));
  function openCheckIn(item: Appointment) {
    if (canOpenCheckIn(item)) onOpenCheckInAppointment?.(checkInAppointmentTarget(item, departmentId, locationTimeZone));
  }
  function registrationLinks(item: Appointment) {
    const registration = item.eventRegistration;
    const signupGroupId = item.signupGroupId;
    const registrationState = registration?.registrationState ?? (registration?.open ? "open" : "closed");
    const hasWaitlist = registration && registration.waitlistMode !== "disabled" && (
      (registration.capacity != null && registration.registered >= registration.capacity)
      || (registration.waitlistMode === "automatic" && registration.waitlisted > 0)
    );
    return <>
      {item.signupToken ? <a className="church-calendar-signup-link" href={`/join-group/${item.signupToken}`} target="_blank" rel="noreferrer">Sign up: {item.signupGroupName ?? "Group"}</a> : item.signupGroupName ? <span className="church-calendar-signup-link">Registration group: {item.signupGroupName}</span> : null}
      {signupGroupId && item.signupGroupName && item.canManage && onNavigateEntity && <button type="button" className="church-calendar-event-link" onClick={() => onNavigateEntity("group", signupGroupId)}>Open registration group</button>}
      {registration && <div className="church-calendar-registration">
        {registrationState === "open" ? <a className="church-calendar-signup-link" href={`/register/${registration.token}`} target="_blank" rel="noreferrer">{hasWaitlist ? "Join event waitlist" : "Register for event"}</a>
          : <span>{publicText(language, registrationState === "scheduled" ? "registrationScheduled" : registrationState === "full" ? "registrationFull" : "registrationClosed")}</span>}
        <span>{registration.registered}{registration.capacity == null ? "" : ` of ${registration.capacity}`} registered{registration.waitlisted ? ` · ${registration.waitlisted} waitlisted` : ""}</span>
      </div>}
    </>;
  }
  function appointmentLinks(item: Appointment, summary = true) {
    const bookings = item.resourceBookings ?? [];
    const linkedEventId = item.linkedEventId;
    return <>
      {summary && registrationLinks(item)}
      {summary && bookings.length > 0 && <BookingSummary bookings={bookings} target={item.resourceWindow} />}
      {summary && canOpenCheckIn(item) && <button type="button" className="church-calendar-event-link"
        aria-label={"Open Check-in for " + item.title} onClick={() => openCheckIn(item)}>Open Check-in</button>}
      {item.serviceTiming && !item.linkedEventCancelled && <div>
        {item.serviceTiming.mismatch && <strong>{labels[item.serviceTiming.mismatch]} {labels.warning} </strong>}
        <small>{labels.linked} · {serviceTimeLabel(item.serviceTiming,labels.allDay)}</small>
      </div>}
      {item.linkedEventCancelled && <span className="church-calendar-signup-link">{labels.cancelled}</span>}
      {dutyFilter === "open" && item.openRoles?.length ? <strong>{labels.filters.open} · {dutyText(item,dutyFilter,labels.status)}</strong> : null}
      {dutyFilter !== "open" && item.myDuties?.length ? <strong>{labels.filters.mine} · {dutyText(item,dutyFilter,labels.status)}</strong> : null}
      {linkedEventId && !item.linkedEventCancelled && <CalendarStaffing staffProfileIds={staffProfileIds} onNavigateEntity={onNavigateEntity} onOpenEventCue={onOpenEventCue} onOpenEventRole={onOpenEventRole} labels={labels} key={JSON.stringify([departmentId,accountId,linkedEventId])} eventId={linkedEventId} headers={headers} realtime={realtime} csrfToken={csrfToken} onSaved={() => { void load(); }} />}
      {linkedEventId && onNavigateEntity && <button type="button" className="church-calendar-event-link" aria-label={`${labels.openEvent} ${item.title}`} onClick={() => onNavigateEntity("event", linkedEventId)}>{labels.openEvent}</button>}
    </>;
  }
  function listAppointment(item: Appointment) {
    const start = displayStart(item);
    const date = dayLabel(dateFromLocal(start), language);
    const time = timeLabel(item);
    const end = item.viewEndsAt ?? item.occurrenceEndAt;
    const lastDay = dateFromLocal(end);
    if (item.allDay && end.slice(11, 16) === "00:00" && end.slice(0, 10) > start.slice(0, 10)) lastDay.setDate(lastDay.getDate() - 1);
    const previewDate = dateInput(lastDay) > start.slice(0, 10) ? `${date} – ${dayLabel(lastDay, language)}` : date;
    const previewTime = item.allDay ? time : `${time} – ${clockFormatter.format(new Date(`${end}Z`))}`;
    const tooltip = [item.displayTitle ?? item.title, item.subtitle, `${previewDate} · ${previewTime}`,
      [item.calendarName, item.place].filter(Boolean).join(" · "), item.description?.trim().slice(0, 280)].filter(Boolean).join("\n");
    return <Fragment key={`${item.appointmentId}:${item.originalOccurrenceStartAt ?? item.occurrenceStartAt}`}>
      <div className="church-calendar-list-appointment">
        <button type="button" className="church-calendar-list-open" title={tooltip} onClick={() => openEdit(item)}>
          <span className="church-calendar-list-date">{date}</span>
          <span className="church-calendar-list-title">
            <strong>{item.displayTitle ?? item.title}{item.recurrence && <CalendarRecurrenceMark label={recurrenceLabel} />}</strong>
            {item.myMeetingResponse && <small>Meeting request · {requestLabels[item.myMeetingResponse]}</small>}
            <small>{item.calendarName}{item.place ? ` · ${item.place}` : ""}{item.responsiblePersonName ? ` · On behalf of ${item.responsiblePersonName}` : ""}</small>
          </span>
          <span>{time}</span><ChevronRight size={16} />
        </button>
        <CalendarAppointmentPreview departmentId={departmentId} appointment={item} date={previewDate} time={previewTime}
          language={language} tagLabels={tagOptions} onOpenReference={openDescriptionReference} />
      </div>
      {(canOpenCheckIn(item) || item.signupGroupName || item.linkedEventId || !!item.resourceBookings?.length) &&
        <div className="church-calendar-list-links">{appointmentLinks(item)}</div>}
    </Fragment>;
  }

  function appointmentButton(item: Appointment) {
    const authoredZoneLabel = viewerPreference === "appointments" && item.timeZone !== locationTimeZone ? item.timeZone : undefined;
    return (
      <div key={`${item.appointmentId}:${item.originalOccurrenceStartAt ?? item.occurrenceStartAt}`} className="church-calendar-appointment-entry">
        <button type="button" className="church-calendar-event" style={{ "--calendar-accent": calendars.find((calendar) => calendar.id === item.calendarId)?.color ?? "#3b82f6" } as CSSProperties} onClick={() => openEdit(item)}>
          <strong>{timeLabel(item)} {item.displayTitle ?? item.title}{item.recurrence && <CalendarRecurrenceMark label={recurrenceLabel} />}</strong>
          {!item.allDay && (authoredZoneLabel || item.timeShifted) && <small>{authoredZoneLabel}{authoredZoneLabel && item.timeShifted ? " · " : ""}{item.timeShifted ? "Adjusted for clock change" : ""}</small>}
          {item.myMeetingResponse && <small>Meeting request · {requestLabels[item.myMeetingResponse]}</small>}
          {item.place && <span><MapPin size={12} /> {item.place}</span>}
          {item.responsiblePersonName && <span className="church-calendar-responsible">On behalf of {item.responsiblePersonName}</span>}
        </button>
        {appointmentLinks(item)}
      </div>
    );
  }

  if (canManageGroups && attendance?.departmentId === departmentId) {
    return <GroupMeetingAttendance key={departmentId + ":" + attendance.target.id} target={attendance.target}
      departmentId={departmentId} csrfToken={csrfToken} realtime={realtime} onBack={() => setAttendance(undefined)} />;
  }
  return <main className="church-calendar-page">
    <header className="church-calendar-header"><div><span className="eyebrow">PLANNING</span><h1>Calendar</h1><p>Appointments across your community, groups and personal calendars.</p></div><div className="church-calendar-header-actions"><button type="button" className="button button-secondary" disabled={!calendarsReady} onClick={() => setShowInfoScreens(true)}>Info Screens</button><button type="button" className="button button-secondary" onClick={() => void toggleArchive()}>{showArchive ? "Hide archive" : "Archive"}</button><button type="button" className="button button-secondary" onClick={() => setShowCalendarForm(true)}><Plus size={15} /> New calendar</button><button type="button" className="button button-primary" onClick={() => openNew()}><Plus size={15} /> New appointment</button></div></header>
    {error && <div className="church-calendar-message church-calendar-error" role="alert">{error}</div>}{notice && <div className="church-calendar-message church-calendar-success" role="status">{notice}</div>}
    {showArchive && <section className="church-calendar-archive" aria-label="Archived appointments"><header><div><h2>Archived appointments</h2><p>Restore an appointment to return it to its calendar.</p></div><span>{archivedAppointments.length}</span></header>{archivedAppointments.length ? archivedAppointments.map((item) => <article key={item.appointmentId}><div><strong>{item.title}</strong><small>{item.calendarName} · {dayLabel(new Date(item.startsAt), language)}</small></div><button type="button" className="button button-secondary" onClick={() => void restoreAppointment(item.appointmentId)} disabled={busy}>Restore</button></article>) : <p className="church-calendar-empty">No archived appointments.</p>}</section>}
    <div className="church-calendar-layout"><aside className="church-calendar-sidebar"><div className="church-calendar-mini-head"><strong>{monthLabel(anchor, language)}</strong><button className="icon-button" aria-label="Previous month" type="button" onClick={() => setAnchor((date) => shiftCalendarMonth(date, -1))}><ChevronLeft size={15} /></button><button className="icon-button" aria-label="Next month" type="button" onClick={() => setAnchor((date) => shiftCalendarMonth(date, 1))}><ChevronRight size={15} /></button></div><div className="church-calendar-mini-grid">{weekDays.map((day) => <span key={day}>{day[0]}</span>)}{Array.from({ length: 42 }, (_, index) => { const day = new Date(monthGridStart); day.setDate(day.getDate()+index); return <button key={index} className={`${day.getMonth() === anchor.getMonth() ? "" : "outside"} ${dateInput(day) === dateInput(anchor) ? "selected" : ""}`} type="button" onClick={() => setAnchor(day)}>{day.getDate()}</button>; })}</div><button type="button" className="church-calendar-today" onClick={() => setAnchor(todayInZone(viewerZone))}>Today</button>
      <label className="church-calendar-date-jump">Jump to date
        <input type="date" value={dateInput(anchor)} onChange={(event) => {
          const value = event.currentTarget.value;
          if (!event.currentTarget.validity.valid || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
          const target = new Date(`${value}T12:00:00`);
          if (Number.isFinite(target.getTime()) && dateInput(target) === value) setAnchor(target);
        }} />
      </label>
      <label className="church-calendar-display-zone">Display time zone
        <select value={viewerPreference} onChange={(event) => onStateChange(displayPreferencePrefix + event.target.value)}>
          <option value="appointments">Appointment time zones</option>
          <option value="location">Location ({locationTimeZone})</option>
          <option value="device">Device ({deviceTimeZone})</option>
          <optgroup label="Named time zones">{viewerTimeZones.map((zone) => <option key={zone} value={zone}>{zone}</option>)}</optgroup>
        </select>
      </label>
      <label>{labels.assignments}<select value={dutyFilter} onChange={event => setDutyFilter(event.target.value as DutyFilter)}>
        {Object.entries(dutyFilters).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <ScheduleReview items={dutyAppointments} value={scheduleFilter} onChange={setScheduleFilter} labels={labels} />
      <label>Meeting request display<select value={meetingRequests} onChange={(event) => selectMeetingRequestScope(event.target.value as MeetingRequestScope)}>
        <option value="all">All appointments</option>
        <option value="mine">Only my meeting requests</option>
        <option value="invitations">My invitations</option>
      </select></label>
      {(tagOptions.size > 0 || canManageTags) && <details className="church-calendar-tag-filter">
        <summary>Appointment tags{selectedTags?.size ? ` (${selectedTags.size})` : ""}</summary>
        <fieldset>
          <legend>Match any selected tag</legend>
          <label>Search tags<input type="search" value={tagSearchText} onChange={(event) => setTagSearch({ departmentId, value: event.target.value })} /></label>
          <div className="church-calendar-tag-choices">
            {filteredTagOptions.map(([key, label]) => {
              const tag = definitionsByKey.get(key);
              return <div className="church-calendar-tag-choice" key={key}>
                <label><input type="checkbox" checked={selectedTags?.has(key) ?? false} onChange={(event) => toggleTag(key, label, event.target.checked)} />
                  {tag?.color && <span className="church-calendar-tag-color" aria-hidden="true" style={{ backgroundColor: tag.color }} />}
                  <span title={tag?.description || undefined}>{label}</span>
                </label>
                {hasCalendarTagDescription(tag) && <CalendarTagDescriptionButton name={label} language={language} iconOnly
                  onOpen={() => setOpenTagDescription({ departmentId, key })} />}
              </div>;
            })}
            {!filteredTagOptions.length && <span>No matching tags</span>}
          </div>
          {canManageTags && <button type="button" className="church-calendar-feed-button" onClick={() => setTagManagerDepartment(departmentId)}>Manage tags</button>}
          {Boolean(selectedTags?.size) && <button type="button" className="church-calendar-feed-button" onClick={() => setTagFilter(undefined)}>Clear tags</button>}
        </fieldset>
      </details>}
      <h2>My calendars</h2>
      {calendars.length > 0 && <div className="church-calendar-visibility-actions" role="group" aria-label={visibilityText.group}>
        <button type="button" disabled={selectedCalendarIds.length === calendars.length} onClick={() => rememberCalendarSelection(null)}>{visibilityText.all}</button>
        <button type="button" disabled={selectedCalendarIds.length === 0} onClick={() => rememberCalendarSelection([])}>{visibilityText.none}</button>
      </div>}
      <div className="church-calendar-list">{calendars.map((calendar) => <div className="church-calendar-list-row" key={calendar.id}>
        <label><input type="checkbox" checked={selectedCalendarIds.includes(calendar.id)} onChange={(event) => {
          const ids = event.target.checked ? [...selectedCalendarIds, calendar.id] : selectedCalendarIds.filter(id => id !== calendar.id);
          rememberCalendarSelection(ids.length === calendars.length ? null : ids);
        }} /><i style={{ background: calendar.color }} /><span>{calendar.name}</span><small>{calendar.scope === "personal" ? "Personal" : calendar.scope === "group" ? calendar.groupName ?? "Group" : "Community"}</small></label>
        {calendar.canManage && <button type="button" className="icon-button"
          aria-label={`Edit calendar ${calendar.name}`} disabled={busy} onClick={() => {
            setCalendarEdit({ departmentId, id: calendar.id, name: calendar.name, color: calendar.color, sortOrder: String(calendar.sortOrder ?? 0),
              allowMemberAppointments: calendar.scope === "group" ? calendar.allowMemberAppointments === true : undefined,
              defaultServicePlanTemplateId: calendar.defaultServicePlanTemplateId, initialDefaultServicePlanTemplateId: calendar.defaultServicePlanTemplateId });
            setError(""); setNotice("");
          }}><Pencil size={14} /></button>}</div>)}</div>{canManageShared && calendars.filter((calendar) => calendar.scope === "community").length > 0 && <section className="church-calendar-public-feed-settings"><h2>Public calendar feeds</h2>{calendars.filter((calendar) => calendar.scope === "community").map((calendar) => <div key={calendar.id}><span>{calendar.name}</span>{calendar.hasPublicFeed ? <><small>Feed enabled</small><button type="button" className="church-calendar-feed-button" onClick={() => void issuePublicFeed(calendar)} disabled={busy}>Rotate link</button><button type="button" className="church-calendar-feed-button" onClick={() => void revokePublicFeed(calendar)} disabled={busy}>Revoke</button></> : <button type="button" className="church-calendar-feed-button" onClick={() => void issuePublicFeed(calendar)} disabled={busy}>Create feed link</button>}</div>)}</section>}{calendarsReady && department.enabledModules?.includes("chat")
        && (canManageSite || (department.permissions ?? []).includes("events_manage"))
        && <CalendarEventChatSettings key={departmentId} departmentId={departmentId} csrfToken={csrfToken}
          calendars={calendars.filter(calendar => calendar.scope !== "personal" && calendar.canManage)} />}{calendars.some((calendar) => calendar.canSubscribe || calendar.hasSubscription) && <section className="church-calendar-public-feed-settings">
        <h2>My calendar subscriptions</h2>
        {calendars.filter((calendar) => calendar.canSubscribe || calendar.hasSubscription).map((calendar) => <div key={calendar.id}>
          <span>{calendar.name}</span>
          {calendar.canSubscribe && <button type="button" className="church-calendar-feed-button" disabled={busy} onClick={() => void changeSubscription(calendar, "POST")}>{calendar.hasSubscription ? "Replace link" : "Create link"}</button>}
          {calendar.hasSubscription && <button type="button" className="church-calendar-feed-button" disabled={busy} onClick={() => void changeSubscription(calendar, "DELETE")}>Revoke</button>}
        </div>)}
      </section>}
      {calendarsReady && <CalendarEmailUpdates key={JSON.stringify([accountId, departmentId])} departmentId={departmentId} csrfToken={csrfToken} />}
      {canManageTags && <CalendarPublicAgendas key={`${accountId ?? ""}:${departmentId}`} departmentId={departmentId} csrfToken={csrfToken}
        calendars={calendars.filter((calendar) => calendar.scope === "community" && calendar.hasPublicFeed)} />}
      {issuedFeed?.departmentId === departmentId && <section className="church-calendar-feed-result" aria-label="Calendar link">
        <strong>{issuedFeed.name}</strong>
        <label>Calendar link <input value={issuedFeed.url} readOnly onFocus={(event) => event.target.select()} /></label>
        {issuedFeed.confidential && <small>Keep this link private. Anyone with it can read this feed while your access is active.</small>}
        <div className="church-calendar-feed-actions">
          <a href={issuedFeed.url.replace(/^https?:/, "webcal:")} referrerPolicy="no-referrer">Subscribe in calendar app</a>
          <button type="button" className="church-calendar-feed-button" onClick={() => void copyFeed(issuedFeed.url)}>Copy link</button>
          <a href={issuedFeed.url} download="calendar.ics" referrerPolicy="no-referrer">Download .ics</a>
        </div>
        {!issuedFeed.confidential && issuedFeed.embedUrl && <CalendarEmbedCode key={issuedFeed.embedUrl} url={issuedFeed.embedUrl} />}
      </section>}{!calendars.length && !loading && <p className="church-calendar-empty">Create your first personal calendar or a shared calendar.</p>}</aside>
      <section className="church-calendar-main"><div className="church-calendar-toolbar"><div className="church-calendar-date-nav"><button type="button" className="icon-button" aria-label="Previous" onClick={() => move(-1)}><ChevronLeft size={18} /></button><button type="button" className="icon-button" aria-label="Next" onClick={() => move(1)}><ChevronRight size={18} /></button><h2>{view === "year" ? anchor.getFullYear() : monthLabel(anchor, language)}</h2><button type="button" className="church-calendar-today" onClick={() => setAnchor(todayInZone(viewerZone))}>Today</button></div><div className="church-calendar-views" role="group" aria-label="Calendar view">{(["day", "week", "month", "year", "list"] as View[]).map((item) => <button type="button" key={item} className={view === item ? "active" : ""} aria-pressed={view === item} onClick={() => setView(item)}>{item[0].toUpperCase()+item.slice(1)}</button>)}</div>{dayOrWeek && <label className="church-calendar-check"><input type="checkbox" checked={compact} onChange={(event) => setCompact(event.target.checked)} /> Compact layout</label>}<button type="button" className="button button-secondary" disabled={loading || loadedPrintScope !== printScope} onClick={printCalendar}><Printer size={15} /> Print calendar</button>
        <button type="button" className="button button-secondary" disabled={loading || loadedPrintScope !== printScope || !displayedAppointments.length}
          title="Download the current appointment results as a one-time calendar file" onClick={downloadAppointments}>
          {labels.export} (.ics) · {displayedAppointments.length}
        </button></div>
        {view === "list" && <div className="church-calendar-list-search" role="search" aria-label={listSearchLabels.label}>
          <label>{listSearchLabels.label}<input ref={listSearchInput} type="search" placeholder={calendarSearchHint[language]} value={listSearchText} maxLength={160}
            onChange={(event) => setListSearch({ scope: visibilityScope, value: event.target.value })}
            onKeyDown={(event) => { if (event.key === "Escape" && listSearchText) { event.preventDefault(); clearListSearch(); } }} /></label>
          {listSearchText && <button type="button" className="button button-secondary" onClick={clearListSearch}>{listSearchLabels.clear}</button>}
        </div>}
        {loading ? <div className="church-calendar-loading"><RotateCcw size={18} className="spinning" /> Loading appointments…</div> : view === "month" ? <div className="church-calendar-month"><div className="church-calendar-weekdays">{["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((day) => <span key={day}>{day}</span>)}</div><div className="church-calendar-month-grid">{Array.from({ length: 42 }, (_, index) => { const day = new Date(monthGridStart); day.setDate(day.getDate()+index); return <div key={index} className={`church-calendar-day ${day.getMonth() !== anchor.getMonth() ? "outside" : ""}`}><button className="church-calendar-day-number" type="button" onClick={() => { setAnchor(day); setView("day"); }}>{day.getDate()}</button>{eventsForDay(day).slice(0,4).map(appointmentButton)}{eventsForDay(day).length > 4 && <small>+{eventsForDay(day).length-4} more</small>}</div>; })}</div></div> : showTimeGrid ? <CalendarTimeGrid
          days={Array.from({ length: view === "day" ? 1 : 7 }, (_, index) => {
            const day = dateFromLocal(range.from);
            day.setDate(day.getDate() + index);
            return { date: dateInput(day), label: dayLabel(day, language), add: () => openNew(day) };
          })}
          events={visibleAppointments.map((item) => ({
            id: item.appointmentId + ":" + (item.originalOccurrenceStartAt ?? item.occurrenceStartAt),
            startsAt: displayStart(item), endsAt: item.viewEndsAt ?? item.occurrenceEndAt, allDay: item.allDay,
            title: item.displayTitle ?? item.title, time: timeLabel(item), recurring: Boolean(item.recurrence), color: calendars.find((calendar) => calendar.id === item.calendarId)?.color,
            detail: [viewerPreference === "appointments" && !item.allDay && item.timeZone !== locationTimeZone ? item.timeZone : null,
              item.timeShifted ? "Adjusted for clock change" : null, item.myMeetingResponse && requestLabels[item.myMeetingResponse],
              item.place].filter(Boolean).join(" · "),
            open: () => openEdit(item),
          }))}
          recurrenceLabel={recurrenceLabel}
          formatHour={(hour) => clockFormatter.format(new Date(Date.UTC(2000, 0, 1, hour)))}
        /> : dayOrWeek ? <div className={`church-calendar-columns church-calendar-columns-${view}`}>{Array.from({ length: view === "day" ? 1 : 7 }, (_, index) => { const day = new Date(anchor); if (view === "week") day.setDate(day.getDate()-((day.getDay()+6)%7)+index); return <section key={index} className="church-calendar-column"><header><strong>{dayLabel(day, language)}</strong><button type="button" aria-label={`New appointment ${dateInput(day)}`} onClick={() => openNew(day)}><Plus size={14} /></button></header>{eventsForDay(day).map(appointmentButton)}{!eventsForDay(day).length && <button type="button" className="church-calendar-add-slot" onClick={() => openNew(day)}>Add appointment</button>}</section>; })}</div> : view === "year" ? <div className="church-calendar-year">{Array.from({ length: 12 }, (_, month) => { const first = new Date(anchor.getFullYear(), month, 1); const count = visibleAppointments.filter((event) => Number(displayStart(event).slice(5,7)) === month + 1).length; return <button type="button" key={month} onClick={() => { setAnchor(first); setView("month"); }}><strong>{new Intl.DateTimeFormat(locale, { month: "long" }).format(first)}</strong><span>{count} appointments</span></button>; })}</div> : <div className="church-calendar-list-view">{displayedAppointments.map(listAppointment)}</div>}
        {!loading && !displayedAppointments.length && <div className="church-calendar-empty-state"><CalendarDays size={28} />
          {calendars.length > 0 && selectedCalendarIds.length === 0 ? <><strong>{visibilityText.empty}</strong><span>{visibilityText.help}</span></>
            : view === "list" && listQuery && visibleAppointments.length ? <div role="status">
              <strong>{listSearchLabels.empty}</strong><br /><span>{listSearchLabels.help}</span>
            </div> : <>
            <strong>No appointments in this view</strong><span>{selectedTags?.size ? "Choose another tag or date to show more appointments." : "Try another date or add an appointment."}</span>
            <button type="button" className="button button-primary" onClick={() => openNew()}><Plus size={15} /> New appointment</button>
          </>}
        </div>}
      </section></div>
    {showInfoScreens && calendarsReady && <CalendarInfoScreenManager key={visibilityScope} departmentId={departmentId}
      csrfToken={csrfToken} calendars={calendars} selectedCalendarIds={selectedCalendarIds} onClose={() => setShowInfoScreens(false)} />}
    {calendarEdit?.departmentId === departmentId && <div className="church-calendar-modal-backdrop" role="presentation">
      <section className="church-calendar-modal" role="dialog" aria-modal="true" aria-labelledby="calendar-edit-heading">
        <header><h2 id="calendar-edit-heading">Edit calendar</h2><button type="button" className="icon-button" aria-label="Close" onClick={() => setCalendarEdit(null)}><X size={18} /></button></header>
        <form onSubmit={(event) => void saveCalendarDetails(event)}>
          <label>Calendar name<input required maxLength={120} value={calendarEdit.name} onChange={(event) => setCalendarEdit({ ...calendarEdit, name: event.target.value })} /></label>
          <label>Color<input type="color" value={calendarEdit.color} onChange={(event) => setCalendarEdit({ ...calendarEdit, color: event.target.value })} /></label>
          <label>Sort order<input type="number" required min={0} max={2_147_483_647} value={calendarEdit.sortOrder} onChange={(event) => setCalendarEdit({ ...calendarEdit, sortOrder: event.target.value })} /><small>Lower numbers appear first within the calendar type.</small></label>
          {calendarEdit.allowMemberAppointments !== undefined && <label className="church-calendar-check">
            <input type="checkbox" checked={calendarEdit.allowMemberAppointments} onChange={(event) => setCalendarEdit({ ...calendarEdit, allowMemberAppointments: event.target.checked })} /> Allow active group members to add appointments
          </label>}
          {calendarEdit.defaultServicePlanTemplateId !== undefined && <label>Default service-plan template
            <select value={calendarEdit.defaultServicePlanTemplateId ?? ""} onChange={(event) => setCalendarEdit({ ...calendarEdit, defaultServicePlanTemplateId: event.target.value || null })}>
              <option value="">No default</option>
              {calendarEdit.defaultServicePlanTemplateId && !calendarDefaultTemplates.some(({ id }) => id === calendarEdit.defaultServicePlanTemplateId)
                && <option value={calendarEdit.defaultServicePlanTemplateId} disabled>Previously selected template is unavailable</option>}
              {calendarDefaultTemplates.map(template => <option value={template.id} key={template.id}>{serviceTemplateLabel(template)}</option>)}
            </select>
            <small>Preselects a template when a manager opens event generation on a recurring appointment.</small>
          </label>}
          <footer><button type="button" className="button button-secondary" onClick={() => setCalendarEdit(null)}>Cancel</button>
            <button type="submit" className="button button-primary" disabled={busy || !calendarEdit.name.trim()}>Save changes</button></footer>
        </form>
      </section></div>}
    {canManageTags && tagManagerDepartment === departmentId && <CalendarTagManager key={departmentId}
      departmentId={departmentId} csrfToken={csrfToken} tags={activeTagDefinitions} visibleCounts={visibleTagCounts}
      onNavigateEntity={onNavigateEntity}
      onClose={() => setTagManagerDepartment(undefined)} onChange={() => setTagRevision((value) => value + 1)}
    />}
    {showCalendarForm && <div className="church-calendar-modal-backdrop" role="presentation"><section className="church-calendar-modal" role="dialog" aria-modal="true" aria-labelledby="calendar-create-heading"><header><div><span className="eyebrow">CALENDAR SETUP</span><h2 id="calendar-create-heading">New calendar</h2></div><button className="icon-button" type="button" aria-label="Close" onClick={() => setShowCalendarForm(false)}><X size={18} /></button></header><form onSubmit={(event) => void createCalendar(event)}><label>Calendar name<input required maxLength={120} value={calendarName} onChange={(event) => setCalendarName(event.target.value)} /></label><label>Calendar type<select value={calendarScope} onChange={(event) => setCalendarScope(event.target.value as Scope)}><option value="personal">Personal</option>{canManageShared && <><option value="community">Community</option><option value="group">Group</option></>}</select></label>{calendarScope === "group" && <label>Group<select required value={groupId} onChange={(event) => setGroupId(event.target.value)}><option value="">Choose group</option>{choices.groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</select></label>}<label>Color<input type="color" value={calendarColor} onChange={(event) => setCalendarColor(event.target.value)} /></label>
      <label>Sort order<input type="number" required min={0} max={2_147_483_647} value={calendarSortOrder} onChange={(event) => setCalendarSortOrder(event.target.value)} /><small>Lower numbers appear first within the calendar type.</small></label>
      {calendarScope === "group" && <label className="church-calendar-check"><input type="checkbox" checked={allowMemberAppointments}
        onChange={(event) => setAllowMemberAppointments(event.target.checked)} /> Allow active group members to add appointments</label>}<footer><button type="button" className="button button-secondary" onClick={() => setShowCalendarForm(false)}>Cancel</button><button type="submit" className="button button-primary" disabled={busy || !calendarName.trim()}><Plus size={15} /> Create calendar</button></footer></form></section></div>}
    {showForm && <div className="church-calendar-modal-backdrop" role="presentation"><section className="church-calendar-modal church-calendar-appointment-modal" role="dialog" aria-modal="true" aria-labelledby="appointment-heading"><header><div><span className="eyebrow">{editing ? "APPOINTMENT DETAILS" : "NEW APPOINTMENT"}</span><h2 id="appointment-heading">{editing ? "Edit appointment" : "Create appointment"}</h2></div><button className="icon-button" type="button" aria-label="Close" disabled={busy && confirmRemoval} onClick={closeAppointmentForm}><X size={18} /></button></header><form onSubmit={(event) => void saveAppointment(event)}
      onInvalidCapture={() => {
        // Reveal invalid fields before the browser tries to focus them.
        if (visibleSection !== "All") flushSync(() => setAppointmentSection("All"));
      }}>
      {sections.length > 2 && <div className="church-calendar-views" role="group" aria-label="Appointment sections" style={{flexWrap:"wrap", marginBottom:12}}>
        {sections.map(section => <button type="button" key={section} className={visibleSection === section ? "active" : ""}
          aria-pressed={visibleSection === section} onClick={() => setAppointmentSection(section)}>{section}</button>)}
      </div>}
      <div className="church-calendar-form-grid">
      <div data-appointment-section="Calendar" style={sectionStyle("Calendar")}>
      {editing?.calendarScope === "group" && <CalendarMeetingRequests
        key={`${departmentId}:${editing.appointmentId}:${editing.originalOccurrenceStartAt ?? editing.occurrenceStartAt}`}
        departmentId={departmentId} csrfToken={csrfToken} appointmentId={editing.appointmentId}
        originalStart={editing.originalOccurrenceStartAt ?? editing.occurrenceStartAt} onChange={() => void load()}
      />}
      {editing && (editing.reminder || canScheduleReminder) && <div className="church-calendar-extra-date wide">
        <strong>Remind me about this occurrence</strong>
        <small>{editing.reminder?.delivered ? "Reminder delivered to your Notifications." : editing.reminder ? "Personal reminder scheduled." : "Receive a reminder in your Notifications."}</small>
        <div>
          {canScheduleReminder && <>
            {editing.allDay ? <>
              <label>Reminder time<input type="time" value={reminderClock} disabled={busy} onChange={(event) => setReminderClock(event.target.value)} /></label>
              <label>Reminder time zone<select value={reminderClockZone} disabled={busy} onChange={(event) => setReminderClockZone(event.target.value)}>
                {reminderZones.map((zone) => <option key={zone} value={zone}>{zone}</option>)}
              </select></label>
            </> : <label>Send reminder<select value={reminderLead} disabled={busy} onChange={(event) => setReminderLead(Number(event.target.value))}>
              <option value={5}>5 minutes before</option><option value={15}>15 minutes before</option>
              <option value={30}>30 minutes before</option><option value={60}>1 hour before</option><option value={1440}>1 day before</option>
            </select></label>}
            <button type="button" className="button button-secondary" disabled={busy || (editing.allDay && !reminderClock)} onClick={() => void changeReminder()}>{editing.reminder ? "Update reminder" : "Set reminder"}</button>
          </>}
          {editing.reminder && <button type="button" className="button button-secondary" disabled={busy} onClick={() => void changeReminder(true)}>Remove reminder</button>}
        </div>
      </div>}
      {editing && canOpenCheckIn(editing) && <div className="church-calendar-extra-date wide">
        <button type="button" className="button button-secondary" onClick={() => openCheckIn(editing)}>Open Check-in</button>
      </div>}
      {editing?.calendarScope === "group" && editing.groupId && canManageGroups && <CalendarGroupMeeting
        key={departmentId + ":" + editing.appointmentId + ":" + (editing.originalOccurrenceStartAt ?? editing.occurrenceStartAt)}
        appointmentId={editing.appointmentId} originalStart={editing.originalOccurrenceStartAt ?? editing.occurrenceStartAt}
        departmentId={departmentId} csrfToken={csrfToken} onOpen={(target) => setAttendance({ departmentId, target })}
      />}
      </div>
      {reviewOccurrences.length > 0 && onNavigateEntity && (visibleSection === "All" || visibleSection === "Events" || visibleSection === "Registration") &&
        <SeriesLinkReview previewActions={reviewPreviewActions} key={editing?.appointmentId} dates={reviewOccurrences} language={language} timeLabel={timeLabel} onNavigateEntity={onNavigateEntity} />}
      <div data-appointment-section="Registration" style={sectionStyle("Registration")}>
        {editorLinks && (editorLinks.signupToken || editorLinks.signupGroupName || editorLinks.eventRegistration) &&
          <div className="church-calendar-list-links wide">{registrationLinks(editorLinks)}</div>}
      </div>
      <div data-appointment-section="Events" style={sectionStyle("Events")}>
        {editorLinks && (editorLinks.linkedEventId || editorLinks.linkedEventCancelled) &&
          <div className="church-calendar-list-links wide">{appointmentLinks(editorLinks, false)}</div>}
      </div><div data-appointment-section="Resources" style={sectionStyle("Resources")}>
      {seriesBookings.length > 0 && <SeriesBookingReview key={editing?.appointmentId} dates={seriesBookings} language={language} timeLabel={timeLabel} actions={bookingActions} />}
      {linkedResourceBookings.length > 0 && <div className="church-calendar-extra-date wide">
        <strong>Resource bookings</strong>
        <ul className="church-calendar-extra-date-list">{linkedResourceBookings.map((booking) => <li key={booking.id}>
          <div><strong>{booking.name}</strong><br /><small>{booking.scope === "occurrence" ? "This occurrence" : "Series link"} · {booking.status === "approved" ? "Confirmed" : booking.status === "requested" ? "Pending approval" : booking.status} · Setup {booking.leadInMinutes} min · Cleanup {booking.cleanupMinutes} min</small>
            <BookingWindow booking={booking} target={editedOccurrence?.resourceWindow ?? editing?.resourceWindow} />
            {booking.timeMismatch && <p role="status">The booking time differs from the appointment. Review it in Resources.</p>}</div>
          {canManageCalendarResources && editing && booking.scope === "occurrence" && (booking.status === "requested" || booking.status === "approved") &&
            <CalendarBookingDescription
              key={`${departmentId}:${editing.appointmentId}:${editing.originalOccurrenceStartAt ?? editing.occurrenceStartAt}:${booking.id}`}
              appointmentId={editing.appointmentId} originalStart={editing.originalOccurrenceStartAt ?? editing.occurrenceStartAt}
              bookingId={booking.id} departmentId={departmentId} csrfToken={csrfToken}
            />}
          {editing && bookingActions(editedOccurrence ?? editing, booking)}
        </li>)}</ul>
      </div>}
      {canBookWithDraft && <CalendarDraftResources key={JSON.stringify([departmentId, accountId, draft.calendarId])}
        draftDate={draft.startsAt} recurring={draft.repeat} privatePurpose={draftCalendar?.scope !== "community" || draft.internalOnly}
        language={language} headers={headers} selections={newResourceBookings} onChange={setNewResourceBookings} disabled={busy} />}
      {(canManageCalendarResources || canBookSavedPersonalOccurrence) && editing?.resourceWindow && editing.resourceWindow.endsAt > editing.resourceWindow.startsAt && <CalendarResourceRequest
        key={JSON.stringify([departmentId, accountId, editing.appointmentId, editing.originalOccurrenceStartAt ?? editing.occurrenceStartAt])}
        appointmentId={editing.appointmentId} occurrenceStartAt={editing.originalOccurrenceStartAt ?? editing.occurrenceStartAt}
        defaultPurpose={editing.calendarScope !== "community" || editing.internalOnly ? privateCalendarBookingPurpose : editing.title}
        privatePurpose={canBookSavedPersonalOccurrence} language={language}
        startsAt={editing.resourceWindow.startsAt} endsAt={editing.resourceWindow.endsAt}
        headers={mutationHeaders} onCreated={(message) => { setNotice(message); void load(); }}
      />}
</div><div data-appointment-section="Calendar" style={sectionStyle("Calendar")}>{templateCalendar && canManageTemplates && (!editing || editing.canManage) &&
  <AppointmentTemplates key={`${accountId ?? ""}:${departmentId}:${templateCalendar.id}:${editing?.appointmentId ?? "new"}:${editing?.occurrenceStartAt ?? ""}`}
    departmentId={departmentId} calendarId={templateCalendar.id} csrfToken={csrfToken} draft={editing ?? draft}
    canSelectPeople={canSelectTemplatePeople} creationSettings={editing ? undefined : templateCreationSettings}
    creationSettingsIssue={editing ? undefined : templateCreationIssue} timing={templateTiming}
    draftImage={editing ? undefined : draftImage.image} imageBlocked={!editing && imageBlocked}
    sourceAppointmentId={editing?.imageUrl ? editing.appointmentId : undefined}
    timingSourceAppointmentId={editing && templateTiming?.recurrence ? editing.appointmentId : undefined}
    apply={editing ? undefined : applyTemplateToAppointment} />}
<label className="wide">Title<input required maxLength={160} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label><label>Calendar<select required value={draft.calendarId} onChange={(event) => { selectAppointmentEventTemplate(); setNewResourceBookings([]); setNewSignupGroup(undefined); draftImage.cancel(); setDraft({ ...draft, calendarId: event.target.value }); }}>{(editing ? writableCalendars.filter((calendar) => calendar.canManage) : writableCalendars).map((calendar) => <option key={calendar.id} value={calendar.id}>{calendar.name}</option>)}</select></label><label>Subtitle<input maxLength={240} value={draft.subtitle} onChange={(event) => setDraft({ ...draft, subtitle: event.target.value })} /></label>{!contributorDraft && choices.canSelectPeople && <div className="church-calendar-person-picker"><label>On behalf of · search People<input type="search" minLength={2} maxLength={80} value={personSearch} onChange={(event) => { setPersonSearch(event.target.value); setDraft({ ...draft, responsibleContactId: "" }); }} placeholder="Enter a name" /></label><label>Person<select value={draft.responsibleContactId} onChange={(event) => setDraft({ ...draft, responsibleContactId: event.target.value })}><option value="">No person selected</option>{personChoices.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label><small>Only People records in this location are available. Contact details are not shared with other calendar viewers.</small></div>}{zoneField}<label>Starts<input type="datetime-local" required value={draft.startsAt} onChange={(event) => setDraft({ ...draft, startsAt: event.target.value })} /></label><label>Ends<input type="datetime-local" required value={draft.endsAt} onChange={(event) => setDraft({ ...draft, endsAt: event.target.value })} /></label><label>Place<input maxLength={200} value={draft.place} onChange={(event) => setDraft({ ...draft, place: event.target.value })} /></label><label>Web link<input type="url" maxLength={1000} value={draft.url} onChange={(event) => setDraft({ ...draft, url: event.target.value })} placeholder="https://" /></label>{!contributorDraft && (!editing || editing.canManage) && <><label>Appointment image<input type="file" accept={appointmentImageTypes} disabled={busy}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) draftImage.select(file);
        }} /><small>JPEG, PNG, GIF or WebP, up to 1 MiB.</small></label>
        {draftImage.loading && <div className="calendar-image-actions wide">
          <span role="status">Loading the template image…</span>
          <button type="button" className="button button-secondary" onClick={draftImage.cancel}>Keep current draft image</button>
        </div>}
        {draftImage.error && <div className="calendar-image-actions wide">
          <span role="alert">{draftImage.error}</span>
          <button type="button" className="button button-secondary" onClick={draftImage.cancel}>Keep current draft image</button>
        </div>}
        {draftImage.image && <NewAppointmentImage file={draftImage.image.file} metadata={draftImage.image.metadata}
          onChange={draftImage.setMetadata} onRemove={draftImage.clear} disabled={busy} />}
      </>}
      {!draftImage.image && editing?.imageUrl && <SavedAppointmentImage
        key={JSON.stringify([departmentId, accountId, editing.appointmentId, editing.occurrenceStartAt])}
        imageUrl={editing.imageUrl} departmentId={departmentId} csrfToken={csrfToken} editable={editing.canManage}
        busy={busy} isRecurring={!!editing.recurrence} onRemove={() => void removeAppointmentImage()} />}
      <div className="wide">
        {editing && !editing.canManage
          ? (editing.description || editing.descriptionMarkdown) && <EventDescription
              source={editing.descriptionMarkdown} fallback={editing.description} className="event-details-description"
              referenceLabels={descriptionLabels} onOpenReference={openDescriptionReference} />
          : <EventDescriptionEditor key={editing ? `${editing.appointmentId}:${editing.occurrenceStartAt}` : "new"}
              value={draft.descriptionMarkdown ?? draft.description} formatted={draft.descriptionMarkdown != null}
              maxLength={8000} referenceLabels={descriptionLabels} onOpenReference={openDescriptionReference}
              onChange={(value) => setDraft((current) => current.descriptionMarkdown == null
                ? { ...current, description: value }
                : { ...current, description: eventDescriptionPlainText(value), descriptionMarkdown: value })}
              onFormattedChange={(formatted, value) => setDraft((current) => ({
                ...current, description: formatted ? eventDescriptionPlainText(value) : value,
                descriptionMarkdown: formatted ? value : null,
              }))}
              renderReferencePicker={(onInsert) => <EventDescriptionReferencePicker departmentId={departmentId} onInsert={onInsert} />}
            />}
      </div>
      {appointmentTags.size > 0 && <ul className="church-calendar-appointment-tags wide" aria-label="Appointment tags">
        {[...appointmentTags].map(([key, label]) => <li key={key}>
          {hasCalendarTagDescription(definitionsByKey.get(key))
            ? <CalendarTagDescriptionButton name={label} language={language} onOpen={() => setOpenTagDescription({ departmentId, key })} />
            : <span className="church-calendar-tag-badge" data-no-translate>{label}</span>}
        </li>)}
      </ul>}
      {(!editing || editing.canManage) && <label>Tags<input value={draft.tags} onChange={(event) => setDraft({ ...draft, tags: event.target.value })} placeholder="Separate with commas" /></label>}{activeTagDefinitions.length > 0 && (!editing || editing.canManage) && <label>Add managed tag<select value="" onChange={(event) => {
        const key = event.target.value;
        if (key) setDraft((current) => {
          const keys = current.tags.split(",").map((tag) => tag.trim()).filter(Boolean);
          if (keys.length < 30 && !keys.some((tag) => tag.toLowerCase() === key)) keys.push(key);
          return { ...current, tags: keys.join(", ") };
        });
      }}><option value="">Choose a tag</option>{activeTagDefinitions.map((tag) => <option key={tag.key} value={tag.key}>{tag.name}</option>)}</select></label>}</div>{!contributorDraft && <><div data-appointment-section="Events" style={sectionStyle("Events")}><CalendarEventPicker key={departmentId} headers={headers} initial={choices.events} value={draft.linkedEventId} onChange={id => { selectAppointmentEventTemplate(id ? "" : undefined); setDraft({ ...draft, linkedEventId: id }); }} />{canCreateEventWithAppointment && <><label>Create linked service event from template
        <select value={createEventTemplateId} onChange={(event) => selectAppointmentEventTemplate(event.target.value)}>
          <option value="">Appointment only</option>
          {draftTemplates.map(template => <option key={template.id} value={template.id}>
            {serviceTemplateLabel(template)}{template.id === draftCalendar?.defaultServicePlanTemplateId ? " (Calendar default)" : ""}
          </option>)}
        </select>
        <small>The appointment title, time, place and description will appear in Services &amp; events.</small>
      </label>{appointmentPositions && appointmentEventTemplate && <StaffingRoleSlotCounts roles={staffingRoles} positions={appointmentPositions}
        onApply={(role, count) => setAppointmentRoleSlotCounts(current => calendarRoleCounts(appointmentEventTemplate.positions, current, role.id, count))} />}</>}</div><div data-appointment-section="Registration" style={sectionStyle("Registration")}><label>Group signup<select value={draft.signupGroupId} onChange={(event) => { setNewSignupGroup(undefined); setDraft({ ...draft, signupGroupId: event.target.value }); }}><option value="">No signup link</option>
        {editing?.signupGroupId && !choices.signupGroups.some(({ id }) => id === editing.signupGroupId) &&
          <option value={editing.signupGroupId}>{editing.signupGroupName ?? "Linked registration group"}</option>}
        {choices.signupGroups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</select><small>Existing public group signup page.</small></label>{canCreateSignupGroup && !signupDraftUnavailable && <div className="church-calendar-extra-date wide">
        <label className="church-calendar-check"><input type="checkbox" checked={!!newSignupGroup}
          onChange={(event) => setNewSignupGroup(event.target.checked ? signupDraftFromTemplate(draft.endsOn) : undefined)} /> {draft.repeat ? "Create registration groups for this series" : "Create a registration group"}</label>
        {draftCalendar?.scope === "personal" && <CalendarPersonalSignupPrivacy language={language} />}
        {newSignupGroup && <>
          {canScheduleNewSignupGroup && <label>When to create registration drafts
            <select value={newSignupGroup.scheduled ? "scheduled" : "now"}
              onChange={(event) => setNewSignupGroup({ ...newSignupGroup, scheduled: event.target.value === "scheduled" })}>
              <option value="now">On appointment save</option>
              <option value="scheduled">A set number of days before each appointment</option>
            </select>
          </label>}
          {!canScheduleNewSignupGroup && draftCalendar?.scope === "community" &&
            <CalendarSignupGenerationNote reason="scheduling_unavailable" language={language} />}
          {newSignupGroup.scheduled && <label>Draft creation lead days
            <input type="number" min={0} max={365} required value={newSignupGroup.leadDays}
              onChange={(event) => setNewSignupGroup({ ...newSignupGroup, leadDays: event.target.value })} />
          </label>}
          {newSignupGroup.scheduled && <>
            <label className="church-calendar-check">
              <input type="checkbox" checked={newSignupGroup.autoPublish}
                onChange={(event) => setNewSignupGroup({ ...newSignupGroup, autoPublish: event.target.checked })} /> Publish signup automatically
            </label>
            {newSignupGroup.autoPublish && <small>The appointment title and signup form will be public. Signup follows the group’s admission settings and closes when a timed appointment starts, or at the end of an all-day occurrence’s date.</small>}
            {newSignupGroup.autoPublish && <label>End group this many days after signup closes
              <input type="number" min={0} max={365} placeholder="Leave active" value={newSignupGroup.deactivateAfterDays}
                onChange={(event) => setNewSignupGroup({ ...newSignupGroup, deactivateAfterDays: event.target.value })} />
              <small>Optional. Ending removes the public signup link and keeps members and history.</small>
            </label>}
          </>}
          {draft.repeat && !newSignupGroup.scheduled && <label>Generate registration groups through
            <input type="date" required min={draft.startsAt.slice(0, 10)} value={newSignupGroup.throughDate}
              onChange={(event) => setNewSignupGroup({ ...newSignupGroup, throughDate: event.target.value })} />
          </label>}
          <CalendarSignupTemplatePicker templates={choices.registrationFormTemplates ?? []} value={newSignupGroup.templateGroupId}
            language={language} scheduled={newSignupGroup.scheduled} disabled={busy}
            onChange={(templateGroupId) => setNewSignupGroup({ ...newSignupGroup, templateGroupId })} />
          <small>{newSignupGroup.scheduled ? (newSignupGroup.autoPublish ? "Signup opens when each occurrence enters the lead time." : "Drafts are prepared when each occurrence enters the lead time.") : draft.repeat ? "Each occurrence through that date gets its own draft group." : "A draft group is created with the appointment."}
            {(!newSignupGroup.scheduled || !newSignupGroup.autoPublish) && " A group manager can review and enable signup in Groups."}</small>
        </>}
      </div>}{editing?.canManage && canManageGroups && draftCalendar?.scope === "community" &&
        <CalendarSignupSchedule key={JSON.stringify([accountId, departmentId, editing.appointmentId])} appointmentId={editing.appointmentId}
          departmentId={departmentId} csrfToken={csrfToken} templates={choices.registrationFormTemplates ?? []} language={language}
          canEnable={signupSchedulesAvailable && savedSignupScheduleEligible}
          unavailableNote={signupGroupsAvailable && !signupSchedulesAvailable && savedSignupScheduleEligible
            ? <CalendarSignupGenerationNote reason="scheduling_unavailable" language={language} /> : undefined} />
      }</div><div data-appointment-section="Resources" style={sectionStyle("Resources")}>{(!editing?.recurrence || scope !== "occurrence") && <CalendarBookingPicker key={departmentId} headers={headers} initial={choices.resourceBookings} more={choices.moreBookings} linked={editing?.resourceBookings} ids={draft.resourceBookingIds} onChange={resourceBookingIds => setDraft({ ...draft, resourceBookingIds })} />}</div></>}
      <div data-appointment-section="Registration" style={sectionStyle("Registration")}>{newSignupReason && <CalendarSignupGenerationNote reason={newSignupReason} language={language} />}
      {signupDraftUnavailable && <div className="church-calendar-extra-date wide">
        {!newSignupReason && <CalendarSignupGenerationNote reason="scheduling_unavailable" language={language} />}
        <button type="button" className="button button-secondary" onClick={() => setNewSignupGroup(undefined)}>{clearSignupGroupRequestLabel(language)}</button>
      </div>}
      </div><div data-appointment-section="Calendar" style={sectionStyle("Calendar")}><label className="church-calendar-check"><input type="checkbox" checked={draft.allDay} onChange={(event) => setDraft({ ...draft, allDay: event.target.checked })} /> All day</label><label className="church-calendar-check"><input type="checkbox" checked={draft.internalOnly} onChange={(event) => { setNewSignupGroup(undefined); setDraft({ ...draft, internalOnly: event.target.checked }); }} /> Internal appointment</label><label className="church-calendar-check wide"><input type="checkbox" checked={draft.repeat} onChange={(event) => setDraft({ ...draft, repeat: event.target.checked })} /><Repeat2 size={15} /> Repeat appointment</label>{draft.repeat && <div className="church-calendar-recurrence wide"><label>Repeat pattern<select value={draft.frequency} onChange={(event) => setDraft({ ...draft, frequency: event.target.value as Frequency })}><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly by date</option><option value="monthly_weekday">Monthly by weekday</option><option value="yearly">Yearly</option><option value="manual">Manual dates</option></select></label><label>Every<input type="number" min={1} max={365} value={draft.interval} onChange={(event) => setDraft({ ...draft, interval: Number(event.target.value) })} /></label>{draft.frequency === "weekly" && <fieldset><legend>Days of week</legend>{weekDays.map((day, index) => <label key={day}><input type="checkbox" checked={draft.weekdays.includes(index)} onChange={(event) => setDraft({ ...draft, weekdays: event.target.checked ? [...draft.weekdays, index] : draft.weekdays.filter((value) => value !== index) })} />{day}</label>)}</fieldset>}{draft.frequency === "monthly_weekday" && <><label>Week of month<select value={draft.weekOfMonth} onChange={(event) => setDraft({ ...draft, weekOfMonth: Number(event.target.value) })}><option value={1}>First</option><option value={2}>Second</option><option value={3}>Third</option><option value={4}>Fourth</option><option value={-1}>Last</option></select></label><label>Weekday<select value={draft.weekday} onChange={(event) => setDraft({ ...draft, weekday: Number(event.target.value) })}>{weekDays.map((day, index) => <option key={day} value={index}>{day}</option>)}</select></label></>}{draft.frequency === "manual" && <div className="church-calendar-manual-dates"><label className="wide">Manual dates<input type="text" placeholder="YYYY-MM-DD, YYYY-MM-DD" value={draft.manualDates} onChange={(event) => setDraft({ ...draft, manualDates: event.target.value })} /><small>Enter up to 100 dates separated by commas.</small></label></div>}<label>End date<input type="date" value={draft.endsOn} onChange={(event) => setDraft({ ...draft, endsOn: event.target.value })} /></label><label>Or after occurrences<input type="number" min={1} max={500} value={draft.count} onChange={(event) => setDraft({ ...draft, count: event.target.value })} /></label></div>}
      {!editing && draft.repeat && <CalendarInitialSeriesAdjustments key={seriesAdjustmentEditorRevision} value={initialSeriesAdjustments}
        onChange={setInitialSeriesAdjustments} allDay={draft.allDay} language={language} disabled={busy} review={seriesAdjustmentReview} />}
      </div>{editing?.canManage && <label className="church-calendar-check wide"><input type="checkbox" checked={notifyCreator} onChange={(event) => setNotifyCreator(event.target.checked)} /> Notify the appointment creator</label>}{editing?.recurrence && <label className="wide">Apply changes<select disabled={busy} value={scope} onChange={(event) => setScope(event.target.value as typeof scope)}><option value="occurrence">This appointment only</option><option value="future">This and following</option><option value="series">Entire series</option></select></label>}<div data-appointment-section="Registration" style={sectionStyle("Registration")}>{showSavedSignup && savedSignupReason && <CalendarSignupGenerationNote reason={savedSignupReason} language={language} />}
      {editing?.recurrence && canGenerateSavedSignup && <div className="church-calendar-extra-date wide"><strong>Generate registration groups</strong>
      {editing.calendarScope === "personal" && <CalendarPersonalSignupPrivacy language={language} />}
      <CalendarSignupTemplatePicker templates={choices.registrationFormTemplates ?? []} value={registrationTemplateId}
        language={language} disabled={busy} onChange={id => { setSignupGenerationFeedback(undefined); setRegistrationTemplateId(id); }} />
      <div><label>Generate through<input type="date" min={editing.seriesStartsAt.slice(0,10)} max={(() => { const date = new Date(`${editing.seriesStartsAt.slice(0,10)}T00:00:00`); date.setFullYear(date.getFullYear() + 5); return dateInput(date); })()} disabled={busy} value={registrationThrough} onChange={(event) => { setSignupGenerationFeedback(undefined); setRegistrationThrough(event.target.value); }} /></label><button type="button" className="button button-secondary" onClick={() => void generateRegistrationGroups()} disabled={!registrationThrough || busy}><Plus size={14} /> {signupFeedback?.preview ? ({ en: "Refresh group dates", de: "Gruppentermine aktualisieren", fr: "Actualiser les dates des groupes", it: "Aggiorna date dei gruppi" })[language] : "Preview groups"}</button></div><small>Creates an unpublished group for each occurrence through this date. Signup starts disabled. Up to 500 occurrences are processed.</small>
      {signupFeedback && <small role={signupFeedback.error ? "alert" : "status"}>{signupFeedback.message}</small>}
      {signupFeedback?.preview?.eligible.length ? <div className="wide">
        <button type="button" className="button button-secondary" disabled={busy}
          onClick={() => setSignupSelection(new Set(signupFeedback.preview?.eligible.map(item => item.original)))}>Select all dates</button>
        <button type="button" className="button button-secondary" disabled={busy}
          onClick={() => setSignupSelection(new Set())}>Clear dates</button>
        {serviceDates.length > 0 && <button type="button" className="button button-secondary" disabled={busy || signupFeedback?.error || !signupMatches.length}
          onClick={() => setSignupSelection(new Set(signupMatches.map(item => item.original)))}>
          {useServices} ({signupMatches.length}/{checkedServiceOriginals.size})
        </button>}
        <ol style={{maxHeight:200,overflowY:"auto"}} aria-label="Planned registration dates">
          {signupFeedback.preview.eligible.map(({original, startsAt}) => <li key={original}>
            <label className="church-calendar-check">
            <input type="checkbox" disabled={busy} checked={signupSelection.has(original)} onChange={event => {
              const checked = event.target.checked;
              setSignupSelection(current => {
                const next = new Set(current);
                if (checked) next.add(original); else next.delete(original);
                return next;
              });
            }} />
            {startsAt.replace("T"," ").slice(0,16)}
            {original !== startsAt && <small> (moved from {original.replace("T"," ").slice(0,16)})</small>}
            </label>
          </li>)}
        </ol>
        <p>These groups will be unpublished with public signup disabled.</p>
        <button type="button" disabled={busy || signupFeedback.error || !signupSelection.size} className="button button-secondary"
          onClick={() => void generateRegistrationGroups(signupFeedback.preview)}>Create draft groups ({signupSelection.size})</button>
        <button type="button" disabled={busy} className="button button-secondary" onClick={() => setSignupGenerationFeedback(undefined)}>Cancel preview</button>
      </div> : null}
      {generatedGroups.length ? <details open={generatedGroups.length === 1}>
        <summary>Draft registration groups ({generatedGroups.length})</summary>
        <ul>{generatedGroups.map(group => <li key={group.groupId}>
          {group.startsAt.replace("T"," ").slice(0,16)}{" "}
          {onNavigateEntity && <button type="button" className="church-calendar-event-link"
            onClick={() => onNavigateEntity("group", group.groupId)}>Open registration group</button>}
          {pairedLink("event", group.original)}
        </li>)}</ul>
      </details> : null}
      </div>}</div><div data-appointment-section="Events" style={sectionStyle("Events")}>{editing?.recurrence && canManageEvents && <div className="church-calendar-extra-date wide"><strong>Generate service events from a template</strong>
      {generatedServices.length > 0 && <details open={generatedServices.length === 1}>
        <summary>Created services ({generatedServices.length})</summary>
        <ul>{generatedServices.map(service => <li key={service.eventId}>
          {service.title} · {service.location} · {service.date} · {service.allDay ? labels.allDay : service.startTime}{" "}
          {onNavigateEntity && <button type="button" className="church-calendar-event-link"
            onClick={() => onNavigateEntity("event", service.eventId)}>{labels.openEvent}</button>}
          {pairedLink("group", service.original)}
        </li>)}</ul>
      </details>}<div><label>Service-plan template<select value={eventTemplateId} onChange={(event) => selectEventTemplate(event.target.value)}><option value="">Choose a template…</option>{seriesTemplates.map(template => <option key={template.id} value={template.id}>{serviceTemplateLabel(template)}</option>)}</select></label>{seriesReview.changed && <div role="alert">
        {resetCounts} {resetVolunteers}
        <button type="button" disabled={busy} onClick={() => selectEventTemplate(selectedServiceTemplate?.id ?? "")}>{reviewTemplate}</button>
      </div>}{seriesPositions && <StaffingRoleSlotCounts roles={staffingRoles} positions={seriesPositionsWithStaff}
        onApply={changeSeriesRoleCount} disabled={busy} />}{choices.canSelectPeople && seriesPositions && seriesPositions.length > 0 && <div className="church-calendar-staff-picker"><label className="wide">Search People to assign<input type="search" minLength={2} maxLength={80} value={eventStaffSearch} onChange={(event) => setEventStaffSearch(event.target.value)} placeholder="Enter at least two letters" /></label>{seriesGroupCandidates.incomplete && <p className="wide" role="status">{translateFor(language, seriesGroupCandidates.loading ? "events.strictGroupsLoading" : "events.strictGroupsUnavailable")} {!seriesGroupCandidates.loading && <button type="button" onClick={seriesGroupCandidates.retry}>{translateFor(language, "events.strictGroupsRetry")}</button>}</p>}<div className="church-calendar-staff-roles">{seriesPositions.map((position, index) => {
          const selectedId = eventStaffAssignments[seriesKeys[index]];
          const eligible = eventStaffOptions.filter(person => canAssignSeriesRole(position, person.id)
            && (person.id === selectedId || (position.qualificationIds ?? []).every(id => person.qualificationIds?.includes(id.toLowerCase()))));
          return <label className="church-calendar-staff-role" key={seriesKeys[index]}><span>{position.name}{position.category ? ` · ${position.category}` : ""}{position.qualificationIds?.length ? " · Qualified volunteers only" : ""}</span><select value={eventStaffAssignments[seriesKeys[index]] ?? ""} onChange={(event) => assignEventStaff(index, event.target.value)}><option value="">Unassigned</option>{eligible.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
          {selectedId && !eligible.some(person => person.id === selectedId) && <option value={selectedId} disabled>{eventStaffLabels[selectedId]} · {translateFor(language, "events.strictGroupsExisting")}</option>}</select></label>;
        })}</div><small className="wide">Selected volunteers are assigned to the matching template role in every generated event. Leave a role unassigned to keep it open.</small></div>}<label>Event kind<select value={eventKind} onChange={(event) => setEventKind(event.target.value as typeof eventKind)}><option value="service">Service</option><option value="meeting">Meeting</option><option value="community">Community</option><option value="other">Other</option></select></label><label className="church-calendar-check"><input type="checkbox" checked={eventRegistrationEnabled} onChange={(event) => setEventRegistrationEnabled(event.target.checked)} /> Enable public event registration</label>{eventRegistrationEnabled && <label>Capacity per event<input type="number" min={1} max={100000} step={1} value={eventRegistrationCapacity} onChange={(event) => setEventRegistrationCapacity(event.target.value)} placeholder="Unlimited" /><small>Public registration requires a community appointment. Find each generated registration link in Services &amp; events.</small></label>}<button type="button" className="button button-secondary" onClick={() => void generateServiceEvents(true)} disabled={!seriesPositions || busy}><Plus size={14} /> Preview this occurrence only</button><label>Generate through<input type="date" min={editing.seriesStartsAt.slice(0,10)} max={(() => { const date = new Date(`${editing.seriesStartsAt.slice(0,10)}T00:00:00`); date.setFullYear(date.getFullYear() + 5); return dateInput(date); })()} value={eventGenerationThrough} disabled={busy} onChange={(event) => { setServiceDates([]); setEventGenerationThrough(event.target.value); }} /></label><button type="button" className="button button-secondary" onClick={() => void generateServiceEvents()} disabled={!eventGenerationThrough || !seriesPositions || busy}><Plus size={14} /> {serviceDates.length ? ({ en: "Refresh service dates", de: "Termine aktualisieren", fr: "Actualiser les dates", it: "Aggiorna date" })[language] : "Preview service dates"}</button></div>
      {serviceDates.length > 0 && <div className="wide">
        {generatedServices.length > 0 && <p role="status">{{
          en: "Select remaining dates and review the template, staffing and registration before creating more services.",
          de: "Weitere Termine auswählen und Vorlage, Besetzung und Anmeldung vor dem Erstellen prüfen.",
          fr: "Sélectionnez les dates restantes et vérifiez le modèle, les affectations et les inscriptions avant de continuer.",
          it: "Seleziona le date rimanenti e verifica il modello, i turni e le iscrizioni prima di continuare.",
        }[language]} ({serviceDates.length})</p>}
        <button type="button" disabled={busy} className="button button-secondary"
          onClick={() => setSelectedDates(new Set(serviceDates.map(date => date.schedule)))}>Select all services</button>
        <button type="button" disabled={busy} className="button button-secondary" onClick={() => setSelectedDates(new Set())}>Clear services</button>
        {Boolean(signupFeedback?.preview?.eligible.length) && <button type="button" className="button button-secondary" disabled={busy || signupFeedback?.error || !serviceMatches.length}
          onClick={() => setSelectedDates(new Set(serviceMatches.map(item => item.schedule)))}>
          {useGroups} ({serviceMatches.length}/{signupSelection.size})
        </button>}
        {serviceShortcuts.size > 0 && <select className="service-date-shortcuts" value="" disabled={busy}
          aria-label={{ en: "Select services by weekday or time", de: "Termine nach Wochentag oder Uhrzeit auswählen",
            fr: "Sélectionner par jour ou heure", it: "Seleziona per giorno o orario" }[language]}
          onChange={event => {
            const group = serviceShortcuts.get(event.currentTarget.value);
            if (group) setSelectedDates(new Set(group.schedules));
          }}>
          <option value="" disabled>{{ en: "Select only…", de: "Nur auswählen…", fr: "Sélectionner uniquement…", it: "Seleziona solo…" }[language]}</option>
          {[...serviceShortcuts].filter(([, group]) => !group.parents || group.parents.every(parent =>
            group.schedules.length < (serviceShortcuts.get(parent)?.schedules.length ?? 0))).map(([id, group]) => <option key={id} value={id}>{group.label} ({group.schedules.length})</option>)}
        </select>}
        <ol aria-label="Planned service dates" style={{maxHeight:240,overflowY:"auto"}}>
          {serviceDates.map(date => <li key={date.original}>
            <label className="church-calendar-check"><input type="checkbox" checked={canSelectServiceDate(date) && selectedDates.has(date.schedule)} disabled={busy || !canSelectServiceDate(date)}
              onChange={event => {
                const checked = event.target.checked;
                setSelectedDates(current => {
                  const next = new Set(current);
                  if (checked) next.add(date.schedule); else next.delete(date.schedule);
                  return next;
                });
              }} />
              {date.title} · {date.location} · {date.date} · {date.allDay ? labels.allDay : plannedServiceTime(date)}
              {!canSelectServiceDate(date) && <small>Public registration unavailable for this appointment</small>}
              {date.original.slice(0,16) !== date.date + "T" + date.startTime && <small> (original {date.original.replace("T"," ").slice(0,16)})</small>}
            </label>
          </li>)}
        </ol>
        <button type="button" className="button button-secondary" disabled={busy || !chosenSchedules.length || !seriesPositions}
          onClick={() => void generateServiceEvents(false, chosenSchedules)}>
          Review selected services ({chosenSchedules.length})</button>
        <button type="button" disabled={busy} className="button button-secondary" onClick={() => setServiceDates([])}>Close service preview</button>
      </div>}
      <small>Shows a preview before creating events. Existing links and cancelled occurrences are skipped. Up to 500 occurrences are processed.</small></div>}</div><div data-appointment-section="Calendar" style={sectionStyle("Calendar")}>{editing?.recurrence && <div className="church-calendar-extra-date wide"><strong>Add an extra date to this series</strong><div><input aria-label="Extra date starts" type="datetime-local" value={extraStart} onChange={(event) => setExtraStart(event.target.value)} /><input aria-label="Extra date ends" type="datetime-local" value={extraEnd} onChange={(event) => setExtraEnd(event.target.value)} /><button type="button" className="button button-secondary" onClick={() => void addExtraDate()} disabled={!extraStart || !extraEnd || busy}><Plus size={14} /> Add date</button></div>{extraDates.length ? <ul className="church-calendar-extra-date-list">{extraDates.map((date) => <li key={date.startsAt}><span>{date.startsAt.replace("T", " ").slice(0,16)} – {date.endsAt.slice(11,16)}</span><button type="button" className="button button-secondary" onClick={() => void removeExtraDate(date)} disabled={busy}>Remove</button></li>)}</ul> : <small>No extra dates have been added.</small>}</div>}</div></div>{confirmRemoval && editing?.canManage && <CalendarRemoval
      key={JSON.stringify([departmentId,accountId,editing.appointmentId,scope,editing.originalOccurrenceStartAt ?? editing.occurrenceStartAt])}
      appointmentId={editing.appointmentId} scope={scope} original={editing.originalOccurrenceStartAt ?? editing.occurrenceStartAt}
      departmentId={departmentId} csrfToken={csrfToken} busy={busy} onBusy={setBusy} onBack={() => setConfirmRemoval(false)}
      onRemoved={(released) => {
        closeAppointmentForm(); setConfirmRemoval(false);
        setNotice(released ? "Appointment removed. " + released + " resource reservations released." : "Appointment removed.");
        void load();
      }}
    />}
    {draftReview.changed && <div className="church-calendar-message church-calendar-error" role="alert">
      {resetCounts} {!createEventTemplateId && noTemplate}
      <button type="button" disabled={busy} onClick={() => {
        setAppointmentSection("Events");
        selectAppointmentEventTemplate(createEventTemplateId);
      }}>{reviewTemplate}</button>
    </div>}
    {saveIssue && ("conflicts" in saveIssue
      ? <CalendarResourceConflicts conflicts={saveIssue.conflicts} language={language} timeZone={saveIssue.timeZone} allDay={saveIssue.allDay} />
      : <p className="church-calendar-message church-calendar-error" role="alert">{saveIssue.message}</p>)}
    <footer>{editing?.canManage && !confirmRemoval && <button type="button" className="button button-danger" onClick={() => setConfirmRemoval(true)} disabled={busy}><Trash2 size={15} /> Remove</button>}<span /><button type="button" className="button button-secondary" disabled={busy && confirmRemoval} onClick={closeAppointmentForm}>Cancel</button><button type="submit" className="button button-primary" disabled={busy || signupDraftUnavailable || imageBlocked || seriesAdjustmentsNeedReview || !draft.title.trim() || !draft.calendarId}><Plus size={15} /> {busy ? "Saving…" : editing ? "Save changes" : "Create appointment"}</button></footer></form></section></div>}
    {describedTag && hasCalendarTagDescription(describedTag) && <CalendarTagDescriptionDialog key={`${departmentId}:${describedTag.key}`}
      departmentId={departmentId} tag={describedTag} language={language} onClose={() => setOpenTagDescription(undefined)}
      onOpenReference={onNavigateEntity ? (reference) => {
        setOpenTagDescription(undefined);
        onNavigateEntity(reference.kind, reference.id);
      } : undefined} />}
  </main>;
}
