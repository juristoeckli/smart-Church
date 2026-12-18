import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { prepareWebsitePeoplePublication, websitePersonCanBePublished } from "./website-people-publication-source.js";

const base = "/api/modules/people-records/website-people";
const pageSize = 50;
const maxRevision = 2_147_483_647;
const revision = { type: "integer", minimum: 0, maximum: maxRevision } as const;
const uuid = { type: "string", format: "uuid" } as const;
const boolean = { enum: [true, false] } as const;
const optionalText = (maxLength: number) => ({ type: ["string", "null"], maxLength });
const settingFields = {
  title: { type: "string", minLength: 1, maxLength: 120 },
  enabled: boolean, showEmail: boolean, showPhone: boolean, showPortraits: boolean, showContact: boolean,
} as const;
const cardFields = {
  contactId: { type: ["string", "null"], format: "uuid" },
  firstName: optionalText(80), lastName: optionalText(80),
  roleTitle: { type: "string", maxLength: 120 }, description: { type: "string", maxLength: 2000 },
  email: optionalText(254), phone: optionalText(40), showEmail: boolean, showPhone: boolean,
} as const;
const idParams = { type: "object", required: ["id"], properties: { id: uuid } } as const;
const expectedBody = {
  type: "object", additionalProperties: false, required: ["expectedRevision"], properties: { expectedRevision: revision },
} as const;

const denied = { error: "Site administrator access is required to manage Website People publication." };
const unavailable = { error: "Website People publication is temporarily unavailable." };
const moduleDisabled = { error: "People Records is disabled for this location." };
const staleSettings = { error: "Website People publication settings changed. Reload before saving." };
const staleCard = { error: "This Website People card changed. Reload before saving." };
const missingCard = { error: "Website People card was not found." };
const noSource = { error: "Choose a currently eligible imported draft.", field: "contactId" };
const missingNativeConsent = { error: "A current Website publication consent record is required for this contact.", field: "contactId" };
const missingAttestation = { error: "Confirm consent before publishing this card.", field: "consentConfirmed" };
const linkedFields = { error: "Linked names and contact details come from the People record.", field: "contactId" };
const changedSource = { error: "A card's linked contact cannot be changed.", field: "contactId" };
const duplicateSource = { error: "This contact already has a Website People card.", field: "contactId" };

type Revision = { expectedRevision: number };
type CardId = { id: string };
type PublishInput = Revision & { consentConfirmed?: boolean };
type SettingsInput = { title: string; enabled: boolean; showEmail: boolean; showPhone: boolean; showPortraits?: boolean; showContact?: boolean };
type Settings = SettingsInput & { revision: number; pageId: string | null; showPortraits: boolean; showContact?: boolean };
type CardInput = {
  contactId: string | null; firstName: string | null; lastName: string | null; roleTitle: string; description: string;
  email: string | null; phone: string | null; showEmail: boolean; showPhone: boolean;
};
type StoredCard = CardInput & { id: string; revision: number; publishedAt: Date | null; manualConsentAt: Date | null };
type Card = StoredCard & { sourceEligible: boolean | null; websiteConsent: boolean | null };
type Result = { status: number; body?: unknown };
type Action = (client: PoolClient, departmentId: string) => Promise<Result>;
type EditAction = { mode: "save"; input: CardInput } | { mode: "publish"; consentConfirmed?: boolean }
  | { mode: "unpublish" | "delete" | "duplicate" };

const settingsColumns = 'page_id AS "pageId",revision,title,enabled,show_email AS "showEmail",show_phone AS "showPhone",show_portraits AS "showPortraits",show_contact AS "showContact"';
const cardColumns = `id,revision,contact_id AS "contactId",first_name AS "firstName",last_name AS "lastName",
  role_title AS "roleTitle",description,email,phone,show_email AS "showEmail",show_phone AS "showPhone",
  published_at AS "publishedAt",manual_consent_at AS "manualConsentAt"`;
const emptySettings: Settings = { revision: 0, pageId: null, title: "Church People", enabled: false, showEmail: false, showPhone: false, showPortraits: false, showContact: false };

async function noStore(_request: FastifyRequest, reply: FastifyReply, payload: unknown) {
  reply.header("Cache-Control", "private, no-store");
  return payload;
}

