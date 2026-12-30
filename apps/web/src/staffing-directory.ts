import type { Contact, ServiceEvent, ServicePlanItem, ServicePosition } from "@smart-church/contracts";

export function responsibleIdsForEvent(event: ServiceEvent) {
  return [...new Set(event.responsibleContactIds ?? (event.responsibleContactId ? [event.responsibleContactId] : []))];
}

export const responsibilityFilters = [
  ["unassigned", "No responsible person"],
  ["assigned", "Has a responsible person"],
  ["shared", "Multiple responsible people"],
  ["unavailable", "Unavailable responsible contact"],
] as const;

export function matchesResponsibility(event: ServiceEvent, filter: string, directory: ReadonlyMap<string, string>) {
  if (!filter) return true;
  const ids = responsibleIdsForEvent(event);
  const count = ids.length + archivedCount(event);
  switch (filter) {
    case "unassigned": return count === 0;
    case "assigned": return count > 0;
    case "shared": return count > 1;
    case "unavailable": return count > ids.length || ids.some(id => !directory.get(id));
    default: return ids.includes(filter);
  }
}

export function staffingDirectory(contacts: readonly Contact[]) {
  return new Map(contacts.filter(contact => !contact.archivedAt).map(contact =>
    [contact.id, [contact.firstName, contact.lastName].filter(Boolean).join(" ").trim()]));
}

export function serviceEditTargets(events: readonly ServiceEvent[], anchor: ServiceEvent | null, scope: "single" | "following" | "all") {
  if (!anchor) return [];
  if (scope === "single" || !anchor.seriesId) return [anchor];
  const compare = (a: ServiceEvent, b: ServiceEvent) => a.eventDate.localeCompare(b.eventDate)
    || a.startTime.localeCompare(b.startTime) || a.id.localeCompare(b.id);
  return events.filter(event => event.seriesId === anchor.seriesId && (scope === "all" || compare(event, anchor) >= 0)).sort(compare);
}

export function archivedRemovalScope(events: readonly ServiceEvent[], anchor: ServiceEvent | null, scope: "single" | "following" | "all") {
  return serviceEditTargets(events, anchor, scope).flatMap(event => event.archivedResponsibles?.local
    ? [{ eventId: event.id, count: event.archivedResponsibles.local }] : []);
}

function archivedCount(event: ServiceEvent) {
  return (event.archivedResponsibles?.local ?? 0) + (event.archivedResponsibles?.synced ?? 0);
}

export function responsiblePeople(event: ServiceEvent, directory: ReadonlyMap<string, string>, unavailableLabel?: string) {
  const ids = responsibleIdsForEvent(event);
  const people: { id?: string; name: string }[] = ids.flatMap(id => {
    const name = directory.get(id);
    return name ? [{ id, name }] : [];
  });
  const missing = ids.length - people.length + archivedCount(event);
  if (missing && unavailableLabel) people.push({ name: unavailableLabel + " (" + missing + ")" });
  return people;
}

export function isStaffingPlaceholder(value?: string) {
  return value === "Name hidden in ChurchTools" || value === "Assigned in ChurchTools (name unavailable)";
}

export function staffingLabel(position: ServicePosition) {
  const labels = [position.assigneeName, position.guestAssigneeName, position.sourceAssigneeName, position.sourcePastorName]
    .map(value => value?.trim());
  return labels.find(isStaffingPlaceholder) || labels.find(Boolean);
}

export function matchesEventRoleTarget(event: ServiceEvent, target: import("./module-registry").EventRoleTarget) {
  const slot = event.positions?.[target.roleNumber - 1];
  if (!slot || (!target.report && slot.contactId !== target.contactId) || slot.name !== target.role ||
      (target.category !== undefined && (slot.category?.trim() ?? "") !== target.category) ||
    (target.staffingRoleId !== undefined && (slot.staffingRoleId ?? null) !== target.staffingRoleId) ||
      (target.assignmentLabel !== undefined && (staffingLabel(slot) ?? null) !== target.assignmentLabel)) return false;
  if (target.report) return !event.cancelledAt && event.eventDate === target.report.date &&
    target.assignmentLabel !== undefined && target.category !== undefined &&
    staffingStatus(slot).toLowerCase() === target.report.response;
  const expected = target.conflict;
  if (!expected) return true;
  return !event.cancelledAt && event.eventDate === expected.eventDate &&
    (event.isAllDay ? null : event.startTime?.slice(0, 5) ?? null) === expected.start &&
    (expected.end === undefined || (event.isAllDay ? null : event.endTime?.slice(0, 5) ?? null) === expected.end) &&
    (slot.category?.trim() ?? "") === expected.category &&
    (dutyResponse(slot) ?? "assigned") === expected.response;
}

export function staffingAssignment(position: ServicePosition, directory: ReadonlyMap<string, string>) {
  const label = staffingLabel(position);
  const hidden = isStaffingPlaceholder(label);
  const contactId = !hidden && position.contactId && directory.get(position.contactId) ? position.contactId : undefined;
  const assignee = (contactId && directory.get(contactId)) || label || (position.contactId ? "Assigned person unavailable" : "");
  const status = staffingStatus(position);
  return { assignee, contactId, status };
}

