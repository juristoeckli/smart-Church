export const feedGroupAudienceVersion = 16;
export const postAudiences = ["location", "members", "group"] as const;
export type PostAudience = (typeof postAudiences)[number];
export type PostAudienceLimit = Exclude<PostAudience, "group">;

export function validPostAudience(value: unknown): value is PostAudience {
  return value === "location" || value === "members" || value === "group";
}

export const groupAudienceFollowsVisibility = (alias: string) => `${alias}.visibility IN ('location','group')`;

export function signedInPostAudienceSql(post: string, viewer: string, administrator: string) {
  return `(${post}.group_id IS NULL OR (
    smart_church_group_visible(${post}.group_id,${post}.department_id,${viewer}) AND
    (${groupAudienceFollowsVisibility(post)} OR ${post}.author_user_id=${viewer} OR ${administrator} OR EXISTS (
      SELECT 1 FROM department_memberships access_membership
      JOIN group_members access_group_member ON access_group_member.contact_id=access_membership.contact_id
      WHERE access_membership.user_id=${viewer} AND access_membership.department_id=${post}.department_id
        AND access_group_member.group_id=${post}.group_id AND access_group_member.status='active'
    ))
  ))`;
}
