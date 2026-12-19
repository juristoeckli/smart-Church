import { isDeepStrictEqual } from "node:util";
import type { PoolClient } from "pg";
import { normalizeWebsiteNativeContentTarget, type WebsiteNativeContentTarget } from "@smart-church/contracts";
import { nativeLinkTargetsAreScoped } from "./native-content-links.js";
import { maxRevision, normalizeWebsitePageId, normalizeWebsitePublicLink, websitePageLine, websitePageRevision, websitePagesModuleId } from "./model.js";

const headerLayouts = ["stacked", "inline", "centered"] as const;
const surfaceTones = ["canvas", "panel", "accent"] as const;
const footerDisplays = ["standard", "expanded"] as const;
const linkStyles = ["link", "button"] as const;
const maxHeaderActions = 4;
const maxFooterLinks = 12;
const footerControls = /[^\P{Cc}\t\n]/u;

type LinkStyle = (typeof linkStyles)[number];
export type WebsiteSiteLayoutLink = { kind: "page"; label: string; pageId: string; style: LinkStyle }
  | { kind: "external"; label: string; href: string; style: LinkStyle }
  | { kind: "native"; label: string; target: WebsiteNativeContentTarget; style: LinkStyle };
export type WebsiteSiteLayout = {
  headerLayout: (typeof headerLayouts)[number];
  headerTone: (typeof surfaceTones)[number];
  footerTone: (typeof surfaceTones)[number];
  stickyHeader: boolean;
  showHomeLink: boolean;
  showHeaderLogo: boolean;
  showFooterLogo: boolean;
  footerDisplay: (typeof footerDisplays)[number];
  footerText: string;
  backToTop: boolean;
  headerActions: WebsiteSiteLayoutLink[];
  footerLinks: WebsiteSiteLayoutLink[];
};
export type WebsiteSiteLayoutSettings = WebsiteSiteLayout & { revision: number };
export type WebsiteSiteLayoutSnapshot = { department_id: string; revision: number; layout: WebsiteSiteLayout };

type Queryable = Pick<PoolClient, "query">;
type SaveResult = { status: 200; body: WebsiteSiteLayoutSettings } | { status: 400 | 409; body: { error: string } };

export const defaultWebsiteSiteLayout: Readonly<WebsiteSiteLayout> = {
  headerLayout: "stacked", headerTone: "canvas", footerTone: "canvas", stickyHeader: false,
  showHomeLink: false, showHeaderLogo: true, showFooterLogo: false, footerDisplay: "standard",
  footerText: "", backToTop: false, headerActions: [], footerLinks: [],
};

const layoutKeys = Object.keys(defaultWebsiteSiteLayout);
const invalid = { error: "Enter valid website header and footer settings." };
const invalidPage = { error: "Choose page links from this website." };
const stale = { error: "Website header and footer settings changed. Reload before saving." };

