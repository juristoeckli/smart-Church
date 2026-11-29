import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { EventStaffMailScope } from "./event-staff-mail.js";

const maxEvents = 10;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const previewLifetimeMs = 10 * 60_000;
const previewKey = randomBytes(32);

export function normalizeStaffEmailScope(value: unknown): EventStaffMailScope | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const scope = value as Partial<EventStaffMailScope>;
  if (!Array.isArray(scope.eventIds) || !scope.eventIds.length || scope.eventIds.length > maxEvents
    || scope.eventIds.some(id => typeof id !== "string" || !uuid.test(id)) || typeof scope.includeAgendaLinks !== "boolean"
    || (scope.includeAttachmentLinks !== undefined && typeof scope.includeAttachmentLinks !== "boolean")
    || (scope.includeSongList !== undefined && typeof scope.includeSongList !== "boolean")
    || (scope.format !== undefined && scope.format !== "rich")) return null;
  const eventIds = [...new Set(scope.eventIds.map(id => id.toLowerCase()))];
  return eventIds.length === scope.eventIds.length ? {
    eventIds, includeAgendaLinks: scope.includeAgendaLinks,
    ...(scope.includeAttachmentLinks ? { includeAttachmentLinks: true } : {}),
    ...(scope.includeSongList ? { includeSongList: true } : {}),
    ...(scope.format ? { format: scope.format } : {}),
  } : null;
}

function signPreview(issued: string, nonce: string, fingerprint: string) {
  return createHmac("sha256", previewKey).update(JSON.stringify([issued, nonce, fingerprint])).digest();
}

export function createStaffPreviewToken(fingerprint: string, now = Date.now()) {
  const issued = String(now);
  const nonce = randomUUID();
  return [issued, nonce, signPreview(issued, nonce, fingerprint).toString("base64url")].join(".");
}

export function matchesStaffPreviewToken(token: string | undefined, fingerprint: string, now = Date.now()) {
  const parts = /^([0-9]{13})\.([0-9a-f-]{36})\.([0-9A-Za-z_-]{43})$/.exec(token ?? "");
  if (!parts) return false;
  const [, issued, nonce, signature] = parts;
  const age = now - Number(issued);
  const received = Buffer.from(signature, "base64url");
  return age >= 0 && age <= previewLifetimeMs && received.toString("base64url") === signature
    && timingSafeEqual(received, signPreview(issued, nonce, fingerprint));
}

export function staffPreviewReceipt(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
