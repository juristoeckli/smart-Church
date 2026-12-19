import { createHash, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { lockWorshipSongCategorySettings, worshipSongCategoryAccessSql } from "./worship-song-category-access.js";

type Database = Pick<Pool, "query">;
type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
};
type Session = { departmentId: string; eventId: string; userId: string };
type Review = { songIds: string[]; revision: string; reviewedAt: string };
type EventRow = { eligible: boolean; time_plan: unknown; song_usage_review: Review | null };
type SongRow = { id: string; title: string; authors: string; ccli_number: string; readable: boolean };
type Params = { id: string };
type Body = { expectedVersion: string; songIds: string[] | null };

const path = "/api/events/:id/song-usage-review";
const uuid = { type: "string", format: "uuid" } as const;
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const params = { type: "object", required: ["id"], properties: { id: uuid } } as const;
const body = {
  type: "object", additionalProperties: false, required: ["expectedVersion", "songIds"],
  properties: {
    expectedVersion: { type: "string", pattern: "^[0-9a-f]{64}$" },
    songIds: { anyOf: [{ type: "array", maxItems: 100, uniqueItems: true, items: uuid }, { type: "null" }] },
  },
} as const;

function plannedSongs(plan: unknown): string[] {
  if (!Array.isArray(plan)) return [];
  return [...new Set(plan.flatMap((item: unknown) => {
    if (!item || typeof item !== "object" || !("songId" in item)) return [];
    if (("songRestricted" in item && String(item.songRestricted) === "true") ||
      ("isSectionHeading" in item && String(item.isSectionHeading) === "true")) return [];
    return typeof item.songId === "string" && uuidPattern.test(item.songId) ? [item.songId.toLowerCase()] : [];
  }))];
}

function sameSongs(first: readonly string[], second: readonly string[]) {
  return first.length === second.length && first.every((id, i) => id === second[i]);
}

const eligibleSongReviewSql = `(event.cancelled_at IS NULL AND CASE WHEN event.is_all_day OR event.end_time IS NULL THEN
        event.event_date < (statement_timestamp() AT TIME ZONE COALESCE(zone.name,'UTC'))::date
      ELSE ((event.event_date + event.end_time + CASE WHEN event.end_time < event.start_time
        THEN interval '1 day' ELSE interval '0' END) AT TIME ZONE COALESCE(zone.name,'UTC')) <= statement_timestamp() END)`;

async function readEvent(db: Database, session: Session, lock = false) {
  const { rows: [event] } = await db.query<EventRow>(`
    SELECT event.time_plan,event.song_usage_review,
      ${eligibleSongReviewSql} AS eligible
    FROM service_events event
    JOIN departments department ON department.id=event.department_id
    LEFT JOIN pg_timezone_names zone ON zone.name=department.time_zone
    WHERE event.department_id=$1 AND event.id=$2${lock ? " FOR UPDATE OF event" : ""}`, [session.departmentId, session.eventId]);
  return event;
}

async function readSongs(db: Database, session: Session, songIds: readonly string[]) {
  if (!songIds.length) return [];
  const { rows } = await db.query<SongRow>(`
    SELECT song.id,song.title,song.authors,song.ccli_number,
      ${worshipSongCategoryAccessSql("song", "$1", "$2", "view")} AS readable
    FROM worship_songs song
    WHERE song.department_id=$1 AND song.id=ANY($3::uuid[])
    ORDER BY lower(song.title),song.id`, [session.departmentId, session.userId, songIds]);
  return rows;
}

function reviewVersion(session: Session, plannedSongIds: readonly string[], review: Review | null) {
  return createHash("sha256").update(JSON.stringify([
    session.departmentId, session.eventId, plannedSongIds, review?.revision ?? null,
  ])).digest("hex");
}

function reviewResponse(session: Session, event: EventRow, planned: readonly string[], library: readonly SongRow[]) {
  const { song_usage_review: review } = event;
  const selected = review?.songIds ?? planned;
  const relevant = new Set([...planned, ...selected]);
  const songs = library.filter(song => song.readable && relevant.has(song.id)).map(song => ({
    id: song.id, title: song.title,
    ...(song.authors ? { authors: song.authors } : {}),
    ...(song.ccli_number ? { ccliNumber: song.ccli_number } : {}),
  }));
  const visible = new Set(songs.map(song => song.id));
  const restrictedSongs = library.some(song => !song.readable && relevant.has(song.id));
  return {
    version: reviewVersion(session, planned, review),
    eligible: event.eligible, canEdit: event.eligible && !restrictedSongs,
    plannedSongIds: planned.filter(id => visible.has(id)), songIds: selected.filter(id => visible.has(id)),
    reviewedAt: review?.reviewedAt ?? null, songs,
    ...(restrictedSongs ? { restrictedSongs: true } : {}),
  };
}