function exactFields(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function choose<T extends string>(value: unknown, options: readonly T[]): T | null {
  return options.find(option => option === value) ?? null;
}

function normalizeLayoutLink(value: unknown): WebsiteSiteLayoutLink | null {
  if (exactFields(value, ["kind", "label", "pageId", "style"]) && value.kind === "page") {
    const label = websitePageLine(value.label, 120, true);
    const pageId = normalizeWebsitePageId(value.pageId);
    const style = choose(value.style, linkStyles);
    return label && pageId && style ? { kind: "page", label, pageId, style } : null;
  }
  if (exactFields(value, ["kind", "label", "target", "style"]) && value.kind === "native") {
    const label = websitePageLine(value.label, 120, true);
    const target = normalizeWebsiteNativeContentTarget(value.target);
    const style = choose(value.style, linkStyles);
    return label && target && style ? { kind: "native", label, target, style } : null;
  }
  if (!exactFields(value, ["kind", "label", "href", "style"]) || value.kind !== "external") return null;
  const label = websitePageLine(value.label, 120, true);
  const href = normalizeWebsitePublicLink(value.href);
  const style = choose(value.style, linkStyles);
  return label && href && style ? { kind: "external", label, href, style } : null;
}

function normalizeLayoutLinks(value: unknown, maxLinks: number) {
  if (!Array.isArray(value) || value.length > maxLinks) return null;
  const links: WebsiteSiteLayoutLink[] = [];
  for (const entry of value) {
    const link = normalizeLayoutLink(entry);
    if (!link) return null;
    links.push(link);
  }
  return links;
}

export function normalizeWebsiteSiteLayout(value: unknown): WebsiteSiteLayout | null {
  if (!exactFields(value, layoutKeys)) return null;
  const headerLayout = choose(value.headerLayout, headerLayouts);
  const headerTone = choose(value.headerTone, surfaceTones);
  const footerTone = choose(value.footerTone, surfaceTones);
  const footerDisplay = choose(value.footerDisplay, footerDisplays);
  const { stickyHeader, showHomeLink, showHeaderLogo, showFooterLogo, backToTop } = value;
  if (!headerLayout || !headerTone || !footerTone || !footerDisplay || typeof stickyHeader !== "boolean"
    || typeof showHomeLink !== "boolean" || typeof showHeaderLogo !== "boolean"
    || typeof showFooterLogo !== "boolean" || typeof backToTop !== "boolean" || typeof value.footerText !== "string") return null;
  const footerText = value.footerText.replace(/\r\n?/g, "\n").trim();
  if (footerText.length > 4000 || footerControls.test(footerText)) return null;
  const headerActions = normalizeLayoutLinks(value.headerActions, maxHeaderActions);
  const footerLinks = normalizeLayoutLinks(value.footerLinks, maxFooterLinks);
  if (!headerActions || !footerLinks) return null;
  return {
    headerLayout, headerTone, footerTone, stickyHeader, showHomeLink, showHeaderLogo, showFooterLogo, footerDisplay,
    footerText, backToTop, headerActions, footerLinks,
  };
}

export function websiteLayoutNativeTargets(layout: WebsiteSiteLayout): WebsiteNativeContentTarget[] {
  return [...layout.headerActions, ...layout.footerLinks].flatMap(link => link.kind === "native" ? [link.target] : []);
}

export function websiteLayoutPageIds(layout: WebsiteSiteLayout): string[] {
  return [...new Set([...layout.headerActions, ...layout.footerLinks].flatMap(link => link.kind === "page" ? [link.pageId] : []))];
}

export function normalizeWebsiteSiteLayoutSnapshot(value: unknown, sourceDepartmentId: string): WebsiteSiteLayoutSnapshot | null {
  if (!exactFields(value, ["department_id", "revision", "layout"]) || !websitePageRevision(value.revision)) return null;
  const department_id = normalizeWebsitePageId(value.department_id);
  const layout = normalizeWebsiteSiteLayout(value.layout);
  if (!department_id || department_id !== normalizeWebsitePageId(sourceDepartmentId) || !layout) return null;
  const snapshot = { department_id, revision: value.revision, layout };
  return isDeepStrictEqual(value, snapshot) ? snapshot : null;
}

export async function readWebsiteSiteLayoutSnapshot(client: Queryable, departmentId: string, lock = false) {
  const { rows: [row] } = await client.query<WebsiteSiteLayoutSnapshot>(
    "SELECT department_id,revision,layout FROM website_site_layout WHERE department_id=$1" + (lock ? " FOR UPDATE" : ""),
    [departmentId],
  );
  if (!row) return null;
  const snapshot = normalizeWebsiteSiteLayoutSnapshot(row, departmentId);
  if (!snapshot) throw new Error("Stored website header and footer settings are invalid.");
  return snapshot;
}

export async function readWebsiteSiteLayout(client: Queryable, departmentId: string): Promise<WebsiteSiteLayoutSettings> {
  const row = await readWebsiteSiteLayoutSnapshot(client, departmentId);
  return { ...(row?.layout ?? defaultWebsiteSiteLayout), revision: row?.revision ?? 0 };
}

async function layoutPagesBelongToSite(client: Queryable, departmentId: string, layout: WebsiteSiteLayout, previous: WebsiteSiteLayout) {
  const ids = websiteLayoutPageIds(layout);
  if (!ids.length) return true;
  const { rows } = await client.query<{ id: string; local: boolean }>(
    "SELECT id,bool_or(department_id=$2) AS local FROM website_pages WHERE id=ANY($1::uuid[]) GROUP BY id",
    [ids, departmentId],
  );
  const existingPages = new Map(rows.map(page => [page.id, page.local]));
  const retainedPages = new Set(websiteLayoutPageIds(previous));
  return ids.every(id => existingPages.get(id) ?? retainedPages.has(id));
}

export async function saveWebsiteSiteLayout(client: PoolClient, departmentId: string, body: unknown): Promise<SaveResult> {
  if (!exactFields(body, [...layoutKeys, "expectedRevision"])) return { status: 400, body: invalid };
  const { expectedRevision, ...values } = body;
  const layout = normalizeWebsiteSiteLayout(values);
  if (!layout || (expectedRevision !== 0 && !websitePageRevision(expectedRevision))) return { status: 400, body: invalid };

  const previous = await readWebsiteSiteLayoutSnapshot(client, departmentId, true);
  const revision = previous?.revision ?? 0;
  if (revision !== expectedRevision) return { status: 409, body: stale };
  const previousLayout = previous?.layout ?? defaultWebsiteSiteLayout;
  if (!await layoutPagesBelongToSite(client, departmentId, layout, previousLayout)
    || !await nativeLinkTargetsAreScoped(client, departmentId, websiteLayoutNativeTargets(layout), websiteLayoutNativeTargets(previousLayout))) {
    return { status: 400, body: invalidPage };
  }
  if (isDeepStrictEqual(layout, previousLayout)) return { status: 200, body: { ...layout, revision } };
  if (revision >= maxRevision) return { status: 409, body: stale };

  const saved = previous
    ? await client.query<{ revision: number }>(
        "UPDATE website_site_layout SET revision=revision+1,layout=$3::jsonb WHERE department_id=$1 AND revision=$2 RETURNING revision",
        [departmentId, revision, JSON.stringify(layout)],
      )
    : await client.query<{ revision: number }>(
        "INSERT INTO website_site_layout(department_id,revision,layout) VALUES($1,1,$2::jsonb) ON CONFLICT (department_id) DO NOTHING RETURNING revision",
        [departmentId, JSON.stringify(layout)],
      );
  return saved.rows[0] ? { status: 200, body: { ...layout, revision: saved.rows[0].revision } } : { status: 409, body: stale };
}

export async function readPublicWebsiteSiteLayout(client: Queryable, departmentId: string): Promise<WebsiteSiteLayout | null> {
  const { rows: [row] } = await client.query<{ layout: unknown }>(
    "SELECT authored.layout FROM website_page_settings site "
    + "JOIN departments location ON location.id=site.department_id AND $2=ANY(location.enabled_modules) "
    + "LEFT JOIN website_site_layout authored ON authored.department_id=site.department_id "
    + "WHERE site.department_id=$1 AND site.enabled", [departmentId, websitePagesModuleId],
  );
  if (!row) return null;
  return row.layout === null ? { ...defaultWebsiteSiteLayout } : normalizeWebsiteSiteLayout(row.layout);
}
