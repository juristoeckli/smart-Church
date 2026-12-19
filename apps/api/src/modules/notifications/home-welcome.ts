import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";

import { readHomeFeed, validFeedUrl } from "./home-rss-feed.js";

type HomeLink = { label: string; url: string };
type Welcome = { heading: string; subtitle: string; notice: string; links: HomeLink[]; feeds: HomeLink[] };
type WelcomeUpdate = { heading?: string; subtitle?: string; notice?: string; links?: HomeLink[]; feeds?: HomeLink[] };
const maxLinks = 12;
const maxNoticeLength = 300;

export function normalizeHomeNotice(value: unknown): string | null {
  if (typeof value !== "string" || /[\u0000-\u001f\u007f]/.test(value) || value.length > maxNoticeLength) return null;
  return value.trim();
}

export function normalizeHomeLinks(value: unknown): HomeLink[] | null {
  if (!Array.isArray(value) || value.length > maxLinks) return null;
  const links: HomeLink[] = [];
  for (const entry of value) {
    if (!entry || typeof entry.label !== "string" || typeof entry.url !== "string") return null;
    const label = entry.label.trim();
    const url = entry.url.trim();
    if (!label || label.length > 80 || url.length > 2048 || /[\u0000-\u001f\u007f]/.test(label + url) || !/^https?:\/\//i.test(url)) return null;
    const parsed = URL.parse(url);
    if (!parsed || parsed.username || parsed.password || parsed.href.length > 2048) return null;
    links.push({ label, url: parsed.href });
  }
  return links;
}

export function normalizeHomeFeeds(value: unknown): HomeLink[] | null {
  const feeds = normalizeHomeLinks(value);
  if (!feeds || feeds.length > 4 || new Set(feeds.map(feed => feed.url)).size !== feeds.length) return null;
  return feeds.every(feed => validFeedUrl(feed.url)) ? feeds : null;
}

export function registerHomeWelcome(app: FastifyInstance, dependencies: {
  getPool: () => Pool;
  department: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
}) {
  const path = "/api/modules/notifications/home-welcome";
  app.get("/api/modules/notifications/home-rss", async (request, reply) => {
    const departmentId = await dependencies.department(request, reply);
    if (!departmentId) return reply;
    const { rows: [settings] } = await dependencies.getPool().query<Pick<Welcome, "feeds">>(
      "SELECT feeds FROM overview_location_welcome WHERE department_id=$1", [departmentId],
    );
    const feeds = await Promise.all((normalizeHomeFeeds(settings?.feeds) ?? []).map(async ({ label, url }) => {
      try {
        return { label, items: await readHomeFeed(url), unavailable: false };
      } catch {
        return { label, items: [], unavailable: true };
      }
    }));
    return reply.header("Cache-Control", "private, no-store").send({ feeds });
  });
  app.get(path, async (request, reply) => {
    const departmentId = await dependencies.department(request, reply);
    if (!departmentId) return reply;
    const { rows: [welcome] } = await dependencies.getPool().query<Welcome>(
      "SELECT heading,subtitle,links,notice,feeds FROM overview_location_welcome WHERE department_id=$1", [departmentId],
    );
    return reply.header("Cache-Control", "private, no-store").send({ heading: welcome?.heading ?? "", subtitle: welcome?.subtitle ?? "", notice: normalizeHomeNotice(welcome?.notice) ?? "", links: normalizeHomeLinks(welcome?.links) ?? [],
      ...(request.activeDepartmentRole === "site_admin" && !request.headers.authorization
        ? { feeds: normalizeHomeFeeds(welcome?.feeds) ?? [] } : {}) });
  });
  app.put<{ Body: WelcomeUpdate }>(path, {
    schema: { body: { type: "object", additionalProperties: false, anyOf: [{ required: ["heading", "subtitle"] }, { anyOf: [{ required: ["links"] }, { required: ["feeds"] }], not: { anyOf: [{ required: ["heading"] }, { required: ["subtitle"] }] } }], properties: {
      heading: { type: "string", maxLength: 100 }, subtitle: { type: "string", maxLength: 300 }, notice: { type: "string", maxLength: maxNoticeLength },
      feeds: { type: "array", maxItems: 4, items: { type: "object", additionalProperties: false, required: ["label", "url"], properties: {
        label: { type: "string", minLength: 1, maxLength: 80 }, url: { type: "string", minLength: 1, maxLength: 2048 },
      } } },
      links: { type: "array", maxItems: maxLinks, items: { type: "object", additionalProperties: false, required: ["label", "url"], properties: {
        label: { type: "string", minLength: 1, maxLength: 80 }, url: { type: "string", minLength: 1, maxLength: 2048 },
      } } },
    } } },
  }, async (request, reply) => {
    if (!dependencies.validateMutation(request, reply)) return reply;
    const departmentId = await dependencies.department(request, reply);
    if (!departmentId) return reply;
    const actor = request.authenticatedUser?.id;
    if (!actor || request.activeDepartmentRole !== "site_admin" || request.headers.authorization) {
      return reply.code(403).send({ error: "A site administrator browser session is required to edit Home settings." });
    }
    const heading = request.body.heading?.trim() ?? null;
    const subtitle = request.body.subtitle?.trim() ?? null;
    const notice = normalizeHomeNotice(request.body.notice);
    if (request.body.notice !== undefined && notice === null) {
      return reply.code(400).send({ error: "Enter the Home notice as a single line of text." });
    }
    const feeds = request.body.feeds === undefined ? null : normalizeHomeFeeds(request.body.feeds);
    if (request.body.feeds !== undefined && !feeds) return reply.code(400).send({ error: "Give each feed a label and a distinct public HTTPS address." });
    const links = request.body.links === undefined ? null : normalizeHomeLinks(request.body.links);
    if (request.body.links && !links) return reply.code(400).send({ error: "Give each link a label and a valid HTTP or HTTPS address." });
    if (/[\u0000-\u001f\u007f]/.test((heading ?? "") + (subtitle ?? ""))) {
      return reply.code(400).send({ error: "Enter the heading and subtitle as single lines of text." });
    }
    const client = await dependencies.getPool().connect();
    try {
      await client.query("BEGIN");
      if (!await dependencies.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const membership = await client.query(
        `SELECT member.user_id FROM department_memberships member JOIN app_users account ON account.id=member.user_id
          WHERE member.department_id=$1 AND member.user_id=$2 AND member.role='site_admin'
            AND account.is_enabled AND NOT account.is_service_user AND NOT (account.must_change_password AND account.can_change_password)
          FOR SHARE OF member,account`,
        [departmentId, actor],
      );
      if (!membership.rowCount) {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "A site administrator browser session is required to edit Home settings." });
      }
      const { rows: [welcome] } = await client.query<Welcome>(
        `INSERT INTO overview_location_welcome (department_id,heading,subtitle,links,notice,feeds)
         VALUES($1,COALESCE($2,''),COALESCE($3,''),COALESCE($4::jsonb,'[]'::jsonb),COALESCE($5,''),COALESCE($6::jsonb,'[]'::jsonb))
         ON CONFLICT(department_id) DO UPDATE SET
           heading=COALESCE($2,overview_location_welcome.heading),
           subtitle=COALESCE($3,overview_location_welcome.subtitle),
           links=COALESCE($4::jsonb,overview_location_welcome.links),
           notice=COALESCE($5,overview_location_welcome.notice),
           feeds=COALESCE($6::jsonb,overview_location_welcome.feeds)
         RETURNING heading,subtitle,links,notice,feeds`,
        [departmentId, heading, subtitle, links === null ? null : JSON.stringify(links), notice, feeds === null ? null : JSON.stringify(feeds)],
      );
      if (!welcome.heading && !welcome.subtitle && !welcome.links.length && !welcome.notice && !welcome.feeds.length) {
        await client.query("DELETE FROM overview_location_welcome WHERE department_id=$1", [departmentId]);
      }
      await client.query("COMMIT");
      return reply.header("Cache-Control", "private, no-store").send(welcome);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });
}
