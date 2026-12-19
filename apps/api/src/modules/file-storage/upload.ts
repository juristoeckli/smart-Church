import { basename } from "node:path";
import type { FastifyInstance, FastifyRequest } from "fastify";

export const storedFileUploadLimit = 25 * 1024 * 1024;

export function registerStoredFileUploadParser(routes: FastifyInstance) {
  routes.addContentTypeParser("application/vnd.smart-church.resource", { parseAs: "buffer", bodyLimit: storedFileUploadLimit },
    (_request, body, done) => done(null, body));
}

export function canManageStoredFiles(request: FastifyRequest) {
  return request.activeDepartmentRole === "site_admin" || (request.activeDepartmentModulePermissions?.["file-storage"] ?? []).includes("manage");
}

export function storedFileUploadMetadata(query: { filename?: string; title?: string }, requestedType: string | string[] | undefined) {
  const fileName = basename(query.filename || "resource").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim().slice(0, 255) || "resource";
  const title = (query.title?.trim() || fileName).slice(0, 160);
  const contentType = typeof requestedType === "string" && /^[\w.+-]+\/[\w.+-]+$/.test(requestedType) ? requestedType.slice(0, 120) : "application/octet-stream";
  return { fileName, title, contentType };
}
