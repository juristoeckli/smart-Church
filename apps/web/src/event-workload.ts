import { staffingStatus } from "./staffing-directory";
import type { Contact, ServiceEvent, ServicePosition } from "@smart-church/contracts";

type Assignment = {
  event: ServiceEvent;
  role: string;
  category: string;
  status: "Confirmed" | "Requested" | "Declined" | "Assigned";
  index: number;
};
export type WorkloadLink = "linked" | "imported" | "unlinked";
type Volunteer = { link: WorkloadLink; id: string; contactId?: string; name: string; rows: Assignment[] };

function workloadRoleKey(position: ServicePosition) {
  const normalize = (value = "") => value.trim().normalize("NFC").toLowerCase();
  return position.staffingRoleId ? "id:" + position.staffingRoleId.toLowerCase()
    : JSON.stringify([normalize(position.category), normalize(position.name)]);
}

export function previousVolunteers(
  history: ServiceEvent[], selection: ServiceEvent[], contacts: Contact[], matchesCategory: (position: ServicePosition) => boolean,
  today: string, filters: { fromDate: string; toDate: string; query: string },
) {
  const active = contacts.filter(contact => !contact.archivedAt);
  const dates = selection.filter(event => !event.cancelledAt && (!filters.fromDate || event.eventDate >= filters.fromDate)
    && (!filters.toDate || event.eventDate <= filters.toDate));
  if (!dates.length) return [];
  const openings = new Map<string, { event: ServiceEvent; index: number }[]>();
  for (const event of dates) {
    if (event.importedFrom || event.eventDate < today) continue;
    for (const [index, slot] of (event.positions ?? []).entries()) {
      if (!matchesCategory(slot) || slot.churchToolsManaged || slot.canEditAssignment === false || slot.contactId ||
        slot.assigneeName || slot.guestAssigneeName || slot.sourceAssigneeName || slot.sourcePastorName ||
        slot.responseStatus || slot.sourceResponseStatus) continue;
      const key = workloadRoleKey(slot);
      const matches = openings.get(key) ?? [];
      matches.push({ event, index });
      openings.set(key, matches);
    }
  }
  // Include requests and declines when excluding people already approached for this selection.
  const represented = new Set(buildWorkload(dates, active, matchesCategory,
    { fromDate: "", toDate: "", query: "", status: "" }).map(person => person.contactId));
  return buildWorkload(history.filter(event => event.eventDate < today), active, matchesCategory,
    { fromDate: "", toDate: "", query: filters.query, status: "Confirmed" }).flatMap(person => {
      if (!person.contactId || represented.has(person.contactId)) return [];
      const last = person.rows.reduce((latest, row) =>
        (row.event.eventDate.localeCompare(latest.event.eventDate) ||
          (row.event.startTime ?? "").localeCompare(latest.event.startTime ?? "")) > 0 ? row : latest);
      const daysSince = (Date.parse(today) - Date.parse(last.event.eventDate)) / 86400000;
      const roles = new Set(person.rows.map(row => workloadRoleKey(row.event.positions![row.index])));
      const vacancies = [...roles].flatMap(key => openings.get(key) ?? [])
        .filter(({ event }) => !event.positions?.some(position => position.contactId === person.contactId))
        .sort((a, b) => a.event.eventDate.localeCompare(b.event.eventDate) ||
          (a.event.startTime ?? "").localeCompare(b.event.startTime ?? "") || a.index - b.index);
      return [{ id: person.contactId, name: person.name, last, daysSince, vacancies }];
    }).sort((a, b) => a.last.event.eventDate.localeCompare(b.last.event.eventDate) || a.name.localeCompare(b.name));
}

function inWorkloadRange(event: ServiceEvent, from: string, to: string) {
  return !event.cancelledAt && (!from || event.eventDate >= from) && (!to || event.eventDate <= to);
}

/** Group local calendar dates into Monday–Sunday weeks without daylight-saving offsets.
 * Prefer the most recent stretch on a tie. */
export function consecutiveDutyWeeks(dates: readonly string[]) {
  return consecutiveDutyPeriods(dates, day => Math.floor((day + 3) / 7));
}

export function consecutiveDutyDays(dates: readonly string[]) {
  return consecutiveDutyPeriods(dates, day => day);
}

function consecutiveDutyPeriods(dates: readonly string[], period: (day: number) => number) {
  const periods = new Map<number, Set<string>>();
  for (const date of dates) {
    const day = Date.parse(date + "T00:00:00Z") / 86400000;
    if (!Number.isFinite(day)) continue;
    const key = period(day);
    const days = periods.get(key) ?? new Set<string>();
    days.add(date);
    periods.set(key, days);
  }
  const ordered = [...periods.keys()].sort((a, b) => a - b);
  let count = 0;
  let longest = 0;
  let end = 0;
  for (const [index, key] of ordered.entries()) {
    count = ordered[index - 1] === key - 1 ? count + 1 : 1;
    if (count >= longest) { longest = count; end = index + 1; }
  }
  return { count: longest, dates: new Set(ordered.slice(end - longest, end).flatMap(key => [...periods.get(key)!])) };
}

