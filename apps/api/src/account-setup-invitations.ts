import { enqueuePrivacyNotice } from "./modules/email-worker/privacy-notices.js";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import type { EmailConnector } from "./modules/module-sdk.js";
import { lockLocationAccessAdministrator, readLocationAccessGrants, recordLocationAccessChanges } from "./location-access-audit.js";

type Account = {
  id: string;
  username: string;
  email: string | null;
  password_hash: string;
  membership_scope: string;
  eligible: boolean;
  support_managed: boolean;
  support_generation: string|null;
};

const accounts = `SELECT id, username, email, password_hash, support_managed, account_support_access_generation(id) AS support_generation,
  (SELECT jsonb_agg(jsonb_build_array(department_id, role, contact_id, permissions,
                                    video_permissions, presenter_permissions, module_permissions)
                    ORDER BY department_id)::text FROM department_memberships WHERE user_id = app_users.id) AS membership_scope,
  (is_enabled AND NOT is_service_user AND account_support_access_allowed(id) AND role = 'user' AND can_change_password
   AND must_change_password AND last_active_at IS NULL AND cardinality(server_permissions) = 0
   AND api_key_hash IS NULL
   AND NOT EXISTS (SELECT 1 FROM auth_sessions WHERE user_id = app_users.id)
   AND NOT EXISTS (SELECT 1 FROM department_memberships m JOIN contacts c ON c.id = m.contact_id
                   WHERE m.user_id = app_users.id AND c.archived_at IS NOT NULL)
   AND EXISTS (SELECT 1 FROM department_memberships WHERE user_id = app_users.id)) AS eligible
  FROM app_users`;
const userParams = { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } } as const;
const setupBody = {
  body: {
    type: "object", required: ["setupCode", "password"], additionalProperties: false,
    properties: {
      setupCode: { type: "string", pattern: "^[A-Za-z0-9_-]{43}$" },
      password: { type: "string", minLength: 12, maxLength: 128 },
    },
  },
} as const;
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const accountDigest = (account: Account) => digest(JSON.stringify([account.username, account.email, account.password_hash, account.membership_scope, ...(account.support_managed ? [account.support_generation] : [])]));

