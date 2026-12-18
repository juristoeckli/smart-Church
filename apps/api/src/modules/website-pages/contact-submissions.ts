import { createHmac, randomBytes, randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { isWebsiteContactFormBlockOpen } from "./contact-form-block.js";
import { isWebsiteContactFormAccepting, normalizeWebsiteContactEmail, readWebsiteContactForm } from "./contact-forms.js";
import { normalizeWebsitePageId, visibleWebsitePageBlocks, websitePageLine } from "./model.js";
import { flattenWebsitePageBlocks } from "./page-containers.js";
import { readEnabledWebsiteDepartment, readPublishedWebsitePageReference } from "./published-page-reference.js";
import { readWebsiteSidebarBlocks } from "./sidebar-library.js";
import { isWebsitePageAccessGranted } from "./public-page-password.js";
import { readPublishedNativeContentReference } from "./native-content-source.js";
import { websiteNativeContentHref, websiteNativeMediaTarget } from "./native-content-path.js";
import { websiteDomainPublicHref, websiteDomainStillScoped } from "./website-domain-routing.js";

const base = "/api/public/website-contact-forms";
const publicPages = "/api/public/website-pages/";
const maxBodyBytes = 48 * 1024;
const rateSecret = randomBytes(32);
const callerLimit = 8;
const formLimit = 120;
const receiptAnchor = "#website-contact-sent";
type Params = { siteId: string; pageId: string; formId: string };
type Submission = { firstName: string; lastName: string; email: string; message: string; website: string };
type Context = Pick<ModuleServerContext, "activation" | "isDatabaseReady" | "lockDepartmentForWrite" | "pool">;

export const websiteContactFormSubmissionPath = /^\/api\/public\/website-contact-forms(?:\/[0-9a-f-]{36}){3}$/i;

export function websiteContactFormAction(siteId: string, pageId: string, formId: string) {
  return base + "/" + siteId + "/" + pageId + "/" + formId;
}

function formName(value: string | undefined) {
  return typeof value === "string" && !/[\p{Cs}\p{Cc}]/u.test(value) ? websitePageLine(value, 80, true) : null;
}

export function parseWebsiteContactFormSubmission(raw: string): Submission | null {
  try {
    const pairs = raw.split("&").map(pair => {
      const equals = pair.indexOf("=");
      if (equals < 1) throw new Error("Malformed form data.");
      return [pair.slice(0, equals), pair.slice(equals + 1)].map(value => decodeURIComponent(value.replaceAll("+", " ")));
    });
    const input = new Map(pairs.map(([key, value]) => [key!, value!] as const));
    const names = ["firstName", "lastName", "email", "message", "website"];
    if (input.size !== pairs.length || input.size !== names.length || names.some(key => !input.has(key))) return null;
    const firstName = formName(input.get("firstName"));
    const lastName = formName(input.get("lastName"));
    const email = normalizeWebsiteContactEmail(input.get("email"));
    const message = input.get("message")!.replace(/\r\n?/g, "\n").trim();
    const website = input.get("website")!.trim();
    if (!firstName || !lastName || !email || !message || message.length > 4000 || /[^\P{Cc}\t\n]|\p{Cs}/u.test(message)
      || website.length > 254) return null;
    return { firstName, lastName, email, message, website };
  } catch {
    return null;
  }
}

async function publishedForm(client: PoolClient, departmentId: string, siteId: string, pageId: string, formId: string, cookieHeader?: string, query: Record<string, unknown> = {}) {
  const native = ["sourceId", "kind", "occurrence"].some(key => Object.hasOwn(query, key));
  const target = native ? websiteNativeMediaTarget(pageId, query) : null;
  if (native && !target) return null;
  const page = target ? await readPublishedNativeContentReference(client, siteId, target, "en", "statement") : await readPublishedWebsitePageReference(client, siteId, pageId, "statement");
  if (!page || page.departmentId !== departmentId || (!target && !await isWebsitePageAccessGranted(client, departmentId, siteId, pageId, page.content, cookieHeader, page.now))) return null;
  const blocks = [...visibleWebsitePageBlocks(page.content.blocks, page.now), ...await readWebsiteSidebarBlocks(client, departmentId, page.content, page.now)];
  return flattenWebsitePageBlocks(blocks).some(block => block.type === "contact-form"
    && block.formId === formId && isWebsiteContactFormBlockOpen(block, page.now)) ? { now: page.now, destination: target ? websiteNativeContentHref(siteId, target.sourceId, target.kind, target.id, target.occurrence, "slug" in page ? page.slug : null) : publicPages + siteId + ("path" in page ? page.path : "") } : null;
}

async function reserveContactFormSubmission(client: PoolClient, dept: string, form: string, ip: string, now: Date) {
  const fingerprint = createHmac("sha256", rateSecret).update(ip).digest("hex");
  const start = new Date(Math.floor(now.getTime() / 3_600_000) * 3_600_000);
  const { rowCount } = await client.query(`
    INSERT INTO website_contact_form_rate_buckets AS bucket (department_id,form_id,bucket,window_start,attempts)
    VALUES ($1,$2,'site',$3,1),($1,$2,$4,$3,1)
    ON CONFLICT (department_id,form_id,bucket,window_start) DO UPDATE SET attempts=bucket.attempts+1
    WHERE bucket.attempts<CASE WHEN EXCLUDED.bucket='site' THEN $5::integer ELSE $6::integer END`,
  [dept, form, start, fingerprint, formLimit, callerLimit]);
  return rowCount === 2;
}

export function registerPublicWebsiteContactSubmissions(app: FastifyInstance, context: Context) {
  app.register(async routes => {
    routes.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "buffer", bodyLimit: maxBodyBytes },
      (_request, payload, done) => {
        try { done(null, new TextDecoder("utf-8", { fatal: true }).decode(payload as Buffer)); }
        catch { done(null, ""); }
      });
    routes.post<{ Params: Params; Body: string; Querystring: Record<string, unknown> }>(base + "/:siteId/:pageId/:formId", {
      bodyLimit: maxBodyBytes, config: { realtimeBroadcast: false },
    }, async (request, reply) => {
      reply.header("Cache-Control", "no-store").header("Referrer-Policy", "no-referrer")
        .header("X-Content-Type-Options", "nosniff");
      const { pool, activation, isDatabaseReady, lockDepartmentForWrite } = context;
      const siteId = normalizeWebsitePageId(request.params.siteId);
      const pageId = normalizeWebsitePageId(request.params.pageId);
      const formId = normalizeWebsitePageId(request.params.formId);
      if (!pool || !isDatabaseReady() || !activation.isEnabled() || !siteId || !pageId || !formId) return reply.code(404).send();
      if (request.headers["sec-fetch-site"] === "cross-site") return reply.code(403).send();
      const mime = request.headers["content-type"]?.split(";", 1)[0]?.trim().toLowerCase();
      if (mime !== "application/x-www-form-urlencoded") return reply.code(415).send();
      const data = typeof request.body === "string" ? parseWebsiteContactFormSubmission(request.body) : null;
      if (!data) return reply.code(400).type("text/plain; charset=utf-8").send("Check the contact form fields and try again.");

      const client = await pool.connect().catch(() => null);
      if (!client) return reply.code(503).send();
      try {
        await client.query("BEGIN");
        const department = await readEnabledWebsiteDepartment(client, siteId);
        if (!department || !await lockDepartmentForWrite(client, department)) {
          await client.query("ROLLBACK");
          return reply.code(department ? 423 : 404).send();
        }
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended('website-pages:' || $1::text,0))", [department]);
        if (!await websiteDomainStillScoped(client, request.websiteDomain, department, siteId)) {
          await client.query("ROLLBACK");
          return reply.code(404).send();
        }
        const visible = await publishedForm(client, department, siteId, pageId, formId, request.headers.cookie, request.query);
        const form = visible ? await readWebsiteContactForm(client, department, formId) : null;
        if (!visible || !form || !isWebsiteContactFormAccepting(form)) {
          await client.query("ROLLBACK");
          return reply.code(404).send();
        }
        const destination = (request.websiteDomain ? websiteDomainPublicHref(visible.destination, siteId) : visible.destination) + receiptAnchor;
        if (!data.website) {
          if (!await reserveContactFormSubmission(client, department, formId, request.ip, visible.now)) {
            await client.query("ROLLBACK");
            const seconds = 3600 - Math.floor(visible.now.getTime() / 1000) % 3600;
            return reply.header("Retry-After", seconds).code(429).type("text/plain; charset=utf-8")
              .send("Too many messages. Try again later.");
          }
          const id = randomUUID();
          await client.query(`
            INSERT INTO website_contact_submissions (department_id,id,form_id,page_id,first_name,last_name,email,message,keep_inbox,created_at,expires_at)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::timestamptz,$10::timestamptz+make_interval(days=>$11::int))`,
          [department, id, formId, pageId, data.firstName, data.lastName, data.email, data.message, form.storeInbox,
            visible.now, form.storeInbox ? form.retentionDays : Math.min(form.retentionDays, 7)]);
          if (form.emailRecipients.length) {
            await client.query(`
              INSERT INTO website_contact_form_deliveries (department_id,submission_id,recipient_email,subject)
              SELECT $1::uuid,$2::uuid,recipient,$4::text FROM unnest($3::text[]) AS recipient`,
            [department, id, form.emailRecipients, form.emailSubject]);
          }
        }
        await client.query("COMMIT");
        return reply.code(303).header("Location", destination).send();
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        const sqlState = typeof error === "object" && error && "code" in error
          && typeof error.code === "string" && /^[A-Z0-9]{5}$/.test(error.code) ? error.code : undefined;
        request.log.error({ sqlState }, "Could not process a website contact form submission.");
        return reply.code(503).send();
      } finally {
        client.release();
      }
    });
  });
}
