import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { lockWorshipSongForCategoryEdit, worshipSongCategoryAccessSql } from "./worship-song-category-access.js";
import { canManageStoredFileWikiAudience, storedFileWikiAudienceFor, wikiFileAudienceSchema } from "./stored-file-wiki-access.js";
import { canManageStoredFiles, registerStoredFileUploadParser, storedFileUploadLimit, storedFileUploadMetadata } from "./modules/file-storage/upload.js";
import { hasLocationPermission, readLocationGrant } from "./location-grants.js";
import { transposeWorshipMp3, validWorshipAudioShift, WorshipAudioTransposeError } from "./worship-audio-transpose.js";

type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  uploadEnabled: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply, manage: boolean) => Promise<string | null>;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
};
type Target = { song_id: string; arrangement_id: string | null };
type FileMetadata = { fileId: string; fileName: string; fileSize: number };
type AttachmentChange = { type: "link" | "unlink"; fileId: string } | { type: "upload"; data: Buffer; filename: string };
type Scope = { departmentId: string; wikiManager: boolean; userId: string; enforceWiki: boolean };
type TransposeSource = { song_id: string; file_name: string; version: string; wiki_linked: boolean; file_data?: Buffer | null };

const uuid = { type: "string", format: "uuid" } as const;
const params = { type: "object", required: ["id"], properties: { id: uuid } } as const;
const fileParams = { type: "object", required: ["id", "fileId"], properties: { id: uuid, fileId: uuid } } as const;
const availableFile = "stored.deleted_at IS NULL AND stored.file_size BETWEEN 1 AND " + storedFileUploadLimit;
const details = 'stored.id AS "fileId",stored.file_name AS "fileName",stored.file_size AS "fileSize"';
const attachedToTarget = "link.department_id=$1 AND link.song_id=target.song_id AND link.arrangement_id IS NOT DISTINCT FROM target.arrangement_id";
const targets = {
  songs: {
    query: "SELECT song.id AS song_id,NULL::uuid AS arrangement_id FROM worship_songs song WHERE song.department_id=$1 AND song.id=$2 AND song.active",
    lock: "FOR SHARE OF song",
  },
  arrangements: {
    query: "SELECT song.id AS song_id,arrangement.id AS arrangement_id FROM worship_song_arrangements arrangement JOIN worship_songs song ON song.id=arrangement.song_id WHERE song.department_id=$1 AND arrangement.id=$2 AND song.active AND arrangement.active",
    lock: "FOR SHARE OF song,arrangement",
  },
};

function fileAudience(scope: Scope, parameterIndex: number) {
  if (!scope.enforceWiki) return { sql: "", values: [] };
  return {
    sql: "AND " + storedFileWikiAudienceFor("$" + (parameterIndex + 1), "$" + parameterIndex + "::boolean"),
    values: [scope.wikiManager, scope.userId],
  };
}

async function findTransposeSource(db: Pick<Pool, "query">, access: Scope, arrangementId: string, fileId: string, readBytes = false) {
  const audience = fileAudience(access, 5);
  const wikiLinked = access.enforceWiki ? `EXISTS (SELECT 1 FROM wiki_page_files attachment
    WHERE attachment.department_id=stored.department_id AND attachment.file_id=stored.id)` : "false";
  const data = readBytes ? `, CASE WHEN NOT (${wikiLinked}) AND right(lower(stored.file_name),4)='.mp3'
    AND octet_length(stored.file_data)=stored.file_size THEN stored.file_data END AS file_data` : "";
  const { rows: [source] } = await db.query<TransposeSource>(
    `WITH target AS (${targets.arrangements.query} AND ${worshipSongCategoryAccessSql("song", "$1", "$4", "edit")})
    SELECT target.song_id,stored.file_name,stored.xmin::text AS version,${wikiLinked} AS wiki_linked ${data}
      FROM target JOIN worship_catalog_files link ON ${attachedToTarget} AND link.file_id=$3
      JOIN stored_files stored ON stored.department_id=link.department_id AND stored.id=link.file_id
     WHERE ${availableFile} ${audience.sql}`,
    [access.departmentId, arrangementId, fileId, access.userId, ...audience.values],
  );
  return source;
}

