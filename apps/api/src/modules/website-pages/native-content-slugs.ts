import type { PoolClient } from "pg";
import { isWebsitePageSlug } from "./model.js";
import type { WebsiteNativeContentKind } from "./native-content-path.js";

type Db = Pick<PoolClient, "query">;
type NativeSlugItem = { kind: WebsiteNativeContentKind; id: string };

export async function readPublishedNativeSlug(db: Db, departmentId: string, kind: WebsiteNativeContentKind, id: string): Promise<string | null> {
  const slugs = await readPublishedNativeSlugs(db, departmentId, [{ kind, id }]);
  return slugs.get(kind + ":" + id) ?? null;
}

export async function readPublishedNativeSlugs(db: Db, departmentId: string, targets: readonly NativeSlugItem[]): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  if (!targets.length) return result;
  const { rows: [table] } = await db.query<{ installed: boolean }>(
    "SELECT to_regclass('public.website_native_content_presentation') IS NOT NULL AS installed");
  if (!table?.installed) return result;
  const { rows } = await db.query<NativeSlugItem & { slug: string }>(`
    SELECT p.kind,p.content_id AS id,p.published->>'slug' AS slug
      FROM website_native_content_presentation p
      INNER JOIN jsonb_to_recordset($2::jsonb) AS target(kind text,id uuid)
        ON target.kind=p.kind AND target.id=p.content_id
      WHERE p.department_id=$1 AND p.published_at<=transaction_timestamp() AND p.published ? 'slug'`,
    [departmentId, JSON.stringify(targets)]);
  for (const row of rows) if (isWebsitePageSlug(row.slug)) result.set(row.kind + ":" + row.id, row.slug);
  return result;
}

/** Resolve published addresses and their historical aliases inside the surrounding public read transaction. */
export async function readNativeSlugTarget(db: Db, departmentId: string, slug: string): Promise<NativeSlugItem | null> {
  if (!isWebsitePageSlug(slug)) return null;
  const { rows: [row] } = await db.query<NativeSlugItem>(`
    SELECT kind,content_id AS id FROM (
      SELECT kind,content_id,0 AS priority FROM website_native_content_presentation
      WHERE department_id=$1 AND published->>'slug'=$2 AND published_at<=transaction_timestamp()
      UNION ALL
      SELECT kind,content_id,1 AS priority FROM website_native_content_slug_aliases
      WHERE department_id=$1 AND slug=$2
    ) AS matches ORDER BY priority LIMIT 1`, [departmentId, slug]);
  return row ?? null;
}

/** The Website Pages admin operation holds a department-wide write lock for this check and update. */
export async function nativeSlugAvailable(db: Db, departmentId: string, kind: WebsiteNativeContentKind, id: string, slug?: string) {
  if (!slug) return true;
  const { rowCount } = await db.query(`
    SELECT 1 FROM website_native_content_presentation WHERE department_id=$1
      AND (kind,content_id)<>($2::text,$3::uuid)
      AND (draft->>'slug'=$4 OR published->>'slug'=$4)
    UNION ALL
    SELECT 1 FROM website_native_content_slug_aliases WHERE department_id=$1
      AND (kind,content_id)<>($2::text,$3::uuid) AND slug=$4
    LIMIT 1`, [departmentId, kind, id, slug]);
  return rowCount === 0;
}

/** Keep links already shared with visitors reserved to their original item. */
export async function preserveNativeSlugAlias(db: Db, departmentId: string, kind: WebsiteNativeContentKind, id: string, previous?: string, next?: string) {
  if (!previous || previous === next) return;
  const { rowCount } = await db.query(`
    INSERT INTO website_native_content_slug_aliases(department_id,slug,kind,content_id)
    VALUES($1,$2,$3,$4)
    ON CONFLICT (department_id,slug) DO UPDATE SET kind=EXCLUDED.kind
    WHERE website_native_content_slug_aliases.kind=EXCLUDED.kind
      AND website_native_content_slug_aliases.content_id=EXCLUDED.content_id`,
    [departmentId, previous, kind, id]);
  if (rowCount !== 1) throw new Error("Native content slug alias belongs to a different item.");
}
