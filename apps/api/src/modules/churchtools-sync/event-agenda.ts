import type { ServicePlanItem } from "@smart-church/contracts";
import type { PoolClient } from "pg";
import { validStoredAgendaTitle } from "../../event-agenda-status.js";
import { parseChurchToolsEventDateTime } from "./event-time.js";
import { churchToolsSongCrosswalkId } from "./song-catalog.js";

type SourceObject = Record<string, unknown>;
const object = (value: unknown): SourceObject | undefined => value && typeof value === "object" && !Array.isArray(value) ? value as SourceObject : undefined;
export const churchToolsAgendaSourceId = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? String(value) : null;
const text = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";

export function normalizeChurchToolsAgendaHeading(title: string, duration: unknown): ServicePlanItem | null {
  const displayTitle = text(title.replace(/[\p{Cc}\p{Cf}]+/gu, " "), 160);
  if (!displayTitle) return null;
  return { title: displayTitle, isSectionHeading: true,
    ...(typeof duration === "number" && Number.isSafeInteger(duration) && duration > 0 && duration <= 86_400
      ? { sectionDurationSeconds: duration } : {}) };
}

export type AgendaItem = { plan: ServicePlanItem; needsCatalogTitle?: true; sourceSongId: string | null; sourceArrangementId: string | null };
type AgendaSourceItem = { sourceAgendaId: string; sourceItemId: string };
type AgendaGroupNote = AgendaSourceItem & { sourceGroupId: string; note: string };
type AgendaSnapshot = { locked: boolean; title?: string; items: AgendaItem[]; groupNotes: Array<AgendaGroupNote & { planIndex: number }>; sourceItemIds: Array<AgendaSourceItem & { planIndex: number }>; groupNotesSkipped: number; hidden: number; unsupported: number; unmappedFields: string[] };

export function agendaServiceBoundary(items: unknown[], declared: unknown, unmapped = new Set<string>()) {
  const flags = items.map(item => object(item)?.isBeforeEvent);
  if (Number.isInteger(declared) && Number(declared) >= 0 && Number(declared) <= items.length) {
    const boundary = Number(declared);
    if (flags.every((flag, index) => flag === undefined || flag === (index < boundary))) return boundary;
  } else if (declared === undefined && flags.length && flags.every(flag => typeof flag === "boolean")) {
    const firstService = flags.indexOf(false);
    const boundary = firstService >= 0 ? firstService : flags.length;
    if (flags.every((flag, index) => flag === (index < boundary))) return boundary;
  }
  if (declared !== undefined || flags.some(flag => flag !== undefined)) unmapped.add("agenda.eventStartPosition");
  return null;
}

function wallClockMinute(value?: { date: string; time: string }) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value.date) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value.time)) return null;
  const wall = Date.parse(value.date + "T" + value.time + ":00Z");
  return Number.isFinite(wall) ? wall / 60_000 : null;
}

export function applyAgendaOffset(plan: ServicePlanItem, eventStart?: { date: string; time: string },
  when?: { date: string; time: string }, unmapped?: Set<string>, clockOnly = false) {
  if (!plan.timing) return;
  const eventMinute = wallClockMinute(eventStart);
  const itemMinute = wallClockMinute(when);
  if (eventMinute === null || itemMinute === null) return;
  let offset = itemMinute - eventMinute;
  // Without a date, use the nearest occurrence on the declared side of service start.
  if (clockOnly && plan.timing === "before-service" && offset > 0) offset -= 1440;
  if (clockOnly && plan.timing === "service" && offset < 0) offset += 1440;
  if (Math.abs(offset) <= 144_000) plan.sourceOffsetMinutes = offset;
  else unmapped?.add("agenda.sourceOffsetMinutes");
}

