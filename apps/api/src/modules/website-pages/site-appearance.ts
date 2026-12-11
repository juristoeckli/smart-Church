import { websiteAppearanceColorKeys, type WebsiteAppearanceColors, type WebsiteSiteAppearance } from "@smart-church/contracts";
import { isDeepStrictEqual } from "node:util";
import type { PoolClient } from "pg";
import { maxRevision, normalizeWebsitePageId, websitePageRevision, websitePagesModuleId } from "./model.js";

const themes = ["default", "modern", "classic"] as const;
const typographyStyles = ["default", "sans", "serif"] as const;
const palettes = ["default", "ocean", "plum", "custom"] as const;
export { websiteAppearanceColorKeys, type WebsiteAppearanceColors, type WebsiteSiteAppearance };
export type WebsiteSiteAppearanceSettings = WebsiteSiteAppearance & { revision: number };
export type WebsiteSiteAppearanceSnapshot = { department_id: string; revision: number; appearance: WebsiteSiteAppearance };
type Queryable = Pick<PoolClient, "query">;
type SaveResult = { status: 200; body: WebsiteSiteAppearanceSettings } | { status: 400 | 409; body: { error: string } };

export const defaultWebsiteSiteAppearance: Readonly<WebsiteSiteAppearance> = {
  theme: "default", typography: "default", palette: "default", custom: null,
};

const appearanceKeys = ["theme", "typography", "palette", "custom"];
const invalid = { error: "Enter valid website appearance settings." };
const stale = { error: "Website appearance changed. Reload before saving." };

function exactFields(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function choose<T extends string>(value: unknown, options: readonly T[]): T | null {
  return options.find(option => option === value) ?? null;
}

function normalizeColors(value: unknown): WebsiteAppearanceColors | null {
  if (!exactFields(value, websiteAppearanceColorKeys)) return null;
  const colors = {} as WebsiteAppearanceColors;
  for (const key of websiteAppearanceColorKeys) {
    const color = value[key];
    if (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color)) return null;
    colors[key] = color.toLowerCase();
  }
  return colors;
}

export function normalizeWebsiteSiteAppearance(value: unknown): WebsiteSiteAppearance | null {
  if (!exactFields(value, appearanceKeys)) return null;
  const theme = choose(value.theme, themes);
  const typography = choose(value.typography, typographyStyles);
  const palette = choose(value.palette, palettes);
  if (!theme || !typography || !palette) return null;
  if (palette !== "custom") return value.custom === null ? { theme, typography, palette, custom: null } : null;
  if (!exactFields(value.custom, ["light", "dark"])) return null;
  const light = normalizeColors(value.custom.light);
  const dark = normalizeColors(value.custom.dark);
  return light && dark ? { theme, typography, palette, custom: { light, dark } } : null;
}

export function normalizeWebsiteSiteAppearanceSnapshot(value: unknown, sourceDepartmentId: string): WebsiteSiteAppearanceSnapshot | null {
  if (!exactFields(value, ["department_id", "revision", "appearance"]) || !websitePageRevision(value.revision)) return null;
  const department_id = normalizeWebsitePageId(value.department_id);
  const appearance = normalizeWebsiteSiteAppearance(value.appearance);
  if (!department_id || department_id !== normalizeWebsitePageId(sourceDepartmentId) || !appearance) return null;
  const snapshot = { department_id, revision: value.revision, appearance };
  return isDeepStrictEqual(value, snapshot) ? snapshot : null;
}

export async function readWebsiteSiteAppearanceSnapshot(client: Queryable, departmentId: string, lock = false) {
  const { rows: [row] } = await client.query<WebsiteSiteAppearanceSnapshot>(
    "SELECT department_id,revision,appearance FROM website_site_appearance WHERE department_id=$1" + (lock ? " FOR UPDATE" : ""),
    [departmentId],
  );
  if (!row) return null;
  const snapshot = normalizeWebsiteSiteAppearanceSnapshot(row, departmentId);
  if (!snapshot) throw new Error("Stored website appearance is invalid.");
  return snapshot;
}

export async function readWebsiteSiteAppearance(client: Queryable, departmentId: string): Promise<WebsiteSiteAppearanceSettings> {
  const row = await readWebsiteSiteAppearanceSnapshot(client, departmentId);
  return { ...(row?.appearance ?? defaultWebsiteSiteAppearance), revision: row?.revision ?? 0 };
}

export async function saveWebsiteSiteAppearance(client: Queryable, departmentId: string, body: unknown): Promise<SaveResult> {
  if (!exactFields(body, [...appearanceKeys, "expectedRevision"])) return { status: 400, body: invalid };
  const { expectedRevision, ...values } = body;
  const appearance = normalizeWebsiteSiteAppearance(values);
  if (!appearance || (expectedRevision !== 0 && !websitePageRevision(expectedRevision))) return { status: 400, body: invalid };

  const previous = await readWebsiteSiteAppearanceSnapshot(client, departmentId, true);
  const revision = previous?.revision ?? 0;
  if (revision !== expectedRevision) return { status: 409, body: stale };
  if (isDeepStrictEqual(appearance, previous?.appearance ?? defaultWebsiteSiteAppearance)) {
    return { status: 200, body: { ...appearance, revision } };
  }
  if (revision >= maxRevision) return { status: 409, body: stale };
  const saved = previous
    ? await client.query<{ revision: number }>(
        "UPDATE website_site_appearance SET revision=revision+1,appearance=$3::jsonb WHERE department_id=$1 AND revision=$2 RETURNING revision",
        [departmentId, revision, JSON.stringify(appearance)],
      )
    : await client.query<{ revision: number }>(
        "INSERT INTO website_site_appearance(department_id,revision,appearance) VALUES($1,1,$2::jsonb) ON CONFLICT (department_id) DO NOTHING RETURNING revision",
        [departmentId, JSON.stringify(appearance)],
      );
  return saved.rows[0] ? { status: 200, body: { ...appearance, revision: saved.rows[0].revision } } : { status: 409, body: stale };
}

export async function readPublicWebsiteSiteAppearance(client: Queryable, departmentId: string): Promise<WebsiteSiteAppearance | null> {
  const { rows: [row] } = await client.query<{ appearance: unknown }>(
    "SELECT appearance.appearance FROM website_page_settings site "
    + "JOIN departments location ON location.id=site.department_id AND $2=ANY(location.enabled_modules) "
    + "LEFT JOIN website_site_appearance appearance ON appearance.department_id=site.department_id "
    + "WHERE site.department_id=$1 AND site.enabled", [departmentId, websitePagesModuleId],
  );
  if (!row) return null;
  return row.appearance === null ? { ...defaultWebsiteSiteAppearance } : normalizeWebsiteSiteAppearance(row.appearance);
}