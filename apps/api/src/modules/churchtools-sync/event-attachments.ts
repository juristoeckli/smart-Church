import { isIP } from "node:net";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ModuleServerContext } from "../module-sdk.js";
import { registerChurchToolsAttachmentCopies, sendChurchToolsAttachment } from "./event-attachment-copies.js";

const path = "/api/modules/sync/churchtools/events/:eventId/attachments";
const sourceIdPattern = "^[1-9][0-9]{0,15}$";
const sourceIdRegex = new RegExp(sourceIdPattern);
const maxBytes = 10 * 1024 * 1024;
const eventId = { type: "string", format: "uuid" } as const;
type Target = { source_id: string; verified: boolean; title: string; date: string; time: string; time_zone: string };
type Attachment = { id: string; name: string; bytes: number | null; link?: string; download?: URL };

type Source = {
  instanceUrl: string;
  encryptedToken: string;
  read(path: string, signal: AbortSignal): Promise<Record<string, unknown>>;
  download(url: URL, signal: AbortSignal): Promise<Response>;
  matchesLegacyEvent(payload: Record<string, unknown>, target: Target): boolean;
};

const object = (value: unknown) => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;

function attachmentUrl(value: unknown) {
  if (typeof value !== "string" || value.length > 1500 || /[\s\\\u0000-\u001f\u007f]/u.test(value)) return null;
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || url.port || !url.hostname.includes(".")) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (isIP(host) || /\.(local|internal|localhost)$/.test(host)) return null;
  return url;
}

export function sourceDownload(value: unknown, instance: URL, fileId: string) {
  const url = attachmentUrl(value);
  if (!url || url.origin !== instance.origin || url.hash || url.pathname.replace(/\/+$/, "") !== instance.pathname.replace(/\/+$/, "")) return null;
  const query = url.searchParams;
  if ([...query.keys()].some(key => key !== "q" && key !== "id" && key !== "filename")
    || query.getAll("q").length !== 1 || query.get("q") !== "public/filedownload"
    || query.getAll("id").length !== 1 || query.get("id") !== fileId
    || query.getAll("filename").length > 1) return null;
  if (query.has("filename") && !/^[a-f0-9]{32,128}$/i.test(query.get("filename") ?? "")) return null;
  return url;
}

export function readChurchToolsEventAttachments(payload: Record<string, unknown>, instanceUrl: string, sourceId: string) {
  const instance = new URL(instanceUrl);
  if (!Array.isArray(payload.data) || payload.data.length > 100 || payload.meta != null) {
    throw new Error("ChurchTools did not return a complete event attachment list.");
  }
  const attachments: Attachment[] = [];
  const seen = new Set<string>();
  let unavailableCount = 0;
  for (const value of payload.data) {
    const file = object(value);
    const id = typeof file?.id === "number" && Number.isSafeInteger(file.id) ? String(file.id) : "";
    if (!file || !sourceIdRegex.test(id) || seen.has(id) || file.domainType !== "service" || file.domainId !== sourceId) {
      throw new Error("ChurchTools returned an attachment that does not match this event.");
    }
    seen.add(id);
    const name = typeof file.name === "string" ? file.name.replace(/[\/\\\u0000-\u001f\u007f]/g, "_").trim().slice(0, 160) : "";
    const bytes = typeof file.size === "number" && Number.isSafeInteger(file.size) && file.size > 0 ? file.size : null;
    if (name && file.showOnlyWhenEditable === false && file.securityLevelId === null) {
      if (file.type === "link") {
        const url = attachmentUrl(file.fileUrl);
        if (url) { attachments.push({ id, name, bytes: null, link: url.href }); continue; }
      } else if (file.type === "file" && (bytes === null || bytes <= maxBytes)) {
        const download = sourceDownload(file.fileUrl, instance, id);
        if (download) { attachments.push({ id, name, bytes, download }); continue; }
      }
    }
    unavailableCount++;
  }
  return { attachments, unavailableCount };
}

