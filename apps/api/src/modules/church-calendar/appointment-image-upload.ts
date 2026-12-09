import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { calendarImageMetadataSchema, defaultCalendarImageMetadata, normalizeCalendarImageMetadata, type CalendarImageMetadata } from "./image-metadata.js";

const imageLimit = 1_048_576;
export const calendarImageUploadBodyLimit = 1_500_000;
export const calendarImageTypes = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;
type CalendarImageType = typeof calendarImageTypes[number];

export type CalendarImageUpload = { filename: string; contentType: string; data: string; metadata?: CalendarImageMetadata };
type CalendarUploadedImage = { filename: string; contentType: CalendarImageType; content: Buffer; metadata: CalendarImageMetadata };

export const calendarImageUploadSchema = {
  type: "object", additionalProperties: false, required: ["filename", "contentType", "data"],
  properties: {
    filename: { type: "string", minLength: 1, maxLength: 180 },
    contentType: { type: "string", enum: calendarImageTypes },
    data: { type: "string", minLength: 4, maxLength: 4 * Math.ceil(imageLimit / 3) },
    metadata: calendarImageMetadataSchema,
  },
} as const;

export function calendarImageContentMatches(contentType: string, bytes: Buffer): contentType is CalendarImageType {
  if (!bytes.length || bytes.length > imageLimit) return false;
  switch (contentType) {
    case "image/jpeg": return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case "image/png": return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    case "image/gif": return bytes.subarray(0, 3).toString("ascii") === "GIF";
    case "image/webp": return bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP";
    default: return false;
  }
}

export function parseCalendarImageUpload(upload: CalendarImageUpload): CalendarUploadedImage | string {
  const metadata = upload.metadata ? normalizeCalendarImageMetadata(upload.metadata) : defaultCalendarImageMetadata;
  if (!metadata) return "Use plain image credit and alternative text and an HTTP or HTTPS source link without credentials.";
  const cleanName = upload.filename.replace(/[\\/\u0000-\u001f\u007f]/g, "_").trim();
  const filename = Array.from(Buffer.from(cleanName, "utf8").toString("utf8")).slice(0, 180).join("") || "appointment-image";
  const data = upload.data;
  if (data.trim() !== data || !/^[A-Za-z0-9+/]*={0,2}$/.test(data) || data.length % 4 !== 0) return "The image data is invalid.";
  const content = Buffer.from(data, "base64");
  if (!content.length || content.length > imageLimit) return "Appointment images must be 1 MiB or smaller.";
  const { contentType } = upload;
  if (!calendarImageContentMatches(contentType, content)) return "The file contents do not match the selected image type.";
  return { filename, contentType, content, metadata };
}

export function calendarImageContentDisposition(filename: string) {
  const fallback = filename.replace(/[^ -~]|["\\]/g, "_");
  const encoded = encodeURIComponent(filename).replace(/[!'()*]/g, character => "%" + character.charCodeAt(0).toString(16).toUpperCase());
  return `inline; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

export async function storeCalendarAppointmentImage(db: Pick<PoolClient, "query">, options: {
  appointmentId: string; departmentId: string; actorId: string; image: CalendarUploadedImage;
}) {
  const { appointmentId, departmentId, actorId, image } = options;
  await db.query(
    `INSERT INTO church_calendar_appointment_images(appointment_id,department_id,content_type,filename,content,uploaded_by,image_metadata,revision)
     VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8)
     ON CONFLICT(appointment_id) DO UPDATE SET department_id=EXCLUDED.department_id,content_type=EXCLUDED.content_type,
       filename=EXCLUDED.filename,content=EXCLUDED.content,uploaded_by=EXCLUDED.uploaded_by,updated_at=now(),
       image_metadata=EXCLUDED.image_metadata,revision=EXCLUDED.revision`,
    [appointmentId, departmentId, image.contentType, image.filename, image.content, actorId, JSON.stringify(image.metadata), randomUUID()],
  );
}
