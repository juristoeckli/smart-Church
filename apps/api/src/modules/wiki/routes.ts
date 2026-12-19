import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { createWikiPdf } from "./pdf.js";
import { registerWikiReplication } from "./replication.js";
import { storedFileUploadLimit, storedFileUploadMetadata } from "../file-storage/upload.js";
import { storedFileWikiAudienceFor } from "../../stored-file-wiki-access.js";
import { worshipSongCategoryAccessEnabled, worshipSongCategoryAccessSql } from "../../worship-song-category-access.js";
import { redactWikiSongReferences, restoreWikiSongReferencePlaceholders, wikiSongLinkId, wikiSongReferences } from "./song-entities.js";

type WikiAudience = "location" | "group" | "managers";
type WikiPageRow = { id: string; category_id: string; title: string; content_html: string; status: "active" | "archived"; redirect_page_id?: string | null; is_homepage: boolean; audience?: WikiAudience; audience_group_id?: string | null; created_at: Date | string; updated_at: Date | string; updated_by: string | null; editor_name?: string | null; edit_revision?: string };
type WikiCategoryRow = { id: string; name: string; parent_id: string | null; position: number; archived_at: Date | string | null; created_at: Date | string; updated_at: Date | string };
const allowedTags = new Set(["a", "b", "blockquote", "br", "code", "del", "div", "em", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "i", "img", "li", "ol", "p", "pre", "s", "span", "strong", "table", "tbody", "td", "th", "thead", "tr", "u", "ul"]);