export async function readDownload(response: Response, expectedSize: number | null) {
  const pageResponse = /^(text\/html|application\/json)\b/i.test(response.headers.get("content-type") ?? "");
  const attached = /^attachment\b/i.test(response.headers.get("content-disposition") ?? "");
  if (!response.ok || !response.body || (pageResponse && (!attached || expectedSize === null))) {
    await response.body?.cancel();
    throw new Error("ChurchTools did not return the attachment data.");
  }
  if (Number(response.headers.get("content-length")) > maxBytes) {
    await response.body.cancel();
    throw new Error("The attachment is larger than 10 MB.");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new Error("The attachment is larger than 10 MB.");
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  if (!size || (expectedSize !== null && size !== expectedSize)) throw new Error("The ChurchTools attachment size changed. Refresh the list and try again.");
  return Buffer.concat(chunks, size);
}

export const activeChurchToolsAttachmentLinkSql = `EXISTS (
  SELECT 1 FROM churchtools_service_event_provenance proof
  JOIN churchtools_sync_settings settings ON settings.department_id=proof.department_id
    AND settings.instance_url=proof.instance_url AND settings.enabled
  WHERE proof.department_id=service_events.department_id AND proof.event_id=service_events.id
)`;

export function registerChurchToolsEventAttachments(routes: FastifyInstance, context: ModuleServerContext,
  openSource: (departmentId: string) => Promise<Source | null>,
) {
  async function location(request: FastifyRequest, reply: FastifyReply, manage = false) {
    reply.header("Cache-Control", "private, no-store").header("Referrer-Policy", "no-referrer");
    if (!context.pool || !context.isDatabaseReady()) {
      reply.code(503).send({ error: "ChurchTools attachments are unavailable." });
      return null;
    }
    if (!context.activation.isEnabled()) {
      reply.code(404).send({ error: "ChurchTools Sync is unavailable for this location." });
      return null;
    }
    return context.resolveDepartmentId(request, reply, manage);
  }

  async function load(request: FastifyRequest<{ Params: { eventId: string } }>, reply: FastifyReply) {
    const departmentId = await location(request, reply, true);
    if (!departmentId) return null;
    const source = await openSource(departmentId);
    if (!source) {
      reply.code(404).send({ error: "ChurchTools Sync is unavailable for this location." });
      return null;
    }
    const { rows: [target] } = await context.pool!.query<Target>(`
      SELECT CASE WHEN proof.event_id IS NOT NULL THEN proof.source_event_id ELSE event.source_id END AS source_id,
        proof.event_id IS NOT NULL AS verified,event.title,event.event_date::text AS date,to_char(event.start_time,'HH24:MI') AS time,department.time_zone
      FROM service_events event
      JOIN departments department ON department.id=event.department_id
      JOIN churchtools_sync_settings settings ON settings.department_id=event.department_id
        AND settings.instance_url=$3 AND settings.encrypted_login_token=$4 AND settings.enabled
      LEFT JOIN churchtools_service_event_provenance proof ON proof.department_id=event.department_id AND proof.event_id=event.id
      WHERE event.department_id=$1 AND event.id=$2 AND event.cancelled_at IS NULL
        AND (proof.instance_url=$3 OR (proof.event_id IS NULL AND event.source_system='churchtools'))`,
      [departmentId, request.params.eventId, source.instanceUrl, source.encryptedToken],
    );
    if (!target?.source_id || !sourceIdRegex.test(target.source_id)) {
      reply.code(404).send({ error: "This event has no current ChurchTools link." });
      return null;
    }
    const signal = AbortSignal.timeout(20_000);
    if (!target.verified) {
      const event = await source.read(`events/${target.source_id}`, signal);
      if (!source.matchesLegacyEvent(event, target)) {
        reply.code(409).send({ error: "The linked event changed in ChurchTools. Sync it again before opening attachments." });
        return null;
      }
    }
    const raw = await source.read(`files/service/${target.source_id}`, signal);
    return { source, target, departmentId, signal, ...readChurchToolsEventAttachments(raw, source.instanceUrl, target.source_id) };
  }

  routes.get<{ Params: { eventId: string } }>(path, { schema: { params: {
    type: "object", required: ["eventId"], properties: { eventId },
  } } }, async (request, reply) => {
    try {
      const result = await load(request, reply);
      if (!result) return reply;
      return { attachments: result.attachments.map(({ download: _download, ...file }) => file), unavailableCount: result.unavailableCount };
    } catch (error) {
      request.log.warn({ reason: error instanceof Error ? error.name : "UnknownError" }, "Could not read ChurchTools event attachments.");
      return reply.code(502).send({ error: "Could not read ChurchTools event attachments." });
    }
  });

  async function download(request: FastifyRequest<{ Params: { eventId: string; fileId: string } }>, reply: FastifyReply) {
    const result = await load(request, reply);
    if (!result) return null;
    const file = result.attachments.find(candidate => candidate.id === request.params.fileId);
    if (!file?.download) {
      reply.code(404).send({ error: "This ChurchTools attachment is unavailable." });
      return null;
    }
    const bytes = await readDownload(await result.source.download(file.download, result.signal), file.bytes);
    const { departmentId, source, target } = result;
    return { departmentId, instanceUrl: source.instanceUrl, encryptedToken: source.encryptedToken,
      sourceEventId: target.source_id, sourceFileId: file.id, title: target.title, date: target.date, time: target.time, name: file.name, bytes };
  }

  registerChurchToolsAttachmentCopies(routes, path, context, location, download);
  routes.get<{ Params: { eventId: string; fileId: string } }>(`${path}/:fileId/download`, { schema: { params: {
    type: "object", required: ["eventId", "fileId"], properties: {
      eventId, fileId: { type: "string", pattern: sourceIdPattern },
    },
  } } }, async (request, reply) => {
    try {
      const file = await download(request, reply);
      return file ? sendChurchToolsAttachment(reply, file.name, file.bytes) : reply;
    } catch (error) {
      request.log.warn({ reason: error instanceof Error ? error.name : "UnknownError" }, "Could not download ChurchTools event attachment.");
      return reply.code(502).send({ error: "Could not download the ChurchTools attachment. It may have changed or exceed 10 MB." });
    }
  });
}
