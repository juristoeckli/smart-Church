import type { PoolClient } from "pg";
import type { WebsitePeoplePublicationSnapshot } from "./website-people-cards-replication.js";

type Db = Pick<PoolClient, "query">;
type Tag = {
  department_id: string; id: string; revision: number; label: string; slug: string; sort_order: number; visible: boolean;
};
type Assignment = { department_id: string; card_id: string; tag_id: string };
export type WebsitePeopleTagsSnapshot = {
  visitorTagIds: string[]; contentTagIds: string[]; tags: Tag[]; assignments: Assignment[];
};

export const websitePeopleTagsPayloadVersion = 5;
export const websitePeopleTagsAdapterVersion = "13";
const invalid = "The Website People tag snapshot is invalid.";
const wrongSite = "The Website People tag selections reference tags at another location.";
const olderOmission = "The incoming standby snapshot omits existing Website People tags.";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isId(value: unknown): value is string {
  return typeof value === "string" && uuid.test(value);
}

function ids(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 100 && value.every(isId) && new Set(value).size === value.length;
}

function boundedInteger(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= minimum && value <= maximum;
}

export function websitePeopleTagsFromSnapshot(
  input: unknown, departmentId: unknown, publication: WebsitePeoplePublicationSnapshot,
): WebsitePeopleTagsSnapshot {
  if (!isId(departmentId) || !record(input) || Object.keys(input).length !== 4
    || !ids(input.visitorTagIds) || !ids(input.contentTagIds) || !Array.isArray(input.tags) || !Array.isArray(input.assignments)
    || input.tags.length > 100_000 || input.assignments.length > 100_000
    || (!publication.settings && (input.visitorTagIds.length || input.contentTagIds.length || input.tags.length || input.assignments.length))) {
    throw new Error(invalid);
  }
  const tagIds = new Set<string>();
  const slugs = new Set<string>();
  const tags = input.tags.map((item: unknown): Tag => {
    if (!record(item) || Object.keys(item).length !== 7 || item.department_id !== departmentId
      || !isId(item.id) || tagIds.has(item.id) || !boundedInteger(item.revision, 1, 2_147_483_647)
      || typeof item.label !== "string" || item.label.length === 0 || item.label.trim() !== item.label
      || [...item.label].length > 120 || /\p{Cc}/u.test(item.label)
      || typeof item.slug !== "string" || item.slug.length > 60 || !slug.test(item.slug) || slugs.has(item.slug)
      || !boundedInteger(item.sort_order, 0, 10_000) || typeof item.visible !== "boolean") throw new Error(invalid);
    tagIds.add(item.id);
    slugs.add(item.slug);
    return {
      department_id: departmentId, id: item.id, revision: item.revision, label: item.label,
      slug: item.slug, sort_order: item.sort_order, visible: item.visible,
    };
  });
  const cardIds = new Set(publication.cards.map(card => card.id));
  const byCard = new Map<string, Set<string>>();
  const assignments = input.assignments.map((item: unknown): Assignment => {
    if (!record(item) || Object.keys(item).length !== 3 || item.department_id !== departmentId
      || !isId(item.card_id) || !cardIds.has(item.card_id) || !isId(item.tag_id) || !tagIds.has(item.tag_id)) throw new Error(invalid);
    const cardTags = byCard.get(item.card_id) ?? new Set<string>();
    if (cardTags.has(item.tag_id) || cardTags.size >= 100) throw new Error(invalid);
    cardTags.add(item.tag_id);
    byCard.set(item.card_id, cardTags);
    return { department_id: departmentId, card_id: item.card_id, tag_id: item.tag_id };
  });
  return { visitorTagIds: input.visitorTagIds, contentTagIds: input.contentTagIds, tags, assignments };
}

export async function loadWebsitePeopleTags(db: Db, departmentId: string): Promise<WebsitePeopleTagsSnapshot> {
  const { rows: [settings] } = await db.query<{ visitorTagIds: string[]; contentTagIds: string[] }>(`
    SELECT visitor_tag_ids AS "visitorTagIds",content_tag_ids AS "contentTagIds"
      FROM people_website_public_settings WHERE department_id=$1`, [departmentId]);
  if (!settings) return { visitorTagIds: [], contentTagIds: [], tags: [], assignments: [] };
  const { rows: tags } = await db.query<Tag>(`
    SELECT department_id,id,revision,label,slug,sort_order,visible FROM people_website_tags WHERE department_id=$1 ORDER BY id`,
  [departmentId]);
  const { rows: assignments } = await db.query<Assignment>(`
    SELECT department_id,card_id,tag_id FROM people_website_card_tags WHERE department_id=$1 ORDER BY card_id,tag_id`, [departmentId]);
  return { ...settings, tags, assignments };
}

export async function protectWebsitePeopleTags(db: Db, departmentId: string) {
  const { rowCount } = await db.query(`
    SELECT 1 FROM people_website_public_settings WHERE department_id=$1 AND (cardinality(visitor_tag_ids)>0 OR cardinality(content_tag_ids)>0)
    UNION ALL SELECT 1 FROM people_website_tags WHERE department_id=$1 LIMIT 1`, [departmentId]);
  if (rowCount) throw new Error(olderOmission);
}

export async function checkWebsitePeopleTagScope(db: Db, departmentId: string, tags: WebsitePeopleTagsSnapshot) {
  // Missing local tags can be deliberately retained in a page selection. A known foreign definition cannot be approved.
  const configured = new Set(tags.tags.map(tag => tag.id));
  const stale = [...new Set([...tags.visitorTagIds, ...tags.contentTagIds])].filter(id => !configured.has(id));
  if (!stale.length) return;
  const { rowCount } = await db.query(`
    SELECT 1 FROM people_website_tags WHERE department_id<>$1 AND id=ANY($2::uuid[]) LIMIT 1`, [departmentId, stale]);
  if (rowCount) throw new Error(wrongSite);
}

export async function insertWebsitePeopleTags(client: PoolClient, departmentId: string, snapshot: WebsitePeopleTagsSnapshot) {
  await checkWebsitePeopleTagScope(client, departmentId, snapshot);
  if (snapshot.visitorTagIds.length || snapshot.contentTagIds.length) {
    await client.query("UPDATE people_website_public_settings SET visitor_tag_ids=$2,content_tag_ids=$3 WHERE department_id=$1",
      [departmentId, snapshot.visitorTagIds, snapshot.contentTagIds]);
  }
  if (snapshot.tags.length) {
    await client.query(`
      INSERT INTO people_website_tags(department_id,id,revision,label,slug,sort_order,visible)
        SELECT $1,id,revision,label,slug,sort_order,visible
          FROM jsonb_to_recordset($2::jsonb) AS tag(id uuid,revision integer,label text,slug text,sort_order integer,visible boolean)`,
    [departmentId, JSON.stringify(snapshot.tags)]);
  }
  if (snapshot.assignments.length) {
    await client.query(`
      INSERT INTO people_website_card_tags(department_id,card_id,tag_id)
        SELECT $1,card_id,tag_id FROM jsonb_to_recordset($2::jsonb) AS assignment(card_id uuid,tag_id uuid)`,
    [departmentId, JSON.stringify(snapshot.assignments)]);
  }
}
