import type { FastifyInstance } from "fastify";
import type { ModuleServerContext } from "../module-sdk.js";
import { readPublicGroupContactHrefs } from "./public-group-contact.js";
import { readChurchToolsPublicGroup } from "../churchtools-sync/group-visibility-import.js";

const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const unavailable = { error: "This group link is unavailable." };
type PublicGroup = { name: string; description: string; locationName: string };

export function registerPublicGroup(routes: FastifyInstance, context: Pick<ModuleServerContext, "pool" | "isDatabaseReady" | "activation">) {
  routes.get<{ Params: { id: string } }>("/api/public/groups/:id", {
    schema: {
      response: {
        200: {
          type: "object", additionalProperties: false, required: ["name", "description", "locationName"],
          properties: { name: { type: "string" }, description: { type: "string" }, locationName: { type: "string" }, contactHref: { type: "string" } },
        },
      },
    },
  }, async (request, reply) => {
    reply.header("Cache-Control", "no-store").header("X-Robots-Tag", "noindex, nofollow");
    const { pool, activation, isDatabaseReady } = context;
    if (!activation.isEnabled() || !pool || !isDatabaseReady() || !uuidPattern.test(request.params.id)) {
      return reply.code(404).send(unavailable);
    }

    const { rows: [group] } = await pool.query<PublicGroup & { departmentId: string; localOverride: boolean }>(`
      SELECT grp.name,grp.description,location.name AS "locationName",grp.department_id AS "departmentId",
             grp.visibility_local_override AS "localOverride"
        FROM church_groups grp JOIN departments location ON location.id=grp.department_id
       WHERE grp.id=$1 AND grp.status='active' AND grp.visibility='public'
         AND smart_church_group_visible(grp.id,grp.department_id,NULL)
    `, [request.params.id]);
    if (!group) return reply.code(404).send(unavailable);
    const details = group.localOverride ? group : await readChurchToolsPublicGroup(pool, group.departmentId, request.params.id);
    if (!details) return reply.code(404).send(unavailable);
    const contactHref = (await readPublicGroupContactHrefs(pool, group.departmentId, [request.params.id])).get(request.params.id.toLowerCase());
    return { name: details.name, description: details.description, locationName: group.locationName, ...(contactHref ? { contactHref } : {}) };
  });
}
