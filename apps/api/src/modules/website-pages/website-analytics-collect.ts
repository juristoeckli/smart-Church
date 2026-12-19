import { createHmac, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import type { FastifyRequest } from "fastify";
import type { ModuleServerContext } from "../module-sdk.js";
import { normalizeWebsiteNativeContentTarget } from "@smart-church/contracts";
import { applyWebsiteAnalyticsDeltas, readWebsiteAnalyticsSettings, type WebsiteAnalyticsDelta, type WebsiteAnalyticsDimensions } from "./website-analytics-storage.js";

type Context = Pick<ModuleServerContext, "pool" | "activation" | "isDatabaseReady" | "lockDepartmentForWrite">;
type View = { departmentId: string; pageKey: string; title: string };
type VisitorPage = { bucket: string; title: string };
type Visit = { firstPage: string; bucket: string; startedAt: number; lastAt: number; views: number; dimensions: WebsiteAnalyticsDimensions; pages: Map<string, VisitorPage> };
type Visitor = { seenPages: Set<string>; visit: Visit };
type SiteCache = { day: string; revision: number; visitors: Map<string, Visitor>; referrers: Set<string> };
type Event = View & { identity: string; now: number; dimensions: WebsiteAnalyticsDimensions };

const secret = randomBytes(32);
const sites = new Map<string, SiteCache>();
const queues = new Map<string, Promise<void>>();
let pending = 0;
const maxPending = 128;
const maxSites = 16;
const maxVisitors = 1024;
const maxTrackedPages = 64;
const maxReferrers = 128;
const visitTimeout = 30 * 60 * 1000;
const bucketSize = 15 * 60 * 1000;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function resetWebsiteAnalyticsSessions(departmentId: string) {
  sites.delete(departmentId);
}

export function isWebsiteAnalyticsPageKey(value: unknown): value is string {
  if (value === "site") return true;
  if (typeof value !== "string" || value.length > 100) return false;
  if (value.startsWith("page:")) return uuid.test(value.slice(5));
  const match = /^(calendar-imported|calendar-manual|group-linked|group-manual|news-imported|news-manual):([0-9a-f-]{36})(?::(.+))?$/.exec(value);
  if (!match || !uuid.test(match[2]!)) return false;
  // Source identity is deliberately not part of the statistics key; content may move to a new source.
  const normalized = normalizeWebsiteNativeContentTarget({sourceId:match[2],kind:match[1],id:match[2],occurrence:match[3] ?? null});
  return normalized !== null && normalized.id === match[2] && normalized.occurrence === (match[3] ?? null);
}

export function isWebsiteAnalyticsReferrer(value: unknown): value is string {
  if (value === "direct" || value === "other") return true;
  if (typeof value !== "string" || value.length > 253 || isIP(value)) return false;
  const labels = value.split(".");
  return labels.length >= 2 && !/^(localhost|local|internal|test)$/.test(labels.at(-1)!)
    && /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(labels.at(-1)!)
    && labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
}

function header(request: FastifyRequest, name: string): string {
  const value = request.headers[name];
  return typeof value === "string" ? value : "";
}

function browserDimensions(ua: string): Pick<WebsiteAnalyticsDimensions, "browser" | "os" | "device"> {
  const browser = !ua ? "Unknown" : /Edg(?:e|A|iOS)?\//i.test(ua) ? "Edge" : /OPR\/|Opera/i.test(ua) ? "Opera"
    : /Firefox\/|FxiOS/i.test(ua) ? "Firefox" : /Chrome\/|CriOS/i.test(ua) ? "Chrome" : /Safari\//i.test(ua) ? "Safari" : "Other";
  const os = !ua ? "Unknown" : /Android/i.test(ua) ? "Android" : /iPad|iPhone|iPod/i.test(ua) ? "iOS"
    : /Windows/i.test(ua) ? "Windows" : /CrOS/i.test(ua) ? "ChromeOS" : /Macintosh|Mac OS X/i.test(ua) ? "macOS"
    : /Linux/i.test(ua) ? "Linux" : "Other";
  const device = !ua ? "unknown" : /iPad|Tablet|Android(?!.*Mobile)/i.test(ua) ? "tablet"
    : /Mobile|iPhone|iPod|Android/i.test(ua) ? "mobile" : "desktop";
  return { browser, os, device };
}

function referrerHost(request: FastifyRequest) {
  const referrer = header(request, "referer");
  if (!referrer) return "direct";
  try {
    const url = new URL(referrer);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return "other";
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    return host === request.hostname.toLowerCase() ? "direct" : isWebsiteAnalyticsReferrer(host) ? host : "other";
  } catch {
    return "other";
  }
}

function countryCode(request: FastifyRequest) {
  // Only honor a deployment-configured header. The reverse proxy must replace incoming values.
  const name = process.env.SMART_CHURCH_WEBSITE_COUNTRY_HEADER?.trim().toLowerCase();
  if (!name || !/^[a-z][a-z0-9-]{0,63}$/.test(name)) return "unknown";
  const code = header(request, name).trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? code : "unknown";
}

function eventFor(request: FastifyRequest, view: View): Event | null {
  if (request.method !== "GET" || view.pageKey === "site" || !isWebsiteAnalyticsPageKey(view.pageKey)) return null;
  if (header(request, "dnt") === "1" || header(request, "sec-gpc") === "1"
    || [header(request, "purpose"), header(request, "sec-purpose"), header(request, "x-purpose"), header(request, "x-moz")].some(value => /prefetch|prerender|preview/i.test(value))) return null;
  const ua = header(request, "user-agent").slice(0, 2048);
  if (/bot\b|crawler|spider|headlesschrome|facebookexternalhit|slackbot|telegrambot|whatsapp|preview|uptime|monitoring|curl\/|wget\//i.test(ua)) return null;
  const now = Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  const identity = createHmac("sha256", secret).update(JSON.stringify([view.departmentId, day, request.ip, ua])).digest("hex");
  const title = Array.from(view.title.replace(/[\p{Cc}\p{Cs}]/gu, " ").trim()).slice(0, 200).join("");
  return { ...view, title, identity, now, dimensions: { ...browserDimensions(ua), country: countryCode(request), referrer: referrerHost(request) } };
}

function bucketFor(now: number) {
  return new Date(Math.floor(now / bucketSize) * bucketSize).toISOString();
}

function cacheFor(departmentId: string, day: string, revision: number) {
  const current = sites.get(departmentId);
  const cache = current?.day === day && current.revision === revision
    ? current : { day, revision, visitors: new Map<string, Visitor>(), referrers: new Set<string>() };
  sites.delete(departmentId);
  if (sites.size >= maxSites) sites.delete(sites.keys().next().value!);
  sites.set(departmentId, cache);
  return cache;
}

function buildDeltas(event: Event, cache: SiteCache) {
  const prior = cache.visitors.get(event.identity);
  const isNewVisit = !prior || event.now - prior.visit.lastAt >= visitTimeout;
  const bucket = bucketFor(event.now);
  let dimensions = isNewVisit ? { ...event.dimensions } : prior!.visit.dimensions;
  if (isNewVisit && !["direct", "other"].includes(dimensions.referrer) && !cache.referrers.has(dimensions.referrer) && cache.referrers.size >= maxReferrers) {
    dimensions = { ...dimensions, referrer: "other" };
  }
  const visit: Visit = isNewVisit ? { firstPage: event.pageKey, bucket, startedAt: event.now, lastAt: event.now, views: 0, dimensions, pages: new Map() }
    : { ...prior!.visit, pages: new Map(prior!.visit.pages) };
  const seenPages = new Set(prior?.seenPages);
  const deltas = new Map<string, WebsiteAnalyticsDelta>();
  function row(key: string, title: string, at: string) {
    const id = key + "\n" + at;
    let delta = deltas.get(id);
    if (!delta) {
      delta = { bucket: at, page_key: key, page_title: title, ...dimensions, pageviews: 0, visits: 0, visitors: 0, bounces: 0, duration_seconds: 0 };
      deltas.set(id, delta);
    }
    return delta;
  }

  const site = row("site", "", bucket), page = row(event.pageKey, event.title, bucket);
  site.pageviews++;
  page.pageviews++;
  const elapsed = Math.max(0, Math.floor((event.now - visit.startedAt) / 1000));
  const step = Math.max(0, elapsed - Math.floor((visit.lastAt - visit.startedAt) / 1000));

  if (isNewVisit) {
    site.visits++;
    site.bounces++;
    if (!prior) site.visitors++;
  } else {
    const original = row("site", "", visit.bucket);
    original.duration_seconds += step;
    if (visit.views === 1) {
      original.bounces--;
      const first = visit.pages.get(visit.firstPage);
      if (first) row(visit.firstPage, first.title, first.bucket).bounces--;
    }
    for (const [key, data] of visit.pages) row(key, data.title, data.bucket).duration_seconds += step;
  }

  if (!visit.pages.has(event.pageKey) && visit.pages.size < maxTrackedPages) {
    visit.pages.set(event.pageKey, { title: event.title, bucket });
    page.visits++;
    if (isNewVisit) page.bounces++;
    else page.duration_seconds += elapsed;
    if (!seenPages.has(event.pageKey) && seenPages.size < maxTrackedPages) {
      page.visitors++;
      seenPages.add(event.pageKey);
    }
  }

  visit.views++;
  visit.lastAt = Math.max(visit.lastAt, event.now);
  return { visitor: { visit, seenPages }, deltas: [...deltas.values()] };
}

async function collect(context: Context, event: Event) {
  const pool = context.pool;
  if (!pool || !context.activation.isEnabled() || !context.isDatabaseReady()) return;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout='500ms'");
    await client.query("SET LOCAL statement_timeout='3s'");
    if (!await context.lockDepartmentForWrite(client, event.departmentId)) {
      await client.query("ROLLBACK");
      return;
    }
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('website-pages:' || $1::text,0))", [event.departmentId]);
    const { rowCount } = await client.query(`SELECT 1 FROM website_page_settings settings JOIN departments location ON location.id=settings.department_id
      WHERE settings.department_id=$1 AND settings.enabled AND 'website-pages'=ANY(location.enabled_modules)`, [event.departmentId]);
    const settings = await readWebsiteAnalyticsSettings(client, event.departmentId);
    if (!rowCount || !settings.enabled) {
      resetWebsiteAnalyticsSessions(event.departmentId);
      await client.query("ROLLBACK");
      return;
    }
    const cache = cacheFor(event.departmentId, new Date(event.now).toISOString().slice(0, 10), settings.revision);
    const { visitor, deltas } = buildDeltas(event, cache);
    await applyWebsiteAnalyticsDeltas(client, event.departmentId, deltas);
    await client.query("COMMIT");
    if (sites.get(event.departmentId) !== cache) return;
    cache.referrers.add(visitor.visit.dimensions.referrer);
    cache.visitors.delete(event.identity);
    if (cache.visitors.size >= maxVisitors) cache.visitors.delete(cache.visitors.keys().next().value!);
    cache.visitors.set(event.identity, visitor);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function recordWebsiteAnalyticsView(context: Context, request: FastifyRequest, view: View): Promise<void> {
  if (pending >= maxPending) return;
  const event = eventFor(request, view);
  if (!event) return;
  pending++;
  const previous = queues.get(view.departmentId) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(() => collect(context, event));
  queues.set(view.departmentId, next);
  try {
    await next;
  } finally {
    pending--;
    if (queues.get(view.departmentId) === next) queues.delete(view.departmentId);
  }
}
