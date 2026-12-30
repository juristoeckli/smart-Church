import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import type { ServicePlanItem, ServicePosition } from "@smart-church/contracts";

type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply, manage: boolean) => Promise<string | null>;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
};

type StaffingCategoryInput = {
  name: string;
  description: string;
  memberVisible: boolean;
  hiddenByDefault: boolean;
  sortOrder: number;
};
type StaffingCategory = StaffingCategoryInput & { key: string };

const path = "/api/events/staffing-categories";
const columns = `category_key AS key,name,description,member_visible AS "memberVisible",hidden_by_default AS "hiddenByDefault",sort_order AS "sortOrder"`;
const body = {
  type: "object", additionalProperties: false,
  required: ["name", "description", "memberVisible", "hiddenByDefault", "sortOrder"],
  properties: {
    name: { type: "string", minLength: 1, maxLength: 80 },
    description: { type: "string", maxLength: 500 },
    memberVisible: { type: "boolean" },
    hiddenByDefault: { type: "boolean" },
    sortOrder: { type: "integer", minimum: 0, maximum: 10_000 },
  },
} as const;

export function staffingCategoryKey(name?: string | null) {
  return typeof name === "string" ? name.trim().normalize("NFC").toLowerCase() : "";
}

export function canViewStaffingPosition(
  categories: ReadonlyMap<string, Pick<StaffingCategory, "memberVisible">>,
  position: Pick<ServicePosition, "category" | "contactId">,
  viewerContactId: string | null = null,
) {
  return (viewerContactId !== null && typeof position.contactId === "string" && viewerContactId.toLowerCase() === position.contactId.toLowerCase())
    || categories.get(staffingCategoryKey(position.category))?.memberVisible !== false;
}

export function redactStaffingAgenda(
  items: readonly ServicePlanItem[],
  positions: readonly ServicePosition[],
  visible: (position: ServicePosition) => boolean,
) {
  const hiddenNames = new Set<string>();
  const hiddenContacts = new Set<string>();
  for (const position of positions) {
    if (visible(position)) continue;
    hiddenNames.add(staffingCategoryKey(position.name));
    if (position.contactId) hiddenContacts.add(position.contactId);
  }
  if (!hiddenNames.size && !hiddenContacts.size) return items.slice();
  // A name or person shared by a visible position remains available in the agenda.
  for (const position of positions) {
    if (!visible(position)) continue;
    hiddenNames.delete(staffingCategoryKey(position.name));
    if (position.contactId) hiddenContacts.delete(position.contactId);
  }
  return items.map(({ position, responsiblePositions, responsibleContactIds, ...item }) => ({
    ...item,
    ...(position && !hiddenNames.has(staffingCategoryKey(position)) ? { position } : {}),
    ...(responsiblePositions ? { responsiblePositions: responsiblePositions.filter(name => !hiddenNames.has(staffingCategoryKey(name))) } : {}),
    ...(responsibleContactIds ? { responsibleContactIds: responsibleContactIds.filter(id => !hiddenContacts.has(id)) } : {}),
  }));
}

export async function listStaffingCategories(db: Pick<PoolClient, "query">, departmentId: string) {
  const { rows } = await db.query<StaffingCategory>(
    `SELECT ${columns} FROM service_staffing_categories WHERE department_id=$1 ORDER BY sort_order,category_key`,
    [departmentId],
  );
  return rows;
}

export async function readStaffingCategoryMap(db: Pick<PoolClient, "query">, departmentId: string) {
  return new Map((await listStaffingCategories(db, departmentId)).map(category => [category.key, category]));
}

export function validStaffingCategorySnapshot(row: Record<string, unknown>, departmentId: string) {
  return row.department_id === departmentId && typeof row.name === "string" && row.name === row.name.trim()
    && row.name.length > 0 && !row.name.includes("\0") && Array.from(row.name).length <= 80 && row.category_key === staffingCategoryKey(row.name)
    && typeof row.description === "string" && !row.description.includes("\0") && Array.from(row.description).length <= 500
    && typeof row.member_visible === "boolean" && typeof row.hidden_by_default === "boolean"
    && typeof row.sort_order === "number" && Number.isInteger(row.sort_order) && row.sort_order >= 0 && row.sort_order <= 10_000
    && Object.keys(row).length === 7;
}

export function registerEventStaffingCategories(app: FastifyInstance, deps: Dependencies) {
  const { pool } = deps;
  async function scope(request: FastifyRequest, reply: FastifyReply, manage: boolean) {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !deps.available()) {
      void reply.code(503).send({ error: "Staffing categories are unavailable." });
      return null;
    }
    return deps.resolveScope(request, reply, manage);
  }

  app.get(path, async (request, reply) => {
    const departmentId = await scope(request, reply, false);
    if (!departmentId) return reply;
    const canManage = request.activeDepartmentRole === "site_admin" || (request.activeDepartmentPermissions ?? []).includes("events_manage");
    const categories = await listStaffingCategories(pool!, departmentId);
    return { categories: canManage ? categories : categories.filter(category => category.memberVisible) };
  });

  app.put<{ Body: StaffingCategoryInput }>(path, { schema: { body } }, async (request, reply) => {
    const departmentId = await scope(request, reply, true);
    if (!departmentId || !deps.validateMutation(request, reply)) return reply;
    const { description, memberVisible, hiddenByDefault, sortOrder } = request.body;
    const name = request.body.name.trim();
    const key = staffingCategoryKey(name);
    if (!key || name.includes("\0")) return reply.code(400).send({ error: "Enter a staffing category name." });
    if (description.includes("\0")) return reply.code(400).send({ error: "Enter a valid staffing category description." });

    const client = await pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await deps.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const { rows: [category] } = await client.query<StaffingCategory>(
        `INSERT INTO service_staffing_categories(department_id,category_key,name,description,member_visible,hidden_by_default,sort_order)
         VALUES($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (department_id,category_key) DO UPDATE SET name=EXCLUDED.name,description=EXCLUDED.description,
           member_visible=EXCLUDED.member_visible,hidden_by_default=EXCLUDED.hidden_by_default,sort_order=EXCLUDED.sort_order
         RETURNING ${columns}`,
        [departmentId, key, name, description.trim(), memberVisible, hiddenByDefault, sortOrder],
      );
      await client.query("COMMIT");
      return category;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });
}
