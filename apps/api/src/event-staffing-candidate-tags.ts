import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { isServerModuleEnabled } from "./modules/module-sdk.js";
import { eligiblePeopleTagFields, peopleTagStorageReady } from "./people-tag-fields.js";

type Database = Pick<PoolClient, "query">;
type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
};
type TagRow = { id: string; label: string };
const maxCandidateTags = 20;
const uuid = { type: "string", format: "uuid" } as const;
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const path = "/api/events/staffing-roles/:id/candidate-tags";

export async function canUseStaffingPeopleTags(db: Database, departmentId: string, request: FastifyRequest) {
  return canReadPrivatePeople(request) && isServerModuleEnabled("people-records") && await peopleTagStorageReady(db, departmentId);
}

function canReadPrivatePeople(request: FastifyRequest) {
  return request.activeDepartmentRole === "site_admin"
    || (request.activeDepartmentPermissions ?? []).some(permission => permission === "people_view_private" || permission === "people_manage");
}

function tagMatch(roleIdSql: string, contactIdSql: string) {
  return `EXISTS (
    SELECT 1 FROM service_staffing_role_candidate_tags filter
      JOIN people_record_fields tag ON tag.id=filter.people_tag_id AND tag.department_id=filter.department_id
      JOIN people_record_values value ON value.field_id=tag.id AND value.department_id=tag.department_id
     WHERE filter.department_id=$1 AND filter.staffing_role_id=${roleIdSql} AND ${eligiblePeopleTagFields}
       AND value.contact_id=${contactIdSql} AND value.value='true'::jsonb
  )`;
}

export function staffingCandidateTagGate(useTags: boolean, roleIdSql: string, contactIdSql: string) {
  return `(NOT EXISTS (
    SELECT 1 FROM service_staffing_role_candidate_tags filter WHERE filter.department_id=$1 AND filter.staffing_role_id=${roleIdSql}
  )${useTags ? ` OR ${tagMatch(roleIdSql, contactIdSql)}` : ""})`;
}

export async function roleCandidateTagCoverage(db: Database, departmentId: string, request: FastifyRequest, roleId?: string) {
  const { rows: configured } = await db.query<{ role_id: string }>(
    "SELECT DISTINCT staffing_role_id AS role_id FROM service_staffing_role_candidate_tags WHERE department_id=$1 AND ($2::uuid IS NULL OR staffing_role_id=$2)",
    [departmentId, roleId ?? null],
  );
  const coverage = new Map(configured.map(row => [row.role_id, new Set<string>()]));
  if (!coverage.size || !await canUseStaffingPeopleTags(db, departmentId, request)) return coverage;
  const { rows } = await db.query<{ role_id: string; contact_id: string }>(`
    SELECT DISTINCT link.staffing_role_id AS role_id,member.contact_id
      FROM service_staffing_role_candidate_groups link
      JOIN church_groups group_record ON group_record.id=link.group_id AND group_record.department_id=$1 AND group_record.status='active'
      JOIN group_members member ON member.group_id=link.group_id AND member.status='active'
      JOIN contacts person ON person.id=member.contact_id AND person.department_id=$1 AND person.archived_at IS NULL
     WHERE link.department_id=$1 AND link.staffing_role_id=ANY($2::uuid[]) AND $3::uuid IS NOT NULL
       AND smart_church_group_visible(link.group_id,link.department_id,$3)
       AND ${tagMatch("link.staffing_role_id", "member.contact_id")}
     ORDER BY role_id,member.contact_id`, [departmentId, [...coverage.keys()], request.authenticatedUser?.id ?? null]);
  for (const row of rows) coverage.get(row.role_id)?.add(row.contact_id);
  return coverage;
}

export function validStaffingCandidateTagSnapshot(rows: unknown, departmentId: string, roles: ReadonlySet<string>) {
  if (!Array.isArray(rows)) return false;
  const tagsByRole = new Map<string, Set<string>>();
  for (const row of rows) {
    if (!row || Object.keys(row).length !== 3 || row.department_id !== departmentId
      || typeof row.staffing_role_id !== "string" || !uuidPattern.test(row.staffing_role_id) || !roles.has(row.staffing_role_id)
      || typeof row.people_tag_id !== "string" || !uuidPattern.test(row.people_tag_id)) return false;
    const tags = tagsByRole.get(row.staffing_role_id) ?? new Set<string>();
    if (tags.has(row.people_tag_id) || tags.size >= maxCandidateTags) return false;
    tags.add(row.people_tag_id);
    tagsByRole.set(row.staffing_role_id, tags);
  }
  return true;
}

async function readTags(db: Database, departmentId: string, id: string) {
  const { rows } = await db.query<{ people_tag_id: string }>(`
    SELECT people_tag_id FROM service_staffing_role_candidate_tags
    WHERE department_id=$1 AND staffing_role_id=$2 ORDER BY people_tag_id`, [departmentId, id]);
  return rows.map(row => row.people_tag_id);
}

