import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { beginWebsiteAudit } from "../website-pages/website-audit-context.js";
import { addDays, localDateTime, startOfDay } from "../../calendar-occurrences.js";
import { appointmentWallTime, canonicalTimeZone } from "../../calendar-time.js";
import {
  listWebsitePublicCalendars, readWebsiteCalendarOccurrences, type WebsiteCalendarWindow,
} from "./website-calendar-occurrences.js";
import { isWebsiteCalendarTopicKey, normalizeWebsiteCalendarTopicKey, type WebsiteCalendarTopicChoice } from "./website-calendar-topics.js";

const base = "/api/modules/church-calendar/website-calendar";
const importInterval = "30 minutes";
const dueBatchSize = 50;
const writeBatchSize = 250;
const maxRevision = 2_147_483_647;
const revisionRule = { type: "integer", minimum: 0, maximum: maxRevision } as const;
const settingsFields = {
  expectedRevision: revisionRule,
  title: { type: "string", minLength: 1, maxLength: 120 },
  calendarIds: { type: "array", items: { type: "string", format: "uuid" }, maxItems: 100 },
  horizonDays: { type: "integer", minimum: 1, maximum: 366 },
  displayLimit: { type: "integer", minimum: 1, maximum: 100 },
  enabled: { type: "boolean" },
} as const;

const administratorRequired = { error: "Site administrator access is required to manage Website Calendar." };
const moduleDisabled = { error: "Calendar is disabled for this location." };
const unavailable = { error: "Website Calendar is temporarily unavailable." };
const stale = { error: "Website Calendar settings changed. Reload before saving." };
const pageDisabled = { error: "Enable Website Calendar before importing appointments." };
const invalidCalendars = { error: "Choose calendars with an active public feed at this location." };
const invalidTopics = { error: "Choose valid Website Calendar topics." };

type Revision = { expectedRevision: number };
type Preferences = {
  title: string; calendarIds: string[]; horizonDays: number; displayLimit: number; enabled: boolean;
  showRegistrationLinks: boolean; showAppointmentImages: boolean; topicKeys: string[];
};
type PublicationPreferences = "showRegistrationLinks" | "showAppointmentImages" | "topicKeys";
type PreferencesInput = Omit<Preferences, PublicationPreferences> & Partial<Pick<Preferences, PublicationPreferences>>;
type SavedSettings = Preferences & {
  pageId: string; revision: number; lastImportAt: Date | null; nextImportAt: Date | null; importComplete: boolean | null;
};
type Settings = Omit<SavedSettings, "pageId"> & { pageId: string | null };
type AdminAccess = { pool: Pool; departmentId: string; userId: string };
type Change = { mode: "settings"; settings: PreferencesInput } | { mode: "import" };
type Site = { module_enabled: boolean; time_zone: string | null; clock: Date };
type Calendar = { id: string; name: string };
type DueImport = { department_id: string; due_at: string };
type WorkerContext = Pick<ModuleServerContext, "pool" | "activation" | "isDatabaseReady" | "lockDepartmentForWrite">;

const columns = `page_id AS "pageId",revision,title,calendar_ids AS "calendarIds",horizon_days AS "horizonDays",
  display_limit AS "displayLimit",enabled,show_registration_links AS "showRegistrationLinks",
  show_appointment_images AS "showAppointmentImages",website_tag_keys AS "topicKeys",
  last_import_at AS "lastImportAt",next_import_at AS "nextImportAt",import_complete AS "importComplete"`;
const emptySettings: Settings = {
  pageId: null, revision: 0, title: "Church Calendar", calendarIds: [], horizonDays: 90, displayLimit: 20, enabled: false,
  showRegistrationLinks: false, showAppointmentImages: false, topicKeys: [], lastImportAt: null, nextImportAt: null, importComplete: null,
};

