import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import { canReadPrivateContactDetails } from "../../location-grants.js";
import type { ModuleServerContext } from "../module-sdk.js";
import { calendarDescriptionForWrite, calendarDescriptionProperties, effectiveCalendarDescription,
  normalizeCalendarDescription, type CalendarDescriptionInput } from "./appointment-description.js";

type CalendarScope = "community" | "group" | "personal";
type TemplateInput = {
  name: string; title: string; subtitle?: string; place?: string; url?: string;
  internalOnly?: boolean; tags?: string[]; responsibleContactId?: string | null;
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
} };
const fields = `id,name,title,subtitle,description,description_markdown AS "descriptionMarkdown",place,url,internal_only AS "internalOnly",tags`;
type TemplatePerson = { id: string; name: string };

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
      FROM church_calendar_calendars WHERE department_id=$1 AND id=$2 AND archived_at IS NULL${lock ? " FOR SHARE" : ""}`, [departmentId, id]);
    const calendar = result.rows[0];
    if (!calendar || !canManage(request, calendar.scope, calendar.owner_user_id)) {
      reply.code(404).send({ error: "Editable calendar not found." });
      return false;
    }
    return true;
  }

  app.get<{ Params: { id: string } }>("/api/modules/church-calendar/calendars/:id/appointment-templates", {
    schema: { params: calendarParams },
  }, async (request, reply) => {
    const dept = await scope(request, reply);
    if (!dept || !await authorize(context.pool!, request, reply, dept, request.params.id)) return reply;
    const canReadPerson = canReadTemplatePerson(request);
    const selection = canReadPerson ? `,person.person_id AS "responsibleContactId",person.person_name AS "responsiblePersonName"` : "";
    const contact = canReadPerson ? `LEFT JOIN LATERAL (
      SELECT id AS person_id,concat_ws(' ',first_name,last_name) AS person_name FROM contacts
       WHERE department_id=template.department_id AND id=template.responsible_contact_id AND archived_at IS NULL
    ) person ON true` : "";
    const result = await context.pool!.query(`SELECT ${fields}${selection} FROM church_calendar_appointment_templates template
      ${contact} WHERE template.department_id=$1 AND template.calendar_id=$2 ORDER BY lower(name),id`, [dept, request.params.id]);
    return result.rows;
  });

  async function write(
    request: FastifyRequest, reply: FastifyReply, id: string,
    mutation: (client: PoolClient, dept: string) => Promise<{ status: number; body: unknown }>,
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
      if (!await authorize(client, request, reply, dept, id, true)) { await client.query("ROLLBACK"); return reply; }
      const { status, body } = await mutation(client, dept);
      await client.query(status < 400 ? "COMMIT" : "ROLLBACK");
      return reply.code(status).send(body);
    } catch (error) {
      await client.query("ROLLBACK");
      if ((error as { code?: string } | null)?.code === "23505") return reply.code(409).send({ error: "A template with this name already exists in this calendar." });
      throw error;
    } finally { client.release(); }
  }

  app.post<{ Params: { id: string }; Body: TemplateInput }>("/api/modules/church-calendar/calendars/:id/appointment-templates", {
    schema: { params: calendarParams, body: bodySchema },
  }, (request, reply) => write(request, reply, request.params.id, async (db, dept) => {
    const values = templateValues(request.body);
    if (!values) return { status: 400, body: { error: "Enter the template name and appointment title, with a valid HTTP(S) link if needed." } };
    const contact = await contactForWrite(db, request, dept, request.body.responsibleContactId);
    if ("status" in contact) return contact;
    const description = calendarDescriptionForWrite(values.description);
    const stored = await db.query(`INSERT INTO church_calendar_appointment_templates
      (id,department_id,calendar_id,name,title,subtitle,place,url,internal_only,tags,description,description_markdown,responsible_contact_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING ${fields}`,
    [randomUUID(), dept, request.params.id, ...values.fields, description.description, description.descriptionMarkdown, contact.person?.id ?? null]);
    return { status: 201, body: { ...stored.rows[0], ...(canReadTemplatePerson(request) ? personFields(contact.person) : {}) } };
  }));

  app.put<{ Params: { id: string; templateId: string }; Body: TemplateInput }>("/api/modules/church-calendar/calendars/:id/appointment-templates/:templateId", {
    schema: { params: templateParams, body: bodySchema },
  }, (request, reply) => write(request, reply, request.params.id, async (db, dept) => {
    const values = templateValues(request.body);
    if (!values) return { status: 400, body: { error: "Enter the template name and appointment title, with a valid HTTP(S) link if needed." } };
    const { rows: [previous] } = await db.query<{ description: string; description_markdown: string | null; responsible_contact_id: string | null }>(
      "SELECT description,description_markdown,responsible_contact_id FROM church_calendar_appointment_templates WHERE department_id=$1 AND calendar_id=$2 AND id=$3 FOR UPDATE",
      [dept, request.params.id, request.params.templateId],
    );
    if (!previous) return { status: 404, body: { error: "Appointment template not found." } };
    const contact = await contactForWrite(db, request, dept, request.body.responsibleContactId);
    if ("status" in contact) return contact;
    const preserveContact = request.body.responsibleContactId === undefined;
    const description = calendarDescriptionForWrite(values.description, effectiveCalendarDescription(previous));
    const stored = await db.query(`UPDATE church_calendar_appointment_templates SET name=$4,title=$5,subtitle=$6,
      place=$7,url=$8,internal_only=$9,tags=$10,description=$11,description_markdown=$12,responsible_contact_id=$13
      WHERE department_id=$1 AND calendar_id=$2 AND id=$3 RETURNING ${fields}`,
    [dept, request.params.id, request.params.templateId, ...values.fields, description.description, description.descriptionMarkdown,
      preserveContact ? previous.responsible_contact_id : contact.person?.id ?? null]);
    const people = canReadTemplatePerson(request)
      ? personFields(preserveContact ? await templatePerson(db, dept, previous.responsible_contact_id) : contact.person) : {};
    return { status: 200, body: { ...stored.rows[0], ...people } };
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
