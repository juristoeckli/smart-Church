import { useEffect, useState } from "react";
import { translate } from "./i18n";

type Calendar = { id: string; name: string };
type CalendarLink = { eventId: string; calendarId: string; tags?: string[] };
type TagIndex = { label: string; calendarEvents: Map<string, Set<string>> };
export type EventCalendarIndex = {
  calendars: Calendar[];
  eventsByCalendar: ReadonlyMap<string, ReadonlySet<string>>;
  linkedEvents: ReadonlySet<string>;
  tags: ReadonlyMap<string, TagIndex>;
};

const noVisibleCalendar = "unlinked";

export function useEventCalendarIndex(departmentId: string, enabled: boolean, refresh = 0) {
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
        const tags = new Map<string, TagIndex>();
        for (const link of links) {
          const events = eventsByCalendar.get(link.calendarId);
          if (!events) continue;
          events.add(link.eventId);
          linkedEvents.add(link.eventId);
          for (const label of link.tags ?? []) {
            const key = label.trim().normalize("NFC").toLowerCase();
            if (!key) continue;
            const tag = tags.get(key) ?? { label, calendarEvents: new Map() };
            const taggedEvents = tag.calendarEvents.get(link.calendarId) ?? new Set<string>();
            taggedEvents.add(link.eventId);
            tag.calendarEvents.set(link.calendarId, taggedEvents);
            tags.set(key, tag);
          }
        }
        if (!controller.signal.aborted) setResult({ departmentId, index: { calendars, eventsByCalendar, linkedEvents, tags } });
      } catch {
        if (!controller.signal.aborted) setResult({ departmentId });
      }
    })();
    return () => controller.abort();
  }, [departmentId, enabled, refresh]);

  const current = enabled && result?.departmentId === departmentId ? result : undefined;
  return { index: current?.index, failed: Boolean(current && !current.index) };
}

export function eventMatchesCalendar(index: EventCalendarIndex | undefined, filter: string, eventId: string) {
  if (!index || !filter) return true;
  if (filter === noVisibleCalendar) return !index.linkedEvents.has(eventId);
  return index.eventsByCalendar.get(filter)?.has(eventId) ?? true;
}

export function eventMatchesAppointmentTags(index: EventCalendarIndex | undefined, calendar: string, selected: ReadonlySet<string>, eventId: string) {
  if (!index || calendar === noVisibleCalendar || !selected.size) return true;
  let matchesAnyKnownTag = false;
  for (const key of selected) {
    const tag = index.tags.get(key);
    if (!tag) continue;
    matchesAnyKnownTag = true;
    if (index.eventsByCalendar.has(calendar)) {
      if (tag.calendarEvents.get(calendar)?.has(eventId)) return true;
    } else if ([...tag.calendarEvents.values()].some(events => events.has(eventId))) return true;
  }
  return !matchesAnyKnownTag;
}

export function AppointmentTagFilter({ index, calendar, value, onChange, songUsage = false }: {
  index?: EventCalendarIndex;
  calendar: string;
  value: ReadonlySet<string>;
  onChange: (selected: Set<string>) => void;
  songUsage?: boolean;
}) {
  if (!index?.tags.size || calendar === noVisibleCalendar) return null;
  const options = [...index.tags].sort((a, b) => a[1].label.localeCompare(b[1].label));
  const selectedCount = options.filter(([key]) => value.has(key)).length;
  const label = translate(songUsage ? "events.usageAppointmentTags" : "events.appointmentTagFilter");
  return <details className="event-tag-filter">
    <summary>{label}{selectedCount > 0 && ` (${selectedCount})`}</summary>
    <fieldset>
      <legend className="sr-only">{label}</legend>
      {options.map(([key, tag]) => <label key={key}>
        <input type="checkbox" checked={value.has(key)} onChange={event => {
          const next = new Set(value);
          if (event.currentTarget.checked) next.add(key);
          else next.delete(key);
          onChange(next);
        }} />{tag.label}
      </label>)}
      {selectedCount > 0 && <button className="button button-quiet" type="button" onClick={() => onChange(new Set())}>
        {translate("events.clearAppointmentTags")}
      </button>}
    </fieldset>
  </details>;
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
