import { calendarAppointmentLinkPath } from "@smart-church/contracts";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import { cleanLocalDateTime } from "../../calendar-occurrences.js";
import type { ModuleServerContext } from "../module-sdk.js";
import { websiteCalendarWindow } from "./website-calendar.js";
import {
  listWebsitePublicCalendars, readWebsiteCalendarOccurrencesForReferences,
  type WebsiteCalendarOccurrence, type WebsiteCalendarReference, type WebsiteCalendarWindow,
} from "./website-calendar-occurrences.js";

const base = "/api/modules/church-calendar/website-calendar/editor-occurrences";
const pageSize = 50;
const batchSize = 100;
const scanLimit = 1000;
const maxRevision = 2_147_483_647;
const originalStartPattern = "^(?!0000)\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}$";
const administratorRequired = { error: "Site administrator access is required to edit Website Calendar occurrences." };
const unavailable = { error: "Website Calendar editing is temporarily unavailable." };
const moduleDisabled = { error: "Calendar is disabled for this location." };
const missingOccurrence = { error: "An eligible imported occurrence was not found." };
const stale = { error: "This occurrence customization changed. Reload before saving." };

type Customization = { previewTitle: string | null; previewText: string | null; hidden: boolean; revision: number };
type CustomizationInput = Omit<Customization, "revision"> & { originalStart: string; expectedRevision: number };
type EditorOccurrence = WebsiteCalendarReference & Customization & {
  calendarId: string; calendarName: string; startsAt: string; sourceTitle: string; sourcePath: string;
};
type CacheRow = WebsiteCalendarReference & Customization & {
  calendarId: string; startsAt: string; cursorStart: string; cursorOriginal: string;
};
type EditableSource = { departmentId: string; calendarIds: string[]; window: WebsiteCalendarWindow };
type Site = { module_enabled: boolean; time_zone: string | null; clock: Date };
type Result = { status: number; body: unknown };
type Action = (client: PoolClient, departmentId: string, site: Site) => Promise<Result>;

const cacheSelect = `
  SELECT cache.appointment_id AS "appointmentId",cache.calendar_id AS "calendarId",
         to_char(cache.original_start,'YYYY-MM-DD"T"HH24:MI:SS') AS "originalStart",
         to_char(cache.starts_at,'YYYY-MM-DD"T"HH24:MI:SS') AS "startsAt",
         cache.starts_at::text AS "cursorStart",cache.original_start::text AS "cursorOriginal",
         custom.preview_title AS "previewTitle",custom.preview_text AS "previewText",
         COALESCE(custom.hidden,false) AS hidden,COALESCE(custom.revision,0) AS revision
    FROM church_calendar_website_occurrences cache
    LEFT JOIN church_calendar_website_customizations custom
      ON custom.department_id=cache.department_id AND custom.appointment_id=cache.appointment_id AND custom.original_start=cache.original_start
   WHERE cache.department_id=$1 AND cache.calendar_id=ANY($2::uuid[]) AND cache.starts_at < ($3::date + 1)::timestamp`;

function occurrenceKey(occurrence: WebsiteCalendarReference) {
  return `${occurrence.appointmentId}:${occurrence.originalStart}`;
}

function cachedMatch(cache: CacheRow, current: WebsiteCalendarOccurrence | undefined): current is WebsiteCalendarOccurrence {
  return Boolean(current && current.calendarId === cache.calendarId && current.startsAt === cache.startsAt);
}

async function readEditableSource(client: PoolClient, departmentId: string, site: Site): Promise<EditableSource | null> {
  const { rows: [settings] } = await client.query<{ calendar_ids: string[]; horizon_days: number }>(`
    SELECT calendar_ids,horizon_days FROM church_calendar_website_settings WHERE department_id=$1`, [departmentId]);
  if (!settings?.calendar_ids.length) return null;
  const selected = new Set(settings.calendar_ids);
  const calendars = await listWebsitePublicCalendars(client, departmentId);
  const calendarIds = calendars.filter(calendar => selected.has(calendar.id)).map(calendar => calendar.id);
  return calendarIds.length
    ? { departmentId, calendarIds, window: websiteCalendarWindow(settings.horizon_days, site.time_zone, site.clock) }
    : null;
}