/** Use the local times printed on the rota. A missing end is not a one-minute shift. */
export function scheduledDutyTime(events: readonly ServiceEvent[]) {
  const known = new Set<string>();
  const unknown = new Set<string>();
  const intervals: [number, number, string][] = [];
  const weeks = new Map<number, { monday: string; sunday: string; minutes: number; overlapMinutes: number; events: Set<string>; untimed: Set<string> }>();
  const date = (day: number) => new Date(day * 86400000).toISOString().slice(0, 10);
  const mondayOf = (day: number) => Math.floor((day + 3) / 7) * 7 - 3;
  function weekFor(monday: number) {
    const week = weeks.get(monday) ?? { monday: date(monday), sunday: date(monday + 6), minutes: 0, overlapMinutes: 0, events: new Set<string>(), untimed: new Set<string>() };
    weeks.set(monday, week);
    return week;
  }
  function minute(time?: string) {
    if (!time || !/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(time)) return NaN;
    return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  }
  for (const event of events) {
    if (known.has(event.id) || unknown.has(event.id) || event.cancelledAt) continue;
    const day = Date.parse(event.eventDate + "T00:00:00Z") / 60000;
    const start = minute(event.startTime);
    const end = minute(event.endTime);
    if (event.isAllDay || !Number.isFinite(day + start + end) || start === end) {
      unknown.add(event.id);
      if (Number.isFinite(day)) weekFor(mondayOf(day / 1440)).untimed.add(event.id);
      continue;
    }
    known.add(event.id);
    intervals.push([day + start, day + end + (end < start ? 1440 : 0), event.id]);
  }
  let minutes = 0;
  let overlapMinutes = 0;
  let overlapThrough = -Infinity;
  let longestId: string | undefined;
  const overlapEvents = new Set<string>();
  let through = -Infinity;
  for (const [start, end, id] of intervals.sort(([a], [b]) => a - b)) {
    // Starts are sorted. Intersect with the furthest previous end and count
    // the union of those intersections, even when three services coincide.
    if (start < through && longestId !== undefined) {
      overlapEvents.add(longestId);
      overlapEvents.add(id);
    }
    if (end > through) longestId = id;
    // Retain overlapping assignments for review, charging each minute only once.
    for (let cursor = start; cursor < end;) {
      const monday = mondayOf(cursor / 1440);
      const stop = Math.min(end, (monday + 7) * 1440);
      const week = weekFor(monday);
      const added = Math.max(0, stop - Math.max(cursor, through));
      week.events.add(id);
      const overlapEnd = Math.min(stop, through);
      const shared = Math.max(0, overlapEnd - Math.max(cursor, overlapThrough));
      week.overlapMinutes += shared;
      overlapMinutes += shared;
      overlapThrough = Math.max(overlapThrough, overlapEnd);
      week.minutes += added;
      minutes += added;
      cursor = stop;
    }
    through = Math.max(through, end);
  }
  const allWeeks = [...weeks.keys()].sort((a, b) => a - b).map(key => weeks.get(key)!);
  const peakMinutes = allWeeks.reduce((peak, week) => Math.max(peak, week.minutes), 0);
  const peakWeeks = allWeeks.filter(week => peakMinutes > 0 && week.minutes === peakMinutes);
  return { minutes, overlapMinutes, overlapEvents, intervals, known, unknown, peakMinutes, peakWeeks, weeks: allWeeks.filter(week => week.minutes > 0), allWeeks };
}

// Both lists are sorted by start time. Merge touching confirmed duties before
// deciding whether an unconfirmed event extends outside the confirmed schedule.
function additionalDutyEvents(all: ReturnType<typeof scheduledDutyTime>, confirmed: ReturnType<typeof scheduledDutyTime>) {
  const ids = new Set<string>();
  if (all.minutes === confirmed.minutes) return ids;
  const windows: [number, number][] = [];
  for (const [start, end] of confirmed.intervals) {
    const last = windows.at(-1);
    if (last && last[1] >= start) last[1] = Math.max(last[1], end);
    else windows.push([start, end]);
  }
  let cursor = 0;
  for (const [start, end, id] of all.intervals) {
    while (cursor < windows.length && windows[cursor][1] <= start) cursor++;
    const window = windows[cursor];
    if (!window || window[0] > start || window[1] < end) ids.add(id);
  }
  return ids;
}

