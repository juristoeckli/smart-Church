import type { WorshipSong } from "@smart-church/contracts";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { worshipSongCategoryAccessSql, worshipSongCategoryIdsSql } from "./worship-song-category-access.js";

type Db = Pick<Pool, "query">;
type SongRow = {
  id: string; title: string; authors: string; copyright: string; practice_requested: boolean;
  default_arrangement_id: string | null; default_key: string; bpm: number | null;
  time_signature: string | null; ccli_number: string | null; categories: string[]; tags: string[];
  notes: string; active: boolean; arrangements: WorshipSong["arrangements"];
  category_ids: string[] | null; category_can_edit: boolean | null;
};
type CatalogStatus = "active" | "archived" | "all";
type CatalogQuery = {
  page?: number; limit?: number; q?: string; name?: string; category?: string; tag?: string; key?: string; source?: string;
  status?: CatalogStatus; practice?: boolean; marked?: boolean; songId?: string; categoryId?: string; includeTagCounts?: boolean; sourceId?: string;
};
type CatalogTagCount = { key: string; label: string; count: number };
type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply, includeArchived: boolean) => Promise<string | null>;
};
const textFilter = (maxLength: number) => ({ type: "string", maxLength }) as const;
const controlCharacters = /[\u0000-\u001f\u007f-\u009f]/;
const searchValue = (value: string | undefined) => value?.normalize("NFC").trim() ?? "";
const tagLabelSql = (value: string) => `normalize(btrim(${value}),NFC)`;
const tagKeySql = (value: string) => `normalize(lower(${tagLabelSql(value)} COLLATE "pg_unicode_fast"),NFC)`;
const tagMatches = (alias: string) => `($6='' OR EXISTS (
  SELECT 1 FROM unnest(${alias}.tags) AS tag(label) WHERE ${tagKeySql("tag.label")}=${tagKeySql("$6")}
))`;
const arrangementSourceJoins = `LEFT JOIN worship_arrangement_source_links source_link
  ON source_link.department_id=song.department_id AND source_link.song_id=song.id AND source_link.arrangement_id=arrangement.id
  LEFT JOIN worship_song_sources managed_source ON managed_source.department_id=song.department_id AND managed_source.id=source_link.source_id`;
const effectiveArrangementSource = "COALESCE(managed_source.name,arrangement.source)";
const arrangementMatches = `arrangement.active
  AND ($16::uuid IS NULL OR managed_source.id=$16)
  AND ($7='' OR lower(normalize(COALESCE(NULLIF(btrim(arrangement.musical_key),''),btrim(song.default_key)),NFC))=lower($7))
  AND ($8='' OR lower(normalize(btrim(${effectiveArrangementSource}),NFC))=lower($8))`;
const songColumns = `song.id,song.title,song.authors,song.copyright,song.practice_requested,song.default_key,
  song.bpm,song.time_signature,song.ccli_number,song.categories,song.tags,song.notes,song.active,
  (array_agg(arrangement.id ORDER BY (arrangement.id=song.default_arrangement_id) DESC NULLS LAST,
    date_trunc('milliseconds',arrangement.created_at AT TIME ZONE 'UTC'),arrangement.id) FILTER (WHERE arrangement.active))[1] AS default_arrangement_id,
  COALESCE(json_agg(jsonb_build_object('id',arrangement.id,'name',arrangement.name,'key',arrangement.musical_key,
    'chartUrl',arrangement.chart_url,'audioUrl',arrangement.audio_url,'bpm',arrangement.bpm,'timeSignature',arrangement.time_signature,
    'durationSeconds',arrangement.duration_seconds,'source',arrangement.source,'active',arrangement.active)
    || CASE WHEN managed_source.id IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('managedSource',
      jsonb_build_object('id',managed_source.id,'name',managed_source.name,'shortCode',managed_source.short_code,'sortOrder',managed_source.sort_order)) END
    ORDER BY lower(arrangement.name),arrangement.id) FILTER (WHERE arrangement.id IS NOT NULL),'[]'::json) AS arrangements`;

