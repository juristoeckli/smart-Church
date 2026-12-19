import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";

type Database = Pick<Pool, "query">;
type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply, admin?: boolean) => Promise<string | null>;
  validMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
};
export type WorshipSongSource = { id: string; name: string; shortCode: string | null; sortOrder: number };
type SourceInput = { name: string; shortCode?: string | null; sortOrder?: number };
type SourceParams = { sourceId: string };
const sourcePath = "/api/worship/song-sources";
const sourceColumns = 'id,name,short_code AS "shortCode",sort_order AS "sortOrder"';
const uuidPattern = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const params = { type: "object", required: ["sourceId"], properties: { sourceId: { type: "string", format: "uuid" } } } as const;
const body = {
  type: "object", additionalProperties: false, required: ["name"],
  properties: {
    name: { type: "string", minLength: 1, maxLength: 100 },
    shortCode: { type: ["string", "null"], maxLength: 20 },
    sortOrder: { type: "integer", minimum: -2147483648, maximum: 2147483647 },
  },
} as const;

async function listWorshipSongSources(db: Database, departmentId: string) {
  const { rows } = await db.query<WorshipSongSource>(
    `SELECT ${sourceColumns} FROM worship_song_sources WHERE department_id=$1 ORDER BY sort_order,lower(name),id`, [departmentId],
  );
  return rows;
}

async function readWorshipSongSource(db: Database, departmentId: string, id: string) {
  const { rows: [source] } = await db.query<WorshipSongSource>(
    `SELECT ${sourceColumns} FROM worship_song_sources WHERE department_id=$1 AND id=$2`, [departmentId, id],
  );
  return source;
}

async function saveWorshipSongSource(db: Database, departmentId: string, input: SourceInput, id?: string) {
  const name = input.name.trim();
  if (!name) return { status: "invalid" } as const;
  const values = [departmentId, id ?? randomUUID(), name, input.shortCode?.trim() || null, input.sortOrder ?? 0];
  const { rows: [source] } = await db.query<WorshipSongSource>(
    id ? `UPDATE worship_song_sources SET name=$3,short_code=$4,sort_order=$5,updated_at=now()
           WHERE department_id=$1 AND id=$2 RETURNING ${sourceColumns}`
      : `INSERT INTO worship_song_sources(department_id,id,name,short_code,sort_order) VALUES($1,$2,$3,$4,$5)
           RETURNING ${sourceColumns}`,
    values,
  );
  return source ? { status: "saved", source } as const : { status: "missing" } as const;
}

async function deleteWorshipSongSource(client: PoolClient, departmentId: string, id: string) {
  const values = [departmentId, id];
  // A concurrent assignment takes a key-share lock before creating a reference.
  const source = await client.query("SELECT 1 FROM worship_song_sources WHERE department_id=$1 AND id=$2 FOR UPDATE", values);
  if (!source.rowCount) return "missing";
  const links = await client.query("SELECT 1 FROM worship_arrangement_source_links WHERE department_id=$1 AND source_id=$2 LIMIT 1", values);
  if (links.rowCount) return "in-use";
  await client.query("DELETE FROM worship_song_sources WHERE department_id=$1 AND id=$2", values);
  return "deleted";
}

/** Call in the authorized song write transaction. An omitted value preserves the existing association. */
export async function setWorshipArrangementManagedSource(client: PoolClient, {
  departmentId, songId, arrangementId, managedSourceId,
}: { departmentId: string; songId: string; arrangementId: string; managedSourceId?: string | null }) {
  if (managedSourceId === undefined) return "saved";
  if (managedSourceId !== null && !uuidPattern.test(managedSourceId)) return "unknown-source";
  const values = [departmentId, songId, arrangementId];
  const arrangement = await client.query(
    `SELECT 1 FROM worship_song_arrangements arrangement JOIN worship_songs song ON song.id=arrangement.song_id
      WHERE song.department_id=$1 AND song.id=$2 AND arrangement.id=$3 FOR KEY SHARE OF arrangement,song`, values,
  );
  if (!arrangement.rowCount) return "unknown-arrangement";
  if (managedSourceId === null) {
    await client.query("DELETE FROM worship_arrangement_source_links WHERE department_id=$1 AND song_id=$2 AND arrangement_id=$3", values);
    return "saved";
  }
  const source = await client.query("SELECT 1 FROM worship_song_sources WHERE department_id=$1 AND id=$2 FOR KEY SHARE", [departmentId, managedSourceId]);
  if (!source.rowCount) return "unknown-source";
  await client.query(
    `INSERT INTO worship_arrangement_source_links(department_id,song_id,arrangement_id,source_id) VALUES($1,$2,$3,$4)
      ON CONFLICT (department_id,song_id,arrangement_id) DO UPDATE SET source_id=excluded.source_id`,
    [...values, managedSourceId],
  );
  return "saved";
}

