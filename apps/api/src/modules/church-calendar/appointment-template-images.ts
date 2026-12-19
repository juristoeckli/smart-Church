import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { calendarImageContentMatches, parseCalendarImageUpload, type CalendarImageUpload } from "./appointment-image-upload.js";
import { defaultCalendarImageMetadata, normalizeCalendarImageMetadata } from "./image-metadata.js";

type ImageContent = Exclude<ReturnType<typeof parseCalendarImageUpload>, string>;
type ImageChange = { image?: ImageContent | null } | { problem: { status: number; body: { error: string } } };
export type TemplateImageFields = { filename: string; contentType: string; metadata: unknown; revision: string };

export function templateImageDetails(row?: TemplateImageFields | null) {
  return row ? { ...row, metadata: normalizeCalendarImageMetadata(row.metadata) ?? defaultCalendarImageMetadata } : null;
}

export async function prepareTemplateImage(
  client: PoolClient, departmentId: string, calendarId: string, image?: CalendarImageUpload | null, sourceAppointmentId?: string,
): Promise<ImageChange> {
  if (sourceAppointmentId !== undefined) {
    if (image !== undefined) {
      return { problem: { status: 400, body: { error: "Choose an image upload or copy an appointment image." } } };
    }
    const { rows: [source] } = await client.query<Omit<ImageContent, "metadata"> & { metadata: unknown }>(
      `SELECT image.filename,image.content_type AS "contentType",image.content,image.image_metadata AS metadata
         FROM church_calendar_appointments appointment
         JOIN church_calendar_appointment_images image
           ON image.appointment_id=appointment.id AND image.department_id=appointment.department_id
        WHERE appointment.department_id=$1 AND appointment.calendar_id=$2 AND appointment.id=$3
          AND appointment.archived_at IS NULL FOR SHARE OF appointment,image`,
      [departmentId, calendarId, sourceAppointmentId],
    );
    if (!source || !calendarImageContentMatches(source.contentType, source.content)) {
      return { problem: { status: 404, body: { error: "No saved image was found for this appointment in the editable calendar." } } };
    }
    return { image: { ...source, metadata: normalizeCalendarImageMetadata(source.metadata) ?? defaultCalendarImageMetadata } };
  }
  if (!image) return { image };
  const parsed = parseCalendarImageUpload(image);
  return typeof parsed === "string" ? { problem: { status: 400, body: { error: parsed } } } : { image: parsed };
}

export async function storeTemplateImage(client: PoolClient, departmentId: string, templateId: string, image?: ImageContent | null) {
  if (image === null) {
    await client.query("DELETE FROM church_calendar_appointment_template_images WHERE department_id=$1 AND template_id=$2",
      [departmentId, templateId]);
    return null;
  }
  const projection = 'filename,content_type AS "contentType",image_metadata AS metadata,revision';
  if (image === undefined) {
    const { rows: [current] } = await client.query<TemplateImageFields>(
      `SELECT ${projection} FROM church_calendar_appointment_template_images WHERE department_id=$1 AND template_id=$2`,
      [departmentId, templateId],
    );
    return templateImageDetails(current);
  }
  const revision = randomUUID();
  await client.query(
    `INSERT INTO church_calendar_appointment_template_images (department_id,template_id,filename,content_type,content,image_metadata,revision)
       VALUES($1,$2,$3,$4,$5,$6::jsonb,$7)
       ON CONFLICT(template_id) DO UPDATE SET filename=EXCLUDED.filename,content_type=EXCLUDED.content_type,
         content=EXCLUDED.content,image_metadata=EXCLUDED.image_metadata,revision=EXCLUDED.revision`,
    [departmentId, templateId, image.filename, image.contentType, image.content, JSON.stringify(image.metadata), revision],
  );
  return { filename: image.filename, contentType: image.contentType, metadata: image.metadata, revision };
}