const activeCandidateGroup = `SELECT 1 FROM service_staffing_role_candidate_groups link
  JOIN church_groups group_record ON group_record.department_id=link.department_id AND group_record.id=link.group_id
    AND group_record.status='active'
 WHERE link.department_id=$1 AND link.staffing_role_id=$2 AND $3::uuid IS NOT NULL
   AND smart_church_group_visible(link.group_id,link.department_id,$3)`;

export function registerStaffingCandidateTagRoutes(app: FastifyInstance, deps: Dependencies) {
  const { pool } = deps;
  const params = { type: "object", required: ["id"], properties: { id: uuid } } as const;
  const tagArray = { type: "array", maxItems: maxCandidateTags, uniqueItems: true, items: uuid } as const;

  async function scope(request: FastifyRequest, reply: FastifyReply) {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !deps.available()) {
      void reply.code(503).send({ error: "Staffing candidate tags are unavailable." });
      return null;
    }
    const departmentId = await deps.resolveScope(request, reply);
    if (!departmentId) return null;
    if (!canReadPrivatePeople(request)) {
      void reply.code(403).send({ error: "Private People access is required for candidate tags." });
      return null;
    }
    return departmentId;
  }

  app.get<{ Params: { id: string } }>(path, { schema: { params } }, async (request, reply) => {
    const departmentId = await scope(request, reply);
    if (!departmentId) return reply;
    const id = request.params.id.toLowerCase();
    const { rowCount } = await pool!.query("SELECT 1 FROM service_staffing_roles WHERE department_id=$1 AND id=$2", [departmentId, id]);
    if (!rowCount) return reply.code(404).send({ error: "Staffing role not found." });
    const tagIds = await readTags(pool!, departmentId, id);
    const groupConfigured = Boolean((await pool!.query(activeCandidateGroup + " LIMIT 1", [departmentId, id, request.authenticatedUser?.id ?? null])).rowCount);
    const availableTags = await canUseStaffingPeopleTags(pool!, departmentId, request)
      ? (await pool!.query<TagRow>(`SELECT tag.id,tag.label FROM people_record_fields tag
        WHERE ${eligiblePeopleTagFields} ORDER BY lower(tag.label),tag.id`, [departmentId])).rows : [];
    return { tagIds, availableTags, groupConfigured };
  });

  app.put<{ Params: { id: string }; Body: { tagIds: string[]; expectedTagIds: string[] } }>(path, {
    schema: { params, body: { type: "object", additionalProperties: false, required: ["tagIds", "expectedTagIds"],
      properties: { tagIds: tagArray, expectedTagIds: tagArray } } },
  }, async (request, reply) => {
    const departmentId = await scope(request, reply);
    if (!departmentId || !deps.validateMutation(request, reply)) return reply;
    const id = request.params.id.toLowerCase();
    const tagIds = request.body.tagIds.map(value => value.toLowerCase()).sort();
    const expected = request.body.expectedTagIds.map(value => value.toLowerCase()).sort();
    if (new Set(tagIds).size !== tagIds.length || new Set(expected).size !== expected.length) {
      return reply.code(400).send({ error: "Select each People tag only once." });
    }
    const client = await pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await deps.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const { rowCount } = await client.query("SELECT 1 FROM service_staffing_roles WHERE department_id=$1 AND id=$2 AND archived_at IS NULL FOR UPDATE", [departmentId, id]);
      if (!rowCount) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "Active staffing role not found." });
      }
      const current = await readTags(client, departmentId, id);
      if (JSON.stringify(current) !== JSON.stringify(expected)) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "The candidate tag filter changed. Reload before saving." });
      }
      if (tagIds.length) {
        const group = await client.query(activeCandidateGroup + " LIMIT 1 FOR SHARE OF group_record", [departmentId, id, request.authenticatedUser?.id ?? null]);
        if (!group.rowCount) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "Link an active candidate group before selecting tags." });
        }
        const tags = await canUseStaffingPeopleTags(client, departmentId, request)
          ? await client.query(`SELECT tag.id FROM people_record_fields tag WHERE ${eligiblePeopleTagFields} AND tag.id=ANY($2::uuid[]) FOR SHARE`, [departmentId, tagIds])
          : null;
        if (tags?.rowCount !== tagIds.length) {
          await client.query("ROLLBACK");
          return reply.code(400).send({ error: "Select active People tags from this location." });
        }
      }
      await client.query("DELETE FROM service_staffing_role_candidate_tags WHERE department_id=$1 AND staffing_role_id=$2 AND NOT (people_tag_id=ANY($3::uuid[]))",
        [departmentId, id, tagIds]);
      if (tagIds.length) await client.query(`INSERT INTO service_staffing_role_candidate_tags(department_id,staffing_role_id,people_tag_id)
        SELECT $1,$2,tag_id FROM unnest($3::uuid[]) tag_id ON CONFLICT DO NOTHING`, [departmentId, id, tagIds]);
      await client.query("COMMIT");
      return { tagIds };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  });
}
