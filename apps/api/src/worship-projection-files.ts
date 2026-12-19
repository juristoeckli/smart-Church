import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { SaxesParser } from "saxes";
import { lockWorshipSongForCategoryEdit, worshipSongCategoryAccessSql, type WorshipSongCategoryPermission } from "./worship-song-category-access.js";
import { canManageStoredFileWikiAudience, storedFileWikiAudienceSql, wikiFileAudienceSchema } from "./stored-file-wiki-access.js";

type Scope = (request: FastifyRequest, reply: FastifyReply, manage: boolean) => Promise<string | null>;
type Deps = { pool: Pool | null; available: () => boolean; resolveScope: Scope;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean> };
const uuid = { type: "string", format: "uuid" } as const;
const formats = { songbeamer: ".sng", propresenter7: ".pro", propresenter6: ".pro6", opensong: null };
type Format = keyof typeof formats;
const params = { type: "object", required: ["id"], properties: { id: uuid } } as const;
const fileParams = { type: "object", required: ["id", "format"], properties: {
  id: uuid, format: { type: "string", enum: Object.keys(formats) },
} } as const;
const path = "/api/worship/arrangements/:id/projection-files";
const arrangement = (id = "$4") => `SELECT arrangement.id,song.id AS song_id FROM worship_song_arrangements arrangement
  JOIN worship_songs song ON song.id=arrangement.song_id AND song.department_id=$1
  WHERE arrangement.id=${id} AND arrangement.active AND song.active`;
const visibleArrangement = (permission: WorshipSongCategoryPermission) =>
  `${arrangement()} AND ${worshipSongCategoryAccessSql("song", "$1", "$3", permission)}`;
const maxBytes = 25 * 1024 * 1024;
// OpenSong uses the song filename without an extension. Check the XML header in
// listings, then validate the complete document before linking or downloading.
const openSongHeader = `(${["3c736f6e67", "3c0073006f006e006700", "003c0073006f006e0067"].map(
  prefix => `position(decode('${prefix}','hex') in substring(stored.file_data from 1 for 8192))>0`,
).join(" OR ")})`;

function validOpenSong(bytes: Uint8Array) {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le"
    : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
  let root: string | undefined;
  let valid = true;
  try {
    const parser = new SaxesParser();
    parser.on("opentag", node => { root ??= node.name; });
    parser.on("doctype", () => { valid = false; });
    parser.on("error", () => { valid = false; });
    parser.write(new TextDecoder(encoding, { fatal: true }).decode(bytes)).close();
    return valid && root === "song";
  } catch {
    return false;
  }
}