export function applyAgendaResponsibility(plan: ServicePlanItem, value: unknown, positionNames: string[], unmappedFields?: Set<string>) {
  const responsibility = object(value);
  const persons = Array.isArray(responsibility?.persons) ? responsibility.persons : [];
  const responsibilityText = text(responsibility?.text, 1000);
  const roleNames = new Set<string>();
  const matchRole = (label: unknown) => {
    if (typeof label !== "string") return undefined;
    const role = /^\[([^\[\]]+)\]\??$/.exec(label.trim())?.[1].trim().normalize("NFC").toLowerCase();
    if (!role) return undefined;
    const matches = [...new Set(positionNames.filter((name) => name.trim().normalize("NFC").toLowerCase() === role))];
    return matches.length === 1 ? matches[0] : undefined;
  };
  const placeholders = responsibilityText.match(/\[[^\[\]]+\]\??/g) ?? [];
  // Only the structured service field may name a role without brackets.
  const labels = [...placeholders, ...persons.map((person) => {
    const service = object(person)?.service;
    return typeof service === "string" && !/[\[\]]/.test(service) ? "[" + service.trim() + "]" : service;
  })];
  for (const label of labels) {
    const name = matchRole(label);
    if (!name || (roleNames.size >= 20 && !roleNames.has(name))) {
      unmappedFields?.add("agenda.responsible");
      continue;
    }
    roleNames.add(name);
  }
  if (roleNames.size) plan.responsiblePositions = [...roleNames];
  if (roleNames.size === 1) plan.position = [...roleNames][0];
  const otherText = responsibilityText.replace(/\[[^\[\]]+\]\??/g, "").replace(/[\s,;/&]+/g, "");
  if (responsibilityText && (otherText || !placeholders.length || placeholders.some((label) => !roleNames.has(matchRole(label) ?? "")))) {
    plan.responsibilityText = responsibilityText;
  }
}

