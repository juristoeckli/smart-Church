import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import { csvDocument } from "../../csv-export.js";
import { websiteContactInboxWorkbook } from "./contact-form-excel.js";
import { normalizeWebsitePageId, websitePageLine } from "./model.js";

type Db = Pick<PoolClient, "query">;
type Result = { status: number; body?: unknown };
type Operation = (client: PoolClient, departmentId: string) => Promise<Result>;
type AdminOperation = (request: FastifyRequest, reply: FastifyReply, write: boolean, run: Operation) => Promise<FastifyReply>;
type Filters = { formId?: string; from?: string; to?: string };
type ListQuery = Filters & { limit?: number; offset?: number };
type SubmissionParams = { Params: { id: string } };

type SubmissionSummary = {
  id: string;
  formId: string;
  formTitle: string;
  formKey: string;
  pageId: string;
  firstName: string;
  lastName: string;
  email: string;
  createdAt: Date;
  expiresAt: Date;
};

type Submission = SubmissionSummary & { message: string };
type Criteria = [departmentId: string, formId: string | null, from: string | null, to: string | null, search: string | null];

const base = "/api/modules/website-pages/contact-form-submissions";
const searchHeader = "x-website-contact-search";
const defaultLimit = 50;
const maxPageSize = 100;
const maxOffset = 2_147_483_647 - maxPageSize;
const maxSearch = 160;
const maxDelete = 100;
const maxExportRows = 2500;
const config = { realtimeBroadcast: false } as const;
const dateSchema = { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" };
const filterProperties = { formId: { type: "string", format: "uuid" }, from: dateSchema, to: dateSchema };
const missing = { error: "Website contact submission not found." };
const invalidFilters = { error: "Enter a valid form, search, and date range." };
const invalidSelection = { error: "Choose between 1 and 100 distinct submissions." };

const summaryColumns = 'submission.id,submission.form_id AS "formId",form.title AS "formTitle",form.key AS "formKey",submission.page_id AS "pageId",'
  + 'submission.first_name AS "firstName",submission.last_name AS "lastName",submission.email,submission.created_at AS "createdAt",submission.expires_at AS "expiresAt"';

const visible = `
  FROM website_contact_submissions submission
  JOIN website_contact_forms form ON form.department_id=submission.department_id AND form.id=submission.form_id
  WHERE submission.department_id=$1 AND submission.keep_inbox AND submission.expires_at>transaction_timestamp()`;

const matches = `
  ($2::uuid IS NULL OR submission.form_id=$2::uuid)
  AND ($3::date IS NULL OR submission.created_at>=($3::date::timestamp AT TIME ZONE 'UTC'))
  AND ($4::date IS NULL OR submission.created_at<(($4::date+1)::timestamp AT TIME ZONE 'UTC'))
  AND ($5::text IS NULL OR strpos(lower(concat_ws(' ',submission.first_name,submission.last_name,
    submission.email,submission.message,form.title,form.key)),lower($5::text))>0)`;

const order = "ORDER BY submission.created_at DESC,submission.id";

function result(body?: unknown, status = 200): Result {
  return { status, body };
}

function normalizeDate(value: unknown) {
  if (typeof value !== "string" || value.length !== 10 || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000-")) return null;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}

function normalizeSearch(raw: unknown) {
  if (typeof raw !== "string" || raw.length > maxSearch * 12) return null;
  try {
    const value = decodeURIComponent(raw);
    return /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(value) ? null : websitePageLine(value, maxSearch);
  } catch {
    return null;
  }
}

function criteria(departmentId: string, query: Filters, rawSearch: unknown): Criteria | null {
  const formId = normalizeWebsitePageId(query.formId);
  const from = normalizeDate(query.from);
  const to = normalizeDate(query.to);
  const search = normalizeSearch(rawSearch);
  if ((query.formId !== undefined && !formId) || (query.from !== undefined && !from)
    || (query.to !== undefined && !to) || (from && to && from > to) || (rawSearch !== undefined && search === null)) return null;
  return [departmentId, formId, from, to, search || null];
}

async function listSubmissions(client: Db, parameters: Criteria, limit: number, offset: number) {
  const { rows: [counts] } = await client.query<{ total: number; filteredTotal: number }>(
    `SELECT count(*)::int AS total,count(*) FILTER (WHERE ${matches})::int AS "filteredTotal" ${visible}`, parameters,
  );
  const { rows: submissions } = await client.query<SubmissionSummary>(
    `SELECT ${summaryColumns} ${visible} AND (${matches}) ${order} LIMIT $6 OFFSET $7`, [...parameters, limit, offset],
  );
  const { total, filteredTotal } = counts!;
  return result({
    submissions, total, filteredTotal,
    nextOffset: offset + submissions.length < filteredTotal && offset + submissions.length <= maxOffset
      ? offset + submissions.length : null,
  });
}

async function readSubmission(client: Db, departmentId: string, id: string) {
  const { rows: [submission] } = await client.query<Submission>(
    `SELECT ${summaryColumns},submission.message ${visible} AND submission.id=$2`, [departmentId, id],
  );
  return submission ? result(submission) : result(missing, 404);
}

async function deleteSubmissions(client: Db, departmentId: string, ids: unknown) {
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > maxDelete) return result(invalidSelection, 400);
  const selected = ids.map(normalizeWebsitePageId);
  if (selected.includes(null) || new Set(selected).size !== selected.length) return result(invalidSelection, 400);
  const deleted = await client.query(`
    DELETE FROM website_contact_submissions
    WHERE department_id=$1 AND keep_inbox AND expires_at>transaction_timestamp() AND id=ANY($2::uuid[])`, [departmentId, selected]);
  // The caller rolls back status >=400, including an incomplete or stale selection.
  return deleted.rowCount === selected.length ? result({ deletedCount: deleted.rowCount }) : result(missing, 404);
}

async function exportSubmissions(client: Db, parameters: Criteria, reply: FastifyReply, format: "csv" | "xlsx") {
  const { rows } = await client.query<Submission>(
    `SELECT ${summaryColumns},submission.message ${visible} AND (${matches}) ${order} LIMIT $6`, [...parameters, maxExportRows + 1],
  );
  if (rows.length > maxExportRows) return result({ error: "Narrow the filters to export at most 2,500 submissions." }, 413);
  const headers = ["Submitted at (UTC)", "Retained until (UTC)", "Form", "Form key", "Page ID",
    "First name", "Last name", "Email", "Message"];
  const records = rows.map(row => [
    row.createdAt.toISOString(), row.expiresAt.toISOString(), row.formTitle, row.formKey, row.pageId,
    row.firstName, row.lastName, row.email, row.message,
  ]);
  const excel = format === "xlsx";
  reply.type(excel ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "text/csv; charset=utf-8")
    .header("Content-Disposition", `attachment; filename="website-contact-submissions.${format}"`)
    .header("Referrer-Policy", "no-referrer");
  return result(excel ? websiteContactInboxWorkbook(headers, records) : csvDocument(headers, records));
}

export function registerWebsiteContactFormInbox(app: FastifyInstance, operate: AdminOperation) {
  app.get<{ Querystring: ListQuery }>(base, { config, schema: { querystring: {
    type: "object", additionalProperties: false, properties: {
      ...filterProperties, limit: { type: "integer", minimum: 1, maximum: maxPageSize },
      offset: { type: "integer", minimum: 0, maximum: maxOffset },
    },
  } } }, (request, reply) => operate(request, reply, false, async (client, departmentId) => {
    const { limit = defaultLimit, offset = 0 } = request.query;
    const parameters = criteria(departmentId, request.query, request.headers[searchHeader]);
    return parameters ? listSubmissions(client, parameters, limit, offset) : result(invalidFilters, 400);
  }));

  app.get<{ Querystring: Filters & { format?: "csv" | "xlsx" } }>(base + "/export", { config, exposeHeadRoute: false, schema: { querystring: {
    type: "object", additionalProperties: false, properties: { ...filterProperties, format: { enum: ["csv", "xlsx"] } },
  } } }, (request, reply) => operate(request, reply, false, async (client, departmentId) => {
    const parameters = criteria(departmentId, request.query, request.headers[searchHeader]);
    return parameters ? exportSubmissions(client, parameters, reply, request.query.format ?? "csv") : result(invalidFilters, 400);
  }));

  app.get<SubmissionParams>(base + "/:id", { config, schema: { params: {
    type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } },
  } } }, (request, reply) => operate(request, reply, false, (client, departmentId) =>
    readSubmission(client, departmentId, request.params.id.toLowerCase())));

  app.delete<{ Body: { ids: string[] } }>(base, { config, schema: { body: {
    type: "object", additionalProperties: false, required: ["ids"], properties: {
      ids: { type: "array", minItems: 1, maxItems: maxDelete, uniqueItems: true, items: { type: "string", format: "uuid" } },
    },
  } } }, (request, reply) => operate(request, reply, true, (client, departmentId) =>
    deleteSubmissions(client, departmentId, request.body.ids)));
}