export function websiteCalendarWindow(horizonDays: number, timeZone: string | null, clock: Date): WebsiteCalendarWindow {
  const zone = canonicalTimeZone(timeZone) ?? "UTC";
  const from = appointmentWallTime(clock.getTime(), zone).slice(0, 10);
  return { from, through: localDateTime(addDays(startOfDay(from), horizonDays - 1)).slice(0, 10), timeZone: zone };
}

async function readSettings(client: PoolClient, departmentId: string, lock = false): Promise<Settings> {
  const { rows: [settings] } = await client.query<SavedSettings>(
    `SELECT ${columns} FROM church_calendar_website_settings WHERE department_id=$1${lock ? " FOR UPDATE" : ""}`, [departmentId],
  );
  return settings ?? emptySettings;
}

async function readAuthority(client: PoolClient, { departmentId, userId }: AdminAccess, write: boolean) {
  const { rows: [site] } = await client.query<Site>(`
    SELECT 'church-calendar'=ANY(site.enabled_modules) AS module_enabled,site.time_zone,transaction_timestamp() AS clock
      FROM departments site
      JOIN department_memberships membership ON membership.department_id=site.id
      JOIN app_users account ON account.id=membership.user_id
     WHERE site.id=$1 AND membership.user_id=$2 AND membership.role='site_admin'
       AND account.is_enabled AND NOT account.is_service_user
       AND NOT (account.must_change_password AND account.can_change_password)
     ${write ? "FOR SHARE OF site,membership,account" : ""}`, [departmentId, userId]);
  return site;
}

async function lockWebsiteCalendar(client: PoolClient, departmentId: string, wait: boolean) {
  if (wait) {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('website-calendar:' || $1::text,0))", [departmentId]);
    return true;
  }
  const { rows: [lock] } = await client.query<{ acquired: boolean }>(
    "SELECT pg_try_advisory_xact_lock(hashtextextended('website-calendar:' || $1::text,0)) AS acquired", [departmentId],
  );
  return lock?.acquired === true;
}

function sameOrder(current: readonly string[], desired: readonly string[]) {
  return current.length === desired.length && current.every((id, index) => id === desired[index]);
}

async function listTopicChoices(client: PoolClient, departmentId: string) {
  const { rows } = await client.query<WebsiteCalendarTopicChoice>(`
    SELECT tag_key AS key,name FROM church_calendar_tag_definitions
     WHERE department_id=$1 ORDER BY lower(name),tag_key`, [departmentId]);
  return rows.filter(topic => isWebsiteCalendarTopicKey(topic.key));
}

async function saveSettings(client: PoolClient, departmentId: string, current: Settings, desired: Preferences) {
  const args = [departmentId, desired.title, desired.calendarIds, desired.horizonDays, desired.displayLimit, desired.enabled,
    desired.showRegistrationLinks, desired.showAppointmentImages, desired.topicKeys];
  const { rows: [settings] } = current.pageId
    ? await client.query<SavedSettings>(`
        UPDATE church_calendar_website_settings SET title=$2,calendar_ids=$3,horizon_days=$4,display_limit=$5,enabled=$6,
          show_registration_links=$7,show_appointment_images=$8,website_tag_keys=$9,revision=revision+1,
          next_import_at=CASE WHEN NOT $6 THEN NULL WHEN NOT enabled OR $11 THEN statement_timestamp() ELSE next_import_at END
         WHERE department_id=$1 AND revision=$10 RETURNING ${columns}`,
      [...args, current.revision, current.horizonDays !== desired.horizonDays || !sameOrder(current.calendarIds, desired.calendarIds)])
    : await client.query<SavedSettings>(`
        INSERT INTO church_calendar_website_settings(
          department_id,title,calendar_ids,horizon_days,display_limit,enabled,show_registration_links,show_appointment_images,
          website_tag_keys,page_id,revision,next_import_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,1,CASE WHEN $6 THEN statement_timestamp() END)
        ON CONFLICT (department_id) DO NOTHING RETURNING ${columns}`, [...args, randomUUID()]);
  return settings;
}

