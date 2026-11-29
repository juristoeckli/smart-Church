import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { lockWorshipSongForCategoryEdit, worshipSongCategoryAccessSql } from "./worship-song-category-access.js";

type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply, manage: boolean) => Promise<string | null>;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
};

type SongParams = { songId: string };
type CommentParams = SongParams & { commentId: string };
type CommentTarget = { arrangementId?: string };
type CommentRow = { id: string; song_id: string; arrangement_id: string | null; body: string; author_name: string; created_at: Date };
type CommentPageRow = { cursor_exists: boolean; can_edit: boolean; comments: (Omit<CommentRow, "created_at"> & { created_at: string })[] };

const pageSize = 30;
const maxBodyLength = 1000;
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const uuid = { type: "string", format: "uuid" } as const;
const songParams = { type: "object", required: ["songId"], properties: { songId: uuid } } as const;
const commentParams = { type: "object", required: ["songId", "commentId"], properties: { songId: uuid, commentId: uuid } } as const;
const path = "/api/worship/songs/:songId/comments";
const activeSong = "song.department_id=$1 AND song.id=$2 AND song.active";
const activeArrangement = "arrangement.song_id=song.id AND arrangement.id=$3 AND arrangement.active";
const targetNotFound = "Active song or arrangement not found.";
const commentFields = "id,song_id,arrangement_id,body,author_name,created_at";

function validWorshipCommentText(value: unknown, maxLength = maxBodyLength): value is string {
  return typeof value === "string" && Boolean(value.trim()) && !value.includes("\0") && Array.from(value).length <= maxLength;
}

export function validWorshipCommentSnapshot(rows: unknown, departmentId: string, songs: ReadonlyArray<Record<string, unknown>>, arrangements: ReadonlyArray<Record<string, unknown>>) {
  if (!Array.isArray(rows)) return false;
  const songIds = new Set(songs.filter(row => row?.department_id === departmentId).map(row => row.id));
  const arrangementSongs = new Map(arrangements.filter(row => row != null).map(row => [row.id, row.song_id]));
  const commentIds = new Set<string>();
  for (const row of rows) {
    if (!row || Object.keys(row).length !== 7 || row.department_id !== departmentId
      || typeof row.id !== "string" || !uuidPattern.test(row.id) || commentIds.has(row.id)
      || typeof row.song_id !== "string" || !uuidPattern.test(row.song_id) || !songIds.has(row.song_id)
      || (row.arrangement_id !== null && (typeof row.arrangement_id !== "string" || !uuidPattern.test(row.arrangement_id)
        || arrangementSongs.get(row.arrangement_id) !== row.song_id))
      || !validWorshipCommentText(row.body) || !validWorshipCommentText(row.author_name, 100)
      || (typeof row.created_at !== "string" && !(row.created_at instanceof Date))
      || !Number.isFinite(new Date(row.created_at).getTime())) return false;
    commentIds.add(row.id);
  }
  return true;
}

function commentForClient(comment: Omit<CommentRow, "created_at"> & { created_at: Date | string }, canDelete: boolean) {
  return {
    id: comment.id,
    songId: comment.song_id,
    ...(comment.arrangement_id ? { arrangementId: comment.arrangement_id } : {}),
    body: comment.body,
    authorName: comment.author_name,
    createdAt: new Date(comment.created_at).toISOString(),
    canDelete,
  };
}