export function registerWorshipSongSourceRoutes(app: FastifyInstance, deps: Dependencies) {
  const { pool } = deps;
  const missing = { error: "Song source not found." };
  const browserAdmin = (request: FastifyRequest) => request.activeDepartmentRole === "site_admin"
    && Boolean(request.authenticatedUser && !request.authenticatedUser.isServiceUser && !request.headers.authorization);

  async function scope(request: FastifyRequest, reply: FastifyReply, admin = false) {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !deps.available()) {
      reply.code(503).send({ error: "The worship library is unavailable." });
      return null;
    }
    const departmentId = await deps.resolveScope(request, reply, admin);
    if (!departmentId) return null;
    if (admin && !browserAdmin(request)) {
      reply.code(403).send({ error: "A location administrator browser session is required." });
      return null;
    }
    return departmentId;
  }

  async function mutate<T>(request: FastifyRequest, reply: FastifyReply, action: (client: PoolClient, departmentId: string) => Promise<T>) {
    const departmentId = await scope(request, reply, true);
    if (!departmentId || !deps.validMutation(request, reply)) return null;
    const client = await pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await deps.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        reply.code(423).send({ error: "This location is read-only." });
        return null;
      }
      const administrator = await client.query(`
        SELECT 1 FROM department_memberships member
        JOIN app_users account ON account.id=member.user_id AND account.is_enabled AND NOT account.is_service_user
        WHERE member.department_id=$1 AND member.user_id=$2 AND member.role='site_admin' FOR SHARE OF member,account`,
      [departmentId, request.authenticatedUser!.id]);
      if (!administrator.rowCount) {
        await client.query("ROLLBACK");
        reply.code(403).send({ error: "A location administrator browser session is required." });
        return null;
      }
      const result = await action(client, departmentId);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  app.get(sourcePath, async (request, reply) => {
    const departmentId = await scope(request, reply);
    if (!departmentId) return reply;
    return { sources: await listWorshipSongSources(pool!, departmentId), canManage: browserAdmin(request) };
  });

  app.get<{ Params: SourceParams }>(sourcePath + "/:sourceId", { schema: { params } }, async (request, reply) => {
    const departmentId = await scope(request, reply);
    if (!departmentId) return reply;
    return await readWorshipSongSource(pool!, departmentId, request.params.sourceId) ?? reply.code(404).send(missing);
  });

  app.post<{ Body: SourceInput }>(sourcePath, { schema: { body } }, async (request, reply) => {
    const result = await mutate(request, reply, (db, departmentId) => saveWorshipSongSource(db, departmentId, request.body));
    if (!result) return reply;
    if (result.status !== "saved") return reply.code(400).send({ error: "Enter a name for this song source." });
    return reply.code(201).send(result.source);
  });

  app.put<{ Params: SourceParams; Body: SourceInput }>(sourcePath + "/:sourceId", { schema: { params, body } }, async (request, reply) => {
    const result = await mutate(request, reply, (db, departmentId) => saveWorshipSongSource(db, departmentId, request.body, request.params.sourceId));
    if (!result) return reply;
    if (result.status === "invalid") return reply.code(400).send({ error: "Enter a name for this song source." });
    if (result.status === "missing") return reply.code(404).send(missing);
    return result.source;
  });

  app.delete<{ Params: SourceParams }>(sourcePath + "/:sourceId", { schema: { params } }, async (request, reply) => {
    const result = await mutate(request, reply, (db, departmentId) => deleteWorshipSongSource(db, departmentId, request.params.sourceId));
    if (!result) return reply;
    if (result === "missing") return reply.code(404).send(missing);
    if (result === "in-use") return reply.code(409).send({ error: "Remove this source from all arrangements before deleting it." });
    return reply.code(204).send();
  });
}