function categoryColumns(actorSql: string) {
  const governed = "EXISTS (SELECT 1 FROM worship_song_category_settings setting WHERE setting.department_id=song.department_id AND setting.enabled)";
  const configuringAdmin = `EXISTS (SELECT 1 FROM department_memberships membership
    WHERE membership.department_id=song.department_id AND membership.user_id=${actorSql} AND membership.role='site_admin')
    AND EXISTS (SELECT 1 FROM worship_song_categories category WHERE category.department_id=song.department_id)`;
  const showCategoryData = `(${governed} OR (${configuringAdmin}))`;
  return `CASE WHEN ${showCategoryData} THEN ${worshipSongCategoryIdsSql("song")} END AS category_ids,
    CASE WHEN ${showCategoryData} THEN ${worshipSongCategoryAccessSql("song", "song.department_id", actorSql, "edit")} END AS category_can_edit`;
}

function mapSong(row: SongRow): WorshipSong {
  return {
    id: row.id, title: row.title, active: row.active, arrangements: row.arrangements,
    ...(row.authors ? { authors: row.authors } : {}), ...(row.copyright ? { copyright: row.copyright } : {}),
    practiceRequested: row.practice_requested, defaultArrangementId: row.default_arrangement_id,
    ...(row.default_key ? { defaultKey: row.default_key } : {}), ...(row.bpm !== null ? { bpm: row.bpm } : {}),
    ...(row.time_signature ? { timeSignature: row.time_signature } : {}), ...(row.ccli_number ? { ccliNumber: row.ccli_number } : {}),
    categories: row.categories, tags: row.tags, ...(row.notes ? { notes: row.notes } : {}),
    ...(row.category_ids === null ? {} : { categoryIds: row.category_ids, canEdit: row.category_can_edit === true }),
  };
}

export async function listWorshipSongs(db: Db, departmentId: string, userId: string, includeArchived = false, songId?: string): Promise<WorshipSong[]> {
  const { rows } = await db.query<SongRow>(`SELECT ${songColumns}, ${categoryColumns("$4")}
    FROM worship_songs song LEFT JOIN worship_song_arrangements arrangement
      ON arrangement.song_id=song.id AND ($2::boolean OR arrangement.active)
    ${arrangementSourceJoins}
    WHERE song.department_id=$1 AND ($2::boolean OR song.active) AND ($3::uuid IS NULL OR song.id=$3)
      AND ${worshipSongCategoryAccessSql("song", "$1", "$4", "view")}
    GROUP BY song.id ORDER BY lower(song.title),song.id`, [departmentId, includeArchived, songId ?? null, userId]);
  return rows.map(mapSong);
}