// Match complete role names or components of combined duties such as "Ton / Bild".
// Keep the imported labels unchanged for exact filters and exports.
function roleMatcher(...patterns: RegExp[]) {
  return (name: string) => name.normalize("NFC").split(/[/,&+;|()]+/u).some(part => {
    const label = part.trim().replace(/\s+/gu, " ").replace(/(?:\s*[-–:]?\s*(?:#\s*)?\d+)$/u, "").trim();
    return patterns.some(pattern => pattern.test(label));
  });
}

export const serviceRoleFamilies = {
  Audio: roleMatcher(/^(?:ton(?:technik|techniker(?:in)?|dienst)?|audio(?: tech(?:nician)?|technik| engineer)?|sound(?: tech(?:nician)?| engineer| desk)?|mischpult|foh|son(?:orisation)?|technicien(?:ne)? son|fonico|tecnico audio)$/iu,
    /^(?:foh[ -]?(?:technik|mischung|engineer)|monitor(?:mix|technik| sound| engineer)|ton-technik|tonregie|saalton|livestream[ -]?(?:ton|audio)|audio[ -]?(?:mixer|regie)|régie son|tecnico del suono)$/iu),
  Video: roleMatcher(/^(?:bild(?:technik|dienst)?|vid[eé]o(?:technik| tech(?:nician)?| operator)?|kamera|camera(?: operator)?|live[ -]?stream(?:ing)?|streaming|beamer|projektion|projection|proiezione|regia video|régie vidéo)$/iu,
    /^(?:bildregie|bildmischer(?:in)?|videoregie|kameramann|kamerafrau|kameratechnik|livestream[ -]?(?:regie|video)|video (?:director|switcher)|vision mixer|cadreur|cadreuse|operatore video)$/iu),
  Music: roleMatcher(/^(?:band(?:leitung|leader)?|music(?: team| director)?|musik(?:team|leitung)?|musique|musica|worship(?: team| leader)?|lobpreis(?:team|leitung)?|louange|lode|gesang|vocals?|sänger(?:in)?|chant|canto|chor|choir|chorale|coro|piano|klavier|keyboard|keys|guitar|gitarre|guitare|chitarra|bass|basse|basso|drums|schlagzeug|batterie|batteria)$/iu,
    /^(?:(?:e|akustik|western|lead|rhythmus)[ -]?gitarre|e[ -]?bass|(?:electric|acoustic|lead|rhythm|bass) guitar|(?:backing|lead) vocals?|backinggesang|percussion|caj[oó]n|violine|geige|violin|violon|violino|cello|flöte|flute|flûte|flauto|saxophone?|orgel|organ|orgue|organo|guitare (?:électrique|acoustique)|chitarra (?:elettrica|acustica))$/iu),
  Moderation: roleMatcher(/^(?:mod[eé]ration|moderator(?:in)?|moderazione|moderator[ei]|moderatrice|gottesdienstleitung|service (?:leader|host)|worship service leader|animation|présidence|conduzione)$/iu,
    /^(?:gottesdienst[ -]?(?:moderation|moderator(?:in)?|leiter(?:in)?)|gd[ -]?(?:leitung|moderation)|service moderator|culte[ -]animation|animation du culte|conduzione del culto)$/iu),
};

export function isPreachingRole(name: string) {
  const role = name.normalize("NFC").trim().replace(/\s+/gu, " ").replace(/ ?(?:# ?[1-9]\d?|\([1-9]\d?\)|[1-9]\d?)$/u, "");
  const title = /^(?:predigt|(?:gast[ -]?)?prediger(?:[/:*]?in|\(in\))?|(?:guest )?preacher|sermon|prédication|prédicateur|prédicatrice|predicazione|predicatore|predicatrice)$/iu;
  if (title.test(role)) return true;
  if (role.split(/[\/|]/u, 5).length === 5) return false;
  for (const separator of role.matchAll(/[\/|]/gu)) {
    if (title.test(role.slice(0, separator.index).trim()) && title.test(role.slice(separator.index + 1).trim())) return true;
  }
  return false;
}

export function eventPreachers(event: ServiceEvent, directory: ReadonlyMap<string, string>) {
  const preachers = new Set<string>();
  for (const position of event.positions ?? []) {
    if ((position.responseStatus ?? position.sourceResponseStatus) === "declined" ||
      !isPreachingRole(position.name)) continue;
    const label = staffingLabel(position);
    if (isStaffingPlaceholder(label)) continue;
    const name = (position.contactId && directory.get(position.contactId)) || label;
    if (name) preachers.add(name);
  }
  return [...preachers];
}

function searchText(value: string) {
  return value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("ß", "ss");
}

export function eventSearchTerms(query: string) {
  return searchText(query).split(/\s+/).filter(Boolean);
}

function cueSearchFields(item: ServicePlanItem, directory: ReadonlyMap<string, string>) {
  if (item.songRestricted) return [];
  if (item.isSectionHeading) return [item.title];
  const fields = [item.title, item.notes, item.responsibilityText?.replace(/\[[^\[\]]+\]\??/g, " "), item.position, ...(item.responsiblePositions ?? [])];
  for (const id of item.responsibleContactIds ?? []) {
    const name = directory.get(id) ?? directory.get(id.toLowerCase());
    if (name && !isStaffingPlaceholder(name)) fields.push(name);
  }
  return fields;
}

export function matchingScheduleCues(event: ServiceEvent, directory: ReadonlyMap<string, string>, terms: readonly string[],
  songDetails?: (item: ServicePlanItem) => string | undefined) {
  if (!terms.length || event.cancelledAt || !event.timePlan?.length) return [];
  const key = (name: string) => name.trim().normalize("NFC").toLowerCase();
  const team = new Map<string, string[]>();
  for (const slot of event.positions ?? []) {
    if ((slot.responseStatus ?? slot.sourceResponseStatus) === "declined") continue;
    const { assignee } = staffingAssignment(slot, directory);
    if (!assignee || isStaffingPlaceholder(assignee) || assignee === "Assigned person unavailable") continue;
    const role = key(slot.name);
    team.set(role, [...(team.get(role) ?? []), assignee]);
  }
  return (event.timePlan ?? []).flatMap((item, index) => {
    if (item.songRestricted || item.isSectionHeading) return [];
    const fields = cueSearchFields(item, directory);
    for (const role of [item.position, ...(item.responsiblePositions ?? [])]) {
      if (role) fields.push(...(team.get(key(role)) ?? []));
    }
    if (item.songId) fields.push(songDetails?.(item));
    const text = searchText(fields.filter(Boolean).join(" "));
    return terms.some(term => text.includes(term)) ? [{ item, index }] : [];
  });
}

export function matchesEventSearch(event: ServiceEvent, directory: ReadonlyMap<string, string>,
  terms: readonly string[], kind: string, displayDate: string, linkedLabels: readonly string[] = []) {
  if (!terms.length) return true;
  const fields = [...linkedLabels, event.title, event.description, event.cancelledAt ? event.cancellationReason : undefined, kind, event.location, event.room, event.eventDate, displayDate,
    ...(event.pastorNames ?? []).filter(name => !isStaffingPlaceholder(name.trim())), ...responsiblePeople(event, directory).map(person => person.name)];
  for (const item of event.timePlan ?? []) fields.push(...cueSearchFields(item, directory));
  for (const position of event.positions ?? []) {
    fields.push(position.name, position.category);
    // Use the displayed identity only. A concealed assignment can still carry a linked contact ID.
    const { assignee } = staffingAssignment(position, directory);
    if (!isStaffingPlaceholder(assignee) && assignee !== "Assigned person unavailable") fields.push(assignee);
  }
  const text = searchText(fields.filter(Boolean).join(" "));
  return terms.every(term => text.includes(term));
}

// Compare local calendar minutes, independent of the browser's time zone or daylight saving changes.
export type ScheduleDraft = Pick<ServiceEvent, "eventDate" | "isAllDay" | "startTime" | "endTime" | "location" | "room" | "positions" | "assetIds">;
function eventWindow(event: ScheduleDraft) {
  const day = Date.parse(event.eventDate + "T00:00:00Z") / 60000;
  const minute = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  if (event.isAllDay) return [day, day + 1440];
  const start = day + minute(event.startTime);
  const end = event.endTime ? day + minute(event.endTime) : start;
  return [start, end < start ? end + 1440 : end === start ? start + 1 : end];
}

export function staffingEndDate(event: Pick<ScheduleDraft, "eventDate" | "isAllDay" | "startTime" | "endTime">) {
  if (event.isAllDay || !event.endTime) return "";
  if (event.endTime >= event.startTime) return event.eventDate;
  const next = new Date(event.eventDate + "T00:00:00Z");
  if (!Number.isFinite(next.getTime())) return "";
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

export function nextServiceGatherings(events: readonly ServiceEvent[], timeZone: string, now: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(now);
  const local = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const today = Date.parse(local.year + "-" + local.month + "-" + local.day + "T00:00:00Z") / 60000;
  const minute = today + Number(local.hour) * 60 + Number(local.minute);
  const candidates: { event: ServiceEvent; start: number }[] = [];
  let firstDay = Infinity;
  for (const event of events) {
    if (event.cancelledAt) continue;
    const [start, end] = eventWindow(event);
    if (end <= minute || !Number.isFinite(end)) continue;
    // Include ongoing overnight services alongside today's events.
    const day = Math.max(today, Math.floor(start / 1440) * 1440);
    if (day > firstDay) continue;
    if (day < firstDay) candidates.length = 0;
    firstDay = day;
    candidates.push({ event, start });
  }
  return candidates.sort((a, b) => Number(Boolean(a.event.isAllDay)) - Number(Boolean(b.event.isAllDay))
    || a.start - b.start || a.event.title.localeCompare(b.event.title)).map(entry => entry.event);
}

export function visibleDutySlots(event: Pick<ServiceEvent, "positions">) {
  return (event.positions ?? []).flatMap((position, index) =>
    position.contactId && !isStaffingPlaceholder(staffingLabel(position))
      && (position.responseStatus ?? position.sourceResponseStatus) !== "declined"
      ? [{ contactId: position.contactId, roleNumber: index + 1, role: position.name, category: position.category }] : []);
}

function visibleDuties(event: Pick<ServiceEvent, "positions">) {
  return visibleDutySlots(event).map(slot => slot.contactId);
}

export function reviewedStaffingSlot(schedule: readonly ServiceEvent[], staffingRoleId: string, row: {
  eventId: string; eventDate?: string; startTime?: string; endTime?: string; allDay?: boolean;
  positionIndex?: number; positions?: readonly { positionIndex: number; name: string; occupied: boolean }[];
}) {
  const index = row.positionIndex;
  if (index === undefined || !Number.isSafeInteger(index) || index < 0) return;
  const event = schedule.find(item => item.id === row.eventId && !item.cancelledAt);
  const role = event?.positions?.[index];
  const preview = row.positions?.find(item => item.positionIndex === index);
  if (!event || !role || !preview || role.name !== preview.name || role.staffingRoleId !== staffingRoleId
    || Boolean(role.contactId || role.guestAssigneeName) !== preview.occupied
    || event.eventDate !== row.eventDate || Boolean(event.isAllDay) !== Boolean(row.allDay)) return;
  if (!row.allDay && (event.startTime?.slice(0, 5) !== row.startTime || (event.endTime?.slice(0, 5) || undefined) !== row.endTime)) return;
  return { event, index, name: role.name };
}

// Point events use a one-minute window for detection only.
function hasDutyDuration(event: ServiceEvent) {
  return event.isAllDay || (event.endTime && event.endTime.slice(0, 5) !== event.startTime.slice(0, 5));
}

export function dutyOverlapTime(first: ServiceEvent, second: ServiceEvent) {
  if (!hasDutyDuration(first) || !hasDutyDuration(second)) return "";
  const [a, b] = eventWindow(first);
  const [c, d] = eventWindow(second);
  return overlapTimeLabel(a, b, c, d);
}

export function overlapTimeLabel(a: number, b: number, c: number, d: number) {
  const start = Math.max(a, c);
  const end = Math.min(b, d);
  if (!(start < end)) return "";
  const clock = (minute: number) => new Date(minute * 60000).toISOString().slice(11, 16);
  const overnight = Math.floor(start / 1440) !== Math.floor(end / 1440);
  return clock(start) + "–" + clock(end) + (overnight ? " (+1)" : "") + " · " + (end - start) + " min";
}

export function conflictingVolunteerSlots(target: ServiceEvent, events: ServiceEvent[], contactId: string) {
  if (!contactId || target.cancelledAt) return [];
  const [start, end] = eventWindow(target);
  return events.flatMap(event => {
    if (event.id === target.id || event.cancelledAt) return [];
    const [from, until] = eventWindow(event);
    if (!(from < end && start < until)) return [];
    return visibleDutySlots(event).filter(slot => slot.contactId === contactId && slot.role)
      .map(slot => ({ event, slot }));
  });
}

export function overlappingDuties(events: ServiceEvent[], selected: ReadonlyMap<string, ReadonlySet<string>>) {
  type Slot = { event: ServiceEvent; start: number; end: number };
  const slots: Slot[] = [];
  for (const event of events) {
    if (event.cancelledAt) continue;
    const [start, end] = eventWindow(event);
    if (start < end) slots.push({ event, start, end });
  }
  slots.sort((a, b) => a.start - b.start);
  const ongoing = new Map<string, Slot[]>();
  const conflicts: { contactId: string; first: ServiceEvent; second: ServiceEvent; minutes?: number }[] = [];
  for (const current of slots) {
    for (const contactId of new Set(visibleDuties(current.event))) {
      const matches = selected.get(contactId);
      if (!matches?.size) continue;
      const concurrent = (ongoing.get(contactId) ?? []).filter(item => item.end > current.start);
      for (const prior of concurrent) {
        if (prior.event.id !== current.event.id && (matches.has(prior.event.id) || matches.has(current.event.id))) {
          const minutes = hasDutyDuration(prior.event) && hasDutyDuration(current.event)
            ? Math.min(prior.end, current.end) - current.start : undefined;
          conflicts.push({ contactId, first: prior.event, second: current.event, minutes });
        }
      }
      concurrent.push(current);
      ongoing.set(contactId, concurrent);
    }
  }
  return conflicts;
}

export function restoreConflicts(event: ScheduleDraft & { id?: string }, events: readonly ServiceEvent[]) {
  const [start, end] = eventWindow(event);
  const volunteers = new Set(visibleDuties(event));
  const assets = new Set(event.assetIds);
  const normalize = (label?: string) => label?.normalize("NFC").trim().toLowerCase() ?? "";
  const room = normalize(event.room);
  return events.flatMap(other => {
    if (other.cancelledAt || other.id === event.id) return [];
    const [from, until] = eventWindow(other);
    if (!(from < end && start < until)) return [];
    const sameRoom = Boolean(room && room === normalize(other.room) && normalize(event.location) === normalize(other.location));
    const asset = Boolean(other.assetIds?.some(id => assets.has(id)));
    const volunteer = visibleDuties(other).some(id => volunteers.has(id));
    return sameRoom || asset || volunteer ? [{ event: other, sameRoom, asset, volunteer }] : [];
  });
}

const missingTeams = {
  missingAudio: serviceRoleFamilies.Audio,
  missingVideo: serviceRoleFamilies.Video,
  missingMusic: serviceRoleFamilies.Music,
  missingModeration: serviceRoleFamilies.Moderation,
};
export const serviceTeamChecks = ["missingPreaching", "missingAudio", "missingVideo", "missingMusic", "missingModeration"] as const;
export const pendingReviewTeams = {
  pendingPastor: "missingPastor", pendingPreacher: "missingPreacher",
  pendingAudio: "missingAudio", pendingVideo: "missingVideo",
  pendingMusic: "missingMusic", pendingModeration: "missingModeration",
} as const satisfies Record<string, ReviewTeam>;

export function isPendingReviewTeam(value: string): value is keyof typeof pendingReviewTeams {
  return Object.hasOwn(pendingReviewTeams, value);
}

export type ChurchToolsRosterFilter = "missingPastor" | "missingPreacher" | "emptyChurchTools" | keyof typeof pendingReviewTeams | "pendingTeam" | "pendingMixed" | "partialTeam" | "coverTeam" | "missingAnyTeam" | typeof serviceTeamChecks[number];

export function isChurchToolsRosterFilter(value: string): value is ChurchToolsRosterFilter {
  return value === "pendingMixed" || value === "partialTeam" || value === "coverTeam" || value === "missingPastor" || value === "missingPreacher" || value === "pendingTeam" || isPendingReviewTeam(value) || value === "emptyChurchTools" || value === "missingAnyTeam" || value === "missingPreaching" || Object.hasOwn(missingTeams, value);
}

export type MissingTeamReason = "absent" | "vacant" | "declined" | "hidden" | "unknown";

export function teamAwaitingConfirmation(event: ServiceEvent, team: typeof serviceTeamChecks[number],
  directory: ReadonlyMap<string, string>, isPastor: (name: string) => boolean) {
  return pendingTeamPositions(event, team, directory, isPastor).length > 0;
}

export function pendingTeamPositions(event: ServiceEvent, team: ReviewTeam | "custom",
  directory: ReadonlyMap<string, string>, isPastor: (name: string) => boolean,
  mode: "mixed" | "unconfirmed" = "unconfirmed") {
  const confirmed = new Set<string>();
  if (event.cancelledAt || event.kind !== "service" || !(event.importedFrom === "churchtools" || event.churchToolsAttachmentSource)) return [];
  const pending: number[] = [];
  for (const [index, slot] of (event.positions ?? []).entries()) {
    if (!matchesDutyGroup(slot, team, isPastor)) continue;
    const status = slot.responseStatus ?? slot.sourceResponseStatus;
    const label = staffingLabel(slot) || (slot.contactId && directory.get(slot.contactId)?.trim());
    if (!label || isStaffingPlaceholder(label)) continue;
    if (status === "accepted") confirmed.add(team === "custom" ? customDutyKey(slot) : team);
    if (status === "pending") pending.push(index);
  }
  return pending.filter(index => confirmed.has(team === "custom" ? customDutyKey(event.positions![index]) : team) === (mode === "mixed"));
}

export type ReviewTeam = typeof serviceTeamChecks[number] | "missingPastor" | "missingPreacher";

function matchesReviewTeam(name: string, team: ReviewTeam, isPastor: (name: string) => boolean) {
  if (team === "missingPastor") return isPastor(name);
  if (team === "missingPreacher") return isPreachingRole(name);
  if (team === "missingPreaching") return isPastor(name) || isPreachingRole(name);
  return missingTeams[team](name);
}

export function partialTeamIssues(event: ServiceEvent, team: ReviewTeam,
  directory: ReadonlyMap<string, string>, isPastor: (name: string) => boolean) {
  return teamCoverage(event, team, directory, isPastor, true);
}

export function customDutyKey(slot: ServicePosition): `custom:${string}` {
  return `custom:${JSON.stringify([slot.category?.trim() || "", slot.name.trim()])}`;
}

function matchesDutyGroup(slot: ServicePosition, team: ReviewTeam | "custom", isPastor: (name: string) => boolean) {
  return team === "custom"
    ? Boolean(slot.name.trim()) && !serviceTeamChecks.some(check => matchesReviewTeam(slot.name, check, isPastor))
    : matchesReviewTeam(slot.name, team, isPastor);
}

export function teamCoverage(event: ServiceEvent, team: ReviewTeam | "custom",
  directory: ReadonlyMap<string, string>, isPastor: (name: string) => boolean, partialOnly = false) {
  if (event.cancelledAt || event.kind !== "service" || !(event.importedFrom === "churchtools" || event.churchToolsAttachmentSource)) return [];
  const gaps: { index: number; reason: MissingTeamReason }[] = [];
  const staffed = new Set<string>();
  for (const [index, slot] of (event.positions ?? []).entries()) {
    if (!matchesDutyGroup(slot, team, isPastor)) continue;
    const label = staffingLabel(slot) || (slot.contactId && directory.get(slot.contactId)?.trim());
    if (label && isStaffingPlaceholder(label)) continue;
    if (!label && (slot.responseStatus ?? slot.sourceResponseStatus) === "pending") continue;
    if (matchesTeamStaffing(slot, "cover")) {
      gaps.push({ index, reason: matchesTeamStaffing(slot, "declined") ? "declined" : "vacant" });
    } else if (label && partialOnly) staffed.add(team === "custom" ? customDutyKey(slot) : team);
  }
  return partialOnly ? gaps.filter(({ index }) => staffed.has(team === "custom" ? customDutyKey(event.positions![index]) : team)) : gaps;
}

export function churchToolsTeamIssues(event: ServiceEvent, team: ReviewTeam,
  directory: ReadonlyMap<string, string>, isPastor: (name: string) => boolean): { index?: number; reason: MissingTeamReason }[] {
  if (!matchesChurchToolsRoster(event, team, directory, isPastor)) return [];
  const issues: {index: number; reason: MissingTeamReason}[] = [];
  for (const [index, slot] of (event.positions ?? []).entries()) {
    if (!matchesReviewTeam(slot.name, team, isPastor)) continue;
    const label = staffingLabel(slot);
    issues.push({ index, reason: label === "Name hidden in ChurchTools" ? "hidden"
      : (slot.responseStatus ?? slot.sourceResponseStatus) === "declined" ? "declined"
      : isStaffingPlaceholder(label) || slot.contactId || (slot.responseStatus ?? slot.sourceResponseStatus) ? "unknown" : "vacant" });
  }
  return issues.length ? issues : [{ reason: "absent" }];
}

export function matchesChurchToolsRoster(event: ServiceEvent, filter: ChurchToolsRosterFilter,
  directory: ReadonlyMap<string, string>, isPastor: (name: string) => boolean): boolean {
  if (isPendingReviewTeam(filter))
    return pendingTeamPositions(event, pendingReviewTeams[filter], directory, isPastor).length > 0;
  if (filter === "pendingMixed") return serviceTeamChecks.some(team => pendingTeamPositions(event, team, directory, isPastor, "mixed").length > 0)
    || pendingTeamPositions(event, "custom", directory, isPastor, "mixed").length > 0;
  if (filter === "coverTeam") return serviceTeamChecks.some(team => teamCoverage(event, team, directory, isPastor).length > 0)
    || teamCoverage(event, "custom", directory, isPastor).length > 0;
  if (filter === "partialTeam") return serviceTeamChecks.some(team => partialTeamIssues(event, team, directory, isPastor).length > 0)
    || teamCoverage(event, "custom", directory, isPastor, true).length > 0;
  if (filter === "pendingTeam") return serviceTeamChecks.some(team => teamAwaitingConfirmation(event, team, directory, isPastor))
    || pendingTeamPositions(event, "custom", directory, isPastor).length > 0;
  if (filter === "missingAnyTeam") return serviceTeamChecks.some(team => matchesChurchToolsRoster(event, team, directory, isPastor));
  if (filter === "emptyChurchTools") return hasEmptyChurchToolsRoster(event);
  if (filter === "missingPreaching") return missingChurchToolsPreaching(event, directory, isPastor);
  if (event.cancelledAt || event.kind !== "service" || !(event.importedFrom === "churchtools" || event.churchToolsAttachmentSource)) return false;
  if (filter === "missingPastor") return !withVisiblePastors(event, directory, isPastor).pastorNames?.length;
  if (filter === "missingPreacher") return !eventPreachers(event, directory).length;
  return !event.positions?.some(slot => {
    if (!missingTeams[filter](slot.name) || (slot.responseStatus ?? slot.sourceResponseStatus) === "declined") return false;
    const label = staffingLabel(slot);
    return !isStaffingPlaceholder(label) && Boolean(label || (slot.contactId && directory.get(slot.contactId)?.trim()));
  });
}

export function withVisiblePastors(event: ServiceEvent, directory: ReadonlyMap<string, string>, isPastor: (name: string) => boolean) {
  const supplied = event.pastorNames?.filter(name => name.trim() && !isStaffingPlaceholder(name.trim()));
  const names = new Set<string>(supplied?.map(name => name.trim()));
  const initialCount = names.size;
  for (const position of event.positions ?? []) {
    if (!isPastor(position.name) || (position.responseStatus ?? position.sourceResponseStatus) === "declined") continue;
    const label = staffingLabel(position);
    // A partial summary may omit a public assignment. Do not add raw source aliases to a supplied summary.
    if (isStaffingPlaceholder(label)) continue;
    if (initialCount && label) {
      const resolved = position.contactId && directory.get(position.contactId)?.trim();
      if (position.assigneeName?.trim() && !(resolved && names.has(resolved))) names.add(label);
      continue;
    }
    const name = (position.contactId && directory.get(position.contactId)) || label;
    if (name && !isStaffingPlaceholder(name.trim())) names.add(name.trim());
  }
  if (initialCount && names.size === event.pastorNames?.length &&
      [...names].every((name, index) => name === event.pastorNames?.[index])) return event;
  return names.size || event.pastorNames?.length ? { ...event, pastorNames: [...names] } : event;
}

export function missingChurchToolsPreaching(event: ServiceEvent, directory: ReadonlyMap<string, string>, isPastor: (name: string) => boolean) {
  if (event.cancelledAt || event.kind !== "service" || !(event.importedFrom === "churchtools" || event.churchToolsAttachmentSource)) return false;
  return !withVisiblePastors(event, directory, isPastor).pastorNames?.length && !eventPreachers(event, directory).length;
}

export function hasEmptyChurchToolsRoster(event: ServiceEvent) {
  return !event.cancelledAt && (event.importedFrom === "churchtools" || Boolean(event.churchToolsAttachmentSource))
    && !event.positions?.some(position => position.name.trim());
}

export const teamStaffingFilters = {
  concealed: "Names hidden by ChurchTools",
  unfilled: "Unfilled roles only",
  cover: "Needs cover (unfilled or declined)",
  declined: "Declined roles",
  awaiting: "Awaiting response",
  confirmed: "Confirmed roles",
  assigned: "Assigned without a request",
  unresolved: "ChurchTools assignments with missing names",
  sourceNameOnly: "ChurchTools names without a visible contact link",
};
const sourceNameOnlyLabels = {
  en: teamStaffingFilters.sourceNameOnly,
  de: "ChurchTools-Namen ohne sichtbare Kontaktverknüpfung",
  fr: "Noms ChurchTools sans lien visible vers un contact",
  it: "Nomi ChurchTools senza collegamento visibile a un contatto",
};

export function staffingIdentityLabels(language: "en" | "fr" | "de" | "it") {
  return {
    concealed: {
      en: teamStaffingFilters.concealed, de: "Von ChurchTools verborgene Namen",
      fr: "Noms masqués par ChurchTools", it: "Nomi nascosti da ChurchTools",
    }[language],
    sourceNameOnly: sourceNameOnlyLabels[language],
    unresolved: {
      en: teamStaffingFilters.unresolved,
      de: "ChurchTools-Einsätze mit fehlenden Namen",
      fr: "Affectations ChurchTools sans nom disponible",
      it: "Incarichi ChurchTools con nome non disponibile",
    }[language],
  };
}

export type TeamStaffingFilter = keyof typeof teamStaffingFilters;

export const rosterReadiness = ["allFilled", "allConfirmed", "allNamed"] as const;
export type RosterReadiness = typeof rosterReadiness[number];

export function matchesRosterReadiness(positions: readonly ServicePosition[], filter: RosterReadiness, directory?: ReadonlyMap<string, string>) {
  return positions.length > 0 && positions.every(position => {
    const status = staffingStatus(position);
    if (filter === "allConfirmed") return status === "Confirmed";
    if (status === "Unfilled" || status === "Declined") return false;
    if (filter === "allFilled") return true;
    const label = staffingLabel(position);
    return !isStaffingPlaceholder(label) && Boolean(label || (position.contactId && directory?.get(position.contactId)?.trim()));
  });
}

export function rotationSelection(items: readonly { event: ServiceEvent; declined: boolean }[], chosen?: ReadonlySet<string>) {
  const windows = items.map(({ event, declined }) => {
    const [start, end] = eventWindow(event);
    return { id: event.id, start, end, declined };
  }).sort((a, b) => a.end - b.end || Number(a.declined) - Number(b.declined) || a.start - b.start);
  // Maximize compatible services first, then minimize replacements across the whole rotation.
  const candidates = windows.filter(item => item.end > item.start && (!chosen || chosen.has(item.id)));
  type Plan = { count: number; replacements: number; last?: { id: string; previous: Plan } };
  const best: Plan[] = [{count: 0, replacements: 0}];
  for (const [index, item] of candidates.entries()) {
    // Find the largest prefix ending before or at this service's start.
    let low = 0, high = index;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (candidates[mid].end <= item.start) low = mid + 1;
      else high = mid;
    }
    const previous = best[low];
    const count = previous.count + 1;
    const replacements = previous.replacements + Number(item.declined);
    const skip = best[index];
    best.push(count > skip.count || (count === skip.count && replacements < skip.replacements)
      ? { count, replacements, last: { id: item.id, previous } } : skip);
  }
  const selected = new Set<string>();
  for (let plan = best[candidates.length]; plan.last; plan = plan.last.previous) selected.add(plan.last.id);
  const active = windows.filter(item => selected.has(item.id));
  const blocked = new Map<string, string[]>();
  for (const item of windows) {
    if (selected.has(item.id)) continue;
    const conflicts = active.filter(other => item.start < other.end && other.start < item.end);
    if (conflicts.length || !(item.end > item.start)) blocked.set(item.id, conflicts.map(other => other.id));
  }
  return { selected, blocked };
}

export function rotationWorkloads(schedule: readonly ServiceEvent[], targets: readonly ServiceEvent[]) {
  const months = new Set(targets.map(item => item.eventDate.slice(0, 7)));
  const windows = targets.filter(item => !item.cancelledAt).map(item => {
    const [start, end] = eventWindow(item);
    return { id: item.id, start, end };
  }).sort((a, b) => a.start - b.start);
  type Workload = {
    services: Map<string, ServiceEvent>;
    confirmed: number;
    requested: number;
    assigned: Set<string>;
    conflicts: Map<string, ReturnType<typeof conflictingVolunteerSlots>>;
  };
  const result = new Map<string, Workload>();
  for (const event of schedule) {
    if (event.cancelledAt) continue;
    const slots = visibleDutySlots(event).filter(slot => slot.role);
    if (!slots.length) continue;
    const [start, end] = eventWindow(event);
    const inMonth = months.has(event.eventDate.slice(0, 7));
    const concurrent = [];
    for (const target of windows) {
      if (target.start >= end) break;
      if (start < target.end) concurrent.push(target.id);
    }
    if (!inMonth && !concurrent.length) continue;
    for (const slot of slots) {
      const counts: Workload = result.get(slot.contactId) ?? { services: new Map(), confirmed: 0, requested: 0, assigned: new Set(), conflicts: new Map() };
      if (inMonth) {
        counts.services.set(event.id, event);
        if (staffingStatus(event.positions![slot.roleNumber - 1]) === "Confirmed") counts.confirmed++;
        else counts.requested++;
      }
      for (const id of concurrent) {
        if (id === event.id) counts.assigned.add(id);
        else {
          const duties = counts.conflicts.get(id) ?? [];
          duties.push({ event, slot });
          counts.conflicts.set(id, duties);
        }
      }
      result.set(slot.contactId, counts);
    }
  }
  return result;
}

export function buildDutyCandidateContext(events: ServiceEvent[], contactId: string, targetDate: string, language: string) {
  const assignments = events
    .filter((event) => !event.cancelledAt)
    .flatMap((event) => (event.positions ?? [])
      .filter((position) => position.contactId === contactId && !isStaffingPlaceholder(staffingLabel(position)))
      .map((position) => ({ event, position, status: staffingStatus(position) })))
    .sort((a, b) => a.event.eventDate.localeCompare(b.event.eventDate)
      || (a.event.startTime ?? "").localeCompare(b.event.startTime ?? ""));
  const active = assignments.filter(({ status }) => status !== "Declined");
  const target = new Date(targetDate + "T12:00:00Z");
  const monthLabel = new Intl.DateTimeFormat(language, { month: "short", year: "numeric", timeZone: "UTC" });
  return {
    workload: [-2, -1, 0, 1].map(offset => {
      const date = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + offset, 1));
      const key = date.toISOString().slice(0, 7);
      const duties = active.filter(({ event }) => event.eventDate.startsWith(key));
      const confirmed = duties.filter(duty => duty.status === "Confirmed").length;
      return { key, duties, label: monthLabel.format(date), count: duties.length, confirmed, requested: duties.length - confirmed };
    }),
    nextDuty: active.find(({ event }) => event.eventDate >= targetDate),
    recentImportedDuties: assignments.filter(({ event }) => event.importedFrom && event.eventDate <= targetDate).reverse().slice(0, 5),
  };
}

export function dutyResponse(position: ServicePosition) {
  return position.responseStatus ?? position.sourceResponseStatus ?? (position.churchToolsManaged ? undefined : "pending");
}

export function staffingStatus(position: ServicePosition) {
  const assignee = position.contactId || staffingLabel(position);
  const response = position.responseStatus ?? position.sourceResponseStatus;
  return response === "accepted" ? "Confirmed" : response === "declined" ? "Declined"
    : !assignee ? "Unfilled" : (position.contactId && !position.churchToolsManaged) || response === "pending" ? "Requested" : "Assigned";
}

export function matchesTeamStaffing(position: ServicePosition, filter: TeamStaffingFilter) {
  const status = staffingStatus(position);
  switch (filter) {
    case "unfilled": return status === "Unfilled";
    case "cover": return status === "Unfilled" || status === "Declined";
    case "declined": return status === "Declined";
    case "awaiting": return status === "Requested";
    case "confirmed": return status === "Confirmed";
    case "assigned": return status === "Assigned";
    case "concealed": return staffingLabel(position) === "Name hidden in ChurchTools";
    case "sourceNameOnly": {
      const name = staffingLabel(position);
      return Boolean(!position.contactId && !position.guestAssigneeName?.trim() && name && !isStaffingPlaceholder(name)
        && (position.churchToolsManaged || position.sourceAssigneeName?.trim() || position.sourcePastorName?.trim()));
    }
    case "unresolved": return staffingLabel(position) === "Assigned in ChurchTools (name unavailable)";
  }
}
