import type { FastifyReply } from "fastify";
import QRCode from "qrcode";
import { eventStaffMailOrigin } from "./modules/notifications/event-staff-mail.js";

const signupTargets = {
  event: { path: "/register/", filename: "event-registration-qr.png" },
  group: { path: "/join-group/", filename: "group-signup-qr.png" },
} as const;

export async function sendPublicSignupQr(reply: FastifyReply, kind: keyof typeof signupTargets, token: string,
  origin = eventStaffMailOrigin(process.env.SMART_CHURCH_WEB_ORIGIN)) {
  if (!origin) return reply.code(503).send({ error: "Configure the public web address before creating a registration QR code." });
  const { path, filename } = signupTargets[kind];
  const signupUrl = new URL(path + token, origin).href;
  const png = await QRCode.toBuffer(signupUrl, { type: "png", width: 512, margin: 4, errorCorrectionLevel: "M" });
  return reply.type("image/png").header("Content-Disposition", `inline; filename="${filename}"`).send(png);
}
