import type { PoolClient } from "pg";
import { readWebsiteGroupsDirectorySlice } from "../community/website-groups-public.js";
import { normalizeWebsitePageId } from "./model.js";

type Db = Pick<PoolClient, "query">;
type Facet = { id: string; name: string };
type DirectoryChoice = {
  id: string; title: string; categories: Facet[]; targetGroups: Facet[]; ageGroups: Facet[];
};
type Filters = { categoryId?: string | null; targetGroupId?: string | null; ageGroupId?: string | null; limit?: number };
export type WebsitePageGroupsContent = NonNullable<Awaited<ReturnType<typeof readWebsiteGroupsDirectorySlice>>>;
export const websitePageGroupsDefaultLimit = 6;
export const websitePageGroupsMaxLimit = 12;

const requiredTables = [
  "community_website_groups_settings", "community_website_group_ids", "community_website_group_previews",
  "community_website_manual_groups", "church_groups", "group_signup_forms",
  "group_category_definitions", "group_category_assignments", "group_audience_definitions", "group_audience_assignments",
];

async function available(client: Db) {
  // Community is built in. A missing table makes this block unavailable while the module is initializing.
  const { rows: [state] } = await client.query<{ ready: boolean }>(`
    SELECT NOT EXISTS(SELECT 1 FROM unnest($1::text[]) AS needed(name) WHERE to_regclass('public.' || needed.name) IS NULL)
      AND to_regprocedure('public.smart_church_group_visible(uuid,uuid,uuid)') IS NOT NULL AS ready`, [requiredTables]);
  return state?.ready === true;
}

/** Call from Website Pages settings after verifying current location administration rights. */
export async function listWebsitePageGroupsDirectories(client: Db, departmentId: string): Promise<DirectoryChoice[]> {
  if (!normalizeWebsitePageId(departmentId) || !await available(client)) return [];
  const { rows } = await client.query<DirectoryChoice>(`
    SELECT settings.page_id AS id,settings.title,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('id',definition.id,'name',definition.name) ORDER BY approved.position)
        FROM unnest(settings.category_ids) WITH ORDINALITY AS approved(id,position)
        JOIN group_category_definitions definition ON definition.department_id=settings.department_id AND definition.id=approved.id
      ),'[]'::jsonb) AS categories,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('id',definition.id,'name',definition.name) ORDER BY approved.position)
        FROM unnest(settings.target_group_ids) WITH ORDINALITY AS approved(id,position)
        JOIN group_audience_definitions definition ON definition.department_id=settings.department_id AND definition.id=approved.id AND definition.kind='target'
      ),'[]'::jsonb) AS "targetGroups",
      COALESCE((SELECT jsonb_agg(jsonb_build_object('id',definition.id,'name',definition.name) ORDER BY approved.position)
        FROM unnest(settings.age_group_ids) WITH ORDINALITY AS approved(id,position)
        JOIN group_audience_definitions definition ON definition.department_id=settings.department_id AND definition.id=approved.id AND definition.kind='age'
      ),'[]'::jsonb) AS "ageGroups"
      FROM community_website_groups_settings settings WHERE settings.department_id=$1 AND settings.enabled`, [departmentId]);
  return rows;
}

function normalizeFilters(options: Filters) {
  const value = {
    category: normalizeWebsitePageId(options.categoryId), target: normalizeWebsitePageId(options.targetGroupId),
    age: normalizeWebsitePageId(options.ageGroupId), limit: options.limit ?? websitePageGroupsDefaultLimit,
  };
  if ((options.categoryId != null && !value.category) || (options.targetGroupId != null && !value.target)
      || (options.ageGroupId != null && !value.age) || !Number.isInteger(value.limit)
      || value.limit <= 0 || value.limit > websitePageGroupsMaxLimit) return null;
  return value;
}

async function checkedSelection(client: Db, departmentId: string, directoryId: string, options: Filters) {
  const id = normalizeWebsitePageId(directoryId);
  const filters = normalizeFilters(options);
  if (!id || !filters) return null;
  const directory = (await listWebsitePageGroupsDirectories(client, departmentId)).find(choice => choice.id === id);
  if (!directory || (filters.category && !directory.categories.some(choice => choice.id === filters.category))
    || (filters.target && !directory.targetGroups.some(choice => choice.id === filters.target))
    || (filters.age && !directory.ageGroups.some(choice => choice.id === filters.age))) return null;
  return { id, filters };
}

export async function isWebsitePageGroupsDirectorySelectable(client: Db, departmentId: string, directoryId: string, options: Filters = {}) {
  return (await checkedSelection(client, departmentId, directoryId, options)) !== null;
}

/** The caller owns one read-only repeatable-read snapshot for the composed Website Page. */
export async function readWebsitePageGroupsContent(
  client: Db, departmentId: string, directoryId: string, options: Filters = {},
): Promise<WebsitePageGroupsContent | null> {
  const selection = await checkedSelection(client, departmentId, directoryId, options);
  if (!selection) return null;
  const { id, filters: { category, target, age, limit } } = selection;
  return readWebsiteGroupsDirectorySlice(client, departmentId, id,
    { category: category ?? undefined, target: target ?? undefined, age: age ?? undefined }, limit);
}
