import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { prepareWebsitePeoplePublication } from "./website-people-publication-source.js";
import {
  normalizeWebsitePeopleLegacyRoleKey, prepareWebsitePeopleSourceContacts, readWebsitePeopleSourceGroups,
  type WebsitePeopleSourceApproval,
} from "./website-people-source.js";

type Db = Pick<PoolClient, "query">;
const base = "/api/modules/people-records/website-people/sections";
const pageSize = 50;
const maxRevision = 2_147_483_647;
const uuid = { type: "string", format: "uuid" } as const;
const boolean = { enum: [true, false] } as const;
const idParams = { type: "object", required: ["id"], properties: { id: uuid } } as const;
const revisionField = { type: "integer", minimum: 1, maximum: maxRevision } as const;
const revisionBody = {
  type: "object", additionalProperties: false, required: ["expectedRevision"], properties: { expectedRevision: revisionField },
} as const;
const selectionFields = {
  type: "object", additionalProperties: false, required: ["mode"], maxProperties: 2,
  properties: {
    mode: { enum: ["cards","tag","role"] },
    cardIds: { type: "array", items: uuid, minItems: 1, maxItems: 100 },
    tagId: uuid,
    approval: {
      type: "object", additionalProperties: false, required: ["kind","groupId"], maxProperties: 3,
      properties: { kind: { enum: ["managed","legacy"] }, groupId: uuid, roleId: uuid, roleKey: { type: "string", minLength: 1, maxLength: 80 } },
      allOf: [
        { if: { properties: { kind: { const: "managed" } } }, then: { required: ["roleId"] } },
        { if: { properties: { kind: { const: "legacy" } } }, then: { required: ["roleKey"] } },
      ],
    },
  },
  allOf: [
    { if: { properties: { mode: { const: "cards" } } }, then: { required: ["cardIds"] } },
    { if: { properties: { mode: { const: "tag" } } }, then: { required: ["tagId"] } },
    { if: { properties: { mode: { const: "role" } } }, then: { required: ["approval"] } },
  ],
} as const;
const fields = {
  title: { type: "string", minLength: 1, maxLength: 120 }, maxCards: { type: "integer", minimum: 1, maximum: 100 },
  selection: selectionFields, showEmail: boolean, showPhone: boolean, showPortraits: boolean, hideContact: boolean,
} as const;

export type WebsitePeopleSectionSelection =
  | { mode: "cards"; cardIds: string[] }
  | { mode: "tag"; tagId: string }
  | { mode: "role"; approval: WebsitePeopleSourceApproval };
type SectionInput = {
  title: string; maxCards: number; selection: WebsitePeopleSectionSelection;
  showEmail: boolean; showPhone: boolean; showPortraits: boolean; hideContact?: boolean;
};
export type WebsitePeopleSection = SectionInput & { id: string; revision: number; publishedAt: Date | null };
type PublishedSection = WebsitePeopleSection & { departmentId: string; showContact: boolean };
export type WebsitePeopleSectionScope = { cardIds: string[] | null; tagId: string | null; roleContactIds: string[] | null };
type Choice = { id: string; firstName: string; lastName: string };
type Revision = { expectedRevision: number };
type Result = { status: number; body?: unknown };
type Action = (client: PoolClient, departmentId: string) => Promise<Result>;

const columns = `id,revision,title,selection,max_cards AS "maxCards",show_email AS "showEmail",
  show_phone AS "showPhone",show_portraits AS "showPortraits",hide_contact AS "hideContact",published_at AS "publishedAt"`;
const stale = { error: "This Website People section changed. Reload before saving." };
const missing = { error: "Website People section was not found." };
const invalid = { error: "Choose published cards, an available tag or an active group role from this location." };
const denied = { error: "Site administrator access is required to manage Website People sections." };
const unavailable = { error: "Website People sections are temporarily unavailable." };

export async function readPublishedWebsitePeopleSection(db: Db, sectionId: string): Promise<PublishedSection | undefined> {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(sectionId)) return undefined;
  const { rows: [section] } = await db.query<PublishedSection>(
    `SELECT section.department_id AS "departmentId",section.id,section.revision,section.title,section.selection,
              section.max_cards AS "maxCards",section.published_at AS "publishedAt",
              section.show_email AND COALESCE(settings.show_email,false) AS "showEmail",
              section.show_phone AND COALESCE(settings.show_phone,false) AS "showPhone",
              section.show_portraits AND COALESCE(settings.show_portraits,false) AS "showPortraits",
              NOT section.hide_contact AND COALESCE(settings.show_contact,false) AS "showContact"
         FROM people_website_sections section JOIN departments site ON site.id=section.department_id
         LEFT JOIN people_website_public_settings settings ON settings.department_id=section.department_id
        WHERE section.id=$1 AND section.published_at<=now() AND 'people-records'=ANY(site.enabled_modules)`,
    [sectionId],
  );
  return section;
}