export function registerWorshipCommentRoutes(app: FastifyInstance, deps: Dependencies) {
  const { pool } = deps;
  async function getScope(request: FastifyRequest, reply: FastifyReply, manage: boolean) {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !deps.available()) {
      reply.code(503).send({ error: "Worship comments are unavailable." });
      return null;
    }
    return deps.resolveScope(request, reply, manage);
  }

  app.get<{ Params: SongParams; Querystring: CommentTarget & { before?: string } }>(path, {
    schema: { params: songParams, querystring: { type: "object", properties: { arrangementId: uuid, before: uuid } } },
  }, async (request, reply) => {
    const departmentId = await getScope(request, reply, false);
    if (!departmentId) return reply;
    const { songId } = request.params;
    const { arrangementId, before } = request.query;
    const { rows: [page] } = await pool!.query<CommentPageRow>(`
      WITH target AS (
        SELECT ${worshipSongCategoryAccessSql("song", "$1", "$6", "edit")} AS can_edit
        FROM worship_songs song WHERE ${activeSong} AND ${worshipSongCategoryAccessSql("song", "$1", "$6", "view")}
          AND ($3::uuid IS NULL OR EXISTS (
          SELECT 1 FROM worship_song_arrangements arrangement WHERE ${activeArrangement}
        ))
      ), cursor_comment AS (
        SELECT created_at,id FROM worship_song_comments
        WHERE department_id=$1 AND song_id=$2 AND arrangement_id IS NOT DISTINCT FROM $3::uuid AND id=$4
      ), comments AS (
        SELECT ${commentFields} FROM worship_song_comments
        WHERE department_id=$1 AND song_id=$2 AND arrangement_id IS NOT DISTINCT FROM $3::uuid
          AND ($4::uuid IS NULL OR (created_at,id) < (SELECT created_at,id FROM cursor_comment))
        ORDER BY created_at DESC,id DESC LIMIT $5
      )
      SELECT target.can_edit, ($4::uuid IS NULL OR EXISTS (SELECT 1 FROM cursor_comment)) AS cursor_exists,
        COALESCE((SELECT jsonb_agg(to_jsonb(comments) ORDER BY created_at DESC,id DESC) FROM comments),'[]'::jsonb) AS comments
      FROM target`,
      [departmentId, songId, arrangementId ?? null, before ?? null, pageSize + 1, request.authenticatedUser?.id ?? null],
    );
    if (!page) return reply.code(404).send({ error: targetNotFound });
    if (!page.cursor_exists) return reply.code(404).send({ error: "The comment page changed. Reload the comments to continue." });
    const canDelete = page.can_edit && !request.authenticatedUser?.isServiceUser;
    const visible = page.comments.slice(0, pageSize);
    return {
      comments: visible.map(comment => commentForClient(comment, canDelete)),
      ...(page.comments.length > pageSize ? { nextCursor: visible.at(-1)!.id } : {}),
    };
  });

  async function mutate(request: FastifyRequest<{ Params: SongParams }>, reply: FastifyReply,
    change: (client: PoolClient, departmentId: string, songId: string) => Promise<CommentRow | true | null>) {
    if (!deps.validateMutation(request, reply)) return reply;
    const departmentId = await getScope(request, reply, true);
    if (!departmentId) return reply;
    if (!request.authenticatedUser || request.authenticatedUser.isServiceUser) return reply.code(403).send({ error: "A personal account is required to manage song comments." });

    const client = await pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await deps.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only while it is a redundancy standby or fenced site." });
      }
      const songId = request.params.songId;
      if (!await lockWorshipSongForCategoryEdit(client, { departmentId, songId, userId: request.authenticatedUser.id })) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "The active song, arrangement, or comment was not found." });
      }
      const changed = await change(client, departmentId, songId);
      await client.query("COMMIT");
      if (!changed) return reply.code(404).send({ error: "The active song, arrangement, or comment was not found." });
      return changed === true ? reply.code(204).send() : reply.code(201).send(commentForClient(changed, true));
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  app.post<{ Params: SongParams; Body: CommentTarget & { body: string } }>(path, {
    schema: { params: songParams, body: { type: "object", required: ["body"], properties: {
      arrangementId: uuid, body: { type: "string", minLength: 1, maxLength: maxBodyLength },
    } } },
  }, async (request, reply) => {
    const body = request.body.body.trim();
    if (!validWorshipCommentText(body)) return reply.code(400).send({ error: "Enter a comment of up to 1,000 characters." });
    return mutate(request, reply, async (client, departmentId, songId) => {
      const arrangementId = request.body.arrangementId;
      const statement = arrangementId
        ? `SELECT 1 FROM worship_songs song JOIN worship_song_arrangements arrangement ON ${activeArrangement}
          WHERE ${activeSong} FOR SHARE OF song,arrangement`
        : `SELECT 1 FROM worship_songs song WHERE ${activeSong} FOR SHARE OF song`;
      const target = await client.query(statement, [departmentId, songId, ...(arrangementId ? [arrangementId] : [])]);
      if (!target.rowCount) return null;
      const { rows: [comment] } = await client.query<CommentRow>(`
        INSERT INTO worship_song_comments (id,department_id,song_id,arrangement_id,body,author_name)
        VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${commentFields}`,
        [randomUUID(), departmentId, songId, arrangementId ?? null, body, request.authenticatedUser!.displayName],
      );
      return comment;
    });
  });

  app.delete<{ Params: CommentParams }>(path + "/:commentId", { schema: { params: commentParams } }, async (request, reply) =>
    mutate(request, reply, async (client, departmentId, songId) => {
      const deleted = await client.query(`
        DELETE FROM worship_song_comments comment WHERE comment.department_id=$1 AND comment.song_id=$2 AND comment.id=$3
          AND EXISTS (
            SELECT 1 FROM worship_songs song WHERE ${activeSong} AND (comment.arrangement_id IS NULL OR EXISTS (
              SELECT 1 FROM worship_song_arrangements arrangement
              WHERE arrangement.song_id=song.id AND arrangement.id=comment.arrangement_id AND arrangement.active FOR SHARE
            )) FOR SHARE
          )`, [departmentId, songId, request.params.commentId],
      );
      return deleted.rowCount ? true : null;
    }),
  );
}
