import { createHash } from "node:crypto";
import { validServicePlanTiming, type ServicePlanItem } from "@smart-church/contracts";
import type { Pool, PoolClient } from "pg";
import { lockWorshipSongCategorySettings, worshipSongCategoryAccessEnabled, worshipSongCategoryAccessSql } from "./worship-song-category-access.js";

type Database = Pick<Pool, "query">;
type Plan = readonly ServicePlanItem[];
type SavedPlan = { id: string; items: Plan };
type SongAccess = Set<string> | null;
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const restrictedSongTitle = "Restricted song";

function songIds(plans: readonly Plan[]) {
  return [...new Set(plans.flatMap(plan => plan.flatMap(item => item.songId && uuid.test(item.songId) ? [item.songId.toLowerCase()] : [])))];
}

async function readableAgendaSongIds(db: Database, departmentId: string, userId: string, ids: string[]) {
  if (!ids.length) return new Set<string>();
  const { rows } = await db.query<{ id: string }>(
    `SELECT song.id FROM worship_songs song WHERE song.id=ANY($3::uuid[])
      AND ${worshipSongCategoryAccessSql("song", "$1", "$2", "view")}`, [departmentId, userId, ids],
  );
  return new Set(rows.map(({ id }) => id));
}

export async function readWorshipAgendaSongAccess(db: Database, departmentId: string, userId: string, plans: readonly Plan[]): Promise<SongAccess> {
  if (!plans.some(plan => plan.some(item => item.songId || item.arrangementId))
    || !await worshipSongCategoryAccessEnabled(db, departmentId)) return null;
  return readableAgendaSongIds(db, departmentId, userId, songIds(plans));
}

export function isRestricted(item: ServicePlanItem, access: SongAccess) {
  return access !== null && Boolean((item.songId || item.arrangementId) && (!item.songId || !access.has(item.songId.toLowerCase())));
}

