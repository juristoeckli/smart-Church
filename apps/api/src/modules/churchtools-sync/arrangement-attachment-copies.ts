import { createHash, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { canManageStoredFiles } from "../file-storage/upload.js";
import { lockWorshipSongForCategoryEdit, worshipSongCategoryAccessSql } from "../../worship-song-category-access.js";
import { churchToolsSongCrosswalkId } from "./song-catalog.js";
import { sendChurchToolsAttachment } from "./event-attachment-copies.js";
import { readDownload } from "./event-attachments.js";
import { boundedChurchToolsJson } from "./songselect.js";
import { arrangementAttachmentTable, arrangementProjectionFormats, lockArrangementAttachmentStorage, maxArrangementAttachmentBatch, maxArrangementAttachmentStorage,
  readSourceArrangementFiles, validArrangementAttachment, validArrangementProjectionAttachment, type ArrangementProjectionFormat, type SourceArrangementFile } from "./arrangement-attachment-data.js";
import type { ModuleServerContext } from "../module-sdk.js";

const reviewPath = "/api/modules/sync/churchtools/arrangement-files";
const savedPath = "/api/modules/sync/churchtools/worship/arrangements/:id/files";
const savedColumns = 'copy.id AS "fileId",copy.name AS "fileName",copy.bytes AS "fileSize"';
const visibleSavedFilePolicy = (permission: "view" | "edit") => worshipSongCategoryAccessSql("song", "$1", "$3", permission);
type SavedFile = { fileId: string; fileName: string; fileSize: number };
const uuid = { type: "string", format: "uuid" } as const;
const src = { type: "string", pattern: "^[1-9][0-9]{0,15}$" } as const;
const targetParams = { type: "object", required: ["id"], properties: { id: uuid } } as const;
const fileParams = { type: "object", required: ["id", "fileId"], properties: { id: uuid, fileId: uuid } } as const;
const bodySchema = { type: "object", additionalProperties: false, required: ["songId", "arrangementId"], properties: {
  songId: src, arrangementId: src, reviewHash: { type: "string", pattern: "^[a-f0-9]{64}$" },
  fileIds: { type: "array", minItems: 1, maxItems: 5, uniqueItems: true, items: src },
} } as const;
type ReviewBody = { songId: string; arrangementId: string; reviewHash?: string; fileIds?: string[] };
type CopyScope = { departmentId: string; userId: string; instanceUrl: string; songId: string; arrangementId: string };
type Target = { id: string; song_id: string; name: string; songTitle: string };
type Receipt = { source_file_id: string; source_fingerprint: string; saved: boolean };
type Connection = {
  instanceUrl: string;
  encryptedToken: string;
  request(path: string, signal: AbortSignal): Promise<Response>;
  download(url: URL, signal: AbortSignal): Promise<Response>;
};

const visibleTarget = "FROM worship_song_arrangements a JOIN worship_songs song ON song.id=a.song_id AND song.department_id=$1 "
  + "WHERE a.id=$2 AND a.active AND song.active";
const fromSaved = `FROM ${arrangementAttachmentTable} copy JOIN worship_song_arrangements a ON a.id=copy.arrangement_id AND a.song_id=copy.song_id
  JOIN worship_songs song ON song.id=copy.song_id AND song.department_id=copy.department_id
 WHERE copy.department_id=$1 AND copy.arrangement_id=$2 AND a.active AND song.active AND copy.file_data IS NOT NULL`;

async function findTarget(db: Pick<Pool, "query">, scope: CopyScope, lock = false) {
  const song = churchToolsSongCrosswalkId(scope.instanceUrl, scope.songId);
  const { rows: [target] } = await db.query<Target>(`SELECT arrangement.id,worship.id AS song_id,arrangement.name,worship.title AS "songTitle"
    FROM churchtools_migration_links song_link
    JOIN worship_songs worship ON worship.department_id=$1 AND worship.id=song_link.local_record_id AND worship.active
    JOIN churchtools_migration_links arrangement_link ON arrangement_link.department_id=$1 AND arrangement_link.area='song_arrangement' AND arrangement_link.source_id=$3
    JOIN worship_song_arrangements arrangement ON arrangement.id=arrangement_link.local_record_id AND arrangement.song_id=worship.id AND arrangement.active
    WHERE song_link.department_id=$1 AND song_link.area='song' AND song_link.source_id=$2
      AND ${worshipSongCategoryAccessSql("worship", "$1", "$4", "edit")}
    ${lock ? "FOR SHARE OF worship,arrangement,song_link,arrangement_link" : ""}`,
  [scope.departmentId, song, song + "/" + scope.arrangementId, scope.userId]);
  return target;
}

function receiptValues(scope: CopyScope) {
  return [scope.departmentId, scope.instanceUrl, scope.songId, scope.arrangementId];
}

async function readReceipts(db: Pick<Pool, "query">, scope: CopyScope, target: Target) {
  const { rows } = await db.query<Receipt>(`SELECT source_file_id,source_fingerprint,(file_data IS NOT NULL) AS saved
    FROM ${arrangementAttachmentTable} WHERE department_id=$1 AND instance_url=$2 AND source_song_id=$3 AND source_arrangement_id=$4
    AND song_id=$5 AND arrangement_id=$6`, [...receiptValues(scope), target.song_id, target.id]);
  return new Map(rows.map(receipt => [receipt.source_file_id, receipt]));
}

async function lockArrangementFileAdministrator(db: Pick<Pool, "query">, departmentId: string, userId: string) {
  const admin = await db.query(`SELECT 1 FROM department_memberships membership
    JOIN app_users actor ON actor.id=membership.user_id AND actor.is_enabled
   WHERE membership.department_id=$1 AND membership.user_id=$2 AND membership.role='site_admin'
     AND (actor.is_service_user OR NOT (actor.must_change_password AND actor.can_change_password))
   FOR SHARE OF membership,actor`, [departmentId, userId]);
  return Boolean(admin.rowCount);
}

function reviewHash(scope: CopyScope, connection: Connection, target: Target, files: SourceArrangementFile[], unavailableCount: number) {
  return createHash("sha256").update(JSON.stringify([scope, connection.encryptedToken, target, files.map(file => file.fingerprint), unavailableCount])).digest("hex");
}

function replyError(reply: FastifyReply, status: number, code: string, error: string) {
  return reply.code(status).send({ code, error });
}

function reviewChanged(reply: FastifyReply) {
  return replyError(reply, 409, "review_changed", "The source files, ChurchTools connection, or local arrangement changed. Review the files again.");
}

async function boundedSourceMetadata(connection: Connection, path: string, signal: AbortSignal) {
  const response = await connection.request(path, signal);
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error("One of the arrangement metadata requests failed.");
  }
  return boundedChurchToolsJson(response, 1024 * 1024);
}

