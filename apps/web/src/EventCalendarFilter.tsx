import { useEffect, useState } from "react";
import { getActiveLanguage, translate } from "./i18n";
import type { CalendarAppointmentTarget } from "./module-registry";
import { formatUserDate } from "./date-format";
import { dutyLabels } from "./modules/church-calendar/duty-labels";

type Calendar = { id: string; name: string };
type CalendarLink = { eventId: string; calendarId: string; tags?: string[] };

export type IssueTarget = CalendarAppointmentTarget & { title: string; time: string; calendarName: string; end?: string; kind: "date" | "time" | "cancelled" };
type ScheduleIssue = { targets?: IssueTarget[]; eventId: string; calendarId: string; kind: string; tags: string[] };
type TagIndex = { label: string; calendarEvents: Map<string, Set<string>> };
export type EventCalendarIndex = {
  calendars: Calendar[];
  eventsByCalendar: ReadonlyMap<string, ReadonlySet<string>>;
  linkedEvents: ReadonlySet<string>;
  issues?: ScheduleIssue[];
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
        const { calendars, links, scheduleIssues } = await response.json() as {
          calendars: Calendar[]; links: CalendarLink[]; scheduleIssues?: ScheduleIssue[];
        };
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
        const issues = (scheduleIssues ?? []).filter(entry => eventsByCalendar.get(entry.calendarId)?.has(entry.eventId));
        if (!controller.signal.aborted) setResult({ departmentId, index: { calendars, eventsByCalendar, linkedEvents, tags, issues } });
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

export function scopedTags(index: EventCalendarIndex | undefined, calendar: string, selected: ReadonlySet<string>) {
  if (!index || !calendar) return new Set(selected);
  return new Set([...selected].filter(key => index.tags.get(key)?.calendarEvents.has(calendar)));
}

export function eventMatchesAppointmentTags(index: EventCalendarIndex | undefined, calendar: string, selected: ReadonlySet<string>, eventId: string, requireAll = false) {
  if (!index || calendar === noVisibleCalendar || !selected.size) return true;
  if (requireAll && selected.size > 1) {
    const tags = [...selected].map(key => index.tags.get(key)).filter((tag): tag is TagIndex => Boolean(tag));
    if (!tags.length) return true;
    const calendars = index.eventsByCalendar.has(calendar) ? [calendar] : [...tags[0].calendarEvents.keys()];
    return calendars.some(id => tags.every(tag => tag.calendarEvents.get(id)?.has(eventId)));
  }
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

export function AppointmentTagFilter({ index, calendar, value, onChange, requireAll, setRequireAll, songUsage = false }: {
  requireAll: boolean;
  setRequireAll: (value: boolean) => void;
  index?: EventCalendarIndex;
  calendar: string;
  value: ReadonlySet<string>;
  onChange: (selected: Set<string>) => void;
  songUsage?: boolean;
}) {
  if (!index?.tags.size || calendar === noVisibleCalendar) return null;
  const options = [...index.tags].filter(([, tag]) => !index.eventsByCalendar.has(calendar) || tag.calendarEvents.has(calendar)).sort((a, b) => a[1].label.localeCompare(b[1].label));
  if (!options.length) return null;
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
      {selectedCount > 1 && <label><input type="checkbox" className="appointment-tags-all" checked={requireAll}
        onChange={event => setRequireAll(event.currentTarget.checked)} />
        {({ en: "Require all tags in one calendar", de: "Alle Tags im selben Kalender erforderlich",
          fr: "Exiger toutes les étiquettes dans un même calendrier", it: "Richiedi tutti i tag nello stesso calendario" })[getActiveLanguage()]}
      </label>}
      {selectedCount > 0 && <button className="button button-quiet" type="button" onClick={() => { onChange(new Set()); setRequireAll(false); }}>
        {translate("events.clearAppointmentTags")}
      </button>}
    </fieldset>
  </details>;
}

export function scopedScheduleIssues(index: EventCalendarIndex | undefined, calendar: string, tags: ReadonlySet<string>, requireAll: boolean) {
  const matches = new Map<string, Map<string, IssueTarget[]>>();
  const selected = [...tags].filter(tag => index?.tags.has(tag));
  for (const issue of index?.issues ?? []) {
    if (calendar && issue.calendarId !== calendar) continue;
    if (selected.length) {
      const labels = new Set(issue.tags.map(tag => tag.trim().normalize("NFC").toLowerCase()));
      if (requireAll ? !selected.every(tag => labels.has(tag)) : !selected.some(tag => labels.has(tag))) continue;
    }
    for (const key of issue.kind === "cancelled" ? [issue.kind] : [issue.kind, "changed"]) {
      if (!matches.has(key)) matches.set(key, new Map());
      const events = matches.get(key)!;
      const targets = events.get(issue.eventId) ?? [];
      targets.push(...(issue.targets ?? []));
      events.set(issue.eventId, targets);
    }
  }
  return matches;
}

export function ScheduleIssueLinks({ targets, onOpen }: {
  targets?: IssueTarget[]; onOpen: (target: CalendarAppointmentTarget) => void;
}) {
  if (!targets?.length) return null;
  return <div className="event-calendar-link-actions">{targets.map(({ appointmentId, originalStartAt, date, time, title }) =>
    <button type="button" className="button button-secondary" key={appointmentId + ":" + originalStartAt}
      onClick={() => onOpen({ appointmentId, originalStartAt, date })}>
      {translate("events.openLinkedCalendar")} · <span data-no-translate>{[title, formatUserDate(date), time || translate("events.allDay")].join(" · ")}</span>
    </button>)}</div>;
}

export function ServiceScheduleFilter({ matches, value, onChange }: {
  matches: ReturnType<typeof scopedScheduleIssues>; value: string; onChange: (value: string) => void;
}) {
  const labels = dutyLabels[getActiveLanguage()];
  return <label className="event-role-category-filter">{labels.scheduleLabel}
    <select value={value} onChange={event => onChange(event.currentTarget.value)}>
      <option value="">{labels.scheduleOptions.all}</option>
      {(["changed", "date", "time", "cancelled"] as const).map(kind =>
        <option key={kind} value={kind}>{labels.scheduleOptions[kind]} ({matches.get(kind)?.size ?? 0})</option>)}
    </select>
  </label>;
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
