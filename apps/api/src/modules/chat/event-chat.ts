import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";

export const eventChatSchemaSql = `
  CREATE TABLE IF NOT EXISTS module_chat_event_links (
    conversation_id UUID PRIMARY KEY,
    department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
    event_id UUID NOT NULL,
    active BOOLEAN NOT NULL DEFAULT true,
    managed_by_schedule BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (department_id,event_id),
    FOREIGN KEY (conversation_id,department_id) REFERENCES module_chat_conversations(id,department_id) ON DELETE CASCADE,
    FOREIGN KEY (department_id,event_id) REFERENCES service_events(department_id,id) ON DELETE CASCADE
  );
  ALTER TABLE module_chat_event_links ADD COLUMN IF NOT EXISTS managed_by_schedule BOOLEAN NOT NULL DEFAULT false;
  CREATE INDEX IF NOT EXISTS module_chat_active_scheduled_event_idx ON module_chat_event_links(department_id,event_id)
    WHERE managed_by_schedule AND active;
  CREATE OR REPLACE FUNCTION module_chat_purge_linked_event_chat() RETURNS trigger
  LANGUAGE plpgsql AS $$
  BEGIN
    DELETE FROM module_chat_conversations conversation
      USING module_chat_event_links link
      WHERE link.event_id=OLD.id AND link.department_id=OLD.department_id
        AND conversation.id=link.conversation_id AND conversation.department_id=link.department_id;
    RETURN OLD;
  END;
  $$;
  DROP TRIGGER IF EXISTS module_chat_event_chat_cleanup ON service_events;
  CREATE TRIGGER module_chat_event_chat_cleanup BEFORE DELETE ON service_events
    FOR EACH ROW EXECUTE FUNCTION module_chat_purge_linked_event_chat();
  CREATE OR REPLACE VIEW module_chat_event_contacts_live AS
    SELECT DISTINCT link.conversation_id,link.department_id,link.event_id,person.id AS contact_id
      FROM module_chat_event_links link
      JOIN service_events event ON event.id=link.event_id AND event.department_id=link.department_id
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(event.positions)='array' THEN event.positions ELSE '[]'::jsonb END)
        WITH ORDINALITY AS slot(position,ordinal)
      LEFT JOIN service_staffing_roles staffing_role ON staffing_role.department_id=event.department_id
        AND staffing_role.id=CASE WHEN slot.position->>'staffingRoleId' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
          THEN (slot.position->>'staffingRoleId')::uuid END
      JOIN contacts person ON person.id::text=lower(slot.position->>'contactId')
        AND person.department_id=event.department_id AND person.archived_at IS NULL
      LEFT JOIN event_position_responses response ON response.event_id=event.id
        AND response.position_index=slot.ordinal-1 AND response.contact_id=person.id
      WHERE link.active AND event.cancelled_at IS NULL AND event.source_system IS NULL
        AND (NOT (slot.position ? 'staffingRoleId') OR staffing_role.event_chat_allowed)
        AND COALESCE(response.status,slot.position->>'sourceResponseStatus','pending')<>'declined';
  CREATE OR REPLACE VIEW module_chat_event_members_live AS
    SELECT DISTINCT roster.conversation_id,roster.department_id,membership.user_id
      FROM module_chat_event_contacts_live roster
      JOIN department_memberships membership ON membership.department_id=roster.department_id AND membership.contact_id=roster.contact_id
      JOIN app_users account ON account.id=membership.user_id AND account.is_enabled AND NOT account.is_service_user;
  CREATE OR REPLACE VIEW module_chat_effective_members AS
    SELECT member.conversation_id,member.department_id,member.user_id,member.member_role
      FROM module_chat_conversation_members member
      LEFT JOIN module_chat_group_links group_link ON group_link.conversation_id=member.conversation_id
        AND group_link.department_id=member.department_id
      WHERE NOT EXISTS (SELECT 1 FROM module_chat_event_links link
        WHERE link.conversation_id=member.conversation_id AND link.department_id=member.department_id)
        AND (
          group_link.group_id IS NULL OR (
            smart_church_group_visible(group_link.group_id,member.department_id,member.user_id)
            AND EXISTS (
              SELECT 1 FROM group_members group_member
              JOIN department_memberships account ON account.department_id=member.department_id
                AND account.user_id=member.user_id AND account.contact_id=group_member.contact_id
              WHERE group_member.group_id=group_link.group_id AND group_member.status='active'
            )
          )
        )
    UNION ALL
    SELECT conversation_id,department_id,user_id,'member'::text FROM module_chat_event_members_live;
`;

