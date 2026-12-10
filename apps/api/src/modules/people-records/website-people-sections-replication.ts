import type { PoolClient } from "pg";
import { isWebsitePeoplePublicationTimestamp, websitePeoplePublicationTimestampSql, type WebsitePeoplePublicationSnapshot } from "./website-people-cards-replication.js";
import type { WebsitePeopleSectionSelection } from "./website-people-sections.js";
import { isWebsitePeopleLegacyRoleKey } from "./website-people-source.js";
import type { WebsitePeopleTagsSnapshot } from "./website-people-tags-replication.js";

type Db = Pick<PoolClient, "query">;
type Row = Record<string, unknown>;
export type WebsitePeopleSectionSnapshot = {
  department_id: string; id: string; revision: number; title: string; selection: WebsitePeopleSectionSelection;
  max_cards: number; show_email: boolean; show_phone: boolean; show_portraits: boolean; published_at: string | null;
};

export const websitePeopleSectionsPayloadVersion = 6;
export const websitePeopleSectionsAdapterVersion = "14";
const invalid = "The Website People section snapshot is invalid.";
const wrongSite = "A Website People section or its selector belongs to another location.";
const olderOmission = "The incoming standby snapshot omits existing Website People sections.";
const maxRevision = 2_147_483_647;

function isRow(value: unknown): value is Row {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
}

function integer(value: unknown, maximum: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= maximum;
}

function selector(value: unknown): WebsitePeopleSectionSelection {
  if (!isRow(value) || Object.keys(value).length !== 2) throw new Error(invalid);
  switch (value.mode) {
    case "cards":
      if (!Array.isArray(value.cardIds) || value.cardIds.length < 1 || value.cardIds.length > 100
        || !value.cardIds.every(isId) || new Set(value.cardIds).size !== value.cardIds.length) throw new Error(invalid);
      return { mode: "cards", cardIds: value.cardIds };
    case "tag":
      if (!isId(value.tagId)) throw new Error(invalid);
      return { mode: "tag", tagId: value.tagId };
    case "role": {
      const approval = value.approval;
      if (!isRow(approval) || Object.keys(approval).length !== 3 || !isId(approval.groupId)) throw new Error(invalid);
      if (approval.kind === "managed" && isId(approval.roleId)) return { mode: "role", approval: { kind: "managed", groupId: approval.groupId, roleId: approval.roleId } };
      if (approval.kind === "legacy" && isWebsitePeopleLegacyRoleKey(approval.roleKey)) return { mode: "role", approval: { kind: "legacy", groupId: approval.groupId, roleKey: approval.roleKey } };
      throw new Error(invalid);
    }
    default: throw new Error(invalid);
  }
}

export function websitePeopleSectionsFromSnapshot(input: unknown, departmentId: unknown): WebsitePeopleSectionSnapshot[] {
  if (!Array.isArray(input) || input.length > 100_000 || !isId(departmentId)) throw new Error(invalid);
  const ids = new Set<string>();
  return input.map((item: unknown) => {
    if (!isRow(item) || Object.keys(item).length !== 10 || item.department_id !== departmentId || !isId(item.id) || ids.has(item.id)
      || !integer(item.revision, maxRevision) || !integer(item.max_cards, 100)
      || typeof item.title !== "string" || item.title.length === 0 || [...item.title].length > 120 || item.title.trim() !== item.title || /\p{Cc}/u.test(item.title)
      || typeof item.show_email !== "boolean" || typeof item.show_phone !== "boolean" || typeof item.show_portraits !== "boolean"
      || (item.published_at !== null && !isWebsitePeoplePublicationTimestamp(item.published_at))) throw new Error(invalid);
    ids.add(item.id);
    return {
      department_id: departmentId, id: item.id, revision: item.revision, title: item.title, selection: selector(item.selection),
      max_cards: item.max_cards, show_email: item.show_email, show_phone: item.show_phone, show_portraits: item.show_portraits,
      published_at: item.published_at,
    };
  });
}

function referencedIds(sections: readonly WebsitePeopleSectionSnapshot[]) {
  const groups = new Set<string>(), roles = new Set<string>(), tags = new Set<string>(), cards = new Set<string>();
  for (const { selection } of sections) {
    switch (selection.mode) {
      case "cards": for (const card of selection.cardIds) cards.add(card); break;
      case "tag": tags.add(selection.tagId); break;
      case "role":
        groups.add(selection.approval.groupId);
        if (selection.approval.kind === "managed") roles.add(selection.approval.roleId);
        break;
    }
  }
  return { groups, roles, tags, cards };
}

