import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { beginWebsiteAudit } from "../website-pages/website-audit-context.js";
import { publicWebsiteGroupSourceCte } from "./website-groups-source.js";
import { websiteGroupImageAction, websiteGroupImageTarget } from "./website-groups-images.js";

const base = "/api/modules/community/website-groups/editor-groups";
const pageSize = 50;
const maxRevision = 2_147_483_647;

const administratorRequired = { error: "Site administrator access is required to edit Website Groups previews." };
const unavailable = { error: "Website Groups editing is temporarily unavailable." };
const missingGroup = { error: "An eligible imported group was not found." };
const stale = { error: "This Website Groups preview changed. Reload before saving." };

type Preview = { previewTitle: string | null; previewSummary: string | null; hidden: boolean; revision: number };
type PreviewInput = Omit<Preview, "revision"> & { expectedRevision: number };
type EditorGroup = Preview & { groupId: string; sourceName: string; sourceSummary: string };
type Result = { status: number; body?: unknown; contentType?: string };
type Action = (client: PoolClient, departmentId: string) => Promise<Result>;

const editorGroups = `
  SELECT source.id AS "groupId",source.name AS "sourceName",source.description AS "sourceSummary",
         editor.preview_title AS "previewTitle",editor.preview_summary AS "previewSummary",
         COALESCE(editor.hidden,false) AS hidden,COALESCE(editor.revision,0) AS revision
    FROM public_website_groups source
    JOIN community_website_group_ids imported ON imported.department_id=$1 AND imported.group_id=source.id
    LEFT JOIN community_website_group_previews editor ON editor.department_id=$1 AND editor.group_id=source.id`;

async function noStore(_request: FastifyRequest, reply: FastifyReply, payload: unknown) {
  reply.header("Cache-Control", "private, no-store");
  return payload;
}

async function readAuthority(client: PoolClient, departmentId: string, userId: string, write: boolean) {
  const result = await client.query(`
    SELECT 1 FROM departments site
      JOIN department_memberships membership ON membership.department_id=site.id
      JOIN app_users account ON account.id=membership.user_id
     WHERE site.id=$1 AND membership.user_id=$2 AND membership.role='site_admin'
       AND account.is_enabled AND NOT account.is_service_user
       AND NOT (account.must_change_password AND account.can_change_password)
     ${write ? "FOR SHARE OF site,membership,account" : ""}`, [departmentId, userId]);
  return result.rowCount === 1;
}

function normalizePreview({ previewTitle, previewSummary, hidden }: PreviewInput) {
  const title = previewTitle?.trim() || null;
  const summary = previewSummary?.replace(/\r\n?/g, "\n").trim() || null;
  if ((title && /\p{Cc}/u.test(title)) || (summary && /\p{Cc}/u.test(summary.replace(/[\t\n]/g, "")))) return null;
  return { previewTitle: title, previewSummary: summary, hidden };
}

async function savePreview(client: PoolClient, departmentId: string, groupId: string, input: PreviewInput): Promise<Result> {
  const preview = normalizePreview(input);
  if (!preview) return { status: 400, body: { error: "Enter valid plain text for the website preview." } };
  const { rows: [current] } = await client.query<EditorGroup>(`
    ${await publicWebsiteGroupSourceCte(client)}
    ${editorGroups} WHERE source.id=$3`, [departmentId, [groupId], groupId]);
  if (!current) return { status: 404, body: missingGroup };
  if (current.revision !== input.expectedRevision || current.revision >= maxRevision) return { status: 409, body: stale };

  // A reset retains a revision so a stale first edit cannot resurrect discarded content.
  const { rows: [saved] } = await client.query<Preview>(`
    INSERT INTO community_website_group_previews AS editor(department_id,group_id,revision,preview_title,preview_summary,hidden)
      VALUES ($1,$2,$3+1,$4,$5,$6)
    ON CONFLICT (department_id,group_id) DO UPDATE
      SET revision=EXCLUDED.revision,preview_title=EXCLUDED.preview_title,preview_summary=EXCLUDED.preview_summary,hidden=EXCLUDED.hidden
      WHERE editor.revision=$3
    RETURNING preview_title AS "previewTitle",preview_summary AS "previewSummary",hidden,revision`,
  [departmentId, groupId, current.revision, preview.previewTitle, preview.previewSummary, preview.hidden]);
  return saved ? { status: 200, body: saved } : { status: 409, body: stale };
}

