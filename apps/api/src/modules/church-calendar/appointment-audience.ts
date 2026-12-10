import type { FastifyRequest } from "fastify";

export function hasGroupVisibility(request: FastifyRequest) {
  return request.activeDepartmentRole === "site_admin"
    || (request.activeDepartmentModulePermissions?.["church-calendar"] ?? []).includes("manage")
    || (request.activeDepartmentPermissions ?? []).some(permission => permission === "groups_manage" || permission === "events_manage");
}

export function calendarOwningGroupVisibleSql(viewerParameter: string) {
  return `(calendar.scope<>'group' OR smart_church_group_visible(calendar.group_id,calendar.department_id,${viewerParameter}))`;
}

export function calendarAppointmentAudienceSql(departmentParameter: string, viewerParameter: string, viewAllGroupsParameter: string) {
  return `(${calendarOwningGroupVisibleSql(viewerParameter)} AND (calendar.scope='community' OR calendar.owner_user_id=${viewerParameter}
    OR (calendar.scope='group' AND (${viewAllGroupsParameter} OR EXISTS (
      SELECT 1 FROM department_memberships membership
      JOIN group_members member ON member.contact_id=membership.contact_id
      WHERE membership.user_id=${viewerParameter} AND membership.department_id=${departmentParameter}
        AND member.group_id=calendar.group_id AND member.status='active'
    )))))`;
}
