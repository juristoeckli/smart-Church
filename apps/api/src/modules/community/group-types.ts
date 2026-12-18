import { createHash, randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { mfaKeyAvailable } from "../../auth-mfa.js";
import { groupCatalogWriter, type GroupCatalogDepartment } from "./group-directory-catalog.js";
import { readGroupInfoAccount } from "./group-info-access.js";
import { readGroupTypeRoles } from "./group-type-roles.js";
import { canManagePeopleFields } from "../people-records/field-privacy.js";

type Query = Pick<PoolClient, "query">;
type TypeFields = { name: string; pluralName: string; code: string; color: string; description: string };
type TypeSettings = { requiresLeader: boolean; showInPersonCreation: boolean };
type GroupType = TypeFields & TypeSettings & { id: string; legacyLabel: string; position: number; archivedAt: Date | null; revision: number };
type NewType = TypeFields & Partial<TypeSettings> & { legacyLabel?: string; expectedLegacyRevision?: string };
type TypeChanges = Partial<TypeFields & TypeSettings> & { expectedRevision: number; position?: number; archived?: boolean };
type Candidate = { label: string; groupCount: number; revision: string };
const path = "/api/groups/types";
const uuid = { type: "string", format: "uuid" } as const;
const nameSchema = { type: "string", minLength: 1, maxLength: 80 } as const;
const codePattern = "^[A-Za-z0-9][A-Za-z0-9_-]{0,23}$";
const colorPattern = "^#[0-9a-fA-F]{6}$";
const fields = {
  name: nameSchema,
  pluralName: nameSchema,
  code: { type: "string", pattern: codePattern },
  color: { type: "string", pattern: colorPattern },
  description: { type: "string", maxLength: 1000 },
  requiresLeader: { type: "boolean" },
  showInPersonCreation: { type: "boolean" },
} as const;
const params = { type: "object", additionalProperties: false, required: ["id"], properties: { id: uuid } } as const;
const typeColumns = 'id,legacy_label AS "legacyLabel",name,plural_name AS "pluralName",code,color,description,position,archived_at AS "archivedAt",revision,requires_leader AS "requiresLeader",show_in_person_creation AS "showInPersonCreation"';
const maxPosition = 10_000;
const maxRevision = 2_147_483_647;

function validName(value: string) {
  return value.length > 0 && Array.from(value).length <= 80 && !/\p{Cc}/u.test(value);
}

function normalizedFields(input: TypeFields) {
  const name = input.name.trim();
  const pluralName = input.pluralName.trim();
  const code = input.code.trim();
  const color = input.color.toLowerCase();
  const description = input.description.replace(/\r\n?/g, "\n").trim();
  if (!validName(name) || !validName(pluralName)
    || !new RegExp(codePattern).test(code) || !new RegExp(colorPattern).test(color)
    || /\p{Cc}/u.test(description.replace(/[\n\t]/g, ""))) return null;
  return { name, pluralName, code, color, description };
}

function adoptionRevision(departmentId: string, label: string, groupIds: readonly string[]) {
  return createHash("sha256").update(JSON.stringify([departmentId, label, groupIds])).digest("hex");
}

async function legacyLabels(db: Query, departmentId: string) {
  const { rows } = await db.query<{ id: string; label: string }>(
    `SELECT grp.id,grp.group_type AS label FROM church_groups grp
     WHERE grp.department_id=$1 AND grp.source_system IS NULL AND grp.group_type<>''
       AND NOT EXISTS (SELECT 1 FROM group_type_definitions type
         WHERE type.department_id=grp.department_id AND type.legacy_label=grp.group_type)
     ORDER BY grp.group_type,grp.id`, [departmentId],
  );
  const groups = new Map<string, string[]>();
  for (const { label, id } of rows) {
    if (label !== label.trim() || !validName(label)) continue;
    const ids = groups.get(label);
    if (ids) ids.push(id);
    else groups.set(label, [id]);
  }
  return Array.from(groups, ([label, ids]): Candidate => ({
    label, groupCount: ids.length, revision: adoptionRevision(departmentId, label, ids),
  }));
}

export async function readActiveGroupType(db: Query, departmentId: string, id: string) {
  const { rows: [type] } = await db.query<Pick<GroupType, "id" | "legacyLabel" | "name">>(
    'SELECT id,legacy_label AS "legacyLabel",name FROM group_type_definitions WHERE department_id=$1 AND id=$2 AND archived_at IS NULL FOR SHARE',
    [departmentId, id],
  );
  return type ?? null;
}

export function registerGroupTypes(routes: FastifyInstance, context: ModuleServerContext, department: GroupCatalogDepartment) {
  const write = groupCatalogWriter(context, department, "A group type already uses this name, code, or existing label.");
  routes.get(path, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const departmentId = await department(request, reply);
    if (!departmentId) return reply;
    const manager = request.activeDepartmentRole === "site_admin" || (request.activeDepartmentPermissions ?? []).includes("groups_manage");
    const { rows: types } = await context.pool!.query<GroupType>(
      `SELECT ${typeColumns} FROM group_type_definitions WHERE department_id=$1 ORDER BY position,lower(name),id`, [departmentId],
    );
    const rolesByType = new Map<string, Awaited<ReturnType<typeof readGroupTypeRoles>>>();
    for (const role of await readGroupTypeRoles(context.pool!, departmentId, manager, undefined, manager && canManagePeopleFields(request))) {
      const roles = rolesByType.get(role.groupTypeId);
      if (roles) roles.push(role);
      else rolesByType.set(role.groupTypeId, [role]);
    }
    return {
      types: types.map(type => ({ ...type, roles: rolesByType.get(type.id) ?? [] })),
      legacyLabels: manager ? await legacyLabels(context.pool!, departmentId) : [],
    };
  });

  routes.post<{ Body: NewType }>(path, { schema: { body: {
    type: "object", additionalProperties: false, required: ["name", "pluralName", "code", "color", "description"],
    properties: { ...fields, legacyLabel: nameSchema,
      expectedLegacyRevision: { type: "string", minLength: 64, maxLength: 64, pattern: "^[a-f0-9]{64}$" },
    },
  } } }, (request, reply) => write(request, reply, async (db, departmentId) => {
    const actor = request.authenticatedUser;
    if (!actor || !(await readGroupInfoAccount(db, departmentId, actor.id, true))?.manager) {
      reply.code(403);
      return { error: "Your permission to manage group types changed." };
    }
    const input = request.body;
    const values = normalizedFields(input);
    if (!values) { reply.code(400); return { error: "Enter valid group type details." }; }
    if ((input.legacyLabel === undefined) !== (input.expectedLegacyRevision === undefined)) {
      reply.code(400);
      return { error: "Choose an existing group type label and its current revision." };
    }
    const legacyLabel = input.legacyLabel ?? values.name;
    if (!validName(legacyLabel) || legacyLabel.trim() !== legacyLabel) {
      reply.code(400);
      return { error: "Choose a valid existing group type label." };
    }
    if (input.expectedLegacyRevision !== undefined) {
      const { rows } = await db.query<{ id: string }>(
        `SELECT grp.id FROM church_groups grp
           WHERE grp.department_id=$1 AND grp.source_system IS NULL AND grp.group_type=$2
             AND NOT EXISTS (SELECT 1 FROM group_type_definitions type WHERE type.department_id=$1 AND type.legacy_label=$2)
           ORDER BY grp.id FOR SHARE OF grp`, [departmentId, legacyLabel],
      );
      if (!rows.length || adoptionRevision(departmentId, legacyLabel, rows.map(group => group.id)) !== input.expectedLegacyRevision) {
        reply.code(409);
        return { error: "Groups using this label changed. Reload the type options before converting it." };
      }
    } else {
      const existing = await db.query(
        `SELECT 1 FROM church_groups WHERE department_id=$1 AND source_system IS NULL AND lower(group_type)=lower($2) LIMIT 1`,
        [departmentId, legacyLabel],
      );
      if (existing.rowCount) {
        reply.code(409);
        return { error: "A local group already uses this label. Choose the existing label to convert it explicitly." };
      }
    }

    const { rows: [type] } = await db.query<GroupType>(
      `INSERT INTO group_type_definitions(id,department_id,legacy_label,name,plural_name,code,color,description,position,requires_leader,show_in_person_creation)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,
         (SELECT LEAST(COALESCE(MAX(position)+1,0),$9) FROM group_type_definitions WHERE department_id=$2),$10,$11)
       RETURNING ${typeColumns}`,
      [randomUUID(), departmentId, legacyLabel, values.name, values.pluralName, values.code, values.color, values.description,
        maxPosition, input.requiresLeader ?? false, input.showInPersonCreation ?? false],
    );
    reply.code(201);
    return { type };
  }));

  routes.patch<{ Params: { id: string }; Body: TypeChanges }>(path + "/:id", { schema: { params, body: {
    type: "object", additionalProperties: false, required: ["expectedRevision"], minProperties: 2,
    properties: { ...fields, expectedRevision: { type: "integer", minimum: 1, maximum: maxRevision },
      position: { type: "integer", minimum: 0, maximum: maxPosition }, archived: { enum: [false, true] },
    },
  } } }, (request, reply) => write(request, reply, async (db, departmentId) => {
    const actor = request.authenticatedUser;
    if (!actor || !(await readGroupInfoAccount(db, departmentId, actor.id, true))?.manager) {
      reply.code(403);
      return { error: "Your permission to manage group types changed." };
    }
    const { id } = request.params;
    const { rows: [previous] } = await db.query<GroupType>(
      `SELECT ${typeColumns} FROM group_type_definitions WHERE department_id=$1 AND id=$2 FOR UPDATE`, [departmentId, id],
    );
    if (!previous) {
      reply.code(404);
      return { error: "Group type not found at this location." };
    }
    const input = request.body;
    if (Object.keys(input).length === 1) {
      reply.code(400);
      return { error: "Choose at least one group type setting to change." };
    }
    if (input.expectedRevision !== previous.revision) {
      reply.code(409);
      return { error: "This group type changed. Reload it before saving." };
    }
    const values = normalizedFields({
      name: input.name ?? previous.name, pluralName: input.pluralName ?? previous.pluralName,
      code: input.code ?? previous.code, color: input.color ?? previous.color, description: input.description ?? previous.description,
    });
    if (!values) { reply.code(400); return { error: "Enter valid group type details." }; }
    const position = input.position ?? previous.position;
    const archived = input.archived ?? Boolean(previous.archivedAt);
    if (archived !== Boolean(previous.archivedAt)) {
      const requiredRoles = await db.query(
        "SELECT 1 FROM group_type_role_definitions WHERE department_id=$1 AND group_type_id=$2 AND mfa_required LIMIT 1",
        [departmentId, id],
      );
      if (requiredRoles.rowCount && !await context.validateAccountSecuritySession?.(request, db, departmentId, "groups_manage")) {
        reply.code(403);
        return { error: "Account security management is required to archive or restore a group type with MFA policies." };
      }
      if (requiredRoles.rowCount && !archived && !mfaKeyAvailable()) {
        reply.code(503);
        return { error: "Two-factor authentication is unavailable." };
      }
    }
    const requiresLeader = input.requiresLeader ?? previous.requiresLeader;
    const showInPersonCreation = input.showInPersonCreation ?? previous.showInPersonCreation;
    if (values.name === previous.name && values.pluralName === previous.pluralName && values.code === previous.code
      && values.color === previous.color && values.description === previous.description && position === previous.position
      && archived === Boolean(previous.archivedAt) && requiresLeader === previous.requiresLeader
      && showInPersonCreation === previous.showInPersonCreation) return { type: previous };
    if (previous.revision === maxRevision) {
      reply.code(409);
      return { error: "This group type cannot be revised further." };
    }
    const { rows: [type] } = await db.query<GroupType>(
      `UPDATE group_type_definitions SET name=$3,plural_name=$4,code=$5,color=$6,description=$7,position=$8,
         archived_at=CASE WHEN $9 THEN COALESCE(archived_at,clock_timestamp()) ELSE NULL END,revision=revision+1,
         requires_leader=$10,show_in_person_creation=$11
       WHERE department_id=$1 AND id=$2 RETURNING ${typeColumns}`,
      [departmentId, id, values.name, values.pluralName, values.code, values.color, values.description, position,
        archived, requiresLeader, showInPersonCreation],
    );
    return { type };
  }));
}