export function registerEventSongUsageReviewRoutes(app: FastifyInstance, {
  pool, available, resolveScope, validateMutation, lockDepartmentForWrite,
}: Dependencies) {
  async function access(request: FastifyRequest, reply: FastifyReply) {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !available()) {
      reply.code(503).send({ error: "The song usage review is unavailable." });
      return null;
    }
    const departmentId = await resolveScope(request, reply);
    if (!departmentId) return null;
    const userId = request.authenticatedUser?.id;
    if (!userId) {
      reply.code(403).send({ error: "You cannot access this song usage review." });
      return null;
    }
    return { departmentId: departmentId.toLowerCase(), userId };
  }

  app.get("/api/events/reviews/song-usage", async (request, reply) => {
    const viewer = await access(request, reply);
    if (!viewer) return;
    const { rows } = await pool!.query<{ id: string; reviewed: boolean }>(`
      SELECT event.id,event.song_usage_review IS NOT NULL AS reviewed
      FROM service_events event
      JOIN departments department ON department.id=event.department_id
      LEFT JOIN pg_timezone_names zone ON zone.name=department.time_zone
      WHERE event.department_id=$1 AND ${eligibleSongReviewSql}
        AND (event.song_usage_review IS NOT NULL OR EXISTS (
          SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(event.time_plan)='array'
            THEN event.time_plan ELSE '[]'::jsonb END) item(value)
          JOIN worship_songs song ON song.department_id=event.department_id
            AND song.id::text=lower(item.value->>'songId')
          WHERE item.value->>'songRestricted' IS DISTINCT FROM 'true'
            AND item.value->>'isSectionHeading' IS DISTINCT FROM 'true'
            AND ${worshipSongCategoryAccessSql("song", "$1", "$2", "view")}
        ))`, [viewer.departmentId, viewer.userId]);
    return rows;
  });

  async function scope(request: FastifyRequest<{ Params: Params }>, reply: FastifyReply): Promise<Session | null> {
    const viewer = await access(request, reply);
    return viewer && { ...viewer, eventId: request.params.id.toLowerCase() };
  }

  app.get<{ Params: Params }>(path, { schema: { params } }, async (request, reply) => {
    const session = await scope(request, reply);
    if (!session) return reply;
    const event = await readEvent(pool!, session);
    if (!event) return reply.code(404).send({ error: "Event not found." });
    const planned = plannedSongs(event.time_plan);
    const songIds = [...new Set([...planned, ...(event.song_usage_review?.songIds ?? [])])];
    return reviewResponse(session, event, planned, await readSongs(pool!, session, songIds));
  });

  app.put<{ Params: Params; Body: Body }>(path, { schema: { params, body } }, async (request, reply) => {
    const session = await scope(request, reply);
    if (!session || !validateMutation(request, reply)) return reply;
    const selected = request.body.songIds?.map(id => id.toLowerCase()) ?? null;
    if (selected && selected.length !== new Set(selected).size) {
      return reply.code(400).send({ error: "Choose each song only once." });
    }
    const { departmentId, eventId } = session;
    const client = await pool!.connect();
    let committed = false;
    try {
      await client.query("BEGIN");
      if (!await lockDepartmentForWrite(client, departmentId)) {
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const event = await readEvent(client, session, true);
      if (!event) return reply.code(404).send({ error: "Event not found." });
      if (!event.eligible) return reply.code(409).send({ error: "Review songs after the event has ended." });
      const planned = plannedSongs(event.time_plan);
      const previous = event.song_usage_review;
      if (request.body.expectedVersion !== reviewVersion(session, planned, previous)) {
        return reply.code(409).send({ error: "The song usage or agenda changed. Reload the review and try again." });
      }
      const songIds = [...new Set([...planned, ...(previous?.songIds ?? []), ...(selected ?? [])])];
      await lockWorshipSongCategorySettings(client, departmentId);
      if (songIds.length) await client.query(
        "SELECT id FROM worship_songs WHERE department_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR SHARE", [departmentId, songIds],
      );
      const library = await readSongs(client, session, songIds);
      const readable = new Set(library.filter(song => song.readable).map(song => song.id));
      if (library.some(song => !song.readable) || selected?.some(id => !readable.has(id))) {
        return reply.code(403).send({ error: "One or more songs are unavailable for this review." });
      }
      const review = selected === null ? null
        : previous && sameSongs(selected, previous.songIds) ? previous
        : { songIds: selected, revision: randomUUID(), reviewedAt: new Date().toISOString() };
      if (review !== previous) await client.query(
        "UPDATE service_events SET song_usage_review=$3::jsonb WHERE department_id=$1 AND id=$2",
        [departmentId, eventId, review ? JSON.stringify(review) : null],
      );
      await client.query("COMMIT");
      committed = true;
      return reviewResponse(session, { ...event, song_usage_review: review }, planned, library);
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && ["40001", "40P01"].includes(String(error.code))) {
        return reply.code(409).send({ error: "The event changed while saving. Reload the review and try again." });
      }
      throw error;
    } finally {
      try {
        if (!committed) await client.query("ROLLBACK");
      } finally {
        client.release();
      }
    }
  });
}