export function workloadEvents(events: readonly ServiceEvent[], from: string, to: string,
  matchesRole?: (position: ServicePosition) => boolean) {
  const included = new Map<string, ServiceEvent>();
  for (const event of events) {
    if (!inWorkloadRange(event, from, to) || (matchesRole && !event.positions?.some(matchesRole))) continue;
    included.set(event.id, event);
  }
  return [...included.values()];
}

export function workloadEventCount(events: readonly ServiceEvent[], from: string, to: string) {
  return workloadEvents(events, from, to).length;
}

export function workloadShare(count: number, total: number) {
  return total ? Math.round(100 * count / total) + "%" : "—";
}

export function buildWorkload(
  events: ServiceEvent[], contacts: Contact[], matchesCategory: (position: ServicePosition) => boolean,
  filters: { fromDate: string; toDate: string; query: string; status: string; link?: WorkloadLink | "" },
) {
  const { fromDate, toDate, status } = filters;
  const query = filters.query.trim().toLowerCase();
  const names = new Map(contacts.map(contact => [contact.id, [contact.firstName, contact.lastName].filter(Boolean).join(" ").trim()]));
  const volunteers = new Map<string, Volunteer>();
  for (const event of events) {
    if (!inWorkloadRange(event, fromDate, toDate)) continue;
    for (const [index, position] of (event.positions ?? []).entries()) {
      if (!matchesCategory(position) || !position.name.trim()) continue;
      const { contactId } = position;
      const state = staffingStatus(position);
      const labels = [position.assigneeName, position.guestAssigneeName, position.sourceAssigneeName, position.sourcePastorName]
        .map(name => name?.trim());
      if (labels.includes("Name hidden in ChurchTools") || labels.includes("Assigned in ChurchTools (name unavailable)")) continue;
      const display = labels.find(Boolean);
      if (!contactId && !display) continue;
      const link = contactId ? "linked" : position.sourceAssigneeName?.trim() || position.sourcePastorName?.trim() || position.churchToolsManaged
        ? "imported" : "unlinked";
      if (filters.link && filters.link !== link) continue;
      if (state === "Unfilled") continue;

      if (status && status !== state) continue;

      // A text label is not an identity, even when another slot has the same name.
      const id = contactId || "slot:" + event.id + ":" + index;
      const volunteer: Volunteer = volunteers.get(id) ?? {
        id, link, ...(contactId && names.has(contactId) ? { contactId } : {}),
        name: (contactId && names.get(contactId)) || display || "Unknown volunteer", rows: [],
      };
      volunteer.rows.push({ event, role: position.name, category: position.category?.trim() ?? "", status: state, index });
      volunteers.set(id, volunteer);
    }
  }
  return Array.from(volunteers.values()).flatMap(person => {
    const rows = !query || person.name.toLowerCase().includes(query) ? person.rows
      : person.rows.filter(row => row.role.toLowerCase().includes(query) || row.category.toLowerCase().includes(query));
    if (!rows.length) return [];
    const active = rows.filter(row => row.status !== "Declined");
    const time = scheduledDutyTime(active.map(row => row.event));
    const confirmedRows = active.filter(row => row.status === "Confirmed");
    const committed = confirmedRows.length === active.length ? time : scheduledDutyTime(confirmedRows.map(row => row.event));
    const confirmedByWeek = new Map(committed.weeks.map(week => [week.monday, week.minutes]));
    const daily = new Map<string, Set<string>>();
    let peak = 0;
    for (const { event } of active) {
      const ids = daily.get(event.eventDate) ?? new Set<string>();
      ids.add(event.id);
      daily.set(event.eventDate, ids);
      peak = Math.max(peak, ids.size);
    }
    return [{
      ...person, rows,
      time, confirmedMinutes: committed.minutes, confirmedByWeek, additionalEvents: additionalDutyEvents(time, committed),
      stretch: consecutiveDutyWeeks([...daily.keys()]),
      consecutiveDays: consecutiveDutyDays([...daily.keys()]),
      dutyDates: daily.size,
      peak,
      peakDates: new Set([...daily].filter(([, ids]) => ids.size === peak).map(([date]) => date)),
      dutyEvents: new Set(active.map(row => row.event.id)).size,
      confirmed: confirmedRows.length,
      requested: rows.filter(row => row.status === "Requested").length,
      declined: rows.filter(row => row.status === "Declined").length,
      assigned: rows.filter(row => row.status === "Assigned").length,
    }];
  }).sort((a, b) => (b.confirmed + b.requested + b.assigned) - (a.confirmed + a.requested + a.assigned)
    || a.name.localeCompare(b.name));
}
