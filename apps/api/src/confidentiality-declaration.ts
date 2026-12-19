import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import type { Pool, PoolClient } from "pg";
import type { AuthenticatedUser } from "@smart-church/contracts";

type Db = Pick<PoolClient, "query">;
type DeclarationRow = { revision: number; enabled: boolean; text: string; created_at: Date };
type StateRow = DeclarationRow & { required: boolean; accepted_at: Date | null };
const maxRevision = 2147483647;
const maxTextLength = 20000;

async function readDeclaration(db: Db, installationId: string) {
  const { rows: [row] } = await db.query<DeclarationRow>(
    "SELECT revision,enabled,text,created_at FROM installation_confidentiality_versions WHERE installation_id=$1 ORDER BY revision DESC LIMIT 1", [installationId],
  );
  if (!row) throw new Error("Confidentiality settings are unavailable.");
  return row;
}

function adminResponse(row: DeclarationRow) {
  return { enabled: row.enabled, revision: row.revision, text: row.text, updatedAt: row.created_at.toISOString() };
}

async function readState(db: Db, installationId: string, userId: string) {
  const { rows: [row] } = await db.query<StateRow>(
    `SELECT version.revision,version.enabled,version.text,version.created_at,acceptance.accepted_at,
       account_confidentiality_required($2) AS required
     FROM installation_confidentiality_versions version
     LEFT JOIN installation_confidentiality_acceptances acceptance
       ON acceptance.installation_id=version.installation_id AND acceptance.revision=version.revision AND acceptance.user_id=$2
     WHERE version.installation_id=$1 ORDER BY version.revision DESC LIMIT 1`, [installationId,userId],
  );
  if (!row) throw new Error("Confidentiality settings are unavailable.");
  return { required: row.required, enabled: row.enabled, revision: row.revision, text: row.text, acceptedAt: row.accepted_at?.toISOString() ?? null };
}

export async function confidentialityRequired(db: Db, userId: string) {
  const { rows: [row] } = await db.query<{ required: boolean }>("SELECT account_confidentiality_required($1) AS required", [userId]);
  return row?.required ?? false;
}

export function sendConfidentialityRequired(reply: FastifyReply) {
  return reply.header("Cache-Control","no-store").code(403).send({ error: "Accept the current confidentiality declaration to continue.", code: "confidentiality_required" });
}

type Context = {
  getDatabase: () => { pool: Pool; installationId: string } | null;
  currentBrowserUser: (request: FastifyRequest) => Promise<AuthenticatedUser | null>;
  browserSessionHash: (request: FastifyRequest) => string | null;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  onPolicyChanged: () => void;
};

async function lockBrowserSession(client: PoolClient, userId: string, sessionHash: string, admin: boolean) {
  // Recheck the actor and then the exact session in a fresh statement under
  // account lock, respecting revocations from MFA and password operations.
  const { rows: [account] } = await client.query<{ demo: boolean }>(
    `SELECT is_demo_account AS demo FROM app_users WHERE id=$1 AND is_enabled AND NOT is_service_user
       AND (NOT $2::boolean OR (NOT is_demo_account AND NOT (must_change_password AND can_change_password)
         AND (role='server_admin' OR COALESCE('server_manage'=ANY(server_permissions),false)))) FOR SHARE`,
    [userId, admin],
  );
  if (!account) return null;
  const { rowCount } = await client.query(
    `SELECT s.id FROM auth_sessions s JOIN app_users u ON u.id=s.user_id
       WHERE u.id=$1 AND s.token_hash=$2 AND s.expires_at>clock_timestamp() AND s.mfa_revision=u.mfa_revision AND account_support_access_allowed(u.id)
         AND ((s.mfa_verified AND u.mfa_secret IS NOT NULL) OR
           (NOT u.mfa_required AND NOT account_group_mfa_required(u.id) AND NOT account_person_mfa_required(u.id) AND u.mfa_secret IS NULL))
       FOR SHARE OF s`, [userId,sessionHash],
  );
  return rowCount ? account : null;
}

const revisionSchema = { type: "integer", minimum: 0, maximum: maxRevision } as const;
function adminAllowed(user: AuthenticatedUser) {
  return !user.isServiceUser && !user.mustChangePassword && (user.role === "server_admin" || user.serverPermissions.includes("server_manage"));
}

