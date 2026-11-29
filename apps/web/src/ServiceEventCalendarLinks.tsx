import { useEffect, useState } from "react";
import type { CalendarAppointmentTarget } from "./module-registry";

type Link = CalendarAppointmentTarget & { title: string };

export function ServiceEventCalendarLinks({ departmentId, eventId, onOpen }: {
  departmentId: string; eventId: string; onOpen: (target: CalendarAppointmentTarget) => void;
}) {
  const [links, setLinks] = useState<Link[]>([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/modules/church-calendar/service-events/" + eventId + "/calendar-links", {
      headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
    }).then(async response => {
      if (!response.ok) throw new Error();
      const result = await response.json() as Link[];
      if (!controller.signal.aborted) setLinks(result);
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [departmentId, eventId]);
  if (error) return <p role="status">Linked Calendar appointments are unavailable.</p>;
  if (!links.length) return null;
  return <section className="event-details-section" aria-label="Linked Calendar appointments">
    {links.map(link => <button className="button button-secondary" type="button" key={link.appointmentId + ":" + link.originalStartAt}
      aria-label={"Open in Calendar: " + link.title} onClick={() => onOpen(link)}>Open in Calendar{links.length > 1 ? " · " + link.title : ""}</button>)}
  </section>;
}
