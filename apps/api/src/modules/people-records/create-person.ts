import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import type { CreateContact } from "@smart-church/contracts";
import { cleanContactInput, contactInputProperties } from "../../contact-input.js";
import { creationConsentProperties, prepareCreationConsent, writeCreationConsent, PrivacyConsentError, validatePersonCreationMutation, type CreationConsentInput } from "../../person-creation-consent.js";
import { hasLocationPermission } from "../../location-grants.js";
import { enqueuePrivacyNotice } from "../email-worker/privacy-notices.js";
import { lockGroupDirectoryCatalog } from "../community/group-directory-catalog.js";
import { readGroupInfoAccount } from "../community/group-info-access.js";
import { hasGroupTypeRoleStorage, readAssignableGroupTypeRole, replaceGroupMemberTypeRoles } from "../community/group-type-roles.js";
import { checkGroupAdmissionCapacity } from "../community/signup-capacity.js";
import { readSignupForm } from "../community/signup-form.js";
import type { ModuleServerContext } from "../module-sdk.js";
import { withChoiceDefinitionWrite } from "./choice-rename.js";
import { normalizePostalAddress, postalAddressSchema, type PostalAddress } from "./postal-address.js";

import { normalizePeopleLocalDateTime } from "./local-datetime.js";
import { normalizeMultilineField } from "./multiline-field.js";
import { validPeopleNumber } from "./number-field.js";

import { validPeopleChoices } from "./multiselect-field.js";

type FieldValue = string | boolean | number | string[];
type NewPerson = CreateContact & CreationConsentInput & { postalAddress?: PostalAddress; fields?: Record<string, unknown>; initialGroupIds?: string[] };
type CreationGroup = { id: string; name: string; typeId: string; typeName: string; roleName: string };
const creationGroupScope = `FROM church_groups grp JOIN group_type_definitions type
  ON type.department_id=grp.department_id AND type.legacy_label=grp.group_type
  WHERE grp.department_id=$1 AND grp.source_system IS NULL AND grp.status='active'
    AND type.archived_at IS NULL AND to_jsonb(type)->>'show_in_person_creation'='true'`;

function canAssignInitialGroups(request: FastifyRequest) {
  return hasLocationPermission(request.activeDepartmentRole ?? null, request.activeDepartmentPermissions ?? null, "groups_manage");
}

async function creationGroupChoices(db: Pool, departmentId: string, actorId: string) {
  if (!await hasGroupTypeRoleStorage(db)) return [];
  const { rows } = await db.query<CreationGroup>(
    `SELECT grp.id,grp.name,type.id AS "typeId",type.name AS "typeName",COALESCE((
       SELECT role.name FROM group_type_role_definitions role
        WHERE role.department_id=type.department_id AND role.group_type_id=type.id
          AND role.kind='participation' AND role.is_default AND NOT role.hidden AND role.archived_at IS NULL
     ),'Member') AS "roleName"
     ${creationGroupScope}
       AND smart_church_group_visible(grp.id,grp.department_id,$2)
     ORDER BY type.position,lower(type.name),type.id,lower(grp.name),grp.id`,
    [departmentId, actorId],
  );
  return rows;
}

type InitialMembership = { groupId: string; groupTypeRoleId: string | null };

