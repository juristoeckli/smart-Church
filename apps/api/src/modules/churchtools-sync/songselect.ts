import type { FastifyInstance } from "fastify";
import type { ModuleServerContext } from "../module-sdk.js";
import { worshipCcliPattern } from "../../worship-catalog-metadata.js";

const ccliNumberPattern = new RegExp(worshipCcliPattern);
const controlCharacters = /[\u0000-\u001f\u007f-\u009f]/;
const musicalKey = /^[A-G][#♯b♭]?(?:m|maj|min| major| minor)?$/;
const pageSize = 20;
const maxPage = 50;
const maxResponseBytes = 128 * 1024;

type Connection = {
  instanceUrl: string;
  encryptedToken: string;
  enabled: boolean;
  read: (path: string, signal: AbortSignal) => Promise<Response>;
};

type Search = { query: string; page: number } | { songNumber: string; page: 1 };

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function parseSearch(value: unknown): Search | undefined {
  const input = object(value);
  if (!input || Object.keys(input).some(key => !["query", "songNumber", "page"].includes(key))) return;
  const { query, songNumber, page } = input;
  if (typeof songNumber === "string" && ccliNumberPattern.test(songNumber) && query === undefined && page === undefined) {
    return { songNumber, page: 1 };
  }
  if (songNumber !== undefined || typeof query !== "string" || query.length > 255 || controlCharacters.test(query) || !query.trim()) return;
  if (page !== undefined && (typeof page !== "string" || !/^[1-9][0-9]?$/.test(page) || Number(page) > maxPage)) return;
  return { query: query.trim(), page: page === undefined ? 1 : Number(page) };
}

export async function boundedChurchToolsJson(response: Response, limit = maxResponseBytes): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Missing SongSelect response.");
  try {
    if (Number(response.headers.get("content-length")) > limit) throw new Error("SongSelect response is too large.");
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let bytes = 0;
    let json = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) throw new Error("SongSelect response is too large.");
      json += decoder.decode(value, { stream: true });
    }
    return JSON.parse(json + decoder.decode()) as unknown;
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

function text(value: unknown, limit: number) {
  if (typeof value !== "string" || value.length > limit || controlCharacters.test(value)) return;
  return value.trim() || undefined;
}

function labels(value: unknown, itemLimit: number, accept = (_label: string) => true) {
  if (!Array.isArray(value)) return [];
  const safe = value.slice(0, 20).flatMap(item => {
    const label = text(item, itemLimit);
    return label && accept(label) ? [label] : [];
  });
  return [...new Set(safe)];
}

function songMetadata(value: unknown) {
  const song = object(value);
  const ccliNumber = text(song?.songNumber, 12);
  const title = text(song?.title, 200);
  if (!song || !ccliNumber || !ccliNumberPattern.test(ccliNumber) || !title) return;
  const bpm = typeof song.tempo === "number" ? song.tempo
    : typeof song.tempo === "string" && /^[1-9][0-9]{0,2}$/.test(song.tempo) ? Number(song.tempo) : undefined;
  return {
    ccliNumber, title,
    authors: labels(song.authors, 160),
    copyrights: labels(song.copyrights, 250),
    keys: labels(song.keys, 16, label => musicalKey.test(label)),
    ...(bpm !== undefined && Number.isInteger(bpm) && bpm >= 1 && bpm <= 400 ? { bpm } : {}),
  };
}

class SongSelectLookupError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}

function upstreamUnavailable() {
  return new SongSelectLookupError(502, "songselect_unavailable", "SongSelect lookup through ChurchTools is unavailable.");
}