async function settingsResponse(
  client: PoolClient, departmentId: string, settings: Settings, calendars: Calendar[], topics: WebsiteCalendarTopicChoice[],
) {
  const approved = new Set(settings.calendarIds);
  const eligible = calendars.filter(calendar => approved.has(calendar.id)).map(calendar => calendar.id);
  const { rows: [cache] } = eligible.length
    ? await client.query<{ count: number }>(`
      SELECT count(*)::int AS count FROM church_calendar_website_occurrences WHERE department_id=$1 AND calendar_id=ANY($2::uuid[])`,
    [departmentId, eligible])
    : { rows: [] };
  return { ...settings, occurrenceCount: cache?.count ?? 0, calendars, topics };
}

async function refreshWebsiteCalendar(client: PoolClient, departmentId: string, settings: Settings, site: Site) {
  const window = websiteCalendarWindow(settings.horizonDays, site.time_zone, site.clock);
  const { complete, occurrences } = await readWebsiteCalendarOccurrences(client, departmentId, settings.calendarIds, window);
  for (let offset = 0; offset < occurrences.length; offset += writeBatchSize) {
    await client.query(`
      INSERT INTO church_calendar_website_occurrences AS cached(department_id,appointment_id,original_start,calendar_id,starts_at,projected)
      SELECT $1,(entry->>'appointmentId')::uuid,(entry->>'originalStart')::timestamp,
             (entry->>'calendarId')::uuid,(entry->>'startsAt')::timestamp,entry
        FROM jsonb_array_elements($2::jsonb) AS occurrence(entry)
      ON CONFLICT (department_id,appointment_id,original_start) DO UPDATE
        SET calendar_id=EXCLUDED.calendar_id,starts_at=EXCLUDED.starts_at,projected=EXCLUDED.projected
      WHERE (cached.calendar_id,cached.starts_at,cached.projected)
        IS DISTINCT FROM (EXCLUDED.calendar_id,EXCLUDED.starts_at,EXCLUDED.projected)`,
    [departmentId, JSON.stringify(occurrences.slice(offset, offset + writeBatchSize))]);
  }
  // A partial expansion does not establish that a missing occurrence should be removed.
  if (complete) {
    await client.query(`
      DELETE FROM church_calendar_website_occurrences cached WHERE cached.department_id=$1
        AND NOT EXISTS (SELECT 1 FROM unnest($2::uuid[],$3::timestamp[]) AS found(appointment_id,original_start)
                        WHERE found.appointment_id=cached.appointment_id AND found.original_start=cached.original_start)`,
    [departmentId, occurrences.map(row => row.appointmentId), occurrences.map(row => row.originalStart)]);
  }
  const { rows: [saved] } = await client.query<SavedSettings>(`
    UPDATE church_calendar_website_settings SET last_import_at=statement_timestamp(),
      next_import_at=statement_timestamp()+interval '${importInterval}',import_complete=$2
     WHERE department_id=$1 RETURNING ${columns}`, [departmentId, complete]);
  if (!saved) throw new Error("Website Calendar settings disappeared while importing appointments.");
  return saved;
}

function isSerializationFailure(error: unknown) {
  return (error as { code?: string } | null)?.code === "40001";
}

