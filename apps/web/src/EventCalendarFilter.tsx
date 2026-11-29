import { useEffect, useState } from "react";
import { translate } from "./i18n";

type Calendar = { id: string; name: string };
type CalendarLink = { eventId: string; calendarId: string };
export type EventCalendarIndex = {
  calendars: Calendar[];
  eventsByCalendar: ReadonlyMap<string, ReadonlySet<string>>;
  linkedEvents: ReadonlySet<string>;
};

const noVisibleCalendar = "unlinked";

export function useEventCalendarIndex(departmentId: string, enabled: boolean) {
  const [result, setResult] = useState<{ departmentId: string; index?: EventCalendarIndex }>();
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch("/api/modules/church-calendar/service-events/calendar-index", {
          headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const { calendars, links } = await response.json() as { calendars: Calendar[]; links: CalendarLink[] };
        const eventsByCalendar = new Map(calendars.map(calendar => [calendar.id, new Set<string>()]));
        const linkedEvents = new Set<string>();
        for (const link of links) {
          const events = eventsByCalendar.get(link.calendarId);
          if (!events) continue;
          events.add(link.eventId);
          linkedEvents.add(link.eventId);
        }
        if (!controller.signal.aborted) setResult({ departmentId, index: { calendars, eventsByCalendar, linkedEvents } });
      } catch {
        if (!controller.signal.aborted) setResult({ departmentId });
      }
    })();
    return () => controller.abort();
  }, [departmentId, enabled]);

  const current = enabled && result?.departmentId === departmentId ? result : undefined;
  return { index: current?.index, failed: Boolean(current && !current.index) };
}

export function eventMatchesCalendar(index: EventCalendarIndex | undefined, filter: string, eventId: string) {
  if (!index || !filter) return true;
  if (filter === noVisibleCalendar) return !index.linkedEvents.has(eventId);
  return index.eventsByCalendar.get(filter)?.has(eventId) ?? true;
}

export function EventCalendarFilter({ index, value, onChange, songUsage = false }: {
  index?: EventCalendarIndex;
  value: string;
  onChange: (value: string) => void;
  songUsage?: boolean;
}) {
  if (!index?.calendars.length) return null;
  const selected = value === noVisibleCalendar || index.eventsByCalendar.has(value) ? value : "";
  return <label className={songUsage ? undefined : "event-role-category-filter"}>
    {translate(songUsage ? "events.songUsageCalendar" : "events.eventCalendarFilter")}
    <select value={selected} onChange={event => onChange(event.currentTarget.value)}>
      <option value="">{translate("events.calendarFilterAll")}</option>
      {index.calendars.map(calendar => <option key={calendar.id} value={calendar.id}>{calendar.name}</option>)}
      <option value={noVisibleCalendar}>{translate("events.calendarFilterUnlinked")}</option>
    </select>
  </label>;
}
