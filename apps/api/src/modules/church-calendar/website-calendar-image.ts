import type { FastifyInstance } from "fastify";
import type { Pool, PoolClient } from "pg";
import { cleanLocalDateTime } from "../../calendar-occurrences.js";
import type { ModuleServerContext } from "../module-sdk.js";
import { calendarImageContentMatches } from "./appointment-image-upload.js";
import { defaultCalendarImageMetadata, normalizeCalendarImageMetadata, type CalendarImageMetadata } from "./image-metadata.js";
import { readWebsiteCalendarOccurrencesForReferences } from "./website-calendar-occurrences.js";
import { websiteCalendarWindow } from "./website-calendar.js";

const imageLimit = 1_048_576;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const wallTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;

export type WebsiteCalendarImageMetadata = Omit<CalendarImageMetadata, "sourceUrl">;
type StoredImage = { contentType: string; content: Buffer };
type ImageSlot = {
  departmentId: string; calendarId: string; startsAt: string;
  timeZone: string | null; horizonDays: number; clock: Date;
};

/** Add image details only to occurrences already authorized by the public Calendar reader. */
export async function readWebsiteCalendarImageMetadata(
  client: PoolClient, departmentId: string, appointmentIds: readonly string[],
): Promise<Map<string, WebsiteCalendarImageMetadata>> {
  if (!appointmentIds.length) return new Map();
  const { rows } = await client.query<{ id: string; contentType: string; prefix: Buffer; metadata: unknown }>(
    `SELECT appointment_id AS id,content_type AS "contentType",substring(content FROM 1 FOR 12) AS prefix,
              jsonb_build_object('sourceUrl','','altText',image_metadata->'altText','credit',image_metadata->'credit',
                'focalX',image_metadata->'focalX','focalY',image_metadata->'focalY','aiGenerated',image_metadata->'aiGenerated') AS metadata
         FROM church_calendar_appointment_images
        WHERE department_id=$1 AND appointment_id=ANY($2::uuid[]) AND octet_length(content) BETWEEN 1 AND $3`,
    [departmentId, appointmentIds, imageLimit],
  );
  const result = new Map<string, WebsiteCalendarImageMetadata>();
  for (const image of rows) {
    if (!calendarImageContentMatches(image.contentType, image.prefix)) continue;
    const { altText, credit, focalX, focalY, aiGenerated } = normalizeCalendarImageMetadata(image.metadata) ?? defaultCalendarImageMetadata;
    result.set(image.id, { altText, credit, focalX, focalY, aiGenerated });
  }
  return result;
}

async function readAuthorizedImage(
  client: PoolClient, pageId: string, appointmentId: string, originalStart: string,
): Promise<StoredImage | null> {
  const { rows: [slot] } = await client.query<ImageSlot>(
    `SELECT page.department_id AS "departmentId",cached.calendar_id AS "calendarId",
              to_char(cached.starts_at,'YYYY-MM-DD"T"HH24:MI:SS.US') AS "startsAt",
              site.time_zone AS "timeZone",page.horizon_days AS "horizonDays",now() AS clock
         FROM church_calendar_website_settings page JOIN departments site ON site.id=page.department_id
         JOIN church_calendar_website_occurrences cached
           ON cached.department_id=page.department_id AND cached.calendar_id=ANY(page.calendar_ids)
         LEFT JOIN church_calendar_website_customizations custom
           ON custom.department_id=cached.department_id AND custom.appointment_id=cached.appointment_id
          AND custom.original_start=cached.original_start
        WHERE page.page_id=$1 AND page.enabled AND page.show_appointment_images AND 'church-calendar'=ANY(site.enabled_modules)
          AND cached.appointment_id=$2 AND cached.original_start=$3::timestamp AND custom.hidden IS DISTINCT FROM TRUE`,
    [pageId, appointmentId, originalStart],
  );
  if (!slot) return null;

  const window = websiteCalendarWindow(slot.horizonDays, slot.timeZone, slot.clock);
  const [live] = await readWebsiteCalendarOccurrencesForReferences(client, slot.departmentId, [slot.calendarId], window,
    [{ appointmentId, originalStart }]);
  if (live?.calendarId !== slot.calendarId || live.startsAt + ".000000" !== slot.startsAt) return null;

  const { rows: [image] } = await client.query<StoredImage>(
    `SELECT content_type AS "contentType",content FROM church_calendar_appointment_images
        WHERE department_id=$1 AND appointment_id=$2 AND octet_length(content) BETWEEN 1 AND $3`,
    [slot.departmentId, appointmentId, imageLimit],
  );
  return image && calendarImageContentMatches(image.contentType, image.content) ? image : null;
}

async function readImage(pool: Pool, pageId: string, appointmentId: string, originalStart: string) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const image = await readAuthorizedImage(client, pageId, appointmentId, originalStart);
    await client.query("COMMIT");
    return image;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export function registerPublicWebsiteCalendarImage(
  app: FastifyInstance, context: Pick<ModuleServerContext, "pool" | "isDatabaseReady" | "activation">,
) {
  app.get<{ Params: { pageId: string; appointmentId: string }; Querystring: { originalStart?: string } }>(
    "/api/public/church-calendar/website-calendar/:pageId/images/:appointmentId", async (request, reply) => {
      reply.header("Cache-Control", "no-store").header("X-Content-Type-Options", "nosniff").header("Referrer-Policy", "no-referrer");
      const unavailable = () => reply.code(404).type("text/plain; charset=utf-8").send("This calendar image is unavailable.");
      const { pool, activation, isDatabaseReady } = context;
      const { pageId, appointmentId } = request.params;
      const { originalStart } = request.query;
      if (!pool || !isDatabaseReady() || !activation.isEnabled() || !uuid.test(pageId) || !uuid.test(appointmentId)
        || typeof originalStart !== "string" || !wallTime.test(originalStart) || cleanLocalDateTime(originalStart) !== originalStart) {
        return unavailable();
      }
      try {
        const image = await readImage(pool, pageId.toLowerCase(), appointmentId.toLowerCase(), originalStart);
        return image ? reply.type(image.contentType).header("Content-Disposition", "inline").send(image.content) : unavailable();
      } catch (error) {
        request.log.error({ err: error }, "Could not read the public Website Calendar image.");
        return unavailable();
      }
    },
  );
}
