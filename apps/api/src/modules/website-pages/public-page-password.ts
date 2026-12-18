import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { normalizeWebsitePageId, type WebsitePageContent } from "./model.js";
import { readPublishedWebsitePageReference } from "./published-page-reference.js";
import { isValidWebsitePagePassword, readPublishedWebsitePagePassword, verifyWebsitePagePassword } from "./password-storage.js";
import { websiteDomainPublicHref, websiteDomainStillScoped } from "./website-domain-routing.js";

type Context = Pick<ModuleServerContext, "activation" | "isDatabaseReady" | "pool">;
type Db = Pick<PoolClient, "query">;
type Params = { siteId: string; pageId: string };
type Language = "en" | "de" | "fr" | "it";
type ChallengeReason = "locked" | "invalid" | "limited" | "busy";
const base = "/api/public/website-page-unlock/";
const publicBase = "/api/public/website-pages/";
export const websitePageUnlockPath = /^\/api\/public\/website-page-unlock\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const signingSecret = randomBytes(32);
const rateSecret = randomBytes(32);
const lifetime = 8 * 60 * 60;
const maximumBody = 4096;
const callerLimit = 12;
const siteLimit = 120;
const maximumConcurrent = 2;
let concurrent = 0;
const messages = {
  en: { heading: "Password-protected page", password: "Page password", unlock: "Open page", locked: "Enter the password for this page.", invalid: "The password is incorrect.", limited: "Too many attempts. Try again later.", busy: "Please try again shortly." },
  de: { heading: "Passwortgeschützte Seite", password: "Seitenpasswort", unlock: "Seite öffnen", locked: "Geben Sie das Passwort für diese Seite ein.", invalid: "Das Passwort ist falsch.", limited: "Zu viele Versuche. Versuchen Sie es später erneut.", busy: "Bitte versuchen Sie es in Kürze erneut." },
  fr: { heading: "Page protégée par mot de passe", password: "Mot de passe de la page", unlock: "Ouvrir la page", locked: "Saisissez le mot de passe de cette page.", invalid: "Le mot de passe est incorrect.", limited: "Trop de tentatives. Réessayez plus tard.", busy: "Veuillez réessayer dans quelques instants." },
  it: { heading: "Pagina protetta da password", password: "Password della pagina", unlock: "Apri pagina", locked: "Inserisci la password di questa pagina.", invalid: "La password è errata.", limited: "Troppi tentativi. Riprova più tardi.", busy: "Riprova tra poco." },
};
function visitorLanguage(header: string | undefined): Language {
  const choices = header?.split(",").flatMap(raw => {
    const match = /^\s*([a-z]{2})(?:-[a-z0-9]+)*\s*(?:;\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?\s*$/i.exec(raw);
    if (!match) return [];
    const language = match[1]!.toLowerCase();
    const quality = Number(match[2] ?? "1");
    return quality > 0 && Object.hasOwn(messages, language) ? [{ language: language as Language, quality }] : [];
  });
  return choices?.sort((a,b) => b.quality - a.quality)[0]?.language ?? "en";
}

function cookieName(siteId: string, pageId: string) {
  return "sc_page_" + siteId.replaceAll("-", "") + "_" + pageId.replaceAll("-", "");
}

function cookieToken(header: string | undefined, name: string) {
  const values = header?.split(";").map(part => part.trim()).filter(part => part.startsWith(name + "=")) ?? [];
  return values.length === 1 ? values[0]!.slice(name.length + 1) : null;
}

function grantSignature(siteId: string, pageId: string, hash: string, expires: number) {
  return createHmac("sha256", signingSecret).update(JSON.stringify([siteId, pageId, hash, expires])).digest();
}

function createGrant(siteId: string, pageId: string, hash: string, now: Date) {
  const expires = Math.floor(now.getTime() / 1000) + lifetime;
  return expires + "." + grantSignature(siteId, pageId, hash, expires).toString("base64url");
}

export async function isWebsitePageAccessGranted(
  db: Db, departmentId: string, siteId: string, pageId: string,
  content: WebsitePageContent, cookieHeader: string | undefined, now: Date,
): Promise<boolean> {
  if (!content.passwordProtected) return true;
  const token = cookieToken(cookieHeader, cookieName(siteId, pageId));
  const match = token && /^(\d{1,12})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!match) return false;
  const expires = Number(match[1]);
  const clock = Math.floor(now.getTime() / 1000);
  if (!Number.isSafeInteger(expires) || !Number.isFinite(clock) || expires <= clock || expires > clock + lifetime) return false;
  const hash = await readPublishedWebsitePagePassword(db, departmentId, pageId);
  if (!hash) return false;
  const signed = Buffer.from(match[2]!, "base64url");
  const expected = grantSignature(siteId, pageId, hash, expires);
  return signed.length === expected.length && timingSafeEqual(signed, expected);
}

function secureRequest(request: FastifyRequest) {
  if (request.protocol === "https") return true;
  try { return new URL(process.env.SMART_CHURCH_WEB_ORIGIN ?? "").protocol === "https:"; }
  catch { return false; }
}

