import { isDeepStrictEqual } from "node:util";
import type { PoolClient } from "pg";
import { readWebsitePageImageMetadata, type WebsitePageImageMetadata } from "./image-library.js";
import { maxRevision, normalizeWebsitePageId, websitePageRevision, websitePagesModuleId } from "./model.js";

const brandingKeys = ["lightLogoId", "darkLogoId", "faviconId", "appleTouchIconId"] as const;
export type WebsiteSiteBranding = Record<(typeof brandingKeys)[number], string | null>;
export type WebsiteSiteBrandingSettings = WebsiteSiteBranding & { revision: number };
export type WebsiteSiteBrandingSnapshot = { department_id: string; revision: number; branding: WebsiteSiteBranding };
export type WebsiteBrandingImage = WebsitePageImageMetadata & { id: string };
export type PublicWebsiteSiteBranding = {
  lightLogo: WebsiteBrandingImage | null;
  darkLogo: WebsiteBrandingImage | null;
  favicon: WebsiteBrandingImage | null;
  appleTouchIcon: WebsiteBrandingImage | null;
};
type Queryable = Pick<PoolClient, "query">;
type SaveResult = { status: 200; body: WebsiteSiteBrandingSettings } | { status: 400 | 409; body: { error: string } };

export const defaultWebsiteSiteBranding: Readonly<WebsiteSiteBranding> = {
  lightLogoId: null, darkLogoId: null, faviconId: null, appleTouchIconId: null,
};

const invalid = { error: "Enter valid website branding settings." };
const unknownAsset = { error: "Choose active images from this website's image library." };
const stale = { error: "Website branding changed. Reload before saving." };

function exactFields(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

export function websiteBrandingImageIds(branding: WebsiteSiteBranding): string[] {
  return [...new Set(brandingKeys.flatMap(key => branding[key] ?? []))];
}

export function normalizeWebsiteSiteBranding(value: unknown): WebsiteSiteBranding | null {
  if (!exactFields(value, brandingKeys)) return null;
  const branding = { ...defaultWebsiteSiteBranding };
  for (const key of brandingKeys) {
    if (value[key] === null) continue;
    const id = normalizeWebsitePageId(value[key]);
    if (!id) return null;
    branding[key] = id;
  }
  return branding;
}

export function normalizeWebsiteSiteBrandingSnapshot(value: unknown, sourceDepartmentId: string): WebsiteSiteBrandingSnapshot | null {
  if (!exactFields(value, ["department_id", "revision", "branding"]) || !websitePageRevision(value.revision)) return null;
  const department_id = normalizeWebsitePageId(value.department_id);
  const branding = normalizeWebsiteSiteBranding(value.branding);
  if (!department_id || department_id !== normalizeWebsitePageId(sourceDepartmentId) || !branding) return null;
  const snapshot = { department_id, revision: value.revision, branding };
  return isDeepStrictEqual(value, snapshot) ? snapshot : null;
}

export async function readWebsiteSiteBrandingSnapshot(client: Queryable, departmentId: string, lock = false) {
  const { rows: [row] } = await client.query<WebsiteSiteBrandingSnapshot>(
    "SELECT department_id,revision,branding FROM website_site_branding WHERE department_id=$1" + (lock ? " FOR UPDATE" : ""),
    [departmentId],
  );
  if (!row) return null;
  const snapshot = normalizeWebsiteSiteBrandingSnapshot(row, departmentId);
  if (!snapshot) throw new Error("Stored website branding is invalid.");
  return snapshot;
}

export async function readWebsiteSiteBranding(client: Queryable, departmentId: string): Promise<WebsiteSiteBrandingSettings> {
  const row = await readWebsiteSiteBrandingSnapshot(client, departmentId);
  return { ...(row?.branding ?? defaultWebsiteSiteBranding), revision: row?.revision ?? 0 };
}

async function brandingImagesBelongToSite(
  client: Queryable, departmentId: string, branding: WebsiteSiteBranding, previous: WebsiteSiteBranding,
) {
  const selected = websiteBrandingImageIds(branding);
  if (!selected.length) return true;
  const foreign = await client.query(
    "SELECT 1 FROM website_page_images WHERE department_id<>$1 AND id=ANY($2::uuid[]) LIMIT 1",
    [departmentId, selected],
  );
  if (foreign.rowCount) return false;
  const added = [...new Set(brandingKeys.flatMap(key => branding[key] !== previous[key] ? branding[key] ?? [] : []))];
  return (await readWebsitePageImageMetadata(client, departmentId, added)).size === added.length;
}

export async function saveWebsiteSiteBranding(client: Queryable, departmentId: string, body: unknown): Promise<SaveResult> {
  if (!exactFields(body, [...brandingKeys, "expectedRevision"])) return { status: 400, body: invalid };
  const { expectedRevision, ...values } = body;
  const branding = normalizeWebsiteSiteBranding(values);
  if (!branding || (expectedRevision !== 0 && !websitePageRevision(expectedRevision))) return { status: 400, body: invalid };

  const previous = await readWebsiteSiteBrandingSnapshot(client, departmentId, true);
  const revision = previous?.revision ?? 0;
  if (revision !== expectedRevision) return { status: 409, body: stale };
  const previousBranding = previous?.branding ?? defaultWebsiteSiteBranding;
  if (!await brandingImagesBelongToSite(client, departmentId, branding, previousBranding)) return { status: 400, body: unknownAsset };
  if (isDeepStrictEqual(branding, previousBranding)) return { status: 200, body: { ...branding, revision } };
  if (revision >= maxRevision) return { status: 409, body: stale };

  const saved = previous
    ? await client.query<{ revision: number }>(
        "UPDATE website_site_branding SET revision=revision+1,branding=$3::jsonb WHERE department_id=$1 AND revision=$2 RETURNING revision",
        [departmentId, revision, JSON.stringify(branding)],
      )
    : await client.query<{ revision: number }>(
        "INSERT INTO website_site_branding(department_id,revision,branding) VALUES($1,1,$2::jsonb) ON CONFLICT (department_id) DO NOTHING RETURNING revision",
        [departmentId, JSON.stringify(branding)],
      );
  return saved.rows[0] ? { status: 200, body: { ...branding, revision: saved.rows[0].revision } } : { status: 409, body: stale };
}

export async function readPublicWebsiteSiteBranding(client: Queryable, departmentId: string): Promise<PublicWebsiteSiteBranding | null> {
  const { rows: [row] } = await client.query<{ branding: unknown }>(`
    SELECT settings.branding FROM website_page_settings site
    JOIN departments location ON location.id=site.department_id AND $2=ANY(location.enabled_modules)
    LEFT JOIN website_site_branding settings ON settings.department_id=site.department_id
    WHERE site.department_id=$1 AND site.enabled`,
    [departmentId, websitePagesModuleId],
  );
  if (!row) return null;
  const branding = row.branding === null ? defaultWebsiteSiteBranding : normalizeWebsiteSiteBranding(row.branding);
  if (!branding) return null;
  const metadata = await readWebsitePageImageMetadata(client, departmentId, websiteBrandingImageIds(branding));
  function image(id: string | null): WebsiteBrandingImage | null {
    const details = id ? metadata.get(id) : undefined;
    return id && details ? { id, ...details } : null;
  }
  return {
    lightLogo: image(branding.lightLogoId), darkLogo: image(branding.darkLogoId),
    favicon: image(branding.faviconId), appleTouchIcon: image(branding.appleTouchIconId),
  };
}