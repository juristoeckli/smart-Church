import { randomUUID } from "node:crypto";
import { eventChatSchemaSql, registerEventChatRoutes } from "./event-chat.js";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ModuleServerContext } from "../module-sdk.js";
import type { PoolClient } from "pg";

const chatSchemaVersion = 12;

type ChatMessageRow = {
  id: string;
  user_id: string;
  display_name: string;
  body: string;
  created_at: Date | string;
  seen_by?: string[];
};

function canonical(value: unknown): string {
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value as Record<string, unknown>).sort().map((key) => JSON.stringify(key) + ":" + canonical((value as Record<string, unknown>)[key])).join(",") + "}";
  return JSON.stringify(value);
}

const createConversationSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["userIds"],
    properties: {
      userIds: { type: "array", minItems: 1, maxItems: 49, uniqueItems: true, items: { type: "string", format: "uuid" } },
      name: { type: "string", maxLength: 80 },
    },
  },
};

const presenceSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["sessionId", "focused", "notificationsEnabled"],
    properties: {
      sessionId: { type: "string", format: "uuid" },
      focused: { type: "boolean" },
      notificationsEnabled: { type: "boolean" },
    },
  },
};

const editConversationSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    minProperties: 1,
    properties: {
      name: { type: "string", maxLength: 80 },
      titleSuffix: { type: "string", maxLength: 60 },
      onlyIfEmpty: { type: "boolean" },
    },
  },
};

const addGroupMemberSchema = {
  body: { type: "object", additionalProperties: false, required: ["userId"], properties: { userId: { type: "string", format: "uuid" } } },
};

const groupMemberRoleSchema = {
  body: { type: "object", additionalProperties: false, required: ["role"], properties: { role: { type: "string", enum: ["admin", "member"] } } },
};