async function tagSelectable(db: Db, departmentId: string, id: string) {
  const { rowCount } = await db.query("SELECT 1 FROM people_website_tags WHERE department_id=$1 AND id=$2 AND visible", [departmentId, id]);
  return rowCount === 1;
}

/** Apply these exact restrictions to the live eligible card projection before ordering and limiting its rows. */
export async function prepareWebsitePeopleSectionSelection(
  db: Db, departmentId: string, selection: WebsitePeopleSectionSelection,
): Promise<WebsitePeopleSectionScope> {
  if (selection.mode === "cards") return { cardIds: selection.cardIds, tagId: null, roleContactIds: null };
  if (selection.mode === "tag") return await tagSelectable(db, departmentId, selection.tagId)
    ? { cardIds: null, tagId: selection.tagId, roleContactIds: null } : { cardIds: [], tagId: null, roleContactIds: null };
  const { cte, params } = await prepareWebsitePeopleSourceContacts(db, departmentId, [selection.approval]);
  const { rows } = await db.query<{ contact_id: string }>(`${cte} SELECT contact_id FROM eligible_website_people`, params);
  return { cardIds: null, tagId: null, roleContactIds: rows.map(row => row.contact_id) };
}

function approvalKey(approval: WebsitePeopleSourceApproval) {
  return approval.groupId + ":" + approval.kind + ":" + (approval.kind === "managed" ? approval.roleId : approval.roleKey);
}

function normalize(input: SectionInput): SectionInput | null {
  const title = input.title.trim();
  if (!title || /\p{Cc}/u.test(title)) return null;
  const read = input.selection;
  let selection: WebsitePeopleSectionSelection;
  if (read.mode === "cards") {
    const cardIds = read.cardIds.map(id => id.toLowerCase());
    if (new Set(cardIds).size !== cardIds.length) return null;
    selection = { mode: "cards", cardIds };
  } else if (read.mode === "tag") selection = { mode: "tag", tagId: read.tagId.toLowerCase() };
  else {
    const { approval } = read;
    const groupId = approval.groupId.toLowerCase();
    if (approval.kind === "managed") selection = { mode: "role", approval: { groupId, kind: "managed", roleId: approval.roleId.toLowerCase() } };
    else {
      const roleKey = normalizeWebsitePeopleLegacyRoleKey(approval.roleKey);
      if (!roleKey) return null;
      selection = { mode: "role", approval: { groupId, kind: "legacy", roleKey } };
    }
  }
  return { title, selection, maxCards: input.maxCards, showEmail: input.showEmail, showPhone: input.showPhone, showPortraits: input.showPortraits, hideContact: input.hideContact };
}

function sameSelection(left: WebsitePeopleSectionSelection, right: WebsitePeopleSectionSelection) {
  if (left.mode === "cards" && right.mode === "cards") {
    return left.cardIds.length === right.cardIds.length && left.cardIds.every((id, position) => id === right.cardIds[position]);
  }
  if (left.mode === "tag" && right.mode === "tag") return left.tagId === right.tagId;
  return left.mode === "role" && right.mode === "role" && approvalKey(left.approval) === approvalKey(right.approval);
}

async function availableCards(client: PoolClient, departmentId: string) {
  const { cte, params } = await prepareWebsitePeoplePublication(client, departmentId);
  return { params, sql: `${cte}, selectable_cards AS (
    SELECT card.id,COALESCE(person.first_name,card.first_name) AS "firstName",COALESCE(person.last_name,card.last_name) AS "lastName"
      FROM people_website_cards card LEFT JOIN website_publication_contacts person ON person.contact_id=card.contact_id
     WHERE card.department_id=$1 AND card.published_at<=now()
       AND (person.contact_id IS NOT NULL OR (card.contact_id IS NULL AND card.manual_consent_at<=now()))
  )` };
}

async function validateSelection(client: PoolClient, departmentId: string, selection: WebsitePeopleSectionSelection, current?: WebsitePeopleSectionSelection) {
  if (current && sameSelection(current, selection)) return true;
  if (selection.mode === "tag") return tagSelectable(client, departmentId, selection.tagId);
  if (selection.mode === "role") {
    const { approval } = selection;
    const [group] = await readWebsitePeopleSourceGroups(client, departmentId, [approval.groupId]);
    return !!group?.roles.some(role => approvalKey({ ...role, groupId: group.groupId }) === approvalKey(approval));
  }
  const previous = new Set(current?.mode === "cards" ? current.cardIds : []);
  const added = selection.cardIds.filter(id => !previous.has(id));
  if (!added.length) return true;
  const { sql, params } = await availableCards(client, departmentId);
  const { rowCount } = await client.query(`${sql} SELECT id FROM selectable_cards WHERE id=ANY($5::uuid[])`, [...params, added]);
  return rowCount === added.length;
}