function agendaItemId(item: ServicePlanItem, recordId: string, index: number) {
  if (item.agendaItemId) return item.agendaItemId.toLowerCase();
  // Legacy templates were saved before item IDs were required. Give projected rows a stable ID.
  const hex = createHash("sha256").update(`worship-agenda-item:${recordId}:${index}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function restrictedAgendaItem(item: ServicePlanItem, id: string): ServicePlanItem {
  const { songId: _song, arrangementId: _arrangement, arrangementUnavailable: _unavailable, title: _title, notes: _notes, ...fields } = item;
  return { ...fields, agendaItemId: id, title: restrictedSongTitle, songRestricted: true };
}

export function sanitizeWorshipAgendaSongs(items: ServicePlanItem[], access: SongAccess, recordId: string) {
  if (!access) return items;
  return items.map((item, index) => isRestricted(item, access) ? restrictedAgendaItem(item, agendaItemId(item, recordId, index)) : item);
}

function restrictedRows(plan: SavedPlan, access: SongAccess, marked: ReadonlySet<string>) {
  return new Map(plan.items.flatMap((item, index) => {
    if (!item.songId && !item.arrangementId) return [];
    const id = agendaItemId(item, plan.id, index);
    return isRestricted(item, access) || marked.has(id) ? [[id, { item, index }] as const] : [];
  }));
}

function sameReference(requested: ServicePlanItem, saved: ServicePlanItem) {
  return requested.songId?.toLowerCase() === saved.songId?.toLowerCase()
    && requested.arrangementId?.toLowerCase() === saved.arrangementId?.toLowerCase();
}

function availableItems(input: Plan, previous: ReturnType<typeof restrictedRows>) {
  return input.filter(item => {
    const restricted = item.agendaItemId && previous.get(item.agendaItemId.toLowerCase());
    return !restricted || ((item.songId || item.arrangementId) && !sameReference(item, restricted.item));
  });
}

function mergeAgenda(input: Plan, target: ReturnType<typeof restrictedRows>, source: ReturnType<typeof restrictedRows>) {
  const included = new Set<string>();
  const merged = input.flatMap(item => {
    const id = item.agendaItemId?.toLowerCase();
    const saved = id && target.get(id);
    if (!saved) return id && source.has(id) ? [] : [item];
    if (included.has(id)) return [];
    included.add(id);
    const { songRestricted: _projection, arrangementUnavailable: _unavailable, ...fields } = item;
    return [{ ...fields, title: saved.item.title, notes: saved.item.notes,
      songId: saved.item.songId, arrangementId: saved.item.arrangementId,
      ...(saved.item.arrangementUnavailable ? { arrangementUnavailable: true as const } : {}) }];
  });
  for (const [id, { item, index }] of target) {
    if (!included.has(id)) merged.splice(index, 0, { ...item, agendaItemId: id });
  }
  return merged;
}

export async function prepareWorshipAgendaWrite(
  client: PoolClient, departmentId: string, userId: string, incoming: Plan, previous: readonly SavedPlan[] = [], sourceId?: string,
) {
  const unavailable = "One or more selected songs are unavailable for this site.";
  const plansToCheck = [incoming, ...previous.map(({ items }) => items)];
  const marked = new Set<string>();
  for (const item of incoming) {
    if (item.arrangementUnavailable && (!item.songId || item.arrangementId || item.songRestricted || item.isSectionHeading)) {
      return { error: unavailable };
    }
    if (!item.songRestricted) continue;
    const id = item.agendaItemId?.toLowerCase();
    if (!id || marked.has(id) || item.songId || item.arrangementId) return { error: unavailable };
    marked.add(id);
  }
  if (!plansToCheck.some(plan => plan.some(item => item.songId || item.arrangementId))) {
    return marked.size ? { error: unavailable } : { plans: [incoming, ...previous.slice(1).map(() => incoming)] };
  }
  const ids = songIds(plansToCheck);
  await lockWorshipSongCategorySettings(client, departmentId);
  if (ids.length) await client.query(
    "SELECT id FROM worship_songs WHERE department_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR SHARE", [departmentId, ids],
  );
  const readable = await readableAgendaSongIds(client, departmentId, userId, ids);
  const access = await worshipSongCategoryAccessEnabled(client, departmentId) ? readable : null;
  const prior = previous.map(plan => restrictedRows(plan, access, marked));
  const sourceIndex = previous.findIndex(({ id }) => id === sourceId);
  const source: ReturnType<typeof restrictedRows> = prior[sourceIndex < 0 ? 0 : sourceIndex] ?? new Map();
  if ([...marked].some(id => !source.has(id))) return { error: unavailable };
  const offered = availableItems(incoming, source);
  if (offered.some(item => item.agendaItemId && source.has(item.agendaItemId.toLowerCase()))) return { error: unavailable };
  if (offered.some(item => item.arrangementId && !item.songId)) return { error: "Choose a song for each selected arrangement." };
  if (offered.some(item => item.songId && !readable.has(item.songId.toLowerCase()))) return { error: unavailable };
  const arrangementRows = offered.filter(item => item.songId && item.arrangementId);
  if (arrangementRows.length) {
    const arrangements = await client.query(
      `SELECT arrangement.id FROM jsonb_to_recordset($1::jsonb) AS selected("songId" uuid,"arrangementId" uuid)
        JOIN worship_song_arrangements arrangement ON arrangement.id=selected."arrangementId" AND arrangement.song_id=selected."songId"`,
      [JSON.stringify(arrangementRows)],
    );
    if (arrangements.rowCount !== arrangementRows.length) return { error: "One or more selected arrangements do not belong to the selected song." };
  }
  const plans = prior.length ? prior.map(target => mergeAgenda(incoming, target, source)) : [incoming];
  if (plans.some(plan => plan.length > 100 || !validServicePlanTiming(plan))) {
    return { error: "Keep the existing restricted items and check the run sheet’s length and timing." };
  }
  return { plans };
}