export function registerAccountSetupInvitations(app: FastifyInstance, dependencies: {
  pool: () => Pool | null;
  authorize: (request: FastifyRequest, reply: FastifyReply, mutate: boolean) => string | null;
  resolveSiteAdminLocation: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;
  hashPassword: (password: string) => string;
  lockDepartment: (client: PoolClient, departmentId: string) => Promise<boolean>;
  writeLock: string;
  eventChat: { ready: () => boolean; origin: () => string | null; email: EmailConnector };
}) {
  async function lockAccount(client: PoolClient, userId: string) {
    await client.query(dependencies.writeLock);
    // Re-read after locking so eligibility reflects concurrent account edits.
    await client.query("SELECT id FROM app_users WHERE id = $1 FOR UPDATE", [userId]);
    await client.query(
      `SELECT c.id FROM contacts c JOIN department_memberships m ON m.contact_id = c.id
       WHERE m.user_id = $1 ORDER BY c.id FOR SHARE OF c`, [userId],
    );
    return (await client.query<Account>(`${accounts} WHERE id = $1`, [userId])).rows[0];
  }

  async function lockMembershipLocations(client: PoolClient, userId: string) {
    const { rows } = await client.query<{ department_id: string }>("SELECT department_id FROM department_memberships WHERE user_id = $1 ORDER BY department_id", [userId]);
    for (const row of rows) if (!await dependencies.lockDepartment(client, row.department_id)) return false;
    return rows.length > 0;
  }

  async function isCurrentAdministrator(client: PoolClient, userId: string) {
    const { rows } = await client.query<{ id: string; displayName: string }>(
      `SELECT id, display_name AS "displayName" FROM app_users WHERE id = $1 AND role = 'server_admin' AND is_enabled AND NOT is_service_user`,
      [userId],
    );
    return rows[0];
  }

  async function issueInvitation(client: PoolClient, account: Account, actor: string) {
    const setupCode = randomBytes(32).toString("base64url");
    await client.query(
      `UPDATE account_setup_invitations SET revoked_at = now(), revoked_by = $2
       WHERE user_id = $1 AND accepted_at IS NULL AND revoked_at IS NULL`,
      [account.id, actor],
    );
    const { rows: [invitation] } = await client.query<{ issuedAt: Date; expiresAt: Date }>(
      `INSERT INTO account_setup_invitations (id, user_id, issued_by, token_digest, credential_digest, issued_at, expires_at)
       VALUES ($1, $2, $3, $4, $5, statement_timestamp(), statement_timestamp() + interval '14 days')
       RETURNING issued_at AS "issuedAt", expires_at AS "expiresAt"`,
      [randomUUID(), account.id, actor, digest(setupCode), accountDigest(account)],
    );
    return { ...invitation, status: "pending" as const, setupCode };
  }

  async function provisionMember(client: PoolClient, departmentId: string, contactId: string, username: string,
    person: { first_name: string; last_name: string }, actor: { id: string; displayName: string }, email: string | null = null) {
    const id = randomUUID();
    const { rows: [target] } = await client.query<{ id: string; displayName: string }>(
      `INSERT INTO app_users (id, username, email, display_name, first_name, last_name, password_hash, role, must_change_password)
       VALUES ($1, $2, $3, left(concat_ws(' ', $4::text, $5::text), 100), $4, $5, $6, 'user', true)
       RETURNING id, display_name AS "displayName"`,
      [id, username, email, person.first_name, person.last_name, dependencies.hashPassword(randomBytes(32).toString("base64url"))],
    );
    await client.query(
      `INSERT INTO department_memberships (user_id, department_id, role, contact_id, permissions, video_permissions, presenter_permissions, module_permissions)
       VALUES ($1, $2, 'member', $3, '{}', '{}', '{}', '{}'::jsonb)`,
      [id, departmentId, contactId],
    );
    await enqueuePrivacyNotice(client,{departmentId,userId:id,email});
    const { rows: [account] } = await client.query<Account>(`${accounts} WHERE id = $1`, [id]);
    if (!account?.eligible) throw new Error("The new linked account is not eligible for setup.");
    const invitation = await issueInvitation(client, account, actor.id);
    await recordLocationAccessChanges(client, actor, target, "server_accounts", [], await readLocationAccessGrants(client, id, departmentId));
    return { id, username, invitation };
  }

  app.post<{ Params: { id: string }; Body: { username: string; role: "member" } }>("/api/contacts/:id/onboard-account", {
    schema: {
      ...userParams,
      body: {
        type: "object", required: ["username", "role"], additionalProperties: false,
        properties: {
          username: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._-]{2,31}$" },
          role: { type: "string", enum: ["member"] },
        },
      },
    },
  }, async (request, reply) => {
    const actorId = dependencies.authorize(request, reply, true);
    if (!actorId) return reply;
    const pool = dependencies.pool();
    if (!pool) return reply.code(503).send({ error: "The account database is unavailable." });
    const departmentId = await dependencies.resolveSiteAdminLocation(request, reply);
    if (!departmentId) return reply;
    const username = request.body.username.toLowerCase();
    reply.header("Cache-Control", "private, no-store");

    try {
      const outcome = await transaction(pool, async (client) => {
        await client.query(dependencies.writeLock);
        const actor = await isCurrentAdministrator(client, actorId);
        if (!actor || !await lockLocationAccessAdministrator(client, departmentId, actorId)) return "denied";
        if (!await dependencies.lockDepartment(client, departmentId)) return "standby";

        const { rows: [person] } = await client.query<{ first_name: string; last_name: string }>(
          "SELECT first_name, last_name FROM contacts WHERE id = $1 AND department_id = $2 AND archived_at IS NULL FOR UPDATE",
          [request.params.id, departmentId],
        );
        if (!person) return "missing";
        const linked = await client.query("SELECT 1 FROM department_memberships WHERE department_id = $1 AND contact_id = $2",
          [departmentId, request.params.id]);
        if (linked.rowCount) return "linked";
        const loginConflict = await client.query("SELECT 1 FROM app_users WHERE lower(username) = $1 OR lower(email) = $1", [username]);
        if (loginConflict.rowCount) return "username";

        return provisionMember(client, departmentId, request.params.id, username, person, actor);
      });

      if (outcome === "denied") return reply.code(403).send({ error: "Server and site administrator access are required." });
      if (outcome === "standby") return reply.code(423).send({ error: "This location is read-only." });
      if (outcome === "missing") return reply.code(404).send({ error: "This active person could not be found in the selected location." });
      if (outcome === "linked") return reply.code(409).send({ error: "This person already has a linked account at this location." });
      if (outcome === "username") return reply.code(409).send({ error: "Choose a username that is not already used for sign-in." });
      return reply.code(201).send(outcome);
    } catch (error) {
      const constraint = (error as { code?: string; constraint?: string })?.constraint;
      if ((error as { code?: string })?.code === "23505" && constraint === "app_users_username_lower_idx") {
        return reply.code(409).send({ error: "Choose a username that is not already used for sign-in." });
      }
      throw error;
    }
  });

  const eventRoute = "/api/events/:eventId/chat-invitations";
  const eventParams = { type: "object", required: ["eventId"], properties: { eventId: { type: "string", format: "uuid" } } } as const;
  type InviteContact = { id: string; first_name: string; last_name: string; email: string };
  const candidateSelect = `SELECT person.id,person.first_name,person.last_name,lower(trim(person.email)) AS email
    FROM module_chat_event_contacts_live roster
    JOIN contacts person ON person.id=roster.contact_id AND person.department_id=roster.department_id
    WHERE roster.department_id=$1 AND roster.event_id=$2 AND length(trim(person.email))<=254
      AND trim(person.email) ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
      AND NOT EXISTS (SELECT 1 FROM department_memberships membership WHERE membership.department_id=$1 AND membership.contact_id=person.id)
      AND NOT EXISTS (SELECT 1 FROM contacts peer WHERE peer.department_id=$1 AND peer.id<>person.id
        AND peer.archived_at IS NULL AND lower(trim(peer.email))=lower(trim(person.email)))
      AND NOT EXISTS (SELECT 1 FROM app_users account WHERE lower(account.email)=lower(trim(person.email))
        OR lower(account.username)=lower(trim(person.email)))`;

  async function eventInvitationsReady(db: Pick<PoolClient, "query">, departmentId: string) {
    if (!dependencies.eventChat.ready()) return false;
    const { rows: [site] } = await db.query<{ enabled: boolean }>(`
      SELECT 'chat'=ANY(enabled_modules) AND to_regclass('public.module_chat_event_contacts_live') IS NOT NULL AS enabled
      FROM departments WHERE id=$1`, [departmentId]);
    return site?.enabled === true;
  }

  app.get<{ Params: { eventId: string } }>(eventRoute, { schema: { params: eventParams } }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    if (!dependencies.authorize(request, reply, false)) return reply;
    const departmentId = await dependencies.resolveSiteAdminLocation(request, reply);
    if (!departmentId) return reply;
    const pool = dependencies.pool();
    if (!pool || !await eventInvitationsReady(pool, departmentId)) return reply.code(404).send({ error: "Event chat invitations are unavailable." });
    const { rows } = await pool.query<InviteContact>(candidateSelect + " ORDER BY person.last_name,person.first_name,person.id LIMIT 40", [departmentId, request.params.eventId]);
    return { recipients: rows.map(row => ({ id: row.id, name: `${row.first_name} ${row.last_name}`.trim(), email: row.email })) };
  });

  app.post<{ Params: { eventId: string }; Body: { contactId: string; username: string; expectedEmail: string } }>(eventRoute, {
    schema: { params: eventParams, body: { type: "object", additionalProperties: false, required: ["contactId", "username", "expectedEmail"], properties: {
      contactId: { type: "string", format: "uuid" }, username: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._-]{2,31}$" },
      expectedEmail: { type: "string", format: "email", maxLength: 254 },
    } } },
  }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const actorId = dependencies.authorize(request, reply, true);
    if (!actorId) return reply;
    const departmentId = await dependencies.resolveSiteAdminLocation(request, reply);
    if (!departmentId) return reply;
    const pool = dependencies.pool();
    if (!pool || !await eventInvitationsReady(pool, departmentId)) return reply.code(404).send({ error: "Event chat invitations are unavailable." });
    const origin = dependencies.eventChat.origin();
    if (!origin || !await dependencies.eventChat.email.isConfigured(departmentId)) {
      return reply.code(409).send({ error: "Configure the public HTTPS address and location email before sending invitations." });
    }
    const { contactId, username: suppliedUsername, expectedEmail } = request.body;
    const username = suppliedUsername.toLowerCase();
    const eventId = request.params.eventId;
    try {
      const outcome = await transaction(pool, async client => {
        await client.query(dependencies.writeLock);
        const actor = await isCurrentAdministrator(client, actorId);
        if (!actor || !await lockLocationAccessAdministrator(client, departmentId, actorId)) return "denied" as const;
        if (!await dependencies.lockDepartment(client, departmentId)) return "standby" as const;
        const event = await client.query("SELECT 1 FROM service_events WHERE id=$1 AND department_id=$2 FOR UPDATE", [eventId, departmentId]);
        if (!event.rowCount) return "changed" as const;
        await client.query("SELECT 1 FROM contacts WHERE id=$1 AND department_id=$2 FOR UPDATE", [contactId, departmentId]);
        const { rows: [person] } = await client.query<InviteContact>(candidateSelect + " AND person.id=$3", [departmentId, eventId, contactId]);
        if (!person || person.email !== expectedEmail.toLowerCase()) return "changed" as const;
        const conflict = await client.query("SELECT 1 FROM app_users WHERE lower(username)=$1 OR lower(email)=$1", [username]);
        if (conflict.rowCount) return "username" as const;
        const account = await provisionMember(client, departmentId, contactId, username, person, actor, person.email);
        return { account, email: person.email };
      });
      if (outcome === "denied") return reply.code(403).send({ error: "Server and site administrator access are required." });
      if (outcome === "standby") return reply.code(423).send({ error: "This location is read-only." });
      if (outcome === "changed") return reply.code(409).send({ error: "The volunteer’s current assignment, account, or email changed. Refresh the invitation list." });
      if (outcome === "username") return reply.code(409).send({ error: "Choose a username that is not already used for sign-in." });
      const link = new URL("/account-setup", origin);
      link.hash = outcome.account.invitation.setupCode;
      try {
        await dependencies.eventChat.email.send({ recipientEmail: outcome.email, subject: "Set up your Smart-Church account",
          text: `You were invited to set up your Smart-Church account for event chat. Your username is ${username}. Open this one-time link within 14 days:

${link.href}` }, departmentId);
        return reply.code(201).send({ delivered: true });
      } catch {
        return reply.code(201).send({ delivered: false, setupLink: link.href });
      }
    } catch (error) {
      if ((error as { code?: string }).code === "23505") return reply.code(409).send({ error: "That username or email is already in use. Refresh the invitation list." });
      throw error;
    }
  });

  async function transaction<T>(pool: Pool, operation: (client: PoolClient) => Promise<T>) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await operation(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  const adminRoute = "/api/users/:id/setup-invitation";
  app.get<{ Params: { id: string } }>(adminRoute, { schema: userParams }, async (request, reply) => {
    if (!dependencies.authorize(request, reply, false)) return reply;
    const pool = dependencies.pool();
    if (!pool) return reply.code(503).send({ error: "The account database is unavailable." });
    const { rows: [account] } = await pool.query<Account>(`${accounts} WHERE id = $1`, [request.params.id]);
    if (!account) return reply.code(404).send({ error: "This local user could not be found." });
    const { rows: [invitation] } = await pool.query(
      `SELECT issued_at AS "issuedAt", expires_at AS "expiresAt",
              CASE WHEN accepted_at IS NOT NULL THEN 'accepted' WHEN revoked_at IS NOT NULL THEN 'revoked'
                   WHEN expires_at <= now() THEN 'expired' WHEN NOT $2::boolean OR credential_digest <> $3 THEN 'invalidated'
                   ELSE 'pending' END AS status
       FROM account_setup_invitations WHERE user_id = $1 ORDER BY issued_at DESC, id DESC LIMIT 1`,
      [account.id, account.eligible, accountDigest(account)],
    );
    reply.header("Cache-Control", "private, no-store");
    return { eligible: account.eligible, invitation: invitation ?? null };
  });

  app.post<{ Params: { id: string } }>(adminRoute, { schema: userParams }, async (request, reply) => {
    const actor = dependencies.authorize(request, reply, true);
    if (!actor) return reply;
    const pool = dependencies.pool();
    if (!pool) return reply.code(503).send({ error: "The account database is unavailable." });
    const outcome = await transaction(pool, async (client) => {
      const account = await lockAccount(client, request.params.id);
      if (!await isCurrentAdministrator(client, actor)) return "denied";
      if (!account?.eligible) return null;
      if (!await lockMembershipLocations(client, account.id)) return false;
      return issueInvitation(client, account, actor);
    });
    reply.header("Cache-Control", "private, no-store");
    if (outcome === "denied") return reply.code(403).send({ error: "A Server Administrator session is required." });
    if (outcome === false) return reply.code(423).send({ error: "A location linked to this account is read-only." });
    if (!outcome) return reply.code(409).send({ error: "This account is not eligible for an initial setup link." });
    return reply.code(201).send(outcome);
  });

  app.delete<{ Params: { id: string } }>(adminRoute, { schema: userParams }, async (request, reply) => {
    const actor = dependencies.authorize(request, reply, true);
    if (!actor) return reply;
    const pool = dependencies.pool();
    if (!pool) return reply.code(503).send({ error: "The account database is unavailable." });
    const revoked = await transaction(pool, async (client) => {
      await lockAccount(client, request.params.id);
      if (!await isCurrentAdministrator(client, actor)) return false;
      await client.query(
        `UPDATE account_setup_invitations SET revoked_at = now(), revoked_by = $2
         WHERE user_id = $1 AND accepted_at IS NULL AND revoked_at IS NULL`,
        [request.params.id, actor],
      );
      return true;
    });
    if (!revoked) return reply.code(403).send({ error: "A Server Administrator session is required." });
    return reply.code(204).send();
  });

  app.post<{ Body: { setupCode: string; password: string } }>("/api/auth/accept-setup-invitation", { schema: setupBody }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const pool = dependencies.pool();
    if (!pool) return reply.code(503).send({ error: "The account database is unavailable." });
    const tokenDigest = digest(request.body.setupCode);
    const { rows: [candidate] } = await pool.query<{ user_id: string }>(
      "SELECT user_id FROM account_setup_invitations WHERE token_digest = $1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()",
      [tokenDigest],
    );
    const accepted = candidate && await transaction(pool, async (client) => {
      const account = await lockAccount(client, candidate.user_id);
      if (!account?.eligible || !await lockMembershipLocations(client, account.id)) return false;
      const { rowCount } = await client.query(
        `WITH invitation AS (
           SELECT id FROM account_setup_invitations WHERE token_digest=$1 AND credential_digest=$2
             AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>clock_timestamp() FOR UPDATE
         ), changed AS (
           UPDATE app_users SET password_hash=$4,must_change_password=false WHERE id=$3
             AND account_support_access_allowed(id) AND account_support_access_generation(id) IS NOT DISTINCT FROM $5::text
             AND EXISTS(SELECT 1 FROM invitation) RETURNING id
         )
         UPDATE account_setup_invitations SET accepted_at=clock_timestamp()
           FROM invitation,changed WHERE account_setup_invitations.id=invitation.id`,
        [tokenDigest,accountDigest(account),account.id,dependencies.hashPassword(request.body.password),account.support_generation],
      );
      return Boolean(rowCount);
    });
    if (!accepted) return reply.code(400).send({ error: "This setup link is unavailable. Ask your administrator for a new link." });
    return reply.code(204).send();
  });
}
