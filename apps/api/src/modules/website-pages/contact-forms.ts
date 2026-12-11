import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import { maxRevision, normalizeWebsitePageId, websitePageLine } from "./model.js";

type Db = Pick<PoolClient, "query">;
type Result = { status: number; body?: unknown };
type Operation = (client: PoolClient, departmentId: string) => Promise<Result>;
type AdminOperation = (request: FastifyRequest, reply: FastifyReply, write: boolean, run: Operation) => Promise<FastifyReply>;
type FormParams = { Params: { id: string } };
type ExpectedRevision = { expectedRevision: number };

export type WebsiteContactFormConfiguration = {
  title: string;
  storeInbox: boolean;
  retentionDays: number;
  emailRecipients: string[];
  emailSubject: string;
};

export type WebsiteContactForm = WebsiteContactFormConfiguration & {
  id: string;
  key: string;
  revision: number;
  archivedAt?: Date;
};

type StoredForm = Omit<WebsiteContactForm, "archivedAt"> & { archivedAt: Date | null };

const base = "/api/modules/website-pages/contact-forms";
const pageSize = 50;
const maxRecipients = 20;
const invalid = { error: "Enter a valid title, retention period, and email delivery settings." };
const badKey = { error: "Use a form key with up to 64 lowercase letters, digits, and single hyphens." };
const duplicateKey = { error: "This form key is already used in this location." };
const missing = { error: "Website contact form not found." };
const stale = { error: "This Website contact form changed. Reload before saving." };
const config = { realtimeBroadcast: false } as const;
const columns = `id,key,revision,title,store_inbox AS "storeInbox",retention_days AS "retentionDays",
  email_recipients AS "emailRecipients",email_subject AS "emailSubject",archived_at AS "archivedAt"`;
const revision = { type: "integer", minimum: 1, maximum: maxRevision };
const idParams = { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } };
const keyInput = { type: "string", minLength: 1, maxLength: 64 };
const titleInput = { type: "string", minLength: 1, maxLength: 120 };
const fields = {
  title: titleInput,
  storeInbox: { type: "boolean" },
  retentionDays: { type: "integer", minimum: 1, maximum: 365 },
  emailRecipients: { type: "array", maxItems: maxRecipients, items: { type: "string", minLength: 3, maxLength: 254 } },
  emailSubject: { type: "string", maxLength: 160 },
};

function result(body?: unknown, status = 200): Result {
  return { status, body };
}

function displayLine(value: unknown, maxLength: number, required = false) {
  return typeof value === "string" && !/[\p{Cc}\p{Cs}]/u.test(value) ? websitePageLine(value, maxLength, required) : null;
}

export function normalizeWebsiteContactFormKey(value: unknown) {
  const key = displayLine(value, 64, true)?.toLowerCase();
  return key && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(key) ? key : null;
}

