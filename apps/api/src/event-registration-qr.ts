import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import QRCode from "qrcode";

type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;
  publicOrigin: () => string | null;
};

export function registerEventRegistrationQr(app: FastifyInstance, { pool, available, resolveScope, publicOrigin }: Dependencies) {
  app.get<{ Params: { id: string } }>("/api/events/:id/registration-qr", { schema: {
    params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
  } }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !available()) return reply.code(503).send({ error: "The schedule database is unavailable." });
    const departmentId = await resolveScope(request, reply);
    if (!departmentId) return reply;
    const { rows: [event] } = await pool.query<{ registration_token: string }>(
      `SELECT registration_token FROM service_events
        WHERE department_id=$1 AND id=$2 AND source_system IS NULL AND cancelled_at IS NULL
          AND registration_enabled AND registration_token IS NOT NULL`,
      [departmentId, request.params.id],
    );
    if (!event) return reply.code(404).send({ error: "Public registration is unavailable for this event." });
    const origin = publicOrigin();
    if (!origin) return reply.code(503).send({ error: "Configure the public web address before creating a registration QR code." });
    const signupUrl = new URL(`/register/${event.registration_token}`, origin).href;
    const png = await QRCode.toBuffer(signupUrl, { type: "png", width: 512, margin: 4, errorCorrectionLevel: "M" });
    return reply.type("image/png").header("Content-Disposition", 'inline; filename="event-registration-qr.png"').send(png);
  });
}
