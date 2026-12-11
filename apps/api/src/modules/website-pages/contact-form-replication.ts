import { isDeepStrictEqual } from "node:util";
import type { PoolClient } from "pg";
import { normalizeWebsiteContactEmail, normalizeWebsiteContactFormConfiguration, normalizeWebsiteContactFormKey } from "./contact-forms.js";
import { maxRevision, normalizeWebsitePageId, websitePageLine, websitePageRevision } from "./model.js";

type Db = Pick<PoolClient, "query">;

export type WebsiteContactFormDefinitionSnapshot = {
  department_id: string;
  id: string;
  key: string;
  revision: number;
  title: string;
  store_inbox: boolean;
  retention_days: number;
  email_recipients: string[];
  email_subject: string;
  archived_at: string | null;
};

export type WebsiteContactFormSubmissionSnapshot = {
  department_id: string;
  id: string;
  form_id: string;
  page_id: string;
  first_name: string;
  last_name: string;
  email: string;
  message: string;
  keep_inbox: boolean;
  created_at: string;
  expires_at: string;
};

export type WebsiteContactFormDeliverySnapshot = {
  department_id: string;
  submission_id: string;
  recipient_email: string;
  subject: string;
  status: "pending" | "claimed" | "sent" | "failed" | "skipped";
  attempt_count: number;
  next_attempt_at: string;
  claimed_at: string | null;
  sent_at: string | null;
};

export type WebsiteContactFormSnapshot = {
  definitions: WebsiteContactFormDefinitionSnapshot[];
  submissions: WebsiteContactFormSubmissionSnapshot[];
  deliveries: WebsiteContactFormDeliverySnapshot[];
};

const definitionFields = [
  "department_id", "id", "key", "revision", "title", "store_inbox", "retention_days", "email_recipients", "email_subject", "archived_at",
] as const;
const submissionFields = [
  "department_id", "id", "form_id", "page_id", "first_name", "last_name", "email", "message", "keep_inbox", "created_at", "expires_at",
] as const;
const deliveryFields = [
  "department_id", "submission_id", "recipient_email", "subject", "status", "attempt_count", "next_attempt_at", "claimed_at", "sent_at",
] as const;
const utc = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const utcFormat = 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"';
const invalid = "The Website Pages contact form snapshot is invalid.";
const foreign = "A Website Pages contact form belongs to another location.";
const missing = "A Website Pages contact form reference is absent from the scoped snapshot.";
const olderOmission = "The incoming standby snapshot omits existing Website Pages contact form data.";
const restoreFailed = "The Website Pages contact form snapshot could not be restored.";
const emptySnapshotBytes = Buffer.byteLength(JSON.stringify({ definitions: [], submissions: [], deliveries: [] }));

export const maxWebsiteContactFormSnapshotRecords = 100_000;

function record<const Fields extends readonly string[]>(value: unknown, fields: Fields): value is Record<Fields[number], unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field)));
}

function canonicalId(value: unknown): value is string {
  return typeof value === "string" && normalizeWebsitePageId(value) === value;
}

function isTime(value: unknown): value is string {
  if (typeof value !== "string" || value.length !== 27 || !utc.test(value) || value.startsWith("0000-")) return false;
  const milliseconds = value.slice(0, 23) + "Z";
  const instant = new Date(milliseconds);
  return Number.isFinite(instant.getTime()) && instant.toISOString() === milliseconds;
}

function canonicalLine(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && !/[\p{Cc}\p{Cs}]/u.test(value) && websitePageLine(value, maxLength, true) === value;
}

function canonicalEmail(value: unknown): value is string {
  return typeof value === "string" && normalizeWebsiteContactEmail(value) === value;
}

