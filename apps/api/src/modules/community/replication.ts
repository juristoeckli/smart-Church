import { loadGroupMeetingPlaces, restoreGroupMeetingPlaces } from "./group-meeting-places.js";
import { loadGroupMeetingPins, restoreGroupMeetingPins } from "./group-meeting-pins.js";
import { groupFavoritesFromSnapshot, loadGroupFavorites, mappedGroupFavorites,
  protectExistingGroupFavorites, restoreGroupFavorites, type GroupFavorite } from "./group-favorites-replication.js";
import { groupInfoFromSnapshot, loadGroupInfo, protectExistingEitherOrFields, protectExistingGroupInfo,
  restoreGroupInfo, type GroupInfo } from "./group-info-replication.js";
import { communityGroupTypeSettingsVersion, groupTypesFromSnapshot, hasGroupTypes, loadGroupTypes,
  protectExistingGroupTypes, protectExistingGroupTypeSettings, restoreGroupTypes, type GroupTypeDefinition } from "./group-types-replication.js";
import { assertGroupTypeRoleGrowthSnapshot, clearGroupTypeRoles, communityGroupTypeRolesVersion, communityGroupTypeRoleMfaVersion,
  groupTypeRoleGrowthStepsAvailable, groupTypeRolesFromSnapshot, loadGroupTypeRoles, missingGroupTypeRoleGrowthSteps,
  protectExistingGroupTypeRoles, protectExistingGroupTypeRoleMfa, restoreGroupTypeRoles, type GroupTypeRoles } from "./group-type-roles-replication.js";
import { communityWebsiteGroupsVersion, hasWebsiteGroups, loadWebsiteGroups, protectExistingWebsiteGroups,
  restoreWebsiteGroups, websiteGroupsFromSnapshot, type WebsiteGroupsSnapshot } from "./website-groups-replication.js";
import { communityWebsiteGroupPreviewsVersion, loadWebsiteGroupPreviews, protectExistingWebsiteGroupPreviews,
  restoreWebsiteGroupPreviews, websiteGroupPreviewsFromSnapshot, type WebsiteGroupPreviewsSnapshot } from "./website-groups-previews-replication.js";
import { communityWebsiteManualGroupsVersion, loadWebsiteManualGroups, protectExistingWebsiteManualGroups,
  restoreWebsiteManualGroups, websiteManualGroupsFromSnapshot, type WebsiteManualGroupsSnapshot } from "./website-groups-manual-replication.js";
import { communityPublicGroupContactVersion, hasPublicGroupContacts, loadPublicGroupContacts, protectExistingPublicGroupContacts,
  publicGroupContactFromSnapshot, restorePublicGroupContacts, type PublicGroupContactSnapshot } from "./public-group-contact-replication.js";
import { communityWebsiteGroupImagesVersion, hasWebsiteGroupImages, inspectWebsiteGroupImages, loadWebsiteGroupImages, protectExistingWebsiteGroupImages,
  restoreWebsiteGroupImages, websiteGroupImagesFromSnapshot, type WebsiteGroupImagesSnapshot } from "./website-groups-images-replication.js";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { pendingSignupConsent as normalizePendingSignupConsent } from "../../public-signup-consent-replication.js";

const communitySignupConsentVersion = 27;
const communitySignupConsentMethodVersion = 28;

function pendingSignupConsent(row:Record<string,unknown>,includesEvidence:boolean,includesMethod=true){
  const evidence=normalizePendingSignupConsent(row,includesEvidence,includesMethod);
  if(evidence?.methodCode!==undefined&&evidence.methodCode!=="group-form")throw new Error("A group signup request has an invalid consent method.");
  return evidence;
}

type GroupJoinRequest = Record<string, unknown>;
type FormRow = { department_id: string; group_id: string; revision: string; questions: unknown[]; opens_at?: string | Date | null; closes_at?: string | Date | null; default_role?: string; heading?: string; active_seat_limit?: number | null; waitlist_limit?: number | null; counted_roles?: string[]; connected_admission?: boolean };
type GroupTagDefinition = { id: string; name: string; color: string; description: string };
type GroupTagAssignment = { group_id: string; tag_id: string };
type GroupTags = { tagDefinitions: GroupTagDefinition[]; tagAssignments: GroupTagAssignment[] };
type GroupCategoryDefinition = { id: string; name: string };
type GroupCategoryAssignment = { group_id: string; category_id: string };
type GroupCategories = { categoryDefinitions: GroupCategoryDefinition[]; categoryAssignments: GroupCategoryAssignment[] };
type GroupAudienceKind = "target" | "age";
type GroupAudienceDefinition = { id: string; kind: GroupAudienceKind; name: string; sort_order: number };
type GroupAudienceAssignment = { group_id: string; definition_id: string; kind: GroupAudienceKind };
type GroupAudiences = { audienceDefinitions: GroupAudienceDefinition[]; audienceAssignments: GroupAudienceAssignment[] };
type Snapshot = { version: 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | typeof communityGroupTypeRolesVersion | typeof communityGroupTypeSettingsVersion | typeof communityWebsiteGroupsVersion | typeof communityWebsiteGroupPreviewsVersion | typeof communityWebsiteManualGroupsVersion | typeof communityPublicGroupContactVersion | typeof communityWebsiteGroupImagesVersion | typeof communityGroupTypeRoleMfaVersion | typeof communitySignupConsentVersion | typeof communitySignupConsentMethodVersion; groupJoinRequests: GroupJoinRequest[]; signupForms?: FormRow[]; meetingPins?: Awaited<ReturnType<typeof loadGroupMeetingPins>>; meetingPlaces?: Awaited<ReturnType<typeof loadGroupMeetingPlaces>>; groupFavorites?: GroupFavorite[]; groupTypeDefinitions?: GroupTypeDefinition[] } & Partial<GroupTags & GroupCategories & GroupAudiences & GroupInfo & GroupTypeRoles & WebsiteGroupsSnapshot & WebsiteGroupPreviewsSnapshot & WebsiteManualGroupsSnapshot & PublicGroupContactSnapshot & WebsiteGroupImagesSnapshot>;
const requestColumns = "id,department_id,group_id,first_name,last_name,email,status,contact_id,created_at,reviewed_at,reviewed_by,answer_snapshot,withdrawal_hash,withdrawn_at,consent_evidence";
async function loadForms(client: PoolClient, departmentId: string) {
  return (await client.query<FormRow>(
    "SELECT department_id,group_id,revision,questions,opens_at,closes_at,default_role,heading,active_seat_limit,waitlist_limit,counted_roles,connected_admission FROM group_signup_forms WHERE department_id=$1 ORDER BY group_id", [departmentId],
  )).rows;
}
const maxSnapshotBytes = 50 * 1024 * 1024;
const canonicalUuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function supportedCommunitySnapshotVersion(version: unknown) {
  return typeof version === "number" && Number.isInteger(version) && version >= 2 && version <= communitySignupConsentMethodVersion;
}

