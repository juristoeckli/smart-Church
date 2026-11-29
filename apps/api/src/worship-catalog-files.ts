import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { canManageStoredFileWikiAudience, storedFileWikiAudienceFor, wikiFileAudienceSchema } from "./stored-file-wiki-access.js";
import { storedFileUploadLimit } from "./modules/file-storage/upload.js";

type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply, manage: boolean) => Promise<string | null>;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
};
type Target = { song_id: string; arrangement_id: string | null };
type FileMetadata = { fileId: string; fileName: string; fileSize: number };
type Scope = { departmentId: string; wikiManager: boolean; userId: string; enforceWiki: boolean };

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

export function registerWorshipCatalogFileRoutes(app: FastifyInstance, deps: Dependencies) {
  const { pool } = deps;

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
      const audience = fileAudience(access, 5);
      const { rows: [result] } = await pool!.query<{ attached: FileMetadata[]; available: FileMetadata[] }>(
        `WITH target AS (${target.query}), eligible AS (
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
        [access.departmentId, request.params.id, includeAvailable, request.query.search?.trim() ?? "", ...audience.values]);
      if (!result) return reply.code(404).send({ error: "Active song or arrangement not found." });
      return includeAvailable ? result : { attached: result.attached };
    });

    app.get<{ Params: { id: string; fileId: string } }>(path + "/:fileId/download", { schema: { params: fileParams } }, async (request, reply) => {
      const access = await scope(request, reply, false);
      if (!access) return reply;
      const audience = fileAudience(access, 4);
      const { id, fileId } = request.params;
      const { rows: [file] } = await pool!.query<{ file_name: string; file_data: Buffer }>(
        `WITH target AS (${target.query}) SELECT stored.file_name,stored.file_data FROM target
        JOIN worship_catalog_files link ON ${attachedToTarget} AND link.file_id=$3
        JOIN stored_files stored ON stored.department_id=link.department_id AND stored.id=link.file_id
        WHERE ${availableFile} ${audience.sql}`,
        [access.departmentId, id, fileId, ...audience.values]);
      if (!file) return reply.code(404).send({ error: "File not found or unavailable." });
      const filename = encodeURIComponent(file.file_name).replace(/[!'()*]/g, character => "%" + character.charCodeAt(0).toString(16).toUpperCase());
      return reply.type("application/octet-stream").header("X-Content-Type-Options", "nosniff")
        .header("Content-Disposition", "attachment; filename*=UTF-8''" + filename).send(file.file_data);
    });

    async function changeAttachment(request: FastifyRequest<{ Params: { id: string; fileId: string } }>, reply: FastifyReply, attach: boolean) {
      if (!deps.validateMutation(request, reply)) return reply;
      const access = await scope(request, reply, true);
      if (!access) return reply;
      const { id, fileId } = request.params;
      const client = await pool!.connect();
      try {
        await client.query("BEGIN");
        if (!await deps.lockDepartmentForWrite(client, access.departmentId)) {
          await client.query("ROLLBACK");
          return reply.code(423).send({ error: "This location is read-only." });
        }
        const { rows: [item] } = await client.query<Target>(target.query + " " + target.lock, [access.departmentId, id]);
        if (!item) {
          await client.query("ROLLBACK");
          return reply.code(404).send({ error: "Active song or arrangement not found." });
        }
        const audience = fileAudience(access, 3);
        const file = await client.query(
          `SELECT id FROM stored_files stored WHERE stored.department_id=$1 AND stored.id=$2 AND ${availableFile} ${audience.sql} FOR SHARE OF stored`,
          [access.departmentId, fileId, ...audience.values]);
        if (!file.rowCount) {
          await client.query("ROLLBACK");
          return reply.code(404).send({ error: "File not found or unavailable." });
        }
        const values = [access.departmentId, item.song_id, item.arrangement_id, fileId];
        if (attach) await client.query("INSERT INTO worship_catalog_files(department_id,song_id,arrangement_id,file_id) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING", values);
        else await client.query("DELETE FROM worship_catalog_files WHERE department_id=$1 AND song_id=$2 AND arrangement_id IS NOT DISTINCT FROM $3::uuid AND file_id=$4", values);
        await client.query("COMMIT");
        return reply.code(204).send();
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally { client.release(); }
    }

    app.put<{ Params: { id: string; fileId: string } }>(path + "/:fileId", { schema: { params: fileParams } },
      (request, reply) => changeAttachment(request, reply, true));
    app.delete<{ Params: { id: string; fileId: string } }>(path + "/:fileId", { schema: { params: fileParams } },
      (request, reply) => changeAttachment(request, reply, false));
  }
}