export function registerWorshipCatalogFileRoutes(app: FastifyInstance, deps: Dependencies) {
  const { pool } = deps;
  let transpositionsInProgress = 0;

  async function scope(request: FastifyRequest, reply: FastifyReply, manage: boolean): Promise<Scope | null> {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !deps.available()) {
      reply.code(503).send({ error: "Worship file storage is unavailable." });
      return null;
    }
    const departmentId = await deps.resolveScope(request, reply, manage);
    if (!departmentId) return null;
    const wikiSchema = await wikiFileAudienceSchema(pool);
    if (wikiSchema === "partial") {
      reply.code(503).send({ error: "File sharing permissions are unavailable." });
      return null;
    }
    return { departmentId, userId: request.authenticatedUser!.id, wikiManager: canManageStoredFileWikiAudience(request), enforceWiki: wikiSchema === "complete" };
  }

  app.post<{ Params: { id: string; fileId: string }; Body: { semitones?: unknown } | null }>(
    "/api/worship/arrangements/:id/files/:fileId/transpose", { schema: { params: fileParams }, bodyLimit: 1024 },
    async (request, reply) => {
      if (!deps.validateMutation(request, reply)) return reply;
      const access = await scope(request, reply, true);
      if (!access) return reply;
      if (!deps.uploadEnabled()) return reply.code(404).send({ code: "storage_disabled", error: "File Storage is not enabled for this installation." });
      if (!canManageStoredFiles(request)) return reply.code(403).send({ code: "file_edit_denied", error: "File Storage management access is required." });
      const semitones = request.body?.semitones;
      if (!validWorshipAudioShift(semitones) || Object.keys(request.body!).length !== 1) {
        return reply.code(400).send({ code: "invalid_shift", error: "Choose a pitch shift of one to six semitones." });
      }
      if (transpositionsInProgress >= 2) {
        return reply.header("Retry-After", "10").code(429).send({ code: "audio_processing_busy", error: "Audio processing is busy. Try again in a moment." });
      }
      const { id, fileId } = request.params;
      transpositionsInProgress++;
      try {
        const source = await findTransposeSource(pool!, access, id, fileId, true);
        if (!source) return reply.code(404).send({ code: "source_unavailable", error: "The attached audio file is unavailable." });
        if (source.wiki_linked) {
          return reply.code(409).send({ code: "source_file_restricted", error: "This file is shared through Wiki. Upload an arrangement-only MP3 to transpose it." });
        }
        if (!source.file_data?.length) {
          return reply.code(422).send({ code: "invalid_mp3", error: "Choose a valid attached MP3 up to 25 MiB." });
        }
        const output = await transposeWorshipMp3(source.file_data, semitones);
        const client = await pool!.connect();
        let committed = false;
        try {
          await client.query("BEGIN");
          await client.query("SET LOCAL lock_timeout = '5s'");
          if (!await deps.lockDepartmentForWrite(client, access.departmentId)) {
            return reply.code(423).send({ code: "location_read_only", error: "This location is read-only." });
          }
          if (!deps.uploadEnabled()) return reply.code(404).send({ code: "storage_disabled", error: "File Storage is not enabled for this installation." });
          const categoryAccess = await lockWorshipSongForCategoryEdit(client, {
            departmentId: access.departmentId, songId: source.song_id, userId: access.userId,
          });
          if (!categoryAccess) return reply.code(409).send({ code: "source_changed", error: "The arrangement or source file changed. Try again." });
          const arrangement = await client.query(`${targets.arrangements.query} AND song.id=$3 ${targets.arrangements.lock}`,
            [access.departmentId, id, source.song_id]);
          if (!arrangement.rowCount) return reply.code(409).send({ code: "source_changed", error: "The arrangement or source file changed. Try again." });
          const lockedFile = await client.query(`SELECT 1 FROM worship_catalog_files link
            JOIN stored_files stored ON stored.department_id=link.department_id AND stored.id=link.file_id
            WHERE link.department_id=$1 AND link.song_id=$2 AND link.arrangement_id=$3 AND stored.id=$4 AND ${availableFile}
            FOR UPDATE OF stored,link`, [access.departmentId, source.song_id, id, fileId]);
          if (!lockedFile.rowCount) return reply.code(409).send({ code: "source_changed", error: "The arrangement or source file changed. Try again." });
          // Lock the actor and their location grant before rechecking access at the write boundary.
          await client.query(`SELECT 1 FROM department_memberships membership JOIN app_users actor ON actor.id=membership.user_id
            WHERE membership.department_id=$1 AND membership.user_id=$2 FOR SHARE OF membership,actor`, [access.departmentId, access.userId]);
          const grant = await readLocationGrant(client, access.departmentId, access.userId);
          if (!grant?.is_enabled || (!grant.is_service_user && grant.requires_password_change)
            || !hasLocationPermission(grant.role, grant.permissions, "events_manage")
            || (grant.role !== "site_admin" && !grant.module_permissions?.["file-storage"]?.includes("manage"))) {
            return reply.code(403).send({ code: "file_edit_denied", error: "Permission to edit the arrangement or file changed." });
          }
          const wikiSchema = await wikiFileAudienceSchema(client);
          if (wikiSchema === "partial") {
            return reply.code(503).send({ code: "file_audience_unavailable", error: "File sharing permissions are unavailable." });
          }
          const current = await findTransposeSource(client, {
            ...access, wikiManager: grant.role === "site_admin" || Boolean(grant.module_permissions?.wiki?.includes("manage")),
            enforceWiki: wikiSchema === "complete",
          }, id, fileId);
          if (!current || current.version !== source.version || current.wiki_linked) {
            return reply.code(409).send({ code: "source_changed", error: "The arrangement or source file changed. Try again." });
          }
          const suffix = (semitones > 0 ? "+" : "") + semitones + ".mp3";
          const stem = source.file_name.slice(0, -4).slice(0, 255 - suffix.length);
          const { fileName, title, contentType } = storedFileUploadMetadata({ filename: stem + suffix }, "audio/mpeg");
          const newFileId = randomUUID();
          await client.query(`INSERT INTO stored_files(id,department_id,title,category,file_name,content_type,file_size,file_data)
            VALUES($1,$2,$3,'General',$4,$5,$6,$7)`, [newFileId, access.departmentId, title, fileName, contentType, output.length, output]);
          await client.query(`INSERT INTO worship_catalog_files(department_id,song_id,arrangement_id,file_id)
            VALUES($1,$2,$3,$4)`, [access.departmentId, source.song_id, id, newFileId]);
          await client.query("COMMIT");
          committed = true;
          return reply.code(201).send({ fileId: newFileId, fileName, fileSize: output.length });
        } finally {
          if (!committed) await client.query("ROLLBACK").catch(() => {});
          client.release();
        }
      } catch (error) {
        if (error instanceof WorshipAudioTransposeError) return reply.code(error.status).send({ code: error.code, error: error.message });
        if ((error as { code?: string }).code === "55P03") {
          return reply.code(409).send({ code: "source_busy", error: "The source file or arrangement is being updated. Try again." });
        }
        request.log.error({ err: error }, "Could not create transposed rehearsal audio.");
        return reply.code(500).send({ code: "audio_transpose_failed", error: "The transposed MP3 could not be saved." });
      } finally {
        transpositionsInProgress--;
      }
    },
  );

  for (const [kind, target] of Object.entries(targets)) {
    const path = "/api/worship/" + kind + "/:id/files";
    app.get<{ Params: { id: string }; Querystring: { search?: string; available?: "yes" } }>(path, {
      schema: { params, querystring: { type: "object", additionalProperties: false, properties: {
        search: { type: "string", maxLength: 120 }, available: { type: "string", enum: ["yes"] },
      } } },
    }, async (request, reply) => {
      const includeAvailable = request.query.available === "yes";
      const access = await scope(request, reply, includeAvailable);
      if (!access) return reply;
      const audience = fileAudience(access, 6);
      const categoryAccess = worshipSongCategoryAccessSql("song", "$1", "$5", includeAvailable ? "edit" : "view");
      const { rows: [result] } = await pool!.query<{ attached: FileMetadata[]; available: FileMetadata[] }>(
        `WITH target AS (${target.query} AND ${categoryAccess}), eligible AS (
          SELECT ${details},(link.file_id IS NOT NULL) AS attached
          FROM target JOIN stored_files stored ON stored.department_id=$1
          LEFT JOIN worship_catalog_files link ON ${attachedToTarget} AND link.file_id=stored.id
          WHERE ${availableFile} ${audience.sql}
            AND (link.file_id IS NOT NULL OR ($3::boolean AND ($4::text='' OR strpos(lower(stored.title),lower($4))>0 OR strpos(lower(stored.file_name),lower($4))>0)))
        ) SELECT
          COALESCE((SELECT jsonb_agg(to_jsonb(file) - 'attached' ORDER BY file."fileName",file."fileId") FROM eligible file WHERE attached),'[]'::jsonb) AS attached,
          COALESCE((SELECT jsonb_agg(to_jsonb(file) - 'attached' ORDER BY file."fileName",file."fileId")
            FROM (SELECT * FROM eligible WHERE NOT attached ORDER BY "fileName","fileId" LIMIT 60) file),'[]'::jsonb) AS available
        FROM target`,
        [access.departmentId, request.params.id, includeAvailable, request.query.search?.trim() ?? "", access.userId, ...audience.values]);
      if (!result) return reply.code(404).send({ error: "Active song or arrangement not found." });
      return includeAvailable ? result : { attached: result.attached };
    });

    app.get<{ Params: { id: string; fileId: string } }>(path + "/:fileId/download", { schema: { params: fileParams } }, async (request, reply) => {
      const access = await scope(request, reply, false);
      if (!access) return reply;
      const audience = fileAudience(access, 5);
      const categoryAccess = worshipSongCategoryAccessSql("song", "$1", "$4", "view");
      const { id, fileId } = request.params;
      const { rows: [file] } = await pool!.query<{ file_name: string; file_data: Buffer }>(
        `WITH target AS (${target.query} AND ${categoryAccess}) SELECT stored.file_name,stored.file_data FROM target
        JOIN worship_catalog_files link ON ${attachedToTarget} AND link.file_id=$3
        JOIN stored_files stored ON stored.department_id=link.department_id AND stored.id=link.file_id
        WHERE ${availableFile} ${audience.sql}`,
        [access.departmentId, id, fileId, access.userId, ...audience.values]);
      if (!file) return reply.code(404).send({ error: "File not found or unavailable." });
      const filename = encodeURIComponent(file.file_name).replace(/[!'()*]/g, character => "%" + character.charCodeAt(0).toString(16).toUpperCase());
      return reply.type("application/octet-stream").header("X-Content-Type-Options", "nosniff")
        .header("Content-Disposition", "attachment; filename*=UTF-8''" + filename).send(file.file_data);
    });

    async function changeAttachment(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply, change: AttachmentChange) {
      if (!deps.validateMutation(request, reply)) return reply;
      const access = await scope(request, reply, true);
      if (!access) return reply;
      if (change.type === "upload") {
        if (!deps.uploadEnabled()) return reply.code(404).send({ error: "File Storage is not enabled for this installation." });
        if (!canManageStoredFiles(request)) return reply.code(403).send({ error: "File storage management access is required." });
      }
      const { id } = request.params;
      const client = await pool!.connect();
      try {
        await client.query("BEGIN");
        if (!await deps.lockDepartmentForWrite(client, access.departmentId)) {
          await client.query("ROLLBACK");
          return reply.code(423).send({ error: "This location is read-only." });
        }
        const { rows: [candidate] } = await client.query<Target>(target.query, [access.departmentId, id]);
        const permitted = candidate && await lockWorshipSongForCategoryEdit(client, {
          departmentId: access.departmentId, userId: access.userId, songId: candidate.song_id,
        });
        const item = permitted && (await client.query<Target>(
          `${target.query} AND song.id=$3 ${target.lock}`, [access.departmentId, id, candidate.song_id],
        )).rows[0];
        if (!item) {
          await client.query("ROLLBACK");
          return reply.code(404).send({ error: "Active song or arrangement not found." });
        }
        const fileId = change.type === "upload" ? randomUUID() : change.fileId;
        let uploadedFile: FileMetadata | undefined;
        if (change.type === "upload") {
          const { fileName, title, contentType } = storedFileUploadMetadata({ filename: change.filename }, request.headers["x-resource-content-type"]);
          await client.query(
            "INSERT INTO stored_files(id,department_id,title,category,file_name,content_type,file_size,file_data) VALUES($1,$2,$3,'General',$4,$5,$6,$7)",
            [fileId, access.departmentId, title, fileName, contentType, change.data.length, change.data]);
          uploadedFile = { fileId, fileName, fileSize: change.data.length };
        } else {
          const audience = fileAudience(access, 3);
          const file = await client.query(
            `SELECT id FROM stored_files stored WHERE stored.department_id=$1 AND stored.id=$2 AND ${availableFile} ${audience.sql} FOR SHARE OF stored`,
            [access.departmentId, fileId, ...audience.values]);
          if (!file.rowCount) {
            await client.query("ROLLBACK");
            return reply.code(404).send({ error: "File not found or unavailable." });
          }
        }
        const values = [access.departmentId, item.song_id, item.arrangement_id, fileId];
        if (change.type === "unlink") await client.query("DELETE FROM worship_catalog_files WHERE department_id=$1 AND song_id=$2 AND arrangement_id IS NOT DISTINCT FROM $3::uuid AND file_id=$4", values);
        else await client.query("INSERT INTO worship_catalog_files(department_id,song_id,arrangement_id,file_id) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING", values);
        await client.query("COMMIT");
        return uploadedFile ? reply.code(201).send(uploadedFile) : reply.code(204).send();
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally { client.release(); }
    }

    app.put<{ Params: { id: string; fileId: string } }>(path + "/:fileId", { schema: { params: fileParams } },
      (request, reply) => changeAttachment(request, reply, { type: "link", fileId: request.params.fileId }));
    app.delete<{ Params: { id: string; fileId: string } }>(path + "/:fileId", { schema: { params: fileParams } },
      (request, reply) => changeAttachment(request, reply, { type: "unlink", fileId: request.params.fileId }));

    app.register(async routes => {
      registerStoredFileUploadParser(routes);
      routes.post<{ Params: { id: string }; Body: Buffer; Querystring: { filename: string } }>(path, {
        bodyLimit: storedFileUploadLimit,
        schema: { params, querystring: { type: "object", additionalProperties: false, required: ["filename"], properties: {
          filename: { type: "string", minLength: 1, maxLength: 255 },
        } } },
      }, async (request, reply) => {
        if (!Buffer.isBuffer(request.body) || !request.body.length) return reply.code(400).send({ error: "Choose a file to upload." });
        return changeAttachment(request, reply, { type: "upload", data: request.body, filename: request.query.filename });
      });
    });
  }
}