export function sendWebsitePagePasswordChallenge(request: FastifyRequest, reply: FastifyReply,
  siteId: string, pageId: string, reason: ChallengeReason = "locked", status = 401) {
  const language = visitorLanguage(request.headers["accept-language"]);
  const copy = messages[language];
  reply.type("text/html; charset=utf-8").header("Cache-Control", "no-store").header("X-Content-Type-Options", "nosniff")
    .header("Referrer-Policy", "no-referrer").header("Vary", "Accept-Language")
    .header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
    .header("X-Robots-Tag", "noindex, nofollow");
  return reply.code(status).send("<!doctype html><html lang=\"" + language + "\"><head><meta charset=\"utf-8\">" +
    "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>" + copy.heading + "</title>" +
    "<style>body{margin:2rem;font:1rem/1.5 system-ui,sans-serif;color-scheme:light dark}main{max-width:28rem;margin:4rem auto}label{display:block}input,button{box-sizing:border-box;font:inherit;padding:.65rem;margin-top:.5rem}input{display:block;width:100%}button{margin-top:1rem}</style></head><body><main>" +
    "<h1>" + copy.heading + "</h1><p role=\"status\">" + copy[reason] + "</p><form method=\"post\" action=\"" + base + siteId + "/" + pageId + "\">" +
    "<label for=\"website-page-password\">" + copy.password + "</label><input id=\"website-page-password\" name=\"password\" type=\"password\" autocomplete=\"current-password\" maxlength=\"256\" required>" +
    "<button type=\"submit\">" + copy.unlock + "</button></form></main></body></html>");
}

function parsePassword(raw: string) {
  const match = /^password=([^&]*)$/.exec(raw);
  if (!match) return null;
  try {
    const password = decodeURIComponent(match[1]!.replaceAll("+", " "));
    return isValidWebsitePagePassword(password) ? password : null;
  } catch {
    return null;
  }
}

async function reserveAttempt(client: PoolClient, departmentId: string, siteId: string, pageId: string, ip: string) {
  const caller = createHmac("sha256", rateSecret).update(JSON.stringify([siteId, pageId, ip])).digest("hex");
  await client.query("DELETE FROM website_page_password_limits WHERE department_id=$1 AND window_start<date_trunc('hour',transaction_timestamp())", [departmentId]);
  for (const [bucket, limit] of [["site", siteLimit], ["caller:" + caller, callerLimit]] as const) {
    const result = await client.query(
      "INSERT INTO website_page_password_limits (department_id,window_start,bucket,attempts) VALUES($1,date_trunc('hour',transaction_timestamp()),$2,1)" +
      " ON CONFLICT(department_id,window_start,bucket) DO UPDATE SET attempts=website_page_password_limits.attempts+1" +
      " WHERE website_page_password_limits.attempts < $3 RETURNING attempts",
      [departmentId, bucket, limit]);
    if (result.rowCount !== 1) return false;
  }
  return true;
}

export function registerPublicWebsitePageUnlock(app: FastifyInstance, context: Context) {
  app.register(async routes => {
    routes.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "buffer", bodyLimit: maximumBody },
      (_request, payload, done) => {
        try { done(null, new TextDecoder("utf-8", { fatal: true }).decode(payload as Buffer)); }
        catch { done(null, ""); }
      });
    routes.post<{ Params: Params; Body: string }>(base + ":siteId/:pageId", { bodyLimit: maximumBody, config: { realtimeBroadcast: false } }, async (request, reply) => {
      reply.header("Cache-Control", "no-store").header("Referrer-Policy", "no-referrer").header("X-Content-Type-Options", "nosniff");
      const siteId = normalizeWebsitePageId(request.params.siteId), pageId = normalizeWebsitePageId(request.params.pageId);
      const { pool, activation, isDatabaseReady } = context;
      if (!pool || !activation.isEnabled() || !isDatabaseReady() || !siteId || !pageId) return reply.code(404).send();
      const challenge = (reason: ChallengeReason, status: number) => sendWebsitePagePasswordChallenge(request, reply, siteId, pageId, reason, status);
      if (request.headers["sec-fetch-site"] === "cross-site") return reply.code(403).send();
      if (request.headers["content-type"]?.split(";", 1)[0]?.trim().toLowerCase() !== "application/x-www-form-urlencoded") return reply.code(415).send();
      const password = typeof request.body === "string" ? parsePassword(request.body) : null;
      if (!password) return challenge("invalid", 400);
      if (concurrent >= maximumConcurrent) return challenge("busy", 503);
      concurrent++;
      try {
        const client = await pool.connect();
        let grant: { hash: string; path: string; clock: Date } | null = null;
        try {
          await client.query("BEGIN");
          const reference = await readPublishedWebsitePageReference(client, siteId, pageId);
          const hash = reference?.content.passwordProtected ? await readPublishedWebsitePagePassword(client, reference.departmentId, pageId) : null;
          if (!reference || !hash || !await websiteDomainStillScoped(client, request.websiteDomain, reference.departmentId, siteId)) {
            await client.query("ROLLBACK");
            return reply.code(404).send();
          }
          if (!await reserveAttempt(client, reference.departmentId, siteId, pageId, request.ip)) {
            await client.query("ROLLBACK");
            reply.header("Retry-After", String(3600 - Math.floor(reference.now.getTime() / 1000) % 3600));
            return challenge("limited", 429);
          }
          await client.query("COMMIT");
          grant = { hash, path: reference.path, clock: reference.now };
        } catch (error) {
          await client.query("ROLLBACK").catch(() => undefined);
          throw error;
        } finally { client.release(); }
        if (!grant || !await verifyWebsitePagePassword(password, grant.hash)) return challenge("invalid", 401);
        const token = createGrant(siteId, pageId, grant.hash, grant.clock);
        reply.header("Set-Cookie", cookieName(siteId, pageId) + "=" + token
          + "; HttpOnly; SameSite=Lax; Path=" + (request.websiteDomain ? "/" : "/api/public/") + "; Max-Age=" + lifetime + (secureRequest(request) ? "; Secure" : ""));
        const destination = publicBase + siteId + grant.path;
        return reply.redirect(request.websiteDomain ? websiteDomainPublicHref(destination, siteId) : destination, 303);
      } catch {
        request.log.error("Could not unlock public Website Page.");
        return challenge("busy", 503);
      } finally { concurrent--; }
    });
  });
}