async function readCurrent(client: PoolClient, departmentId: string, id: string) {
  const { rows: [section] } = await client.query<WebsitePeopleSection>(
    `SELECT ${columns} FROM people_website_sections WHERE department_id=$1 AND id=$2 FOR UPDATE`, [departmentId, id],
  );
  return section;
}

async function save(client: PoolClient, departmentId: string, raw: SectionInput, target?: { id: string; revision: number }): Promise<Result> {
  const input = normalize(raw);
  if (!input) return { status: 400, body: invalid };
  const current = target ? await readCurrent(client, departmentId, target.id) : undefined;
  if (target && !current) return { status: 404, body: missing };
  if (current && current.revision !== target?.revision) return { status: 409, body: stale };
  const hideContact = input.hideContact ?? current?.hideContact ?? false;
  if (current && current.title === input.title && current.maxCards === input.maxCards
    && current.showEmail === input.showEmail && current.showPhone === input.showPhone && current.showPortraits === input.showPortraits && Boolean(current.hideContact) === hideContact
    && sameSelection(current.selection, input.selection)) return { status: 200, body: current };
  if (current && current.revision >= maxRevision) return { status: 409, body: stale };
  if (!await validateSelection(client, departmentId, input.selection, current?.selection)) return { status: 400, body: invalid };

  const args = [departmentId, current?.id ?? randomUUID(), input.title, JSON.stringify(input.selection),
    input.maxCards, input.showEmail, input.showPhone, input.showPortraits, hideContact];
  const { rows: [section] } = current ? await client.query<WebsitePeopleSection>(
    `UPDATE people_website_sections SET title=$3,selection=$4::jsonb,max_cards=$5,show_email=$6,show_phone=$7,
        show_portraits=$8,hide_contact=$9,published_at=NULL,revision=revision+1 WHERE department_id=$1 AND id=$2 RETURNING ${columns}`, args,
  ) : await client.query<WebsitePeopleSection>(
    `INSERT INTO people_website_sections(department_id,id,revision,title,selection,max_cards,show_email,show_phone,show_portraits,hide_contact)
      VALUES($1,$2,1,$3,$4::jsonb,$5,$6,$7,$8,$9) RETURNING ${columns}`, args,
  );
  return { status: current ? 200 : 201, body: section };
}

async function changeState(
  client: PoolClient, departmentId: string, id: string, expectedRevision: number, mode: "publish" | "withdraw" | "delete",
): Promise<Result> {
  const current = await readCurrent(client, departmentId, id);
  if (!current) return { status: 404, body: missing };
  if (current.revision !== expectedRevision) return { status: 409, body: stale };
  if (mode === "delete") {
    await client.query("DELETE FROM people_website_sections WHERE department_id=$1 AND id=$2", [departmentId, id]);
    return { status: 204 };
  }
  const live = mode === "publish";
  if (Boolean(current.publishedAt) === live) return { status: 200, body: current };
  if (current.revision >= maxRevision) return { status: 409, body: stale };
  const { rows: [section] } = await client.query<WebsitePeopleSection>(
    `UPDATE people_website_sections SET published_at=CASE WHEN $3 THEN statement_timestamp() ELSE NULL END,revision=revision+1
      WHERE department_id=$1 AND id=$2 RETURNING ${columns}`, [departmentId, id, live],
  );
  return { status: 200, body: section };
}

async function readChoices(client: PoolClient, departmentId: string, search: string, offset: number, tagSearch: string): Promise<Result> {
  if (/\p{Cc}/u.test(search + tagSearch)) return { status: 400, body: { error: "Enter valid search text." } };
  const { sql, params } = await availableCards(client, departmentId);
  const { rows: cards } = await client.query<Choice>(
    `${sql} SELECT id,"firstName","lastName" FROM selectable_cards
      WHERE $5='' OR strpos(lower(concat_ws(' ',"firstName","lastName")),lower($5))>0
      ORDER BY lower("lastName"),lower("firstName"),id LIMIT $6 OFFSET $7`, [...params, search.trim(), pageSize + 1, offset],
  );
  const { rows: tags } = await client.query<{ id: string; label: string }>(
    `SELECT id,label FROM people_website_tags WHERE department_id=$1 AND visible
      AND ($2='' OR strpos(lower(label),lower($2))>0) ORDER BY sort_order,lower(label),id LIMIT 100`, [departmentId, tagSearch.trim()],
  );
  return { status: 200, body: { cards: cards.slice(0, pageSize), nextOffset: cards.length > pageSize ? offset + pageSize : null, tags } };
}