async function readEditorOccurrences(client: PoolClient, source: EditableSource, q: string, offset: number) {
  const occurrences: EditorOccurrence[] = [];
  let cursor: CacheRow | undefined;
  let consumed = 0;
  while (consumed < scanLimit) {
    const { rows }: { rows: CacheRow[] } = await client.query<CacheRow>(`
      ${cacheSelect}
        AND ($4::timestamp IS NULL OR (cache.starts_at,cache.appointment_id,cache.original_start)>($4::timestamp,$5::uuid,$6::timestamp))
      ORDER BY cache.starts_at,cache.appointment_id,cache.original_start LIMIT $7 OFFSET $8`,
    [source.departmentId, source.calendarIds, source.window.through, cursor?.cursorStart ?? null, cursor?.appointmentId ?? null,
      cursor?.cursorOriginal ?? null, batchSize, cursor ? 0 : offset]);
    if (!rows.length) return { occurrences, nextOffset: null };
    const live = await readWebsiteCalendarOccurrencesForReferences(client, source.departmentId, source.calendarIds, source.window, rows);
    const byKey = new Map(live.map(occurrence => [occurrenceKey(occurrence), occurrence]));
    for (const row of rows) {
      const position = offset + consumed;
      consumed += 1;
      const current = byKey.get(occurrenceKey(row));
      if (!cachedMatch(row, current)) continue;
      if (q && ![current.title, current.calendarName, row.previewTitle ?? ""].some(label => label.toLowerCase().includes(q))) continue;
      const sourcePath = calendarAppointmentLinkPath({
        departmentId: source.departmentId, appointmentId: row.appointmentId, originalStartAt: row.originalStart,
        date: current.startsAt.slice(0, 10),
      });
      if (!sourcePath) continue;
      if (occurrences.length === pageSize) return { occurrences, nextOffset: position };
      occurrences.push({
        appointmentId: row.appointmentId, originalStart: row.originalStart, calendarId: current.calendarId, calendarName: current.calendarName,
        startsAt: current.startsAt, sourceTitle: current.title, sourcePath,
        previewTitle: row.previewTitle, previewText: row.previewText, hidden: row.hidden, revision: row.revision,
      });
    }
    if (rows.length < batchSize) return { occurrences, nextOffset: null };
    cursor = rows[rows.length - 1];
  }
  return { occurrences, nextOffset: offset + consumed };
}

