import { useEffect, useState } from "react";
import type { CalendarAppointmentTarget } from "./module-registry";
import { formatUserDate } from "./date-format";
import { ChevronDown } from "lucide-react";
import { getActiveLanguage, translate } from "./i18n";
import { GroupSignupQr } from "./EventRegistrationQr";

type Link = CalendarAppointmentTarget & {
  title: string;
  calendarName?: string;
  time?: string;
  signupGroup?: { id: string; name: string };
  publicSignup?: { name: string; token: string };
};

type ServiceStart = Pick<import("@smart-church/contracts").ServiceEvent, "eventDate" | "startTime" | "isAllDay" | "cancelledAt">;

function startWarning(service: ServiceStart, link: Link) {
  const [date, time, cancelled] = {
    en: ["Different date", "Different start time", "Service cancelled"],
    de: ["Abweichendes Datum", "Abweichende Startzeit", "Anlass abgesagt"],
    fr: ["Date différente", "Heure de début différente", "Événement annulé"],
    it: ["Data diversa", "Ora di inizio diversa", "Evento annullato"],
  }[getActiveLanguage()];
  if (service.cancelledAt) return cancelled;
  if (service.eventDate !== link.date) return date;
  if (link.time === undefined) return "";
  if (service.isAllDay) return link.time ? time : "";
  return service.startTime && service.startTime.slice(0,5) !== link.time ? time : "";
}

type CalendarLinkProps = {
  service: ServiceStart;
  departmentId: string; eventId: string; onOpen: (target: CalendarAppointmentTarget) => void;
  onOpenSignupGroup?: (groupId: string) => void;
};

export function EventListCalendarLinks({ calendars, ...props }: CalendarLinkProps & { calendars: string[] }) {
  const [expanded, setExpanded] = useState(false);
  return <details className="event-row-disclosure event-row-calendars" onToggle={event => {
    if (event.target === event.currentTarget) setExpanded(event.currentTarget.open);
  }}>
    <summary>{translate("events.linkedCalendarAppointments")}<small data-no-translate>{calendars.join(" · ")}</small><ChevronDown size={14} /></summary>
    {expanded && <ServiceEventCalendarLinks {...props} showStatus />}
  </details>;
}

export function ServiceEventCalendarLinks({ service, departmentId, eventId, onOpen, onOpenSignupGroup, showStatus }: CalendarLinkProps & {
  showStatus?: boolean;
}) {
  const [links, setLinks] = useState<Link[]>();
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    setLinks(undefined);
    void fetch("/api/modules/church-calendar/service-events/" + eventId + "/calendar-links", {
      headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
    }).then(async response => {
      if (!response.ok) throw new Error();
      const result = await response.json() as Link[];
      if (!Array.isArray(result) || result.some(link => !link?.appointmentId || !link.originalStartAt || !link.date)) throw new Error();
      if (!controller.signal.aborted) setLinks(result);
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [departmentId, eventId, attempt]);
  if (error) return <p role="status">{translate("events.linkedCalendarUnavailable")}{" "}
    <button type="button" className="button button-secondary" onClick={() => setAttempt(current => current + 1)}>
      {translate("events.strictGroupsRetry")}
    </button></p>;
  if (!links?.length) return showStatus ? <p role="status">{links
    ? ({ en: "No visible appointments", de: "Keine sichtbaren Termine", fr: "Aucun rendez-vous visible", it: "Nessun appuntamento visibile" })[getActiveLanguage()]
    : translate("events.linkedCalendarAppointments") + "…"}</p> : null;
  const openCalendar = translate("events.openLinkedCalendar");
  const manageGroup = translate("events.manageLinkedSignupGroup");
  const openForm = translate("events.openLinkedSignupForm");
  return <section className="event-details-section event-calendar-links" aria-label={translate("events.linkedCalendarAppointments")}>
    {links.map(link => {
      const { appointmentId, originalStartAt, date, time, calendarName, title, signupGroup, publicSignup } = link;
      const warning = startWarning(service, link);
      return (
      <div className="event-calendar-link-actions" key={appointmentId + ":" + originalStartAt}>
        {warning && <strong className="user-access-feedback">{warning}</strong>}
        <button className="button button-secondary" type="button"
          onClick={() => onOpen({ appointmentId, originalStartAt, date })}>
          {openCalendar} · <span data-no-translate>{[calendarName, title, formatUserDate(date), time === "" ? translate("events.allDay") : time].filter(Boolean).join(" · ")}</span>
        </button>
        {signupGroup && onOpenSignupGroup && <button className="button button-secondary" type="button"
          onClick={() => onOpenSignupGroup(signupGroup.id)}>{manageGroup} · {signupGroup.name}</button>}
        {publicSignup && <a className="button button-secondary" href={"/join-group/" + encodeURIComponent(publicSignup.token)}
          target="_blank" rel="noreferrer">
          {openForm} · {publicSignup.name}
        </a>}
        {signupGroup && publicSignup && onOpenSignupGroup &&
          <GroupSignupQr key={signupGroup.id + ":" + publicSignup.token} departmentId={departmentId}
            groupId={signupGroup.id} groupName={publicSignup.name} />}
      </div>);
    })}
  </section>;
}