async function authorize(client: PoolClient, departmentId: string, userId: string, write: boolean): Promise<Result | null> {
  const { rows: [site] } = await client.query<{ enabled: boolean }>(
    `SELECT 'people-records'=ANY(site.enabled_modules) AS enabled
         FROM departments site JOIN department_memberships membership ON membership.department_id=site.id
         JOIN app_users account ON account.id=membership.user_id
        WHERE site.id=$1 AND membership.user_id=$2 AND membership.role='site_admin'
          AND account.is_enabled AND NOT account.is_service_user
          AND NOT (account.must_change_password AND account.can_change_password)
        ${write ? "FOR SHARE OF site,membership,account" : ""}`, [departmentId, userId],
  );
  if (!site) return { status: 403, body: denied };
  return site.enabled ? null : { status: 404, body: { error: "People Records is disabled for this location." } };
}

export function registerWebsitePeopleSections(app: FastifyInstance, context: ModuleServerContext) {
  async function noStore(_request: FastifyRequest, reply: FastifyReply, payload: unknown) {
    reply.header("Cache-Control", "private, no-store");
    return payload;
  }
  async function run(request: FastifyRequest, reply: FastifyReply, write: boolean, action: Action) {
    const { pool, isDatabaseReady, activation } = context;
    if (!pool || !isDatabaseReady() || !activation.isEnabled()) return reply.code(503).send(unavailable);
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const user = request.authenticatedUser;
    if (!user || user.isServiceUser || request.activeDepartmentRole !== "site_admin") return reply.code(403).send(denied);
    if (write && !context.validateMutation(request, reply)) return reply;
    const client = await pool.connect();
    try {
      await client.query(write ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      if (write) {
        if (!await context.lockDepartmentForWrite(client, departmentId)) {
          await client.query("ROLLBACK");
          return reply.code(423).send({ error: "This location is read-only." });
        }
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended('website-people:' || $1::text,0))", [departmentId]);
      }
      const denied = await authorize(client, departmentId, user.id, write);
      const result = denied ?? await action(client, departmentId);
      await client.query(result.status < 400 ? "COMMIT" : "ROLLBACK");
      return reply.code(result.status).send(result.body);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  const options = { onSend: noStore, config: { realtimeBroadcast: false as const } };
  app.get(base, options, (request, reply) => run(request, reply, false, async (client, departmentId) => {
    const { rows } = await client.query<WebsitePeopleSection>(
      `SELECT ${columns} FROM people_website_sections WHERE department_id=$1 ORDER BY lower(title),id`, [departmentId],
    );
    return { status: 200, body: { sections: rows } };
  }));
  app.get<{ Querystring: { q?: string; offset?: number; tagQ?: string } }>(base + "/choices", {
    ...options, schema: { querystring: {
      type: "object", additionalProperties: false, properties: {
        q: { type: "string", maxLength: 120 }, offset: { type: "integer", minimum: 0, maximum: maxRevision - pageSize },
        tagQ: { type: "string", maxLength: 120 },
      },
    } },
  }, (request, reply) => run(request, reply, false,
    (client, departmentId) => readChoices(client, departmentId, request.query.q ?? "", request.query.offset ?? 0, request.query.tagQ ?? "")));
  app.post<{ Body: SectionInput }>(base, {
    ...options, schema: { body: { type: "object", additionalProperties: false, required: Object.keys(fields).filter(key => key !== "hideContact"), properties: fields } },
  }, (request, reply) => run(request, reply, true, (client, departmentId) => save(client, departmentId, request.body)));
  app.put<{ Params: { id: string }; Body: SectionInput & Revision }>(base + "/:id", {
    ...options, schema: { params: idParams, body: {
      ...revisionBody, required: [...revisionBody.required, ...Object.keys(fields).filter(key => key !== "hideContact")], properties: { ...revisionBody.properties, ...fields },
    } },
  }, (request, reply) => run(request, reply, true,
    (client, departmentId) => save(client, departmentId, request.body, { id: request.params.id, revision: request.body.expectedRevision })));
  for (const mode of ["publish", "withdraw", "delete"] as const) {
    app.route<{ Params: { id: string }; Body: Revision }>({
      ...options, method: mode === "delete" ? "DELETE" : "POST", url: base + "/:id" + (mode === "delete" ? "" : "/" + mode),
      schema: { params: idParams, body: revisionBody },
      handler: (request, reply) => run(request, reply, true,
        (client, departmentId) => changeState(client, departmentId, request.params.id, request.body.expectedRevision, mode)),
    });
  }
}