function canonical(value: unknown): string {
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value as Record<string, unknown>).sort().map((key) => JSON.stringify(key) + ":" + canonical((value as Record<string, unknown>)[key])).join(",") + "}";
  return JSON.stringify(value);
}

function remapReviewer(row: GroupJoinRequest, userIdMap: Map<string, string>, departmentId?: string) {
  const copy: GroupJoinRequest = { ...row, answer_snapshot: row.answer_snapshot ?? [], withdrawal_hash: row.withdrawal_hash ?? null, withdrawn_at: row.withdrawn_at ?? null, consent_evidence: row.consent_evidence ?? null };
  if (departmentId && typeof copy.department_id === "string") copy.department_id = departmentId;
  if (typeof copy.reviewed_by === "string") copy.reviewed_by = userIdMap.get(copy.reviewed_by) ?? copy.reviewed_by;
  return copy;
}

async function loadGroupTags(client: Pick<PoolClient, "query">, departmentId: string): Promise<GroupTags> {
  const { rows: tagDefinitions } = await client.query<GroupTagDefinition>(
    "SELECT id,name,color,description FROM group_tag_definitions WHERE department_id=$1 ORDER BY id", [departmentId],
  );
  const { rows: tagAssignments } = await client.query<GroupTagAssignment>(
    "SELECT group_id,tag_id FROM group_tag_assignments WHERE department_id=$1 ORDER BY group_id,tag_id", [departmentId],
  );
  return { tagDefinitions, tagAssignments };
}

function groupTagsFromSnapshot(snapshot: Snapshot): GroupTags {
  const { tagDefinitions, tagAssignments } = snapshot;
  if (snapshot.version < 12) {
    if ((tagDefinitions !== undefined && (!Array.isArray(tagDefinitions) || tagDefinitions.length))
      || (tagAssignments !== undefined && (!Array.isArray(tagAssignments) || tagAssignments.length))) {
      throw new Error("The older Community snapshot contains unsupported group tags.");
    }
    return { tagDefinitions: [], tagAssignments: [] };
  }
  const tagIds = new Set<string>();
  const links = new Set<string>();
  if (!Array.isArray(tagDefinitions) || tagDefinitions.length > 100_000
    || !Array.isArray(tagAssignments) || tagAssignments.length > 500_000) {
    throw new Error("The Community group-tag snapshot is invalid or exceeds the supported limits.");
  }
  for (const tag of tagDefinitions) {
    if (!tag || typeof tag !== "object" || Array.isArray(tag) || Object.keys(tag).length !== 4
      || typeof tag.id !== "string" || !canonicalUuid.test(tag.id) || tagIds.has(tag.id)
      || typeof tag.name !== "string" || tag.name.trim() !== tag.name || !tag.name || Array.from(tag.name).length > 80
      || typeof tag.color !== "string" || !/^#[0-9a-f]{6}$/.test(tag.color)
      || typeof tag.description !== "string" || Array.from(tag.description).length > 500) {
      throw new Error("The Community group-tag snapshot contains an invalid or duplicate definition.");
    }
    tagIds.add(tag.id);
  }
  for (const link of tagAssignments) {
    if (!link || typeof link !== "object" || Array.isArray(link) || Object.keys(link).length !== 2
      || typeof link.group_id !== "string" || !canonicalUuid.test(link.group_id)
      || typeof link.tag_id !== "string" || !tagIds.has(link.tag_id)) {
      throw new Error("The Community snapshot contains an invalid group-tag assignment.");
    }
    const key = link.group_id + ":" + link.tag_id;
    if (links.has(key)) throw new Error("The Community snapshot contains a duplicate group-tag assignment.");
    links.add(key);
  }
  return { tagDefinitions, tagAssignments };
}

async function protectExistingGroupTags(client: Pick<PoolClient, "query">, departmentId: string) {
  const local = await client.query("SELECT 1 FROM group_tag_definitions WHERE department_id=$1 LIMIT 1", [departmentId]);
  if (local.rowCount) throw new Error("The older or missing Community snapshot omits group tags already present at the standby location.");
}

async function restoreGroupTags(client: PoolClient, departmentId: string, tags: GroupTags) {
  await client.query("DELETE FROM group_tag_definitions WHERE department_id=$1", [departmentId]);
  if (tags.tagDefinitions.length) {
    await client.query(
      "INSERT INTO group_tag_definitions(id,department_id,name,color,description) SELECT id,$1,name,color,description "
      + "FROM jsonb_to_recordset($2::jsonb) AS tag(id uuid,name text,color text,description text)",
      [departmentId, JSON.stringify(tags.tagDefinitions)],
    );
  }
  if (tags.tagAssignments.length) {
    const inserted = await client.query(
      "INSERT INTO group_tag_assignments(department_id,group_id,tag_id) "
      + "SELECT $1,group_row.id,tag.id FROM jsonb_to_recordset($2::jsonb) AS link(group_id uuid,tag_id uuid) "
      + "JOIN church_groups group_row ON group_row.department_id=$1 AND group_row.id=link.group_id "
      + "JOIN group_tag_definitions tag ON tag.department_id=$1 AND tag.id=link.tag_id",
      [departmentId, JSON.stringify(tags.tagAssignments)],
    );
    if (inserted.rowCount !== tags.tagAssignments.length) {
      throw new Error("A group-tag assignment references a group or tag outside the restored location.");
    }
  }
}

async function loadGroupCategories(client: Pick<PoolClient, "query">, departmentId: string): Promise<GroupCategories> {
  const { rows: categoryDefinitions } = await client.query<GroupCategoryDefinition>(
    "SELECT id,name FROM group_category_definitions WHERE department_id=$1 ORDER BY id", [departmentId],
  );
  const { rows: categoryAssignments } = await client.query<GroupCategoryAssignment>(
    "SELECT group_id,category_id FROM group_category_assignments WHERE department_id=$1 ORDER BY group_id", [departmentId],
  );
  return { categoryDefinitions, categoryAssignments };
}

function groupCategoriesFromSnapshot(snapshot: Snapshot): GroupCategories {
  const { categoryDefinitions, categoryAssignments } = snapshot;
  if (snapshot.version < 13) {
    if ((categoryDefinitions !== undefined && (!Array.isArray(categoryDefinitions) || categoryDefinitions.length))
      || (categoryAssignments !== undefined && (!Array.isArray(categoryAssignments) || categoryAssignments.length))) {
      throw new Error("The older Community snapshot contains unsupported group categories.");
    }
    return { categoryDefinitions: [], categoryAssignments: [] };
  }
  if (!Array.isArray(categoryDefinitions) || categoryDefinitions.length > 100_000
    || !Array.isArray(categoryAssignments) || categoryAssignments.length > 500_000) {
    throw new Error("The Community group-category snapshot is invalid or exceeds the supported limits.");
  }
  const categoryIds = new Set<string>();
  for (const category of categoryDefinitions) {
    if (!category || typeof category !== "object" || Array.isArray(category) || Object.keys(category).length !== 2
      || typeof category.id !== "string" || !canonicalUuid.test(category.id) || categoryIds.has(category.id)
      || typeof category.name !== "string" || category.name.trim() !== category.name
      || !category.name || Array.from(category.name).length > 80) {
      throw new Error("The Community snapshot contains an invalid or duplicate group-category definition.");
    }
    categoryIds.add(category.id);
  }
  const assignedGroups = new Set<string>();
  for (const link of categoryAssignments) {
    if (!link || typeof link !== "object" || Array.isArray(link) || Object.keys(link).length !== 2
      || typeof link.group_id !== "string" || !canonicalUuid.test(link.group_id) || assignedGroups.has(link.group_id)
      || typeof link.category_id !== "string" || !categoryIds.has(link.category_id)) {
      throw new Error("The Community snapshot contains an invalid or duplicate group-category assignment.");
    }
    assignedGroups.add(link.group_id);
  }
  return { categoryDefinitions, categoryAssignments };
}

