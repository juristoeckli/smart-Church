import { randomUUID } from "node:crypto";
import { parseCalendarTemplateCreationSettings, parseCalendarTemplateTiming } from "@smart-church/contracts";
import { calendarOwningGroupVisibleSql } from "./appointment-audience.js";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import { canReadPrivateContactDetails } from "../../location-grants.js";
import type { ModuleServerContext } from "../module-sdk.js";
import { calendarDescriptionForWrite, calendarDescriptionProperties, effectiveCalendarDescription,
  normalizeCalendarDescription, type CalendarDescriptionInput } from "./appointment-description.js";
import { filterTemplateCreationSettings, validateTemplateCreationSettings } from "./appointment-template-creation-access.js";
import { calendarImageContentDisposition, calendarImageUploadBodyLimit, calendarImageUploadSchema,
  type CalendarImageUpload } from "./appointment-image-upload.js";
import { prepareTemplateImage, storeTemplateImage, templateImageDetails, type TemplateImageFields } from "./appointment-template-images.js";
import { captureTemplateSeriesAdjustments } from "./appointment-template-series.js";

type CalendarScope = "community" | "group" | "personal";
type TemplateInput = {
  name: string; title: string; subtitle?: string; place?: string; url?: string;
  internalOnly?: boolean; tags?: string[]; responsibleContactId?: string | null; creationSettings?: unknown; timing?: unknown;
  image?: CalendarImageUpload | null;
} & CalendarDescriptionInput;
type CalendarAuthorization = (request: FastifyRequest, scope: CalendarScope, ownerId: string | null) => boolean;
const uuid = { type: "string", format: "uuid" };
const calendarParams = { type: "object", additionalProperties: false, required: ["id"], properties: { id: uuid } };
const templateParams = { type: "object", additionalProperties: false, required: ["id", "templateId"], properties: { id: uuid, templateId: uuid } };
const bodySchema = { type: "object", additionalProperties: false, required: ["name", "title"], properties: {
  name: { type: "string", minLength: 1, maxLength: 120 }, title: { type: "string", minLength: 1, maxLength: 160 },
  subtitle: { type: "string", maxLength: 240 }, ...calendarDescriptionProperties,
  place: { type: "string", maxLength: 200 }, url: { type: "string", maxLength: 1000 },
  internalOnly: { type: "boolean" }, tags: { type: "array", maxItems: 30, items: { type: "string", maxLength: 40 } },
  responsibleContactId: { type: ["string", "null"], format: "uuid" },
  creationSettings: { type: "object", maxProperties: 3 },
  timing: { type: ["object", "null"], maxProperties: 5 },
  image: { anyOf: [calendarImageUploadSchema, { type: "null" }] },
} };
const createBodySchema = { ...bodySchema, properties: { ...bodySchema.properties, sourceAppointmentId: uuid, timingSourceAppointmentId: uuid } };
const updateBodySchema = { ...bodySchema, properties: { ...bodySchema.properties, sourceAppointmentId: false, timingSourceAppointmentId: false } };
const fields = `id,name,title,subtitle,description,description_markdown AS "descriptionMarkdown",place,url,internal_only AS "internalOnly",tags`;
type TemplatePerson = { id: string; name: string };
type TemplateLocation = { departmentId: string; calendarId: string; calendarScope: CalendarScope };
type StoredTemplate = { id: string; creation_settings: unknown; timing: unknown; internalOnly: boolean; image?: TemplateImageFields | null } & Record<string, unknown>;

function canReadTemplatePerson(request: FastifyRequest) {
  return canReadPrivateContactDetails(request.activeDepartmentRole ?? null, request.activeDepartmentPermissions ?? null);
}

async function templatePerson(db: Pick<PoolClient, "query">, departmentId: string, id?: string | null, lock = false) {
  if (!id) return null;
  const { rows: [person] } = await db.query<TemplatePerson>(`SELECT id,concat_ws(' ',first_name,last_name) AS name
    FROM contacts WHERE department_id=$1 AND id=$2 AND archived_at IS NULL${lock ? " FOR SHARE" : ""}`, [departmentId, id]);
  return person ?? null;
}

function personFields(person: TemplatePerson | null) {
  return { responsibleContactId: person?.id ?? null, responsiblePersonName: person?.name ?? null };
}

async function contactForWrite(
  db: PoolClient, request: FastifyRequest, departmentId: string, id: string | null | undefined,
): Promise<{ person: TemplatePerson | null } | { status: 400 | 403; body: { error: string } }> {
  if (id === undefined) return { person: null };
  if (!canReadTemplatePerson(request)) return { status: 403, body: { error: "Private People access is required to set an appointment template contact." } };
  const person = await templatePerson(db, departmentId, id, true);
  if (id && !person) return { status: 400, body: { error: "Choose an available person in this location." } };
  return { person };
}