export function registerWebsiteGroupsPreviews(app: FastifyInstance, context: ModuleServerContext) {
  const { pool, activation, isDatabaseReady, resolveDepartmentId, validateMutation } = context;

  async function handle(request: FastifyRequest, reply: FastifyReply, write: boolean, action: Action) {
    if (!activation.isEnabled() || !pool || !isDatabaseReady()) return reply.code(503).send(unavailable);
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const user = request.authenticatedUser;
    if (!user || user.isServiceUser || request.activeDepartmentRole !== "site_admin") return reply.code(403).send(administratorRequired);
    if (write && !validateMutation(request, reply)) return reply;
    const client = await pool.connect();
    try {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          await client.query(write ? "BEGIN ISOLATION LEVEL REPEATABLE READ" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
          if (write) {
            if (!await context.lockDepartmentForWrite(client, departmentId)) {
              await client.query("ROLLBACK");
              return reply.code(423).send({ error: "This location is read-only." });
            }
            await client.query("SELECT pg_advisory_xact_lock(hashtextextended('website-groups:' || $1::text,0))", [departmentId]);
          }
          if (!await readAuthority(client, departmentId, user.id, write)) {
            await client.query("ROLLBACK");
            return reply.code(403).send(administratorRequired);
          }
          if (write) await beginWebsiteAudit(client, departmentId, user.id);
          const result = await action(client, departmentId);
          await client.query(result.status < 400 ? "COMMIT" : "ROLLBACK");
          if (result.contentType) reply.type(result.contentType).header("X-Content-Type-Options", "nosniff").header("Content-Disposition", "inline").header("Content-Security-Policy", "default-src 'none'; sandbox");
          return reply.code(result.status).send(result.body);
        } catch (error) {
          await client.query("ROLLBACK").catch(() => undefined);
          if (!write || (error as { code?: string } | null)?.code !== "40001") throw error;
        }
      }
      return reply.code(409).send(stale);
    } finally {
      client.release();
    }
  }

  app.get<{ Querystring: { q?: string; offset?: number } }>(base, {
    onSend: noStore,
    schema: { querystring: {
      type: "object", additionalProperties: false,
      properties: { q: { type: "string", maxLength: 120 }, offset: { type: "integer", minimum: 0, maximum: maxRevision - pageSize } },
    } },
  }, (request, reply) => handle(request, reply, false, async (client, departmentId) => {
    const q = request.query.q?.trim() ?? "";
    if (q.includes("\0")) return { status: 400, body: { error: "Enter valid search text." } };
    const offset = request.query.offset ?? 0;
    const { rows } = await client.query<EditorGroup>(`
      ${await publicWebsiteGroupSourceCte(client)}
      ${editorGroups}
       WHERE $3='' OR strpos(lower(concat_ws(' ',source.name,source.description,editor.preview_title,editor.preview_summary)),lower($3))>0
       ORDER BY lower(source.name),source.id LIMIT $4 OFFSET $5`,
    [departmentId, null, q, pageSize + 1, offset]);
    return { status: 200, body: { groups: rows.slice(0, pageSize), nextOffset: rows.length > pageSize ? offset + pageSize : null } };
  }));

  const imagePath = "/api/modules/community/website-groups/images/:kind/:id";
  type ImageTarget = { Params: { kind: string; id: string } };
  const imageOptions = { onSend: noStore };
  const imageMutation = { ...imageOptions, bodyLimit: 1_500_000, config: { realtimeBroadcast: false as const } };
  function imageEditor(request: FastifyRequest<ImageTarget>, reply: FastifyReply, action: "read" | "save" | "remove" | "content") {
    const { kind, id } = request.params;
    if (!websiteGroupImageTarget(kind, id)) return reply.code(404).send(missingGroup);
    return handle(request, reply, action === "save" || action === "remove", (client, departmentId) =>
      websiteGroupImageAction(client, departmentId, kind, id.toLowerCase(), action, request.body));
  }
  app.get<ImageTarget>(imagePath, imageOptions, (request, reply) => imageEditor(request, reply, "read"));
  app.get<ImageTarget>(imagePath + "/content", imageOptions, (request, reply) => imageEditor(request, reply, "content"));
  app.put<ImageTarget>(imagePath, imageMutation, (request, reply) => imageEditor(request, reply, "save"));
  app.delete<ImageTarget>(imagePath, imageMutation, (request, reply) => imageEditor(request, reply, "remove"));

  app.put<{ Params: { groupId: string }; Body: PreviewInput }>(base + "/:groupId/preview", {
    onSend: noStore, config: { realtimeBroadcast: false },
    schema: {
      params: { type: "object", required: ["groupId"], properties: { groupId: { type: "string", format: "uuid" } } },
      body: {
        type: "object", additionalProperties: false, required: ["expectedRevision", "previewTitle", "previewSummary", "hidden"],
        properties: {
          expectedRevision: { type: "integer", minimum: 0, maximum: maxRevision },
          previewTitle: { type: ["string", "null"], maxLength: 120 },
          previewSummary: { type: ["string", "null"], maxLength: 1000 },
          hidden: { enum: [true, false] },
        },
      },
    },
  }, (request, reply) => handle(request, reply, true, (client, departmentId) =>
    savePreview(client, departmentId, request.params.groupId, request.body)));
}