function isDefinition(value: unknown, sourceDepartmentId: string): value is WebsiteContactFormDefinitionSnapshot {
  if (!record(value, definitionFields) || value.department_id !== sourceDepartmentId || !canonicalId(value.id)
    || !websitePageRevision(value.revision) || typeof value.key !== "string" || normalizeWebsiteContactFormKey(value.key) !== value.key
    || (value.archived_at !== null && !isTime(value.archived_at))) return false;
  const configuration = normalizeWebsiteContactFormConfiguration({
    title: value.title, storeInbox: value.store_inbox, retentionDays: value.retention_days,
    emailRecipients: value.email_recipients, emailSubject: value.email_subject,
  });
  return Boolean(configuration && configuration.title === value.title && configuration.emailSubject === value.email_subject
    && isDeepStrictEqual(configuration.emailRecipients, value.email_recipients));
}

function isSubmission(value: unknown, sourceDepartmentId: string): value is WebsiteContactFormSubmissionSnapshot {
  return record(value, submissionFields) && value.department_id === sourceDepartmentId && canonicalId(value.id)
    && canonicalId(value.form_id) && canonicalId(value.page_id) && canonicalLine(value.first_name, 80) && canonicalLine(value.last_name, 80)
    && canonicalEmail(value.email) && typeof value.message === "string" && value.message.length >= 1 && value.message.length <= 4000
    && value.message.trim() === value.message && !/[^\P{Cc}\t\n]|\p{Cs}/u.test(value.message)
    && typeof value.keep_inbox === "boolean" && isTime(value.created_at) && isTime(value.expires_at) && value.created_at < value.expires_at;
}

function isDelivery(value: unknown, sourceDepartmentId: string): value is WebsiteContactFormDeliverySnapshot {
  if (!record(value, deliveryFields) || value.department_id !== sourceDepartmentId || !canonicalId(value.submission_id)
    || !canonicalEmail(value.recipient_email) || !canonicalLine(value.subject, 160)
    || typeof value.attempt_count !== "number" || !Number.isInteger(value.attempt_count) || value.attempt_count < 0 || value.attempt_count > maxRevision
    || !isTime(value.next_attempt_at) || (value.claimed_at !== null && !isTime(value.claimed_at))
    || (value.sent_at !== null && !isTime(value.sent_at))) return false;
  return value.status === "pending" || value.status === "claimed" || value.status === "sent" || value.status === "failed" || value.status === "skipped";
}