function normalizePreview({ previewTitle, previewText, hidden }: CustomizationInput) {
  const title = previewTitle?.trim() || null;
  const text = previewText?.replace(/\r\n?/g, "\n").trim() || null;
  if ((title && /[\x00-\x1f\x7f-\x9f]/.test(title)) || (text && /[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(text))) return null;
  return { previewTitle: title, previewText: text, hidden };
}

async function updateCustomization(
  client: PoolClient, source: EditableSource, appointmentId: string, input: CustomizationInput,
): Promise<Result> {
  if (cleanLocalDateTime(input.originalStart) !== input.originalStart) {
    return { status: 400, body: { error: "Choose a valid original occurrence start." } };
  }
  const preview = normalizePreview(input);
  if (!preview) return { status: 400, body: { error: "Enter valid plain text for the website preview." } };
  const { rows: [cached] } = await client.query<CacheRow>(`
    ${cacheSelect} AND cache.appointment_id=$4 AND cache.original_start=$5::timestamp`,
  [source.departmentId, source.calendarIds, source.window.through, appointmentId, input.originalStart]);
  if (!cached) return { status: 404, body: missingOccurrence };
  const [current] = await readWebsiteCalendarOccurrencesForReferences(client, source.departmentId, source.calendarIds, source.window, [cached]);
  if (!cachedMatch(cached, current)) return { status: 404, body: missingOccurrence };
  if (cached.revision !== input.expectedRevision || cached.revision >= maxRevision) return { status: 409, body: stale };

  // A reset keeps a versioned row so a stale first edit cannot restore discarded changes.
  const { rows: [saved] } = await client.query<Customization>(`
    INSERT INTO church_calendar_website_customizations AS custom
      (department_id,appointment_id,original_start,revision,preview_title,preview_text,hidden)
    VALUES ($1,$2,$3::timestamp,$4+1,$5,$6,$7)
    ON CONFLICT (department_id,appointment_id,original_start) DO UPDATE
      SET revision=EXCLUDED.revision,preview_title=EXCLUDED.preview_title,preview_text=EXCLUDED.preview_text,hidden=EXCLUDED.hidden
    WHERE custom.revision=$4
    RETURNING preview_title AS "previewTitle",preview_text AS "previewText",hidden,revision`,
  [source.departmentId, cached.appointmentId, cached.originalStart, cached.revision, preview.previewTitle, preview.previewText, preview.hidden]);
  return saved ? { status: 200, body: saved } : { status: 409, body: stale };
}

export function registerWebsiteCalendarCustomizations(app: FastifyInstance, context: ModuleServerContext) {
  const { pool, activation, isDatabaseReady, resolveDepartmentId, validateMutation } = context;

  async function handle(request: FastifyRequest, reply: FastifyReply, write: boolean, action: Action) {
    reply.header("Cache-Control", "private, no-store");
    if (!activation.isEnabled() || !pool || !isDatabaseReady()) return reply.code(503).send(unavailable);
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const user = request.authenticatedUser;
    if (!user || user.isServiceUser || request.activeDepartmentRole !== "site_admin") return reply.code(403).send(administratorRequired);
    if (write && !validateMutation(request, reply)) return reply;
    const client = await pool.connect();
    try {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          await client.query(write ? "BEGIN ISOLATION LEVEL REPEATABLE READ" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
          if (write) {
            if (!await context.lockDepartmentForWrite(client, departmentId)) {
              await client.query("ROLLBACK");
              return reply.code(423).send({ error: "This location is read-only." });
            }
            await client.query("SELECT pg_advisory_xact_lock(hashtextextended('website-calendar:' || $1::text,0))", [departmentId]);
          }
          const { rows: [site] } = await client.query<Site>(`
            SELECT 'church-calendar'=ANY(site.enabled_modules) AS module_enabled,site.time_zone,transaction_timestamp() AS clock
              FROM departments site
              JOIN department_memberships membership ON membership.department_id=site.id
              JOIN app_users account ON account.id=membership.user_id
             WHERE site.id=$1 AND membership.user_id=$2 AND membership.role='site_admin'
               AND account.is_enabled AND NOT account.is_service_user
               AND NOT (account.must_change_password AND account.can_change_password)
             ${write ? "FOR SHARE OF site,membership,account" : ""}`, [departmentId, user.id]);
          if (!site || !site.module_enabled) {
            await client.query("ROLLBACK");
            return site ? reply.code(404).send(moduleDisabled) : reply.code(403).send(administratorRequired);
          }
          const result = await action(client, departmentId, site);
          await client.query(result.status < 400 ? "COMMIT" : "ROLLBACK");
          return reply.code(result.status).send(result.body);
        } catch (error) {
          await client.query("ROLLBACK").catch(() => undefined);
          if (!write || (error as { code?: string } | null)?.code !== "40001") throw error;
        }
      }
      return reply.code(409).send(stale);
    } finally {
      client.release();
    }
  }

  app.get<{ Querystring: { q?: string; offset?: number } }>(base, {
    schema: { querystring: {
      type: "object", additionalProperties: false,
      properties: { q: { type: "string", maxLength: 120 }, offset: { type: "integer", minimum: 0, maximum: maxRevision - scanLimit } },
    } },
  }, (request, reply) => handle(request, reply, false, async (client, departmentId, site) => {
    const source = await readEditableSource(client, departmentId, site);
    const q = request.query.q?.trim().toLowerCase() ?? "";
    const body = source ? await readEditorOccurrences(client, source, q, request.query.offset ?? 0) : { occurrences: [], nextOffset: null };
    return { status: 200, body };
  }));

  app.put<{ Params: { appointmentId: string }; Body: CustomizationInput }>(base + "/:appointmentId/customization", {
    config: { realtimeBroadcast: false },
    schema: {
      params: { type: "object", required: ["appointmentId"], properties: { appointmentId: { type: "string", format: "uuid" } } },
      body: {
        type: "object", additionalProperties: false,
        required: ["originalStart", "expectedRevision", "previewTitle", "previewText", "hidden"],
        properties: {
          originalStart: { type: "string", pattern: originalStartPattern },
          expectedRevision: { type: "integer", minimum: 0, maximum: maxRevision },
          previewTitle: { anyOf: [{ type: "string", maxLength: 160 }, { type: "null" }] },
          previewText: { anyOf: [{ type: "string", maxLength: 2000 }, { type: "null" }] },
          hidden: { type: "boolean" },
        },
      },
    },
  }, (request, reply) => handle(request, reply, true, async (client, departmentId, site) => {
    const source = await readEditableSource(client, departmentId, site);
    return source ? updateCustomization(client, source, request.params.appointmentId, request.body)
      : { status: 404, body: missingOccurrence };
  }));
}