export function registerModuleRoutes(app: FastifyInstance, context: ModuleServerContext) {
  const { pool, isDatabaseReady, resolveDepartmentId, validateMutation, realtime } = context;
  let storageReady = false;

  context.replication.register({
    schemaVersion: String(chatSchemaVersion),
    inspect: async (departmentId) => {
      if (!pool || !isDatabaseReady()) return { ready: false, blockers: ["Chat storage is unavailable."], recordCount: 0 };
      try {
        const result = await pool.query<{ schema: number | null }>("SELECT version AS schema FROM module_chat_schema_version WHERE singleton=true");
        const counts = await pool.query<{ conversations: string; members: string; messages: string; receipts: string; groupLinks: string; eventLinks: string }>(
          `SELECT (SELECT count(*) FROM module_chat_conversations WHERE department_id=$1)::text conversations,
                  (SELECT count(*) FROM module_chat_conversation_members WHERE department_id=$1)::text members,
                  (SELECT count(*) FROM module_chat_conversation_messages WHERE department_id=$1)::text messages,
                  (SELECT count(*) FROM module_chat_read_receipts WHERE department_id=$1)::text receipts,
                  (SELECT count(*) FROM module_chat_group_links WHERE department_id=$1)::text "groupLinks",
                  (SELECT count(*) FROM module_chat_event_links WHERE department_id=$1)::text "eventLinks"`, [departmentId]);
        const version = result.rows[0]?.schema;
        const row = counts.rows[0];
        const recordCount = row ? Number(row.conversations) + Number(row.members) + Number(row.messages) + Number(row.receipts) + Number(row.groupLinks) + Number(row.eventLinks) : 0;
        const ready = version === chatSchemaVersion;
        return { ready, blockers: ready ? [] : [`Chat database schema must be at version ${chatSchemaVersion} on both servers.`], recordCount };
      } catch {
        return { ready: false, blockers: ["Chat storage is not initialized on this server."], recordCount: 0 };
      }
    },
    exportSnapshot: async (client: PoolClient, departmentId) => {
      const conversations = await client.query("SELECT id,kind,name,title_suffix,direct_key,created_by,created_at FROM module_chat_conversations WHERE department_id=$1 ORDER BY id", [departmentId]);
      const members = await client.query("SELECT conversation_id,user_id,member_role,name_suffix,joined_at FROM module_chat_conversation_members WHERE department_id=$1 ORDER BY conversation_id,user_id", [departmentId]);
      const messages = await client.query("SELECT id,conversation_id,user_id,body,created_at FROM module_chat_conversation_messages WHERE department_id=$1 ORDER BY created_at,id", [departmentId]);
      const receipts = await client.query("SELECT conversation_id,user_id,last_read_message_id,last_read_at FROM module_chat_read_receipts WHERE department_id=$1 ORDER BY conversation_id,user_id", [departmentId]);
      const groupLinks = await client.query("SELECT conversation_id,group_id,created_at FROM module_chat_group_links WHERE department_id=$1 ORDER BY conversation_id", [departmentId]);
      const eventLinks = await client.query("SELECT conversation_id,event_id,active,managed_by_schedule,created_at FROM module_chat_event_links WHERE department_id=$1 ORDER BY conversation_id", [departmentId]);
      return { version: chatSchemaVersion, eventLinks: eventLinks.rows, conversations: conversations.rows, members: members.rows, messages: messages.rows, receipts: receipts.rows, groupLinks: groupLinks.rows };
    },
    async validateRestoreTarget(client, departmentId, input) {
      if (input !== undefined) return;
      const { rows: [table] } = await client.query<{ available: boolean }>(
        "SELECT to_regclass('module_chat_event_links') IS NOT NULL AS available");
      if (!table?.available) return;
      const links = await client.query("SELECT 1 FROM module_chat_event_links WHERE department_id=$1 LIMIT 1", [departmentId]);
      if (links.rowCount) throw new Error("The incoming standby snapshot omits existing event chats.");
    },
    restoreSnapshot: async (client: PoolClient, departmentId, input, restoreContext) => {
      const snapshot = input as { version?: unknown; conversations?: Array<Record<string, unknown>>; members?: Array<Record<string, unknown>>; messages?: Array<Record<string, unknown>>; receipts?: Array<Record<string, unknown>>; groupLinks?: Array<Record<string, unknown>>; eventLinks?: Array<Record<string, unknown>> };
      if (!snapshot || (snapshot.version !== 10 && snapshot.version !== 11 && snapshot.version !== 12) || !Array.isArray(snapshot.conversations) || !Array.isArray(snapshot.members) || !Array.isArray(snapshot.messages) || !Array.isArray(snapshot.receipts) || !Array.isArray(snapshot.groupLinks) || (snapshot.version !== 10 && !Array.isArray(snapshot.eventLinks))) throw new Error("The Chat snapshot is invalid or uses an unsupported schema.");
      const eventLinks = snapshot.version === 10 ? [] : snapshot.eventLinks!;
      const eventRoomIds = new Set(snapshot.conversations.filter(row => row.kind === "group").map(row => row.id));
      for (const row of snapshot.groupLinks) eventRoomIds.delete(row.conversation_id);
      for (const row of snapshot.members) eventRoomIds.delete(row.conversation_id);
      const events = new Set<unknown>();
      const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
      if (eventLinks.some(row => {
        if (!row || typeof row.active !== "boolean" || (snapshot.version === 12 && typeof row.managed_by_schedule !== "boolean")
          || typeof row.event_id !== "string" || !uuid.test(row.event_id)
          || !eventRoomIds.delete(row.conversation_id) || events.has(row.event_id)) return true;
        events.add(row.event_id);
        return false;
      })) throw new Error("The Chat event link snapshot is invalid.");
      await client.query("DELETE FROM module_chat_conversations WHERE department_id=$1", [departmentId]);
      await client.query("DELETE FROM module_chat_presence WHERE department_id=$1", [departmentId]);
      for (const row of snapshot.conversations) {
        const createdBy = restoreContext.userIdMap.get(String(row.created_by));
        if (!createdBy) throw new Error("A Chat conversation owner has no matching account on the standby server.");
        const mappedMembers = snapshot.members.filter((member) => member.conversation_id === row.id).map((member) => restoreContext.userIdMap.get(String(member.user_id))).filter((id): id is string => Boolean(id)).sort();
        const directKey = row.kind === "direct" && mappedMembers.length === 2 ? mappedMembers.join(":") : row.direct_key;
        await client.query("INSERT INTO module_chat_conversations(id,department_id,kind,name,title_suffix,direct_key,created_by,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)", [row.id, departmentId, row.kind, row.name, row.title_suffix, directKey, createdBy, row.created_at]);
      }
      for (const row of snapshot.members) {
        const userId = restoreContext.userIdMap.get(String(row.user_id));
        if (!userId) throw new Error("A Chat member has no matching account on the standby server.");
        await client.query("INSERT INTO module_chat_conversation_members(conversation_id,department_id,user_id,member_role,name_suffix,joined_at) VALUES($1,$2,$3,$4,$5,$6)", [row.conversation_id, departmentId, userId, row.member_role, row.name_suffix, row.joined_at]);
      }
      for (const row of snapshot.messages) {
        const userId = restoreContext.userIdMap.get(String(row.user_id));
        if (!userId) throw new Error("A Chat message author has no matching account on the standby server.");
        await client.query("INSERT INTO module_chat_conversation_messages(id,conversation_id,department_id,user_id,body,created_at) VALUES($1,$2,$3,$4,$5,$6)", [row.id, row.conversation_id, departmentId, userId, row.body, row.created_at]);
      }
      for (const row of snapshot.receipts) {
        const userId = restoreContext.userIdMap.get(String(row.user_id));
        if (!userId) throw new Error("A Chat read receipt has no matching account on the standby server.");
        await client.query("INSERT INTO module_chat_read_receipts(conversation_id,department_id,user_id,last_read_message_id,last_read_at) VALUES($1,$2,$3,$4,$5)", [row.conversation_id, departmentId, userId, row.last_read_message_id, row.last_read_at]);
      }
      for (const row of snapshot.groupLinks) await client.query("INSERT INTO module_chat_group_links(conversation_id,department_id,group_id,created_at) VALUES($1,$2,$3,$4)", [row.conversation_id, departmentId, row.group_id, row.created_at]);
      for (const row of eventLinks) await client.query("INSERT INTO module_chat_event_links(conversation_id,department_id,event_id,active,managed_by_schedule,created_at) VALUES($1,$2,$3,$4,$5,$6)",
        [row.conversation_id, departmentId, row.event_id, row.active, snapshot.version === 12 ? row.managed_by_schedule : false, row.created_at]);
      return { recordCount: snapshot.conversations.length + snapshot.members.length + snapshot.messages.length + snapshot.receipts.length + snapshot.groupLinks.length + eventLinks.length };
    },
    verifySnapshot: async (client: PoolClient, departmentId, input, restoreContext) => {
      const snapshot = input as { version?: unknown; conversations?: Array<Record<string, unknown>>; members?: Array<Record<string, unknown>>; messages?: Array<Record<string, unknown>>; receipts?: Array<Record<string, unknown>>; groupLinks?: Array<Record<string, unknown>>; eventLinks?: Array<Record<string, unknown>> };
      if (!snapshot || (snapshot.version !== 10 && snapshot.version !== 11 && snapshot.version !== 12) || !snapshot.conversations || !snapshot.members || !snapshot.messages || !snapshot.receipts || !snapshot.groupLinks || (snapshot.version !== 10 && !Array.isArray(snapshot.eventLinks))) return { ready: false, blockers: ["No supported Chat snapshot is available."] };
      const actualConversations = (await client.query("SELECT id,kind,name,title_suffix,direct_key,created_by,created_at FROM module_chat_conversations WHERE department_id=$1 ORDER BY id", [departmentId])).rows as Array<Record<string, unknown>>;
      const actualMembers = (await client.query("SELECT conversation_id,user_id,member_role,name_suffix,joined_at FROM module_chat_conversation_members WHERE department_id=$1 ORDER BY conversation_id,user_id", [departmentId])).rows as Array<Record<string, unknown>>;
      const actualMessages = (await client.query("SELECT id,conversation_id,user_id,body,created_at FROM module_chat_conversation_messages WHERE department_id=$1 ORDER BY created_at,id", [departmentId])).rows as Array<Record<string, unknown>>;
      const actualReceipts = (await client.query("SELECT conversation_id,user_id,last_read_message_id,last_read_at FROM module_chat_read_receipts WHERE department_id=$1 ORDER BY conversation_id,user_id", [departmentId])).rows as Array<Record<string, unknown>>;
      const actualEventLinks = (await client.query("SELECT conversation_id,event_id,active,managed_by_schedule,created_at FROM module_chat_event_links WHERE department_id=$1 ORDER BY conversation_id", [departmentId])).rows as Array<Record<string, unknown>>;
      const actualGroupLinks = (await client.query("SELECT conversation_id,group_id,created_at FROM module_chat_group_links WHERE department_id=$1 ORDER BY conversation_id", [departmentId])).rows as Array<Record<string, unknown>>;
      const mapping = restoreContext?.userIdMap ?? new Map<string, string>();
      const snapshotMembers = snapshot.members;
      const mapped = (rows: Array<Record<string, unknown>>, fields: string[]) => rows.map((source) => {
        const row = { ...source };
        for (const field of fields) if (typeof row[field] === "string") row[field] = mapping.get(String(row[field])) ?? row[field];
        return row;
      });
      const expectedConversations = snapshot.conversations.map((source) => {
        const row: Record<string, unknown> = { ...source, created_by: mapping.get(String(source.created_by)) ?? source.created_by };
        if (row.kind === "direct") {
          const members = snapshotMembers.filter((member) => member.conversation_id === row.id).map((member) => mapping.get(String(member.user_id)) ?? String(member.user_id)).sort();
          if (members.length === 2) row.direct_key = members.join(":");
        }
        return row;
      });
      const same = (expected: Array<Record<string, unknown>>, actual: Array<Record<string, unknown>>) => {
        if (expected.length !== actual.length) return false;
        const expectedRows = expected.map(canonical).sort();
        const actualRows = actual.map(canonical).sort();
        return expectedRows.every((row, index) => row === actualRows[index]);
      };
      const expectedEventLinks = snapshot.version === 10 ? [] : snapshot.eventLinks!.map(row =>
        snapshot.version === 11 ? { ...row, managed_by_schedule: false } : row);
      if (!same(expectedConversations, actualConversations)
        || !same(mapped(snapshot.members, ["user_id"]), actualMembers)
        || !same(mapped(snapshot.messages, ["user_id"]), actualMessages)
        || !same(mapped(snapshot.receipts, ["user_id"]), actualReceipts)
        || !same(snapshot.groupLinks, actualGroupLinks) || !same(expectedEventLinks, actualEventLinks)) return { ready: false, blockers: ["Chat records differ from the source snapshot after restore."] };
      return { ready: true, blockers: [] };
    },
  });

  app.register(async (routes) => {
    routes.addHook("onReady", async () => {
      if (!pool || !isDatabaseReady()) return;
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(`
          CREATE TABLE IF NOT EXISTS module_chat_schema_version (
            singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton),
            version INTEGER NOT NULL
          )
        `);
        const schema = await client.query("SELECT version FROM module_chat_schema_version WHERE singleton = true");
        if ((schema.rows[0]?.version ?? 0) < 3) {
          await client.query(`
            DROP TABLE IF EXISTS module_chat_typing, module_chat_read_receipts,
              module_chat_conversation_messages, module_chat_conversation_members,
              module_chat_conversations, module_chat_presence CASCADE
          `);
        }
        if ((schema.rows[0]?.version ?? 0) < 4) {
          // Presence is per browser tab now; old aggregate rows cannot tell whether a user
          // still has an active session, so let the transient presence table start clean.
          await client.query("DROP TABLE IF EXISTS module_chat_presence CASCADE");
        }
        await client.query(`
        CREATE TABLE IF NOT EXISTS module_chat_conversations (
          id UUID PRIMARY KEY,
          department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
          kind TEXT NOT NULL CHECK (kind IN ('direct', 'group')),
          name TEXT CHECK (name IS NULL OR char_length(name) BETWEEN 1 AND 80),
          title_suffix TEXT CHECK (title_suffix IS NULL OR char_length(title_suffix) <= 60),
          direct_key TEXT,
          created_by UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          UNIQUE (id, department_id),
          CHECK ((kind = 'direct' AND direct_key IS NOT NULL AND name IS NULL) OR (kind = 'group' AND direct_key IS NULL))
        );
        CREATE TABLE IF NOT EXISTS module_chat_conversation_members (
          conversation_id UUID NOT NULL,
          department_id UUID NOT NULL,
          user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          member_role TEXT NOT NULL DEFAULT 'member' CHECK (member_role IN ('owner', 'admin', 'member')),
          name_suffix TEXT CHECK (name_suffix IS NULL OR char_length(name_suffix) <= 60),
          joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (conversation_id, user_id),
          FOREIGN KEY (conversation_id, department_id) REFERENCES module_chat_conversations(id, department_id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS module_chat_members_user_idx
          ON module_chat_conversation_members (department_id, user_id, joined_at DESC);
        CREATE TABLE IF NOT EXISTS module_chat_conversation_messages (
          id UUID PRIMARY KEY,
          conversation_id UUID NOT NULL,
          department_id UUID NOT NULL,
          user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          UNIQUE (id, conversation_id, department_id),
          FOREIGN KEY (conversation_id, department_id) REFERENCES module_chat_conversations(id, department_id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS module_chat_messages_conversation_created_idx
          ON module_chat_conversation_messages (conversation_id, created_at DESC, id DESC);
        CREATE UNIQUE INDEX IF NOT EXISTS module_chat_message_receipt_target_idx
          ON module_chat_conversation_messages (id, conversation_id, department_id);
        CREATE TABLE IF NOT EXISTS module_chat_read_receipts (
          conversation_id UUID NOT NULL,
          department_id UUID NOT NULL,
          user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          last_read_message_id UUID,
          last_read_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (conversation_id, user_id),
          FOREIGN KEY (conversation_id, department_id) REFERENCES module_chat_conversations(id, department_id) ON DELETE CASCADE,
          FOREIGN KEY (last_read_message_id, conversation_id, department_id)
            REFERENCES module_chat_conversation_messages(id, conversation_id, department_id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS module_chat_presence (
          department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
          user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          session_id UUID NOT NULL,
          focused BOOLEAN NOT NULL DEFAULT false,
          notifications_enabled BOOLEAN NOT NULL DEFAULT false,
          last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (department_id, user_id, session_id)
        );
        CREATE TABLE IF NOT EXISTS module_chat_typing (
          conversation_id UUID NOT NULL,
          department_id UUID NOT NULL,
          user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          typing_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (conversation_id, user_id),
          FOREIGN KEY (conversation_id, department_id) REFERENCES module_chat_conversations(id, department_id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS module_chat_typing_conversation_idx
          ON module_chat_typing (conversation_id, department_id, typing_at DESC);
        CREATE TABLE IF NOT EXISTS module_chat_group_links (
          conversation_id UUID PRIMARY KEY,
          department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
          group_id UUID NOT NULL REFERENCES church_groups(id) ON DELETE CASCADE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          UNIQUE (department_id, group_id),
          FOREIGN KEY (conversation_id, department_id) REFERENCES module_chat_conversations(id, department_id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS module_chat_group_links_group_idx
          ON module_chat_group_links (department_id, group_id);
        CREATE OR REPLACE FUNCTION module_chat_purge_linked_group_chat() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
          DELETE FROM module_chat_conversations conversation
           USING module_chat_group_links link
           WHERE link.group_id = OLD.id
             AND link.department_id = OLD.department_id
             AND conversation.id = link.conversation_id
             AND conversation.department_id = link.department_id;
          RETURN OLD;
        END;
        $$;
        DROP TRIGGER IF EXISTS module_chat_group_chat_cleanup ON church_groups;
        CREATE TRIGGER module_chat_group_chat_cleanup
          BEFORE DELETE ON church_groups
          FOR EACH ROW EXECUTE FUNCTION module_chat_purge_linked_group_chat();
      `);
        if ((schema.rows[0]?.version ?? 0) < 5) {
          await client.query(`
            ALTER TABLE module_chat_conversation_members
              DROP CONSTRAINT IF EXISTS module_chat_conversation_members_member_role_check;
            ALTER TABLE module_chat_conversation_members
              ADD CONSTRAINT module_chat_conversation_members_member_role_check
              CHECK (member_role IN ('owner', 'admin', 'member'));
            ALTER TABLE module_chat_conversation_members
              ADD COLUMN IF NOT EXISTS name_suffix TEXT
              CHECK (name_suffix IS NULL OR char_length(name_suffix) <= 60);
          `);
        }
        if ((schema.rows[0]?.version ?? 0) < 7) {
          await client.query("DROP INDEX IF EXISTS module_chat_direct_pair_idx");
        }
        if ((schema.rows[0]?.version ?? 0) < 8) {
          await client.query(`
            ALTER TABLE module_chat_conversations
              ADD COLUMN IF NOT EXISTS title_suffix TEXT
              CHECK (title_suffix IS NULL OR char_length(title_suffix) <= 60)
          `);
        }
        if ((schema.rows[0]?.version ?? 0) < 9) {
          await client.query(`
            UPDATE module_chat_conversations conversation
               SET title_suffix = (
                 SELECT member.name_suffix
                   FROM module_chat_conversation_members member
                  WHERE member.conversation_id = conversation.id
                    AND member.name_suffix IS NOT NULL
                  ORDER BY CASE WHEN member.member_role = 'owner' THEN 0 ELSE 1 END, member.joined_at
                  LIMIT 1
               )
             WHERE conversation.kind = 'direct'
               AND conversation.title_suffix IS NULL
               AND EXISTS (
                 SELECT 1 FROM module_chat_conversation_members member
                  WHERE member.conversation_id = conversation.id AND member.name_suffix IS NOT NULL
               )
          `);
        }
        await client.query(eventChatSchemaSql);
        await client.query(`
          INSERT INTO module_chat_schema_version (singleton, version) VALUES (true, $1)
          ON CONFLICT (singleton) DO UPDATE SET version = EXCLUDED.version
        `, [chatSchemaVersion]);
        await client.query("COMMIT");
        storageReady = true;
      } catch (error) {
        await client.query("ROLLBACK");
        routes.log.error({ err: error }, "Optional Chat storage could not be initialized; the rest of Smart-Church will continue.");
      } finally {
        client.release();
      }
    });

    async function department(request: FastifyRequest, reply: FastifyReply) {
      if (!pool || !isDatabaseReady() || !storageReady) {
        reply.code(503).send({ error: "Chat is temporarily unavailable because its storage could not be initialized." });
        return null;
      }
      return resolveDepartmentId(request, reply);
    }

    if (pool) registerEventChatRoutes(routes, { pool, department, validateMutation, lockDepartmentForWrite: context.lockDepartmentForWrite,
      changed: departmentId => realtime.publish("module:chat:changed", departmentId) });

    function canManageChurchGroups(request: FastifyRequest) {
      return request.activeDepartmentRole === "site_admin"
        || (request.activeDepartmentPermissions ?? []).includes("groups_manage")
        || (request.activeDepartmentModulePermissions?.["group-hierarchy"] ?? []).includes("manage");
    }

    async function syncGroupConversationMembers(departmentId: string, db: PoolClient | NonNullable<typeof pool> = pool!) {
      await db.query(`
        INSERT INTO module_chat_conversation_members(conversation_id,department_id,user_id,member_role)
        SELECT link.conversation_id,link.department_id,membership.user_id,
               CASE WHEN conversation.created_by=membership.user_id THEN 'owner'
                    WHEN regexp_replace(lower(group_member.role),'[^a-z]','','g') IN ('leader','coleader','groupowner','groupmanager') THEN 'admin'
                    ELSE 'member' END
          FROM module_chat_group_links link
          JOIN module_chat_conversations conversation ON conversation.id=link.conversation_id AND conversation.department_id=link.department_id
          JOIN group_members group_member ON group_member.group_id=link.group_id AND group_member.status='active'
          JOIN department_memberships membership ON membership.department_id=link.department_id AND membership.contact_id=group_member.contact_id
         WHERE link.department_id=$1
        ON CONFLICT(conversation_id,user_id) DO UPDATE SET member_role=
          CASE WHEN module_chat_conversation_members.member_role='owner' THEN 'owner' ELSE EXCLUDED.member_role END`, [departmentId]);
      await db.query(`
        DELETE FROM module_chat_conversation_members chat_member USING module_chat_group_links link
         WHERE chat_member.conversation_id=link.conversation_id AND chat_member.department_id=link.department_id
           AND link.department_id=$1
           AND NOT EXISTS (
             SELECT 1 FROM group_members group_member
             JOIN department_memberships membership ON membership.department_id=link.department_id AND membership.contact_id=group_member.contact_id
              WHERE group_member.group_id=link.group_id AND group_member.status='active' AND membership.user_id=chat_member.user_id
           )`, [departmentId]);
    }

    async function isConversationMember(conversationId: string, departmentId: string, userId: string) {
      const result = await pool!.query(
        `SELECT 1 FROM module_chat_effective_members chat_member
          WHERE chat_member.conversation_id = $1 AND chat_member.department_id = $2 AND chat_member.user_id = $3
            AND (NOT EXISTS (SELECT 1 FROM module_chat_group_links link WHERE link.conversation_id=chat_member.conversation_id AND link.department_id=chat_member.department_id)
              OR EXISTS (SELECT 1 FROM module_chat_group_links link
                JOIN group_members group_member ON group_member.group_id=link.group_id AND group_member.status='active'
                JOIN department_memberships membership ON membership.department_id=link.department_id AND membership.contact_id=group_member.contact_id
                WHERE link.conversation_id=chat_member.conversation_id AND link.department_id=chat_member.department_id AND membership.user_id=chat_member.user_id))`,
        [conversationId, departmentId, userId],
      );
      return (result.rowCount ?? 0) > 0;
    }

    async function getConversationAccess(conversationId: string, departmentId: string, userId: string) {
      const result = await pool!.query(
        `SELECT c.id, c.kind, c.created_by, member.member_role, group_link.group_id AS group_id, event_link.event_id AS event_id
           FROM module_chat_conversations c
           LEFT JOIN module_chat_group_links group_link ON group_link.conversation_id=c.id AND group_link.department_id=c.department_id
           LEFT JOIN module_chat_event_links event_link ON event_link.conversation_id=c.id AND event_link.department_id=c.department_id
           JOIN module_chat_effective_members member
             ON member.conversation_id = c.id AND member.department_id = c.department_id
          WHERE c.id = $1 AND c.department_id = $2 AND member.user_id = $3
            AND (NOT EXISTS (SELECT 1 FROM module_chat_group_links link WHERE link.conversation_id=c.id AND link.department_id=c.department_id)
              OR EXISTS (SELECT 1 FROM module_chat_group_links link
                JOIN group_members group_member ON group_member.group_id=link.group_id AND group_member.status='active'
                JOIN department_memberships membership ON membership.department_id=link.department_id AND membership.contact_id=group_member.contact_id
                WHERE link.conversation_id=c.id AND link.department_id=c.department_id AND membership.user_id=member.user_id))`,
        [conversationId, departmentId, userId],
      );
      return result.rows[0] as { id: string; kind: "direct" | "group"; created_by: string; member_role: "owner" | "admin" | "member"; group_id: string | null; event_id: string | null } | undefined;
    }

    const stopPresenceMessages = realtime.onMessage("module:chat:presence", async ({ userId, departmentId }, payload) => {
      if (!pool || !storageReady || !payload || typeof payload !== "object") return;
      const message = payload as { sessionId?: unknown; focused?: unknown; notificationsEnabled?: unknown };
      if (typeof message.sessionId !== "string" || !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(message.sessionId)
        || typeof message.focused !== "boolean" || typeof message.notificationsEnabled !== "boolean") return;
      await pool.query("DELETE FROM module_chat_presence WHERE last_seen_at < now() - interval '2 minutes'");
      await pool.query(
        `INSERT INTO module_chat_presence (department_id, user_id, session_id, focused, notifications_enabled, last_seen_at)
         VALUES ($1, $2, $3, $4, $5, now())
         ON CONFLICT (department_id, user_id, session_id) DO UPDATE
           SET focused = EXCLUDED.focused, notifications_enabled = EXCLUDED.notifications_enabled, last_seen_at = now()`,
        [departmentId, userId, message.sessionId, message.focused, message.notificationsEnabled],
      );
      realtime.publish("module:chat:presence", departmentId);
    });
    const stopPresenceLeaveMessages = realtime.onMessage("module:chat:presence:leave", async ({ userId, departmentId }, payload) => {
      if (!pool || !storageReady || !payload || typeof payload !== "object") return;
      const sessionId = (payload as { sessionId?: unknown }).sessionId;
      if (typeof sessionId !== "string" || !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(sessionId)) return;
      await pool.query("DELETE FROM module_chat_presence WHERE department_id = $1 AND user_id = $2 AND session_id = $3", [departmentId, userId, sessionId]);
      realtime.publish("module:chat:presence", departmentId);
    });
    const stopTypingMessages = realtime.onMessage("module:chat:typing", async ({ userId, departmentId }, payload) => {
      if (!pool || !storageReady || !payload || typeof payload !== "object") return;
      const message = payload as { conversationId?: unknown; typing?: unknown };
      if (typeof message.conversationId !== "string" || !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(message.conversationId) || typeof message.typing !== "boolean") return;
      if (!await isConversationMember(message.conversationId, departmentId, userId)) return;
      if (message.typing) {
        await pool.query(
          `INSERT INTO module_chat_typing (conversation_id, department_id, user_id, typing_at)
           SELECT $1, $2, $3, now() WHERE EXISTS (SELECT 1 FROM module_chat_effective_members allowed WHERE allowed.conversation_id=$1::uuid AND allowed.department_id=$2::uuid AND allowed.user_id=$3::uuid)
           ON CONFLICT (conversation_id, user_id) DO UPDATE SET typing_at = now(), department_id = EXCLUDED.department_id`,
          [message.conversationId, departmentId, userId],
        );
      } else {
        await pool.query("DELETE FROM module_chat_typing WHERE conversation_id = $1 AND department_id = $2 AND user_id = $3", [message.conversationId, departmentId, userId]);
      }
      realtime.publish("module:chat:typing", departmentId);
    });
    routes.addHook("onClose", async () => { stopPresenceMessages(); stopPresenceLeaveMessages(); stopTypingMessages(); });

    routes.get("/api/modules/chat/contacts", async (request, reply) => {
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      const result = await pool!.query(
        `SELECT DISTINCT u.id, u.display_name, u.role = 'server_admin' AS is_admin,
                CASE WHEN NOT presence.active THEN 'offline'
                     WHEN presence.green THEN 'online' ELSE 'away' END AS presence_status,
                presence.active AS online
           FROM app_users u
           LEFT JOIN department_memberships m ON m.department_id = $1 AND m.user_id = u.id
           LEFT JOIN LATERAL (
             SELECT count(*) > 0 AS active,
                    COALESCE(bool_or(focused OR notifications_enabled), false) AS green
               FROM module_chat_presence p
              WHERE p.department_id = $1 AND p.user_id = u.id
                AND p.last_seen_at > now() - interval '55 seconds'
           ) presence ON true
          WHERE u.id <> $2 AND m.user_id IS NOT NULL
          ORDER BY u.display_name, u.id`,
        [departmentId, request.authenticatedUser!.id],
      );
      return { contacts: result.rows.map((row) => ({ id: row.id, displayName: row.display_name, online: row.online, presenceStatus: row.presence_status, isAdmin: row.is_admin })) };
    });

    routes.get("/api/modules/chat/group-options", async (request, reply) => {
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      const result = await pool!.query(`
        SELECT church_group.id,church_group.name,group_member.role,
               EXISTS(SELECT 1 FROM module_chat_group_links link WHERE link.group_id=church_group.id AND link.department_id=church_group.department_id) AS "hasChat",
               ($3::boolean OR regexp_replace(lower(group_member.role),'[^a-z]','','g') IN ('leader','coleader','groupowner','groupmanager')) AS "canCreate"
          FROM group_members group_member
          JOIN contacts person ON person.id=group_member.contact_id AND person.department_id=$1
          JOIN church_groups church_group ON church_group.id=group_member.group_id AND church_group.department_id=$1 AND church_group.source_system IS NULL
          JOIN department_memberships membership ON membership.department_id=$1 AND membership.user_id=$2 AND membership.contact_id=person.id
         WHERE group_member.status='active'
         ORDER BY lower(church_group.name),church_group.id LIMIT 1000`, [departmentId, request.authenticatedUser!.id, canManageChurchGroups(request)]);
      return { groups: result.rows };
    });

    routes.post<{ Params: { groupId: string } }>("/api/modules/chat/groups/:groupId/conversation", {
      schema: { params: { type: "object", additionalProperties: false, required: ["groupId"], properties: { groupId: { type: "string", format: "uuid" } } } },
    }, async (request, reply) => {
      if (!validateMutation(request, reply)) return reply;
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      const currentUserId = request.authenticatedUser!.id;
      const client = await pool!.connect();
      let conversationId = "";
      let created = false;
      try {
        await client.query("BEGIN");
        const group = await client.query<{ id: string; name: string; source_system: string | null }>("SELECT id,name,source_system FROM church_groups WHERE id=$1 AND department_id=$2 FOR UPDATE", [request.params.groupId, departmentId]);
        if (!group.rowCount || group.rows[0].source_system) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "A locally managed group was not found." }); }
        const member = await client.query<{ role: string }>(`SELECT group_member.role FROM group_members group_member
          JOIN department_memberships membership ON membership.department_id=$2 AND membership.contact_id=group_member.contact_id AND membership.user_id=$3
          WHERE group_member.group_id=$1 AND group_member.status='active' LIMIT 1`, [request.params.groupId, departmentId, currentUserId]);
        if (!member.rowCount) { await client.query("ROLLBACK"); return reply.code(403).send({ error: "You must be an active member of this group to use its chat." }); }
        const role = member.rows[0].role.toLowerCase().replace(/[^a-z]/g, "");
        const canCreate = canManageChurchGroups(request) || ["leader", "coleader", "groupowner", "groupmanager"].includes(role);
        const linked = await client.query<{ conversation_id: string }>("SELECT conversation_id FROM module_chat_group_links WHERE department_id=$1 AND group_id=$2 FOR UPDATE", [departmentId, request.params.groupId]);
        if (linked.rowCount) conversationId = linked.rows[0].conversation_id;
        else {
          if (!canCreate) { await client.query("ROLLBACK"); return reply.code(403).send({ error: "A group leader or group manager must enable this group chat first." }); }
          conversationId = randomUUID(); created = true;
          await client.query("INSERT INTO module_chat_conversations(id,department_id,kind,name,created_by) VALUES($1,$2,'group',$3,$4)", [conversationId, departmentId, group.rows[0].name.slice(0, 80), currentUserId]);
          await client.query("INSERT INTO module_chat_group_links(conversation_id,department_id,group_id) VALUES($1,$2,$3)", [conversationId, departmentId, request.params.groupId]);
        }
        await syncGroupConversationMembers(departmentId, client);
        await client.query("COMMIT");
      } catch (error) { await client.query("ROLLBACK"); throw error; }
      finally { client.release(); }
      realtime.publish("module:chat:changed", departmentId, { action: created ? "group-chat-created" : "group-chat-members-synced", conversationId, groupId: request.params.groupId });
      return reply.code(created ? 201 : 200).send({ id: conversationId, created });
    });

    routes.post<{ Body: { sessionId: string; focused: boolean; notificationsEnabled: boolean } }>("/api/modules/chat/presence", { schema: presenceSchema }, async (request, reply) => {
      if (!validateMutation(request, reply)) return reply;
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      await pool!.query("DELETE FROM module_chat_presence WHERE last_seen_at < now() - interval '2 minutes'");
      await pool!.query(
        `INSERT INTO module_chat_presence
           (department_id, user_id, session_id, focused, notifications_enabled, last_seen_at)
         VALUES ($1, $2, $3, $4, $5, now())
         ON CONFLICT (department_id, user_id, session_id) DO UPDATE
           SET focused = EXCLUDED.focused,
               notifications_enabled = EXCLUDED.notifications_enabled,
               last_seen_at = now()`,
        [departmentId, request.authenticatedUser!.id, request.body.sessionId, request.body.focused, request.body.notificationsEnabled],
      );
      return { online: true };
    });

    routes.delete<{ Body: { sessionId: string } }>("/api/modules/chat/presence", { schema: { body: { type: "object", additionalProperties: false, required: ["sessionId"], properties: { sessionId: { type: "string", format: "uuid" } } } } }, async (request, reply) => {
      if (!validateMutation(request, reply)) return reply;
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      await pool!.query(
        "DELETE FROM module_chat_presence WHERE department_id = $1 AND user_id = $2 AND session_id = $3",
        [departmentId, request.authenticatedUser!.id, request.body.sessionId],
      );
      return { online: false };
    });

    routes.get<{ Params: { id: string } }>("/api/modules/chat/conversations/:id/typing", {
      schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } },
    }, async (request, reply) => {
      reply.header("Cache-Control", "private, no-store");
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      const userId = request.authenticatedUser!.id;
      if (!await isConversationMember(request.params.id, departmentId, userId)) return reply.code(404).send({ error: "Conversation not found." });
      const result = await pool!.query(
        `SELECT u.display_name
           FROM module_chat_typing typing
           JOIN module_chat_effective_members member
             ON member.conversation_id = typing.conversation_id
            AND member.department_id = typing.department_id
            AND member.user_id = typing.user_id
           JOIN app_users u ON u.id = typing.user_id
          WHERE typing.conversation_id = $1 AND typing.department_id = $2
            AND typing.user_id <> $3 AND typing.typing_at > now() - interval '8 seconds'
            AND EXISTS (SELECT 1 FROM module_chat_effective_members allowed
               WHERE allowed.conversation_id=$1::uuid AND allowed.department_id=$2::uuid AND allowed.user_id=$3::uuid)
          ORDER BY typing.typing_at DESC, u.display_name` ,
        [request.params.id, departmentId, userId],
      );
      return { typingUsers: result.rows.map((row) => row.display_name) };
    });

    routes.post<{ Params: { id: string } }>("/api/modules/chat/conversations/:id/typing", {
      schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } },
    }, async (request, reply) => {
      if (!validateMutation(request, reply)) return reply;
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      const userId = request.authenticatedUser!.id;
      if (!await isConversationMember(request.params.id, departmentId, userId)) return reply.code(404).send({ error: "Conversation not found." });
      await pool!.query(
        `INSERT INTO module_chat_typing (conversation_id, department_id, user_id, typing_at)
         SELECT $1, $2, $3, now() WHERE EXISTS (SELECT 1 FROM module_chat_effective_members allowed WHERE allowed.conversation_id=$1::uuid AND allowed.department_id=$2::uuid AND allowed.user_id=$3::uuid)
         ON CONFLICT (conversation_id, user_id) DO UPDATE SET typing_at = now(), department_id = EXCLUDED.department_id`,
        [request.params.id, departmentId, userId],
      );
      return { typing: true };
    });

    routes.delete<{ Params: { id: string } }>("/api/modules/chat/conversations/:id/typing", {
      schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } },
    }, async (request, reply) => {
      if (!validateMutation(request, reply)) return reply;
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      const userId = request.authenticatedUser!.id;
      if (!await isConversationMember(request.params.id, departmentId, userId)) return reply.code(404).send({ error: "Conversation not found." });
      await pool!.query("DELETE FROM module_chat_typing WHERE conversation_id = $1 AND department_id = $2 AND user_id = $3", [request.params.id, departmentId, userId]);
      return { typing: false };
    });

    routes.get("/api/modules/chat/conversations", async (request, reply) => {
      reply.header("Cache-Control", "private, no-store");
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      await syncGroupConversationMembers(departmentId);
      const result = await pool!.query(
        `SELECT c.id, c.kind, COALESCE(chat_event.title, c.name) AS name, c.title_suffix, c.created_by, c.created_at,
                group_link.group_id AS "groupId", event_link.event_id AS "eventId", chat_event.event_date::text AS "eventDate",
                COALESCE(json_agg(json_build_object('id', m.user_id, 'displayName', u.display_name, 'role', m.member_role,
                  'online', presence.active,
                  'presenceStatus', CASE WHEN NOT presence.active THEN 'offline' WHEN presence.green THEN 'online' ELSE 'away' END) ORDER BY u.display_name)
                  FILTER (WHERE m.user_id IS NOT NULL), '[]'::json) AS participants,
                latest.body AS last_message,
                latest.created_at AS last_message_at,
                COALESCE(unread.count, 0)::int AS unread_count,
                unread_latest.id AS unread_message_id,
                unread_latest.body AS unread_message_body,
                unread_latest.author AS unread_message_author
           FROM module_chat_conversations c
           LEFT JOIN module_chat_group_links group_link ON group_link.conversation_id=c.id AND group_link.department_id=c.department_id
           LEFT JOIN module_chat_event_links event_link ON event_link.conversation_id=c.id AND event_link.department_id=c.department_id
           LEFT JOIN service_events chat_event ON chat_event.id=event_link.event_id AND chat_event.department_id=event_link.department_id
           JOIN module_chat_effective_members mine
             ON mine.conversation_id = c.id AND mine.department_id = c.department_id AND mine.user_id = $2
           LEFT JOIN module_chat_effective_members m
             ON m.conversation_id = c.id AND m.department_id = c.department_id
           LEFT JOIN app_users u ON u.id = m.user_id
           LEFT JOIN LATERAL (
             SELECT count(*) > 0 AS active,
                    COALESCE(bool_or(focused OR notifications_enabled), false) AS green
               FROM module_chat_presence p
              WHERE p.department_id = c.department_id AND p.user_id = m.user_id
                AND p.last_seen_at > now() - interval '55 seconds'
           ) presence ON true
           LEFT JOIN LATERAL (
             SELECT body, created_at FROM module_chat_conversation_messages
              WHERE conversation_id = c.id AND department_id = c.department_id
              ORDER BY created_at DESC, id DESC LIMIT 1
           ) latest ON true
           LEFT JOIN module_chat_read_receipts receipt
             ON receipt.conversation_id = c.id AND receipt.department_id = c.department_id AND receipt.user_id = $2
           LEFT JOIN module_chat_conversation_messages read_through
             ON read_through.id = receipt.last_read_message_id
            AND read_through.conversation_id = receipt.conversation_id
            AND read_through.department_id = receipt.department_id
           LEFT JOIN LATERAL (
             SELECT count(*) AS count FROM module_chat_conversation_messages unread_message
              WHERE unread_message.conversation_id = c.id
                AND unread_message.department_id = c.department_id
                AND unread_message.user_id <> $2
                AND (read_through.id IS NULL OR (unread_message.created_at, unread_message.id) > (read_through.created_at, read_through.id))
           ) unread ON true
           LEFT JOIN LATERAL (
             SELECT unread_message.id, unread_message.body, author.display_name AS author
               FROM module_chat_conversation_messages unread_message
               JOIN app_users author ON author.id = unread_message.user_id
              WHERE unread_message.conversation_id = c.id
                AND unread_message.department_id = c.department_id
                AND unread_message.user_id <> $2
                AND (read_through.id IS NULL OR (unread_message.created_at, unread_message.id) > (read_through.created_at, read_through.id))
              ORDER BY unread_message.created_at DESC, unread_message.id DESC LIMIT 1
           ) unread_latest ON true
          WHERE c.department_id = $1
          GROUP BY c.id, group_link.group_id, event_link.event_id, chat_event.id, latest.body, latest.created_at, unread.count,
                   unread_latest.id, unread_latest.body, unread_latest.author
          ORDER BY COALESCE(latest.created_at, c.created_at) DESC, c.id DESC`,
        [departmentId, request.authenticatedUser!.id],
      );
      return {
        conversations: result.rows.map((row) => ({
          id: row.id,
          kind: row.kind,
          groupId: row.groupId,
          eventId: row.eventId,
          eventDate: row.eventDate,
          name: row.name,
          titleSuffix: row.title_suffix,
          createdBy: row.created_by,
          participants: row.participants,
          lastMessage: row.last_message,
          unreadCount: row.unread_count,
          latestUnreadMessage: row.unread_message_id ? {
            id: row.unread_message_id,
            body: row.unread_message_body,
            author: row.unread_message_author,
          } : null,
          updatedAt: new Date(row.last_message_at ?? row.created_at).toISOString(),
        })),
        currentUserId: request.authenticatedUser!.id,
        canModerate: request.activeDepartmentRole === "site_admin",
      };
    });

    routes.post<{ Body: { userIds: string[]; name?: string } }>("/api/modules/chat/conversations", { schema: createConversationSchema }, async (request, reply) => {
      if (!validateMutation(request, reply)) return reply;
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      const currentUserId = request.authenticatedUser!.id;
      if (request.body.userIds.includes(currentUserId)) return reply.code(400).send({ error: "Choose other members to start a conversation." });
      const contacts = await pool!.query(
        `SELECT u.id FROM app_users u
          LEFT JOIN department_memberships m ON m.department_id = $1 AND m.user_id = u.id
         WHERE u.id = ANY($2::uuid[]) AND m.user_id IS NOT NULL`,
        [departmentId, request.body.userIds],
      );
      if (contacts.rowCount !== request.body.userIds.length) return reply.code(400).send({ error: "Choose members of this location." });

      const isDirect = request.body.userIds.length === 1;
      const directKey = isDirect ? [currentUserId, request.body.userIds[0]].sort().join(":") : null;
      const name = isDirect ? null : request.body.name?.trim() || null;
      const client = await pool!.connect();
      let conversationId: string;
      try {
        await client.query("BEGIN");
        const inserted = await client.query(
          `INSERT INTO module_chat_conversations (id, department_id, kind, name, direct_key, created_by)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id`,
          [randomUUID(), departmentId, isDirect ? "direct" : "group", name, directKey, currentUserId],
        );
        conversationId = inserted.rows[0].id;
        await client.query(
          `INSERT INTO module_chat_conversation_members (conversation_id, department_id, user_id, member_role)
           SELECT $1, $2, member_id, CASE WHEN member_id = $3 THEN 'owner' ELSE 'member' END
             FROM unnest($4::uuid[]) AS member_id
           ON CONFLICT (conversation_id, user_id) DO NOTHING`,
          [conversationId, departmentId, currentUserId, [currentUserId, ...request.body.userIds]],
        );
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally { client.release(); }
      return reply.code(201).send({ id: conversationId });
    });

    routes.patch<{ Params: { id: string }; Body: { name?: string; titleSuffix?: string; onlyIfEmpty?: boolean } }>("/api/modules/chat/conversations/:id", {
      schema: {
        params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
        body: editConversationSchema.body,
      },
    }, async (request, reply) => {
      if (!validateMutation(request, reply)) return reply;
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      const userId = request.authenticatedUser!.id;
      const access = await getConversationAccess(request.params.id, departmentId, userId);
      if (!access) return reply.code(404).send({ error: "Conversation not found." });
      if (access.event_id) return reply.code(409).send({ error: "This conversation follows its linked event roster." });
      if (access.group_id) return reply.code(409).send({ error: "The conversation name is managed by its linked Church group." });
      let updated = true;
      if (access.kind === "group") {
        if (request.body.name === undefined || request.body.titleSuffix !== undefined || request.body.onlyIfEmpty !== undefined) return reply.code(400).send({ error: "Set a group name to edit this conversation." });
        if (access.member_role !== "owner" && access.member_role !== "admin") return reply.code(403).send({ error: "Only group admins can rename this chat." });
        await pool!.query(
          "UPDATE module_chat_conversations SET name = NULLIF(BTRIM($3), '') WHERE id = $1 AND department_id = $2",
          [request.params.id, departmentId, request.body.name],
        );
      } else {
        if (request.body.titleSuffix === undefined || request.body.name !== undefined) return reply.code(400).send({ error: "Set a direct chat name suffix to edit this conversation." });
        const result = await pool!.query(
          request.body.onlyIfEmpty
            ? "UPDATE module_chat_conversations SET title_suffix = NULLIF(BTRIM($3), '') WHERE id = $1 AND department_id = $2 AND title_suffix IS NULL"
            : "UPDATE module_chat_conversations SET title_suffix = NULLIF(BTRIM($3), '') WHERE id = $1 AND department_id = $2",
          [request.params.id, departmentId, request.body.titleSuffix],
        );
        updated = (result.rowCount ?? 0) > 0;
      }
      return { updated };
    });

    routes.post<{ Params: { id: string }; Body: { userId: string } }>("/api/modules/chat/conversations/:id/members", {
      schema: {
        params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
        body: addGroupMemberSchema.body,
      },
    }, async (request, reply) => {
      if (!validateMutation(request, reply)) return reply;
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      const userId = request.authenticatedUser!.id;
      const access = await getConversationAccess(request.params.id, departmentId, userId);
      if (!access || access.kind !== "group") return reply.code(404).send({ error: "Group chat not found." });
      if (access.event_id) return reply.code(409).send({ error: "This conversation follows its linked event roster." });
      if (access.group_id) return reply.code(409).send({ error: "Members follow the linked Church group. Change group membership instead." });
      if (access.member_role !== "owner" && access.member_role !== "admin") return reply.code(403).send({ error: "Only group admins can add people." });
      const contact = await pool!.query(
        `SELECT u.id FROM app_users u
          LEFT JOIN department_memberships membership ON membership.department_id = $1 AND membership.user_id = u.id
         WHERE u.id = $2 AND membership.user_id IS NOT NULL`,
        [departmentId, request.body.userId],
      );
      if (!contact.rowCount) return reply.code(400).send({ error: "Choose a member of this location." });
      await pool!.query(
        `INSERT INTO module_chat_conversation_members (conversation_id, department_id, user_id, member_role)
         VALUES ($1, $2, $3, 'member') ON CONFLICT (conversation_id, user_id) DO NOTHING`,
        [request.params.id, departmentId, request.body.userId],
      );
      return reply.code(201).send({ added: true });
    });

    routes.patch<{ Params: { id: string; userId: string }; Body: { role: "admin" | "member" } }>("/api/modules/chat/conversations/:id/members/:userId", {
      schema: {
        params: { type: "object", required: ["id", "userId"], properties: { id: { type: "string", format: "uuid" }, userId: { type: "string", format: "uuid" } } },
        body: groupMemberRoleSchema.body,
      },
    }, async (request, reply) => {
      if (!validateMutation(request, reply)) return reply;
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      const userId = request.authenticatedUser!.id;
      const access = await getConversationAccess(request.params.id, departmentId, userId);
      if (!access || access.kind !== "group") return reply.code(404).send({ error: "Group chat not found." });
      if (access.event_id) return reply.code(409).send({ error: "This conversation follows its linked event roster." });
      if (access.group_id) return reply.code(409).send({ error: "Admins follow leader roles in the linked Church group." });
      if (access.created_by !== userId) return reply.code(403).send({ error: "Only the group creator can change admin roles." });
      const result = await pool!.query(
        `UPDATE module_chat_conversation_members
            SET member_role = $4
          WHERE conversation_id = $1 AND department_id = $2 AND user_id = $3 AND user_id <> $5
          RETURNING user_id`,
        [request.params.id, departmentId, request.params.userId, request.body.role, access.created_by],
      );
      if (!result.rowCount) return reply.code(404).send({ error: "Group member not found." });
      return { updated: true };
    });

    routes.delete<{ Params: { id: string; userId: string } }>("/api/modules/chat/conversations/:id/members/:userId", {
      schema: { params: { type: "object", required: ["id", "userId"], properties: { id: { type: "string", format: "uuid" }, userId: { type: "string", format: "uuid" } } } },
    }, async (request, reply) => {
      if (!validateMutation(request, reply)) return reply;
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      const userId = request.authenticatedUser!.id;
      const access = await getConversationAccess(request.params.id, departmentId, userId);
      if (!access || access.kind !== "group") return reply.code(404).send({ error: "Group chat not found." });
      if (access.event_id) return reply.code(409).send({ error: "This conversation follows its linked event roster." });
      if (access.group_id) return reply.code(409).send({ error: "Members follow the linked Church group. Change group membership instead." });
      if (access.member_role !== "owner" && access.member_role !== "admin") return reply.code(403).send({ error: "Only group admins can remove people." });
      const removed = await pool!.query(
        `DELETE FROM module_chat_conversation_members target
          WHERE target.conversation_id = $1 AND target.department_id = $2 AND target.user_id = $3
            AND target.user_id <> $4
            AND (target.member_role <> 'admin' OR $4 = $5)
          RETURNING target.user_id`,
        [request.params.id, departmentId, request.params.userId, access.created_by, userId],
      );
      if (!removed.rowCount) return reply.code(404).send({ error: "Group member not found or cannot be removed." });
      return { removed: true };
    });

    routes.delete<{ Params: { id: string } }>("/api/modules/chat/conversations/:id", {
      schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } },
    }, async (request, reply) => {
      if (!validateMutation(request, reply)) return reply;
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      const access = await getConversationAccess(request.params.id, departmentId, request.authenticatedUser!.id);
      if (!access) return reply.code(404).send({ error: "Conversation not found." });
      if (access.event_id) return reply.code(409).send({ error: "This conversation follows its linked event roster." });
      if (access.group_id) return reply.code(409).send({ error: "This conversation is managed by its Church group." });
      const result = await pool!.query(
        `DELETE FROM module_chat_conversations conversation
          WHERE conversation.id = $1 AND conversation.department_id = $2
            AND EXISTS (
              SELECT 1 FROM module_chat_conversation_members member
               WHERE member.conversation_id = conversation.id
                 AND member.department_id = conversation.department_id
                 AND member.user_id = $3
            )
          RETURNING conversation.id`,
        [request.params.id, departmentId, request.authenticatedUser!.id],
      );
      if (!result.rowCount) return reply.code(404).send({ error: "Conversation not found." });
      return { deleted: true };
    });

    routes.get<{ Params: { id: string } }>("/api/modules/chat/conversations/:id/messages", {
      schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } },
    }, async (request, reply) => {
      reply.header("Cache-Control", "private, no-store");
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      if (!await isConversationMember(request.params.id, departmentId, request.authenticatedUser!.id)) return reply.code(404).send({ error: "Conversation not found." });
      await pool!.query(
        `INSERT INTO module_chat_read_receipts (conversation_id, department_id, user_id, last_read_message_id, last_read_at)
         SELECT $1, $2, $3, id, now()
           FROM module_chat_conversation_messages
          WHERE conversation_id = $1 AND department_id = $2
            AND EXISTS (SELECT 1 FROM module_chat_effective_members allowed WHERE allowed.conversation_id=$1::uuid AND allowed.department_id=$2::uuid AND allowed.user_id=$3::uuid)
          ORDER BY created_at DESC, id DESC LIMIT 1
         ON CONFLICT (conversation_id, user_id) DO UPDATE
           SET last_read_message_id = EXCLUDED.last_read_message_id, last_read_at = now()`,
        [request.params.id, departmentId, request.authenticatedUser!.id],
      );
      const result = await pool!.query<ChatMessageRow>(
        `SELECT m.id, m.user_id, u.display_name, m.body, m.created_at,
                COALESCE(seen.readers, ARRAY[]::TEXT[]) AS seen_by
           FROM module_chat_conversation_messages m
           JOIN app_users u ON u.id = m.user_id
           LEFT JOIN LATERAL (
             SELECT array_agg(reader.display_name ORDER BY reader.display_name) AS readers
               FROM module_chat_read_receipts receipt
               JOIN module_chat_conversation_messages read_through
                 ON read_through.id = receipt.last_read_message_id
                AND read_through.conversation_id = receipt.conversation_id
                AND read_through.department_id = receipt.department_id
               JOIN app_users reader ON reader.id = receipt.user_id
              WHERE receipt.conversation_id = m.conversation_id
                AND receipt.department_id = m.department_id
                AND receipt.user_id <> $3
                AND EXISTS (SELECT 1 FROM module_chat_effective_members allowed WHERE allowed.conversation_id=receipt.conversation_id AND allowed.department_id=receipt.department_id AND allowed.user_id=receipt.user_id)
                AND (read_through.created_at, read_through.id) >= (m.created_at, m.id)
           ) seen ON true
          WHERE m.conversation_id = $1 AND m.department_id = $2
            AND EXISTS (SELECT 1 FROM module_chat_effective_members allowed WHERE allowed.conversation_id=$1::uuid AND allowed.department_id=$2::uuid AND allowed.user_id=$3::uuid)
          ORDER BY m.created_at DESC, m.id DESC
          LIMIT 100`,
        [request.params.id, departmentId, request.authenticatedUser!.id],
      );
      return { messages: result.rows.reverse().map((row) => ({ id: row.id, userId: row.user_id, author: row.display_name, body: row.body, createdAt: new Date(row.created_at).toISOString(), seenBy: row.seen_by ?? [] })) };
    });

    routes.post<{ Params: { id: string }; Body: { body: string } }>("/api/modules/chat/conversations/:id/messages", {
      schema: {
        params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
        body: { type: "object", additionalProperties: false, required: ["body"], properties: { body: { type: "string", minLength: 1, maxLength: 2000 } } },
      },
    }, async (request, reply) => {
      if (!validateMutation(request, reply)) return reply;
      reply.header("Cache-Control", "private, no-store");
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      const userId = request.authenticatedUser!.id;
      if (!await isConversationMember(request.params.id, departmentId, userId)) return reply.code(404).send({ error: "Conversation not found." });
      const body = request.body.body.trim();
      if (!body) return reply.code(400).send({ error: "Write a message before sending." });
      if (body.length > 2000) return reply.code(400).send({ error: "Messages can contain up to 2,000 characters." });
      const result = await pool!.query<ChatMessageRow>(
        `INSERT INTO module_chat_conversation_messages (id, conversation_id, department_id, user_id, body)
         SELECT $1, $2, $3, $4, $5 WHERE EXISTS (SELECT 1 FROM module_chat_effective_members allowed WHERE allowed.conversation_id=$2::uuid AND allowed.department_id=$3::uuid AND allowed.user_id=$4::uuid)
         RETURNING id, user_id, (SELECT display_name FROM app_users WHERE id = $4) AS display_name, body, created_at`,
        [randomUUID(), request.params.id, departmentId, userId, body],
      );
      const row = result.rows[0];
      if (!row) return reply.code(404).send({ error: "Conversation not found." });
      return reply.code(201).send({ message: { id: row.id, userId: row.user_id, author: row.display_name, body: row.body, createdAt: new Date(row.created_at).toISOString() } });
    });

    routes.delete<{ Params: { id: string; messageId: string } }>("/api/modules/chat/conversations/:id/messages/:messageId", {
      schema: { params: { type: "object", required: ["id", "messageId"], properties: { id: { type: "string", format: "uuid" }, messageId: { type: "string", format: "uuid" } } } },
    }, async (request, reply) => {
      if (!validateMutation(request, reply)) return reply;
      reply.header("Cache-Control", "private, no-store");
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      const userId = request.authenticatedUser!.id;
      if (!await isConversationMember(request.params.id, departmentId, userId)) return reply.code(404).send({ error: "Conversation not found." });
      const result = await pool!.query(
        `DELETE FROM module_chat_conversation_messages
          WHERE id = $1 AND conversation_id = $2 AND department_id = $3
            AND (user_id = $4 OR $5 = true)
            AND EXISTS (SELECT 1 FROM module_chat_effective_members allowed WHERE allowed.conversation_id=$1::uuid AND allowed.department_id=$2::uuid AND allowed.user_id=$4::uuid)
          RETURNING id`,
        [request.params.messageId, request.params.id, departmentId, userId, request.activeDepartmentRole === "site_admin"],
      );
      if (!result.rowCount) return reply.code(404).send({ error: "Message not found or you cannot delete it." });
      return { deleted: true };
    });
  });
}