async function protectExistingGroupCategories(client: Pick<PoolClient, "query">, departmentId: string) {
  const local = await client.query("SELECT 1 FROM group_category_definitions WHERE department_id=$1 LIMIT 1", [departmentId]);
  if (local.rowCount) throw new Error("The older or missing Community snapshot omits group categories already present at the standby location.");
}

async function restoreGroupCategories(client: PoolClient, departmentId: string, categories: GroupCategories) {
  await client.query("DELETE FROM group_category_definitions WHERE department_id=$1", [departmentId]);
  if (categories.categoryDefinitions.length) {
    await client.query(
      "INSERT INTO group_category_definitions(id,department_id,name) SELECT id,$1,name "
      + "FROM jsonb_to_recordset($2::jsonb) AS category(id uuid,name text)",
      [departmentId, JSON.stringify(categories.categoryDefinitions)],
    );
  }
  if (categories.categoryAssignments.length) {
    const inserted = await client.query(
      "INSERT INTO group_category_assignments(department_id,group_id,category_id) "
      + "SELECT $1,group_row.id,category.id FROM jsonb_to_recordset($2::jsonb) AS link(group_id uuid,category_id uuid) "
      + "JOIN church_groups group_row ON group_row.department_id=$1 AND group_row.id=link.group_id "
      + "JOIN group_category_definitions category ON category.department_id=$1 AND category.id=link.category_id",
      [departmentId, JSON.stringify(categories.categoryAssignments)],
    );
    if (inserted.rowCount !== categories.categoryAssignments.length) {
      throw new Error("A group-category assignment references a group or category outside the restored location.");
    }
  }
}

async function loadGroupAudiences(client: Pick<PoolClient, "query">, departmentId: string): Promise<GroupAudiences> {
  const { rows: audienceDefinitions } = await client.query<GroupAudienceDefinition>(
    "SELECT id,kind,name,sort_order FROM group_audience_definitions WHERE department_id=$1 ORDER BY id", [departmentId],
  );
  const { rows: audienceAssignments } = await client.query<GroupAudienceAssignment>(
    "SELECT group_id,definition_id,kind FROM group_audience_assignments WHERE department_id=$1 ORDER BY group_id,definition_id", [departmentId],
  );
  return { audienceDefinitions, audienceAssignments };
}

function groupAudiencesFromSnapshot(snapshot: Snapshot): GroupAudiences {
  const { audienceDefinitions, audienceAssignments } = snapshot;
  if (snapshot.version < 14) {
    if ((audienceDefinitions !== undefined && (!Array.isArray(audienceDefinitions) || audienceDefinitions.length))
      || (audienceAssignments !== undefined && (!Array.isArray(audienceAssignments) || audienceAssignments.length))) {
      throw new Error("The older Community snapshot contains unsupported group audiences.");
    }
    return { audienceDefinitions: [], audienceAssignments: [] };
  }
  if (!Array.isArray(audienceDefinitions) || audienceDefinitions.length > 100_000
    || !Array.isArray(audienceAssignments) || audienceAssignments.length > 500_000) {
    throw new Error("The Community group-audience snapshot is invalid or exceeds the supported limits.");
  }
  const kinds = new Map<string, GroupAudienceKind>();
  for (const audience of audienceDefinitions) {
    if (!audience || typeof audience !== "object" || Array.isArray(audience) || Object.keys(audience).length !== 4
      || typeof audience.id !== "string" || !canonicalUuid.test(audience.id) || kinds.has(audience.id)
      || (audience.kind !== "target" && audience.kind !== "age")
      || typeof audience.name !== "string" || audience.name.trim() !== audience.name
      || !audience.name || Array.from(audience.name).length > 80 || !Number.isInteger(audience.sort_order)
      || audience.sort_order < 0 || audience.sort_order > 2_147_483_647) {
      throw new Error("The Community snapshot contains an invalid or duplicate group-audience definition.");
    }
    kinds.set(audience.id, audience.kind);
  }
  const links = new Set<string>();
  const targetedGroups = new Set<string>();
  const ageCounts = new Map<string, number>();
  for (const link of audienceAssignments) {
    if (!link || typeof link !== "object" || Array.isArray(link) || Object.keys(link).length !== 3
      || typeof link.group_id !== "string" || !canonicalUuid.test(link.group_id)
      || typeof link.definition_id !== "string" || (link.kind !== "target" && link.kind !== "age")
      || kinds.get(link.definition_id) !== link.kind) {
      throw new Error("The Community snapshot contains an invalid group-audience assignment.");
    }
    const key = link.group_id + ":" + link.definition_id;
    if (links.has(key) || (link.kind === "target" && targetedGroups.has(link.group_id))) {
      throw new Error("The Community snapshot contains a duplicate group-audience assignment.");
    }
    links.add(key);
    if (link.kind === "target") {
      targetedGroups.add(link.group_id);
    } else {
      const count = (ageCounts.get(link.group_id) ?? 0) + 1;
      if (count > 50) throw new Error("The Community snapshot assigns more than 50 age groups to one group.");
      ageCounts.set(link.group_id, count);
    }
  }
  return { audienceDefinitions, audienceAssignments };
}

async function protectExistingGroupAudiences(client: Pick<PoolClient, "query">, departmentId: string) {
  const local = await client.query("SELECT 1 FROM group_audience_definitions WHERE department_id=$1 LIMIT 1", [departmentId]);
  if (local.rowCount) throw new Error("The older or missing Community snapshot omits group audiences already present at the standby location.");
}