export function normalizeWebsiteContactEmail(value: unknown) {
  const email = displayLine(value, 254, true)?.toLowerCase();
  if (!email) return null;
  const [local, domain, ...extra] = email.split("@");
  if (!local || !domain || extra.length || local.length > 64
    || !/^[a-z0-9!#$%&'*+/=?^_{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_{|}~-]+)*$/.test(local)) return null;
  const labels = domain.split(".");
  if (labels.length < 2 || labels.some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return null;
  return email;
}

export function normalizeWebsiteContactFormConfiguration(value: unknown): WebsiteContactFormConfiguration | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { title: rawTitle, storeInbox, retentionDays, emailRecipients, emailSubject: rawSubject } = value as Record<string, unknown>;
  const title = displayLine(rawTitle, 120, true);
  const emailSubject = displayLine(rawSubject, 160);
  if (!title || typeof storeInbox !== "boolean" || typeof retentionDays !== "number" || !Number.isInteger(retentionDays)
    || retentionDays < 1 || retentionDays > 365 || !Array.isArray(emailRecipients) || emailRecipients.length > maxRecipients
    || emailSubject === null || (emailRecipients.length > 0 && !emailSubject)) return null;
  const recipients = new Set<string>();
  for (const value of emailRecipients) {
    const email = normalizeWebsiteContactEmail(value);
    if (!email || recipients.has(email)) return null;
    recipients.add(email);
  }
  return { title, storeInbox, retentionDays, emailRecipients: [...recipients], emailSubject };
}

export function isWebsiteContactFormAccepting(form: WebsiteContactForm | undefined) {
  return Boolean(form && !form.archivedAt && (form.storeInbox || form.emailRecipients.length));
}

function present({ archivedAt, ...form }: StoredForm): WebsiteContactForm {
  return archivedAt ? { ...form, archivedAt } : form;
}

export async function readWebsiteContactForm(client: Db, departmentId: string, formId: string, includeArchived = false): Promise<WebsiteContactForm | undefined> {
  const scope = normalizeWebsitePageId(departmentId), id = normalizeWebsitePageId(formId);
  if (!scope || !id) return undefined;
  const { rows: [form] } = await client.query<StoredForm>(`
    SELECT ${columns} FROM website_contact_forms WHERE department_id=$1 AND id=$2 AND ($3 OR archived_at IS NULL)`,
  [scope, id, includeArchived]);
  return form && present(form);
}

async function listForms(client: Db, departmentId: string, query: { q?: string; archived?: boolean; offset?: number }) {
  const search = displayLine(query.q ?? "", 120);
  if (search === null) return result({ error: "Enter valid plain search text." }, 400);
  const offset = query.offset ?? 0;
  const { rows } = await client.query<StoredForm & { submissionCount: number }>(`
    WITH page AS (
      SELECT ${columns} FROM website_contact_forms
       WHERE department_id=$1 AND (archived_at IS NOT NULL)=$2
         AND ($3='' OR strpos(lower(title),lower($3))>0 OR strpos(key,lower($3))>0)
       ORDER BY lower(title),key LIMIT $4 OFFSET $5
    )
    SELECT page.*, (
      SELECT count(*)::integer FROM website_contact_submissions
       WHERE department_id=$1 AND form_id=page.id AND keep_inbox AND expires_at>statement_timestamp()
    ) AS "submissionCount"
     FROM page ORDER BY lower(page.title),page.key`,
  [departmentId, query.archived ?? false, search, pageSize + 1, offset]);
  return result({ forms: rows.slice(0, pageSize).map(({ submissionCount, ...form }) => ({ ...present(form), submissionCount })),
    nextOffset: rows.length > pageSize ? offset + pageSize : null });
}

async function createForm(client: Db, departmentId: string, key: string, values: WebsiteContactFormConfiguration) {
  const { title, storeInbox, retentionDays, emailRecipients, emailSubject } = values;
  const { rows: [created] } = await client.query<StoredForm>(`
    INSERT INTO website_contact_forms(department_id,id,key,revision,title,store_inbox,retention_days,email_recipients,email_subject)
    VALUES($1,$2,$3,1,$4,$5,$6,$7,$8) ON CONFLICT(department_id,key) DO NOTHING RETURNING ${columns}`,
  [departmentId, randomUUID(), key, title, storeInbox, retentionDays, emailRecipients, emailSubject]);
  return created ? result(present(created), 201) : result(duplicateKey, 409);
}

async function updateForm(client: Db, departmentId: string, id: string, input: WebsiteContactFormConfiguration & ExpectedRevision) {
  const values = normalizeWebsiteContactFormConfiguration(input);
  if (!values) return result(invalid, 400);
  const existing = await readWebsiteContactForm(client, departmentId, id);
  if (!existing) return result(missing, 404);
  if (existing.revision !== input.expectedRevision) return result(stale, 409);
  const { title, storeInbox, retentionDays, emailRecipients, emailSubject } = values;
  if (existing.title === title && existing.storeInbox === storeInbox && existing.retentionDays === retentionDays
    && existing.emailSubject === emailSubject && JSON.stringify(existing.emailRecipients) === JSON.stringify(emailRecipients)) return result(existing);
  if (existing.revision >= maxRevision) return result(stale, 409);
  const { rows: [updated] } = await client.query<StoredForm>(`
    UPDATE website_contact_forms SET title=$4,store_inbox=$5,retention_days=$6,email_recipients=$7,email_subject=$8,revision=revision+1
     WHERE department_id=$1 AND id=$2 AND revision=$3 AND archived_at IS NULL RETURNING ${columns}`,
  [departmentId, id, input.expectedRevision, title, storeInbox, retentionDays, emailRecipients, emailSubject]);
  return updated ? result(present(updated)) : result(stale, 409);
}

async function archiveForm(client: Db, departmentId: string, id: string, expectedRevision: number) {
  const form = await readWebsiteContactForm(client, departmentId, id);
  if (!form) return result(missing, 404);
  if (form.revision !== expectedRevision || form.revision >= maxRevision) return result(stale, 409);
  const archived = await client.query(`
    UPDATE website_contact_forms SET archived_at=statement_timestamp(),revision=revision+1
     WHERE department_id=$1 AND id=$2 AND revision=$3 AND archived_at IS NULL`, [departmentId, id, expectedRevision]);
  return archived.rowCount ? result(undefined, 204) : result(stale, 409);
}

export function registerWebsiteContactForms(app: FastifyInstance, operate: AdminOperation) {
  app.get<{ Querystring: { q?: string; archived?: boolean; offset?: number } }>(base, {
    config, schema: { querystring: { type: "object", additionalProperties: false,
      properties: { q: { type: "string", maxLength: 120 }, archived: { type: "boolean" },
        offset: { type: "integer", minimum: 0, maximum: maxRevision - pageSize } } } },
  }, (request, reply) => operate(request, reply, false,
    (client, departmentId) => listForms(client, departmentId, request.query)));

  app.post<{ Body: WebsiteContactFormConfiguration & { key: string } }>(base, {
    config, schema: { body: { type: "object", additionalProperties: false, required: ["key", ...Object.keys(fields)],
      properties: { key: keyInput, ...fields } } },
  }, (request, reply) => operate(request, reply, true, (client, departmentId) => {
    const key = normalizeWebsiteContactFormKey(request.body.key);
    const values = normalizeWebsiteContactFormConfiguration(request.body);
    if (!key) return Promise.resolve(result(badKey, 400));
    return values ? createForm(client, departmentId, key, values) : Promise.resolve(result(invalid, 400));
  }));

  app.get<FormParams>(`${base}/:id`, { config, schema: { params: idParams } },
    (request, reply) => operate(request, reply, false, async (client, departmentId) => {
      const form = await readWebsiteContactForm(client, departmentId, request.params.id, true);
      return form ? result(form) : result(missing, 404);
    }));

  app.put<FormParams & { Body: WebsiteContactFormConfiguration & ExpectedRevision }>(`${base}/:id`, {
    config, schema: { params: idParams, body: { type: "object", additionalProperties: false, required: ["expectedRevision", ...Object.keys(fields)],
      properties: { expectedRevision: revision, ...fields } } },
  }, (request, reply) => operate(request, reply, true,
    (client, departmentId) => updateForm(client, departmentId, request.params.id, request.body)));

  app.post<FormParams & { Body: ExpectedRevision & { key: string; title?: string } }>(`${base}/:id/duplicate`, {
    config, schema: { params: idParams, body: { type: "object", additionalProperties: false, required: ["key", "expectedRevision"],
      properties: { key: keyInput, expectedRevision: revision, title: titleInput } } },
  }, (request, reply) => operate(request, reply, true, async (client, departmentId) => {
    const key = normalizeWebsiteContactFormKey(request.body.key);
    if (!key) return result(badKey, 400);
    const form = await readWebsiteContactForm(client, departmentId, request.params.id, true);
    if (!form) return result(missing, 404);
    if (form.revision !== request.body.expectedRevision) return result(stale, 409);
    const title = request.body.title === undefined ? form.title : displayLine(request.body.title, 120, true);
    return title ? createForm(client, departmentId, key, { ...form, title }) : result(invalid, 400);
  }));

  app.delete<FormParams & { Body: ExpectedRevision }>(`${base}/:id`, {
    config, schema: { params: idParams, body: { type: "object", additionalProperties: false,
      required: ["expectedRevision"], properties: { expectedRevision: revision } } },
  }, (request, reply) => operate(request, reply, true,
    (client, departmentId) => archiveForm(client, departmentId, request.params.id, request.body.expectedRevision)));
}