async function visibleTemplate(db: Pick<PoolClient, "query">, request: FastifyRequest, location: TemplateLocation, row: StoredTemplate) {
  const { creation_settings, image, timing: savedTiming, ...fields } = row;
  const timing = parseCalendarTemplateTiming(savedTiming);
  const details = { ...fields, image: templateImageDetails(image), ...(timing ? { timing } : {}) };
  const parsed = parseCalendarTemplateCreationSettings(creation_settings);
  if (!parsed || !Object.keys(parsed).length) return details;
  const creationSettings = await filterTemplateCreationSettings(db, request, { ...location, internalOnly: details.internalOnly }, parsed);
  return Object.keys(creationSettings).length ? { ...details, creationSettings } : details;
}

async function creationSettingsForWrite(db: PoolClient, request: FastifyRequest, location: TemplateLocation, body: TemplateInput) {
  const settings = parseCalendarTemplateCreationSettings(body.creationSettings ?? {});
  if (!settings) return { problem: { status: 400, body: { error: "Choose valid appointment template creation settings." } } } as const;
  const problem = await validateTemplateCreationSettings(db, request, { ...location, internalOnly: body.internalOnly === true }, settings);
  return problem ? { problem } : { settings };
}

function templateValues(input: TemplateInput) {
  const name = input.name.trim();
  const title = input.title.trim();
  const url = input.url?.trim() ?? "";
  const description = normalizeCalendarDescription(input);
  if (!name || !title || !description) return null;
  if (url) {
    try {
      const target = new URL(url);
      if (!/^https?:\/\//i.test(url) || target.username || target.password || /[\x00-\x20\x7f]/.test(url)) return null;
    } catch { return null; }
  }
  const tags = [...new Set((input.tags ?? []).map((tag) => tag.trim()).filter(Boolean))];
  return { fields: [name, title, input.subtitle?.trim() ?? "", input.place?.trim() ?? "", url, input.internalOnly === true, tags], description };
}

export function registerAppointmentTemplates(app: FastifyInstance, context: ModuleServerContext, canManage: CalendarAuthorization) {
  async function scope(request: FastifyRequest, reply: FastifyReply) {
    reply.header("Cache-Control", "private, no-store");
    if (!context.pool || !context.isDatabaseReady()) {
      reply.code(503).send({ error: "Calendar templates are unavailable." });
      return null;
    }
    return context.resolveDepartmentId(request, reply);
  }

  async function authorize(db: Pick<PoolClient, "query">, request: FastifyRequest, reply: FastifyReply, departmentId: string, id: string, lock = false) {
    const result = await db.query<{ scope: CalendarScope; owner_user_id: string | null }>(`SELECT scope,owner_user_id
      FROM church_calendar_calendars calendar WHERE department_id=$1 AND id=$2 AND archived_at IS NULL
        AND ${calendarOwningGroupVisibleSql("$3")}${lock ? " FOR SHARE" : ""}`, [departmentId, id, request.authenticatedUser!.id]);
    const calendar = result.rows[0];
    if (!calendar || !canManage(request, calendar.scope, calendar.owner_user_id)) {
      reply.code(404).send({ error: "Editable calendar not found." });
      return null;
    }
    return calendar;
  }

  app.get<{ Params: { id: string } }>("/api/modules/church-calendar/calendars/:id/appointment-templates", {
    schema: { params: calendarParams },
  }, async (request, reply) => {
    const dept = await scope(request, reply);
    if (!dept) return reply;
    const calendar = await authorize(context.pool!, request, reply, dept, request.params.id);
    if (!calendar) return reply;
    const location = { departmentId: dept, calendarId: request.params.id, calendarScope: calendar.scope };
    const canReadPerson = canReadTemplatePerson(request);
    const selection = canReadPerson ? `,person.person_id AS "responsibleContactId",person.person_name AS "responsiblePersonName"` : "";
    const contact = canReadPerson ? `LEFT JOIN LATERAL (
      SELECT id AS person_id,concat_ws(' ',first_name,last_name) AS person_name FROM contacts
       WHERE department_id=template.department_id AND id=template.responsible_contact_id AND archived_at IS NULL
    ) person ON true` : "";
    const result = await context.pool!.query<StoredTemplate>(`SELECT ${fields},template.creation_settings,template.timing${selection},
        CASE WHEN image.template_id IS NOT NULL THEN jsonb_build_object(
          'filename',image.filename,'contentType',image.content_type,'metadata',image.image_metadata,'revision',image.revision) END AS image
      FROM church_calendar_appointment_templates template
      LEFT JOIN church_calendar_appointment_template_images image ON image.template_id=template.id AND image.department_id=template.department_id
      ${contact} WHERE template.department_id=$1 AND template.calendar_id=$2 ORDER BY lower(name),id`, [dept, request.params.id]);
    return Promise.all(result.rows.map(row => visibleTemplate(context.pool!, request, location, row)));
  });

  app.get<{ Params: { id: string; templateId: string } }>("/api/modules/church-calendar/calendars/:id/appointment-templates/:templateId/image", {
    schema: { params: templateParams },
  }, async (request, reply) => {
    const dept = await scope(request, reply);
    if (!dept) return reply;
    const { rows: [file] } = await context.pool!.query<{
      content: Buffer; contentType: string; filename: string; revision: string; scope: CalendarScope; owner_user_id: string | null;
    }>(`SELECT image.content,image.content_type AS "contentType",image.filename,image.revision,calendar.scope,calendar.owner_user_id
         FROM church_calendar_appointment_template_images image
         JOIN church_calendar_appointment_templates template ON template.id=image.template_id AND template.department_id=image.department_id
         JOIN church_calendar_calendars calendar ON calendar.id=template.calendar_id AND calendar.department_id=template.department_id
        WHERE template.department_id=$1 AND template.calendar_id=$2 AND template.id=$3 AND calendar.archived_at IS NULL
          AND ${calendarOwningGroupVisibleSql("$4")}`, [dept, request.params.id, request.params.templateId, request.authenticatedUser!.id]);
    if (!file || !canManage(request, file.scope, file.owner_user_id)) {
      return reply.code(404).send({ error: "Appointment template image not found." });
    }
    return reply.type(file.contentType).header("Content-Disposition", calendarImageContentDisposition(file.filename))
      .header("X-Content-Type-Options", "nosniff").header("X-Calendar-Image-Revision", file.revision).send(file.content);
  });

  async function write(
    request: FastifyRequest, reply: FastifyReply, id: string,
    mutation: (client: PoolClient, dept: string, location: TemplateLocation) => Promise<{ status: number; body: unknown }>,
  ) {
    if (!context.validateMutation(request, reply)) return reply;
    const dept = await scope(request, reply);
    if (!dept) return reply;
    const client = await context.pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, dept)) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "This location is read-only." });
      }
      const calendar = await authorize(client, request, reply, dept, id, true);
      if (!calendar) { await client.query("ROLLBACK"); return reply; }
      const { status, body } = await mutation(client, dept, { departmentId: dept, calendarId: id, calendarScope: calendar.scope });
      await client.query(status < 400 ? "COMMIT" : "ROLLBACK");
      return reply.code(status).send(body);
    } catch (error) {
      await client.query("ROLLBACK");
      if ((error as { code?: string } | null)?.code === "23505") return reply.code(409).send({ error: "A template with this name already exists in this calendar." });
      throw error;
    } finally { client.release(); }
  }

  app.post<{ Params: { id: string }; Body: TemplateInput & { sourceAppointmentId?: string; timingSourceAppointmentId?: string } }>("/api/modules/church-calendar/calendars/:id/appointment-templates", {
    bodyLimit: calendarImageUploadBodyLimit,
    schema: { params: calendarParams, body: createBodySchema },
  }, (request, reply) => write(request, reply, request.params.id, async (db, dept, location) => {
    const values = templateValues(request.body);
    if (!values) return { status: 400, body: { error: "Enter the template name and appointment title, with a valid HTTP(S) link if needed." } };
    const contact = await contactForWrite(db, request, dept, request.body.responsibleContactId);
    if ("status" in contact) return contact;
    const creation = await creationSettingsForWrite(db, request, location, request.body);
    if (creation.problem) return creation.problem;
    let timing = parseCalendarTemplateTiming(request.body.timing);
    if (request.body.timing != null && !timing) return { status: 400, body: { error: "Choose valid appointment template timing." } };
    if (timing?.recurrence && creation.settings?.event) {
      return { status: 400, body: { error: "Linked service event defaults require one-time appointment timing." } };
    }
    if (request.body.timingSourceAppointmentId !== undefined) {
      if (!timing?.recurrence || timing.recurrence.adjustments) {
        return { status: 400, body: { error: "Copying saved series dates requires recurring template timing without supplied adjustments." } };
      }
      const captured = await captureTemplateSeriesAdjustments(db, location, request.body.timingSourceAppointmentId, { ...timing, recurrence: timing.recurrence });
      if ("status" in captured) return captured;
      timing = captured.timing;
    }
    const photo = await prepareTemplateImage(db, dept, request.params.id, request.body.image, request.body.sourceAppointmentId);
    if ("problem" in photo) return photo.problem;
    const description = calendarDescriptionForWrite(values.description);
    const stored = await db.query<StoredTemplate>(`INSERT INTO church_calendar_appointment_templates
      (id,department_id,calendar_id,name,title,subtitle,place,url,internal_only,tags,description,description_markdown,responsible_contact_id,creation_settings,timing)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15::jsonb) RETURNING ${fields},creation_settings,timing`,
    [randomUUID(), dept, request.params.id, ...values.fields, description.description, description.descriptionMarkdown,
      contact.person?.id ?? null, JSON.stringify(creation.settings), timing ? JSON.stringify(timing) : null]);
    const image = photo.image ? await storeTemplateImage(db, dept, stored.rows[0].id, photo.image) : null;
    const details = await visibleTemplate(db, request, location, { ...stored.rows[0], image });
    return { status: 201, body: { ...details, ...(canReadTemplatePerson(request) ? personFields(contact.person) : {}) } };
  }));

  app.put<{ Params: { id: string; templateId: string }; Body: TemplateInput }>("/api/modules/church-calendar/calendars/:id/appointment-templates/:templateId", {
    bodyLimit: calendarImageUploadBodyLimit,
    schema: { params: templateParams, body: updateBodySchema },
  }, (request, reply) => write(request, reply, request.params.id, async (db, dept, location) => {
    const values = templateValues(request.body);
    if (!values) return { status: 400, body: { error: "Enter the template name and appointment title, with a valid HTTP(S) link if needed." } };
    const { rows: [previous] } = await db.query<{ description: string; description_markdown: string | null; responsible_contact_id: string | null; creation_settings: unknown; timing: unknown }>(
      "SELECT description,description_markdown,responsible_contact_id,creation_settings,timing FROM church_calendar_appointment_templates WHERE department_id=$1 AND calendar_id=$2 AND id=$3 FOR UPDATE",
      [dept, request.params.id, request.params.templateId],
    );
    if (!previous) return { status: 404, body: { error: "Appointment template not found." } };
    const contact = await contactForWrite(db, request, dept, request.body.responsibleContactId);
    if ("status" in contact) return contact;
    const preserveContact = request.body.responsibleContactId === undefined;
    const creation = await creationSettingsForWrite(db, request, location, request.body);
    if (creation.problem) return creation.problem;
    const timing = parseCalendarTemplateTiming(request.body.timing === undefined ? previous.timing : request.body.timing);
    if (request.body.timing != null && !timing) return { status: 400, body: { error: "Choose valid appointment template timing." } };
    const creationSettings = { ...parseCalendarTemplateCreationSettings(previous.creation_settings), ...creation.settings };
    if ((request.body.timing !== undefined || creation.settings?.event !== undefined) && timing?.recurrence && creationSettings.event) {
      return { status: 400, body: { error: "Linked service event defaults require one-time appointment timing." } };
    }
    const photo = await prepareTemplateImage(db, dept, request.params.id, request.body.image);
    if ("problem" in photo) return photo.problem;
    const description = calendarDescriptionForWrite(values.description, effectiveCalendarDescription(previous));
    const stored = await db.query<StoredTemplate>(`UPDATE church_calendar_appointment_templates SET name=$4,title=$5,subtitle=$6,
      place=$7,url=$8,internal_only=$9,tags=$10,description=$11,description_markdown=$12,responsible_contact_id=$13,creation_settings=$14::jsonb,
      timing=CASE WHEN $15::boolean THEN $16::jsonb ELSE timing END
      WHERE department_id=$1 AND calendar_id=$2 AND id=$3 RETURNING ${fields},creation_settings,timing`,
    [dept, request.params.id, request.params.templateId, ...values.fields, description.description, description.descriptionMarkdown,
      preserveContact ? previous.responsible_contact_id : contact.person?.id ?? null, JSON.stringify(creationSettings),
      request.body.timing !== undefined, timing ? JSON.stringify(timing) : null]);
    const people = canReadTemplatePerson(request)
      ? personFields(preserveContact ? await templatePerson(db, dept, previous.responsible_contact_id) : contact.person) : {};
    const image = await storeTemplateImage(db, dept, request.params.templateId, photo.image);
    const details = await visibleTemplate(db, request, location, { ...stored.rows[0], image });
    return { status: 200, body: { ...details, ...people } };
  }));

  app.delete<{ Params: { id: string; templateId: string } }>("/api/modules/church-calendar/calendars/:id/appointment-templates/:templateId", {
    schema: { params: templateParams },
  }, (request, reply) => write(request, reply, request.params.id, async (db, dept) => {
    const stored = await db.query("DELETE FROM church_calendar_appointment_templates WHERE department_id=$1 AND calendar_id=$2 AND id=$3",
      [dept, request.params.id, request.params.templateId]);
    if (!stored.rowCount) return { status: 404, body: { error: "Appointment template not found." } };
    return { status: 200, body: { deleted: true } };
  }));
}
