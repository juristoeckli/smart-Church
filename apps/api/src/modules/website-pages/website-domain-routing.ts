import type { FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { normalizeWebsiteDomainHost } from "./website-custom-domain-host.js";
import { readWebsiteDomainBinding } from "./website-custom-domain.js";
import { normalizeWebsiteRedirectPath } from "./redirect-path.js";

export type WebsiteDomainBinding = NonNullable<Awaited<ReturnType<typeof readWebsiteDomainBinding>>>;
export type WebsiteDomainSession = WebsiteDomainBinding & { origin: string };
type Db = Pick<PoolClient, "query">;
type Context = { pool: Pool | null; ready(): boolean };
const domainMarker = "x-smart-church-website-domain";
const siteBase = "/api/public/website-pages/";
const nativeBase = "/api/public/website-content/";
export const websiteCleanNativeBase = "/_content/";
export const websiteReservedPageBase = "/_page";
const idPattern = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const slug = "[a-z0-9]+(?:-[a-z0-9]+)*";
const nativeKind = "calendar-imported|calendar-manual|group-linked|group-manual|news-imported|news-manual";
const cleanNativePath = new RegExp("^" + websiteCleanNativeBase + "(?:" + slug + "|" + idPattern + "/(?:" + nativeKind + ")/" + idPattern + ")$");
const mediaPath = new RegExp("^/api/public/(?:website-pages-media|website-page-assets)/(" + idPattern + ")/" + idPattern + "/" + idPattern + "$", "i");
const brandingPath = new RegExp("^/api/public/website-branding-media/(" + idPattern + ")/" + idPattern + "$", "i");
const contactPath = new RegExp("^/api/public/website-contact-forms/(" + idPattern + ")/" + idPattern + "/" + idPattern + "$", "i");
const unlockPath = new RegExp("^/api/public/website-page-unlock/(" + idPattern + ")/" + idPattern + "$", "i");
const peoplePath = new RegExp("^/api/public/people-records/website-people/(sections/)?(" + idPattern + ")(?:/portraits/" + idPattern + ")?$", "i");
const calendarPath = new RegExp("^/api/public/church-calendar/website-calendar/(" + idPattern + ")(?:/images/" + idPattern + ")?$", "i");
const groupsPath = new RegExp("^/api/public/community/website-groups/(" + idPattern + ")(?:/groups/" + idPattern + "|/images/(?:linked|manual)/" + idPattern + ")?$", "i");
const newsPath = new RegExp("^/api/public/community-feed/website-news/(" + idPattern + ")(?:/articles/" + idPattern + "|/images/(?:imported|manual)/" + idPattern + ")?$", "i");
const personContact = new RegExp("^/api/public/website-contact/person/(section|directory)/(" + idPattern + ")/" + idPattern + "$", "i");
const groupContact = new RegExp("^/api/public/website-contact/group/(" + idPattern + ")$", "i");
const appPublicPath = new RegExp("^/(join-group|register|group|community-post)/(" + idPattern + ")/?$", "i");
const askPath = "/api/internal/website-domains/tls-ask";

declare module "fastify" {
  interface FastifyRequest { websiteDomain?: WebsiteDomainSession; }
}

export function isWebsiteDomainMarked(headers: { [key: string]: unknown }) {
  return Object.hasOwn(headers, domainMarker);
}

/** Original Host only. A forwarded hostname can never select a website. */
export function websiteDomainRequestHost(host: unknown, protocol: string) {
  if (typeof host !== "string" || host !== host.trim()) return null;
  const defaultPort = protocol === "https" ? ":443" : protocol === "http" ? ":80" : "";
  const bare = defaultPort && host.endsWith(defaultPort) ? host.slice(0, -defaultPort.length) : host;
  return normalizeWebsiteDomainHost(bare);
}

function configuredAppOrigin() {
  try {
    const url = new URL(process.env.SMART_CHURCH_WEB_ORIGIN ?? "");
    return (url.protocol === "http:" || url.protocol === "https:") && url.origin === url.href.replace(/\/$/, "") ? url.origin : null;
  } catch { return null; }
}

export function websiteDomainPagePath(path: string) {
  return path === "/api" || path.startsWith("/api/") || appPublicPath.test(path) ? websiteReservedPageBase + path : path;
}

export function websiteDomainPublicHref(href: string, siteId: string) {
  const standard = siteBase + siteId, native = nativeBase + siteId;
  if (href === standard) return "/";
  if (href.startsWith(standard + "/")) return websiteDomainPagePath(href.slice(standard.length));
  if (href.startsWith(native + "/")) return websiteCleanNativeBase + href.slice(native.length + 1);
  if (appPublicPath.test(href)) {
    const origin = configuredAppOrigin();
    return origin ? origin + href : href;
  }
  return href;
}

function safeCleanPagePath(path: string) {
  if (path.startsWith(websiteCleanNativeBase) || path === websiteCleanNativeBase.slice(0, -1))
    return cleanNativePath.test(path);
  if (path === websiteReservedPageBase || path.startsWith(websiteReservedPageBase + "/")) {
    const original = path.slice(websiteReservedPageBase.length);
    return websiteDomainPagePath(original) === path && normalizeWebsiteRedirectPath(original) !== null;
  }
  return path === "/" || normalizeWebsiteRedirectPath(path) !== null;
}

function targetScope(path: string, method: string) {
  const read = method === "GET" || method === "HEAD";
  const post = method === "POST";
  if (read) {
    const owned = mediaPath.exec(path) ?? brandingPath.exec(path);
    if (owned) return { siteId: owned[1]!.toLowerCase() };
    const person = peoplePath.exec(path);
    if (person) return { table: person[1] ? "people_website_sections" : "people_website_public_settings",
      column: person[1] ? "id" : "page_id", id: person[2]! };
    const calendar = calendarPath.exec(path);
    if (calendar) return { table: "church_calendar_website_settings", column: "page_id", id: calendar[1]! };
    const groups = groupsPath.exec(path);
    if (groups) return { table: "community_website_groups_settings", column: "page_id", id: groups[1]! };
    const news = newsPath.exec(path);
    if (news) return { table: "community_website_news_settings", column: "page_id", id: news[1]! };
  }
  if (post) {
    const scoped = contactPath.exec(path) ?? unlockPath.exec(path);
    if (scoped) return { siteId: scoped[1]!.toLowerCase() };
  }
  if (read || post) {
    const person = personContact.exec(path);
    if (person) {
      const section = person[1]!.toLowerCase() === "section";
      return { table: section ? "people_website_sections" : "people_website_public_settings",
        column: section ? "id" : "page_id", id: person[2]! };
    }
    const group = groupContact.exec(path);
    if (group) return { table: "church_groups", column: "id", id: group[1]! };
  }
  return null;
}

async function ownedByDepartment(db: Db, departmentId: string, target: { table: string; column: string; id: string }) {
  const { rows: [schema] } = await db.query<{ ready: boolean }>("SELECT to_regclass('public.' || $1) IS NOT NULL AS ready", [target.table]);
  if (!schema?.ready) return false;
  const { rowCount } = await db.query(`SELECT 1 FROM ${target.table} WHERE department_id=$1 AND ${target.column}=$2 LIMIT 1`,
    [departmentId, target.id]);
  return rowCount === 1;
}

async function resourceIsScoped(db: Db, binding: WebsiteDomainBinding, path: string, method: string) {
  const target = targetScope(path, method);
  if (!target) return false;
  if (target.siteId) return target.siteId === binding.siteId;
  return target.table && target.column && target.id
    ? ownedByDepartment(db, binding.departmentId, { table: target.table, column: target.column, id: target.id }) : false;
}

function remoteAddress(address: string | undefined) {
  return address?.toLowerCase().replace(/^::ffff:/, "") ?? "";
}

function trustedAskPeer(request: FastifyRequest, trustedProxyAddresses: readonly string[]) {
  const peer = remoteAddress(request.raw.socket.remoteAddress);
  const loopback = peer === "127.0.0.1" || peer === "::1";
  if (isWebsiteDomainMarked(request.headers) || Object.keys(request.headers).some(name =>
    name.startsWith("x-forwarded-") || name.startsWith("sec-fetch-")
    || ["forwarded", "x-real-ip", "via", "origin", "referer", "cookie", "authorization"].includes(name))) return false;
  const host = request.headers.host;
  const localHost = typeof host === "string" && /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/.test(host);
  if (loopback) return localHost || host === "api:3001";
  return host === "api:3001" && Boolean(peer && trustedProxyAddresses.some(value => remoteAddress(value) === peer));
}

export async function serveWebsiteDomainTlsAsk(request: FastifyRequest, reply: FastifyReply, context: Context, trustedProxyAddresses: readonly string[]) {
  const path = request.url.split("?", 1)[0];
  if (path !== askPath) return false;
  reply.header("Cache-Control", "no-store");
  if (request.method !== "GET" || !trustedAskPeer(request, trustedProxyAddresses) || !context.pool || !context.ready()) {
    reply.code(403).send();
    return true;
  }
  const fields = new URLSearchParams(request.url.split("?").slice(1).join("?"));
  const host = fields.size === 1 ? normalizeWebsiteDomainHost(fields.get("domain")) : null;
  try {
    if (host && await readWebsiteDomainBinding(context.pool, host)) {
      reply.code(200).send();
      return true;
    }
  } catch {
    // The TLS authorization endpoint must fail closed during database issues.
  }
  reply.code(403).send();
  return true;
}

export type WebsiteDomainDispatch = { kind: "legacy" | "resource" | "handled" } | { kind: "page"; path: string };

function unavailable(reply: FastifyReply): WebsiteDomainDispatch {
  reply.header("Cache-Control", "no-store").code(404).send();
  return { kind: "handled" };
}

export async function routeWebsiteDomainRequest(request: FastifyRequest, reply: FastifyReply, context: Context): Promise<WebsiteDomainDispatch> {
  const marked = isWebsiteDomainMarked(request.headers);
  const host = websiteDomainRequestHost(request.headers.host, request.protocol);
  let binding: WebsiteDomainBinding | null = null;
  try {
    if (host && context.pool && context.ready()) binding = await readWebsiteDomainBinding(context.pool, host);
  } catch { /* A proxy-marked request must fail closed. */ }
  if (!binding) return marked ? unavailable(reply) : { kind: "legacy" };
  const method = request.method;
  const read = method === "GET" || method === "HEAD";
  const production = process.env.NODE_ENV === "production";
  const protocol = production ? "https" : request.protocol === "https" ? "https" : "http";
  const origin = protocol + "://" + binding.primaryHostname;
  const pathname = request.url.split("?", 1)[0] ?? "";
  const search = request.url.slice(pathname.length);
  if (!pathname.startsWith("/") || pathname.startsWith("//") || /[\\\p{Cc}\s#]/u.test(request.url)) return unavailable(reply);
  let path = pathname;
  let canonicalPage = false;
  if (path === siteBase + binding.siteId || path.startsWith(siteBase + binding.siteId + "/")
    || path.startsWith(nativeBase + binding.siteId + "/")) {
    path = websiteDomainPublicHref(path, binding.siteId);
    canonicalPage = true;
  }
  const publicAppLink = read && appPublicPath.exec(path);
  if (publicAppLink && context.pool) {
    const [, kind, id] = publicAppLink;
    const scope = kind === "register" ? { table: "service_events", column: "registration_token", id: id! }
      : kind === "community-post" ? { table: "community_posts", column: "id", id: id! }
      : { table: "church_groups", column: kind === "join-group" ? "public_signup_token" : "id", id: id! };
    try {
      if (await ownedByDepartment(context.pool, binding.departmentId, scope)) {
        if (binding.hostname !== binding.primaryHostname || request.protocol !== protocol) {
          reply.header("Cache-Control", "no-store").redirect(origin + path + search, 308);
          return { kind: "handled" };
        }
        const mainOrigin = configuredAppOrigin();
        if (!mainOrigin) return unavailable(reply);
        reply.header("Cache-Control", "no-store").redirect(mainOrigin + path + search, 302);
        return { kind: "handled" };
      }
    } catch { return unavailable(reply); }
  }
  const page = read && path !== "/api" && !path.startsWith("/api/") && safeCleanPagePath(path);
  let resource = false;
  try {
    resource = Boolean(!page && context.pool && await resourceIsScoped(context.pool, binding, path, method));
  } catch { return unavailable(reply); }
  if (!page && !resource) return unavailable(reply);
  if (!read && (method !== "POST" || binding.hostname !== binding.primaryHostname || request.protocol !== protocol
    || request.headers.origin !== origin || request.headers["sec-fetch-site"] === "cross-site")) {
    reply.code(403).send();
    return { kind: "handled" };
  }
  if (read && (binding.hostname !== binding.primaryHostname || canonicalPage || request.protocol !== protocol)) {
    reply.header("Cache-Control", "no-store").redirect(origin + path + search, 308);
    return { kind: "handled" };
  }
  request.websiteDomain = { ...binding, origin };
  return page ? { kind: "page", path } : { kind: "resource" };
}

/** Recheck a custom host inside a public form's location write transaction. */
export async function websiteDomainStillScoped(client: Db, domain: WebsiteDomainSession | undefined, departmentId: string, siteId?: string) {
  if (!domain) return true;
  if (domain.departmentId !== departmentId || (siteId !== undefined && domain.siteId !== siteId)) return false;
  const current = await readWebsiteDomainBinding(client, domain.hostname);
  return current?.departmentId === departmentId && current.siteId === domain.siteId && current.primaryHostname === domain.hostname;
}