export function assertWebsitePeopleSectionDependencies(
  sections: readonly WebsitePeopleSectionSnapshot[], departmentId: string, core: Row, community: unknown,
) {
  if (core.sourceDepartmentId !== departmentId || !isRow(core.tables)) throw new Error(wrongSite);
  const { groups, roles } = referencedIds(sections);
  const groupRows = Array.isArray(core.tables.church_groups) ? core.tables.church_groups : [];
  if (groupRows.some(row => isRow(row) && isId(row.id) && groups.has(row.id) && row.department_id !== departmentId)) throw new Error(wrongSite);
  const roleRows = isRow(community) && Array.isArray(community.groupTypeRoleDefinitions) ? community.groupTypeRoleDefinitions : [];
  if (roleRows.some(row => isRow(row) && isId(row.id) && roles.has(row.id)
    && Object.hasOwn(row, "department_id") && row.department_id !== departmentId)) throw new Error(wrongSite);
}

export async function checkWebsitePeopleSectionScope(
  db: Db, departmentId: string, sections: readonly WebsitePeopleSectionSnapshot[],
  publication: WebsitePeoplePublicationSnapshot, tagSnapshot: WebsitePeopleTagsSnapshot,
) {
  if (!sections.length) return;
  const { groups, roles, tags, cards } = referencedIds(sections);
  const localCards = new Set(publication.cards.map(card => card.id));
  const localTags = new Set(tagSnapshot.tags.map(tag => tag.id));
  const { rowCount } = await db.query(
    `SELECT 1 FROM people_website_sections WHERE id=ANY($2::uuid[]) AND department_id<>$1
      UNION ALL SELECT 1 FROM church_groups WHERE id=ANY($3::uuid[]) AND department_id<>$1
      UNION ALL SELECT 1 FROM group_type_role_definitions WHERE id=ANY($4::uuid[]) AND department_id<>$1
      UNION ALL SELECT 1 FROM people_website_cards WHERE id=ANY($5::uuid[]) AND department_id<>$1
      UNION ALL SELECT 1 FROM people_website_tags WHERE id=ANY($6::uuid[]) AND department_id<>$1 LIMIT 1`,
    [departmentId, sections.map(section => section.id), [...groups], [...roles],
      [...cards].filter(id => !localCards.has(id)), [...tags].filter(id => !localTags.has(id))],
  );
  if (rowCount) throw new Error(wrongSite);
}

export async function protectWebsitePeopleSections(db: Db, departmentId: string) {
  const { rowCount } = await db.query("SELECT 1 FROM people_website_sections WHERE department_id=$1 LIMIT 1", [departmentId]);
  if (rowCount) throw new Error(olderOmission);
}

export async function loadWebsitePeopleSections(db: Db, departmentId: string) {
  const { rows } = await db.query<WebsitePeopleSectionSnapshot>(
    `SELECT department_id,id,revision,title,selection,max_cards,show_email,show_phone,show_portraits,
             ${websitePeoplePublicationTimestampSql("published_at")} AS published_at
        FROM people_website_sections WHERE department_id=$1 ORDER BY id`,
    [departmentId],
  );
  return rows;
}

export async function clearWebsitePeopleSections(db: Db, departmentId: string) {
  await db.query("DELETE FROM people_website_sections WHERE department_id=$1", [departmentId]);
}

export async function insertWebsitePeopleSections(db: Db, departmentId: string, sections: readonly WebsitePeopleSectionSnapshot[]) {
  if (!sections.length) return;
  await db.query(
    `INSERT INTO people_website_sections(department_id,id,revision,title,selection,max_cards,show_email,show_phone,show_portraits,published_at)
      SELECT $1,id,revision,title,selection,max_cards,show_email,show_phone,show_portraits,published_at
        FROM jsonb_to_recordset($2::jsonb) AS item(id uuid,revision int,title text,selection jsonb,max_cards int,
          show_email bool,show_phone bool,show_portraits bool,published_at timestamptz)`,
    [departmentId, JSON.stringify(sections)],
  );
}