export function registerConfidentialityRoutes(app: FastifyInstance, context: Context) {
  const browserUser = async (request: FastifyRequest, reply: FastifyReply, admin = false, mutation = false) => {
    reply.header("Cache-Control","no-store");
    const db = context.getDatabase();
    if (!db) { reply.code(503).send({ error: "The account database is unavailable." }); return null; }
    const sessionHash = context.browserSessionHash(request);
    if (!sessionHash) { reply.code(401).send({ error: "A current browser session is required." }); return null; }
    const user = await context.currentBrowserUser(request);
    if (!user) { reply.code(401).send({ error: "Sign in to continue." }); return null; }
    if (admin && !adminAllowed(user)) { reply.code(403).send({ error: "Server management access is required." }); return null; }
    if (admin && user.confidentialityRequired) { sendConfidentialityRequired(reply); return null; }
    if (mutation && !context.validateMutation(request,reply)) return null;
    return { ...db,user,sessionHash };
  };
  app.get("/api/admin/confidentiality", async (request,reply) => {
    const scope = await browserUser(request,reply,true);
    if (!scope) return reply;
    return adminResponse(await readDeclaration(scope.pool,scope.installationId));
  });
  app.put<{Body:{ enabled:boolean; text:string; expectedRevision:number }}>("/api/admin/confidentiality", {
    schema: { body: { type:"object",additionalProperties:false,required:["enabled","text","expectedRevision"],properties:{
      enabled:{type:"boolean"},text:{type:"string",maxLength:maxTextLength},expectedRevision:revisionSchema,
    } } },
  }, async (request,reply) => {
    const scope = await browserUser(request,reply,true,true);
    if (!scope) return reply;
    const {enabled,expectedRevision} = request.body;
    const text = request.body.text.replace(/\r\n?/g,"\n");
    if (Array.from(text).length > maxTextLength || Buffer.byteLength(text,"utf8") > 80000
      || Array.from(text).some(char => char !== "\n" && char !== "\t" && /\p{Cc}/u.test(char))
      || (enabled && !text.trim())) return reply.code(400).send({error:"Enter valid declaration text before enabling it."});
    const client = await scope.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT id FROM installations WHERE id=$1 AND is_current FOR UPDATE",[scope.installationId]);
      if (!await lockBrowserSession(client,scope.user.id,scope.sessionHash,true)) {
        await client.query("ROLLBACK"); return reply.code(403).send({error:"A current server management session is required."});
      }
      if (await confidentialityRequired(client,scope.user.id)) {
        await client.query("ROLLBACK"); return sendConfidentialityRequired(reply);
      }
      const previous = await readDeclaration(client,scope.installationId);
      if (previous.revision !== expectedRevision || (previous.revision===maxRevision && (previous.enabled !== enabled || previous.text !== text))) {
        await client.query("ROLLBACK"); return reply.code(409).send({error:"The declaration changed. Reload it before saving."});
      }
      if (previous.enabled===enabled && previous.text===text) {
        await client.query("COMMIT"); return adminResponse(previous);
      }
      const {rows:[saved]} = await client.query<DeclarationRow>(
        `INSERT INTO installation_confidentiality_versions(installation_id,revision,enabled,text,actor_user_id)
         VALUES($1,$2,$3,$4,$5) RETURNING revision,enabled,text,created_at`,
        [scope.installationId,previous.revision+1,enabled,text,scope.user.id],
      );
      if (!saved) throw new Error("The declaration could not be saved.");
      await client.query("COMMIT");
      context.onPolicyChanged();
      return adminResponse(saved);
    } catch(error) { await client.query("ROLLBACK").catch(()=>undefined); throw error; }
      finally { client.release(); }
  });
  app.get("/api/auth/confidentiality", async (request,reply) => {
    const scope = await browserUser(request,reply);
    if (!scope) return reply;
    return readState(scope.pool,scope.installationId,scope.user.id);
  });
  app.post<{Body:{ revision:number }}>("/api/auth/confidentiality", {
    schema: { body:{type:"object",additionalProperties:false,required:["revision"],properties:{revision:revisionSchema}} },
  }, async (request,reply) => {
    const scope = await browserUser(request,reply,false,true);
    if (!scope) return reply;
    const client = await scope.pool.connect();
    try {
      await client.query("BEGIN");
      // Serialize with declaration edits. Acceptance never moves to a newer
      // revision than the one the person saw and explicitly acknowledged.
      await client.query("SELECT id FROM installations WHERE id=$1 AND is_current FOR SHARE",[scope.installationId]);
      const account = await lockBrowserSession(client,scope.user.id,scope.sessionHash,false);
      if (!account) { await client.query("ROLLBACK"); return reply.code(401).send({error:"Sign in to continue."}); }
      const current = await readState(client,scope.installationId,scope.user.id);
      if (!current.enabled || current.revision!==request.body.revision) {
        await client.query("ROLLBACK"); return reply.code(409).send({error:"The declaration changed. Reload it before accepting."});
      }
      if (!account.demo) {
        await client.query(
          `INSERT INTO installation_confidentiality_acceptances(installation_id,user_id,revision)
           VALUES($1,$2,$3) ON CONFLICT(installation_id,user_id,revision) DO NOTHING`,
          [scope.installationId,scope.user.id,current.revision],
        );
      }
      const result = await readState(client,scope.installationId,scope.user.id);
      await client.query("COMMIT");
      return result;
    } catch(error) { await client.query("ROLLBACK").catch(()=>undefined); throw error; }
      finally { client.release(); }
  });
}
