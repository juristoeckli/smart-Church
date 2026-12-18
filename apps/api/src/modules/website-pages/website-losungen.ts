import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import { maxRevision, websitePageRevision } from "./model.js";
import { isWebsiteLosungenYear, normalizeWebsiteLosungenVerse, parseWebsiteLosungenUpload, maxWebsiteLosungenBase64Length,
  type WebsiteLosungenDay, type WebsiteLosungenEntries } from "./website-losungen-import.js";

export { normalizeWebsiteLosungenEntries, isWebsiteLosungenYear, type WebsiteLosungenDay, type WebsiteLosungenEntries } from "./website-losungen-import.js";

type Db = Pick<PoolClient, "query">;
type YearMetadata = { year: number; revision: number; entryCount: number; importedAt: Date | null };
type Result = { status: number; body: unknown };
type Operate = (request: FastifyRequest, reply: FastifyReply, write: boolean,
  run: (client: PoolClient, departmentId: string) => Promise<Result>) => Promise<FastifyReply>;
type YearRoute = { Params: { year: string } };
const base = "/api/modules/website-pages/losungen";
const config = { realtimeBroadcast: false } as const;
const invalidYear = { error: "Choose a Losungen year within the current, previous or next year." };
const invalidFile = { error: "Choose a complete official Losungen TSV file for the selected year (maximum 2 MiB)." };
const invalidAcknowledgement = { error: "Confirm that you are authorized to publish the official Losungen data." };
const stale = { error: "The Losungen source changed. Reload before saving." };
const invalidRequest = { error: "Enter a valid Losungen source request." };
const metadataColumns = 'year,revision,CASE WHEN entries IS NULL THEN 0 ELSE (SELECT count(*)::int FROM jsonb_object_keys(entries)) END AS "entryCount",imported_at AS "importedAt"';

function exactFields(value: unknown, fields: readonly string[]): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === fields.length
    && fields.every(field => Object.hasOwn(value, field)));
}

function validRevision(value: unknown): value is number {
  return value === 0 || websitePageRevision(value);
}

function defaultMetadata(year: number): YearMetadata {
  return { year, revision: 0, entryCount: 0, importedAt: null };
}

async function websiteLosungenLocalDate(client: Db, departmentId: string, now: Date) {
  const { rows: [department] } = await client.query<{ time_zone: string }>(
    "SELECT time_zone FROM departments WHERE id=$1", [departmentId]);
  if (!department) return null;
  try {
    const formatter = new Intl.DateTimeFormat("en-CA", { timeZone: department.time_zone, calendar: "gregory",
      numberingSystem: "latn", year: "numeric", month: "2-digit", day: "2-digit" });
    const parts = formatter.formatToParts(now);
    const date = [parts.find(part => part.type === "year")?.value, parts.find(part => part.type === "month")?.value,
      parts.find(part => part.type === "day")?.value].join("-");
    return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
  } catch { return null; }
}

export async function websiteLosungenYearRange(client: Db, departmentId: string, now = new Date()) {
  const date = await websiteLosungenLocalDate(client, departmentId, now);
  if (!date) return null;
  const currentYear = Number(date.slice(0, 4));
  return { currentYear, years: [currentYear - 1, currentYear, currentYear + 1].filter(isWebsiteLosungenYear) };
}

/** A public page requests only the present local date; unavailable or expired sources stay dormant. */
export async function readWebsiteLosungenDay(client: Db, departmentId: string, now = new Date()): Promise<WebsiteLosungenDay | null> {
  const date = await websiteLosungenLocalDate(client, departmentId, now);
  if (!date) return null;
  const year = Number(date.slice(0, 4));
  const { rows: [row] } = await client.query<{ day: unknown }>(
    "SELECT entries->$3::text AS day FROM website_losungen_years WHERE department_id=$1 AND year=$2 AND entries IS NOT NULL",
    [departmentId, year, date]);
  const fields = normalizeWebsiteLosungenVerse(row?.day);
  return fields ? { date, ...fields } : null;
}

export async function readWebsiteLosungenYears(client: Db, departmentId: string, now = new Date()) {
  const range = await websiteLosungenYearRange(client, departmentId, now);
  if (!range) return { years: [] };
  const { rows } = await client.query<YearMetadata>(`
    SELECT ${metadataColumns} FROM website_losungen_years
    WHERE department_id=$1 AND (year=ANY($2::int[]) OR entries IS NOT NULL) ORDER BY year`, [departmentId, range.years]);
  const metadata = new Map(rows.map(row => [row.year, row]));
  const expiredYears = rows.filter(row => !range.years.includes(row.year));
  return { years: range.years.map(year => metadata.get(year) ?? defaultMetadata(year)), ...(expiredYears.length ? { expiredYears } : {}) };
}