function compare(left: string, right: string) {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function checkWebsiteContactFormReferences(snapshot: WebsiteContactFormSnapshot, requiredIds: readonly string[]) {
  const known = new Set(snapshot.definitions.map(row => row.id));
  if (requiredIds.some(id => !known.has(id))) throw new Error(missing);
}

export function websiteContactFormsFromSnapshot(input: unknown, sourceDepartmentId: unknown, requiredIds: readonly string[] = []): WebsiteContactFormSnapshot {
  if (!canonicalId(sourceDepartmentId) || !record(input, ["definitions", "submissions", "deliveries"])
    || !Array.isArray(input.definitions) || !Array.isArray(input.submissions) || !Array.isArray(input.deliveries)
    || input.definitions.length + input.submissions.length + input.deliveries.length > maxWebsiteContactFormSnapshotRecords) throw new Error(invalid);
  const definitions = new Map<string, WebsiteContactFormDefinitionSnapshot>();
  const keys = new Set<string>();
  for (const row of input.definitions) {
    if (!isDefinition(row, sourceDepartmentId) || definitions.has(row.id) || keys.has(row.key)) throw new Error(invalid);
    definitions.set(row.id, row);
    keys.add(row.key);
  }

  const submissions = new Map<string, WebsiteContactFormSubmissionSnapshot>();
  for (const row of input.submissions) {
    if (!isSubmission(row, sourceDepartmentId) || submissions.has(row.id) || !definitions.has(row.form_id)) throw new Error(invalid);
    submissions.set(row.id, row);
  }

  const deliveries: WebsiteContactFormDeliverySnapshot[] = [];
  const recipientKeys = new Set<string>();
  for (const row of input.deliveries) {
    if (!isDelivery(row, sourceDepartmentId) || !submissions.has(row.submission_id)) throw new Error(invalid);
    const key = row.submission_id + "/" + row.recipient_email;
    if (recipientKeys.has(key)) throw new Error(invalid);
    recipientKeys.add(key);
    deliveries.push(row);
  }

  const snapshot = {
    definitions: [...definitions.values()].sort((left, right) => compare(left.id, right.id)),
    submissions: [...submissions.values()].sort((left, right) => compare(left.id, right.id)),
    deliveries: deliveries.sort((left, right) => compare(left.submission_id, right.submission_id) || compare(left.recipient_email, right.recipient_email)),
  };
  checkWebsiteContactFormReferences(snapshot, requiredIds);
  return snapshot;
}

function sqlTime(column: string) {
  return `to_char(${column} AT TIME ZONE 'UTC','${utcFormat}')`;
}

const snapshotRows = `
  WITH definitions AS (
    SELECT department_id,id,key,revision,title,store_inbox,retention_days,email_recipients,email_subject,${sqlTime("archived_at")} AS archived_at
    FROM website_contact_forms WHERE department_id=$1
  ), submissions AS (
    SELECT department_id,id,form_id,page_id,first_name,last_name,email,message,keep_inbox,
           ${sqlTime("created_at")} AS created_at,${sqlTime("expires_at")} AS expires_at
    FROM website_contact_submissions WHERE department_id=$1 AND expires_at>transaction_timestamp()
  ), deliveries AS (
    SELECT delivery.department_id,delivery.submission_id,delivery.recipient_email,delivery.subject,delivery.status,delivery.attempt_count,
           ${sqlTime("delivery.next_attempt_at")} AS next_attempt_at,${sqlTime("delivery.claimed_at")} AS claimed_at,${sqlTime("delivery.sent_at")} AS sent_at
    FROM website_contact_form_deliveries delivery
    JOIN submissions ON submissions.department_id=delivery.department_id AND submissions.id=delivery.submission_id
    WHERE delivery.department_id=$1
  )`;

export async function hasWebsiteContactForms(client: Db, departmentId: string) {
  const { rowCount } = await client.query("SELECT 1 FROM website_contact_forms WHERE department_id=$1 LIMIT 1", [departmentId]);
  return rowCount === 1;
}

export async function protectWebsiteContactForms(client: Db, departmentId: string) {
  if (await hasWebsiteContactForms(client, departmentId)) throw new Error(olderOmission);
}

export async function inspectWebsiteContactForms(client: Db, departmentId: string) {
  const { rows: [count] } = await client.query<{ records: string; bytes: string }>(`${snapshotRows}
    SELECT (SELECT count(*) FROM definitions)+(SELECT count(*) FROM submissions)+(SELECT count(*) FROM deliveries) AS records,
      ${emptySnapshotBytes} + (SELECT COALESCE(sum(octet_length(to_jsonb(definitions)::text)+1),0) FROM definitions)
      + (SELECT COALESCE(sum(octet_length(to_jsonb(submissions)::text)+1),0) FROM submissions)
      + (SELECT COALESCE(sum(octet_length(to_jsonb(deliveries)::text)+1),0) FROM deliveries) AS bytes`, [departmentId]);
  return { recordCount: Number(count?.records ?? 0), metadataBytes: Number(count?.bytes ?? emptySnapshotBytes) };
}

export async function loadWebsiteContactForms(client: Db, departmentId: string) {
  const { rows: [snapshot] } = await client.query<WebsiteContactFormSnapshot>(`${snapshotRows}
    SELECT COALESCE((SELECT jsonb_agg(definitions ORDER BY id) FROM definitions),'[]') AS definitions,
           COALESCE((SELECT jsonb_agg(submissions ORDER BY id) FROM submissions),'[]') AS submissions,
           COALESCE((SELECT jsonb_agg(deliveries ORDER BY submission_id,recipient_email COLLATE "C") FROM deliveries),'[]') AS deliveries`, [departmentId]);
  return snapshot!;
}

export async function checkWebsiteContactFormScope(
  client: Db, departmentId: string, snapshot: WebsiteContactFormSnapshot, requiredIds: readonly string[] = [],
) {
  const ids = [...new Set([...snapshot.definitions.map(row => row.id), ...requiredIds])];
  if (ids.length) {
    const { rowCount } = await client.query(
      "SELECT 1 FROM website_contact_forms WHERE department_id<>$1 AND id=ANY($2::uuid[]) LIMIT 1", [departmentId, ids],
    );
    if (rowCount) throw new Error(foreign);
  }
  checkWebsiteContactFormReferences(snapshot, requiredIds);
}

export async function restoreWebsiteContactForms(
  client: Db, departmentId: string, snapshot: WebsiteContactFormSnapshot, requiredIds: readonly string[] = [],
) {
  await checkWebsiteContactFormScope(client, departmentId, snapshot, requiredIds);
  try {
    await client.query("DELETE FROM website_contact_forms WHERE department_id=$1", [departmentId]);
    if (snapshot.definitions.length) await client.query(`
      INSERT INTO website_contact_forms(department_id,id,key,revision,title,store_inbox,retention_days,email_recipients,email_subject,archived_at)
      SELECT $1,id,key,revision,title,store_inbox,retention_days,email_recipients,email_subject,archived_at
      FROM jsonb_to_recordset($2::jsonb) AS form(id uuid,key text,revision integer,title text,store_inbox boolean,retention_days integer,
        email_recipients text[],email_subject text,archived_at timestamptz)`, [departmentId, JSON.stringify(snapshot.definitions)]);
    if (snapshot.submissions.length) await client.query(`
      INSERT INTO website_contact_submissions(department_id,id,form_id,page_id,first_name,last_name,email,message,keep_inbox,created_at,expires_at)
      SELECT $1,id,form_id,page_id,first_name,last_name,email,message,keep_inbox,created_at,expires_at
      FROM jsonb_to_recordset($2::jsonb) AS submission(id uuid,form_id uuid,page_id uuid,first_name text,last_name text,email text,message text,
        keep_inbox boolean,created_at timestamptz,expires_at timestamptz)
      WHERE expires_at>transaction_timestamp()`, [departmentId, JSON.stringify(snapshot.submissions)]);
    if (snapshot.deliveries.length) await client.query(`
      INSERT INTO website_contact_form_deliveries(department_id,submission_id,recipient_email,subject,status,attempt_count,next_attempt_at,claimed_at,sent_at)
      SELECT $1,delivery.submission_id,recipient_email,subject,status,attempt_count,next_attempt_at,claimed_at,sent_at
      FROM jsonb_to_recordset($2::jsonb) AS delivery(submission_id uuid,recipient_email text,subject text,status text,attempt_count integer,
        next_attempt_at timestamptz,claimed_at timestamptz,sent_at timestamptz)
      JOIN website_contact_submissions submission ON submission.department_id=$1 AND submission.id=delivery.submission_id`, [departmentId, JSON.stringify(snapshot.deliveries)]);
  } catch {
    // Database constraint errors can contain visitor details. Keep the restore failure text generic.
    throw new Error(restoreFailed);
  }
}

export async function scopeWebsiteContactFormsForRestore(client: Db, departmentId: string, expected: WebsiteContactFormSnapshot) {
  const { rows: [clock] } = await client.query<{ now: string }>(`SELECT ${sqlTime("transaction_timestamp()")} AS now`);
  const submissions = expected.submissions.filter(row => row.expires_at > clock!.now);
  const live = new Set(submissions.map(row => row.id));
  return {
    definitions: expected.definitions.map(row => ({ ...row, department_id: departmentId })),
    submissions: submissions.map(row => ({ ...row, department_id: departmentId })),
    deliveries: expected.deliveries.filter(row => live.has(row.submission_id)).map(row => ({ ...row, department_id: departmentId })),
  };
}

export async function verifyWebsiteContactForms(client: Db, departmentId: string, expected: WebsiteContactFormSnapshot) {
  return isDeepStrictEqual(await scopeWebsiteContactFormsForRestore(client, departmentId, expected), await loadWebsiteContactForms(client, departmentId));
}