export function registerWorshipProjectionFileRoutes(app: FastifyInstance, deps: Deps) {
  const { pool } = deps;
  async function scope(request: FastifyRequest, reply: FastifyReply, manage: boolean) {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !deps.available() || await wikiFileAudienceSchema(pool) !== "complete") {
      reply.code(503).send({ error: "Projection file storage is unavailable." });
      return null;
    }
    return deps.resolveScope(request, reply, manage);
  }
  const bind = (request: FastifyRequest, departmentId: string, id: string) =>
    [departmentId, canManageStoredFileWikiAudience(request), request.authenticatedUser!.id, id];
  app.get<{ Params: { id: string }; Querystring: { search?: string; available?: string } }>(path, {
    schema: { params, querystring: { type: "object", additionalProperties: false, properties: {
      search: { type: "string", maxLength: 120 }, available: { type: "string", enum: ["yes"] },
    } } },
  }, async (request, reply) => {
    const listAvailable = request.query.available === "yes";
    const departmentId = await scope(request, reply, listAvailable);
    if (!departmentId) return reply;
    const values = bind(request, departmentId, request.params.id);
    const attached = await pool!.query(`WITH selected AS (${visibleArrangement(listAvailable ? "edit" : "view")})
      SELECT link.format,stored.id AS "fileId",stored.file_name AS "fileName",stored.file_size AS "fileSize"
      FROM selected JOIN worship_arrangement_projection_files link ON link.department_id=$1 AND link.arrangement_id=selected.id
      JOIN stored_files stored ON stored.department_id=link.department_id AND stored.id=link.file_id
      WHERE stored.deleted_at IS NULL AND stored.file_size BETWEEN 1 AND ${maxBytes} AND ${storedFileWikiAudienceSql}
        AND (CASE WHEN link.format='opensong' THEN ${openSongHeader} ELSE lower(stored.file_name) LIKE
          CASE link.format WHEN 'songbeamer' THEN '%.sng' WHEN 'propresenter7' THEN '%.pro' ELSE '%.pro6' END END)
      ORDER BY link.format`, values);
    if (!listAvailable) return { attached: attached.rows };
    const available = await pool!.query(`WITH selected AS (${visibleArrangement("edit")})
      SELECT stored.id AS "fileId",stored.file_name AS "fileName",stored.file_size AS "fileSize",
        CASE WHEN lower(stored.file_name) LIKE '%.sng' THEN 'songbeamer'
             WHEN lower(stored.file_name) LIKE '%.pro' THEN 'propresenter7'
             WHEN lower(stored.file_name) LIKE '%.pro6' THEN 'propresenter6' ELSE 'opensong' END AS format
      FROM selected CROSS JOIN stored_files stored
      WHERE stored.department_id=$1 AND stored.deleted_at IS NULL AND stored.file_size BETWEEN 1 AND ${maxBytes}
        AND (lower(stored.file_name) ~ '\\.(sng|pro|pro6)$' OR ${openSongHeader}) AND ${storedFileWikiAudienceSql}
        AND ($5='' OR strpos(lower(stored.title),lower($5))>0 OR strpos(lower(stored.file_name),lower($5))>0)
      ORDER BY stored.file_name,stored.id LIMIT 60`, [...values, request.query.search?.trim() ?? ""]);
    return { attached: attached.rows, available: available.rows };
  });
  app.get<{ Params: { id: string; format: Format } }>(path + "/:format/download", { schema: { params: fileParams } }, async (request, reply) => {
    const departmentId = await scope(request, reply, false);
    if (!departmentId) return reply;
    const suffix = formats[request.params.format];
    const { rows: [file] } = await pool!.query<{ file_name: string; file_data: Buffer }>(`WITH selected AS (${visibleArrangement("view")})
      SELECT stored.file_name,stored.file_data FROM selected
      JOIN worship_arrangement_projection_files link ON link.department_id=$1 AND link.arrangement_id=selected.id AND link.format=$5
      JOIN stored_files stored ON stored.department_id=link.department_id AND stored.id=link.file_id
      WHERE stored.deleted_at IS NULL AND stored.file_size BETWEEN 1 AND ${maxBytes}
        AND ${suffix ? "lower(stored.file_name) LIKE $6" : openSongHeader} AND ${storedFileWikiAudienceSql}`,
    [...bind(request, departmentId, request.params.id), request.params.format, ...(suffix ? ["%" + suffix] : [])]);
    if (!file || (!suffix && !validOpenSong(file.file_data))) return reply.code(404).send({ error: "Projection file not found." });
    const name = encodeURIComponent(file.file_name).replace(/[!'()*]/g, character => "%" + character.charCodeAt(0).toString(16).toUpperCase());
    return reply.type("application/octet-stream").header("X-Content-Type-Options", "nosniff")
      .header("Content-Disposition", `attachment; filename*=UTF-8''${name}`).send(file.file_data);
  });

  async function change(request: FastifyRequest<{ Params: { id: string; format: Format } }>, reply: FastifyReply, fileId?: string) {
    if (!deps.validateMutation(request, reply)) return reply;
    const departmentId = await scope(request, reply, true);
    if (!departmentId) return reply;
    const { id, format } = request.params;
    const db = await pool!.connect();
    try {
      await db.query("BEGIN");
      if (!await deps.lockDepartmentForWrite(db, departmentId)) {
        await db.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const { rows: [candidate] } = await db.query<{ song_id: string }>(arrangement("$2"), [departmentId, id]);
      const permitted = candidate && await lockWorshipSongForCategoryEdit(db, {
        departmentId, userId: request.authenticatedUser!.id, songId: candidate.song_id,
      });
      const target = permitted && await db.query(`${arrangement("$2")} AND song.id=$3 FOR SHARE OF arrangement,song`,
        [departmentId, id, candidate.song_id]);
      if (!target || !target.rowCount) {
        await db.query("ROLLBACK");
        return reply.code(404).send({ error: "Active song arrangement not found." });
      }
      if (fileId) {
        const suffix = formats[format];
        const { rows: [file] } = await db.query<{ id: string; file_data?: Buffer }>(
          `SELECT stored.id${suffix ? "" : ",stored.file_data"} FROM stored_files stored
            WHERE stored.department_id=$1 AND stored.id=$4 AND stored.deleted_at IS NULL AND stored.file_size BETWEEN 1 AND ${maxBytes}
             AND ${suffix ? "lower(stored.file_name) LIKE $5" : openSongHeader} AND ${storedFileWikiAudienceSql} FOR SHARE OF stored`,
          [...bind(request, departmentId, fileId), ...(suffix ? ["%" + suffix] : [])],
        );
        if (!file || (!suffix && (!file.file_data || !validOpenSong(file.file_data)))) {
          await db.query("ROLLBACK");
          return reply.code(404).send({ error: "Projection file not found for this format." });
        }
        await db.query(`INSERT INTO worship_arrangement_projection_files(department_id,arrangement_id,format,file_id) VALUES($1,$2,$3,$4)
          ON CONFLICT(department_id,arrangement_id,format) DO UPDATE SET file_id=EXCLUDED.file_id`, [departmentId, id, format, fileId]);
      } else {
        await db.query("DELETE FROM worship_arrangement_projection_files WHERE department_id=$1 AND arrangement_id=$2 AND format=$3", [departmentId, id, format]);
      }
      await db.query("COMMIT");
      return reply.code(204).send();
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally { db.release(); }
  }
  app.put<{ Params: { id: string; format: Format }; Body: { fileId: string } }>(path + "/:format", {
    schema: { params: fileParams, body: { type: "object", additionalProperties: false, required: ["fileId"], properties: { fileId: uuid } } },
  }, (request, reply) => change(request, reply, request.body.fileId));
  app.delete<{ Params: { id: string; format: Format } }>(path + "/:format", {
    schema: { params: fileParams },
  }, (request, reply) => change(request, reply));
}