async function restoreGroupAudiences(client: PoolClient, departmentId: string, audiences: GroupAudiences) {
  await client.query("DELETE FROM group_audience_definitions WHERE department_id=$1", [departmentId]);
  if (audiences.audienceDefinitions.length) {
    await client.query(
      "INSERT INTO group_audience_definitions(id,department_id,kind,name,sort_order) SELECT id,$1,kind,name,sort_order "
      + "FROM jsonb_to_recordset($2::jsonb) AS audience(id uuid,kind text,name text,sort_order integer)",
      [departmentId, JSON.stringify(audiences.audienceDefinitions)],
    );
  }
  if (audiences.audienceAssignments.length) {
    const inserted = await client.query(
      "INSERT INTO group_audience_assignments(department_id,group_id,definition_id,kind) "
      + "SELECT $1,group_row.id,audience.id,audience.kind FROM jsonb_to_recordset($2::jsonb) AS link(group_id uuid,definition_id uuid,kind text) "
      + "JOIN church_groups group_row ON group_row.department_id=$1 AND group_row.id=link.group_id "
      + "JOIN group_audience_definitions audience ON audience.department_id=$1 AND audience.id=link.definition_id AND audience.kind=link.kind",
      [departmentId, JSON.stringify(audiences.audienceAssignments)],
    );
    if (inserted.rowCount !== audiences.audienceAssignments.length) {
      throw new Error("A group-audience assignment references a group or definition outside the restored location.");
    }
  }
}

