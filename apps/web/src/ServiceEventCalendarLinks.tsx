import { useEffect, useState } from "react";
import type { CalendarAppointmentTarget } from "./module-registry";
import { formatUserDate } from "./date-format";
import { translate } from "./i18n";
import { GroupSignupQr } from "./EventRegistrationQr";

type Link = CalendarAppointmentTarget & {
  title: string;
  calendarName?: string;
  time?: string;
  signupGroup?: { id: string; name: string };
  publicSignup?: { name: string; token: string };
};

export function ServiceEventCalendarLinks({ departmentId, eventId, onOpen, onOpenSignupGroup }: {
  departmentId: string; eventId: string; onOpen: (target: CalendarAppointmentTarget) => void;
  onOpenSignupGroup?: (groupId: string) => void;
}) {
  const [links, setLinks] = useState<Link[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    setLinks([]);
    void fetch("/api/modules/church-calendar/service-events/" + eventId + "/calendar-links", {
      headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
    }).then(async response => {
      if (!response.ok) throw new Error();
      const result = await response.json() as Link[];
      if (!controller.signal.aborted) setLinks(result);
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [departmentId, eventId, attempt]);
  if (error) return <p role="status">{translate("events.linkedCalendarUnavailable")}{" "}
    <button type="button" className="button button-secondary" onClick={() => setAttempt(current => current + 1)}>
      {translate("events.strictGroupsRetry")}
    </button></p>;
  if (!links.length) return null;
  const openCalendar = translate("events.openLinkedCalendar");
  const manageGroup = translate("events.manageLinkedSignupGroup");
  const openForm = translate("events.openLinkedSignupForm");
  return <section className="event-details-section event-calendar-links" aria-label={translate("events.linkedCalendarAppointments")}>
    {links.map(({ appointmentId, originalStartAt, date, time, calendarName, title, signupGroup, publicSignup }) =>
      <div className="event-calendar-link-actions" key={appointmentId + ":" + originalStartAt}>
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
      </div>
    )}
  </section>;
}
