import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";

type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
};

type Body = { expectedSourceId: string | null; expectedLocked: boolean; locked: boolean };
type AgendaEvent = {
  locked: boolean;
  has_items: boolean;
  source_system: string | null;
  cancelled_at: Date | null;
  shared_agenda_source_id: string | null;
};

const uuid = { type: "string", format: "uuid" } as const;
const schema = {
  params: { type: "object", required: ["id"], properties: { id: uuid } },
  body: {
    type: "object",
    required: ["expectedSourceId", "expectedLocked", "locked"],
    additionalProperties: false,
    properties: {
      expectedSourceId: { anyOf: [uuid, { type: "null" }] },
      expectedLocked: { type: "boolean" },
      locked: { type: "boolean" },
    },
  },
} as const;

export function registerEventAgendaStatus(app: FastifyInstance, {
  pool, available, resolveScope, validateMutation, lockDepartmentForWrite,
}: Dependencies) {
  app.put<{ Params: { id: string }; Body: Body }>("/api/events/:id/agenda-status", { schema }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !available()) return reply.code(503).send({ error: "Agenda status is unavailable." });
    const departmentId = await resolveScope(request, reply);
    if (!departmentId || !validateMutation(request, reply)) return reply;
    const { expectedSourceId, expectedLocked, locked } = request.body;

    const targetId = request.params.id.toLowerCase();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (!await lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const { rows: [link] } = await client.query<{ shared_agenda_source_id: string | null }>(
        "SELECT shared_agenda_source_id FROM service_events WHERE department_id=$1 AND id=$2",
        [departmentId, targetId],
      );
      if (!link) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "Event not found." });
      }

      if (link.shared_agenda_source_id !== (expectedSourceId?.toLowerCase() ?? null)) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "The shared agenda changed. Reload the event and try again." });
      }

      const readLocked = async (id: string) => (await client.query<AgendaEvent>(
        `SELECT source_system,cancelled_at,shared_agenda_source_id,agenda_locked AS "locked",
           CASE WHEN jsonb_typeof(time_plan)='array' THEN jsonb_array_length(time_plan)>0 ELSE false END AS has_items
           FROM service_events WHERE department_id=$1 AND id=$2 FOR UPDATE`,
        [departmentId, id],
      )).rows[0];
      // Shared agenda writes lock the source before the linked event.
      const ownerId = link.shared_agenda_source_id ?? targetId;
      const owner = await readLocked(ownerId);
      const target = ownerId === targetId ? owner : await readLocked(targetId);
      if (!owner || !target || owner.shared_agenda_source_id !== null || target.shared_agenda_source_id !== link.shared_agenda_source_id) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "The shared agenda changed. Reload the event and try again." });
      }
      if (owner.source_system !== null || target.source_system !== null || owner.cancelled_at !== null || target.cancelled_at !== null) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "Agenda status can only be changed for active local events." });
      }
      if (locked && !owner.has_items) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "Add at least one run-sheet item before locking the agenda." });
      }
      if (owner.locked !== expectedLocked) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "The agenda status changed. Reload the event and try again." });
      }

      await client.query(
        "UPDATE service_events SET agenda_locked=$3 WHERE department_id=$1 AND id=$2",
        [departmentId, ownerId, locked],
      );
      await client.query("COMMIT");
      return { locked };
    } catch (error) {
      await client.query("ROLLBACK");
      if ((error as { code?: string }).code === "40P01") {
        return reply.code(409).send({ error: "The agenda changed concurrently. Try again." });
      }
      throw error;
    } finally {
      client.release();
    }
  });
}