export function registerCommunityReplication(context: ModuleServerContext) {
  const { pool, isDatabaseReady } = context;
  context.replication.register({
    schemaVersion: String(communitySignupConsentMethodVersion),
    requiresSnapshot: async departmentId => Boolean(pool && isDatabaseReady()
      && (await hasGroupTypes(pool, departmentId) || await hasWebsiteGroups(pool, departmentId) || await hasPublicGroupContacts(pool, departmentId) || await hasWebsiteGroupImages(pool, departmentId)
      || (await pool.query("SELECT 1 FROM group_join_requests WHERE department_id=$1 AND consent_evidence IS NOT NULL LIMIT 1",[departmentId])).rowCount)),
    inspect: async (departmentId, replication) => {
      if (!pool || !isDatabaseReady()) return { ready: false, blockers: ["Community database is unavailable."], recordCount: 0 };
      try {
        const result = await pool.query<{ count: string; bytes: string; growth_roles: boolean }>(`SELECT count(*)::text AS count,
            COALESCE(sum(pg_column_size(record)),0)::text AS bytes,
            EXISTS (SELECT 1 FROM group_type_role_definitions WHERE department_id=$1 AND growth_step_id IS NOT NULL) AS growth_roles
          FROM (
            SELECT to_jsonb(request) AS record FROM group_join_requests request WHERE request.department_id=$1
            UNION ALL SELECT to_jsonb(form) FROM group_signup_forms form WHERE form.department_id=$1
            UNION ALL SELECT to_jsonb(pin) FROM group_meeting_pins pin WHERE pin.department_id=$1
            UNION ALL SELECT to_jsonb(place) FROM group_meeting_places place WHERE place.department_id=$1
            UNION ALL SELECT to_jsonb(tag) FROM group_tag_definitions tag WHERE tag.department_id=$1
            UNION ALL SELECT to_jsonb(link) FROM group_tag_assignments link WHERE link.department_id=$1
            UNION ALL SELECT to_jsonb(category) FROM group_category_definitions category WHERE category.department_id=$1
            UNION ALL SELECT to_jsonb(link) FROM group_category_assignments link WHERE link.department_id=$1
            UNION ALL SELECT to_jsonb(audience) FROM group_audience_definitions audience WHERE audience.department_id=$1
            UNION ALL SELECT to_jsonb(link) FROM group_audience_assignments link WHERE link.department_id=$1
            UNION ALL SELECT to_jsonb(favorite) FROM group_directory_favorites favorite WHERE favorite.department_id=$1
            UNION ALL SELECT to_jsonb(definition) FROM group_info_field_definitions definition WHERE definition.department_id=$1
            UNION ALL SELECT to_jsonb(value_set) FROM group_info_value_sets value_set WHERE value_set.department_id=$1
            UNION ALL SELECT to_jsonb(group_type) FROM group_type_definitions group_type WHERE group_type.department_id=$1
            UNION ALL SELECT to_jsonb(type_role) FROM group_type_role_definitions type_role WHERE type_role.department_id=$1
            UNION ALL SELECT to_jsonb(role_assignment) FROM group_member_type_roles role_assignment WHERE role_assignment.department_id=$1
            UNION ALL SELECT to_jsonb(website) FROM community_website_groups_settings website WHERE website.department_id=$1
            UNION ALL SELECT to_jsonb(cached) FROM community_website_group_ids cached
              JOIN church_groups group_row ON group_row.department_id=cached.department_id AND group_row.id=cached.group_id
              WHERE cached.department_id=$1
            UNION ALL SELECT to_jsonb(preview) FROM community_website_group_previews preview WHERE preview.department_id=$1
            UNION ALL SELECT to_jsonb(manual) FROM community_website_manual_groups manual WHERE manual.department_id=$1
            UNION ALL SELECT to_jsonb(contact) FROM community_group_public_contact contact WHERE contact.department_id=$1
          ) data`, [departmentId]);
        const row = result.rows[0];
        const images = await inspectWebsiteGroupImages(pool, departmentId);
        const blockers = Number(row.bytes) + images.base64Bytes + images.metadataBytes > maxSnapshotBytes ? ["Community data exceeds the 50 MiB snapshot limit."] : [];
        if (row.growth_roles && replication && !replication.moduleIds.has("people-records")) blockers.push(missingGroupTypeRoleGrowthSteps);
        try {
          const {rows:consents} = await pool.query("SELECT consent_evidence FROM group_join_requests WHERE department_id=$1 AND consent_evidence IS NOT NULL",[departmentId]);
          for (const consent of consents) pendingSignupConsent(consent,true);
        } catch { blockers.push("Community group signup consent evidence is invalid."); }
        return { ready: !blockers.length, blockers, recordCount: Number(row.count) + images.recordCount };
      } catch {
        return { ready: false, blockers: ["Community replication storage is not initialized on this server."], recordCount: 0 };
      }
    },
    exportSnapshot: async (client: PoolClient, departmentId, replication) => {
      const result = await client.query(`SELECT ${requestColumns}
        FROM group_join_requests WHERE department_id=$1 ORDER BY created_at,id`, [departmentId]);
      const snapshot: Snapshot = { version: communitySignupConsentMethodVersion, groupJoinRequests: result.rows, signupForms: await loadForms(client, departmentId),
        meetingPins: await loadGroupMeetingPins(client, departmentId), meetingPlaces: await loadGroupMeetingPlaces(client, departmentId),
        ...await loadGroupTags(client, departmentId), ...await loadGroupCategories(client, departmentId),
        ...await loadGroupAudiences(client, departmentId), groupFavorites: await loadGroupFavorites(client, departmentId),
        ...await loadGroupInfo(client, departmentId), groupTypeDefinitions: await loadGroupTypes(client, departmentId),
        ...await loadGroupTypeRoles(client, departmentId), ...await loadWebsiteGroups(client, departmentId),
        websiteGroupPreviews: await loadWebsiteGroupPreviews(client, departmentId),
        websiteManualGroups: await loadWebsiteManualGroups(client, departmentId), publicGroupContactIds: await loadPublicGroupContacts(client, departmentId),
        websiteGroupImages: [] };
      for (const row of snapshot.groupJoinRequests) pendingSignupConsent(row,true);
      const images = await inspectWebsiteGroupImages(client, departmentId);
      if (Buffer.byteLength(JSON.stringify(snapshot)) + images.base64Bytes + images.metadataBytes > maxSnapshotBytes) {
        throw new Error("Community data exceeds the 50 MiB snapshot limit.");
      }
      snapshot.websiteGroupImages = await loadWebsiteGroupImages(client, departmentId);
      websiteGroupsFromSnapshot(snapshot);
      websiteGroupPreviewsFromSnapshot(snapshot);
      websiteManualGroupsFromSnapshot(snapshot);
      publicGroupContactFromSnapshot(snapshot);
      websiteGroupImagesFromSnapshot(snapshot, departmentId);
      if (Buffer.byteLength(JSON.stringify(snapshot)) > maxSnapshotBytes) throw new Error("Community data exceeds the 50 MiB snapshot limit.");
      groupAudiencesFromSnapshot(snapshot);
      groupFavoritesFromSnapshot(snapshot);
      groupInfoFromSnapshot(snapshot);
      const typeRoles = groupTypeRolesFromSnapshot(snapshot, groupTypesFromSnapshot(snapshot));
      if (!await groupTypeRoleGrowthStepsAvailable(client, departmentId, typeRoles, replication?.moduleIds)) {
        throw new Error(missingGroupTypeRoleGrowthSteps);
      }
      return snapshot;
    },
    prepareSnapshotForPeer: async (input,seal) => {
      const snapshot = input as Snapshot;
      if (!supportedCommunitySnapshotVersion(snapshot?.version) || !Array.isArray(snapshot.groupJoinRequests) || snapshot.groupJoinRequests.length>100_000) throw new Error("The Community signup snapshot is invalid.");
      const groupJoinRequests = snapshot.groupJoinRequests.map(row=>{
        const evidence = pendingSignupConsent(row,snapshot.version>=communitySignupConsentVersion,snapshot.version>=communitySignupConsentMethodVersion);
        return evidence ? {...row,consent_evidence:{sealed:seal(JSON.stringify({id:row.id,departmentId:row.department_id,groupId:row.group_id,evidence}))}} : row;
      });
      return {...snapshot,groupJoinRequests};
    },
    restoreSnapshotFromPeer: async (input,open) => {
      const snapshot = input as Snapshot;
      if (!supportedCommunitySnapshotVersion(snapshot?.version) || !Array.isArray(snapshot.groupJoinRequests) || snapshot.groupJoinRequests.length>100_000) throw new Error("The Community signup snapshot is invalid.");
      const groupJoinRequests = snapshot.groupJoinRequests.map(row=>{
        if (snapshot.version<communitySignupConsentVersion || row?.consent_evidence===null) {
          pendingSignupConsent(row,snapshot.version>=communitySignupConsentVersion,snapshot.version>=communitySignupConsentMethodVersion);
          return row;
        }
        const protectedValue = row?.consent_evidence;
        if (!protectedValue || typeof protectedValue!=="object" || Array.isArray(protectedValue) || Object.keys(protectedValue).length!==1
          || !("sealed" in protectedValue) || typeof protectedValue.sealed!=="string" || protectedValue.sealed.length>65536) throw new Error("The Community signup consent evidence was not protected for this standby.");
        const envelope = JSON.parse(open(protectedValue.sealed)) as Record<string,unknown>;
        if (!envelope || Object.keys(envelope).length!==4 || envelope.id!==row.id || envelope.departmentId!==row.department_id || envelope.groupId!==row.group_id) throw new Error("The protected group signup consent evidence has invalid scope.");
        const decoded = {...row,consent_evidence:envelope.evidence};
        pendingSignupConsent(decoded,true,snapshot.version>=communitySignupConsentMethodVersion);
        return decoded;
      });
      return {...snapshot,groupJoinRequests};
    },
    restoreDependencies: {
      moduleIds: ["core-site","people-records"],
      validate(input, dependencies) {
        const snapshot = input as Snapshot;
        const typeRoles = groupTypeRolesFromSnapshot(snapshot, groupTypesFromSnapshot(snapshot));
        assertGroupTypeRoleGrowthSnapshot(typeRoles, dependencies.get("people-records"));
        const core = dependencies.get("core-site") as { sourceDepartmentId?: unknown } | undefined;
        websiteGroupImagesFromSnapshot(snapshot, core?.sourceDepartmentId);
      },
    },
    validateRestoreTarget: async (client, departmentId, input) => {
      const version = (input as Snapshot | undefined)?.version ?? 0;
      if (version<communitySignupConsentVersion && (await client.query("SELECT 1 FROM group_join_requests WHERE department_id=$1 AND consent_evidence IS NOT NULL LIMIT 1",[departmentId])).rowCount) throw new Error("The older Community snapshot omits existing group signup consent evidence.");
      const consentRequests = (input as Snapshot | undefined)?.groupJoinRequests;
      if (Array.isArray(consentRequests)) for (const row of consentRequests) pendingSignupConsent(row,version>=communitySignupConsentVersion,version>=communitySignupConsentMethodVersion);
      if (version<communitySignupConsentMethodVersion && (await client.query("SELECT 1 FROM group_join_requests WHERE department_id=$1 AND consent_evidence ? 'methodCode' LIMIT 1",[departmentId])).rowCount) throw new Error("The older Community snapshot omits group signup consent methods.");
      if (version < 12) await protectExistingGroupTags(client, departmentId);
      if (version < 13) await protectExistingGroupCategories(client, departmentId);
      if (version < 14) await protectExistingGroupAudiences(client, departmentId);
      if (version < 15) await protectExistingGroupFavorites(client, departmentId);
      if (version < 16) await protectExistingGroupInfo(client, departmentId);
      else if (version === 16) await protectExistingEitherOrFields(client, departmentId);
      if (version < 18) await protectExistingGroupTypes(client, departmentId);
      if (version < communityGroupTypeRolesVersion) await protectExistingGroupTypeRoles(client, departmentId);
      if (version < communityGroupTypeRoleMfaVersion) await protectExistingGroupTypeRoleMfa(client, departmentId);
      if (version >= 18 && version < communityGroupTypeSettingsVersion) await protectExistingGroupTypeSettings(client, departmentId);
      if (version < communityWebsiteGroupsVersion) await protectExistingWebsiteGroups(client, departmentId);
      if (version < communityWebsiteGroupPreviewsVersion) await protectExistingWebsiteGroupPreviews(client, departmentId);
      if (version < communityWebsiteManualGroupsVersion) await protectExistingWebsiteManualGroups(client, departmentId);
      if (version < communityPublicGroupContactVersion) await protectExistingPublicGroupContacts(client, departmentId);
      if (version < communityWebsiteGroupImagesVersion) await protectExistingWebsiteGroupImages(client, departmentId);
      if (input) {
        websiteGroupsFromSnapshot(input as Snapshot);
        websiteGroupPreviewsFromSnapshot(input as Snapshot);
        websiteManualGroupsFromSnapshot(input as Snapshot);
        publicGroupContactFromSnapshot(input as Snapshot);
        websiteGroupImagesFromSnapshot(input as Snapshot);
        const typeRoles = groupTypeRolesFromSnapshot(input as Snapshot, groupTypesFromSnapshot(input as Snapshot));
        if (version >= communityGroupTypeRoleMfaVersion) await protectExistingGroupTypeRoleMfa(client, departmentId, typeRoles);
      }
    },
    restoreSnapshot: async (client: PoolClient, departmentId, input, restoreContext) => {
      const snapshot = input as Snapshot;
      if (!snapshot || !supportedCommunitySnapshotVersion(snapshot.version) || !Array.isArray(snapshot.groupJoinRequests) || snapshot.groupJoinRequests.length > 100_000 || Buffer.byteLength(JSON.stringify(snapshot)) > maxSnapshotBytes) throw new Error("The Community group-join request snapshot is invalid or exceeds the supported limits.");
      if (snapshot.version >= 4 && (!Array.isArray(snapshot.signupForms) || snapshot.signupForms.length > 100_000)) throw new Error("The Community signup-form snapshot is invalid.");
      if (snapshot.version >= 9 && (!Array.isArray(snapshot.meetingPins) || snapshot.meetingPins.length > 100_000)) {
        throw new Error("The Community meeting-pin snapshot is invalid.");
      }
      if (snapshot.version >= 10 && (!Array.isArray(snapshot.meetingPlaces) || snapshot.meetingPlaces.length > 100_000)) {
        throw new Error("The Community meeting-place snapshot is invalid.");
      }
      if (snapshot.version<communitySignupConsentVersion && (await client.query("SELECT 1 FROM group_join_requests WHERE department_id=$1 AND consent_evidence IS NOT NULL LIMIT 1",[departmentId])).rowCount) throw new Error("The older Community snapshot omits existing group signup consent evidence.");
      if (snapshot.version<communitySignupConsentMethodVersion && (await client.query("SELECT 1 FROM group_join_requests WHERE department_id=$1 AND consent_evidence ? 'methodCode' LIMIT 1",[departmentId])).rowCount) throw new Error("The older Community snapshot omits group signup consent methods.");
      for (const row of snapshot.groupJoinRequests) pendingSignupConsent(row,snapshot.version>=communitySignupConsentVersion,snapshot.version>=communitySignupConsentMethodVersion);
      const tags = groupTagsFromSnapshot(snapshot);
      const categories = groupCategoriesFromSnapshot(snapshot);
      const audiences = groupAudiencesFromSnapshot(snapshot);
      const favorites = mappedGroupFavorites(groupFavoritesFromSnapshot(snapshot), restoreContext.userIdMap);
      const info = groupInfoFromSnapshot(snapshot);
      const types = groupTypesFromSnapshot(snapshot);
      const typeRoles = groupTypeRolesFromSnapshot(snapshot, types);
      const websiteGroups = websiteGroupsFromSnapshot(snapshot);
      const websiteGroupPreviews = websiteGroupPreviewsFromSnapshot(snapshot);
      const websiteManualGroups = websiteManualGroupsFromSnapshot(snapshot);
      const websiteGroupImages = websiteGroupImagesFromSnapshot(snapshot);
      const publicGroupContactIds = publicGroupContactFromSnapshot(snapshot);
      if (snapshot.version < communityPublicGroupContactVersion) await protectExistingPublicGroupContacts(client, departmentId);
      if (snapshot.version < communityWebsiteGroupImagesVersion) await protectExistingWebsiteGroupImages(client, departmentId);
      if (snapshot.version < communityWebsiteGroupsVersion) await protectExistingWebsiteGroups(client, departmentId);
      if (snapshot.version < communityWebsiteGroupPreviewsVersion) await protectExistingWebsiteGroupPreviews(client, departmentId);
      if (snapshot.version < communityWebsiteManualGroupsVersion) await protectExistingWebsiteManualGroups(client, departmentId);
      if (snapshot.version < 12) await protectExistingGroupTags(client, departmentId);
      if (snapshot.version < 13) await protectExistingGroupCategories(client, departmentId);
      if (snapshot.version < 14) await protectExistingGroupAudiences(client, departmentId);
      if (snapshot.version < 15) await protectExistingGroupFavorites(client, departmentId);
      if (snapshot.version < 16) await protectExistingGroupInfo(client, departmentId);
      else if (snapshot.version === 16) await protectExistingEitherOrFields(client, departmentId);
      if (snapshot.version < 18) await protectExistingGroupTypes(client, departmentId);
      if (snapshot.version < communityGroupTypeRolesVersion) await protectExistingGroupTypeRoles(client, departmentId);
      await protectExistingGroupTypeRoleMfa(client, departmentId, snapshot.version >= communityGroupTypeRoleMfaVersion ? typeRoles : undefined);
      if (snapshot.version >= 18 && snapshot.version < communityGroupTypeSettingsVersion) await protectExistingGroupTypeSettings(client, departmentId);
      if (snapshot.version >= 12) await restoreGroupTags(client, departmentId, tags);
      if (snapshot.version >= 13) await restoreGroupCategories(client, departmentId, categories);
      if (snapshot.version >= 14) await restoreGroupAudiences(client, departmentId, audiences);
      if (snapshot.version >= 15) await restoreGroupFavorites(client, departmentId, favorites);
      if (snapshot.version >= 16) await restoreGroupInfo(client, departmentId, info);
      if (snapshot.version >= communityGroupTypeRolesVersion) await clearGroupTypeRoles(client, departmentId);
      if (snapshot.version >= 18) await restoreGroupTypes(client, departmentId, types);
      if (snapshot.version >= communityGroupTypeRolesVersion) await restoreGroupTypeRoles(client, departmentId, typeRoles);
      if (snapshot.version >= communityWebsiteGroupsVersion) await restoreWebsiteGroups(client, departmentId, websiteGroups);
      if (snapshot.version >= communityWebsiteGroupPreviewsVersion) await restoreWebsiteGroupPreviews(client, departmentId, websiteGroupPreviews);
      if (snapshot.version >= communityWebsiteManualGroupsVersion) await restoreWebsiteManualGroups(client, departmentId, websiteManualGroups);
      if (snapshot.version >= communityPublicGroupContactVersion) await restorePublicGroupContacts(client, departmentId, publicGroupContactIds);
      if (snapshot.version >= communityWebsiteGroupImagesVersion) await restoreWebsiteGroupImages(client, departmentId, websiteGroupImages);
      await restoreGroupMeetingPins(client, departmentId, snapshot.version >= 9 ? snapshot.meetingPins ?? [] : []);
      await restoreGroupMeetingPlaces(client, departmentId, snapshot.version >= 10 ? snapshot.meetingPlaces ?? [] : [], snapshot.version >= 11);
      await client.query("DELETE FROM group_signup_forms WHERE department_id=$1", [departmentId]);
      for (const form of snapshot.signupForms ?? []) {
        if (!Array.isArray(form.questions) || typeof form.group_id !== "string" || typeof form.revision !== "string") throw new Error("The Community snapshot contains an invalid signup form.");
        const inserted = await client.query(
          `INSERT INTO group_signup_forms(department_id,group_id,revision,questions,opens_at,closes_at,default_role,heading,active_seat_limit,waitlist_limit,counted_roles,connected_admission)
           SELECT $1,id,$3,$4::jsonb,$5,$6,$7,$8,$9,$10,$11,$12 FROM church_groups WHERE department_id=$1 AND id=$2`,
          [departmentId, form.group_id, form.revision, JSON.stringify(form.questions), form.opens_at ?? null, form.closes_at ?? null, form.default_role ?? "Member", form.heading ?? "", form.active_seat_limit ?? null, form.waitlist_limit ?? null, form.counted_roles ?? [], form.connected_admission ?? false],
        );
        if (!inserted.rowCount) throw new Error("A signup form references a group outside the restored location.");
      }
      await client.query("DELETE FROM group_join_requests WHERE department_id=$1", [departmentId]);
      for (const source of snapshot.groupJoinRequests) {
        if (typeof source.id !== "string" || typeof source.group_id !== "string" || typeof source.first_name !== "string" || typeof source.last_name !== "string" || typeof source.email !== "string" || !(snapshot.version === 2 ? ["pending", "approved", "declined"] : snapshot.version < 8 ? ["pending", "approved", "declined", "waitlisted"] : ["pending", "approved", "declined", "waitlisted", "withdrawn"]).includes(String(source.status))) throw new Error("The Community snapshot contains an invalid group-join request.");
        const row = remapReviewer(source, restoreContext.userIdMap);
        const scoped = await client.query("SELECT 1 FROM church_groups WHERE department_id=$1 AND id=$2 AND ($3::uuid IS NULL OR EXISTS(SELECT 1 FROM contacts WHERE department_id=$1 AND id=$3))",[departmentId,row.group_id,row.contact_id ?? null]);
        if (!scoped.rowCount) throw new Error("A group signup references a group or contact outside the restored location.");
        await client.query(`INSERT INTO group_join_requests(${requestColumns})
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14,$15::jsonb)`, [row.id, departmentId, row.group_id, row.first_name, row.last_name, row.email, row.status, row.contact_id, row.created_at, row.reviewed_at, row.reviewed_by, JSON.stringify(row.answer_snapshot), row.withdrawal_hash, row.withdrawn_at,row.consent_evidence == null ? null : JSON.stringify(row.consent_evidence)]);
      }
      return { recordCount: snapshot.groupJoinRequests.length + (snapshot.signupForms?.length ?? 0) + (snapshot.version >= 9 ? snapshot.meetingPins?.length ?? 0 : 0)
        + (snapshot.version >= 10 ? snapshot.meetingPlaces?.length ?? 0 : 0) + tags.tagDefinitions.length + tags.tagAssignments.length
        + categories.categoryDefinitions.length + categories.categoryAssignments.length
        + audiences.audienceDefinitions.length + audiences.audienceAssignments.length + favorites.length
        + info.groupInfoDefinitions.length + info.groupInfoValueSets.length + types.length
        + typeRoles.groupTypeRoleDefinitions.length + typeRoles.groupMemberTypeRoles.length
        + (websiteGroups.websiteGroups ? 1 : 0) + websiteGroups.websiteGroupIds.length + websiteGroupPreviews.length + websiteManualGroups.length + publicGroupContactIds.length + websiteGroupImages.length };
    },
    verifySnapshot: async (client: PoolClient, departmentId, input, restoreContext) => {
      const snapshot = input as Snapshot;
      if (!snapshot || !supportedCommunitySnapshotVersion(snapshot.version) || !Array.isArray(snapshot.groupJoinRequests)) return { ready: false, blockers: ["No supported Community group-join request snapshot is available."] };
      const actual = (await client.query(`SELECT ${requestColumns}
        FROM group_join_requests WHERE department_id=$1 ORDER BY created_at,id`, [departmentId])).rows as GroupJoinRequest[];
      try { for (const row of snapshot.groupJoinRequests) pendingSignupConsent(row,snapshot.version>=communitySignupConsentVersion,snapshot.version>=communitySignupConsentMethodVersion); }
      catch { return {ready:false,blockers:["Community group signup consent evidence is invalid."]}; }
      const expectedRows = snapshot.groupJoinRequests.map((row) => canonical(remapReviewer(row, restoreContext?.userIdMap ?? new Map(), departmentId))).sort();
      const actualRows = actual.map(canonical).sort();
      const expectedForms = (snapshot.signupForms ?? []).map((form) => canonical({ ...form, department_id: departmentId, opens_at: form.opens_at ?? null, closes_at: form.closes_at ?? null, default_role: form.default_role ?? "Member", heading: form.heading ?? "", active_seat_limit: form.active_seat_limit ?? null, waitlist_limit: form.waitlist_limit ?? null, counted_roles: form.counted_roles ?? [], connected_admission: form.connected_admission ?? false })).sort();
      const actualForms = (await loadForms(client, departmentId)).map(canonical).sort();
      if (canonical(expectedForms) !== canonical(actualForms)) return { ready: false, blockers: ["Community signup forms differ from the source snapshot after restore."] };
      const expectedPins = (snapshot.version >= 9 && Array.isArray(snapshot.meetingPins) ? snapshot.meetingPins : []).map(canonical).sort();
      const actualPins = (await loadGroupMeetingPins(client, departmentId)).map(canonical).sort();
      if ((snapshot.version >= 9 && !Array.isArray(snapshot.meetingPins)) || canonical(expectedPins) !== canonical(actualPins)) {
        return { ready: false, blockers: ["Community meeting pins differ from the source snapshot after restore."] };
      }
      const expectedPlaces = (snapshot.version >= 10 && Array.isArray(snapshot.meetingPlaces) ? snapshot.meetingPlaces : []).map(row => canonical({
        ...row, public_approval_hash: snapshot.version >= 11 ? row.public_approval_hash ?? null : null,
      })).sort();
      const actualPlaces = (await loadGroupMeetingPlaces(client, departmentId)).map(canonical).sort();
      if ((snapshot.version >= 10 && !Array.isArray(snapshot.meetingPlaces)) || canonical(expectedPlaces) !== canonical(actualPlaces)) {
        return { ready: false, blockers: ["Community meeting places differ from the source snapshot after restore."] };
      }
      let expectedTags: GroupTags;
      try {
        expectedTags = groupTagsFromSnapshot(snapshot);
      } catch {
        return { ready: false, blockers: ["The Community group-tag snapshot is invalid."] };
      }
      const actualTags = await loadGroupTags(client, departmentId);
      if (canonical(expectedTags.tagDefinitions.map(canonical).sort()) !== canonical(actualTags.tagDefinitions.map(canonical).sort())
        || canonical(expectedTags.tagAssignments.map(canonical).sort()) !== canonical(actualTags.tagAssignments.map(canonical).sort())) {
        return { ready: false, blockers: ["Community group tags or assignments differ from the source snapshot after restore."] };
      }
      let expectedCategories: GroupCategories;
      try {
        expectedCategories = groupCategoriesFromSnapshot(snapshot);
      } catch {
        return { ready: false, blockers: ["The Community group-category snapshot is invalid."] };
      }
      const actualCategories = await loadGroupCategories(client, departmentId);
      if (canonical(expectedCategories.categoryDefinitions.map(canonical).sort()) !== canonical(actualCategories.categoryDefinitions.map(canonical).sort())
        || canonical(expectedCategories.categoryAssignments.map(canonical).sort()) !== canonical(actualCategories.categoryAssignments.map(canonical).sort())) {
        return { ready: false, blockers: ["Community group categories or assignments differ from the source snapshot after restore."] };
      }
      let expectedAudiences: GroupAudiences;
      try {
        expectedAudiences = groupAudiencesFromSnapshot(snapshot);
      } catch {
        return { ready: false, blockers: ["The Community group-audience snapshot is invalid."] };
      }
      const actualAudiences = await loadGroupAudiences(client, departmentId);
      if (canonical(expectedAudiences.audienceDefinitions.map(canonical).sort()) !== canonical(actualAudiences.audienceDefinitions.map(canonical).sort())
        || canonical(expectedAudiences.audienceAssignments.map(canonical).sort()) !== canonical(actualAudiences.audienceAssignments.map(canonical).sort())) {
        return { ready: false, blockers: ["Community group audiences or assignments differ from the source snapshot after restore."] };
      }
      let expectedFavorites: GroupFavorite[];
      try {
        const source = groupFavoritesFromSnapshot(snapshot);
        expectedFavorites = restoreContext ? mappedGroupFavorites(source, restoreContext.userIdMap) : source;
      } catch {
        return { ready: false, blockers: ["The Community group favorites snapshot is invalid or its owners could not be mapped."] };
      }
      const actualFavorites = await loadGroupFavorites(client, departmentId);
      if (canonical(expectedFavorites.map(canonical).sort()) !== canonical(actualFavorites.map(canonical).sort())) {
        return { ready: false, blockers: ["Community group favorites differ from the source snapshot after restore."] };
      }
      let expectedInfo: GroupInfo;
      try {
        expectedInfo = groupInfoFromSnapshot(snapshot);
      } catch {
        return { ready: false, blockers: ["The Community group information snapshot is invalid."] };
      }
      const actualInfo = await loadGroupInfo(client, departmentId);
      if (canonical(expectedInfo.groupInfoDefinitions.map(canonical).sort()) !== canonical(actualInfo.groupInfoDefinitions.map(canonical).sort())
        || canonical(expectedInfo.groupInfoValueSets.map(canonical).sort()) !== canonical(actualInfo.groupInfoValueSets.map(canonical).sort())) {
        return { ready: false, blockers: ["Community group information differs from the source snapshot after restore."] };
      }
      let expectedTypes: GroupTypeDefinition[];
      try {
        expectedTypes = groupTypesFromSnapshot(snapshot);
      } catch {
        return { ready: false, blockers: ["The Community group type snapshot is invalid."] };
      }
      const actualTypes = await loadGroupTypes(client, departmentId);
      if (canonical(expectedTypes.map(canonical).sort()) !== canonical(actualTypes.map(canonical).sort())) {
        return { ready: false, blockers: ["Community managed group types differ from the source snapshot after restore."] };
      }
      let expectedTypeRoles: GroupTypeRoles;
      try {
        expectedTypeRoles = groupTypeRolesFromSnapshot(snapshot, expectedTypes);
      } catch {
        return { ready: false, blockers: ["The Community group type role snapshot is invalid."] };
      }
      const actualTypeRoles = await loadGroupTypeRoles(client, departmentId);
      if (canonical(expectedTypeRoles.groupTypeRoleDefinitions.map(canonical).sort()) !== canonical(actualTypeRoles.groupTypeRoleDefinitions.map(canonical).sort())
        || canonical(expectedTypeRoles.groupMemberTypeRoles.map(canonical).sort()) !== canonical(actualTypeRoles.groupMemberTypeRoles.map(canonical).sort())) {
        return { ready: false, blockers: ["Community group type roles and assignments differ from the source snapshot after restore."] };
      }
      if (!await groupTypeRoleGrowthStepsAvailable(client, departmentId, expectedTypeRoles)) {
        return { ready: false, blockers: [missingGroupTypeRoleGrowthSteps] };
      }
      let expectedWebsiteGroups: WebsiteGroupsSnapshot;
      try {
        expectedWebsiteGroups = websiteGroupsFromSnapshot(snapshot);
      } catch {
        return { ready: false, blockers: ["The Website Groups snapshot is invalid."] };
      }
      const actualWebsiteGroups = await loadWebsiteGroups(client, departmentId, true);
      if (canonical(expectedWebsiteGroups) !== canonical(actualWebsiteGroups)) {
        return { ready: false, blockers: ["Website Groups settings or cached groups differ from the source snapshot after restore."] };
      }
      try {
        const expectedPreviews = websiteGroupPreviewsFromSnapshot(snapshot);
        const actualPreviews = await loadWebsiteGroupPreviews(client, departmentId);
        if (canonical(expectedPreviews) !== canonical(actualPreviews)) {
          return { ready: false, blockers: ["Website Groups previews differ from the source snapshot after restore."] };
        }
      } catch {
        return { ready: false, blockers: ["The Website Groups preview snapshot is invalid."] };
      }
      try {
        const expectedManualGroups = websiteManualGroupsFromSnapshot(snapshot);
        const actualManualGroups = await loadWebsiteManualGroups(client, departmentId);
        if (canonical(expectedManualGroups) !== canonical(actualManualGroups)) {
          return { ready: false, blockers: ["Standalone Website Groups differ from the source snapshot after restore."] };
        }
      } catch {
        return { ready: false, blockers: ["The standalone Website Groups snapshot is invalid."] };
      }
      try {
        const expectedContacts = publicGroupContactFromSnapshot(snapshot);
        const actualContacts = await loadPublicGroupContacts(client, departmentId);
        if (canonical(expectedContacts) !== canonical(actualContacts)) {
          return { ready: false, blockers: ["Public group contact settings differ from the source snapshot after restore."] };
        }
      } catch {
        return { ready: false, blockers: ["The public group contact snapshot is invalid."] };
      }
      try {
        const expectedImages = websiteGroupImagesFromSnapshot(snapshot).map(image => ({ ...image, department_id: departmentId }));
        const actualImages = await loadWebsiteGroupImages(client, departmentId);
        if (canonical(expectedImages) !== canonical(actualImages)) return { ready: false, blockers: ["Website Group images differ from the source snapshot after restore."] };
      } catch {
        return { ready: false, blockers: ["The Website Group image snapshot is invalid."] };
      }
      const matches = expectedRows.length === actualRows.length && expectedRows.every((row, index) => row === actualRows[index]);
      return matches ? { ready: true, blockers: [] } : { ready: false, blockers: ["Community group-join requests differ from the source snapshot after restore."] };
    },
  });
}