export function normalizeChurchToolsAgenda(payload: unknown, eventId: string, timeZone: string, positionNames: string[], eventStart?: { date: string; time: string }): AgendaSnapshot {
  const data = object(object(payload)?.data);
  if (!data || !Array.isArray(data.items)) throw new Error("ChurchTools returned an invalid event agenda.");
  const items: AgendaItem[] = [];
  const unmappedFields = new Set<string>();
  const serviceBoundary = agendaServiceBoundary(data.items, data.eventStartPosition, unmappedFields);
  const sourceAgendaId = churchToolsAgendaSourceId(data.id);
  const itemIdCounts = new Map<string, number>();
  for (const value of data.items) {
    const id = churchToolsAgendaSourceId(object(value)?.id);
    if (id) itemIdCounts.set(id, (itemIdCounts.get(id) ?? 0) + 1);
  }
  const notesByItem = new Map<AgendaItem, AgendaGroupNote[]>();
  const identityByItem = new Map<AgendaItem, AgendaSourceItem>();
  let groupNotesSkipped = 0;
  let hidden = 0;
  let unsupported = 0;
  function readGroupNotes(item: SourceObject) {
    if (item.serviceGroupNotes === undefined) return [];
    if (!Array.isArray(item.serviceGroupNotes)) {
      unmappedFields.add("agenda.serviceGroupNotes");
      groupNotesSkipped += 1;
      return [];
    }
    if (!item.serviceGroupNotes.length) return [];
    const sourceItemId = churchToolsAgendaSourceId(item.id);
    if (!sourceAgendaId || !sourceItemId || itemIdCounts.get(sourceItemId) !== 1) {
      unmappedFields.add("agenda.serviceGroupNotes");
      groupNotesSkipped += item.serviceGroupNotes.length;
      return [];
    }
    const notes = new Map<string, string>();
    const seen = new Set<string>();
    for (const value of item.serviceGroupNotes) {
      const entry = object(value);
      const sourceGroupId = churchToolsAgendaSourceId(entry?.serviceGroupId);
      if (!sourceGroupId) {
        unmappedFields.add("agenda.serviceGroupNotes");
        continue;
      }
      if (seen.has(sourceGroupId)) {
        notes.delete(sourceGroupId);
        unmappedFields.add("agenda.serviceGroupNotes");
        continue;
      }
      seen.add(sourceGroupId);
      const note = entry?.note;
      if (typeof note !== "string" || !note.trim() || note.length > 4000 || note.includes("\0")) {
        unmappedFields.add("agenda.serviceGroupNotes");
        continue;
      }
      notes.set(sourceGroupId, note);
    }
    groupNotesSkipped += item.serviceGroupNotes.length - notes.size;
    return [...notes].map(([sourceGroupId, note]) => ({ sourceAgendaId, sourceItemId, sourceGroupId, note }));
  }

  for (const [index, value] of data.items.entries()) {
    const item = object(value);
    if (!item || (item.type !== "header" && item.type !== "text" && item.type !== "song")) {
      unsupported += 1;
      continue;
    }
    const starts = object(item.startTimes);
    const hasEventTime = starts && Object.hasOwn(starts, eventId);
    const start = hasEventTime ? starts[eventId] : item.start;
    if (hasEventTime && start === null) {
      hidden += 1;
      continue;
    }
    const song = item.type === "song" ? object(item.song) : undefined;
    const sourceSongId = churchToolsAgendaSourceId(song?.songId);
    const suppliedTitle = text(item.title, 160) || text(song?.title, 160);
    const title = suppliedTitle || (sourceSongId ? "Song" : "");
    const plan: ServicePlanItem | null = item.type === "header" ? normalizeChurchToolsAgendaHeading(title, item.duration) : title ? { title } : null;
    if (!plan) {
      unsupported += 1;
      continue;
    }
    if (serviceBoundary !== null) plan.timing = index < serviceBoundary ? "before-service" : "service";
    const sourceArrangementId = churchToolsAgendaSourceId(song?.arrangementId);
    const entry = { plan, sourceSongId, sourceArrangementId, ...(!suppliedTitle ? { needsCatalogTitle: true as const } : {}) };
    const sourceItemId = churchToolsAgendaSourceId(item.id);
    if (sourceAgendaId && sourceItemId && itemIdCounts.get(sourceItemId) === 1) {
      identityByItem.set(entry, { sourceAgendaId, sourceItemId });
    }
    items.push(entry);
    const responsibility = object(item.responsible);
    const persons = Array.isArray(responsibility?.persons) ? responsibility.persons : [];
    if (plan.isSectionHeading) {
      if (item.duration != null && item.duration !== 0 && plan.sectionDurationSeconds === undefined) unmappedFields.add("agenda.duration");
      if (plan.title !== title || text(item.note, 1) || text(responsibility?.text, 1) || persons.length) unmappedFields.add("agenda.headingContent");
      const skippedNotes = Array.isArray(item.serviceGroupNotes) ? item.serviceGroupNotes.length : item.serviceGroupNotes === undefined ? 0 : 1;
      if (skippedNotes) {
        groupNotesSkipped += skippedNotes;
        unmappedFields.add("agenda.serviceGroupNotes");
      }
      continue;
    }
    const when = parseChurchToolsEventDateTime(start, undefined, undefined, timeZone);
    if (when && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(when.time)) plan.startTime = when.time;
    if (typeof start === "string" && /[T ]\d{2}:\d{2}/.test(start)) {
      applyAgendaOffset(plan, eventStart, when ?? undefined, unmappedFields);
    }
    if (typeof item.duration === "number" && Number.isSafeInteger(item.duration) && item.duration > 0) {
      const minutes = Math.ceil(item.duration / 60);
      if (minutes <= 1440) plan.durationMinutes = minutes;
      else unmappedFields.add("agenda.duration");
    }
    const note = text(typeof item.note === "string" ? item.note.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ") : item.note, 500);
    if (note) plan.notes = note;
    const groupNotes = readGroupNotes(item);
    applyAgendaResponsibility(plan, item.responsible, positionNames, unmappedFields);
    if (sourceSongId && item.duration === 0) plan.durationMinutes = 0;
    if (groupNotes.length) notesByItem.set(entry, groupNotes);
  }
  const groupNotes = items.flatMap((item, planIndex) => (notesByItem.get(item) ?? []).map(note => ({ ...note, planIndex })));
  const sourceItemIds = items.flatMap((item, planIndex) => {
    const identity = identityByItem.get(item);
    return identity ? [{ ...identity, planIndex }] : [];
  });
  const locked = typeof data.isLocked === "boolean" ? data.isLocked : data.isFinal === true;
  const title = typeof data.name === "string" ? data.name.trim() : undefined;
  const verifiedTitle = title && validStoredAgendaTitle(title) ? title : undefined;
  if (data.name != null && data.name !== "" && !verifiedTitle) unmappedFields.add("agenda.name");
  return { locked, ...(verifiedTitle ? { title: verifiedTitle } : {}), items, groupNotes, sourceItemIds, groupNotesSkipped, hidden, unsupported, unmappedFields: [...unmappedFields] };
}

export async function resolveChurchToolsAgendaSongs(db: Pick<PoolClient, "query">, departmentId: string, instanceUrl: string, items: AgendaItem[]): Promise<ServicePlanItem[]> {
  const songKeys = [...new Set(items.flatMap((item) => item.sourceSongId ? [churchToolsSongCrosswalkId(instanceUrl, item.sourceSongId)] : []))];
  const arrangementKeys = [...new Set(items.flatMap((item) => item.sourceSongId && item.sourceArrangementId
    ? [`${churchToolsSongCrosswalkId(instanceUrl, item.sourceSongId)}/${item.sourceArrangementId}`]
    : []))];
  const songs = new Map<string, { id: string; title: string }>();
  const arrangements = new Map<string, { id: string; song_id: string }>();
  if (songKeys.length) {
    const found = await db.query<{ source_id: string; id: string; title: string }>(`SELECT link.source_id, song.id, song.title FROM churchtools_migration_links link
      JOIN worship_songs song ON song.id=link.local_record_id AND song.department_id=link.department_id AND song.active
      WHERE link.department_id=$1 AND link.area='song' AND link.source_id=ANY($2::text[])`, [departmentId, songKeys]);
    for (const row of found.rows) songs.set(row.source_id, row);
  }
  if (arrangementKeys.length) {
    const found = await db.query<{ source_id: string; id: string; song_id: string }>(`SELECT link.source_id, arrangement.id, arrangement.song_id FROM churchtools_migration_links link
      JOIN worship_song_arrangements arrangement ON arrangement.id=link.local_record_id AND arrangement.active
      JOIN worship_songs song ON song.id=arrangement.song_id AND song.department_id=link.department_id AND song.active
      WHERE link.department_id=$1 AND link.area='song_arrangement' AND link.source_id=ANY($2::text[])`, [departmentId, arrangementKeys]);
    for (const row of found.rows) arrangements.set(row.source_id, row);
  }
  return items.map(({ plan, sourceSongId, sourceArrangementId, needsCatalogTitle }) => {
    const key = sourceSongId ? churchToolsSongCrosswalkId(instanceUrl, sourceSongId) : null;
    const song = key ? songs.get(key) : undefined;
    const songId = song?.id;
    if (!songId) {
      if (plan.durationMinutes !== 0) return plan;
      const { durationMinutes: _unlinkedZero, ...unlinked } = plan;
      return unlinked;
    }
    const arrangement = sourceArrangementId ? arrangements.get(`${key}/${sourceArrangementId}`) : undefined;
    const title = needsCatalogTitle ? text(song?.title, 160) || plan.title : plan.title;
    return { ...plan, title, songId, ...(arrangement?.song_id === songId ? { arrangementId: arrangement.id } : sourceArrangementId ? { arrangementUnavailable: true as const } : {}) };
  });
}
