import { createHash, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import type { GroupCatalogDepartment } from "./group-directory-catalog.js";
import { readGroupInfoAccess, readGroupInfoAccount } from "./group-info-access.js";
import {
  groupInfoAudiences, groupInfoFieldLimit, groupInfoKinds, groupInfoPositionLimit,
  normalizeGroupInfoLabel, normalizeGroupInfoOptions, normalizeGroupInfoValue,
  type GroupInfoAudience, type GroupInfoDefinition, type GroupInfoKind, type GroupInfoOptionDraft, type GroupInfoValue,
} from "./group-info-value.js";

const definitionsPath = "/api/groups/info-fields";
const valuesPath = "/api/groups/:id/info-fields";
const fieldColumns = "id,label,kind,audience,active,position,revision,options";
const maxRevision = 2_147_483_647;
const uuid = { type: "string", format: "uuid" } as const;
const uuidPattern = "^[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$";
const idParams = { type: "object", additionalProperties: false, required: ["id"], properties: { id: uuid } } as const;
const labelSchema = { type: "string", minLength: 1, maxLength: 100 } as const;
const activeSchema = { enum: [true, false] } as const;
const expectedRevisionSchema = { type: "integer", minimum: 0, maximum: maxRevision } as const;
const optionSchema = { type: "array", maxItems: 100, items: {
  type: "object", additionalProperties: false, required: ["label"], properties: { id: uuid, label: labelSchema },
} } as const;
const definitionProperties = { label: labelSchema, audience: { type: "string", enum: groupInfoAudiences }, active: activeSchema, options: optionSchema } as const;
const editTokenSchema = { type: "string", pattern: "^[a-f0-9]{64}$" } as const;
const noRealtime = { realtimeBroadcast: false } as const;
type DefinitionDraft = { label: string; audience: GroupInfoAudience; active?: boolean; options?: GroupInfoOptionDraft[] };
type NewDefinition = DefinitionDraft & { kind: GroupInfoKind };
type ChangedDefinition = Partial<DefinitionDraft> & { expectedRevision: number; position?: number };
type GroupValues = Record<string, GroupInfoValue>;
type ValuesRow = { revision: number; values: GroupValues };
type ValuesDraft = { expectedRevision: string; values: Record<string, GroupInfoValue | null> };

function reject(reply: FastifyReply, status: number, error: string) {
  reply.code(status);
  return { error };
}

function visibleValues(fields: readonly GroupInfoDefinition[], stored: GroupValues) {
  return Object.fromEntries(fields.filter(field => Object.hasOwn(stored, field.id)).map(field => [field.id, stored[field.id]]));
}

function groupInfoEditToken(departmentId: string, groupId: string, fields: readonly GroupInfoDefinition[], values: GroupValues) {
  return createHash("sha256").update(JSON.stringify([
    departmentId.toLowerCase(), groupId.toLowerCase(), fields.map(field => [field.id, field.revision, values[field.id] ?? null]),
  ])).digest("hex");
}

async function lockCatalog(client: PoolClient, departmentId: string, exclusive: boolean) {
  const lock = exclusive ? "pg_advisory_xact_lock" : "pg_advisory_xact_lock_shared";
  await client.query(`SELECT ${lock}(hashtextextended($1,0))`, [`group-info-field-definitions:${departmentId}`]);
}

async function definitions(client: PoolClient, departmentId: string, audiences?: readonly GroupInfoAudience[]) {
  const { rows } = await client.query<GroupInfoDefinition>(
    `SELECT ${fieldColumns} FROM group_info_field_definitions WHERE department_id=$1
      AND ($2::text[] IS NULL OR (active AND audience=ANY($2))) ORDER BY position,lower(label),id`,
    [departmentId, audiences ?? null],
  );
  return rows;
}

export function registerGroupInfoFields(routes: FastifyInstance, context: ModuleServerContext, department: GroupCatalogDepartment) {
  async function scoped<T>(request: FastifyRequest, reply: FastifyReply, mode: "catalog-read" | "catalog-write" | "values-read" | "values-write",
    apply: (client: PoolClient, departmentId: string, account: NonNullable<Awaited<ReturnType<typeof readGroupInfoAccount>>>) => Promise<T>,
  ) {
    reply.header("Cache-Control", "private, no-store");
    if (!request.authenticatedUser) return reply.code(401).send({ error: "Sign in to view group information." });
    const write = mode.endsWith("-write");
    const catalog = mode.startsWith("catalog-");
    if (write && !context.validateMutation(request, reply)) return reply;
    const departmentId = await department(request, reply, catalog ? "groups_manage" : undefined);
    if (!departmentId) return reply;
    const client = await context.pool!.connect();
    try {
      // Reads use one authorization/data snapshot. Writers serialize definitions against value edits.
      await client.query(write ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      if (write && !await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      if (write) await lockCatalog(client, departmentId, catalog);
      const account = await readGroupInfoAccount(client, departmentId, request.authenticatedUser.id, write);
      if (!account || (catalog && !account.manager)) {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "You do not have access to this group information." });
      }
      const result = await apply(client, departmentId, account);
      await client.query(reply.statusCode >= 400 ? "ROLLBACK" : "COMMIT");
      return reply.send(result);
    } catch (error) {
      await client.query("ROLLBACK");
      const failure = error as { code?: string; constraint?: string };
      if (failure.code === "23505" && failure.constraint === "group_info_field_definitions_active_label_uidx") {
        return reply.code(409).send({ error: "An active group information field already uses this label." });
      }
      throw error;
    } finally { client.release(); }
  }

  routes.get(definitionsPath, (request, reply) => scoped(request, reply, "catalog-read", async (client, departmentId) => (
    { fields: await definitions(client, departmentId) }
  )));

  routes.post<{ Body: NewDefinition }>(definitionsPath, {
    config: noRealtime,
    schema: { body: { type: "object", additionalProperties: false, required: ["label", "kind", "audience"],
      properties: { ...definitionProperties, kind: { type: "string", enum: groupInfoKinds } },
    } },
  }, (request, reply) => scoped(request, reply, "catalog-write", async (client, departmentId) => {
    const { kind, audience, active = true } = request.body;
    const label = normalizeGroupInfoLabel(request.body.label);
    const options = normalizeGroupInfoOptions(kind, request.body.options ?? []);
    if (!label || !options) return reject(reply, 400, "Enter a valid field label and distinct options for the selected field type.");
    const { rows: [state] } = await client.query<{ count: number; nextPosition: number }>(
      `SELECT count(*)::int AS count, LEAST(COALESCE(MAX(position)+1,0),$2) AS "nextPosition"
         FROM group_info_field_definitions WHERE department_id=$1`,
      [departmentId, groupInfoPositionLimit],
    );
    if (state.count >= groupInfoFieldLimit) return reject(reply, 409, "This location has reached the group information field limit.");
    const { rows: [field] } = await client.query<GroupInfoDefinition>(
      `INSERT INTO group_info_field_definitions(id,department_id,label,kind,audience,active,position,options)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb) RETURNING ${fieldColumns}`,
      [randomUUID(), departmentId, label, kind, audience, active, state.nextPosition, JSON.stringify(options)],
    );
    reply.code(201);
    return { field };
  }));

  routes.patch<{ Params: { id: string }; Body: ChangedDefinition }>(definitionsPath + "/:id", {
    config: noRealtime,
    schema: { params: idParams, body: { type: "object", additionalProperties: false, required: ["expectedRevision"], minProperties: 2,
      properties: { ...definitionProperties, expectedRevision: expectedRevisionSchema,
        position: { type: "integer", minimum: 0, maximum: groupInfoPositionLimit },
      },
    } },
  }, (request, reply) => scoped(request, reply, "catalog-write", async (client, departmentId) => {
    const { rows: [current] } = await client.query<GroupInfoDefinition>(
      `SELECT ${fieldColumns} FROM group_info_field_definitions WHERE department_id=$1 AND id=$2 FOR UPDATE`,
      [departmentId, request.params.id],
    );
    if (!current) return reject(reply, 404, "Group information field not found at this location.");
    const draft = request.body;
    if (current.revision !== draft.expectedRevision) return reject(reply, 409, "This field changed. Reload the field before saving.");
    const label = draft.label === undefined ? current.label : normalizeGroupInfoLabel(draft.label);
    const options = draft.options === undefined ? current.options : normalizeGroupInfoOptions(current.kind, draft.options, current.options);
    if (!label || !options) return reject(reply, 400, "Enter a valid field label and distinct options for the selected field type.");
    const keptIds = new Set(options.map(option => option.id));
    const removedIds = current.options.filter(option => !keptIds.has(option.id)).map(option => option.id);
    if (removedIds.length) {
      const used = await client.query(
        `SELECT 1 FROM group_info_value_sets record
          CROSS JOIN unnest($3::text[]) choice(id)
         WHERE record.department_id=$1 AND (record.values->$2::text=to_jsonb(choice.id) OR
               (jsonb_typeof(record.values->$2::text)='array' AND (record.values->$2::text) ? choice.id)) LIMIT 1`,
        [departmentId, current.id, removedIds],
      );
      if (used.rowCount) return reject(reply, 409, "Clear this option from group information before removing it.");
    }
    const audience = draft.audience ?? current.audience;
    const active = draft.active ?? current.active;
    const position = draft.position ?? current.position;
    if (label === current.label && audience === current.audience && active === current.active && position === current.position
        && JSON.stringify(options) === JSON.stringify(current.options)) return { field: current };
    if (current.revision === maxRevision) return reject(reply, 409, "This field cannot be revised further.");
    const { rows: [field] } = await client.query<GroupInfoDefinition>(
      `UPDATE group_info_field_definitions SET label=$3,audience=$4,active=$5,position=$6,options=$7::jsonb,revision=revision+1
       WHERE department_id=$1 AND id=$2 RETURNING ${fieldColumns}`,
      [departmentId, current.id, label, audience, active, position, JSON.stringify(options)],
    );
    return { field };
  }));

  async function groupDetails(client: PoolClient, reply: FastifyReply, departmentId: string, groupId: string,
    account: NonNullable<Awaited<ReturnType<typeof readGroupInfoAccount>>>, draft?: ValuesDraft,
  ) {
    const access = await readGroupInfoAccess(client, departmentId, groupId, account, Boolean(draft));
    if (!access) return reject(reply, 404, "Group not found at this location.");
    if (draft && !access.canEdit) return reject(reply, 403, "You do not have permission to change this group information.");
    const fields = await definitions(client, departmentId, access.audiences);
    const { rows: [stored] } = await client.query<ValuesRow>(
      "SELECT revision,values FROM group_info_value_sets WHERE department_id=$1 AND group_id=$2",
      [departmentId, groupId],
    );
    const revision = stored?.revision ?? 0;
    const current = stored?.values ?? {};
    const currentToken = access.canEdit ? groupInfoEditToken(departmentId, groupId, fields, current) : null;
    const details = { fields, values: visibleValues(fields, current), canEdit: access.canEdit, revision: currentToken };
    if (!draft) return details;
    if (draft.expectedRevision !== currentToken) return reject(reply, 409, "This group information changed. Reload it before saving.");
    const fieldById = new Map(fields.map(field => [field.id, field]));
    const next = { ...current };
    const seen = new Set<string>();
    let changed = false;
    for (const [rawId, input] of Object.entries(draft.values)) {
      const id = rawId.toLowerCase();
      const field = fieldById.get(id);
      if (!field || seen.has(id)) return reject(reply, 400, "Choose each editable group information field once.");
      seen.add(id);
      const normalized = normalizeGroupInfoValue(field, input);
      if (normalized === undefined) return reject(reply, 400, "A group information value is invalid for its field type.");
      if (normalized === null) {
        if (!Object.hasOwn(next, id)) continue;
        if (field.kind === "either_or") return reject(reply, 409, "Choose another option for this either-or field. An existing selection cannot be cleared.");
        delete next[id];
        changed = true;
      } else if (JSON.stringify(next[id]) !== JSON.stringify(normalized)) {
        next[id] = normalized;
        changed = true;
      }
    }
    if (!changed) return details;
    if (revision === maxRevision) return reject(reply, 409, "This group information cannot be revised further.");
    const updatedRevision = revision + 1;
    await client.query(
      `INSERT INTO group_info_value_sets(department_id,group_id,revision,values) VALUES($1,$2,$3,$4::jsonb)
       ON CONFLICT(department_id,group_id) DO UPDATE SET revision=EXCLUDED.revision,values=EXCLUDED.values`,
      [departmentId, groupId, updatedRevision, JSON.stringify(next)],
    );
    return { ...details, values: visibleValues(fields, next), revision: groupInfoEditToken(departmentId, groupId, fields, next) };
  }

  routes.get<{ Params: { id: string } }>(valuesPath, { schema: { params: idParams } }, (request, reply) =>
    scoped(request, reply, "values-read", (client, departmentId, account) => groupDetails(client, reply, departmentId, request.params.id, account)));

  routes.put<{ Params: { id: string }; Body: ValuesDraft }>(valuesPath, {
    config: noRealtime,
    schema: { params: idParams, body: { type: "object", additionalProperties: false, required: ["expectedRevision", "values"], properties: {
      expectedRevision: editTokenSchema,
      values: { type: "object", maxProperties: groupInfoFieldLimit, propertyNames: { pattern: uuidPattern } },
    } } },
  }, (request, reply) => scoped(request, reply, "values-write", (client, departmentId, account) =>
    groupDetails(client, reply, departmentId, request.params.id, account, request.body)));
}