async function currentMetadata(client: Db, departmentId: string, year: number) {
  const { rows: [row] } = await client.query<YearMetadata>(`
    SELECT ${metadataColumns} FROM website_losungen_years WHERE department_id=$1 AND year=$2`, [departmentId, year]);
  return row ?? defaultMetadata(year);
}

async function replaceWebsiteLosungenYear(client: Db, departmentId: string, year: number, previous: YearMetadata, entries: WebsiteLosungenEntries | null) {
  const importedAt = entries ? "statement_timestamp()" : "NULL";
  const values = JSON.stringify(entries);
  const { rows: [saved] } = previous.revision
    ? await client.query<YearMetadata>(`
      UPDATE website_losungen_years SET revision=revision+1,entries=$4::jsonb,imported_at=${importedAt}
      WHERE department_id=$1 AND year=$2 AND revision=$3 RETURNING ${metadataColumns}`,
      [departmentId, year, previous.revision, entries ? values : null])
    : await client.query<YearMetadata>(`
      INSERT INTO website_losungen_years (department_id,year,revision,entries,imported_at)
      VALUES ($1,$2,1,$3::jsonb,${importedAt}) ON CONFLICT DO NOTHING RETURNING ${metadataColumns}`,
      [departmentId, year, entries ? values : null]);
  return saved ? { status: 200, body: saved } : { status: 409, body: stale };
}

function parseYear(raw: string) {
  const year = Number(raw);
  return /^\d{4}$/.test(raw) && isWebsiteLosungenYear(year) ? year : null;
}

async function allowedYear(client: Db, departmentId: string, raw: string) {
  const year = parseYear(raw);
  const range = await websiteLosungenYearRange(client, departmentId);
  return year !== null && range?.years.includes(year) ? year : null;
}

async function importWebsiteLosungenYear(client: PoolClient, departmentId: string, rawYear: string, body: unknown): Promise<Result> {
  const year = await allowedYear(client, departmentId, rawYear);
  if (year === null) return { status: 400, body: invalidYear };
  if (!exactFields(body, ["expectedRevision", "acknowledged", "encoding", "base64"]) || !validRevision(body.expectedRevision)) {
    return { status: 400, body: invalidRequest };
  }
  if (body.acknowledged !== true) return { status: 400, body: invalidAcknowledgement };
  const previous = await currentMetadata(client, departmentId, year);
  if (previous.revision !== body.expectedRevision || previous.revision >= maxRevision) return { status: 409, body: stale };
  const entries = parseWebsiteLosungenUpload(body.base64, body.encoding, year);
  if (!entries) return { status: 400, body: invalidFile };
  return replaceWebsiteLosungenYear(client, departmentId, year, previous, entries);
}

async function removeWebsiteLosungenYear(client: PoolClient, departmentId: string, rawYear: string, body: unknown): Promise<Result> {
  const year = parseYear(rawYear);
  if (year === null) return { status: 400, body: invalidYear };
  if (!exactFields(body, ["expectedRevision"]) || !validRevision(body.expectedRevision)) return { status: 400, body: invalidRequest };
  const previous = await currentMetadata(client, departmentId, year);
  if (!previous.revision && await allowedYear(client, departmentId, rawYear) === null) return { status: 400, body: invalidYear };
  if (previous.revision !== body.expectedRevision) return { status: 409, body: stale };
  if (!previous.entryCount) return { status: 200, body: previous };
  if (previous.revision >= maxRevision) return { status: 409, body: stale };
  return replaceWebsiteLosungenYear(client, departmentId, year, previous, null);
}

export function registerWebsiteLosungen(app: FastifyInstance, operate: Operate) {
  app.get(base, (request, reply) => operate(request, reply, false, async (client, departmentId) =>
    ({ status: 200, body: await readWebsiteLosungenYears(client, departmentId) })));
  app.get(base + "/today", (request, reply) => operate(request, reply, false, async (client, departmentId) =>
    ({ status: 200, body: { day: await readWebsiteLosungenDay(client, departmentId) } })));
  app.put<YearRoute>(base + "/:year", { config, bodyLimit: maxWebsiteLosungenBase64Length + 4096 },
    (request, reply) => operate(request, reply, true, (client, departmentId) =>
      importWebsiteLosungenYear(client, departmentId, request.params.year, request.body)));
  app.delete<YearRoute>(base + "/:year", { config, bodyLimit: 4096 },
    (request, reply) => operate(request, reply, true, (client, departmentId) =>
      removeWebsiteLosungenYear(client, departmentId, request.params.year, request.body)));
}
