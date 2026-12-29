import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { matchesSelectedDuty, type EventStaffMailScope, type PendingDuty } from "./event-staff-mail.js";

const maxEvents = 10;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export const previewLifetimeMs = 10 * 60_000;
const previewKey = randomBytes(32);

export type RecipientEvents = { contactId: string; eventIds: string[] };

export function selectStaffSample<T extends { contact_id?: string | null; actions: readonly unknown[];
  songSections?: readonly { songs: readonly unknown[] }[] }>(recipients: readonly T[], requested?: string): T | undefined {
  if (requested) return recipients.find(person => person.contact_id === requested.toLowerCase());
  let best: T | undefined;
  let mostSongs = -1;
  for (const person of recipients) {
    const count = person.songSections?.reduce((sum, section) => sum + section.songs.length, 0) ?? 0;
    if (!best || count > mostSongs || (count === mostSongs && person.actions.length > best.actions.length)) {
      best = person;
      mostSongs = count;
    }
  }
  return best;
}

export function staffRecipientEvents(eventIds: readonly string[], personIds: readonly string[],
  events: ReadonlyMap<string, { staffIds: ReadonlySet<string> }>, requested?: RecipientEvents[]) {
  if (events.size !== eventIds.length || (requested && requested.length !== personIds.length)) return null;
  const choices = new Map(requested?.map(row => [row.contactId.toLowerCase(), row.eventIds.map(id => id.toLowerCase())]));
  const result = new Map<string, string[]>();
  for (const person of personIds) {
    const selected = choices.get(person);
    const allowed = eventIds.filter(id => events.get(id)?.staffIds.has(person) && (!requested || selected?.includes(id)));
    if (!allowed.length || (requested && allowed.length !== selected?.length)) return null;
    result.set(person, allowed);
  }
  return result;
}

export function pendingDutiesCurrent(slots: readonly PendingDuty[] | undefined,
  recipients: ReadonlyMap<string, readonly string[]>,
  events: ReadonlyMap<string, { duties: readonly Parameters<typeof matchesSelectedDuty>[1][] }>) {
  if (!slots) return true;
  const covered = new Set<string>();
  for (const slot of slots) {
    if (!recipients.get(slot.contactId)?.includes(slot.eventId) ||
      !events.get(slot.eventId)?.duties.some(duty => matchesSelectedDuty(slot, duty))) return false;
    covered.add(slot.contactId + ":" + slot.eventId);
  }
  return [...recipients].every(([id, dates]) => dates.every(date => covered.has(id + ":" + date)));
}

export function normalizeStaffEmailScope(value: unknown): EventStaffMailScope | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const scope = value as Partial<EventStaffMailScope>;
  if (!Array.isArray(scope.eventIds) || !scope.eventIds.length || scope.eventIds.length > maxEvents
    || scope.eventIds.some(id => typeof id !== "string" || !uuid.test(id)) || typeof scope.includeAgendaLinks !== "boolean"
    || (scope.includeAttachmentLinks !== undefined && typeof scope.includeAttachmentLinks !== "boolean")
    || (scope.includeDutyLinks !== undefined && typeof scope.includeDutyLinks !== "boolean")
    || (scope.includeDuties !== undefined && typeof scope.includeDuties !== "boolean")
    || (scope.includeSongList !== undefined && typeof scope.includeSongList !== "boolean")
    || (scope.format !== undefined && scope.format !== "rich")) return null;
  const eventIds = [...new Set(scope.eventIds.map(id => id.toLowerCase()))];
  const slots = scope.pendingDuties;
  if (slots !== undefined && (!Array.isArray(slots) || !slots.length || slots.length > 400 ||
    slots.some(slot => !slot || typeof slot.eventId !== "string" || !eventIds.includes(slot.eventId) ||
      typeof slot.contactId !== "string" || !uuid.test(slot.contactId) || !Number.isInteger(slot.index) ||
      (slot.expectedCategory !== undefined && typeof slot.expectedCategory !== "string") ||
      (slot.expectedRoleId !== undefined && typeof slot.expectedRoleId !== "string") ||
      (slot.expectedResponse !== undefined && !["accepted", "pending"].includes(slot.expectedResponse)) ||
      slot.index < 0 || typeof slot.name !== "string" || !slot.name.trim()))) return null;
  return eventIds.length === scope.eventIds.length ? {
    ...(slots ? { pendingDuties: slots } : {}),
    eventIds, includeAgendaLinks: scope.includeAgendaLinks,
    ...(scope.includeAttachmentLinks ? { includeAttachmentLinks: true } : {}),
    ...(scope.includeDutyLinks ? { includeDutyLinks: true } : {}),
    ...(scope.includeDuties ? { includeDuties: true } : {}),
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