export function registerWebsiteCalendarSettings(app: FastifyInstance, context: ModuleServerContext) {
  const { pool, activation, isDatabaseReady, resolveDepartmentId, validateMutation } = context;

  async function adminScope(request: FastifyRequest, reply: FastifyReply): Promise<AdminAccess | null> {
    reply.header("Cache-Control", "private, no-store");
    if (!activation.isEnabled() || !pool || !isDatabaseReady()) {
      reply.code(503).send(unavailable);
      return null;
    }
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return null;
    const user = request.authenticatedUser;
    if (!user || user.isServiceUser || request.activeDepartmentRole !== "site_admin") {
      reply.code(403).send(administratorRequired);
      return null;
    }
    return { pool, departmentId, userId: user.id };
  }

  async function mutate(request: FastifyRequest, reply: FastifyReply, expectedRevision: number, change: Change) {
    const access = await adminScope(request, reply);
    if (!access || !validateMutation(request, reply)) return reply;
    const { departmentId } = access;
    const client = await access.pool.connect();
    const reject = async (status: number, body: { error: string }) => {
      await client.query("ROLLBACK");
      return reply.code(status).send(body);
    };

    try {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
          if (!await context.lockDepartmentForWrite(client, departmentId)) {
            return await reject(423, { error: "This location is read-only." });
          }
          await lockWebsiteCalendar(client, departmentId, true);
          const site = await readAuthority(client, access, true);
          if (!site) return await reject(403, administratorRequired);
          if (!site.module_enabled) return await reject(404, moduleDisabled);
          await beginWebsiteAudit(client, departmentId, access.userId);
          const current = await readSettings(client, departmentId, true);
          if (current.revision !== expectedRevision) return await reject(409, stale);
          const calendars = await listWebsitePublicCalendars(client, departmentId);
          const topics = await listTopicChoices(client, departmentId);
          let saved = current;
          if (change.mode === "import") {
            if (!current.pageId || !current.enabled) return await reject(409, pageDisabled);
            saved = await refreshWebsiteCalendar(client, departmentId, current, site);
          } else {
            const topicKeys = change.settings.topicKeys?.map(normalizeWebsiteCalendarTopicKey).filter(key => key !== null);
            if (change.settings.topicKeys && topicKeys?.length !== change.settings.topicKeys.length) return await reject(400, invalidTopics);
            const desired = {
              ...change.settings, title: change.settings.title.trim(),
              calendarIds: change.settings.calendarIds.map(id => id.toLowerCase()),
              showRegistrationLinks: change.settings.showRegistrationLinks ?? current.showRegistrationLinks,
              showAppointmentImages: change.settings.showAppointmentImages ?? current.showAppointmentImages,
              topicKeys: topicKeys ?? current.topicKeys,
            };
            if (!desired.title || desired.title.includes("\0")) return await reject(400, { error: "Enter a title for Website Calendar." });
            if (new Set(desired.calendarIds).size !== desired.calendarIds.length) {
              return await reject(400, { error: "Choose each public calendar only once." });
            }
            const eligible = new Set([...calendars.map(calendar => calendar.id), ...current.calendarIds]);
            if (desired.calendarIds.some(id => !eligible.has(id))) return await reject(400, invalidCalendars);
            if (new Set(desired.topicKeys).size !== desired.topicKeys.length) {
              return await reject(400, { error: "Choose each Website Calendar topic only once." });
            }
            const eligibleTopics = new Set([...topics.map(topic => topic.key), ...current.topicKeys]);
            if (desired.topicKeys.some(key => !eligibleTopics.has(key))) {
              return await reject(400, { error: "Choose Website Calendar topics from this location." });
            }
            if (!current.pageId || !sameOrder(current.calendarIds, desired.calendarIds) || current.title !== desired.title
                || current.horizonDays !== desired.horizonDays || current.displayLimit !== desired.displayLimit
                || current.enabled !== desired.enabled || current.showRegistrationLinks !== desired.showRegistrationLinks
                || current.showAppointmentImages !== desired.showAppointmentImages
                || !sameOrder(current.topicKeys, desired.topicKeys)) {
              if (current.revision >= maxRevision) return await reject(409, stale);
              const changed = await saveSettings(client, departmentId, current, desired);
              if (!changed) return await reject(409, stale);
              saved = changed;
            }
          }
          const result = await settingsResponse(client, departmentId, saved, calendars, topics);
          await client.query("COMMIT");
          return result;
        } catch (error) {
          await client.query("ROLLBACK").catch(() => undefined);
          if (!isSerializationFailure(error)) throw error;
        }
      }
      return reply.code(409).send(stale);
    } finally {
      client.release();
    }
  }

  app.get(base + "/settings", async (request, reply) => {
    const access = await adminScope(request, reply);
    if (!access) return reply;
    const client = await access.pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const site = await readAuthority(client, access, false);
      if (!site || !site.module_enabled) {
        await client.query("ROLLBACK");
        return site ? reply.code(404).send(moduleDisabled) : reply.code(403).send(administratorRequired);
      }
      const settings = await readSettings(client, access.departmentId);
      const calendars = await listWebsitePublicCalendars(client, access.departmentId);
      const topics = await listTopicChoices(client, access.departmentId);
      const result = await settingsResponse(client, access.departmentId, settings, calendars, topics);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.put<{ Body: Revision & PreferencesInput }>(base + "/settings", {
    config: { realtimeBroadcast: false },
    schema: { body: {
      type: "object", additionalProperties: false, required: Object.keys(settingsFields),
      properties: {
        ...settingsFields, showRegistrationLinks: { enum: [true, false] }, showAppointmentImages: { enum: [true, false] },
        topicKeys: { type: "array", maxItems: 100, items: { type: "string" } },
      },
    } },
    preValidation: async (request, reply) => {
      const keys = request.body?.topicKeys;
      if (keys !== undefined && (!Array.isArray(keys) || keys.some(key => typeof key !== "string"))) {
        return reply.code(400).send(invalidTopics);
      }
    },
  }, (request, reply) => {
    const { expectedRevision, ...settings } = request.body;
    return mutate(request, reply, expectedRevision, { mode: "settings", settings });
  });
  app.post<{ Body: Revision }>(base + "/import", {
    config: { realtimeBroadcast: false },
    schema: { body: { type: "object", additionalProperties: false, required: ["expectedRevision"], properties: { expectedRevision: revisionRule } } },
  }, (request, reply) => mutate(request, reply, request.body.expectedRevision, { mode: "import" }));
}

export async function runDueWebsiteCalendarImports(context: WorkerContext, onError?: (error: unknown, departmentId: string) => void) {
  const { pool, activation, isDatabaseReady, lockDepartmentForWrite } = context;
  if (!pool || !activation.isEnabled() || !isDatabaseReady()) return;
  let cursor: DueImport | undefined;
  for (;;) {
    const { rows }: { rows: DueImport[] } = await pool.query<DueImport>(`
      SELECT settings.department_id,settings.next_import_at::text AS due_at
        FROM church_calendar_website_settings settings
        JOIN departments site ON site.id=settings.department_id AND 'church-calendar'=ANY(site.enabled_modules)
       WHERE settings.enabled AND settings.next_import_at<=now()
         AND ($1::timestamptz IS NULL OR (settings.next_import_at,settings.department_id)>($1::timestamptz,$2::uuid))
       ORDER BY settings.next_import_at,settings.department_id LIMIT $3`, [cursor?.due_at ?? null, cursor?.department_id ?? null, dueBatchSize]);
    for (const candidate of rows) {
      cursor = candidate;
      const departmentId = candidate.department_id;
      const client = await pool.connect();
      try {
        await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
        if (!await lockDepartmentForWrite(client, departmentId) || !await lockWebsiteCalendar(client, departmentId, false)) {
          await client.query("ROLLBACK");
          continue;
        }
        const { rows: [site] } = await client.query<Site>(`
          SELECT true AS module_enabled,time_zone,transaction_timestamp() AS clock FROM departments
           WHERE id=$1 AND 'church-calendar'=ANY(enabled_modules) FOR SHARE`, [departmentId]);
        if (site) {
          const { rows: [settings] } = await client.query<SavedSettings>(`
            SELECT ${columns} FROM church_calendar_website_settings
             WHERE department_id=$1 AND enabled AND next_import_at=$2::timestamptz AND next_import_at<=now() FOR UPDATE`,
          [departmentId, candidate.due_at]);
          if (settings) await refreshWebsiteCalendar(client, departmentId, settings, site);
        }
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        if (!isSerializationFailure(error)) onError?.(error, departmentId);
      } finally {
        client.release();
      }
    }
    if (rows.length < dueBatchSize) return;
  }
}