async function readAuthority(client: PoolClient, departmentId: string, userId: string, write: boolean): Promise<Result | null> {
  const { rows: [site] } = await client.query<{ module_enabled: boolean }>(`
    SELECT 'people-records'=ANY(site.enabled_modules) AS module_enabled
      FROM departments site
      JOIN department_memberships membership ON membership.department_id=site.id
      JOIN app_users account ON account.id=membership.user_id
     WHERE site.id=$1 AND membership.user_id=$2 AND membership.role='site_admin'
       AND account.is_enabled AND NOT account.is_service_user
       AND NOT (account.must_change_password AND account.can_change_password)
     ${write ? "FOR SHARE OF site,membership,account" : ""}`, [departmentId, userId]);
  if (!site) return { status: 403, body: denied };
  return site.module_enabled ? null : { status: 404, body: moduleDisabled };
}

async function readSettings(client: PoolClient, departmentId: string, lock = false) {
  const { rows: [settings] } = await client.query<Settings>(`
    SELECT ${settingsColumns} FROM people_website_public_settings WHERE department_id=$1${lock ? " FOR UPDATE" : ""}`, [departmentId]);
  return settings ?? emptySettings;
}

async function createSettings(client: PoolClient, departmentId: string, settings: SettingsInput) {
  const { rows: [saved] } = await client.query<Settings>(`
    INSERT INTO people_website_public_settings(department_id,page_id,revision,title,enabled,show_email,show_phone,show_portraits,show_contact)
      VALUES ($1,$2,1,$3,$4,$5,$6,$7,$8) ON CONFLICT (department_id) DO NOTHING
    RETURNING ${settingsColumns}`, [departmentId, randomUUID(), settings.title, settings.enabled, settings.showEmail, settings.showPhone, settings.showPortraits ?? false, settings.showContact ?? false]);
  return saved;
}

async function saveSettings(client: PoolClient, departmentId: string, input: SettingsInput & Revision): Promise<Result> {
  const title = input.title.trim();
  if (!title || /\p{Cc}/u.test(title)) return { status: 400, body: { error: "Enter a valid Website People page title.", field: "title" } };
  const current = await readSettings(client, departmentId, true);
  if (current.revision !== input.expectedRevision) return { status: 409, body: staleSettings };
  const showPortraits = input.showPortraits ?? current.showPortraits;
  const showContact = input.showContact ?? current.showContact ?? false;
  if (current.pageId && current.title === title && current.enabled === input.enabled
      && current.showEmail === input.showEmail && current.showPhone === input.showPhone && current.showPortraits === showPortraits && Boolean(current.showContact) === showContact) return { status: 200, body: current };
  if (current.revision >= maxRevision) return { status: 409, body: staleSettings };

  const { rows: [updated] } = current.pageId ? await client.query<Settings>(`
    UPDATE people_website_public_settings SET title=$2,enabled=$3,show_email=$4,show_phone=$5,show_portraits=$6,show_contact=$7,revision=revision+1
     WHERE department_id=$1 AND revision=$8 RETURNING ${settingsColumns}`,
  [departmentId, title, input.enabled, input.showEmail, input.showPhone, showPortraits, showContact, current.revision]) : { rows: [] };
  const saved = current.pageId ? updated : await createSettings(client, departmentId, { ...input, title });
  return saved ? { status: 200, body: saved } : { status: 409, body: staleSettings };
}

const visibleLinked = `LEFT JOIN people_website_import_drafts draft ON draft.department_id=$1 AND draft.contact_id=card.contact_id
  LEFT JOIN eligible_website_people source ON source.contact_id=draft.contact_id`;

async function adminCardsQuery(client: PoolClient, departmentId: string) {
  const { cte, params } = await prepareWebsitePeoplePublication(client, departmentId);
  return { params, sql: `${cte}, private_cards AS (
    SELECT card.id,card.revision,card.contact_id AS "contactId",
           COALESCE(source.first_name,card.first_name) AS "firstName",COALESCE(source.last_name,card.last_name) AS "lastName",
           card.role_title AS "roleTitle",card.description,card.email,card.phone,card.show_email AS "showEmail",card.show_phone AS "showPhone",
           card.published_at AS "publishedAt",card.manual_consent_at AS "manualConsentAt",
           CASE WHEN card.contact_id IS NOT NULL THEN source.contact_id IS NOT NULL END AS "sourceEligible",
           CASE WHEN card.contact_id IS NOT NULL THEN consent.contact_id IS NOT NULL END AS "websiteConsent"
      FROM people_website_cards card ${visibleLinked}
      LEFT JOIN website_publication_contacts consent ON consent.contact_id=source.contact_id
     WHERE card.department_id=$1
  )` };
}