const inlineImageContentTypes = ["image/jpeg", "image/png", "image/webp"];
const wikiEntityUuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const wikiGroupLinkId = (value: string) => value.match(/^(?:#entity:group:|#group:|\/groups\/)([0-9a-f-]{36})$/i)?.[1]?.toLowerCase();

function matchesInlineImageType(data: Buffer, contentType: string): boolean {
  if (data.length < 1 || data.length > 2_000_000) return false;
  switch (contentType) {
    case "image/jpeg":
      return data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
    case "image/png":
      return data.subarray(0, 8).toString("hex") === "89504e470d0a1a0a";
    case "image/webp":
      return data.length >= 16 && data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP"
        && data.readUInt32LE(4) === data.length - 8 && ["VP8 ", "VP8L", "VP8X"].includes(data.toString("ascii", 12, 16));
    default:
      return false;
  }
}

function safeHtml(value: string, pageId?: string): string {
  let html = value.slice(0, 500_000)
    .replace(/<(script|style|iframe|object|embed|svg|math|form|input|button|textarea|select|option|meta|link)[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<(script|style|iframe|object|embed|svg|math|form|input|button|textarea|select|option|meta|link)\b[^>]*\/?\s*>/gi, "");
  html = html.replace(/<\/?([a-z0-9-]+)([^>]*)>/gi, (whole, rawTag: string, attributes: string) => {
    const tag = rawTag.toLowerCase() === "strike" ? "s" : rawTag.toLowerCase();
    if (!allowedTags.has(tag)) return "";
    if (whole.startsWith("</")) return `</${tag}>`;
    if (tag === "img") {
      if (!pageId) return "";
      const src = attributes.match(/\bsrc\s*=\s*(["'])([^"']+)\1/i)?.[2] ?? "";
      const prefix = `/api/modules/wiki/pages/${pageId}/files/`;
      if (!src.startsWith(prefix) || !src.endsWith("/inline")) return "";
      const fileId = src.slice(prefix.length, -"/inline".length);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(fileId)) return "";
      const alt = (attributes.match(/\balt\s*=\s*(["'])([^"']*)\1/i)?.[2] ?? "").slice(0, 180).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
      return `<img src="${src}" alt="${alt}">`;
    }
    if (tag === "br" || tag === "hr") return `<${tag}>`;
    if (tag !== "a" && tag !== "span") return `<${tag}>`;
    const restrictedSong = tag === "span" && pageId
      ? attributes.match(/\sdata-restricted-song\s*=\s*(["'])([a-f0-9-]{36}:\d{1,10}:\d{1,6})\1/i)?.[2]
      : null;
    if (restrictedSong?.startsWith(pageId + ":")) return `<span data-restricted-song="${restrictedSong}">`;
    const hrefMatch = tag === "a" ? attributes.match(/\bhref\s*=\s*(["'])(.*?)\1/i) : null;
    const href = hrefMatch?.[2]?.trim() ?? "";
    const safeHref = /^(https?:\/\/|mailto:|\/|#)/i.test(href) && !/^\/\//.test(href) ? href.replace(/["<>\u0000-\u001f]/g, "") : "";
    const entityType = attributes.match(/\bdata-entity-type\s*=\s*(["'])(person|group|wiki|song)\1/i)?.[2]?.toLowerCase();
    const entityId = attributes.match(/\bdata-entity-id\s*=\s*(["'])([a-z0-9-]{1,80})\1/i)?.[2];
    const safeEntity = entityType && entityId ? ` data-entity-type="${entityType}" data-entity-id="${entityId}"` : "";
    return tag === "a" ? `<a${safeHref ? ` href="${safeHref.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}" rel="noopener noreferrer" target="_blank"` : ""}${safeEntity}>` : `<span${safeEntity}>`;
  });
  return html;
}

function addExportContents(sanitizedHtml: string, pageId: string) {
  const entries: string[] = [];
  let index = 0;
  const content = sanitizedHtml.replace(/<h([1-6])>((?:(?!<\/?h[1-6]>)[\s\S])*)<\/h\1>/g, (heading, level: string, body: string) => {
    const id = `wiki-heading-${pageId}-${++index}`;
    // Preserve existing character references while ensuring labels contain only text.
    const label = body.replace(/<[^>]*>/g, "").trim();
    if (!label.replace(/&(?:nbsp|#160|#xa0);/gi, "").trim()) return heading;
    const escapedLabel = label.replace(/</g, "&lt;").replace(/>/g, "&gt;");
    entries.push(`<li class="wiki-contents-level-${level}"><a href="#${id}">${escapedLabel}</a></li>`);
    return `<h${level} id="${id}">${body}</h${level}>`;
  });
  const contents = entries.length
    ? `<nav class="wiki-contents" aria-label="Wiki table of contents"><strong>Contents</strong><ul>${entries.join("")}</ul></nav>`
    : "";
  return contents + content;
}

function inlineWikiImageRefs(html: string, pageId: string): Array<{ fileId: string; alt: string }> {
  const refs: Array<{ fileId: string; alt: string }> = [];
  const seen = new Set<string>();
  const prefix = `/api/modules/wiki/pages/${pageId}/files/`;
  for (const match of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = match[0];
    const src = tag.match(/\bsrc\s*=\s*(["'])([^"']+)\1/i)?.[2] ?? "";
    if (!src.startsWith(prefix) || !src.endsWith("/inline")) continue;
    const fileId = src.slice(prefix.length, -"/inline".length);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(fileId) || seen.has(fileId)) continue;
    seen.add(fileId);
    const alt = tag.match(/\balt\s*=\s*(["'])([^"']*)\1/i)?.[2]?.slice(0, 180) ?? "Inline image";
    refs.push({ fileId, alt });
    if (refs.length >= 5) break;
  }
  return refs;
}

function pageDto(row: WikiPageRow) {
  return { id: row.id, categoryId: row.category_id, title: row.title, contentHtml: row.content_html, status: row.status, redirectPageId: row.redirect_page_id ?? null, isHomepage: row.is_homepage, audience: row.audience ?? "location", audienceGroupId: row.audience_group_id ?? null, createdAt: new Date(row.created_at).toISOString(), updatedAt: new Date(row.updated_at).toISOString(), updatedBy: row.updated_by, editorName: row.editor_name ?? null };
}
function categoryDto(row: WikiCategoryRow) {
  return { id: row.id, name: row.name, parentId: row.parent_id, position: row.position, archivedAt: row.archived_at ? new Date(row.archived_at).toISOString() : null, createdAt: new Date(row.created_at).toISOString(), updatedAt: new Date(row.updated_at).toISOString() };
}

export function registerModuleRoutes(app: FastifyInstance, context: ModuleServerContext) {
  const { pool, isDatabaseReady, resolveDepartmentId, validateMutation } = context;
  registerWikiReplication(context);
  async function site(request: FastifyRequest, reply: FastifyReply, manage = false, allowQueryLocation = false) {
    if (!pool || !isDatabaseReady()) { reply.code(503).send({ error: "The Wiki database is unavailable." }); return null; }
    const departmentId = await resolveDepartmentId(request, reply, false, allowQueryLocation);
    if (!departmentId) return null;
    const enabled = await pool.query<{ enabled_modules: string[] }>("SELECT enabled_modules FROM departments WHERE id=$1", [departmentId]);
    if (!(enabled.rows[0]?.enabled_modules ?? []).includes("wiki")) { reply.code(404).send({ error: "Wiki is not enabled for this site." }); return null; }
    const canManage = isWikiManager(request);
    if (manage && !canManage) { reply.code(403).send({ error: "Wiki management access is required." }); return null; }
    reply.header("Cache-Control", "private, no-store");
    return departmentId;
  }
  function isWikiManager(request: FastifyRequest) {
    return request.activeDepartmentRole === "site_admin" || (request.activeDepartmentModulePermissions?.wiki ?? []).includes("manage");
  }
  const pageReadCondition = (pageAlias: string, managerParam: number, userParam: number) => `($${managerParam}::boolean OR ${pageAlias}.audience='location' OR (${pageAlias}.audience='group'
    AND smart_church_group_visible(${pageAlias}.audience_group_id,${pageAlias}.department_id,$${userParam})
    AND EXISTS (
      SELECT 1 FROM group_members audience_member
      JOIN department_memberships audience_user ON audience_user.contact_id=audience_member.contact_id AND audience_user.department_id=${pageAlias}.department_id
      JOIN contacts audience_contact ON audience_contact.id=audience_member.contact_id
        AND audience_contact.department_id=${pageAlias}.department_id AND audience_contact.archived_at IS NULL
      WHERE audience_member.group_id=${pageAlias}.audience_group_id AND audience_member.status='active' AND audience_user.user_id=$${userParam}
    )))`;
  const visibleAudienceGroup = (pageAlias: string, userParam: number) => `CASE WHEN
    smart_church_group_visible(${pageAlias}.audience_group_id,${pageAlias}.department_id,$${userParam})
    THEN ${pageAlias}.audience_group_id END AS audience_group_id`;

  async function visibleWikiGroupIds(db: Pick<PoolClient, "query">, departmentId: string, userId: string, ids: string[]) {
    if (!ids.length) return new Set<string>();
    const { rows } = await db.query<{ id: string }>(
      `SELECT grp.id FROM church_groups grp WHERE grp.department_id=$1 AND grp.id=ANY($2::uuid[])
        AND smart_church_group_visible(grp.id,grp.department_id,$3)`, [departmentId, ids, userId],
    );
    return new Set(rows.map(row => row.id));
  }

  async function authorizedWikiPageDto(db: Pick<PoolClient, "query">, row: WikiPageRow, departmentId: string, userId: string) {
    if (!row.audience_group_id) return pageDto(row);
    const allowed = await visibleWikiGroupIds(db, departmentId, userId, [row.audience_group_id]);
    return pageDto({ ...row, audience_group_id: allowed.has(row.audience_group_id) ? row.audience_group_id : null });
  }

  async function canAssignAudienceGroup(client: PoolClient, departmentId: string, groupId: string, userId: string, retainInactive = false) {
    const { rows: [group] } = await client.query<{ status: string }>(
      "SELECT status FROM church_groups WHERE department_id=$1 AND id=$2 FOR SHARE", [departmentId, groupId],
    );
    if (!group || (!retainInactive && group.status !== "active")) return false;
    return (await visibleWikiGroupIds(client, departmentId, userId, [groupId])).has(groupId);
  }
  async function canReadPage(request: FastifyRequest, departmentId: string, pageId: string) {
    if (isWikiManager(request)) {
      const page = await pool!.query("SELECT 1 FROM wiki_pages WHERE id=$1 AND department_id=$2", [pageId, departmentId]);
      return Boolean(page.rowCount);
    }
    const result = await pool!.query<{ allowed: boolean }>(
      `SELECT ${pageReadCondition("page", 3, 4)} AS allowed FROM wiki_pages page WHERE page.id=$2 AND page.department_id=$1 AND page.status='active'`,
      [departmentId, pageId, false, request.authenticatedUser!.id],
    );
    return Boolean(result.rows[0]?.allowed);
  }
  async function hideUnreadableWikiEntityLinks(html: string, request: FastifyRequest, departmentId: string) {
    if (isWikiManager(request)) return html;
    const entityPattern = /<(a|span)\b([^>]*\bdata-entity-type="(wiki|group)"[^>]*)>([\s\S]*?)<\/\1>/gi;
    const entityId = (attrs: string) => attrs.match(/\bdata-entity-id="([a-z0-9-]{1,80})"/i)?.[1]?.toLowerCase() ?? "";
    const links = [...html.matchAll(entityPattern)].map(match => ({ type: match[3], id: entityId(match[2]) }));
    const allowedGroups = await visibleWikiGroupIds(pool!, departmentId, request.authenticatedUser!.id,
      [...new Set(links.filter(link => link.type === "group" && wikiEntityUuid.test(link.id)).map(link => link.id))]);
    const allowedPages = new Set<string>();
    for (const id of new Set(links.filter(link => link.type === "wiki" && wikiEntityUuid.test(link.id)).map(link => link.id))) {
      if (await canReadPage(request, departmentId, id)) allowedPages.add(id);
    }
    return html.replace(entityPattern, (full, _tag: string, attrs: string, type: string) => {
      const id = entityId(attrs);
      const allowed = type === "group" ? allowedGroups.has(id) : allowedPages.has(id);
      return allowed ? full : type === "group" ? "<span>Restricted group</span>" : "<span>Restricted Wiki page</span>";
    });
  }
  async function readableWikiSongIds(
    db: Pick<PoolClient, "query">, departmentId: string, userId: string, ids: string[],
  ) {
    const distinct = [...new Set(ids.filter(Boolean))];
    if (!distinct.length) return new Set<string>();
    const { rows } = await db.query<{ id: string }>(
      `SELECT song.id FROM worship_songs song WHERE song.id=ANY($3::uuid[]) AND song.active
        AND ${worshipSongCategoryAccessSql("song", "$1", "$2", "view")}`, [departmentId, userId, distinct],
    );
    return new Set(rows.map(({ id }) => id));
  }

  async function hideUnreadableWikiSongLinks(
    html: string, request: FastifyRequest, departmentId: string,
    editor?: { pageId: string; revision: string }, db: Pick<PoolClient, "query"> = pool!,
  ) {
    const references = wikiSongReferences(html);
    if (!references.length || !await worshipSongCategoryAccessEnabled(db, departmentId)) return html;
    const visible = await readableWikiSongIds(db, departmentId, request.authenticatedUser!.id, references.map(({ id }) => id));
    return redactWikiSongReferences(html, references, visible, editor);
  }

  async function readableWikiContent(html: string, request: FastifyRequest, departmentId: string, pageId: string, editRevision?: string) {
    const editor = editRevision && isWikiManager(request) ? { pageId, revision: editRevision } : undefined;
    const content = await hideUnreadableWikiSongLinks(await hideUnreadableWikiEntityLinks(html, request, departmentId), request, departmentId, editor);
    if (isWikiManager(request) || !/<img\b/i.test(content)) return content;
    const result = await pool!.query<{ file_id: string }>(`SELECT attachment.file_id FROM wiki_page_files attachment
      JOIN stored_files stored ON stored.id=attachment.file_id AND stored.department_id=attachment.department_id
      WHERE attachment.department_id=$1 AND attachment.page_id=$2 AND NOT attachment.managers_only AND stored.deleted_at IS NULL`,
      [departmentId, pageId]);
    const visible = new Set(result.rows.map((file) => file.file_id));
    return content.replace(/<img\b[^>]*>/gi, (tag) => {
      const ref = inlineWikiImageRefs(tag, pageId)[0];
      return ref && !visible.has(ref.fileId.toLowerCase()) ? "" : tag;
    });
  }

  async function canFollowWikiLink(value: string, request: FastifyRequest, departmentId: string) {
    const groupId = wikiGroupLinkId(value);
    if (groupId && wikiEntityUuid.test(groupId)) {
      return (await visibleWikiGroupIds(pool!, departmentId, request.authenticatedUser!.id, [groupId])).has(groupId);
    }
    const songId = wikiSongLinkId(value);
    if (songId && await worshipSongCategoryAccessEnabled(pool!, departmentId)) {
      return (await readableWikiSongIds(pool!, departmentId, request.authenticatedUser!.id, [songId])).has(songId);
    }
    const id = value.match(/^(?:#wiki:|#entity:wiki:|\/wiki\/)([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i)?.[1];
    return !id || await canReadPage(request, departmentId, id);
  }
  // Refresh signed-in readers without broadcasting identifiers from restricted pages.
  const changed = (departmentId: string, _payload: object) => context.realtime.publish("module:wiki:changed", departmentId, {});

  app.get("/api/modules/wiki/groups", async (request, reply) => {
    const departmentId = await site(request, reply, true);
    if (!departmentId) return reply;
    return (await pool!.query(`SELECT id,name FROM church_groups WHERE department_id=$1 AND status='active'
      AND smart_church_group_visible(id,department_id,$2) ORDER BY name LIMIT 1000`, [departmentId, request.authenticatedUser!.id])).rows;
  });

  app.get<{ Querystring: { type: "person" | "group" | "wiki" | "song"; q: string } }>("/api/modules/wiki/entity-search", { schema: {
    querystring: { type: "object", additionalProperties: false, required: ["type", "q"], properties: { type: { type: "string", enum: ["person", "group", "wiki", "song"] }, q: { type: "string", minLength: 2, maxLength: 80 } } },
  } }, async (request, reply) => {
    const departmentId = await site(request, reply);
    if (!departmentId) return reply;
    const query = request.query.q.trim().replace(/[\\%_]/g, "").slice(0, 80);
    if (query.length < 2) return [];
    const pattern = `%${query}%`;
    if (request.query.type === "wiki") {
      return (await pool!.query<{ id: string; title: string; detail: string }>(
        `SELECT page.id,page.title,COALESCE(category.name,'') AS detail FROM wiki_pages page
          LEFT JOIN wiki_categories category ON category.id=page.category_id AND category.department_id=page.department_id
          WHERE page.department_id=$1 AND page.status='active' AND page.title ILIKE $2
            AND ${pageReadCondition("page", 3, 4)}
          ORDER BY lower(page.title),page.id LIMIT 50`, [departmentId, pattern, isWikiManager(request), request.authenticatedUser!.id],
      )).rows;
    }
    if (request.query.type === "person") {
      const canViewPrivatePeople = request.activeDepartmentRole === "site_admin" || (request.activeDepartmentPermissions ?? []).some((permission) => permission === "people_view_private" || permission === "people_manage");
      if (!canViewPrivatePeople) return reply.code(403).send({ error: "Private People access is required to search people." });
      return (await pool!.query<{ id: string; title: string }>(
        `SELECT id,concat_ws(' ',first_name,last_name) AS title FROM contacts
          WHERE department_id=$1 AND concat_ws(' ',first_name,last_name) ILIKE $2
          ORDER BY lower(last_name),lower(first_name),id LIMIT 50`, [departmentId, pattern],
      )).rows;
    }
    if (request.query.type === "group") {
      return (await pool!.query<{ id: string; title: string }>(
        `SELECT id,name AS title FROM church_groups WHERE department_id=$1 AND status='active' AND name ILIKE $2
          AND smart_church_group_visible(id,department_id,$3)
          ORDER BY lower(name),id LIMIT 50`, [departmentId, pattern, request.authenticatedUser!.id],
      )).rows;
    }
    const songsInstalled = await pool!.query<{ installed: boolean }>("SELECT to_regclass('public.worship_songs') IS NOT NULL AS installed");
    if (!songsInstalled.rows[0]?.installed) return [];
    return (await pool!.query<{ id: string; title: string; detail: string }>(
      `SELECT song.id,song.title,song.authors AS detail FROM worship_songs song
        WHERE song.active AND song.title ILIKE $2 AND ${worshipSongCategoryAccessSql("song", "$1", "$3", "view")}
        ORDER BY lower(song.title),song.id LIMIT 50`, [departmentId, pattern, request.authenticatedUser!.id],
    )).rows.map((song) => ({ ...song, detail: song.detail || "" }));
  });

  app.get<{ Querystring: { search?: string; categoryId?: string; status?: string } }>("/api/modules/wiki/categories", async (request, reply) => {
    const departmentId = await site(request, reply);
    if (!departmentId) return reply;
    const archived = request.query.status === "archived";
    const result = await pool!.query<WikiCategoryRow>(`SELECT id,name,parent_id,position,archived_at,created_at,updated_at FROM wiki_categories WHERE department_id=$1 AND ${archived ? "archived_at IS NOT NULL" : "archived_at IS NULL"} ORDER BY position,lower(name),created_at`, [departmentId]);
    return result.rows.map(categoryDto);
  });

  app.post<{ Body: { name: string; parentId?: string | null } }>("/api/modules/wiki/categories", { schema: { body: { type: "object", additionalProperties: false, required: ["name"], properties: { name: { type: "string", minLength: 1, maxLength: 120 }, parentId: { anyOf: [{ type: "string", format: "uuid" }, { type: "null" }] } } } } }, async (request, reply) => {
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await site(request, reply, true);
    if (!departmentId) return reply;
    const name = request.body.name.trim();
    if (!name) return reply.code(400).send({ error: "Category name is required." });
    const parentId = request.body.parentId ?? null;
    if (parentId) {
      const parent = await pool!.query("SELECT id FROM wiki_categories WHERE id=$1 AND department_id=$2 AND archived_at IS NULL", [parentId, departmentId]);
      if (!parent.rowCount) return reply.code(404).send({ error: "Parent category not found." });
    }
    const result = await pool!.query<WikiCategoryRow>("INSERT INTO wiki_categories(id,department_id,name,parent_id,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$5) RETURNING id,name,parent_id,position,archived_at,created_at,updated_at", [randomUUID(), departmentId, name, parentId, request.authenticatedUser!.id]);
    changed(departmentId, { action: "category-created", categoryId: result.rows[0].id });
    return reply.code(201).send(categoryDto(result.rows[0]));
  });

  app.put<{ Params: { id: string }; Body: { position: number } }>("/api/modules/wiki/categories/:id/position", {
    schema: {
      params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
      body: { type: "object", additionalProperties: false, required: ["position"], properties: { position: { type: "integer", minimum: -100000, maximum: 100000 } } },
    },
  }, async (request, reply) => {
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await site(request, reply, true);
    if (!departmentId) return reply;
    const result = await pool!.query<WikiCategoryRow>(
      `UPDATE wiki_categories SET position=$3,updated_by=$4,updated_at=now()
       WHERE id=$1 AND department_id=$2 AND archived_at IS NULL
       RETURNING id,name,parent_id,position,archived_at,created_at,updated_at`,
      [request.params.id, departmentId, request.body.position, request.authenticatedUser!.id],
    );
    if (!result.rowCount) return reply.code(404).send({ error: "Category not found." });
    changed(departmentId, { action: "category-updated", categoryId: request.params.id });
    return categoryDto(result.rows[0]);
  });

  app.put<{ Params: { id: string }; Body: { name: string; parentId?: string | null; position?: number } }>("/api/modules/wiki/categories/:id", async (request, reply) => {
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await site(request, reply, true);
    if (!departmentId) return reply;
    const name = request.body.name.trim();
    if (!name) return reply.code(400).send({ error: "Category name is required." });
    const parentId = request.body.parentId ?? null;
    if (parentId === request.params.id) return reply.code(400).send({ error: "A category cannot be its own parent." });
    if (parentId) {
      const parent = await pool!.query("SELECT id FROM wiki_categories WHERE id=$1 AND department_id=$2 AND archived_at IS NULL", [parentId, departmentId]);
      if (!parent.rowCount) return reply.code(404).send({ error: "Parent category not found." });
      const cycle = await pool!.query("WITH RECURSIVE descendants(id) AS (SELECT id FROM wiki_categories WHERE parent_id=$1 AND department_id=$2 UNION ALL SELECT child.id FROM wiki_categories child JOIN descendants parent ON child.parent_id=parent.id WHERE child.department_id=$2) SELECT 1 FROM descendants WHERE id=$3 LIMIT 1", [request.params.id, departmentId, parentId]);
      if (cycle.rowCount) return reply.code(400).send({ error: "A category cannot be moved under one of its descendants." });
    }
    const result = await pool!.query<WikiCategoryRow>("UPDATE wiki_categories SET name=$3,parent_id=$4,position=COALESCE($5,position),updated_by=$6,updated_at=now() WHERE id=$1 AND department_id=$2 AND archived_at IS NULL RETURNING id,name,parent_id,position,archived_at,created_at,updated_at", [request.params.id, departmentId, name, parentId, request.body.position ?? null, request.authenticatedUser!.id]);
    if (!result.rowCount) return reply.code(404).send({ error: "Category not found." });
    changed(departmentId, { action: "category-updated", categoryId: request.params.id });
    return categoryDto(result.rows[0]);
  });

  app.delete<{ Params: { id: string } }>("/api/modules/wiki/categories/:id", async (request, reply) => {
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await site(request, reply, true);
    if (!departmentId) return reply;
    const children = await pool!.query("SELECT 1 FROM wiki_categories WHERE parent_id=$1 AND department_id=$2 AND archived_at IS NULL UNION ALL SELECT 1 FROM wiki_pages WHERE category_id=$1 AND department_id=$2 AND status='active' LIMIT 1", [request.params.id, departmentId]);
    if (children.rowCount) return reply.code(409).send({ error: "Move or archive pages and child categories before archiving this category." });
    const result = await pool!.query("UPDATE wiki_categories SET archived_at=now(),updated_by=$3,updated_at=now() WHERE id=$1 AND department_id=$2 AND archived_at IS NULL RETURNING id", [request.params.id, departmentId, request.authenticatedUser!.id]);
    if (!result.rowCount) return reply.code(404).send({ error: "Category not found." });
    changed(departmentId, { action: "category-archived", categoryId: request.params.id });
    return { archived: true };
  });

  app.post<{ Params: { id: string } }>("/api/modules/wiki/categories/:id/restore", async (request, reply) => {
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await site(request, reply, true);
    if (!departmentId) return reply;
    const result = await pool!.query("UPDATE wiki_categories SET archived_at=NULL,updated_by=$3,updated_at=now() WHERE id=$1 AND department_id=$2 AND archived_at IS NOT NULL RETURNING id", [request.params.id, departmentId, request.authenticatedUser!.id]);
    if (!result.rowCount) return reply.code(404).send({ error: "Archived category not found." });
    changed(departmentId, { action: "category-restored", categoryId: request.params.id });
    return { restored: true };
  });

  app.get<{ Querystring: { search?: string; categoryId?: string; categoryIds?: string; status?: string; hideRedirects?: string; view?: string } }>("/api/modules/wiki/pages", async (request, reply) => {
    const departmentId = await site(request, reply);
    if (!departmentId) return reply;
    const status = isWikiManager(request) && request.query.status === "archived" ? "archived" : "active";
    const { categoryId, categoryIds } = request.query;
    const categoryText = categoryIds ?? categoryId;
    const selectedCategories = typeof categoryText === "string" ? categoryText.split(",") : [];
    const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
    const maxCategories = categoryIds === undefined ? 1 : 50;
    if ((categoryIds !== undefined && categoryId !== undefined) ||
      (categoryText !== undefined && (!selectedCategories.length || selectedCategories.length > maxCategories || selectedCategories.some((id) => !uuid.test(id))))) {
      return reply.code(400).send({ error: "Choose up to 50 valid Wiki categories." });
    }
    const categoryFilter = selectedCategories.length ? [...new Set(selectedCategories.map((id) => id.toLowerCase()))] : null;
    const search = (request.query.search ?? "").trim().slice(0, 120);
    const wikiManager = isWikiManager(request);
    const userId = request.authenticatedUser!.id;
    const filterSongMatches = Boolean(search) && wikiManager && request.activeDepartmentRole !== "site_admin"
      && await worshipSongCategoryAccessEnabled(pool!, departmentId);
    const home = request.query.view === "home" && status === "active" && !search;
    const pageLimit = home ? 6 : 300;
    const pages: WikiPageRow[] = [];
    for (let offset = 0; pages.length < pageLimit; offset += pageLimit) {
      const { rows } = await pool!.query<WikiPageRow>(
        `SELECT page.id,page.category_id,page.title,${filterSongMatches ? "page.content_html" : "''::text"} AS content_html,
                page.status,page.redirect_page_id,page.is_homepage,page.audience,${visibleAudienceGroup("page", 6)},page.created_at,page.updated_at,
                page.updated_by,COALESCE(page.updated_actor_name,editor.display_name) AS editor_name
           FROM wiki_pages page LEFT JOIN app_users editor ON editor.id=page.updated_by
          WHERE page.department_id=$1 AND page.status=$2 AND (NOT $7::boolean OR page.redirect_page_id IS NULL)
            AND ($3::uuid[] IS NULL OR page.category_id=ANY($3::uuid[]))
            AND ($4='' OR page.title ILIKE '%'||$4||'%' OR ($5::boolean AND regexp_replace(page.content_html,'<[^>]*>',' ','g') ILIKE '%'||$4||'%'))
            AND ${pageReadCondition("page", 5, 6)}
          ORDER BY page.is_homepage DESC,page.updated_at DESC,lower(page.title),page.id LIMIT $8 OFFSET $9`,
        [departmentId, status, categoryFilter, search, wikiManager, userId, request.query.hideRedirects === "true", pageLimit, offset],
      );
      if (home) return reply.header("Cache-Control", "private, no-store").send(rows.map(row => ({
        id: row.id, title: row.title, isHomepage: row.is_homepage, updatedAt: new Date(row.updated_at).toISOString(),
      })));
      if (!filterSongMatches) return rows.map(pageDto);
      const candidates = rows.map(row => ({ row, references: wikiSongReferences(row.content_html) }));
      const referenced = candidates.filter(({ references }) => references.length);
      if (referenced.length) {
        const allowed = await readableWikiSongIds(pool!, departmentId, userId, referenced.flatMap(({ references }) => references.map(({ id }) => id)));
        const { rows: matches } = await pool!.query<{ id: string }>(
          `SELECT id FROM unnest($1::uuid[],$2::text[],$3::text[]) AS page(id,title,content_html)
            WHERE title ILIKE '%'||$4||'%' OR regexp_replace(content_html,'<[^>]*>',' ','g') ILIKE '%'||$4||'%'`,
          [referenced.map(({ row }) => row.id), referenced.map(({ row }) => row.title),
            referenced.map(({ row, references }) => redactWikiSongReferences(row.content_html, references, allowed).replaceAll("<span>Restricted song</span>", "")), search],
        );
        const matching = new Set(matches.map(({ id }) => id));
        pages.push(...candidates.filter(({ row, references }) => !references.length || matching.has(row.id)).map(({ row }) => row));
      } else {
        pages.push(...rows);
      }
      if (rows.length < pageLimit) break;
    }
    return pages.slice(0, pageLimit).map(row => pageDto({ ...row, content_html: "" }));
  });

  app.get<{ Params: { id: string } }>("/api/modules/wiki/pages/:id", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const departmentId = await site(request, reply);
    if (!departmentId) return reply;
    const pageResult = await pool!.query<WikiPageRow>(`SELECT page.id,page.category_id,page.title,page.content_html,page.status,page.redirect_page_id,page.is_homepage,page.audience,${visibleAudienceGroup("page", 4)},page.created_at,page.updated_at,page.updated_by,page.xmin::text AS edit_revision,COALESCE(page.updated_actor_name,editor.display_name) AS editor_name FROM wiki_pages page LEFT JOIN app_users editor ON editor.id=page.updated_by WHERE page.department_id=$1 AND page.id=$2 AND (${pageReadCondition("page", 3, 4)} OR page.status='archived' AND $3::boolean)`, [departmentId, request.params.id, isWikiManager(request), request.authenticatedUser!.id]);
    if (!pageResult.rowCount) return reply.code(404).send({ error: "Wiki page not found." });
    pageResult.rows[0].content_html = await readableWikiContent(pageResult.rows[0].content_html, request, departmentId, request.params.id, pageResult.rows[0].edit_revision);
    const [links, files] = await Promise.all([
      pool!.query("SELECT id,title,url,created_at,managers_only FROM wiki_page_links WHERE department_id=$1 AND page_id=$2 AND (NOT managers_only OR $3::boolean) ORDER BY created_at,id",
        [departmentId, request.params.id, isWikiManager(request)]),
      pool!.query(`SELECT stored.id,COALESCE(link.display_title,stored.title) AS title,
        link.display_title AS "displayTitle",stored.file_name AS "fileName",stored.content_type AS "contentType",
        stored.file_size AS "fileSize",stored.created_at AS "createdAt",link.created_at AS "attachedAt",
        COALESCE(link.uploader_actor_name,actor.display_name) AS "attachedByName",link.managers_only AS "managersOnly"
        FROM wiki_page_files link JOIN stored_files stored ON stored.id=link.file_id AND stored.department_id=link.department_id
        LEFT JOIN app_users actor ON actor.id=link.added_by
        WHERE link.department_id=$1 AND link.page_id=$2 AND stored.deleted_at IS NULL AND (NOT link.managers_only OR $3::boolean)
        ORDER BY link.created_at DESC,stored.id`, [departmentId, request.params.id, isWikiManager(request)]),
    ]);
    const visibleLinks = await Promise.all(links.rows.map(async (link) => await canFollowWikiLink(String(link.url), request, departmentId) ? link : null));
    const redirectPageId = pageResult.rows[0].redirect_page_id;
    if (redirectPageId) {
      const target = await pool!.query("SELECT 1 FROM wiki_pages WHERE id=$1 AND department_id=$2 AND status='active'", [redirectPageId, departmentId]);
      if (!target.rowCount || !await canReadPage(request, departmentId, redirectPageId)) pageResult.rows[0].redirect_page_id = null;
    }
    return { ...pageDto(pageResult.rows[0]), ...(isWikiManager(request) ? { editRevision: pageResult.rows[0].edit_revision } : {}), links: visibleLinks.filter((link) => link !== null), files: files.rows };
  });

  app.post<{ Body: { categoryId: string; title: string; contentHtml?: string; audience?: WikiAudience; audienceGroupId?: string | null } }>("/api/modules/wiki/pages", { schema: { body: { type: "object", additionalProperties: false, required: ["categoryId", "title"], properties: { categoryId: { type: "string", format: "uuid" }, title: { type: "string", minLength: 1, maxLength: 180 }, contentHtml: { type: "string", maxLength: 500000 }, audience: { type: "string", enum: ["location","group","managers"] }, audienceGroupId: { type: ["string", "null"], format: "uuid" } } } } }, async (request, reply) => {
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await site(request, reply, true);
    if (!departmentId) return reply;
    const title = request.body.title.trim();
    if (!title) return reply.code(400).send({ error: "Page title is required." });
    const category = await pool!.query("SELECT id FROM wiki_categories WHERE id=$1 AND department_id=$2 AND archived_at IS NULL", [request.body.categoryId, departmentId]);
    if (!category.rowCount) return reply.code(404).send({ error: "Choose an active Wiki category." });
    const audience = request.body.audience ?? "location";
    const audienceGroupId = request.body.audienceGroupId ?? null;
    if (audience === "group" && !audienceGroupId) return reply.code(400).send({ error: "Choose a group for group-only visibility." });
    if (audience !== "group" && audienceGroupId) return reply.code(400).send({ error: "A group can only be selected for group-only visibility." });
    const actorId = request.authenticatedUser!.id;
    const id = randomUUID();
    const content = safeHtml(request.body.contentHtml ?? "");
    const client = await pool!.connect();
    try {
      await client.query("BEGIN");
      if (audienceGroupId && !await canAssignAudienceGroup(client, departmentId, audienceGroupId.toLowerCase(), actorId)) {
        await client.query("ROLLBACK");
        return reply.code(400).send({ error: "Choose a group in this location." });
      }
      const result = await client.query<WikiPageRow>("INSERT INTO wiki_pages(id,department_id,category_id,title,content_html,audience,audience_group_id,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8) RETURNING id,category_id,title,content_html,status,redirect_page_id,is_homepage,audience,audience_group_id,created_at,updated_at,updated_by", [id, departmentId, request.body.categoryId, title, content, audience, audienceGroupId, request.authenticatedUser!.id]);
      await client.query("INSERT INTO wiki_page_versions(id,department_id,page_id,title,content_html,editor_user_id) VALUES($1,$2,$3,$4,$5,$6)", [randomUUID(), departmentId, id, title, content, request.authenticatedUser!.id]);
      await client.query("COMMIT");
      changed(departmentId, { action: "page-created", pageId: id });
      const page = result.rows[0];
      page.content_html = await hideUnreadableWikiSongLinks(page.content_html, request, departmentId, undefined, client);
      return reply.code(201).send(await authorizedWikiPageDto(client, page, departmentId, actorId));
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  });

  app.post<{ Params: { id: string }; Body: { contentHtml: string } }>("/api/modules/wiki/pages/:id/draft-preview", { schema: {
    params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
    body: { type: "object", additionalProperties: false, required: ["contentHtml"], properties: {
      contentHtml: { type: "string", maxLength: 500000 },
    } },
  } }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await site(request, reply, true);
    if (!departmentId) return reply;
    const existing = await pool!.query("SELECT id FROM wiki_pages WHERE id=$1 AND department_id=$2 AND status='active'", [request.params.id, departmentId]);
    if (!existing.rowCount) return reply.code(404).send({ error: "Wiki page not found." });
    const content = await hideUnreadableWikiEntityLinks(safeHtml(request.body.contentHtml, request.params.id), request, departmentId);
    return { contentHtml: await hideUnreadableWikiSongLinks(content, request, departmentId) };
  });

  app.put<{ Params: { id: string }; Body: { categoryId: string; title: string; contentHtml: string; redirectPageId?: string | null; audience: WikiAudience; audienceGroupId?: string | null; keepAudienceGroup?: boolean; expectedRevision?: string } }>("/api/modules/wiki/pages/:id", { schema: { body: { type: "object", additionalProperties: false, required: ["categoryId", "title", "contentHtml", "audience"], properties: { expectedRevision: { type: "string", pattern: "^[0-9]{1,10}$" }, keepAudienceGroup: { type: "boolean" }, categoryId: { type: "string", format: "uuid" }, title: { type: "string", minLength: 1, maxLength: 180 }, contentHtml: { type: "string", maxLength: 500000 }, redirectPageId: { anyOf: [{ type: "string", format: "uuid" }, { type: "null" }] }, audience: { type: "string", enum: ["location","group","managers"] }, audienceGroupId: { type: ["string", "null"], format: "uuid" } } } } }, async (request, reply) => {
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await site(request, reply, true);
    if (!departmentId) return reply;
    const title = request.body.title.trim();
    if (!title) return reply.code(400).send({ error: "Page title is required." });
    const category = await pool!.query("SELECT id FROM wiki_categories WHERE id=$1 AND department_id=$2 AND archived_at IS NULL", [request.body.categoryId, departmentId]);
    if (!category.rowCount) return reply.code(404).send({ error: "Choose an active Wiki category." });
    const redirectPageId = request.body.redirectPageId ?? null;
    if (redirectPageId === request.params.id) return reply.code(400).send({ error: "A page cannot redirect to itself." });
    const audience = request.body.audience;
    const audienceGroupId = request.body.audienceGroupId ?? null;
    const keepAudienceGroup = request.body.keepAudienceGroup === true;
    if (keepAudienceGroup && (audience !== "group" || audienceGroupId)) {
      return reply.code(400).send({ error: "Choose an existing group audience to keep." });
    }
    if (audience === "group" && !audienceGroupId && !keepAudienceGroup) return reply.code(400).send({ error: "Choose a group for group-only visibility." });
    if (audience !== "group" && audienceGroupId) return reply.code(400).send({ error: "A group can only be selected for group-only visibility." });
    const draft = safeHtml(request.body.contentHtml, request.params.id);
    const inlineImages = inlineWikiImageRefs(draft, request.params.id);
    if (inlineImages.length) {
      const linked = await pool!.query<{ file_id: string }>(
        `SELECT attachment.file_id FROM wiki_page_files attachment
         JOIN stored_files stored ON stored.id=attachment.file_id AND stored.department_id=attachment.department_id
         WHERE attachment.department_id=$1 AND attachment.page_id=$2 AND attachment.file_id=ANY($3::uuid[])
           AND stored.deleted_at IS NULL AND stored.content_type=ANY($4::text[]) AND stored.file_size BETWEEN 1 AND 2000000`,
        [departmentId, request.params.id, inlineImages.map((image) => image.fileId), inlineImageContentTypes],
      );
      if (linked.rowCount !== inlineImages.length) return reply.code(400).send({ error: "Inline images must be JPEG, PNG, or WebP attachments on this page and no larger than 2 MB." });
    }
    const client = await pool!.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`wiki-redirect:${departmentId}`]);
      const current = await client.query<WikiPageRow>("SELECT id,category_id,title,content_html,status,redirect_page_id,is_homepage,audience,audience_group_id,created_at,updated_at,updated_by,xmin::text AS edit_revision FROM wiki_pages WHERE id=$1 AND department_id=$2 FOR UPDATE", [request.params.id, departmentId]);
      if (!current.rowCount) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "Wiki page not found." }); }
      const before = current.rows[0];
      if (request.body.expectedRevision !== undefined && (before.status !== "active" || before.edit_revision !== request.body.expectedRevision)) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "The published page changed while you were editing. Close the editor to review your draft alongside the current page." });
      }
      const groupId = keepAudienceGroup ? before.audience_group_id ?? null : audienceGroupId?.toLowerCase() ?? null;
      if ((keepAudienceGroup && (before.audience !== "group" || !groupId))
        || (groupId && !keepAudienceGroup && !await canAssignAudienceGroup(client, departmentId, groupId, request.authenticatedUser!.id, before.audience_group_id === groupId))) {
        await client.query("ROLLBACK");
        return reply.code(400).send({ error: "Choose a group in this location." });
      }
      if (redirectPageId) {
        const target = await client.query("SELECT id FROM wiki_pages WHERE id=$1 AND department_id=$2 AND status='active'", [redirectPageId, departmentId]);
        if (!target.rowCount) { await client.query("ROLLBACK"); return reply.code(400).send({ error: "Choose an active Wiki page in this location." }); }
        const cycle = await client.query(`WITH RECURSIVE chain(id) AS (
          SELECT $1::uuid
          UNION
          SELECT page.redirect_page_id FROM wiki_pages page JOIN chain ON page.id=chain.id
           WHERE page.department_id=$2 AND page.redirect_page_id IS NOT NULL
        ) SELECT 1 FROM chain WHERE id=$3 LIMIT 1`, [redirectPageId, departmentId, request.params.id]);
        if (cycle.rowCount) { await client.query("ROLLBACK"); return reply.code(400).send({ error: "This redirect would create a loop." }); }
      }
      const content = restoreWikiSongReferencePlaceholders(draft, before.content_html, before.id, before.edit_revision);
      if (before.title !== title || before.content_html !== content || before.category_id !== request.body.categoryId || before.redirect_page_id !== redirectPageId || before.audience !== audience || (before.audience_group_id ?? null) !== groupId) {
        await client.query("INSERT INTO wiki_page_versions(id,department_id,page_id,title,content_html,editor_user_id) VALUES($1,$2,$3,$4,$5,$6)", [randomUUID(), departmentId, before.id, before.title, before.content_html, request.authenticatedUser!.id]);
      }
      const result = await client.query<WikiPageRow>("UPDATE wiki_pages SET category_id=$3,title=$4,content_html=$5,redirect_page_id=$6,audience=$7,audience_group_id=$8,updated_by=$9,updated_at=now() WHERE id=$1 AND department_id=$2 RETURNING id,category_id,title,content_html,status,redirect_page_id,is_homepage,audience,audience_group_id,created_at,updated_at,updated_by,xmin::text AS edit_revision", [request.params.id, departmentId, request.body.categoryId, title, content, redirectPageId, audience, groupId, request.authenticatedUser!.id]);
      const audienceChange = before.audience !== audience || (before.audience_group_id ?? null) !== groupId
        ? { from: { audience: before.audience, groupId: before.audience_group_id }, to: { audience, groupId } }
        : null;
      const categoryNames = before.category_id !== request.body.categoryId
        ? await client.query<{ id: string; name: string }>("SELECT id,name FROM wiki_categories WHERE department_id=$1 AND id=ANY($2::uuid[])", [departmentId, [before.category_id, request.body.categoryId]])
        : null;
      const categoryChange = categoryNames ? {
        from: { id: before.category_id, name: categoryNames.rows.find(({ id }) => id === before.category_id)?.name ?? "Previous category" },
        to: { id: request.body.categoryId, name: categoryNames.rows.find(({ id }) => id === request.body.categoryId)?.name ?? "New category" },
      } : null;
      const previousRedirect = before.redirect_page_id ?? null;
      const redirectChange = previousRedirect !== redirectPageId ? { from: previousRedirect, to: redirectPageId } : null;
      await client.query(
        "INSERT INTO wiki_page_versions(id,department_id,page_id,title,content_html,editor_user_id,audience_change,category_change,redirect_change) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9::jsonb)",
        [randomUUID(), departmentId, request.params.id, title, content, request.authenticatedUser!.id, audienceChange, categoryChange, redirectChange],
      );
      await client.query("COMMIT");
      changed(departmentId, { action: "page-updated", pageId: request.params.id });
      const page = result.rows[0];
      const editor = page.edit_revision ? { pageId: page.id, revision: page.edit_revision } : undefined;
      page.content_html = await hideUnreadableWikiSongLinks(page.content_html, request, departmentId, editor, client);
      return { ...await authorizedWikiPageDto(client, page, departmentId, request.authenticatedUser!.id), editRevision: page.edit_revision };
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  });

  app.post<{ Body: { pageIds: string[]; audience: WikiAudience; audienceGroupId?: string | null } }>("/api/modules/wiki/pages/bulk-audience", {
    schema: { body: { type: "object", additionalProperties: false, required: ["pageIds", "audience"], properties: {
      pageIds: { type: "array", minItems: 1, maxItems: 100, uniqueItems: true, items: { type: "string", format: "uuid" } },
      audience: { type: "string", enum: ["location", "group", "managers"] },
      audienceGroupId: { type: ["string", "null"], format: "uuid" },
    } } },
  }, async (request, reply) => {
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await site(request, reply, true);
    if (!departmentId) return reply;
    const { pageIds, audience } = request.body;
    const audienceGroupId = request.body.audienceGroupId ?? null;
    if ((audience === "group") !== Boolean(audienceGroupId)) return reply.code(400).send({ error: "Select an active group for group-only visibility." });
    const actorId = request.authenticatedUser!.id;
    const client = await pool!.connect();
    let changedIds: string[] = [];
    try {
      await client.query("BEGIN");
      if (audienceGroupId && !await canAssignAudienceGroup(client, departmentId, audienceGroupId.toLowerCase(), actorId)) {
        await client.query("ROLLBACK");
        return reply.code(400).send({ error: "Choose an active group in this location." });
      }
      const pages = await client.query<WikiPageRow>(
        "SELECT id,title,content_html,audience,audience_group_id FROM wiki_pages WHERE department_id=$1 AND id=ANY($2::uuid[]) AND status='active' ORDER BY id FOR UPDATE",
        [departmentId, pageIds],
      );
      if (pages.rowCount !== pageIds.length) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "One or more selected pages are no longer active in this location." });
      }
      const changes = pages.rows.filter((page) => page.audience !== audience || page.audience_group_id !== audienceGroupId);
      changedIds = changes.map((page) => page.id);
      for (const page of changes) {
        await client.query(
          "INSERT INTO wiki_page_versions(id,department_id,page_id,title,content_html,editor_user_id,audience_change) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)",
          [randomUUID(), departmentId, page.id, page.title, page.content_html, actorId, JSON.stringify({
            from: { audience: page.audience, groupId: page.audience_group_id },
            to: { audience, groupId: audienceGroupId },
          })],
        );
      }
      if (changedIds.length) {
        await client.query(
          "UPDATE wiki_pages SET audience=$3,audience_group_id=$4,updated_by=$5,updated_at=now() WHERE department_id=$1 AND id=ANY($2::uuid[])",
          [departmentId, changedIds, audience, audienceGroupId, actorId],
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
    if (changedIds.length) changed(departmentId, { action: "pages-audience-updated" });
    return { updated: changedIds.length };
  });

  app.post<{ Body: { pageIds: string[]; categoryId: string } }>("/api/modules/wiki/pages/bulk-category", {
    schema: { body: { type: "object", additionalProperties: false, required: ["pageIds", "categoryId"], properties: {
      pageIds: { type: "array", minItems: 1, maxItems: 100, uniqueItems: true, items: { type: "string", format: "uuid" } },
      categoryId: { type: "string", format: "uuid" },
    } } },
  }, async (request, reply) => {
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await site(request, reply, true);
    if (!departmentId) return reply;
    const { pageIds, categoryId } = request.body;
    const actorId = request.authenticatedUser!.id;
    const client = await pool!.connect();
    let updated = 0;
    try {
      await client.query("BEGIN");
      const target = await client.query<{ name: string }>(
        "SELECT name FROM wiki_categories WHERE department_id=$1 AND id=$2 AND archived_at IS NULL FOR SHARE",
        [departmentId, categoryId],
      );
      if (!target.rowCount) {
        await client.query("ROLLBACK");
        return reply.code(400).send({ error: "Choose an active category in this location." });
      }
      const pages = await client.query<WikiPageRow & { category_name: string }>(
        `SELECT page.id,page.title,page.content_html,page.category_id,category.name AS category_name
         FROM wiki_pages page JOIN wiki_categories category ON category.id=page.category_id AND category.department_id=page.department_id
         WHERE page.department_id=$1 AND page.id=ANY($2::uuid[]) AND page.status='active' ORDER BY page.id FOR UPDATE OF page`,
        [departmentId, pageIds],
      );
      if (pages.rowCount !== pageIds.length) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "One or more selected pages are no longer active in this location." });
      }
      const changes = pages.rows.filter((page) => page.category_id !== categoryId);
      for (const page of changes) {
        await client.query(
          "INSERT INTO wiki_page_versions(id,department_id,page_id,title,content_html,editor_user_id,category_change) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)",
          [randomUUID(), departmentId, page.id, page.title, page.content_html, actorId, JSON.stringify({
            from: { id: page.category_id, name: page.category_name },
            to: { id: categoryId, name: target.rows[0].name },
          })],
        );
      }
      if (changes.length) {
        await client.query(
          "UPDATE wiki_pages SET category_id=$3,updated_by=$4,updated_at=now() WHERE department_id=$1 AND id=ANY($2::uuid[])",
          [departmentId, changes.map((page) => page.id), categoryId, actorId],
        );
      }
      await client.query("COMMIT");
      updated = changes.length;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
    if (updated) changed(departmentId, { action: "pages-category-updated" });
    return { updated };
  });

  app.get<{ Params: { id: string } }>("/api/modules/wiki/pages/:id/versions", async (request, reply) => {
    const departmentId = await site(request, reply, true);
    if (!departmentId) return reply;
    if (!await canReadPage(request, departmentId, request.params.id)) return reply.code(404).send({ error: "Wiki page not found." });
    reply.header("Cache-Control", "private, no-store");
    const result = await pool!.query("SELECT version.id,version.title,version.content_html AS \"contentHtml\",version.created_at AS \"createdAt\",version.editor_user_id AS \"editorId\",version.editor_actor_id AS \"editorActorId\",COALESCE(version.editor_actor_name,editor.display_name) AS \"editorName\",version.audience_change AS \"audienceChange\",version.category_change AS \"categoryChange\",version.redirect_change AS \"redirectChange\" FROM wiki_page_versions version LEFT JOIN app_users editor ON editor.id=version.editor_user_id WHERE version.department_id=$1 AND version.page_id=$2 ORDER BY version.created_at DESC,version.id DESC LIMIT 200", [departmentId, request.params.id]);
    type VersionAudience = { audience: WikiAudience; groupId: string | null };
    const groups = result.rows.flatMap(version => {
      const change = version.audienceChange as { from?: VersionAudience; to?: VersionAudience } | null;
      return [change?.from?.groupId, change?.to?.groupId].filter((id): id is string => typeof id === "string" && wikiEntityUuid.test(id));
    });
    const allowed = await visibleWikiGroupIds(pool!, departmentId, request.authenticatedUser!.id, [...new Set(groups)]);
    const redactAudience = (snapshot: VersionAudience | undefined) =>
      snapshot && { ...snapshot, groupId: snapshot.groupId && allowed.has(snapshot.groupId) ? snapshot.groupId : null };
    return Promise.all(result.rows.map(async (version) => {
      const content = await hideUnreadableWikiEntityLinks(safeHtml(version.contentHtml, request.params.id), request, departmentId);
      const change = version.audienceChange as { from?: VersionAudience; to?: VersionAudience } | null;
      const audienceChange = change && { from: redactAudience(change.from), to: redactAudience(change.to) };
      return { ...version, audienceChange, contentHtml: await hideUnreadableWikiSongLinks(content, request, departmentId) };
    }));
  });

  app.get<{ Params: { id: string }; Querystring: { leftVersionId?: string; rightVersionId?: string } }>("/api/modules/wiki/pages/:id/versions/compare", { schema: {
    params: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
    querystring: { type: "object", additionalProperties: false, required: ["leftVersionId", "rightVersionId"], properties: { leftVersionId: { type: "string", format: "uuid" }, rightVersionId: { type: "string", format: "uuid" } } },
  } }, async (request, reply) => {
    const departmentId = await site(request, reply, true);
    if (!departmentId) return reply;
    const leftVersionId = request.query.leftVersionId;
    const rightVersionId = request.query.rightVersionId;
    if (!leftVersionId || !rightVersionId || leftVersionId === rightVersionId) return reply.code(400).send({ error: "Choose two different revisions to compare." });
    const page = await pool!.query<{ id: string }>(
      `SELECT page.id FROM wiki_pages page WHERE page.id=$1 AND page.department_id=$2 AND ${pageReadCondition("page", 3, 4)}`,
      [request.params.id, departmentId, isWikiManager(request), request.authenticatedUser!.id],
    );
    if (!page.rowCount) return reply.code(404).send({ error: "Wiki page not found." });
    const revisions = await pool!.query<{ id: string; title: string; contentHtml: string; createdAt: Date | string; editorId: string | null; editorActorId: string | null; editorName: string | null }>(
      `SELECT version.id,version.title,version.content_html AS "contentHtml",version.created_at AS "createdAt",version.editor_user_id AS "editorId",version.editor_actor_id AS "editorActorId",COALESCE(version.editor_actor_name,editor.display_name) AS "editorName"
         FROM wiki_page_versions version LEFT JOIN app_users editor ON editor.id=version.editor_user_id
        WHERE version.department_id=$1 AND version.page_id=$2 AND version.id=ANY($3::uuid[])`,
      [departmentId, request.params.id, [leftVersionId, rightVersionId]],
    );
    if (revisions.rowCount !== 2) return reply.code(404).send({ error: "One or both revisions could not be found for this page." });
    const byId = new Map(revisions.rows.map((revision) => [revision.id, revision]));
    const safeRevision = async (id: string) => {
      const revision = byId.get(id)!;
      const sanitized = safeHtml(revision.contentHtml, request.params.id);
      const content = await hideUnreadableWikiEntityLinks(sanitized, request, departmentId);
      return { ...revision, contentHtml: await hideUnreadableWikiSongLinks(content, request, departmentId) };
    };
    return { left: await safeRevision(leftVersionId), right: await safeRevision(rightVersionId) };
  });

  app.post<{ Params: { id: string; versionId: string }; Body?: { expectedRevision?: string } }>(
    "/api/modules/wiki/pages/:id/versions/:versionId/restore", async (request, reply) => {
      if (!validateMutation(request, reply)) return reply;
      const departmentId = await site(request, reply, true);
      if (!departmentId) return reply;
      const { id: pageId, versionId } = request.params;
      const expectedRevision = request.body?.expectedRevision;
      if (expectedRevision !== undefined && (typeof expectedRevision !== "string" || !/^\d{1,10}$/.test(expectedRevision))) {
        return reply.code(400).send({ error: "The Wiki revision identifier is invalid." });
      }
      const client = await pool!.connect();
      try {
        await client.query("BEGIN");
        if (!await context.lockDepartmentForWrite(client, departmentId)) {
          await client.query("ROLLBACK");
          return reply.code(423).send({ error: "This location is read-only." });
        }
        const { rows: [current] } = await client.query<WikiPageRow>(
          `SELECT id,category_id,title,content_html,status,redirect_page_id,is_homepage,audience,audience_group_id,
                  created_at,updated_at,updated_by,xmin::text AS edit_revision
             FROM wiki_pages WHERE id=$1 AND department_id=$2 FOR UPDATE`, [pageId, departmentId],
        );
        if (!current) {
          await client.query("ROLLBACK");
          return reply.code(404).send({ error: "Wiki page not found." });
        }
        if (expectedRevision !== undefined && current.edit_revision !== expectedRevision) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "This Wiki page changed. Reopen the page before restoring a revision." });
        }
        const { rows: [version] } = await client.query<{ title: string; content_html: string }>(
          "SELECT title,content_html FROM wiki_page_versions WHERE id=$1 AND page_id=$2 AND department_id=$3",
          [versionId, pageId, departmentId],
        );
        if (!version) {
          await client.query("ROLLBACK");
          return reply.code(404).send({ error: "Wiki page version not found." });
        }
        if (current.title === version.title && current.content_html === version.content_html) {
          await client.query("COMMIT");
          const editor = current.edit_revision ? { pageId, revision: current.edit_revision } : undefined;
          current.content_html = await hideUnreadableWikiSongLinks(current.content_html, request, departmentId, editor, client);
          return { ...await authorizedWikiPageDto(client, current, departmentId, request.authenticatedUser!.id), editRevision: current.edit_revision };
        }

        const editorId = request.authenticatedUser!.id;
        await client.query(
          "INSERT INTO wiki_page_versions(id,department_id,page_id,title,content_html,editor_user_id) VALUES($1,$2,$3,$4,$5,$6)",
          [randomUUID(), departmentId, pageId, current.title, current.content_html, editorId],
        );
        const { rows: [restored] } = await client.query<WikiPageRow>(
          `UPDATE wiki_pages SET title=$3,content_html=$4,updated_by=$5,updated_at=now()
             WHERE id=$1 AND department_id=$2
         RETURNING id,category_id,title,content_html,status,redirect_page_id,is_homepage,audience,audience_group_id,
                   created_at,updated_at,updated_by,xmin::text AS edit_revision`,
          [pageId, departmentId, version.title, version.content_html, editorId],
        );
        await client.query(
          "INSERT INTO wiki_page_versions(id,department_id,page_id,title,content_html,editor_user_id) VALUES($1,$2,$3,$4,$5,$6)",
          [randomUUID(), departmentId, pageId, restored.title, restored.content_html, editorId],
        );
        await client.query("COMMIT");
        changed(departmentId, { action: "page-restored", pageId });
        const editor = restored.edit_revision ? { pageId, revision: restored.edit_revision } : undefined;
        restored.content_html = await hideUnreadableWikiSongLinks(restored.content_html, request, departmentId, editor, client);
        return { ...await authorizedWikiPageDto(client, restored, departmentId, request.authenticatedUser!.id), editRevision: restored.edit_revision };
      } catch (error) { await client.query("ROLLBACK"); throw error; }
      finally { client.release(); }
    },
  );

  app.post<{ Params: { id: string } }>("/api/modules/wiki/pages/:id/archive", async (request, reply) => {
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await site(request, reply, true);
    if (!departmentId) return reply;
    const result = await pool!.query("UPDATE wiki_pages SET status='archived',is_homepage=false,updated_by=$3,updated_at=now() WHERE id=$1 AND department_id=$2 AND status='active' RETURNING id", [request.params.id, departmentId, request.authenticatedUser!.id]);
    if (!result.rowCount) return reply.code(404).send({ error: "Active Wiki page not found." });
    changed(departmentId, { action: "page-archived", pageId: request.params.id });
    return { archived: true };
  });

  app.post<{ Params: { id: string } }>("/api/modules/wiki/pages/:id/restore", async (request, reply) => {
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await site(request, reply, true);
    if (!departmentId) return reply;
    const result = await pool!.query("UPDATE wiki_pages SET status='active',updated_by=$3,updated_at=now() WHERE id=$1 AND department_id=$2 AND status='archived' RETURNING id", [request.params.id, departmentId, request.authenticatedUser!.id]);
    if (!result.rowCount) return reply.code(404).send({ error: "Archived Wiki page not found." });
    changed(departmentId, { action: "page-restored", pageId: request.params.id });
    return { restored: true };
  });

  app.put<{ Params: { id: string }; Body: { isHomepage: boolean } }>("/api/modules/wiki/pages/:id/homepage", {
    schema: { body: { type: "object", additionalProperties: false, required: ["isHomepage"], properties: { isHomepage: { type: "boolean" } } } },
  }, async (request, reply) => {
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await site(request, reply, true);
    if (!departmentId) return reply;
    const { isHomepage } = request.body;
    const pageId = request.params.id;
    const client = await pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`wiki-homepage:${departmentId}`]);
      const { rows: [page] } = await client.query<{ is_homepage: boolean }>(
        "SELECT is_homepage FROM wiki_pages WHERE id=$1 AND department_id=$2 AND status='active' FOR UPDATE",
        [pageId, departmentId],
      );
      if (!page) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "Active Wiki page not found." });
      }
      if (page.is_homepage === isHomepage) {
        await client.query("COMMIT");
        return { isHomepage };
      }
      if (isHomepage) {
        await client.query("UPDATE wiki_pages SET is_homepage=false WHERE department_id=$1 AND is_homepage", [departmentId]);
      }
      await client.query(
        "UPDATE wiki_pages SET is_homepage=$3,updated_by=$4,updated_at=now() WHERE id=$1 AND department_id=$2",
        [pageId, departmentId, isHomepage, request.authenticatedUser!.id],
      );
      await client.query("COMMIT");
      changed(departmentId, { action: "homepage-changed", pageId });
      return { isHomepage };
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  });

  type WikiLinkInput = { title: string; url: string; managersOnly?: boolean };
  const wikiLinkSchema = { type: "object", additionalProperties: false, required: ["title", "url"], properties: {
    title: { type: "string", minLength: 1, maxLength: 160 }, url: { type: "string", minLength: 1, maxLength: 2000 },
    managersOnly: { type: "boolean" },
  } };
  function cleanWikiLink(input: WikiLinkInput) {
    const title = input.title.trim(), url = input.url.trim();
    return title && /^(https?:\/\/|\/|#)/i.test(url) && !/^\/\//.test(url) ? { title, url } : null;
  }
  const invalidLink = "Enter a link title and a safe HTTP(S) or local URL.";

  app.post<{ Params: { id: string }; Body: WikiLinkInput }>("/api/modules/wiki/pages/:id/links", { schema: { body: wikiLinkSchema } }, async (request, reply) => {
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await site(request, reply, true);
    if (!departmentId) return reply;
    const link = cleanWikiLink(request.body);
    if (!link) return reply.code(400).send({ error: invalidLink });
    if (wikiSongLinkId(link.url) && !await canFollowWikiLink(link.url, request, departmentId)) {
      return reply.code(404).send({ error: "Choose a visible song from this location." });
    }
    if (wikiGroupLinkId(link.url) && !await canFollowWikiLink(link.url, request, departmentId)) {
      return reply.code(404).send({ error: "Choose a group in this location." });
    }
    const page = await pool!.query("SELECT id FROM wiki_pages WHERE id=$1 AND department_id=$2 AND status='active'", [request.params.id, departmentId]);
    if (!page.rowCount) return reply.code(404).send({ error: "Active Wiki page not found." });
    const result = await pool!.query("INSERT INTO wiki_page_links(id,department_id,page_id,title,url,created_by,managers_only) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,title,url,created_at,managers_only",
      [randomUUID(), departmentId, request.params.id, link.title, link.url, request.authenticatedUser!.id, request.body.managersOnly ?? false]);
    changed(departmentId, { action: "link-added", pageId: request.params.id });
    return reply.code(201).send(result.rows[0]);
  });

  app.patch<{ Params: { id: string; linkId: string }; Body: WikiLinkInput }>("/api/modules/wiki/pages/:id/links/:linkId", {
    schema: { body: wikiLinkSchema, params: { type: "object", required: ["id", "linkId"], properties: {
      id: { type: "string", format: "uuid" }, linkId: { type: "string", format: "uuid" },
    } } },
  }, async (request, reply) => {
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await site(request, reply, true); if (!departmentId) return reply;
    const link = cleanWikiLink(request.body);
    if (!link) return reply.code(400).send({ error: invalidLink });
    if (wikiSongLinkId(link.url) && !await canFollowWikiLink(link.url, request, departmentId)) {
      return reply.code(404).send({ error: "Choose a visible song from this location." });
    }
    if (wikiGroupLinkId(link.url) && !await canFollowWikiLink(link.url, request, departmentId)) {
      return reply.code(404).send({ error: "Choose a group in this location." });
    }
    const client = await pool!.connect();
    let updated: { id: string; title: string; url: string; created_at: Date; managers_only: boolean } | undefined;
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "This location is read-only." });
      }
      const page = await client.query("SELECT 1 FROM wiki_pages WHERE department_id=$1 AND id=$2 AND status='active' FOR SHARE", [departmentId, request.params.id]);
      if (!page.rowCount) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "Active Wiki page not found." });
      }
      const result = await client.query<NonNullable<typeof updated>>(`UPDATE wiki_page_links SET title=$4,url=$5,managers_only=COALESCE($6::boolean,managers_only)
        WHERE department_id=$1 AND page_id=$2 AND id=$3 RETURNING id,title,url,created_at,managers_only`,
        [departmentId, request.params.id, request.params.linkId, link.title, link.url, request.body.managersOnly ?? null]);
      updated = result.rows[0];
      await client.query("COMMIT");
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
    if (!updated) return reply.code(404).send({ error: "Page link not found." });
    changed(departmentId, { action: "link-updated", pageId: request.params.id });
    return updated;
  });

  app.delete<{ Params: { id: string; linkId: string } }>("/api/modules/wiki/pages/:id/links/:linkId", async (request, reply) => {
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await site(request, reply, true);
    if (!departmentId) return reply;
    const result = await pool!.query("DELETE FROM wiki_page_links WHERE id=$1 AND page_id=$2 AND department_id=$3 RETURNING id", [request.params.linkId, request.params.id, departmentId]);
    if (!result.rowCount) return reply.code(404).send({ error: "Wiki page link not found." });
    changed(departmentId, { action: "link-removed", pageId: request.params.id });
    return { deleted: true };
  });

  app.register(async (uploadRoutes) => {
    uploadRoutes.addContentTypeParser("application/vnd.smart-church.resource", { parseAs: "buffer", bodyLimit: storedFileUploadLimit }, (_request, body, done) => done(null, body));
    uploadRoutes.post<{ Params: { id: string }; Body: Buffer; Querystring: { filename?: string; managersOnly?: boolean } }>("/api/modules/wiki/pages/:id/files/upload", {
      bodyLimit: storedFileUploadLimit,
      schema: {
        params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
        querystring: { type: "object", additionalProperties: false, properties: {
          filename: { type: "string", maxLength: 255 }, managersOnly: { type: "boolean" },
        } },
      },
    }, async (request, reply) => {
      if (!validateMutation(request, reply)) return reply;
      const departmentId = await site(request, reply, true);
      if (!departmentId) return reply;
      if (request.activeDepartmentRole !== "site_admin" && !(request.activeDepartmentModulePermissions?.["file-storage"] ?? []).includes("manage")) {
        return reply.code(403).send({ error: "File storage management access is required." });
      }
      if (!Buffer.isBuffer(request.body) || !request.body.length) return reply.code(400).send({ error: "Choose a file to upload." });
      if (request.body.length > storedFileUploadLimit) return reply.code(413).send({ error: "Files must be 25 MiB or smaller." });
      const { fileName, title, contentType } = storedFileUploadMetadata(request.query, request.headers["x-resource-content-type"]);
      const fileId = randomUUID();
      const client = await pool!.connect();
      try {
        await client.query("BEGIN");
        if (!await context.lockDepartmentForWrite(client, departmentId)) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "This location is read-only." });
        }
        const location = await client.query("SELECT 1 FROM departments WHERE id=$1 AND enabled_modules @> ARRAY['wiki','file-storage']::text[]",
          [departmentId]);
        if (!location.rowCount) {
          await client.query("ROLLBACK");
          return reply.code(404).send({ error: "Wiki and File Storage must be enabled for this location." });
        }
        const page = await client.query("SELECT 1 FROM wiki_pages WHERE id=$1 AND department_id=$2 AND status='active' FOR SHARE",
          [request.params.id, departmentId]);
        if (!page.rowCount) {
          await client.query("ROLLBACK");
          return reply.code(404).send({ error: "Active Wiki page not found." });
        }
        await client.query(`INSERT INTO stored_files(id,department_id,title,category,file_name,content_type,file_size,file_data)
          VALUES($1,$2,$3,'Wiki',$4,$5,$6,$7)`, [fileId, departmentId, title, fileName, contentType, request.body.length, request.body]);
        await client.query(`INSERT INTO wiki_page_files(department_id,page_id,file_id,added_by,managers_only)
          VALUES($1,$2,$3,$4,$5)`, [departmentId, request.params.id, fileId, request.authenticatedUser!.id, request.query.managersOnly ?? false]);
        await client.query("COMMIT");
      } catch (error) { await client.query("ROLLBACK"); throw error; }
      finally { client.release(); }
      changed(departmentId, { action: "file-attached", pageId: request.params.id });
      context.realtime.publish("module:file-storage:changed", departmentId, { action: "uploaded" });
      return reply.code(201).send({ fileId });
    });
  });

  app.get<{ Params: { id: string } }>("/api/modules/wiki/pages/:id/available-files", async (request, reply) => {
    const departmentId = await site(request, reply);
    if (!departmentId) return reply;
    if (!await canReadPage(request, departmentId, request.params.id)) return reply.code(404).send({ error: "Wiki page not found." });
    const result = await pool!.query(
      `SELECT stored.id,stored.title,stored.file_name AS "fileName",stored.content_type AS "contentType",
              stored.file_size AS "fileSize",stored.created_at AS "createdAt" FROM stored_files stored
        WHERE stored.department_id=$1 AND stored.deleted_at IS NULL AND NOT EXISTS (
          SELECT 1 FROM wiki_page_files link WHERE link.department_id=$1 AND link.page_id=$2 AND link.file_id=stored.id
        ) AND ${storedFileWikiAudienceFor("$3", "$4::boolean")}
        ORDER BY stored.created_at DESC LIMIT 500`,
      [departmentId, request.params.id, request.authenticatedUser!.id, isWikiManager(request)],
    );
    return result.rows;
  });

  app.post<{ Params: { id: string }; Body: { fileId: string; managersOnly?: boolean } }>("/api/modules/wiki/pages/:id/files", { schema: { body: { type: "object", additionalProperties: false, required: ["fileId"], properties: { fileId: { type: "string", format: "uuid" }, managersOnly: { type: "boolean" } } } } }, async (request, reply) => {
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await site(request, reply, true);
    if (!departmentId) return reply;
    const page = await pool!.query("SELECT id FROM wiki_pages WHERE id=$1 AND department_id=$2 AND status='active'", [request.params.id, departmentId]);
    if (!page.rowCount) return reply.code(404).send({ error: "Active Wiki page not found." });
    const file = await pool!.query("SELECT id FROM stored_files WHERE id=$1 AND department_id=$2 AND deleted_at IS NULL", [request.body.fileId, departmentId]);
    if (!file.rowCount) return reply.code(404).send({ error: "Active file not found in this site." });
    await pool!.query("INSERT INTO wiki_page_files(department_id,page_id,file_id,added_by,managers_only) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING", [departmentId, request.params.id, request.body.fileId, request.authenticatedUser!.id, request.body.managersOnly ?? false]);
    changed(departmentId, { action: "file-attached", pageId: request.params.id });
    return { attached: true };
  });

  app.patch<{ Params: { id: string; fileId: string }; Body: { displayTitle?: string | null; managersOnly?: boolean } }>("/api/modules/wiki/pages/:id/files/:fileId", {
    schema: {
      params: { type: "object", required: ["id", "fileId"], properties: { id: { type: "string", format: "uuid" }, fileId: { type: "string", format: "uuid" } } },
      body: { type: "object", additionalProperties: false, anyOf: [{ required: ["displayTitle"] }, { required: ["managersOnly"] }], properties: {
        managersOnly: { type: "boolean" },
        displayTitle: { anyOf: [{ type: "string", minLength: 1, maxLength: 160 }, { type: "null" }] },
      } },
    },
  }, async (request, reply) => {
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await site(request, reply, true);
    if (!departmentId) return reply;
    const displayTitle = request.body.displayTitle?.trim() ?? null;
    if (displayTitle !== null && (!displayTitle || /[\p{Cc}\p{Cf}]/u.test(displayTitle))) {
      return reply.code(400).send({ error: "Enter an attachment title or use the original file title." });
    }
    const client = await pool!.connect();
    let attachment: { title: string; displayTitle: string | null; managersOnly: boolean };
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "This location is read-only." });
      }
      const args = [departmentId, request.params.id, request.params.fileId];
      const active = await client.query("SELECT 1 FROM wiki_pages WHERE department_id=$1 AND id=$2 AND status='active' FOR SHARE", args.slice(0, 2));
      if (!active.rowCount) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "Active Wiki page not found." });
      }
      const result = await client.query<typeof attachment>(`UPDATE wiki_page_files link SET display_title=CASE WHEN $5::boolean THEN $4 ELSE link.display_title END,
          managers_only=COALESCE($6::boolean,link.managers_only)
        FROM stored_files stored WHERE link.department_id=$1 AND link.page_id=$2 AND link.file_id=$3
          AND stored.id=link.file_id AND stored.department_id=link.department_id AND stored.deleted_at IS NULL
        RETURNING COALESCE(link.display_title,stored.title) AS title,link.display_title AS "displayTitle",link.managers_only AS "managersOnly"`,
      [...args, displayTitle, request.body.displayTitle !== undefined, request.body.managersOnly ?? null]);
      if (!result.rows[0]) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "Page attachment not found." });
      }
      attachment = result.rows[0];
      await client.query("COMMIT");
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
    changed(departmentId, { action: "file-updated", pageId: request.params.id });
    return attachment;
  });

  app.delete<{ Params: { id: string; fileId: string } }>("/api/modules/wiki/pages/:id/files/:fileId", async (request, reply) => {
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await site(request, reply, true);
    if (!departmentId) return reply;
    const page = await pool!.query<{ content_html: string }>("SELECT content_html FROM wiki_pages WHERE department_id=$1 AND id=$2", [departmentId, request.params.id]);
    if (page.rowCount && inlineWikiImageRefs(page.rows[0].content_html, request.params.id).some((image) => image.fileId === request.params.fileId)) {
      return reply.code(409).send({ error: "Remove this image from the page content before detaching its file." });
    }
    const result = await pool!.query("DELETE FROM wiki_page_files WHERE department_id=$1 AND page_id=$2 AND file_id=$3 RETURNING file_id", [departmentId, request.params.id, request.params.fileId]);
    if (!result.rowCount) return reply.code(404).send({ error: "Page attachment not found." });
    changed(departmentId, { action: "file-detached", pageId: request.params.id });
    return { detached: true };
  });

  app.get<{ Params: { id: string; fileId: string } }>("/api/modules/wiki/pages/:id/files/:fileId/download", async (request, reply) => {
    const departmentId = await site(request, reply, false, true);
    if (!departmentId) return reply;
    if (!await canReadPage(request, departmentId, request.params.id)) return reply.code(404).send({ error: "Wiki file not found." });
    const result = await pool!.query<{ file_name: string; content_type: string; file_data: Buffer }>(
      `SELECT stored.file_name,stored.content_type,stored.file_data
         FROM wiki_page_files attachment
         JOIN stored_files stored ON stored.id=attachment.file_id AND stored.department_id=attachment.department_id
        WHERE attachment.department_id=$1 AND attachment.page_id=$2 AND attachment.file_id=$3 AND stored.deleted_at IS NULL
          AND (NOT attachment.managers_only OR $4::boolean)`,
      [departmentId, request.params.id, request.params.fileId, isWikiManager(request)],
    );
    const file = result.rows[0];
    if (!file) return reply.code(404).send({ error: "Wiki file not found." });
    reply.type(file.content_type).header("Cache-Control", "private, no-store").header("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(file.file_name)}`).header("X-Content-Type-Options", "nosniff");
    return file.file_data;
  });

  app.get<{ Params: { id: string; fileId: string } }>("/api/modules/wiki/pages/:id/files/:fileId/inline", async (request, reply) => {
    const departmentId = await site(request, reply);
    if (!departmentId) return reply;
    if (!await canReadPage(request, departmentId, request.params.id)) return reply.code(404).send({ error: "Wiki image not found." });
    const result = await pool!.query<{ file_data: Buffer; content_type: string }>(
      `SELECT stored.file_data,stored.content_type
         FROM wiki_page_files attachment
         JOIN stored_files stored ON stored.id=attachment.file_id AND stored.department_id=attachment.department_id
        WHERE attachment.department_id=$1 AND attachment.page_id=$2 AND attachment.file_id=$3
          AND stored.deleted_at IS NULL AND stored.content_type=ANY($4::text[]) AND stored.file_size BETWEEN 1 AND 2000000
          AND (NOT attachment.managers_only OR $5::boolean)`,
      [departmentId, request.params.id, request.params.fileId, inlineImageContentTypes, isWikiManager(request)],
    );
    const file = result.rows[0];
    if (!file || !matchesInlineImageType(file.file_data, file.content_type)) return reply.code(404).send({ error: "Wiki image not found." });
    return reply.type(file.content_type).header("Content-Disposition", "inline").header("X-Content-Type-Options", "nosniff").header("Cache-Control", "private, no-store").send(file.file_data);
  });

  app.get<{ Params: { id: string } }>("/api/modules/wiki/pages/:id/export/html", async (request, reply) => {
    const departmentId = await site(request, reply);
    if (!departmentId) return reply;
    if (!await canReadPage(request, departmentId, request.params.id)) return reply.code(404).send({ error: "Active Wiki page not found." });
    const result = await pool!.query<{ title: string; content_html: string }>("SELECT title,content_html FROM wiki_pages WHERE id=$1 AND department_id=$2 AND status='active'", [request.params.id, departmentId]);
    if (!result.rowCount) return reply.code(404).send({ error: "Active Wiki page not found." });
    result.rows[0].content_html = await readableWikiContent(result.rows[0].content_html, request, departmentId, request.params.id);
    const title = result.rows[0].title.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
    const content = addExportContents(safeHtml(result.rows[0].content_html, request.params.id), request.params.id);
    return reply.type("text/html; charset=utf-8").header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'").header("X-Content-Type-Options", "nosniff").header("Cache-Control", "private, no-store").send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><style>body{font:16px/1.6 system-ui,sans-serif;max-width:850px;margin:3rem auto;padding:0 1rem;color:#17212b}img{max-width:100%}table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:.4rem}.wiki-contents ul{list-style:none;padding:0}.wiki-contents-level-2{margin-inline-start:1rem}.wiki-contents-level-3{margin-inline-start:2rem}.wiki-contents-level-4{margin-inline-start:3rem}.wiki-contents-level-5{margin-inline-start:4rem}.wiki-contents-level-6{margin-inline-start:5rem}</style><main><h1>${title}</h1>${content}</main></html>`);
  });

  app.get<{ Params: { id: string } }>("/api/modules/wiki/pages/:id/export/pdf", async (request, reply) => {
    const departmentId = await site(request, reply);
    if (!departmentId) return reply;
    if (!await canReadPage(request, departmentId, request.params.id)) return reply.code(404).send({ error: "Active Wiki page not found." });
    const result = await pool!.query<{ title: string; content_html: string }>("SELECT title,content_html FROM wiki_pages WHERE id=$1 AND department_id=$2 AND status='active'", [request.params.id, departmentId]);
    if (!result.rowCount) return reply.code(404).send({ error: "Active Wiki page not found." });
    const visibleHtml = await readableWikiContent(result.rows[0].content_html, request, departmentId, request.params.id);
    const content = safeHtml(visibleHtml);
    const inlineRefs = inlineWikiImageRefs(visibleHtml, request.params.id);
    const inlineImages = inlineRefs.length ? await pool!.query<{ id: string; title: string; fileName: string; fileData: Buffer }>(
      `SELECT stored.id,stored.title,stored.file_name AS "fileName",stored.file_data AS "fileData"
         FROM wiki_page_files attachment
         JOIN stored_files stored ON stored.id=attachment.file_id AND stored.department_id=attachment.department_id
        WHERE attachment.department_id=$1 AND attachment.page_id=$2 AND stored.id=ANY($3::uuid[])
          AND (NOT attachment.managers_only OR $4::boolean) AND stored.deleted_at IS NULL AND stored.content_type IN ('image/jpeg','image/png') AND stored.file_size BETWEEN 1 AND 2000000
        ORDER BY attachment.created_at,attachment.file_id LIMIT 5`,
      [departmentId, request.params.id, inlineRefs.map((image) => image.fileId), isWikiManager(request)],
    ) : { rows: [] as Array<{ id: string; title: string; fileName: string; fileData: Buffer }> };
    const inlineAltById = new Map(inlineRefs.map((image) => [image.fileId, image.alt]));
    const attachedImages = await pool!.query<{ id: string; title: string; fileName: string; fileData: Buffer }>(
      `SELECT stored.id,stored.title,stored.file_name AS "fileName",stored.file_data AS "fileData"
         FROM wiki_page_files attachment
         JOIN stored_files stored ON stored.id=attachment.file_id AND stored.department_id=attachment.department_id
        WHERE attachment.department_id=$1 AND attachment.page_id=$2 AND stored.deleted_at IS NULL
          AND (NOT attachment.managers_only OR $3::boolean) AND stored.content_type IN ('image/jpeg','image/png') AND stored.file_size BETWEEN 1 AND 2000000
        ORDER BY attachment.created_at,attachment.file_id LIMIT 5`,
      [departmentId, request.params.id, isWikiManager(request)],
    );
    const filename = result.rows[0].title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "wiki-page";
    const images = [...inlineImages.rows.map((image) => ({ ...image, title: inlineAltById.get(image.id) ?? image.title })), ...attachedImages.rows.filter((image) => !inlineAltById.has(image.id))]
      .slice(0, 5)
      .map((image) => ({ title: image.title, fileName: image.fileName, data: image.fileData }));
    return reply.type("application/pdf").header("Cache-Control", "private, no-store").header("Content-Disposition", `attachment; filename="${filename}.pdf"`).header("X-Content-Type-Options", "nosniff").send(createWikiPdf(result.rows[0].title, content, images));
  });
}