export function registerWorshipSongCatalogRoutes(app: FastifyInstance, deps: Dependencies) {
  app.get<{ Querystring: CatalogQuery }>("/api/worship/songs/catalog", {
    schema: { querystring: { type: "object", properties: {
      page: { type: "integer", minimum: 1, maximum: 100_000 },
      limit: { type: "integer", minimum: 1, maximum: 200 },
      q: textFilter(200), name: textFilter(200), category: textFilter(60), tag: textFilter(60),
      key: textFilter(16), source: textFilter(160),
      status: { type: "string", enum: ["active", "archived", "all"] },
      practice: { type: "boolean" }, marked: { type: "boolean" }, includeTagCounts: { type: "boolean" },
      songId: { type: "string", format: "uuid" }, categoryId: { type: "string", format: "uuid" }, sourceId: { type: "string", format: "uuid" },
    } } },
  }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const { pool } = deps;
    if (!pool || !deps.available()) return reply.code(503).send({ error: "The worship library is unavailable." });
    const { page = 1, limit = 30, status = "active", practice, marked, songId, categoryId, sourceId, includeTagCounts = false } = request.query;
    const departmentId = await deps.resolveScope(request, reply, status !== "active");
    if (!departmentId) return reply;
    const user = request.authenticatedUser;
    if (marked !== undefined && (!user || user.isServiceUser)) {
      return reply.code(403).send({ error: "A personal account is required to filter song marks." });
    }
    const searchTerms = [request.query.q, request.query.name, request.query.category, request.query.tag, request.query.key, request.query.source];
    if (searchTerms.some(term => term && controlCharacters.test(term))) return reply.code(400).send({ error: "Song filters cannot contain control characters." });
    const terms = searchTerms.map(searchValue);
    const tagCountsCtes = includeTagCounts ? `
      matching AS MATERIALIZED (
        SELECT id,title FROM candidates candidate WHERE ${tagMatches("candidate")}
      ), tag_counts AS (
        SELECT ${tagKeySql("tag.label")} AS key, min(${tagLabelSql("tag.label")} COLLATE "C") AS label,
          count(DISTINCT candidate.id)::int AS count
        FROM candidates candidate CROSS JOIN LATERAL unnest(candidate.tags) AS tag(label)
        WHERE btrim(tag.label)<>''
        GROUP BY 1
      ),` : "";
    const { rows: [result] } = await pool.query<{ songs: SongRow[]; total: number; tag_counts?: CatalogTagCount[] }>(`
      WITH ${includeTagCounts ? "candidates" : "matching"} AS MATERIALIZED (
        SELECT song.id,song.title${includeTagCounts ? ",song.tags" : ""} FROM worship_songs song
        WHERE song.department_id=$1 AND ($2::text='all' OR song.active=($2='active'))
          AND ($12::uuid IS NULL OR song.id=$12)
          AND ${worshipSongCategoryAccessSql("song", "$1", "$11", "view")}
          AND ($15::uuid IS NULL OR ($15=ANY(${worshipSongCategoryIdsSql("song")}) AND EXISTS (
            SELECT 1 FROM worship_song_category_settings category_settings
            WHERE category_settings.department_id=$1 AND category_settings.enabled
          )))
          AND ($4='' OR strpos(lower(normalize(song.title,NFC)),lower($4))>0)
          AND ($5='' OR EXISTS (SELECT 1 FROM unnest(song.categories) label WHERE lower(normalize(btrim(label),NFC))=lower($5)))
          ${includeTagCounts ? "" : `AND ${tagMatches("song")}`}
          AND ($9::boolean IS NULL OR song.practice_requested=$9)
          AND ($10::boolean IS NULL OR $10=EXISTS (
            SELECT 1 FROM worship_song_marks mark WHERE mark.department_id=$1 AND mark.user_id=$11 AND mark.song_id=song.id
          ))
          AND (($7='' AND $8='' AND $16::uuid IS NULL) OR EXISTS (
            SELECT 1 FROM worship_song_arrangements arrangement ${arrangementSourceJoins}
            WHERE arrangement.song_id=song.id AND ${arrangementMatches}
          ) OR ($8='' AND $16::uuid IS NULL AND lower(normalize(btrim(song.default_key),NFC))=lower($7) AND NOT EXISTS (
            SELECT 1 FROM worship_song_arrangements arrangement WHERE arrangement.song_id=song.id AND arrangement.active
          )))
          AND ($3='' OR EXISTS (
            SELECT 1 FROM unnest(ARRAY[song.title,song.authors,song.ccli_number,song.copyright,song.default_key] || song.categories || song.tags) term
            WHERE strpos(lower(normalize(term,NFC)),lower($3))>0
          ) OR EXISTS (
            SELECT 1 FROM worship_song_arrangements arrangement ${arrangementSourceJoins}
            WHERE arrangement.song_id=song.id AND ${arrangementMatches} AND (
              strpos(lower(normalize(arrangement.name,NFC)),lower($3))>0
              OR strpos(lower(normalize(arrangement.musical_key,NFC)),lower($3))>0
              OR strpos(lower(normalize(${effectiveArrangementSource},NFC)),lower($3))>0
              OR strpos(lower(normalize(managed_source.short_code,NFC)),lower($3))>0
            )
          ))
      ), ${tagCountsCtes} selected AS (
        SELECT id FROM matching ORDER BY lower(title),id LIMIT $13 OFFSET $14
      ), song_rows AS (
        SELECT ${songColumns}, ${categoryColumns("$11")}
        FROM selected JOIN worship_songs song ON song.id=selected.id
        LEFT JOIN worship_song_arrangements arrangement ON arrangement.song_id=song.id AND ($2<>'active' OR arrangement.active)
        ${arrangementSourceJoins}
        GROUP BY song.id
      )
      SELECT COALESCE((SELECT jsonb_agg(to_jsonb(song_rows) ORDER BY lower(title),id) FROM song_rows),'[]'::jsonb) AS songs,
        (SELECT count(*)::int FROM matching) AS total
        ${includeTagCounts ? `, COALESCE((SELECT jsonb_agg(to_jsonb(tag_counts) ORDER BY key COLLATE "C") FROM tag_counts),'[]'::jsonb) AS tag_counts` : ""}`,
    [departmentId, status, ...terms, practice ?? null, marked ?? null, user?.id ?? null, songId ?? null, limit, (page - 1) * limit, categoryId ?? null, sourceId ?? null]);
    return { songs: result.songs.map(mapSong), page, limit, total: result.total, hasMore: page * limit < result.total,
      ...(includeTagCounts ? { tagCounts: result.tag_counts ?? [] } : {}) };
  });
}
