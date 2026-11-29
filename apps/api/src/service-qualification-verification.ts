import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import type { ServiceQualificationVerification } from "@smart-church/contracts";

type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
};
type Input = { issuer?: string; reference: string };
type Params = { id: string; contactId: string };
type VerificationRow = {
  contact_id: string;
  verified_at: Date | string | null;
  verification_reviewer: string | null;
  verification_issuer: string | null;
  verification_reference: string | null;
};
const uuid = { type: "string", format: "uuid" } as const;
const qualificationPath = "/api/events/volunteer-qualifications/:id";
const verificationFields = "contact_id,verified_at,verification_reviewer,verification_issuer,verification_reference";

function verificationOf(row: VerificationRow): ServiceQualificationVerification | null {
  if (!row.verified_at || !row.verification_reviewer || !row.verification_reference) return null;
  return {
    verifiedAt: new Date(row.verified_at).toISOString(),
    reviewer: row.verification_reviewer,
    issuer: row.verification_issuer ?? "",
    reference: row.verification_reference,
  };
}

export async function findServiceVerificationConflict(client: PoolClient, departmentId: string, qualificationId: string, contactId: string | null = null) {
  const { rows } = await client.query<{ title: string }>(
    `SELECT event.title
       FROM service_events event JOIN departments department ON department.id=event.department_id
       LEFT JOIN pg_timezone_names zone ON zone.name=department.time_zone
       CROSS JOIN LATERAL jsonb_array_elements(event.positions) AS position
       LEFT JOIN contact_service_qualifications assignment
         ON assignment.department_id=event.department_id AND assignment.qualification_id=$2::uuid
        AND assignment.contact_id::text=lower(position->>'contactId')
      WHERE event.department_id=$1 AND event.source_system IS NULL AND position->'qualificationIds' ? $2::uuid::text
        AND event.event_date >= (now() AT TIME ZONE COALESCE(zone.name,'UTC'))::date
        AND NULLIF(position->>'contactId','') IS NOT NULL
        AND (($3::uuid IS NULL AND assignment.verified_at IS NULL) OR lower(position->>'contactId')=$3::uuid::text)
      ORDER BY event.event_date,event.start_time,event.id LIMIT 1`,
    [departmentId, qualificationId, contactId],
  );
  return rows[0]?.title;
}

export function registerServiceQualificationVerification(app: FastifyInstance, deps: Dependencies) {
  const { pool } = deps;
  async function scope(request: FastifyRequest, reply: FastifyReply) {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !deps.available()) { reply.code(503).send({ error: "Qualification verification is unavailable." }); return null; }
    return deps.resolveScope(request, reply);
  }

  app.get<{ Params: { id: string } }>(qualificationPath + "/verifications", {
    schema: { params: { type: "object", required: ["id"], properties: { id: uuid } } },
  }, async (request, reply) => {
    const departmentId = await scope(request, reply);
    if (!departmentId) return reply;
    const { rows } = await pool!.query<VerificationRow>(
      `SELECT ${verificationFields} FROM contact_service_qualifications WHERE department_id=$1 AND qualification_id=$2 AND verified_at IS NOT NULL`,
      [departmentId, request.params.id],
    );
    return { verifications: Object.fromEntries(rows.map(row => [row.contact_id, verificationOf(row)])) };
  });

  app.put<{ Params: Params; Body: { previousVerifiedAt: string | null; verification: Input | null } }>(
    qualificationPath + "/volunteers/:contactId/verification",
    { schema: {
      params: { type: "object", required: ["id", "contactId"], properties: { id: uuid, contactId: uuid } },
      body: { type: "object", additionalProperties: false, required: ["previousVerifiedAt", "verification"], properties: {
        previousVerifiedAt: { anyOf: [{ type: "string", format: "date-time" }, { type: "null" }] },
        verification: { anyOf: [
          { type: "null" },
          { type: "object", additionalProperties: false, required: ["reference"], properties: {
            issuer: { type: "string", maxLength: 120 }, reference: { type: "string", minLength: 1, maxLength: 240 },
          } },
        ] },
      } },
    } },
    async (request, reply) => {
      const departmentId = await scope(request, reply);
      if (!departmentId || !deps.validateMutation(request, reply)) return reply;
      const actor = request.authenticatedUser;
      if (!actor) return reply.code(401).send({ error: "Sign in to verify a qualification." });
      const input = request.body.verification;
      const reference = input?.reference.trim() ?? null;
      if (input && !reference) return reply.code(400).send({ error: "Enter the certificate or other evidence reference." });
      const previous = request.body.previousVerifiedAt;
      const expected = previous === null ? null : Date.parse(previous);
      if (expected !== null && !Number.isFinite(expected)) return reply.code(400).send({ error: "The previous verification timestamp is invalid." });
      const owner = [departmentId, request.params.id, request.params.contactId];
      const client = await pool!.connect();
      try {
        await client.query("BEGIN");
        if (!await deps.lockDepartmentForWrite(client, departmentId)) {
          await client.query("ROLLBACK");
          return reply.code(423).send({ error: "This location is read-only." });
        }
        const qualification = await client.query<{ requires_verification: boolean }>(
          "SELECT requires_verification FROM service_volunteer_qualifications WHERE department_id=$1 AND id=$2 AND active FOR UPDATE", owner.slice(0, 2),
        );
        if (!qualification.rowCount) {
          await client.query("ROLLBACK");
          return reply.code(404).send({ error: "The active qualification was not found." });
        }
        const current = (await client.query<VerificationRow>(
          `SELECT ${verificationFields} FROM contact_service_qualifications assignment
             JOIN contacts person ON person.department_id=assignment.department_id AND person.id=assignment.contact_id
            WHERE assignment.department_id=$1 AND assignment.qualification_id=$2 AND assignment.contact_id=$3
              AND person.status='member' AND person.archived_at IS NULL
            FOR UPDATE OF assignment FOR SHARE OF person`, owner,
        )).rows[0];
        if (!current) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "Save the volunteer's qualification before recording verification." }); }
        const currentDate = current.verified_at ? new Date(current.verified_at).getTime() : null;
        if (expected !== currentDate) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "Verification changed. Reload the credential before saving it again." });
        }
        if (!input && current.verified_at && qualification.rows[0].requires_verification) {
          const conflict = await findServiceVerificationConflict(client, departmentId, request.params.id, request.params.contactId);
          if (conflict) {
            await client.query("ROLLBACK");
            return reply.code(409).send({ error: `The assignment for “${conflict}” requires verification. Reassign the role before clearing this credential.` });
          }
        }
        const { rows: [updated] } = await client.query<VerificationRow>(
          `UPDATE contact_service_qualifications
              SET verified_at=CASE WHEN $4::text IS NULL THEN NULL ELSE GREATEST(clock_timestamp(),verified_at + interval '1 millisecond') END,
                  verification_reference=$4,verification_issuer=$5,verified_by=$6,verification_reviewer=$7
            WHERE department_id=$1 AND qualification_id=$2 AND contact_id=$3 RETURNING ${verificationFields}`,
          [...owner, reference, input?.issuer?.trim() || null, input ? actor.id : null, input ? actor.displayName.trim().slice(0, 160) || "Smart-Church user" : null],
        );
        await client.query("COMMIT");
        return { verification: verificationOf(updated) };
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally { client.release(); }
    },
  );
}