async function lookup(connection: Connection, search: Search) {
  const exact = "songNumber" in search;
  const path = exact ? "ccli/songs/" + search.songNumber : "ccli/songs?" + new URLSearchParams({
    query: search.query, page: String(search.page), limit: String(pageSize),
  });
  const response = await connection.read(path, AbortSignal.timeout(8_000));
  if (!response.ok) {
    const key = object(await boundedChurchToolsJson(response).catch(() => undefined))?.messageKey;
    if (response.status === 404 && key === "ccli.songnumber.not.found") return { songs: [], page: search.page, hasMore: false };
    if (response.status === 403 && key === "ccli.content.unavailable") {
      throw new SongSelectLookupError(403, "songselect_content_unavailable", "The connected SongSelect account cannot access this content. Check its license in ChurchTools.");
    }
    if (response.status === 401 || response.status === 403) {
      throw new SongSelectLookupError(403, "churchtools_access_denied", "Check the ChurchTools login token and give its account permission to use CCLI.");
    }
    if (response.status === 409 && key === "ccli.token.outdated.login.required") {
      throw new SongSelectLookupError(409, "songselect_reconnect", "Reconnect SongSelect in ChurchTools and try again.");
    }
    if (response.status === 409 && key === "ccli.legacy.search.incomplete") {
      throw new SongSelectLookupError(409, "songselect_search_incomplete", "ChurchTools could not complete this search. Narrow it or reconnect SongSelect in ChurchTools.");
    }
    throw upstreamUnavailable();
  }
  const payload = object(await boundedChurchToolsJson(response));
  if (exact) {
    const song = songMetadata(payload?.data);
    if (!song || song.ccliNumber !== search.songNumber) throw upstreamUnavailable();
    return { songs: [song], page: 1, hasMore: false };
  }
  const rows = payload?.data;
  const pagination = object(object(payload?.meta)?.pagination);
  if (!Array.isArray(rows) || rows.length > pageSize || pagination?.current !== search.page
    || typeof pagination.lastPage !== "number" || !Number.isSafeInteger(pagination.lastPage) || pagination.lastPage < 0) {
    throw upstreamUnavailable();
  }
  const songs = new Map<string, NonNullable<ReturnType<typeof songMetadata>>>();
  for (const row of rows) {
    const song = songMetadata(row);
    if (song && !songs.has(song.ccliNumber)) songs.set(song.ccliNumber, song);
  }
  if (rows.length && !songs.size) throw upstreamUnavailable();
  return { songs: [...songs.values()], page: search.page, hasMore: search.page < Math.min(maxPage, pagination.lastPage) };
}

export function registerChurchToolsSongSelectRoutes(
  app: FastifyInstance,
  deps: ModuleServerContext,
  readConnection: (departmentId: string) => Promise<Connection | null>,
) {
  app.get("/api/modules/sync/churchtools/songselect", {
    exposeHeadRoute: false,
    onSend: async (_request, reply, payload) => {
      reply.header("Cache-Control", "private, no-store");
      return payload;
    },
  }, async (request, reply) => {
    if (!deps.pool || !deps.isDatabaseReady()) return reply.code(503).send({ code: "local_unavailable", error: "The database is unavailable." });
    const departmentId = await deps.resolveDepartmentId(request, reply, false, false, "events_manage");
    if (!departmentId) return reply;
    const search = parseSearch(request.query);
    if (!search) return reply.code(400).send({ code: "invalid_lookup", error: "Enter a song title or an exact CCLI song number." });
    const connection = await readConnection(departmentId);
    if (!connection) return reply.code(409).send({ code: "connector_unconfigured", error: "Set up ChurchTools sync for this location first." });
    if (!connection.enabled) return reply.code(409).send({ code: "connector_disabled", error: "Enable ChurchTools sync for this location first." });
    const result = await lookup(connection, search).catch(error =>
      error instanceof SongSelectLookupError ? error : upstreamUnavailable());
    const current = await readConnection(departmentId);
    if (!current?.enabled || current.instanceUrl !== connection.instanceUrl || current.encryptedToken !== connection.encryptedToken) {
      return reply.code(409).send({ code: "connector_changed", error: "The ChurchTools connection changed. Try again." });
    }
    if (result instanceof SongSelectLookupError) return reply.code(result.status).send({ code: result.code, error: result.message });
    return result;
  });
}