export function registerChurchToolsArrangementFiles(
  routes: FastifyInstance, deps: ModuleServerContext, connectionFor: (departmentId: string) => Promise<Connection | null>,
  fileStorageEnabled: () => boolean,
) {
  const { pool } = deps;
  let importsInProgress = 0;
  async function location(request: FastifyRequest, reply: FastifyReply, manage = false) {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !deps.isDatabaseReady()) {
      replyError(reply, 503, "storage_unavailable", "Arrangement file storage is unavailable.");
      return null;
    }
    const departmentId = await deps.resolveDepartmentId(request, reply, manage, false, manage ? "events_manage" : undefined);
    if (!departmentId) return null;
    if (manage && (!fileStorageEnabled() || !canManageStoredFiles(request))) {
      replyError(reply, 403, "storage_access_denied", "File Storage management access is required.");
      return null;
    }
    return departmentId;
  }

  routes.post<{ Body: ReviewBody }>(reviewPath, { schema: { body: bodySchema }, bodyLimit: 4096 }, async (request, reply) => {
    const departmentId = await location(request, reply, true);
    if (!departmentId || !deps.validateMutation(request, reply)) return reply;
    const { songId, arrangementId, reviewHash: expected, fileIds } = request.body;
    if (Boolean(expected) !== Boolean(fileIds)) {
      return replyError(reply, 400, "invalid_review", "Review the source files and choose which files to save.");
    }
    const connection = await connectionFor(departmentId);
    if (!connection) return replyError(reply, 409, "connector_unavailable", "Enable a ChurchTools connection for this location.");
    const scope = { departmentId, userId: request.authenticatedUser!.id, instanceUrl: connection.instanceUrl, songId, arrangementId };
    const target = await findTarget(pool!, scope);
    if (!target) return replyError(reply, 404, "source_unavailable", "Import the linked song and arrangement into this location first.");
    const receipts = await readReceipts(pool!, scope, target);
    let result: ReturnType<typeof readSourceArrangementFiles>;
    try {
      const signal = AbortSignal.timeout(10_000);
      const [arrangement, files] = await Promise.all([
        boundedSourceMetadata(connection, `songs/${songId}/arrangements/${arrangementId}`, signal),
        boundedSourceMetadata(connection, `files/song_arrangement/${arrangementId}`, signal),
      ]);
      result = readSourceArrangementFiles(arrangement, files, connection.instanceUrl, arrangementId);
    } catch {
      return replyError(reply, 502, "source_unavailable", "ChurchTools could not return a complete arrangement file list. Check the connection and file permissions.");
    }
    const { files, unavailableCount } = result;
    const hash = reviewHash(scope, connection, target, files, unavailableCount);
    if (!expected || !fileIds) {
      const current = await connectionFor(departmentId);
      if (!current || current.instanceUrl !== connection.instanceUrl || current.encryptedToken !== connection.encryptedToken) return reviewChanged(reply);
      return {
        reviewHash: hash, target: { songTitle: target.songTitle, name: target.name },
        files: files.map(({ id, name, bytes }) => ({
          id, name, bytes, status: !receipts.has(id) ? "eligible" : receipts.get(id)?.saved ? "saved" : "previously_saved",
        })),
        unavailableCount,
      };
    }
    const chosen = fileIds.map(id => files.find(file => file.id === id));
    if (hash !== expected || chosen.some(file => !file)) return reviewChanged(reply);
    const pending: SourceArrangementFile[] = [];
    for (const file of chosen) {
      if (!file) continue;
      const receipt = receipts.get(file.id);
      if (receipt && receipt.source_fingerprint !== file.fingerprint) return reviewChanged(reply);
      if (!receipt) pending.push(file);
    }
    if (pending.reduce((total, file) => total + (file.bytes ?? 0), 0) > maxArrangementAttachmentBatch) {
      return replyError(reply, 413, "batch_too_large", "Choose up to 20 MiB of arrangement files at a time.");
    }
    if (importsInProgress >= 2) {
      return reply.header("Retry-After", "10").code(429).send({ code: "import_busy", error: "Arrangement file import is busy. Try again shortly." });
    }
    importsInProgress++;
    try {
      const loaded = new Map<string, Buffer>();
      let totalBytes = 0;
      try {
        const signal = AbortSignal.timeout(20_000);
        for (const file of pending) {
          const response = await connection.download(file.url, signal);
          const bytes = await readDownload(response, file.bytes);
          totalBytes += bytes.length;
          if (totalBytes > maxArrangementAttachmentBatch) {
            return replyError(reply, 413, "batch_too_large", "Choose up to 20 MiB of arrangement files at a time.");
          }
          if (!validArrangementAttachment(file.name, bytes)) {
            return replyError(reply, 422, "unsupported_file", "One selected file is damaged or does not match its specified format.");
          }
          loaded.set(file.id, bytes);
        }
      } catch {
        return replyError(reply, 502, "download_unavailable", "ChurchTools could not provide one of the selected arrangement files.");
      }
      const client = await pool!.connect();
      let committed = false;
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL lock_timeout = '5s'");
        if (!await deps.lockDepartmentForWrite(client, departmentId)) {
          return replyError(reply, 423, "location_read_only", "This location is read-only.");
        }
        if (!fileStorageEnabled()) return replyError(reply, 403, "storage_access_denied", "File Storage management access is required.");
        const active = await client.query(`SELECT 1 FROM churchtools_sync_settings
           WHERE department_id=$1 AND instance_url=$2 AND encrypted_login_token=$3 AND enabled FOR SHARE`,
        [departmentId, connection.instanceUrl, connection.encryptedToken]);
        if (!active.rowCount) return reviewChanged(reply);
        await lockArrangementAttachmentStorage(client, departmentId);
        if (!await lockWorshipSongForCategoryEdit(client, { departmentId, songId: target.song_id, userId: scope.userId })) return reviewChanged(reply);
        const current = await findTarget(client, scope, true);
        if (!current || reviewHash(scope, connection, current, files, unavailableCount) !== hash) return reviewChanged(reply);
        if (!await lockArrangementFileAdministrator(client, departmentId, scope.userId)) {
          return replyError(reply, 403, "storage_access_denied", "File Storage management access is required.");
        }
        const currentReceipts = await readReceipts(client, scope, current);
        const additions = chosen.flatMap(file => {
          if (!file) return [];
          const copy = loaded.get(file.id);
          return !currentReceipts.has(file.id) && copy ? [{ file, copy }] : [];
        });
        if (chosen.some(file => file && (currentReceipts.has(file.id)
          ? currentReceipts.get(file.id)?.source_fingerprint !== file.fingerprint
          : !loaded.has(file.id)))) return reviewChanged(reply);
        const { rows: [storage] } = await client.query<{ used: string }>(`SELECT COALESCE(sum(bytes),0)::text AS used
          FROM ${arrangementAttachmentTable} WHERE department_id=$1 AND file_data IS NOT NULL`, [departmentId]);
        if (Number(storage.used) + additions.reduce((size, { copy }) => size + copy.length, 0) > maxArrangementAttachmentStorage) {
          return replyError(reply, 413, "storage_limit", "This location has reached the 64 MiB arrangement file import limit.");
        }
        for (const { file, copy } of additions) {
          await client.query(`INSERT INTO ${arrangementAttachmentTable}
            (department_id,instance_url,source_song_id,source_arrangement_id,song_id,arrangement_id,id,source_file_id,source_fingerprint,name,bytes,file_data)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [...receiptValues(scope), current.song_id, current.id, randomUUID(), file.id, file.fingerprint, file.name, copy.length, copy]);
        }
        await client.query("COMMIT");
        committed = true;
        return { imported: additions.length, replayed: additions.length === 0 };
      } catch (error) {
        if (error && typeof error === "object" && "code" in error && (error.code === "55P03" || error.code === "23505")) return reviewChanged(reply);
        request.log.error({ err: error }, "Could not store reviewed ChurchTools arrangement files.");
        return replyError(reply, 500, "storage_unavailable", "The selected arrangement files could not be saved.");
      } finally {
        if (!committed) await client.query("ROLLBACK").catch(() => {});
        client.release();
      }
    } finally {
      importsInProgress--;
    }
  });

  routes.get<{ Params: { id: string } }>(savedPath, { schema: { params: targetParams } }, async (request, reply) => {
    const departmentId = await location(request, reply);
    if (!departmentId) return reply;
    const access = worshipSongCategoryAccessSql("song", "$1", "$3", "view");
    const values = [departmentId, request.params.id, request.authenticatedUser!.id];
    const { rows: [target] } = await pool!.query<{ canEdit: boolean }>(`
      SELECT ${worshipSongCategoryAccessSql("song", "$1", "$3", "edit")} AS "canEdit" ${visibleTarget} AND ${access}`, values);
    if (!target) return replyError(reply, 404, "source_unavailable", "Arrangement not found.");
    const { rows } = await pool!.query<SavedFile & { songbeamer_selected: boolean; propresenter7_selected: boolean; propresenter6_selected: boolean }>(
      `SELECT ${savedColumns},copy.songbeamer_selected,copy.propresenter7_selected,copy.propresenter6_selected
      ${fromSaved} AND ${access} ORDER BY lower(copy.name),copy.id`, values);
    const canManageFiles = target.canEdit && request.activeDepartmentRole === "site_admin" && fileStorageEnabled() && canManageStoredFiles(request);
    return {
      files: rows.map(({ songbeamer_selected: _songBeamer, propresenter7_selected: _proPresenter7, propresenter6_selected: _proPresenter6, ...file }) => file),
      canRemove: canManageFiles,
      canSelectSongBeamer: canManageFiles,
      songBeamerFileId: rows.find(file => file.songbeamer_selected)?.fileId ?? null,
      proPresenter7FileId: rows.find(file => file.propresenter7_selected)?.fileId ?? null,
      canSelectProPresenter7: canManageFiles,
      proPresenter6FileId: rows.find(file => file.propresenter6_selected)?.fileId ?? null,
      canSelectProPresenter6: canManageFiles,
    };
  });

  routes.get<{ Params: { id: string; fileId: string } }>(savedPath + "/:fileId/download", { schema: { params: fileParams } }, async (request, reply) => {
    const departmentId = await location(request, reply);
    if (!departmentId) return reply;
    const { rows: [file] } = await pool!.query<{ name: string; file_data: Buffer }>(`SELECT copy.name,copy.file_data
      ${fromSaved} AND ${worshipSongCategoryAccessSql("song", "$1", "$3", "view")} AND copy.id=$4`,
    [departmentId, request.params.id, request.authenticatedUser!.id, request.params.fileId]);
    if (!file) return replyError(reply, 404, "source_unavailable", "Saved arrangement file not found.");
    return sendChurchToolsAttachment(reply, file.name, file.file_data);
  });

  async function changeSavedFile(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply,
    change: { type: "select"; format: ArrangementProjectionFormat; fileId: string }
      | { type: "clear"; format: ArrangementProjectionFormat } | { type: "remove"; fileId: string },
  ) {
    const departmentId = await location(request, reply, true);
    if (!departmentId || !deps.validateMutation(request, reply)) return reply;
    const values = [departmentId, request.params.id, request.authenticatedUser!.id];
    const client = await pool!.connect();
    let committed = false;
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL lock_timeout = '5s'");
      if (!await deps.lockDepartmentForWrite(client, departmentId)) {
        return replyError(reply, 423, "location_read_only", "This location is read-only.");
      }
      // Same ordering as reviewed copies. A delete cannot race selection of its file.
      await lockArrangementAttachmentStorage(client, departmentId);
      const { rows: [candidate] } = await client.query<{ song_id: string }>(
        `SELECT song.id AS song_id ${visibleTarget} AND ${visibleSavedFilePolicy("edit")}`, values,
      );
      const permitted = candidate && await lockWorshipSongForCategoryEdit(client, {
        departmentId, songId: candidate.song_id, userId: request.authenticatedUser!.id,
      });
      const target = permitted && (await client.query(
        `SELECT 1 ${visibleTarget} AND song.id=$3 FOR SHARE OF a`, [departmentId, request.params.id, candidate.song_id],
      )).rowCount;
      if (!target) return replyError(reply, 404, "source_unavailable", "Arrangement not found.");
      if (!fileStorageEnabled() || !await lockArrangementFileAdministrator(client, departmentId, request.authenticatedUser!.id)) {
        return replyError(reply, 403, "storage_access_denied", "File Storage management access is required.");
      }
      if (change.type === "remove") {
        const { rowCount } = await client.query(`UPDATE ${arrangementAttachmentTable} SET file_data=NULL,songbeamer_selected=false,propresenter7_selected=false,propresenter6_selected=false
          WHERE id IN (SELECT copy.id ${fromSaved} AND ${visibleSavedFilePolicy("edit")} AND copy.id=$4)`, [...values, change.fileId]);
        if (!rowCount) return replyError(reply, 404, "source_unavailable", "Saved arrangement file not found.");
      } else {
        const projection = arrangementProjectionFormats[change.format];
        let file: (SavedFile & { file_data: Buffer }) | undefined;
        if (change.type === "select") {
          const read = await client.query<SavedFile & { file_data: Buffer }>(`SELECT ${savedColumns},copy.file_data ${fromSaved}
            AND ${visibleSavedFilePolicy("edit")} AND copy.id=$4 FOR UPDATE OF copy`, [...values, change.fileId]);
          file = read.rows[0];
          if (!file) return replyError(reply, 404, "source_unavailable", "Saved arrangement file not found.");
          if (!validArrangementProjectionAttachment(change.format, file.fileName, file.file_data)) {
            return replyError(reply, 422, "unsupported_file", "Choose a valid saved " + projection.label + " file.");
          }
        }
        await client.query(`UPDATE ${arrangementAttachmentTable} SET ${projection.column}=false
          WHERE department_id=$1 AND arrangement_id=$2 AND ${projection.column} AND id IS DISTINCT FROM $3::uuid`,
        [departmentId, request.params.id, file?.fileId ?? null]);
        if (file) {
          await client.query(`UPDATE ${arrangementAttachmentTable} SET ${projection.column}=true WHERE id=$1`, [file.fileId]);
          await client.query("COMMIT");
          committed = true;
          const { file_data: _bytes, ...metadata } = file;
          return { file: metadata };
        }
      }
      await client.query("COMMIT");
      committed = true;
      return reply.code(204).send();
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "55P03") {
        return replyError(reply, 409, "selection_busy", "The arrangement files are being changed. Try again.");
      }
      throw error;
    } finally {
      if (!committed) await client.query("ROLLBACK").catch(() => {});
      client.release();
    }
  }

  for (const format of Object.keys(arrangementProjectionFormats) as ArrangementProjectionFormat[]) {
    const projectionPath = savedPath + "/" + format;
    const projection = arrangementProjectionFormats[format];
    routes.get<{ Params: { id: string } }>(projectionPath, { schema: { params: targetParams } }, async (request, reply) => {
      const departmentId = await location(request, reply);
      if (!departmentId) return reply;
      const values = [departmentId, request.params.id, request.authenticatedUser!.id];
      const target = await pool!.query(`SELECT 1 ${visibleTarget} AND ${visibleSavedFilePolicy("view")}`, values);
      if (!target.rowCount) return replyError(reply, 404, "source_unavailable", "Arrangement not found.");
      const { rows: [file] } = await pool!.query<SavedFile>(`SELECT ${savedColumns} ${fromSaved}
        AND ${visibleSavedFilePolicy("view")} AND copy.${projection.column}`, values);
      return { file: file ?? null };
    });

    routes.get<{ Params: { id: string } }>(projectionPath + "/download", { schema: { params: targetParams } }, async (request, reply) => {
      const departmentId = await location(request, reply);
      if (!departmentId) return reply;
      const { rows: [file] } = await pool!.query<{ name: string; file_data: Buffer }>(`SELECT copy.name,copy.file_data
        ${fromSaved} AND ${visibleSavedFilePolicy("view")} AND copy.${projection.column}`,
      [departmentId, request.params.id, request.authenticatedUser!.id]);
      if (!file || !validArrangementProjectionAttachment(format, file.name, file.file_data)) {
        return replyError(reply, 404, "source_unavailable", "Selected " + projection.label + " file not found.");
      }
      return sendChurchToolsAttachment(reply, file.name, file.file_data);
    });

    routes.put<{ Params: { id: string }; Body: { fileId: string } }>(projectionPath, {
      schema: { params: targetParams, body: { type: "object", additionalProperties: false, required: ["fileId"], properties: { fileId: uuid } } },
    }, (request, reply) => changeSavedFile(request, reply, { type: "select", format, fileId: request.body.fileId }));

    routes.delete<{ Params: { id: string } }>(projectionPath, { schema: { params: targetParams } },
      (request, reply) => changeSavedFile(request, reply, { type: "clear", format }));
  }

  routes.delete<{ Params: { id: string; fileId: string } }>(savedPath + "/:fileId", { schema: { params: fileParams } },
    (request, reply) => changeSavedFile(request, reply, { type: "remove", fileId: request.params.fileId }));
}