async function prepareInitialMemberships(
  client: PoolClient, departmentId: string, actorId: string, groupIds: string[],
): Promise<{ memberships: InitialMembership[] } | { status: 403 | 409; error: string }> {
  const account = await readGroupInfoAccount(client, departmentId, actorId, true);
  if (!account?.manager || !account.peopleManager) {
    return { status: 403, error: "People and Groups management access is required to set initial memberships." } as const;
  }
  const unavailable = { status: 409, error: "One or more selected groups are no longer available in this location. Review the initial groups and try again." } as const;
  if (!await hasGroupTypeRoleStorage(client)) return unavailable;
  await lockGroupDirectoryCatalog(client, departmentId);
  const { rows: groups } = await client.query<{ id: string; name: string }>(
    `SELECT grp.id,grp.name ${creationGroupScope}
      AND grp.id=ANY($2::uuid[]) AND smart_church_group_visible(grp.id,grp.department_id,$3)
      ORDER BY grp.id FOR UPDATE OF grp FOR SHARE OF type`,
    [departmentId, groupIds, actorId],
  );
  if (groups.length !== groupIds.length) return unavailable;
  const memberships: InitialMembership[] = [];
  for (const group of groups) {
    const form = await readSignupForm(client, departmentId, group.id);
    if (await checkGroupAdmissionCapacity(client, departmentId, group.id, "active", "Member", form.policy)) {
      return { status: 409, error: "There is no available member place in “" + group.name + "”. Remove it from the initial groups and try again." } as const;
    }
    const defaultRole = await readAssignableGroupTypeRole(client, departmentId, group.id);
    memberships.push({ groupId: group.id, groupTypeRoleId: defaultRole?.id ?? null });
  }
  return { memberships } as const;
}
type CreationField = { id: string; field_key: string; field_type: string; label: string; required: boolean; options: unknown; text_max_length: number | null };
type DepartmentResolver = (request: FastifyRequest, reply: FastifyReply, write?: boolean) => Promise<string | null>;
type WriteHistory = (
  departmentId: string, contactId: string, request: FastifyRequest, action: string,
  subject: string, before: unknown, after: unknown, client: PoolClient,
) => Promise<void>;
function validValue(field: CreationField, value: unknown): value is FieldValue {
  if (field.field_type === "multiselect") return validPeopleChoices(value, field.options);
  if (field.field_type === "number") return validPeopleNumber(value, field.text_max_length ?? undefined);
  if (field.field_type === "boolean") return typeof value === "boolean";
  if (typeof value !== "string" || !value.trim()) return false;
  if (field.field_type === "text" || field.field_type === "multiline") return value.length <= (field.text_max_length ?? 2000);
  if (field.field_type === "select") return Array.isArray(field.options) && field.options.includes(value);
  if (field.field_type === "datetime") return normalizePeopleLocalDateTime(value) !== null;
  if (field.field_type !== "date" || !/^(?!0000-)\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00Z");
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function registerPersonCreation(routes: FastifyInstance, context: ModuleServerContext, department: DepartmentResolver, writeHistory: WriteHistory) {
  routes.get("/api/people-records/creation-groups", async (request, reply) => {
    const departmentId = await department(request, reply, true);
    if (!departmentId) return reply;
    if (!canAssignInitialGroups(request)) {
      return reply.code(403).send({ error: "People and Groups management access is required to set initial memberships." });
    }
    return reply.header("Cache-Control", "private, no-store").send(await creationGroupChoices(context.pool!, departmentId, request.authenticatedUser!.id));
  });

  routes.post<{ Body: NewPerson }>("/api/people-records/people", {
    schema: { body: { type: "object", additionalProperties: false, required: ["firstName", "lastName", "status"], properties: {
      ...contactInputProperties,
      ...creationConsentProperties,
      postalAddress: postalAddressSchema,
      initialGroupIds: { type: "array", maxItems: 100, uniqueItems: true, items: { type: "string", format: "uuid" } },
      fields: {
        type: "object",
        propertyNames: { type: "string", format: "uuid" },
        additionalProperties: true,
      },
    } } },
  }, async (request, reply) => {
    const departmentId = await department(request, reply, true);
    if (!departmentId || !validatePersonCreationMutation(context,request,reply)) return reply;
    const input = cleanContactInput(request.body);
    if (!input.firstName || !input.lastName) return reply.code(400).send({ error: "First and last name are required." });
    const provided = request.body.fields ?? {};
    const postalAddress = normalizePostalAddress(request.body.postalAddress);
    const groupIds = (request.body.initialGroupIds ?? []).map(id => id.toLowerCase());
    if (groupIds.length && !canAssignInitialGroups(request)) {
      return reply.code(403).send({ error: "People and Groups management access is required to set initial memberships." });
    }
    if (new Set(groupIds).size !== groupIds.length) {
      return reply.code(400).send({ error: "Select each initial group once." });
    }

    try {
    const created = await withChoiceDefinitionWrite(context.pool!, departmentId, async (client) => {
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        return { status: 409, error: "This location cannot be changed on this installation." } as const;
      }
      const { rows: fields } = await client.query<CreationField>(
        `SELECT id,field_key,field_type,label,required,options,text_max_length FROM people_record_fields
          WHERE department_id=$1 AND active AND show_on_create ORDER BY position,label,id FOR SHARE`, [departmentId],
      );
      const available = new Set(fields.map((field) => field.id));
      if (Object.keys(provided).some((id) => !available.has(id))) {
        return { status: 409, error: "The available fields changed. Refresh the People form and try again." } as const;
      }
      const values: { field: CreationField; value: FieldValue }[] = [];
      for (const field of fields) {
        const raw = provided[field.id];
        const value = field.field_type === "multiline" && typeof raw === "string" ? normalizeMultilineField(raw) : raw;
        if (value === undefined || value === "" || (field.field_type === "multiselect" && Array.isArray(value) && value.length === 0)) {
          if (field.required) return { status: 400, error: "Enter a value for “" + field.label + "”." } as const;
          continue;
        }
        if (!validValue(field, value)) return { status: 400, error: "Choose a valid value for “" + field.label + "”." } as const;
        values.push({ field, value: field.field_type === "datetime" ? normalizePeopleLocalDateTime(value)! : value });
      }
      const actorId = request.authenticatedUser?.id ?? "";
      const initial = groupIds.length
        ? await prepareInitialMemberships(client, departmentId, actorId, groupIds)
        : { memberships: [] };
      if ("error" in initial) return initial;

      const consent=await prepareCreationConsent(client,request,departmentId,request.body);
      const id = randomUUID();
      await client.query(
        `INSERT INTO contacts(id,department_id,first_name,last_name,email,phone,status,postal_address)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
        [id, departmentId, input.firstName, input.lastName, input.email, input.phone, input.status, JSON.stringify(postalAddress)],
      );
      await writeCreationConsent(client,departmentId,id,request,consent);
      await enqueuePrivacyNotice(client,{departmentId,contactId:id,email:input.email??null});
      await writeHistory(departmentId, id, request, "person_created", "profile", undefined, { status: input.status }, client);
      for (const { field, value } of values) {
        await client.query(
          "INSERT INTO people_record_values(department_id,contact_id,field_id,value,updated_by) VALUES($1,$2,$3,$4::jsonb,$5)",
          [departmentId, id, field.id, JSON.stringify(value), request.authenticatedUser?.id ?? null],
        );
        await writeHistory(departmentId, id, request, "field_updated", field.id, undefined, value, client);
      }
      if (initial.memberships.length) {
        await client.query("SELECT set_config('smart_church.actor_id',$1,true),set_config('smart_church.department_id',$2,true)", [actorId, departmentId]);
        await client.query(
          `INSERT INTO group_members(group_id,contact_id,role,status,joined_on)
           SELECT group_id,$1,'Member','active',CURRENT_DATE FROM unnest($2::uuid[]) AS selected(group_id)`,
          [id, groupIds],
        );
        for (const { groupId, groupTypeRoleId } of initial.memberships) {
          if (groupTypeRoleId) await replaceGroupMemberTypeRoles(client, departmentId, groupId, [{ contactId: id, groupTypeRoleId }]);
        }
      }
      return { person: { id, ...input, postalAddress, archivedAt: null,
        fields: Object.fromEntries(values.map(({ field, value }) => [field.field_key, value])) } };
    });
    if ("error" in created) return reply.code(created.status ?? 400).send({ error: created.error });
    context.realtime.publish("core:contacts:changed", departmentId, { contactId: created.person.id });
    context.realtime.publish("people-records:changed", departmentId, { contactId: created.person.id });
    if (groupIds.length) context.realtime.publish("core:groups:changed", departmentId, { action: "member-added" });
    return reply.code(201).send(created.person);
    }catch(error){
      if(error instanceof PrivacyConsentError)return reply.code(error.status).send({error:error.message});
      throw error;
    }
  });
}
