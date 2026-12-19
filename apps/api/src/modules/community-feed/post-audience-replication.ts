import type { PoolClient } from "pg";
import { feedGroupAudienceVersion, validPostAudience } from "./post-audience.js";

type Db = Pick<PoolClient, "query">;
const missingGroup = "Inherited Community Feed posts require their owning groups in the Core site snapshot.";

function inheritedPostGroupIds(input: unknown) {
  const snapshot = input as { version?: unknown; posts?: Array<Record<string, unknown>> } | null | undefined;
  const version = Number(snapshot?.version);
  if (snapshot?.posts !== undefined && !Array.isArray(snapshot.posts)) {
    throw new Error("The Community Feed post snapshot is invalid.");
  }
  const groupIds = new Set<string>();
  for (const post of snapshot?.posts ?? []) {
    if (version >= feedGroupAudienceVersion && !validPostAudience(post?.visibility)) {
      throw new Error("The Community Feed snapshot contains an invalid post audience.");
    }
    if (post?.visibility !== "group") continue;
    if (!(version >= feedGroupAudienceVersion) || typeof post.group_id !== "string"
      || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(post.group_id)) {
      throw new Error("The Community Feed snapshot contains an unsupported inherited group audience.");
    }
    groupIds.add(post.group_id);
  }
  return [...groupIds];
}

export function validateInheritedFeedSnapshot(input: unknown) {
  inheritedPostGroupIds(input);
}

export function assertInheritedFeedSnapshotDependencies(input: unknown, dependencies: ReadonlyMap<string, unknown>) {
  const groupIds = inheritedPostGroupIds(input);
  if (!groupIds.length) return;
  const core = dependencies.get("core-site") as { tables?: { church_groups?: Array<{ id?: unknown }> } } | undefined;
  const groups = new Set(Array.isArray(core?.tables?.church_groups) ? core.tables.church_groups.map(row => row?.id) : []);
  if (groupIds.some(id => !groups.has(id))) throw new Error(missingGroup);
}

export async function inheritedFeedSnapshotBlockers(db: Db, departmentId: string, moduleIds?: ReadonlySet<string>) {
  const { rows: [state] } = await db.query<{ inherited: boolean; missing: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM community_posts WHERE department_id=$1 AND visibility='group'
     ) AS inherited, EXISTS (
       SELECT 1 FROM community_posts post
       LEFT JOIN church_groups grp ON grp.department_id=post.department_id AND grp.id=post.group_id
       WHERE post.department_id=$1 AND post.visibility='group' AND grp.id IS NULL
     ) AS missing`, [departmentId],
  );
  return state?.inherited && (state.missing || (moduleIds && !moduleIds.has("core-site"))) ? [missingGroup] : [];
}

export async function hasInheritedFeedAudiences(db: Db, departmentId: string) {
  const { rows: [row] } = await db.query<{ present: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM community_posts WHERE department_id=$1 AND visibility='group')
          OR EXISTS (SELECT 1 FROM community_group_post_policies WHERE department_id=$1 AND default_visibility='group')
          OR EXISTS (SELECT 1 FROM community_group_type_post_policies WHERE department_id=$1 AND default_visibility='group') AS present`,
    [departmentId],
  );
  return row?.present === true;
}

export async function protectInheritedFeedSnapshot(db: Db, departmentId: string, input: unknown) {
  const version = Number((input as { version?: unknown } | null | undefined)?.version);
  if (!(version >= feedGroupAudienceVersion) && await hasInheritedFeedAudiences(db, departmentId)) {
    throw new Error("The incoming Community Feed snapshot omits inherited group audiences.");
  }
}