type Scope = (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;
type Dependencies = {
  pool: Pool;
  department: Scope;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (db: PoolClient, departmentId: string) => Promise<boolean>;
  changed: (departmentId: string) => void;
};

function managesEvent(request: FastifyRequest) {
  return request.activeDepartmentRole === "site_admin" || (request.activeDepartmentPermissions ?? []).includes("events_manage");
}

async function setEventChatState(db: PoolClient, departmentId: string, eventId: string, actorUserId: string, active: boolean, scheduled: boolean) {
  const { rows: [event] } = await db.query<{ title: string; cancelled_at: Date | null; source_system: string | null }>(
    "SELECT title,cancelled_at,source_system FROM service_events WHERE department_id=$1 AND id=$2 FOR UPDATE", [departmentId,eventId]);
  if (!event || ((active || !scheduled) && (event.cancelled_at || event.source_system))) return null;
  const { rows: [link] } = await db.query<{ active: boolean; managed_by_schedule: boolean }>(
    "SELECT active,managed_by_schedule FROM module_chat_event_links WHERE department_id=$1 AND event_id=$2", [departmentId,eventId]);
  if (link) {
    if (scheduled && !link.managed_by_schedule) return false;
    if (active === link.active && scheduled === link.managed_by_schedule) return false;
    await db.query("UPDATE module_chat_event_links SET active=$3,managed_by_schedule=$4 WHERE department_id=$1 AND event_id=$2",
      [departmentId,eventId,active,scheduled]);
    return true;
  }
  if (!active) return false;
  const conversationId = randomUUID();
  await db.query("INSERT INTO module_chat_conversations(id,department_id,kind,name,created_by) VALUES($1,$2,'group',$3,$4)",
    [conversationId,departmentId,Array.from(event.title).slice(0,80).join(""),actorUserId]);
  await db.query("INSERT INTO module_chat_event_links(conversation_id,department_id,event_id,managed_by_schedule) VALUES($1,$2,$3,$4)",
    [conversationId,departmentId,eventId,scheduled]);
  return true;
}

export async function applyScheduledEventChat(db: PoolClient, departmentId: string, eventId: string, actorUserId: string, active: boolean): Promise<boolean> {
  return await setEventChatState(db, departmentId, eventId, actorUserId, active, true) === true;
}

export function registerEventChatRoutes(routes: FastifyInstance, deps: Dependencies) {
  const path = "/api/modules/chat/events/:eventId/conversation";
  const params = { type: "object", additionalProperties: false, required: ["eventId"],
    properties: { eventId: { type: "string", format: "uuid" } } } as const;

  async function room(db: Pick<PoolClient, "query">, departmentId: string, eventId: string, userId: string) {
    const { rows: [state] } = await db.query<{ id: string | null; active: boolean; eligible: boolean }>(`
      SELECT link.conversation_id AS id,COALESCE(link.active,false) AS active,
             live.user_id IS NOT NULL AS eligible
        FROM service_events event
        LEFT JOIN module_chat_event_links link ON link.event_id=event.id AND link.department_id=event.department_id
        LEFT JOIN module_chat_event_members_live live ON live.conversation_id=link.conversation_id
          AND live.department_id=link.department_id AND live.user_id=$3
       WHERE event.department_id=$1 AND event.id=$2 AND event.cancelled_at IS NULL AND event.source_system IS NULL`,
    [departmentId, eventId, userId]);
    return state;
  }

  routes.get<{ Params: { eventId: string } }>(path, { schema: { params } }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const departmentId = await deps.department(request, reply);
    if (!departmentId) return reply;
    const canManage = managesEvent(request);
    const state = await room(deps.pool, departmentId, request.params.eventId, request.authenticatedUser!.id);
    if (!state || (!canManage && !state.eligible)) return reply.code(404).send({ error: "Event chat is unavailable." });
    return { id: state.eligible ? state.id : null, active: state.active, canManage };
  });

  routes.post<{ Params: { eventId: string }; Body: { active: boolean } }>(path, { schema: { params,
    body: { type: "object", additionalProperties: false, required: ["active"], properties: { active: { type: "boolean" } } },
  } }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    if (!deps.validateMutation(request, reply)) return reply;
    const departmentId = await deps.department(request, reply);
    if (!departmentId) return reply;
    if (!managesEvent(request)) return reply.code(403).send({ error: "Event manager access is required." });
    const { eventId } = request.params;
    const userId = request.authenticatedUser!.id;
    const client = await deps.pool.connect();
    let changed = false;
    let state;
    try {
      await client.query("BEGIN");
      if (!await deps.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const result = await setEventChatState(client, departmentId, eventId, userId, request.body.active, false);
      if (result === null) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "Event chat is unavailable." });
      }
      changed = result;
      state = await room(client, departmentId, eventId, userId);
      await client.query("COMMIT");
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
    if (changed) deps.changed(departmentId);
    return { id: state?.eligible ? state.id : null, active: state?.active ?? false, canManage: true };
  });
}
