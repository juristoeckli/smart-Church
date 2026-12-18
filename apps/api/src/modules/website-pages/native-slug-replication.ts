import type { PoolClient } from "pg";
import { isWebsitePageSlug, normalizeWebsitePageId } from "./model.js";
import { isWebsiteNativeContentKind, type WebsiteNativeContentKind } from "./native-content-path.js";
import type { WebsiteNativePresentationSnapshot } from "./native-content-replication.js";

type Db = Pick<PoolClient, "query">;
export type NativeSlugAliasSnapshot = { department_id: string; slug: string; kind: WebsiteNativeContentKind; content_id: string };
const invalid = "The Website Pages native content URL snapshot is invalid.";
export const maxNativeSlugAliases = 100_000;

export function normalizeNativeSlugAliases(input: unknown, departmentId: string, presentations: readonly WebsiteNativePresentationSnapshot[]): NativeSlugAliasSnapshot[] {
  if (!Array.isArray(input) || input.length > maxNativeSlugAliases) throw new Error(invalid);
  const owners = new Set(presentations.map(row => row.kind + ":" + row.content_id));
  const reserved = new Map<string, string>();
  function reserve(slug: string, owner: string) {
    const existing = reserved.get(slug);
    if (existing && existing !== owner) throw new Error(invalid);
    reserved.set(slug, owner);
  }
  for (const row of presentations) {
    const owner = row.kind + ":" + row.content_id;
    for (const slug of [row.draft.slug, row.published?.slug]) if (slug) reserve(slug, owner);
  }
  const aliases: NativeSlugAliasSnapshot[] = [];
  const seen = new Set<string>();
  const fields = ["department_id", "slug", "kind", "content_id"];
  for (const row of input) {
    if (row === null || typeof row !== "object" || Array.isArray(row) || Object.keys(row).length !== fields.length
      || !fields.every(field => Object.hasOwn(row, field)) || row.department_id !== departmentId || !isWebsitePageSlug(row.slug)
      || !isWebsiteNativeContentKind(row.kind) || typeof row.content_id !== "string" || normalizeWebsitePageId(row.content_id) !== row.content_id
      || seen.has(row.slug)) throw new Error(invalid);
    const owner = row.kind + ":" + row.content_id;
    if (!owners.has(owner)) throw new Error(invalid);
    reserve(row.slug, owner);
    seen.add(row.slug);
    aliases.push({ department_id: departmentId, slug: row.slug, kind: row.kind, content_id: row.content_id });
  }
  return aliases.sort((left, right) => left.slug.localeCompare(right.slug));
}

export async function loadNativeSlugAliases(db: Db, departmentId: string) {
  const { rows } = await db.query<NativeSlugAliasSnapshot>("SELECT department_id,slug,kind,content_id FROM website_native_content_slug_aliases WHERE department_id=$1 ORDER BY slug", [departmentId]);
  return rows.sort((left, right) => left.slug.localeCompare(right.slug));
}

export async function inspectNativeSlugAliases(db: Db, departmentId: string) {
  const { rows: [counts] } = await db.query<{ recordCount: number; metadataBytes: string }>(`
    SELECT count(*)::int AS "recordCount",COALESCE(sum(octet_length(to_jsonb(alias)::text)),0)::text AS "metadataBytes"
    FROM website_native_content_slug_aliases alias WHERE department_id=$1`, [departmentId]);
  return { recordCount: counts!.recordCount, metadataBytes: Number(counts!.metadataBytes) };
}

export async function hasNativeSlugState(db: Db, departmentId: string) {
  const { rowCount } = await db.query(`
    SELECT 1 FROM website_native_content_presentation WHERE department_id=$1 AND (draft ? 'slug' OR published ? 'slug')
    UNION ALL SELECT 1 FROM website_native_content_slug_aliases WHERE department_id=$1 LIMIT 1`, [departmentId]);
  return rowCount === 1;
}

/** Presentation restoration replaces owner rows first, cascading their previous aliases. */
export async function restoreNativeSlugAliases(db: Db, departmentId: string, rows: readonly NativeSlugAliasSnapshot[]) {
  if (!rows.length) return;
  await db.query(`INSERT INTO website_native_content_slug_aliases (department_id,slug,kind,content_id)
    SELECT $1,slug,kind,content_id FROM jsonb_to_recordset($2::jsonb) AS alias(slug text,kind text,content_id uuid)`,
  [departmentId, JSON.stringify(rows)]);
}
