import { createHmac, randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "./modules/module-sdk.js";
import { normalizeWebsiteContactEmail } from "./modules/website-pages/contact-forms.js";
import { parseWebsiteContactFormSubmission } from "./modules/website-pages/contact-submissions.js";
import { websiteDomainStillScoped } from "./modules/website-pages/website-domain-routing.js";

const base = "/api/public/website-contact";
const uuidPart = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
export const websitePrivateContactPath = new RegExp("^" + base + "/(?:person/(?:directory|section)/" + uuidPart + "/" + uuidPart + "|group/" + uuidPart + ")$", "i");
const uuid = new RegExp("^" + uuidPart + "$", "i");
const maxBodyBytes = 48 * 1024;
const rateSecret = randomBytes(32);
const callerLimit = 8;
const siteLimit = 120;
const concurrentRequests = 3;
const deliveryBatchSize = 2;

type PlacementKind = "directory" | "section";
export type WebsitePrivateContactTarget = {
  departmentId: string;
  recipientEmails: readonly string[];
  title: string;
  returnPath: string;
};
type Context = Pick<ModuleServerContext, "pool" | "isDatabaseReady" | "lockDepartmentForWrite" | "email"> & {
  resolvePerson: (client: PoolClient, placementKind: PlacementKind, placementId: string, cardId: string) => Promise<WebsitePrivateContactTarget | null>;
  resolveGroup: (client: PoolClient, groupId: string) => Promise<WebsitePrivateContactTarget | null>;
};
type Params = { placementKind?: string; placementId?: string; cardId?: string; groupId?: string };
type TargetResolver = (client: PoolClient) => Promise<WebsitePrivateContactTarget | null>;

const phrases = {
  en: { contact: "Contact", first: "First name", last: "Last name", email: "Your email", message: "Message", send: "Send message", back: "Back", receipt: "Your message was sent.", unavailable: "This contact form is unavailable.", check: "Check the contact form fields and try again.", retry: "Your message could not be sent. Try again later.", limited: "Too many messages. Try again later.", standby: "This location is currently read-only." },
  de: { contact: "Kontakt", first: "Vorname", last: "Nachname", email: "Ihre E-Mail-Adresse", message: "Nachricht", send: "Nachricht senden", back: "Zurück", receipt: "Ihre Nachricht wurde gesendet.", unavailable: "Dieses Kontaktformular ist nicht verfügbar.", check: "Prüfen Sie die Formularfelder und versuchen Sie es erneut.", retry: "Ihre Nachricht konnte nicht gesendet werden. Versuchen Sie es später erneut.", limited: "Zu viele Nachrichten. Versuchen Sie es später erneut.", standby: "Dieser Standort ist derzeit schreibgeschützt." },
  fr: { contact: "Contact", first: "Prénom", last: "Nom", email: "Votre adresse e-mail", message: "Message", send: "Envoyer le message", back: "Retour", receipt: "Votre message a été envoyé.", unavailable: "Ce formulaire de contact est indisponible.", check: "Vérifiez les champs du formulaire et réessayez.", retry: "Votre message n’a pas pu être envoyé. Réessayez plus tard.", limited: "Trop de messages. Réessayez plus tard.", standby: "Ce site est actuellement en lecture seule." },
  it: { contact: "Contatto", first: "Nome", last: "Cognome", email: "Il tuo indirizzo e-mail", message: "Messaggio", send: "Invia messaggio", back: "Indietro", receipt: "Il tuo messaggio è stato inviato.", unavailable: "Questo modulo di contatto non è disponibile.", check: "Controlla i campi del modulo e riprova.", retry: "Non è stato possibile inviare il messaggio. Riprova più tardi.", limited: "Troppi messaggi. Riprova più tardi.", standby: "Questa sede è attualmente in sola lettura." },
} as const;
type Language = keyof typeof phrases;
type Notice = "receipt" | "unavailable" | "check" | "retry" | "limited" | "standby";

function languagePreference(header: string | undefined): Language {
  const choices = header?.split(",").flatMap(raw => {
    const match = /^\s*([a-z]{2})(?:-[a-z0-9]+)*\s*(?:;\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?\s*$/i.exec(raw);
    if (!match) return [];
    const language = match[1]!.toLowerCase();
    const quality = Number(match[2] ?? 1);
    return quality > 0 && Object.hasOwn(phrases, language) ? [{ language: language as Language, quality }] : [];
  });
  return choices?.sort((left, right) => right.quality - left.quality)[0]?.language ?? "en";
}

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function safeReturnPath(value: string): string | null {
  if (!value.startsWith("/") || value.startsWith("//") || /[\\\p{Cc}]|%(?:0[0-9a-f]|1[0-9a-f]|7f|2f|5c)/iu.test(value)) return null;
  const origin = "https://website-contact.invalid";
  try { return new URL(value, origin).origin === origin ? value : null; } catch { return null; }
}

function recipientAddresses(target: WebsitePrivateContactTarget | null): string[] {
  return target ? [...new Set(target.recipientEmails.flatMap(value => {
    const email = normalizeWebsiteContactEmail(value);
    return email ? [email] : [];
  }))] : [];
}

function selectResolver(context: Context, params: Params): TargetResolver | null {
  if (params.groupId && uuid.test(params.groupId)) {
    const groupId = params.groupId.toLowerCase();
    return client => context.resolveGroup(client, groupId);
  }
  const placementKind = params.placementKind;
  if ((placementKind !== "directory" && placementKind !== "section") ||
      !params.placementId || !uuid.test(params.placementId) || !params.cardId || !uuid.test(params.cardId)) return null;
  const placementId = params.placementId.toLowerCase();
  const cardId = params.cardId.toLowerCase();
  return client => context.resolvePerson(client, placementKind, placementId, cardId);
}

function renderContactPage(language: Language, action: string, target: WebsitePrivateContactTarget | null, notice?: Notice) {
  const copy = phrases[language];
  const heading = escapeHtml(target ? copy.contact + " · " + target.title : copy.contact);
  const returnPath = target && safeReturnPath(target.returnPath);
  const form = target && (!notice || notice === "check" || notice === "retry" || notice === "limited") ? `
<form action="${escapeHtml(action)}" method="post">
  <div class="name"><label>${copy.first}<input name="firstName" autocomplete="given-name" maxlength="80" required></label><label>${copy.last}<input name="lastName" autocomplete="family-name" maxlength="80" required></label></div>
  <label>${copy.email}<input name="email" type="email" autocomplete="email" maxlength="254" required></label>
  <label>${copy.message}<textarea name="message" maxlength="4000" rows="7" required></textarea></label>
  <div hidden aria-hidden="true"><label>Website<input name="website" tabindex="-1" autocomplete="off" maxlength="254"></label></div>
  <button type="submit">${copy.send}</button>
</form>` : "";
  const noticeMarkup = notice ? `<p role="${notice === "receipt" ? "status" : "alert"}">${copy[notice]}</p>` : "";
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${heading}</title>
<style>
  :root{color-scheme:light dark;font-family:system-ui,sans-serif;background:Canvas;color:CanvasText;}
  *{box-sizing:border-box}body{margin:0}main{max-width:42rem;margin:3rem auto;padding:1.5rem}
  h1{font-size:1.5rem;overflow-wrap:anywhere}form{display:grid;gap:1rem}label{display:grid;gap:.35rem;min-width:0}
  .name{display:grid;gap:1rem;grid-template-columns:repeat(2,minmax(0,1fr))}
  input,textarea,button{font:inherit;border:1px solid GrayText;border-radius:.4rem;padding:.65rem;background:Field;color:FieldText}
  textarea{resize:vertical}button{background:Highlight;color:HighlightText;justify-self:start;cursor:pointer}
  :focus-visible{outline:2px solid Highlight;outline-offset:3px}a{display:inline-block;margin-top:1.2rem;color:LinkText}
  @media(max-width:28rem){.name{grid-template-columns:1fr}main{margin-top:1rem;padding:1rem}}
</style></head><body><main><h1>${heading}</h1>${noticeMarkup}${form}
${returnPath ? '<a href="' + escapeHtml(returnPath) + '">' + copy.back + '</a>' : ""}</main></body></html>`;
}

async function resolveTarget(client: PoolClient, resolver: TargetResolver) {
  const target = await resolver(client);
  return target && uuid.test(target.departmentId) && recipientAddresses(target).length ? target : null;
}

async function reserveSubmission(client: PoolClient, departmentId: string, action: string, ip: string) {
  const fingerprint = createHmac("sha256", rateSecret).update(action).update("\0").update(ip).digest("hex");
  const { rows: [clock] } = await client.query<{ seconds: number; windowStart: Date }>(`
    SELECT date_trunc('hour',statement_timestamp()) AS "windowStart",
      ceil(extract(epoch FROM (date_trunc('hour',statement_timestamp())+interval '1 hour'-statement_timestamp())))::integer AS seconds`);
  if (!clock) throw new Error("Could not establish a contact rate window.");
  await client.query("DELETE FROM website_private_contact_limits WHERE department_id=$1 AND window_start<$2::timestamptz-interval '24 hours'",
    [departmentId, clock.windowStart]);
  const rate = await client.query(`
    INSERT INTO website_private_contact_limits AS bucket (department_id,window_start,bucket,attempts)
    VALUES ($1,$2,'site',1),($1,$2,$3,1)
    ON CONFLICT (department_id,window_start,bucket) DO UPDATE SET attempts=bucket.attempts+1
    WHERE bucket.attempts<CASE WHEN EXCLUDED.bucket='site' THEN $4::integer ELSE $5::integer END`,
  [departmentId, clock.windowStart, fingerprint, siteLimit, callerLimit]);
  return { allowed: rate.rowCount === 2, retryAfter: Math.max(1, clock.seconds) };
}

function setPageHeaders(reply: FastifyReply) {
  reply.header("Cache-Control", "no-store").header("Referrer-Policy", "no-referrer")
    .header("X-Content-Type-Options", "nosniff").header("X-Frame-Options", "DENY")
    .header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
}

/** Public contact submissions are delivered to the currently authorized private recipient, without storing the message. */
export function registerWebsitePrivateContact(app: FastifyInstance, context: Context) {
  let activeRequests = 0;
  app.register(async routes => {
    routes.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "buffer", bodyLimit: maxBodyBytes },
      (_request, payload, done) => {
        try { done(null, new TextDecoder("utf-8", { fatal: true }).decode(payload as Buffer)); }
        catch { done(null, ""); }
      });

    async function handle(request: FastifyRequest<{ Params: Params; Body?: string }>, reply: FastifyReply) {
      setPageHeaders(reply);
      const language = languagePreference(request.headers["accept-language"]);
      const action = request.url.split("?", 1)[0]!.toLowerCase();
      const resolver = websitePrivateContactPath.test(action) ? selectResolver(context, request.params) : null;
      const page = (status: number, target: WebsitePrivateContactTarget | null, notice?: Notice) =>
        reply.code(status).type("text/html; charset=utf-8").send(renderContactPage(language, action, target, notice));
      if (!resolver || !context.pool || !context.isDatabaseReady()) return page(404, null, "unavailable");
      const post = request.method === "POST";
      if (post && request.headers["sec-fetch-site"] === "cross-site") return page(403, null, "unavailable");
      if (post && request.headers["content-type"]?.split(";", 1)[0]?.trim().toLowerCase() !== "application/x-www-form-urlencoded")
        return page(415, null, "check");
      if (post && activeRequests >= concurrentRequests) return reply.header("Retry-After", 15).code(503).type("text/html; charset=utf-8")
        .send(renderContactPage(language, action, null, "retry"));
      if (post) activeRequests++;
      const client = await context.pool.connect().catch(() => null);
      if (!client) {
        if (post) activeRequests--;
        return page(503, null, "retry");
      }
      let transaction = false;
      let accepted = 0;
      try {
        const target = await resolveTarget(client, resolver);
        if (!target || !await websiteDomainStillScoped(client, request.websiteDomain, target.departmentId)) return page(404, null, "unavailable");
        if (!post) {
          const sent = new URL(request.url, "http://localhost").searchParams.get("sent") === "1";
          return page(200, target, sent ? "receipt" : undefined);
        }
        const data = typeof request.body === "string" ? parseWebsiteContactFormSubmission(request.body) : null;
        if (!data) return page(400, target, "check");
        if (data.website) return reply.code(303).header("Location", action + "?sent=1").send();
        await client.query("BEGIN");
        transaction = true;
        if (!await context.lockDepartmentForWrite(client, target.departmentId)) return page(423, target, "standby");
        if (request.websiteDomain) {
          await client.query("SELECT pg_advisory_xact_lock(hashtextextended('website-pages:' || $1::text,0))", [target.departmentId]);
          if (!await websiteDomainStillScoped(client, request.websiteDomain, target.departmentId)) return page(404, null, "unavailable");
        }
        const eligible = await resolveTarget(client, resolver);
        if (!eligible || eligible.departmentId !== target.departmentId) return page(404, null, "unavailable");
        const rate = await reserveSubmission(client, eligible.departmentId, action, request.ip);
        if (!rate.allowed) return reply.header("Retry-After", rate.retryAfter).code(429).type("text/html; charset=utf-8")
          .send(renderContactPage(language, action, eligible, "limited"));
        await client.query("COMMIT");
        transaction = false;

        // Keep the location write fence during delivery, but count failed attempts in the preceding transaction.
        await client.query("BEGIN");
        transaction = true;
        if (!await context.lockDepartmentForWrite(client, eligible.departmentId)) return page(423, eligible, "standby");
        if (request.websiteDomain) {
          await client.query("SELECT pg_advisory_xact_lock(hashtextextended('website-pages:' || $1::text,0))", [eligible.departmentId]);
          if (!await websiteDomainStillScoped(client, request.websiteDomain, eligible.departmentId)) return page(404, null, "unavailable");
        }
        if (request.params.placementKind) {
          await client.query("SELECT pg_advisory_xact_lock(hashtextextended('website-people:' || $1::text,0))", [eligible.departmentId]);
        } else {
          await client.query("SELECT id FROM church_groups WHERE department_id=$1 AND id=$2 FOR SHARE", [eligible.departmentId, request.params.groupId]);
        }
        const currentTarget = await resolveTarget(client, resolver);
        if (!currentTarget || currentTarget.departmentId !== eligible.departmentId) return page(404, null, "unavailable");
        if (!await context.email.isConfigured(currentTarget.departmentId).catch(() => false)) return page(503, currentTarget, "retry");
        const recipients = recipientAddresses(currentTarget);
        const text = "Website contact message\n\nContact target: " + currentTarget.title + "\n\nFrom: " + data.firstName + " " + data.lastName + " <" + data.email + ">\n\n" + data.message;
        for (let start = 0; start < recipients.length; start += deliveryBatchSize) {
          const latest = await resolveTarget(client, resolver);
          if (!latest || latest.departmentId !== currentTarget.departmentId) break;
          const allowed = new Set(recipientAddresses(latest));
          const deliveries = await Promise.allSettled(recipients.slice(start, start + deliveryBatchSize).filter(address => allowed.has(address))
            .map(recipientEmail => context.email.send({ recipientEmail, subject: "Website contact message", text, replyTo: data.email }, currentTarget.departmentId)));
          accepted += deliveries.filter(result => result.status === "fulfilled").length;
        }
        await client.query("COMMIT");
        transaction = false;
        if (!accepted) return page(503, currentTarget, "retry");
        return reply.code(303).header("Location", action + "?sent=1").send();
      } catch {
        request.log.error("Could not process a private website contact request.");
        return accepted > 0 ? reply.code(303).header("Location", action + "?sent=1").send() : page(503, null, "retry");
      } finally {
        if (transaction) await client.query("ROLLBACK").catch(() => undefined);
        client.release();
        if (post) activeRequests--;
      }
    }

    for (const path of [base + "/person/:placementKind/:placementId/:cardId", base + "/group/:groupId"]) {
      routes.get<{ Params: Params }>(path, { config: { realtimeBroadcast: false } }, handle);
      routes.post<{ Params: Params; Body: string }>(path, { bodyLimit: maxBodyBytes, config: { realtimeBroadcast: false } }, handle);
    }
  });
}