async function readAdminCard(client: PoolClient, departmentId: string, id: string): Promise<Card> {
  const { sql, params } = await adminCardsQuery(client, departmentId);
  const { rows: [card] } = await client.query<Card>(`${sql} SELECT * FROM private_cards WHERE id=$5`, [...params, id]);
  if (!card) throw new Error("The saved Website People card could not be read.");
  return card;
}

async function readLinkedPerson(client: PoolClient, departmentId: string, contactId: string) {
  const { cte, params } = await prepareWebsitePeoplePublication(client, departmentId);
  const { rows: [person] } = await client.query<{ firstName: string; lastName: string }>(`${cte}
    SELECT source.first_name AS "firstName",source.last_name AS "lastName"
      FROM eligible_website_people source
      JOIN people_website_import_drafts draft ON draft.department_id=$1 AND draft.contact_id=source.contact_id
     WHERE source.contact_id=$5`, [...params, contactId]);
  return person;
}

function invalidField(field: keyof CardInput, error: string): Result {
  return { status: 400, body: { error, field } };
}

function validateCard(input: CardInput): { card: CardInput } | { invalid: Result } {
  const card = {
    ...input, contactId: input.contactId?.toLowerCase() ?? null,
    firstName: input.firstName?.trim() || null, lastName: input.lastName?.trim() || null,
    roleTitle: input.roleTitle.trim(), description: input.description.replace(/\r\n?/g, "\n").trim(),
    email: input.email?.trim() || null, phone: input.phone?.trim() || null,
  };
  if (card.contactId && [input.firstName, input.lastName, input.email, input.phone].some(value => value !== null)) {
    return { invalid: { status: 400, body: linkedFields } };
  }
  if (!card.contactId && (!card.firstName || /\p{Cc}/u.test(card.firstName))) {
    return { invalid: invalidField("firstName", "Enter a valid first name.") };
  }
  if (!card.contactId && (!card.lastName || /\p{Cc}/u.test(card.lastName))) {
    return { invalid: invalidField("lastName", "Enter a valid last name.") };
  }
  if (/\p{Cc}/u.test(card.roleTitle)) return { invalid: invalidField("roleTitle", "Enter a valid role title.") };
  if (/\p{Cc}/u.test(card.description.replace(/[\t\n]/g, ""))) {
    return { invalid: invalidField("description", "Enter a valid plain-text description.") };
  }
  if (card.email && (/\p{Cc}/u.test(card.email) || !/^[^\s@<>?&#"']+@[^\s@<>?&#"']+\.[^\s@<>?&#"']+$/u.test(card.email))) {
    return { invalid: invalidField("email", "Enter a valid public email address.") };
  }
  if (card.phone && /\p{Cc}/u.test(card.phone)) return { invalid: invalidField("phone", "Enter a valid public phone number.") };
  return { card };
}

function cardValues(card: CardInput) {
  return [card.contactId, card.firstName, card.lastName, card.roleTitle, card.description, card.email, card.phone,
    card.showEmail, card.showPhone];
}

async function insertDraft(client: PoolClient, departmentId: string, card: CardInput): Promise<Result> {
  const { rows: [saved] } = await client.query<{ id: string }>(`
    INSERT INTO people_website_cards(
      department_id,id,revision,contact_id,first_name,last_name,role_title,description,email,phone,show_email,show_phone
    ) VALUES ($1,$2,1,$3,$4,$5,$6,$7,$8,$9,$10,$11)
      ON CONFLICT (department_id,contact_id) DO NOTHING RETURNING id`,
  [departmentId, randomUUID(), ...cardValues(card)]);
  return saved ? { status: 201, body: await readAdminCard(client, departmentId, saved.id) } : { status: 409, body: duplicateSource };
}

async function createCard(client: PoolClient, departmentId: string, input: CardInput): Promise<Result> {
  const validated = validateCard(input);
  if ("invalid" in validated) return validated.invalid;
  if (validated.card.contactId && !await readLinkedPerson(client, departmentId, validated.card.contactId)) {
    return { status: 409, body: noSource };
  }
  const settings = await readSettings(client, departmentId, true);
  if (!settings.pageId && !await createSettings(client, departmentId, emptySettings)) return { status: 409, body: staleSettings };
  return insertDraft(client, departmentId, validated.card);
}

async function updateCard(
  client: PoolClient, departmentId: string, id: string, expectedRevision: number, action: EditAction,
): Promise<Result> {
  const { rows: [current] } = await client.query<StoredCard>(`
    SELECT ${cardColumns} FROM people_website_cards WHERE department_id=$1 AND id=$2 FOR UPDATE`, [departmentId, id]);
  if (!current) return { status: 404, body: missingCard };
  if (current.revision !== expectedRevision) return { status: 409, body: staleCard };

  if (action.mode === "delete") {
    await client.query("DELETE FROM people_website_cards WHERE department_id=$1 AND id=$2", [departmentId, id]);
    return { status: 204 };
  }

  if (action.mode === "duplicate") {
    const linked = current.contactId ? await readLinkedPerson(client, departmentId, current.contactId) : null;
    if (current.contactId && !linked) return { status: 409, body: noSource };
    const duplicate = validateCard({
      contactId: null, firstName: linked?.firstName ?? current.firstName, lastName: linked?.lastName ?? current.lastName,
      roleTitle: current.roleTitle, description: current.description, email: current.email, phone: current.phone,
      showEmail: current.contactId ? false : current.showEmail, showPhone: current.contactId ? false : current.showPhone,
    });
    return "invalid" in duplicate ? duplicate.invalid : insertDraft(client, departmentId, duplicate.card);
  }

  if (action.mode === "save") {
    const validated = validateCard(action.input);
    if ("invalid" in validated) return validated.invalid;
    const { card } = validated;
    if (card.contactId !== current.contactId) return { status: 400, body: changedSource };
    if (card.contactId && !await readLinkedPerson(client, departmentId, card.contactId)) return { status: 409, body: noSource };
    const desired = cardValues(card);
    const previous = cardValues(current);
    if (desired.every((value, position) => value === previous[position])) {
      return { status: 200, body: await readAdminCard(client, departmentId, id) };
    }
    if (current.revision >= maxRevision) return { status: 409, body: staleCard };
    // Every material edit returns the card to draft, so revised information is reviewed before release.
    await client.query(`
      UPDATE people_website_cards SET contact_id=$3,first_name=$4,last_name=$5,role_title=$6,description=$7,email=$8,phone=$9,
        show_email=$10,show_phone=$11,published_at=NULL,manual_consent_at=NULL,revision=revision+1
      WHERE department_id=$1 AND id=$2`, [departmentId, id, ...desired]);
    return { status: 200, body: await readAdminCard(client, departmentId, id) };
  }

  if (action.mode === "publish") {
    if (current.contactId) {
      if (!await readLinkedPerson(client, departmentId, current.contactId)) return { status: 409, body: noSource };
      if (!await websitePersonCanBePublished(client, departmentId, current.contactId)) return { status: 409, body: missingNativeConsent };
    } else if (action.consentConfirmed !== true) return { status: 400, body: missingAttestation };
    if (current.publishedAt) return { status: 200, body: await readAdminCard(client, departmentId, id) };
    if (current.revision >= maxRevision) return { status: 409, body: staleCard };
    await client.query(`
      UPDATE people_website_cards SET published_at=statement_timestamp(),
        manual_consent_at=CASE WHEN contact_id IS NULL THEN statement_timestamp() END,revision=revision+1
      WHERE department_id=$1 AND id=$2`, [departmentId, id]);
  } else if (current.publishedAt || current.manualConsentAt) {
    if (current.revision >= maxRevision) return { status: 409, body: staleCard };
    await client.query(`
      UPDATE people_website_cards SET published_at=NULL,manual_consent_at=NULL,revision=revision+1
      WHERE department_id=$1 AND id=$2`, [departmentId, id]);
  }

  return { status: 200, body: await readAdminCard(client, departmentId, id) };
}

export function registerWebsitePeopleCards(app: FastifyInstance, context: ModuleServerContext) {
  const { pool, activation, isDatabaseReady, resolveDepartmentId, validateMutation } = context;

  async function run(request: FastifyRequest, reply: FastifyReply, write: boolean, action: Action) {
    if (!activation.isEnabled() || !pool || !isDatabaseReady()) return reply.code(503).send(unavailable);
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const user = request.authenticatedUser;
    if (!user || user.isServiceUser || request.activeDepartmentRole !== "site_admin") return reply.code(403).send(denied);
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
            await client.query("SELECT pg_advisory_xact_lock(hashtextextended('website-people:' || $1::text,0))", [departmentId]);
          }
          const forbidden = await readAuthority(client, departmentId, user.id, write);
          const result = forbidden ?? await action(client, departmentId);
          await client.query(result.status < 400 ? "COMMIT" : "ROLLBACK");
          return reply.code(result.status).send(result.body);
        } catch (error) {
          await client.query("ROLLBACK").catch(() => undefined);
          if (!write || (error as { code?: string } | null)?.code !== "40001") throw error;
        }
      }
      return reply.code(409).send({ error: "Website People changed. Reload before saving." });
    } finally {
      client.release();
    }
  }

  const mutation = { onSend: noStore, config: { realtimeBroadcast: false as const } };
  app.get(base + "/publication-settings", { onSend: noStore }, (request, reply) => run(request, reply, false, async (client, departmentId) => ({
    status: 200, body: await readSettings(client, departmentId),
  })));
  app.put<{ Body: SettingsInput & Revision }>(base + "/publication-settings", {
    ...mutation, schema: { body: {
      type: "object", additionalProperties: false, required: ["expectedRevision", "title", "enabled", "showEmail", "showPhone"],
      properties: { ...settingFields, expectedRevision: revision },
    } },
  }, (request, reply) => run(request, reply, true, (client, departmentId) => saveSettings(client, departmentId, request.body)));

  app.get<{ Querystring: { q?: string; offset?: number } }>(base + "/cards", {
    onSend: noStore, schema: { querystring: {
      type: "object", additionalProperties: false,
      properties: { q: { type: "string", maxLength: 120 }, offset: { type: "integer", minimum: 0, maximum: maxRevision - pageSize } },
    } },
  }, (request, reply) => run(request, reply, false, async (client, departmentId) => {
    const q = request.query.q?.trim() ?? "";
    if (q.includes("\0")) return { status: 400, body: { error: "Enter valid search text." } };
    const offset = request.query.offset ?? 0;
    const { sql, params } = await adminCardsQuery(client, departmentId);
    const { rows } = await client.query<Card>(`${sql}
      SELECT * FROM private_cards
       WHERE $5='' OR strpos(lower(concat_ws(' ',"firstName","lastName","roleTitle")),lower($5))>0
       ORDER BY lower("lastName") NULLS LAST,lower("firstName") NULLS LAST,id LIMIT $6 OFFSET $7`,
    [...params, q, pageSize + 1, offset]);
    return { status: 200, body: { cards: rows.slice(0, pageSize), nextOffset: rows.length > pageSize ? offset + pageSize : null } };
  }));

  app.post<{ Body: CardInput }>(base + "/cards", {
    ...mutation, schema: { body: { type: "object", additionalProperties: false, required: Object.keys(cardFields), properties: cardFields } },
  }, (request, reply) => run(request, reply, true, (client, departmentId) => createCard(client, departmentId, request.body)));
  app.put<{ Params: CardId; Body: CardInput & Revision }>(base + "/cards/:id", {
    ...mutation, schema: { params: idParams, body: {
      type: "object", additionalProperties: false, required: ["expectedRevision", ...Object.keys(cardFields)],
      properties: { ...cardFields, expectedRevision: revision },
    } },
  }, (request, reply) => run(request, reply, true, (client, departmentId) => updateCard(
    client, departmentId, request.params.id, request.body.expectedRevision, { mode: "save", input: request.body },
  )));

  app.post<{ Params: CardId; Body: PublishInput }>(base + "/cards/:id/publish", {
    ...mutation, schema: { params: idParams, body: {
      ...expectedBody, properties: { ...expectedBody.properties, consentConfirmed: boolean },
    } },
  }, (request, reply) => run(request, reply, true, (client, departmentId) => updateCard(
    client, departmentId, request.params.id, request.body.expectedRevision, { mode: "publish", consentConfirmed: request.body.consentConfirmed },
  )));

  for (const mode of ["unpublish", "duplicate", "delete"] as const) {
    app.route<{ Params: CardId; Body: Revision }>({
      ...mutation, method: mode === "delete" ? "DELETE" : "POST",
      url: base + "/cards/:id" + (mode === "delete" ? "" : "/" + mode),
      schema: { params: idParams, body: expectedBody },
      handler: (request, reply) => run(request, reply, true, (client, departmentId) => updateCard(
        client, departmentId, request.params.id, request.body.expectedRevision, { mode },
      )),
    });
  }
}
